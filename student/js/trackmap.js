/* Offline WGS84 track map and the official Amap street viewer. */
(function (root) {
  "use strict";
  const L = root.L;
  const maps = new WeakMap();
  const campus = [[30.528, 114.352], [30.544, 114.371]];
  const example = [30.5407, 114.3572];

  function haversineMeters(a, b) {
    const rad = Math.PI / 180;
    const dLat = (b.lat - a.lat) * rad;
    const dLon = (b.lon - a.lon) * rad;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
    return 12742000 * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  function connected(a, b) {
    if (b.breakBefore) return false;
    const dt = (b.at - a.at) / 1000;
    return dt > 0 && dt <= 180 && haversineMeters(a, b) <= Math.max(25, 14 * dt + Math.max(a.accuracy || 0, b.accuracy || 0));
  }

  function totalDistance(points) {
    if (!Array.isArray(points)) return 0;
    let sum = 0;
    for (let i = 1; i < points.length; i++) {
      if (connected(points[i - 1], points[i])) sum += haversineMeters(points[i - 1], points[i]);
    }
    return sum;
  }

  function segments(points) {
    const lines = [];
    points.forEach((p, i) => {
      if (!i || !connected(points[i - 1], p)) lines.push([]);
      lines[lines.length - 1].push(p);
    });
    return lines;
  }

  function node(tag, cls, content) {
    const el = document.createElement(tag);
    el.className = cls;
    if (content) el.textContent = content;
    return el;
  }

  function button(label, action) {
    const el = node("button", "map-action", label);
    el.type = "button";
    el.addEventListener("click", action);
    return el;
  }

  function fit(view) {
    const pts = view.points.map(p => [p.lat, p.lon]);
    if (!pts.length) view.map.setView(example, 17, {animate:false});
    else if (pts.length === 1) view.map.setView(pts[0], 17, {animate:false});
    else view.map.fitBounds(pts, {padding:[36, 34], maxZoom:18, animate:false});
  }

  function streetUrl(point, sample) {
    const [lng, lat] = root.gcoord.transform([point.lon, point.lat], root.gcoord.WGS84, root.gcoord.GCJ02);
    const url = new URL("https://www.amap.com/ssr/embed/place");
    url.search = new URLSearchParams({lng:lng.toFixed(6), lat:lat.toFixed(6),
      name:sample ? "武汉大学 · 校园示例" : "所选轨迹点", zoom:"16", platform:"pc", src:"ichiban-family"});
    return url;
  }

  function openViewer(container, title) {
    const panel = node("div", "street-viewer");
    panel.setAttribute("role", "region");
    panel.setAttribute("aria-label", title);
    const bar = node("div", "map-topbar");
    const back = button("返回轨迹", () => { panel.remove(); container.querySelector(".map-street").focus(); });
    bar.append(node("strong", "", title), back);
    panel.append(bar);
    container.append(panel);
    back.focus();
    return panel;
  }

  function openStreet(view) {
    const sample = !view.points.length;
    const p = view.selected || view.points[view.points.length - 1] || {lat:example[0], lon:example[1]};
    if (!navigator.onLine) { view.status.textContent = "设备已离线，可继续查看本地轨迹"; return; }
    if (root.IchibanAndroid && typeof root.IchibanAndroid.openStreetMap === "function") {
      root.IchibanAndroid.openStreetMap(String(p.lon), String(p.lat), sample);
      return;
    }
    const panel = openViewer(view.container, sample ? "高德街道 · 校园示例" : "高德街道 · 所选位置");
    const frame = node("iframe", "street-map-frame");
    frame.title = "高德交互街道地图";
    frame.setAttribute("sandbox", "allow-scripts allow-same-origin");
    frame.setAttribute("allow", "geolocation 'none'; camera 'none'; microphone 'none'");
    frame.referrerPolicy = "strict-origin-when-cross-origin";
    const url = streetUrl(p, sample);
    frame.src = url.href;
    panel.append(frame);
    const retry = button("重新加载街道", () => { frame.src = url.href; });
    retry.classList.add("map-retry");
    panel.append(retry);
  }

  function snapshotRequest(view) {
    const pts = view.points;
    const lines = segments(pts).filter(s => s.length > 1);
    // Keep both endpoints of each retained segment; never join across GPS gaps.
    const retained = lines.slice().sort((a,b) => b.length - a.length).slice(0, 4);
    const budget = Math.floor(36 / Math.max(1, retained.length));
    const sampled = retained.map(line => {
      const n = Math.min(budget, line.length);
      return Array.from({length:n}, (_, i) => line[Math.round(i * (line.length - 1) / (n - 1))]);
    });
    const center = view.map.getBounds().getCenter();
    const bounds = L.latLngBounds(pts.map(p => [p.lat, p.lon]));
    const centerPt = pts.length ? bounds.getCenter() : center;
    let z = 17;
    while (z > 1) {
      const size = view.map.project(bounds.getNorthEast(), z).subtract(view.map.project(bounds.getSouthWest(), z));
      if (Math.abs(size.x) < 448 && Math.abs(size.y) < 256) break;
      z--;
    }
    return {center:{lat:centerPt.lat,lon:centerPt.lng}, zoom:z, width:512, height:320,
      markers:pts.length === 1 ? [pts[0]] : [pts[0], pts[pts.length - 1]], segments:sampled};
  }

  async function openRouteImage(view) {
    const panel = openViewer(view.container, "高德街道 · 跑步全程");
    const note = node("p", "map-wait", "正在加载街道和路线…");
    panel.append(note);
    try {
      const data = await root.IchibanApi.callFamily("/api/maps/static?format=json", {
        method:"POST", token:view.token, body:snapshotRequest(view)
      });
      if (!panel.isConnected) return;
      if (!/^data:image\/(png|jpeg);base64,/.test(data.image || "")) throw new Error("地图图片加载失败");
      const img = node("img", "map-route-image");
      img.alt = "高德底图上的跑步路线，已按定位记录抽稀";
      img.src = data.image;
      note.replaceWith(img);
    } catch (err) { note.textContent = err.message || "街道加载失败，返回可查看本地轨迹。"; }
  }

  function showStatus(view) {
    let text;
    if (!view.points.length) {
      text = view.opts.indoor ? "室内计时 · 不记录位置" : (view.opts.active ? "等待首个定位 · 校园示例" : "武汉大学 · 校园示例");
    } else if (view.selected) {
      text = "已选轨迹点 · " + new Date(view.selected.at).toLocaleTimeString("zh-CN", {hour:"2-digit", minute:"2-digit"});
    } else {
      const covered = L.latLngBounds(campus).contains(view.map.getBounds());
      text = (covered ? "校园离线街图" : "本地 GPS 轨迹") + " · " + view.points.length + " 个点";
    }
    if (view.tiles) {
      if (view.tileError) text = "部分街图未载入 · 轨迹可用";
      else if (view.tiles.isLoading()) text = "正在载入街图…";
      else text = "在线街图 · " + view.points.length + " 个点";
    }
    view.status.textContent = text;
    view.source.hidden = !view.tiles && !view.map.getBounds().intersects(L.latLngBounds(campus));
  }

  function marker(view, p, label, color) {
    const icon = L.divIcon({className:"track-pin", html:label, iconSize:[24,24], iconAnchor:[12,12]});
    const mark = L.marker([p.lat, p.lon], {icon, title:label === "起" ? "起点" : "最后一次定位", keyboard:true}).addTo(view.group);
    mark.getElement().style.backgroundColor = color;
    mark.on("click", () => { view.selected = p; showStatus(view); });
  }

  function draw(view) {
    view.group.clearLayers();
    const pts = view.points;
    if (!pts.length) return;
    const paths = segments(pts).map(s => s.map(p => [p.lat, p.lon]));
    const lineStyle = {lineCap:"round", lineJoin:"round", smoothFactor:0.8, interactive:false};
    L.polyline(paths, {...lineStyle, color:"#fff", weight:8, opacity:0.94}).addTo(view.group);
    L.polyline(paths, {...lineStyle, color:"#a73767", weight:4}).addTo(view.group);
    if (pts.length > 1) marker(view, pts[0], "起", "#296956");
    const last = pts[pts.length - 1];
    if (pts.length === 1 && last.accuracy > 0)
      L.circle([last.lat, last.lon], {radius:last.accuracy,stroke:false,fillColor:"#aa4472",fillOpacity:0.13,interactive:false}).addTo(view.group).bringToBack();
    marker(view, last, pts.length === 1 ? "位" : (view.opts.ended ? "终" : "位"), "#a73767");
  }

  function toggleStreets(view) {
    if (view.tiles) {
      clearTimeout(view.tileTimer);
      view.map.removeLayer(view.tiles);
      view.tiles = null;
    } else {
      if (!navigator.onLine) { view.status.textContent = "设备已离线，可继续查看本地轨迹"; return; }
      const layer = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxNativeZoom:19, maxZoom:20, keepBuffer:0, updateWhenIdle:true, updateWhenZooming:false, referrerPolicy:"origin",
        // Above the campus illustration and below all GPS paths and markers.
        pane:"streetTiles"
      });
      view.tiles = layer;
      view.tileError = false;
      layer.on("loading", () => {
        view.tileError = false;
        clearTimeout(view.tileTimer);
        view.tileTimer = setTimeout(() => {
          if (view.tiles !== layer || !layer.isLoading()) return;
          if (!layer.getContainer()?.querySelector(".leaflet-tile-loaded")) {
            toggleStreets(view);
            view.status.textContent = "在线街图未响应 · 可查看高德街道";
          } else { view.tileError = true; showStatus(view); }
        }, 10000);
        showStatus(view);
      });
      layer.on("tileerror", () => { view.tileError = true; showStatus(view); });
      layer.on("load", () => { clearTimeout(view.tileTimer); showStatus(view); });
      layer.addTo(view.map);
    }
    view.tileButton.setAttribute("aria-pressed", String(!!view.tiles));
    showStatus(view);
  }

  function create(container) {
    const stage = node("div", "map-stage");
    stage.setAttribute("aria-label", "跑步地图，可拖动或缩放");
    const bar = node("div", "map-toolbar");
    const status = node("span", "map-status");
    const view = {container, stage, status, points:[], opts:{}, selected:null, follow:true, key:null};
    const street = button("查看高德街道", () => openStreet(view));
    street.classList.add("map-street");
    street.title = "向高德发送一个所选位置，查看附近街道";
    const reset = button("全程", () => { view.follow = true; view.selected = null; fit(view); showStatus(view); });
    reset.setAttribute("aria-label", "回到全程");
    view.route = button("街道路线", () => openRouteImage(view));
    view.route.title = "向高德发送抽稀后的定位点，查看街道路线";
    view.route.hidden = true;
    view.tileButton = button("在线街图", () => toggleStreets(view));
    view.tileButton.setAttribute("aria-pressed", "false");
    view.tileButton.title = "在路线下叠加 OpenStreetMap 街图";
    view.tileButton.hidden = true;
    const disclosure = view.disclosure = node("small", "map-disclosure", "在线街图向 OpenStreetMap 请求当前视野，高德街道仅使用所选点。");
    disclosure.hidden = true;
    bar.append(status, reset, view.tileButton, street, view.route);
    container.replaceChildren(stage, bar, disclosure);
    const map = view.map = L.map(stage, {attributionControl:false, zoomControl:false, minZoom:3, maxZoom:20,
      scrollWheelZoom:false, zoomAnimation:false, fadeAnimation:false, markerZoomAnimation:false});
    map.setView(example, 17);
    // Campus artwork uses the base pane; online streets stay below SVG route strokes.
    map.createPane("streetTiles").style.zIndex = "350";
    L.control.zoom({position:"topleft", zoomInTitle:"放大地图", zoomOutTitle:"缩小地图"}).addTo(map);
    L.control.scale({position:"bottomleft", imperial:false, maxWidth:65}).addTo(map);
    L.imageOverlay("maps/luojia.svg", campus, {pane:"tilePane", alt:"武汉大学珞珈山校区街道、建筑和操场"}).addTo(map);
    const src = view.source = node("a", "map-attribution", "© OpenStreetMap contributors");
    src.href = "https://www.openstreetmap.org/copyright"; src.target = "_blank"; src.rel = "noopener noreferrer";
    if (root.IchibanAndroid) src.addEventListener("click", event => {
      event.preventDefault();
      const panel = openViewer(container, "地图数据许可");
      panel.append(node("p", "map-wait", "© OpenStreetMap contributors。校园离线街图与在线街图源于 OpenStreetMap，数据使用 ODbL 1.0 许可。www.openstreetmap.org/copyright"));
    });
    stage.append(src);
    view.group = L.featureGroup().addTo(map);
    map.on("dragstart", () => { view.follow = false; });
    stage.addEventListener("pointerdown", () => { view.follow = false; }, {passive:true});
    stage.addEventListener("keydown", () => { view.follow = false; });
    map.on("moveend zoomend", () => showStatus(view));
    map.on("click", e => {
      const nearby = view.points.reduce((best, p) => {
        const px = map.latLngToContainerPoint([p.lat, p.lon]).distanceTo(e.containerPoint);
        return px < best.px ? {px, p} : best;
      }, {px:24, p:null});
      view.selected = nearby.p; showStatus(view);
    });
    if (root.ResizeObserver) {
      view.resize = new ResizeObserver(() => {
        if (!stage.clientWidth || !stage.clientHeight) return;
        map.invalidateSize({pan:false});
        if (view.follow) fit(view);
      });
      view.resize.observe(stage);
    }
    maps.set(container, view);
    return view;
  }

  function render(container, points, opts = {}) {
    const view = maps.get(container) || create(container);
    const pts = (Array.isArray(points) ? points : []).filter(p => p && Number.isFinite(p.lat) && Math.abs(p.lat) <= 85.05 && Number.isFinite(p.lon) && Math.abs(p.lon) <= 180);
    const first = pts[0], last = pts[pts.length - 1];
    const run = opts.id || (first ? first.at : "");
    const sig = [run, pts.length, first?.lat, first?.lon, last?.lat, last?.lon, last?.accuracy, last?.at, opts.ended, opts.active, opts.indoor].join("|");
    const account = opts.parent ? "parent" : root.IchibanStore.getFamily();
    const token = opts.parent ? "" : (account && account.paired && account.token);
    const srv = root.IchibanApi.activeServer().origin;
    const auth = srv && (opts.parent || token) ? srv + "|" + token : "";
    if (view.auth !== auth) {
      view.auth = auth; view.token = token || undefined; view.amap = false; view.route.hidden = true;
      if (auth) root.IchibanApi.callFamily("/api/maps/config", {token:view.token}).then(cfg => {
        if (view.auth === auth) { view.amap = cfg.amap === true; view.route.hidden = !view.amap || !view.points.length; }
      }).catch(() => {});
    }
    if (view.key === sig) return;
    if (view.run !== run) { view.follow = true; view.selected = null; }
    if (view.tiles && (!pts.length || view.run !== run)) toggleStreets(view);
    view.run = run; view.key = sig; view.points = pts; view.opts = opts;
    view.tileButton.hidden = !pts.length;
    view.disclosure.hidden = !pts.length;
    view.route.hidden = !view.amap || !pts.length;
    view.map.invalidateSize({pan:false});
    draw(view);
    if (view.follow) fit(view);
    showStatus(view);
  }

  function destroy(container) {
    const view = maps.get(container);
    if (!view) return;
    clearTimeout(view.tileTimer);
    if (view.resize) view.resize.disconnect();
    view.map.remove();
    maps.delete(container);
  }

  root.IchibanTrackMap = {render, destroy, haversineMeters, totalDistance};
})(window);
