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

const ART = {
  updown: `<svg viewBox="0 0 320 320" aria-hidden="true"><defs><linearGradient id="nobA" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2E6BFF" stop-opacity=".35"/><stop offset="1" stop-color="#2E6BFF" stop-opacity="0"/></linearGradient></defs>
    <rect x="22" y="40" width="276" height="200" rx="26" fill="var(--card)" stroke="var(--line)"/>
    ${[70, 110, 150, 190].map(y => `<line x1="44" x2="276" y1="${y}" y2="${y}" stroke="var(--line)" stroke-dasharray="3 6"/>`).join("")}
    <path d="M44 196 L80 170 L108 182 L140 140 L170 152 L204 108 L236 122 L276 82 V220 H44Z" fill="url(#nobA)"/>
    <path d="M44 196 L80 170 L108 182 L140 140 L170 152 L204 108 L236 122 L276 82" fill="none" stroke="#2E6BFF" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="276" cy="82" r="9" fill="#2E6BFF"/><circle cx="276" cy="82" r="18" fill="#2E6BFF" opacity=".2"/>
    <line x1="204" x2="204" y1="56" y2="224" stroke="var(--muted)" stroke-dasharray="4 5" opacity=".6"/>
    <g class="an"><rect x="36" y="250" width="118" height="54" rx="18" fill="#12B886"/><path d="M70 286l14-16 14 16" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/><text x="116" y="284" font-family="Manrope,system-ui" font-weight="800" font-size="18" fill="#fff" text-anchor="middle">Up</text></g>
    <g class="an2"><rect x="166" y="250" width="118" height="54" rx="18" fill="#F0435A"/><path d="M196 270l14 16 14-16" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/><text x="254" y="284" font-family="Manrope,system-ui" font-weight="800" font-size="18" fill="#fff" text-anchor="middle">Down</text></g>
    <g transform="translate(222 14)"><rect width="76" height="32" rx="16" fill="#2E6BFF"/><text x="38" y="21" font-family="Manrope,system-ui" font-weight="800" font-size="14" fill="#fff" text-anchor="middle">00:30</text></g></svg>`,
  predict: `<svg viewBox="0 0 320 320" aria-hidden="true">
    <rect x="30" y="34" width="260" height="214" rx="26" fill="var(--card)" stroke="var(--line)"/>
    <circle cx="74" cy="80" r="24" fill="#7C5CFF" opacity=".18"/><path d="M62 92l12-26 12 26M66 84h16" fill="none" stroke="#7C5CFF" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
    <rect x="110" y="66" width="150" height="12" rx="6" fill="var(--text)" opacity=".85"/><rect x="110" y="86" width="96" height="10" rx="5" fill="var(--muted)" opacity=".5"/>
    <g transform="translate(54 120)"><text x="0" y="16" font-family="Manrope,system-ui" font-weight="700" font-size="15" fill="var(--text)">Yes</text><rect x="44" y="4" width="168" height="16" rx="8" fill="var(--input)"/><rect class="an" x="44" y="4" width="118" height="16" rx="8" fill="#12B886"/><text x="212" y="17" font-family="Manrope,system-ui" font-weight="800" font-size="14" fill="#12B886" text-anchor="end" dx="0" dy="-22">70%</text></g>
    <g transform="translate(54 170)"><text x="0" y="16" font-family="Manrope,system-ui" font-weight="700" font-size="15" fill="var(--text)">No</text><rect x="44" y="4" width="168" height="16" rx="8" fill="var(--input)"/><rect x="44" y="4" width="50" height="16" rx="8" fill="#F0435A"/><text x="212" y="17" font-family="Manrope,system-ui" font-weight="800" font-size="14" fill="#F0435A" text-anchor="end" dy="-22">30%</text></g>
    <g class="an2"><rect x="40" y="258" width="114" height="50" rx="16" fill="#12B886"/><text x="97" y="289" font-family="Manrope,system-ui" font-weight="800" font-size="17" fill="#fff" text-anchor="middle">Yes 70¢</text></g>
    <g class="an"><rect x="166" y="258" width="114" height="50" rx="16" fill="#F0435A"/><text x="223" y="289" font-family="Manrope,system-ui" font-weight="800" font-size="17" fill="#fff" text-anchor="middle">No 30¢</text></g></svg>`,
  game: `<svg viewBox="0 0 320 320" aria-hidden="true"><defs><linearGradient id="nobR" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3A4458"/><stop offset="1" stop-color="#1D2433"/></linearGradient></defs>
    <path d="M110 30 L210 30 L300 290 L20 290 Z" fill="url(#nobR)"/>
    <path d="M160 40 V280" stroke="#fff" stroke-width="5" stroke-dasharray="18 16" opacity=".8"/>
    <path d="M110 30 L20 290" stroke="#F7931A" stroke-width="6"/><path d="M210 30 L300 290" stroke="#F7931A" stroke-width="6"/>
    <g transform="translate(118 26)"><rect width="84" height="20" rx="4" fill="#fff"/>${[0,1,2,3,4,5,6].map(i => `<rect x="${i * 12}" y="${i % 2 ? 0 : 10}" width="12" height="10" fill="#111"/>`).join("")}</g>
    <g transform="translate(70 168)"><g class="an"><rect x="6" y="10" width="64" height="96" rx="20" fill="#F0435A"/><rect x="16" y="30" width="44" height="26" rx="8" fill="#1D2433" opacity=".85"/><rect x="0" y="24" width="10" height="24" rx="4" fill="#111"/><rect x="66" y="24" width="10" height="24" rx="4" fill="#111"/><rect x="0" y="74" width="10" height="24" rx="4" fill="#111"/><rect x="66" y="74" width="10" height="24" rx="4" fill="#111"/><rect x="18" y="0" width="40" height="12" rx="4" fill="#F0435A"/></g></g>
    <g transform="translate(178 120)"><g class="an2"><rect x="6" y="10" width="56" height="84" rx="18" fill="#2E6BFF"/><rect x="15" y="28" width="38" height="22" rx="7" fill="#1D2433" opacity=".85"/><rect x="0" y="22" width="9" height="20" rx="4" fill="#111"/><rect x="59" y="22" width="9" height="20" rx="4" fill="#111"/><rect x="0" y="66" width="9" height="20" rx="4" fill="#111"/><rect x="59" y="66" width="9" height="20" rx="4" fill="#111"/></g></g>
    <g class="an"><circle cx="262" cy="70" r="26" fill="#F7B500"/><circle cx="262" cy="70" r="18" fill="none" stroke="#fff" stroke-width="3" opacity=".7"/><text x="262" y="77" font-family="Manrope,system-ui" font-weight="800" font-size="20" fill="#fff" text-anchor="middle">$</text></g>
    <g class="an2"><circle cx="46" cy="96" r="18" fill="#F7B500"/><text x="46" y="102" font-family="Manrope,system-ui" font-weight="800" font-size="15" fill="#fff" text-anchor="middle">$</text></g></svg>`,
  copy: `<svg viewBox="0 0 320 320" aria-hidden="true"><defs><linearGradient id="nobC" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4F8BFF"/><stop offset="1" stop-color="#1B3FA8"/></linearGradient><marker id="nobM" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0l10 5-10 5z" fill="#2E6BFF"/></marker></defs>
    <g class="an"><rect x="96" y="20" width="128" height="112" rx="34" fill="url(#nobC)"/><line x1="160" x2="160" y1="2" y2="20" stroke="#2E6BFF" stroke-width="5" stroke-linecap="round"/><circle cx="160" cy="4" r="7" fill="#2E6BFF"/>
      <rect x="114" y="46" width="92" height="52" rx="20" fill="#0B1530"/><circle cx="140" cy="72" r="9" fill="#5BE3FF"/><circle cx="180" cy="72" r="9" fill="#5BE3FF"/><path d="M146 112h28" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity=".8"/></g>
    <rect x="14" y="196" width="292" height="104" rx="24" fill="var(--card)" stroke="var(--line)"/>
    <path d="M118 140 C90 160 80 176 74 196" fill="none" stroke="#2E6BFF" stroke-width="4" stroke-dasharray="6 6" marker-end="url(#nobM)"/><path d="M202 140 C230 160 240 176 246 196" fill="none" stroke="#2E6BFF" stroke-width="4" stroke-dasharray="6 6" marker-end="url(#nobM)"/>
    <g transform="translate(34 214)"><rect width="116" height="66" rx="16" fill="var(--input)"/><text x="14" y="26" font-family="Manrope,system-ui" font-weight="700" font-size="13" fill="var(--muted)">BTC Long</text><text x="14" y="52" font-family="Manrope,system-ui" font-weight="800" font-size="19" fill="#12B886">+12.4%</text></g>
    <g transform="translate(170 214)"><rect width="116" height="66" rx="16" fill="var(--input)"/><text x="14" y="26" font-family="Manrope,system-ui" font-weight="700" font-size="13" fill="var(--muted)">ETH Long</text><text x="14" y="52" font-family="Manrope,system-ui" font-weight="800" font-size="19" fill="#12B886">+8.1%</text></g>
    <g class="an2"><circle cx="270" cy="160" r="22" fill="#12B886"/><path d="M260 160l7 7 13-14" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></g></svg>`
};
/* v7.9: one more art: what makes NovaTrade different */
ART.why = `<svg viewBox="0 0 320 320" aria-hidden="true"><defs><linearGradient id="nobW" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7DB2FF"/><stop offset=".5" stop-color="#3B82F6"/><stop offset="1" stop-color="#0D2C8E"/></linearGradient></defs>
    <circle cx="160" cy="150" r="118" fill="#3B82F6" opacity=".10"/><circle cx="160" cy="150" r="86" fill="#3B82F6" opacity=".12"/>
    <g class="an"><path d="M160 52 L228 80 V146 C228 196 198 230 160 246 C122 230 92 196 92 146 V80 Z" fill="url(#nobW)"/>
    <path d="M128 148 l22 22 42-46" fill="none" stroke="#fff" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/></g>
    <g class="an2"><rect x="18" y="214" width="96" height="40" rx="20" fill="#12B886"/><text x="66" y="240" font-family="Manrope,system-ui" font-weight="800" font-size="15" fill="#fff" text-anchor="middle">0% fee</text></g>
    <g class="an"><rect x="206" y="214" width="96" height="40" rx="20" fill="#0D2C8E"/><text x="254" y="240" font-family="Manrope,system-ui" font-weight="800" font-size="15" fill="#fff" text-anchor="middle">24/7 AI</text></g>
    <g class="an2"><rect x="112" y="268" width="96" height="40" rx="20" fill="#3B82F6"/><text x="160" y="294" font-family="Manrope,system-ui" font-weight="800" font-size="15" fill="#fff" text-anchor="middle">Demo 10K</text></g></svg>`;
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
  document.body.appendChild(el); document.documentElement.style.overflow = "hidden";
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
