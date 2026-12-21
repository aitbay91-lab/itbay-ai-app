const VERSION="itbay-ai-shell-v6-2-recovery1";
const SHELL=["./","./index.html","./style.css","./app.js?v=0.6.2","./core.js","./model-local.js?v=0.6.2","./manifest.webmanifest","./icon.png","./icon-512.png","./recovery.html","./recovery.css","./recovery-app.js?v=1","./recovery-crypto.js?v=1","./recovery-storage.js?v=1","./recovery.webmanifest"];
self.addEventListener("install",e=>e.waitUntil(caches.open(VERSION).then(c=>c.addAll(SHELL)).then(()=>self.skipWaiting())));
self.addEventListener("activate",e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith("itbay-ai-shell-")&&k!==VERSION).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener("fetch",e=>{
 if(e.request.method!=="GET"||new URL(e.request.url).origin!==self.location.origin)return;
 e.respondWith(fetch(e.request).catch(async()=>{const c=await caches.open(VERSION);const hit=await c.match(e.request);if(hit)return hit;if(e.request.mode==="navigate"){const recovery=new URL(e.request.url).pathname===new URL("./recovery.html",self.registration.scope).pathname;return await c.match(recovery?"./recovery.html":"./index.html")||Response.error();}return Response.error();}));
});
