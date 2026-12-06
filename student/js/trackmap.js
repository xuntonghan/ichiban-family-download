/* 一番战 3.0 — 高清矢量 SVG 跑步轨迹图组件（Diagram Design 风格） */
(function (root) {
  "use strict";

  const NS = "http://www.w3.org/2000/svg";

  function el(tag, attrs = {}) {
    const node = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
    return node;
  }

  function haversineMeters(a, b) {
    const rad = Math.PI / 180;
    const dLat = (b.lat - a.lat) * rad;
    const dLon = (b.lon - a.lon) * rad;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
    return 12742000 * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  function totalDistance(points) {
    if (!Array.isArray(points) || points.length < 2) return 0;
    let sum = 0;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i];
      if (b.breakBefore) continue;
      const dt = (b.at - a.at) / 1000;
      if (dt > 0 && dt <= 180) {
        const seg = haversineMeters(a, b);
        if (seg <= Math.max(25, 14 * dt + Math.max(a.accuracy || 0, b.accuracy || 0))) sum += seg;
      }
    }
    return sum;
  }

  function renderTrackMap(container, points, opts = {}) {
    container.innerHTML = "";
    const w = 480, h = 240, pad = 28;
    const svg = el("svg", { viewBox: `0 0 ${w} ${h}`, preserveAspectRatio: "xMidYMid meet", role: "img", "aria-label": "运动轨迹图" });

    // Subtle map-grid background
    const defs = el("defs");
    const grid = el("pattern", { id: "ichiban-grid", width: 24, height: 24, patternUnits: "userSpaceOnUse" });
    grid.appendChild(el("path", { d: "M 24 0 L 0 0 0 24", fill: "none", stroke: "rgba(118,102,112,0.11)", "stroke-width": 1 }));
    defs.appendChild(grid);

    const grad = el("linearGradient", { id: "ichiban-route-grad", x1: "0%", y1: "0%", x2: "100%", y2: "0%" });
    grad.appendChild(el("stop", { offset: "0%", "stop-color": "#1D7A5F" }));
    grad.appendChild(el("stop", { offset: "55%", "stop-color": "#D64C7D" }));
    grad.appendChild(el("stop", { offset: "100%", "stop-color": "#9E2952" }));
    defs.appendChild(grad);
    svg.appendChild(defs);

    svg.appendChild(el("rect", { width: w, height: h, fill: "#F9F5F6" }));
    svg.appendChild(el("rect", { width: w, height: h, fill: "url(#ichiban-grid)" }));

    const valid = (Array.isArray(points) ? points : []).filter(p => Number.isFinite(p.lat) && Number.isFinite(p.lon));

    if (!valid.length) {
      const t1 = el("text", { x: w / 2, y: h / 2 - 6, "text-anchor": "middle", fill: "#766670", "font-size": 14, "font-weight": 600 });
      t1.textContent = opts.indoor ? "室内自由计时模式 · 无需室外 GPS" : "等待定位信号绘制轨迹";
      const t2 = el("text", { x: w / 2, y: h / 2 + 16, "text-anchor": "middle", fill: "#9B8C95", "font-size": 12 });
      t2.textContent = opts.indoor ? "时长与状态已实时记录在本机" : "开始户外跑步后，这里将实时勾勒你的路线";
      svg.appendChild(t1);
      svg.appendChild(t2);
      container.appendChild(svg);
      return;
    }

    // Equirectangular projection centered on bounding box
    const midLat = valid.reduce((s, p) => s + p.lat, 0) / valid.length;
    const cosLat = Math.max(0.2, Math.cos(midLat * Math.PI / 180));
    const projected = valid.map(p => ({
      x: p.lon * cosLat * 111320,
      y: -p.lat * 111320,
      raw: p
    }));

    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const p of projected) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }

    const spanX = Math.max(30, maxX - minX);
    const spanY = Math.max(30, maxY - minY);
    const scale = Math.min((w - pad * 2) / spanX, (h - pad * 2) / spanY);
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const toSvg = p => ({
      x: w / 2 + (p.x - cx) * scale,
      y: h / 2 + (p.y - cy) * scale
    });

    const coords = projected.map(toSvg);

    // Draw segments
    if (coords.length > 1) {
      let d = "";
      for (let i = 0; i < coords.length; i++) {
        const cmd = (i === 0 || valid[i].breakBefore) ? "M" : "L";
        d += `${cmd}${coords[i].x.toFixed(1)},${coords[i].y.toFixed(1)} `;
      }
      // Soft route halo
      svg.appendChild(el("path", { d, fill: "none", stroke: "rgba(194,59,104,0.16)", "stroke-width": 10, "stroke-linecap": "round", "stroke-linejoin": "round" }));
      svg.appendChild(el("path", { d, fill: "none", stroke: "url(#ichiban-route-grad)", "stroke-width": 4, "stroke-linecap": "round", "stroke-linejoin": "round" }));
    }

    // Start badge
    const start = coords[0];
    svg.appendChild(el("circle", { cx: start.x, cy: start.y, r: 8, fill: "#1D7A5F", stroke: "#FFFFFF", "stroke-width": 2.5 }));
    const sText = el("text", { x: start.x, y: start.y + 3.2, "text-anchor": "middle", fill: "#FFFFFF", "font-size": 9, "font-weight": 700 });
    sText.textContent = "起";
    svg.appendChild(sText);

    // End / Current badge
    const end = coords[coords.length - 1];
    if (coords.length === 1 || !opts.ended) {
      svg.appendChild(el("circle", { cx: end.x, cy: end.y, r: 16, fill: "rgba(194,59,104,0.16)" }));
    }
    svg.appendChild(el("circle", { cx: end.x, cy: end.y, r: 8, fill: "#C23B68", stroke: "#FFFFFF", "stroke-width": 2.5 }));
    const eText = el("text", { x: end.x, y: end.y + 3.2, "text-anchor": "middle", fill: "#FFFFFF", "font-size": 9, "font-weight": 700 });
    eText.textContent = opts.ended ? "终" : "今";
    svg.appendChild(eText);

    container.appendChild(svg);

    // Scale bar overlay
    const barMeters = Math.round(70 / scale);
    const scaleLabel = barMeters >= 1000 ? (barMeters / 1000).toFixed(1) + " km" : Math.max(10, Math.round(barMeters / 10) * 10) + " m";
    const overlay = document.createElement("div");
    overlay.className = "track-map-overlay";
    overlay.innerHTML = `<span class="track-scale-pill tnum">比例尺 ≈ ${scaleLabel}</span><span class="track-scale-pill tnum">${valid.length} 个轨迹点</span>`;
    container.appendChild(overlay);
  }

  root.IchibanTrackMap = { render: renderTrackMap, haversineMeters, totalDistance };
})(window);
