/* v6.8 Account mode (Demo / Real) + backend adapter.
   ── Demo: virtual balance (10,000 USDT), store key novatrade_v1.
   ── Real: separate store (novatrade_real_v1, starts at 0). Today it is still kept on this device;
      when the server is ready set CONFIG.API_URL and every API.call() in real mode goes to the backend.
   Feature modules (Money Racer, Prediction, ...) must:
      ‑ keep their own data under ACCT.key("nt_xxx")  (demo and real never mix)
      ‑ move money only through API.call(...) handlers they register with API.register(name, fn)
        (local implementation now; the same names become POST /api/<name> on the server later). */
(function(){
const {store, esc, ic, toast} = U;
const MODE = store.mode || "demo";

const ACCT = {
  mode: () => MODE,
  isReal: () => MODE === "real",
  isDemo: () => MODE !== "real",
  label: m => (m || MODE) === "real" ? "Real" : "Demo",
  /* per-mode localStorage key for feature data */
  key: name => MODE === "real" ? name + "_real" : name,
  async setMode(m, ask = true){
    m = m === "real" ? "real" : "demo";
    if (m === MODE) return;
    if (ask && !(await U.confirmBox(m === "real" ? "Switch to Real account?" : "Switch to Demo account?",
      m === "real" ? "Real account has its own balance, positions and history (starts at 0 USDT, fund it with Deposit). Your demo account stays as it is."
                   : "Demo account uses virtual funds (10,000 USDT) to practice. Your real account stays as it is.", "Switch"))) return;
    try {
      store.saveNow();
      const target = m === "real" ? "novatrade_real_v1" : "novatrade_v1";
      if (!localStorage.getItem(target)){            // first switch: carry settings, profile and favourites over
        const s = store.s;
        localStorage.setItem(target, JSON.stringify({settings: s.settings, profile: s.profile, favs: s.favs, tours: s.tours, created: s.created}));
      }
      localStorage.setItem("nt_mode", m);
    } catch {}
    U.buzz && U.buzz(20);
    location.reload();
  },
  /* v7.9: Demo refill (replaces the crypto deposit flow in Demo). Adds to the Demo Spot wallet. */
  REFILL: [10, 50, 100, 1000, 5000], REFILL_MAX: 100000,
  /* v8.3.1: pick a chip or type an amount, then Confirm (no deposit flow in Demo) */
  refillHtml(){ return `<div class="ac-refill"><div class="ac-rh">Refill demo balance</div>
    <div class="ac-ri"><input type="number" inputmode="decimal" min="1" max="${ACCT.REFILL_MAX}" step="any" placeholder="Enter amount" data-ramt aria-label="Refill amount"><span>USDT</span></div>
    <div class="ac-rc">${ACCT.REFILL.map(v => `<button type="button" data-refill="${v}">${v.toLocaleString("en-IN")}</button>`).join("")}</div>
    <div class="ac-re" data-rerr></div>
    <button type="button" class="btn btn-primary btn-block ac-rok" data-rok disabled>Confirm</button></div>`; },
  refillBind(el){
    const inp = el.querySelector("[data-ramt]"), ok = el.querySelector("[data-rok]"), er = el.querySelector("[data-rerr]"); if (!inp || !ok) return;
    const val = () => Math.round((parseFloat(inp.value) || 0) * 100) / 100;
    const sync = () => { const v = val(); er.textContent = v > ACCT.REFILL_MAX ? `Maximum ${ACCT.REFILL_MAX.toLocaleString("en-IN")} USDT per refill` : "";
      ok.disabled = !(v >= 1 && v <= ACCT.REFILL_MAX); ok.textContent = v >= 1 && v <= ACCT.REFILL_MAX ? `Confirm · add ${v.toLocaleString("en-IN")} USDT` : "Confirm";
      el.querySelectorAll("[data-refill]").forEach(b => b.classList.toggle("on", +b.dataset.refill === v)); };
    el.querySelectorAll("[data-refill]").forEach(b => b.onclick = () => { inp.value = b.dataset.refill; sync(); });
    inp.oninput = sync; sync();
    ok.onclick = () => {
      if (ACCT.isReal()) return;
      const amt = val(); if (!(amt >= 1 && amt <= ACCT.REFILL_MAX)) return sync();
      store.addWallet("spot", amt, "Demo refill");
      try { (store.s.tx ||= []).unshift({id: U.uid(), kind: "deposit", amount: amt, coin: "USDT", method: "Demo refill", t: Date.now()}); store.save(); } catch {}
      U.buzz && U.buzz(12); toast(`Added ${amt.toLocaleString("en-IN")} USDT to Demo Spot`, "ok"); inp.value = ""; sync(); U.closeLayer && U.closeLayer();
    };
  },
  refillSheet(){ U.sheet("Refill demo balance", `<p class="ac-rp">Demo money only. Choose how much to add to your Demo Spot wallet.</p>${ACCT.refillHtml().replace('<div class="ac-rh">Refill demo balance</div>', "")}`, el => ACCT.refillBind(el)); },
  sheet(){
    const row = (m, t, d) => `<button class="ac-opt ${m === MODE ? "on" : ""}" data-m="${m}"><span class="ac-ico ${m}">${ic(m === "real" ? "wallet" : "target", 20)}</span><span class="ac-tx"><b>${t}</b><small>${d}</small></span><span class="ac-rd"></span></button>`;
    U.sheet("Account", `<div class="ac-list">${row("demo", "Demo account", "Virtual 10,000 USDT. Practice with live prices, no risk.")}${row("real", "Real account", "Your own balance. Deposits and withdrawals, synced with the server when it is connected.")}</div>${MODE === "real" ? "" : ACCT.refillHtml()}`, el => {
      ACCT.refillBind(el);
      el.querySelectorAll("[data-m]").forEach(b => b.onclick = () => { U.closeLayer(); ACCT.setMode(b.dataset.m); });
    });
  }
};

/* ---- Backend adapter ----
   API.call("racer.bet", {...})  → local handler now; POST {API_URL}/api/racer.bet with the session token later. */
const LOCAL = {};
const API = {
  get base(){ return (window.CONFIG && CONFIG.API_URL) || ""; },
  remote(){ return ACCT.isReal() && !!this.base && !!(window.CONFIG && CONFIG.API_ENGINES); },   /* v7.7: engines move to the server later; until then wallet calls stay local */
  register(name, fn){ LOCAL[name] = fn; },
  has: name => !!LOCAL[name],
  async call(name, data = {}){
    if (this.remote()){
      let tok = ""; try { tok = (JSON.parse(localStorage.getItem("nt_session") || "{}").token) || ""; } catch {} if (!/^[0-9a-f]{64}$/.test(tok)) tok = "";   /* v8.6 the cookie carries the login */
      const r = await fetch(this.base.replace(/\/$/, "") + "/api/" + name, {method: "POST", headers: {"Content-Type": "application/json", ...(tok ? {Authorization: "Bearer " + tok} : {})}, body: JSON.stringify(data)});
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j.error) throw new Error(j.error || "Server error " + r.status);
      return j;
    }
    if (!LOCAL[name]) throw new Error("No handler for " + name);
    return LOCAL[name](data);
  }
};
/* wallet primitives every feature uses (same names on the server later) */
API.register("wallet.balance", ({wallet}) => ({balance: store.wb(wallet)}));
API.register("wallet.debit", ({wallet, amount, reason}) => {
  amount = +amount; if (!(amount > 0)) throw new Error("Enter a valid amount.");
  if (store.wb(wallet) + 1e-9 < amount) throw new Error("Insufficient balance");
  store.addWallet(wallet, -amount, reason || "debit"); return {balance: store.wb(wallet)};
});
API.register("wallet.credit", ({wallet, amount, reason}) => {
  amount = +amount; if (!(amount >= 0)) throw new Error("Invalid amount");
  if (amount) store.addWallet(wallet, amount, reason || "credit"); return {balance: store.wb(wallet)};
});
API.register("wallet.transfer", ({from, to, amount}) => { const e = store.transfer(from, to, amount); if (e) throw new Error(e); return {ok: true}; });

/* Feature notifications (Money Game / Prediction): in-app list (own tab) + Android system notification when the app is in background.
   U.pushNotif("game"|"predict", title, body, tone[, link])  tone: "ok" (win) | "bad" (loss) | "info"
   v7.6.5 link: "#/page?sec=<section>" the notification opens (js/nlink.js). Android: NativeApp.showNotificationLink(title, body, cat, link)
   when the app shell has it (deep link), else showNotification(title, body, cat). opt.bgOnly: system notification only while the app is in the background. */
/* v8.9.2 owner: while the app is open, only price alerts pop a system notification; everything else (trades, games, copy updates)
   goes to the in-app list only. In the background every notification still reaches the phone. */
const PRICE_AL = (title, link, cat) => cat === "alert" || /^#\/alerts/.test(String(link || "")) || /^price alert/i.test(String(title || ""));
U.fgSysOk = (title, link, cat) => (document.hidden || window.__appBg) || PRICE_AL(title, link, cat);
U.pushNotif = (cat, title, body, tone = "info", link = "", opt = {}) => {
  const S = store.s, n = {id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), t: Date.now(), title, body, kind: tone, cat}; if (link) n.link = String(link);
  S.notifs.unshift(n); S.notifs = S.notifs.slice(0, 80); S.unread = (S.unread || 0) + 1; store.save(); U.bus.emit("notifs");
  const fg = !document.hidden && !window.__appBg;
  /* v8.5 system notification in the app language (the in-app list is translated on screen by js/i18n.js) */
  if (window.I18N && !document.body.classList.contains("adm-mode")){ title = I18N.t(title); body = body ? I18N.t(body) : body; }   /* opt.bgOnly: no system notification while the app is open (the in-app popup is enough) */
  if (!fg || PRICE_AL(title, link, cat)) try { if (window.NativeApp){ if (link && NativeApp.showNotificationLink) NativeApp.showNotificationLink(String(title), String(body || ""), cat, String(link)); else if (NativeApp.showNotification) NativeApp.showNotification(String(title), String(body || ""), cat); } } catch {}
  return n;
};
/* v8.9 system notification only (no in-app list row): Android app shell, or the browser (service worker) when the app is in the background.
   Used by store.notify for trading alerts in Demo (Real alerts come from the server push). */
U.sysNotif = (title, body, cat = "trade", link = "") => {
  const fg = !document.hidden && !window.__appBg;
  if (window.I18N && !document.body.classList.contains("adm-mode")){ title = I18N.t(title); body = body ? I18N.t(body) : body; }
  try {
    if (window.NativeApp){ if (fg && !PRICE_AL(title, link, cat)) return; if (link && NativeApp.showNotificationLink) NativeApp.showNotificationLink(String(title), String(body || ""), cat, String(link)); else if (NativeApp.showNotification) NativeApp.showNotification(String(title), String(body || ""), cat); return; }
    if ((!fg || PRICE_AL(title, link, cat)) && window.Notification && Notification.permission === "granted" && navigator.serviceWorker) navigator.serviceWorker.ready.then(r => r.showNotification(String(title), {body: String(body || ""), icon: "favicon.svg", badge: "favicon.svg", data: {link: link || ""}})).catch(() => {});
  } catch {}
};
window.ACCT = ACCT; window.API = API;

/* ---- UI: mode pill on Home + Assets, body class, real-mode cleanup ---- */
document.body.classList.toggle("mode-real", MODE === "real");
document.body.classList.toggle("mode-demo", MODE !== "real");
const pill = () => `<button type="button" class="ac-pill ${MODE}" data-acct aria-label="Account: ${ACCT.label()}. Tap to switch">${ACCT.label()}${ic("chevd", 12, 2.4)}</button>`;
function inject(){
  const v = document.getElementById("view"); if (!v || v.querySelector("[data-acct]")) return;
  const at = v.querySelector(".hm-al, [data-acct-slot]");
  if (!at) return;
  at.insertAdjacentHTML("afterend", pill());
  v.querySelector("[data-acct]").onclick = e => { e.stopPropagation(); ACCT.sheet(); };
}
const run = () => setTimeout(inject, 0);
addEventListener("hashchange", run);
if (document.readyState === "loading") addEventListener("DOMContentLoaded", run); else run();
const view = document.getElementById("view"); if (view) new MutationObserver(inject).observe(view, {childList: true});   // pages render by replacing #view children

/* v7.9: Demo account: every Deposit entry opens the "Refill demo balance" sheet (no crypto deposit flow). Guests get "Sign up" instead (js/auth.js). */
const isGuestNow = () => { try { return !!(window.Auth && Auth.isGuest && Auth.isGuest()); } catch { return false; } };
document.addEventListener("click", e => {
  if (ACCT.isReal() || isGuestNow()) return;
  const t = e.target.closest("a[href^='#/deposit']"); if (!t) return;
  e.preventDefault(); e.stopImmediatePropagation();
  ACCT.refillSheet();
}, true);
function wireRefillRoute(){
  const dep = window.Pages && Pages.deposit; if (!dep || dep.__refill) return;
  const g = function(...a){
    if (ACCT.isReal()) return dep.apply(this, a);
    if (isGuestNow()) return {html: "", title: "Sign up", mount(){ try { sessionStorage.setItem("nt_ret", "#/home"); } catch {} location.hash = "#/register"; }};
    const html = `<div class="px-page"><header class="px-hd"><button class="icon-btn" data-back aria-label="Back">${ic("back", 20)}</button><h1>Refill demo balance</h1><span style="width:40px"></span></header><p class="ac-rp" style="padding:8px 0">Demo money only. Choose how much to add to your Demo Spot wallet.</p>${ACCT.refillHtml().replace('<div class="ac-rh">Refill demo balance</div>', "")}</div>`;
    return {html, title: "Refill demo balance", mount(r){ ACCT.refillBind(r); }};
  };
  Object.keys(dep).forEach(k => g[k] = dep[k]); g.__refill = true; Pages.deposit = g;
}
wireRefillRoute(); addEventListener("load", wireRefillRoute); addEventListener("DOMContentLoaded", wireRefillRoute);
})();
