"""ロンドンとニューヨークのバスのデータを作る。どちらも本物の道順と平日の時刻表。
data/buses/london.json: TfL（tools/fetch_london_bus.py で取得）
data/buses/ny.json: MTA の GTFS（https://rrgtfsfeeds.s3.amazonaws.com/ の gtfs_m, b, bx, q, si, busco を RAW/mta-bus に置く）
使い方: python3 tools/buses_overseas.py [london|ny]"""
import collections
import csv
import gzip
import io
import json
import os
import sys
import zipfile
from concurrent.futures import ProcessPoolExecutor

import common
from buses import encode, smooth
from common import RAW, cumulative, dist, project_sequence, simplify

NY_DATE, NY_DAY = "20261118", "wednesday"  # 学校のある普通の水曜日
MAX_OFF = 60  # 停留所と道順のずれの平均がこれより大きい便は使わない(m)


class Buses:
    """{shapes: [道順], paths: [[道順の番号, 停留所の位置(m)の差分]], patterns: [[pathsの番号, 所要時間(秒)の差分]], trips: [[patternsの番号, 発車時刻(秒)の差分]]}"""

    def __init__(self):
        self.shapes, self.paths, self.patterns, self.trips = {}, {}, {}, collections.defaultdict(list)

    def add(self, path, stops, times, start):
        s = self.shapes.setdefault(encode(path), len(self.shapes))
        p = self.paths.setdefault((s, tuple(stops)), len(self.paths))
        self.trips[self.patterns.setdefault((p, tuple(times)), len(self.patterns))].append(start)

    def dump(self):
        delta = lambda v: [v[0]] + [b - a for a, b in zip(v, v[1:])]
        return {"shapes": list(self.shapes), "paths": [[s, delta(v)] for s, v in self.paths],
                "patterns": [[p, delta(v)] for p, v in self.patterns], "trips": [[k, *delta(sorted(v))] for k, v in sorted(self.trips.items())]}


def fit(job):
    """停留所の並びを、候補の道順のうちいちばん合うものに載せる。戻り値 (道順, 停留所の位置, ずれ)"""
    paths, pts = job
    best = None
    for path in paths:
        got = project_sequence(path, cumulative(path), pts)
        if got and all(b - a >= 1 for a, b in zip(got[0], got[0][1:])) and (best is None or got[1] < best[2]):
            best = path, [round(x) for x in got[0]], got[1]
    return best


def fit_all(jobs):
    with ProcessPoolExecutor() as e:
        return dict(zip(jobs, e.map(fit, jobs.values(), chunksize=8)))


def london():
    def load(name):
        with gzip.open(f"{RAW}/tfl-bus/{name}.json.gz", "rt", encoding="utf-8") as f:
            return json.load(f)

    geometry, stops = load("geometry"), load("stops")
    shapes = {k: [simplify([tuple(p) for p in run], 4) for run in v.values() if len(run) > 1] for k, v in geometry.items()}
    jobs, trips = {}, {}
    for line, _, origin, rows in load("timetable"):
        for r in rows:
            for leg, minutes in r["trips"]:
                ids, times = [origin], [0]
                for stop, t in r["legs"][leg]:
                    if stop != ids[-1] and stop in stops:
                        ids.append(stop)
                        times.append(round(t * 60))
                k = (line, tuple(ids))
                if len(ids) < 2 or origin not in stops:
                    continue
                jobs.setdefault(k, (shapes.get(line.upper(), []), [stops[i] for i in ids]))
                start = minutes % 1440 * 60
                trips[k, start + 86400 if start < 4 * 3600 else start] = times  # 同じ便が2回載っていても1便にする
    placed, out, lost = fit_all(jobs), Buses(), collections.Counter()
    for (k, start), times in trips.items():
        got = placed[k]
        if not got or got[2] > MAX_OFF or times[-1] <= 0:
            lost[k[0]] += 1
            continue
        out.add(got[0], got[1], smooth(times, got[1]), start)
    return out, len(trips), lost


def ny():
    rows = lambda z, n: csv.DictReader(io.TextIOWrapper(z.open(n + ".txt"), encoding="utf-8-sig"))
    sec = lambda t: sum(int(x) * m for x, m in zip(t.split(":"), (3600, 60, 1)))
    out, total, lost = Buses(), 0, collections.Counter()
    for name in ("m", "b", "bx", "q", "si", "busco"):
        z = zipfile.ZipFile(f"{RAW}/mta-bus/gtfs_{name}.zip")
        days = {c["service_id"] for c in rows(z, "calendar") if c[NY_DAY] == "1" and c["start_date"] <= NY_DATE <= c["end_date"]}
        for c in rows(z, "calendar_dates"):
            if c["date"] == NY_DATE:
                (days.add if c["exception_type"] == "1" else days.discard)(c["service_id"])
        trips = {t["trip_id"]: t for t in rows(z, "trips") if t["service_id"] in days}
        stops = {s["stop_id"]: (float(s["stop_lon"]), float(s["stop_lat"])) for s in rows(z, "stops")}
        shapes, times = collections.defaultdict(list), collections.defaultdict(list)
        for x in rows(z, "shapes"):
            shapes[x["shape_id"]].append((int(x["shape_pt_sequence"]), (float(x["shape_pt_lon"]), float(x["shape_pt_lat"]))))
        shapes = {k: simplify([p for _, p in sorted(v)], 4) for k, v in shapes.items()}
        for x in rows(z, "stop_times"):
            if x["trip_id"] in trips:
                times[x["trip_id"]].append((int(x["stop_sequence"]), x["stop_id"], sec(x["arrival_time"])))
        key = {t: (trips[t]["shape_id"], tuple(x[1] for x in sorted(v))) for t, v in times.items()}
        placed = fit_all({k: ([shapes[k[0]]], [stops[i] for i in k[1]]) for k in set(key.values())})
        total += len(trips)
        for t, k in sorted(key.items()):
            got, at = placed[k], [x[2] for x in sorted(times[t])]
            if not got or got[2] > MAX_OFF:
                lost[trips[t]["route_id"]] += 1
                continue
            out.add(got[0], got[1], [a - at[0] for a in at], at[0] + 86400 if at[0] < 4 * 3600 else at[0])
    return out, total, lost


if __name__ == "__main__":
    for region, make in (("london", london), ("ny", ny)):
        if sys.argv[1:] and region not in sys.argv[1:]:
            continue
        got, total, lost = make()
        data = got.dump()
        path = os.path.join(common.OUT, "..", "buses", region + ".json")
        with open(path, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
        runs = [(s, s + k[1][-1]) for k, i in got.patterns.items() for s in got.trips[i]]
        speeds = sorted((b - a) / max(1, u - t) * 3.6 for (p, times), pos in ((k, list(got.paths)[k[0]][1]) for k in got.patterns)
                        for a, b, t, u in zip(pos, pos[1:], times, times[1:]))
        print(region, total, "便のうち", len(runs), "便", {k: len(v) for k, v in data.items()}, "%.2f MB" % (os.path.getsize(path) / 1e6),
              "gz %.2f MB" % (len(gzip.compress(open(path, "rb").read())) / 1e6))
        print("  載せられなかった便", sum(lost.values()), lost.most_common(12))
        print("  走っている台数", {h: sum(a <= h * 3600 <= b for a, b in runs) for h in (5, 8, 12, 15, 17, 18, 23)},
              "停留所間の速さ(km/h) 中央 %.0f 99%% %.0f 最大 %.0f" % (speeds[len(speeds) // 2], speeds[len(speeds) * 99 // 100], speeds[-1]))
