// ===== たくさんのバスを軽く動かす =====
// 1日の便は十数万本ある。10分ごとに「その時間に走る便」の一覧を作っておき、毎コマはその中だけを計算する。
// 位置は vehicles.js の createBusLayer にまとめて渡す。

const BUS_SLOT_SEC = 600;
const BUS_STOP_M = 380;  // 停留所の位置が分からない路線で、停まる間隔
const BUS_SIDE_M = 5;    // 道の中心から寄せる幅

function decodePolyline(text) {
  const path = [];
  let i = 0, lat = 0, lng = 0;
  const next = () => {
    let shift = 0, value = 0, c;
    do { c = text.charCodeAt(i++) - 63; value |= (c & 31) << shift; shift += 5; } while (c >= 32);
    return value & 1 ? ~(value >> 1) : value >> 1;
  };
  while (i < text.length) { lat += next(); lng += next(); path.push([lng / 1e5, lat / 1e5]); }
  return path;
}

// 道順を、毎コマの計算に使う形（メルカトル座標と始点からの距離）に直す
function busShape(path) {
  const n = path.length, x = new Float64Array(n), y = new Float64Array(n), d = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    x[i] = mercX(path[i][0]); y[i] = mercY(path[i][1]);
    d[i] = i ? d[i - 1] + trackDist(path[i - 1], path[i]) : 0;
  }
  return { x, y, d, side: BUS_SIDE_M / (40075017 * Math.cos(path[0][1] * Math.PI / 180)) };
}

// 一度に作ると画面が一瞬止まるので、データを小分けにして間に休みを入れる
const busPause = () => new Promise(done => setTimeout(done));

// rightHand: 右側通行の街（ニューヨーク）
function createBusFleet({ rightHand = false } = {}) {
  const kinds = [];  // 走り方: { shape, stops, arr, length(秒), back }。stops がなければ一定の間隔で停まる
  const runs = [];   // { kind, start, end, at（道順の何番目の線の上か）, leg }
  const slots = new Map(); // 時間帯の番号 → その間に走る便

  function add(kind, start) {
    const run = { kind, start, end: start + kind.length, at: 0, leg: 0 };
    runs.push(run);
    for (let s = Math.floor(run.start / BUS_SLOT_SEC); s <= Math.floor(run.end / BUS_SLOT_SEC); s++) {
      if (!slots.has(s)) slots.set(s, []);
      slots.get(s).push(run);
    }
  }

  function place(run, sec, out, k) {
    const { shape, stops, arr, length, back } = run.kind;
    const t = sec - run.start, total = shape.d[shape.d.length - 1];
    let along;
    if (stops) {
      let i = run.leg;
      while (i > 0 && arr[i] > t) i--;
      while (i < arr.length - 2 && arr[i + 1] <= t) i++;
      run.leg = i;
      const time = arr[i + 1] - arr[i], wait = i + 2 < arr.length ? Math.min(10, time * 0.15) : 0;
      along = stops[i] + (stops[i + 1] - stops[i]) * runProgress(t - arr[i], time - wait, 10);
    } else {
      const legs = Math.max(1, Math.round(total / BUS_STOP_M)), u = (t / length) * legs, i = Math.min(legs - 1, Math.floor(u));
      along = (i + runProgress(u - i, 0.88, 0.1)) / legs * total;
    }
    const d = back ? total - along : along;
    let i = run.at;
    while (i > 0 && shape.d[i] > d) i--;
    while (i < shape.d.length - 2 && shape.d[i + 1] <= d) i++;
    run.at = i;
    const f = Math.min(1, Math.max(0, (d - shape.d[i]) / (shape.d[i + 1] - shape.d[i] || 1)));
    const dx = shape.x[i + 1] - shape.x[i], dy = shape.y[i + 1] - shape.y[i];
    // メルカトル座標は下向きが正なので、進む向きの左は (dy, -dx)
    const side = (back !== rightHand ? -1 : 1) * shape.side / (Math.hypot(dx, dy) || 1);
    out[k] = shape.x[i] + dx * f + dy * side;
    out[k + 1] = shape.y[i] + dy * f - dx * side;
  }

  return {
    runs,
    positions: new Float64Array(0), // x, y の並び（メルカトル座標）
    count: 0,

    // 時刻表のある路線。書式は data/tracks/*.json と同じ差分の並びで、道順は文字列（polyline）でもよい
    async addTimetable({ shapes, paths, patterns, trips }) {
      const sums = deltas => { let sum = 0; return Float64Array.from(deltas, d => (sum += d)); };
      const roads = shapes.map(s => busShape(typeof s === "string" ? decodePolyline(s) : s));
      const places = paths.map(([road, stops]) => ({ shape: roads[road], stops: sums(stops) }));
      for (const [n, [p, ...starts]] of trips.entries()) {
        if (n % 500 === 499) await busPause();
        const [place, times] = patterns[p];
        const arr = sums(times);
        const kind = { ...places[place], arr, length: arr[arr.length - 1], back: false };
        for (const start of sums(starts)) add(kind, start);
      }
    },

    // 1日の本数だけ決まっている路線。時間帯ごとの割合 profile に合わせて発車時刻を散らす
    async addEstimated({ speed, profile, routes }) {
      const whole = profile.reduce((sum, [, share]) => sum + share, 0);
      const timeAt = q => {
        let left = q * whole;
        for (const [hour, share] of profile) {
          if (left <= share) return (hour + left / share) * 3600;
          left -= share;
        }
        return 24 * 3600;
      };
      for (const [n, [text, trips]] of routes.entries()) {
        if (n % 100 === 99) await busPause();
        const shape = busShape(decodePolyline(text));
        const length = shape.d[shape.d.length - 1] / speed;
        for (const back of [false, true]) {
          const kind = { shape, length, back };
          const shift = (n * 0.618034 + (back ? 0.5 : 0)) % 1; // 路線どうしの発車がそろわないようにずらす
          for (let i = 0; i < trips; i++) add(kind, Math.round(timeAt((i + shift) / trips)));
        }
      }
    },

    update(sec) {
      const list = slots.get(Math.floor(sec / BUS_SLOT_SEC)) || [];
      if (this.positions.length < list.length * 2) this.positions = new Float64Array(list.length * 2);
      let n = 0;
      for (const run of list) {
        if (sec < run.start || sec > run.end) continue;
        place(run, sec, this.positions, n * 2);
        n++;
      }
      this.count = n;
    }
  };
}
