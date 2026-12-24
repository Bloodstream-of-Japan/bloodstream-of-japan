"""Overture Maps（OpenStreetMap由来）から4地域の船の航路の線を取り出して RAW/osm-overture/ferry_lines.json.gz に保存する。要 pyarrow。"""
import gzip
import json
import os
import struct
from concurrent.futures import ThreadPoolExecutor

import pyarrow.compute as pc
import pyarrow.fs as fs
import pyarrow.parquet as pq

from common import RAW

SEGMENTS = "overturemaps-us-west-2/release/2026-12-16.0/theme=transportation/type=segment/"
BOXES = {"tokyo": (139.3, 34.9, 140.3, 36.0), "kansai": (134.5, 33.9, 136.1, 35.3),
         "london": (-0.56, 51.1, 0.6, 51.8), "ny": (-74.4, 40.35, -73.4, 41.1)}
s3 = fs.S3FileSystem(anonymous=True, region="us-west-2", proxy_options=os.environ.get("HTTPS_PROXY"))


def groups(path):
    """範囲に重なる行のまとまりだけを選ぶ。"""
    meta = pq.ParquetFile(s3.open_input_file(path)).metadata
    column = {meta.schema.column(i).path: i for i in range(meta.num_columns)}
    for g in range(meta.num_row_groups):
        xmin, xmax, ymin, ymax = (meta.row_group(g).column(column["bbox." + k]).statistics for k in ("xmin", "xmax", "ymin", "ymax"))
        if any(xmin.min <= c and xmax.max >= a and ymin.min <= d and ymax.max >= b for a, b, c, d in BOXES.values()):
            yield path, g


def points(wkb):
    order = "<" if wkb[0] == 1 else ">"
    n = struct.unpack(order + "I", wkb[5:9])[0]
    v = struct.unpack(f"{order}{2 * n}d", wkb[9:9 + 16 * n])
    return [[round(v[i], 6), round(v[i + 1], 6)] for i in range(0, 2 * n, 2)]


def read(job):
    path, g = job
    table = pq.ParquetFile(s3.open_input_file(path)).read_row_group(g, columns=["subtype", "names", "geometry", "bbox", "routes"])
    found = []
    for r in table.filter(pc.equal(table["subtype"], "water")).to_pylist():
        x = r["bbox"]
        for name, (a, b, c, d) in BOXES.items():
            if x["xmin"] <= c and x["xmax"] >= a and x["ymin"] <= d and x["ymax"] >= b:
                found.append((name, {"n": (r["names"] or {}).get("primary"), "g": points(r["geometry"])}))
    return found


if __name__ == "__main__":
    files = [f.path for f in s3.get_file_info(fs.FileSelector(SEGMENTS)) if f.is_file]
    out = {k: [] for k in BOXES}
    with ThreadPoolExecutor(24) as pool:
        jobs = [j for found in pool.map(lambda p: list(groups(p)), files) for j in found]
    with ThreadPoolExecutor(8) as pool:
        for found in pool.map(read, jobs):
            for name, line in found:
                out[name].append(line)
    os.makedirs(f"{RAW}/osm-overture", exist_ok=True)
    with gzip.open(f"{RAW}/osm-overture/ferry_lines.json.gz", "wt") as f:
        json.dump(out, f, ensure_ascii=False)
    print({k: len(v) for k, v in out.items()})
