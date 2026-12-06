/* ===== v7.6.5 Banner carousels managed by the admin (Admin > Banners, js/admin4.js) =====
   Every section with a banner carousel is listed in SECS. Until the admin saves a section, NOTHING changes: the page shows its own
   built-in slides. Once saved (localStorage nt_banners = {sec:{<id>:[items]}}), the section's carousel is rebuilt in the admin's order:
     built-in item {id, b:<index>}   -> the page's own original slide (moved, so its taps keep working)
     custom item   {id, t, s, img, link, bg:[c1,c2]} -> image card (object-fit: cover inside the rounded card)
   Earn and Prediction have no carousel by default: one appears there only after the admin adds banners. */
(function(){
if (!window.U) return;
const {esc} = U;
const KEY = "nt_banners";
const SECS = [
  {id:"home", n:"Home", r:"home", tr:".hm-bs", sl:".hm-sl", cnt:".hm-cnt", rec:"20:7", px:"1200 × 420", ar:2.86},
  {id:"copy", n:"AI Copy Trading", r:"copy", tr:".ax-track", sl:".ax-slide", hide:".ax-dots", rec:"19:6", px:"1200 × 380", ar:3.17},
  {id:"api", n:"API Trade", r:"apitrade", tr:".at-bn-tr", sl:".at-bn-s", hide:".at-bn-d", proxy:true, rec:"11:3", px:"1200 × 330", ar:3.65},
  {id:"cfd", n:"CFD Trade", r:"cfd", tr:".cf-ban-tr", sl:".cf-sl", hide:".cf-dots", rec:"13:4", px:"1200 × 370", ar:3.24},
  {id:"assets", n:"Assets", r:"assets", tr:".px-car", sl:".px-promo", hide:".px-dots", rec:"18:5", px:"1200 × 335", ar:3.58},
  {id:"earn", n:"Earn", r:"earn", anchor:".ea-hero", pos:"afterend", rec:"3:1", px:"1200 × 400", ar:3},
  {id:"predict", n:"Prediction", r:"predict", anchor:".pd-srow", pos:"beforebegin", rec:"3:1", px:"1200 × 400", ar:3, exact:true}
];
/* the built-in slides of each section, exactly as the pages render them today (titles for the admin list / preview only) */
const DEF = {
  home: [["Join the Rewards Hub and claim up to 500 USDT", "Daily check-in, tasks and badges", "#/rewards"], ["Earn up to 86% APR on idle USDT", "Flexible and locked Earn products", "#/earn"], ["Futures Trading Competition: share 100,000 USDT", "Trade perpetuals and climb the board", "#/futures"], ["Copy top traders with a single tap", "Follow verified strategies", "#/copy"], ["Options are live: calls and puts on BTC, ETH and more", "Max loss is limited to the premium", "#/options"], ["Invite friends and earn up to 40% commission", "Both of you receive a bonus", "#/referral"]],
  copy: [["How AI copy trading works", "Pick an AI model, set your amount, and the AI trader mirrors its trades.", "", ["#2E6BFF", "#1B3FA8"]], ["Benefits", "Hands-free trading, no limit on copiers, stop any time.", "", ["#12B886", "#0B7A5A"]], ["Rewards", "Earn bonuses and rewards while your AI trader trades for you.", "", ["#8B5CF6", "#5B34C9"]], ["Risk control", "Set stop-loss, take-profit and a cap on every order.", "", ["#F2762E", "#C2410C"]]],
  api: [["Benefits of API trading", "Trades open on their own, 24/7", "", ["#2E6BFF", "#1B3FE0"]], ["Connect safely", "Read + Trade only. Never Withdraw", "", ["#0E9F6E", "#0B6B54"]], ["Tutorial: 3 steps", "Connect, pick a channel, relax", "", ["#7C4DFF", "#4527C9"]], ["Risk tips", "Small size, stop loss, daily limit", "", ["#F59E0B", "#D9480F"]]],
  cfd: [["Why CFD instead of perp", "Total cost compared with a perp", ""], ["What is spread", "Your only cost: the Bid / Ask gap", ""], ["Lot & margin", "0.01 lot gold = 1 oz", ""], ["Leverage up to 1:1000", "Large position, small margin", ""]],
  assets: [["Earn up to 86% APR on USDT", "Flexible and locked plans, redeem anytime", "#/earn"], ["Copy top traders", "Mirror verified leaders with one tap", "#/copy"], ["Daily rewards", "Check in, trade and claim USDT rewards", "#/rewards"], ["Invite friends, earn together", "Share your code for a welcome bonus", "#/referral"]],
  earn: [], predict: []
};
const BGS = [["#2E6BFF", "#1B3FA8"], ["#4F8BFF", "#2E6BFF"], ["#12B886", "#0B7A5A"], ["#8B5CF6", "#5B34C9"], ["#F2762E", "#C2410C"], ["#F0435A", "#A61E35"], ["#0EA5E9", "#0369A1"], ["#1F2937", "#0B1220"]];
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
let CF = load();   /* cached: the carousel check runs on every #view change */
const rd = () => CF;
const wr = v => { try { localStorage.setItem(KEY, JSON.stringify(v)); CF = load(); return true; } catch { return false; } };
addEventListener("storage", e => { if (e.key === KEY) CF = load(); });
const secOf = id => SECS.find(s => s.id === id);
const defItems = id => (DEF[id] || []).map((_, i) => ({id: "b" + i, b: i}));
const isCustom = id => { const c = rd().sec; return !!(c && Array.isArray(c[id])); };
const items = id => { const c = rd().sec; return c && Array.isArray(c[id]) ? c[id].slice() : defItems(id); };
function save(id, list){ const c = JSON.parse(JSON.stringify(rd())); c.sec = c.sec || {}; c.sec[id] = list; c.t = Date.now(); const ok = wr(c); return ok; }
function reset(id){ const c = JSON.parse(JSON.stringify(rd())); if (c.sec) delete c.sec[id]; wr(c); }
/* v8.7 language banners: a custom item may carry lang ("" / missing = all languages, or a code from I18N.LANGS). For the current language the items of that
   language are shown; when there are none, the "all languages" items are shown. Built-in slides have no lang (= all languages). */
const curLang = () => { try { return (window.I18N && I18N.lang) || localStorage.getItem("nt.lang") || "en"; } catch { return "en"; } };
const langOf = it => (it && typeof it.lang === "string") ? it.lang : "";
const forLang = (list, lg = curLang()) => { const own = list.filter(it => langOf(it) === lg); return own.length ? own : list.filter(it => !langOf(it)); };
const hasLang = () => { const c = rd().sec; return !!c && Object.keys(c).some(k => Array.isArray(c[k]) && c[k].some(it => langOf(it))); };
const hexOk = v => /^#[0-9a-f]{6}$/i.test(String(v || ""));
const safeImg = s => /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(s) || /^https:\/\/[^\s"'<>()]+$/i.test(s);
const safeLink = s => /^#\/[\w\-/?=&.%]*$/.test(s) || /^https:\/\/[^\s"'<>]+$/i.test(s);
const bgCss = bg => { const a = Array.isArray(bg) ? bg : BGS[0]; return `linear-gradient(135deg,${hexOk(a[0]) ? a[0] : BGS[0][0]},${hexOk(a[1]) ? a[1] : BGS[0][1]})`; };
/* a custom banner card (also used for the admin's live preview) */
function cardHtml(it, o = {}){
  const img = it.img && safeImg(it.img) ? it.img : "", link = it.link && safeLink(it.link) ? it.link : "", t = String(it.t || "").slice(0, 80), s = String(it.s || "").slice(0, 140);
  const tag = link && !o.preview ? "a" : "div", ext = /^https:/.test(link);
  const attrs = tag === "a" ? `href="${esc(link)}"${ext ? ' target="_blank" rel="noopener"' : ""}` : "";
  return `<${tag} class="bnx-c${img ? " img" : ""}${img && !t && !s ? " nt" : ""}" ${attrs} style="--bnx-bg:${bgCss(it.bg)}" aria-label="${esc(t || "Banner")}">${img ? `<img src="${esc(img)}" alt="" loading="lazy" draggable="false">` : ""}${t || s ? `<span class="bnx-tx">${t ? `<b>${esc(t)}</b>` : ""}${s ? `<span>${esc(s)}</span>` : ""}</span>` : ""}</${tag}>`;
}
/* built-in item shown in the admin (title on its original colors) */
function defCard(id, i){ const d = (DEF[id] || [])[i] || ["Banner", ""]; return cardHtml({t: d[0], s: d[1], bg: d[3] || BGS[id === "home" || id === "assets" || id === "cfd" ? 7 : 0]}, {preview: true}); }

/* ---------- runtime: rebuild carousels in the page ---------- */
const route = () => { const h = location.hash.replace(/^#\/?/, "").split("?")[0].split("/"); return {n: h[0] || "home", rest: h.slice(1).filter(Boolean)}; };
function controller(tr, host, sec){
  const n = tr.children.length; if (n < 2) return;
  let cur = 0, hold = 0;
  const cnt = sec.cnt && host.querySelector(sec.cnt);
  let dots = null;
  if (!cnt){ dots = document.createElement("div"); dots.className = "bnx-dots"; dots.setAttribute("aria-hidden", "true"); dots.innerHTML = Array.from({length: n}, (_, i) => `<i data-bi="${i}"></i>`).join(""); tr.after(dots); }
  const paint = () => { if (cnt) cnt.textContent = `${cur + 1}/${n}`; if (dots) dots.querySelectorAll("i").forEach((d, i) => d.classList.toggle("on", i === cur)); };
  const w = () => tr.clientWidth || 1;
  tr.addEventListener("scroll", () => { const i = Math.round(tr.scrollLeft / w()); if (i !== cur && i >= 0 && i < n){ cur = i; paint(); } }, {passive: true});
  ["touchstart", "pointerdown"].forEach(ev => tr.addEventListener(ev, () => { hold = Date.now() + 8000; }, {passive: true}));
  if (dots) dots.addEventListener("click", e => { const d = e.target.closest("[data-bi]"); if (!d) return; hold = Date.now() + 8000; cur = +d.dataset.bi; tr.scrollTo({left: cur * w(), behavior: "smooth"}); paint(); });
  const iv = setInterval(() => { if (!tr.isConnected){ clearInterval(iv); return; } if (document.hidden || Date.now() < hold) return; cur = (cur + 1) % n; tr.scrollTo({left: cur * w(), behavior: "smooth"}); paint(); }, 5000);
  paint();
}
function hydrateTrack(view, sec, list){
  const track = view.querySelector(sec.tr + ":not(.bnx-tr)"); if (!track) return;
  const orig = [...track.children].filter(x => x.matches(sec.sl)), h = orig[0] ? orig[0].offsetHeight : 0;
  const nt = document.createElement(track.tagName);
  [...track.attributes].forEach(a => { if (a.name !== "id" && !/^data-/.test(a.name)) nt.setAttribute(a.name, a.value); });
  nt.classList.add("bnx-tr"); if (h) nt.style.setProperty("--bnx-h", h + "px");
  list.forEach(it => { if (it.b != null){ const o = orig[it.b]; if (o) nt.appendChild(o); } else nt.insertAdjacentHTML("beforeend", cardHtml(it)); });
  const host = track.parentElement; track.replaceWith(nt);
  if (sec.hide) host.querySelectorAll(sec.hide).forEach(e => { e.style.display = "none"; });
  if (!nt.children.length){ host.style.display = "none"; return; }
  if (sec.proxy) nt.addEventListener("click", e => {   /* the page listens on its own (replaced) track: hand built-in slide taps to it */
    const s = e.target.closest(sec.sl); if (!s || s.classList.contains("bnx-c") || !nt.contains(s)) return;
    const nx = s.nextSibling; track.appendChild(s); s.dispatchEvent(new MouseEvent("click", {bubbles: true})); nt.insertBefore(s, nx);
  });
  controller(nt, host, sec);
}
function hydrateAnchor(view, sec, list){
  if (!list.length || view.querySelector(`.bnx-w[data-sec="${sec.id}"]`)) return;
  const a = view.querySelector(sec.anchor); if (!a) return;
  a.insertAdjacentHTML(sec.pos, `<div class="bnx-w" data-sec="${sec.id}"><div class="bnx-tr" role="region" aria-roledescription="carousel" aria-label="${esc(sec.n)} banners">${list.map(it => cardHtml(it)).join("")}</div></div>`);
  const w = view.querySelector(`.bnx-w[data-sec="${sec.id}"]`), tr = w.firstElementChild;
  tr.style.setProperty("--bnx-h", Math.round((tr.clientWidth || 360) / sec.ar) + "px");
  controller(tr, w, sec);
}
let queued = false, doneLang = "";
function apply(){
  queued = false;
  const view = document.getElementById("view"); if (!view) return;
  const c = rd().sec; if (!c) return;
  const r = route();
  SECS.forEach(sec => {
    if (r.n !== sec.r || !Array.isArray(c[sec.id])) return;
    if (sec.exact && r.rest.length) return;
    const all = c[sec.id].filter(it => it && (it.b != null ? (DEF[sec.id] || [])[it.b] : (it.t || it.s || it.img)));
    const list = forLang(all); doneLang = curLang();
    if (!list.length && all.length) return;   /* only other-language banners exist: keep the page's own slides */
    try { sec.tr ? hydrateTrack(view, sec, list) : hydrateAnchor(view, sec, list); } catch (e) { console.error(e); }
  });
}
const sched = () => { if (queued) return; queued = true; requestAnimationFrame(apply); };
function boot(){ const v = document.getElementById("view"); if (!v) return; new MutationObserver(sched).observe(v, {childList: true, subtree: true}); sched(); }
if (document.readyState === "loading") addEventListener("DOMContentLoaded", boot); else boot();
addEventListener("hashchange", sched);
/* language changed: rebuild the page once so its carousel is built for the new language (only when some banner has a language) */
document.addEventListener("langchange", () => { if (!hasLang() || !doneLang || doneLang === curLang()) return; const r = route(); if (SECS.some(s => s.r === r.n) && window.App && App.route) setTimeout(() => { try { App.route(); } catch (e) {} }, 80); });

window.BANNERS = {SECS, DEF, BGS, items, isCustom, save, reset, cardHtml, defCard, safeImg, safeLink, secOf, defItems, curLang, langOf, forLang};
})();
