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
