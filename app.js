// ===== 多言語UI辞書 =====
const I18N = {
  en: {
    trains: "Trains", buses: "Buses",
    routes: "Routes / Filter", allOn: "All ON", allOff: "All OFF",
    pause: "Pause", play: "Play", hide: "Hide", show: "Show Panel (H)",
    tourOn: "Auto Tour: ON", tourOff: "Auto Tour: OFF",
    hint: "Right-drag to tilt/rotate • Press H to hide UI",
    cats: { shinkansen: "Shinkansen", jr: "JR", private: "Private Rail", subway: "Subway / AGT", other: "Buses & Lines" },
    busesLabel: "City & Airport Buses", linesLabel: "Show Route Lines"
  },
  ja: {
    trains: "電車", buses: "バス",
    routes: "路線フィルター", allOn: "すべてON", allOff: "すべてOFF",
    pause: "一時停止", play: "再生", hide: "非表示", show: "パネル表示 (H)",
    tourOn: "自動ツアー: ON", tourOff: "自動ツアー: OFF",
    hint: "右ドラッグで傾き・回転 • HキーでUI非表示",
    cats: { shinkansen: "新幹線", jr: "JR", private: "大手私鉄", subway: "地下鉄・新交通", other: "バス・路線ライン" },
    busesLabel: "路線・空港バス網", linesLabel: "路線ラインを表示"
  }
};

let lang = "en";
let REGION = null;
let LINE_DEFS = [];
let BUS_DEFS = [];
let TERMINALS = [];
let CAMERAS = {};
let tourOrder = [];

const lineEnabled = {};
let showBuses = true;
let showLines = true;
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
let map = null;

// シード付き疑似乱数（毎回同じバス網を生成）
let seed = 20261222;
function rand() { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }

function buildBusDefs(airportBuses, busHubs) {
  const routes = [...(airportBuses || [])];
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
  const canvas = document.createElement("canvas");
  canvas.width = size; canvas.height = size;
  const ctx = canvas.getContext("2d");
  ctx.save();
  ctx.translate(size / 2, size / 2);
  ctx.shadowColor = stripeColor; ctx.shadowBlur = 10;
  ctx.fillStyle = "#f8fafc";
  ctx.beginPath();
  ctx.moveTo(0, -28); ctx.quadraticCurveTo(9, -16, 10, -2); ctx.lineTo(10, 22);
  ctx.quadraticCurveTo(10, 26, 6, 26); ctx.lineTo(-6, 26); ctx.quadraticCurveTo(-10, 26, -10, 22);
  ctx.lineTo(-10, -2); ctx.quadraticCurveTo(-9, -16, 0, -28); ctx.closePath(); ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = stripeColor;
  ctx.fillRect(-9.5, -1, 3.2, 24); ctx.fillRect(6.3, -1, 3.2, 24);
  ctx.fillStyle = "#0f172a";
  ctx.beginPath();
  ctx.moveTo(0, -17); ctx.quadraticCurveTo(6.5, -12, 7.5, -5); ctx.lineTo(4.5, -4);
  ctx.quadraticCurveTo(0, -8, -4.5, -4); ctx.lineTo(-7.5, -5); ctx.quadraticCurveTo(-6.5, -12, 0, -17); ctx.closePath(); ctx.fill();
  ctx.restore();
  return ctx.getImageData(0, 0, size, size);
}

function generateSchedules() {
  const list = [];
  let id = 1;
  const startSec = 4 * 3600 + 30 * 60;
  const lastDepSec = 24 * 3600 + 25 * 60;
  for (const line of LINE_DEFS) {
    const lineStart = line.isShinkansen ? 6 * 3600 : startSec;
    const lineEnd = line.isShinkansen ? 22 * 3600 + 30 * 60 : lastDepSec;
    for (const dir of [1, -1]) {
      let t = lineStart + (dir === 1 ? 0 : 90);
      while (t < lineEnd) {
        const hour = Math.floor(t / 3600);
        let headway = line.dayHeadway;
        if (hour >= 7 && hour <= 9) headway = line.rushHeadway;
        else if (hour >= 17 && hour <= 20) headway = Math.round(line.rushHeadway * 1.15);
        else if (hour >= 22 && hour < 23) headway = Math.round(line.dayHeadway * 1.6);
        else if (hour >= 23 || hour < 6) headway = Math.round(line.dayHeadway * 2.5);
        list.push({
          id: id++, line, dir, start: t,
          end: Math.min(t + line.tripSec, lineEnd + 2400),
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
  const stop = isBus ? 0.04 : (v.line.isShinkansen ? 0.05 : 0.12);
  frac = frac < stop ? 0 : (frac > 1 - stop ? 1 : (0.5 - 0.5 * Math.cos(((frac - stop) / (1 - stop * 2)) * Math.PI)));
  let idxA, idxB;
  if (v.line.isLoop) {
    idxA = (v.startIdx + seg * v.dir + n * 100) % n;
    idxB = (v.startIdx + (seg + 1) * v.dir + n * 100) % n;
  } else {
    idxA = v.dir === 1 ? seg : (n - 1 - seg);
    idxB = v.dir === 1 ? seg + 1 : (n - 2 - seg);
  }
  const a = st[idxA], b = st[idxB];
  const offset = (isBus ? 0.0004 : 0.0012) * (v.dir === 1 ? 1 : -1);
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
    map.setLayoutProperty("bus-web-lines", "visibility", (showLines && showBuses) ? "visible" : "none");
  }
  LINE_DEFS.forEach(line => {
    const vis = (showLines && lineEnabled[line.id]) ? "visible" : "none";
    if (map.getLayer(`glow-${line.id}`)) map.setLayoutProperty(`glow-${line.id}`, "visibility", vis);
    if (map.getLayer(`core-${line.id}`)) map.setLayoutProperty(`core-${line.id}`, "visibility", vis);
  });
}

function buildFilterUI() {
  const list = document.getElementById("routeList");
  const t = I18N[lang];
  list.innerHTML = "";
  ["shinkansen", "jr", "private", "subway"].forEach(cat => {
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
      cb.type = "checkbox";
      cb.checked = lineEnabled[line.id];
      cb.addEventListener("change", (e) => {
        lineEnabled[line.id] = e.target.checked;
        updateVisibility();
      });
      const sw = document.createElement("span");
      sw.className = "swatch";
      sw.style.background = line.color;
      label.appendChild(cb);
      label.appendChild(sw);
      label.appendChild(document.createTextNode(lang === "ja" ? line.nameJa : line.nameEn));
      list.appendChild(label);
    });
  });

  const otherTitle = document.createElement("div");
  otherTitle.className = "cat-title";
  otherTitle.textContent = t.cats.other;
  list.appendChild(otherTitle);

  const busLbl = document.createElement("label");
  busLbl.className = "route-item";
  const busCb = document.createElement("input");
  busCb.type = "checkbox"; busCb.checked = showBuses;
  busCb.addEventListener("change", e => { showBuses = e.target.checked; updateVisibility(); });
  const busSw = document.createElement("span");
  busSw.className = "swatch"; busSw.style.background = "#ffffff";
  busLbl.appendChild(busCb); busLbl.appendChild(busSw); busLbl.appendChild(document.createTextNode(t.busesLabel));
  list.appendChild(busLbl);

  const lineLbl = document.createElement("label");
  lineLbl.className = "route-item";
  const lineCb = document.createElement("input");
  lineCb.type = "checkbox"; lineCb.checked = showLines;
  lineCb.addEventListener("change", e => { showLines = e.target.checked; updateVisibility(); });
  const lineSw = document.createElement("span");
  lineSw.className = "swatch"; lineSw.style.background = "#64748b";
  lineLbl.appendChild(lineCb); lineLbl.appendChild(lineSw); lineLbl.appendChild(document.createTextNode(t.linesLabel));
  list.appendChild(lineLbl);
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
  document.getElementById("brandTitle").textContent = lang === "ja" ? REGION.titleJa : REGION.titleEn;
  document.getElementById("subTitle").textContent = lang === "ja" ? REGION.subtitleJa : REGION.subtitleEn;
  document.getElementById("lblTrains").textContent = t.trains;
  document.getElementById("lblBuses").textContent = t.buses;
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
  if (layersReady && map.getSource("terminals")) updateTerminalLabels();
}

function initLayers() {
  if (layersReady) return;
  layersReady = true;

  const styleLayers = map.getStyle().layers || [];
  const hasBuilding = styleLayers.some(l => l["source-layer"] === "building");
  if (hasBuilding) {
    const buildingLayer = styleLayers.find(l => l["source-layer"] === "building");
    map.addLayer({
      id: "3d-buildings",
      source: buildingLayer.source,
      "source-layer": "building",
      type: "fill-extrusion",
      minzoom: 11.8,
      paint: {
        "fill-extrusion-color": "#0f2038",
        "fill-extrusion-height": ["coalesce", ["get", "render_height"], 18],
        "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
        "fill-extrusion-opacity": ["interpolate", ["linear"], ["zoom"], 11.8, 0, 13.0, 0.55]
      }
    });
  }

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
    map.addLayer({
      id: `glow-${line.id}`, type: "line", source: `src-${line.id}`,
      paint: { "line-color": line.color, "line-width": line.isShinkansen ? 6 : 4, "line-opacity": line.isShinkansen ? 0.22 : 0.14, "line-blur": 3 }
    });
    map.addLayer({
      id: `core-${line.id}`, type: "line", source: `src-${line.id}`,
      paint: { "line-color": line.color, "line-width": line.isShinkansen ? 2.2 : 1.4, "line-opacity": line.isShinkansen ? 0.85 : 0.6 }
    });
  });

  map.addSource("terminals", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  updateTerminalLabels();
  map.addLayer({
    id: "terminal-pulse", type: "circle", source: "terminals", minzoom: 9.8,
    paint: { "circle-radius": 18, "circle-color": "#38bdf8", "circle-opacity": 0.18, "circle-stroke-color": "#7dd3fc", "circle-stroke-width": 1.2, "circle-stroke-opacity": 0.5 }
  });
  map.addLayer({
    id: "terminal-labels", type: "symbol", source: "terminals", minzoom: 10.6,
    layout: { "text-field": ["get", "label"], "text-size": 11, "text-offset": [0, -1.6], "text-anchor": "bottom" },
    paint: { "text-color": "#f8fafc", "text-halo-color": "#04070d", "text-halo-width": 1.8 }
  });

  map.addSource("buses", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  map.addLayer({
    id: "buses-glow", type: "circle", source: "buses",
    paint: { "circle-radius": 3.0, "circle-blur": 0.9, "circle-color": "#ffffff", "circle-opacity": 0.28 }
  });
  map.addLayer({
    id: "buses-core", type: "circle", source: "buses",
    paint: { "circle-radius": 1.2, "circle-color": "#ffffff", "circle-opacity": 0.9 }
  });

  map.addSource("trains", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  map.addLayer({
    id: "trains-glow", type: "circle", source: "trains",
    paint: { "circle-radius": 8.0, "circle-blur": 0.85, "circle-color": ["get", "color"], "circle-opacity": 0.5 }
  });
  map.addLayer({
    id: "trains-core", type: "circle", source: "trains",
    paint: { "circle-radius": 3.2, "circle-color": ["get", "color"], "circle-stroke-color": "#ffffff", "circle-stroke-width": 0.7 }
  });

  map.addSource("shinkansen", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  map.addLayer({
    id: "shinkansen-icons", type: "symbol", source: "shinkansen",
    layout: { "icon-image": ["get", "icon"], "icon-size": 0.42, "icon-rotate": ["get", "bearing"], "icon-rotation-alignment": "map", "icon-allow-overlap": true, "icon-ignore-placement": true }
  });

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
    map.setPaintProperty("terminal-pulse", "circle-radius", 8 + pulse * 34);
    map.setPaintProperty("terminal-pulse", "circle-opacity", (1 - pulse) * 0.25);
    map.setPaintProperty("terminal-pulse", "circle-stroke-opacity", (1 - pulse) * 0.65);
  }

  let active = 0;
  const normalFeatures = [], shinkansenFeatures = [];
  for (const train of trains) {
    if (!lineEnabled[train.line.id]) continue;
    if (currentSec >= train.start && currentSec <= train.end) {
      const state = getVehicleState(train, currentSec, false);
      if (train.line.isShinkansen) {
        shinkansenFeatures.push({
          type: "Feature",
          properties: { icon: `icon-${train.line.id}`, bearing: state.bearing },
          geometry: { type: "Point", coordinates: state.coords }
        });
      } else {
        normalFeatures.push({
          type: "Feature",
          properties: { color: train.line.color },
          geometry: { type: "Point", coordinates: state.coords }
        });
      }
      active++;
    }
  }

  let busActive = 0;
  const busFeatures = [];
  if (showBuses) {
    for (const bus of buses) {
      if (currentSec >= bus.start && currentSec <= bus.end) {
        const state = getVehicleState(bus, currentSec, true);
        busFeatures.push({ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: state.coords } });
        busActive++;
      }
    }
  }

  if (layersReady && map.getSource("trains")) {
    map.getSource("trains").setData({ type: "FeatureCollection", features: normalFeatures });
    map.getSource("shinkansen").setData({ type: "FeatureCollection", features: shinkansenFeatures });
    map.getSource("buses").setData({ type: "FeatureCollection", features: busFeatures });
  }
  document.getElementById("clock").textContent = formatClock(currentSec);
  document.getElementById("activeCount").textContent = active;
  document.getElementById("busCount").textContent = busActive;

  requestAnimationFrame(animate);
}

async function boot() {
  const params = new URLSearchParams(window.location.search);
  const regionName = params.get("region") || "kansai";
  const res = await fetch(`./data/${regionName}.json`);
  REGION = await res.json();

  LINE_DEFS = REGION.lines;
  TERMINALS = REGION.terminals;
  CAMERAS = REGION.cameras;
  tourOrder = Object.keys(CAMERAS);
  LINE_DEFS.forEach(l => lineEnabled[l.id] = true);
  BUS_DEFS = buildBusDefs(REGION.airportBuses, REGION.busHubs);

  trains = generateSchedules();
  buses = generateBusSchedules();

  const firstCam = CAMERAS[tourOrder[0]];
  map = new maplibregl.Map({
    container: "map",
    style: "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json",
    center: firstCam.center,
    zoom: firstCam.zoom,
    pitch: firstCam.pitch,
    bearing: firstCam.bearing,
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
    showBuses = true; showLines = true;
    buildFilterUI(); updateVisibility();
  });
  document.getElementById("btnAllOff").addEventListener("click", () => {
    LINE_DEFS.forEach(l => lineEnabled[l.id] = false);
    showBuses = false;
    buildFilterUI(); updateVisibility();
  });

  const hud = document.getElementById("hud");
  function toggleHud() {
    const hidden = hud.classList.toggle("hidden");
    document.body.classList.toggle("ui-hidden", hidden);
  }
  document.getElementById("hideHudBtn").addEventListener("click", toggleHud);
  document.getElementById("showHudBtn").addEventListener("click", toggleHud);
  window.addEventListener("keydown", (e) => { if (e.key.toLowerCase() === "h") toggleHud(); });

  document.getElementById("toggleBtn").addEventListener("click", (e) => {
    isPlaying = !isPlaying;
    e.target.textContent = isPlaying ? I18N[lang].pause : I18N[lang].play;
  });
  document.getElementById("tourBtn").addEventListener("click", (e) => {
    isTouring = !isTouring;
    tourTimer = 0;
    e.target.textContent = isTouring ? I18N[lang].tourOn : I18N[lang].tourOff;
    e.target.classList.toggle("active", isTouring);
  });
  document.getElementById("speedSelect").addEventListener("change", (e) => { speed = Number(e.target.value); });
  document.getElementById("timeSlider").addEventListener("input", (e) => { currentSec = Number(e.target.value); });

  applyLang("en");
  requestAnimationFrame(animate);
}

boot();
