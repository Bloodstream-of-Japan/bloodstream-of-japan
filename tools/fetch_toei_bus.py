"""都営バスの道順・停留所・平日の時刻表を取得して RAW/toei-bus に保存する。"""
import collections
import gzip
import json
import os
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor

from common import RAW

OUT = f"{RAW}/toei-bus"
API = "https://api-public.odpt.org/api/v4/odpt:{}?odpt:operator=odpt.Operator:Toei"
LIMIT = 1000  # 時刻表は1回の取得がこの件数で打ち切られる


def get(kind, query=""):
    for _ in range(4):
        r = subprocess.run(["curl", "-sSf", "--compressed", "-m", "90", API.format(kind) + query], capture_output=True)
        if r.returncode == 0:
            return json.loads(r.stdout)
        time.sleep(3)
    raise SystemExit(f"取得失敗 {kind} {query}")


def save(name, data):
    with gzip.open(f"{OUT}/{name}.json.gz", "wt", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    poles = {p["owl:sameAs"]: [p["geo:long"], p["geo:lat"]] for p in get("BusstopPole") if "geo:lat" in p}
    routes = {p["owl:sameAs"]: {"route": p["odpt:note"].split(":")[0], "path": (p["ug:region"] or {}).get("coordinates", []),
                                "stops": [s["odpt:busstopPole"] for s in p["odpt:busstopPoleOrder"]]}
              for p in get("BusroutePattern")}
    # 営業所ごとに分かれた「平日」のダイヤが、いちばん多くそろう日を使う
    weekday = [c for c in get("Calendar") if c.get("dc:title") == "平日"]
    days = collections.Counter(d for c in weekday for d in c["odpt:day"])
    day = min(days, key=lambda d: (-days[d], d))
    calendars = {c["owl:sameAs"] for c in weekday if day in c["odpt:day"]}

    def trips(route):
        q = "&odpt:busroutePattern=" + route
        rows = get("BusTimetable", q)
        if len(rows) >= LIMIT:
            rows = [r for c in sorted(calendars) for r in get("BusTimetable", f"{q}&odpt:calendar={c}")]
        return [[[o["odpt:busstopPole"], o.get("odpt:departureTime") or o["odpt:arrivalTime"]]
                 for o in r["odpt:busTimetableObject"]] for r in rows if r["odpt:calendar"] in calendars]

    with ThreadPoolExecutor(4) as e:
        timetable = dict(zip(routes, e.map(trips, routes)))
    save("poles", poles)
    save("routes", routes)
    save("weekday", {"day": day, "trips": timetable})
    print(day, len(calendars), "営業所", len(routes), "経路", sum(map(len, timetable.values())), "便")
