// ===== フェリーと旅客船 =====
// data/ferries/*.json（tools/ferries.py で作る）の船を、陸を避けた海の道筋に沿って動かす。
// 航路の点線は地図の線として1回だけ登録し、毎コマ計算するのは航行中の船と、その後ろの航跡だけ。

const FERRY_COLOR = "#2dd4bf";
const FERRY_RAMP = 420;          // データに ramp がないときの、港を出て速度に乗るまで、港の手前で落とし始めてから着くまでの秒数
const FERRY_WAKE_PX = 26;        // 大型フェリーの航跡の長さ（画面での長さ。寄っても引いても同じ）
const FERRY_WAKE_STEPS = 7;
const SHIP_SIZES = [[4, 0.17], [7, 0.24], [11, 0.4], [14, 0.6]]; // 船の絵の大きさ [ズーム, 倍]
const SHIP_KINDS = { // 船の長さの半分、幅の半分、地図での大きさ、航跡の長さ
  large: { half: 30, beam: 6.2, scale: 1, wake: 1 },        // 夜行などの大型フェリー
  ferry: { half: 25, beam: 6.6, scale: 0.75, wake: 0.55 },  // 車も運ぶフェリー
  small: { half: 21, beam: 5.4, scale: 0.6, wake: 0.4 },    // 人だけを運ぶ船
  fast: { half: 26, beam: 4.4, scale: 0.65, wake: 0.8 }     // 高速船・ジェットフォイル
};

// 上を向いた船を真上から見た絵
function createShipImage(kind) {
  const size = 64, c = document.createElement("canvas");
  c.width = c.height = size;
  const ctx = c.getContext("2d");
  const { half, beam } = SHIP_KINDS[kind];
  ctx.translate(size / 2, size / 2);
  ctx.lineJoin = "round";
  const bow = kind === "fast" ? half * 1.3 : half * 0.75; // とがった船首の長さ
  const hull = (b, top, bottom) => {
    ctx.beginPath();
    ctx.moveTo(0, top);
    ctx.quadraticCurveTo(b, top + bow * 0.35, b, top + bow);
    ctx.lineTo(b * 0.9, bottom);
    ctx.lineTo(-b * 0.9, bottom);
    ctx.lineTo(-b, top + bow);
    ctx.quadraticCurveTo(-b, top + bow * 0.35, 0, top);
    ctx.closePath();
  };
  hull(beam, -half, half);
  ctx.lineWidth = 4; ctx.strokeStyle = "#07111f"; ctx.stroke();
  ctx.fillStyle = "#99f6e4"; ctx.fill();               // 甲板の縁（航路と同じ系統の色）
  hull(beam - 1.7, -half + 4, half - 1.5);
  ctx.fillStyle = "#f8fafc"; ctx.fill();
  ctx.fillStyle = "#64748b";                           // 操舵室の窓
  ctx.fillRect(-beam + 2.4, -half + bow * 0.95, beam * 2 - 4.8, 2.2);
  if (kind !== "small") {                              // 煙突
    ctx.fillStyle = "#0f766e";
    ctx.fillRect(-1.6, half * 0.42, 3.2, 5.5);
  }
  return ctx.getImageData(0, 0, size, size);
}

const shipImages = () => Object.fromEntries(Object.keys(SHIP_KINDS).map(k => [`ship-${k}`, createShipImage(k)]));

async function loadFerries(url) {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    return createFerries(await res.json());
  } catch (err) {
    console.warn("Ferry data load skipped:", err);
    return null;
  }
}

function createFerries(data) {
  const lines = data.groups.map(g => ({ ...g, cat: "ferry", color: FERRY_COLOR }));
  const sailings = [];
  const routes = data.routes.map(raw => {
    const path = raw.path, cum = [0];
    for (let i = 1; i < path.length; i++) cum.push(cum[i - 1] + trackDist(path[i - 1], path[i]));
    const route = {
      line: lines[raw.group], kind: raw.kind, operator: raw.operator, daily: raw.daily,
      ports: (raw.ports || raw.stops.map(([port]) => port)).map(port => data.ports[port]), // 画面の外まで続く航路では、本当の両端の港
      stops: raw.stops.map(([, at]) => cum[at]), // 道筋の始点から各港までの距離
      shape: { path, cum }, drawn: raw.draw !== false, minutes: raw.minutes, ramp: raw.ramp || FERRY_RAMP
    };
    // 便ごとの [向き, 出発(秒), 港ごとの着(秒), 港ごとの発(秒)]。前の日に出た便の出発は負の数になっている
    for (const [dir, start, arr, dep] of raw.sailings) {
      const stops = dir === 1 ? route.stops : [...route.stops].reverse();
      sailings.push({ route, dir, stops, start, arr, dep, end: start + arr[arr.length - 1] });
    }
    return route;
  });
  sailings.sort((a, b) => a.start - b.start);

  const place = (shape, d) => {
    const [lng, lat] = pointOnShape(shape, d);
    return { x: mercX(lng), y: mercY(lat), z: 0 };
  };

  return {
    lines, routes, ports: data.ports, credits: data.credits,
    ships: [], // いま航行中の船 { route, dir, x, y, z, bearing, wake }

    // metresPerPx: 画面1pxぶんの距離。航跡の長さを画面に合わせる
    update(sec, shown, metresPerPx) {
      const wake = FERRY_WAKE_PX * metresPerPx / FERRY_WAKE_STEPS;
      const look = Math.max(150, 2 * metresPerPx); // 向きは少し先と後ろから求め、曲がり角でなめらかに回す
      this.ships = [];
      for (const { route, dir, stops, start, arr, dep, end } of sailings) {
        if (start > sec) break;
        if (sec > end || !shown(route.line)) continue;
        const t = sec - start;
        let i = 0;
        while (i < stops.length - 2 && arr[i + 1] <= t) i++;
        const from = stops[i], leg = stops[i + 1] - from;
        const d = from + leg * runProgress(t - dep[i], arr[i + 1] - dep[i], route.ramp);
        const ship = { route, dir, ...place(route.shape, d) };
        const a = place(route.shape, d - look * dir), b = place(route.shape, d + look * dir);
        ship.bearing = Math.atan2(b.x - a.x, a.y - b.y) * 180 / Math.PI;
        const step = wake * SHIP_KINDS[route.kind].wake;
        ship.wake = [ship];
        for (let k = 1; k <= FERRY_WAKE_STEPS; k++) {
          const back = Math.min(k * step, Math.abs(d - from)); // 航跡は直前に出た港まで
          ship.wake.push(place(route.shape, d - back * dir));
          if (back < k * step) break;
        }
        this.ships.push(ship);
      }
    }
  };
}

const ferryLines = ferries => ({
  type: "FeatureCollection",
  features: ferries.routes.flatMap((route, i) => route.drawn ? [{
    type: "Feature",
    properties: { route: i, line: route.line.id, busy: Math.min(1, Math.sqrt(route.daily / 30)) },
    geometry: { type: "LineString", coordinates: route.shape.path }
  }] : [])
});

// 船の航跡を描くレイヤー。船そのものは電車と同じ createVehicleLayer が描く
function createFerryLayer(id, ferries) {
  let map, gl, painter, buffer, matrix = null;
  let data = new Float32Array(0);

  function setup() {
    const [lng, lat] = ferries.ports[0].slice(2);
    painter = createRibbonPainter(map, gl, [mercX(lng), mercY(lat)]);
    buffer = gl.createBuffer();
  }

  return {
    id, type: "custom", renderingMode: "2d",

    onAdd(m, context) {
      map = m; gl = context;
      setup();
      map.on("webglcontextrestored", setup);
    },

    render(_, m) {
      matrix = m;
      const size = ferries.ships.length * FERRY_WAKE_STEPS * 6 * FLIGHT_FLOATS;
      if (data.length < size) data = new Float32Array(Math.ceil(size * 1.5));
      let n = 0;
      for (const { route, wake } of ferries.ships) {
        const thin = SHIP_KINDS[route.kind].scale;
        for (let i = 0; i + 1 < wake.length; i++) { // 後ろへいくほど広がって消える
          n = painter.segment(data, n, wake[i], wake[i + 1], (1.2 + 0.35 * i) * thin, (1 - i / FERRY_WAKE_STEPS) ** 1.5, (1 - (i + 1) / FERRY_WAKE_STEPS) ** 1.5);
        }
      }
      if (n === 0) return;
      painter.begin(m, 0);
      painter.use(buffer, [0.75, 1, 0.95], 0.7);
      gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, n), gl.DYNAMIC_DRAW);
      gl.drawArrays(gl.TRIANGLES, 0, n / FLIGHT_FLOATS);
      painter.end();
    },

    // 船を createVehicleLayer の形式にして返す
    sprites() {
      const size = betweenStops(SHIP_SIZES, map ? map.getZoom() : 5);
      return ferries.ships.map(({ route, x, y, bearing }) =>
        ({ x, y, bearing, icon: `ship-${route.kind}`, flat: true, size: size * SHIP_KINDS[route.kind].scale, level: -1 }));
    },

    // 画面の point の近くにいる船 { route, dir }。なければ null
    nearest: point => nearestMover(map, matrix, 0, ferries.ships, point)
  };
}
