"""都営バスの道順と平日の時刻表から data/buses/tokyo.json を作る。本数の多い路線だけを選ぶ。"""
import collections
import gzip
import json
import os
import re

import common
from common import RAW, Line, cumulative, project_sequence, simplify, write

MIN_TRIPS = 100  # 平日1日の便数（往復の合計）がこれ以上の路線を走らせる
CREDIT = {"ja": "都営バス: 東京都交通局・公共交通オープンデータ協議会 CC BY 4.0",
          "en": "Toei Bus: Tokyo Metropolitan Bureau of Transportation / ODPT, CC BY 4.0",
          "url": "https://ckan.odpt.org/dataset/b_bus_gtfs_jp-toei"}


def load(name):
    with gzip.open(f"{RAW}/toei-bus/{name}.json.gz", "rt", encoding="utf-8") as f:
        return json.load(f)


def base(route):
    """甲・乙や出入庫便などの枝分かれを、もとの路線番号にまとめる。"""
    return re.sub(r"([甲乙丙丁]|出入|－\d+)+$", "", route)


def seconds(times):
    out = []
    for t in times:
        s = int(t[:2]) * 3600 + int(t[3:5]) * 60
        if s < (4 * 3600 if not out else out[-1] - 12 * 3600):
            s += 24 * 3600  # 深夜0時をまたぐ便
        out.append(s)
    return out


def smooth(sec, pos):
    """時刻表は分単位で、そのままだと停留所ごとに速さが極端に変わる。
    書かれた「分」の中（0〜59秒）で時刻をずらし、速さをなだらかにする。始発は0秒、終点は30秒とする。"""
    x = [s + 30 for s in sec]
    x[0] = sec[0]
    for _ in range(60):
        for i in range(1, len(x) - 1):
            t = x[i - 1] + (x[i + 1] - x[i - 1]) * (pos[i] - pos[i - 1]) / (pos[i + 1] - pos[i - 1])
            x[i] = min(sec[i] + 59, max(sec[i], t))
    return [round(t) for t in x]


def toei_bus():
    poles, routes, timetable = load("poles"), load("routes"), load("weekday")["trips"]
    count = collections.Counter()
    for k, trips in timetable.items():
        count[base(routes[k]["route"])] += len(trips)
    chosen = {r for r, n in count.items() if n >= MIN_TRIPS}
    ln = Line("timetable")
    ln.draw_tol = 0
    off, skipped, shape_of = [], 0, {}
    for k, trips in timetable.items():
        r = routes[k]
        if not trips or not r["path"] or base(r["route"]) not in chosen:
            continue
        path = simplify([tuple(p) for p in r["path"]], 4)
        cum = cumulative(path)
        shape = shape_of.setdefault(tuple(path), len(ln.shapes))
        if shape == len(ln.shapes):
            ln.shapes.append(path)
        where = {}
        for t in trips:
            names = tuple(n for n, _ in t)
            if names not in where:
                fit = project_sequence(path, cum, [poles[n] for n in names])
                ok = fit and all(b - a >= 1 for a, b in zip(fit[0], fit[0][1:]))
                where[names] = fit[0] if ok else None
                off.append((round(fit[1]) if fit else None, ok, r["route"], k))
            pos, sec = where[names], seconds([s for _, s in t])
            if pos is None or sec[-1] <= sec[0]:
                skipped += 1
                continue
            stops = [round(x) for x in pos]
            rel = [s - sec[0] for s in smooth(sec, pos)]
            ln.add([shape, stops, rel, rel], sec[0])
    print(len(chosen), "路線", len(ln.shapes), "経路", sum(map(len, ln.trips.values())), "便", len(ln.patterns), "通りの所要時間")
    print("使えなかった便", skipped, [o for o in off if not o[1]])
    print("停留所と道順のずれが大きい経路", sorted((o for o in off if o[0] and o[0] > 25), key=lambda o: -o[0])[:10])
    print(" ".join(f"{r}:{count[r]}" for r in sorted(chosen, key=lambda r: -count[r])))
    return ln


if __name__ == "__main__":
    write("tokyo", [CREDIT], {"toei_bus": toei_bus()}, os.path.join(common.OUT, "..", "buses"))
