/* 一番战 3.0 — 离线优先 Service Worker（适配 iPhone Safari / 小米 / OPPO 浏览器） */
const BASE = self.registration.scope;
const CACHE = "ichiban-v3.2.1-20261209:" + BASE;
const ASSETS = [
  "./",
  "./index.html",
  "./tokens.css",
  "./app.css",
  "./manifest.json",
  "./js/store.js",
  "./js/bridge.js",
  "./js/trackmap.js",
  "./maps/map.css",
  "./maps/luojia.svg",
  "./maps/vendor/leaflet.js",
  "./maps/vendor/leaflet.css",
  "./maps/vendor/gcoord.js",
  "./js/api.js",
  "./js/app.js",
  "./brand/icon-96.png",
  "./brand/icon-128.png",
  "./brand/icon-192.png",
  "./brand/icon-512.png",
  "./art/haruhi-3.jpg",
  "./art/study-loop.mp4",
  "./art/kirino-study.jpg",
  "./art/kirino-mom.jpg",
  "./art/bocchi-1.jpg",
  "./art/bocchi-2.jpg",
  "./art/bocchi-3.jpg",
  "./art/eupho-1.jpg",
  "./art/eupho-2.jpg",
  "./art/eupho-3.jpg",
  "./art/haruhi-1.jpg",
  "./art/haruhi-2.jpg",
  "./art/keion-1.jpg",
  "./art/keion-2.jpg",
  "./art/keion-3.jpg"
];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k === "ichiban-v3.1-20261206" || (k.startsWith("ichiban-v") && k.endsWith(":" + BASE) && k !== CACHE)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

const bundled = new Set(ASSETS.map(asset => new URL(asset, BASE).href));

async function serveAsset(request, key) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(key);
  if (!cached) return fetch(request);
  const range = request.headers.get("Range");
  if (!range || !key.endsWith(".mp4")) return cached;
  const match = /^bytes=(\d*)-(\d*)$/.exec(range);
  if (!match || (!match[1] && !match[2])) return new Response(null, {status:416});
  const blob = await cached.blob();
  const start = match[1] ? Number(match[1]) : Math.max(0, blob.size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]), blob.size - 1) : blob.size - 1;
  if (start > end) return new Response(null, {status:416,headers:{"Content-Range":"bytes */" + blob.size}});
  return new Response(blob.slice(start,end + 1), { status:206,headers:{
    "Content-Type":"video/mp4", "Accept-Ranges":"bytes", "Content-Length":String(end-start+1),
    "Content-Range":"bytes "+start+"-"+end+"/"+blob.size
  }});
}

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  url.search = "";
  if (bundled.has(url.href)) event.respondWith(serveAsset(request,url.href));
});
