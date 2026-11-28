/* v7.5 SPARK: reusable interactive ROI / PnL area chart (used by Copy Trading; any page may use it).
   SPARK.attach(el, points, opts) draws the chart into `el` and binds tap / drag: a dashed vertical line, a dot and a tooltip with
   the date, ROI % and PnL USDT; a light haptic fires each time the touched point changes (throttled). Calling attach again on the
   same element only redraws (listeners are bound once; an open tooltip stays). SPARK.svg(points, opts) returns static markup.
   points: [{t, roi, pnl}] (t = ms timestamp, roi in %, pnl in USDT) or a plain number array (ROI only).
   opts: {h: px height (else the element's CSS height), key: "roi"|"pnl" (value plotted, default roi when present),
          color: css colour (default green/red by direction), tip: false = no interaction, unit: "USDT", date: t => string} */
(function(){
"use strict";
const W = 320; let gidN = 0;
const clampN = (v, a, b) => Math.max(a, Math.min(b, v));
const norm = (pts, o) => { const key = o.key || "roi"; return (pts || []).map(p => typeof p === "number" ? {roi: p, v: p} : Object.assign({}, p, {v: +(p[key] != null ? p[key] : (p.roi != null ? p.roi : p.pnl)) || 0})); };
const money = v => (window.U && U.money) ? U.money(v) : (+v).toLocaleString("en-US", {minimumFractionDigits: 2, maximumFractionDigits: 2});
const sPct = v => (v >= 0 ? "+" : "") + v.toFixed(2) + "%";
const sUsd = (v, u) => (v >= 0 ? "+" : "-") + money(Math.abs(v)) + " " + (u || "USDT");
const dflDate = t => { const d = new Date(t); return d.toLocaleDateString("en-US", {month: "short", day: "numeric"}) + ", " + d.toLocaleTimeString("en-US", {hour: "2-digit", minute: "2-digit", hour12: false}); };
function geom(P, h){
  const vs = P.map(p => p.v); let mn = Math.min(...vs), mx = Math.max(...vs); if (!isFinite(mn)){ mn = -1; mx = 1; } if (mx - mn < 1e-9){ mn -= 1; mx += 1; }
  const pad = (mx - mn) * .1; mn -= pad; mx += pad * .6;
  return {mn, mx, x: i => P.length < 2 ? 0 : i / (P.length - 1) * W, y: v => 2 + (1 - (v - mn) / (mx - mn)) * (h - 4)};
}
function svg(pts, o){
  o = o || {}; const P = norm(pts, o); if (P.length < 2) while (P.length < 2) P.push({v: 0, roi: 0});
  const h = o.h || 100, g = geom(P, h), up = P[P.length - 1].v >= P[0].v, c = o.color || (up ? "var(--up)" : "var(--down)"), id = "spg" + (++gidN);
  const d = P.map((p, i) => (i ? "L" : "M") + g.x(i).toFixed(1) + " " + g.y(p.v).toFixed(1)).join("");
  const z = g.mn < 0 && g.mx > 0 && o.zero !== false ? `<path d="M0 ${g.y(0).toFixed(1)}H${W}" stroke="var(--line-2,#888)" stroke-width="1" stroke-dasharray="3 4" vector-effect="non-scaling-stroke" opacity=".7"/>` : "";
  return `<svg class="spk-s" viewBox="0 0 ${W} ${h}" preserveAspectRatio="none" width="100%" height="100%" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${c}" stop-opacity=".3"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></linearGradient></defs>${z}<path d="${d}L${W} ${h}L0 ${h}Z" fill="url(#${id})"/><path d="${d}" fill="none" stroke="${c}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg>`;
}
const OVL = `<i class="spk-v" aria-hidden="true"></i><i class="spk-d" aria-hidden="true"></i><div class="spk-t" role="status" aria-live="polite"></div>`;
function place(el, st){
  const P = st.P, i = clampN(st.idx, 0, P.length - 1), p = P[i]; if (!p) return;
  const h = st.h, g = geom(P, h), xf = P.length < 2 ? 0 : i / (P.length - 1), yf = g.y(p.v) / h, w = el.clientWidth || 300, eh = el.clientHeight || h;
  const v = el.querySelector(".spk-v"), dt = el.querySelector(".spk-d"), tp = el.querySelector(".spk-t"); if (!v || !dt || !tp) return;
  const c = st.o.color || (P[P.length - 1].v >= P[0].v ? "var(--up)" : "var(--down)");
  v.style.left = (xf * 100) + "%"; dt.style.left = (xf * 100) + "%"; dt.style.top = (yf * 100) + "%"; dt.style.background = c;
  const rows = [];
  if (p.t) rows.push(`<span>${(st.o.date || dflDate)(p.t)}</span>`);
  if (p.roi != null) rows.push(`<b class="${p.roi >= 0 ? "up" : "down"}">${sPct(+p.roi)}</b>`);
  if (p.pnl != null) rows.push(`<em class="${p.pnl >= 0 ? "up" : "down"}">${sUsd(+p.pnl, st.o.unit)}</em>`);
  tp.innerHTML = rows.join("");
  const tw = tp.offsetWidth || 110, th = tp.offsetHeight || 54, x = xf * w, left = x + 10 + tw > w ? x - 10 - tw : x + 10;
  if (eh < 80){ tp.style.left = clampN(x - tw / 2, -Math.min(140, el.offsetLeft || 0), w - tw) + "px"; tp.style.top = (-th - 6) + "px"; return; }   /* small sparkline: tooltip above it */
  tp.style.left = clampN(left, 0, Math.max(0, w - tw)) + "px"; tp.style.top = clampN(yf * eh < eh / 2 ? yf * eh + 8 : yf * eh - th - 8, 0, Math.max(0, eh - th)) + "px";
}
function bind(el, st){
  let down = null, hideT = 0, lastBuzz = 0;
  const idxAt = cx => { const r = el.getBoundingClientRect(); return Math.round(clampN((cx - r.left) / Math.max(1, r.width), 0, 1) * (st.P.length - 1)); };
  const show = (cx, touch) => { const i = idxAt(cx), now = Date.now();
    if (i !== st.idx && st.on && touch && st.o.haptic !== false && now - lastBuzz > 45 && window.U && U.buzz){ lastBuzz = now; U.buzz(6); }
    st.idx = i; st.on = true; el.classList.add("on"); place(el, st); };
  const hide = () => { st.on = false; el.classList.remove("on"); };
  el.addEventListener("pointerdown", e => { if (st.o.tip === false) return; down = {x: e.clientX, m: 0}; clearTimeout(hideT); show(e.clientX, false); }, {passive: true});
  el.addEventListener("pointermove", e => { if (st.o.tip === false) return; if (down){ if (Math.abs(e.clientX - down.x) > 6) down.m = 1; show(e.clientX, e.pointerType !== "mouse"); } else if (e.pointerType === "mouse"){ clearTimeout(hideT); show(e.clientX, false); } }, {passive: true});
  const end = e => { const wasDrag = down && down.m; st.drag = !!wasDrag; down = null; clearTimeout(hideT); hideT = setTimeout(hide, e.type === "pointerleave" && e.pointerType === "mouse" ? 0 : e.type === "pointercancel" ? 0 : 1800); };
  ["pointerup", "pointercancel", "pointerleave"].forEach(k => el.addEventListener(k, end, {passive: true}));
  el.addEventListener("click", e => { if (st.drag){ st.drag = false; e.stopPropagation(); e.preventDefault(); } }, true);   /* a drag on a card's chart does not open the card */
}
function attach(el, pts, o){
  if (!el) return null; o = o || {}; const st = el.__spk || (el.__spk = {idx: 0, on: false});
  st.P = norm(pts, o); while (st.P.length < 2) st.P.push({v: 0, roi: 0}); st.o = o; st.h = o.h || el.clientHeight || 100;
  el.classList.add("spk-w"); if (o.h && !el.style.height) el.style.height = o.h + "px";
  const html = svg(pts, Object.assign({}, o, {h: st.h})), cur = el.querySelector(":scope > .spk-s");
  if (cur && el.querySelector(":scope > .spk-t")){ cur.outerHTML = html; if (st.on) place(el, st); }
  else el.innerHTML = html + OVL;
  if (!st.bound){ bind(el, st); st.bound = 1; }
  return el;
}
window.SPARK = {attach, svg};
})();
/* v6.7 — Copy trading: generated trader avatars (ART.avatar) + live trader simulation engine (SIM) + copy mirroring.
   Real copy-trading data has no public Binance API (private / CORS-blocked), so traders are simulated on top of REAL live prices
   (entry/mark = live price, history backfilled from real klines when reachable, else a seeded walk). Persisted in localStorage. */
(function(){
"use strict";
if (!window.U || !window.ART) return;
const DAY = 864e5, HR = 36e5, MIN = 6e4, EQS = 2 * HR, CLOSED_CAP = 140, FEED_CAP = 40;
const hash = s => { let h = 2166136261; for (const c of String(s)){ h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
const hash01 = s => hash(s) / 4294967296;
const rngFor = seed => { let a = hash(seed); return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const r2 = v => Math.round(v * 100) / 100, r6 = v => +(+v).toPrecision(7);

/* ============================ AVATARS ============================ */
const leadIdx = id => { const a = window.SIMLEADS; return a ? a.findIndex(l => l.id === id) : -1; };
const iniOf = seed => { const a = window.SIMLEADS, l = a && a.find(x => x.id === seed); if (l) return l.ini;
  const w = String(seed).replace(/^c_/, "").replace(/[^A-Za-z0-9 ]/g, " ").split(/\s+|(?=[A-Z])/).filter(Boolean); return ((w[0] || "?")[0] + ((w[1] || w[0] || "?")[w[1] ? 0 : 1] || "")).toUpperCase().slice(0, 2); };
function mascot(k, F, D, A, W){
  switch (k % 8){
    case 0: return `<path d="M12 15c-3 9 2 17 11 18l3-9zM52 15c3 9-2 17-11 18l-3-9z" fill="${F}"/><ellipse cx="32" cy="37" rx="17" ry="18" fill="${F}"/><ellipse cx="32" cy="47" rx="10" ry="7" fill="${A}" opacity=".4"/><circle cx="27" cy="47" r="1.8" fill="${D}"/><circle cx="37" cy="47" r="1.8" fill="${D}"/><circle cx="25" cy="33" r="2.7" fill="${D}"/><circle cx="39" cy="33" r="2.7" fill="${D}"/><path d="M26 54q6 2.6 12 0" stroke="${A}" stroke-width="1.8" fill="none" stroke-linecap="round"/>`;
    case 1: return `<circle cx="18" cy="21" r="7.5" fill="${F}"/><circle cx="46" cy="21" r="7.5" fill="${F}"/><circle cx="18" cy="21" r="3.6" fill="${A}" opacity=".5"/><circle cx="46" cy="21" r="3.6" fill="${A}" opacity=".5"/><circle cx="32" cy="36" r="19" fill="${F}"/><ellipse cx="32" cy="43" rx="8.5" ry="6.5" fill="${A}" opacity=".35"/><ellipse cx="32" cy="40.5" rx="3.2" ry="2.3" fill="${D}"/><circle cx="24" cy="32" r="2.5" fill="${D}"/><circle cx="40" cy="32" r="2.5" fill="${D}"/>`;
    case 2: return `<path d="M14 31L16 10l13 10zM50 31L48 10L35 20z" fill="${F}"/><path d="M18 26l.8-9 6 5zM46 26l-.8-9-6 5z" fill="${A}" opacity=".5"/><ellipse cx="32" cy="37" rx="19" ry="17" fill="${F}"/><ellipse cx="25" cy="35" rx="2.2" ry="3.2" fill="${D}"/><ellipse cx="39" cy="35" rx="2.2" ry="3.2" fill="${D}"/><path d="M29.8 41h4.4L32 43.8z" fill="${A}"/><path d="M32 43.8v2.4M27.5 47q4.5 3 9 0" stroke="${D}" stroke-width="1.5" fill="none" stroke-linecap="round"/><path d="M11 40h9M12 45l8-2.4M53 40h-9M52 45l-8-2.4" stroke="${F}" stroke-width="1.4" stroke-linecap="round" opacity=".85"/>`;
    case 3: return `<path d="M11 36L13 9l17 13zM53 36L51 9L34 22z" fill="${F}"/><path d="M16 30l.8-12 8 6zM48 30l-.8-12-8 6z" fill="${A}" opacity=".6"/><path d="M11 33Q32 19 53 33Q51 53 32 58Q13 53 11 33z" fill="${F}"/><path d="M11 33Q22 44 32 58Q13 53 11 33zM53 33Q42 44 32 58Q51 53 53 33z" fill="${W}"/><circle cx="32" cy="52.5" r="2.6" fill="${D}"/><ellipse cx="24" cy="37" rx="2.2" ry="2.8" fill="${D}"/><ellipse cx="40" cy="37" rx="2.2" ry="2.8" fill="${D}"/>`;
    case 4: return `<rect x="30" y="8" width="4" height="9" rx="2" fill="${F}"/><circle cx="32" cy="8" r="3.6" fill="${A}"/><rect x="9" y="29" width="6" height="12" rx="3" fill="${F}"/><rect x="49" y="29" width="6" height="12" rx="3" fill="${F}"/><rect x="14" y="16" width="36" height="34" rx="10" fill="${F}"/><rect x="19" y="26" width="26" height="12" rx="6" fill="${D}"/><circle cx="27" cy="32" r="3" fill="${A}"/><circle cx="37" cy="32" r="3" fill="${A}"/><path d="M25 44h14" stroke="${D}" stroke-width="2.2" stroke-linecap="round"/>`;
    case 5: return `<path d="M15 22L18 8l12 9zM49 22L46 8L34 17z" fill="${F}"/><ellipse cx="32" cy="37" rx="20" ry="19" fill="${F}"/><circle cx="23.5" cy="33" r="9" fill="${W}"/><circle cx="40.5" cy="33" r="9" fill="${W}"/><circle cx="24.5" cy="33" r="4.2" fill="${D}"/><circle cx="39.5" cy="33" r="4.2" fill="${D}"/><circle cx="26" cy="31.5" r="1.4" fill="#fff"/><circle cx="41" cy="31.5" r="1.4" fill="#fff"/><path d="M28.4 41h7.2L32 48z" fill="${A}"/>`;
    case 6: return `<circle cx="17" cy="20" r="7.5" fill="${D}"/><circle cx="47" cy="20" r="7.5" fill="${D}"/><circle cx="32" cy="36" r="19.5" fill="${W}"/><ellipse cx="23.5" cy="34" rx="5.2" ry="6.8" fill="${D}" transform="rotate(18 23.5 34)"/><ellipse cx="40.5" cy="34" rx="5.2" ry="6.8" fill="${D}" transform="rotate(-18 40.5 34)"/><circle cx="24.5" cy="33" r="1.7" fill="#fff"/><circle cx="39.5" cy="33" r="1.7" fill="#fff"/><ellipse cx="32" cy="43" rx="3.4" ry="2.4" fill="${D}"/><path d="M28 47q4 3 8 0" stroke="${D}" stroke-width="1.5" fill="none" stroke-linecap="round"/>`;
    default: return `<path d="M32 9C18 9 11 24 15 37c3 10 11 16 17 16s14-6 17-16C53 24 46 9 32 9z" fill="${F}"/><ellipse cx="23.5" cy="33" rx="6" ry="9.5" fill="${D}" transform="rotate(-24 23.5 33)"/><ellipse cx="40.5" cy="33" rx="6" ry="9.5" fill="${D}" transform="rotate(24 40.5 33)"/><circle cx="22" cy="29" r="1.8" fill="#fff" opacity=".9"/><circle cx="42" cy="29" r="1.8" fill="#fff" opacity=".9"/><path d="M28 46q4 2.6 8 0" stroke="${D}" stroke-width="1.6" fill="none" stroke-linecap="round"/>`;
  }
}
function avatar(seed, size){
  size = size || 40; seed = String(seed);
  if (window.AIM){ const h = AIM.logoFor(seed, size); if (h) return h; }   /* AI model logo for p_/b_ leaders */
  const li = leadIdx(seed), n = li >= 0 ? li : hash(seed), r = rngFor("av7" + seed);
  const kind = n % 4, sub = li >= 0 ? Math.floor(li / 4) : hash(seed + "s") % 8;
  const h1 = li >= 0 ? (li * 137.508 + 18) % 360 : hash(seed) % 360, h2 = (h1 + 28 + r() * 52) % 360, ang = Math.floor(r() * 360);
  const c1 = `hsl(${h1.toFixed(0)} 74% 60%)`, c2 = `hsl(${h2.toFixed(0)} 72% 34%)`, F = "#FFF7EC", W = "#FFFFFF", D = `hsl(${h2.toFixed(0)} 55% 15%)`, A = `hsl(${((h1 + 180) % 360).toFixed(0)} 85% 62%)`, id = "ax" + hash(seed);
  let body = "";
  if (kind === 0) body = mascot(sub, F, D, A, W);
  else if (kind === 1){
    const shp = sub % 4, o = ".14";
    const sh = shp === 0 ? `<circle cx="50" cy="14" r="28" fill="#fff" opacity="${o}"/>` : shp === 1 ? `<path d="M-4 52L52-4h20L-4 72z" fill="#fff" opacity="${o}"/>` : shp === 2 ? `<circle cx="32" cy="32" r="26" fill="none" stroke="#fff" stroke-width="5" opacity="${o}"/>` : `<path d="M0 64L64 64 64 20z" fill="#fff" opacity="${o}"/>`;
    const ini = iniOf(seed);
    body = sh + `<text x="32" y="41.5" text-anchor="middle" font-size="${ini.length > 1 ? 25 : 30}" font-weight="800" fill="#fff" font-family="Manrope,system-ui,sans-serif" letter-spacing="-1">${ini.replace(/&/g, "")}</text>`;
  } else if (kind === 2){
    let g; let on = 0; do { g = []; on = 0; for (let y = 0; y < 5; y++){ const row = []; for (let x = 0; x < 3; x++){ const v = r() > .46; row.push(v); on += v ? (x === 2 ? 1 : 2) : 0; } g.push(row); } } while (on < 9 || on > 19);
    const cs = 8.4, ox = 32 - 2.5 * cs; body = g.map((row, y) => row.map((v, x) => v ? [x, 4 - x].filter((q, i, a) => a.indexOf(q) === i).map(q => `<rect x="${(ox + q * cs + .6).toFixed(1)}" y="${(ox + y * cs + .6).toFixed(1)}" width="${cs - 1.2}" height="${cs - 1.2}" rx="2.2" fill="#fff" opacity=".94"/>`).join("") : "").join("")).join("");
  } else {
    const nb = 5, bw = 6.2, gap = 3.4, tot = nb * bw + (nb - 1) * gap, x0 = (64 - tot) / 2; let p = 30 + r() * 10; const up = r() > .35;
    body = `<path d="M8 50H56" stroke="#fff" stroke-width="1.2" opacity=".35"/>` + [...Array(nb)].map((_, i) => { const d = (up ? -1 : .2) * (2 + r() * 6) + (r() - .5) * 8; const o = p, c = p + d; p = c; const hi = Math.min(o, c) - 2 - r() * 5, lo = Math.max(o, c) + 2 + r() * 5, bull = c <= o, x = x0 + i * (bw + gap);
      return `<path d="M${(x + bw / 2).toFixed(1)} ${hi.toFixed(1)}V${lo.toFixed(1)}" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/><rect x="${x.toFixed(1)}" y="${Math.min(o, c).toFixed(1)}" width="${bw}" height="${Math.max(3, Math.abs(c - o)).toFixed(1)}" rx="1.6" fill="${bull ? "#fff" : A}"/>`; }).join("");
  }
  return `<svg class="px-avs" width="${size}" height="${size}" viewBox="0 0 64 64" style="border-radius:50%;display:block;flex-shrink:0" role="img" aria-label="Trader avatar"><defs><linearGradient id="${id}" gradientTransform="rotate(${ang} .5 .5)"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs><rect width="64" height="64" fill="url(#${id})"/><circle cx="${(10 + r() * 36).toFixed(0)}" cy="${(-6 + r() * 12).toFixed(0)}" r="${(20 + r() * 12).toFixed(0)}" fill="#fff" opacity=".11"/>${body}</svg>`;
}
ART.avatar = avatar;
window.TRADER_AVATAR = avatar;


/* ============================ SIMULATION ============================ */
/* v7.5 rules (shown to users as "Strict rules"): every bot started with START (10,000) USDT of its own balance; max 2% of its
   balance is risked per trade (stop-loss distance x size); max 10 open positions; leverage only 3x/5x/10x/20x (30x for
   Aggressive bots); margin never exceeds the free balance. Up/Down bots: 5-minute contracts, one at a time, 5-20 min pause. */
const KEY = "nt_sim_v3", FEE = .0001, START = 10000, MAXOPEN = 10, MAXRISK = .02, BIN_HOLD = 5 * MIN, ANCHOR = Date.UTC(2026, 10, 27);
const PFB = {BTC:67000, ETH:3300, SOL:160, BNB:600, XRP:.55, DOGE:.15, AVAX:35, LINK:15, XAU:2350, EUR:1.08};
const VOLH = {BTC:.0045, ETH:.006, SOL:.009, BNB:.005, XRP:.008, DOGE:.011, AVAX:.009, LINK:.009, XAU:.0018, EUR:.0006};
const baseOf = sym => sym.replace(/USDT$/, "").replace(/USD$/, "");
const TP = {
  scalper:{hold:[3 * MIN, 40 * MIN], gap:[2 * MIN, 8 * MIN], bgap:40 * MIN, sl:.0045, spd:.3, cap:6, mcap:.1},
  swing:{hold:[4 * HR, 36 * HR], gap:[25 * MIN, 90 * MIN], bgap:7 * HR, sl:.014, spd:.06, cap:5, mcap:.14},
  trend:{hold:[12 * HR, 72 * HR], gap:[60 * MIN, 180 * MIN], bgap:14 * HR, sl:.025, spd:.04, cap:4, mcap:.16}
};
const LEVS = {conservative:[3, 5, 10], balanced:[5, 10, 20], aggressive:[10, 20, 30]};
const ALLOWED = (l) => l.risk === "aggressive" ? [3, 5, 10, 20, 30] : [3, 5, 10, 20];
const profOf = l => { const t = l.sty || "swing", lv = (l.levs && l.levs.length ? l.levs : LEVS[l.risk] || LEVS.balanced).filter(x => ALLOWED(l).includes(x));
  return Object.assign({type:t}, TP[t] || TP.swing, {levs: lv.length ? lv : [5, 10]}); };
const MAJ = ["BTCUSDT", "ETHUSDT", "SOLUSDT", "BNBUSDT", "XRPUSDT"];
const pickSym = (l, rng) => { const k = rng(); if (l.bin) return k < .75 ? l.sym : ["BTCUSDT", "ETHUSDT"][Math.floor(rng() * 2)];
  if (!/USDT$/.test(l.sym)) return l.sym;
  if (k < .6) return l.sym; const ex = MAJ.filter(s => s !== l.sym); return ex[Math.floor(rng() * ex.length)]; };
const startT = l => Math.min(ANCHOR - ((l.o && l.o.days) || l.days || 90) * DAY, Date.now() - DAY);
/* growth of the bot's balance before the simulated 90-day window (deterministic) */
const priorPct = l => { const days = (l.o && l.o.days) || l.days || 0; if (days <= 92) return 0;
  return clamp(((l.o && l.o.roi[1]) || 10) * (.22 + hash01(l.id + "pr") * .18) * (days - 92) / 30, 8, 420); };

let ST = null, LD = [], BYID = {}, SER = {}, FB = {}, FBT = {}, PH = {}, dirty = false, lastSave = 0, booted = false, ready = false, readyCbs = [], watched = {}, lastCurve = 0, fresh = false;
const lsGet = () => { try { const v = JSON.parse(localStorage.getItem(KEY)); return v && v.v === 3 ? v : null; } catch { return null; } };
function save(force){
  if (!ST || (!dirty && !force)) return; const now = Date.now(); if (!force && now - lastSave < 15000) return; lastSave = now; dirty = false;
  const put = () => { try { localStorage.setItem(KEY, JSON.stringify(ST)); return true; } catch { return false; } };
  if (!put()){ Object.values(ST.T).forEach(t => { t.closed = t.closed.slice(0, 60); t.feed = t.feed.slice(0, 15); }); put(); }
}
addEventListener("pagehide", () => save(true)); document.addEventListener("visibilitychange", () => { if (document.hidden) save(true); });

const fmtPx = (sym, v) => { const p = window.M && M.get(sym); try { return M.fmtPx(p || {dp: v < 10 ? 4 : 2}, v); } catch { return v.toFixed(v < 10 ? 4 : 2); } };
function price(sym){
  const p = window.M && M.get(sym); if (p && p.price > 0){ FB[sym] = p.price; return p.price; }
  return FB[sym] || (FB[sym] = PFB[baseOf(sym)] || 100);
}
function walkFallback(now){   // symbols without a live feed (offline / blocked) keep a gentle random walk
  Object.keys(FB).forEach(s => { const p = window.M && M.get(s); if (p && p.price > 0) return; if (now - (FBT[s] || 0) < 1500) return; FBT[s] = now; FB[s] *= 1 + (Math.random() - .5) * (VOLH[baseOf(s)] || .006) * .05; });
}
function samplePH(now){ [...new Set(LD.map(l => l.sym).concat(MAJ))].forEach(s => { const a = PH[s] ||= [], p = price(s); a.push([now, p]); if (a.length > 90) a.shift(); }); }
const mom = sym => { const a = PH[sym]; return a && a.length > 8 ? a[a.length - 1][1] / a[0][1] - 1 : 0; };

/* ---- price history (backfill) ---- */
async function getK(sym, iv, st){
  const hosts = (window.CONFIG && CONFIG.BINANCE_REST) || ["https://data-api.binance.vision", "https://api.binance.com"], ord = [hosts.find(h => /vision/.test(h)) || hosts[1] || hosts[0], ...hosts];
  for (const h of ord){
    try { const c = new AbortController(), to = setTimeout(() => c.abort(), 6000);
      const r = await fetch(`${h}/api/v3/klines?symbol=${sym}&interval=${iv}&startTime=${Math.floor(st)}&limit=1000`, {signal: c.signal}); clearTimeout(to);
      if (!r.ok) continue; const a = await r.json(); if (!Array.isArray(a) || !a.length) continue;
      const ms = {"5m": 5 * MIN, "1h": HR, "4h": 4 * HR}[iv];
      return a.map(k => ({t:k[0], ms, o:+k[1], h:+k[2], l:+k[3], c:+k[4]}));
    } catch {}
  }
  return null;
}
function synth(sym, from, to){
  const P0 = price(sym), vol = VOLH[baseOf(sym)] || .006, r = rngFor("syn" + sym), n = Math.ceil((to - from) / HR) + 2, w = [0];
  for (let i = 1; i <= n; i++) w.push(w[i - 1] + (r() + r() + r() - 1.5) * 2 * vol);
  const last = w[n], out = []; for (let i = 0; i < n; i++){ const o = P0 * Math.exp(w[i] - last), c = P0 * Math.exp(w[i + 1] - last), x = vol * .5 * r(); out.push({t: to - (n - i) * HR, ms: HR, o, c, h: Math.max(o, c) * (1 + x), l: Math.min(o, c) * (1 - x)}); }
  return out;
}
async function loadSeries(syms, from){
  const now = Date.now();
  await Promise.all(syms.map(async sym => {
    let bars = null;
    if (/USDT$/.test(sym)){
      const parts = []; if (from < now - 41 * DAY) parts.push(["4h", from]); if (from < now - 3 * DAY) parts.push(["1h", Math.max(from, now - 41 * DAY)]); parts.push(["5m", Math.max(from, now - 3 * DAY)]);
      const res = await Promise.all(parts.map(([iv, st]) => getK(sym, iv, st)));
      if (res.every(Boolean)){ bars = []; res.forEach((b, i) => { const nx = res[i + 1], cut = nx ? nx[0].t : Infinity; b.forEach(x => { if (x.t + x.ms <= cut) bars.push(x); }); }); }
    }
    SER[sym] = bars && bars.length > 5 ? bars : synth(sym, from, now);
  }));
}
function pxAt(sym, t){
  const s = SER[sym]; if (!s || !s.length) return price(sym);
  const L = s.length - 1; if (t >= s[L].t + s[L].ms) return s[L].c; if (t <= s[0].t) return s[0].o;
  let lo = 0, hi = L; while (lo < hi){ const m = (lo + hi + 1) >> 1; if (s[m].t <= t) lo = m; else hi = m - 1; }
  const b = s[lo], f = Math.min(1, (t - b.t) / b.ms), base = b.o + (b.c - b.o) * f, nz = (hash01(sym + Math.floor(t / MIN)) - .5) * (b.h - b.l) * .5 * Math.sin(Math.PI * f);
  return clamp(base + nz, b.l, b.h);
}

/* ---- per-trader state ---- */
function newTr(l, now){
  const days = Math.min(90, l.o.days), e0 = r2(START * (1 + priorPct(l) / 100)), d0 = Math.floor((now - 92 * DAY) / DAY) * DAY;
  return {id:l.id, e0, k:1, t0: now - days * DAY, d0, dn:[], dw:[], dp:[], eq0:d0, eq:[], cum:0, open:[], closed:[], feed:[], nextAt:0, f:o_f(l), lastT:now, fa:0, lc:0};
}
const o_f = l => (l.o && l.o.f) || 0;
const eqOf = tr => tr.e0 + tr.cum;
const usedM = tr => tr.open.reduce((a, p) => a + p.margin, 0);
const dIdx = (tr, t) => Math.max(0, Math.floor((t - tr.d0) / DAY));
function addAgg(tr, t, pnl){ const i = dIdx(tr, t); while (tr.dn.length <= i){ tr.dn.push(0); tr.dw.push(0); tr.dp.push(0); } tr.dn[i]++; if (pnl > 0) tr.dw[i]++; tr.dp[i] = r2(tr.dp[i] + pnl); }
function trim(tr){ if (tr.dn.length > 130){ tr.dn.splice(0, 30); tr.dw.splice(0, 30); tr.dp.splice(0, 30); tr.eq.splice(0, 360); tr.d0 += 30 * DAY; tr.eq0 += 30 * DAY; } }
const sideTxt = p => p.bin ? (p.long ? "UP" : "DOWN") : (p.long ? "Long" : "Short");
function feedOpen(p){ return {t:p.t, tp:"o", sym:p.sym, txt: p.bin ? `Bought ${sideTxt(p)} ${p.sym}, ${r2(p.margin)} USDT, 5m` : `Opened ${sideTxt(p)} ${p.sym} ${p.lev}x at ${fmtPx(p.sym, p.entry)}`}; }
function feedClose(c){ return {t:c.ct, tp:"c", sym:c.sym, pnl:c.pnl, txt: c.bin ? `${c.sym} ${sideTxt(c)} ${c.pnl > 0 ? "won" : "lost"} ${c.pnl >= 0 ? "+" : "-"}${Math.abs(c.pnl).toFixed(2)} USDT` : `Closed ${sideTxt(c)} ${c.sym} ${c.lev}x at ${fmtPx(c.sym, c.exit)}, ${c.pnl >= 0 ? "+" : "-"}${Math.abs(c.roi).toFixed(Math.abs(c.roi) < 1 ? 2 : 1)}% ROI`}; }
const mkClosed = e => { const roi = e.margin ? e.pnl / e.margin * 100 : 0; return {id:e.id, sym:e.sym, long:e.long, lev:e.lev, entry:r6(e.entry), exit:r6(e.exit), margin:r2(e.margin), t:e.t, ct:e.ct, pnl:r2(e.pnl), roi:r2(roi), bin:e.bin || 0, pay:e.pay || 0}; };
/* margin of a new perp position: risk (stop distance x size) <= 2% of balance, <= mcap of balance, <= free balance */
function marginFor(l, tr, eq, lev, slP, rn, k){
  const pr = profOf(l), risk = Math.min(MAXRISK, (.008 + .012 * rn) * clamp(k || 1, .3, 2.5));
  let m = risk * eq / (lev * slP); m = Math.min(m, eq * pr.mcap * (.75 + .5 * ((rn * 53) % 1)));
  return Math.max(0, Math.min(m, (eq - usedM(tr)) * .95));
}
const binStake = (eq, rn, k) => { const st = [5, 10, 15, 20, 25, 30, 40, 50, 75, 100, 150, 200, 250, 300, 400, 500], tgt = Math.min(eq * MAXRISK, eq * .0012 * (.5 + rn) * clamp(k || 1, .2, 6));
  let s = st[0]; st.forEach(x => { if (x <= eq * MAXRISK && Math.abs(x - tgt) < Math.abs(s - tgt)) s = x; }); return s; };
const binGap = r => (5 + 15 * r) * MIN;

/* hindsight generator over a real price path: sides are chosen so the win rate matches the trader's profile; exits respect SL/TP */
function genRange(l, tr, from, to){
  const pr = profOf(l), o = l.o, bin = l.bin, rng = rngFor("g" + l.id + Math.floor(from / MIN)), wr = clamp(o.wr / 100, .4, .9), eq = tr.e0;
  const rr = wr >= .7 ? 1 : wr >= .62 ? 1.12 : wr >= .55 ? 1.35 : 1.8, ev = [], tail = [];
  let t = from + rng() * (bin ? binGap(1) : pr.bgap);
  while (t < to){
    const hold = bin ? BIN_HOLD : pr.hold[0] + rng() * (pr.hold[1] - pr.hold[0]), ct = t + hold, sym = pickSym(l, rng), p0 = pxAt(sym, t);
    if (ct > to){ if (tail.length < (bin ? 1 : pr.cap)) tail.push({t, hold, sym, p0, rn: rng()}); if (bin) break; }
    else {
      const p1 = pxAt(sym, ct), r = p1 / p0 - 1, win = rng() < wr, long = r === 0 ? rng() > .5 : (r > 0) === win, lev = bin ? 1 : pr.levs[Math.floor(rng() * pr.levs.length)];
      if (bin){ const margin = binStake(eq, rng(), 1), pnl = win ? margin * l.pay / 100 : -margin;
        ev.push({id:"h" + ev.length + t, sym, long, lev, entry:p0, exit:p1, margin, t, ct, pnl, bin:1, pay:l.pay}); }
      else {
        const slP = pr.sl * (.7 + .6 * rng()), margin = marginFor(l, {open:[]}, eq, lev, slP, rng(), 1), dir = long ? 1 : -1;
        let ret = Math.abs(r) * (win ? rr : -1); ret = win ? Math.min(ret, slP * rr * 1.6) : Math.max(ret, -slP);
        if (Math.abs(ret) < .0004) ret = win ? .0004 + rng() * .0012 : -(.0004 + rng() * .0012);
        const pnl = margin * lev * ret - margin * lev * FEE;
        ev.push({id:"h" + ev.length + t, sym, long, lev, entry:p0, exit:p0 * (1 + dir * ret), margin, t, ct, pnl, bin:0, slP});
      }
    }
    t = bin ? ct + binGap(rng()) : t + Math.max(2 * MIN, -Math.log(1 - rng()) * pr.bgap);
  }
  return {ev, tail};
}
/* scale a backfilled trade (k = how hard the bot pushes its risk), still capped by the 2% / margin rules */
function scaleEv(l, tr, e, k){
  if (e.bin){ const m = binStake(tr.e0, hash01(e.id), k), f = m / e.margin; e.margin = m; e.pnl *= f; return; }
  const pr = profOf(l), cap = Math.min(tr.e0 * pr.mcap * 1.2, MAXRISK * tr.e0 / (e.lev * (e.slP || pr.sl))), m = Math.min(e.margin * k, cap), f = m / e.margin; e.margin = m; e.pnl *= f;
}
function applyEvs(tr, evs, now){
  evs.sort((a, b) => a.ct - b.ct); let cum = tr.cum, p = 0, bt = tr.eq0 + tr.eq.length * EQS;
  while (bt <= now){ while (p < evs.length && evs[p].ct < bt) cum += evs[p++].pnl; tr.eq.push(Math.round(cum)); bt += EQS; }
  while (p < evs.length) cum += evs[p++].pnl; tr.cum = cum;
  evs.forEach(e => addAgg(tr, e.ct, e.pnl));
  tr.closed = evs.slice(-CLOSED_CAP).reverse().map(mkClosed).concat(tr.closed).slice(0, CLOSED_CAP);
  if (evs.length) tr.lc = Math.max(tr.lc || 0, evs[evs.length - 1].ct);
  const fd = []; evs.slice(-8).forEach(e => { const c = mkClosed(e); fd.push(feedClose(c), feedOpen({t:e.t, bin:e.bin, long:e.long, sym:e.sym, lev:e.lev, entry:e.entry, margin:e.margin, maxT:e.ct})); });
  tr.feed = fd.concat(tr.feed).sort((a, b) => b.t - a.t).slice(0, FEED_CAP);
}
function mkOpen(l, tr, t, hold, sym, p0, rn, k){
  const pr = profOf(l), bin = l.bin, lev = bin ? 1 : pr.levs[Math.floor(rn * pr.levs.length)], long = rn > .42, eq = eqOf(tr);
  const wr = clamp(l.o.wr / 100, .45, .85), slP = pr.sl * (.7 + .6 * ((rn * 31) % 1)), tpP = Math.max(slP * .3, slP * (1 - wr) / wr * 1.15), dir = long ? 1 : -1;
  const margin = bin ? binStake(eq, rn, tr.k || k) : marginFor(l, tr, eq, lev, slP, (rn * 7) % 1, tr.k || k);
  return {id:U.uid(), sym, long, lev, entry:p0, margin:r2(margin), t, maxT:t + (bin ? BIN_HOLD : hold), bin:bin ? 1 : 0, pay:l.pay, tp: r6(p0 * (1 + dir * tpP)), sl: r6(p0 * (1 - dir * slP))};
}
async function boot(){
  if (booted) return; booted = true;
  LD = window.SIMLEADS || []; LD.forEach(l => { if (!l.o) l.o = {roi:l.roi.slice(), pnl30:l.pnl30, wr:l.wr, mdd:l.mdd, aum:l.aum, f:l.f, days:l.days}; BYID[l.id] = l; });
  const saved = lsGet(); fresh = !saved; ST = saved || {v:3, T:{}};
  try { localStorage.removeItem("nt_sim_v2"); } catch {}
  const now = Date.now(); for (let i = 0; i < 30 && !(window.M && M.get("BTCUSDT") && M.get("BTCUSDT").price > 0); i++) await new Promise(r => setTimeout(r, 300));
  const missing = LD.filter(l => !ST.T[l.id]), catchup = LD.filter(l => ST.T[l.id] && now - ST.T[l.id].lastT > 10 * MIN);
  if (missing.length || catchup.length){
    const from = missing.length ? now - 92 * DAY : Math.min(...catchup.map(l => ST.T[l.id].lastT)) - HR, syms = new Set();
    missing.concat(catchup).forEach(l => { syms.add(l.sym); if (!l.bin && /USDT$/.test(l.sym)) MAJ.forEach(s => syms.add(s)); if (l.bin){ syms.add("BTCUSDT"); syms.add("ETHUSDT"); } });
    await loadSeries([...syms], from);
  }
  const t1 = Date.now();
  missing.forEach(l => { try {
    const tr = newTr(l, t1), from = t1 - Math.min(90, l.o.days) * DAY, g = genRange(l, tr, from, t1), wd = Math.min(30, l.o.days);
    const raw = g.ev.filter(e => e.ct > t1 - wd * DAY).reduce((a, e) => a + e.pnl, 0) / tr.e0 * 100, tgt = l.o.roi[1] * wd / 30;
    tr.k = raw > .05 && tgt > 0 ? clamp(tgt / raw, .2, l.bin ? 6 : 2.5) : 1; g.ev.forEach(e => scaleEv(l, tr, e, tr.k));
    applyEvs(tr, g.ev, t1); g.tail.forEach(x => tr.open.push(mkOpen(l, tr, x.t, x.hold, x.sym, x.p0, x.rn)));
    tr.nextAt = l.bin ? Math.max(t1 + 20e3, (tr.lc || t1) + binGap(Math.random())) : t1 + 20e3 + Math.random() * 120e3; ST.T[l.id] = tr;
  } catch (e) { console.warn("sim backfill", l.id, e); } });
  catchup.forEach(l => { try {
    const tr = ST.T[l.id]; const stale = tr.open.filter(p => p.maxT <= t1); tr.open = tr.open.filter(p => p.maxT > t1);
    const evs = stale.map(p => { const ex = pxAt(p.sym, p.maxT), s = p.long ? 1 : -1, ret = p.bin ? 0 : clamp((ex / p.entry - 1) * s, -Math.abs(p.sl / p.entry - 1), Math.abs(p.tp / p.entry - 1)), win = p.bin ? (ex - p.entry) * s > 0 : ret > 0;
      return {id:p.id, sym:p.sym, long:p.long, lev:p.lev, entry:p.entry, exit: p.bin ? ex : p.entry * (1 + s * ret), margin:p.margin, t:p.t, ct:p.maxT, bin:p.bin, pay:p.pay, pnl: p.bin ? (win ? p.margin * p.pay / 100 : -p.margin) : p.margin * p.lev * ret - p.margin * p.lev * FEE}; });
    const lastC = evs.reduce((a, e) => Math.max(a, e.ct), tr.lc || 0), g = genRange(l, tr, l.bin ? Math.max(tr.lastT, lastC) : tr.lastT, t1); g.ev.forEach(e => scaleEv(l, tr, e, tr.k));
    applyEvs(tr, evs.concat(g.ev), t1); const cap = l.bin ? 1 : Math.min(MAXOPEN, profOf(l).cap); g.tail.forEach(x => { if (tr.open.length < cap) tr.open.push(mkOpen(l, tr, x.t, x.hold, x.sym, x.p0, x.rn)); });
    tr.lastT = t1; tr.nextAt = l.bin ? Math.max(t1 + 15e3, (tr.lc || t1) + binGap(Math.random())) : t1 + 15e3 + Math.random() * 90e3; trim(tr);
  } catch (e) { console.warn("sim catchup", l.id, e); } });
  /* a fresh simulation replaces every bot position, so mirrored copies start clean (their realized PnL stays) */
  if (fresh && window.COPYX){ try { const st = COPYX.cstate(); st.active.forEach(c => { if (c.mir) c.mir.open = []; }); COPYX.save(); } catch {} }
  dirty = true; save(true); SER = {};
  ready = true; refresh(); readyCbs.splice(0).forEach(f => { try { f(); } catch {} }); emit("ready");
}

/* ---- stats ---- */
const PERD = [7, 30, 90, 180, 0];
const markOf = p => price(p.sym);
function pnlOf(p, mark){
  mark = mark || markOf(p); const s = p.long ? 1 : -1, d = (mark / p.entry - 1) * s;
  if (p.bin) return {pnl: 0, roi: 0};
  return {pnl: p.margin * p.lev * d - p.margin * p.lev * FEE, roi: p.lev * d * 100};
}
const unreal = tr => tr.open.reduce((a, p) => a + pnlOf(p).pnl, 0);
/* smooth, deterministic intraday wobble of the balance (open positions moving with the market), in USDT */
function wob(id, t, amp){
  const vn = (sc, k) => { const x = t / sc, i = Math.floor(x), f = x - i, s = f * f * (3 - 2 * f), a = hash01(id + k + i) - .5, b = hash01(id + k + (i + 1)) - .5; return a + (b - a) * s; };
  return amp * (vn(95 * MIN, "w1") * 1.1 + vn(7 * HR, "w2") * .8 + vn(31 * MIN, "w3") * .45);
}
const wobAmp = (l, eq) => eq * (l.bin ? .0035 : l.risk === "aggressive" ? .0075 : l.risk === "conservative" ? .0032 : .005);
/* balance (USDT) of a bot at time t: before the simulated window it grows from START along a gentle path */
function eqAt(l, tr, t, now){
  const st = startT(l), s0 = Math.max(tr.t0, tr.eq0), e0x = tr.e0 + (tr.eq0 > tr.t0 && tr.eq.length ? tr.eq[0] : 0);
  if (t <= st) return START;
  if (t < s0){ const f = (t - st) / Math.max(1, s0 - st), base = START + (e0x - START) * (f * .7 + .3 * f * f), dip = Math.sin(f * Math.PI) * (e0x - START) * .08 * (hash01(l.id + "dp") - .3);
    return base + dip + wob(l.id, t, wobAmp(l, base) * 1.6) * Math.min(1, f * 20); }
  const len = tr.eq.length; if (!len || t >= now - 1000) return eqOf(tr) + unreal(tr);
  const x = (t - tr.eq0) / EQS, i = clamp(Math.floor(x), 0, len - 1), f = clamp(x - i, 0, 1), a = tr.eq[i], b = i + 1 < len ? tr.eq[i + 1] : tr.cum + unreal(tr);
  const v = tr.e0 + a + (b - a) * f, taper = Math.min(1, (now - t) / (3 * HR));
  return v + wob(l.id, t, wobAmp(l, v)) * taper;
}
function stats(id, per){
  const tr = ST && ST.T[id], l = BYID[id]; if (!tr || !l) return null; per = per == null ? 1 : per;
  const now = Date.now(), len = tr.eq.length; if (!len) return null;
  const end = eqOf(tr) + unreal(tr), st = per === 4 ? startT(l) : Math.max(now - PERD[per] * DAY, startT(l)), base = per === 4 ? START : eqAt(l, tr, st, now);
  const N = 72; let peak = base, mdd = 0; for (let i = 0; i <= N; i++){ const v = i === N ? end : eqAt(l, tr, st + (now - st) * i / N, now); if (v > peak) peak = v; mdd = Math.max(mdd, (peak - v) / peak * 100); }
  let n = 0, w = 0; for (let d = dIdx(tr, Math.max(st, tr.t0)); d < tr.dn.length; d++){ n += tr.dn[d]; w += tr.dw[d]; }
  const spanD = Math.max(1, (now - Math.max(st, tr.t0)) / DAY);
  return {roi: (end - base) / base * 100, pnl: end - base, wr: n ? w / n * 100 : l.o.wr, mdd: Math.min(99, mdd), n, tpd: n / spanD, f: tr.f, aum: l.o.aum, e0: tr.e0, eq: end, base, start: st};
}
/* ROI curve points {t, roi, pnl, eq} over a period; small realistic ups and downs between trades */
function series(id, per, n){
  const tr = ST && ST.T[id], l = BYID[id]; if (!tr || !l || !tr.eq.length) return null; n = n || 36;
  const now = Date.now(), st = per === 4 ? startT(l) : Math.max(now - PERD[per] * DAY, startT(l)), base = per === 4 ? START : eqAt(l, tr, st, now), out = [];
  for (let i = 0; i < n; i++){ const t = st + (now - st) * i / (n - 1), e = i === 0 ? base : eqAt(l, tr, t, now); out.push({t, eq: e, pnl: e - base, roi: (e - base) / base * 100}); }
  return out;
}
function curve(id, per, n){ const s = series(id, per, n); return s ? s.map(x => x.roi) : null; }
function refresh(){
  if (!ST) return;
  LD.forEach(l => { const s = [0, 1, 2].map(p => stats(l.id, p)); if (!s[0]) return;
    l.roi = s.map(x => +x.roi.toFixed(2)); l.pnl30 = Math.round(s[1].pnl); l.wr = +s[1].wr.toFixed(1); l.mdd = +s[1].mdd.toFixed(2); l.aum = Math.round(s[1].aum); l.f = s[1].f; });
  (window.COPY_LEADERS || []).forEach(x => { const l = BYID[x.id]; if (l){ x.roi = l.roi[1]; x.pnl30 = l.pnl30; x.aum = l.aum; x.wr = l.wr; x.f = l.f; } });
}

/* ---- live loop ---- */
const L_ = {};
function on(ev, f){ (L_[ev] ||= []).push(f); return () => { L_[ev] = L_[ev].filter(x => x !== f); }; }
function emit(ev, a, b){ (L_[ev] || []).slice().forEach(f => { try { f(a, b); } catch (e) { console.warn(e); } }); }
function closeLive(l, tr, p, mark, why, now){
  const bin = !!p.bin, s = p.long ? 1 : -1; let pnl;
  if (bin){ const win = (mark - p.entry) * s > 0; pnl = win ? p.margin * p.pay / 100 : -p.margin; } else pnl = pnlOf(p, mark).pnl;
  tr.open = tr.open.filter(x => x.id !== p.id); tr.cum += pnl; addAgg(tr, now, pnl); tr.lc = now;
  if (bin) tr.nextAt = now + binGap(Math.random());
  const c = mkClosed({id:p.id, sym:p.sym, long:p.long, lev:p.lev, entry:p.entry, exit:mark, margin:p.margin, t:p.t, ct:now, pnl, bin:p.bin, pay:p.pay}); c.why = why;
  tr.closed.unshift(c); tr.closed.length = Math.min(tr.closed.length, CLOSED_CAP); tr.feed.unshift(feedClose(c)); tr.feed.length = Math.min(tr.feed.length, FEED_CAP);
  dirty = true; emit("close", l.id, Object.assign({}, p, {exit: mark, ct: now, pnl, roi: c.roi, why}));
}
function openLive(l, tr, now, hot){
  const pr = profOf(l), sym = pickSym(l, Math.random), px = price(sym); if (!(px > 0)) return;
  const m = mom(sym), t = pr.type; let long;
  if (t === "trend") long = Math.random() < .65 ? m >= 0 : m < 0; else if (t === "scalper") long = Math.random() < .55 ? m < 0 : m >= 0; else long = Math.random() < .55;
  const hold = l.bin ? BIN_HOLD : Math.max(hot ? 45e3 : 60e3, (pr.hold[0] + Math.random() * (pr.hold[1] - pr.hold[0])) * (hot ? pr.spd : 1));
  const p = mkOpen(l, tr, now, hold, sym, px, Math.random(), tr.k); p.long = long;
  if (!l.bin){ const eq = eqOf(tr), dir = long ? 1 : -1, wr = clamp(l.o.wr / 100, .45, .85), slP = pr.sl * (.7 + .6 * Math.random()); p.sl = r6(px * (1 - dir * slP)); p.tp = r6(px * (1 + dir * Math.max(slP * .3, slP * (1 - wr) / wr * 1.15)));
    p.margin = r2(marginFor(l, tr, eq, p.lev, slP, Math.random(), tr.k)); if (!(p.margin >= eq * .004)) return; }   /* not enough free balance: skip this signal */
  tr.open.push(p); tr.feed.unshift(feedOpen(p)); tr.feed.length = Math.min(tr.feed.length, FEED_CAP); dirty = true; emit("open", l.id, p);
}
let tickN = 0;
function tick(){
  if (!ready || !ST) return; const now = Date.now(); tickN++; walkFallback(now); if (tickN % 10 === 1) samplePH(now);
  LD.forEach(l => { const tr = ST.T[l.id]; if (!tr) return; const hot = (watched[l.id] || 0) > now, pr = profOf(l);
    if (tr.eq0 + tr.eq.length * EQS <= now){ tr.eq.push(Math.round(tr.cum)); trim(tr); dirty = true; }
    tr.open.slice().forEach(p => { const mark = markOf(p); if (!(mark > 0)) return; const s = p.long ? 1 : -1;
      if (now >= p.maxT) return closeLive(l, tr, p, mark, p.bin ? "Expired" : "Time", now);
      if (!p.bin){ if ((mark - p.tp) * s >= 0) return closeLive(l, tr, p, mark, "Take profit", now); if ((mark - p.sl) * s <= 0) return closeLive(l, tr, p, mark, "Stop loss", now); } });
    if (l.bin){ if (!tr.open.length && now >= tr.nextAt){ openLive(l, tr, now, hot); tr.nextAt = now + BIN_HOLD + 10 * MIN; } }
    else { const cap = Math.min(MAXOPEN, pr.cap + (hot ? 2 : 0));
      if (now >= tr.nextAt){ if (tr.open.length < cap) openLive(l, tr, now, hot); const g = hot ? [20e3, 90e3] : pr.gap; tr.nextAt = now + g[0] + Math.random() * (g[1] - g[0]); } }
    if (now - tr.fa > 25e3){ tr.fa = now + Math.random() * 20e3; const r30 = (l.roi[1] || 0); if (Math.random() < .6) tr.f = clamp(tr.f + (Math.random() < .52 + clamp(r30 / 300, -.1, .15) ? 1 : -1), 20, 1e7); dirty = true; }
    tr.lastT = now; });
  try { userTriggers(); } catch (e) { console.warn(e); }
  if (now - lastCurve > 5000){ lastCurve = now; try { mirrorCurve(now); } catch (e) { console.warn(e); } if (tickN % 3 === 0){ refresh(); emit("refresh"); } }
  save();
}
U.bus.on("sec", tick);

/* ============================ COPY MIRRORING ============================ */
/* the copier gets the same trade, sized to their amount: fixed ratio (default 1x) = bot margin x (your amount / bot balance) */
function userMargin(c, tr, p){
  let um = c.sizing === "ratio" ? p.margin * c.modeVal * (c.amt / Math.max(1, eqOf(tr))) : c.modeVal;
  if (c.maxOrder > 0) um = Math.min(um, c.maxOrder);
  const m = c.mir, used = m.open.reduce((a, x) => a + x.m, 0), free = c.amt + m.realized - used;
  if (um < 1 && free >= 1) um = 1;   /* minimum order 1 USDT */
  return Math.min(um, free);
}
on("open", (tid, p) => { const X = window.COPYX; if (!X) return; const tr = ST.T[tid];
  X.cstate().active.forEach(c => { if (c.lid !== tid || !c.mir) return; if (c.mir.open.length >= MAXOPEN) return; const um = userMargin(c, tr, p); if (!(um >= 1)) return;
    c.mir.open.push({pid:p.id, m:r2(um), sym:p.sym, long:p.long, lev:p.lev, entry:p.entry, t:p.t, bin:p.bin}); dirty = true; X.save(); }); });
on("close", (tid, p) => { const X = window.COPYX; if (!X) return;
  X.cstate().active.forEach(c => { if (c.lid !== tid || !c.mir) return; const i = c.mir.open.findIndex(x => x.pid === p.id); if (i < 0) return; const o = c.mir.open.splice(i, 1)[0], pnl = o.m * (p.pnl / p.margin);
    c.mir.realized += pnl; c.mir.closed.unshift({sym:o.sym, long:o.long, lev:o.lev, entry:o.entry, exit:p.exit, m:o.m, pnl:r2(pnl), t:o.t, ct:p.ct, bin:o.bin}); c.mir.closed.length = Math.min(c.mir.closed.length, 40); X.save(); }); });
/* manual close / user TP-SL of a mirrored Perp position (v7.1). Up/Down copies always run to expiry (no early sell). */
function mirEst(cid, pid){ const X = window.COPYX; if (!X) return 0; const c = X.cstate().active.find(x => x.id === cid), o = c && c.mir && c.mir.open.find(x => x.pid === pid); if (!o) return 0;
  const mark = price(o.sym), s = o.long ? 1 : -1, tp = ST && ST.T[c.lid] && ST.T[c.lid].open.find(x => x.id === pid);
  if (o.bin){ const win = (mark - o.entry) * s > 0, pay = tp ? tp.pay : 85; return win ? o.m * pay / 100 : -o.m; }
  return o.m * o.lev * ((mark / o.entry - 1) * s) - o.m * o.lev * FEE; }
function closeMirPos(cid, pid, why){ const X = window.COPYX; if (!X) return null; const c = X.cstate().active.find(x => x.id === cid), i = c && c.mir ? c.mir.open.findIndex(x => x.pid === pid) : -1; if (i < 0) return null;
  const o = c.mir.open[i]; if (o.bin) return null; const pnl = r2(mirEst(cid, pid)), mark = price(o.sym); c.mir.open.splice(i, 1); c.mir.realized += pnl;
  c.mir.closed.unshift({sym:o.sym, long:o.long, lev:o.lev, entry:o.entry, exit:mark, m:o.m, pnl, t:o.t, ct:Date.now(), bin:o.bin, why:why || "Manual"}); c.mir.closed.length = Math.min(c.mir.closed.length, 40); dirty = true; X.save(); return {pnl}; }
function userTriggers(){ const X = window.COPYX; if (!X) return; X.cstate().active.forEach(c => { if (!c.mir) return; c.mir.open.slice().forEach(o => { if (o.bin || !(o.utp || o.usl)) return; const mark = price(o.sym), s = o.long ? 1 : -1;
  const hitTp = o.utp && (mark - o.utp) * s >= 0, hitSl = o.usl && (mark - o.usl) * s <= 0; if (!hitTp && !hitSl) return; const r = closeMirPos(c.id, o.pid, hitTp ? "Take profit" : "Stop loss");
  if (r && U.store && U.store.notify) U.store.notify("Copy position closed", `${c.name}: ${o.sym} ${hitTp ? "take-profit" : "stop-loss"} ${r.pnl >= 0 ? "+" : "-"}${Math.abs(r.pnl).toFixed(2)} USDT`, r.pnl >= 0 ? "ok" : "bad"); }); }); }
function mirrorPct(c){
  const m = c.mir, tr = ST && ST.T[c.lid]; let un = 0;
  if (tr) m.open.forEach(o => { const p = tr.open.find(x => x.id === o.pid); if (p && !p.bin) un += o.m * pnlOf(p).pnl / p.margin; });
  return c.amt > 0 ? (m.realized + un) / c.amt * 100 : 0;
}
function mirrorCurve(now){ const X = window.COPYX; if (!X) return; X.cstate().active.forEach(c => { if (!c.mir) return; const a = c.mir.curve ||= []; a.push([now, +mirrorPct(c).toFixed(3)]); if (a.length > 360){ const k = []; a.forEach((x, i) => { if (i % 2 === 0 || i === a.length - 1) k.push(x); }); c.mir.curve = k; } }); }
function copyPct(c, t){
  if (!c.mir || !ST) return null; const now = Date.now(); t = t == null ? now : t; if (t >= now - 2500) return clamp(mirrorPct(c), -95, 1000);
  const a = c.mir.curve || []; if (!a.length || t <= c.since) return 0; if (t <= a[0][0]) return a[0][1] * Math.max(0, (t - c.since) / Math.max(1, a[0][0] - c.since));
  let lo = 0, hi = a.length - 1; if (t >= a[hi][0]) return a[hi][1]; while (lo < hi - 1){ const m = (lo + hi) >> 1; if (a[m][0] <= t) lo = m; else hi = m; }
  return a[lo][1] + (a[hi][1] - a[lo][1]) * (t - a[lo][0]) / Math.max(1, a[hi][0] - a[lo][0]);
}
const newMir = () => ({open:[], closed:[], realized:0, curve:[]});
/* the copy has a live Up/Down trade (stop copying waits for it to expire) */
const liveBin = c => !!(c && c.mir && c.mir.open.some(o => o.bin));

/* ============================ PUBLIC API ============================ */
window.SIM = {
  boot, on, stats, curve, series, refresh, copyPct, newMir, price, pnlOf, fmtPx, closeMirPos, mirEst, liveBin,
  START, RULES: {maxRisk: MAXRISK * 100, maxOpen: MAXOPEN, levs: [3, 5, 10, 20], aggrLev: 30, binHold: 5, binGap: [5, 20]},
  equity(id){ const tr = ST && ST.T[id]; return tr ? eqOf(tr) + unreal(tr) : null; },
  freeBal(id){ const tr = ST && ST.T[id]; return tr ? Math.max(0, eqOf(tr) - usedM(tr)) : null; },
  get ready(){ return ready; }, get started(){ return booted; },
  whenReady(cb, ms){ if (ready) return cb(); let done = false; const f = () => { if (!done){ done = true; cb(); } }; readyCbs.push(f); setTimeout(f, ms || 4500); boot(); },
  open(id){ const tr = ST && ST.T[id]; return tr ? tr.open.map(p => Object.assign({mark: markOf(p), size: p.margin * p.lev / p.entry, notional: p.bin ? p.margin : p.margin * p.lev}, p)).sort((a, b) => b.t - a.t) : null; },
  closed(id, n){ const tr = ST && ST.T[id]; return tr ? tr.closed.slice(0, n || 30) : null; },
  feed(id, n){ const tr = ST && ST.T[id]; return tr ? tr.feed.slice(0, n || 20) : null; },
  watch(id){ const now = Date.now(); const was = (watched[id] || 0) > now; watched[id] = now + 3 * MIN; const tr = ST && ST.T[id], l = BYID[id]; if (was || !tr) return;
    if (l && l.bin){ if (!tr.open.length) tr.nextAt = Math.max((tr.lc || 0) + 5 * MIN, Math.min(tr.nextAt, now + 6e3 + Math.random() * 14e3)); }
    else tr.nextAt = Math.min(tr.nextAt, now + 6e3 + Math.random() * 14e3); },
  mirror(c){ return c.mir || null; }, _st(){ return ST; },
  reset(){ try { localStorage.removeItem(KEY); } catch {} }
};
setTimeout(boot, 2500);

/* the copy page waits (briefly) for the simulation, so the first list render already uses simulated data */
(function wrap(){
  if (!window.Pages || !Pages.copy || Pages.copy.__sim) return; const orig = Pages.copy;
  Pages.copy = function(){ const pg = orig.apply(this, arguments), m = pg.mount; let gone = false, un = pg.unmount;
    pg.mount = function(r){ const self = this; SIM.whenReady(() => { if (gone || !r.isConnected) return; m.call(self, r); }, 5000); };
    pg.unmount = function(){ gone = true; return un && un.apply(this, arguments); };
    return pg; };
  Pages.copy.__sim = 1;
})();
})();
