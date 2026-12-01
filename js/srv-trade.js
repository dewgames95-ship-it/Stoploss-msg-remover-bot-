/* js/srv-trade.js: Real-mode client bridge for the server trading engines (backend/eng_trade.js). Only active when the cloud backend is on
   and the Real account is used (RW.RC(), or the admin's Real view on admin pages); Demo is untouched.
   - Every trade action still runs the app's own engine function first (same checks, same instant screen update), but money never moves
     on the device in Real (store.addWallet is a no-op there). The same action is then sent to the server, which re-checks it at the
     server price and balance; the server's answer replaces the Real positions / orders / history (same shapes) and the wallets.
   - Expiry, liquidation, TP / SL, limit fills, funding and CFD stop-out run on the server; the device timers for them are off in Real.
   - While anything is open the app asks the server for fresh state every 5 s (only while the app is visible), and right after an Up/Down expiry.
   - Admin: on the admin pages with the Real view, actions go to the server for the viewed user (Cloud.viewing) or the admin's own account. */
(function(){
if (!window.U || !window.RW) return;
const {store, bus, toast} = U;
const S = () => store.s;
const cloudOn = () => !!(window.Cloud && Cloud.on && Cloud.token && Cloud.token());
const inAdmin = () => /^#\/admin/.test(location.hash);
const viewUid = () => { try { const v = Cloud.viewing && Cloud.viewing(); return v ? v.uid : null; } catch { return null; } };
/* hooks: the current action is on a Real (server) account */
const ctxOn = () => cloudOn() && (inAdmin() && window.Admin2 ? Admin2.view === "real" : !!(window.ACCT && ACCT.isReal()));
/* timers: the running store is the Real account */
const liveOn = () => !!RW.RC();
const liveStore = () => !(inAdmin() && window.Admin2 && Admin2.live && !Admin2.live("real"));
let local = false;

/* ---------- server calls (one at a time, in order) ---------- */
const SINCE = {};
const sk = () => viewUid() || "me";
let queue = Promise.resolve(), lastState = 0;
function call(path, body, quiet){
  body = Object.assign({}, body); const vu = viewUid(); if (vu) body.uid = vu;
  const p = queue.then(() => { body.since = SINCE[sk()] || 0; return Cloud.call("trade/" + path, body); })
    .then(j => { mirror(j); return j; }, async e => {
      if (!quiet) toast(e.message || "Request failed", "bad");
      try { const b = vu ? {uid: vu, since: 0} : {since: 0}; mirror(await Cloud.call("trade/state", b)); } catch {}
      throw e;
    });
  queue = p.catch(() => {});
  return p;
}
function refresh(){ if (!cloudOn()) return Promise.resolve(); lastState = Date.now(); return call("state", {}, true).catch(() => {}); }

/* ---------- mirror server state into U.store.s (same shapes the screens read) ---------- */
const tag = a => (a || []).map(x => Object.assign(x, {_s: 1}));
function merge(nw, old, full, cap){
  nw = tag(nw); if (full) return nw.slice(0, cap);
  const ids = new Set(nw.map(x => x.id));
  return nw.concat((old || []).filter(x => x && x._s && !ids.has(x.id))).slice(0, cap);
}
const fmtM = v => (Math.round((+v || 0) * 100) / 100).toFixed(2);
const sgn = v => (v >= 0 ? "+" : "-") + fmtM(Math.abs(v));
const lbl = sym => { try { const p = M.get(sym); return p ? M.label(p) : sym; } catch { return sym; } };
function mirror(j){
  if (!j || !j.state) return;
  const st = j.state, full = !j.since, ev = [];
  SINCE[sk()] = Math.max(0, (j.now || Date.now()) - 4000);
  const apply = f => { if (liveStore()){ f(); store.save(); } else Admin2.run(f, "real"); };
  apply(() => {
    const s = S();
    s.fut = s.fut || {positions: [], orders: [], history: []}; s.spot = s.spot || {hold: {}, orders: [], history: []}; s.opt = s.opt || {positions: [], history: []}; s.cfd = s.cfd || {};
    const ids = a => new Set((a || []).map(x => x.id));
    const pBin = ids(s.positions), pFut = new Map((s.fut.positions || []).map(x => [x.id, x])), pFo = new Map((s.fut.orders || []).map(x => [x.id, x])), pSo = new Map((s.spot.orders || []).map(x => [x.id, x]));
    const pSh = ids(s.spot.history), pOpt = ids(s.opt.positions), pCfd = ids(s.cfd.positions);
    st.bin.history.forEach(h => { if (pBin.has(h.id)) ev.push(["bin", h]); });
    st.fut.history.forEach(h => { if (pFut.has(h.id)) ev.push(["fut", h, pFut.get(h.id)]); });
    const nFo = ids(st.fut.orders); pFo.forEach((o, id) => { if (!nFo.has(id)) ev.push(["ford", o]); });
    const nSo = ids(st.spot.orders); pSo.forEach((o, id) => { if (!nSo.has(id) && st.spot.history.some(h => h.type === "limit" && h.sym === o.sym)) ev.push(["sord", o]); });
    if (!full) st.spot.history.forEach(h => { if (h.type === "market" && h.side === "sell" && !pSh.has(h.id)) ev.push(["stpsl", h]); });
    st.opt.history.forEach(h => { if (pOpt.has(h.id) && h.result !== "Closed") ev.push(["opt", h]); });
    st.cfd.history.forEach(h => { if (pCfd.has(h.pid || h.id) && h.reason && h.reason !== "manual") ev.push(["cfd", h]); });
    s.positions = st.bin.positions; s.history = merge(st.bin.history, s.history, full, 500);
    s.fut.positions = st.fut.positions; s.fut.orders = st.fut.orders; s.fut.history = merge(st.fut.history, s.fut.history, full, 300); s.fut.log = st.fut.log;
    s.spot.hold = st.spot.hold; s.spot.orders = st.spot.orders; s.spot.history = merge(st.spot.history, s.spot.history, full, 200);
    s.opt.positions = st.opt.positions; s.opt.history = merge(st.opt.history, s.opt.history, full, 100);
    s.cfd.positions = st.cfd.positions; s.cfd.history = merge(st.cfd.history, s.cfd.history, full, 200);
    if (!liveStore() && j.wallets){ s.wallets = s.wallets || {}; Object.assign(s.wallets, j.wallets); }
  });
  if (liveStore()) RW.applyReal(j.wallets);
  /* the same notifications / events the device engines give in Demo */
  const N = (t, b, tone) => { try { store.notify(t, b, tone); } catch {} };
  for (const [k, h, prev] of ev){
    if (k === "bin"){ N(h.result === "win" ? "Trade won 🎉" : h.result === "loss" ? "Trade lost" : "Trade refunded", `${lbl(h.sym)} ${h.dir === "up" ? "Up" : "Down"} ${fmtM(h.amount)} USDT → ${sgn(h.profit)} USDT`, h.result === "win" ? "ok" : h.result === "loss" ? "bad" : "info"); bus.emit("settled", h); }
    else if (k === "fut"){
      const r = h.reason, title = r === "liquidated" ? "Position liquidated" : r === "tp" ? "Take profit triggered 🎯" : r === "sl" ? "Stop loss triggered" : "Position closed";
      N(title, `${lbl(h.sym)} ${h.side === "long" ? "Long" : "Short"} ${h.lev}x · ${sgn(h.profit)} USDT`, h.profit >= 0 ? "ok" : "bad");
      bus.emit("futClosed", {pos: prev || h, profit: h.profit, reason: r, px: h.exit});
    }
    else if (k === "ford"){ N("Limit order filled", `${lbl(h.sym)} ${h.side === "long" ? "Open Long" : "Open Short"} @ ${h.price}`, "ok"); toast("Limit order filled", "ok"); }
    else if (k === "sord"){ N("Spot order filled", `${h.side === "buy" ? "Bought" : "Sold"} ${h.qty} ${lbl(h.sym)} @ ${h.price}`, "ok"); }
    else if (k === "stpsl"){ N("Spot order executed", `Sold ${h.qty} ${lbl(h.sym)} @ ${h.price}`, "ok"); }
    else if (k === "opt"){ N("Option settled", `${h.base} ${h.type} ${h.strike} ${h.result === "Exercised" ? "exercised" : "expired worthless"}. Payout ${fmtM(h.payout)} USDT (${sgn(h.pnl)}).`, h.pnl > 0 ? "ok" : "info"); }
    else if (k === "cfd"){ const t = h.reason === "tp" ? "Take profit hit" : h.reason === "sl" ? "Stop loss hit" : "Stop-out"; try { U.pushNotif("trade", t, `${h.sym} ${h.side === "buy" ? "Buy" : "Sell"} ${fmtM(h.lots)} lot closed at ${h.close} · ${sgn(h.pnl)} USDT`, h.pnl >= 0 ? "ok" : "bad"); } catch {} }
  }
  ["positions", "history", "spot", "cfd", "apitrade"].forEach(e => { try { bus.emit(e); } catch {} });
  try { bus.emit("balance", S().balance, "server"); } catch {}
  schedule();
}

/* ---------- run the device engine (instant screen update), then the server ---------- */
const OK = {
  "bin.open": r => r && r.pos, "bin.early": r => r && r.rec, "fut.open": r => r && (r.pos || r.order), "fut.close": r => r != null,
  "fut.cancel": (r, pre) => pre, "fut.tpsl": r => !r, "fut.lev": r => !r, "fut.margin": r => !r,
  "spot.place": r => r && r.ok, "spot.cancel": (r, pre) => pre, "opt.buy": r => r === true, "opt.close": (r, pre) => pre, "optx.buy": r => r && r.pos, "optx.close": r => r && r.payout != null,
  "cfd.open": r => r && r.pos, "cfd.close": r => r && r.h, "cfd.modify": r => r && r.ok
};
const PRE = {
  "fut.cancel": a => (S().fut.orders || []).some(o => o.id === a[0]), "spot.cancel": a => ((S().spot || {}).orders || []).some(o => o.id === a[0]),
  "opt.close": a => ((S().opt || {}).positions || []).some(p => p.id === a[0])
};
const BUILD = {
  "bin.open": (a, r) => ["bin/open", {sym: a[0], dir: a[1], amount: r.pos.amount, expiry: a[3], source: a[4] || "manual", cid: r.pos.id}],
  "bin.early": a => ["bin/early", {id: a[0]}],
  "fut.open": (a, r) => { const o = a[0] || {}, x = r.pos || r.order; return ["fut/open", {sym: o.sym, side: o.side, margin: o.margin, lev: o.lev, type: r.order ? "limit" : o.type === "limit" ? "limit" : "market", price: o.price, tp: o.tp, sl: o.sl, mode: x.mode || o.mode, tif: o.tif, cid: x.id}]; },
  "fut.close": a => ["fut/close", {id: a[0], frac: a[3] == null ? 1 : a[3]}],
  "fut.cancel": a => ["fut/cancel", {id: a[0]}],
  "fut.tpsl": a => ["fut/tpsl", {id: a[0], tp: a[1], sl: a[2]}],
  "fut.lev": a => ["fut/lev", {id: a[0], lev: a[1]}],
  "fut.margin": a => ["fut/margin", {id: a[0], delta: a[1]}],
  "spot.place": (a, r) => { const o = a[0] || {}, h = (S().spot.history || [])[0]; return ["spot/place", {sym: o.sym, side: o.side, type: o.type, price: o.price, qty: o.qty, tp: o.tp, sl: o.sl, cid: r.order && r.order.id, fid: o.type === "market" && h ? h.id : undefined}]; },
  "spot.cancel": a => ["spot/cancel", {id: a[0]}],
  "opt.buy": () => { const p = S().opt.positions[S().opt.positions.length - 1]; return ["opt/buy", {base: p.base, type: p.type, strike: p.strike, exp: p.exp, qty: p.qty, cid: p.id}]; },
  "optx.buy": (a, r) => { const p = r.pos; return ["opt/buy", {base: p.base, type: p.type, strike: p.strike, exp: p.exp, qty: p.qty, cid: p.id}]; },
  "opt.close": a => ["opt/close", {id: a[0]}], "optx.close": a => ["opt/close", {id: a[0]}],
  "cfd.open": (a, r) => ["cfd/open", {sym: r.pos.sym, side: r.pos.side, lots: r.pos.lots, lev: r.pos.lev, tp: a[4], sl: a[5], cid: r.pos.id}],
  "cfd.close": (a, r) => ["cfd/close", {id: a[0], lots: a[3], hid: r.h.part ? r.h.id : undefined}],
  "cfd.modify": a => ["cfd/modify", {id: a[0], tp: a[1], sl: a[2]}]
};
/* args passed to the device engine (Real: market prices only from the server) */
const ARGS = {"fut.close": a => [a[0], "manual", undefined, a[3]]};
function hook(name, fn, args, self){
  if (local || !ctxOn()) return null;
  args = Array.prototype.slice.call(args);
  const pre = PRE[name] ? PRE[name](args) : true;
  local = true; let r;
  try { r = fn.apply(self || null, ARGS[name] ? ARGS[name](args) : args); } finally { local = false; }
  if (OK[name](r, pre)){ const [path, body] = BUILD[name](args, r); call(path, body).catch(() => {}); }
  return {r};
}

/* ---------- wrap the exported engine entry points ---------- */
function wrapE(){
  const E = window.E; if (!E || E.__srv) return; E.__srv = true;
  const map = {place: "bin.open", closeBinaryEarly: "bin.early", openFut: "fut.open", closeFut: "fut.close", cancelOrder: "fut.cancel", setTpSl: "fut.tpsl", setPosLev: "fut.lev", adjustMargin: "fut.margin"};
  Object.entries(map).forEach(([k, n]) => { const f = E[k]; if (typeof f !== "function") return; E[k] = function(){ const h = hook(n, f, arguments, this); return h ? h.r : f.apply(this, arguments); }; });
  const O = window.OPTX;
  if (O && !O.__srv){ O.__srv = true; const b = O.buy, c = O.close;
    O.buy = function(){ const h = hook("optx.buy", b, arguments, O); return h ? h.r : b.apply(O, arguments); };
    O.close = function(){ const h = hook("optx.close", c, arguments, O); return h ? h.r : c.apply(O, arguments); }; }
}
wrapE(); addEventListener("load", wrapE);

/* admin-only actions with their own screens (js/admin3.js): returns true when handled on the server */
function admin(kind, body, done){
  if (!ctxOn()) return false;
  call(kind === "bin" ? "bin/admin" : "opt/admin", body).then(() => { try { done && done(); } catch {} }).catch(() => {});
  return true;
}

/* ---------- polling while something is open ---------- */
function openCount(){
  const s = S(); if (!s) return 0;
  const sp = s.spot || {}, holdTp = Object.values(sp.hold || {}).some(h => h && (h.tp || h.sl));
  return (s.positions || []).length + ((s.fut || {}).positions || []).length + ((s.fut || {}).orders || []).length + (sp.orders || []).length + (holdTp ? 1 : 0) + ((s.opt || {}).positions || []).length + ((s.cfd || {}).positions || []).length;
}
let expT = 0;
function schedule(){
  clearTimeout(expT); if (!liveOn()) return;
  const t = Date.now(), next = (S().positions || []).map(p => p.exp).filter(e => e > t - 1500).sort((a, b) => a - b)[0];
  if (next && next + 1800 - t < 6000) expT = setTimeout(refresh, Math.max(200, next + 1800 - t));
}
setInterval(() => {
  if (!liveOn() || document.hidden) return;
  if (openCount() > 0 || Date.now() - lastState > 120000) refresh();
}, 5000);
document.addEventListener("visibilitychange", () => { if (!document.hidden && liveOn()) refresh(); });
/* first load: the server is the source of the Real trading data */
setTimeout(() => { if (liveOn()) { SINCE[sk()] = 0; refresh(); } }, 1200);
/* admin Real view: load the viewed account's trading data from the server, then redraw once */
let admKey = "";
addEventListener("hashchange", () => {
  if (!(inAdmin() && ctxOn() && /^#\/admin\/(trading|user)/.test(location.hash))) return;
  const k = sk() + location.hash; if (k === admKey) return; admKey = k;
  SINCE[sk()] = 0;
  call("state", {}, true).then(() => { try { if (window.App && App.route) App.route(); } catch {} }).catch(() => {});
});

window.SRVT = {on: liveOn, ctx: ctxOn, hook, admin, refresh, mirror};
/* products that now run on the server in Real (copy trading, bots, auto trading stay "Coming soon") */
["trade", "futures", "spot", "options", "cfd", "apitrade"].forEach(n => RW_LIVE.add(n));
})();
