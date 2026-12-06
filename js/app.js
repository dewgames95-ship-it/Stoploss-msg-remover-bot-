/* ===== App shell: router, nav, theme, global events ===== */
(function(){
const C = window.CONFIG, {$, ic, t, store, bus, toast, signed} = U;
const S = store.s;
let current = null, curName = "", lastHash = location.hash, guardBusy = false;
const DESC = {home:"Live crypto, forex and gold prices, binary options and futures.", markets:"Live prices for 100+ crypto pairs, forex and metals.", trade:"Trade Up or Down on live charts with 30s–5m expiries.", futures:"USDT-margined futures up to 125x with TP/SL.", assets:"Your balances, PnL and transactions.", referral:"Invite friends and earn commission.", profile:"Your trading stats and account.", deposit:"Add USDT to your trading account instantly.", withdraw:"Move funds to your Vault and earn interest.", vip:"Momentum signals for every tradable pair.", community:"Chat with other traders.", about:"About NovaTrade.", support:"Contact NovaTrade support by phone, email or ticket.", settings:"Theme, language, sounds and defaults.", rewards:"Daily check-in, tasks and badges.", academy:"Learn trading, indicators and risk management.", alerts:"Price alerts for any market.", options:"Buy BTC, ETH and altcoin call & put options, cash-settled in USDT."};
const NAV = [["home","Home","nhome"],["markets","Markets","nmkt"],["trade","Up / Down","nupdown"],["futures","Futures","nfut"],["assets","Assets","nasset"]];

const mq = matchMedia("(prefers-color-scheme: dark)");
function setTheme(th){
  S.settings.theme = th; const r = th === "system" ? (mq.matches ? "dark" : "light") : th;
  document.documentElement.dataset.theme = r; document.documentElement.dataset.cm = S.settings.colorMode === "ru" ? "ru" : "gu";
  document.querySelector('meta[name="theme-color"]').content = r === "dark" ? "#181A20" : "#F5F7FB"; store.save(); bus.emit("theme");
}
mq.addEventListener?.("change", () => { if (S.settings.theme === "system") setTheme("system"); });
function renderNav(active){
  $("#bnav").innerHTML = deskBrand() + `<div class="bnav-in">${NAV.map(([k,n,i]) => `<a href="#/${k}" class="${active===k?"on":""}" ${active===k?'aria-current="page"':""}><span class="ni">${i === "nupdown" ? '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 20V5"/><path d="M4 9l4-4 4 4"/><path d="M16 4v15"/><path d="M12 15l4 4 4-4"/></svg>' : ic(i,24,1.6)}</span><span>${t(n)}</span></a>`).join("")}</div>${deskMore(active)}`;
}
/* desktop (>=1100px) top bar: logo + more products. Hidden on phones by css/desk2.css, the bottom bar there is unchanged. */
const MORE = [["spot","Spot"],["options","Options"],["cfd","CFD Trade"],["predict","Prediction"],["copy","AI Copy Trading"]];
const deskBrand = () => `<a class="tb-brand" href="#/home" aria-label="${C.APP_NAME}"><img src="favicon.svg" alt="" width="28" height="28"><b>${C.APP_NAME}</b></a>`;
function deskMore(active){
  const on = MORE.some(([k]) => k === active);
  return `<div class="tb-more"><button type="button" class="tb-mb ${on ? "on" : ""}" aria-haspopup="true">${t("More")}<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button>`
    + `<div class="tb-menu">${MORE.map(([k,n]) => `<a href="#/${k}" class="${active===k?"on":""}" ${active===k?'aria-current="page"':""}>${t(n)}</a>`).join("")}</div></div>`;
}
/* v7.9 opaque ids in the address bar: user / trader / event ids are shown as a SHA-256 token (#/copy/~Xy3...), never the raw id.
   Raw links keep working (they are swapped for the token after the page opens); the token -> id map is kept on this device. */
const IDM = (() => { let m = {}; try { m = JSON.parse(localStorage.getItem("nt_idmap") || "{}") || {}; } catch {} return m; })();
const ID_AT = {copy: 1, admin: 2, apitrade: 2, predict: 2};                 /* page -> position of the id segment */
const ID_SUB = {admin: /^user$/, apitrade: /^ch$/, predict: /^(m|book)$/};
const idPos = parts => { const n = ID_AT[parts[0]]; if (!n || parts.length <= n) return -1; if (n === 2 && !ID_SUB[parts[0]].test(parts[1] || "")) return -1; return n; };
async function maskUrl(parts, query){
  try {
    const i = idPos(parts); if (i < 0 || !crypto.subtle) return;
    const v = parts[i]; if (!v || v[0] === "~") return;
    const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("nt|" + v)));
    const tok = "~" + btoa(String.fromCharCode(...d.slice(0, 12))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    IDM[tok] = v; const ks = Object.keys(IDM); if (ks.length > 400) ks.slice(0, ks.length - 400).forEach(k => delete IDM[k]);
    try { localStorage.setItem("nt_idmap", JSON.stringify(IDM)); } catch {}
    const cur = location.hash.replace(/^#\/?/, "").split("?")[0].split("/").filter(Boolean);
    if (cur[i] !== v) return;                                                 /* the user already moved on */
    cur[i] = tok; history.replaceState(history.state, "", "#/" + cur.join("/") + (query ? "?" + query : "")); lastHash = location.hash;
  } catch {}
}
function route(){
  const raw = location.hash.replace(/^#\/?/, "") || "home";
  const [path, query] = raw.split("?");
  const parts = path.split("/").filter(Boolean).map(p => { if (p[0] !== "~") return p; return IDM[p] || IDM[decodeURIComponent(p)] || p; });
  setTimeout(() => maskUrl(parts.slice(), query), 0);
  let name = parts[0] || "home";
  if (query && /ref=/.test(query) && !sessionStorage.getItem("refShown")){ sessionStorage.setItem("refShown", 1); setTimeout(() => toast("Invite code applied — welcome bonus unlocked!", "ok"), 600); }
  const factory = Pages[name] || Pages.notfound;
  if (!Pages[name]) name = "notfound";
  try { current?.unmount?.(); } catch(e){ console.error(e); }
  U.closeLayer();
  const page = factory(parts.slice(1));
  const view = $("#view");
  view.innerHTML = `<div class="view">${page.html}</div>`;
  current = page; curName = name;
  document.title = (page.title || "Page") + " · " + C.APP_NAME;
  document.querySelector('meta[name="description"]').content = DESC[name] || "Up / Down, futures and spot trading on live markets.";
  document.body.classList.remove("no-nav");
  renderNav(name === "chart" ? "futures" : name);
  view.querySelectorAll("[data-back]").forEach(b => b.onclick = () => history.length > 1 ? history.back() : (location.hash = "#/home"));
  try { page.mount?.call(page, view); } catch(e){ console.error(e); toast("Something went wrong loading this page", "bad"); }
  window.scrollTo(0, 0);
  lastHash = location.hash;
}
bus.on("settled", rec => {
  if (curName === "trade") return;
  const w = rec.result === "win";
  toast(`${M.label(M.get(rec.sym))}: ${w ? "Won" : rec.result === "loss" ? "Lost" : "Refunded"} ${signed(rec.profit)} USDT`, w ? "ok" : rec.result === "loss" ? "bad" : "info", 3500);
  U.fx(w ? "win" : rec.result === "loss" ? "loss" : "notify");
});
bus.on("futClosed", ({pos, profit, reason}) => { if (curName === "futures") return; toast(`${M.label(M.get(pos.sym))} ${reason === "liquidated" ? "liquidated" : "closed"}: ${signed(profit)} USDT`, profit >= 0 ? "ok" : "bad", 3500); });
bus.on("lang", () => route());
function offline(){ $("#offline").classList.toggle("hide", navigator.onLine); }
addEventListener("online", offline); addEventListener("offline", offline);
/* v6.9 navigation guard: a page (Money Game, Prediction) may set window.NAV_GUARD = (toHash, fromHash) => bool | Promise<bool>.
   A hash change (top tab strip, bottom nav, back button) is then held: the address goes back to the current page at once,
   the guard asks ("Do you want to close this?"), and only a true answer completes the navigation. */
addEventListener("hashchange", () => {
  const g = window.NAV_GUARD, to = location.hash, from = lastHash;
  if (typeof g !== "function" || guardBusy || to === from) return route();
  guardBusy = true;
  try { history.replaceState(history.state, "", from || (location.pathname + location.search)); } catch {}
  Promise.resolve().then(() => g(to, from)).catch(() => false).then(ok => {
    guardBusy = false;
    if (ok) { window.NAV_GUARD = null; try { history.replaceState(history.state, "", to); } catch {} route(); }
  });
});
/* App.guardNav("Money Game") → installs the standard Yes / No popup as the guard; returns off() (call it in unmount). */
function guardNav(label){
  const fn = () => new Promise(res => {
    U.modal(`<div class="title" style="margin-bottom:8px">Close ${U.esc(label || "this page")}?</div><p class="sub" style="margin-bottom:20px">Do you want to close this?</p>
      <div class="row"><button class="btn btn-ghost grow" data-no>No</button><button class="btn btn-primary grow" data-yes>Yes</button></div>`, el => {
      let done = false; const fin = v => { if (done) return; done = true; clearInterval(iv); U.closeLayer(); res(v); };
      el.querySelector("[data-no]").onclick = () => fin(false); el.querySelector("[data-yes]").onclick = () => fin(true);
      const iv = setInterval(() => { if (!el.querySelector("[data-yes]")) { done = true; clearInterval(iv); res(false); } }, 250);   // dismissed by the scrim / Escape
    });
  });
  window.NAV_GUARD = fn;
  return () => { if (window.NAV_GUARD === fn) window.NAV_GUARD = null; };
}
setTheme(S.settings.theme);
offline();
M.start();
/* One-time migration: close bots left in an old save and return their funds to the wallet they came from. */
(function(){
  try {
    const old = (S.bots && typeof S.bots === "object") ? S.bots : {};
    const W = {grid:"spot", dca:"spot", usdcgrid:"spot"};
    Object.entries(old).forEach(([id, b]) => {
      if (!b || !b.running) return;
      const w = (b.w && b.w in S.wallets) ? b.w : (b.def && b.def.wallet in S.wallets ? b.def.wallet : (W[id] || "futures"));
      const invest = +b.invest || 0, last = Array.isArray(b.series) && b.series.length ? +b.series[b.series.length - 1] : +b.pnl;
      const back = Math.max(0, Math.round((invest + (isFinite(last) ? last : 0)) * 100) / 100);
      if (back > 0){ store.addWallet(w, back, "bot"); (S.tx ||= []).unshift({id:U.uid(), kind:"deposit", amount:back, method:"Strategy closed – funds returned", t:Date.now()}); }
    });
    const sb = S.spot && Array.isArray(S.spot.bots) ? S.spot.bots : [];
    sb.forEach(b => {
      if (!b || !b.running) return;
      const inv = +b.invest || 0, pr = inv * (+b.roiM || 0) / 100 * ((Date.now() - (b.since || Date.now())) / (30 * 864e5));
      const back = Math.max(0, Math.round((inv + (isFinite(pr) ? pr : 0)) * 100) / 100);
      if (back > 0){ store.addWallet("spot", back, "bot"); (S.tx ||= []).unshift({id:U.uid(), kind:"deposit", amount:back, method:"Strategy closed – funds returned", t:Date.now()}); }
    });
    if (S.spot) delete S.spot.bots;
    const had = sb.length || Object.keys(old).length || "bots" in S || "auto" in S || "binBots" in S;
    delete S.bots; delete S.auto; delete S.binBots; if (had) store.saveNow();
  } catch {}
})();
route();
window.App = {route, setTheme, guardNav};
})();

/* v7.1: one trade tab strip everywhere (USDⓈ-M / Spot / Binary / CFD Trade / Prediction / Money Game / Copy ✓ / Options / API Trade).
   Pages keep their own strip markup; this rebuilds it in the canonical order whenever one appears in the view. */
(function(){
  const TABS = [["futures","USDⓈ-M"],["spot","Spot"],["trade","Up / Down"],["cfd","CFD Trade"],["predict","Prediction",1],["racer","Money Game",1],["copy","AI Copy Trading",0,1],["options","Options"],["apitrade","API Trade"]];
  const MAIN = ["futures","spot","trade","cfd","predict"];
  const ICON = {futures:"layers", spot:"chart", trade:"clock", cfd:"candle", predict:"predict", racer:"car", copy:"users", options:"target", apitrade:"zap"};
  const hrefOf = (k, sym) => k === "futures" || k === "spot" || k === "trade" ? `#/${k}/${sym}` : `#/${k}`;
  const tick = '<svg class="tab-vt" viewBox="0 0 24 24" width="14" height="14" aria-label="Verified"><path fill="#2F8BFF" d="M12 1.8l2.4 1.8 3-.2.9 2.9 2.5 1.7-.9 2.9.9 2.9-2.5 1.7-.9 2.9-3-.2L12 20.2l-2.4-1.8-3 .2-.9-2.9-2.5-1.7.9-2.9-.9-2.9 2.5-1.7.9-2.9 3 .2z"/><path d="M8 12.2l2.7 2.6L16.2 9" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  function norm(t){
    if (t.dataset.nts) return;
    const links = [...t.children]; if (!links.some(a => /USDⓈ-M/.test(a.textContent))) return;
    t.dataset.nts = "1";
    const symOf = k => { const a = links.find(x => (x.getAttribute("href") || "").startsWith("#/" + k + "/")); return a ? a.getAttribute("href").split("/")[2] : "BTCUSDT"; };
    const sym = symOf("futures") || symOf("spot"), cur = (location.hash.split("/")[1] || "").split("?")[0];
    const act = cur === "chart" ? "futures" : cur;
    const st = (links[0] && links[0].getAttribute("style")) || "font-size:16px";
    /* v7.2: 5 main tabs + "More" (the rest open in a sheet); the current page always shows as a tab */
    const show = act === "trade" ? TABS.filter(x => x[0] !== "copy") : TABS; /* v7.4.1: every tab in one swipeable row (no "More") */
    t.innerHTML = show.map(([k, n, hot, vt]) => {
      const href = hrefOf(k, sym);
      const cls = "tab" + (hot ? " tab-hot" : "") + (k === act ? " on" : "");
      return k === act ? `<button class="${cls}" style="${st}" aria-current="page">${n}${vt ? tick : ""}</button>` : `<a class="${cls}" href="${href}" style="${st}">${n}${vt ? tick : ""}</a>`;
    }).join("");
    const on = t.querySelector(".on"); if (on && t.scrollWidth > t.clientWidth) t.scrollLeft = Math.max(0, on.offsetLeft - 16);
  }
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-tmore]"); if (!b) return;
    const sym = b.dataset.tmore || "BTCUSDT", cur = (location.hash.split("/")[1] || "").split("?")[0];
    U.buzz && U.buzz();
    U.sheet("All products", `<div class="tmore-g">${TABS.map(([k, n, hot, vt]) => `<a class="tmore-i${k === cur || (cur === "chart" && k === "futures") ? " on" : ""}" href="${hrefOf(k, sym)}" data-tmi><span class="tmore-ic">${U.ic(ICON[k] || "grid", 20)}</span><span class="tmore-n">${n}${vt ? tick : ""}${hot ? '<i class="tmore-hot">HOT</i>' : ""}</span></a>`).join("")}</div>`,
      el => el.querySelectorAll("[data-tmi]").forEach(a => a.addEventListener("click", () => U.closeLayer())));
  });
  const scan = () => document.querySelectorAll("#view .tabs").forEach(norm);
  new MutationObserver(scan).observe(document.getElementById("view"), {childList: true, subtree: true});
  scan();
})();

/* v7.2: offline banner text, pull-to-refresh, aria-labels for icon-only controls */
(function(){
  const off = document.getElementById("offline");
  if (off){ off.textContent = "You're offline. Prices may be delayed."; const f = () => { off.classList.toggle("hide", navigator.onLine); document.body.classList.toggle("is-offline", !navigator.onLine); }; addEventListener("online", f); addEventListener("offline", f); f(); }
  /* pull to refresh */
  const view = document.getElementById("view"); if (!view) return;
  let y0 = 0, x0 = 0, dy = 0, on = false, ind = null, scs = [];
  /* v7.9: chart pages refresh too (a pull that starts on the chart itself is ignored: the chart uses the drag) */
  const skip = () => /^#\/racer/.test(location.hash) || document.querySelector("#scrim.show") || document.body.classList.contains("no-pull") || !!document.querySelector(".nwc,.gs-ov");
  const mk = () => { if (!ind){ ind = document.createElement("div"); ind.className = "ptr"; ind.style.pointerEvents = "none"; ind.innerHTML = '<i></i>'; document.body.appendChild(ind); } return ind; };
  const PULL = 100;
  view.addEventListener("touchstart", e => {
    on = false; dy = 0; scs = [];
    if (e.touches.length !== 1 || window.scrollY > 0 || document.scrollingElement.scrollTop > 0 || skip()) return;
    if (e.target.closest("input,textarea,select,canvas,.no-drag,.tabs,[data-nopull],.tv-lightweight-charts")) return;
    /* every scrollable box under the finger must be at its top; remember them to spot a real scroll during the gesture */
    for (let n = e.target; n && n !== document.body; n = n.parentElement){ if (n.scrollTop > 0) return; if (n.scrollHeight > n.clientHeight + 2) scs.push(n); }
    y0 = e.touches[0].clientY; x0 = e.touches[0].clientX; on = true;
  }, {passive: true});
  view.addEventListener("touchmove", e => {
    if (!on) return; const t = e.touches[0]; dy = t.clientY - y0; const dx = t.clientX - x0;
    if (window.scrollY > 0 || scs.some(n => n.scrollTop > 0) || Math.abs(dx) > Math.max(24, dy * .6)){ on = false; dy = 0; if (ind){ ind.style.opacity = 0; ind.classList.remove("ready"); } return; }   /* it is a scroll or a side swipe */
    if (dy <= 12){ if (ind) ind.style.opacity = 0; return; }
    const el = mk(), d = Math.min(dy, 150) * .5;
    el.style.opacity = Math.min(1, dy / PULL); el.style.transform = `translate(-50%,${d}px) rotate(${dy * 3}deg)`; el.classList.toggle("ready", dy > PULL);
  }, {passive: true});
  const end = () => {
    if (!on) return; on = false;
    const go = dy > PULL && !skip(); dy = 0;
    if (ind){ if (go){ ind.classList.add("spin"); ind.style.transform = "translate(-50%,44px)"; } else ind.style.opacity = 0; }
    if (go){ U.buzz && U.buzz(); setTimeout(() => { const h = view.offsetHeight, sy = window.scrollY; view.style.minHeight = h + "px"; /* v7.4: keep height so nothing jumps while the page re-renders */ try { window.Cloud && Cloud.on && Cloud.sync && Cloud.sync(); } catch {} try { App.route(); } catch {} requestAnimationFrame(() => { window.scrollTo(0, sy); setTimeout(() => { view.style.minHeight = ""; }, 400); }); if (ind){ ind.classList.remove("spin", "ready"); ind.style.opacity = 0; ind.style.transform = "translate(-50%,0)"; } }, 450); }
    else if (ind) ind.classList.remove("ready");
  };
  view.addEventListener("touchend", end, {passive: true}); view.addEventListener("touchcancel", end, {passive: true});
  /* aria-labels */
  const NAMES = {back:"Back", close:"Close", share:"Share", more:"More", menu:"Menu", search:"Search", star:"Favorite", fav:"Favorite", info:"Information", help:"Help", bell:"Notifications", settings:"Settings", copy:"Copy", delete:"Delete", del:"Delete", edit:"Edit", refresh:"Refresh", eye:"Show or hide balance", add:"Add", plus:"Add", minus:"Remove", filter:"Filter", sort:"Sort", scan:"Scan", chat:"Support chat", cancel:"Cancel", tip:"Help"};
  const label = el => {
    if (el.hasAttribute("aria-label") || el.hasAttribute("aria-labelledby") || el.closest("[aria-hidden=true]")) return;
    if ((el.textContent || "").trim()) return;
    if (!el.querySelector("svg,img,i,span") && !el.className) return;
    let n = el.getAttribute("title");
    if (!n){
      const keys = [...[...el.attributes].map(a => a.name.replace(/^data-/, "")), ...String(el.className && el.className.baseVal === undefined ? el.className : "").split(/\s+/)];
      for (const k of keys){ const m = k.toLowerCase().split(/[-_]/).find(w => NAMES[w]); if (m){ n = NAMES[m]; break; } }
    }
    if (n) el.setAttribute("aria-label", n);
  };
  const sweep = root => { if (root.nodeType !== 1) return; if (root.matches("button,a")) label(root); root.querySelectorAll("button,a").forEach(label); };
  let q = 0, pend = new Set();
  new MutationObserver(ms => {
    ms.forEach(m => m.addedNodes.forEach(n => pend.add(n)));
    if (q) return; q = setTimeout(() => { q = 0; const p = [...pend]; pend.clear(); p.forEach(sweep); }, 120);
  }).observe(document.body, {childList: true, subtree: true});
  sweep(document.body);
})();

/* v7.9 launch splash (index.html #splash): stays while the app loads, at least ~0.5 s like other apps, then fades out. */
(function(){
  const sp = document.getElementById("splash"); if (!sp) return;
  if (navigator.webdriver){ sp.remove(); return; }
  const t0 = (performance && performance.timing && performance.timing.navigationStart) || Date.now();
  let done = false;
  const hide = () => { if (done) return; done = true; setTimeout(() => { sp.classList.add("out"); setTimeout(() => sp.remove(), 450); }, Math.max(0, 700 - (Date.now() - t0))); };
  const ready = () => { const v = document.getElementById("view"); if (v && v.children.length) hide(); else setTimeout(ready, 60); };
  if (document.readyState === "complete") ready(); else addEventListener("load", ready);
  setTimeout(hide, 2500);
})();

/* v7.9: service worker registration (was inline in index.html) */
if ("serviceWorker" in navigator && location.protocol === "https:") addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
