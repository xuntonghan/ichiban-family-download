/* 一番战 3.0 — 离线优先 Service Worker（适配 iPhone Safari / 小米 / OPPO 浏览器） */
const CACHE = "ichiban-v3.1-20261206";
const ASSETS = [
  "./",
  "./index.html",
  "./tokens.css",
  "./app.css",
  "./manifest.json",
  "./js/store.js",
  "./js/bridge.js",
  "./js/trackmap.js",
  "./js/api.js",
  "./js/app.js",
  "./brand/icon-96.png",
  "./brand/icon-128.png",
  "./brand/icon-192.png",
  "./brand/icon-512.png",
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
    caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()).catch(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;

  e.respondWith(
    caches.match(req).then((cached) => {
      const fetchNet = fetch(req).then((resp) => {
        if (resp && resp.ok && resp.status === 200) {
          const clone = resp.clone();
          caches.open(CACHE).then((c) => c.put(req, clone)).catch(() => {});
        }
        return resp;
      }).catch(() => cached);
      return cached || fetchNet;
    })
  );
});
