const cachePrefix="ichiban-public-desk:"+self.registration.scope+":";
const cacheName=cachePrefix+"e21056f2023f";
const filenames=["index.html", "compat.js", "scenes.js", "model.js", "focus-film.js", "focus.js", "habits.js", "forms.js", "app.js", "style.css", "habits.css", "focus.css", "desk.css", "brand-megumi.png", "manifest.json", "phone.css", "icon-512.png", "track-map.js", "track-map.css", "run.js", "family.js", "art/bocchi-1.jpg", "art/bocchi-2.jpg", "art/bocchi-3.jpg", "art/eupho-1.jpg", "art/eupho-2.jpg", "art/eupho-3.jpg", "art/haruhi-1.jpg", "art/haruhi-2.jpg", "art/haruhi-3.jpg", "art/keion-1.jpg", "art/keion-2.jpg", "art/keion-3.jpg", "art/kirino-study.jpg", "art/study-loop.mp4"];
const scope=new URL(self.registration.scope);
const shellUrl=new URL("index.html",scope).href;
const urls=filenames.map(file=>new URL(file,scope).href);
const shell=new Set(urls);
self.addEventListener("install",event=>{
  event.waitUntil(caches.open(cacheName).then(async cache=>{
    await cache.addAll(urls.map(url=>new Request(url,{cache:"reload",credentials:"omit"})));
    await self.skipWaiting();
  }));
});
self.addEventListener("activate",event=>{
  event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith(cachePrefix) && key!==cacheName).map(key=>caches.delete(key)))).then(()=>self.clients.claim()));
});
self.addEventListener("fetch",event=>{
  const req=event.request;
  if(req.method!=="GET")return;
  const url=new URL(req.url);
  if(url.origin!==scope.origin || !url.pathname.startsWith(scope.pathname))return;
  const home=url.pathname===scope.pathname || url.pathname===new URL(shellUrl).pathname;
  if(!home && !shell.has(url.href))return;
  event.respondWith((async()=>{
    const cache=await caches.open(cacheName);
    const hit=await cache.match(home ? shellUrl : url.href);
    if(!hit)return fetch(req);
    const range=req.headers.get("range");
    if(!range || !url.pathname.endsWith(".mp4"))return hit;
    const bytes=await hit.arrayBuffer(),length=bytes.byteLength;
    const m=/^bytes=(\d*)-(\d*)$/.exec(range);
    if(!m || (!m[1] && !m[2]))return new Response(null,{status:416,headers:{"Content-Range":"bytes */"+length}});
    const start=m[1] ? Number(m[1]) : Math.max(0,length-Number(m[2]));
    const end=m[1] && m[2] ? Math.min(length-1,Number(m[2])) : length-1;
    if(start>end)return new Response(null,{status:416,headers:{"Content-Range":"bytes */"+length}});
    return new Response(bytes.slice(start,end+1),{status:206,headers:{"Content-Type":"video/mp4","Content-Range":"bytes "+start+"-"+end+"/"+length,"Content-Length":String(end-start+1),"Accept-Ranges":"bytes"}});
  })());
});
