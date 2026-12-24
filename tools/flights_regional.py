"""data/flights/{tokyo,kansai,london,ny}.json を作る: 各地域の空港に発着する便。

便数は国や航空当局の統計から。離着陸の時刻は、時刻のデータがあるもの（米国の国内線）だけ実際の時刻表、ほかは推定。
空港の位置と滑走路は OurAirports（パブリックドメイン）。使う滑走路は、よくある風向きのときの1通りに決めている。

もとのデータは RAW/flights に置く:
  ourairports/airports.csv, runways.csv  https://davidmegginson.github.io/ourairports-data/
  intl/mlit_2026w_direct.xlsx   国際線就航状況（直行便） https://www.mlit.go.jp/koku/koku_tk1_000013.html
  intl/caa_2025_t05.csv, caa_2025_t12_1.csv, caa_2025_t12_3.csv   CAA UK Airport Data 2025 の表5・12.1・12.3
  bts/ot_2026_10.zip   https://transtats.bts.gov/PREZIP/ の On_Time_Reporting_Carrier_On_Time_Performance_1987_present_2026_10.zip
  intl/us_intl_2026.json   https://data.transportation.gov/resource/innc-gbgc.json の2026年ぶん（JFK・EWR・LGA）
"""
import collections
import csv
import io
import json
import math
import os
import random
import sys
import zipfile

from common import RAW, dist
from flight_places import MLIT, PLACES as NAMES, from_caa

SRC = os.path.join(RAW, "flights")
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "flights")
TAXI = (480, 300)     # 出発から離陸まで、着陸から到着までの秒数（flights.js の全国の便と同じ）
GAP = 75              # 同じ滑走路を続けて使う間隔（秒）
DAY = 86400
OURAIRPORTS = {"ja": "空港と滑走路の位置: OurAirports", "en": "Airports and runways: OurAirports", "url": "https://ourairports.com/data/"}

# 空港: (日本語, 英語, 離陸の滑走路, 着陸の滑走路, 国際線などが動く時間帯(時))
# 滑走路が2本あるときは、空港から出ていく向きに見て左の方角を受け持つほうを先に書く
AIRPORTS = {
    "tokyo": {"RJTT": ("羽田", "Haneda", ["05", "34R"], ["34R", "34L"], (5, 25)), "RJAA": ("成田", "Narita", ["34L", "34R"], ["34R", "34L"], (6.5, 23.5)),
              "RJTF": ("調布", "Chofu", ["35"], ["35"], (8.5, 17))},
    "kansai": {"RJBB": ("関空", "Kansai", ["06R"], ["06L"], (5, 25)), "RJOO": ("伊丹", "Itami", ["32L"], ["32L"], (7, 21)), "RJBE": ("神戸", "Kobe", ["09"], ["09"], (7, 22.5))},
    "london": {"EGLL": ("ヒースロー", "Heathrow", ["27R"], ["27L"], (5.5, 22.7)), "EGKK": ("ガトウィック", "Gatwick", ["26L"], ["26L"], (5.7, 23.3)),
               "EGSS": ("スタンステッド", "Stansted", ["22"], ["22"], (5.8, 23.5)), "EGGW": ("ルートン", "Luton", ["25"], ["25"], (5.8, 23.5)),
               "EGLC": ("ロンドン・シティ", "London City", ["27"], ["27"], (6.6, 21.8))},
    "ny": {"KJFK": ("JFK", "JFK", ["31L"], ["31R", "31L"], (6, 25)), "KEWR": ("ニューアーク", "Newark", ["22R"], ["22L"], (6, 24)),
           "KLGA": ("ラガーディア", "LaGuardia", ["31"], ["22"], (6, 23.5))},
}

# 羽田の便は都心を避けて東京湾を通る。相手の方角（北から時計回り、度）の範囲と、滑走路に近い順に通る地点
GATES = {
    ("RJTT", 0): [((170, 340), [(139.93, 35.46), (139.68, 35.17)])],
    ("RJTT", 1): [((170, 340), [(139.93, 35.13)]), ((-20, 170), [(140.12, 35.38)])],
}


def gate(home, way, away):
    here = bearing(position(PLACES[home]), away[3:]) % 360
    return next((points for (a, b), points in GATES.get((home, way), []) if a <= here <= b or a <= here - 360 <= b), [])


def read(name):
    with open(os.path.join(SRC, "ourairports", name), encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


PLACES = {r["ident"]: r for r in read("airports.csv")}
BY_IATA = {r["iata_code"]: r for r in PLACES.values() if r["iata_code"] and r["type"] != "closed"}
position = lambda r: (round(float(r["longitude_deg"]), 4), round(float(r["latitude_deg"]), 4))


def runway(airport, name):
    """[使い始める端の経度, 緯度, 反対の端の経度, 緯度]"""
    for r in read("runways.csv"):
        if r["airport_ident"] == airport and r["closed"] == "0" and name in (r["le_ident"], r["he_ident"]):
            ends = [[round(float(r[f"{e}_longitude_deg"]), 5), round(float(r[f"{e}_latitude_deg"]), 5)] for e in ("le", "he")]
            return sum(ends if r["le_ident"] == name else ends[::-1], [])
    raise SystemExit(f"滑走路がない {airport} {name}")


def bearing(a, b):
    lng1, lat1, lng2, lat2 = map(math.radians, (*a, *b))
    return math.degrees(math.atan2(math.sin(lng2 - lng1) * math.cos(lat2), math.cos(lat1) * math.sin(lat2) - math.sin(lat1) * math.cos(lat2) * math.cos(lng2 - lng1)))


# 1時間ごとの混みぐあい。夜明けと深夜は少なく、朝と夕方が多い
def spread(count, hours, rng):
    """1日 count 便を時間帯 hours の中にならした時刻（秒）"""
    first, last = hours
    weight = lambda h: 0.25 if h < 6 or h >= 23.5 else 0.6 if h >= 22.5 else 1.15 if 7 <= h < 11 or 16 <= h < 20 else 1
    steps = [first + i * 0.1 for i in range(round((last - first) * 10))]
    total = sum(map(weight, steps))
    out = []
    for i in range(count):
        goal, done = (i + rng.uniform(0.05, 0.95)) / count * total, 0
        for h in steps:
            done += weight(h)
            if done >= goal:
                out.append((h + rng.random() * 0.1) * 3600)
                break
    return out


def build(region, groups, services, credits):
    """services: {空港, 相手 (id, 日本語, 英語, 経度, 緯度), 座席数, 所要時間, 1日の便数, 離陸の時刻, 着陸の時刻}

    離陸・着陸が時刻の並びでなく便数（小数も可）なら、時間帯にならして時刻を決める。
    """
    config = AIRPORTS[region]
    homes, places, runways = list(config), [], []
    airports = [[config[h][0], config[h][1], *position(PLACES[h])] for h in homes]
    owed, rows = collections.Counter(), []
    for s in sorted(services, key=lambda s: (homes.index(s["home"]), s["away"][0])):
        rng = random.Random(f"{s['home']}-{s['away'][0]}-{s.get('kind', '')}")
        times = []
        for way in ("out", "in"):
            plan = s[way]
            if not isinstance(plan, list):  # 毎日は飛ばない路線は、空港全体の便数が合うように日を割り当てる
                owed[s["home"], way] += plan
                count = int(plan) if plan >= 1 else 0
                owed[s["home"], way] -= count
                if owed[s["home"], way] >= 0.5 and (plan % 1 or not count):
                    count += 1
                    owed[s["home"], way] -= 1
                plan = spread(count, config[s["home"]][4], rng)
            times.append(sorted(t + DAY if t < 4 * 3600 else t for t in plan))
        if times[0] or times[1]:
            rows.append((s, times))

    # 方角の順に並べ、滑走路が2本ある空港では左右で半分ずつ受け持たせる（空の上で交差しないように）
    chosen = {}
    for home in homes:
        for way, names in ((0, config[home][2]), (1, config[home][3])):
            lanes = [runway(home, n) for n in names]
            for lane in lanes:
                if lane not in runways:
                    runways.append(lane)
            mine = [i for i, (s, times) in enumerate(rows) if s["home"] == home and times[way]]
            ahead = bearing(lanes[0][:2], lanes[0][2:]) + (180 if way else 0)
            side = lambda i: (bearing(position(PLACES[home]), rows[i][0]["away"][3:]) - ahead + 540) % 360 - 180
            mine.sort(key=side)
            total, done = sum(len(rows[i][1][way]) for i in mine), 0
            for i in mine:
                chosen[i, way] = runways.index(lanes[min(len(lanes) - 1, int(done / total * len(lanes)))])
                done += len(rows[i][1][way])

    # 同じ滑走路を同時に使わないよう、少しずつ後ろへずらす
    last = collections.defaultdict(lambda: -1e9)
    slots = sorted((t, i, way, k) for i, (_, times) in enumerate(rows) for way in (0, 1) for k, t in enumerate(times[way]))
    for t, i, way, k in slots:
        lane = chosen[i, way]
        last[lane] = rows[i][1][way][k] = max(t, last[lane] + GAP * (0.8 if t > 4 * 3600 else 1))

    out = []
    for i, (s, times) in enumerate(rows):
        if s["away"] not in places:
            places.append(s["away"])
        out.append([homes.index(s["home"]), places.index(s["away"]), groups.index(next(g for g in groups if s["home"] in g[3])), s["seats"], s["minutes"],
                    round(s["daily"], 2), chosen.get((i, 0), 0), chosen.get((i, 1), 0), *([round(t) for t in x] for x in times)] + ([gate(s["home"], w, s["away"]) for w in (0, 1)] if s["home"] in {h for h, _ in GATES} else []))
    data = {"credits": [*credits, OURAIRPORTS], "groups": [{"id": i, "nameJa": ja, "nameEn": en} for i, ja, en, _ in groups],
            "airports": airports, "runways": runways, "places": [p[1:] for p in places],
            # [空港, 相手, まとまり, 平均の座席数, 所要時間(分), 1日の便数, 離陸の滑走路, 着陸の滑走路, 離陸(秒), 着陸(秒), 離陸の経由地, 着陸の経由地]
            "routes": out}
    file = os.path.join(OUT, f"{region}.json")
    with open(file, "w", encoding="utf-8") as f:
        f.write("{\n" + ",\n".join(
            f'"{k}":[\n' + ",\n".join(json.dumps(x, ensure_ascii=False, separators=(",", ":")) for x in v) + "\n]" for k, v in data.items()) + "\n}\n")
    for n, home in enumerate(homes):
        mine = [r for r in out if r[0] == n]
        print(f"  {home}: {len(mine)}路線 離陸{sum(len(r[8]) for r in mine)} 着陸{sum(len(r[9]) for r in mine)} 最終{max(t for r in mine for t in r[8] + r[9]) / 3600:.1f}時")
    print(f"{region}: {len(out)}路線 {os.path.getsize(file) / 1024:.0f}KB")


def domestic(homes):
    """data/flights/japan.json（tools/flights.py）の国内線のうち、この地域の空港に発着するもの。時刻もそのまま使う。"""
    data = json.load(open(os.path.join(OUT, "japan.json"), encoding="utf-8"))
    ids = {v[1]: k for k, v in homes.items()}
    for a, b, _, seats, go_min, back_min, go, back in data["routes"]:
        for x, y, leave, arrive, minutes, back_minutes in ((a, b, go, back, go_min, back_min), (b, a, back, go, back_min, go_min)):
            home, away = data["airports"][x], data["airports"][y]
            if home[1] not in ids:
                continue
            yield {"home": ids[home[1]], "away": (away[1], *away), "seats": seats, "minutes": minutes or back_minutes, "daily": max(len(leave), len(arrive)),
                   "out": [t + TAXI[0] for t in leave], "in": [t + back_minutes * 60 - TAXI[1] for t in arrive]}


def away(code):
    """IATA コードから、相手の空港 (id, 日本語, 英語, 経度, 緯度)"""
    return (code, *NAMES[code], *position(BY_IATA[code]))


def size(home, there):
    """機種のデータがない路線の座席数のめやす。飛行機の絵の大きさを選ぶのに使う"""
    km = dist(position(PLACES[home]), there[3:]) / 1000
    if there[0] == "YTZ" or home == "EGLC":  # トロントの市内の空港はプロペラ機、ロンドン・シティは小さいジェット機
        return 78 if there[0] == "YTZ" else 100
    return 190 if km < 1700 else 240 if km < 4500 else 290


def counted(home, code, daily, kind=""):
    there = away(code)
    return {"home": home, "away": there, "seats": size(home, there), "minutes": None, "daily": daily, "out": daily, "in": daily, "kind": kind}


def japan_international(region):
    """国土交通省の国際線ダイヤの表（週あたりの便数）。時刻はのっていないので推定"""
    import openpyxl
    airports = {"tokyo": {"羽田": "RJTT", "成田": "RJAA"}, "kansai": {"関西": "RJBB"}}[region]
    nearby = {("RJTT", "ICN"): "GMP", ("RJTT", "TPE"): "TSA"}  # 羽田からは市内に近いほうの空港へ飛ぶ
    weekly = collections.Counter()
    for port, _, _, city, _, _, flights in openpyxl.load_workbook(f"{SRC}/intl/mlit_2026w_direct.xlsx", read_only=True).active.iter_rows(min_row=3, max_col=7, values_only=True):
        if port in airports and flights:
            code = "LHR" if city == "ロンドン" else MLIT[city]
            weekly[airports[port], nearby.get((airports[port], code), code)] += flights
    return [counted(home, code, n / 7) for (home, code), n in weekly.items()]


def japan(region):
    credits = json.load(open(os.path.join(OUT, "japan.json"), encoding="utf-8"))["credits"][:1]
    credits += [{"ja": "国際線の便数: 国土交通省「国際線就航状況」2026年冬ダイヤ", "en": "International flight counts: MLIT, winter 2026 schedule", "url": "https://www.mlit.go.jp/koku/koku_tk1_000013.html"}]
    if region == "tokyo":
        groups = [("air_hnd", "羽田 発着", "Haneda (HND)", {"RJTT"}), ("air_nrt", "成田 発着", "Narita (NRT)", {"RJAA"}), ("air_chofu", "調布 発着", "Chofu", {"RJTF"})]
    else:
        groups = [("air_kix", "関空 発着", "Kansai (KIX)", {"RJBB"}), ("air_itm", "伊丹 発着", "Itami (ITM)", {"RJOO"}), ("air_ukb", "神戸 発着", "Kobe (UKB)", {"RJBE"})]
    build(region, groups, [*domestic(AIRPORTS[region]), *japan_international(region)], credits)


def table(path):
    with open(os.path.join(SRC, path), encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def london(region):
    """英国民間航空局（CAA）の2025年の表。路線ごとの旅客数を、空港ごとの便数（EU・EU以外・国内）に合うように便数へ直す"""
    homes = {"HEATHROW": "EGLL", "GATWICK": "EGKK", "STANSTED": "EGSS", "LUTON": "EGGW", "LONDON CITY": "EGLC"}
    kinds = {"EU": "Total_EU_ATM", "other": "total_non_EU_international_atm", "uk": "total_domestic_atm"}
    total = {(r["rpt_apt_name"], kind): int(r[column]) for r in table("intl/caa_2025_t05.csv") if r["rpt_apt_name"] in homes for kind, column in kinds.items()}
    people = collections.Counter()
    for r in table("intl/caa_2025_t12_1.csv"):
        if r["uk_apt"] in homes and int(r["ty_t_pax"]) >= 40000:
            people[r["uk_apt"], "EU" if r["foreign_region"].endswith("-EU") else "other", from_caa(r["foreign_apt"])] += int(r["ty_t_pax"])
    for r in table("intl/caa_2025_t12_3.csv"):
        if r["apt1_apt_name"] in homes and int(r["total_pax_tp"]) >= 20000:
            people[r["apt1_apt_name"], "uk", from_caa(r["apt2_apt_name"])] += int(r["total_pax_tp"])
    # 遠くへ行く便ほど1便に乗る人が多い
    flights = {(home, kind, code): n / (150 if dist(position(PLACES[homes[home]]), away(code)[3:]) < 4.5e6 else 230) for (home, kind, code), n in people.items()}
    whole = collections.Counter()
    for (home, kind, _), n in flights.items():
        whole[home, kind] += n
    services = [counted(homes[home], code, n * total[home, kind] / whole[home, kind] / 2 / 365) for (home, kind, code), n in flights.items()]
    names = {"EGLL": ("ヒースロー 発着", "Heathrow (LHR)"), "EGKK": ("ガトウィック 発着", "Gatwick (LGW)"), "EGSS": ("スタンステッド 発着", "Stansted (STN)"),
             "EGGW": ("ルートン 発着", "Luton (LTN)"), "EGLC": ("ロンドン・シティ 発着", "London City (LCY)")}
    build(region, [(f"air_{home.lower()}", *name, {home}) for home, name in names.items()], services,
          [{"ja": "便数のもと: 英国民間航空局（CAA）UK Airport Data 2025", "en": "Flight counts based on UK Airport Data 2025, Civil Aviation Authority", "url": "https://www.caa.co.uk/data-and-analysis/uk-aviation-market/airports/uk-airport-data/"}])


REGIONAL_JETS = {"9E", "YX", "OO", "MQ", "OH", "YV", "G7", "ZW", "C5", "PT"}
NY_DAY = "2026-10-14"  # ふつうの水曜日


def ny(region):
    """国内線は米国運輸統計局（BTS）の1日の時刻表のとおり。国際線は米国運輸省の2026年1〜6月の便数で、時刻は推定"""
    homes = {"JFK": "KJFK", "EWR": "KEWR", "LGA": "KLGA"}
    clock = lambda t: (int(t) // 100 * 60 + int(t) % 100) * 60
    routes = collections.defaultdict(lambda: {"out": [], "in": [], "seats": [], "minutes": []})
    with zipfile.ZipFile(os.path.join(SRC, "bts", f"ot_{NY_DAY[:4]}_{int(NY_DAY[5:7])}.zip")) as z:
        name = next(n for n in z.namelist() if n.endswith(".csv"))
        today = [r for r in csv.DictReader(io.TextIOWrapper(z.open(name), "utf-8-sig")) if r["FlightDate"] == NY_DAY and (r["Origin"] in homes or r["Dest"] in homes)]
    for r in today:
        for way, home, there in (("out", r["Origin"], r["Dest"]), ("in", r["Dest"], r["Origin"])):
            if home in homes:
                route = routes[homes[home], there]
                route[way].append(clock(r["CRSDepTime"]) + 15 * 60 if way == "out" else clock(r["CRSArrTime"]) - 8 * 60)
                route["seats"].append(80 if r["Reporting_Airline"] in REGIONAL_JETS else 175)
                if way == "out":
                    route["minutes"].append(float(r["CRSElapsedTime"]))
    mean = lambda v: round(sum(v) / len(v)) if v else None
    services = [{"home": home, "away": away(code), "seats": mean(r["seats"]), "minutes": mean(r["minutes"]), "daily": max(len(r["out"]), len(r["in"])), "out": r["out"], "in": r["in"]}
                for (home, code), r in routes.items()]
    abroad = collections.Counter()
    with open(os.path.join(SRC, "intl", "us_intl_2026.json"), encoding="utf-8") as f:
        for r in json.load(f):
            if r["usg_apt"] in homes and r["fg_apt"] in NAMES:
                abroad[homes[r["usg_apt"]], r["fg_apt"]] += int(r["total"])
    # この表の便数は行きと帰りの合計。月に数便しかないところは定期便ではないので除く
    services += [counted(home, code, n / 2 / 181) for (home, code), n in abroad.items() if n >= 40]
    build(region, [("air_jfk", "JFK 発着", "Kennedy (JFK)", {"KJFK"}), ("air_ewr", "ニューアーク 発着", "Newark (EWR)", {"KEWR"}), ("air_lga", "ラガーディア 発着", "LaGuardia (LGA)", {"KLGA"})], services,
          [{"ja": "国内線の時刻: 米国運輸統計局（BTS）", "en": "Domestic flight times: US Bureau of Transportation Statistics", "url": "https://www.transtats.bts.gov/"},
           {"ja": "国際線の便数: 米国運輸省", "en": "International flight counts: US Department of Transportation", "url": "https://data.transportation.gov/d/innc-gbgc"}])


MAKE = {"tokyo": japan, "kansai": japan, "london": london, "ny": ny}

if __name__ == "__main__":
    for region in sys.argv[1:] or AIRPORTS:
        MAKE[region](region)
