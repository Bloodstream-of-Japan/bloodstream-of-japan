"""data/tracks/*.json を作るための共通処理（線路の形・時刻・本数）。"""
import collections
import heapq
import json
import math
import os

RAW = os.environ.get("TRACK_RAW", "/mnt/project-files/realism/data")
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "tracks")
R = 6371000.0


def dist(a, b):
    """2点間の距離(m)。app.js の trackDist と同じ式。"""
    k = math.pi / 180
    x = (b[0] - a[0]) * k * math.cos((a[1] + b[1]) / 2 * k)
    y = (b[1] - a[1]) * k
    return R * math.hypot(x, y)


def cumulative(path):
    c = [0.0]
    for a, b in zip(path, path[1:]):
        c.append(c[-1] + dist(a, b))
    return c


def simplify(path, tol):
    """形をほぼ保ったまま点を間引く。残る点は元データの点そのもの。"""
    if len(path) < 3:
        return list(path)
    keep = {0, len(path) - 1}
    stack = [(0, len(path) - 1)]
    while stack:
        i, j = stack.pop()
        a, b = path[i], path[j]
        k = math.cos(math.radians(a[1]))
        dx, dy = (b[0] - a[0]) * k, b[1] - a[1]
        ll = dx * dx + dy * dy
        best, at = 0, None
        for m in range(i + 1, j):
            x, y = (path[m][0] - a[0]) * k, path[m][1] - a[1]
            t = max(0, min(1, (x * dx + y * dy) / ll)) if ll else 0
            d = math.hypot(x - t * dx, y - t * dy)
            if d > best:
                best, at = d, m
        if at is not None and best * 111195 > tol:
            keep.add(at)
            stack += [(i, at), (at, j)]
    return [path[i] for i in sorted(keep)]


def project(path, cum, p, start=0.0, end=None):
    """点 p に最も近い線路上の位置。(線路の始点からの距離m, 線路までの距離m)"""
    best = (0.0, 1e12)
    k = math.cos(math.radians(p[1]))
    for i in range(len(path) - 1):
        if cum[i + 1] < start or (end is not None and cum[i] > end):
            continue
        a, b = path[i], path[i + 1]
        dx, dy = (b[0] - a[0]) * k, b[1] - a[1]
        ll = dx * dx + dy * dy
        t = max(0, min(1, ((p[0] - a[0]) * k * dx + (p[1] - a[1]) * dy) / ll)) if ll else 0
        d = math.hypot((p[0] - a[0]) * k - t * dx, p[1] - a[1] - t * dy) * 111195
        pos = cum[i] + t * (cum[i + 1] - cum[i])
        if d < best[1] and pos >= start - 1:
            best = (pos, d)
    return best


def project_sequence(path, cum, pts):
    """駅の並びを、線路に沿って後戻りしない位置の列にする（環状や8の字の路線でも使える）。"""
    n = len(pts)
    cands = []
    for p in pts:
        near = []
        k = math.cos(math.radians(p[1]))
        for i in range(len(path) - 1):
            a, b = path[i], path[i + 1]
            dx, dy = (b[0] - a[0]) * k, b[1] - a[1]
            ll = dx * dx + dy * dy
            t = max(0, min(1, ((p[0] - a[0]) * k * dx + (p[1] - a[1]) * dy) / ll)) if ll else 0
            d = math.hypot((p[0] - a[0]) * k - t * dx, p[1] - a[1] - t * dy) * 111195
            near.append((d, cum[i] + t * (cum[i + 1] - cum[i])))
        lim = max(150, min(near)[0] * 1.5)
        cands.append([(d, pos) for d, pos in near if d <= lim])
    # 同じ駅を2回通る線路では、短くまとまる方を選ぶ
    prev = [(d - pos * 1e-3, pos, None) for d, pos in cands[0]]
    hist = [prev]
    for c in cands[1:]:
        order = sorted(range(len(prev)), key=lambda q: prev[q][1])
        cur, j, best = [], 0, None
        for d, pos in sorted(c, key=lambda q: q[1]):
            while j < len(order) and prev[order[j]][1] < pos - 1:
                if best is None or prev[order[j]][0] < prev[best][0]:
                    best = order[j]
                j += 1
            if best is not None:
                cur.append((prev[best][0] + d, pos, best))
        if not cur:
            return None
        hist.append(cur)
        prev = cur
    cost = lambda q: prev[q][0] + prev[q][1] * 1e-3
    i = min(range(len(prev)), key=cost)
    last, out = i, []
    for h in range(n - 1, -1, -1):
        out.append(hist[h][i][1])
        i = hist[h][i][2]
    return out[::-1], (cost(last) - (out[0] - out[-1]) * 1e-3) / n


class Graph:
    def __init__(self):
        self.adj = collections.defaultdict(list)
        self.grid = collections.defaultdict(list)

    def add(self, coords, weight=1.0):
        pts = [tuple(c[:2]) for c in coords]
        for a, b in zip(pts, pts[1:]):
            if a != b:
                w = dist(a, b)
                self.adj[a].append((b, w, weight))
                self.adj[b].append((a, w, weight))

    def index(self):
        for n in self.adj:
            self.grid[(int(n[0] * 100), int(n[1] * 100))].append(n)

    def stitch(self, radius):
        """元データで端どうしが少し離れている所をつなぐ。"""
        comp, n = {}, 0
        for s in self.adj:
            if s in comp:
                continue
            stack, comp[s] = [s], n
            while stack:
                for m, _, _ in self.adj[stack.pop()]:
                    if m not in comp:
                        comp[m] = n
                        stack.append(m)
            n += 1
        gaps = []
        for e in [q for q in self.adj if len({m for m, _, _ in self.adj[q]}) == 1]:
            for d, m in self.nearest(e, radius, 400):
                if comp[m] != comp[e]:
                    gaps.append((d, e, m))
                    break
        for d, a, b in gaps:
            self.adj[a].append((b, d, 3.0))
            self.adj[b].append((a, d, 3.0))
        return gaps

    def nearest(self, p, radius, count=8, preferred=False):
        x, y = int(p[0] * 100), int(p[1] * 100)
        r = int(radius / 600) + 1
        c = [(dist(p, n), n) for i in range(-r, r + 1) for j in range(-r, r + 1)
             for n in self.grid.get((x + i, y + j), ())
             if not preferred or any(w == 1.0 for _, _, w in self.adj[n])]
        return [q for q in sorted(c)[:count] if q[0] <= radius]

    def route(self, layers):
        """layers: 経由地ごとの候補 {点: 追加コスト}。候補の組み合わせも含めて最短の1本を返す。"""
        cost = dict(layers[0])
        steps = []
        for goals in layers[1:]:
            d, prev, left = dict(cost), {}, set(goals)
            h = [(c, n) for n, c in cost.items()]
            heapq.heapify(h)
            while h and left:
                c, n = heapq.heappop(h)
                if c > d.get(n, 1e18):
                    continue
                left.discard(n)
                for m, w, f in self.adj[n]:
                    e = c + w * f
                    if e < d.get(m, 1e18):
                        d[m] = e
                        prev[m] = n
                        heapq.heappush(h, (e, m))
            steps.append(prev)
            cost = {n: d[n] + c for n, c in goals.items() if n in d}
            if not cost:
                return None
        n = min(cost, key=cost.get)
        out = [n]
        for prev in reversed(steps):
            while n in prev:
                n = prev[n]
                out.append(n)
        return out[::-1]


# ---- 時刻・本数 ----

def run_time(d, vmax_kmh, acc):
    v = vmax_kmh / 3.6
    return d / v + v / acc if d >= v * v / acc else 2 * math.sqrt(d / acc)


def pattern(shape, stops, vmax, acc, dwell):
    t, arr, dep = 0.0, [], []
    for i, s in enumerate(stops):
        if i:
            t += run_time(abs(s - stops[i - 1]), vmax, acc)
        arr.append(round(t))
        if 0 < i < len(stops) - 1:
            t += dwell
        dep.append(round(t))
    return [shape, [round(s) for s in stops], arr, dep]


# 1日の本数を時間帯に割り振る重み（朝夕ラッシュを厚くした推定値。実際の発車時刻ではない）
PROFILE = {5: .6, 6: 1.1, 7: 1.75, 8: 1.8, 9: 1.3, 10: 1, 11: 1, 12: 1, 13: 1, 14: 1, 15: 1.05,
           16: 1.15, 17: 1.35, 18: 1.4, 19: 1.3, 20: 1.15, 21: 1.05, 22: .9, 23: .65, 24: .15}


def quantile(q):
    total = sum(PROFILE.values())
    x = q * total
    for h in sorted(PROFILE):
        if x <= PROFILE[h]:
            return (h + x / PROFILE[h] * (.5 if h == 24 else 1)) * 3600
        x -= PROFILE[h]
    return 24.5 * 3600


def smooth_counts(c, tol=0.05):
    """区間ごとの本数の細かな差（数本）をならす。"""
    c = list(c)
    changed = True
    while changed:
        changed = False
        for i in range(len(c) - 1):
            if c[i] != c[i + 1] and abs(c[i] - c[i + 1]) <= tol * max(c[i], c[i + 1]):
                a = i
                while a > 0 and c[a - 1] == c[i]:
                    a -= 1
                b = i + 1
                while b < len(c) - 1 and c[b + 1] == c[i + 1]:
                    b += 1
                m = round((c[i] * (i - a + 1) + c[i + 1] * (b - i)) / (b - a + 1))
                c[a:b + 1] = [m] * (b - a + 1)
                changed = True
    return c


def trips_from_counts(counts):
    """区間ごとの本数から、各区間の本数がちょうど合う列車の集まり (始, 終, 並び順0-1) を作る。"""
    n = max(counts)
    phi = (math.sqrt(5) - 1) / 2
    rank = {k: r for r, k in enumerate(sorted(range(1, n + 1), key=lambda k: (k * phi) % 1))}
    for k in range(1, n + 1):
        i = 0
        while i < len(counts):
            if counts[i] >= k:
                j = i
                while j + 1 < len(counts) and counts[j + 1] >= k:
                    j += 1
                yield i, j + 1, (rank[k] + 0.5) / n
                i = j + 1
            else:
                i += 1


class Line:
    def __init__(self, source):
        self.source = source
        self.draw_tol = 35  # 線を描くとき、これくらい近い線路は1本にまとめる(m)
        self.shapes, self.patterns, self.trips, self.key = [], [], collections.defaultdict(list), {}

    def add(self, pat, start):
        k = json.dumps(pat)
        if k not in self.key:
            self.key[k] = len(self.patterns)
            self.patterns.append(pat)
        self.trips[self.key[k]].append(round(start))

    def draw_parts(self):
        """重なる線路を1回だけ描くための範囲 [形, 始点番号, 終点番号]。"""
        cell = 0.0006
        seen = collections.defaultdict(list)
        out = []
        order = sorted(range(len(self.shapes)), key=lambda i: -cumulative(self.shapes[i])[-1])
        for s in order:
            p = self.shapes[s]
            new = []
            for a, b in zip(p, p[1:]):
                n = max(1, int(dist(a, b) / 60))
                pts = [(a[0] + (b[0] - a[0]) * (i + .5) / n, a[1] + (b[1] - a[1]) * (i + .5) / n) for i in range(n)]
                hit = 0
                for q in pts:
                    x, y = int(q[0] / cell), int(q[1] / cell)
                    hit += any(dist(q, z) < self.draw_tol + 35 for i in (-1, 0, 1) for j in (-1, 0, 1)
                               for z in seen.get((x + i, y + j), ()))
                new.append((hit * 2 < n, pts))
            i = 0
            while i < len(new):
                if new[i][0]:
                    j = i
                    while j + 1 < len(new) and new[j + 1][0]:
                        j += 1
                    out.append([s, i, j + 1])
                    i = j + 1
                else:
                    i += 1
            for _, pts in new:
                for q in pts:
                    seen[(int(q[0] / cell), int(q[1] / cell))].append(q)
        return out

    def dump(self):
        assert self.trips and self.shapes
        # 小さくするため、駅の並びをまとめ、時刻は差分で持つ（app.js の loadTracks で元に戻す）
        paths, ix, pats = [], {}, []
        delta = lambda v: [v[0]] + [b - a for a, b in zip(v, v[1:])]
        for shape, stops, arr, dep in self.patterns:
            k = json.dumps([shape, stops])
            if k not in ix:
                ix[k] = len(paths)
                paths.append([shape, delta(stops)])
            wait = [b - a for a, b in zip(arr, dep)]
            pats.append([ix[k], delta(arr)] + ([wait] if any(wait) else []))
        trips = [[p, *delta(sorted(v))] for p, v in sorted(self.trips.items())]
        return {"src": self.source, "shapes": [[[round(x, 6), round(y, 6)] for x, y in s] for s in self.shapes],
                "draw": self.draw_parts(), "paths": paths, "patterns": pats, "trips": trips}


def write(region, credits, lines, out=OUT):
    os.makedirs(out, exist_ok=True)
    path = os.path.join(out, region + ".json")
    with open(path, "w", encoding="utf-8") as f:
        f.write('{"credits":' + json.dumps(credits, ensure_ascii=False, separators=(",", ":")) + ',\n"lines":{\n')
        f.write(",\n".join(json.dumps(k) + ":" + json.dumps(v.dump(), separators=(",", ":")) for k, v in lines.items()))
        f.write("\n}}\n")
    print(region, "%.2f MB" % (os.path.getsize(path) / 1e6), {k: sum(len(t) for t in v.trips.values()) for k, v in lines.items()})
