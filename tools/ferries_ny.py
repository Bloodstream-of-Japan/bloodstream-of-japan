"""NYCフェリーの船。tools/ferries_regional.py が使う。

RAW/nycferry/gtfs.zip は https://nycferry.connexionz.net/rtt/public/resource/gtfs.zip（NYC Ferry の開発者向けデータ）。
"""
import collections
import csv
import io
import zipfile

from common import RAW, cumulative

CREDITS = [{"ja": "NYCフェリーの時刻表: NYC Ferry", "en": "NYC Ferry schedule: NYC Ferry", "url": "https://www.ferry.nyc/developer-tools/"}]
SERVICE = "1"  # 2026年11月27日〜12月24日の平日
NAMES = {
    "Hunters Point South": "ハンターズポイント・サウス", "South Williamsburg": "サウス・ウィリアムズバーグ", "Atlantic Ave/BBP Pier 6": "アトランティック街・ピア6",
    "East 34th Street": "東34丁目", "Greenpoint": "グリーンポイント", "North Williamsburg": "ノース・ウィリアムズバーグ", "Dumbo/Fulton Ferry": "ダンボ・フルトンフェリー",
    "Bay Ridge": "ベイリッジ", "Red Hook/Atlantic Basin": "レッドフック", "Roosevelt Island": "ルーズベルト島", "Governors Island": "ガバナーズ島",
    "Wall St/Pier 11": "ウォール街・ピア11", "Rockaway": "ロッカウェイ", "Astoria": "アストリア", "Long Island City": "ロングアイランドシティ", "Soundview": "サウンドビュー",
    "East 90th St": "東90丁目", "Stuyvesant Cove": "スタイベサント・コーブ", "Corlears Hook": "コーリアーズ・フック", "Sunset Park/BAT": "サンセットパーク",
    "Brooklyn Navy Yard": "ブルックリン海軍工廠", "Battery Park City/Vesey St.": "バッテリーパーク・シティ", "St. George": "セントジョージ",
    "Midtown West 39th St-Pier 79": "ミッドタウン西39丁目", "Ferry Point Park": "フェリーポイント・パーク",
}


def routes(water, thin):
    with zipfile.ZipFile(f"{RAW}/nycferry/gtfs.zip") as z:
        read = lambda name: list(csv.DictReader(io.TextIOWrapper(z.open(name + ".txt"), "utf-8-sig")))
        lines = {r["route_id"]: r["route_long_name"] for r in read("routes") if r["route_type"] == "4"}
        trips = {t["trip_id"]: t for t in read("trips") if t["service_id"] == SERVICE and t["route_id"] in lines}
        stops = {s["stop_id"]: s for s in read("stops")}
        calls, shapes = collections.defaultdict(list), collections.defaultdict(list)
        for c in read("stop_times"):
            if c["trip_id"] in trips:
                calls[c["trip_id"]].append(c)
        for p in sorted(read("shapes"), key=lambda p: int(p["shape_pt_sequence"])):
            shapes[p["shape_id"]].append((float(p["shape_pt_lon"]), float(p["shape_pt_lat"])))
    order = list(dict.fromkeys(c["stop_id"] for cs in calls.values() for c in cs))
    ports = [[NAMES[stops[s]["stop_name"]], stops[s]["stop_name"], float(stops[s]["stop_lon"]), float(stops[s]["stop_lat"])] for s in order]
    seconds = lambda t: sum(int(x) * k for x, k in zip(t.split(":"), (3600, 60, 1)))
    groups, daily = collections.defaultdict(list), collections.Counter()
    for trip, cs in calls.items():
        cs.sort(key=lambda c: int(c["stop_sequence"]))
        arr, dep = [seconds(c["arrival_time"]) for c in cs], [seconds(c["departure_time"]) for c in cs]
        here = tuple(c["stop_id"] for c in cs)
        # 着発が同じ分で書かれているので、途中の桟橋では発車の少し前に着いて停まる
        arr = [a if a < d or i in (0, len(arr) - 1) else a - min(45, (a - dep[i - 1]) // 4) for i, (a, d) in enumerate(zip(arr, dep))]
        dep[-1] = arr[-1]
        groups[trips[trip]["route_id"], here].append([1, dep[0], [max(0, a - dep[0]) for a in arr], [d - dep[0] for d in dep]])
        daily[trips[trip]["route_id"], frozenset((here[0], here[-1]))] += 1
    for (line, here), sailings in sorted(groups.items()):
        points = [ports[order.index(s)][2:] for s in here]
        found = water.path(points)
        assert found, (line, [ports[order.index(s)][1] for s in here])
        path, at = thin(*found, 4)
        cum = cumulative(path)
        fast = max((cum[b] - cum[a]) / max(1, y - x) * 3.6 for _, _, arr, dep in sailings for a, b, x, y in zip(at, at[1:], dep, arr[1:]))
        if fast > 75:
            print(f"  速さ {fast:.0f}km/h: {line}", [ports[order.index(s)][1] for s in here])
        yield {"group": 1, "kind": "fast", "operator": [f"NYCフェリー（{lines[line]}）", f"NYC Ferry ({lines[line]})"],
               "daily": max(1, round(daily[line, frozenset((here[0], here[-1]))] / 2)), "minutes": round(sailings[0][2][-1] / 60), "ramp": 40,
               "stops": [[order.index(s), i] for s, i in zip(here, at)], "path": path, "sailings": sorted(sailings, key=lambda s: s[1]), "names": ports}
