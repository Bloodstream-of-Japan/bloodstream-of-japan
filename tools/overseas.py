"""ロンドンとニューヨークの線路データを作る。
線路: Overture Maps（OpenStreetMap由来, ODbL）/ MTA GTFS　時刻表: TfL, MTA"""
import collections
import csv
import glob
import gzip
import io
import json
import multiprocessing
import re
import sys
import zipfile

from common import RAW, Graph, Line, cumulative, pattern, project_sequence, simplify, write


class Net:
    """OpenStreetMap由来の線路網。路線名が合う線路を優先して駅から駅へたどる。"""

    def __init__(self, city):
        with gzip.open(f"{RAW}/osm-overture/{city}_rail.json.gz", "rt") as f:
            self.rail = json.load(f)
        self.graphs, self.done = {}, {}

    def graph(self, classes, prefer):
        k = (classes, prefer)
        if k not in self.graphs:
            g = Graph()
            for r in self.rail:
                if r["c"] in classes.split():
                    g.add(r["g"], 1.0 if re.search(prefer, r["n"] or "") else 5.0)
            g.index()
            self.graphs[k] = g
        return self.graphs[k]

    def path(self, classes, prefer, pts):
        k = (classes, prefer, tuple(pts))
        if k not in self.done:
            g = self.graph(classes, prefer)
            layers = [{n: d * 4 for d, n in g.nearest(p, 500, 12) + g.nearest(p, 500, 150, True)} for p in pts]
            assert all(layers), [p for p, l in zip(pts, layers) if not l]
            p = g.route(layers)
            assert p, ("経路なし", prefer, pts)
            self.done[k] = simplify(p, 5)
        return self.done[k]


def add_shape(ln, path):
    key = [list(p) for p in path]
    if key not in ln.shapes:
        ln.shapes.append(key)
    return ln.shapes.index(key)


def place(path, pts):
    cum = cumulative(path)
    got = project_sequence(path, cum, pts)
    assert got, ("駅が線路順に並ばない", pts)
    s, off = got
    straight = sum(cumulative([a, b])[-1] for a, b in zip(pts, pts[1:]))
    assert off < 150 and cum[-1] < straight * 1.6 + 500, (off, cum[-1], straight)
    return s


# ---- ロンドン ----

TFL_STOPS = {}
for _f in glob.glob(f"{RAW}/tfl/seq_*.json"):
    for _s in json.load(open(_f))["stopPointSequences"]:
        for _p in _s["stopPoint"]:
            TFL_STOPS[_p["id"]] = ((round(_p["lon"], 6), round(_p["lat"], 6)), _p["name"])


def tfl(net, line, classes, prefer):
    ln = Line("timetable")
    for f in sorted(glob.glob(f"{RAW}/tfl/tt_{line}_*.json")):
        t = json.load(open(f))["timetable"]
        for r in t["routes"]:
            iv = {i["id"]: i["intervals"] for i in r["stationIntervals"]}
            sch = [s for s in r["schedules"] if re.match(r"Monday - (Friday|Thursday)", s["name"])]
            assert len(sch) == 1, [s["name"] for s in r["schedules"]]
            placed = {}
            for j in sch[0]["knownJourneys"]:
                q = str(j["intervalId"])
                if q not in placed:
                    ids, arr, dep = [t["departureStopId"]], [0], [0]
                    for x in iv[q]:
                        m = round(x["timeToArrival"] * 60)
                        if x["stopId"] == ids[-1]:  # 同じ駅が2回続くのは停車（着と発）
                            dep[-1] = m
                        else:
                            m = max(m, dep[-1] + 25)  # 分単位の表で同じ分になる駅は少しずらす
                            ids.append(x["stopId"])
                            arr.append(m)
                            dep.append(m)
                    pts = [TFL_STOPS[i][0] for i in ids]
                    fwd = pts <= pts[::-1]
                    p = net.path(classes, prefer, pts if fwd else pts[::-1])
                    d = place(p, pts if fwd else pts[::-1])
                    placed[q] = [add_shape(ln, p), [round(x) for x in (d if fwd else d[::-1])], arr, dep]
                s = int(j["hour"]) * 3600 + int(j["minute"]) * 60
                ln.add(placed[q], s + 86400 if s < 4 * 3600 else s)
    return ln


def interval(net, classes, prefer, services, rush, day, vmax, dwell, first=5.2, last=24.3, acc=.6):
    """時刻表が使えない路線: 従来の運転間隔のまま、線路に沿って距離に合った速さで走らせる。"""
    ln = Line("interval")
    n = len(services)
    for i, pts in enumerate(services):
        p = net.path(classes, prefer, pts)
        s = [round(x) for x in place(p, pts)]
        for rev in (False, True):
            pat = pattern(add_shape(ln, p), s[::-1] if rev else s, vmax, acc, dwell)
            t = first * 3600 + i * day + (day / 2 if rev else 0)
            while t < last * 3600:
                ln.add(pat, t)
                h = t // 3600
                t += n * (rush if 7 <= h <= 9 else rush * 1.15 if 17 <= h <= 20 else day * 2 if h < 6 or h >= 23 else day)
    return ln


def route_stops(line, name, first=None, last=None):
    for f in sorted(glob.glob(f"{RAW}/tfl/seq_{line}_*.json")):
        for r in json.load(open(f))["orderedLineRoutes"]:
            if re.search(name, r["name"]):
                s = [TFL_STOPS[i] for i in r["naptanIds"]]
                a = next(i for i, x in enumerate(s) if first is None or first in x[1])
                b = next(i for i, x in reversed(list(enumerate(s))) if last is None or last in x[1])
                return [x[0] for x in s[min(a, b):max(a, b) + 1]]
    raise KeyError((line, name))


ELIZABETH = r"Elizabeth|Great Western|Great Eastern|Heathrow"


def london():
    net = Net("london")
    tube = lambda k, n: tfl(net, k, "subway standard_gauge unknown", n)
    heavy = "standard_gauge unknown subway"
    return {
        "circle": lambda: tube("circle", r"Circle|Hammersmith & City|Metropolitan|District"),
        "elizabeth": lambda: interval(net, heavy, ELIZABETH,
                              [route_stops("elizabeth", "Abbey Wood.*Terminal 4"), route_stops("elizabeth", "Shenfield.*Terminal 5")],
                              240, 360, 90, 40),
        "central": lambda: tube("central", "Central"),
        "piccadilly": lambda: tube("piccadilly", "Piccadilly"),
        "jubilee": lambda: tube("jubilee", "Jubilee"),
        "northern": lambda: tube("northern", "Northern"),
        "victoria": lambda: tube("victoria", "Victoria"),
        "district": lambda: tube("district", "District"),
        "dlr": lambda: tfl(net, "dlr", "light_rail", "Docklands"),
        "overground_e": lambda: interval(net, heavy, r"(?i)East London|Windrush|South London|Overground",
                                 [route_stops("windrush", "Islington.*" + d) for d in ("Crystal", "West Croydon", "New Cross", "Clapham")],
                                 300, 420, 65, 30),
        "thameslink": lambda: interval(net, heavy, "Thameslink|Midland Main|Brighton Main|Snow Hill",
                               [route_stops("thameslink", "Bedford.*Brighton", "St Albans", "Gatwick")], 360, 540, 110, 45),
        "heathrow_exp": lambda: interval(net, heavy, "Great Western|Heathrow", [route_stops("heathrow-express", "")], 900, 900, 135, 60),
    }


# ---- ニューヨーク ----

def rows(z, name):
    return csv.DictReader(io.TextIOWrapper(z.open(name + ".txt"), encoding="utf-8-sig"))


def sec(t):
    h, m, s = map(int, t.split(":"))
    return h * 3600 + m * 60 + s


class Gtfs:
    def __init__(self, name, date=None):
        z = zipfile.ZipFile(f"{RAW}/mta/{name}.zip")
        if date is None:
            ok = {"Weekday"}
        else:
            ok = {r["service_id"] for r in rows(z, "calendar_dates") if r["date"] == date and r["exception_type"] == "1"}
        assert ok, (name, date)
        self.trips = {t["trip_id"]: t for t in rows(z, "trips") if t["service_id"] in ok}
        self.stops = {s["stop_id"]: (round(float(s["stop_lon"]), 6), round(float(s["stop_lat"]), 6)) for s in rows(z, "stops")}
        self.times = collections.defaultdict(list)
        for x in rows(z, "stop_times"):
            if x["trip_id"] in self.trips:
                self.times[x["trip_id"]].append((int(x["stop_sequence"]), x["stop_id"], sec(x["arrival_time"]), sec(x["departure_time"])))
        need = {t["shape_id"] for t in self.trips.values()}
        sh = collections.defaultdict(list)
        for x in rows(z, "shapes"):
            if x["shape_id"] in need:
                sh[x["shape_id"]].append((int(x["shape_pt_sequence"]), (float(x["shape_pt_lon"]), float(x["shape_pt_lat"]))))
        self.shapes = {k: simplify([p for _, p in sorted(v)], 5) for k, v in sh.items()}

    def line(self, routes=None):
        ln, placed, skipped = Line("timetable"), {}, 0
        for tid, t in sorted(self.trips.items()):
            if routes and t["route_id"] not in routes:
                continue
            v = sorted(self.times[tid])
            k = (t["shape_id"], tuple(x[1] for x in v))
            if k not in placed:
                p = self.shapes[t["shape_id"]]
                got = project_sequence(p, cumulative(p), [self.stops[x[1]] for x in v])
                placed[k] = None if got is None or got[1] > 250 else (add_shape(ln, p), [round(d) for d in got[0]])
            if placed[k] is None:
                skipped += 1
                continue
            t0 = v[0][3]
            pat = [*placed[k], [x[2] - t0 if i else 0 for i, x in enumerate(v)], [x[3] - t0 for x in v]]
            pat[3][-1] = pat[2][-1]
            assert all(b >= a for a, b in zip(pat[2], pat[2][1:])), tid
            ln.add(pat, t0 + 86400 if t0 < 4 * 3600 else t0)
        if skipped:
            print("  線路に載せられず除いた列車", routes, skipped)
        return ln


DATE = "20270113"  # 水曜


def ny():
    sub, net, L = Gtfs("sub"), Net("ny"), {}
    for k, r in (("mta_1", "1"), ("mta_2_3", "2 3"), ("mta_4_5", "4 5"), ("mta_6", "6 6X"), ("mta_7", "7 7X"), ("mta_a", "A"),
                 ("mta_e", "E"), ("mta_f", "F FX"), ("mta_l", "L"), ("mta_n_q", "N Q"), ("mta_g", "G")):
        L[k] = sub.line(set(r.split()))
    L["lirr"] = Gtfs("lirr", DATE).line()
    L["metro_north"] = Gtfs("mnr", DATE).line()
    L["nj_transit"] = interval(net, "standard_gauge unknown", "Northeast Corridor",
                               [[(-73.9935, 40.7503), (-74.0757, 40.7612), (-74.1645, 40.7344)]], 480, 780, 90, 60)
    L["airtrain_jfk"] = interval(net, "light_rail monorail subway unknown", "AirTrain",
                                 [[(-73.8081, 40.6991), (-73.8035, 40.6600), (-73.7895, 40.6435), (-73.7826, 40.6440)]], 360, 540, 60, 40)
    L["path"] = interval(net, "subway standard_gauge unknown light_rail", "PATH",
                         [[(-74.0110, 40.7126), (-74.0329, 40.7162), (-74.0431, 40.7196), (-74.0627, 40.7327),
                           (-74.1557, 40.7394), (-74.1645, 40.7344)]], 300, 480, 65, 35)
    return L


TFL = {"ja": "Powered by TfL Open Data / Contains OS data © Crown copyright and database rights 2016",
       "en": "Powered by TfL Open Data / Contains OS data © Crown copyright and database rights 2016",
       "url": "https://tfl.gov.uk/corporate/terms-and-conditions/transport-data-service"}
OSM = {"ja": "線路: © OpenStreetMap contributors, Overture Maps Foundation (ODbL)", "en": "Tracks: © OpenStreetMap contributors, Overture Maps Foundation (ODbL)",
       "url": "https://www.openstreetmap.org/copyright"}
MTA = {"ja": "時刻表・線路: MTA のデータを当サイトから配信（MTA公認ではありません）", "en": "Schedules and tracks: data obtained from the MTA, served from this site (not endorsed by the MTA)",
       "url": "https://www.mta.info/developers"}

JOBS = {}


def run_job(name):
    try:
        return JOBS[name]()
    except AssertionError as e:
        raise SystemExit(f"{name}: {e}")


if __name__ == "__main__":
    for region, make, credits in (("london", london, [TFL, OSM]), ("ny", ny, [MTA, OSM])):
        if not sys.argv[1:] or region in sys.argv[1:]:
            lines = make()
            if region == "london":  # 路線ごとに並列で計算する
                ctx = multiprocessing.get_context("fork")
                JOBS = lines
                with ctx.Pool() as pool:
                    lines = dict(zip(JOBS, pool.map(run_job, JOBS)))
            for k, v in lines.items():
                print(" ", k, v.source, "形%d パターン%d" % (len(v.shapes), len(v.patterns)),
                      "最長%.1fkm" % max(cumulative(s)[-1] / 1000 for s in v.shapes))
            write(region, credits, lines)
