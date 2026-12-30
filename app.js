// ===== 多言語辞書 =====
const I18N = {
  en: {
    active: "Active", region: "REGION", modes: "TRANSPORT MODES",
    routes: "Routes / Filter", allOn: "All ON", allOff: "All OFF",
    pause: "Pause", play: "Play", hide: "Hide (H)", show: "Show Menu (H)",
    tourOn: "Tour: ON", tourOff: "Tour: OFF",
    hint: "Point at or tap a train to magnify it • Right-drag to tilt/rotate • Press H for clean video view",
    speed: "Speed (1 = real time, up to 3600)", speedCustom: "Custom", quickSpeed: "Speed", quickTime: "Time",
    credits: "Data sources",
    terms: "About & terms of use",
    vehicle: (model, cars) => `Typical train: ${model}, ${cars} cars`,
    flight: (daily, minutes) => (daily >= 0.95 ? `About ${Math.round(daily)} flight${daily < 1.5 ? "" : "s"} a day` : `About ${Math.max(1, Math.round(daily * 7))} flights a week`) + (minutes ? `, ${minutes} min` : ""),
    sailing: (daily, minutes) => `${daily >= 1 ? `${Math.round(daily)} sailing${daily < 1.5 ? "" : "s"} a day` : `${Math.max(1, Math.round(daily * 7))} sailings a week`}, ${minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`}`,
    cats: {
      shinkansen: "Shinkansen", jr: "JR", private: "Private Rail",
      subway: "Subway / AGT", air: "Flights", ferry: "Ferries / Sea", highway: "Highways"
    }
  },
  ja: {
    active: "稼働数", region: "エリア切替", modes: "交通モード",
    routes: "路線フィルター", allOn: "すべてON", allOff: "すべてOFF",
    pause: "一時停止", play: "再生", hide: "非表示 (H)", show: "メニュー表示 (H)",
    tourOn: "ツアー: ON", tourOff: "ツアー: OFF",
    hint: "電車を指すかタップすると拡大 • 右ドラッグで傾き・回転 • Hキーで動画モード",
    speed: "再生速度（1＝実際と同じ、最大3600）", speedCustom: "自由設定", quickSpeed: "速度", quickTime: "時間",
    credits: "データの出典",
    terms: "ご利用にあたって",
    vehicle: (model, cars) => `主な車両: ${model}・${cars}両`,
    flight: (daily, minutes) => (daily >= 0.95 ? `1日およそ${Math.round(daily)}便` : `週およそ${Math.max(1, Math.round(daily * 7))}便`) + (minutes ? `・約${minutes}分` : ""),
    sailing: (daily, minutes) => `${daily >= 1 ? `1日${Math.round(daily)}便` : `週${Math.max(1, Math.round(daily * 7))}便`}・約${minutes < 60 ? `${minutes}分` : `${Math.floor(minutes / 60)}時間${minutes % 60 ? `${minutes % 60}分` : ""}`}`,
    cats: {
      shinkansen: "新幹線", jr: "JR", private: "大手私鉄",
      subway: "地下鉄・新交通", air: "飛行機", ferry: "フェリー・航路", highway: "高速道路"
    }
  }
};

let lang = "en";
// URLの別名 → data/ 内のファイル名（例: ?region=newyork は data/ny.json）
const REGION_ALIASES = { newyork: "ny" };
const regionParam = new URLSearchParams(window.location.search).get("region") || "tokyo";
let currentRegion = REGION_ALIASES[regionParam] || regionParam;
let REGION = null;
let LINE_DEFS = [];
let BUS_DEFS = [];
let TERMINALS = [];
let CAMERAS = {};
let tourOrder = [];
const TRACK_CREDITS = [];

const modeEnabled = { shinkansen: true, rail: true, bus: true, air: true, ferry: true, highway: true };
const lineEnabled = {};
let trains = [];
let buses = [];

let currentSec = 4 * 3600 + 20 * 60;
let isPlaying = true;
let isTouring = false;
let tourIdx = 0;
let tourTimer = 0;
let speed = 180;
let lastTime = performance.now();
let layersReady = false;
let realRailLoaded = false;
let map = null;
let pulseLayer = null; // 主要駅の波紋（vehicles.js）
let vehicleLayer = null; // 乗り物を描くレイヤー（vehicles.js）
let busFleet = null;  // 本物の道順で走るバス（buses.js）。なければ従来の仮のバス
let busLayer = null;
let flights = null;   // 飛行機（flights.js）
let flightLayer = null;
let ferries = null;   // フェリーと旅客船（ferries.js）。なければ従来の点で動かす
let ferryLayer = null;
let trainLens = null; // 電車の拡大メガネ（lens.js）
const TRAIN_DETAIL_ZOOM = 13; // これ以上寄ると2両の細かい絵になる

function catToMode(cat) {
  if (cat === "shinkansen") return "shinkansen";
  if (cat === "air") return "air";
  if (cat === "ferry") return "ferry";
  if (cat === "highway") return "highway";
  return "rail";
}

const isShown = line => modeEnabled[catToMode(line.cat)] && lineEnabled[line.id];

let seed = 20261223;
function rand() { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }

function buildBusDefs(airportBuses, busHubs) {
  const routes = [...(airportBuses || [])];
  if (!busHubs || busHubs.length === 0) return routes;
  const added = new Set();
  for (let i = 0; i < busHubs.length; i++) {
    const [lat1, lng1] = busHubs[i];
    const dists = [];
    for (let j = 0; j < busHubs.length; j++) {
      if (i === j) continue;
      const [lat2, lng2] = busHubs[j];
      const d = Math.hypot(lat1 - lat2, (lng1 - lng2) * 0.82);
      if (d > 0.012 && d < 0.22) dists.push({ j, d });
    }
    dists.sort((a, b) => a.d - b.d);
    for (let k = 0; k < Math.min(4, dists.length); k++) {
      const j = dists[k].j;
      const key = i < j ? `${i}-${j}` : `${j}-${i}`;
      if (added.has(key)) continue;
      added.add(key);
      const [lat2, lng2] = busHubs[j];
      routes.push({
        id: `bus_${key}`,
        stations: [
          { lat: lat1, lng: lng1 },
          { lat: (lat1 + lat2) / 2 + (rand() - 0.5) * 0.016, lng: (lng1 + lng2) / 2 + (rand() - 0.5) * 0.02 },
          { lat: lat2, lng: lng2 }
        ],
        tripSec: Math.round(1400 + dists[k].d * 14000),
        rushHeadway: Math.round(420 + rand() * 320),
        dayHeadway: Math.round(700 + rand() * 480),
        nightService: (i < 6 && j < 6 && rand() < 0.3)
      });
    }
  }
  return routes;
}

// ===== 本物の線路に沿った走行（data/tracks/*.json） =====
// ファイルは tools/ のスクリプトで作る。読めない場合や載っていない路線は、駅を直線で結ぶ従来の動きになる。
function trackDist(a, b) {
  const k = Math.PI / 180;
  const x = (b[0] - a[0]) * k * Math.cos(((a[1] + b[1]) / 2) * k);
  return 6371000 * Math.hypot(x, (b[1] - a[1]) * k);
}

function runningSum(deltas) {
  let sum = 0;
  return deltas.map(d => (sum += d));
}

// ファイルを小さくするために差分で書かれた値を、走らせられる形に戻す
function unpackTrack(raw) {
  const shapes = raw.shapes.map(path => {
    const cum = [0];
    for (let i = 1; i < path.length; i++) cum.push(cum[i - 1] + trackDist(path[i - 1], path[i]));
    return { path, cum };
  });
  const paths = raw.paths.map(([shape, stops]) => ({ shape: shapes[shape], stops: runningSum(stops) }));
  const patterns = raw.patterns.map(([p, times, waits]) => {
    const arr = runningSum(times);
    return { shape: paths[p].shape, stops: paths[p].stops, arr, dep: waits ? arr.map((t, i) => t + waits[i]) : arr };
  });
  return {
    draw: raw.draw.map(([shape, from, to]) => shapes[shape].path.slice(from, to + 1)),
    patterns,
    trips: raw.trips.map(([p, ...starts]) => ({ pattern: patterns[p], starts: runningSum(starts) }))
  };
}

// 本物の道順で走るバス（data/buses/*.json、tools/buses.py で作る）
async function loadBuses(url) {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    return await res.json();
  } catch (err) {
    console.warn("Bus data load skipped:", err);
    return null;
  }
}

async function loadTracks(request) {
  try {
    const res = await request;
    if (!res.ok) return;
    const data = await res.json();
    TRACK_CREDITS.unshift(...(data.credits || [])); // 線路の出典を先頭に置く
    LINE_DEFS.forEach(line => {
      const raw = data.lines[line.id];
      if (!raw) return;
      line.track = unpackTrack(raw);
    });
  } catch (err) {
    console.warn("Track data load skipped:", err);
  }
}

// 線路の始点から d メートル進んだ地点
function pointOnShape(shape, d) {
  const { path, cum } = shape;
  let lo = 0, hi = cum.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= d) lo = mid; else hi = mid;
  }
  const f = Math.min(1, Math.max(0, (d - cum[lo]) / (cum[hi] - cum[lo] || 1)));
  return [path[lo][0] + (path[hi][0] - path[lo][0]) * f, path[lo][1] + (path[hi][1] - path[lo][1]) * f];
}

// 発車から u 秒後に進んだ割合（加速・一定速度・減速）
function runProgress(u, total, ramp) {
  if (total <= 0 || u >= total) return 1;
  if (u <= 0) return 0;
  const r = Math.min(ramp, total / 2);
  const moved = u < r ? (u * u) / (2 * r) : u < total - r ? u - r / 2 : total - r - ((total - u) ** 2) / (2 * r);
  return moved / (total - r);
}

const isTrainLine = line => line.cat !== "air" && line.cat !== "ferry" && line.cat !== "highway";

// 電車の絵の大きさ。引いた画面では1両だけの小さな絵、寄ると2両の細かい絵に切り替える
const TRAIN_SIZES = [[5, 0.22], [9, 0.16], [10, 0.18], [12, 0.24], [TRAIN_DETAIL_ZOOM, 0.25], [15, 0.3], [18, 0.5]];
function trainSpriteStyle(zoom) {
  let i = 1;
  while (i < TRAIN_SIZES.length - 1 && TRAIN_SIZES[i][0] < zoom) i++;
  const [z0, a] = TRAIN_SIZES[i - 1], [z1, b] = TRAIN_SIZES[i];
  const size = a + (b - a) * Math.min(1, Math.max(0, (zoom - z0) / (z1 - z0)));
  return zoom < TRAIN_DETAIL_ZOOM
    ? { size, suffix: "-far", pixelRatio: 1 }
    : { size, suffix: "", pixelRatio: TRAIN_IMAGE_RATIO };
}

// 本物の道順で走るバスの点。数が多いので、引いた画面では小さく薄くして電車の邪魔をしない
function busDotStyle(zoom) {
  const near = Math.min(1, Math.max(0, (zoom - 9.5) / 3));   // 9.5〜12.5
  const close = Math.min(1, Math.max(0, (zoom - 13) / 2));   // 13〜15
  return { radius: 0.8 + 0.4 * near + 0.8 * close, glow: 0.08 + 0.2 * near, opacity: 0.62 + 0.28 * near };
}

const TRACK_SIDE_M = 12; // 上下線をわずかに左右へ分ける幅
function getTrackState(v, sec) {
  const { shape, stops, arr, dep } = v.pattern;
  const t = sec - v.start;
  const last = stops.length - 1;
  let i = 0;
  while (i < last - 1 && arr[i + 1] <= t) i++;
  let end = arr[i + 1];
  // 着発が同じ分で書かれた時刻表では、発車時刻の少し前に着いて停車する
  if (i + 1 < last && dep[i + 1] === end) end -= Math.min(20, (end - dep[i]) * 0.25);
  const p = runProgress(t - dep[i], end - dep[i], v.line.isShinkansen ? 150 : 30);
  const d = stops[i] + (stops[i + 1] - stops[i]) * p;
  const dir = stops[last] >= stops[0] ? 1 : -1;
  const at = pointOnShape(shape, d);
  const a = pointOnShape(shape, d - 40 * dir), b = pointOnShape(shape, d + 40 * dir);
  const cos = Math.cos((at[1] * Math.PI) / 180);
  const dx = (b[0] - a[0]) * cos, dy = b[1] - a[1];
  const len = Math.hypot(dx, dy) || 1;
  const side = (currentRegion === "ny" ? -1 : 1) * TRACK_SIDE_M / 111195; // 日英は左側、米国は右側通行
  return {
    coords: [at[0] - (dy / len) * side / cos, at[1] + (dx / len) * side],
    bearing: (Math.atan2(dx, dy) * 180) / Math.PI
  };
}

function trackRuns(line) {
  return line.track.trips.flatMap(({ pattern, starts }) => {
    const length = pattern.arr[pattern.arr.length - 1];
    return starts.map(start => ({ line, pattern, start, end: start + length }));
  });
}

function generateSchedules() {
  const list = [];
  let id = 1;
  for (const line of LINE_DEFS) {
    if (line.cat === "air" || (ferries && line.cat === "ferry")) continue; // flights.js と ferries.js が動かす
    if (line.track) {
      for (const run of trackRuns(line)) list.push({ id: id++, ...run });
      continue;
    }
    const is24h = (line.cat === "highway" || line.cat === "ferry");
    const lineStart = is24h ? 4 * 3600 : (line.isShinkansen ? 6 * 3600 : 4 * 3600 + 30 * 60);
    const lineEnd = is24h ? 27 * 3600 : (line.isShinkansen ? 22 * 3600 + 30 * 60 : 24 * 3600 + 25 * 60);
    for (const dir of [1, -1]) {
      let t = lineStart + (dir === 1 ? 0 : 90);
      while (t < lineEnd) {
        const hour = Math.floor(t / 3600);
        let headway = line.dayHeadway;
        if (hour >= 7 && hour <= 9) headway = line.rushHeadway;
        else if (hour >= 17 && hour <= 20) headway = Math.round(line.rushHeadway * 1.15);
        else if (hour >= 22 && hour < 23) headway = Math.round(line.dayHeadway * 1.5);
        else if (hour >= 23 || hour < 6) headway = Math.round(line.dayHeadway * 2.2);
        list.push({
          id: id++, line, dir, start: t,
          end: t + line.tripSec,
          startIdx: line.isLoop ? Math.floor((id * 7) % line.stations.length) : 0
        });
        t += headway;
      }
    }
  }
  return list;
}

function generateBusSchedules() {
  const list = [];
  let id = 1;
  for (const bus of BUS_DEFS) {
    const lineStart = bus.nightService ? 4 * 3600 : 5 * 3600 + 15 * 60;
    const lineEnd = bus.nightService ? 27 * 3600 : 23 * 3600 + 45 * 60;
    for (const dir of [1, -1]) {
      let t = lineStart + Math.floor(rand() * bus.dayHeadway);
      while (t < lineEnd) {
        const hour = Math.floor(t / 3600);
        let headway = bus.dayHeadway;
        if (hour >= 7 && hour <= 9) headway = bus.rushHeadway;
        else if (hour >= 17 && hour <= 20) headway = Math.round(bus.rushHeadway * 1.15);
        else if (hour >= 23 || hour < 6) headway = Math.round(bus.dayHeadway * 2.4);
        list.push({ id: id++, line: bus, dir, start: t, end: t + bus.tripSec });
        t += headway;
      }
    }
  }
  return list;
}

function formatClock(sec) {
  const s = Math.floor(sec) % 86400;
  return [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60]
    .map(v => String(v).padStart(2, "0")).join(":");
}

// 直線区間の長さに合わせた進み具合（区間番号 + 区間内の割合）。短い区間だけ遅くなるのを防ぐ。
function stationProgress(line, ratio) {
  if (!line.legs) {
    const pts = line.stations.map(s => [s.lng, s.lat]);
    if (line.isLoop) pts.push(pts[0]);
    line.legs = runningSum(pts.map((p, i) => (i ? trackDist(pts[i - 1], p) : 0)));
  }
  const legs = line.legs;
  const d = ratio * legs[legs.length - 1];
  let i = 0;
  while (i < legs.length - 2 && legs[i + 1] <= d) i++;
  return i + (d - legs[i]) / (legs[i + 1] - legs[i] || 1);
}

function getVehicleState(v, sec, isBus = false) {
  if (v.pattern) return getTrackState(v, sec);
  const st = v.line.stations;
  const n = st.length;
  const segCount = v.line.isLoop ? n : n - 1;
  const ratio = Math.min(0.9999, Math.max(0, (sec - v.start) / (v.end - v.start)));
  let progress = ratio * segCount;
  if (!isBus && !v.line.isLoop) {
    progress = v.dir === 1 ? stationProgress(v.line, ratio) : segCount - stationProgress(v.line, 1 - ratio);
    progress = Math.min(segCount - 0.0001, Math.max(0, progress));
  }
  const seg = Math.floor(progress);
  let frac = progress - seg;
  const smooth = (v.line.cat === "ferry" || v.line.cat === "highway");
  if (!smooth) {
    const stop = isBus ? 0.04 : (v.line.isShinkansen ? 0.05 : 0.12);
    frac = frac < stop ? 0 : (frac > 1 - stop ? 1 : (0.5 - 0.5 * Math.cos(((frac - stop) / (1 - stop * 2)) * Math.PI)));
  }
  let idxA, idxB;
  if (v.line.isLoop) {
    idxA = (v.startIdx + seg * v.dir + n * 100) % n;
    idxB = (v.startIdx + (seg + 1) * v.dir + n * 100) % n;
  } else {
    idxA = v.dir === 1 ? seg : (n - 1 - seg);
    idxB = v.dir === 1 ? seg + 1 : (n - 2 - seg);
  }
  const a = st[idxA], b = st[idxB];
  const offset = smooth ? 0 : (isBus ? 0.0004 : 0.0012) * (v.dir === 1 ? 1 : -1);
  const dx = (b.lng - a.lng) * Math.cos((a.lat * Math.PI) / 180);
  const dy = b.lat - a.lat;
  return {
    coords: [a.lng + (b.lng - a.lng) * frac + offset, a.lat + (b.lat - a.lat) * frac + offset],
    bearing: (Math.atan2(dx, dy) * 180) / Math.PI
  };
}

function updateVisibility() {
  if (!map) return;
  if (map.getLayer("bus-web-lines")) {
    map.setLayoutProperty("bus-web-lines", "visibility", modeEnabled.bus ? "visible" : "none");
  }
  if (map.getLayer("real-shinkansen-glow")) {
    const sVis = modeEnabled.shinkansen ? "visible" : "none";
    map.setLayoutProperty("real-shinkansen-glow", "visibility", sVis);
    map.setLayoutProperty("real-shinkansen-core", "visibility", sVis);
  }
  if (map.getLayer("real-rail-glow")) {
    const rVis = modeEnabled.rail ? "visible" : "none";
    map.setLayoutProperty("real-rail-glow", "visibility", rVis);
    map.setLayoutProperty("real-rail-core", "visibility", rVis);
  }
  ["airport-dots", "airport-labels"].forEach(id => {
    if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", modeEnabled.air ? "visible" : "none");
  });
  if (map.getLayer("ferry-lines")) {
    map.setFilter("ferry-lines", ["in", ["get", "line"], ["literal", ferries.lines.filter(isShown).map(l => l.id)]]);
  }
  LINE_DEFS.forEach(line => {
    const mode = catToMode(line.cat);
    const hideBecauseReal = realRailLoaded && !line.track && (mode === "rail" || mode === "shinkansen");
    const vis = (!hideBecauseReal && modeEnabled[mode] && lineEnabled[line.id]) ? "visible" : "none";
    if (map.getLayer(`glow-${line.id}`)) map.setLayoutProperty(`glow-${line.id}`, "visibility", vis);
    if (map.getLayer(`core-${line.id}`)) map.setLayoutProperty(`core-${line.id}`, "visibility", vis);
  });
}

// この地域で実際に走る乗り物のボタンだけを出す（index.html では、読み込み中に見えないよう全部隠してある）
function showModeChips() {
  const modes = new Set(LINE_DEFS.map(line => catToMode(line.cat)));
  if (busFleet || BUS_DEFS.length) modes.add("bus");
  document.querySelectorAll(".mode-chip").forEach(btn => { btn.hidden = !modes.has(btn.dataset.mode); });
}

function buildFilterUI() {
  const list = document.getElementById("routeList");
  const t = I18N[lang];
  list.innerHTML = "";
  ["shinkansen", "jr", "private", "subway", "air", "ferry", "highway"].forEach(cat => {
    const catLines = LINE_DEFS.filter(l => l.cat === cat);
    if (catLines.length === 0) return;
    const title = document.createElement("div");
    title.className = "cat-title";
    title.textContent = `${t.cats[cat]} (${catLines.length})`;
    list.appendChild(title);
    catLines.forEach(line => {
      const label = document.createElement("label");
      label.className = "route-item";
      const cb = document.createElement("input");
      cb.type = "checkbox"; cb.checked = lineEnabled[line.id];
      cb.addEventListener("change", (e) => { lineEnabled[line.id] = e.target.checked; updateVisibility(); });
      const sw = document.createElement("span");
      sw.className = "swatch"; sw.style.background = line.color;
      label.appendChild(cb); label.appendChild(sw);
      label.appendChild(document.createTextNode(lang === "ja" ? line.nameJa : line.nameEn));
      list.appendChild(label);
    });
  });
}

function buildCameraButtons() {
  const wrap = document.getElementById("cameraBtns");
  wrap.innerHTML = "";
  Object.keys(CAMERAS).forEach(key => {
    const cam = CAMERAS[key];
    const btn = document.createElement("button");
    btn.textContent = lang === "ja" ? cam.labelJa : cam.labelEn;
    btn.addEventListener("click", () => {
      isTouring = false;
      document.getElementById("tourBtn").textContent = I18N[lang].tourOff;
      document.getElementById("tourBtn").classList.remove("active");
      map.flyTo({ center: cam.center, zoom: cam.zoom, pitch: cam.pitch, bearing: cam.bearing, duration: 2200 });
    });
    wrap.appendChild(btn);
  });
}

function creditLinks(key) {
  return TRACK_CREDITS.map(c => {
    const a = document.createElement("a");
    a.href = c.url; a.target = "_blank"; a.rel = "noopener"; a.textContent = c[key];
    return a;
  });
}

function buildCredits() {
  const box = document.getElementById("dataCredits");
  if (!box) return;
  box.replaceChildren();
  if (TRACK_CREDITS.length === 0) return;
  const title = document.createElement("strong");
  title.textContent = I18N[lang].credits;
  box.append(title, ...creditLinks(lang));
}

function updateTerminalLabels() {
  if (!map || !map.getSource("terminals")) return;
  if (flights) {
    map.getSource("airports").setData({
      type: "FeatureCollection",
      features: flights.airports.map(([nameJa, nameEn, lng, lat]) => ({
        type: "Feature",
        properties: {
          label: lang === "ja" ? nameJa : nameEn,
          named: TERMINALS.some(tm => trackDist([tm.lng, tm.lat], [lng, lat]) < 3000) // 主要駅・空港の名前と重ねない
        },
        geometry: { type: "Point", coordinates: [lng, lat] }
      }))
    });
  }
  map.getSource("terminals").setData({
    type: "FeatureCollection",
    features: TERMINALS.map(tm => ({
      type: "Feature",
      properties: { label: lang === "ja" ? tm.nameJa : tm.nameEn },
      geometry: { type: "Point", coordinates: [tm.lng, tm.lat] }
    }))
  });
}

function applyLang(newLang) {
  lang = newLang;
  const t = I18N[lang];
  document.getElementById("langJa").classList.toggle("active", lang === "ja");
  document.getElementById("langEn").classList.toggle("active", lang === "en");
  const title = lang === "ja" ? REGION.titleJa : REGION.titleEn;
  document.getElementById("brandTitle").textContent = title;
  document.getElementById("snsBrand").textContent = title;
  document.getElementById("subTitle").textContent = lang === "ja" ? REGION.subtitleJa : REGION.subtitleEn;
  document.getElementById("lblActive").textContent = t.active;
  document.getElementById("lblRegion").textContent = t.region;
  document.getElementById("lblModes").textContent = t.modes;
  document.getElementById("lblRoutes").textContent = `${t.routes} (${LINE_DEFS.length})`;
  document.getElementById("btnAllOn").textContent = t.allOn;
  document.getElementById("btnAllOff").textContent = t.allOff;
  document.getElementById("hideHudBtn").textContent = t.hide;
  document.getElementById("showHudBtn").textContent = t.show;
  document.getElementById("toggleBtn").textContent = isPlaying ? t.pause : t.play;
  document.getElementById("tourBtn").textContent = isTouring ? t.tourOn : t.tourOff;
  document.getElementById("hintText").textContent = t.hint;
  document.getElementById("lblSpeed").textContent = t.speed;
  document.getElementById("speedCustomOption").textContent = t.speedCustom;
  document.getElementById("lblQuickSpeed").textContent = t.quickSpeed;
  document.getElementById("lblQuickTime").textContent = t.quickTime;
  buildCredits();
  const terms = document.getElementById("termsLink");
  terms.textContent = t.terms;
  terms.href = `./terms.html?lang=${lang}&region=${encodeURIComponent(currentRegion)}`;
  buildFilterUI();
  buildCameraButtons();
  updateTerminalLabels();
  if (trainLens) trainLens.refresh();
}

// 路線の名前と主な車両（ダイヤが時刻表どおりか推定かは terms.html にまとめて書いている）
function describeLine(line) {
  const t = I18N[lang];
  const livery = isTrainLine(line) ? trainLivery(currentRegion, line) : null;
  return {
    title: lang === "ja" ? line.nameJa : line.nameEn,
    vehicle: livery && livery.model ? t.vehicle(livery.model[lang === "ja" ? 0 : 1], livery.cars) : "",
    livery
  };
}

// ===== ホバー（マウスオン）用ツールチップ =====
function setupHoverTooltip() {
  const tooltip = document.createElement("div");
  tooltip.id = "routeHoverTooltip";
  Object.assign(tooltip.style, {
    position: "fixed",
    pointerEvents: "none",
    display: "none",
    zIndex: "9999",
    padding: "6px 10px",
    borderRadius: "8px",
    background: "rgba(10, 16, 28, 0.88)",
    border: "1px solid rgba(125, 211, 252, 0.45)",
    backdropFilter: "blur(8px)",
    WebkitBackdropFilter: "blur(8px)",
    color: "#f8fafc",
    fontSize: "12px",
    fontWeight: "600",
    lineHeight: "1.4",
    boxShadow: "0 4px 18px rgba(0, 0, 0, 0.45)",
    whiteSpace: "pre",
    transform: "translate(14px, 14px)"
  });
  document.body.appendChild(tooltip);

  function showRouteTooltip(e) {
    // 拡大メガネが出ている間は、同じ内容が重なるので出さない
    if (trainLens.isOpen()) {
      tooltip.style.display = "none";
      return;
    }
    const hoverLayers = [];
    if (map.getLayer("real-shinkansen-core")) hoverLayers.push("real-shinkansen-core");
    if (map.getLayer("real-rail-core")) hoverLayers.push("real-rail-core");
    LINE_DEFS.forEach(line => {
      if (map.getLayer(`core-${line.id}`)) hoverLayers.push(`core-${line.id}`);
    });
    if (map.getLayer("ferry-lines")) hoverLayers.push("ferry-lines");
    const flight = flightLayer && flightLayer.nearest(e.point);
    const ship = !flight && ferryLayer ? ferryLayer.nearest(e.point) : null;
    if (hoverLayers.length === 0 && !flight && !ship) return;

    const bbox = [
      [e.point.x - 8, e.point.y - 8],
      [e.point.x + 8, e.point.y + 8]
    ];
    const features = flight || ship ? [] : map.queryRenderedFeatures(bbox, { layers: hoverLayers });

    if (!flight && !ship && features.length === 0) {
      tooltip.style.display = "none";
      map.getCanvas().style.cursor = "";
      return;
    }

    const f = features[0];
    const layerId = flight || ship ? "" : f.layer.id;
    let label = "";

    if (flight) {
      const name = airport => airport[lang === "ja" ? 0 : 1];
      label = `${name(flight.from)} → ${name(flight.to)}\n${I18N[lang].flight(flight.daily, flight.minutes)}`;
    } else if (ship || layerId === "ferry-lines") {
      // 船を指したら進む向きに、航路の線を指したら「A ⇔ B」と出す
      const route = ship ? ship.route : ferries.routes[f.properties.route];
      const names = route.ports.map(port => port[lang === "ja" ? 0 : 1]);
      if (ship && ship.dir === -1) names.reverse();
      const operator = route.operator[lang === "ja" ? 0 : 1];
      label = `${names.join(ship ? " → " : " ⇔ ")}\n${operator}\n${I18N[lang].sailing(route.daily, route.minutes)}`;
    } else if (layerId === "real-rail-core" || layerId === "real-shinkansen-core") {
      const p = f.properties || {};
      const routeName = p.N02_003 || "";
      const company = p.N02_004 || "";
      label = routeName && company ? `${routeName}（${company}）` : (routeName || company);
    } else if (layerId.startsWith("core-")) {
      const lineId = layerId.replace("core-", "");
      const def = LINE_DEFS.find(l => l.id === lineId);
      if (def) {
        const { title, vehicle } = describeLine(def);
        label = title + (vehicle && `\n${vehicle}`);
      }
    }

    if (!label) {
      tooltip.style.display = "none";
      map.getCanvas().style.cursor = "";
      return;
    }

    const cx = e.originalEvent ? e.originalEvent.clientX : e.point.x;
    const cy = e.originalEvent ? e.originalEvent.clientY : e.point.y;
    tooltip.textContent = label;
    tooltip.style.left = `${cx}px`;
    tooltip.style.top = `${cy}px`;
    tooltip.style.display = "block";
    map.getCanvas().style.cursor = "pointer";
  }

  trainLens = createTrainLens(map, line => {
    const { title, vehicle, livery } = describeLine(line);
    return { title, detail: vehicle, livery };
  }, () => { tooltip.style.display = "none"; });

  const canHover = window.matchMedia("(hover: hover)").matches;
  map.on("mousemove", (e) => {
    if (canHover && !e.originalEvent.buttons) trainLens.hover(e.point);
    showRouteTooltip(e);
  });
  map.on("click", (e) => {
    trainLens.tap(e.point, e.originalEvent.pointerType === "touch" || !canHover);
    showRouteTooltip(e);
    // 地図をタップしたら開いているサイドバーを自動収納（スマホで快適）
    const sidebar = document.getElementById("sidebar");
    if (sidebar && !sidebar.classList.contains("collapsed") && window.innerWidth <= 768) {
      sidebar.classList.add("collapsed");
      document.body.classList.add("sidebar-collapsed");
    }
  });
  map.on("mouseout", () => {
    trainLens.leave();
    tooltip.style.display = "none";
    map.getCanvas().style.cursor = "";
  });
}

async function loadRealRailGeoJSON() {
  try {
    const res = await fetch("./data/N02-23_RailroadSection.geojson");
    if (!res.ok) return;
    const geojson = await res.json();
    if (!map || !geojson || !geojson.features) return;

    map.addSource("real-rail-src", {
      type: "geojson",
      data: geojson
    });

    // 在来線・私鉄・地下鉄・第三セクター（国土数値情報 N02_002: 2=JR, 3=公営, 4=民営, 5=三セク）
    const beforeId = map.getLayer("vehicles") ? "vehicles" : undefined;
    map.addLayer({
      id: "real-rail-glow",
      type: "line",
      source: "real-rail-src",
      filter: ["!=", ["to-string", ["get", "N02_002"]], "1"],
      paint: {
        "line-color": [
          "match", ["to-string", ["get", "N02_002"]],
          "2", "#22c55e",
          "3", "#a855f7",
          "4", "#f59e0b",
          "5", "#ec4899",
          "#38bdf8"
        ],
        "line-width": 3.5,
        "line-opacity": 0.22,
        "line-blur": 2.5
      }
    }, beforeId);

    map.addLayer({
      id: "real-rail-core",
      type: "line",
      source: "real-rail-src",
      filter: ["!=", ["to-string", ["get", "N02_002"]], "1"],
      paint: {
        "line-color": [
          "match", ["to-string", ["get", "N02_002"]],
          "2", "#4ade80",
          "3", "#c084fc",
          "4", "#fbbf24",
          "5", "#f472b6",
          "#7dd3fc"
        ],
        "line-width": 1.2,
        "line-opacity": 0.78
      }
    }, beforeId);

    // 新幹線（N02_002: 1）
    map.addLayer({
      id: "real-shinkansen-glow",
      type: "line",
      source: "real-rail-src",
      filter: ["==", ["to-string", ["get", "N02_002"]], "1"],
      paint: {
        "line-color": "#0ea5e9",
        "line-width": 6,
        "line-opacity": 0.35,
        "line-blur": 3
      }
    }, beforeId);

    map.addLayer({
      id: "real-shinkansen-core",
      type: "line",
      source: "real-rail-src",
      filter: ["==", ["to-string", ["get", "N02_002"]], "1"],
      paint: {
        "line-color": "#7dd3fc",
        "line-width": 2.0,
        "line-opacity": 0.92
      }
    }, beforeId);

    realRailLoaded = true;
    updateVisibility();
  } catch (err) {
    console.warn("Real rail GeoJSON load skipped:", err);
  }
}

// 線路の見た目。電車が埋もれないよう、少し太くして透けさせる。幅は [ズーム, px]
const RAIL_LOOK = {
  width: [[9, 2.2], [12, 3.2], [15, 5]], opacity: 0.4,
  glowWidth: [[9, 5], [12, 7], [15, 10]], glowOpacity: 0.07
};

// ズームに合わせた線の幅（新幹線は少し太く）
function railWidth(stops, line) {
  const scale = line.isShinkansen ? 1.35 : 1;
  return ["interpolate", ["linear"], ["zoom"], ...stops.flatMap(([zoom, px]) => [zoom, px * scale])];
}

function initLayers() {
  if (layersReady) return;
  layersReady = true;

  const styleLayers = map.getStyle().layers || [];
  const buildingLayer = styleLayers.find(l => l["source-layer"] === "building");
  if (buildingLayer) {
    map.addLayer({
      id: "3d-buildings", source: buildingLayer.source, "source-layer": "building",
      type: "fill-extrusion", minzoom: 11.8,
      paint: {
        "fill-extrusion-color": "#0f2038",
        "fill-extrusion-height": ["coalesce", ["get", "render_height"], 18],
        "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
        "fill-extrusion-opacity": ["interpolate", ["linear"], ["zoom"], 11.8, 0, 13.0, 0.55]
      }
    });
  }

  const images = { ...(flights ? planeImages() : {}), ...(ferries ? shipImages() : {}) };

  map.addSource("bus-web", {
    type: "geojson",
    data: {
      type: "FeatureCollection",
      features: BUS_DEFS.map(b => ({
        type: "Feature",
        geometry: { type: "LineString", coordinates: b.stations.map(s => [s.lng, s.lat]) }
      }))
    }
  });
  map.addLayer({
    id: "bus-web-lines", type: "line", source: "bus-web",
    paint: { "line-color": "#e2e8f0", "line-width": 0.6, "line-opacity": 0.12 }
  });

  LINE_DEFS.forEach(line => {
    if (line.cat === "air" || (ferries && line.cat === "ferry")) return;
    if (isTrainLine(line)) {
      const livery = trainLivery(currentRegion, line);
      images[`train-${line.id}`] = createTrainImage(livery, { glow: line.color });
      images[`train-${line.id}-far`] = createTrainImage(livery, { glow: line.color, simple: true });
    }
    const coords = line.stations.map(s => [s.lng, s.lat]);
    if (line.isLoop) coords.push([line.stations[0].lng, line.stations[0].lat]);
    map.addSource(`src-${line.id}`, {
      type: "geojson",
      data: {
        type: "Feature",
        geometry: line.track
          ? { type: "MultiLineString", coordinates: line.track.draw }
          : { type: "LineString", coordinates: coords }
      }
    });
    const isFerry = line.cat === "ferry";
    const look = isTrainLine(line) ? RAIL_LOOK : null;
    map.addLayer({
      id: `glow-${line.id}`, type: "line", source: `src-${line.id}`,
      paint: {
        "line-color": line.color,
        "line-width": look ? railWidth(look.glowWidth, line) : 4,
        "line-opacity": look ? look.glowOpacity : 0.18,
        "line-blur": 3
      }
    });
    map.addLayer({
      id: `core-${line.id}`, type: "line", source: `src-${line.id}`,
      paint: {
        "line-color": line.color,
        "line-width": look ? railWidth(look.width, line) : 1.5,
        "line-opacity": look ? look.opacity : (isFerry ? 0.6 : 0.72),
        ...(isFerry ? { "line-dasharray": [2, 2] } : {})
      }
    });
  });

  if (ferries) {
    map.addSource("ferry-lines", { type: "geojson", data: ferryLines(ferries) });
    map.addLayer({
      id: "ferry-lines", type: "line", source: "ferry-lines",
      paint: {
        "line-color": FERRY_COLOR,
        "line-width": ["interpolate", ["linear"], ["zoom"], 4, 0.8, 8, 1.3, 12, 1.8],
        "line-opacity": ["+", 0.34, ["*", 0.26, ["get", "busy"]]],
        "line-dasharray": [2, 2]
      }
    });
    ferryLayer = createFerryLayer("ferry-wakes", ferries);
    map.addLayer(ferryLayer);
  }

  if (flights) {
    flightLayer = createFlightLayer("flights", flights, isShown);
    map.addLayer(flightLayer);
    map.addSource("airports", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    map.addLayer({
      id: "airport-dots", type: "circle", source: "airports",
      paint: {
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 4, 1.3, 8, 3],
        "circle-color": "#e0f2fe", "circle-opacity": 0.85
      }
    });
  }

  map.addSource("terminals", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  updateTerminalLabels();
  pulseLayer = createVehicleLayer("terminal-pulse");
  map.addLayer(pulseLayer);
  map.addLayer({
    id: "terminal-labels", type: "symbol", source: "terminals", minzoom: currentRegion === "japan" ? 4.5 : 10.6,
    layout: { "text-field": ["get", "label"], "text-size": 11, "text-offset": [0, -1.6], "text-anchor": "bottom" },
    paint: { "text-color": "#f8fafc", "text-halo-color": "#04070d", "text-halo-width": 1.8 }
  });

  if (flights) {
    map.addLayer({
      id: "airport-labels", type: "symbol", source: "airports", minzoom: 5.6, filter: ["!", ["get", "named"]],
      layout: { "text-field": ["get", "label"], "text-size": 10, "text-offset": [0, 0.7], "text-anchor": "top" },
      paint: { "text-color": "#bae6fd", "text-opacity": 0.85, "text-halo-color": "#04070d", "text-halo-width": 1.4 }
    }, "terminal-labels");
  }

  if (busFleet) {
    busLayer = createBusLayer("buses", busFleet, busDotStyle);
    map.addLayer(busLayer);
  }
  vehicleLayer = createVehicleLayer("vehicles", images, trainSpriteStyle);
  map.addLayer(vehicleLayer);

  // 出典は開いた状態で見せ、8秒後に右下の (i) ボタンへたたむ（動画撮影の邪魔にならないように）
  setTimeout(() => {
    const box = document.querySelector(".maplibregl-ctrl-attrib");
    if (box) box.classList.remove("maplibregl-compact-show");
  }, 8000);
  setupHoverTooltip();
  loadRealRailGeoJSON();
  updateVisibility();
}

// ===== 再生速度（1 = 実際と同じ速さ、3600 = 1秒で1時間） =====
const SPEED_MIN = 1, SPEED_MAX = 3600;

// 入力文字を速度に直す（全角数字も可）。数字でなければ null
function parseSpeed(text) {
  const s = text.normalize("NFKC").trim();
  if (!/^(\d+\.?\d*|\.\d+)$/.test(s)) return null;
  return Math.min(SPEED_MAX, Math.max(SPEED_MIN, Math.round(Number(s) * 10) / 10));
}

function setupSpeedControls() {
  const select = document.getElementById("speedSelect");
  const slider = document.getElementById("speedSlider");
  const input = document.getElementById("speedInput");
  const quick = document.getElementById("quickSpeed"); // スマホの表の画面のスライダー
  const presets = [...select.options].map(o => o.value).filter(v => v !== "custom");

  function setSpeed(value, from) {
    speed = value;
    select.value = presets.includes(String(value)) ? String(value) : "custom";
    // つまみは低速側も細かく選べるよう対数目盛り
    [slider, quick].forEach(el => {
      if (from !== el) el.value = 1000 * Math.log(value) / Math.log(SPEED_MAX);
    });
    document.getElementById("quickSpeedValue").textContent = `${value}x`;
    if (from !== input) input.value = value;
    // エリア切替は再読み込みになるので、タブを閉じるまで速度を覚えておく
    try { sessionStorage.setItem("speed", value); } catch (e) { /* 保存できなくても動作に影響なし */ }
  }

  select.addEventListener("change", () => {
    if (select.value === "custom") { input.focus(); input.select(); }
    else setSpeed(Number(select.value), select);
  });
  [slider, quick].forEach(el => el.addEventListener("input", () => {
    setSpeed(Math.round(Math.pow(SPEED_MAX, el.value / 1000)), el);
  }));
  input.addEventListener("input", () => {
    const value = parseSpeed(input.value);
    if (value !== null) setSpeed(value, input);
  });
  input.addEventListener("change", () => setSpeed(speed));
  input.addEventListener("blur", () => setSpeed(speed));
  input.addEventListener("keydown", (e) => {
    e.stopPropagation(); // 入力中の H で動画モードに切り替わらないように
    if (e.key === "Enter" && !e.isComposing) input.blur();
  });

  let saved = null;
  try { saved = parseSpeed(sessionStorage.getItem("speed") || ""); } catch (e) { /* 既定の速度を使う */ }
  setSpeed(saved ?? speed);
}

// メニューの中と、スマホの表の画面の2本をそろえる
function syncTimeSliders() {
  document.getElementById("timeSlider").value = currentSec;
  document.getElementById("quickTime").value = currentSec;
}

function animate(now) {
  const dt = (now - lastTime) / 1000;
  const prevSec = currentSec;
  lastTime = now;

  if (isPlaying) {
    currentSec += dt * speed;
    if (currentSec > 97200) currentSec = 14400;
    syncTimeSliders();
  }

  if (isTouring && tourOrder.length > 0) {
    tourTimer += dt;
    if (tourTimer > 7) {
      tourTimer = 0;
      tourIdx = (tourIdx + 1) % tourOrder.length;
      const c = CAMERAS[tourOrder[tourIdx]];
      map.flyTo({ center: c.center, zoom: c.zoom, pitch: c.pitch, bearing: c.bearing, duration: 2800 });
    }
  }

  if (pulseLayer) {
    const pulse = (now % 2200) / 2200;
    const shown = map.getZoom() >= (currentRegion === "japan" ? 4.5 : 9.8);
    pulseLayer.dots = !shown ? [] : TERMINALS.map(tm => ({
      x: mercX(tm.lng), y: mercY(tm.lat), radius: 8 + pulse * 30, blur: 0,
      color: "#38bdf8", opacity: (1 - pulse) * 0.25,
      stroke: 1.2, strokeColor: "#7dd3fc", strokeOpacity: (1 - pulse) * 0.65
    }));
  }

  let active = 0;
  const glows = [], cores = [], sprites = [];
  const dot = (list, [lng, lat], color, radius, blur, opacity, stroke = 0) =>
    list.push({ x: mercX(lng), y: mercY(lat), color, radius, blur, opacity, stroke, strokeColor: "#ffffff", strokeOpacity: 1 });

  if (modeEnabled.bus) {
    for (const bus of buses) {
      if (currentSec < bus.start || currentSec > bus.end) continue;
      const { coords } = getVehicleState(bus, currentSec, true);
      dot(glows, coords, "#ffffff", 3, 0.9, 0.28);
      dot(cores, coords, "#ffffff", 1.2, 0, 0.9);
      active++;
    }
  }
  if (busFleet) {
    if (busLayer) busLayer.visible = modeEnabled.bus;
    if (modeEnabled.bus) {
      busFleet.update(currentSec);
      active += busFleet.count;
    }
  }
  const carGlows = [], carCores = [];
  for (const train of trains) {
    if (currentSec < train.start || currentSec > train.end) continue;
    const line = train.line;
    if (!isShown(line)) continue;
    const { coords, bearing } = getVehicleState(train, currentSec, false);
    active++;
    if (isTrainLine(line)) {
      sprites.push({ x: mercX(coords[0]), y: mercY(coords[1]), bearing, coords, icon: `train-${line.id}`, level: line.isShinkansen ? 1 : 0, memo: train });
    } else {
      // フェリーと高速道路の車
      dot(carGlows, coords, line.color, 8, 0.85, 0.4);
      dot(carCores, coords, line.color, 3.2, 0, 1, 0.7);
    }
  }

  if (flights) {
    flights.update(currentSec, isShown, map.getZoom());
    active += flights.planes.length;
    if (flightLayer) sprites.push(...flightLayer.sprites());
  }

  if (ferries) {
    const { lat } = map.getCenter(); // 画面中央での1pxぶんの距離
    ferries.update(currentSec, isShown, 40075017 * Math.cos(lat * Math.PI / 180) / (512 * 2 ** map.getZoom()));
    active += ferries.ships.length;
    if (ferryLayer) sprites.push(...ferryLayer.sprites());
  }

  if (vehicleLayer) {
    vehicleLayer.dots = [...glows, ...cores, ...carGlows, ...carCores];
    vehicleLayer.sprites = sprites;
    map.triggerRepaint();
  }
  if (trainLens) trainLens.update(sprites, now, dt, currentSec - prevSec);

  const clk = formatClock(currentSec);
  document.getElementById("clock").textContent = clk;
  document.getElementById("snsTime").textContent = clk;
  document.getElementById("quickTimeValue").textContent = clk.slice(0, 5);
  document.getElementById("activeCount").textContent = active;

  requestAnimationFrame(animate);
}

async function boot() {
  document.querySelectorAll(".region-btn[data-region]").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.region === currentRegion);
    btn.addEventListener("click", () => {
      window.location.search = `?region=${btn.dataset.region}`;
    });
  });

  document.querySelectorAll(".mode-chip").forEach(btn => {
    btn.addEventListener("click", () => {
      const m = btn.dataset.mode;
      modeEnabled[m] = !modeEnabled[m];
      btn.classList.toggle("active", modeEnabled[m]);
      updateVisibility();
    });
  });

  // 2つのファイルを同時に取りに行き、待ち時間を減らす
  const tracksRequest = fetch(`./data/tracks/${currentRegion}.json`);
  tracksRequest.catch(() => {}); // 失敗は loadTracks で扱う
  const res = await fetch(`./data/${currentRegion}.json`);
  REGION = await res.json();
  LINE_DEFS = REGION.lines || [];
  TERMINALS = REGION.terminals || [];
  CAMERAS = REGION.cameras || {};
  // 横長の画面では、メニューに隠れず全体が入る位置（wide）があればそれを使う
  Object.values(CAMERAS).forEach(cam => { if (cam.wide && window.innerWidth > 768) Object.assign(cam, cam.wide); });
  tourOrder = Object.keys(CAMERAS);
  const busFiles = (REGION.busRuns || []).map(loadBuses);
  const flightsRequest = REGION.flights ? loadFlights(REGION.flights) : null;
  const ferriesRequest = REGION.ferries ? loadFerries(REGION.ferries) : null;
  await loadTracks(tracksRequest);
  flights = await flightsRequest;
  ferries = await ferriesRequest;
  if (ferries) {
    LINE_DEFS = LINE_DEFS.filter(l => l.cat !== "ferry"); // 読めたときは、おおまかな線の航路と入れ替える
    LINE_DEFS.push(...ferries.lines);
    TRACK_CREDITS.push(...ferries.credits);
  }
  if (flights) {
    LINE_DEFS.push(...flights.lines);
    TRACK_CREDITS.push(...flights.credits);
  }
  LINE_DEFS.forEach(l => lineEnabled[l.id] = true);
  if (busFiles.length) {
    TRACK_CREDITS.push(...(REGION.busCredits || []));
    busFleet = createBusFleet({ rightHand: currentRegion === "ny" });
  } else {
    BUS_DEFS = buildBusDefs(REGION.airportBuses, REGION.busHubs);
  }
  showModeChips();

  trains = generateSchedules();
  buses = generateBusSchedules();

  const firstCam = CAMERAS[tourOrder[0]];
  map = new maplibregl.Map({
    container: "map",
    style: "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json",
    center: firstCam.center, zoom: firstCam.zoom, pitch: firstCam.pitch, bearing: firstCam.bearing,
    antialias: true,
    attributionControl: { compact: true, customAttribution: creditLinks("en").map(a => a.outerHTML) }
  });

  map.on("style.load", initLayers);
  map.on("load", initLayers);

  document.getElementById("langJa").addEventListener("click", () => applyLang("ja"));
  document.getElementById("langEn").addEventListener("click", () => applyLang("en"));
  document.getElementById("routeToggle").addEventListener("click", () => {
    const p = document.getElementById("routePanel");
    p.classList.toggle("open");
    document.getElementById("routeArrow").textContent = p.classList.contains("open") ? "▴" : "▾";
  });
  document.getElementById("btnAllOn").addEventListener("click", () => {
    LINE_DEFS.forEach(l => lineEnabled[l.id] = true);
    Object.keys(modeEnabled).forEach(k => modeEnabled[k] = true);
    document.querySelectorAll(".mode-chip").forEach(b => b.classList.add("active"));
    buildFilterUI(); updateVisibility();
  });
  document.getElementById("btnAllOff").addEventListener("click", () => {
    LINE_DEFS.forEach(l => lineEnabled[l.id] = false);
    buildFilterUI(); updateVisibility();
  });

  const sidebar = document.getElementById("sidebar");
  document.getElementById("collapseSidebarBtn").addEventListener("click", () => {
    sidebar.classList.add("collapsed");
    document.body.classList.add("sidebar-collapsed");
  });
  document.getElementById("expandSidebarBtn").addEventListener("click", () => {
    sidebar.classList.remove("collapsed");
    document.body.classList.remove("sidebar-collapsed");
  });

  function toggleHud() { document.body.classList.toggle("ui-hidden"); }
  document.getElementById("hideHudBtn").addEventListener("click", toggleHud);
  document.getElementById("showHudBtn").addEventListener("click", toggleHud);
  window.addEventListener("keydown", (e) => { if (e.key.toLowerCase() === "h") toggleHud(); });

  document.getElementById("toggleBtn").addEventListener("click", (e) => {
    isPlaying = !isPlaying;
    e.target.textContent = isPlaying ? I18N[lang].pause : I18N[lang].play;
  });
  document.getElementById("tourBtn").addEventListener("click", (e) => {
    isTouring = !isTouring; tourTimer = 0;
    e.target.textContent = isTouring ? I18N[lang].tourOn : I18N[lang].tourOff;
    e.target.classList.toggle("active", isTouring);
  });
  setupSpeedControls();
  ["timeSlider", "quickTime"].forEach(id => document.getElementById(id).addEventListener("input", (e) => {
    currentSec = Number(e.target.value);
    syncTimeSliders();
  }));

  applyLang("en");
  requestAnimationFrame(animate);

  // バスは数が多いので、電車が動き出してから足す
  for (const file of busFiles) {
    const data = await file;
    if (!data) continue;
    if (data.routes) await busFleet.addEstimated(data);
    else await busFleet.addTimetable(data);
  }
}

boot();
