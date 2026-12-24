"""海の上だけを通る船の道筋を探す。tools/ferries.py が使う。要 numpy, scipy, scikit-image, shapely, pillow。

陸の形は国土数値情報の行政区域データ（N03、CC BY 4.0）。海のない8県を除く各県の
N03-20240101_<県番号>_GML.zip を RAW/n03 に置いておく。初回だけ、約100m四方の升目に塗った陸の地図を作る。
https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N03-2024.html
"""
import glob
import io
import json
import math
import os
import tempfile
import zipfile

import numpy as np
import shapely
from PIL import Image, ImageDraw
from scipy import ndimage
from skimage.graph import MCP_Geometric

from common import RAW

WEST, NORTH, CELLS = 122.5, 46.0, 1000      # 左上の角と、1度あたりの升目の数
SHAPE = (22000, 24000)
CACHE = os.environ.get("LAND_CACHE", os.path.join(tempfile.gettempdir(), "ferry_land.dat"))
OFFSHORE = 1500    # 岸からこの距離(m)までは、なるべく離れて通る
SHORE_COST = 6     # 岸ぎわを通るときの割り増し
LAND_COST = 2000   # 陸を通るときの割り増し（港の中の細かい埋立地などで、行き止まりにならないように）
MAX_CELLS = 30e6   # 広い航路では、升目の数がこれに収まるよう粗くする


def paint_land():
    sources = sorted(glob.glob(os.path.join(RAW, "n03", "*.zip")))
    if not sources:
        raise SystemExit("RAW/n03 に行政区域データがない（このファイルの先頭の説明を参照）")
    land = np.memmap(CACHE + ".part", dtype=np.uint8, mode="w+", shape=SHAPE)
    for path in sources:
        with zipfile.ZipFile(path) as z:
            name = next(n for n in z.namelist() if n.endswith(".geojson"))
            features = json.load(io.TextIOWrapper(z.open(name), encoding="utf-8"))["features"]
        for geometry in (f["geometry"] for f in features if f["geometry"]):
            polygons = [geometry["coordinates"]] if geometry["type"] == "Polygon" else geometry["coordinates"]
            for outline in (np.array(p[0])[:, :2] for p in polygons):
                x, y = (outline[:, 0] - WEST) * CELLS, (NORTH - outline[:, 1]) * CELLS
                x0, y0, x1, y1 = int(x.min()), int(y.min()), int(x.max()) + 2, int(y.max()) + 2
                if x0 < 0 or y0 < 0 or x1 > SHAPE[1] or y1 > SHAPE[0]:
                    continue
                image = Image.new("L", (x1 - x0, y1 - y0))
                if len(outline) > 2:
                    ImageDraw.Draw(image).polygon(list(zip(x - x0, y - y0)), fill=1, outline=1)
                land[y0:y1, x0:x1] |= np.asarray(image)
    land.flush()
    os.replace(CACHE + ".part", CACHE)


def load_land():
    if not os.path.exists(CACHE):
        paint_land()
    return np.memmap(CACHE, dtype=np.uint8, mode="r", shape=SHAPE)


class Sea:
    def __init__(self):
        self.land = load_land()

    def harbour(self, point, reach=90):
        """だいたいの位置から、外海につながっている最寄りの岸ぎわの海を探す。"""
        col, row = int((point[0] - WEST) * CELLS), int((NORTH - point[1]) * CELLS)
        land = self.land[row - reach:row + reach + 1, col - reach:col + reach + 1] > 0
        areas, _ = ndimage.label(~land)
        edge = np.concatenate([areas[0], areas[-1], areas[:, 0], areas[:, -1]])
        sea = np.isin(areas, [a for a in np.unique(edge) if a and (areas == a).sum() > reach * 8])
        size = (111195 / CELLS, 111195 / CELLS * math.cos(math.radians(point[1])))
        shore = ndimage.distance_transform_edt(~land, sampling=size)
        rows, cols = np.nonzero(sea & (shore > 90) & (shore < 330))
        best = np.argmin(np.hypot((rows - reach) * size[0], (cols - reach) * size[1]))
        return (round(WEST + (col - reach + cols[best] + 0.5) / CELLS, 4), round(NORTH - (row - reach + rows[best] + 0.5) / CELLS, 4))

    def route(self, points):
        """points: [港, 経由地..., 港]（経度, 緯度）を海でつなぎ、なめらかな線にして返す。"""
        x = [(p[0] - WEST) * CELLS for p in points]
        y = [(NORTH - p[1]) * CELLS for p in points]
        margin = int(max(0.25 * CELLS, 0.25 * max(max(x) - min(x), max(y) - min(y))))
        x0, x1 = max(0, int(min(x)) - margin), min(SHAPE[1], int(max(x)) + margin)
        y0, y1 = max(0, int(min(y)) - margin), min(SHAPE[0], int(max(y)) + margin)
        f = max(1, math.ceil(math.sqrt((x1 - x0) * (y1 - y0) / MAX_CELLS)))
        h, w = (y1 - y0) // f * f, (x1 - x0) // f * f
        land = self.land[y0:y0 + h, x0:x0 + w].reshape(h // f, f, w // f, f).mean((1, 3)) > (0.3 if f > 1 else 0)

        cell_y = 111195 / CELLS * f
        cell_x = cell_y * math.cos(math.radians(NORTH - (y0 + y1) / 2 / CELLS))
        shore = ndimage.distance_transform_edt(~land, sampling=(cell_y, cell_x))
        cost = np.where(land, LAND_COST, 1 + SHORE_COST * np.clip(1 - shore / OFFSHORE, 0, 1) ** 2).astype(np.float32)
        cells = [(min(land.shape[0] - 1, int((b - y0) / f)), min(land.shape[1] - 1, int((a - x0) / f))) for a, b in zip(x, y)]
        corners = []
        for start, end in zip(cells, cells[1:]):
            search = MCP_Geometric(cost, sampling=(cell_y, cell_x))
            search.find_costs([start], [end])
            corners += self.straighten(np.array(search.traceback(end)), cost, (cell_y, cell_x))[1 if corners else 0:]
        # 折れ線を1升ごとの点に戻してから、角を丸める
        steps = [a + (b - a) * np.linspace(0, 1, int(np.abs(b - a).max()), endpoint=False)[:, None] for a, b in zip(corners, corners[1:]) if (a != b).any()]
        cells = np.vstack([*steps, corners[-1]])
        line = np.column_stack([WEST + (x0 + (cells[:, 1] + 0.5) * f) / CELLS, NORTH - (y0 + (cells[:, 0] + 0.5) * f) / CELLS])
        line[0], line[-1] = points[0], points[-1]
        return self.smooth(line)

    def straighten(self, trace, cost, size):
        """升目の8方向にしか進めない道筋から、まっすぐ進める所をまっすぐにした折れ線の角を返す。"""
        at = np.unique(np.linspace(0, len(trace) - 1, min(len(trace), 160)).astype(int))
        nodes = trace[at].astype(float)
        best, before, direct = np.full(len(nodes), np.inf), np.zeros(len(nodes), int), np.ones(len(nodes), bool)
        best[0] = 0
        for i in range(len(nodes) - 1):
            for j in range(i + 1, len(nodes)):
                if j == i + 1:  # 隣までは元の道筋どおりにも進める（湾の出口などで角を切って陸に上がらないように）
                    piece = trace[at[i]:at[j] + 1]
                    moves = np.hypot(*(np.diff(piece, axis=0) * size).T)
                    total = best[i] + (moves * (cost[piece[1:, 0], piece[1:, 1]] + cost[piece[:-1, 0], piece[:-1, 1]]) / 2).sum()
                    if total < best[j]:
                        best[j], before[j], direct[j] = total, i, False
                gap = nodes[j] - nodes[i]
                length = math.hypot(gap[0] * size[0], gap[1] * size[1])
                if best[i] + length >= best[j]:
                    continue
                along = (nodes[i] + gap * np.linspace(0, 1, int(np.abs(gap).max()) + 2)[:, None] + 0.5).astype(int)
                total = best[i] + length * cost[along[:, 0], along[:, 1]].mean()
                if total < best[j]:
                    best[j], before[j], direct[j] = total, i, True
        corners, j = [nodes[-1]], len(nodes) - 1
        while j:
            i = before[j]
            corners += [nodes[i]] if direct[j] else list(trace[at[i]:at[j]][::-1].astype(float))
            j = i
        return corners[::-1]

    def on_land(self, line):
        rows = np.clip(((NORTH - line[:, 1]) * CELLS).astype(int), 0, SHAPE[0] - 1)
        cols = np.clip(((line[:, 0] - WEST) * CELLS).astype(int), 0, SHAPE[1] - 1)
        return self.land[rows, cols] > 0

    def smooth(self, line):
        """角を移動平均で丸める。小さく丸めたものから順に試し、陸に触れる所はその前の線を残す。両端は動かさない。"""
        n = len(line)
        if n < 4:
            return line
        i = np.arange(n)
        sums = np.vstack([[0, 0], np.cumsum(line, 0)])
        out = line
        for reach in (3, 10, 30, 90):
            if reach > n // 8:
                break
            r = np.minimum(np.minimum(i, n - 1 - i), reach)
            rounder = (sums[i + r + 1] - sums[i - r]) / (2 * r + 1)[:, None]
            touched = self.on_land(rounder) & ~self.on_land(out)
            for _ in range(4):
                keep = ndimage.binary_dilation(touched, iterations=reach) if touched.any() else touched
                keep = np.clip(ndimage.gaussian_filter1d(keep.astype(float), reach / 3) * 1.3, 0, 1)[:, None]
                mixed = rounder * (1 - keep) + out * keep
                again = self.on_land(mixed) & ~self.on_land(out)
                if not again.any():
                    out = mixed
                    break
                touched = touched | ndimage.binary_dilation(again, iterations=reach)
        return np.array(shapely.LineString(out).simplify(0.0006 if n > 150 else 0.0003).coords)

    def km_on_land(self, line):
        total = 0
        for a, b in zip(line, line[1:]):
            steps = (np.arange(max(1, int(np.abs(b - a).max() * CELLS))) + 0.5)[:, None]
            total += self.on_land(a + (b - a) * steps / len(steps)).mean() * km(a, b)
        return total


def km(a, b):
    return 111.195 * math.hypot((b[0] - a[0]) * math.cos(math.radians((a[1] + b[1]) / 2)), b[1] - a[1])
