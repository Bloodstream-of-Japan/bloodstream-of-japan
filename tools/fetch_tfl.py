"""TfL の路線と平日の時刻表を取得して RAW/tfl に保存する。"""
import json
import os
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor

from common import RAW

OUT = f"{RAW}/tfl"
TIMED = ["circle", "central", "piccadilly", "jubilee", "northern", "victoria", "district", "dlr"]
OTHER = ["elizabeth", "windrush", "thameslink", "heathrow-express"]


def get(path, name):
    f = f"{OUT}/{name}.json"
    for i in range(4):
        subprocess.run(["curl", "-sS", "-m", "40", "-o", f, "https://api.tfl.gov.uk" + path], check=False)
        try:
            return json.load(open(f))
        except (OSError, ValueError):
            time.sleep(3)
    raise SystemExit("取得失敗 " + path)


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    jobs = []
    for line in TIMED + OTHER:
        for d in ("outbound", "inbound"):
            seq = get(f"/Line/{line}/Route/Sequence/{d}", f"seq_{line}_{d}")
            if line in TIMED:
                for o in sorted({r["naptanIds"][0] for r in seq["orderedLineRoutes"]}):
                    jobs.append((f"/Line/{line}/Timetable/{o}?direction={d}", f"tt_{line}_{d}_{o}"))
    with ThreadPoolExecutor(6) as e:
        list(e.map(lambda j: get(*j), jobs))
    print(len(jobs))
