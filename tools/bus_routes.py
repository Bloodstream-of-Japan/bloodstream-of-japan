"""国土数値情報のバスルート（道の線）とバス停留所（停留所ごとの系統名）から、系統ごとの道順を組み立てる。

道の線には系統名がなく、停留所には道順がない。そこで同じ会社の線の上で、その系統の停留所を通る道をたどる。
始点と終点は、いちばん離れた停留所の組とする（実際の起終点とは異なることがある）。"""
import collections
import gzip
import heapq
import json
import math
from concurrent.futures import ProcessPoolExecutor

from common import RAW, dist, simplify

PREFS = ("11", "12", "13", "14")
STOP_REACH = 45     # 停留所がこの距離(m)以内なら、その線の上にあるとみなす
OFF_ROUTE = 4       # 系統の停留所がない線を通るときの割増
SAME_AREA = 2500    # 同じ系統名でもこれ以上離れた停留所の集まりは別の路線とみなす(m)
CELL = 0.002


def load(name):
    with gzip.open(f"{RAW}/mlit-bus/{name}.geojson.gz", "rt", encoding="utf-8") as f:
        return json.load(f)["features"]


def operators(label):
    return [o for o in label.split("・") if o]


def read():
    """会社ごとの {線の一覧} と {系統: 停留所の座標}"""
    lines, stops = collections.defaultdict(dict), collections.defaultdict(lambda: collections.defaultdict(set))
    for p in PREFS:
        for f in load(f"N07-22_{p}"):
            c = [tuple(q[:2]) for q in f["geometry"]["coordinates"]]
            for op in operators(f["properties"]["N07_001"]):
                lines[op][min(tuple(c), tuple(c[::-1]))] = 1
        for f in load(f"P11-22_{p}"):
            q = f["properties"]
            for k, v in q.items():
                if k.startswith("P11_003") and v:
                    for op in operators(q["P11_002"]):
                        for r in v.replace("、", ",").split(","):
                            if r.strip():
                                stops[op][r.strip()].add(tuple(f["geometry"]["coordinates"][:2]))
    return {op: list(v) for op, v in lines.items()}, {op: {r: sorted(s) for r, s in v.items()} for op, v in stops.items()}


def clusters(points):
    left, out = set(points), []
    while left:
        stack = [left.pop()]
        group = list(stack)
        while stack:
            p = stack.pop()
            near = [q for q in left if abs(q[1] - p[1]) < .03 and dist(p, q) < SAME_AREA]
            left.difference_update(near)
            stack += near
            group += near
        out.append(group)
    return out


class Roads:
    def __init__(self, lines):
        self.lines, self.length = lines, [sum(dist(a, b) for a, b in zip(c, c[1:])) for c in lines]
        self.adj = collections.defaultdict(list)
        self.grid = collections.defaultdict(set)
        for i, c in enumerate(lines):
            self.adj[c[0]].append((c[-1], i))
            self.adj[c[-1]].append((c[0], i))
            for a, b in zip(c, c[1:]):
                n = max(1, int(dist(a, b) / 80))
                for k in range(n + 1):
                    self.grid[(int((a[0] + (b[0] - a[0]) * k / n) / CELL), int((a[1] + (b[1] - a[1]) * k / n) / CELL))].add(i)

    def near(self, p):
        """停留所の近くの線 [(距離, 線の番号)]"""
        x, y, k = int(p[0] / CELL), int(p[1] / CELL), math.cos(math.radians(p[1]))
        out = []
        for i in {i for u in (-1, 0, 1) for v in (-1, 0, 1) for i in self.grid.get((x + u, y + v), ())}:
            best = 1e9
            for a, b in zip(self.lines[i], self.lines[i][1:]):
                dx, dy = (b[0] - a[0]) * k, b[1] - a[1]
                ll = dx * dx + dy * dy
                t = max(0, min(1, ((p[0] - a[0]) * k * dx + (p[1] - a[1]) * dy) / ll)) if ll else 0
                best = min(best, math.hypot((p[0] - a[0]) * k - t * dx, p[1] - a[1] - t * dy) * 111195)
            if best <= STOP_REACH:
                out.append((best, i))
        return sorted(out)

    def search(self, start, factor):
        cost, prev, heap = {start: 0}, {}, [(0, start)]
        while heap:
            c, n = heapq.heappop(heap)
            if c > cost[n]:
                continue
            for m, i in self.adj[n]:
                e = c + self.length[i] * factor.get(i, OFF_ROUTE)
                if e < cost.get(m, 1e18):
                    cost[m], prev[m] = e, (n, i)
                    heapq.heappush(heap, (e, m))
        return cost, prev

    def trace(self, prev, end):
        out = []
        while end in prev:
            end, i = prev[end]
            out.append((end, i))
        return out[::-1]

    def coords(self, steps):
        out = []
        for start, i in steps:
            c = self.lines[i] if self.lines[i][0] == start else self.lines[i][::-1]
            out += c if not out else c[1:]
        return out

    def path(self, stops):
        """停留所の集まりを通る道。戻り値 (道の座標, 環状か, 通った停留所の割合)"""
        at = {s: self.near(s) for s in stops}
        at = {s: v for s, v in at.items() if v}
        if len(at) < 3:
            return None
        factor = {i: 1 for v in at.values() for _, i in v}
        ends = {n for v in at.values() for n in (self.lines[v[0][1]][0], self.lines[v[0][1]][-1])}
        a = next(iter(sorted(ends)))
        for _ in range(2):
            cost, prev = self.search(a, factor)
            reached = [n for n in ends if n in cost]
            b = max(reached, key=lambda n: (cost[n], n))
            a, origin = b, a
        steps = self.trace(prev, a)
        if not steps:
            return None
        covered = lambda s: sum(any(i in s for _, i in v) for v in at.values()) / len(at)
        used = {i for _, i in steps}
        share, loop = covered(used), False
        if share < 0.8:  # 通らない停留所が多ければ、別の道で始点へ戻る環状の路線かを試す
            cost, prev = self.search(a, {i: (6 if i in used else 1) for i in factor} | {i: 6 for i in used - set(factor)})
            back = self.trace(prev, origin)
            both = covered(used | {i for _, i in back})
            if back and both > share + 0.15:
                steps, share, loop = steps + back, both, True
        return self.coords(steps), loop, share


def work(job):
    op, lines, routes = job
    roads, out = Roads(lines), []
    for name, stops in sorted(routes.items()):
        for group in ([stops] if "空港" in name else clusters(stops)):
            if len(group) < 3:
                continue
            r = roads.path(group)
            if not r:
                continue
            path = simplify(r[0], 6)
            km = sum(dist(a, b) for a, b in zip(path, path[1:])) / 1000
            if km >= 0.8:
                out.append({"op": op, "name": name, "path": path, "loop": r[1], "share": round(r[2], 2), "km": round(km, 2), "stops": len(group)})
    return out


def build(want=None):
    lines, stops = read()
    jobs = [(op, lines[op], stops[op]) for op in sorted(stops, key=lambda o: -len(stops[o])) if op in lines and (want is None or op in want)]
    # 大きい会社は系統を分けて、4つのCPUで並行して進める
    split = [(op, l, dict(sorted(r.items())[k:k + 60])) for op, l, r in jobs for k in range(0, len(r), 60)]
    with ProcessPoolExecutor() as e:
        return [r for part in e.map(work, split) for r in part]
