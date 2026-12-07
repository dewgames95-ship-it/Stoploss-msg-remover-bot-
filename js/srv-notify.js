/* js/srv-notify.js: background notifications (backend/pushn.js). Works whenever the cloud backend is on and the user is logged in.
   - Browser / PWA: Web Push (service worker sw.js shows it, tap opens the page).
   - Android APK: NativeApp.setPushDevice(token, baseUrl) -> the app polls /api/pushn/inbox in the background (WorkManager).
   The DEVICE token (localStorage nt_cloud_pushdev, never synced) is separate from the login session: an admin device keeps getting
   admin alerts after logout; a normal user's device is unregistered on logout. */
(function(){
"use strict";
const C = window.Cloud;
if (!C || !C.on) return;
const DEV = "nt_cloud_pushdev", REG = "nt_cloud_pushreg", ASK = "nt_cloud_pushask";
const rd = k => { try { return localStorage.getItem(k); } catch { return null; } };
const wr = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} };
const isAdmin = () => { try { return !!(window.Auth && Auth.isAdmin && Auth.isAdmin()); } catch { return false; } };
const logged = () => { try { return !!C.token(); } catch { return false; } };
const apk = () => !!(window.NativeApp && typeof window.NativeApp.setPushDevice === "function");
const webOk = () => !apk() && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window && location.protocol === "https:";
const unb64u = s => { s = String(s || "").replace(/-/g, "+").replace(/_/g, "/"); while (s.length % 4) s += "="; const b = atob(s), a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; };
const devName = () => { try { return ((window.Auth && Auth.devName && Auth.devName()) || navigator.userAgent).slice(0, 60); } catch { return ""; } };
const call = (p, b) => C.call(p, b);

/* ---------- registration ---------- */
async function subscribe(key){
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  const want = unb64u(key);
  if (sub){
    const cur = sub.options && sub.options.applicationServerKey ? new Uint8Array(sub.options.applicationServerKey) : null;
    if (cur && (cur.length !== want.length || cur.some((x, i) => x !== want[i]))){ try { await sub.unsubscribe(); } catch {} sub = null; }
  }
  return sub || await reg.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: want});
}
let regBusy = false;
async function register(force){
  if (regBusy || !logged()) return false;
  const last = (() => { try { return JSON.parse(rd(REG) || "null"); } catch { return null; } })();
  const sid = (() => { try { return JSON.parse(rd("nt_session") || "{}").id; } catch { return ""; } })();
  if (!force && last && last.u === sid && Date.now() - last.t < 20 * 3600e3 && rd(DEV)){ if (apk()) try { NativeApp.setPushDevice(rd(DEV), location.origin + "/"); } catch {} return true; }
  regBusy = true;
  try {
    if (apk()){
      const r = await call("pushn/register", {kind: "apk", dev: rd(DEV) || "", name: "Android app"});
      wr(DEV, r.dev); wr(REG, JSON.stringify({t: Date.now(), u: sid}));
      NativeApp.setPushDevice(r.dev, location.origin + "/");
      return true;
    }
    if (!webOk() || Notification.permission !== "granted") return false;
    const k = (await call("pushn/key", {})).key;
    if (!k) return false;                      /* VAPID not configured on this server */
    const sub = await subscribe(k), j = sub.toJSON();
    const r = await call("pushn/register", {kind: "web", dev: rd(DEV) || "", sub: {endpoint: j.endpoint, keys: j.keys}, name: devName()});
    wr(DEV, r.dev); wr(REG, JSON.stringify({t: Date.now(), u: sid}));
    return true;
  } catch { return false; }
  finally { regBusy = false; }
}
/* ask the browser, then register */
async function enable(){
  if (apk()) return register(true);
  if (!webOk()) return false;
  let p = Notification.permission;
  if (p === "default") try { p = await Notification.requestPermission(); } catch {}
  if (p !== "granted") return false;
  return register(true);
}

/* ---------- when to ask ---------- */
function askUser(){
  if (isAdmin() || !webOk() || Notification.permission !== "default" || rd(ASK) || !window.UI || !UI.tip) return;
  wr(ASK, String(Date.now()));                 /* once, never again */
  const el = UI.tip("Turn on notifications?", `<p>Get deposit, withdrawal and account alerts even when the app is closed.</p><div style="display:flex;gap:8px;margin-top:12px"><button class="btn btn-ghost" data-pnno style="flex:1">Not now</button><button class="btn btn-primary" data-pnyes style="flex:1">Turn on</button></div>`);
  el.querySelector("[data-pnno]").onclick = () => U.closeLayer();
  el.querySelector("[data-pnyes]").onclick = () => { U.closeLayer(); enable().then(ok => { if (ok) U.toast("Notifications on", "ok"); }); };
}
function boot(){
  if (!logged()) return;
  if (apk()){ register(false); return; }
  if (!webOk()) return;
  if (Notification.permission === "granted") register(false);
  else if (Notification.permission === "default"){
    if (isAdmin()){ if (/^#\/admin/.test(location.hash) && !rd(ASK + "_a")){ wr(ASK + "_a", "1"); enable(); } }
    else setTimeout(askUser, 25000);
  }
}
addEventListener("load", () => setTimeout(boot, 2500));
addEventListener("hashchange", () => { if (isAdmin() && /^#\/admin/.test(location.hash) && webOk() && Notification.permission === "default" && !rd(ASK + "_a")) boot(); });

/* ---------- logout: user devices are unregistered, admin devices stay (live=0) so admin alerts keep coming ---------- */
const lo0 = C.logout;
C.logout = async function(){
  const dev = rd(DEV);
  if (dev){
    const adm = isAdmin();
    try { await Promise.race([call("pushn/logout", {dev}), new Promise(r => setTimeout(r, 3000))]); } catch {}
    if (!adm){
      wr(DEV, null); wr(REG, null);
      try { if (apk() && NativeApp.clearPushDevice) NativeApp.clearPushDevice(); } catch {}
      try { if (webOk()){ const reg = await navigator.serviceWorker.ready, s = await reg.pushManager.getSubscription(); if (s) await s.unsubscribe(); } } catch {}
    }
  }
  return lo0.apply(this, arguments);
};

/* ---------- tap on a notification (service worker -> page) and cold open at a deep link ---------- */
if ("serviceWorker" in navigator) navigator.serviceWorker.addEventListener("message", e => {
  const d = e.data || {}; if (d.type === "nt-go" && d.link && window.NLINK) NLINK.go(d.link);
});
addEventListener("load", () => { if (/^#\/[^?]*\?.*\bsec=/.test(location.hash) && window.NLINK) setTimeout(() => NLINK.go(location.hash), 1500); });

/* ---------- admin: "Phone alerts" card in #/admin/notifs ---------- */
/* v7.9: admin code is loaded only for admins (js/admload.js); this part runs when it arrives */
onAdmin(X => {
  if (!X.V.notifs) return;
  const {V, I, card, secH, pill, esc, ago, tstr} = X;
  const n0 = V.notifs;
  V.notifs = function(){
    const sc = n0.apply(this, arguments), m0 = sc.mount;
    sc.mount = function(r){
      const out = m0 && m0.apply(this, arguments);
      try {
        const host = document.createElement("div"); host.className = "pn-wrap";
        const at = r.querySelector(".a2-card"); if (at) at.insertAdjacentElement("beforebegin", host); else (r.querySelector(".a2-body") || r).prepend(host);
        draw(host);
      } catch (e){ console.error(e); }
      return out;
    };
    return sc;
  };
  const state = () => apk() ? (rd(DEV) ? "on" : "off") : !webOk() ? "na" : Notification.permission === "granted" ? (rd(DEV) ? "on" : "off") : Notification.permission === "denied" ? "blocked" : "off";
  async function draw(host){
    const st = state(), mine = rd(DEV) ? "" : "";
    let list = null; try { list = (await call("pushn/devices", {})).devices; } catch {}
    const lab = {on: pill("On", "up"), off: pill("Off", "dn"), blocked: pill("Blocked in browser settings", "dn"), na: pill("Not supported here", "dn")}[st];
    const rows = (list || []).map(d => X.actRow(d.kind === "apk" ? "chip" : "bell", esc(d.name || (d.kind === "apk" ? "Android app" : "Browser")), `${esc(d.user || "")} · ${d.live ? "logged in" : "logged out"} · seen ${esc(ago(d.seen))}`, `<button class="a2-b sm dng" data-pnrm="${esc(d.h)}">Remove</button>`)).join("");
    host.innerHTML = card(secH(I("bell", 18), "Phone alerts", "", lab),
      `<p class="a2-hint">Deposit and withdrawal alerts reach every device listed here, even when the app is closed or you are logged out.</p>
       <div class="a2-btns">${st === "on" ? "" : `<button class="a2-b pri" data-pnon ${st === "na" || st === "blocked" ? "disabled" : ""}>Turn on for this device</button>`}<button class="a2-b" data-pntest>Send test</button></div>
       ${rows ? `<div style="margin-top:8px">${rows}</div>` : (list ? `<p class="a2-hint">No admin devices registered yet.</p>` : "")}`, "pn-c");
    const on = host.querySelector("[data-pnon]"), tb = host.querySelector("[data-pntest]");
    if (on) on.onclick = async () => { on.disabled = true; const ok = await enable(); U.toast(ok ? "Phone alerts on" : "Could not turn on (allow notifications in the browser)", ok ? "ok" : "bad"); draw(host); };
    if (tb) tb.onclick = async () => { try { await call("pushn/test", {}); U.toast("Test sent", "ok"); } catch (e){ U.toast(e.message, "bad"); } };
    host.querySelectorAll("[data-pnrm]").forEach(b => b.onclick = async () => { try { await call("pushn/remove", {h: b.dataset.pnrm}); U.toast("Device removed", "ok"); } catch (e){ U.toast(e.message, "bad"); } draw(host); });
  }
});
window.NTPUSH = {enable, register, state: () => ({dev: !!rd(DEV), apk: apk(), web: webOk(), perm: window.Notification ? Notification.permission : "n/a"})};

/* ---------- v8.2 price alerts on the server (backend/eng_alert.js): fire even when the app is closed ---------- */
const PA = {sig: "", t: 0, busy: false};
window.PA_SRV = {on: () => logged()};
async function paSync(force){
  if (!logged() || PA.busy || !window.U || !U.store || !U.store.s) return;
  /* active alerts + the ones this device already fired in the last 10 minutes (the server marks them done without sending them again) */
  const S = U.store.s, list = (S.alerts || []).filter(a => !a.done || (a.hit && Date.now() - a.hit < 600e3)).map(a => ({id: a.id, sym: a.sym, price: a.price, last: a.last, done: !!a.done}));
  const sig = JSON.stringify(list.map(a => [a.id, a.sym, a.price, a.done]));
  if (!force && sig === PA.sig && Date.now() - PA.t < 120e3) return;
  PA.busy = true;
  try {
    const mode = window.ACCT && ACCT.isReal && ACCT.isReal() ? "real" : "demo";
    const j = await call("alerts/sync", {mode, list}); PA.sig = sig; PA.t = Date.now();
    let ch = false; for (const f of (j && j.fired) || []){ const a = (S.alerts || []).find(x => x.id === f.id && !x.done); if (a){ a.done = true; a.hit = f.hit || Date.now(); ch = true; } }
    if (ch){ U.store.save(); try { U.bus && U.bus.emit("alerts"); } catch {} }
  } catch {} finally { PA.busy = false; }
}
setInterval(() => { if (!document.hidden) paSync(false); }, 5000);
addEventListener("load", () => setTimeout(() => paSync(true), 3000));
/* v8.9 an alert created, deleted or fired in the app goes to the server at once (not on the next 5 s tick), so the server never sends the same alert a second time */
try { U.bus.on("alerts", () => setTimeout(() => paSync(true), 300)); } catch {}
document.addEventListener("visibilitychange", () => { if (!document.hidden) paSync(true); });
})();
