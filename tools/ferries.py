"""data/ferries/japan.json を作る: 全国のフェリー・旅客船の道筋と、1日の便。

航路、便数、時刻は tools/ferry_routes.py の一覧から。道筋は tools/sea.py が陸を避けて探した推定。
"""
import json
import os
from concurrent.futures import ProcessPoolExecutor

from ferry_routes import GROUPS, PORTS, ROUTES, VIA
from sea import Sea, km

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "ferries", "japan.json")
DAY = 86400
WINDOW = (4 * 3600, 27 * 3600)   # 画面の時計が動く範囲（app.js の timeSlider と同じ）
STAY = 300                       # 途中の港の停泊時間が分からないときの長さ（秒）


def seconds(text):
    h, m = text.split(":")
    return int(h) * 3600 + int(m) * 60


def timed(text):
    """"19:00 16:40/19:40 11:00" を (出発, [港ごとの着], [港ごとの発]) に直す。着と発は出発からの秒数。"""
    arr, dep, last = [], [], None
    for stop in text.split():
        pair = []
        for t in map(seconds, stop.split("/")):
            while last is not None and t < last:
                t += DAY
            last = t
            pair.append(t)
        arr.append(pair[0])
        dep.append(pair[-1])
    if len(arr) == 2 and arr[1] == arr[0]:  # ちょうど24時間の便
        arr[1] = dep[1] = arr[0] + DAY
    return arr[0], [t - arr[0] for t in arr], [t - arr[0] for t in dep]


def spread(count, minutes, first, last, stops):
    """便数だけが分かる航路。始発から終発までを等間隔とみなし、途中の港の時刻は距離から求める。"""
    first, last = seconds(first), seconds(last)
    legs = [b - a for a, b in zip(stops, stops[1:])]
    sailing = minutes * 60 - STAY * (len(legs) - 1)
    arr, dep = [0], [0]
    for leg in legs:
        arr.append(round(dep[-1] + sailing * leg / sum(legs)))
        dep.append(arr[-1] + STAY)
    dep[-1] = arr[-1]
    for i in range(count):
        yield round((first + (last - first) * i / max(1, count - 1)) / 60) * 60, arr, dep


def find_path(points):
    return Sea().route(points)


def main():
    sea = Sea()
    names = list(dict.fromkeys(p for r in ROUTES for p in r[3]))
    where = {n: sea.harbour(PORTS[n][1:]) for n in names}
    warn = [f"港の位置を {km(where[n], PORTS[n][1:]):.1f}km 直した: {n}" for n in names if km(where[n], PORTS[n][1:]) > 1]
    routes, estimated = [], []
    ids = [g[0] for g in GROUPS]
    pairs = list(dict.fromkeys(min((a, b), (b, a), key=lambda p: p not in VIA) if (a, b) in VIA or (b, a) in VIA else tuple(sorted((a, b)))
                               for r in ROUTES for a, b in zip(r[3], r[3][1:])))
    with ProcessPoolExecutor(4) as pool:
        legs = dict(zip(pairs, pool.map(find_path, [[where[a], *VIA.get((a, b), []), where[b]] for a, b in pairs])))

    def leg(a, b):
        return legs[a, b] if (a, b) in legs else legs[b, a][::-1]

    for group, kind, operator, ports, days, go, back in ROUTES:
        path, stops, total = [list(where[ports[0]])], [[names.index(ports[0]), 0]], [0]
        for a, b in zip(ports, ports[1:]):
            line = leg(a, b)
            path += [[round(float(x), 4), round(float(y), 4)] for x, y in line[1:]]
            stops.append([names.index(b), len(path) - 1])
            total.append(total[-1] + sum(km(p, q) for p, q in zip(line, line[1:])))
            on_land = sea.km_on_land(line)
            if on_land > 0.3:
                warn.append(f"陸の上 {on_land:.1f}km: {a}-{b}")

        sailings, sample = [], None
        for way, plan in ((1, go), (-1, back)):
            along = total if way == 1 else [total[-1] - t for t in reversed(total)]
            if isinstance(plan, tuple):
                estimated.append("-".join(ports))
                runs = list(spread(*plan, along))
            else:
                runs = [timed(t) for t in plan]
            sample = sample or (len(runs), runs[0][1][-1])
            for start, arr, dep in runs:
                for a, b, x, y in zip(along, along[1:], dep, arr[1:]):
                    speed = (b - a) / ((y - x) / 3600)
                    if not (12 if kind in ("ferry", "small") else 25) < speed < (48 if kind in ("ferry", "small") else 60 if kind == "large" else 90):
                        warn.append(f"速さ {speed:.0f}km/h: {'-'.join(ports)} {kind} {way}")
                # 夜をまたぐ便は、前の日に出た船も海の上にいる。毎日は出ない航路では、向きごとに1日分だけ動かす
                for day in ((-1 if way == 1 else 0,) if days < 5 and arr[-1] > DAY else (-2, -1, 0, 1)):
                    at = start + day * DAY
                    if at < WINDOW[1] and at + arr[-1] > WINDOW[0]:
                        sailings.append([way, at, arr, dep])
        routes.append({"group": ids.index(group), "kind": kind, "operator": operator, "daily": round(sample[0] * days / 7, 2),
                       "minutes": round(sample[1] / 60), "stops": stops, "path": path, "sailings": sailings})

    out = {
        "credits": [{"ja": "国土数値情報（行政区域データ）（国土交通省）をもとに船の道筋を推定", "en": "Ferry paths: estimated from MLIT National Land Numerical Information (coastlines)",
                     "url": "https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N03-2024.html"}],
        "groups": [{"id": i, "nameJa": ja, "nameEn": en} for i, ja, en in GROUPS],
        "ports": [[n, PORTS[n][0], *where[n]] for n in names],
        "routes": routes,
    }
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        f.write("{\n" + ",\n".join(
            f'"{k}":[\n' + ",\n".join(json.dumps(x, ensure_ascii=False, separators=(",", ":")) for x in v) + "\n]" for k, v in out.items()) + "\n}\n")
    print(f"{len(names)}港 {len(routes)}航路 {sum(len(r['sailings']) for r in routes)}便 {os.path.getsize(OUT) / 1024:.0f}KB")
    print("出発時刻が推定の航路:", len(set(estimated)))
    print("\n".join(dict.fromkeys(warn)))


if __name__ == "__main__":
    main()
