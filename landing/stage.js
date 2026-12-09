/* NovaTrade landing: phone "motion screens" runtime.
   A screen is drawn on a fixed 360 x 804 stage (44px status-bar strip + 760px app, the same size as the real app at 360 wide)
   and the whole stage is scaled to the phone, so nothing inside is ever cropped or zoomed.
   Screens register with NT.def(key, {title, dur, html(), run(S)}) — see the s-*.js files. */
{
const NT = window.NT = window.NT || {};
NT.W = 360; NT.H = 804; NT.SB = 44;
NT.screens = NT.screens || {};
NT.def = (k, d) => { NT.screens[k] = d; document.querySelectorAll(`.nt-phone[data-screen="${k}"]`).forEach(el => el.__ntp && el.__ntp.boot()); };
const reduce = () => { try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; } };

/* ---------- small helpers shared by every screen ---------- */
const P = {
  home: '<path d="M3 10.2 12 3l9 7.2V20a1 1 0 0 1-1 1h-5.5v-6h-5v6H4a1 1 0 0 1-1-1z"/>',
  mkt: '<path d="M3 17.5 9 11l4 4 8-8.5"/><path d="M15.5 6.5H21V12"/>',
  updown: '<path d="M8 20V5"/><path d="M4 9l4-4 4 4"/><path d="M16 4v15"/><path d="M12 15l4 4 4-4"/>',
  fut: '<path d="M5 3h10l4 4v14H5z"/><path d="M8.5 9h7M8.5 12.5h4"/><path d="m16 14.5 2.5 2.5-2.5 2.5-2.5-2.5z" fill="currentColor"/>',
  asset: '<rect x="3" y="6" width="18" height="14" rx="2"/><path d="M3 10h18"/><path d="m15.5 13 2 2-2 2-2-2z" fill="currentColor"/><path d="M7 6V4.5h10V6"/>',
  bell: '<path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"/>',
  candle: '<path d="M7 3v4M7 17v4M17 3v6M17 19v2"/><rect x="5" y="7" width="4" height="10" rx="1"/><rect x="15" y="9" width="4" height="10" rx="1"/>',
  chev: '<path d="m6 9 6 6 6-6"/>', chevr: '<path d="m9 18 6-6-6-6"/>', close: '<path d="M18 6 6 18M6 6l12 12"/>',
  ruler: '<path d="M3 17 17 3l4 4L7 21z"/><path d="m7 13 2 2M10 10l2 2M13 7l2 2"/>', pen: '<path d="m3 21 3.8-1 11.4-11.4a2 2 0 0 0-2.8-2.8L4 17.2z"/><path d="m14 7 3 3"/>',
  ind: '<path d="M3 3v18h18"/><path d="m6 16 4-6 4 3 5-8"/>', expand: '<path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/>',
  sliders: '<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', check: '<path d="M20 6 9 17l-5-5"/>', info: '<circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>', dots: '<circle cx="5" cy="12" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/><circle cx="19" cy="12" r="1.3" fill="currentColor"/>',
  up: '<path d="M12 19V5M5 12l7-7 7 7"/>', down: '<path d="M12 5v14M5 12l7 7 7-7"/>', users: '<circle cx="9" cy="8" r="3.5"/><path d="M2 20a7 7 0 0 1 14 0M16 4.5a3.5 3.5 0 0 1 0 7M22 20a7 7 0 0 0-4-6.3"/>',
  fire: '<path d="M12 22c4 0 7-2.7 7-6.8 0-3.2-2-5.6-3.6-7.3-.3 1.8-1.2 3-2.4 3.6.4-3.3-1-6.6-4-8.5.2 3-1.4 5-3 6.9C4.6 11.6 5 13 5 15.2 5 19.3 8 22 12 22z"/>',
  star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>', shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  wallet: '<rect x="3" y="6" width="18" height="14" rx="2"/><path d="M16 13h2M3 10h18"/>', search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  trophy: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/>', gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'
};
const ic = (n, s = 20, sw = 2) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n] || ""}</svg>`;
const fmt = (v, d = 2) => (+v).toLocaleString("en-US", {minimumFractionDigits: d, maximumFractionDigits: d});
const sgn = (v, d = 2) => (v >= 0 ? "+" : "-") + fmt(Math.abs(v), d);
const coin = (sym, s = 20) => `<img class="nt-coin" src="img/${String(sym).toLowerCase()}.svg" width="${s}" height="${s}" alt="">`;
const ease = {lin: t => t, out: t => 1 - Math.pow(1 - t, 3), inOut: t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2, back: t => { const c = 1.7; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); }};
/* seeded random so a screen plays the same every loop */
const rng = seed => { let s = (seed >>> 0) || 1; return () => (s = s * 16807 % 2147483647) / 2147483647; };

NT.ui = {
  ic, fmt, sgn, coin, ease, rng, P,
  status: () => `<div class="nt-sb"><b>9:41</b><span class="nt-sbi"><svg width="17" height="11" viewBox="0 0 17 11" aria-hidden="true"><rect x="0" y="7" width="3" height="4" rx="1" fill="currentColor"/><rect x="4.5" y="5" width="3" height="6" rx="1" fill="currentColor"/><rect x="9" y="2.5" width="3" height="8.5" rx="1" fill="currentColor"/><rect x="13.5" y="0" width="3" height="11" rx="1" fill="currentColor"/></svg><svg width="15" height="11" viewBox="0 0 15 11" aria-hidden="true"><path d="M7.5 2.2c2.2 0 4.2.9 5.7 2.3l1.1-1.2A9.6 9.6 0 0 0 7.5.6 9.6 9.6 0 0 0 .7 3.3l1.1 1.2a8 8 0 0 1 5.7-2.3zm0 3.2c1.3 0 2.5.5 3.4 1.3l1.1-1.2a6.6 6.6 0 0 0-9 0l1.1 1.2c.9-.8 2.1-1.3 3.4-1.3zm0 3.2c-.5 0-1 .2-1.3.5L7.5 10.6l1.3-1.5c-.3-.3-.8-.5-1.3-.5z" fill="currentColor"/></svg><svg width="25" height="12" viewBox="0 0 25 12" aria-hidden="true"><rect x=".5" y=".5" width="21" height="11" rx="3" fill="none" stroke="currentColor" opacity=".4"/><rect x="2" y="2" width="16" height="8" rx="1.8" fill="currentColor"/><path d="M23 4v4c.8-.3 1.3-1 1.3-2s-.5-1.7-1.3-2z" fill="currentColor" opacity=".45"/></svg></span></div>`,
  /* the app's bottom bar; active = home | mkt | updown | fut | asset */
  nav: (active) => `<nav class="nt-nav">${[["home", "app.home"], ["mkt", "app.markets"], ["updown", "app.updown"], ["fut", "app.futures"], ["asset", "app.assets"]].map(([k, n]) => `<span class="${k === active ? "on" : ""}">${ic(k, 24, 1.6)}<i>${NTT.h(n)}</i></span>`).join("")}</nav>`,
  /* the product strip at the top of trading screens: tabs = [[label, hot?]], on = index */
  strip: (tabs, on) => `<div class="nt-strip"><div class="nt-strip-in">${tabs.map(([n, hot], i) => `<span class="${i === on ? "on" : ""}">${hot ? `<em class="nt-hot">${ic("fire", 14, 0)}</em>` : ""}${n}</span>`).join("")}</div></div>`
};

/* ---------- candle chart on a canvas (Up / Down, Futures, Spot) ----------
   const ch = NT.chart(canvasEl, {base:46800, n:60, vol:.0016, seed:7, axis:true, now:true, timer:"00:45"});
   ch.tick(price) moves the live candle; ch.next() starts a new candle; ch.zoomTo(bars, ms) animates the zoom;
   ch.set({supertrend:true, entry:{px, up:true, label:"UP"}, timer:"00:12", hl:true}); ch.draw(); */
NT.chart = (cv, o = {}) => {
  const R = rng(o.seed || 7), C = [];
  let p = o.base || 100;
  for (let i = 0; i < (o.n || 60); i++){
    const drift = o.trend ? o.trend[i % o.trend.length] : 0;
    const op = p, cl = op * (1 + (R() - .5) * (o.vol || .002) * 2 + drift);
    const hi = Math.max(op, cl) * (1 + R() * (o.vol || .002) * .7), lo = Math.min(op, cl) * (1 - R() * (o.vol || .002) * .7);
    C.push({o: op, h: hi, l: lo, c: cl}); p = cl;
  }
  const st = Object.assign({bars: o.bars || 40, axis: true, now: true, supertrend: false, entry: null, timer: o.timer || "", hl: true, pad: o.pad || 0}, o);
  let raf = 0;
  const css = (k, d) => { const v = getComputedStyle(cv).getPropertyValue(k).trim(); return v || d; };
  function draw(){
    const W = cv.clientWidth, H = cv.clientHeight; if (!W || !H) return;
    const sc = (+cv.closest(".nt-stage")?.dataset.s || 1) * (window.devicePixelRatio || 1);
    if (cv.width !== Math.round(W * sc) || cv.height !== Math.round(H * sc)){ cv.width = Math.round(W * sc); cv.height = Math.round(H * sc); }
    const g = cv.getContext("2d"); g.setTransform(sc, 0, 0, sc, 0, 0); g.clearRect(0, 0, W, H);
    const up = css("--up", "#20B26C"), dn = css("--down", "#EF454A"), line = css("--line", "#eee"), mut = css("--muted", "#888"), txt = css("--text", "#111"), bg = css("--bg", "#fff");
    const AX = st.axis ? 64 : 0, plotW = W - AX, nb = Math.max(8, st.bars), cw = plotW * (st.nowAt || .72) / nb;
    const vis = C.slice(-Math.ceil(nb)); let hi = -Infinity, lo = Infinity;
    vis.forEach(k => { hi = Math.max(hi, k.h); lo = Math.min(lo, k.l); });
    if (st.entry){ hi = Math.max(hi, st.entry.px); lo = Math.min(lo, st.entry.px); }
    const m = (hi - lo) * .14 || 1; hi += m; lo -= m;
    const top = 6, bot = H - (st.xlabels ? 26 : 8), y = v => top + (hi - v) / (hi - lo) * (bot - top);
    /* grid + axis */
    g.font = "500 11px Manrope, system-ui, sans-serif"; g.textBaseline = "middle"; g.lineWidth = 1;
    const step = niceStep((hi - lo) / 5);
    for (let v = Math.ceil(lo / step) * step; v < hi; v += step){ const yy = Math.round(y(v)) + .5; g.strokeStyle = line; g.beginPath(); g.moveTo(0, yy); g.lineTo(plotW, yy); g.stroke(); if (st.axis){ g.fillStyle = mut; g.textAlign = "left"; g.fillText(fmt(v, st.dp ?? 2), plotW + 6, yy); } }
    const x0 = plotW * (st.nowAt || .72) - vis.length * cw;
    /* SuperTrend-style line under / over the candles */
    if (st.supertrend){
      g.lineWidth = 1.6; let prev = null;
      vis.forEach((k, i) => { const bull = k.c >= (vis[Math.max(0, i - 3)] || k).o; const v = bull ? k.l * (1 - .0009) : k.h * (1 + .0009), xx = x0 + i * cw + cw / 2;
        if (prev && prev.bull === bull){ g.strokeStyle = bull ? up : dn; g.globalAlpha = Math.min(1, st.stA ?? 1); g.beginPath(); g.moveTo(prev.x, prev.y); g.lineTo(xx, y(v)); g.stroke(); g.globalAlpha = 1; }
        prev = {x: xx, y: y(v), bull}; });
    }
    /* candles */
    vis.forEach((k, i) => { const xx = x0 + i * cw, c = k.c >= k.o ? up : dn, bw = Math.max(1, cw * .62);
      g.strokeStyle = c; g.fillStyle = c; g.lineWidth = 1; g.beginPath(); g.moveTo(xx + cw / 2, y(k.h)); g.lineTo(xx + cw / 2, y(k.l)); g.stroke();
      const yt = y(Math.max(k.o, k.c)), yb = y(Math.min(k.o, k.c)); g.fillRect(xx + (cw - bw) / 2, yt, bw, Math.max(1, yb - yt)); });
    /* high / low labels */
    if (st.hl && vis.length > 3){ let hiK = 0, loK = 0; vis.forEach((k, i) => { if (k.h > vis[hiK].h) hiK = i; if (k.l < vis[loK].l) loK = i; });
      g.fillStyle = mut; g.font = "500 10.5px Manrope, system-ui, sans-serif"; g.textAlign = "left";
      const lab = (i, v) => { const xx = x0 + i * cw + cw / 2, yy = y(v), right = xx < plotW * .55, tx = right ? xx + 14 : xx - 14; g.strokeStyle = mut; g.beginPath(); g.moveTo(xx + (right ? 3 : -3), yy); g.lineTo(tx + (right ? -2 : 2), yy); g.stroke(); g.textAlign = right ? "left" : "right"; g.fillText(fmt(v, st.dp ?? 2), tx, yy); };
      lab(hiK, vis[hiK].h); lab(loK, vis[loK].l); }
    const last = vis[vis.length - 1], ly = y(last.c), nowX = x0 + vis.length * cw;
    /* entry line */
    if (st.entry){ const ey = Math.round(y(st.entry.px)) + .5, ec = st.entry.up ? up : dn; g.setLineDash([4, 3]); g.strokeStyle = ec; g.lineWidth = 1.2; g.beginPath(); g.moveTo(0, ey); g.lineTo(plotW, ey); g.stroke(); g.setLineDash([]);
      const t = st.entry.label || ""; if (t){ g.font = "700 10.5px Manrope, system-ui, sans-serif"; const tw = g.measureText(t).width + 12; g.fillStyle = ec; roundRect(g, 6, ey - 9, tw, 18, 5); g.fill(); g.fillStyle = "#fff"; g.textAlign = "left"; g.fillText(t, 12, ey + .5); } }
    /* "now" line + last price line */
    if (st.now){ g.setLineDash([3, 3]); g.strokeStyle = mut; g.lineWidth = 1; g.beginPath(); g.moveTo(Math.round(nowX) + .5, 0); g.lineTo(Math.round(nowX) + .5, bot); g.stroke();
      g.beginPath(); g.moveTo(nowX, Math.round(ly) + .5); g.lineTo(plotW, Math.round(ly) + .5); g.strokeStyle = txt; g.globalAlpha = .55; g.stroke(); g.globalAlpha = 1; g.setLineDash([]); }
    /* price tag box (with countdown) */
    if (st.axis){ const two = !!st.timer, bh = two ? 34 : 20, bx = plotW - 2, by = Math.min(Math.max(ly - bh / 2, 2), bot - bh);
      g.fillStyle = bg; g.strokeStyle = txt; g.lineWidth = 1; roundRect(g, bx, by, AX, bh, 5); g.fill(); g.stroke(); g.fillStyle = txt; g.textAlign = "center"; g.font = "600 11px Manrope, system-ui, sans-serif";
      g.fillText(fmt(last.c, st.dp ?? 2), bx + AX / 2, by + (two ? 10 : bh / 2)); if (two) g.fillText(st.timer, bx + AX / 2, by + 25); }
    if (st.onDraw) st.onDraw(g, {W, H, y, x0, cw, plotW, nowX, last, lo, hi});
  }
  function niceStep(r){ const e = Math.pow(10, Math.floor(Math.log10(r || 1))), f = r / e; return (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * e; }
  function roundRect(g, x, y, w, h, r){ g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
  const api = {
    C, st, draw,
    last: () => C[C.length - 1].c,
    tick(px){ const k = C[C.length - 1]; k.c = px; k.h = Math.max(k.h, px); k.l = Math.min(k.l, px); draw(); },
    next(){ const c = C[C.length - 1].c; C.push({o: c, h: c, l: c, c}); if (C.length > 400) C.shift(); draw(); },
    set(x){ Object.assign(st, x); draw(); },
    zoomTo(bars, ms = 700, S){ const b0 = st.bars, now = () => S ? S.now() : performance.now(), t0 = now(); api.stop();
      const f = () => { const t = Math.min(1, (now() - t0) / ms); st.bars = b0 + (bars - b0) * ease.inOut(t); draw(); if (t < 1 && (!S || S.alive)) raf = S ? S.raf(f) : requestAnimationFrame(f); }; f(); },
    stop(){ if (raf && raf.S) raf.S.cancel(raf); else cancelAnimationFrame(raf); }
  };
  return api;
};

/* ---------- Scene: what a screen's run(S) gets ---------- */
const macro = (() => { const mc = new MessageChannel(); return () => new Promise(r => { mc.port1.onmessage = () => r(); mc.port2.postMessage(0); }); })();
/* The scene clock is virtual: S.now() = ms since the scene started. Normally it follows the real clock; S.warp(ms) first plays the scene
   up to that moment instantly (timers and frames are stepped by hand), so a language / theme change redraws the phone in place and
   it carries on from the same second instead of starting over. Screens must use S.now() / S.wait / S.at / S.every / S.raf, never the raw timers. */
class Scene {
  constructor(stage, player, warp){ this.stage = stage; this.root = stage.querySelector(".nt-app"); this.player = player; this.alive = true; this.Q = []; this.F = new Set(); this.qn = 0; this.mode = warp ? "warp" : "real"; this.vt = 0; this.r0 = performance.now(); }
  q(s){ return typeof s === "string" ? this.stage.querySelector(s) : s; }
  qa(s){ return [...this.stage.querySelectorAll(s)]; }
  now(){ return this.mode === "real" ? performance.now() - this.r0 : this.vt; }
  _tm(ms, fn, rep){ const o = {due: this.now() + Math.max(0, ms), fn, rep: rep || 0, n: this.qn++, id: 0}; this.Q.push(o); if (this.mode === "real") this._arm(o); return o; }
  _arm(o){ clearTimeout(o.id); o.id = setTimeout(() => this._fire(o), Math.max(0, o.due - this.now())); }
  _fire(o){ if (!this.alive) return; const i = this.Q.indexOf(o); if (i < 0) return;
    if (o.rep){ o.due += o.rep; if (this.mode === "real") this._arm(o); } else this.Q.splice(i, 1);
    try { o.fn(); } catch (e) { console.error(e); } }
  _armF(o){ o.id = requestAnimationFrame(() => { if (!this.alive || !this.F.delete(o)) return; try { o.fn(); } catch (e) { console.error(e); } }); }
  /* one animation frame (like requestAnimationFrame) on the scene clock */
  raf(fn){ const o = {fn, id: 0, S: this}; this.F.add(o); if (this.mode === "real") this._armF(o); return o; }
  cancel(o){ this.F.delete(o); cancelAnimationFrame(o.id); }
  /* await S.wait(ms): never resolves after the scene stops, so async run() code simply ends */
  wait(ms){ return new Promise(res => { if (!this.alive) return; this._tm(ms, () => res()); }); }
  at(ms, fn){ this._tm(ms, fn); }
  every(ms, fn){ return this._tm(ms, fn, ms); }
  /* frame loop: fn(elapsedMs) until it returns false or the scene stops */
  loop(fn){ const t0 = this.now(); const f = () => { if (!this.alive) return; if (fn(this.now() - t0) === false) return; this.raf(f); }; this.raf(f); }
  tween(ms, fn, e = "out"){ return new Promise(res => { const t0 = this.now(), E = ease[e] || ease.out; const f = () => { if (!this.alive) return; const t = Math.min(1, (this.now() - t0) / ms); fn(E(t), t); if (t < 1) this.raf(f); else res(); }; f(); }); }
  count(el, from, to, ms, f = v => fmt(v)){ el = this.q(el); return this.tween(ms, p => { el.textContent = f(from + (to - from) * p); }); }
  /* play the scene (already started in "warp" mode) up to `target` ms in no time, then carry on in real time */
  async warp(target){
    const stage = this.stage, t0 = performance.now(); let nextF = 0, n = 0; stage.classList.add("nt-warp");
    while (this.alive && this.vt < target && n++ < 30000 && performance.now() - t0 < 2500){
      let nt = target; for (const o of this.Q) if (o.due < nt) nt = o.due;
      if (this.F.size && nextF < nt) nt = nextF;
      if (nt > this.vt) this.vt = nt;
      this.Q.filter(o => o.due <= this.vt).sort((a, b) => a.due - b.due || a.n - b.n).forEach(o => this._fire(o));
      if (this.F.size && this.vt >= nextF){ nextF = this.vt + 33; const fs = [...this.F]; this.F.clear(); fs.forEach(o => { if (this.alive) try { o.fn(); } catch (e) { console.error(e); } }); }
      await macro();
    }
    if (!this.alive) return;
    this.r0 = performance.now() - Math.max(this.vt, target); this.mode = "real";
    this.Q.forEach(o => this._arm(o)); this.F.forEach(o => this._armF(o));
    stage.classList.remove("nt-warp");
  }
  /* position of an element's centre in stage pixels */
  pos(el, dx = 0, dy = 0){ el = this.q(el); const s = +this.stage.dataset.s || 1, a = this.stage.getBoundingClientRect(), b = el.getBoundingClientRect(); return {x: (b.left - a.left + b.width / 2) / s + dx, y: (b.top - a.top + b.height / 2) / s + dy}; }
  /* finger tap on an element (or {x, y} in stage px): ripple dot + the element gets .nt-press for a moment */
  async tap(el, o = {}){ const p = el && el.x != null ? el : this.pos(el, o.dx, o.dy); const d = document.createElement("i"); d.className = "nt-tap"; d.style.left = p.x + "px"; d.style.top = p.y + "px"; this.stage.appendChild(d);
    const t = el && el.x == null ? this.q(el) : null; await this.wait(260); if (t) t.classList.add("nt-press"); d.classList.add("dn"); await this.wait(o.hold || 160); if (t) t.classList.remove("nt-press"); d.classList.add("up"); this.at(500, () => d.remove()); await this.wait(120); }
  /* two-finger pinch on an element: spread from a to b px */
  async pinch(el, a = 18, b = 70, ms = 900){ const p = this.pos(el); const f = [0, 1].map(() => { const d = document.createElement("i"); d.className = "nt-tap dn"; this.stage.appendChild(d); return d; });
    await this.tween(ms, t => { const r = a + (b - a) * t; f[0].style.left = p.x - r + "px"; f[0].style.top = p.y + r * .35 + "px"; f[1].style.left = p.x + r + "px"; f[1].style.top = p.y - r * .35 + "px"; }, "inOut");
    f.forEach(d => { d.classList.add("up"); this.at(500, () => d.remove()); }); }
  /* finger drag from an element by dx/dy stage px */
  async swipe(el, dx, dy, ms = 600){ const p = this.pos(el); const d = document.createElement("i"); d.className = "nt-tap dn"; this.stage.appendChild(d);
    await this.tween(ms, t => { d.style.left = p.x + dx * t + "px"; d.style.top = p.y + dy * t + "px"; }, "inOut"); d.classList.add("up"); this.at(500, () => d.remove()); }
  /* short beep for a trade event ("open" | "close" | "win" | "lose"): only in real time (not while a language change fast-forwards the scene), only after the visitor's first touch */
  sfx(k){ if (this.alive && this.mode === "real" && window.NTS) window.NTS.play(k); }
  /* app style toast at the top of the phone */
  toast(html, kind = "ok", ms = 1800){ const t = document.createElement("div"); t.className = "nt-toast " + kind; t.innerHTML = (kind === "ok" ? ic("check", 16, 2.6) : kind === "bad" ? ic("close", 16, 2.6) : ic("info", 16, 2.2)) + `<span>${html}</span>`; this.stage.appendChild(t);
    requestAnimationFrame(() => t.classList.add("on")); this.at(ms, () => { t.classList.remove("on"); this.at(400, () => t.remove()); }); return t; }
  /* bottom sheet inside the phone (dims the screen) */
  sheet(title, html){ this.closeSheet(true); const w = document.createElement("div"); w.className = "nt-sheetw"; w.innerHTML = `<div class="nt-dim"></div><div class="nt-sheet"><i class="nt-grab"></i>${title ? `<div class="nt-sh-h"><b>${title}</b>${ic("close", 20, 2)}</div>` : ""}<div class="nt-sh-b">${html}</div></div>`;
    this.stage.appendChild(w); requestAnimationFrame(() => requestAnimationFrame(() => w.classList.add("on"))); return w.querySelector(".nt-sheet"); }
  closeSheet(now){ this.qa(".nt-sheetw").forEach(w => { if (now){ w.remove(); return; } w.classList.remove("on"); this.at(380, () => w.remove()); }); }
  /* typing into a fake input */
  async type(el, text, cps = 14){ el = this.q(el); el.textContent = ""; el.classList.add("nt-caret"); for (const ch of String(text)){ el.textContent += ch; await this.wait(1000 / cps); } el.classList.remove("nt-caret"); }
  /* scroll the app content of the phone (element with overflow) to y px */
  scrollTo(el, y, ms = 700){ el = this.q(el); const y0 = el.scrollTop; return this.tween(ms, t => { el.scrollTop = y0 + (y - y0) * t; }, "inOut"); }
  stop(){ this.alive = false; this.Q.forEach(o => clearTimeout(o.id)); this.F.forEach(o => cancelAnimationFrame(o.id)); this.Q = []; this.F.clear(); }
}

/* ---------- Player: one phone, scales the stage, loops the screen while visible ---------- */
class Player {
  constructor(el){ this.el = el; this.key = el.dataset.screen; el.__ntp = this; this.S = null; this.vis = false; this.on = false;
    el.innerHTML = `<div class="nt-scr"><div class="nt-stage" style="width:${NT.W}px;height:${NT.H}px"></div></div>`;
    this.scr = el.querySelector(".nt-scr"); this.stage = el.querySelector(".nt-stage");
    this.ro = new ResizeObserver(() => this.fit()); this.ro.observe(this.scr); this.fit();
    this.io = new IntersectionObserver(es => { this.vis = es[0].isIntersecting; this.sync(); }, {threshold: .15}); this.io.observe(el);
    this.boot(); }
  fit(){ const w = this.scr.clientWidth; if (!w) return; const s = w / NT.W; this.stage.style.transform = `scale(${s})`; this.stage.dataset.s = s; }
  boot(){ const d = NT.screens[this.key]; if (!d) return; if (!this.S) this.render(false); this.sync(); }
  render(play, at = 0){ const d = NT.screens[this.key]; if (!d) return; if (this.S) this.S.stop();
    this.stage.innerHTML = NT.ui.status() + `<div class="nt-app nt-s-${this.key}">${d.html()}</div>`;
    this.S = new Scene(this.stage, this, at > 0); if (d.init) try { d.init(this.S); } catch (e) { console.error(this.key, e); }
    if (play && !reduce()) this.play(at); }
  play(at = 0){ const d = NT.screens[this.key], S = this.S; this.on = true;
    this.el.dispatchEvent(new CustomEvent("nt-start", {detail: {dur: d.dur, at}}));
    Promise.resolve().then(() => { const p = d.run(S); if (at > 0) S.warp(at); return p; }).catch(e => console.error(this.key, e));
    S.at(d.dur, () => { this.stage.classList.add("nt-fade"); S.at(420, () => { this.stage.classList.remove("nt-fade"); if (this.on) this.render(true); }); }); }
  sync(){ const want = this.vis && !this.paused && !document.hidden; if (want && !this.on) this.render(true); else if (!want && this.on){ this.on = false; this.render(false); } }
  /* restart from the beginning (used by the step list on the page) */
  restart(){ this.on = false; this.render(this.vis && !this.paused); }
  /* language or theme changed: draw the screen again and carry on from the same moment (like a GIF), not from the start */
  refresh(){ const d = NT.screens[this.key]; if (!d || d.keep) return;
    if (!this.on || !this.S){ this.render(false); return; }
    const at = Math.max(0, Math.min(d.dur - 600, this.S.now())); this.render(true, at); }
  pause(v){ this.paused = v; this.sync(); }
}
document.addEventListener("visibilitychange", () => document.querySelectorAll(".nt-phone").forEach(el => el.__ntp && el.__ntp.sync()));
NT.mount = (root = document) => root.querySelectorAll(".nt-phone[data-screen]").forEach(el => { if (!el.__ntp) new Player(el); });
NT.Scene = Scene; NT.Player = Player;
}
