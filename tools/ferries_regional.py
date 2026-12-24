"""data/ferries/{tokyo,kansai,london,ny}.json を作る: 各地域のページで走らせる船。

道筋は OpenStreetMap（Overture Maps、tools/fetch_ferry_lines.py）の航路の線をたどる。
  東京・関西  大きな船は tools/ferries.py が作った全国の航路から。水上バスや渡船は tools/ferry_routes_regional.py の一覧から
  ロンドン    TfL の平日の時刻表（tools/fetch_london_river.py）
  ニューヨーク tools/ferry_routes_regional.py と tools/ferries_ny.py
"""
import collections
import glob
import gzip
import json
import math
import os
import sys

from common import RAW, Graph, cumulative, dist, project, simplify
from ferries import seconds, spread, timed
from ferry_routes_regional import CLIP, GROUPS, LINKS, PORTS, ROUTES, VIA

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "ferries")
JAPAN = json.load(open(os.path.join(OUT, "japan.json"), encoding="utf-8"))
OSM = {"ja": "船の道筋: © OpenStreetMap contributors / Overture Maps Foundation（ODbL）", "en": "Ferry paths: © OpenStreetMap contributors / Overture Maps Foundation (ODbL)",
       "url": "https://www.openstreetmap.org/copyright"}
TFL = {"ja": "テムズ川の船: Powered by TfL Open Data", "en": "River boats: Powered by TfL Open Data",
       "url": "https://tfl.gov.uk/corporate/terms-and-conditions/transport-data-service"}
WINDOW = (4 * 3600, 27 * 3600)


class Water:
    """航路の線の網。港から港へ、線をたどった道筋を返す。"""

    def __init__(self, region):
        with gzip.open(f"{RAW}/osm-overture/ferry_lines.json.gz", "rt") as f:
            lines = json.load(f)[region]
        self.graph = Graph()
        for line in [x["g"] for x in lines] + LINKS.get(region, []):
            fine = [tuple(line[0])]
            for a, b in zip(line, line[1:]):
                n = max(1, math.ceil(dist(a, b) / 60)) if dist(a, b) < 30000 else 1
                fine += [(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n) if i < n else tuple(b) for i in range(1, n + 1)]
            self.graph.add(fine)
        self.graph.index()
        self.graph.stitch(120)

    def path(self, points, reach=400):
        """points を順に通る線と、それぞれの線上の番号。線がなければ None。"""
        layers = [{n: 8 * d for d, n in self.graph.nearest(p, reach, 400)} for p in points]
        if not all(layers):
            return None
        line, stops = [], [0]
        for a, b in zip(layers, layers[1:]):
            start = {line[-1]: 0} if line else a
            part = self.graph.route([start, b])
            if not part or len(part) < 2:
                return None
            line += part[1 if line else 0:]
            stops.append(len(line) - 1)
        return line, stops


def thin(line, stops, tolerance):
    """港の点を残したまま、線の点を間引く。"""
    path, at = [line[stops[0]]], [0]
    for a, b in zip(stops, stops[1:]):
        path += simplify(line[a:b + 1], tolerance)[1:]
        at.append(len(path) - 1)
    return [[round(x, 5), round(y, 5)] for x, y in path], at


def clip(region, route, path, stops):
    """範囲の外へ出ていく長い航路を、範囲の中だけに切る。端では時刻も切った所を通る時刻にする。"""
    west, south, east, north = CLIP[region]
    inside = [west < x < east and south < y < north for x, y in path]
    runs, i = [], 0
    while i < len(path):
        j = i
        while j + 1 < len(path) and inside[j + 1] == inside[i]:
            j += 1
        if inside[i]:
            runs.append((max(0, i - 1), min(len(path) - 1, j + 1)))
        i = j + 1
    if not runs:
        return None
    a, b = max(runs, key=lambda r: r[1] - r[0])
    if (a, b) == (0, len(path) - 1):
        return {**route, "path": path, "stops": stops}
    cum = cumulative(path)
    marks = sorted({a, b} | {s for _, s in stops if a < s < b})
    sailings = []
    for way, start, arr, dep in route["sailings"]:
        n = len(stops)

        def when(index, times):
            """道筋の番号 index を通る時刻（出発からの秒数）"""
            for k in range(n):
                if stops[k][1] == index:
                    return times[k if way == 1 else n - 1 - k]
            k = next(k for k in range(n - 1) if stops[k][1] < index < stops[k + 1][1])
            f = (cum[index] - cum[stops[k][1]]) / (cum[stops[k + 1][1]] - cum[stops[k][1]])
            if way == 1:
                return dep[k] + (arr[k + 1] - dep[k]) * f
            return dep[n - 2 - k] + (arr[n - 1 - k] - dep[n - 2 - k]) * (1 - f)

        order = marks if way == 1 else marks[::-1]
        came, left = [when(m, arr) for m in order], [when(m, dep) for m in order]
        begin = left[0]
        at = round(start + begin)
        came, left = [max(0, round(t - begin)) for t in came], [max(0, round(t - begin)) for t in left]
        left[-1] = came[-1]
        if at < WINDOW[1] and at + came[-1] > WINDOW[0]:
            sailings.append([way, at, came, left])
    port = {s: p for p, s in stops}
    return {**route, "path": path[a:b + 1], "stops": [[port.get(m, stops[0][0]), m - a] for m in marks],
            "ports": [p for p, _ in stops], "sailings": sailings}


def from_japan(region, water):
    """全国の航路のうち、範囲に入る船。OpenStreetMap に同じ航路の線があれば、そちらの細かい線に差し替える。"""
    west, south, east, north = CLIP[region]
    for route in JAPAN["routes"]:
        path = [tuple(p) for p in route["path"]]
        if not any(west < x < east and south < y < north for x, y in path):
            continue
        stops = route["stops"]
        found = water.path([path[s] for _, s in stops], 1500)
        source = "陸を避けた推定"
        if found and cumulative(found[0])[-1] < cumulative(path)[-1] * 1.25:
            path, at = thin(*found, 25)
            stops = [[p, i] for (p, _), i in zip(stops, at)]
            source = "OSM"
        got = clip(region, route, path, stops)
        if got and got["sailings"]:
            names = "-".join(JAPAN["ports"][p][0] for p, _ in route["stops"])
            print(f"  {names}: {source} {len(got['sailings'])}便")
            yield {**got, "group": 0, "names": JAPAN["ports"]}


def from_list(region, water):
    """tools/ferry_routes_regional.py の一覧の航路。"""
    index = {n: i for i, n in enumerate(PORTS[region])}
    ports = [[n, en, x, y] for n, (en, x, y) in PORTS[region].items()]
    for group, kind, operator, names, days, go, back in ROUTES[region]:
        via = VIA.get(tuple(names))
        points = via or [PORTS[region][n][1:] for n in names]
        found = water.path(points)
        assert found, ("航路の線がない", names)
        line, at = found
        if via:
            at = [at[k] for k in (points.index(PORTS[region][n][1:]) for n in names)]
        path, at = thin(line, at, 4)
        along = [cumulative(path)[i] for i in at]
        sailings, sample = [], None
        for way, plan in ((1, go), (-1, back)):
            here = along if way == 1 else [along[-1] - x for x in reversed(along)]
            for start, arr, dep in (spread(*plan, here) if isinstance(plan, tuple) else map(timed, plan)):
                sample = sample or arr[-1]
                if start < WINDOW[0]:
                    start += 86400
                sailings.append([way, start, arr, dep])
                for a, b, x, y in zip(here, here[1:], dep, arr[1:]):
                    speed = (b - a) / (y - x) * 3.6
                    if not 2 < speed < 75:
                        print(f"  速さ {speed:.0f}km/h: {'-'.join(names)} {way}")
        count = max(sum(s[0] == way for s in sailings) for way in (1, -1))
        yield {"group": group, "kind": kind, "operator": operator, "daily": round(count * days / 7, 2), "minutes": round(sample / 60),
               "ramp": 40, "stops": [[index[n], i] for n, i in zip(names, at)], "path": path, "sailings": sailings, "names": ports}


def river_trips():
    """TfL の各桟橋の時刻表から便を組み立てる。{(路線, 停まる桟橋の並び): [[桟橋ごとの時刻(分)], ...]}

    時刻表は「その桟橋から先」しか載っていないので、手前の桟橋の便の続きは除き、始発の桟橋からの便だけを残す。
    """
    names, runs = {}, collections.defaultdict(list)
    for f in glob.glob(f"{RAW}/tfl-river/stops_*.json"):
        names.update({k: (v[0], v[1], v[2]) for k, v in json.load(open(f)).items()})
    for f in sorted(glob.glob(f"{RAW}/tfl-river/tt_*.json")):
        line, way, pier = os.path.basename(f)[3:-5].rsplit("_", 2)
        for r in json.load(open(f)).get("timetable", {}).get("routes", []):
            ahead = {str(i["id"]): i["intervals"] for i in r["stationIntervals"]}
            for s in r["schedules"]:
                if s["name"] not in ("Daily", "Monday to Friday", "Monday - Friday"):
                    continue
                for j in s["knownJourneys"]:
                    t = int(j["hour"]) * 60 + int(j["minute"])
                    if t < 240:
                        t += 1440
                    runs[line, way].append([(pier, t)] + [(x["stopId"], t + x["timeToArrival"]) for x in ahead[str(j["intervalId"])]])
    trips = collections.defaultdict(list)
    for (line, way), found in runs.items():
        kept = []
        for run in sorted(found, key=len, reverse=True):
            pier, t = run[0]
            follow = run[1][0]
            if any(p == pier and q == follow and abs(u - t) <= 4 for v in kept for (p, u), (q, _) in zip(v, v[1:])):
                continue
            kept.append(run)
        for run in kept:
            trips[line, tuple(p for p, _ in run)].append([t for _, t in run])
        print(f"  {line} {way}: {len(found)}件から{len(kept)}便")
    return names, trips


PIERS = {
    "Barking Riverside": "バーキング・リバーサイド", "Woolwich Arsenal": "ウーリッジ・アーセナル", "Royal Wharf": "ロイヤル・ワーフ", "North Greenwich": "ノース・グリニッジ",
    "Greenwich": "グリニッジ", "Greenland Surrey Quays": "グリーンランド・サリーキーズ", "Canary Wharf": "カナリーワーフ", "Tower": "タワー", "London Bridge City": "ロンドンブリッジ・シティ",
    "Bankside": "バンクサイド", "Embankment": "エンバンクメント", "Westminster": "ウェストミンスター", "Masthouse Terrace": "マストハウス・テラス", "Blackfriars": "ブラックフライアーズ",
    "Battersea Power Station": "バタシー発電所", "Millbank": "ミルバンク", "Vauxhall St George Wharf": "ヴォクソール", "London Eye Waterloo": "ロンドンアイ・ウォータールー",
    "Rotherhithe": "ロザーハイズ", "Cadogan": "カドガン", "Chelsea Harbour": "チェルシー・ハーバー", "St Mary’s Wandsworth": "セントメアリーズ・ワンズワース",
    "Wandsworth Riverside Quarter": "ワンズワース・リバーサイド", "Putney": "パトニー", "Woolwich North": "ウーリッジ北岸", "Woolwich South": "ウーリッジ南岸",
}


def london(water):
    names, trips = river_trips()
    title = lambda n: n.replace(" Pier", "").replace(" Ferry", "")
    order = sorted(names)
    ports = [[PIERS[title(names[p][0])], title(names[p][0]), names[p][1], names[p][2]] for p in order]
    daily = collections.Counter()
    for (line, stops), runs in trips.items():
        daily[line, frozenset((stops[0], stops[-1]))] += len(runs)
    for (line, stops), runs in sorted(trips.items()):
        found = water.path([names[p][1:] for p in stops])
        assert found, [names[p][0] for p in stops]
        path, at = thin(*found, 4)
        sailings = []
        for times in runs:
            start = round(times[0] * 60)
            arr = [round((t - times[0]) * 60) for t in times]
            dep = [t + (35 if 0 < i < len(arr) - 1 else 0) for i, t in enumerate(arr)]
            sailings.append([1, start, arr, dep])
        woolwich = line == "woolwich-ferry"
        yield {"group": 1 if woolwich or line == "rb4" else 0, "kind": "ferry" if woolwich else "small" if line == "rb4" else "fast",
               "operator": ["ウーリッジ・フェリー（TfL）", "Woolwich Ferry (TfL)"] if woolwich else [f"テムズ・クリッパーズ {line.upper()}", f"Uber Boat by Thames Clippers {line.upper()}"],
               "daily": max(1, round(daily[line, frozenset((stops[0], stops[-1]))] / 2)), "minutes": round(sailings[0][2][-1] / 60), "ramp": 40,
               "stops": [[order.index(p), i] for p, i in zip(stops, at)], "path": path, "sailings": sailings, "names": ports}


def choose_lines(routes):
    """停まる港だけが違う便が同じ所を何本も通るので、線は重ならないように長いものから選んで描く。"""
    seen = set()
    for route in sorted(routes, key=lambda r: -cumulative(r["path"])[-1]):
        line = route["path"]
        cells = {(round(x + (u - x) * k / 8, 3), round(y + (v - y) * k / 8, 3)) for (x, y), (u, v) in zip(line, line[1:]) for k in range(9)}
        near = {(round(x + i / 1000, 3), round(y + j / 1000, 3)) for x, y in cells for i in (-1, 0, 1) for j in (-1, 0, 1)}
        if len(cells & seen) > 0.8 * len(cells):
            route["draw"] = False
        else:
            seen |= near


def write(region, routes, credits):
    ports, out = [], []
    for route in routes:
        names = route.pop("names")

        def port(i):
            if names[i] not in ports:
                ports.append(names[i])
            return ports.index(names[i])

        route["stops"] = [[port(p), i] for p, i in route["stops"]]
        if "ports" in route:
            route["ports"] = [port(p) for p in route["ports"]]
        out.append(route)
    choose_lines(out)
    data = {"credits": credits, "groups": [{"id": i, "nameJa": ja, "nameEn": en} for i, ja, en in GROUPS[region]], "ports": ports, "routes": out}
    file = os.path.join(OUT, f"{region}.json")
    with open(file, "w", encoding="utf-8") as f:
        f.write("{\n" + ",\n".join(
            f'"{k}":[\n' + ",\n".join(json.dumps(x, ensure_ascii=False, separators=(",", ":")) for x in v) + "\n]" for k, v in data.items()) + "\n}\n")
    at = [sum(s[1] <= h * 3600 <= s[1] + s[2][-1] for r in out for s in r["sailings"]) for h in (8, 12, 18)]
    print(f"{region}: {len(ports)}港 {len(out)}航路 {sum(len(r['sailings']) for r in out)}便 {os.path.getsize(file) / 1024:.0f}KB 8時/12時/18時の船 {at}")


if __name__ == "__main__":
    for region in sys.argv[1:] or ["tokyo", "kansai", "london", "ny"]:
        print(region)
        water = Water(region)
        if region == "london":
            write(region, london(water), [TFL, OSM])
        elif region == "ny":
            from ferries_ny import CREDITS, routes
            write(region, [*routes(water, thin), *from_list(region, water)], [*CREDITS, OSM])
        else:
            coast = JAPAN["credits"]
            write(region, [*from_japan(region, water), *from_list(region, water)], [*coast, OSM])
