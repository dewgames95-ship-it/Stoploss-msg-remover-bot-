/* ===== v7.5 CFD Trade — Forex / Commodities / Indices / Crypto CFDs against the `cfd` wallet =====
   Routes: #/cfd (home: wallet, learning banner, All / category chips, markets)  ·  #/cfd/<SYM> (pair screen, e.g. #/cfd/XAUUSD)
   API: window.CFD = {open, data, positions, history, close, modify, quote, account, symbols, check, learn}
   • Top-5 symbols per category. Prices come from the app's live feeds (M.get); a closed or stale feed disables trading
     (the last known price is only shown, never traded and never invented).
   • Spread = 20% of a typical broker spread (80% tighter). No fee, no commission, no swap. Market orders only.
   • Pair screen (MT5 style): shared chart (CH.mount with toolbar + indicators), one-tap Lots −/+ with Sell (bid) / Buy (ask),
     confirmation on open + close ("Don't ask again" = store.s.settings.confirm.cfdOpen / cfdClose), small market slippage
     (0-2 points), own WebAudio trade tones (toggle: store.s.cfd.cfg.sound), default leverage (up to 1:1000) + default lot (Save).
   • Margin = notional / leverage. Margin leaves the Futures wallet on open and comes back (+PnL) on close. Stop-out at 20% margin level.
   • State: U.store.s.cfd = {positions:[], history:[], cfg:{lev:{cat:x}, lot, sound}} (U.store.save()). The TP/SL + stop-out engine
     runs globally on every price tick, also while the page is not open. Notifications: U.pushNotif("trade", ...). */
(function(){
if (!window.U || !window.M) return;
const {esc, ic, store, fmt, toast, bus} = U;
const W = "cfd", LAST_KEY = "nt_cfd_last", STOP_OUT = 20, MAX_POS = 30;

/* ---------- instruments ---------- */
const CATS = [["forex", "Forex"], ["commodities", "Commodities"], ["indices", "Indices"], ["crypto", "Crypto"]];
const LEV = {forex: [10, 50, 100, 200, 500, 1000], commodities: [10, 50, 100, 200, 500, 1000], indices: [10, 50, 100, 200, 500, 1000], crypto: [10, 50, 100, 200, 500, 1000]};
const LEV_DEF = {forex: 1000, commodities: 1000, indices: 1000, crypto: 1000};
const LOTS = [.01, .02, .1, .5, 1], LOT_DEF = .01;
const CUT = .2;                        // our spread = 20% of the typical broker spread
const SP = {}, ORDER = {};
/* typ = typical standard-account spread in price units; pt = one pip / point in price units; kind: q = USD is the quote currency, b = USD is the base (USDJPY, USDCAD) */
function def(cat, sym, name, src, dp, size, unit, typ, pt, kind){
  SP[sym] = {sym, cat, name, src, dp, size, unit, typ, pt, kind: kind || "q", sp: +(typ * CUT).toFixed(8)};
  (ORDER[cat] = ORDER[cat] || []).push(sym);
}
def("forex", "EURUSD", "Euro / US Dollar", ["EURUSD"], 5, 100000, "units", 1e-4, 1e-4);
def("forex", "GBPUSD", "British Pound / US Dollar", ["GBPUSD"], 5, 100000, "units", 1.3e-4, 1e-4);
def("forex", "USDJPY", "US Dollar / Japanese Yen", ["USDJPY"], 3, 100000, "units", .012, .01, "b");
def("forex", "AUDUSD", "Australian Dollar / US Dollar", ["AUDUSD"], 5, 100000, "units", 1.2e-4, 1e-4);
def("forex", "USDCAD", "US Dollar / Canadian Dollar", ["USDCAD"], 5, 100000, "units", 1.5e-4, 1e-4, "b");
def("forex", "USDINR", "US Dollar / Indian Rupee", ["USDINR"], 4, 100000, "units", .03, .01, "b");
def("commodities", "XAUUSD", "Gold", ["XAUUSD", "XAUUSDT"], 2, 100, "oz", .3, .01);
def("commodities", "XAGUSD", "Silver", ["XAGUSD", "XAGUSDT"], 3, 5000, "oz", .03, .001);
def("commodities", "USOIL", "WTI Crude Oil", ["USOIL", "CLUSDT"], 3, 1000, "bbl", .03, .01);
def("commodities", "UKOIL", "Brent Crude Oil", ["UKOIL", "BZUSDT"], 3, 1000, "bbl", .04, .01);
def("commodities", "XNGUSD", "Natural Gas", ["XNGUSD", "NATGASUSDT"], 3, 10000, "mmBtu", .005, .001);
def("indices", "US30", "Dow Jones 30", ["US30"], 2, 1, "× index", 3, 1);
def("indices", "US500", "S&P 500", ["US500"], 2, 1, "× index", .6, 1);
def("indices", "NAS100", "Nasdaq 100", ["USTEC", "NAS100"], 2, 1, "× index", 1.5, 1);
def("indices", "GER40", "DAX 40", ["DE30", "GER40"], 2, 1, "× index", 1.5, 1);
def("indices", "UK100", "FTSE 100", ["UK100"], 2, 1, "× index", 1.2, 1);
def("crypto", "BTCUSD", "Bitcoin", ["BTCUSDT"], 2, 1, "BTC", 30, 1);
def("crypto", "ETHUSD", "Ethereum", ["ETHUSDT"], 2, 1, "ETH", 2, .1);
def("crypto", "SOLUSD", "Solana", ["SOLUSDT"], 2, 1, "SOL", .15, .01);
def("crypto", "XRPUSD", "XRP", ["XRPUSDT"], 4, 1, "XRP", .003, .0001);
def("crypto", "BNBUSD", "BNB", ["BNBUSDT"], 2, 1, "BNB", .6, .1);
const ALL = CATS.reduce((a, [k]) => a.concat(ORDER[k]), []);
const ALIAS = {XAUUSDT: "XAUUSD", XAGUSDT: "XAGUSD", WTI: "USOIL", BRENT: "UKOIL", NGAS: "XNGUSD", USTEC: "NAS100", DE30: "GER40", DAX: "GER40", BTCUSDT: "BTCUSD", ETHUSDT: "ETHUSD", SOLUSDT: "SOLUSD", XRPUSDT: "XRPUSD", BNBUSDT: "BNBUSD", SPX500: "US500", DOW: "US30"};
const norm = s => { s = String(s || "").toUpperCase(); s = ALIAS[s] || s; return SP[s] ? s : null; };
const REV = {};      // M symbol -> [cfd symbols]
Object.values(SP).forEach(d => d.src.forEach(m => (REV[m] = REV[m] || []).push(d.sym)));

/* ---------- small helpers ---------- */
const r2 = v => Math.round((+v || 0) * 100) / 100;
const rnd = (v, dp) => { const k = Math.pow(10, dp); return Math.round(v * k) / k; };
const px = (v, dp) => v == null || isNaN(v) ? "--" : fmt(v, dp);
const sg = (v, d = 2) => (v > 0.004 ? "+" : v < -0.004 ? "-" : "") + fmt(Math.abs(v), d);
const cls = v => v > 0.004 ? "up" : v < -0.004 ? "dn" : "";
const trim = v => { let s = String(+(+v).toFixed(5)); if (!s.includes(".")) s += ".00"; else if (s.split(".")[1].length < 2) s += "0"; return s; };
const buzz = p => { try { U.buzz && U.buzz(p); } catch {} };
const tipFn = (t, h) => { try { return (UI.tip || UI.help)(t, h); } catch (e) { console.warn(e); } };
const ni = (el, dp) => { const f = U.numInput || (window.TX && TX.numInput); if (f && el) f(el, {dp}); return el; };
const unitsTxt = (d, lots) => { const u = +(lots * d.size).toFixed(4); const n = u >= 1000 ? fmt(u, 0) : String(+u.toFixed(4)); return d.cat === "indices" ? `${n} × ${d.sym}` : `${n} ${d.unit}`; };
const lotTxt = v => fmt(v, 2);
const sm = v => fmt(v, Math.abs(v) >= .01 || !v ? 2 : 4);
const LK = () => { try { return JSON.parse(localStorage.getItem(LAST_KEY) || "{}") || {}; } catch { return {}; } };
let LAST = null, lastSv = 0;
const remember = (sym, v) => { if (!LAST) LAST = LK(); if (LAST[sym] === v) return; LAST[sym] = v; const t = Date.now(); if (t - lastSv > 5000){ lastSv = t; try { localStorage.setItem(LAST_KEY, JSON.stringify(LAST)); } catch {} } };
const ptOf = d => Math.pow(10, -d.dp);          // one price point (smallest price step), used for slippage

/* ---------- prices: live feed -> bid / ask ---------- */
function feed(sym){
  const d = SP[sym]; let best = null;
  for (const s of d.src){
    const p = M.get(s); if (!p || !(p.price > 0)) continue;
    const fresh = !M.isStale(p), closed = !!p.closed;
    const c = {mid: p.price, live: fresh && !closed, closed, p, ms: s, chg: p.chg};
    if (!best || (c.live && !best.live)) best = c;
    if (best.live) break;
  }
  if (best){ remember(sym, best.mid); return best; }
  if (!LAST) LAST = LK();
  return LAST[sym] > 0 ? {mid: LAST[sym], live: false, closed: false, last: true, p: null, ms: d.src[0], chg: null} : null;
}
function quote(sym){
  const f = feed(sym); if (!f) return null;
  const d = SP[sym], bid = rnd(f.mid - d.sp / 2, d.dp), ask = rnd(bid + d.sp, d.dp);
  return {sym, bid, ask, mid: f.mid, live: f.live, closed: f.closed, last: !!f.last, ms: f.ms, chg: f.chg, p: f.p};
}
/* ---------- contract maths ---------- */
const unitsOf = (d, lots) => +(lots * d.size).toFixed(6);
const notionalOf = (d, lots, price) => d.kind === "b" ? unitsOf(d, lots) : unitsOf(d, lots) * price;
const pipVal = (d, lots, price) => unitsOf(d, lots) * d.pt / (d.kind === "b" ? price : 1);     // USDT per pip / point
function pnlAt(p, at){ const d = SP[p.sym]; let v = (p.side === "buy" ? 1 : -1) * (at - p.entry) * p.units; if (d.kind === "b") v /= at; return v; }
const closePx = (p, q) => p.side === "buy" ? q.bid : q.ask;
function spTxt(d, v){ return d.cat === "forex" ? fmt(v / d.pt, v / d.pt < 1 ? 2 : 1) + " pips" : d.cat === "indices" ? trim(v) + " pts" : "$" + trim(v); }
const typTxt = d => d.cat === "forex" ? "~" + fmt(d.typ / d.pt, 1) + " pip" + (d.typ / d.pt === 1 ? "" : "s") : d.cat === "indices" ? "~" + trim(d.typ) + " pts" : "~$" + trim(d.typ);

/* ---------- state (U.store.s.cfd) ---------- */
function D(){ const s = store.s; if (!s.cfd || typeof s.cfd !== "object") s.cfd = {}; if (!Array.isArray(s.cfd.positions)) s.cfd.positions = []; if (!Array.isArray(s.cfd.history)) s.cfd.history = []; return s.cfd; }
function CFG(){ const c = D(); if (!c.cfg || typeof c.cfg !== "object") c.cfg = {}; const g = c.cfg; if (!g.lev || typeof g.lev !== "object") g.lev = {}; if (!(g.lot >= .01 && g.lot <= 100)) g.lot = LOT_DEF; if (g.sound == null) g.sound = true; return g; }
const levFor = cat => { const v = +CFG().lev[cat]; return LEV[cat].includes(v) ? v : LEV_DEF[cat]; };
function confOn(k){ const s = store.s.settings; return !(s.confirm && s.confirm[k] === false); }
function setConf(k, on){ const s = store.s.settings; s.confirm = s.confirm || {}; s.confirm[k] = !!on; store.save(); }
const bal = () => store.wb(W);
function acct(){
  const ps = D().positions; let used = 0, fl = 0, ok = true;
  for (const p of ps){ used += p.margin; const q = quote(p.sym); if (q) fl += pnlAt(p, closePx(p, q)); else ok = false; }
  const b = bal(), eq = b + used + fl;
  return {bal: b, used: r2(used), fl, eq, free: b + fl, level: used > 0 ? eq / used * 100 : null, ok, n: ps.length};
}
const emit = () => bus.emit("cfd");

/* ---------- trading ---------- */
/* slip = adverse slippage in points (0-2) for manual market fills; 0 for TP/SL/stop-out/API */
function openPos(sym, side, lots, lev, tp, sl, slip){
  { const h = window.SRVT && SRVT.hook("cfd.open", openPos, arguments); if (h) return h.r; }   /* v7.9 Real: server (js/srv-trade.js) */
  const d = SP[sym], q = quote(sym);
  if (!q) return {err: "No price yet: Waiting for the live price"};
  if (!q.live) return {err: q.closed ? "Market closed: This market is closed right now" : "Price not live: Waiting for the live price"};
  const P = D().positions; if (P.length >= MAX_POS) return {err: "Limit reached: Close a position first (max " + MAX_POS + ")"};
  lots = r2(lots); if (!(lots >= .01 && lots <= 100)) return {err: "Lot size: Use 0.01 to 100 lots"};
  if (!(lev > 0)) lev = levFor(d.cat);
  slip = Math.max(0, Math.min(2, Math.round(+slip || 0)));
  const entry = rnd(side === "buy" ? q.ask + slip * ptOf(d) : q.bid - slip * ptOf(d), d.dp);
  if (tp && (side === "buy" ? tp <= q.ask : tp >= q.bid)) return {err: "Take profit: Must be " + (side === "buy" ? "above" : "below") + " the " + (side === "buy" ? "buy" : "sell") + " price"};
  if (sl && (side === "buy" ? sl >= q.bid : sl <= q.ask)) return {err: "Stop loss: Must be " + (side === "buy" ? "below" : "above") + " the " + (side === "buy" ? "sell" : "buy") + " price"};
  const margin = r2(notionalOf(d, lots, entry) / lev), a = acct();
  if (margin > bal() + 1e-9 || margin > a.free + 1e-9) return {err: "Not enough margin: Add funds to your Futures wallet", short: r2(Math.max(margin - Math.min(bal(), a.free), .01)), margin};
  store.addWallet(W, -margin, "cfd");
  const pos = {id: U.uid(), sym, side, lots, lev, units: unitsOf(d, lots), entry, margin, tp: tp || 0, sl: sl || 0, t: Date.now(), slip, req: side === "buy" ? q.ask : q.bid};
  P.push(pos); store.save(); emit();
  return {pos, q, slip};
}
/* lots (optional) = partial close in steps of 0.01 lot; the rest stays open (at least 0.01 lot) */
function closePos(id, reason, slip, lots){
  { const h = window.SRVT && SRVT.hook("cfd.close", closePos, arguments); if (h) return h.r; }
  const P = D().positions, i = P.findIndex(x => x.id === id); if (i < 0) return null;
  const p = P[i], q = quote(p.sym), d = SP[p.sym];
  if (!q || !q.live) return {err: q && q.closed ? "Market closed: You can close once it reopens" : "Price not live: Try again in a moment"};
  slip = Math.max(0, Math.min(2, Math.round(+slip || 0)));
  lots = r2(lots); const part = lots >= .01 && lots < r2(p.lots) - .001;
  const at = rnd(closePx(p, q) + (p.side === "buy" ? -1 : 1) * slip * ptOf(d), d.dp);
  const cl = part ? {lots, units: unitsOf(d, lots), margin: r2(p.margin * lots / p.lots)} : {lots: p.lots, units: p.units, margin: p.margin};
  let pnl = pnlAt(Object.assign({}, p, {units: cl.units}), at); if (cl.margin + pnl < 0) pnl = -cl.margin;      // a position can never lose more than its margin
  pnl = r2(pnl);
  if (part){ p.lots = r2(p.lots - lots); p.units = unitsOf(d, p.lots); p.margin = r2(p.margin - cl.margin); }
  else P.splice(i, 1);
  store.addWallet(W, Math.max(0, r2(cl.margin + pnl)), "cfd");
  const h = {id: part ? U.uid() : p.id, pid: p.id, sym: p.sym, side: p.side, lots: cl.lots, lev: p.lev, entry: p.entry, close: at, margin: cl.margin, pnl, roi: cl.margin > 0 ? pnl / cl.margin * 100 : 0, reason: reason || "manual", t: p.t, tc: Date.now(), tp: p.tp, sl: p.sl, slip, part: part || undefined};
  const H = D().history; H.unshift(h); if (H.length > 200) H.length = 200;
  store.save(); emit(); return {h};
}
const REASON = {manual: "Closed", tp: "Take profit", sl: "Stop loss", stopout: "Stop-out"};
function autoNote(h, reason){
  const d = SP[h.sym], title = reason === "tp" ? "Take profit hit" : reason === "sl" ? "Stop loss hit" : "Stop-out";
  const body = `${d.sym} ${h.side === "buy" ? "Buy" : "Sell"} ${fmt(h.lots, 2)} lot closed at ${px(h.close, d.dp)} · ${sg(h.pnl)} USDT`;
  try { if (store.notifOn(title)) U.pushNotif("trade", title, reason === "stopout" ? body + ". Equity fell to 20% of used margin." : body, h.pnl >= 0 ? "ok" : "bad"); } catch {}   /* v8.9 respects Preferences > Notifications */
  toast(`${title}: ${d.sym} ${sg(h.pnl)} USDT`, h.pnl >= 0 ? "ok" : "bad");
}
/* v8.9 margin warning (same rule as the server, backend/eng_trade.js cfdWarn): ratio = stop-out level / current margin level (1 = stop-out).
   One warning at 80%, one more at 90%; resets below 70%. */
function marginWarn(){
  const d = D(); let nl = d.mw || 0; const lw = nl;
  if (!d.positions.length) nl = 0;
  else { const a = acct(); if (!a.ok || a.level == null) return; const ratio = a.level > 0 ? STOP_OUT / a.level : 1; if (ratio < .7) nl = 0; else if (ratio >= .9) nl = 2; else if (ratio >= .8 && lw < 1) nl = 1; }
  if (nl === lw || (nl < lw && nl !== 0)) return;
  d.mw = nl; store.save();
  if (nl > lw){ const t = "Liquidation warning", b = `Your CFD margin level is close to the ${STOP_OUT}% stop-out (${nl === 2 ? "90" : "80"}% of the way). Add funds to the Futures wallet or close a position.`;
    try { if (store.notifOn(t)) U.pushNotif("trade", t, b, "bad"); } catch {} toast(t, "bad"); buzz("alert"); }
}
let busy = false;
function check(){
  if (busy || (window.SRVT && SRVT.on())) return; busy = true;
  try {
    const P = D().positions; if (!P.length) return;
    for (const p of P.slice()){
      if (!p.tp && !p.sl) continue;
      const q = quote(p.sym); if (!q || !q.live) continue;
      const at = closePx(p, q), buy = p.side === "buy";
      let why = null;
      if (p.tp && (buy ? at >= p.tp : at <= p.tp)) why = "tp"; else if (p.sl && (buy ? at <= p.sl : at >= p.sl)) why = "sl";
      if (why){ const r = closePos(p.id, why); if (r && r.h){ buzz(why === "tp" ? "win" : "loss"); autoNote(r.h, why); } }
    }
    for (let g = 0; g < 40 && D().positions.length; g++){
      const a = acct(); if (!a.ok || a.level == null || a.level > STOP_OUT) break;
      let worst = null, wp = Infinity;
      for (const p of D().positions){ const q = quote(p.sym); if (!q || !q.live) continue; const v = pnlAt(p, closePx(p, q)); if (v < wp){ wp = v; worst = p; } }
      if (!worst) break;
      const r = closePos(worst.id, "stopout"); if (!r || !r.h) break; buzz("alert"); autoNote(r.h, "stopout");
    }
    marginWarn();
  } finally { busy = false; }
}
/* global engine: runs on every tick of a CFD feed, also while the page is closed */
bus.on("tick", s => { if (REV[s] && D().positions.length) check(); });
setTimeout(check, 4000); setTimeout(check, 12000);

/* ---------- market fills: small realistic slippage (0-2 points, mostly 0) ---------- */
const slipPts = () => { const r = Math.random(); return r < .6 ? 0 : r < .88 ? 1 : 2; };
const slipTxt = s => s ? `slippage ${s} pt${s > 1 ? "s" : ""}` : "no slippage";

/* ---------- trade tones: our own short WebAudio sounds (no samples) ---------- */
let actx = null;
function tone(kind){
  if (document.hidden || window.__appBg || !CFG().sound) return;
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state === "suspended") actx.resume();
    const A = actx, out = A.createGain(); out.gain.value = .9; out.connect(A.destination);
    /* [freq, start, dur, vol, wave] — open: soft click + rising two-note bell; close: click + falling two-note bell */
    const N = kind === "close" ? [[2400, 0, .018, .05, "triangle"], [1318.5, .02, .2, .085, "sine"], [987.8, .1, .32, .08, "sine"]]
                               : [[2600, 0, .018, .05, "triangle"], [1046.5, .02, .18, .08, "sine"], [1568, .09, .34, .085, "sine"]];
    N.forEach(([f, d, dur, vol, w]) => {
      const o = A.createOscillator(), g = A.createGain(), o2 = A.createOscillator(), g2 = A.createGain();
      o.type = w; o.frequency.value = f; o2.type = "sine"; o2.frequency.value = f * 2.01; g2.gain.value = .18;
      o.connect(g); o2.connect(g2); g2.connect(g); g.connect(out);
      const t0 = A.currentTime + d;
      g.gain.setValueAtTime(.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + .005); g.gain.exponentialRampToValueAtTime(.0001, t0 + dur);
      o.start(t0); o2.start(t0); o.stop(t0 + dur + .03); o2.stop(t0 + dur + .03);
    });
  } catch {}
}

/* ---------- inline graphics ---------- */
const SV = {
  cfd: `<svg viewBox="0 0 280 96" width="100%" role="img" aria-label="Price goes up, you profit"><path d="M14 74 L66 62 L108 70 L158 40 L206 46 L262 14" fill="none" stroke="currentColor" stroke-opacity=".45" stroke-width="2" stroke-linejoin="round"/><circle cx="108" cy="70" r="5" style="fill:var(--brand)"/><circle cx="262" cy="14" r="5" style="fill:var(--up)"/><path d="M108 70 L108 86 M262 14 L262 86" stroke="currentColor" stroke-opacity=".25" stroke-dasharray="3 3"/><text x="108" y="94" text-anchor="middle" font-size="9.5" fill="currentColor">Buy 2,400.06</text><text x="258" y="94" text-anchor="end" font-size="9.5" fill="currentColor">Close 2,410.00</text><text x="14" y="14" font-size="10" font-weight="700" style="fill:var(--up)">+99.40 USDT</text></svg>`,
  lot: `<svg viewBox="0 0 280 70" width="100%" role="img" aria-label="Lots"><rect x="8" y="10" width="64" height="30" rx="6" style="fill:var(--brand)" opacity=".9"/><text x="40" y="29" text-anchor="middle" font-size="11" font-weight="700" fill="#fff">1 lot</text><text x="40" y="58" text-anchor="middle" font-size="9.5" fill="currentColor">100 oz of gold</text><rect x="108" y="18" width="20" height="22" rx="4" style="fill:var(--brand)" opacity=".9"/><text x="118" y="33" text-anchor="middle" font-size="8.5" font-weight="700" fill="#fff">.10</text><text x="118" y="58" text-anchor="middle" font-size="9.5" fill="currentColor">0.10 lot = 10 oz</text><rect x="196" y="25" width="8" height="15" rx="3" style="fill:var(--brand)" opacity=".9"/><text x="224" y="58" text-anchor="middle" font-size="9.5" fill="currentColor">0.01 lot = 1 oz</text></svg>`,
  fee: `<svg viewBox="0 0 280 52" width="100%" role="img" aria-label="No fees"><g font-size="10" font-weight="700" fill="currentColor"><rect x="4" y="8" width="84" height="32" rx="8" style="fill:var(--up-bg);stroke:var(--up)"/><text x="46" y="28" text-anchor="middle">No fee</text><rect x="98" y="8" width="84" height="32" rx="8" style="fill:var(--up-bg);stroke:var(--up)"/><text x="140" y="28" text-anchor="middle">No commission</text><rect x="192" y="8" width="84" height="32" rx="8" style="fill:var(--up-bg);stroke:var(--up)"/><text x="234" y="28" text-anchor="middle">No swap</text></g></svg>`
};
/* live spread picture for one symbol: bid | gap | ask, plus ours vs typical bar */
function spreadSvg(d){
  const q = quote(d.sym), b = q ? px(q.bid, d.dp) : "--", a = q ? px(q.ask, d.dp) : "--";
  return `<svg viewBox="0 0 280 104" width="100%" role="img" aria-label="Spread comparison"><text x="8" y="12" font-size="9.5" fill="currentColor">${d.sym} spread</text><rect x="8" y="20" width="264" height="18" rx="5" style="fill:var(--down)" opacity=".22"/><text x="14" y="33" font-size="10" fill="currentColor">Typical broker  ${esc(typTxt(d).replace("~", "≈"))}</text><rect x="8" y="46" width="52.8" height="18" rx="5" style="fill:var(--up)"/><text x="68" y="59" font-size="10" font-weight="700" style="fill:var(--up)">NovaTrade  ${esc(spTxt(d, d.sp))}</text><text x="8" y="90" font-size="9.5" fill="currentColor">Sell (Bid) ${b}   |   Buy (Ask) ${a}</text><text x="8" y="102" font-size="9" fill="currentColor" opacity=".7">The gap between the two prices is the spread</text></svg>`;
}
const H = {
  lev: d => ["Leverage", `<p><b>Leverage</b> lets you control a large position with a small deposit. At 1:1000 you lock 1 USDT of margin for every 1,000 USDT of position.</p><p>Profit and loss are calculated on the full position, so higher leverage means faster gains and faster losses. ${d ? d.sym + " allows up to 1:" + fmt(Math.max(...LEV[d.cat]), 0) + "." : ""}</p>`],
  margin: () => ["Margin", `<p><b>Required margin = position size ÷ leverage.</b> It is locked from your Futures wallet while the trade is open and returned (plus or minus PnL) when you close.</p><p><b>Free margin</b> is what stays available for new trades.</p>`],
  spread: d => ["Spread", `<p>The <b>spread</b> is the gap between the Sell price (Bid) and the Buy price (Ask). It is the only cost of a trade here: no fee, no commission, no swap.</p><p>${d.sym}: <b>${spTxt(d, d.sp)}</b> vs ${typTxt(d)} at typical brokers: <b>80% tighter</b>.</p>${spreadSvg(d)}`],
  stop: () => ["Margin level", `<p><b>Margin level = equity ÷ used margin.</b> If it falls to <b>${STOP_OUT}%</b>, the position with the biggest loss is closed automatically (stop-out). This repeats until the level is back above ${STOP_OUT}%.</p><p>Use a stop loss and a lower leverage to stay far away from it.</p>`],
  pip: d => [d.cat === "forex" ? "Pip value" : "Point value", `<p>${d.cat === "forex" ? "A <b>pip</b>" : "A <b>point</b>"} is ${trim(d.pt)} in the ${d.sym} price. The value shows what 1 ${d.cat === "forex" ? "pip" : "point"} of price move is worth for your lot size, in USDT.</p>`]
};
function how(){
  tipFn("How CFD Trade works", `
  <p><b>1. What is a CFD?</b> A Contract for Difference lets you trade the price move of gold, forex, an index or a coin without owning it. Price up and you bought: profit. Price down and you sold: profit.</p>${SV.cfd}
  <p><b>2. Lots.</b> 1 lot is a fixed amount: forex 100,000 units, gold 100 oz, silver 5,000 oz, oil 1,000 bbl, indices 1 × index, crypto 1 coin. Start small, from 0.01 lot.</p>${SV.lot}
  <p><b>3. Leverage and margin.</b> Up to 1:1000. Margin = position size ÷ leverage. It is locked while the trade is open and returned when you close.</p>
  <p><b>4. The spread, your only cost.</b> You Buy at the Ask and Sell at the Bid. Our spread is 80% tighter than typical brokers, so you start every trade closer to break-even.</p>
  <p><b>5. No fee, no commission, no swap.</b> Nothing is charged to open, hold overnight or close.</p>${SV.fee}
  <p><b>6. 1 USD = 1 USDT.</b> Your balance is in USDT and prices are in USD, so every USD of profit or loss is exactly 1 USDT.</p>
  <p><b>Closing and risk.</b> Longs close at the Bid, shorts at the Ask. Market orders can fill a point or two away from the shown price (slippage). Set a Take Profit and Stop Loss if you wish. If equity falls to ${STOP_OUT}% of used margin, the worst position is closed (stop-out).</p>`);
}

/* ---------- learning: live gold numbers + sheets ---------- */
const FEE = (window.CONFIG && +CONFIG.FEE) || .0001;     // NovaTrade USDⓈ-M taker fee (per side), from js/config.js
const BN_FEE = .0005, GOLD = "XAUUSD";                    // typical public Binance USDⓈ-M taker fee per side (approx)
function gold(){
  const d = SP[GOLD], q = quote(GOLD), P = q ? q.ask : 0, oz = unitsOf(d, .01);
  return {d, P, q, oz, size: P * oz, cfd: oz * d.sp, ex: oz * d.typ, perp: P * oz * FEE * 2, bn: P * oz * BN_FEE * 2,
    lot1: P * d.size, m1000: P * oz / 1000, m1000L: P * d.size / 1000};
}
const u2 = v => v > 0 ? fmt(v, 2) : "--";
const LEARN = [
  {k: "why", t: "Why CFD instead of perp", s: g => `Gold 0.01 lot: <b>${u2(g.cfd)} USDT</b> total cost here vs <b>${u2(g.perp)} USDT</b> on a perp`, art: "cmp"},
  {k: "spread", t: "What is spread", s: g => `Your only cost: the Bid / Ask gap. Gold spread <b>$${trim(g.d.sp)}</b>, typical brokers ${typTxt(g.d)}`, art: "sp"},
  {k: "lot", t: "Lot & margin", s: g => `0.01 lot gold = 1 oz ≈ <b>${u2(g.size)} USDT</b>. Margin at 1:1000: <b>${u2(g.m1000)} USDT</b>`, art: "lot"},
  {k: "lev", t: "Leverage up to 1:1000", s: g => `1 lot gold ≈ <b>${g.lot1 > 0 ? fmt(g.lot1, 0) : "--"} USDT</b> position for <b>${u2(g.m1000L)} USDT</b> margin`, art: "lev"}
];
const ART = {
  cmp: `<svg viewBox="0 0 84 64" width="84" height="64" aria-hidden="true"><rect x="6" y="10" width="14" height="46" rx="3" fill="currentColor" opacity=".22"/><rect x="26" y="26" width="14" height="30" rx="3" fill="currentColor" opacity=".32"/><rect x="46" y="38" width="14" height="18" rx="3" fill="currentColor" opacity=".45"/><rect x="66" y="50" width="14" height="6" rx="2" fill="#fff"/><path d="M66 44l7-6 7 6" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"/></svg>`,
  sp: `<svg viewBox="0 0 84 64" width="84" height="64" aria-hidden="true"><rect x="4" y="18" width="30" height="28" rx="6" fill="#F6465D" opacity=".9"/><rect x="50" y="18" width="30" height="28" rx="6" fill="#2EBD85" opacity=".95"/><path d="M36 32h12" stroke="#fff" stroke-width="2" stroke-dasharray="2 3"/><text x="19" y="36" text-anchor="middle" font-size="10" font-weight="700" fill="#fff">Bid</text><text x="65" y="36" text-anchor="middle" font-size="10" font-weight="700" fill="#fff">Ask</text></svg>`,
  lot: `<svg viewBox="0 0 84 64" width="84" height="64" aria-hidden="true"><rect x="8" y="38" width="22" height="18" rx="3" fill="#FFD36A"/><rect x="34" y="38" width="22" height="18" rx="3" fill="#F5B83D"/><rect x="21" y="18" width="22" height="18" rx="3" fill="#FFC94D"/><rect x="60" y="46" width="16" height="10" rx="2" fill="#fff" opacity=".85"/><text x="68" y="40" text-anchor="middle" font-size="9" font-weight="700" fill="#fff">0.01</text></svg>`,
  lev: `<svg viewBox="0 0 84 64" width="84" height="64" aria-hidden="true"><path d="M6 54h72" stroke="#fff" stroke-opacity=".5" stroke-width="2"/><path d="M14 54L60 20" stroke="#fff" stroke-width="3" stroke-linecap="round"/><circle cx="30" cy="54" r="4" fill="#fff"/><rect x="54" y="8" width="22" height="14" rx="3" fill="#fff" opacity=".9"/><text x="65" y="18" text-anchor="middle" font-size="8" font-weight="800" fill="#2E6BFF">1000x</text></svg>`
};
function learnHTML(k){
  const g = gold(), d = g.d, P = g.P, live = g.q && g.q.live, pxs = g.P > 0 ? fmt(g.P, 2) : "--";
  const note = `<p class="cf-ln-foot">Live gold price used: <b>${pxs}</b>${live ? "" : " (last price, market closed)"}. 1 USD = 1 USDT.</p>`;
  if (k === "why"){
    const rows = [["NovaTrade CFD", "Spread $" + trim(d.sp) + " × 1 oz", g.cfd, "best"], ["Typical CFD broker (Exness-style, approx)", "Spread " + typTxt(d).replace("~", "≈") + " × 1 oz", g.ex, ""], ["NovaTrade perp", fmt(FEE * 100, 2) + "% fee × 2 (open + close)", g.perp, ""], ["Binance perp (typical, approx)", fmt(BN_FEE * 100, 2) + "% taker × 2 (open + close)", g.bn, ""]];
    const mx = Math.max(...rows.map(r => r[2])) || 1;
    return `<div class="cf-ln">
      <p>Same trade on gold: <b>0.01 lot = 1 oz ≈ ${u2(g.size)} USDT</b>. Total cost to open and close it:</p>
      <div class="cf-cmp">${rows.map(([n, m, v, b]) => `<div class="cf-cmp-r ${b}"><div class="cf-cmp-t"><b>${esc(n)}</b><span class="num">${u2(v)} USDT</span></div><div class="cf-cmp-bar"><i style="width:${Math.max(2, v / mx * 100).toFixed(1)}%"></i></div><small>${esc(m)}</small></div>`).join("")}</div>
      <h4>How it is worked out</h4>
      <ul class="cf-ln-ul"><li><b>Perp:</b> a fee on the full position each side. ${u2(g.size)} × ${fmt(FEE * 100, 2)}% = ${g.P > 0 ? fmt(g.perp / 2, 3) : "--"} to open + ${g.P > 0 ? fmt(g.perp / 2, 3) : "--"} to close = <b>${u2(g.perp)} USDT</b>. Perps also pay or receive funding every 8 hours.</li>
      <li><b>CFD:</b> no fee. You only cross the spread once: 1 oz × $${trim(d.sp)} = <b>${u2(g.cfd)} USDT</b> for open + close together. No swap overnight.</li>
      <li>That makes gold on CFD about <b>${g.cfd > 0 ? fmt(g.perp / g.cfd, 0) : "--"}× cheaper</b> than our perp and about <b>${g.cfd > 0 ? fmt(g.bn / g.cfd, 0) : "--"}× cheaper</b> than a typical Binance perp.</li></ul>
      <h4>Size and margin</h4>
      <div class="cf-ln-t"><div><span>0.01 lot</span><b class="num">1 oz · ${u2(g.size)} USDT</b></div><div><span>Margin at 1:1000</span><b class="num">${u2(g.m1000)} USDT</b></div><div><span>1 lot</span><b class="num">100 oz · ${u2(g.lot1)} USDT</b></div><div><span>Margin at 1:1000</span><b class="num">${u2(g.m1000L)} USDT</b></div><div><span>$1 move, 0.01 lot</span><b class="num">1.00 USDT</b></div></div>
      <p class="cf-ln-foot">Binance and Exness figures are typical public rates, for comparison only. They can change.</p>${note}</div>`;
  }
  if (k === "spread") return `<div class="cf-ln"><p>Every market has two prices. <b>Sell (Bid)</b> is what you get when you sell, <b>Buy (Ask)</b> is what you pay when you buy. The small gap between them is the <b>spread</b>.</p>${spreadSvg(d)}
      <ul class="cf-ln-ul"><li>The spread is the <b>only cost</b> of a CFD trade here. No fee, no commission, no swap.</li><li>Gold: <b>$${trim(d.sp)}</b> per oz. 0.01 lot (1 oz) costs <b>${u2(g.cfd)} USDT</b>, 1 lot (100 oz) costs <b>${u2(d.sp * 100)} USDT</b>.</li><li>Typical brokers charge ${typTxt(d)}: we are <b>80% tighter</b>, so a trade reaches break-even sooner.</li><li>A buy starts at a small loss equal to the spread and becomes profit once the Bid rises above your entry.</li></ul>${note}</div>`;
  if (k === "lot") return `<div class="cf-ln"><p>A <b>lot</b> is the trade size. For gold, <b>1 lot = 100 oz</b>, so 0.01 lot = 1 oz. Pick 0.01 to 100 lots.</p>${SV.lot}
      <div class="cf-ln-tb"><div class="h"><span>Lots</span><span>Size</span><span>Value</span><span>Margin 1:1000</span></div>${LOTS.map(l => `<div><span class="num">${lotTxt(l)}</span><span class="num">${unitsTxt(d, l)}</span><span class="num">${g.P > 0 ? fmt(g.P * unitsOf(d, l), 2) : "--"}</span><span class="num">${g.P > 0 ? fmt(g.P * unitsOf(d, l) / 1000, 2) : "--"}</span></div>`).join("")}</div>
      <p><b>Margin = position value ÷ leverage.</b> It is locked while the trade is open and comes back when you close.</p><p>Every $1 gold move is worth <b>1 USDT per 0.01 lot</b> and <b>100 USDT per 1 lot</b>.</p>${note}</div>`;
  if (k === "lev") return `<div class="cf-ln"><p><b>Leverage</b> lets a small margin hold a big position. CFD Trade offers up to <b>1:1000</b> on forex, gold and indices.</p>
      <div class="cf-ln-tb c3"><div class="h"><span>Leverage</span><span>Margin 0.01 lot</span><span>Margin 1 lot</span></div>${[100, 200, 500, 1000].map(l => `<div><span class="num">1:${l}</span><span class="num">${g.P > 0 ? fmt(g.size / l, 2) : "--"}</span><span class="num">${g.P > 0 ? fmt(g.lot1 / l, 2) : "--"}</span></div>`).join("")}</div>
      <ul class="cf-ln-ul"><li>1 lot of gold is a position of about <b>${g.lot1 > 0 ? fmt(g.lot1, 0) : "--"} USDT</b>. At 1:1000 it needs only <b>${u2(g.m1000L)} USDT</b> margin.</li><li>Leverage does not change the profit per $1 move. It only changes how much margin is locked.</li><li>Higher leverage leaves less room before a stop-out. Use a stop loss and size your lots to your wallet.</li></ul>${note}</div>`;
  return "";
}
function learn(k){ const L = LEARN.find(x => x.k === k); if (!L) return; buzz(6); U.sheet(L.t, learnHTML(k)); }

/* ---------- shared pieces ---------- */
const qI = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="M9.2 9.3a2.9 2.9 0 0 1 5.6 1c0 1.9-2.8 2.3-2.8 4"/><circle cx="12" cy="17.6" r=".6" fill="currentColor"/></svg>`;
const hq = k => `<button type="button" class="cf-q" data-h="${k}" aria-label="Help">${qI}</button>`;
const MINUS = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M5 12h14"/></svg>`;
const PLUS = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>`;
function icon(sym, z = 30){
  const d = SP[sym];
  try {
    if (d.cat === "crypto") return UI.coinImg(d.unit, z);
    let p = null; for (const s of d.src){ p = M.get(s); if (p && p.type !== "crypto" && p.type !== "stock") break; p = null; }
    if (d.cat === "indices" && !p) p = M.get(d.src[0]);
    if (p && d.cat !== "commodities") return UI.pairIcon(p, z);
    if (p && (p.type === "metal" || p.type === "commodity")) return UI.pairIcon(p, z);
    return UI.letter(d.sym.slice(0, 3), z);
  } catch { return ""; }
}
function flash(el, v){
  if (!el) return; const t = String(v); if (el.textContent === t) return;
  const old = +el.dataset.v, nv = parseFloat(String(v).replace(/,/g, ""));
  el.textContent = t; el.dataset.v = nv;
  if (isFinite(old) && isFinite(nv) && old !== nv){ el.classList.remove("cf-fu", "cf-fd"); void el.offsetWidth; el.classList.add(nv > old ? "cf-fu" : "cf-fd"); }
}
const CAT_N = Object.fromEntries(CATS);
function rowHTML(s, cur){ const d = SP[s];
  return `<button type="button" class="cf-row ${s === cur ? "on" : ""}" data-sym="${s}" aria-pressed="${s === cur}"><span class="cf-ic">${icon(s, 30)}</span><span class="cf-nm"><b>${s}</b><small><i class="cf-sp">Spread ${spTxt(d, d.sp)}</i></small></span><span class="cf-p dn"><span data-lb="${s}">--</span></span><span class="cf-p up"><span data-la="${s}">--</span></span></button>`; }
function listHTML(cat, cur){
  const head = `<div class="cf-lh"><span>Market</span><span>Sell (Bid)</span><span>Buy (Ask)</span></div>`;
  if (cat === "all") return head + CATS.map(([k, n]) => `<div class="cf-sec">${n}</div>` + ORDER[k].map(s => rowHTML(s, cur)).join("")).join("");
  return head + ORDER[cat].map(s => rowHTML(s, cur)).join("");
}
function updList(root){
  root.querySelectorAll("[data-lb]").forEach(b => { const s = b.dataset.lb, d = SP[s], q = quote(s), a = root.querySelector(`[data-la="${s}"]`);
    flash(b, q ? px(q.bid, d.dp) : "--"); if (a) flash(a, q ? px(q.ask, d.dp) : "--");
    const row = b.closest(".cf-row"); if (row) row.classList.toggle("off", !q || !q.live); });
}
const empty = (t, s) => `<div class="cf-empty"><div class="cf-empty-i">${ic("candle", 22, 1.6)}</div><b>${t}</b><span>${s}</span></div>`;
/* Size = USD value / asset amount (e.g. "5,932 / 0.1" with label "Size USD / BTC") */
const szU = d => d.cat === "forex" ? d.sym.slice(0, 3) : d.cat === "indices" ? "lot" : d.unit;
function szTxt(d, lots, price){ const usd = notionalOf(d, lots, price), u = d.cat === "indices" ? lots : unitsOf(d, lots);
  return `${fmt(usd, usd >= 100 ? 0 : 2)} / ${u >= 1000 ? fmt(u, 0) : String(+(+u).toFixed(4))}`; }
const szCell = (d, lots, price) => `<div><span>Size USD / ${esc(szU(d))}</span><b class="num">${szTxt(d, lots, price)}</b></div>`;
function posHTML(p){
  const d = SP[p.sym], buy = p.side === "buy";
  return `<article class="cf-pos" data-pid="${p.id}"><header><span class="cf-ic">${icon(p.sym, 26)}</span><div class="cf-pn"><b>${p.sym}</b><small><i class="cf-sd ${buy ? "buy" : "sell"}">${buy ? "BUY" : "SELL"}</i> ${fmt(p.lots, 2)} lot · 1:${p.lev}</small></div><div class="cf-pl"><b class="num" data-f="pnl">--</b><small class="num" data-f="roi">--</small></div></header>
    <div class="cf-g"><div><span>Entry</span><b class="num">${px(p.entry, d.dp)}</b></div><div><span>Price</span><b class="num" data-f="now">--</b></div><div><span>Margin</span><b class="num">${fmt(p.margin, 2)}</b></div>
    <div><span>Take profit</span><b class="num">${p.tp ? px(p.tp, d.dp) : "--"}</b></div><div><span>Stop loss</span><b class="num">${p.sl ? px(p.sl, d.dp) : "--"}</b></div>${szCell(d, p.lots, p.entry)}</div>
    <footer><button type="button" class="cf-b2" data-edit>Modify TP/SL</button><button type="button" class="cf-b2 cl" data-close>Close</button></footer></article>`;
}
/* v8.6 history row, short: side, lots, why it closed, PnL; one line with entry -> close and the close time */
function hisHTML(h){
  const d = SP[h.sym] || {dp: 2}, buy = h.side === "buy";
  return `<article class="cf-pos cf-h cf-hs"><header><span class="cf-ic">${SP[h.sym] ? icon(h.sym, 24) : ""}</span><div class="cf-pn"><b>${h.sym}</b><small><i class="cf-sd ${buy ? "buy" : "sell"}">${buy ? "BUY" : "SELL"}</i> ${fmt(h.lots, 2)} lot · ${REASON[h.reason] || "Closed"}${h.part ? " (part)" : ""}</small></div><div class="cf-pl"><b class="num ${cls(h.pnl)}">${sg(h.pnl)} USDT</b><small class="num ${cls(h.pnl)}">${sg(h.roi)}%</small></div></header>
    <div class="cf-hl num"><span>${px(h.entry, d.dp)} → ${px(h.close, d.dp)}</span><span>${U.dateStr(h.tc)}</span></div></article>`;
}
function updPos(root){
  root.querySelectorAll("[data-pid]").forEach(art => { const p = D().positions.find(x => x.id === art.dataset.pid); if (!p) return; const q = quote(p.sym), d = SP[p.sym]; if (!q) return;
    const pn = art.querySelector('[data-f="pnl"]'), ro = art.querySelector('[data-f="roi"]'), nw = art.querySelector('[data-f="now"]');
    const at = closePx(p, q), v = pnlAt(p, at), roi = p.margin > 0 ? v / p.margin * 100 : 0;
    pn.textContent = sg(v) + " USDT"; pn.className = "num " + cls(v); ro.textContent = sg(roi) + "% ROI"; ro.className = "num " + cls(v);
    flash(nw, px(at, d.dp)); art.classList.toggle("off", !q.live); });
}
function eqHTML(){ return `<div><span>Equity</span><b class="num" data-e="eq"></b></div><div><span>Used margin ${hq("margin")}</span><b class="num" data-e="used"></b></div><div><span>Free margin</span><b class="num" data-e="free"></b></div><div><span>Margin level ${hq("stop")}</span><b class="num" data-e="lv"></b></div>`; }
function updEq(root){
  const a = acct(), lv = a.level == null ? "--" : (a.level >= 1e5 ? ">100,000" : fmt(a.level, 0)) + "%", risk = a.level != null && a.level < 100 ? "dn" : "";
  root.querySelectorAll(".cf-eq").forEach(e => {
    if (!e.firstChild) e.innerHTML = eqHTML();
    const set = (k, v, c) => { const x = e.querySelector(`[data-e="${k}"]`); if (x){ x.textContent = v; x.className = "num" + (c ? " " + c : ""); } };
    set("eq", fmt(a.eq, 2)); set("used", fmt(a.used, 2)); set("free", fmt(a.free, 2), a.free < 0 ? "dn" : ""); set("lv", lv, risk);
  });
  root.querySelectorAll("[data-bal]").forEach(b => b.textContent = fmt(a.bal, 2));
  return a;
}
function modifyPos(id, tp, sl){
  { const h = window.SRVT && SRVT.hook("cfd.modify", modifyPos, arguments); if (h) return h.r; }
  const p = D().positions.find(x => x.id === id); if (!p) return {err: "Position not found"};
  const q = quote(p.sym); if (!q) return {err: "No price yet"};
  tp = +tp || 0; sl = +sl || 0; const buy = p.side === "buy";
  if (tp && (buy ? tp <= q.bid : tp >= q.ask)) return {err: "Take profit must be " + (buy ? "above" : "below") + " the current price."};
  if (sl && (buy ? sl >= q.bid : sl <= q.ask)) return {err: "Stop loss must be " + (buy ? "below" : "above") + " the current price."};
  p.tp = tp; p.sl = sl; store.save(); emit(); return {ok: true};
}
/* Modify TP / SL. v8.6: Price or Pips input (1-500 pips from the entry, $ per pip for these lots), ROI sliders (TP to +200%, SL to -75%).
   A slider never gives an invalid price: it stops at the nearest valid price (TP beyond the current price, SL before it). */
function editTpSl(id, after){
  const p = D().positions.find(x => x.id === id); if (!p) return; const d = SP[p.sym], buy = p.side === "buy", dir = buy ? 1 : -1, pt = Math.pow(10, -d.dp);
  const MX = {tp: 200, sl: 75}, PIPN = d.cat === "forex" ? "pips" : "points";
  let mode = "px";
  const pv = () => pipVal(d, p.lots, p.entry);
  const roiOf = v => v ? Math.max(pnlAt(p, v), -p.margin) / p.margin * 100 : null;
  const pxOf = roi => { let dv = roi / 100 * p.margin / p.units; if (d.kind === "b") dv *= p.entry; return rnd(p.entry + dir * dv, d.dp); };
  const pipsOf = v => v ? Math.round(Math.abs(v - p.entry) / d.pt) : 0;
  const pipPx = (k, n) => rnd(p.entry + (k === "tp" ? dir : -dir) * n * d.pt, d.dp);
  /* nearest valid price for k at the current quote */
  const valid = (k, v) => { const q = quote(p.sym); if (!q || !v) return v; const cur = buy ? q.bid : q.ask;
    if (k === "tp") return dir * (v - cur) > 0 ? v : rnd(cur + dir * pt, d.dp);
    return dir * (cur - v) > 0 ? v : rnd(cur - dir * pt, d.dp); };
  const blk = (k, n) => `<div class="cf-ts" data-k="${k}"><label class="cf-in lg"><span>${n}</span><input id="m${k}" type="text" inputmode="decimal" autocomplete="off" placeholder="Not set"><i class="cf-tpu" data-u="${k}"></i></label>
    <div class="dslider cf-ts-sl"><div class="tr"></div><div class="fl" data-fl="${k}"></div>${[0, 25, 50, 75, 100].map(v => `<i class="nd" style="left:${v}%" data-nd="${v}"></i>`).join("")}<div class="th" data-th="${k}"></div><input type="range" min="0" max="${MX[k]}" step="1" value="0" data-r="${k}" aria-label="${n} ROI"></div>
    <div class="cf-ts-tk"><span>0%</span><span>${k === "sl" ? "-" : "+"}${MX[k]}%</span></div><p class="cf-ts-n" data-note="${k}"></p></div>`;
  U.sheet("Modify TP / SL", `<div class="cf-sh"><div class="cf-sh-h"><span class="cf-ic">${icon(p.sym, 28)}</span><div><b>${p.sym} · ${buy ? "Buy" : "Sell"} ${fmt(p.lots, 2)} lot</b><small>Entry ${px(p.entry, d.dp)} · now <span data-n>--</span></small></div></div>
    <div class="cf-tpm cf-tpm2" role="radiogroup" aria-label="TP / SL input"><button type="button" data-mm="px" role="radio" class="on" aria-checked="true">Price</button><button type="button" data-mm="pp" role="radio" aria-checked="false">${PIPN[0].toUpperCase() + PIPN.slice(1)}</button></div>
    <p class="cf-pipv" data-pipv>1 ${PIPN.slice(0, -1)} = <b class="num">${fmt(pv(), 2)} USDT</b> for ${fmt(p.lots, 2)} lot</p>
    ${blk("tp", "Take profit")}${blk("sl", "Stop loss")}
    <p class="cf-fine">Leave a field empty to remove it. ${buy ? "Take profit must be above and stop loss below the current Sell price." : "Take profit must be below and stop loss above the current Buy price."}</p>
    <div class="cf-err" id="merr" role="alert"></div><button type="button" class="cf-save" id="msave">Save</button></div>`, el => {
    const tp = el.querySelector("#mtp"), sl = el.querySelector("#msl"), err = el.querySelector("#merr"), I = {tp, sl}, P = {tp: p.tp || 0, sl: p.sl || 0};   /* P = the price that will be saved */
    const n = el.querySelector("[data-n]"), q0 = quote(p.sym); if (q0) n.textContent = px(buy ? q0.bid : q0.ask, d.dp);
    const show = k => { I[k].value = !P[k] ? "" : mode === "pp" ? String(pipsOf(P[k])) : String(P[k]); };
    const paint = (k, from, adj) => {
      const v = P[k], roi = roiOf(v), mag = roi == null ? 0 : Math.max(0, Math.min(MX[k], k === "tp" ? roi : -roi)), f = mag / MX[k] * 100;
      if (from !== "r") el.querySelector(`[data-r="${k}"]`).value = mag;
      el.querySelector(`[data-fl="${k}"]`).style.width = f + "%"; el.querySelector(`[data-th="${k}"]`).style.left = f + "%";
      el.querySelectorAll(`[data-k="${k}"] [data-nd]`).forEach(x => x.classList.toggle("on", +x.dataset.nd <= f && v > 0));
      const u = el.querySelector(`[data-u="${k}"]`); u.textContent = v ? (mode === "pp" ? px(v, d.dp) : pipsOf(v) + " " + PIPN) : "";
      const est = v ? Math.max(pnlAt(p, v), -p.margin) : null;
      el.querySelector(`[data-note="${k}"]`).innerHTML = v ? `Est. PnL <b class="num ${cls(est)}">${sg(est)} USDT (${roi >= 0 ? "+" : ""}${fmt(roi, 2)}%)</b>${adj ? ` · <span class="dn">moved to the nearest valid price</span>` : ""}` : `Type a ${mode === "pp" ? "number of " + PIPN + " (1-500)" : "price"} or drag to set ${k === "tp" ? "take profit" : "stop loss"} by ROI.`;
    };
    ["tp", "sl"].forEach(k => {
      I[k].addEventListener("input", () => {
        const raw = +I[k].value || 0;
        if (mode === "pp"){ const nn = raw ? Math.max(1, Math.min(500, Math.round(raw))) : 0; P[k] = nn ? pipPx(k, nn) : 0; }
        else P[k] = raw;
        err.textContent = ""; paint(k, "px");
      });
      I[k].addEventListener("blur", () => { if (mode === "pp" && I[k].value) show(k); });
      el.querySelector(`[data-r="${k}"]`).oninput = e => { const r = +e.target.value; let v = r ? pxOf(k === "sl" ? -r : r) : 0, adj = false; if (v){ const w = valid(k, v); adj = w !== v; v = w; } P[k] = v; show(k); paint(k, "r", adj); };
      show(k); paint(k);
    });
    el.querySelectorAll("[data-mm]").forEach(b => b.onclick = () => { mode = b.dataset.mm; buzz(5); el.querySelectorAll("[data-mm]").forEach(x => { const on = x === b; x.classList.toggle("on", on); x.setAttribute("aria-checked", on); });
      ["tp", "sl"].forEach(k => { I[k].inputMode = mode === "pp" ? "numeric" : "decimal"; I[k].placeholder = mode === "pp" ? "1-500 " + PIPN : "Not set"; show(k); paint(k); }); });
    el.querySelector("#msave").onclick = () => {
      const r = modifyPos(id, P.tp || "", P.sl || "");
      if (r.err){ err.textContent = r.err; return; }
      buzz(10); U.closeLayer(); toast("TP/SL updated: " + p.sym, "ok"); after && after(); check();
    };
  });
}
/* ---------- confirmation sheets (open / close) with a live price ---------- */
function confirmSheet({kind, title, rows, note, ok, tone: tn, live, force}){
  if (!force && !confOn(kind)) return Promise.resolve(true);
  return new Promise(res => {
    let done = false, iv = 0; const fin = v => { if (done) return; done = true; clearInterval(iv); res(v); };
    U.sheet(title, `<div class="cf-rows cf-cfm">${rows.map(([k, v, a]) => `<div><span>${esc(k)}</span><b class="num"${a ? ` data-cl="${a}"` : ""}>${v}</b></div>`).join("")}</div>
      ${note ? `<p class="cf-fine" style="text-align:left">${note}</p>` : ""}
      ${force ? "" : `<label class="cf-skip"><input type="checkbox" id="cfSkipX"><span>Don't ask again<small>Turn it back on in Trade settings on this page</small></span></label>`}
      <div class="cf-btns"><button class="btn btn-ghost" data-no>Cancel</button><button class="btn ${tn === "up" ? "btn-up" : tn === "down" ? "btn-down" : "btn-primary"}" data-yes>${esc(ok)}</button></div>`, el => {
      el.querySelector("[data-no]").onclick = () => { buzz(6); fin(false); U.closeLayer(); };
      el.querySelector("[data-yes]").onclick = () => { const sk = el.querySelector("#cfSkipX"); if (sk && sk.checked) setConf(kind, false); fin(true); U.closeLayer(); };
      if (live){ const tickF = () => { if (!el.isConnected || done){ clearInterval(iv); return; } const v = live(); for (const k in v){ const x = el.querySelector(`[data-cl="${k}"]`); if (x){ x.innerHTML = v[k]; } } }; tickF(); iv = setInterval(tickF, 400); }
    }, () => fin(false));
  });
}

/* ---------- home: "How to trade CFD" step guide with small mock-ups of the pair screen ---------- */
function guideHTML(){
  const st = (n, t, x, g) => `<li class="cf-gd-s"><div class="cf-gd-n">${n}</div><div class="cf-gd-b"><b>${t}</b><p>${x}</p><div class="cf-gd-m" aria-hidden="true">${g}</div></div></li>`;
  const g1 = `<div class="cf-gd-row"><span class="cf-gd-ic">Au</span><span class="cf-gd-nm"><b>XAUUSD</b><small>Gold</small></span><span class="dn num">2,650.12</span><span class="up num">2,650.18</span></div>`;
  const g2 = `<div class="cf-gd-lot"><i>${MINUS}</i><span><small>Lots</small><b class="num">0.01</b></span><i>${PLUS}</i></div><div class="cf-gd-chips"><span class="on">0.01</span><span>0.1</span><span>0.5</span><span>1</span></div>`;
  const g3 = `<div class="cf-gd-go"><span class="sell"><small>Sell</small><b class="num">2,650.12</b></span><span class="buy"><small>Buy</small><b class="num">2,650.18</b></span></div>`;
  const g4 = `<div class="cf-gd-ch"><svg viewBox="0 0 240 64" width="100%" height="64" preserveAspectRatio="none"><path d="M0 50 L24 44 L48 47 L72 36 L96 40 L120 30 L144 33 L168 22 L192 26 L216 16 L240 18" fill="none" stroke="currentColor" stroke-opacity=".5" stroke-width="1.6"/><path d="M0 40 H240" stroke="var(--up)" stroke-width="1.2" stroke-dasharray="4 3"/></svg><span class="cf-gd-lb"><em>Buy 0.01 lot</em><b class="num">+1.24</b></span></div>
    <div class="cf-gd-pos"><span><i class="cf-sd buy">BUY</i> <b>XAUUSD</b> 0.01 lot</span><b class="num up">+1.24 USDT</b></div>`;
  return `<section class="cf-card cf-gd" aria-label="How to trade CFD"><h3>How to trade CFD</h3><ol>
    ${st(1, "Open a pair", "Tap any market above, for example Gold, to open its chart and trade panel.", g1)}
    ${st(2, "Set your lots", "Pick a lot size with − / + or a quick chip. 0.01 lot is the smallest trade.", g2)}
    ${st(3, "Tap Sell or Buy", "Buy if you think the price goes up, Sell if you think it goes down. Add TP / SL if you wish.", g3)}
    ${st(4, "Track and close", "Your trade shows on the chart with live PnL and in Positions, where you can modify or close it.", g4)}
  </ol></section>`;
}

/* x on the home "Open positions" card: always asks, shows the live PnL, closes the whole position */
async function quickClose(id){
  const p = D().positions.find(x => x.id === id); if (!p) return; const pd = SP[p.sym], buy = p.side === "buy";
  const q0 = quote(p.sym); if (!q0 || !q0.live){ buzz("err"); toast(q0 && q0.closed ? "Market closed: You can close once it reopens" : "Price not live: Try again in a moment", "bad"); return; }
  buzz(8);
  const ok = await confirmSheet({kind: "cfdClose", force: true, title: `Close ${p.sym}`, ok: "Close position", tone: "primary",
    rows: [["Position", `<span class="${buy ? "up" : "dn"}">${buy ? "Buy" : "Sell"}</span> ${lotTxt(p.lots)} lot · 1:${p.lev}`], ["Entry", px(p.entry, pd.dp)], ["Close price", "--", "px"], ["Est. PnL", "--", "pl"], ["ROI", "--", "roi"]],
    note: `Closes the whole position at the ${buy ? "Sell (Bid)" : "Buy (Ask)"} price; the fill can differ by a point or two (slippage).`,
    live: () => { const q = quote(p.sym); if (!q) return {}; const at = closePx(p, q), v = pnlAt(p, at); return {px: px(at, pd.dp), pl: `<span class="${cls(v)}">${sg(v)} USDT</span>`, roi: `<span class="${cls(v)}">${sg(p.margin > 0 ? v / p.margin * 100 : 0)}%</span>`}; }});
  if (!ok) return;
  const r = closePos(id, "manual", slipPts());
  if (r && r.err){ buzz("err"); toast(r.err, "bad"); return; }
  if (!r || !r.h) return; tone("close"); buzz("close");
  toast(`Closed ${r.h.sym} at ${px(r.h.close, pd.dp)} (${slipTxt(r.h.slip)}): ${sg(r.h.pnl)} USDT`, r.h.pnl >= 0 ? "ok" : "bad");
}


/* v8.7 Close all: choose All / Profitable / Losing, then a confirm with the live total PnL. One sound + haptic when done. */
const floatOf = p => { const q = quote(p.sym); return q ? pnlAt(p, closePx(p, q)) : 0; };
const pickSet = m => D().positions.filter(p => m === "win" ? floatOf(p) > .004 : m === "loss" ? floatOf(p) < -.004 : true);
function closeAllChoice(){
  return new Promise(res => {
    let done = false, iv = 0; const fin = v => { if (done) return; done = true; clearInterval(iv); res(v); };
    const row = (m, t, sub) => `<button type="button" class="cf-ca-b" data-m="${m}"><span><b>${t}</b><small>${sub}</small></span><em class="num" data-cn="${m}">--</em></button>`;
    U.sheet("Close all positions", `<div class="cf-ca">${row("all", "Close all", "Every open CFD position")}${row("win", "Close all profitable", "Only positions in profit")}${row("loss", "Close all losing", "Only positions in loss")}<p class="cf-fine" style="text-align:left">Each position closes at its current Bid / Ask price. You see the live total PnL before you confirm.</p></div>`, el => {
      const tickF = () => { if (!el.isConnected || done){ clearInterval(iv); return; } ["all", "win", "loss"].forEach(m => { const L = pickSet(m), t = L.reduce((a, p) => a + floatOf(p), 0), e = el.querySelector(`[data-cn="${m}"]`); if (e){ e.innerHTML = `${L.length} · <span class="${cls(t)}">${sg(t)} USDT</span>`; e.parentNode.disabled = !L.length; } }); };
      tickF(); iv = setInterval(tickF, 500);
      el.querySelectorAll("[data-m]").forEach(b => b.onclick = () => { if (b.disabled) return; buzz(8); fin(b.dataset.m); U.closeLayer(); });
    }, () => fin(null));
  });
}
async function closeAll(after){
  if (!D().positions.length){ toast("No open positions", "info"); return; }
  const m = await closeAllChoice(); if (!m) return;
  if (!pickSet(m).length){ toast(m === "win" ? "No profitable positions" : "No losing positions", "info"); return; }
  const nm = m === "win" ? "profitable" : m === "loss" ? "losing" : "all";
  const sum = () => { const L = pickSet(m), t = L.reduce((a, p) => a + floatOf(p), 0); return {n: L.length, t}; };
  const ok = await confirmSheet({kind: "cfdClose", force: true, title: m === "all" ? "Close all positions" : `Close ${nm} positions`, ok: "Close now", tone: "primary",
    rows: [["Positions", "--", "n"], ["Est. total PnL", "--", "pl"]],
    note: "Every position closes at the current Bid / Ask price; fills can differ by a point or two (slippage).",
    live: () => { const v = sum(); return {n: String(v.n), pl: `<span class="${cls(v.t)}">${sg(v.t)} USDT</span>`}; }});
  if (!ok) return;
  /* the list is taken again after the confirm: positions that changed meanwhile are handled by what is true now */
  const ids = pickSet(m).map(p => p.id); let n = 0, tot = 0, err = "";
  for (const id of ids){ const r = closePos(id, "manual", slipPts()); if (r && r.h){ n++; tot += r.h.pnl; } else if (r && r.err) err = r.err; }
  if (n){ tone("close"); buzz("close"); toast(`Closed ${n} position${n > 1 ? "s" : ""}: ${sg(tot)} USDT`, tot >= 0 ? "ok" : "bad"); }
  if (err){ buzz("err"); toast(err, "bad"); }
  after && after();
}

/* ======================================================================= HOME (#/cfd) ======================================================================= */
const STRIP = `<div class="tabs pd-strip" style="gap:20px;margin:0 -16px;padding:4px 16px 0;border:0"><a class="tab" href="#/futures/BTCUSDT" style="font-size:17px">USDⓈ-M</a></div>`;
function homePage(){
  let cat = "all"; try { const c = sessionStorage.getItem("cfd_cat"); if (c === "all" || CAT_N[c]) cat = c; } catch {}
  let root = null, offs = [], raf = 0, dead = false, banT = 0, banHold = 0, banI = 0;
  const q$ = s => root && root.querySelector(s);
  let view = "mk"; try { const v = sessionStorage.getItem("cfd_view"); if (v === "pos" || v === "his") view = v; } catch {}
  const html = `<div class="cf-root cf-home">${STRIP}
    <nav class="cf-vt" role="tablist" aria-label="CFD sections">${[["mk", "Markets"], ["pos", "Positions"], ["his", "History"]].map(([k, l]) => `<button type="button" role="tab" data-v="${k}">${l}</button>`).join("")}</nav>
    <section class="cf-card cf-hd">
      <div class="cf-hd-t"><h1>CFD Trade</h1>${UI.feeBadge("cfd")}<button type="button" class="ac-pill ${window.ACCT && ACCT.isReal() ? "real" : "demo"}" data-acct aria-label="Switch account">${window.ACCT ? ACCT.label() : "Demo"}${ic("chevd", 12, 2.4)}</button><button type="button" class="cf-how" data-how aria-label="How CFD Trade works">${ic("info", 15, 2)}<span>How it works</span></button></div>
      <div class="cf-hd-b"><div class="cf-bal"><span class="cf-k">Futures wallet</span><b class="num"><span data-bal>0.00</span> <small>USDT</small></b></div><button type="button" class="cf-xf" data-xf aria-label="Transfer to Futures wallet">${ic("plus", 16, 2.4)}<span>Transfer</span></button></div>
    </section>
    <div id="cfvPos" hidden></div>
    <section class="cf-ban" data-mk aria-label="Learn CFD trading" aria-roledescription="carousel">
      <div class="cf-ban-tr" id="cfBan">${LEARN.map((L, i) => `<button type="button" class="cf-sl s${i}" data-learn="${L.k}" aria-label="${esc(L.t)}"><span class="cf-sl-tx"><b>${esc(L.t)}</b><span data-ls="${L.k}"></span><em>Learn more ${ic("chev", 11, 2.4)}</em></span><span class="cf-sl-art">${ART[L.art]}</span></button>`).join("")}</div>
      <div class="cf-dots" role="tablist">${LEARN.map((L, i) => `<button type="button" data-dot="${i}" aria-label="Slide ${i + 1}"></button>`).join("")}</div>
    </section>
    <nav class="cf-cats" data-mk role="tablist" aria-label="Markets"><button type="button" role="tab" data-cat="all">All</button>${CATS.map(([k, l]) => `<button type="button" role="tab" data-cat="${k}">${l}</button>`).join("")}</nav>
    <section class="cf-card cf-hpos" id="cfHPos" hidden></section>
    <section class="cf-card cf-list" data-mk id="cfList" aria-label="Markets"></section>
    <div data-mk>${guideHTML()}</div>
  </div>`;
  function setCat(c){
    cat = c; try { sessionStorage.setItem("cfd_cat", c); } catch {}
    root.querySelectorAll("[data-cat]").forEach(b => { b.classList.toggle("on", b.dataset.cat === cat); b.setAttribute("aria-selected", b.dataset.cat === cat); });
    q$("#cfList").innerHTML = listHTML(cat, null); updList(q$("#cfList"));
  }
  function fillBanner(){ const g = gold(); root.querySelectorAll("[data-ls]").forEach(e => { const L = LEARN.find(x => x.k === e.dataset.ls); const h = L.s(g); if (e._h !== h){ e._h = h; e.innerHTML = h; } }); }
  function dots(i){ root.querySelectorAll("[data-dot]").forEach(b => { const on = +b.dataset.dot === i; b.classList.toggle("on", on); b.setAttribute("aria-selected", on); }); }
  function goSlide(i, smooth){ const tr = q$("#cfBan"); if (!tr) return; banI = (i + LEARN.length) % LEARN.length; tr.scrollTo({left: banI * tr.clientWidth, behavior: smooth ? "smooth" : "auto"}); dots(banI); }
  let vSig = "";
  function setView(v, keep){
    view = v; try { sessionStorage.setItem("cfd_view", v); } catch {}
    root.querySelectorAll("[data-v]").forEach(b => { const on = b.dataset.v === v; b.classList.toggle("on", on); b.setAttribute("aria-selected", on); });
    root.querySelectorAll("[data-mk]").forEach(e => { e.hidden = v !== "mk"; });
    const hp = q$("#cfHPos"); if (hp) hp.classList.toggle("cf-vhide", v !== "mk");
    const pv = q$("#cfvPos"); pv.hidden = v === "mk"; vSig = ""; renderV(true); if (!keep) window.scrollTo(0, 0);
  }
  function renderV(force){
    if (view === "mk") return; const box = q$("#cfvPos"); if (!box) return;
    const P = D().positions, Hs = D().history;
    const sig = view + "|" + (view === "pos" ? P.map(p => p.id + ":" + p.tp + ":" + p.sl + ":" + p.lots).join(",") : Hs.length + ":" + (Hs[0] ? Hs[0].id : ""));
    if (!force && sig === vSig){ if (view === "pos") updPos(box); return; } vSig = sig;
    if (view === "pos") box.innerHTML = `<section class="cf-card"><div class="cf-eq"></div></section>${P.length ? `<div class="cf-ca-h"><b>Open positions (${P.length})</b><button type="button" class="cf-b2 cl" data-closeall>Close all</button></div><div class="cf-solo">${P.slice().reverse().map(posHTML).join("")}</div>` : `<section class="cf-card">${empty("No open positions", "Open a trade from the Markets tab.")}</section>`}`;
    else box.innerHTML = Hs.length ? `<div class="cf-solo">${Hs.slice(0, 100).map(hisHTML).join("")}</div>` : `<section class="cf-card">${empty("No closed trades yet", "Closed trades show their close price, PnL and ROI here.")}</section>`;
    updEq(root); updPos(box);
  }
  let hSig = "";
  function updHPos(){
    const box = q$("#cfHPos"), P = D().positions; if (!box) return;
    const sig = P.map(p => p.id).join(",");
    if (sig !== hSig){ hSig = sig; box.hidden = !P.length;
      box.innerHTML = P.length ? `<div class="cf-hp-h"><b>Open positions (${P.length})</b><span>Floating PnL <b class="num" data-hfl>--</b></span></div>` + P.slice().reverse().slice(0, 5).map(p => `<div class="cf-hp" data-hp="${p.id}"><button type="button" class="cf-hp-go" data-sym="${p.sym}"><span class="cf-ic">${icon(p.sym, 24)}</span><span class="cf-nm"><b>${p.sym}</b><small><i class="cf-sd ${p.side === "buy" ? "buy" : "sell"}">${p.side === "buy" ? "BUY" : "SELL"}</i> ${fmt(p.lots, 2)} lot</small></span><b class="num" data-hpl>--</b></button><button type="button" class="cf-hp-x" data-hpx="${p.id}" aria-label="Close ${p.sym} position">${ic("x", 14, 2.4)}</button></div>`).join("") : ""; }
    if (!P.length) return;
    let fl = 0; P.forEach(p => { const q = quote(p.sym), v = q ? pnlAt(p, closePx(p, q)) : 0; fl += v; const e = box.querySelector(`[data-hp="${p.id}"] [data-hpl]`); if (e){ e.textContent = sg(v) + " USDT"; e.className = "num " + cls(v); } });
    const f = box.querySelector("[data-hfl]"); if (f){ f.textContent = sg(fl) + " USDT"; f.className = "num " + cls(fl); }
  }
  function tick(){ raf = 0; if (dead || !root) return; if (view === "mk"){ updList(q$("#cfList")); updHPos(); } renderV(false); updEq(root); }
  const sched = () => { if (!raf && !dead) raf = requestAnimationFrame(tick); };
  function mount(view){
    root = (view || document).querySelector(".cf-home"); dead = false; if (!root) return;
    root.querySelectorAll("[data-acct]").forEach(b => b.onclick = e => { e.stopPropagation(); if (window.ACCT) ACCT.sheet(); });
    root.addEventListener("click", e => {
      const t = e.target; let b;
      if ((b = t.closest("[data-how]"))){ buzz(6); return how(); }
      if ((b = t.closest("[data-xf]"))){ buzz(10); return UI.transferSheet({to: W}); }
      if ((b = t.closest("[data-learn]"))) return learn(b.dataset.learn);
      if ((b = t.closest("[data-dot]"))){ buzz(6); banHold = Date.now(); return goSlide(+b.dataset.dot, true); }
      if ((b = t.closest("[data-cat]"))){ buzz(6); if (b.dataset.cat !== cat) setCat(b.dataset.cat); return; }
      if ((b = t.closest("[data-v]"))){ buzz(6); if (b.dataset.v !== view) setView(b.dataset.v); return; }
      if ((b = t.closest("[data-closeall]"))){ buzz(8); return closeAll(() => renderV(true)); }
      if ((b = t.closest("[data-edit]"))){ buzz(6); return editTpSl(b.closest("[data-pid]").dataset.pid, () => renderV(true)); }
      if ((b = t.closest("[data-close]"))){ return quickClose(b.closest("[data-pid]").dataset.pid).then(() => renderV(true)); }
      if ((b = t.closest("[data-hpx]"))){ buzz(6); return quickClose(b.dataset.hpx); }
      if ((b = t.closest("[data-sym]"))){ buzz(6); try { sessionStorage.setItem("cfd_sym", b.dataset.sym); } catch {} location.hash = "#/cfd/" + b.dataset.sym; return; }
      if ((b = t.closest(".cf-q"))){ const f = H[b.dataset.h]; if (f){ buzz(6); const r = f(SP.XAUUSD); tipFn(r[0], r[1]); } }
    });
    const tr = q$("#cfBan"); let st = 0;
    tr.addEventListener("scroll", () => { clearTimeout(st); st = setTimeout(() => { if (!tr.clientWidth) return; banI = Math.round(tr.scrollLeft / tr.clientWidth); dots(banI); }, 90); }, {passive: true});
    tr.addEventListener("pointerdown", () => { banHold = Date.now(); }, {passive: true});
    tr.addEventListener("touchstart", () => { banHold = Date.now(); }, {passive: true});
    banT = setInterval(() => { if (dead || document.hidden || Date.now() - banHold < 8000) return; goSlide(banI + 1, true); }, 5000);
    offs.push(() => { clearInterval(banT); clearTimeout(st); });
    offs.push(bus.on("tick", s => { if (REV[s]) sched(); }));
    offs.push(bus.on("cfd", sched)); offs.push(bus.on("balance", sched));
    setCat(cat); fillBanner(); dots(0); setView(view, true); tick();
    const iv = setInterval(() => { sched(); if (view === "mk") fillBanner(); }, 3000); offs.push(() => clearInterval(iv));
  }
  function unmount(){ dead = true; if (raf) cancelAnimationFrame(raf); raf = 0; offs.forEach(f => { try { f(); } catch {} }); offs = []; root = null; }
  return {html, title: "CFD Trade", mount, unmount};
}

/* ======================================================================= PAIR (#/cfd/SYM) ======================================================================= */
const TFS = ["1s", "5s", "30s", "1m", "5m", "15m", "1h", "4h", "1d"];
function pairPage(sym){
  const d = SP[sym], g0 = CFG();
  try { sessionStorage.setItem("cfd_sym", sym); } catch {}
  const st = {view: "chart", tab: "pos", lots: g0.lot, lev: levFor(d.cat), defLot: g0.lot, tpOpen: false, tpm: "px"};
  let root = null, offs = [], raf = 0, dead = false, chartOn = false, retry = 0, posSig = "", othSig = "", lineKey = "", plRaf = 0;
  const q$ = s => root && root.querySelector(s);
  const maxLev = Math.max(...LEV[d.cat]);
  const html = `<div class="cf-root cf-pair">
    <header class="cp-head cf-ph"><button class="icon-btn" data-back aria-label="Back">${ic("back", 20)}</button>
      <div class="grow"><button type="button" class="nm" data-pick aria-label="Switch instrument"><span class="cf-ic">${icon(sym, 20)}</span><span>${sym}</span><span class="perp">CFD</span>${ic("chevd", 12)}</button><div class="cp-sub">${esc(d.name)}${UI.feeBadge("cfd")}</div></div>
      <button class="icon-btn" data-star aria-label="Favorite"></button><button class="icon-btn" data-alert aria-label="Price alert">${ic("bell", 19)}</button></header>
    <div class="cp-tabs" role="tablist"><button type="button" role="tab" data-pt="chart">Chart</button><button type="button" role="tab" data-pt="pos">Positions (0)</button><button type="button" role="tab" data-pt="his">History</button><button type="button" role="tab" data-pt="info">Info</button></div>
    <div id="cfvChart">
      <div class="cf-px"><div class="cf-px-l"><b class="num" data-big>--</b><span class="num" data-chg></span><div class="cf-mkt" data-mkt role="status"></div></div>
        <div class="cf-ohlc"><span>Open</span><b class="num" data-ko>--</b><span>High</span><b class="num" data-kh>--</b><span>Prev close</span><b class="num" data-kc>--</b><span>Low</span><b class="num" data-kl>--</b></div></div>
      <div class="cf-chartbox"><div id="cfChart"></div></div>
      <section class="cf-card cf-one" id="cfOrder">
        <div class="cf-lots"><button type="button" data-lm aria-label="Decrease lots">${MINUS}</button><label class="cf-lotin"><span>Lots</span><input id="cfLot" type="text" inputmode="decimal" autocomplete="off" aria-label="Lots" placeholder="0.01"></label><button type="button" data-lp aria-label="Increase lots">${PLUS}</button></div>
        <div class="cf-chips" id="cfLots">${LOTS.map(v => `<button type="button" data-lot="${v}">${v}</button>`).join("")}</div>
        <div class="cf-trade"><button type="button" class="cf-go sell" data-side="sell"><small>Sell</small><b class="num" data-px="bid">--</b></button><button type="button" class="cf-sprd" data-h="spread" aria-label="Spread"><b class="num">${esc(spTxt(d, d.sp).replace(/ pips?| pts|\$/g, "").replace(/\.0+$/, ""))}</b></button><button type="button" class="cf-go buy" data-side="buy"><small>Buy</small><b class="num" data-px="ask">--</b></button></div>
        <div class="cf-ft"><span class="cf-mg">Margin <b class="num" data-mg>--</b> <button type="button" class="cf-levb" data-golev aria-label="Change leverage">1:${st.lev}</button></span><button type="button" class="cf-fm" data-xf aria-label="Transfer to Futures wallet">Free margin <b class="num" data-fm>--</b> ${ic("plus", 12, 2.6)}</button></div>
        <button type="button" class="cf-tpt" data-tpt aria-expanded="false"><span>TP / SL</span><em data-tpst>Optional</em>${ic("chevd", 12, 2.2)}</button>
        <div class="cf-tpw" id="cfTpBox" hidden><div class="cf-tpm" role="radiogroup" aria-label="TP / SL input"><button type="button" data-tpm="px" role="radio">Price</button><button type="button" data-tpm="pc" role="radio">%</button><button type="button" data-tpm="pp" role="radio">${d.cat === "forex" ? "Pips" : "Points"}</button></div>
          <div class="cf-tpsl"><div class="cf-tpc"><em class="num" data-tpe="tp"></em><label class="cf-in"><span>TP</span><input id="cfTp" type="text" inputmode="decimal" autocomplete="off" placeholder="Price" aria-label="Take profit"><i class="cf-tpu" data-tpu="tp"></i></label></div><div class="cf-tpc"><em class="num" data-tpe="sl"></em><label class="cf-in"><span>SL</span><input id="cfSl" type="text" inputmode="decimal" autocomplete="off" placeholder="Price" aria-label="Stop loss"><i class="cf-tpu" data-tpu="sl"></i></label></div></div><p class="cf-pipv" data-pipv hidden></p></div>
      </section>
      <section class="cf-card cf-acc">
        <div class="cf-eq" id="cfEq"></div>
        <div class="cf-tabs" role="tablist"><button type="button" data-tab="pos"></button><button type="button" data-tab="ord"></button><button type="button" data-tab="his"></button></div>
        <div id="cfBody"></div>
      </section>
      <section class="cf-card cf-set" id="cfSet">
        <h3>Trade settings</h3>
        <div class="cf-fld"><div class="cf-lb"><span>Default leverage ${hq("lev")}</span><em>Max 1:${maxLev}</em></div><div class="cf-chips cf-lev" id="cfLev">${LEV[d.cat].map(v => `<button type="button" data-lev="${v}">1:${v}</button>`).join("")}</div></div>
        <div class="cf-fld"><div class="cf-lb"><span>Default lot</span><em data-dlinfo></em></div>
          <div class="cf-stp"><button type="button" data-dm aria-label="Decrease default lot">${MINUS}</button><input id="cfDefLot" type="text" inputmode="decimal" autocomplete="off" aria-label="Default lot"><button type="button" data-dp aria-label="Increase default lot">${PLUS}</button></div>
          <div class="cf-chips" id="cfDefLots">${LOTS.map(v => `<button type="button" data-dlot="${v}">${v}</button>`).join("")}</div></div>
        <div class="cf-tgs">
          <label class="cf-tg"><span>Confirm before open</span><input type="checkbox" data-tg="cfdOpen"><i></i></label>
          <label class="cf-tg"><span>Confirm before close</span><input type="checkbox" data-tg="cfdClose"><i></i></label>
          <label class="cf-tg"><span>Trade sound</span><input type="checkbox" data-tg="sound"><i></i></label>
        </div>
        <button type="button" class="cf-save" data-save>Save</button>
      </section>
    </div>
    <div id="cfvOther" hidden></div>
  </div>`;

  const lotVal = () => { const v = r2(+((q$("#cfLot") || {}).value || 0)); return v >= .01 && v <= 100 ? v : 0; };
  const defVal = () => { const v = r2(+((q$("#cfDefLot") || {}).value || 0)); return v >= .01 && v <= 100 ? v : 0; };
  /* ----- rendering ----- */
  function updQuote(){
    const q = quote(sym), p = q && q.p;
    const big = q$("[data-big]"); flash(big, q ? px(q.bid, d.dp) : "--"); if (big) big.className = "num " + ((q && q.chg) < 0 ? "dn" : "up");
    const c = q$("[data-chg]"); if (c){ const v = q && q.chg; if (v == null || isNaN(v)){ c.textContent = ""; } else { const prev = q.mid / (1 + v / 100), ab = q.mid - prev; c.textContent = `${ab >= 0 ? "+" : "-"}${fmt(Math.abs(ab), d.dp)} (${v >= 0 ? "+" : ""}${fmt(v, 2)}%)`; c.className = "num " + cls(v); } }
    if (q){ const prev = q.chg != null && !isNaN(q.chg) ? q.mid / (1 + q.chg / 100) : null, set = (k, v) => { const e = q$(`[data-k${k}]`); if (e) e.textContent = v > 0 ? px(v, d.dp) : "--"; };
      set("o", p && p.open > 0 ? p.open : prev); set("h", p && p.high); set("l", p && p.low); set("c", prev); }
    const m = q$("[data-mkt]"); if (m){ const k = !q ? "wait" : q.live ? "on" : q.closed ? "off" : "wait"; if (m.dataset.k !== k){ m.dataset.k = k; m.className = "cf-mkt " + k;
      m.innerHTML = k === "on" ? `<i class="cf-dot"></i>Market open · live prices` : k === "off" ? `${ic("moon", 13, 2)}Market closed · trading resumes at the next session` : `${ic("clock", 13, 2)}Waiting for the live price`; } }
    flash(q$('[data-px="bid"]'), q ? px(q.bid, d.dp) : "--"); flash(q$('[data-px="ask"]'), q ? px(q.ask, d.dp) : "--");
    root.querySelectorAll(".cf-go").forEach(b => b.classList.toggle("off", !q || !q.live));
    syncLines();
  }
  function updOne(){
    const q = quote(sym), lots = lotVal(), a = acct();
    const mg = q$("[data-mg]"); if (mg) mg.textContent = q && lots ? fmt(notionalOf(d, lots, q.ask) / st.lev, 2) + " USDT" : "--";
    const fm = q$("[data-fm]"); if (fm){ fm.textContent = fmt(a.free, 2) + " USDT"; fm.className = "num" + (a.free < 0 ? " dn" : ""); }
    const lb = q$("[data-golev]"); if (lb) lb.textContent = "1:" + st.lev;
    const di = q$("[data-dlinfo]"), dv = defVal(); if (di) di.textContent = dv ? "= " + unitsTxt(d, dv) : "0.01 to 100 lots";
    const ts = q$("[data-tpst]"); if (ts){ const {tp, sl} = tpIn(), f = v => st.tpm === "pc" ? fmt(v, 2).replace(/\.00$/, "") + "%" : st.tpm === "pp" ? fmt(v, 0) + " " + PIPN : px(v, d.dp); ts.textContent = tp || sl ? [tp ? "TP " + f(tp) : "", sl ? "SL " + f(sl) : ""].filter(Boolean).join(" · ") : "Optional"; ts.classList.toggle("on", !!(tp || sl)); }
    updTp(q, lots);
  }
  /* TP / SL of the one-tap panel: Price mode = trigger prices; % mode = ROI on margin (10 = +10% TP / -10% SL), converted per side */
  /* v8.6 Pips mode: 1 to 500 pips (points for non-forex) from the fill price */
  const PIPN = d.cat === "forex" ? "pips" : "points", pipClamp = v => v ? Math.max(1, Math.min(500, Math.round(v))) : 0;
  const tpIn = () => { const t = +q$("#cfTp").value || 0, s2 = +q$("#cfSl").value || 0; return st.tpm === "pp" ? {tp: pipClamp(t), sl: pipClamp(s2)} : {tp: t, sl: s2}; };
  function tpslFor(side, q){
    const v = tpIn(); if (!q) return st.tpm === "px" || !st.tpm ? v : {tp: 0, sl: 0};
    if (st.tpm === "pp"){ const buy = side === "buy", base = buy ? q.ask : q.bid, g = x => x * d.pt * (buy ? 1 : -1); return {tp: v.tp ? rnd(base + g(v.tp), d.dp) : 0, sl: v.sl ? rnd(base - g(v.sl), d.dp) : 0}; }
    if (st.tpm !== "pc") return v;
    const buy = side === "buy", base = buy ? q.ask : q.bid, r = x => x / 100 / st.lev;
    const sl = Math.min(v.sl, 99);
    return {tp: v.tp ? rnd(base * (1 + (buy ? 1 : -1) * r(v.tp)), d.dp) : 0, sl: sl ? rnd(base * (1 - (buy ? 1 : -1) * r(sl)), d.dp) : 0};
  }
  function updTp(q, lots){
    const v = tpIn(), pc = st.tpm === "pc", mg = q && lots ? notionalOf(d, lots, q.ask) / st.lev : 0;
    const pnlOf = (k, val) => {
      if (!val || !q || !lots) return null;
      if (pc) return (k === "tp" ? 1 : -1) * mg * Math.min(val, k === "sl" ? 99 : val) / 100;
      if (st.tpm === "pp") return Math.max((k === "tp" ? 1 : -1) * val * pipVal(d, lots, q.ask), -mg);
      const side = k === "tp" ? (val > q.ask ? "buy" : val < q.bid ? "sell" : null) : (val < q.bid ? "buy" : val > q.ask ? "sell" : null);
      if (!side) return null;
      const v2 = pnlAt({sym, side, entry: side === "buy" ? q.ask : q.bid, units: unitsOf(d, lots)}, val);
      return Math.max(v2, -mg);
    };
    ["tp", "sl"].forEach(k => {
      const e = q$(`[data-tpe="${k}"]`), u = q$(`[data-tpu="${k}"]`); if (!e || !u) return;
      const pl = pnlOf(k, v[k]); e.textContent = pl == null ? "" : sg(pl) + " USDT"; e.className = "num " + (pl == null ? "" : cls(pl));
      let t = "";
      if ((pc || st.tpm === "pp") && v[k] && q){ const b = tpslFor("buy", q)[k], sv = tpslFor("sell", q)[k]; t = `B ${px(b, d.dp)}<br>S ${px(sv, d.dp)}`; }
      if (u._t !== t){ u._t = t; u.innerHTML = t; }
    });
    const pv = q$("[data-pipv]"); if (pv){ pv.hidden = st.tpm !== "pp"; if (st.tpm === "pp") pv.textContent = q && lots ? `1 ${PIPN.slice(0, -1)} = ${fmt(pipVal(d, lots, q.ask), 2)} USDT for ${fmt(lots, 2)} lot · 1 to 500 ${PIPN}` : `Enter 1 to 500 ${PIPN}`; }
  }
  function setTpm(m){
    if (st.tpm === m) return; st.tpm = m; q$("#cfTp").value = ""; q$("#cfSl").value = "";
    root.querySelectorAll("[data-tpm]").forEach(b => { const on = b.dataset.tpm === m; b.classList.toggle("on", on); b.setAttribute("aria-checked", on); });
    q$("#cfTpBox").classList.toggle("cf-pct", m === "pc" || m === "pp");
    ["#cfTp", "#cfSl"].forEach(x => q$(x).placeholder = m === "pc" ? "ROI %" : m === "pp" ? "1-500 " + PIPN : "Price");
    updOne();
  }
  function tabsTxt(){
    const P = D().positions;
    const pt = q$('[data-pt="pos"]'); if (pt) pt.textContent = `Positions (${P.length})`;
    root.querySelectorAll("[data-pt]").forEach(b => { const on = b.dataset.pt === st.view; b.classList.toggle("on", on); b.setAttribute("aria-selected", on); });
  }
  function renderBody(force){
    const body = q$("#cfBody"); if (!body) return;
    const P = D().positions, Hs = D().history, tabs = root.querySelectorAll("[data-tab]");
    tabs[0].textContent = `Positions (${P.length})`; tabs[1].textContent = "Orders (0)"; tabs[2].textContent = "History";
    tabs.forEach(b => { b.classList.toggle("on", b.dataset.tab === st.tab); b.setAttribute("aria-selected", b.dataset.tab === st.tab); });
    const sig = st.tab + "|" + (st.tab === "pos" ? P.map(p => p.id + ":" + p.tp + ":" + p.sl + ":" + p.lots).join(",") : st.tab === "his" ? Hs.length + ":" + (Hs[0] ? Hs[0].id : "") : "");
    if (!force && sig === posSig) return; posSig = sig;
    if (st.tab === "pos") body.innerHTML = P.length ? (P.length > 1 ? `<div class="cf-ca-h"><b>Open positions (${P.length})</b><button type="button" class="cf-b2 cl" data-closeall>Close all</button></div>` : "") + P.slice().reverse().map(posHTML).join("") : empty("No open positions", "Tap Buy or Sell above. Your trade opens at the live price.");
    else if (st.tab === "his") body.innerHTML = Hs.length ? Hs.slice(0, 30).map(hisHTML).join("") + (Hs.length > 30 ? `<button type="button" class="cf-more" data-pt="his">See all history</button>` : "") : empty("No closed trades yet", "Closed trades show their close price, PnL and ROI here.");
    else body.innerHTML = empty("No pending orders", "CFD Trade uses market orders: Buy at the Ask, Sell at the Bid, filled at once.");
    updPos(body);
  }
  function infoHTML(){
    const q = quote(sym), P = q ? q.ask : 0, l = .01, mx = maxLev;
    const rows = [["Instrument", `${sym} · ${esc(d.name)}`], ["Contract size", `1 lot = ${d.cat === "indices" ? "1 × index" : fmt(d.size, 0) + " " + d.unit}`], ["Lot size", "0.01 to 100 · step 0.01"],
      [`Spread ${hq("spread")}`, `${spTxt(d, d.sp)} <small class="up">80% tighter</small>`], ["Typical broker spread", typTxt(d)],
      [`${d.cat === "forex" ? "Pip" : "Point"} value ${hq("pip")}`, P ? `${sm(pipVal(d, l, P))} USDT per 0.01 lot` : "--"],
      [`Leverage ${hq("lev")}`, `Up to 1:${mx}`], [`Margin 0.01 lot ${hq("margin")}`, P ? `${fmt(notionalOf(d, l, P) / st.lev, 2)} USDT at 1:${st.lev}` : "--"],
      ["Fee · Commission · Swap", `<span class="up">0.00 USDT</span>`], ["Stop-out", `${STOP_OUT}% margin level`], ["Trading hours", d.cat === "crypto" ? "24/7" : "Mon to Fri, market hours"], ["Order type", "Market · fills at Bid (Sell) or Ask (Buy)"]];
    return `<section class="cf-card"><h3>${sym} contract</h3><div class="cf-spec">${rows.map(([k, v]) => `<div><span>${k}</span><b class="num">${v}</b></div>`).join("")}</div></section>
      <section class="cf-card cf-sk"><h3>Spread: your only cost</h3><p>You Buy at the Ask and Sell at the Bid. The small gap is the spread. There is no fee, commission or swap, so a trade costs only the spread, paid once for open and close together.</p>${spreadSvg(d)}
        <ul class="cf-ln-ul"><li><b>Benefit:</b> ${sym} spread ${spTxt(d, d.sp)} vs ${typTxt(d)} at typical brokers. You reach break-even sooner.</li></ul>
        <div class="cf-sk-b">${LEARN.map(L => `<button type="button" class="cf-b2" data-learn="${L.k}">${esc(L.t)}</button>`).join("")}</div></section>`;
  }
  function renderOther(force){
    const box = q$("#cfvOther"); if (!box || st.view === "chart") return;
    const P = D().positions, Hs = D().history;
    const sig = st.view + "|" + (st.view === "pos" ? P.map(p => p.id + ":" + p.tp + ":" + p.sl + ":" + p.lots).join(",") : st.view === "his" ? Hs.length + ":" + (Hs[0] ? Hs[0].id : "") : "");
    if (!force && sig === othSig) return; othSig = sig;
    if (st.view === "pos") box.innerHTML = `<section class="cf-card"><div class="cf-eq"></div></section>${P.length ? `<div class="cf-ca-h"><b>Open positions (${P.length})</b><button type="button" class="cf-b2 cl" data-closeall>Close all</button></div><div class="cf-solo">${P.slice().reverse().map(posHTML).join("")}</div>` : `<section class="cf-card">${empty("No open positions", "Open a trade from the Chart tab.")}</section>`}`;
    else if (st.view === "his") box.innerHTML = Hs.length ? `<div class="cf-solo">${Hs.slice(0, 100).map(hisHTML).join("")}</div>` : `<section class="cf-card">${empty("No closed trades yet", "Closed trades show their close price, PnL and ROI here.")}</section>`;
    else box.innerHTML = infoHTML();
    updEq(root); updPos(box);
  }
  function setView(v){
    st.view = v; const ch = q$("#cfvChart"), ot = q$("#cfvOther");
    ch.hidden = v !== "chart"; ot.hidden = v === "chart"; tabsTxt(); renderOther(true);
    if (v === "chart") setTimeout(() => { try { CH.resize && CH.resize(); } catch {} }, 60);
    window.scrollTo(0, 0);
  }
  /* position lines: our own dashed entry line per position with one label "Sell 0.01 lot  -76.87" (live PnL), drawn over the chart
     with CH.geo(). No Bid / Ask lines and no price labels from this page. */
  function syncLines(){
    if (!chartOn) return;
    const P = D().positions.filter(p => p.sym === sym);
    const key = P.map(p => p.id + ":" + p.lots).join(",");
    if (key !== lineKey){ lineKey = key;
      const wrap = q$(".cf-chartbox .chart-wrap"); if (!wrap) return;
      wrap.querySelectorAll(".cf-pl-lb").forEach(e => { if (!P.some(p => p.id === e.dataset.pl)) e.remove(); });
      P.forEach(p => { if (!wrap.querySelector(`.cf-pl-lb[data-pl="${p.id}"]`)) wrap.insertAdjacentHTML("beforeend", `<div class="cf-pl-lb ${p.side === "buy" ? "buy" : "sell"}" data-pl="${p.id}" aria-hidden="true"><i></i><span><em></em><b class="num"></b></span></div>`); });
    }
    plPos(true);
  }
  function plPos(txt){
    const wrap = chartOn && q$(".cf-chartbox .chart-wrap"); if (!wrap) return;
    const L = wrap.querySelectorAll(".cf-pl-lb"); if (!L.length) return;
    let g = null; try { g = window.CH && CH.geo && CH.geo(); } catch {}
    L.forEach(e => {
      const p = D().positions.find(x => x.id === e.dataset.pl); if (!p){ e.remove(); return; }
      const y = g ? g.p2y(p.entry) : null, ok = y != null && y >= 0 && y <= g.h;
      e.style.display = ok ? "" : "none";
      if (ok){ const t = `translateY(${Math.round(y)}px)`, w = Math.round(g.pw) + "px"; if (e.style.transform !== t) e.style.transform = t; if (e.style.width !== w) e.style.width = w; }
      if (txt){ const q = quote(p.sym), v = q ? pnlAt(p, closePx(p, q)) : null;
        const a = `${p.side === "buy" ? "Buy" : "Sell"} ${fmt(p.lots, 2)} lot`, b = v == null ? "--" : sg(v), em = e.querySelector("em"), bb = e.querySelector("b");
        if (em.textContent !== a) em.textContent = a; if (bb.textContent !== b) bb.textContent = b; const c = v == null ? "" : cls(v); if (bb.dataset.c !== c){ bb.dataset.c = c; bb.className = "num " + c; } }
    });
  }
  function ensureChart(){
    if (dead || !root || !window.CH || chartOn) return;
    const f = feed(sym), ms = (f && f.p && f.ms) || d.src.find(s => M.get(s));
    if (!ms || !M.get(ms)) return;
    try {
      let tf = "15m"; try { tf = sessionStorage.getItem("tf_cfd") || sessionStorage.getItem("tf_ch3") || "15m"; } catch {}
      if (!TFS.includes(tf)) tf = "15m";
      CH.mount(q$("#cfChart"), {sym: ms, tf, indicators: true, tfbar: true, mode: "none", height: "250px", tfs: TFS});
      chartOn = true; lineKey = "";
      const box = q$(".cf-chartbox");
      box.addEventListener("click", e => { const b = e.target.closest("[data-x3tf]"); if (b){ try { sessionStorage.setItem("tf_cfd", b.dataset.x3tf); } catch {} } });
      syncLines();
    } catch (e) { console.warn("cfd chart", e); }
  }
  function tick(){ raf = 0; if (dead || !root) return; updQuote(); updOne(); updEq(root); tabsTxt(); renderBody(false); renderOther(false); updPos(root); syncTg(); }
  const sched = () => { if (!raf && !dead) raf = requestAnimationFrame(tick); };

  /* ----- actions ----- */
  function markChips(){
    const lots = lotVal(), dl = defVal();
    root.querySelectorAll("[data-lot]").forEach(b => b.classList.toggle("on", +b.dataset.lot === lots));
    root.querySelectorAll("[data-dlot]").forEach(b => b.classList.toggle("on", +b.dataset.dlot === dl));
    root.querySelectorAll("[data-lev]").forEach(b => b.classList.toggle("on", +b.dataset.lev === st.lev));
  }
  function setLots(v){ v = Math.min(100, Math.max(.01, r2(v))); st.lots = v; q$("#cfLot").value = lotTxt(v); markChips(); updOne(); }
  function setDef(v){ v = Math.min(100, Math.max(.01, r2(v))); st.defLot = v; q$("#cfDefLot").value = lotTxt(v); markChips(); updOne(); }
  const stepUp = v => v < .1 - 1e-9 ? .01 : v < 1 - 1e-9 ? .1 : v < 10 - 1e-9 ? 1 : 10;
  const stepDn = v => v <= .1 + 1e-9 ? .01 : v <= 1 + 1e-9 ? .1 : v <= 10 + 1e-9 ? 1 : 10;
  async function trade(side){
    const lots = lotVal(); if (!lots){ toast("Lot size: Enter 0.01 to 100 lots", "bad"); return; }
    const q0 = quote(sym); if (!q0 || !q0.live){ buzz("err"); toast(!q0 ? "No price yet: Waiting for the live price" : q0.closed ? "Market closed: This market is closed right now" : "Price not live: Waiting for the live price", "bad"); return; }
    const buy = side === "buy", lev = st.lev; let {tp, sl} = tpslFor(side, q0);
    buzz(8);
    const ok = await confirmSheet({kind: "cfdOpen", title: `${buy ? "Buy" : "Sell"} ${sym}`, ok: `${buy ? "Buy" : "Sell"} ${lotTxt(lots)} lot`, tone: buy ? "up" : "down",
      rows: [["Instrument", `${sym} · ${esc(d.name)}`], ["Side", `<span class="${buy ? "up" : "dn"}">${buy ? "Buy" : "Sell"}</span>`], ["Lots", `${lotTxt(lots)} (${unitsTxt(d, lots)})`],
        ["Price", "--", "px"], ["Margin", "--", "mg"], ["Leverage", "1:" + lev]].concat(tp ? [["Take profit", px(tp, d.dp)]] : [], sl ? [["Stop loss", px(sl, d.dp)]] : []),
      note: "Market order. It fills at the live price; the fill can differ by a point or two (slippage).",
      live: () => { const q = quote(sym); if (!q) return {}; const p = buy ? q.ask : q.bid; return {px: px(p, d.dp), mg: fmt(notionalOf(d, lots, p) / lev, 2) + " USDT"}; }});
    if (!ok || dead) return; syncTg();
    if (st.tpm === "pc" || st.tpm === "pp"){ const t2 = tpslFor(side, quote(sym)); tp = t2.tp; sl = t2.sl; }
    const r = openPos(sym, side, lots, lev, tp, sl, slipPts());
    if (r.err){ buzz("err"); toast(r.err, "bad"); if (r.short) setTimeout(() => { try { UI.transferSheet({to: W, amount: r.short}); } catch {} }, 400); return; }
    tone("open"); buzz("open");
    toast(`${buy ? "Buy" : "Sell"} ${lotTxt(lots)} ${sym}: filled at ${px(r.pos.entry, d.dp)} (${slipTxt(r.slip)})`, "ok");
    q$("#cfTp").value = ""; q$("#cfSl").value = ""; st.tab = "pos"; renderBody(true); lineKey = ""; syncLines(); updOne(); updEq(root);
  }
  /* partial close: lots slider (min 0.01, step 0.01); opens for any position above 0.01 lot and also confirms the close */
  function partSheet(p){
    const pd = SP[p.sym], buy = p.side === "buy", n = Math.round(p.lots * 100);
    return new Promise(res => {
      let done = false, iv = 0, k = n; const fin = v => { if (done) return; done = true; clearInterval(iv); res(v); };
      U.sheet(`Close ${p.sym}`, `<div class="cf-pc"><div class="cf-sh-h"><span class="cf-ic">${icon(p.sym, 28)}</span><div><b>${p.sym} · ${buy ? "Buy" : "Sell"} ${fmt(p.lots, 2)} lot</b><small>Entry ${px(p.entry, pd.dp)} · close at <span class="num" data-cpx>--</span></small></div></div>
        <div class="cf-pc-top"><span>Close lots</span><b class="num" data-cl>--</b></div>
        <div class="dslider cf-pc-sl"><div class="tr"></div><div class="fl" data-cfl></div><div class="th" data-cth></div><input type="range" min="1" max="${n}" step="1" value="${n}" data-cr aria-label="Lots to close"></div>
        <div class="cf-pc-tk"><span>0.01</span><span>${fmt(p.lots, 2)}</span></div>
        <div class="cf-chips" data-cqs>${[25, 50, 75, 100].map(v => `<button type="button" data-cq="${v}">${v}%</button>`).join("")}</div>
        <div class="cf-rows cf-cfm"><div><span>Remaining</span><b class="num" data-crm>--</b></div><div><span>Est. PnL</span><b class="num" data-cpl>--</b></div></div>
        <p class="cf-fine" style="text-align:left">Closes at the ${buy ? "Sell (Bid)" : "Buy (Ask)"} price; the fill can differ by a point or two (slippage). Minimum 0.01 lot.</p>
        <div class="cf-btns"><button class="btn btn-ghost" data-no>Cancel</button><button class="btn btn-primary" data-yes>Close</button></div></div>`, el => {
        const r = el.querySelector("[data-cr]"), $ = x => el.querySelector(x);
        const paint = () => {
          const lots = k / 100, f = n > 1 ? (k - 1) / (n - 1) * 100 : 100, q = quote(p.sym);
          $("[data-cl]").textContent = fmt(lots, 2) + " lot"; $("[data-crm]").textContent = fmt((n - k) / 100, 2) + " lot";
          $("[data-cfl]").style.width = f + "%"; $("[data-cth]").style.left = f + "%"; if (+r.value !== k) r.value = k;
          { /* only the chip that matches the slider (nearest one if two round to the same lots) is lit */
            const hit = [...el.querySelectorAll("[data-cq]")].filter(b => Math.max(1, Math.round(n * +b.dataset.cq / 100)) === k);
            const best = hit.sort((x, y) => Math.abs(k / n * 100 - +x.dataset.cq) - Math.abs(k / n * 100 - +y.dataset.cq))[0];
            el.querySelectorAll("[data-cq]").forEach(b => b.classList.toggle("on", b === best)); }
          $("[data-yes]").textContent = k >= n ? "Close position" : `Close ${fmt(lots, 2)} lot`;
          if (q){ const at = closePx(p, q), v = pnlAt(p, at) * k / n;       /* same live PnL as the position row (not capped at margin) */ $("[data-cpx]").textContent = px(at, pd.dp); const e = $("[data-cpl]"); e.textContent = sg(v) + " USDT"; e.className = "num " + cls(v); }
        };
        r.oninput = () => { const v = Math.max(1, Math.min(n, Math.round(+r.value))); if (v !== k){ k = v; buzz(5); paint(); } };
        el.querySelectorAll("[data-cq]").forEach(b => b.onclick = () => { buzz(6); k = Math.max(1, Math.round(n * +b.dataset.cq / 100)); paint(); });
        $("[data-no]").onclick = () => { buzz(6); fin(null); U.closeLayer(); };
        $("[data-yes]").onclick = () => { fin(k / 100); U.closeLayer(); };
        paint(); iv = setInterval(() => { if (!el.isConnected || done){ clearInterval(iv); return; } paint(); }, 400);
      }, () => fin(null));
    });
  }
  async function doClose(id){
    const p = D().positions.find(x => x.id === id); if (!p) return; const pd = SP[p.sym], buy = p.side === "buy";
    const q0 = quote(p.sym); if (!q0 || !q0.live){ buzz("err"); toast(q0 && q0.closed ? "Market closed: You can close once it reopens" : "Price not live: Try again in a moment", "bad"); return; }
    buzz(8);
    if (p.lots > .01 + 1e-9){
      const lots = await partSheet(p); if (!lots || dead) return;
      const r = closePos(id, "manual", slipPts(), lots);
      if (r && r.err){ buzz("err"); toast(r.err, "bad"); return; }
      if (!r || !r.h) return; tone("close"); buzz("close");
      toast(`${r.h.part ? "Closed " + fmt(r.h.lots, 2) + " lot of" : "Closed"} ${r.h.sym} at ${px(r.h.close, pd.dp)} (${slipTxt(r.h.slip)}): ${sg(r.h.pnl)} USDT`, r.h.pnl >= 0 ? "ok" : "bad");
      renderBody(true); renderOther(true); lineKey = ""; syncLines(); updEq(root); updOne(); return;
    }
    const ok = await confirmSheet({kind: "cfdClose", title: `Close ${p.sym}`, ok: "Close position", tone: "primary",
      rows: [["Position", `<span class="${buy ? "up" : "dn"}">${buy ? "Buy" : "Sell"}</span> ${lotTxt(p.lots)} lot · 1:${p.lev}`], ["Entry", px(p.entry, pd.dp)], ["Close price", "--", "px"], ["Margin", fmt(p.margin, 2) + " USDT"], ["PnL", "--", "pl"]],
      note: `Closes at the ${buy ? "Sell (Bid)" : "Buy (Ask)"} price; the fill can differ by a point or two (slippage).`,
      live: () => { const q = quote(p.sym); if (!q) return {}; const at = closePx(p, q), v = pnlAt(p, at); return {px: px(at, pd.dp), pl: `<span class="${cls(v)}">${sg(v)} USDT</span>`}; }});
    if (!ok || dead) return; syncTg();
    const r = closePos(id, "manual", slipPts());
    if (r && r.err){ buzz("err"); toast(r.err, "bad"); return; }
    if (!r || !r.h) return; tone("close"); buzz("close");
    toast(`Closed ${r.h.sym} at ${px(r.h.close, pd.dp)} (${slipTxt(r.h.slip)}): ${sg(r.h.pnl)} USDT`, r.h.pnl >= 0 ? "ok" : "bad");
    renderBody(true); renderOther(true); lineKey = ""; syncLines(); updEq(root); updOne();
  }
  function pickSheet(){
    let cat = d.cat;
    U.sheet("Select instrument", `<div class="cf-pick"><nav class="cf-cats" role="tablist"><button type="button" data-pc="all">All</button>${CATS.map(([k, l]) => `<button type="button" data-pc="${k}">${l}</button>`).join("")}</nav><div class="cf-list cf-pl2" data-plist></div></div>`, el => {
      const list = el.querySelector("[data-plist]");
      const draw = () => { el.querySelectorAll("[data-pc]").forEach(b => b.classList.toggle("on", b.dataset.pc === cat)); list.innerHTML = listHTML(cat, sym); updList(list); };
      el.addEventListener("click", e => { const b = e.target.closest("[data-pc]"); if (b){ buzz(6); cat = b.dataset.pc; draw(); return; }
        const r = e.target.closest("[data-sym]"); if (r){ buzz(6); U.closeLayer(); if (r.dataset.sym !== sym){ try { sessionStorage.setItem("cfd_sym", r.dataset.sym); } catch {} location.replace("#/cfd/" + r.dataset.sym); } } });
      draw(); const iv = setInterval(() => { if (!el.isConnected || !list.isConnected || !el.classList.contains("show")){ clearInterval(iv); return; } updList(list); }, 1000);
    });
  }
  const favSym = () => { const f = feed(sym); return (f && f.ms) || d.src[0]; };
  function renderStar(){ const s = store.s; const on = (s.favs || []).includes(favSym()); const b = q$("[data-star]"); if (!b) return; b.innerHTML = `<span style="color:${on ? "#F0B90B" : "var(--text)"}">${ic("star", 19)}</span>`; const sv = b.querySelector("svg"); if (sv) sv.setAttribute("fill", on ? "currentColor" : "none"); b.setAttribute("aria-pressed", on); }
  function syncTg(){ const g = CFG(); root.querySelectorAll("[data-tg]").forEach(i => { const k = i.dataset.tg, v = k === "sound" ? g.sound !== false : confOn(k); if (i.checked !== v) i.checked = v; }); }
  function loadSettings(){ syncTg(); q$("#cfDefLot").value = lotTxt(CFG().lot); st.defLot = CFG().lot; }
  function save(){
    const g = CFG(), dl = defVal(); if (!dl){ toast("Default lot: Enter 0.01 to 100 lots", "bad"); return; }
    g.lev[d.cat] = st.lev; g.lot = dl; store.save(); buzz(10);
    setLots(dl); toast(`Saved: 1:${st.lev} for ${CAT_N[d.cat]} · ${lotTxt(dl)} lot default`, "ok");
  }

  function mount(view){
    root = (view || document).querySelector(".cf-pair"); dead = false; if (!root) return;
    const lot = ni(q$("#cfLot"), 2), dl = ni(q$("#cfDefLot"), 2); ni(q$("#cfTp"), d.dp); ni(q$("#cfSl"), d.dp);
    lot.value = lotTxt(st.lots); loadSettings();
    root.querySelectorAll("[data-tpm]").forEach(b => { const on = b.dataset.tpm === st.tpm; b.classList.toggle("on", on); b.setAttribute("aria-checked", on); });
    root.addEventListener("click", e => {
      const t = e.target; let b;
      if ((b = t.closest("[data-pick]"))){ buzz(6); return pickSheet(); }
      if ((b = t.closest("[data-star]"))){ buzz(6); const s = store.s; s.favs = s.favs || []; const k = favSym(), i = s.favs.indexOf(k); if (i >= 0) s.favs.splice(i, 1); else s.favs.push(k); store.save(); renderStar(); toast(i >= 0 ? "Removed from favorites" : "Added to favorites", "ok", 1200); return; }
      if ((b = t.closest("[data-alert]"))){ buzz(6); try { (UI.alertSheet || (() => location.hash = "#/alerts"))(favSym()); } catch { location.hash = "#/alerts"; } return; }
      if ((b = t.closest("[data-pt]"))){ buzz(6); return setView(b.dataset.pt); }
      if ((b = t.closest("[data-learn]"))) return learn(b.dataset.learn);
      if ((b = t.closest("[data-xf]"))){ buzz(10); return UI.transferSheet({to: W}); }
      if ((b = t.closest(".cf-q,.cf-sprd"))){ const f = H[b.dataset.h]; if (f){ buzz(6); const r = f(d); tipFn(r[0], r[1]); } return; }
      if ((b = t.closest("[data-golev]"))){ buzz(6); const s = q$("#cfSet"); if (s) s.scrollIntoView({behavior: "smooth", block: "start"}); return; }
      if ((b = t.closest("[data-tpt]"))){ buzz(6); st.tpOpen = !st.tpOpen; q$("#cfTpBox").hidden = !st.tpOpen; b.setAttribute("aria-expanded", st.tpOpen); b.classList.toggle("open", st.tpOpen); return; }
      if ((b = t.closest("[data-tpm]"))){ buzz(6); return setTpm(b.dataset.tpm); }
      if ((b = t.closest("[data-lot]"))){ buzz(6); return setLots(+b.dataset.lot); }
      if ((b = t.closest("[data-dlot]"))){ buzz(6); return setDef(+b.dataset.dlot); }
      if ((b = t.closest("[data-lev]"))){ buzz(6); st.lev = +b.dataset.lev; markChips(); updOne(); return; }
      if ((b = t.closest("[data-lm]"))){ buzz(6); const v = lotVal() || st.lots; return setLots(v - stepDn(v)); }
      if ((b = t.closest("[data-lp]"))){ buzz(6); const v = lotVal() || st.lots; return setLots(v + stepUp(v)); }
      if ((b = t.closest("[data-dm]"))){ buzz(6); const v = defVal() || st.defLot; return setDef(v - stepDn(v)); }
      if ((b = t.closest("[data-dp]"))){ buzz(6); const v = defVal() || st.defLot; return setDef(v + stepUp(v)); }
      if ((b = t.closest("[data-save]"))) return save();
      if ((b = t.closest("[data-side]"))) return trade(b.dataset.side);
      if ((b = t.closest("[data-tab]"))){ st.tab = b.dataset.tab; buzz(6); return renderBody(true); }
      if ((b = t.closest("[data-edit]"))){ buzz(6); return editTpSl(b.closest("[data-pid]").dataset.pid, () => { renderBody(true); renderOther(true); lineKey = ""; syncLines(); }); }
      if ((b = t.closest("[data-closeall]"))){ buzz(8); return closeAll(() => { if (dead) return; renderBody(true); renderOther(true); lineKey = ""; syncLines(); updEq(root); updOne(); }); }
      if ((b = t.closest("[data-close]"))) return doClose(b.closest("[data-pid]").dataset.pid);
    });
    root.addEventListener("change", e => { const i = e.target.closest("[data-tg]"); if (!i) return; buzz(6); const k = i.dataset.tg;
      if (k === "sound"){ CFG().sound = i.checked; store.save(); if (i.checked) tone("open"); } else setConf(k, i.checked); });
    lot.addEventListener("input", () => { const v = lotVal(); if (v) st.lots = v; markChips(); updOne(); });
    lot.addEventListener("blur", () => { const v = +lot.value; setLots(v >= .01 ? v : st.lots); });
    dl.addEventListener("input", () => { markChips(); updOne(); });
    dl.addEventListener("blur", () => { const v = +dl.value; setDef(v >= .01 ? v : st.defLot); });
    ["#cfTp", "#cfSl"].forEach(s => q$(s).addEventListener("input", updOne));
    offs.push(bus.on("tick", s => { if (REV[s]) sched(); }));
    offs.push(bus.on("cfd", () => { lineKey = ""; sched(); }));
    offs.push(bus.on("balance", sched));
    offs.push(bus.on("list", () => { if (!chartOn) ensureChart(); }));
    renderStar(); markChips(); setView("chart"); renderBody(true); updEq(root); updQuote(); updOne(); ensureChart();
    const iv = setInterval(() => { sched(); if (!chartOn && ++retry < 40) ensureChart(); }, 1500); offs.push(() => clearInterval(iv));
    const plLoop = () => { if (dead) return; plPos(); plRaf = requestAnimationFrame(plLoop); }; plRaf = requestAnimationFrame(plLoop); offs.push(() => cancelAnimationFrame(plRaf));
  }
  function unmount(){
    dead = true; if (raf) cancelAnimationFrame(raf); raf = 0;
    offs.forEach(f => { try { f(); } catch {} }); offs = [];
    if (chartOn && window.CH){ try { CH.setExtra && CH.setExtra([]); CH.destroy(); } catch {} } chartOn = false; root = null;
  }
  return {html, title: sym + " · CFD Trade", mount, unmount};
}

function pageFactory(params){ const s = norm((params || [])[0]); return s ? pairPage(s) : homePage(); }
if (window.Pages) Pages.cfd = pageFactory;

/* ---- public API (works without the page mounted: reads U.store.s.cfd + live M prices) ---- */
window.CFD = {
  open(sym){ const s = norm(sym) || "XAUUSD"; try { sessionStorage.setItem("cfd_sym", s); } catch {} location.hash = "#/cfd/" + s; },
  data(){ const a = acct(); return {balance: a.bal, equity: a.eq, usedMargin: a.used, freeMargin: a.free, upnl: a.fl}; },
  positions(){
    return D().positions.map(p => { const q = quote(p.sym), at = q ? closePx(p, q) : p.entry, v = q ? pnlAt(p, at) : 0;
      return {id: p.id, sym: p.sym, side: p.side, lots: p.lots, entry: p.entry, price: at, pnl: v, roi: p.margin > 0 ? v / p.margin * 100 : 0, margin: p.margin, tp: p.tp, sl: p.sl, time: p.t}; });
  },
  history(){ return D().history.map(h => ({id: h.id, sym: h.sym, side: h.side, lots: h.lots, entry: h.entry, exit: h.close, pnl: h.pnl, roi: h.roi, closed: h.tc})); },
  close(id){
    const r = closePos(id, "manual");
    if (r && r.err){ toast(r.err, "bad"); return null; }
    if (!r || !r.h) return null; buzz("close");
    toast(`Closed ${r.h.sym}: ${sg(r.h.pnl)} USDT (${sg(r.h.roi)}%)`, r.h.pnl >= 0 ? "ok" : "bad");
    return {id: r.h.id, sym: r.h.sym, side: r.h.side, lots: r.h.lots, entry: r.h.entry, exit: r.h.close, pnl: r.h.pnl, roi: r.h.roi, closed: r.h.tc};
  },
  modify(id, o){ o = o || {}; const p = D().positions.find(x => x.id === id); if (!p) return false;
    const r = modifyPos(id, "tp" in o ? o.tp : p.tp, "sl" in o ? o.sl : p.sl); if (r.err){ toast(r.err, "bad"); return false; } check(); return true; },
  quote, account: acct, symbols: SP, check, learn,
  _open: openPos, _close: closePos      // engine hooks (tests / admin)
};
})();
