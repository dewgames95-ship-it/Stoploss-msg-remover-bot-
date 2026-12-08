/* NovaTrade service worker: makes the app (and the APK) open instantly and work offline.
   - App shell (index.html): network first with a short timeout, cached copy as fallback.
   - Versioned files (js/css ?v=, vendor libs, coin logos, fonts): cache first — they never change at the same URL.
   - Market data APIs and websockets: never cached (always live). */
const CACHE = "nt-static-v76";
const SHELL = "nt-shell-v75";
const MAX_ENTRIES = 500;

self.addEventListener("install", e => {
  e.waitUntil(caches.open(SHELL).then(c => c.add(new Request("./", {cache: "reload"}))).catch(() => {}).then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil((async () => {
    const keep = [CACHE, SHELL];
    for (const k of await caches.keys()) if (!keep.includes(k)) await caches.delete(k);
    await self.clients.claim();
  })());
});

const isStatic = u =>
  (u.origin === self.location.origin && /\.(js|css|svg|png|jpg|jpeg|webp|woff2?|json|webmanifest|glb|mp3|wasm)$/i.test(u.pathname)) ||
  u.hostname === "fonts.googleapis.com" || u.hostname === "fonts.gstatic.com" ||
  u.hostname === "flagcdn.com" || u.hostname === "assets.coincap.io" || u.hostname === "cdn.jsdelivr.net" || u.hostname === "unpkg.com";

async function trim(){
  const c = await caches.open(CACHE), keys = await c.keys();
  for (let i = 0; i < keys.length - MAX_ENTRIES; i++) await c.delete(keys[i]);
}

self.addEventListener("fetch", e => {
  const r = e.request;
  if (r.method !== "GET") return;
  const u = new URL(r.url);
  if (u.origin === self.location.origin && u.pathname.startsWith("/apk/")) return;   // the APK and its version file always come straight from the network

  // App shell: network first (so pushed updates appear right away), cache fallback within 3s / offline
  if (r.mode === "navigate"){
    e.respondWith((async () => {
      const cache = await caches.open(SHELL);
      const net = fetch(r, {cache: "no-cache"}).then(res => { if (res.ok) cache.put("./", res.clone()); return res; });
      const timeout = new Promise(res => setTimeout(res, 3000));
      try {
        const res = await Promise.race([net, timeout]);
        if (res) return res;
        return (await cache.match("./")) || await net;
      } catch {
        return (await cache.match("./")) || Response.error();
      }
    })());
    return;
  }

  if (isStatic(u)){
    e.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const hit = await cache.match(r);
      if (hit) return hit;
      const res = await fetch(r);
      if (res && (res.ok || res.type === "opaque")){ cache.put(r, res.clone()); trim(); }
      return res;
    })());
  }
  // everything else (Binance / biquote / CoinGecko APIs) goes straight to the network
});

/* Background notifications (backend/pushn.js): Web Push shows a system notification; a tap opens the app at the link (hash route). */
self.addEventListener("push", e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { try { d = {body: e.data.text()}; } catch {} }
  /* v8.9.2 app open and visible: only price alerts pop (the rest is already in the in-app list) */
  e.waitUntil((async () => {
    const open = (await self.clients.matchAll({type: "window", includeUncontrolled: true})).some(c => c.visibilityState === "visible" && new URL(c.url).origin === self.location.origin);
    if (open && !/^#\/alerts/.test(d.link || "") && !/^price alert/i.test(d.title || "")) return;
    await self.registration.showNotification(d.title || "NovaTrade", {
      body: d.body || "", icon: "favicon.svg", badge: "favicon.svg", tag: d.link || undefined, renotify: !!d.link, data: {link: d.link || ""}
    });
  })());
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const link = (e.notification.data && e.notification.data.link) || "";
  e.waitUntil((async () => {
    const list = await self.clients.matchAll({type: "window", includeUncontrolled: true});
    for (const c of list){
      if (new URL(c.url).origin !== self.location.origin) continue;
      try { await c.focus(); } catch {}
      c.postMessage({type: "nt-go", link});
      return;
    }
    await self.clients.openWindow(self.registration.scope + link);
  })());
});
