/* ===== v7.6.5 First-launch onboarding: one full-screen slider (Up / Down, Prediction, Money Game, AI Copy Trading) =====
   Shown once to a NEW user (new account or a guest on a fresh install) after login / "Continue as guest"; never again after it is
   closed (flag per account in localStorage nt_onb). Skipped for automation (navigator.webdriver) so test runs are never blocked,
   for the admin, and on the login / register / admin screens. */
(function(){
if (!window.U) return;
const {esc, ic, store} = U;
const rd = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch { return d; } };
const wr = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
let SINCE = 0; try { SINCE = +localStorage.getItem("nt_onb_since") || 0; if (!SINCE){ SINCE = Date.now(); localStorage.setItem("nt_onb_since", String(SINCE)); } } catch { SINCE = Date.now(); }

/* Real app screen previews in a phone frame. Up / Down, Prediction and AI Copy use the landing-page screenshots of the real app in the user's current language and theme
   (landing/shots/<lang>/<theme>-<page>.webp, served by the same Worker on every host, made by scripts/lp-shots.js); a missing language falls back to English, then to the
   bundled English files assets/onboard/<name>-l|d.webp (also used for Money Game and "why", which have no localized shot). */
const SHOT = {updown: "updown", predict: "predict", copy: "copy", why: "home"};   /* "why" shows the real Home page */
const shotUrl = (k, l, th) => `landing/shots/${l}/${th}-${SHOT[k]}.webp`;
const curTheme = () => document.documentElement.dataset.theme === "dark" ? "dark" : "light";
const curLang = () => { try { return (window.I18N && I18N.lang) || "en"; } catch { return "en"; } };
const ART = {};
["updown", "predict", "game", "copy", "why"].forEach(k => { ART[k] = SHOT[k]
  ? `<div class="nwc-ph" aria-hidden="true"><div class="nwc-pb"><img class="ph-s" data-k="${k}" data-t="0" alt="" width="360" height="560" decoding="async"></div></div>`
  : `<div class="nwc-ph" aria-hidden="true"><div class="nwc-pb"><img class="ph-l" src="assets/onboard/${k}-l.webp" alt="" width="360" height="560" decoding="async"><img class="ph-d" src="assets/onboard/${k}-d.webp" alt="" width="360" height="560" decoding="async"></div></div>`; });
/* set / fix the screenshot sources: current language + theme, else English, else the bundled file */
function shots(root){
  const th = curTheme(), lg = curLang();
  root.querySelectorAll("img.ph-s").forEach(im => {
    const k = im.dataset.k;
    im.addEventListener("error", () => { const n = +im.dataset.t + 1; im.dataset.t = n; if (n > 2) return; im.src = n === 1 && lg !== "en" ? shotUrl(k, "en", th) : `assets/onboard/${k}-${th === "dark" ? "d" : "l"}.webp`; });
    im.src = shotUrl(k, lg, th);
  });
}
/* [art, title, text, bullets] */
const SLIDES = [
  ["updown", "Up / Down", "Pick Up or Down and see the result in seconds. Short rounds, clear payout before you trade.", ["Live Binance prices", "0% trading fee"]],
  ["predict", "Prediction", "Buy Yes or No on real world events. The price moves with what people expect.", ["Sell any time before the result", "0% trading fee"]],
  ["game", "Money Game", "Pick your car, watch the race live and collect USDT when you win.", ["Fair result decided by our server", "Full race history with your PnL"]],
  ["copy", "AI Copy Trading", "AI traders trade for you with strict risk rules. Try any of them with a free 10K mock wallet.", ["Max 2% risk per trade", "Stop copying any time"]],
  ["why", "What makes NovaTrade different", "Everything in one app, simple enough for your first trade.", ["Demo and Real in one tap", "Futures, Options, Up/Down, Prediction and games", "Every Real trade is checked by our server", "AI traders and an AI assistant 24/7"]]
];

const routeName = () => (location.hash.replace(/^#\/?/, "") || "home").split("?")[0].split("/")[0];
function keyNow(){
  try { const A = window.Auth; if (!A) return null; const m = A.me(); if (m) return m.role === "admin" ? null : {k: m.id, fresh: (+m.createdAt || 0) >= SINCE - 5000};
    if (A.isGuest()) return {k: "guest", fresh: (+(store.s && store.s.created) || 0) >= SINCE - 120000};
  } catch {}
  return null;
}
let el = null;
function close(){
  if (!el) return; const e = el; el = null; e.classList.remove("on"); setTimeout(() => e.remove(), 250);
  document.documentElement.style.overflow = "";
  try { const s = store.s; if (routeName() === "home" && window.TOUR && !(s.tours && s.tours.home) && !(s.settings && s.settings.tips === false)) setTimeout(() => TOUR.run("home"), 400); } catch {}
}
function show(key, persist = true){
  if (el) return;
  if (persist){ const f = rd("nt_onb", {}) || {}; f[key] = Date.now(); wr("nt_onb", f); }   /* once per account, even if the app is closed mid-way */
  el = document.createElement("div"); el.className = "nwc"; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", "Welcome");
  /* v7.9 card style: the app stays visible (blurred) behind one centred card. The hidden .modal.show marker keeps the tour (js/tour.js) from starting underneath */
  el.innerHTML = `<i class="modal show" hidden aria-hidden="true"></i><div class="nwc-card">
    <button type="button" class="nwc-x" data-x aria-label="Close">${ic("x", 20, 2.2)}</button>
    <div class="nwc-tr" data-tr>${SLIDES.map(([k, t, d, li], i) => `<section class="nwc-s" aria-roledescription="slide" aria-label="${i + 1} of ${SLIDES.length}"><div class="nwc-art">${ART[k]}</div>
      <h2>${esc(t)}</h2><p>${esc(d)}</p>${li && li.length ? `<ul>${li.map(x => `<li>${ic("check", 14, 2.6)}<span>${esc(x)}</span></li>`).join("")}</ul>` : ""}</section>`).join("")}</div>
    <div class="nwc-dots" role="tablist">${SLIDES.map((s, i) => `<button type="button" data-d="${i}" aria-label="Slide ${i + 1}"></button>`).join("")}</div>
    <div class="nwc-bt"><button type="button" class="nwc-bk" data-bk>Skip</button><button type="button" class="nwc-nx" data-nx>Next</button></div></div>`;
  document.body.appendChild(el); document.documentElement.style.overflow = "hidden"; shots(el);
  const tr = el.querySelector("[data-tr]"), nx = el.querySelector("[data-nx]"), bk = el.querySelector("[data-bk]"); let cur = 0;
  const w = () => tr.clientWidth || 1;
  const paint = i => { cur = i; el.querySelectorAll("[data-d]").forEach((d, j) => { d.classList.toggle("on", j === i); d.setAttribute("aria-selected", j === i); });
    nx.textContent = i === SLIDES.length - 1 ? "Get started" : "Next"; bk.textContent = i === 0 ? "Skip" : "Back"; };
  const go = i => { i = Math.max(0, Math.min(SLIDES.length - 1, i)); tr.scrollTo({left: i * w(), behavior: "smooth"}); paint(i); };
  tr.addEventListener("scroll", () => { const i = Math.round(tr.scrollLeft / w()); if (i !== cur && i >= 0 && i < SLIDES.length) paint(i); }, {passive: true});
  nx.onclick = () => { U.buzz && U.buzz(6); cur >= SLIDES.length - 1 ? close() : go(cur + 1); };
  bk.onclick = () => { U.buzz && U.buzz(4); cur === 0 ? close() : go(cur - 1); };
  el.querySelector("[data-x]").onclick = close;
  el.querySelectorAll("[data-d]").forEach(d => d.onclick = () => go(+d.dataset.d));
  el.addEventListener("keydown", e => { if (e.key === "Escape") close(); else if (e.key === "ArrowRight") go(cur + 1); else if (e.key === "ArrowLeft") go(cur - 1); });
  paint(0); requestAnimationFrame(() => el && el.classList.add("on")); setTimeout(() => nx.focus({preventScroll: true}), 300);
}
function maybe(){
  try {
    if (el || navigator.webdriver) return;
    const n = routeName(); if (n === "login" || n === "register" || n === "admin" || n === "welcome" || n === "landing" || document.body.classList.contains("auth-mode")) return;
    const k = keyNow(); if (!k) return;
    const f = rd("nt_onb", {}) || {}; if (f[k.k]) return;
    if (!k.fresh) return;
    if (Object.values(f).some(t => Date.now() - t < 864e5)){ f[k.k] = Date.now(); wr("nt_onb", f); return; }   /* same person: guest first, then signed up */
    show(k.k);
  } catch (e) { console.error(e); }
}
let t = 0; const later = () => { clearTimeout(t); t = setTimeout(maybe, 450); };
addEventListener("hashchange", later);
if (document.readyState === "complete") later(); else addEventListener("load", later);
window.ONBOARD = {show: () => show("", false), close};
})();
