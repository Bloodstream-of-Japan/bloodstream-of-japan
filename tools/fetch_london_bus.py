"""ロンドンのバスの道順（TfL Route Geometry）と平日の時刻表（TfL API）を取得して RAW/tfl-bus に保存する。"""
import gzip
import io
import json
import os
import re
import subprocess
import time
import zipfile
from concurrent.futures import ThreadPoolExecutor

from common import RAW

OUT = f"{RAW}/tfl-bus"
BUCKET = "https://s3.eu-west-1.amazonaws.com/bus.data.tfl.gov.uk/"  # bus.data.tfl.gov.uk の実体


def curl(url):
    return subprocess.run(["curl", "-sSf", "--compressed", "-m", "60", url], capture_output=True).stdout


def save(name, data):
    with gzip.open(f"{OUT}/{name}.json.gz", "wt", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))


def geometry():
    """{路線: {走行番号: [[経度, 緯度]...]}}"""
    key = sorted(re.findall(r"<Key>(bus-geometry/Route_Geometry_\d+\.zip)", curl(BUCKET + "?prefix=bus-geometry").decode()))[-1]
    out = {}
    with zipfile.ZipFile(io.BytesIO(curl(BUCKET + key))) as z:
        for n in z.namelist():
            for route, run, lng, lat in re.findall(
                    r'aContract_Line_No="([^"]+)" aLBSL_Run_No="(\d+)".*?<Location_Longitude>([^<]+)<.*?<Location_Latitude>([^<]+)<',
                    z.read(n).decode("utf-8", "replace"), re.S):
                out.setdefault(route, {}).setdefault(run, []).append([float(lng), float(lat)])
    return key, out


def timetable(job):
    """1つの起点から出る平日の便。{起点, 停留所の並びと所要時間(分), 発車時刻(分)}"""
    line, direction, origin = job
    url = f"https://api.tfl.gov.uk/Line/{line}/Timetable/{origin}?direction={direction}"
    for _ in range(4):
        time.sleep(0.8)  # 1分あたり500回までの決まりを守る
        body = curl(url)
        if body:
            break
        time.sleep(5)
    else:
        return job, None
    out = []
    for r in json.loads(body).get("timetable", {}).get("routes", []):
        week = [s for s in r["schedules"] if re.search(r"Monday|Weekday|Mon", s["name"])] or \
               [s for s in r["schedules"] if re.search(r"Tuesday|Wednesday|Thursday", s["name"])]
        if not week:
            continue
        legs = {i["id"]: [[x["stopId"], x["timeToArrival"]] for x in i["intervals"]] for i in r["stationIntervals"]}
        trips = [[str(j["intervalId"]), int(j["hour"]) * 60 + int(j["minute"])] for j in week[0]["knownJourneys"]]
        used = {i for i, _ in trips}
        out.append({"legs": {k: v for k, v in legs.items() if k in used}, "trips": trips})
    return job, out


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    key, shapes = geometry()
    save("geometry", shapes)
    lines = json.loads(curl("https://api.tfl.gov.uk/Line/Mode/bus/Route?serviceTypes=Regular,Night"))
    jobs = sorted({(x["id"], s["direction"], s["originator"]) for x in lines for s in x["routeSections"]})
    with ThreadPoolExecutor(5) as e:
        got = list(e.map(timetable, jobs))
    save("timetable", [[*job, rows] for job, rows in got if rows])
    stops = {}

    def near(k):
        """停留所の位置は、路線ごとの停留所一覧から取る"""
        time.sleep(0.8)
        return json.loads(curl(f"https://api.tfl.gov.uk/Line/{k}/StopPoints") or b"[]")

    with ThreadPoolExecutor(5) as e:
        for rows in e.map(near, sorted({j[0] for j, rows in got if rows})):
            for s in rows:
                stops[s["naptanId"]] = [round(s["lon"], 6), round(s["lat"], 6)]
    save("stops", stops)
    print(key, len(shapes), "路線", len(jobs), "起点", sum(rows is None for _, rows in got), "失敗", len(stops), "停留所")
