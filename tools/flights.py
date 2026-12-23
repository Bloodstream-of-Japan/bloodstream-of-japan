"""data/flights/japan.json を作る: 国内線の空港、路線、1日の便の出発時刻。

便数・所要時間・機体の大きさは国の統計（航空輸送統計年報の第3表）の年間の合計から求める。
出発時刻は統計にないので、空港の運用時間の中にならした推定。
"""
import collections
import io
import json
import os
import random
import zipfile

import openpyxl

from common import RAW

SRC = os.path.join(RAW, "flights")
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "flights", "japan.json")
DAYS = 365
FIRST, LAST = 6 * 60 + 25, 22 * 60 + 40   # 国内線が動く時間帯（分）
TURN = 45                                  # 着いてから折り返すまでの時間（分）
GAP = 1.5                                  # 同じ空港から続けて飛び立つ間隔（分）

# 統計での呼び名: (国土数値情報での名前, 日本語の表示, 英語の表示)
AIRPORTS = {
    "羽田": ("東京国際空港", "羽田", "Haneda"), "成田": ("成田国際空港", "成田", "Narita"),
    "大阪": ("大阪国際空港", "伊丹", "Itami"), "関西": ("関西国際空港", "関空", "Kansai"),
    "神戸": ("神戸空港", "神戸", "Kobe"), "中部": ("中部国際空港", "中部", "Chubu"),
    "名古屋": ("名古屋飛行場", "名古屋小牧", "Nagoya Komaki"), "福岡": ("福岡空港", "福岡", "Fukuoka"),
    "那覇": ("那覇空港", "那覇", "Naha"), "新千歳": ("新千歳空港", "新千歳", "New Chitose"),
    "丘珠": ("札幌飛行場", "札幌丘珠", "Sapporo Okadama"), "稚内": ("稚内空港", "稚内", "Wakkanai"),
    "釧路": ("釧路空港", "釧路", "Kushiro"), "函館": ("函館空港", "函館", "Hakodate"),
    "旭川": ("旭川空港", "旭川", "Asahikawa"), "帯広": ("帯広空港", "帯広", "Obihiro"),
    "中標津": ("中標津空港", "中標津", "Nakashibetsu"), "女満別": ("女満別空港", "女満別", "Memanbetsu"),
    "紋別": ("紋別空港", "紋別", "Monbetsu"), "利尻": ("利尻空港", "利尻", "Rishiri"),
    "奥尻": ("奥尻空港", "奥尻", "Okushiri"), "青森": ("青森空港", "青森", "Aomori"),
    "三沢": ("三沢飛行場", "三沢", "Misawa"), "秋田": ("秋田空港", "秋田", "Akita"),
    "大館": ("大館能代空港", "大館能代", "Odate-Noshiro"), "花巻": ("花巻空港", "花巻", "Hanamaki"),
    "庄内": ("庄内空港", "庄内", "Shonai"), "山形": ("山形空港", "山形", "Yamagata"),
    "仙台": ("仙台空港", "仙台", "Sendai"), "福島": ("福島空港", "福島", "Fukushima"),
    "茨城": ("百里飛行場", "茨城", "Ibaraki"), "調布": ("調布飛行場", "調布", "Chofu"),
    "大島": ("大島空港", "大島", "Oshima"), "新島": ("新島空港", "新島", "Niijima"),
    "神津島": ("神津島空港", "神津島", "Kozushima"), "三宅島": ("三宅島空港", "三宅島", "Miyakejima"),
    "八丈島": ("八丈島空港", "八丈島", "Hachijojima"), "新潟": ("新潟空港", "新潟", "Niigata"),
    "佐渡": ("佐渡空港", "佐渡", "Sado"), "富山": ("富山空港", "富山", "Toyama"),
    "金沢": ("小松飛行場", "小松", "Komatsu"), "能登": ("能登空港", "能登", "Noto"),
    "松本": ("松本空港", "松本", "Matsumoto"), "静岡": ("静岡空港", "静岡", "Shizuoka"),
    "南紀白浜": ("南紀白浜空港", "南紀白浜", "Nanki-Shirahama"), "但馬": ("但馬飛行場", "但馬", "Tajima"),
    "鳥取": ("鳥取空港", "鳥取", "Tottori"), "米子": ("美保飛行場", "米子", "Yonago"),
    "隠岐": ("隠岐空港", "隠岐", "Oki"), "出雲": ("出雲空港", "出雲", "Izumo"),
    "石見": ("石見空港", "萩・石見", "Hagi-Iwami"), "岡山": ("岡山空港", "岡山", "Okayama"),
    "広島": ("広島空港", "広島", "Hiroshima"), "岩国": ("岩国飛行場", "岩国", "Iwakuni"),
    "山口宇部": ("山口宇部空港", "山口宇部", "Yamaguchi Ube"), "徳島": ("徳島飛行場", "徳島", "Tokushima"),
    "高松": ("高松空港", "高松", "Takamatsu"), "松山": ("松山空港", "松山", "Matsuyama"),
    "高知": ("高知空港", "高知", "Kochi"), "北九州": ("北九州空港", "北九州", "Kitakyushu"),
    "佐賀": ("佐賀空港", "佐賀", "Saga"), "長崎": ("長崎空港", "長崎", "Nagasaki"),
    "壱岐": ("壱岐空港", "壱岐", "Iki"), "対馬": ("対馬空港", "対馬", "Tsushima"),
    "福江": ("福江空港", "五島福江", "Goto-Fukue"), "天草": ("天草飛行場", "天草", "Amakusa"),
    "熊本": ("熊本空港", "熊本", "Kumamoto"), "大分": ("大分空港", "大分", "Oita"),
    "宮崎": ("宮崎空港", "宮崎", "Miyazaki"), "鹿児島": ("鹿児島空港", "鹿児島", "Kagoshima"),
    "種子島": ("種子島空港", "種子島", "Tanegashima"), "屋久島": ("屋久島空港", "屋久島", "Yakushima"),
    "奄美": ("奄美空港", "奄美", "Amami"), "喜界島": ("喜界空港", "喜界", "Kikai"),
    "徳之島": ("徳之島空港", "徳之島", "Tokunoshima"), "沖永良部": ("沖永良部空港", "沖永良部", "Okinoerabu"),
    "与論": ("与論空港", "与論", "Yoron"), "久米島": ("久米島空港", "久米島", "Kumejima"),
    "粟国": ("粟国空港", "粟国", "Aguni"), "南大東島": ("南大東空港", "南大東", "Minami-Daito"),
    "北大東島": ("北大東空港", "北大東", "Kita-Daito"), "宮古": ("宮古空港", "宮古", "Miyako"),
    "下地島": ("下地島空港", "下地島", "Shimojishima"), "多良間": ("多良間空港", "多良間", "Tarama"),
    "石垣": ("新石垣空港", "石垣", "Ishigaki"), "与那国": ("与那国空港", "与那国", "Yonaguni"),
    "波照間": ("波照間空港", "波照間", "Hateruma"),
}

# この中どうしを結ぶのはヘリコプターなので載せない
HELIPORTS = {"大島", "利島", "三宅島", "御蔵島", "八丈島", "青ヶ島"}

# 路線フィルターでのまとまり。上から順に見て、最初に当てはまったところに入れる
GROUPS = [
    ("air_hnd", "羽田 発着", "Haneda (HND)", {"羽田"}),
    ("air_nrt", "成田 発着", "Narita (NRT)", {"成田"}),
    ("air_osaka", "伊丹・関空・神戸 発着", "Osaka & Kobe (ITM, KIX, UKB)", {"大阪", "関西", "神戸"}),
    ("air_nagoya", "中部・名古屋小牧 発着", "Nagoya (NGO, NKM)", {"中部", "名古屋"}),
    ("air_fuk", "福岡 発着", "Fukuoka (FUK)", {"福岡"}),
    ("air_cts", "新千歳・丘珠 発着", "Sapporo (CTS, OKD)", {"新千歳", "丘珠"}),
    ("air_oka", "那覇 発着", "Okinawa (OKA)", {"那覇"}),
    ("air_other", "そのほかの空港どうし", "Other airports", None),
]


def load_airports():
    """{国土数値情報での名前: (経度, 緯度, 運用開始, 運用終了)}"""
    with zipfile.ZipFile(os.path.join(SRC, "C28-21_GML.zip")) as z:
        def features(kind):
            name = next(n for n in z.namelist() if n.replace("\\", "/").endswith(f"UTF-8/C28-21_{kind}.geojson"))
            return json.load(io.TextIOWrapper(z.open(name), "utf-8"))["features"]
        points = {f["properties"]["C28_000"]: f["geometry"]["coordinates"] for f in features("AirportReferencePoint")}
        minute = lambda t: int(t[:2]) * 60 + int(t[2:])
        found = {}
        for p in (f["properties"] for f in features("Airport")):
            point = points.get(p["C28_101"].lstrip("#"))
            if point and p["C28_005"] not in found:
                found[p["C28_005"]] = (*point[:2], minute(p["C28_009"]), minute(p["C28_010"]))
    return found


def load_routes():
    """第3表の暦年の行から [出発, 到着, 年間の便数, 平均の所要時間(分), 平均の座席数]。向きごとに1行。"""
    book = openpyxl.load_workbook(os.path.join(SRC, "koku_nenpo_2025_table3.xlsx"), data_only=True)
    for sheet in book:
        rows = list(sheet.iter_rows(values_only=True))
        for first, second in zip(rows, rows[1:]):
            if str(first[0]).strip() != "暦":
                continue
            pair = []
            for r in (first, second):
                a, b = r[1].split("―")
                year = r[2] if isinstance(r[2], int) else 0
                minutes = r[4].total_seconds() / 60 / year if year else 0
                seats = round(r[6] / year) if year and isinstance(r[6], int) else 0  # 貨物専用機は 0
                pair.append((a.strip(), b.strip(), year, minutes, seats))
            yield pair


def departures(count, minutes, hours_from, hours_to, rng):
    """1日 count 便を、両方の空港が開いている時間にならして出発させる。"""
    if not count:
        return []
    first = max(FIRST, hours_from[0], hours_to[0] - minutes)
    last = max(first, min(LAST, hours_from[1], hours_to[1]) - minutes)
    step = (last - first) / count
    return [first + step * (i + 0.5 + rng.uniform(-0.4, 0.4)) for i in range(count)]


def main():
    where = load_airports()
    hours = {k: where[v[0]][2:] for k, v in AIRPORTS.items()}
    routes, skipped = [], []
    total = 0  # 統計にある1年の便数
    for (a, b, *go), (_, _, *back) in load_routes():
        if HELIPORTS >= {a, b}:
            continue
        total += go[0] + back[0]
        # 臨時便や、季節のごく短い間だけの便は載せない
        daily = [max(1, round(x[0] / DAYS)) if x[0] / DAYS >= 0.4 else 0 for x in (go, back)]
        if not any(daily):
            skipped.append((a, b, go[0] + back[0]))
            continue
        routes.append((a, b, daily, [go[1], back[1]], max(go[2], back[2])))

    flights = []  # [路線番号, 向き, 出発(分)]
    for n, (a, b, daily, minutes, _) in enumerate(routes):
        rng = random.Random(f"{a}-{b}")
        ways = [departures(daily[0], minutes[0], hours[a], hours[b], rng), departures(daily[1], minutes[1], hours[b], hours[a], rng)]
        if daily[0] == daily[1] <= 3:  # 便の少ない路線は、着いた機体がそのまま折り返す
            first = max(FIRST, hours[a][0], hours[b][0] - minutes[0])
            last = min(LAST, hours[a][1], hours[b][1]) - sum(minutes) - TURN
            if last > first:
                step = (last - first) / daily[0]
                ways[0] = [first + step * (i + rng.uniform(0.1, 0.9)) for i in range(daily[0])]
                ways[1] = [t + minutes[0] + TURN for t in ways[0]]
        flights += [[n, way, t] for way in (0, 1) for t in ways[way]]

    # 同じ空港から同時に飛び立たないよう、少しずつ後ろへずらす
    last = collections.defaultdict(lambda: -1e9)
    for f in sorted(flights, key=lambda f: f[2]):
        place = routes[f[0]][f[1]]
        f[2] = last[place] = max(f[2], last[place] + GAP)

    names = sorted({x for r in routes for x in r[:2]}, key=list(AIRPORTS).index)
    group = lambda a, b: next(i for i, g in enumerate(GROUPS) if g[3] is None or g[3] & {a, b})
    out = {
        "credits": [
            {"ja": "航空輸送統計年報 令和7年（国土交通省、e-Stat）を加工して作成", "en": "Flights: MLIT Air Transport Statistics 2025, e-Stat (processed)",
             "url": "https://www.e-stat.go.jp/stat-search/files?toukei=00600360&tstat=000001018894"},
            {"ja": "国土数値情報（空港データ）（国土交通省）を加工して作成", "en": "Airports: MLIT National Land Numerical Information (processed)",
             "url": "https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-C28-2021.html"}],
        "groups": [{"id": i, "nameJa": ja, "nameEn": en} for i, ja, en, _ in GROUPS],
        "airports": [[*AIRPORTS[x][1:], round(where[AIRPORTS[x][0]][0], 4), round(where[AIRPORTS[x][0]][1], 4)] for x in names],
        # [空港, 空港, まとまり, 平均の座席数（貨物専用機は0）, 行きの所要時間(分), 帰りの所要時間(分), 行きの出発(秒), 帰りの出発(秒)]
        "routes": [[names.index(a), names.index(b), group(a, b), seats, *map(round, minutes),
                    *(sorted(round(t * 60) for m, d, t in flights if (m, d) == (n, way)) for way in (0, 1))]
                   for n, (a, b, _, minutes, seats) in enumerate(routes)],
    }
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        f.write("{\n" + ",\n".join(
            f'"{k}":[\n' + ",\n".join(json.dumps(x, ensure_ascii=False, separators=(",", ":")) for x in v) + "\n]" for k, v in out.items()) + "\n}\n")
    late = max(t + routes[n][3][way] for n, way, t in flights)
    print(f"{len(names)}空港 {len(routes)}路線 1日{len(flights)}便（統計の1日平均 {total / DAYS:.0f}便） 最終着 {int(late // 60)}:{int(late % 60):02}")
    print("載せない路線:", skipped)


if __name__ == "__main__":
    main()
