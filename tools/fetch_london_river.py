"""テムズ川の船（TfL のリバーバスとウーリッジ・フェリー）の桟橋と時刻表を TfL API から取得して RAW/tfl-river に保存する。"""
import json
import os
import subprocess
import sys
import time

from common import RAW

LINES = ["rb1", "rb4", "rb6", "woolwich-ferry"]


def fetch(path):
    time.sleep(0.5)
    body = subprocess.run(["curl", "-sSf", "--compressed", "-m", "60", "https://api.tfl.gov.uk/Line/" + path], capture_output=True).stdout
    return json.loads(body) if body else None


if __name__ == "__main__":
    out = sys.argv[1] if len(sys.argv) > 1 else f"{RAW}/tfl-river"
    os.makedirs(out, exist_ok=True)

    def save(name, data):
        with open(f"{out}/{name}.json", "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False)

    for line in LINES:
        for way in ("inbound", "outbound"):
            piers = {p["id"]: [p["name"], p["lon"], p["lat"]] for s in (fetch(f"{line}/Route/Sequence/{way}") or {}).get("stopPointSequences", []) for p in s["stopPoint"]}
            save(f"stops_{line}_{way}", piers)
            tables = {pier: fetch(f"{line}/Timetable/{pier}?direction={way}") for pier in piers}
            for pier, table in tables.items():
                if table:
                    save(f"tt_{line}_{way}_{pier}", table)
            print(line, way, len(piers), "桟橋", sum(bool(t) for t in tables.values()), "時刻表")
