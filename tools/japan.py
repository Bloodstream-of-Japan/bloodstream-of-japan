"""東京・関西・全国の線路データを作る。
線路と駅: 国土数値情報 鉄道データ N02-24 / 本数: 全国鉄道運行本数データ 2026
時刻表: 都営地下鉄（東京都交通局）、神戸市営地下鉄"""
import csv
import glob
import gzip
import json
import re
import unicodedata

from common import (RAW, Graph, Line, cumulative, pattern, project, project_sequence, quantile,
                    simplify, smooth_counts, trips_from_counts, write)

JE, JW, JC, JK, JH = "東日本旅客鉄道", "西日本旅客鉄道", "東海旅客鉄道", "九州旅客鉄道", "北海道旅客鉄道"
METRO, OSAKA = "東京地下鉄", "大阪市高速電気軌道"


ALIAS = {"なかもず": "中百舌鳥", "あびこ": "我孫子"}


def norm(s):
    s = unicodedata.normalize("NFKC", s)
    s = ALIAS.get(s, s)
    s = re.sub(r"[\(（].*?[\)）]", "", s)
    return s.replace("ケ", "ヶ").replace("が", "ヶ").replace("ノ", "の")


def load(name):
    with gzip.open(f"{RAW}/{name}", "rt", encoding="utf-8") as f:
        return json.load(f)["features"]


SECTIONS = [((f["properties"]["N02_004"], f["properties"]["N02_003"]), f["geometry"]["coordinates"])
            for f in load("mlit/N02-24_RailroadSection.geojson.gz")]
STATIONS = [((f["properties"]["N02_004"], f["properties"]["N02_003"]), norm(f["properties"]["N02_005"]),
             f["geometry"]["coordinates"]) for f in load("mlit/N02-24_Station.geojson.gz")]
HONSU = {}
for f in load("honsu/unkohonsu2026_rosen_kukan.geojson.gz"):
    p = f["properties"]
    HONSU.setdefault((p["事業者名"], p["路線名"]), []).append(
        (norm(p["起点駅"]), norm(p["終点駅"]), p["順方向運行本数2024"], p["逆方向運行本数2024"]))


class Track:
    """指定した路線だけをつないだ線路。経由駅を順にたどって1本の線にする。"""

    def __init__(self, rails, via, stop_rails=None):
        rails = {(op, ln) for op, lines in rails.items() for ln in lines}
        g = Graph()
        for key, c in SECTIONS:
            if key in rails:
                g.add(c)
        g.index()
        self.gaps = [round(d) for d, _, _ in g.stitch(400)]
        self.st = {}
        for key, name, c in STATIONS:
            if key in rails:
                self.st.setdefault(name, []).append((key, c[len(c) // 2]))
        via = [norm(v) for v in via]
        for v in via:
            assert v in self.st, (v, sorted(self.st))
        layers = [{n: d * 3 for _, q in self.st[v] for d, n in g.nearest(q, 400)} for v in via]
        path = g.route(layers)
        assert path, ("経路なし", via, self.gaps)
        self.path = simplify(path, 5)
        self.cum = cumulative(self.path)
        # 線路上にある駅（同じ駅を2回通る場合は2回）
        allow = None if stop_rails is None else {(op, ln) for op, lines in stop_rails.items() for ln in lines}
        found = []
        for name, v in self.st.items():
            for key, q in v:
                if allow is not None and key not in allow:
                    continue
                start = 0
                while start < self.cum[-1]:
                    pos, d = project(self.path, self.cum, q, start)
                    if d < 130 and not any(n == name and abs(pos - o) < 1500 for o, n in found):
                        found.append((pos, name))
                    if d >= 130:
                        break
                    start = pos + 3000
        self.stations = sorted(found)

    def pos(self, name, near=None):
        name = norm(name)
        c = [o for o, n in self.stations if n == name]
        if not c:
            c = [project(self.path, self.cum, q)[0] for _, q in self.st.get(name, [])
                 if project(self.path, self.cum, q)[1] < 600]
        if not c:
            return None
        return min(c, key=lambda o: abs(o - near)) if near is not None else c[0]

    def stops(self, names):
        if names is None:
            return [o for o, _ in self.stations]
        pts = [min((q for _, q in self.st[norm(n)]), key=lambda q: project(self.path, self.cum, q)[1]) for n in names]
        out, off = project_sequence(self.path, self.cum, pts)
        assert off < 150, (names, off)
        self.stations = sorted(self.stations + [(o, norm(n)) for o, n in zip(out, names)])
        return out


def counts(track, stops, sources, loop=False):
    """停車駅の間ごとの本数 (上り下り)。sources: [(会社, 路線)] または [(起点, 終点, 順, 逆)]"""
    up, down = [0] * (len(stops) - 1), [0] * (len(stops) - 1)
    for src in sources:
        if len(src) == 3:  # 作る区間の外まで続く区間は、終点の駅名を読み替える
            segs = [(src[2].get(a, a), src[2].get(b, b), u, d) for a, b, u, d in HONSU[src[:2]]]
        else:
            segs = HONSU[src] if len(src) == 2 else [src]
        for a, b, u, d in segs:
            pa, pb = track.pos(a), track.pos(b)
            if loop:
                total = track.cum[-1]
                pa, pb = pa % total, pb % total
                fwd = pb > pa if abs(pb - pa) < total / 2 else pb < pa
                spans = ([(pa, pb)] if pa < pb else [(pa, total), (0, pb)]) if fwd else \
                        ([(pb, pa)] if pb < pa else [(pb, total), (0, pa)])
            else:
                if pa is None or pb is None:
                    continue
                fwd = pb > pa
                spans = [(min(pa, pb), max(pa, pb))]
            for i in range(len(stops) - 1):
                m = (stops[i] + stops[i + 1]) / 2
                if any(s <= m <= e for s, e in spans):
                    up[i] += u if fwd else d
                    down[i] += d if fwd else u
    return up, down


FIRST = 4.5 * 3600  # これより早い始発は 4:30〜4:50 に寄せる


def by_count(rails, via, sources, vmax, dwell=30, stops=None, loop=False, acc=.75, stop_rails=None):
    tr = Track(rails, stops or via, stop_rails)
    st = tr.stops(stops)
    if loop:
        if tr.cum[-1] - st[-1] > 200:
            st.append(tr.cum[-1])
        if st[0] > 200:
            st.insert(0, 0)
        st[0], st[-1] = 0, tr.cum[-1]
    up, down = counts(tr, st, sources, loop)
    assert min(up) > 0 and min(down) > 0, ("本数が欠けた区間", [(tr.stations[i][1], u) for i, u in enumerate(up) if not u], sources)
    ln = Line("count")
    ln.shapes = [tr.path]
    for c, rev in ((up, False), (down, True)):
        c = smooth_counts(c)
        full = pattern(0, st, vmax, acc, dwell)
        busiest = c.index(max(c))
        ref = full[3][busiest] if not rev else full[2][-1] - full[2][busiest + 1]
        for i, j, q in trips_from_counts(c):
            s = st[i:j + 1]
            pat = pattern(0, s[::-1] if rev else s, vmax, acc, dwell)
            offset = full[2][i] if not rev else full[2][-1] - full[2][j]
            t = quantile(q) + offset - ref
            ln.add(pat, t if t >= FIRST else FIRST + t % 1200)
    ln.info = f"gap{sorted(set(tr.gaps))} {tr.cum[-1] / 1000:.1f}km {len(st)}駅 {full[2][-1] / 60:.0f}分 本数{min(up)}-{max(up)}"
    return ln


def by_headway(rails, via, stops, rush, day, vmax, dwell=60, first=6, last=22, acc=.45, total=None):
    """本数データのない新幹線・有料特急: 従来の運転間隔のまま、距離に合った速さで走らせる。"""
    tr = Track(rails, via)
    st = tr.stops(stops)
    ln = Line("interval")
    ln.shapes = [tr.path]
    for rev in (False, True):
        pat = pattern(0, st[::-1] if rev else st, vmax, acc, dwell)
        t = first * 3600 + (90 if rev else 0)
        while t < last * 3600:
            ln.add(pat, t)
            h = t // 3600
            t += rush if 7 <= h <= 9 else round(rush * 1.15) if 17 <= h <= 20 else day
    ln.info = f"{tr.cum[-1] / 1000:.1f}km {len(st)}駅 {pat[2][-1] / 60:.0f}分"
    return ln


def clock(s):
    h, m = map(int, s.split(":"))
    return (h + 24 if h < 4 else h) * 3600 + m * 60


def timetable_line(tr, trains):
    """trains: [[(駅名, 秒)...]] を線路に合わせる。"""
    ln = Line("timetable")
    ln.shapes = [tr.path]
    where, bad = {}, 0
    for t in trains:
        names = tuple(n for n, _ in t)
        if names not in where:
            pts = [min((q for _, q in tr.st[norm(n)]), key=lambda q: project(tr.path, tr.cum, q)[1]) for n in names]
            f = project_sequence(tr.path, tr.cum, pts)
            r = project_sequence(tr.path, tr.cum, pts[::-1])
            f, r = f or (None, 1e9), r or (None, 1e9)
            where[names] = f[0] if f[1] <= r[1] else r[0][::-1]
            assert min(f[1], r[1]) < 120, (names, f[1], r[1])
        s = [x for _, x in t]
        if any(b < a for a, b in zip(s, s[1:])):
            bad += 1
            continue
        rel = [x - s[0] for x in s]
        ln.add([0, [round(x) for x in where[names]], rel, rel], s[0])
    assert not bad, bad
    ln.info = f"{tr.cum[-1] / 1000:.1f}km 列車{len(trains)}"
    return ln


def toei(name, rail, via, alias=None):
    stations = {s["owl:sameAs"]: s["dc:title"] for s in json.load(open(f"{RAW}/toei/toei_Station.json"))}
    trains = []
    for f in sorted(glob.glob(f"{RAW}/toei/{name}.Weekday.*.json")):
        rows = json.load(open(f))
        assert len(rows) < 1000
        for x in rows:
            t = []
            for o in x["odpt:trainTimetableObject"]:
                s = o.get("odpt:departureStation") or o["odpt:arrivalStation"]
                t.append((stations[s], clock(o.get("odpt:departureTime") or o["odpt:arrivalTime"])))
            if len(t) > 1:
                trains.append(t)
    return timetable_line(Track({"東京都": [rail]}, via), trains)


def kobe(files, rails, via):
    trains = []
    for f in files:
        rows = [r for r in csv.reader(open(f"{RAW}/kobe/{f}", encoding="cp932"))]
        body = [r for r in rows[2:] if r and r[0].strip()]
        for c in range(1, max(map(len, rows))):
            t = [(r[0].strip(), clock(r[c].strip())) for r in body
                 if c < len(r) and re.fullmatch(r"\d+:\d\d", r[c].strip())]
            if len(t) > 1:
                trains.append(t)
    return timetable_line(Track({"神戸市": rails}, via), trains)


def tokyo():
    k = ("京浜急行電鉄", "本線")
    L = {}
    TS = {JC: ["東海道新幹線"]}
    L["tokaido_shinkansen"] = by_headway(TS, ["東京", "小田原"], ["東京", "品川", "新横浜", "小田原"], 240, 360, 235)
    L["tohoku_shinkansen"] = by_headway({JE: ["東北新幹線"]}, ["東京", "小山"], ["東京", "上野", "大宮", "小山"], 300, 420, 200)
    L["joetsu_shinkansen"] = by_headway({JE: ["東北新幹線", "上越新幹線"]}, ["東京", "大宮", "高崎"],
                                        ["東京", "上野", "大宮", "熊谷", "高崎"], 360, 480, 200)
    L["yamanote"] = by_count({JE: ["山手線", "東海道線", "東北線"]},
                             ["大崎", "渋谷", "新宿", "池袋", "田端", "上野", "東京", "品川", "大崎"],
                             [("JR東日本", "山手線")], 70, 30, loop=True)
    L["chuo_rapid"] = by_count({JE: ["中央線", "東北線", "総武線"]}, ["東京", "神田", "御茶ノ水", "新宿", "立川", "高尾"],
                               [("JR東日本", "中央線快速")], 90, 35,
                               "東京 神田 御茶ノ水 四ツ谷 新宿 中野 高円寺 阿佐ケ谷 荻窪 西荻窪 吉祥寺 三鷹 武蔵境 東小金井 武蔵小金井 "
                               "国分寺 西国分寺 国立 立川 日野 豊田 八王子 西八王子 高尾".split())
    L["sobu_rapid"] = by_count({JE: ["総武線", "東海道線"]}, ["千葉", "錦糸町", "東京", "品川", "西大井", "横浜"],
                               [("JR東日本", "総武線（快速）"), ("JR東日本", "横須賀線")], 100, 35,
                               "千葉 稲毛 津田沼 船橋 市川 新小岩 錦糸町 馬喰町 新日本橋 東京 新橋 品川 西大井 武蔵小杉 新川崎 横浜".split())
    L["keihin_tohoku"] = by_count({JE: ["東北線", "東海道線"]}, ["大宮", "赤羽", "王子", "上野", "東京", "品川", "鶴見", "横浜"],
                                  [("JR東日本", "京浜東北・根岸線", {"桜木町": "横浜"})], 80, 30,
                                  "大宮 さいたま新都心 与野 北浦和 浦和 南浦和 蕨 西川口 川口 赤羽 東十条 王子 上中里 田端 西日暮里 日暮里 鶯谷 "
                                  "上野 御徒町 秋葉原 神田 東京 有楽町 新橋 浜松町 田町 高輪ゲートウェイ 品川 大井町 大森 蒲田 川崎 鶴見 新子安 "
                                  "東神奈川 横浜".split())
    L["saikyo"] = by_count({JE: ["東北線", "赤羽線", "山手線", "東海道線"]},
                           ["大宮", "武蔵浦和", "赤羽", "池袋", "新宿", "大崎", "西大井", "横浜"],
                           [("JR東日本", "埼京線"), ("JR東日本", "湘南新宿ライン")], 90, 35,
                           "大宮 北与野 与野本町 南与野 中浦和 武蔵浦和 北戸田 戸田 戸田公園 浮間舟渡 北赤羽 赤羽 十条 板橋 池袋 新宿 渋谷 "
                           "恵比寿 大崎 西大井 武蔵小杉 新川崎 横浜".split())
    L["tokaido_local"] = by_count({JE: ["東海道線"]}, ["東京", "品川", "川崎", "鶴見", "横浜", "藤沢"],
                                  [("JR東日本", "東海道線", {"辻堂": "藤沢"})], 105, 45,
                                  "東京 新橋 品川 川崎 横浜 戸塚 大船 藤沢".split())
    L["keiyo"] = by_count({JE: ["京葉線"]}, ["東京", "新木場", "南船橋", "蘇我"], [("JR東日本", "京葉線")], 95)
    L["joban"] = by_count({JE: ["常磐線", "東北線"]}, ["上野", "日暮里", "北千住", "取手"], [("JR東日本", "常磐線")], 105, 40,
                          "上野 日暮里 三河島 南千住 北千住 松戸 柏 我孫子 天王台 取手".split())
    L["nex"] = by_headway({JE: ["山手線", "東海道線", "総武線", "成田線"]},
                          ["新宿", "大崎", "品川", "東京", "千葉", "佐倉", "成田", "成田空港"],
                          ["新宿", "渋谷", "品川", "東京", "空港第2ビル", "成田空港"], 1800, 1800, 100, 60, 6, 21)
    p = lambda key, op, rail, via, hon, v=80: L.__setitem__(
        key, by_count({op: rail if isinstance(rail, list) else [rail]}, via, hon if isinstance(hon, list) else [(op, hon)], v))
    p("tokyu_toyoko", "東急電鉄", "東横線", ["渋谷", "横浜"], "東横線")
    p("tokyu_denentoshi", "東急電鉄", "田園都市線", ["渋谷", "中央林間"], "田園都市線", 85)
    p("tokyu_meguro", "東急電鉄", ["目黒線", "東横線"], ["目黒", "田園調布", "日吉"], "目黒線")
    p("odakyu", "小田急電鉄", "小田原線", ["新宿", "本厚木"], "小田原線", 85)
    p("keio", "京王電鉄", "京王線", ["新宿", "明大前", "調布", "京王八王子"], "京王線", 85)
    p("seibu_ikebukuro", "西武鉄道", "池袋線", ["池袋", "練馬", "所沢", "飯能"], "池袋線", 85)
    p("tobu_tojo", "東武鉄道", "東上本線", ["池袋", "森林公園"], "東上本線", 85)
    p("tobu_skytree", "東武鉄道", "伊勢崎線", ["浅草", "北千住", "東武動物公園"], "伊勢崎線", 85)
    L["keisei_skyliner"] = by_headway({"京成電鉄": ["本線", "成田空港線"], "北総鉄道": ["北総線"]},
                                      ["京成上野", "日暮里", "京成高砂", "東松戸", "印旛日本医大", "成田空港"],
                                      ["京成上野", "日暮里", "空港第2ビル", "成田空港"], 1200, 1200, 125, 60, 6, 22)
    # 空港線の列車を本線の本数から切り分ける（蒲田以北343・以南305・空港192を満たす組み合わせ）
    main = {(a, b): (u, d) for a, b, u, d in HONSU[k]}
    north, south = main[("平和島", "京急蒲田")], main[("京急蒲田", "京急川崎")]
    air = HONSU[("京浜急行電鉄", "空港線")][0][2:]
    via_n = [(n - s + a) // 2 for n, s, a in zip(north, south, air)]
    p("keikyu_main", "京浜急行電鉄", ["本線", "空港線"], ["品川", "京急蒲田", "羽田空港第1・第2ターミナル"],
      [("品川", "京急蒲田", *via_n), ("京浜急行電鉄", "空港線")])
    p("keikyu_yokohama", "京浜急行電鉄", "本線", ["品川", "横浜"],
      [("品川", "京急蒲田", north[0] - via_n[0], north[1] - via_n[1]), ("京急蒲田", "京急川崎", *south),
       ("京急川崎", "神奈川新町", *main[("京急川崎", "神奈川新町")]), ("神奈川新町", "横浜", *main[("神奈川新町", "横浜")])], 90)
    p("tsukuba_express", "首都圏新都市鉄道", "常磐新線", ["秋葉原", "つくば"], "常磐新線", 110)
    p("ginza", METRO, "3号線銀座線", ["渋谷", "浅草"], "銀座線", 55)
    p("marunouchi", METRO, "4号線丸ノ内線", ["池袋", "荻窪"], "丸ノ内線", 60)
    p("hibiya", METRO, "2号線日比谷線", ["北千住", "中目黒"], "日比谷線", 60)
    p("tozai_tokyo", METRO, "5号線東西線", ["中野", "西船橋"], "東西線", 75)
    L["oedo"] = toei("Oedo", "12号線大江戸線", ["光が丘", "都庁前", "新宿", "六本木", "汐留", "両国", "飯田橋", "新宿西口", "都庁前"])
    L["toei_asakusa"] = toei("Asakusa", "1号線浅草線", ["西馬込", "押上"])
    L["toei_mita"] = toei("Mita", "6号線三田線", ["目黒", "西高島平"])
    L["toei_shinjuku"] = toei("Shinjuku", "10号線新宿線", ["新宿", "本八幡"])
    p("yurikamome", "ゆりかもめ", "東京臨海新交通臨海線", ["新橋", "豊洲"], "東京臨海新交通臨海線", 50)
    p("monorail", "東京モノレール", "東京モノレール羽田線", ["モノレール浜松町", "羽田空港第2ターミナル"], "東京モノレール羽田線", 65)
    return L


def kansai():
    L = {}
    L["tokaido_shinkansen"] = by_headway({JC: ["東海道新幹線"]}, ["米原", "新大阪"], ["米原", "京都", "新大阪"], 240, 360, 235)
    L["sanyo_shinkansen"] = by_headway({JW: ["山陽新幹線"]}, ["新大阪", "姫路"], ["新大阪", "新神戸", "西明石", "姫路"], 300, 420, 240)
    L["osaka_loop"] = by_count({JW: ["大阪環状線", "関西線"]}, ["天王寺", "鶴橋", "京橋", "大阪", "西九条", "新今宮", "天王寺"],
                               [("JR西日本", "大阪環状線")], 75, 30, loop=True)
    jr = lambda key, rail, via, hon, v=95, stops=None, dw=35: L.__setitem__(
        key, by_count({JW: rail}, via, [("JR西日本", h) for h in hon], v, dw, stops))
    jr("jr_kyoto", ["東海道線"], ["京都", "新大阪", "大阪"], ["東海道線"], 100)
    jr("jr_biwako", ["東海道線"], ["京都", "草津", "米原"], ["東海道線"], 105)
    jr("jr_kobe", ["東海道線", "山陽線"], ["大阪", "尼崎", "神戸", "姫路"], ["東海道線", "山陽線"], 105)
    jr("jr_tozai_gakkentoshi", ["JR東西線", "片町線"], ["尼崎", "京橋", "放出", "木津"], ["JR東西線", "片町線"], 85)
    # 大阪-尼崎は東海道線を走る福知山線の列車
    jr("jr_takarazuka", ["東海道線", "福知山線"], ["大阪", "尼崎", "宝塚", "新三田"], ["福知山線"], 95)
    jr("jr_yamatoji", ["関西線"], ["JR難波", "天王寺", "王寺", "奈良"], ["関西線"], 95)
    jr("jr_hanwa", ["阪和線", "関西空港線"], ["天王寺", "鳳", "日根野", "関西空港"], ["阪和線", "関西空港線"], 95)
    jr("jr_nara", ["奈良線", "関西線"], ["京都", "宇治", "木津", "奈良"], ["奈良線"], 85)
    jr("jr_sagano", ["山陰線"], ["京都", "園部"], ["山陰線"], 90)
    jr("jr_kosei", ["東海道線", "湖西線"], ["京都", "山科", "近江今津"], ["湖西線"], 100)

    def p(key, op, rail, via, hon, v=80):
        L[key] = by_count({op: rail}, via, [(op, h) for h in hon], v)
    p("hankyu_kyoto", "阪急電鉄", ["京都線", "宝塚線", "神戸線"], ["大阪梅田", "十三", "淡路", "京都河原町"], ["京都線"], 90)
    p("hankyu_kobe", "阪急電鉄", ["神戸線", "宝塚線"], ["大阪梅田", "十三", "神戸三宮"], ["神戸線"], 90)
    p("hankyu_takarazuka", "阪急電鉄", ["宝塚線"], ["大阪梅田", "宝塚"], ["宝塚線"])
    p("hanshin_main", "阪神電気鉄道", ["本線"], ["大阪梅田", "神戸三宮"], ["本線"])
    p("keihan_main", "京阪電気鉄道", ["京阪本線", "鴨東線"], ["淀屋橋", "三条", "出町柳"], ["京阪本線", "鴨東線"], 85)
    p("kintetsu_nara", "近畿日本鉄道", ["難波線", "大阪線", "奈良線"], ["大阪難波", "布施", "生駒", "近鉄奈良"], ["難波線・奈良線"], 85)
    p("kintetsu_osaka", "近畿日本鉄道", ["大阪線"], ["大阪上本町", "名張"], ["大阪線"], 90)
    p("kintetsu_minamiosaka", "近畿日本鉄道", ["南大阪線"], ["大阪阿部野橋", "橿原神宮前"], ["南大阪線・吉野線"], 85)
    p("kintetsu_keihanna", "近畿日本鉄道", ["けいはんな線"], ["長田", "学研奈良登美ヶ丘"], ["けいはんな線"], 80)
    p("kintetsu_kyoto", "近畿日本鉄道", ["京都線"], ["京都", "大和西大寺"], ["京都線"], 85)
    p("nankai_main", "南海電気鉄道", ["南海本線", "空港線"], ["難波", "泉佐野", "関西空港"], ["南海本線", "空港線"], 85)
    p("nankai_koya", "南海電気鉄道", ["南海本線", "高野線"], ["難波", "岸里玉出", "堺東", "林間田園都市"], ["高野線"], 80)
    p("sanyo_electric", "山陽電気鉄道", ["本線"], ["西代", "山陽姫路"], ["本線"], 85)
    for key, rail, a, b, hon in (
            ("tanimachi", "2号線(谷町線)", "大日", "八尾南", "谷町線"), ("yotsubashi", "3号線(四つ橋線)", "西梅田", "住之江公園", "四つ橋線"),
            ("chuo_subway", "4号線(中央線)", "コスモスクエア", "長田", "中央線"), ("sennichimae", "5号線(千日前線)", "野田阪神", "南巽", "千日前線"),
            ("sakaisuji", "6号線(堺筋線)", "天神橋筋六丁目", "天下茶屋", "堺筋線"),
            ("nagahori", "7号線(長堀鶴見緑地線)", "大正", "門真南", "長堀鶴見緑地線")):
        p(key, OSAKA, [rail], [a, b], [hon], 60)
    L["midosuji"] = by_count({OSAKA: ["1号線(御堂筋線)"], "北大阪急行電鉄": ["南北線"]}, ["箕面萱野", "江坂", "なかもず"],
                             [("北大阪急行電鉄", "南北線"), (OSAKA, "御堂筋線")], 62)
    p("karasuma", "京都市", ["烏丸線"], ["国際会館", "竹田"], ["烏丸線"], 60)
    p("kyoto_tozai", "京都市", ["東西線"], ["太秦天神川", "六地蔵"], ["東西線"], 60)
    L["kobe_subway"] = kobe(["seishin_w_east.csv", "seishin_w_west.csv"], ["山手線", "西神延伸線", "西神線", "北神線"],
                            ["西神中央", "新長田", "新神戸", "谷上"])
    L["kobe_kaigan"] = kobe(["kaigan_w_east.csv", "kaigan_w_west.csv"], ["海岸線"], ["新長田", "三宮・花時計前"])
    p("osaka_monorail", "大阪モノレール", ["大阪モノレール線"], ["大阪空港", "門真市"], ["本線"], 65)
    p("portliner", "神戸新交通", ["ポートアイランド線"], ["三宮", "中公園", "市民広場", "神戸空港"], ["ポートアイランド線（神戸空港）"], 50)
    return L


def japan():
    return {
        "tokaido_sanyo_shinkansen": by_headway({JC: ["東海道新幹線"], JW: ["山陽新幹線"]}, ["東京", "新大阪", "博多"],
            "東京 品川 新横浜 名古屋 京都 新大阪 新神戸 岡山 広島 小倉 博多".split(), 600, 900, 252, 75),
        "tohoku_hokkaido_shinkansen": by_headway({JE: ["東北新幹線"], JH: ["北海道新幹線"]}, ["東京", "新青森", "新函館北斗"],
            "東京 上野 大宮 仙台 盛岡 八戸 新青森 新函館北斗".split(), 1200, 1800, 232, 75, last=20),
        "kyushu_shinkansen": by_headway({JK: ["九州新幹線"]}, ["博多", "鹿児島中央"],
            "博多 久留米 熊本 川内 鹿児島中央".split(), 1200, 1800, 225),
    }


MLIT = {"ja": "国土数値情報（鉄道データ）（国土交通省）を加工して作成", "en": "Tracks: MLIT National Land Numerical Information (processed)",
        "url": "https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N02-2024.html"}
HON = {"ja": "全国鉄道運行本数データ（西澤明）CC BY 4.0 を加工", "en": "Train counts: Akira Nishizawa, CC BY 4.0 (processed)",
       "url": "https://gtfs-gis.jp/railway_honsu/"}
TOEI = {"ja": "東京都交通局・公共交通オープンデータ協議会 CC BY 4.0", "en": "Toei timetable: Tokyo Metropolitan Bureau of Transportation / ODPT, CC BY 4.0",
        "url": "https://ckan.odpt.org/dataset/r_train_timetable-toei"}
KOBE = {"ja": "神戸市交通局 CC BY 2.1 JP", "en": "Kobe Subway timetable: Kobe City Transportation Bureau, CC BY 2.1 JP",
        "url": "https://kotsu.city.kobe.lg.jp/company/overview/open-data/subway-opendata/"}

if __name__ == "__main__":
    import sys
    want = sys.argv[1:]
    for region, make, credits in (("tokyo", tokyo, [MLIT, HON, TOEI]), ("kansai", kansai, [MLIT, HON, KOBE]), ("japan", japan, [MLIT])):
        if want and region not in want:
            continue
        lines = make()
        for k, v in lines.items():
            print(" ", k, v.source, v.info, flush=True)
        write(region, credits, lines)
