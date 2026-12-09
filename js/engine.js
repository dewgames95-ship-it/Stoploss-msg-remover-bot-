/* ===== Trading engine: binary options, futures, rewards ===== */
(function(){
const C = window.CONFIG, {store, bus, toast, fmt, money, signed, uid} = U;
const S = () => store.s;
const RATIO = 1 + C.PAYOUT;
/* Per-pair, per-expiry payout like real binary brokers: 80%–95%. Majors pay more, longer expiries pay slightly more. */
function payoutOf(sym, expiry=30){
  const p = M.get(sym); if (!p) return C.PAYOUT;
  let h = 0; for (const c of sym) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const base = ["BTCUSDT","ETHUSDT","XAUUSD","EURUSD"].includes(sym) ? 0.92 : p.type === "crypto" && (p.rank || 99) <= 10 ? 0.90 : p.type === "forex" || p.type === "metal" ? 0.88 : 0.82 + (h % 7) / 100;
  return Math.min(0.95, Math.max(0.80, Math.round(base * 100) / 100));   // same payout for every period
}

function validate(sym, amount){
  const p = M.get(sym);
  if (!p) return "Unknown pair.";
  if (!p.tradable) return "Up / Down is not available for this pair. Switch to Futures or pick a popular crypto, forex or metal pair.";
  if (p.closed) return "Market closed for " + M.label(p) + ". Trading resumes when the market opens.";
  if (M.isStale(p)) return "Market data offline. Reconnecting… please try again in a moment.";
  if (!(amount > 0) || isNaN(amount)) return "Enter a valid amount.";
  if (amount < 0.1) return "Minimum trade amount is 0.1 USDT.";
  if (amount > 5000) return "Maximum trade amount is 5,000 USDT.";
  if (amount > store.wb("binary") + 1e-9) return "Insufficient Futures balance";
  if (S().positions.length >= C.MAX_OPEN) return `Maximum ${C.MAX_OPEN} open positions reached.`;
  return null;
}

/* Expiry = entry time + the selected duration, exactly (a "1 min" trade lasts 60 s even if the 1-minute candle closes sooner) */
function alignedExpiry(expiry, now=Date.now()){ return now + expiry * 1000; }
function place(sym, dir, amount, expiry, source="manual", meta=null){
  amount = Math.round(amount * 100) / 100;
  const err = validate(sym, amount);
  if (err) return {err};
  const p = M.get(sym), now = Date.now();
  const pos = {id:uid(), sym, dir, amount, entry:p.price, open:now, exp:alignedExpiry(expiry, now), expiry, payout:payoutOf(sym, expiry), source};
  if (meta) Object.assign(pos, meta);
  S().positions.push(pos);
  store.addWallet("binary", -amount, "trade");
  bus.emit("positions"); bus.emit("placed", pos);
  if (!S().rewards.used.first){ S().rewards.used.first = now; bus.emit("rewards"); }
  return {pos};
}

function livePnl(pos){
  const p = M.get(pos.sym); if (!p?.price) return {win:null, pnl:0};
  const diff = p.price - pos.entry;
  const win = pos.dir === "up" ? diff > 0 : diff < 0;
  if (diff === 0) return {win:null, pnl:0};
  return {win, pnl: win ? pos.amount * pos.payout : -pos.amount};
}

function settle(pos){
  const p = M.get(pos.sym);
  let exit = p?.price;
  const now = Date.now();
  if ((exit == null || M.isStale(p)) && now - pos.exp < 10000) return false; // wait briefly for fresh data
  let result, credit = 0;
  if (exit == null){ result = "refund"; credit = pos.amount; exit = pos.entry; }
  else {
    const diff = exit - pos.entry;
    if (diff === 0){ result = "draw"; credit = pos.amount; }
    else if ((pos.dir === "up") === (diff > 0)){ result = "win"; credit = Math.round(pos.amount * (1 + (pos.payout ?? C.PAYOUT)) * 100) / 100; }
    else result = "loss";
  }
  const profit = Math.round((credit - pos.amount) * 100) / 100;
  S().positions = S().positions.filter(x => x.id !== pos.id);
  const rec = Object.assign({}, pos, {exit, result, profit, credit, closed: now});
  S().history.unshift(rec); S().history = S().history.slice(0, 500);
  store.addWallet("binary", credit, "settle");
  const lbl = M.label(p || {type:"crypto", base:pos.sym});
  store.notify(result === "win" ? "Trade won 🎉" : result === "loss" ? "Trade lost" : "Trade refunded",
    `${lbl} ${pos.dir === "up" ? "Up" : "Down"} ${money(pos.amount)} USDT → ${signed(profit)} USDT`, result === "win" ? "ok" : result === "loss" ? "bad" : "info");
  bus.emit("positions"); bus.emit("history"); bus.emit("settled", rec);
  return true;
}

setInterval(() => {
  const now = Date.now();
  if (!(window.SRVT && SRVT.on())){   /* v7.9: Real on the server: expiry and funding run on the server (js/srv-trade.js) */
    [...S().positions].forEach(pos => { if (now >= pos.exp) settle(pos); });
    fundingTick(now);
  }
  bus.emit("sec");
}, 250);
/* Funding every 8h (00:00 / 08:00 / 16:00 UTC): longs pay shorts at FUND_RATE of notional */
const FUND_MS = 8 * 3600e3, FUND_RATE = 0.0001;
function fundingTick(now){
  const ep = Math.floor(now / FUND_MS); let any = false;
  (S().fut?.positions || []).forEach(pos => {
    if (pos.fEp == null){ pos.fEp = ep; return; }
    if (pos.fEp >= ep) return;
    const px = M.get(pos.sym)?.price || pos.entry, pay = r2(pos.qty * px * FUND_RATE * (pos.side === "long" ? 1 : -1) * (ep - pos.fEp));
    pos.fEp = ep; pos.realized = (pos.realized || 0) - pay;
    pos.rz = pos.rz || {openFee:pos.fee || 0, closeFee:0, closePnl:0, funding:0}; pos.rz.funding -= pay;
    store.addWallet("futures", -pay, "funding"); any = true;
    try { store.notify("Funding fee", `${M.label(M.get(pos.sym))} ${pos.side === "long" ? "Long" : "Short"} · ${pay >= 0 ? "Paid" : "Received"} ${Math.abs(pay).toFixed(4)} USDT`, "info"); } catch {}   /* shown only when Preferences > Notifications > Funding fee is on */
  });
  if (any){ store.save(); bus.emit("positions"); }
}

/* ---- Stats ---- */
function stats(){
  const h = S().history.filter(x => x.result === "win" || x.result === "loss");
  const wins = h.filter(x => x.result === "win");
  const net = S().history.reduce((a, x) => a + (x.profit || 0), 0);
  const vol = S().history.reduce((a, x) => a + x.amount, 0);
  const best = h.reduce((a, x) => Math.max(a, x.profit), 0);
  const startDay = new Date(); startDay.setHours(0,0,0,0);
  const today = S().history.filter(x => x.closed >= startDay.getTime());
  const todayPnl = today.reduce((a, x) => a + (x.profit || 0), 0);
  let streak = 0; for (const x of h){ if (x.result === "win") streak++; else break; }
  return {trades: S().history.length, wins: wins.length, losses: h.length - wins.length, winRate: h.length ? wins.length / h.length * 100 : 0, net, vol, best, todayPnl, today, streak};
}
function todaySeries(){
  const st = stats(); const arr = [0]; let acc = 0;
  [...st.today].reverse().forEach(x => { acc += x.profit || 0; arr.push(acc); });
  if (arr.length < 2) arr.push(0);
  return arr;
}

/* ---- Futures (USDT-M perpetual, cross or isolated) ---- */
const F = () => S().fut;
const r2 = v => Math.round(v * 100) / 100;
const r6 = v => Math.round(v * 1e6) / 1e6;   /* fees keep 6 decimals (small orders must not round to 0) */
/* v9.3 crypto leverage tiers match the server (backend/prices.js LIQ): BTC/ETH 125x, top coins 50x, the rest 20x */
const LEV_TOP = ["SOL","XRP","BNB","DOGE","ADA","TRX","SUI","LINK","AVAX","LTC","BCH","TON","DOT","NEAR","PEPE","UNI","APT","ARB","OP","WIF"];
function maxLev(p){ const m = C.LEVERAGE_MAX[p?.type] || 125; if (p?.type !== "crypto") return m; const b = p.base || ""; return b === "BTC" || b === "ETH" ? m : LEV_TOP.includes(b) ? Math.min(m, 50) : Math.min(m, 20); }
function crossAvail(){ return store.wb("futures"); }
// Liquidation: margin balance (margin [+ free balance for cross]) + uPnL = maintenance margin
function liqPrice(side, entry, lev, mode="cross", qty=null, margin=null){
  const mmr = C.MMR;
  if (mode !== "cross" && qty != null && margin > 0 && entry > 0) lev = qty * entry / margin;   // isolated: effective leverage follows the margin actually assigned (add / remove margin)
  if (mode !== "cross" || qty == null) return side === "long" ? entry * (1 - 1/lev + mmr) : entry * (1 + 1/lev - mmr);
  const eq = margin + crossAvail();
  const lp = side === "long" ? (entry * qty - eq) / (qty * (1 - mmr)) : (entry * qty + eq) / (qty * (1 + mmr));
  return lp > 0 ? lp : 0;
}
function refreshLiq(){ F().positions.forEach(p => { if (p.mode === "cross") p.liq = liqPrice(p.side, p.entry, p.lev, "cross", p.qty, p.margin); }); }
function futValidate(sym, margin, lev, price){
  const p = M.get(sym);
  if (!p) return "Unknown pair.";
  if (p.closed) return "Market closed for " + M.label(p) + ".";
  if (M.isStale(p)) return "Market data offline. Reconnecting…";
  if (!(margin > 0)) return "Please enter the amount.";
  if (margin * lev < 5) return "Order value must be at least 5 USDT.";
  const fee = margin * lev * C.FEE;
  if (margin + fee > store.wb("futures") + 1e-9) return "Insufficient Futures balance";
  if (lev < 1 || lev > maxLev(p)) return `Leverage must be 1x–${maxLev(p)}x.`;
  if (margin * lev > 5000000) return "Max position size is 5,000,000 USDT.";
  if (price != null && !(price > 0)) return "Please enter the price.";
  if (price != null && p.price > 0 && (price < p.price * 0.5 || price > p.price * 2)) return "Limit price must be within 50% of the market price.";   // v8.5.4 price band (same as the server)
  return null;
}
function tpslCheck(side, ref, tp, sl, liq){
  if (tp && (side === "long" ? tp <= ref : tp >= ref)) return "TP price must be " + (side === "long" ? "higher" : "lower") + " than the " + "current price.";
  if (sl && (side === "long" ? sl >= ref : sl <= ref)) return "SL price must be " + (side === "long" ? "lower" : "higher") + " than the current price.";
  if (sl && liq && (side === "long" ? sl <= liq : sl >= liq)) return "SL price is beyond the liquidation price.";
  return null;
}
function addToPosition(sym, side, margin, lev, entry, fee, mode, tp, sl){
  let pos = F().positions.find(p => p.sym === sym && p.side === side);
  const qty = margin * lev / entry;
  if (pos){
    const nq = pos.qty + qty; pos.entry = (pos.entry * pos.qty + entry * qty) / nq; pos.qty = nq; pos.margin += margin; pos.fee += fee; pos.maxQty = Math.max(pos.maxQty || 0, nq);
    pos.realized = (pos.realized || 0) - fee; pos.lev = Math.round(pos.qty * pos.entry / pos.margin);
    pos.rz = pos.rz || {openFee:pos.fee - fee, closeFee:0, closePnl:0, funding:0}; pos.rz.openFee += fee;
    if (tp) pos.tp = tp; if (sl) pos.sl = sl;
  } else {
    pos = {id:uid(), sym, side, margin, lev, entry, qty, maxQty:qty, tp, sl, fee, realized:-fee, mode, open:Date.now(), fEp: Math.floor(Date.now() / FUND_MS), rz:{openFee:fee, closeFee:0, closePnl:0, funding:0}};
    F().positions.push(pos);
  }
  pos.liq = liqPrice(side, pos.entry, pos.lev, mode, pos.qty, pos.margin);
  return pos;
}
function openFut({sym, side, margin, lev, type="market", price=null, tp=null, sl=null, mode=null, tif="GTC"}){
  mode = mode || S().settings.marginMode || "cross";
  margin = r2(margin);
  const err = futValidate(sym, margin, lev, type === "limit" ? price : null); if (err) return {err};
  const p = M.get(sym);
  let fee = r6(margin * lev * C.FEE * (type === "limit" ? 0.4 : 1));   // maker (limit) fee = 0.4 x taker
  if (type === "limit"){
    if (side === "long" ? price >= p.price : price <= p.price){ type = "market"; fee = r6(margin * lev * C.FEE); }
    else {
      if (tif === "IOC" || tif === "FOK") return {err:`${tif} order cannot be filled immediately at this price.`};
      const e2 = tpslCheck(side, price, tp, sl, null); if (e2) return {err:e2};
      const o = {id:uid(), sym, side, margin, lev, price, tp, sl, fee, mode, tif, t:Date.now()};
      F().orders.push(o); store.addWallet("futures", -margin - fee, "order");
      F().log = (F().log || []).concat({t:Date.now(), sym, side, type:"Limit", price, qty: margin*lev/price, fee, status:"New"}).slice(-200);
      bus.emit("positions"); store.save(); return {order:o};
    }
  }
  const e2 = tpslCheck(side, p.price, tp, sl, liqPrice(side, p.price, lev, mode, margin*lev/p.price, margin)); if (e2) return {err:e2};
  store.addWallet("futures", -margin - fee, "futures");
  const pos = addToPosition(sym, side, margin, lev, p.price, fee, mode, tp, sl);
  F().log = (F().log || []).concat({t:Date.now(), sym, side, type:"Market", price:p.price, qty: margin*lev/p.price, fee, status:"Filled"}).slice(-200);
  refreshLiq(); award("futures"); bus.emit("positions"); store.save();
  return {pos};
}
function futPnl(pos, px){
  px = px ?? M.get(pos.sym)?.price ?? pos.entry;
  const pnl = (px - pos.entry) * pos.qty * (pos.side === "long" ? 1 : -1);
  const mm = pos.qty * px * C.MMR, bal = pos.margin + (pos.mode === "cross" ? crossAvail() : 0) + pnl;
  return {pnl, roe: pnl / pos.margin * 100, px, size: pos.qty * px, mr: bal > 0 ? mm / bal * 100 : 100};
}
// Close fraction (0..1] of a position at market (or a given price)
function closeFut(id, reason="manual", atPx, frac=1){
  const pos = F().positions.find(x => x.id === id); if (!pos) return null;
  const px = atPx ?? M.get(pos.sym)?.price ?? pos.entry;
  frac = U.clamp(frac, 0, 1);
  const q = pos.qty * frac, m = pos.margin * frac;
  let pnl = (px - pos.entry) * q * (pos.side === "long" ? 1 : -1);
  const fee = r6(q * px * C.FEE);
  if (reason === "liquidated") pnl = -m;
  const back = Math.max(0, m + pnl - (reason === "liquidated" ? 0 : fee));
  pos.realized = (pos.realized || 0) + pnl - (reason === "liquidated" ? 0 : fee);
  pos.rz = pos.rz || {openFee:pos.fee || 0, closeFee:0, closePnl:0, funding:0}; pos.rz.closePnl += pnl; pos.rz.closeFee += reason === "liquidated" ? 0 : fee;
  pos.closedQty = (pos.closedQty || 0) + q; pos.closeNotional = (pos.closeNotional || 0) + q * px;
  store.addWallet("futures", back, "futures");
  F().log = (F().log || []).concat({t:Date.now(), sym:pos.sym, side: pos.side === "long" ? "short" : "long", type: reason === "manual" ? "Market" : reason.toUpperCase(), price:px, qty:q, fee, pnl, status:"Filled"}).slice(-200);
  let profit = r2(pnl - fee);
  if (frac >= 0.9999 || reason === "liquidated"){
    F().positions = F().positions.filter(x => x.id !== id);
    const avgClose = pos.closeNotional / pos.closedQty;
    F().history.unshift({id:pos.id, sym:pos.sym, side:pos.side, lev:pos.lev, mode:pos.mode || "isolated", entry:pos.entry, exit:avgClose, closedVol:pos.closedQty, maxQty:pos.maxQty || pos.closedQty,
      margin:pos.margin, open:pos.open, closed:Date.now(), profit:r2(pos.realized), roi: pos.realized / (pos.margin || 1) * 100, reason, fee:pos.fee, rz:pos.rz});
    F().history = F().history.slice(0, 300);
    profit = r2(pos.realized);
  } else { pos.qty -= q; pos.margin -= m; }
  refreshLiq();
  const lbl = M.label(M.get(pos.sym));
  const title = reason === "liquidated" ? "Position liquidated" : reason === "tp" ? "Take profit triggered 🎯" : reason === "sl" ? "Stop loss triggered" : frac < 0.9999 ? "Position partially closed" : "Position closed";
  store.notify(title, `${lbl} ${pos.side === "long" ? "Long" : "Short"} ${pos.lev}x · ${signed(profit)} USDT`, profit >= 0 ? "ok" : "bad");
  bus.emit("positions"); bus.emit("history"); bus.emit("futClosed", {pos, profit, reason, px});
  return profit;
}
function cancelOrder(id){
  const o = F().orders.find(x => x.id === id); if (!o) return;
  F().orders = F().orders.filter(x => x.id !== id);
  store.addWallet("futures", o.margin + o.fee, "order"); bus.emit("positions");
}
function setTpSl(id, tp, sl){
  const pos = F().positions.find(x => x.id === id); if (!pos) return "Position not found.";
  tp = +tp > 0 && isFinite(+tp) ? +tp : null; sl = +sl > 0 && isFinite(+sl) ? +sl : null;   // v8.5.4 no NaN / Infinity
  const ref0 = M.get(pos.sym)?.price ?? pos.entry; if ((tp && tp > ref0 * 100) || (sl && sl > ref0 * 100)) return "Price is too far from the market.";
  const e = tpslCheck(pos.side, M.get(pos.sym)?.price ?? pos.entry, tp, sl, pos.liq); if (e) return e;
  pos.tp = tp || null; pos.sl = sl || null; store.save(); bus.emit("positions"); return null;
}
function setPosLev(id, lev){
  const pos = F().positions.find(x => x.id === id); if (!pos) return "Position not found.";
  const need = pos.qty * pos.entry / lev, diff = need - pos.margin;
  if (diff > store.wb("futures") + 1e-9) return "Insufficient Futures balance";
  store.addWallet("futures", -diff, "futures"); pos.margin = need; pos.lev = lev;
  pos.liq = liqPrice(pos.side, pos.entry, lev, pos.mode, pos.qty, pos.margin); refreshLiq(); store.save(); bus.emit("positions"); return null;
}
/* Isolated margin: info for the Add / Remove Margin sheet and the adjustment itself */
const fl2 = v => Math.floor(Math.max(0, v) * 100 + 1e-9) / 100;
function marginInfo(pos){
  const px = M.get(pos.sym)?.price ?? pos.entry, L = pos.side === "long", pnl = (px - pos.entry) * pos.qty * (L ? 1 : -1), init = pos.qty * pos.entry / pos.lev;
  const safe = x => { const l = liqPrice(pos.side, pos.entry, pos.lev, "isolated", pos.qty, pos.margin - x); return L ? l < px * 0.999 : l > px * 1.001; };
  let rem = Math.max(0, pos.margin - init + Math.min(0, pnl));
  if (!safe(rem)){ let lo = 0, hi = rem; for (let i = 0; i < 30; i++){ const mid = (lo + hi) / 2; if (safe(mid)) lo = mid; else hi = mid; } rem = lo; }
  const liqAt = delta => { const l = liqPrice(pos.side, pos.entry, pos.lev, "isolated", pos.qty, pos.margin + delta); return l > 0 ? l : 0; };
  return {margin: pos.margin, maxAdd: fl2(store.wb("futures")), maxRem: fl2(rem), liqAt, pnl, px};
}
function adjustMargin(id, delta){
  const pos = F().positions.find(x => x.id === id); if (!pos) return "Position not found.";
  if (pos.mode !== "isolated") return "Margin can only be adjusted on isolated positions.";
  delta = r2(delta); if (!(Math.abs(delta) > 0)) return "Please enter the amount.";
  const mi = marginInfo(pos);
  if (delta > 0){ if (delta > mi.maxAdd + 1e-9) return "Insufficient Futures balance"; }
  else if (-delta > mi.maxRem + 1e-9) return "Amount exceeds the maximum removable margin.";
  store.addWallet("futures", -delta, "margin"); pos.margin = r2(pos.margin + delta);
  pos.liq = liqPrice(pos.side, pos.entry, pos.lev, "isolated", pos.qty, pos.margin);
  store.save(); bus.emit("positions"); return null;
}
/* v8.9 near-liquidation warning (same rule as the server, backend/eng_trade.js liqWarn): ratio = how much of the way from the entry price to the
   liquidation price the market has gone. One warning at 80%, one more at 90%; p.lw (0 / 1 / 2) resets when it recovers below 70%. */
function liqWarn(p, L, px){
  if (!(p.liq > 0) || !(p.entry > 0)) return;
  const d = L ? p.entry - p.liq : p.liq - p.entry; if (!(d > 0)) return;
  const ratio = (L ? p.entry - px : px - p.entry) / d, lw = p.lw || 0;
  let nl = lw; if (ratio < .7) nl = 0; else if (ratio >= .9) nl = 2; else if (ratio >= .8 && lw < 1) nl = 1;
  if (nl === lw || (nl < lw && nl !== 0)) return;
  p.lw = nl; store.save();
  if (nl > lw){ store.notify("Liquidation warning", `${M.label(M.get(p.sym))} ${L ? "Long" : "Short"} ${p.lev}x is ${nl === 2 ? "90" : "80"}% of the way to its liquidation price ${M.fmtPx(M.get(p.sym), p.liq)}. Add margin or reduce the position.`, "bad"); U.fx("alert"); }
}
bus.on("tick", (sym, px) => {
  if (!(window.SRVT && SRVT.on())) F().orders.filter(o => o.sym === sym).forEach(o => {
    if (o.side === "long" ? px <= o.price : px >= o.price){
      F().orders = F().orders.filter(x => x.id !== o.id);
      addToPosition(sym, o.side, o.margin, o.lev, o.price, o.fee, o.mode || "cross", o.tp, o.sl); refreshLiq();
      F().log = (F().log || []).concat({t:Date.now(), sym, side:o.side, type:"Limit", price:o.price, qty:o.margin*o.lev/o.price, fee:o.fee, status:"Filled"}).slice(-200);
      store.notify("Limit order filled", `${M.label(M.get(sym))} ${o.side === "long" ? "Open Long" : "Open Short"} @ ${M.fmtPx(M.get(sym), o.price)}`, "ok");
      U.toast("Limit order filled", "ok"); U.fx("open"); bus.emit("positions");
    }
  });
  if (!(window.SRVT && SRVT.on())) F().positions.filter(p => p.sym === sym).forEach(p => {
    const L = p.side === "long";
    if (p.liq > 0 && (L ? px <= p.liq : px >= p.liq)) closeFut(p.id, "liquidated", p.liq);
    else if (p.tp && (L ? px >= p.tp : px <= p.tp)) closeFut(p.id, "tp", px);
    else if (p.sl && (L ? px <= p.sl : px >= p.sl)) closeFut(p.id, "sl", px);
    else liqWarn(p, L, px);
  });
  // price alerts
  const al = S().alerts.filter(a => a.sym === sym && !a.done);
  al.forEach(a => {
    if (a.last == null){ a.last = px; return; }
    if ((a.last < a.price && px >= a.price) || (a.last > a.price && px <= a.price)){
      a.done = true; a.hit = Date.now();
      const lbl = M.label(M.get(sym));
      store.notify("Price alert 🔔", `${lbl} reached ${M.fmtPx(M.get(sym), a.price)}`, "info");
      U.toast(`${lbl} hit ${M.fmtPx(M.get(sym), a.price)}`, "info", 4000); U.fx("alert");
      store.save(); bus.emit("alerts");
    }
    a.last = px;
  });
});

bus.on("balance", () => refreshLiq());

/* ---- Rewards / XP ---- */
const TASKS = [
  {k:"first", n:"Place your first binary trade", xp:50, reward:20},
  {k:"win3", n:"Win 3 binary trades", xp:80, reward:30},
  {k:"futures", n:"Open a futures position", xp:60, reward:25},
  {k:"tpsl", n:"Use Take Profit / Stop Loss", xp:40, reward:15},
  {k:"ind", n:"Add 3 chart indicators", xp:30, reward:10},
  {k:"alert", n:"Create a price alert", xp:30, reward:10},
  {k:"learn", n:"Read 2 Tutorial lessons", xp:40, reward:15}
];
const BADGES = [
  {k:"first", e:"🚀", n:"First Trade"}, {k:"win3", e:"🏆", n:"Hat-trick"}, {k:"futures", e:"⚡", n:"Leverage"}, {k:"tpsl", e:"🛡️", n:"Risk Pro"},
  {k:"ind", e:"📊", n:"Analyst"}, {k:"alert", e:"🔔", n:"Watcher"}, {k:"streak", e:"🔥", n:"7-day Streak"}
];
function award(k){ const r = S().rewards; if (r.used[k]) return; r.used[k] = Date.now(); store.save(); bus.emit("rewards"); U.pushNotif ? U.pushNotif("system", "Task complete", "Claim your reward in Rewards Hub", "ok") : U.toast("Task complete! Claim your reward in Rewards Hub", "ok", 3000); }
function taskDone(k){
  const r = S().rewards, h = S().history;
  if (k === "first") return h.length > 0 || S().positions.length > 0;
  if (k === "win3") return h.filter(x => x.result === "win").length >= 3;
  if (k === "ind") return (S().settings.inds || []).length >= 3 || !!r.used.ind;
  if (k === "learn") return Object.keys(r.used).filter(x => x.startsWith("lesson:")).length >= 2;
  if (k === "streak") return streak() >= 7;
  return !!r.used[k];
}
function claim(k){
  const t = TASKS.find(x => x.k === k), r = S().rewards;
  if (!t || r.claimed[k] || !taskDone(k)) return false;
  const real = (() => { try { return !!(window.RW && RW.RC && RW.RC()); } catch { return false; } })();   /* v8.0: Real = XP only (money rewards there are paid by the server) */
  r.claimed[k] = Date.now(); r.xp += t.xp; if (!real) store.addWallet("spot", t.reward, "reward");
  store.notify("Reward claimed", real ? `+${t.xp} XP` : `+${t.reward} USDT · +${t.xp} XP`, "ok"); bus.emit("rewards"); return real ? Object.assign({}, t, {reward: 0}) : t;
}
const dayKey = (d=new Date()) => d.toISOString().slice(0,10);
function streak(){
  const set = new Set(S().rewards.checkins); let n = 0, d = new Date();
  if (!set.has(dayKey(d))) d.setDate(d.getDate()-1);
  while (set.has(dayKey(d))){ n++; d.setDate(d.getDate()-1); }
  return n;
}
const CHECKIN = [5,10,15,20,30,40,80];
function checkIn(){
  const r = S().rewards, k = dayKey(); if (r.checkins.includes(k)) return null;
  const st = streak(), amt = CHECKIN[st % 7];
  r.checkins.push(k); r.checkins = r.checkins.slice(-60); r.xp += 10;
  store.addWallet("spot", amt, "checkin");
  store.notify("Daily check-in", `+${amt} USDT · Day ${st % 7 + 1} streak`, "ok"); bus.emit("rewards");
  return {amt, day: st % 7 + 1};
}
const level = () => { const xp = S().rewards.xp; return {lvl: Math.floor(xp/200) + 1, cur: xp % 200, need:200, xp}; };

/* ---- Vault (Earn) ---- */
const APR_DEF = 0.48;   /* v8.7: 2x. Admin can change USDT Flexible (nt_admin.earn.apr.USDT[0], % per year) */
const aprV = () => { try { const a = JSON.parse(localStorage.getItem("nt_admin") || "{}"), v = a.earn && a.earn.apr && a.earn.apr.USDT && a.earn.apr.USDT[0]; if (v != null && v !== "" && isFinite(+v) && +v >= 0 && +v <= 500) return +v / 100; } catch {} return APR_DEF; };
/* Earn total = flexible vault + locked products (principal + accrued simple interest) */
function earnValue(){ const L = (S().earn?.locked || []), now = Date.now(); return vaultValue() + vipPrincipal() + L.reduce((a, x) => a + x.amount * (1 + x.apr * Math.max(0, Math.min(now, x.flex ? Infinity : x.start + x.days * 864e5) - (x.last || x.start)) / 31536e6), 0); }
function vaultValue(){ const v = S().vault; return v.bal * (1 + aprV() * (Date.now() - v.since) / 31536e6); }
function vaultMove(amount, dir){
  const v = S().vault, cur = vaultValue();
  if (dir === "in"){ if (amount > store.wb("earn") + 1e-9) return "Insufficient Earn balance"; v.bal = cur + amount; v.since = Date.now(); store.addWallet("earn", -amount, "vault"); }
  else { if (amount > cur + 1e-9) return "Amount exceeds your Vault balance."; v.bal = cur - amount; v.since = Date.now(); store.addWallet("earn", amount, "vault"); }
  store.save(); bus.emit("vault"); return null;
}

/* ---- VIP Investment Plans (v9.4). Replaces Earn.
   Plans: nt_admin.vip = {enabled, plans:[...]} (admin) with the built-in defaults as fallback. Real runs on the server and is mirrored into store.s.vip
   (js/srv-more.js); Demo runs here on the device with the Demo wallets. Same rules: daily profit (amount x rate% less fee% of profit) to Funding every 24 h
   from the start, principal back to Funding at the end, no early exit. store.s.vip = {pos: running, hist: finished (50), log: [{t, a}]} ---- */
const VIP_DAY = 864e5, vr2 = v => Math.round(v * 100) / 100, vr6 = v => Math.round(v * 1e6) / 1e6;
const VIP_PK = ["Daily profit to Funding", "Principal back at the end", "Priority support", "Personal manager"];
const VIP_DEFAULT = [
  {id:"p1", tier:"VIP 1", name:"Beginner", bio:"A gentle start. Small amounts, a long term and steady daily profit.", days:90, rate:0.010, fee:30, min:10, max:100, banner:"assets/vip/banner1.svg", logo:"assets/vip/logo1.svg", color:"#0EA5E9", perks:[VIP_PK[0], "Daily report"]},
  {id:"p2", tier:"VIP 2", name:"Starter", bio:"For growing balances. A shorter term with a slightly higher daily rate.", days:60, rate:0.011, fee:20, min:100, max:1000, banner:"assets/vip/banner2.svg", logo:"assets/vip/logo2.svg", color:"#16A363", perks:[VIP_PK[0], VIP_PK[1]]},
  {id:"p3", tier:"VIP 3", name:"Pro", bio:"Our most chosen plan. Balanced term, rate and amount range.", days:45, rate:0.012, fee:15, min:1000, max:5000, banner:"assets/vip/banner3.svg", logo:"assets/vip/logo3.svg", color:"#1F5CFF", popular:true, tag:"Popular", perks:[VIP_PK[0], VIP_PK[1], VIP_PK[2]]},
  {id:"p4", tier:"VIP 4", name:"Expert", bio:"Higher amounts and a faster term for experienced investors.", days:30, rate:0.013, fee:10, min:5000, max:15000, banner:"assets/vip/banner4.svg", logo:"assets/vip/logo4.svg", color:"#7C3AED", perks:[VIP_PK[0], VIP_PK[1], VIP_PK[2]]},
  {id:"p5", tier:"VIP 5", name:"Elite", bio:"The best daily rate with the shortest term for large balances.", days:20, rate:0.015, fee:5, min:15000, max:30000, banner:"assets/vip/banner5.svg", logo:"assets/vip/logo5.svg", color:"#D99A0B", tag:"Best rate", perks:[VIP_PK[0], VIP_PK[2], VIP_PK[3]]}
];
const vipUrl = u => { u = String(u || "").trim().slice(0, 600); return /^https:\/\/[^\s"'<>]+$/i.test(u) || /^(\/(?!\/)|assets\/)[^\s"'<>]*$/.test(u) ? u : ""; };
const vipNum = (v, lo, hi, d) => { v = +v; return isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
function vipClean(p, i){
  if (!p || typeof p !== "object") return null;
  const id = String(p.id || "").toLowerCase();
  if (!/^[a-z0-9_-]{1,24}$/.test(id)) return null;
  const min = vipNum(p.min, 0, 1e9, 0), max = vipNum(p.max, 0, 1e9, 0);
  if (!(min > 0) || !(max >= min)) return null;
  const col = /^#[0-9a-f]{6}$/i.test(String(p.color || "")) ? String(p.color) : "#1F5CFF", tag = String(p.tag || "").trim().slice(0, 24);
  return {id, tier: String(p.tier || "").trim().slice(0, 16), name: String(p.name || id).trim().slice(0, 40) || id, bio: String(p.bio || "").trim().slice(0, 300),
    days: Math.round(vipNum(p.days, 1, 3650, 30)), rate: vipNum(p.rate, 0, 5, 0), fee: vipNum(p.fee, 0, 100, 10), feeLabel: String(p.feeLabel || "").trim().slice(0, 24), min, max,
    banner: vipUrl(p.banner), logo: vipUrl(p.logo), color: col, popular: !!p.popular, tag: tag || (p.popular ? "Popular" : ""),
    perks: (Array.isArray(p.perks) ? p.perks : []).map(x => String(x || "").trim().slice(0, 60)).filter(Boolean).slice(0, 6), on: p.on !== false, order: vipNum(p.order, -1e6, 1e6, i + 1), tr: vipTr(p.tr)};
}
/* v9.5 per-language text of a plan: tr = {lang: {tier, name, bio, tag, perks, banner, logo}}, same limits as the base fields */
function vipTr(t){
  const o = {}; if (!t || typeof t !== "object") return o;
  Object.keys(t).slice(0, 20).forEach(k => { const x = t[k]; if (!/^[A-Za-z-]{2,6}$/.test(k) || !x || typeof x !== "object") return;
    const r = {tier: String(x.tier || "").trim().slice(0, 16), name: String(x.name || "").trim().slice(0, 40), bio: String(x.bio || "").trim().slice(0, 300), tag: String(x.tag || "").trim().slice(0, 24), banner: vipUrl(x.banner), logo: vipUrl(x.logo),
      perks: (Array.isArray(x.perks) ? x.perks : []).map(v => String(v || "").trim().slice(0, 60)).filter(Boolean).slice(0, 6)};
    Object.keys(r).forEach(f => { if (!r[f] || (Array.isArray(r[f]) && !r[f].length)) delete r[f]; }); if (Object.keys(r).length) o[k] = r; });
  return o;
}
function vipPlans(){
  let a = null; try { a = JSON.parse(localStorage.getItem("nt_admin") || "{}").vip; } catch {}
  const list = a && Array.isArray(a.plans) ? a.plans : VIP_DEFAULT;
  const seen = new Set(), plans = [];
  list.forEach((p, i) => { const c = vipClean(p, i); if (c && c.on && !seen.has(c.id)){ seen.add(c.id); plans.push(c); } });
  plans.sort((x, y) => x.order - y.order);
  return {enabled: !(a && a.enabled === false), plans};
}
const vipS = () => { const s = S(); if (!s.vip || typeof s.vip !== "object") s.vip = {}; const v = s.vip; if (!Array.isArray(v.pos)) v.pos = []; if (!Array.isArray(v.hist)) v.hist = []; if (!Array.isArray(v.credits)) v.credits = []; return v; };
const vipReal = () => { try { return !!(window.RW && RW.RC()) || !!(window.ACCT && ACCT.isReal && ACCT.isReal()); } catch { return false; } };
const vipPrincipal = () => (S().vip && Array.isArray(S().vip.pos) ? S().vip.pos : []).reduce((a, x) => a + (x.st ? 0 : +x.amount || 0), 0);
const vipNet = p => vr6(p.amount * p.rate / 100 * (1 - p.fee / 100));
function vipTotals(){
  const v = vipS(), now = Date.now(), run = v.pos.filter(x => !x.st);
  const paidTotal = vr6(v.pos.concat(v.hist).reduce((a, x) => a + (+x.paid || 0), 0));
  const paidToday = vr6(v.credits.filter(x => now - x.t < VIP_DAY).reduce((a, x) => a + x.amount, 0));
  const next = run.length ? Math.min(...run.map(x => x.nextPayAt)) : 0;
  return {invested: vr6(run.reduce((a, x) => a + x.amount, 0)), paidToday, paidTotal, nextPayAt: next, active: run.length};
}
/* one daily payout (day last+1) at time t: net profit to Funding, or added to the plan when auto-reinvest is on. Returns the net profit. */
function vipPay(p, t, seen){
  const net = vipNet(p), v = vipS(); p.last++; p.paid = vr6((p.paid || 0) + net);
  if (p.auto){ p.amount = vr6(p.amount + net); p.reinvested = vr6((p.reinvested || 0) + net); }
  else { const acc = vr6((p.carry || 0) + net), cr = Math.floor(acc * 100 + 1e-7) / 100; p.carry = vr6(acc - cr);
    if (cr > 0){ store.addWallet("funding", cr, "vip"); (S().tx ||= []).unshift({id: uid(), kind: "deposit", amount: cr, method: "VIP profit · " + p.name, t}); } }
  p.daily = vipNet(p); p.nextPayAt = p.start + p.last * VIP_DAY;
  v.credits.push({id: p.id + ":" + p.last, name: p.name, amount: net, t, auto: !!p.auto, seen: !!seen});
  return net;
}
/* Demo: open a plan. Day 1's profit is credited at once; the next days at the same clock time. Returns {err} or {pos, credited}. */
function vipInvest(pid, amount, from, auto){
  const pl = vipPlans(); if (!pl.enabled) return {err: "VIP Plans are paused right now. Please try again later."};
  const p = pl.plans.find(x => x.id === pid); if (!p) return {err: "This plan is not available."};
  from = from === "funding" ? "funding" : "spot"; amount = +amount;
  if (!isFinite(amount) || !(amount > 0)) return {err: "Enter a valid amount."};
  amount = vr2(amount);
  if (amount < p.min - 1e-9) return {err: "Minimum for this plan is " + p.min + " USDT."};
  if (amount > p.max + 1e-9) return {err: "Maximum for this plan is " + p.max + " USDT."};
  if (amount > store.wb(from) + 1e-9) return {err: "Insufficient balance"};
  const v = vipS(); if (v.pos.filter(x => !x.st).length >= 20) return {err: "You can have at most 20 running VIP plans."};
  store.addWallet(from, -amount, "vip");
  const now = Date.now();
  const pos = {id: uid(), pid: p.id, tier: p.tier, name: p.name, amount, rate: p.rate, fee: p.fee, days: p.days, src: from, amount0: amount, start: now, endAt: now + p.days * VIP_DAY, last: 0, paid: 0, reinvested: 0, auto: !!auto, daily: 0, carry: 0, st: 0, nextPayAt: now, color: p.color, logo: p.logo};
  v.pos.unshift(pos);
  (S().tx ||= []).unshift({id: uid(), kind: "withdraw", amount, method: "VIP Plan · " + p.name, t: now});
  const credited = vipPay(pos, now, true);
  store.save(); bus.emit("vip");
  return {pos, credited};
}
/* v9.5 Demo: invest more into a running plan. New principal must stay within the plan's current max. */
function vipTopup(id, amount, from){
  const x = vipS().pos.find(q => q.id === id && !q.st); if (!x) return {err: "Plan not found."};
  const p = vipPlans().plans.find(q => q.id === x.pid); if (!p) return {err: "This plan is not available."};
  from = from === "funding" ? "funding" : "spot"; amount = vr2(+amount);
  if (!isFinite(amount) || !(amount > 0)) return {err: "Enter a valid amount."};
  if (vr2(x.amount + amount) > p.max + 1e-9) return {err: "Above this plan's max. Upgrade to a higher plan."};
  if (amount > store.wb(from) + 1e-9) return {err: "Insufficient balance"};
  store.addWallet(from, -amount, "vip");
  x.amount = vr6(x.amount + amount); x.amount0 = vr6((x.amount0 != null ? x.amount0 : x.amount - amount) + amount); x.daily = vipNet(x);
  (S().tx ||= []).unshift({id: uid(), kind: "withdraw", amount, method: "VIP top-up \u00b7 " + x.name, t: Date.now()});
  store.save(); bus.emit("vip");
  return {ok: true};
}
/* v9.5 Demo: move a running plan to a higher plan. The unfinished day earns nothing; the plan restarts today (day 1 is paid at once, like a new plan). Paid totals are kept. */
function vipUpgrade(id, pid, amount, from){
  const x = vipS().pos.find(q => q.id === id && !q.st); if (!x) return {err: "Plan not found."};
  const pl = vipPlans(); if (!pl.enabled) return {err: "VIP Plans are paused right now. Please try again later."};
  const cp = pl.plans.find(q => q.id === x.pid), p = pl.plans.find(q => q.id === pid);
  if (!p) return {err: "This plan is not available."};
  if (cp && !(p.order > cp.order)) return {err: "Pick a higher plan."};
  from = from === "funding" ? "funding" : "spot"; amount = vr2(+amount || 0);
  if (!isFinite(amount) || amount < 0) return {err: "Enter a valid amount."};
  const np = vr6(x.amount + amount);
  if (np < p.min - 1e-9) return {err: "Minimum for this plan is " + p.min + " USDT."};
  if (np > p.max + 1e-9) return {err: "Maximum for this plan is " + p.max + " USDT."};
  if (amount > store.wb(from) + 1e-9) return {err: "Insufficient balance"};
  if (amount > 0){ store.addWallet(from, -amount, "vip"); (S().tx ||= []).unshift({id: uid(), kind: "withdraw", amount, method: "VIP upgrade \u00b7 " + p.name, t: Date.now()}); }
  const now = Date.now(), old = x.tier || (cp && cp.tier) || "";
  x.amount0 = vr6((x.amount0 != null ? x.amount0 : x.amount) + amount);
  Object.assign(x, {pid: p.id, tier: p.tier, name: p.name, amount: np, rate: p.rate, fee: p.fee, days: p.days, start: now, endAt: now + p.days * VIP_DAY, last: 0, nextPayAt: now, color: p.color, logo: p.logo, upgradedFrom: old});
  vipPay(x, now, true);
  store.save(); bus.emit("vip");
  return {ok: true};
}
/* Demo: every unpaid day is paid exactly once (last only moves forward); principal (with reinvested profit) back at endAt. */
function vipSettle(){
  if (vipReal()) return false;
  const v = vipS(), now = Date.now(); let ch = false;
  v.pos.slice().forEach(p => {
    if (p.st) return;
    const due = Math.min(p.days, Math.floor((now - p.start) / VIP_DAY) + 1);
    while (p.last < due){ vipPay(p, p.start + p.last * VIP_DAY, false); ch = true; }
    if (p.last >= p.days && now >= p.endAt){
      store.addWallet("funding", p.amount + vr2(p.carry || 0), "vip"); p.carry = 0; p.st = 1; p.doneT = now; ch = true;
      (S().tx ||= []).unshift({id: uid(), kind: "deposit", amount: p.amount, method: "VIP principal · " + p.name, t: now});
      store.notify("VIP plan completed", `${p.name}: ${money(p.amount)} USDT principal and ${money(p.paid)} USDT profit ${p.auto ? "were" : "was"} credited to your Funding wallet`, "ok");
    }
  });
  if (ch){
    v.hist = v.pos.filter(x => x.st).concat(v.hist).slice(0, 50); v.pos = v.pos.filter(x => !x.st);
    v.credits = v.credits.filter(x => !x.seen ? true : now - x.t < 3 * VIP_DAY).slice(-300);
    store.save(); bus.emit("vip");
  }
  return ch;
}
/* Demo: switch auto-reinvest on a running plan */
function vipAuto(id, on){ const p = vipS().pos.find(x => x.id === id && !x.st); if (!p) return {err: "Plan not found."}; p.auto = !!on; store.save(); bus.emit("vip"); return {ok: true}; }
/* Demo: credits not shown yet / mark them shown (up to time t) */
const vipUnseen = () => vipS().credits.filter(x => !x.seen);
function vipSeen(t){ const v = vipS(); v.credits.forEach(x => { if (x.t <= t) x.seen = true; }); store.save(); }
/* Demo one-time refund of the old Earn (Flexible vault + locked / flexible positions + accrued interest) to Funding. Real is refunded by the server. */
function earnRefund94(){
  if (vipReal() || S().earnMig94) return 0;
  let amt = 0; try { amt = vr2(earnValue() - vipPrincipal()); } catch {}
  const s = S(); s.vault = {bal: 0, since: Date.now()}; if (s.earn && typeof s.earn === "object") s.earn.locked = [];
  s.earnMig94 = true;
  if (amt >= 0.01){ store.addWallet("funding", amt, "earn-refund"); (s.tx ||= []).unshift({id: uid(), kind: "deposit", amount: amt, method: "Earn refund", t: Date.now()}); store.notify("Earn has moved to VIP Plans", `${money(amt)} USDT from your old Earn positions was returned to your Funding wallet`, "ok"); }
  store.save(); bus.emit("vault"); return amt;
}

window.E = {alignedExpiry, payoutOf, earnValue, marginInfo, adjustMargin, setPosLev, refreshLiq, liqPrice, maxLev, futValidate, openFut, futPnl, closeFut, cancelOrder, setTpSl, TASKS, BADGES, award, taskDone, claim, streak, checkIn, CHECKIN, level, dayKey, vaultValue, vaultMove, get APR(){ return aprV(); }, validate, place, livePnl, stats, todaySeries, RATIO};
/* ---- Binary early close (like Quotex / Olymp): allowed during the first half of the period, priced like an option. No slippage: uses the live mark price. ---- */
function earlyValue(pos, now=Date.now()){
  const total = pos.exp - pos.open, left = pos.exp - now, f = total > 0 ? Math.max(0, Math.min(1, left / total)) : 0;
  const open = f >= 0.5 && left > 0;                                   // first 50% of the duration only
  const {win} = livePnl(pos);
  let value;
  const lossF = 0.4 + 0.4 * (1 - f) * 2;   // v8.5.4 the early-win gain stays below the early-loss cut (same as the server)
  if (win === true) value = pos.amount * (1 + Math.min(pos.payout * f * 0.8, lossF - 0.05));      // stake + reduced profit
  else { const lossFactor = win === false ? lossF : 0.1; value = pos.amount * (1 - lossFactor); }   // lose 40-60%
  value = Math.round(value * 100) / 100;
  return {open, left, f, win, value, profit: Math.round((value - pos.amount) * 100) / 100, lockIn: Math.max(0, left - total * 0.5) / 1000};
}
function closeBinaryEarly(id){
  const pos = S().positions.find(x => x.id === id); if (!pos) return {err:"Position not found."};
  const ev = earlyValue(pos), p = M.get(pos.sym);
  if (!ev.open) return {err:"Early close is only available during the first half of the trade."};
  if (!p?.price || M.isStale(p)) return {err:"Market data offline. Try again in a moment."};
  const exit = p.price, credit = ev.value, profit = ev.profit, now = Date.now();
  const result = profit > 0 ? "win" : profit < 0 ? "loss" : "draw";
  S().positions = S().positions.filter(x => x.id !== pos.id);
  const rec = Object.assign({}, pos, {exit, result, profit, credit, closed: now, early:true});
  S().history.unshift(rec); S().history = S().history.slice(0, 500);
  store.addWallet("binary", credit, "settle");
  store.notify("Trade closed early", `${M.label(p)} ${pos.dir === "up" ? "Up" : "Down"} ${money(pos.amount)} USDT → ${signed(profit)} USDT`, profit >= 0 ? "ok" : "bad");
  bus.emit("positions"); bus.emit("history"); bus.emit("settled", rec);
  return {rec};
}
Object.assign(window.E, {earlyValue, closeBinaryEarly, earnRefund94, vip: {plans: vipPlans, clean: vipClean, invest: vipInvest, topup: vipTopup, upgrade: vipUpgrade, settle: vipSettle, auto: vipAuto, unseen: vipUnseen, seen: vipSeen, totals: vipTotals, net: vipNet, state: vipS, DEFAULT: VIP_DEFAULT}});
})();
