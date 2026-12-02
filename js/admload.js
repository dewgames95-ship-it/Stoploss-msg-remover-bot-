/* ===== v7.9 Admin code only for admins =====
   The admin panel code (js/admin2.js, admin3.js, admin4.js) is NOT in the public app bundle. In the built site it is served by the
   server (POST /api/admin/code) only to a signed-in admin, then run from a blob URL. Normal users never download it.
   Other files register their admin parts with onAdmin(fn): fn(Admin2) runs at once when the admin code is there, else when it arrives.
   In development (unbundled index.html) the admin files are plain <script> tags, so everything runs at once as before. */
(function(){
const Q = [];
const run = fn => { try { fn(window.Admin2); } catch (e) { console.error(e); } };
window.onAdmin = fn => { if (window.Admin2) run(fn); else Q.push(fn); };
const flush = () => { while (Q.length) run(Q.shift()); };
window.__admReady = flush;

const isAdm = () => { try { return !!(window.Auth && Auth.isAdmin && Auth.isAdmin()); } catch { return false; } };
const canLoad = () => isAdm() && window.Cloud && Cloud.on && Cloud.token && Cloud.token();
let busy = null;
function load(){
  if (window.Admin2) return Promise.resolve(true);
  if (busy) return busy;
  if (!canLoad()) return Promise.resolve(false);
  busy = (async () => {
    const j = await Cloud.call("admin/code", {});
    if (!j || typeof j.code !== "string" || !j.code) throw new Error("No admin code");
    const url = URL.createObjectURL(new Blob([j.code], {type: "text/javascript"}));
    try {
      await new Promise((res, rej) => { const s = document.createElement("script"); s.src = url; s.onload = res; s.onerror = () => rej(new Error("Admin code failed to load")); document.head.appendChild(s); });
    } finally { URL.revokeObjectURL(url); }
    flush();
    if (/^#\/(admin|home|settings)?(\/|$|\?)/.test(location.hash || "#/") && window.App && App.route) App.route();
    return true;
  })().catch(e => { busy = null; console.error(e); return false; });
  return busy;
}
window.ADMLOAD = load;

/* until the admin code is here, #/admin shows a short loader for admins and sends everyone else home */
if (window.Pages && !Pages.admin){
  Pages.admin = () => {
    if (!isAdm()){ setTimeout(() => { location.hash = "#/home"; }, 0); return {html: "", title: "Home"}; }
    return {title: "Admin", html: `<div style="min-height:60vh;display:grid;place-items:center;color:var(--muted);font-size:14px">Loading admin panel…</div>`,
      mount(){ load().then(ok => { if (!ok && /^#\/admin/.test(location.hash)) location.hash = "#/home"; }); }};
  };
}
/* load as soon as an admin is signed in (startup, after login, after a role change on sync) */
let n = 0;
const tick = () => { if (window.Admin2) return; if (canLoad()) load(); if (++n < 600) setTimeout(tick, n < 20 ? 500 : 3000); };
if (document.readyState === "complete") tick(); else addEventListener("load", tick);
addEventListener("hashchange", () => { if (!window.Admin2 && canLoad()) load(); });
})();
