// ===== 多言語辞書 =====
const I18N = {
  en: {
    active: "Active", region: "REGION", modes: "TRANSPORT MODES",
    routes: "Routes / Filter", allOn: "All ON", allOff: "All OFF",
    pause: "Pause", play: "Play", hide: "Hide (H)", show: "Show Menu (H)",
    tourOn: "Tour: ON", tourOff: "Tour: OFF",
    hint: "Right-drag to tilt/rotate • Press H for clean video view",
    cats: {
      shinkansen: "Shinkansen", jr: "JR", private: "Private Rail",
      subway: "Subway / AGT", air: "Domestic Flights", ferry: "Ferries / Sea", highway: "Highways"
    }
  },
  ja: {
    active: "稼働数", region: "エリア切替", modes: "交通モード",
    routes: "路線フィルター", allOn: "すべてON", allOff: "すべてOFF",
    pause: "一時停止", play: "再生", hide: "非表示 (H)", show: "メニュー表示 (H)",
    tourOn: "ツアー: ON", tourOff: "ツアー: OFF",
    hint: "右ドラッグで傾き・回転 • Hキーで動画モード",
    cats: {
      shinkansen: "新幹線", jr: "JR", private: "大手私鉄",
      subway: "地下鉄・新交通", air: "国内線フライト", ferry: "フェリー・航路", highway: "高速道路"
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

function catToMode(cat) {
  if (cat === "shinkansen") return "shinkansen";
  if (cat === "air") return "air";
  if (cat === "ferry") return "ferry";
  if (cat === "highway") return "highway";
  return "rail";
}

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

function createShinkansenImage(stripeColor) {
  const size = 64;
  const c = document.createElement("canvas"); c.width = size; c.height = size;
  const ctx = c.getContext("2d");
  ctx.save(); ctx.translate(size / 2, size / 2);
  ctx.shadowColor = stripeColor; ctx.shadowBlur = 10; ctx.fillStyle = "#f8fafc";
  ctx.beginPath(); ctx.moveTo(0, -28); ctx.quadraticCurveTo(9, -16, 10, -2); ctx.lineTo(10, 22);
  ctx.quadraticCurveTo(10, 26, 6, 26); ctx.lineTo(-6, 26); ctx.quadraticCurveTo(-10, 26, -10, 22);
  ctx.lineTo(-10, -2); ctx.quadraticCurveTo(-9, -16, 0, -28); ctx.closePath(); ctx.fill();
  ctx.shadowBlur = 0; ctx.fillStyle = stripeColor;
  ctx.fillRect(-9.5, -1, 3.2, 24); ctx.fillRect(6.3, -1, 3.2, 24);
  ctx.fillStyle = "#0f172a"; ctx.beginPath();
  ctx.moveTo(0, -17); ctx.quadraticCurveTo(6.5, -12, 7.5, -5); ctx.lineTo(4.5, -4);
  ctx.quadraticCurveTo(0, -8, -4.5, -4); ctx.lineTo(-7.5, -5); ctx.quadraticCurveTo(-6.5, -12, 0, -17); ctx.closePath(); ctx.fill();
  ctx.restore();
  return ctx.getImageData(0, 0, size, size);
}

function createPlaneImage(color) {
  const size = 64;
  const c = document.createElement("canvas"); c.width = size; c.height = size;
  const ctx = c.getContext("2d");
  ctx.save(); ctx.translate(size / 2, size / 2);
  ctx.shadowColor = color; ctx.shadowBlur = 12; ctx.fillStyle = "#f8fafc";
  ctx.beginPath();
  ctx.moveTo(0, -24); ctx.lineTo(4, -8); ctx.lineTo(24, 4); ctx.lineTo(24, 9);
  ctx.lineTo(4, 2); ctx.lineTo(3, 15); ctx.lineTo(10, 20); ctx.lineTo(10, 23);
  ctx.lineTo(0, 19); ctx.lineTo(-10, 23); ctx.lineTo(-10, 20); ctx.lineTo(-3, 15);
  ctx.lineTo(-4, 2); ctx.lineTo(-24, 9); ctx.lineTo(-24, 4); ctx.lineTo(-4, -8);
  ctx.closePath(); ctx.fill();
  ctx.restore();
  return ctx.getImageData(0, 0, size, size);
}

function generateSchedules() {
  const list = [];
  let id = 1;
  for (const line of LINE_DEFS) {
    const is24h = (line.cat === "highway" || line.cat === "ferry");
    const lineStart = is24h ? 4 * 3600 : (line.cat === "air" ? 6 * 3600 : (line.isShinkansen ? 6 * 3600 : 4 * 3600 + 30 * 60));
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
          end: Math.min(t + line.tripSec, lineEnd + 3600),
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

function getVehicleState(v, sec, isBus = false) {
  const st = v.line.stations;
  const n = st.length;
  const segCount = v.line.isLoop ? n : n - 1;
  const progress = Math.min(0.9999, Math.max(0, (sec - v.start) / (v.end - v.start))) * segCount;
  const seg = Math.floor(progress);
  let frac = progress - seg;
  const smooth = (v.line.cat === "air" || v.line.cat === "ferry" || v.line.cat === "highway");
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
  LINE_DEFS.forEach(line => {
    const mode = catToMode(line.cat);
    const hideBecauseReal = realRailLoaded && (mode === "rail" || mode === "shinkansen");
    const vis = (!hideBecauseReal && modeEnabled[mode] && lineEnabled[line.id]) ? "visible" : "none";
    if (map.getLayer(`glow-${line.id}`)) map.setLayoutProperty(`glow-${line.id}`, "visibility", vis);
    if (map.getLayer(`core-${line.id}`)) map.setLayoutProperty(`core-${line.id}`, "visibility", vis);
  });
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

function updateTerminalLabels() {
  if (!map || !map.getSource("terminals")) return;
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
  buildFilterUI();
  buildCameraButtons();
  updateTerminalLabels();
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
    whiteSpace: "nowrap",
    transform: "translate(14px, 14px)"
  });
  document.body.appendChild(tooltip);

  function showRouteTooltip(e) {
    const hoverLayers = [];
    if (map.getLayer("real-shinkansen-core")) hoverLayers.push("real-shinkansen-core");
    if (map.getLayer("real-rail-core")) hoverLayers.push("real-rail-core");
    LINE_DEFS.forEach(line => {
      if (map.getLayer(`core-${line.id}`)) hoverLayers.push(`core-${line.id}`);
    });
    if (hoverLayers.length === 0) return;

    const bbox = [
      [e.point.x - 8, e.point.y - 8],
      [e.point.x + 8, e.point.y + 8]
    ];
    const features = map.queryRenderedFeatures(bbox, { layers: hoverLayers });

    if (!features || features.length === 0) {
      tooltip.style.display = "none";
      map.getCanvas().style.cursor = "";
      return;
    }

    const f = features[0];
    const layerId = f.layer.id;
    let label = "";

    if (layerId === "real-rail-core" || layerId === "real-shinkansen-core") {
      const p = f.properties || {};
      const routeName = p.N02_003 || "";
      const company = p.N02_004 || "";
      label = routeName && company ? `${routeName}（${company}）` : (routeName || company);
    } else if (layerId.startsWith("core-")) {
      const lineId = layerId.replace("core-", "");
      const def = LINE_DEFS.find(l => l.id === lineId);
      if (def) label = lang === "ja" ? def.nameJa : def.nameEn;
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

  map.on("mousemove", showRouteTooltip);
  map.on("click", (e) => {
    showRouteTooltip(e);
    // 地図をタップしたら開いているサイドバーを自動収納（スマホで快適）
    const sidebar = document.getElementById("sidebar");
    if (sidebar && !sidebar.classList.contains("collapsed") && window.innerWidth <= 768) {
      sidebar.classList.add("collapsed");
      document.body.classList.add("sidebar-collapsed");
    }
  });
  map.on("mouseout", () => {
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
    const beforeId = map.getLayer("buses-glow") ? "buses-glow" : undefined;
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

  map.addImage("plane-icon", createPlaneImage("#38bdf8"));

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
    if (line.isShinkansen) map.addImage(`icon-${line.id}`, createShinkansenImage(line.color));
    const coords = line.stations.map(s => [s.lng, s.lat]);
    if (line.isLoop) coords.push([line.stations[0].lng, line.stations[0].lat]);
    map.addSource(`src-${line.id}`, {
      type: "geojson",
      data: { type: "Feature", geometry: { type: "LineString", coordinates: coords } }
    });
    const isAir = line.cat === "air";
    const isFerry = line.cat === "ferry";
    map.addLayer({
      id: `glow-${line.id}`, type: "line", source: `src-${line.id}`,
      paint: { "line-color": line.color, "line-width": line.isShinkansen ? 6 : 4, "line-opacity": isAir ? 0.16 : 0.18, "line-blur": 3 }
    });
    map.addLayer({
      id: `core-${line.id}`, type: "line", source: `src-${line.id}`,
      paint: {
        "line-color": line.color,
        "line-width": line.isShinkansen ? 2.2 : (isAir ? 1.0 : 1.5),
        "line-opacity": isAir ? 0.45 : (isFerry ? 0.6 : 0.72),
        ...(isFerry || isAir ? { "line-dasharray": [2, 2] } : {})
      }
    });
  });

  map.addSource("terminals", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  updateTerminalLabels();
  map.addLayer({
    id: "terminal-pulse", type: "circle", source: "terminals", minzoom: currentRegion === "japan" ? 4.5 : 9.8,
    paint: { "circle-radius": 18, "circle-color": "#38bdf8", "circle-opacity": 0.18, "circle-stroke-color": "#7dd3fc", "circle-stroke-width": 1.2, "circle-stroke-opacity": 0.5 }
  });
  map.addLayer({
    id: "terminal-labels", type: "symbol", source: "terminals", minzoom: currentRegion === "japan" ? 4.5 : 10.6,
    layout: { "text-field": ["get", "label"], "text-size": 11, "text-offset": [0, -1.6], "text-anchor": "bottom" },
    paint: { "text-color": "#f8fafc", "text-halo-color": "#04070d", "text-halo-width": 1.8 }
  });

  map.addSource("buses", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  map.addLayer({ id: "buses-glow", type: "circle", source: "buses", paint: { "circle-radius": 3.0, "circle-blur": 0.9, "circle-color": "#ffffff", "circle-opacity": 0.28 } });
  map.addLayer({ id: "buses-core", type: "circle", source: "buses", paint: { "circle-radius": 1.2, "circle-color": "#ffffff", "circle-opacity": 0.9 } });

  map.addSource("trains", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  map.addLayer({ id: "trains-glow", type: "circle", source: "trains", paint: { "circle-radius": 8.0, "circle-blur": 0.85, "circle-color": ["get", "color"], "circle-opacity": 0.5 } });
  map.addLayer({ id: "trains-core", type: "circle", source: "trains", paint: { "circle-radius": 3.2, "circle-color": ["get", "color"], "circle-stroke-color": "#ffffff", "circle-stroke-width": 0.7 } });

  map.addSource("shinkansen", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  map.addLayer({
    id: "shinkansen-icons", type: "symbol", source: "shinkansen",
    layout: { "icon-image": ["get", "icon"], "icon-size": 0.42, "icon-rotate": ["get", "bearing"], "icon-rotation-alignment": "map", "icon-allow-overlap": true, "icon-ignore-placement": true }
  });

  map.addSource("planes", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  map.addLayer({
    id: "plane-icons", type: "symbol", source: "planes",
    layout: { "icon-image": "plane-icon", "icon-size": 0.46, "icon-rotate": ["get", "bearing"], "icon-rotation-alignment": "map", "icon-allow-overlap": true, "icon-ignore-placement": true }
  });

  setupHoverTooltip();
  loadRealRailGeoJSON();
  updateVisibility();
}

function animate(now) {
  const dt = (now - lastTime) / 1000;
  lastTime = now;

  if (isPlaying) {
    currentSec += dt * speed;
    if (currentSec > 97200) currentSec = 14400;
    document.getElementById("timeSlider").value = currentSec;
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

  if (layersReady && map.getLayer("terminal-pulse")) {
    const pulse = (now % 2200) / 2200;
    map.setPaintProperty("terminal-pulse", "circle-radius", 8 + pulse * 30);
    map.setPaintProperty("terminal-pulse", "circle-opacity", (1 - pulse) * 0.25);
    map.setPaintProperty("terminal-pulse", "circle-stroke-opacity", (1 - pulse) * 0.65);
  }

  let active = 0;
  const normalFeatures = [], shinkansenFeatures = [], planeFeatures = [];
  for (const train of trains) {
    const mode = catToMode(train.line.cat);
    if (!modeEnabled[mode] || !lineEnabled[train.line.id]) continue;
    if (currentSec >= train.start && currentSec <= train.end) {
      const state = getVehicleState(train, currentSec, false);
      if (train.line.isShinkansen) {
        shinkansenFeatures.push({ type: "Feature", properties: { icon: `icon-${train.line.id}`, bearing: state.bearing }, geometry: { type: "Point", coordinates: state.coords } });
      } else if (train.line.cat === "air") {
        planeFeatures.push({ type: "Feature", properties: { bearing: state.bearing }, geometry: { type: "Point", coordinates: state.coords } });
      } else {
        normalFeatures.push({ type: "Feature", properties: { color: train.line.color }, geometry: { type: "Point", coordinates: state.coords } });
      }
      active++;
    }
  }

  const busFeatures = [];
  if (modeEnabled.bus) {
    for (const bus of buses) {
      if (currentSec >= bus.start && currentSec <= bus.end) {
        const state = getVehicleState(bus, currentSec, true);
        busFeatures.push({ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: state.coords } });
        active++;
      }
    }
  }

  if (layersReady && map.getSource("trains")) {
    map.getSource("trains").setData({ type: "FeatureCollection", features: normalFeatures });
    map.getSource("shinkansen").setData({ type: "FeatureCollection", features: shinkansenFeatures });
    map.getSource("planes").setData({ type: "FeatureCollection", features: planeFeatures });
    map.getSource("buses").setData({ type: "FeatureCollection", features: busFeatures });
  }

  const clk = formatClock(currentSec);
  document.getElementById("clock").textContent = clk;
  document.getElementById("snsTime").textContent = clk;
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

  const res = await fetch(`./data/${currentRegion}.json`);
  REGION = await res.json();
  LINE_DEFS = REGION.lines || [];
  TERMINALS = REGION.terminals || [];
  CAMERAS = REGION.cameras || {};
  tourOrder = Object.keys(CAMERAS);
  LINE_DEFS.forEach(l => lineEnabled[l.id] = true);
  BUS_DEFS = buildBusDefs(REGION.airportBuses, REGION.busHubs);

  trains = generateSchedules();
  buses = generateBusSchedules();

  const firstCam = CAMERAS[tourOrder[0]];
  map = new maplibregl.Map({
    container: "map",
    style: "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json",
    center: firstCam.center, zoom: firstCam.zoom, pitch: firstCam.pitch, bearing: firstCam.bearing,
    antialias: true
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
  document.getElementById("speedSelect").addEventListener("change", (e) => { speed = Number(e.target.value); });
  document.getElementById("timeSlider").addEventListener("input", (e) => { currentSec = Number(e.target.value); });

  applyLang("en");
  requestAnimationFrame(animate);
}

boot();
