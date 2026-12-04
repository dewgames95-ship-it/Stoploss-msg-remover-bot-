/* NovaTrade moved to https://novatrade.domainpersonal.workers.dev: this worker clears the old caches, removes itself and sends open pages to the new address. */
self.addEventListener("install", function(){ self.skipWaiting(); });
self.addEventListener("activate", function(e){
  e.waitUntil((async function(){
    try { var k = await caches.keys(); await Promise.all(k.map(function(n){ return caches.delete(n); })); } catch (x) {}
    try { await self.registration.unregister(); } catch (x) {}
    try { var cs = await self.clients.matchAll({type: "window"}); cs.forEach(function(c){ try { c.navigate("https://novatrade.domainpersonal.workers.dev/"); } catch (x) {} }); } catch (x) {}
  })());
});
self.addEventListener("fetch", function(e){ if (e.request.mode === "navigate") e.respondWith(Response.redirect("https://novatrade.domainpersonal.workers.dev/", 302)); });
