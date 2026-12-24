// ===== 飛行機 =====
// 全国（data/flights/japan.json、tools/flights.py で作る）は、空港から空港へ弧を描いて飛ばす。
// 東京・関西・ロンドン・ニューヨーク（tools/flights_regional.py で作る）は、滑走路からの離陸と着陸を見せる。
// 高さは見やすいように引いた画面では大げさに持ち上げ、寄るほど実際の高さに近づける。
// 航路の線は最初に1回だけ GPU に渡し、毎コマ計算するのは飛んでいる機体と、その後ろの尾だけ。

const FLIGHT_COLOR = "#38bdf8";
const FLIGHT_BOW = 0.045;        // 航路を左へふくらませる幅（距離に対する割合）。行きと帰りが重ならない
const FLIGHT_TAXI = [480, 300];  // 出発してから離陸まで、着陸してから到着までの秒数
const FLIGHT_TRAIL = [[5.5, 540], [8, 150], [11, 25]]; // 尾の長さ [ズーム, 地図の中の秒数]。寄っても画面を横切らないように短くする
const FLIGHT_TRAIL_STEPS = 8;
const FLIGHT_ARC_STEPS = 40;
const FLIGHT_REACH = 14;         // マウスがこの距離(px)以内なら「指した」とみなす
const FLIGHT_LIFT = [[6, 9], [10, 1]]; // 高さの倍率 [ズーム, 倍]
const PLANE_SIZES = [[4, 0.17], [7, 0.25], [11, 0.38]]; // 機体の絵の大きさ [ズーム, 倍]

function betweenStops(stops, zoom) {
  let i = 1;
  while (i < stops.length - 1 && stops[i][0] < zoom) i++;
  const [z0, a] = stops[i - 1], [z1, b] = stops[i];
  return a + (b - a) * Math.min(1, Math.max(0, (zoom - z0) / (z1 - z0)));
}

// 上を向いた機体の絵。wide: 大型機、narrow: 中・小型機、prop: プロペラ機
function createPlaneImage(kind) {
  const size = 64, c = document.createElement("canvas");
  c.width = c.height = size;
  const ctx = c.getContext("2d");
  const { half, body, wing, chord, sweep, tail } = {
    wide: { half: 29, body: 3.7, wing: 28, chord: 11, sweep: 15, tail: 11 },
    narrow: { half: 25, body: 3, wing: 23, chord: 8.5, sweep: 11, tail: 9 },
    prop: { half: 21, body: 2.7, wing: 23, chord: 5.5, sweep: 1, tail: 8.5 }
  }[kind];
  ctx.translate(size / 2, size / 2);
  // 左右対称の形を、右半分の点から作る
  const mirror = points => {
    ctx.beginPath();
    points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    [...points].reverse().forEach(([x, y]) => ctx.lineTo(-x, y));
    ctx.closePath();
  };
  const paint = () => {
    mirror([[0, -5], [body, -5], [wing, -5 + sweep], [wing, -2 + sweep], [body, -5 + chord], [0, -5 + chord]]);
    ctx.stroke(); ctx.fill();
    mirror([[0, half - 8], [tail, half - 3], [tail, half - 0.5], [0, half - 2]]);
    ctx.stroke(); ctx.fill();
    for (const side of [-1, 1]) { // エンジン
      ctx.beginPath();
      ctx.ellipse(side * wing * 0.36, kind === "prop" ? -6 : -4 + sweep * 0.3, 1.7, 4, 0, 0, Math.PI * 2);
      ctx.stroke(); ctx.fill();
    }
    ctx.beginPath();
    ctx.ellipse(0, 0, body, half, 0, 0, Math.PI * 2);
    ctx.stroke(); ctx.fill();
  };
  // 先に縁だけを描き、上から白い機体を重ねて、線や街の明かりの上でも形が見えるようにする
  ctx.lineJoin = "round";
  ctx.lineWidth = 4; ctx.strokeStyle = ctx.fillStyle = "#07111f";
  paint();
  ctx.lineWidth = 0.01; ctx.fillStyle = "#f8fafc";
  paint();
  return ctx.getImageData(0, 0, size, size);
}

const planeImages = () => Object.fromEntries(["wide", "narrow", "prop"].map(k => [`plane-${k}`, createPlaneImage(k)]));

async function loadFlights(url) {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    return createFlights(await res.json());
  } catch (err) {
    console.warn("Flight data load skipped:", err);
    return null;
  }
}

// 離陸順に並んだ便から、いま飛んでいる機体を集める。locate(route, u) は、飛行時間の割合 u のときの位置と向き
function flyingPlanes(flights, locate, sec, shown, zoom) {
  const trailSec = betweenStops(FLIGHT_TRAIL, zoom), planes = [];
  for (const { route, start, end } of flights) {
    if (start > sec) break;
    if (sec > end || !shown(route.line)) continue;
    const span = end - start, u = (sec - start) / span;
    const plane = Object.assign(locate(route, u), { route, trail: [] });
    for (let i = 0; i <= FLIGHT_TRAIL_STEPS; i++) {
      const v = u - (i / FLIGHT_TRAIL_STEPS) * trailSec / span;
      plane.trail.push(locate(route, Math.max(0, v)));
      if (v <= 0) break;
    }
    planes.push(plane);
  }
  return planes;
}

// 機体の絵と大きさ。seats は平均の座席数（貨物専用機は0、分からなければ null）
function planeLook(seats, metres) {
  if (seats >= 230) return { icon: "plane-wide", scale: 1.15 };
  if (seats && seats <= 78 && metres < 650000) return { icon: "plane-prop", scale: 0.82 };
  return { icon: "plane-narrow", scale: seats && seats <= 78 ? 0.82 : 0.95 };
}

function createFlights(data) {
  if (data.runways) return createLocalFlights(data);
  // 路線フィルターには、空港ごとのまとまりとして出す
  const lines = data.groups.map(g => ({ ...g, cat: "air", color: FLIGHT_COLOR }));
  const routes = [];
  const flights = [];
  for (const [a, b, group, seats, goMinutes, backMinutes, go, back] of data.routes) {
    for (const [from, to, minutes, starts] of [[a, b, goMinutes, go], [b, a, backMinutes, back]]) {
      if (starts.length === 0) continue;
      const [p, q] = [data.airports[from], data.airports[to]];
      const metres = trackDist([p[2], p[3]], [q[2], q[3]]);
      const x = mercX(p[2]), y = mercY(p[3]), dx = mercX(q[2]) - x, dy = mercY(q[3]) - y;
      const total = minutes * 60;
      const [taxiOut, taxiIn] = FLIGHT_TAXI.map(t => Math.min(t, total * 0.15));
      const route = {
        line: lines[group], from: p, to: q, minutes, daily: starts.length, x, y, dx, dy,
        // 巡航の高さ。短い路線ほど低い。メルカトル座標の長さに直しておく
        top: Math.min(11000, 1500 + metres * 0.013) / (40075017 * Math.cos((p[3] + q[3]) / 2 * Math.PI / 180)),
        ...planeLook(seats, metres)
      };
      routes.push(route);
      for (const start of starts) flights.push({ route, start: start + taxiOut, end: start + total - taxiIn });
    }
  }
  flights.sort((f, g) => f.start - g.start);

  // 航路の上の、割合 p の地点
  function at(route, p) {
    const bow = FLIGHT_BOW * 4 * p * (1 - p), edge = Math.abs(2 * p - 1);
    return { // 下向きが正なので、進む向きの左は (dy, -dx)
      x: route.x + route.dx * p + route.dy * bow,
      y: route.y + route.dy * p - route.dx * bow,
      z: route.top * (1 - edge * edge * edge)
    };
  }
  // 出発からの時間の割合 u を、進んだ割合に直す（離陸と着陸の前後はゆっくり）
  const progress = u => 0.35 * u + 0.65 * runProgress(u, 1, 0.22);
  function locate(route, u) {
    const p = progress(u), bend = FLIGHT_BOW * 4 * (1 - 2 * p); // 弧の傾き
    return Object.assign(at(route, p), {
      bearing: Math.atan2(route.dx + route.dy * bend, -(route.dy - route.dx * bend)) * 180 / Math.PI
    });
  }

  return {
    lines, routes, airports: data.airports, credits: data.credits,
    outlines: routes.map(route => ({
      line: route.line, busy: Math.min(1, Math.sqrt(route.daily / 50)),
      points: Array.from({ length: FLIGHT_ARC_STEPS + 1 }, (_, i) => at(route, i / FLIGHT_ARC_STEPS))
    })),
    opacity: 0.26, // 航路の線の濃さ
    planes: [], // いま飛んでいる機体 { route, x, y, z, bearing, trail }
    update(sec, shown, zoom) { this.planes = flyingPlanes(flights, locate, sec, shown, zoom); }
  };
}

// ===== 空港のまわりの離着陸 =====
// 離陸: 滑走路を走り、まっすぐ上がってから行き先の方角へ曲がる。着陸: 滑走路の延長線に乗ってから、まっすぐ降りる。
// 遠くは描かず、空港から LOCAL_REACH までを飛ばす。単位はメートルと秒
const LOCAL_REACH = 260000;
const LOCAL_TURN = 4500;                       // 曲がる半径
const LOCAL_STRAIGHT = { out: 3500, in: 15000 }; // 滑走路の先（手前）をまっすぐ飛ぶ長さ
const LOCAL_ROLL = { out: 2200, in: 1900 };    // 滑走路の上を走る長さ
const LOCAL_CLIMB = { out: 130000, in: 200000 }; // 高さの変わり方。小さいほど急
const LOCAL_TOP = 11000;

// 滑走路の端 (0, 0) から向き heading（北から時計回り、ラジアン）へ出て、まっすぐ飛んでから goals の地点を順に通る線。
// 座標は東と北が正。返すのは points: [東, 北, 端からの道のり] の並び（マイナスの道のりは滑走路の上）、
// bend: 最後に曲がり終えるまでの道のり、turns: 曲がった左右の並び
function localPath(heading, straight, roll, goals) {
  const ex = Math.sin(heading), ey = Math.cos(heading), R = LOCAL_TURN;
  const points = [[-ex * roll, -ey * roll, -roll], [-ex * roll / 2, -ey * roll / 2, -roll / 2], [0, 0, 0]];
  const add = (x, y, s) => { if (s - points[points.length - 1][2] > 1) points.push([x, y, s]); };
  let x = ex * straight, y = ey * straight, s = straight;
  let bend = s, turns = "";
  add(x, y, s);
  for (const [tx, ty] of goals) {
    // いまの向きから円を描いて曲がり、目的地へまっすぐ向かう。左右のうち近いほう
    let best = null;
    for (const side of [1, -1]) { // 1: 右へ、-1: 左へ
      const cx = x + Math.cos(heading) * side * R, cy = y - Math.sin(heading) * side * R; // 曲がる円の中心
      const d = Math.hypot(tx - cx, ty - cy);
      if (d <= R) continue;
      const leave = Math.atan2(tx - cx, ty - cy) + side * Math.asin(R / d);
      const turn = (((leave - heading) * side) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
      const length = turn * R + Math.sqrt(d * d - R * R);
      if (!best || length < best.length) best = { side, cx, cy, turn, length };
    }
    const { side, cx, cy, turn } = best, steps = Math.max(1, Math.ceil(turn / 0.12)), begin = heading;
    for (let i = 1; i <= steps; i++) {
      heading = begin + side * turn * i / steps;
      add(cx - Math.cos(heading) * side * R, cy + Math.sin(heading) * side * R, s + turn * R * i / steps);
    }
    x = cx - Math.cos(heading) * side * R; y = cy + Math.sin(heading) * side * R; s += turn * R;
    bend = s; turns += side;
    const rest = Math.hypot(tx - x, ty - y), pieces = Math.ceil(rest / 16000);
    for (let i = 1; i <= pieces; i++) add(x + (tx - x) * i / pieces, y + (ty - y) * i / pieces, s + rest * i / pieces);
    x = tx; y = ty; s += rest;
  }
  return { points, bend, turns };
}

// 行き先の方角（北から時計回り、ラジアン）。遠い所へは地球の丸みに沿った最短の向き
function headingTo([lng1, lat1], [lng2, lat2]) {
  const k = Math.PI / 180, d = (lng2 - lng1) * k;
  return Math.atan2(Math.sin(d) * Math.cos(lat2 * k), Math.cos(lat1 * k) * Math.sin(lat2 * k) - Math.sin(lat1 * k) * Math.cos(lat2 * k) * Math.cos(d));
}

function createLocalFlights(data) {
  const lines = data.groups.map(g => ({ ...g, cat: "air", color: FLIGHT_COLOR }));
  const routes = [], flights = [], outlines = [], trunks = new Map();

  // gate は滑走路と遠くの空との間で通る地点 [経度, 緯度] の並び（滑走路に近い順）
  // way: "out" 離陸 / "in" 着陸。runway は [離陸を始める（降りる）端の経度, 緯度, 反対の端の経度, 緯度]
  function addRoute(way, home, away, runway, gate, extra, starts) {
    const [lng1, lat1, lng2, lat2] = runway;
    const unit = 1 / (40075017 * Math.cos(lat1 * Math.PI / 180)); // 1m のメルカトル座標での長さ
    const along = headingTo([lng1, lat1], [lng2, lat2]);
    const length = trackDist([lng1, lat1], [lng2, lat2]);
    const out = way === "out";
    // 離陸は走り終える所、着陸は降りる所を原点にし、着陸は外へ向かう線を作って逆にたどる
    const from = out ? Math.min(LOCAL_ROLL.out, length * 0.85) : 0;
    const ox = mercX(lng1) + Math.sin(along) * from * unit, oy = mercY(lat1) - Math.cos(along) * from * unit;
    const place = [home[2], home[3]], goal = [away[2], away[3]];
    const reach = Math.min(LOCAL_REACH, trackDist(place, goal)), toward = headingTo(place, goal);
    const roll = out ? from : Math.min(LOCAL_ROLL.in, length * 0.85);
    const { points: raw, bend, turns } = localPath(out ? along : along + Math.PI, LOCAL_STRAIGHT[way], roll,
      [...gate.map(([lng, lat]) => [(mercX(lng) - ox) / unit, (oy - mercY(lat)) / unit]), [Math.sin(toward) * reach, Math.cos(toward) * reach]]);
    const points = raw.map(([x, y, s]) => ({
      x: ox + x * unit, y: oy - y * unit,
      // 近い空港どうしでは、相手の空港の手前で低くなる
      z: LOCAL_TOP * unit * (s <= 0 ? 0 : (1 - Math.exp(-s / LOCAL_CLIMB[way])) * (reach < LOCAL_REACH ? Math.min(1, (raw[raw.length - 1][2] - s) / 60000) : 1)),
      s
    }));
    const speed = s => s < 0 ? Math.max(12, 75 * Math.sqrt(1 + s / roll)) : 75 + 155 * (1 - Math.exp(-s / 55000));
    points[0].t = 0;
    for (let i = 1; i < points.length; i++) {
      points[i].t = points[i - 1].t + (points[i].s - points[i - 1].s) / speed((points[i].s + points[i - 1].s) / 2);
    }
    const total = points[points.length - 1].t;
    if (!out) {
      points.reverse();
      points.forEach(p => { p.t = total - p.t; });
    }
    const route = { ...extra, from: out ? home : away, to: out ? away : home, points, total };
    routes.push(route);
    // starts は離陸または着陸の時刻
    for (const start of starts) flights.push({ route, start: out ? start : start - total, end: out ? start + total : start });
    // 滑走路の前後から曲がり終わるまでは、同じ方へ曲がる路線どうしで重なる。明るくなりすぎないよう、いちばん長いものを1回だけ描く
    outlines.push({ line: route.line, busy: Math.min(1, Math.sqrt(starts.length / 30)) * 0.8, points: points.filter(p => p.s >= bend - 1) });
    const key = `${route.line.id} ${way} ${runway} ${gate} ${turns}`;
    if (!(trunks.get(key)?.bend >= bend)) trunks.set(key, { line: route.line, busy: 0.9, bend, points: points.filter(p => p.s <= bend) });
  }

  for (const [here, there, group, seats, minutes, daily, outRunway, inRunway, departures, arrivals, outGate = [], inGate = []] of data.routes) {
    const home = data.airports[here], away = data.places[there];
    const extra = { line: lines[group], daily, minutes, ...planeLook(seats, trackDist([home[2], home[3]], [away[2], away[3]])) };
    if (departures.length) addRoute("out", home, away, data.runways[outRunway], outGate, extra, departures);
    if (arrivals.length) addRoute("in", home, away, data.runways[inRunway], inGate, extra, arrivals);
  }
  flights.sort((f, g) => f.start - g.start);
  const faint = Math.min(1, Math.sqrt(250 / outlines.length)); // 路線が多い地域ほど1本を薄くする
  for (const o of outlines) o.faint = faint;

  function locate({ points, total }, u) {
    const t = u * total;
    let lo = 0, hi = points.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (points[mid].t <= t) lo = mid; else hi = mid;
    }
    const a = points[lo], b = points[hi], f = Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t || 1)));
    // 向きは前後の区間となめらかにつなぐ
    const angle = i => Math.atan2(points[i + 1].x - points[i].x, points[i].y - points[i + 1].y);
    const now = angle(lo), next = f < 0.5 ? angle(Math.max(0, lo - 1)) : angle(Math.min(points.length - 2, lo + 1));
    const swing = Math.atan2(Math.sin(next - now), Math.cos(next - now));
    return {
      x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f,
      bearing: (now + (Math.abs(swing) < 0.3 ? swing * Math.abs(f - 0.5) : 0)) * 180 / Math.PI
    };
  }

  return {
    lines, routes, airports: data.airports, credits: data.credits,
    outlines: [...outlines, ...trunks.values()], opacity: 0.17, // 街の上に線が重なるので、全国より薄くする
    planes: [],
    update(sec, shown, zoom) { this.planes = flyingPlanes(flights, locate, sec, shown, zoom); }
  };
}

// 線は、両端を画面の座標に写してから太さを付ける。寄っても引いても同じ太さに見える
const FLIGHT_VERT = `
attribute vec3 a_from; attribute vec3 a_to; attribute vec4 a_shape;
uniform mat4 u_matrix; uniform vec2 u_screen; uniform float u_lift; uniform float u_width;
varying float v_alpha; varying float v_side;
void main() {
  vec4 p = u_matrix * vec4(a_from.xy, a_from.z * u_lift, 1.0);
  vec4 q = u_matrix * vec4(a_to.xy, a_to.z * u_lift, 1.0);
  v_alpha = a_shape.w; v_side = a_shape.y;
  if (p.w <= 0.0 || q.w <= 0.0) { gl_Position = vec4(2.0, 2.0, 0.0, 1.0); return; }
  vec2 dir = (q.xy / q.w - p.xy / p.w) * u_screen;
  dir /= max(length(dir), 0.0001);
  vec4 at = a_shape.x < 0.5 ? p : q;
  float half_width = a_shape.z * u_width * 0.5 + 0.5;
  gl_Position = vec4(at.xy / at.w + vec2(-dir.y, dir.x) * a_shape.y * half_width * 2.0 / u_screen, 0.0, 1.0);
}`;
const FLIGHT_FRAG = `
precision mediump float;
uniform vec3 u_color; uniform float u_opacity; varying float v_alpha; varying float v_side;
void main() {
  float alpha = v_alpha * u_opacity * (1.0 - smoothstep(0.35, 1.0, abs(v_side)));
  gl_FragColor = vec4(u_color * alpha, alpha);
}`;
const FLIGHT_ATTRS = [["a_from", 3], ["a_to", 3], ["a_shape", 4]]; // a_shape: どちらの端か、左右、太さ、濃さ
const FLIGHT_FLOATS = 10;
const FLIGHT_CORNERS = [[0, -1], [0, 1], [1, -1], [1, -1], [0, 1], [1, 1]];

// 線をまとめて描く道具（航路の弧、飛行機の尾、船の航跡で共用）
// origin は [x, y]。GPU の小数は桁が足りず拡大すると震えるので、位置はここからの差にして渡す
function createRibbonPainter(map, gl, [ox, oy]) {
  const program = gl.createProgram();
  for (const [type, code] of [[gl.VERTEX_SHADER, FLIGHT_VERT], [gl.FRAGMENT_SHADER, FLIGHT_FRAG]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, code);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  FLIGHT_ATTRS.forEach(([name], i) => gl.bindAttribLocation(program, i, name));
  gl.linkProgram(program);
  const uniforms = Object.fromEntries(["u_matrix", "u_screen", "u_lift", "u_width", "u_color", "u_opacity"].map(n => [n, gl.getUniformLocation(program, n)]));

  return {
    // a から b までの1区間を out の n 番目から書き、次の位置を返す
    segment(out, n, a, b, width, alphaA, alphaB) {
      for (const [end, side] of FLIGHT_CORNERS) {
        out[n++] = a.x - ox; out[n++] = a.y - oy; out[n++] = a.z;
        out[n++] = b.x - ox; out[n++] = b.y - oy; out[n++] = b.z;
        out[n++] = end; out[n++] = side; out[n++] = width; out[n++] = end ? alphaB : alphaA;
      }
      return n;
    },

    begin(m, lift) {
      const local = Float32Array.from(m);
      for (let i = 0; i < 4; i++) local[12 + i] = m[i] * ox + m[4 + i] * oy + m[12 + i];
      const ratio = map.getPixelRatio();
      gl.useProgram(program);
      gl.uniformMatrix4fv(uniforms.u_matrix, false, local);
      gl.uniform2f(uniforms.u_screen, gl.drawingBufferWidth / ratio, gl.drawingBufferHeight / ratio);
      gl.uniform1f(uniforms.u_lift, lift);
      gl.uniform1f(uniforms.u_width, 1);
    },

    use(buffer, color, opacity) {
      gl.uniform3fv(uniforms.u_color, color);
      gl.uniform1f(uniforms.u_opacity, opacity);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      let offset = 0;
      FLIGHT_ATTRS.forEach(([, size], i) => {
        gl.enableVertexAttribArray(i);
        gl.vertexAttribPointer(i, size, gl.FLOAT, false, FLIGHT_FLOATS * 4, offset * 4);
        offset += size;
      });
    },

    end() { FLIGHT_ATTRS.forEach((_, i) => gl.disableVertexAttribArray(i)); }
  };
}

// 画面の point にいちばん近い乗り物。FLIGHT_REACH より遠ければ null。m は直前に描いたときの行列
function nearestMover(map, m, lift, movers, point) {
  if (!m) return null;
  const { clientWidth: W, clientHeight: H } = map.getCanvas();
  let best = null, bestD = FLIGHT_REACH;
  for (const mover of movers) {
    const { x, y } = mover, h = mover.z * lift, w = m[3] * x + m[7] * y + m[11] * h + m[15];
    if (w <= 0) continue;
    const sx = ((m[0] * x + m[4] * y + m[8] * h + m[12]) / w + 1) * W / 2;
    const sy = (1 - (m[1] * x + m[5] * y + m[9] * h + m[13]) / w) * H / 2;
    const d = Math.hypot(sx - point.x, sy - point.y);
    if (d < bestD) { best = mover; bestD = d; }
  }
  return best;
}

// 航路の線と、飛行機の尾を描くレイヤー。機体は電車と同じ createVehicleLayer が描く
function createFlightLayer(id, flights, shown) {
  let map, gl, painter, arcs, trails, ranges, matrix = null, lift = 1;
  let data = new Float32Array(0);

  function setup() {
    painter = createRibbonPainter(map, gl, [flights.outlines[0].points[0].x, flights.outlines[0].points[0].y]);
    // 便の多い航路ほど太く濃くする。路線フィルターで消せるよう、まとまりごとに並べる
    const sorted = [...flights.outlines].sort((a, b) => flights.lines.indexOf(a.line) - flights.lines.indexOf(b.line));
    const out = new Float32Array(sorted.reduce((sum, o) => sum + o.points.length - 1, 0) * 6 * FLIGHT_FLOATS);
    let n = 0;
    ranges = [];
    for (const { line, busy, points, faint = 1 } of sorted) {
      const first = n / FLIGHT_FLOATS;
      for (let i = 0; i + 1 < points.length; i++) {
        n = painter.segment(out, n, points[i], points[i + 1], 0.7 + 1.1 * busy, (0.25 + 0.75 * busy) * faint, (0.25 + 0.75 * busy) * faint);
      }
      const last = ranges[ranges.length - 1];
      if (last && last.line === line) last.count += n / FLIGHT_FLOATS - first;
      else ranges.push({ line, first, count: n / FLIGHT_FLOATS - first });
    }
    arcs = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, arcs);
    gl.bufferData(gl.ARRAY_BUFFER, out, gl.STATIC_DRAW);
    trails = gl.createBuffer();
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
      lift = betweenStops(FLIGHT_LIFT, map.getZoom());
      painter.begin(m, lift);
      painter.use(arcs, rgbOf(FLIGHT_COLOR), flights.opacity);
      for (const { line, first, count } of ranges) if (shown(line)) gl.drawArrays(gl.TRIANGLES, first, count);

      const size = flights.planes.length * FLIGHT_TRAIL_STEPS * 6 * FLIGHT_FLOATS;
      if (data.length < size) data = new Float32Array(Math.ceil(size * 1.5));
      let n = 0;
      for (const { trail } of flights.planes) {
        for (let i = 0; i + 1 < trail.length; i++) {
          n = painter.segment(data, n, trail[i], trail[i + 1], 1.8, (1 - i / FLIGHT_TRAIL_STEPS) ** 1.5, (1 - (i + 1) / FLIGHT_TRAIL_STEPS) ** 1.5);
        }
      }
      if (n) {
        painter.use(trails, [0.73, 0.9, 1], 0.75);
        gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, n), gl.DYNAMIC_DRAW);
        gl.drawArrays(gl.TRIANGLES, 0, n / FLIGHT_FLOATS);
      }
      painter.end();
    },

    // 機体を createVehicleLayer の形式にして返す
    sprites() {
      const zoom = map ? map.getZoom() : 5;
      const size = betweenStops(PLANE_SIZES, zoom), up = betweenStops(FLIGHT_LIFT, zoom);
      return flights.planes.map(({ route, x, y, z, bearing }) =>
        ({ x, y, z: z * up, bearing, icon: route.icon, flat: true, size: size * route.scale, level: 2 }));
    },

    // 画面の point の近くを飛んでいる機体の航路。なければ null
    nearest(point) {
      const plane = nearestMover(map, matrix, lift, flights.planes, point);
      return plane && plane.route;
    }
  };
}
