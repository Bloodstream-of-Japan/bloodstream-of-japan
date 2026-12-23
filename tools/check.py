"""data/tracks/*.json の点検: 駅順、速さ、線路からのはみ出し。"""
import glob
import json
import os
from itertools import accumulate

from common import OUT, cumulative

for f in sorted(glob.glob(os.path.join(OUT, "*.json"))):
    d = json.load(open(f, encoding="utf-8"))
    print(os.path.basename(f), len(d["lines"]), "路線")
    for k, v in d["lines"].items():
        cum = [cumulative(s) for s in v["shapes"]]
        fast, slow, zero, avg, runs, starts = 0, 0, 0, [], 0, []
        for p, *t in v["trips"]:
            pat = v["patterns"][p]
            shape, stops = v["paths"][pat[0]]
            stops, arr = list(accumulate(stops)), list(accumulate(pat[1]))
            wait = pat[2] if len(pat) > 2 else [0] * len(arr)
            assert len(stops) == len(arr) >= 2 and min(stops) >= -1 and max(stops) <= cum[shape][-1] + 5, k
            order = [b - a for a, b in zip(stops, stops[1:])]
            assert all(x > 0 for x in order) or all(x < 0 for x in order), (k, stops)
            for i, x in enumerate(order):
                sec = arr[i + 1] - arr[i] - wait[i]
                assert sec >= 0, k
                if sec == 0:
                    zero += len(t)
                else:
                    fast = max(fast, abs(x) / sec * 3.6)
            runs += len(t)
            starts += list(accumulate(t))
            avg.append((abs(stops[-1] - stops[0]) / max(1, arr[-1]) * 3.6, len(t)))
        mean = sum(a * n for a, n in avg) / runs
        h = lambda s: "%d:%02d" % (s // 3600, s % 3600 // 60)
        print(f"  {k:26}{v['src']:10}{runs:5}本 平均{mean:4.0f}km/h 駅間最高{fast:4.0f}km/h 0秒区間{zero:4} 始発{h(min(starts))} 終発{h(max(starts))} 線{sum(b - a for _, a, b in v['draw'])}点")
