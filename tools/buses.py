"""東京と関西のバスのデータを作る。
data/buses/tokyo.json      都営バス: 本物の道順と平日の時刻表
data/buses/tokyo-more.json ほかの会社: 国土数値情報から組み立てた道順と、車両数から推定した本数
data/buses/kansai.json     関西の全社: ほかの会社と同じ作り方
使い方: python3 tools/buses.py [tokyo|kansai]"""
import collections
import gzip
import json
import os
import re
import sys

import bus_routes
import common
from common import RAW, Line, cumulative, project_sequence, simplify


def load(name):
    with gzip.open(f"{RAW}/toei-bus/{name}.json.gz", "rt", encoding="utf-8") as f:
        return json.load(f)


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
    ln = Line("timetable")
    ln.draw_tol = 0
    off, skipped, shape_of = [], 0, {}
    for k, trips in timetable.items():
        r = routes[k]
        if not trips or not r["path"]:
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
    print(len(ln.shapes), "経路", sum(map(len, ln.trips.values())), "便", len(ln.patterns), "通りの所要時間")
    print("使えなかった便", skipped, [o for o in off if not o[1]])
    print("停留所と道順のずれが大きい経路", sorted((o for o in off if o[0] and o[0] > 25), key=lambda o: -o[0])[:10])
    return ln


# 会社ごとの車両数（国土交通省「ノンステップバス等の導入状況」平成24年3月31日現在、https://www.mlit.go.jp/common/000226233.pdf）
# 系統が複数の会社名で載っているグループは、ひとまとめにして割り振る。その後に合併や路線の引き継ぎがあった会社は、今の会社に足す
AREAS = {
    "tokyo": {"prefs": ("11", "12", "13", "14"), "skip": {"東京都"}, "town_per_hour": 1.5, "fleet": {
        "東急バス 東急トランセ": 872, "京成バス": 817, "京王バス 京王電鉄バス": 834, "関東バス": 392, "国際興業": 890,
        "小田急バス 小田急シティバス": 500, "京浜急行バス 羽田京急バス 横浜京急バス 湘南京急バス": 887, "立川バス シティバス立川": 222,
        "西東京バス": 273, "京成タウンバス": 51, "東武バスセントラル 東武バスイースト": 428, "東武バスウエスト": 307, "日立自動車交通": 63,
        "横浜市": 776, "神奈川中央交通 神奈川中央交通東 神奈川中央交通西": 2053, "川崎鶴見臨港バス": 339,
        "箱根登山バス": 135, "江ノ電バス": 227, "川崎市": 330, "富士急湘南バス": 27, "相鉄バス": 284, "西武バス": 853, "西武観光バス": 60,
        "茨城急行自動車": 68, "川越観光自動車": 83, "朝日自動車": 300, "国際十王交通": 69, "千葉中央バス": 104, "阪東自動車": 63,
        "東洋バス": 77, "千葉交通": 182, "小湊鐵道": 253, "船橋新京成バス": 98, "松戸新京成バス": 91, "千葉内陸バス": 63, "日東交通": 114,
        "ちばレインボーバス": 50, "ちばグリーンバス": 42, "ちばシティバス": 30, "東京ベイシティ交通": 117, "千葉海浜交通": 55,
        "平和交通": 55, "ちばフラワーバス": 46, "京成トランジットバス": 36,
    }},
    "kansai": {"prefs": ("25", "26", "27", "28", "29", "30"), "skip": set(), "town_per_hour": 0.5, "fleet": {
        "京都市": 772, "京阪バス": 561, "京都京阪バス": 75 + 13, "京阪京都交通": 96, "京都バス": 112, "丹後海陸交通": 51, "ヤサカバス": 23,
        "京都交通": 48, "江若交通": 59, "近江鉄道": 168, "湖国バス": 69, "帝産湖南交通": 94,
        "大阪シティバス": 710 + 5, "高槻市": 157, "近鉄バス": 331, "阪急バス": 952 + 7, "南海バス": 438, "南海ウイングバス": 7 + 74,
        "水間鉄道": 12, "関西空港交通": 68, "阪急観光バス": 94, "金剛自動車": 26, "北港観光バス": 15,
        "奈良交通": 657, "エヌシーバス": 9, "和歌山バス": 112, "和歌山バス那賀": 41, "南海りんかんバス": 36, "大十バス": 19,
        "有田鉄道": 10, "熊野御坊南海バス": 12 + 41, "中紀バス": 14, "龍神自動車": 18, "明光バス": 49,
        "神姫バス": 735, "神姫ゾーンバス": 26, "ウイング神姫": 69 + 44, "全但バス": 111, "淡路交通": 82, "神鉄バス": 13,
        "神戸市": 536 + 13, "伊丹市": 88, "阪神バス": 184 + 123, "尼崎交通事業振興": 5, "六甲山観光": 6, "山陽バス": 166,
        "みなと観光バス": 24, "本四海峡バス": 42,
    }},
}
TOEI_FLEET = 1462             # 同じ資料の都営バスの車両数
SMALL_PER_HOUR = 1.5          # 車両数の分からない会社のバス: 混む時間に片道1時間あたりの本数（自治体のバスは town_per_hour）
PER_HOUR = (0.3, 10)          # 片道1時間あたりの本数の下限と上限


def plain(op):
    return re.sub(r"（.*?）", "", op)


def encode(path):
    """点の並びを短い文字列にする（Google の polyline 形式、小数5桁）。"""
    out, last = [], (0, 0)
    for p in path:
        q = (round(p[1] * 1e5), round(p[0] * 1e5))
        for v in (q[0] - last[0], q[1] - last[1]):
            v = ~(v << 1) if v < 0 else v << 1
            while v >= 32:
                out.append(chr((32 | (v & 31)) + 63))
                v >>= 5
            out.append(chr(v + 63))
        last = q
    return "".join(out)


def toei_model():
    """都営バスの時刻表から、時間帯ごとの本数の割合、平均の速さ、混む時間に走っている車両の割合を出す。
    ほかの会社も同じ割合の車両を走らせ、距離に応じて系統に割り振るとみなす。"""
    routes, runs, km, hours = load("routes"), [], 0, 0
    for k, trips in load("weekday")["trips"].items():
        length = cumulative(routes[k]["path"])[-1] / 1000 if routes[k]["path"] else 0
        for t in trips:
            s = seconds([x for _, x in t])
            runs.append((s[0], s[-1]))
            if length:
                km += length
                hours += (s[-1] - s[0]) / 3600
    by_hour = collections.Counter(a // 3600 for a, _ in runs)
    profile = {h: by_hour[h] / len(runs) for h in sorted(by_hour)}
    peak = max(sum(a <= t <= b for a, b in runs) for t in range(6 * 3600, 22 * 3600, 600))
    return profile, km / hours, peak / TOEI_FLEET


def is_town(op):
    return bool(re.search(r"[市区町村会]$", plain(op)))


def other_buses(area):
    fleet = area["fleet"]
    profile, speed, in_service = toei_model()
    routes = [r for r in bus_routes.build(area["prefs"]) if r["op"] not in area["skip"]]
    group = {name: g for g in fleet for name in g.split()}
    length = collections.Counter()
    for r in routes:
        length[group.get(plain(r["op"]))] += r["km"]
    per_hour = {g: n * in_service * speed / (2 * length[g]) for g, n in fleet.items() if length[g]}
    rows = []
    for r in routes:
        g = group.get(plain(r["op"]))
        f = min(PER_HOUR[1], max(PER_HOUR[0], per_hour.get(g, area["town_per_hour"] if is_town(r["op"]) else SMALL_PER_HOUR)))
        trips = max(2, round(f / max(profile.values())))
        rows.append([encode(r["path"]), trips])
    print(len(rows), "系統", sum(2 * t for _, t in rows), "便", "速さ %.1fkm/h 稼働 %.2f" % (speed, in_service))
    print({g: round(v, 1) for g, v in sorted(per_hour.items(), key=lambda x: -x[1])})
    print("使わなかった車両数", [g for g in fleet if not length[g]])
    return {"speed": round(speed / 3.6, 3), "profile": [[h, round(v, 4)] for h, v in profile.items()], "routes": rows}


if __name__ == "__main__":
    out = os.path.join(common.OUT, "..", "buses")
    for region, name in (("tokyo", "tokyo-more"), ("kansai", "kansai")):
        if not sys.argv[1:] or region in sys.argv[1:]:
            data = other_buses(AREAS[region])
            with open(os.path.join(out, name + ".json"), "w", encoding="utf-8") as f:
                json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    if not sys.argv[1:] or "tokyo" in sys.argv[1:]:
        with open(os.path.join(out, "tokyo.json"), "w", encoding="utf-8") as f:
            data = toei_bus().dump()
            json.dump({k: data[k] for k in ("shapes", "paths", "patterns", "trips")}, f, ensure_ascii=False, separators=(",", ":"))
