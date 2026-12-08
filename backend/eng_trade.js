/* Real trading engines on the server (Step 6, Agent 1): Up/Down (binary), Futures, Spot, Options, CFD.
   The server decides everything that moves money: prices (backend/prices.js), balances (ctx.move on the product wallet), fees, payouts,
   expiry results, liquidation, TP/SL and limit fills. The rules are the app's own (js/engine.js, js/auth.js, js/page-spot.js,
   js/page-options.js, js/cfd.js), so a Real trade behaves exactly like a Demo trade.
   Storage: one table tpos (backend/schema_trade.sql). k = bin | fut | ford (futures limit order) | flog (futures order log) | hold (spot holding)
   | sord (spot limit order) | sfill (spot fill) | opt | cfd. st 0 = open, 1 = history. v = the record in the exact shape the app uses.
   Every route: POST /api/trade/<product>/<action> {..., since} -> {..., now, state, wallets}. Admin may pass {uid} to act on a user's Real account.
   Cron (every minute): Up/Down + options expiries, futures liquidation / TP / SL / limit fills + spot limit / TP / SL from 1-minute candles,
   funding every 8 h, CFD TP / SL / stop-out. Every user request also runs the same checks for that user at the live price. */
import {C, prices} from "./prices.js";

const r2 = v => Math.round((+v || 0) * 100) / 100;
const r6 = v => Math.round((+v || 0) * 1e6) / 1e6;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const JP = s => { try { return JSON.parse(s); } catch { return null; } };
const gid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const ID_RE = /^[\w-]{4,40}$/;
const FUND_MS = 8 * 3600e3, FUND_RATE = 0.0001;
const WMSG = {binary: "Insufficient Futures balance", futures: "Insufficient Futures balance", spot: "Insufficient Spot balance", options: "Insufficient Futures balance", cfd: "Not enough margin: Add funds to your Futures wallet"};

/* ---------- admin settings (gcfg nt_admin, saved by the app, may be gzip "z:" encoded) ---------- */
async function gunz(v){
  if (v == null) return null; v = String(v); if (!v.startsWith("z:")) return v;
  const bin = atob(v.slice(2)), b = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
  return await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
}
async function adminCfg(db){
  let a = {}; try { const r = await db.prepare("SELECT v FROM gcfg WHERE k = 'nt_admin'").first(); if (r && r.v) a = JSON.parse(await gunz(r.v)) || {}; } catch {}
  return {maxBet: +a.maxBet || 5000, payout: Object.assign({crypto: null, forex: null, stocks: null}, a.payout || {})};
}
const GRP = {crypto: "crypto", forex: "forex", metal: "forex", stock: "stocks", index: "stocks", commodity: "forex"};
/* js/engine.js payoutOf + js/auth.js admin override */
function payoutOf(m, top, adm){
  const o = adm.payout[GRP[m.type]]; if (o > 0) return o / 100;
  const sym = m.sym; let h = 0; for (const c of sym) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const rank = m.type === "crypto" ? (top.indexOf(sym) + 1 || 99) : 99;
  const base = ["BTCUSDT", "ETHUSDT", "XAUUSD", "EURUSD"].includes(sym) ? 0.92 : m.type === "crypto" && rank <= 10 ? 0.90 : m.type === "forex" || m.type === "metal" ? 0.88 : 0.82 + (h % 7) / 100;
  return Math.min(0.95, Math.max(0.80, Math.round(base * 100) / 100));
}

/* ---------- futures maths (js/engine.js) ---------- */
function liqPrice(side, entry, lev, mode, qty, margin, avail){
  const mmr = C.MMR;
  if (mode !== "cross" && qty != null && margin > 0 && entry > 0) lev = qty * entry / margin;
  if (mode !== "cross" || qty == null) return side === "long" ? entry * (1 - 1 / lev + mmr) : entry * (1 + 1 / lev - mmr);
  const eq = margin + avail;
  const lp = side === "long" ? (entry * qty - eq) / (qty * (1 - mmr)) : (entry * qty + eq) / (qty * (1 + mmr));
  return lp > 0 ? lp : 0;
}
function tpslCheck(side, ref, tp, sl, liq){
  if (tp && (side === "long" ? tp <= ref : tp >= ref)) return "TP price must be " + (side === "long" ? "higher" : "lower") + " than the current price.";
  if (sl && (side === "long" ? sl >= ref : sl <= ref)) return "SL price must be " + (side === "long" ? "lower" : "higher") + " than the current price.";
  if (sl && liq && (side === "long" ? sl <= liq : sl >= liq)) return "SL price is beyond the liquidation price.";
  return null;
}

/* ---------- options maths (js/page-options.js) ---------- */
const UNDERS = ["BTC", "ETH", "BNB", "SOL", "XRP", "DOGE"];
const IV0 = {BTC: .50, ETH: .60, BNB: .55, SOL: .75, XRP: .80, DOGE: .90};
const MINQ = {BTC: .01, ETH: .1, BNB: .1, SOL: 1, XRP: 100, DOGE: 1000};
const OSPREAD = 1.01, OFEE = 0 /* v7.9: options have no fee (same as js/page-options.js) */, YEAR = 365 * 24 * 3600 * 1000, CLOSE_HAIRCUT = .99, OKEYS = ["15m", "1h", "4h", "d", "w"];
function erf(x){ const s = x < 0 ? -1 : 1; x = Math.abs(x); const t = 1 / (1 + .3275911 * x);
  return s * (1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - .284496736) * t + .254829592) * t * Math.exp(-x * x)); }
const NN = x => .5 * (1 + erf(x / Math.SQRT2));
const ivFor = (base, K, S) => IV0[base] * (1 + .8 * Math.pow(Math.log(K / S), 2) * 10);
function bs(base, type, S, K, expMs, now){
  const T = Math.max(60000, expMs - now) / YEAR, iv = ivFor(base, K, S), sq = iv * Math.sqrt(T);
  const d1 = (Math.log(S / K) + .5 * iv * iv * T) / sq, d2 = d1 - sq;
  const price = type === "call" ? S * NN(d1) - K * NN(d2) : K * NN(-d2) - S * NN(-d1);
  return {price: Math.max(price, 1e-9), iv};
}
const intrinsic = (type, S, K) => type === "call" ? Math.max(0, S - K) : Math.max(0, K - S);
function nextExp(key, now){
  const H = 3600000, D = 86400000, bound = per => { let e = Math.ceil(now / per) * per; if (e - now < 60000) e += per; return e; };
  if (key === "15m") return bound(900000); if (key === "1h") return bound(H); if (key === "4h") return bound(4 * H); if (key === "d") return bound(D);
  const d = new Date(now), base = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 8);
  let e = base + ((5 - d.getUTCDay() + 7) % 7) * D; if (e - now < 60000) e += 7 * D; return e;
}

/* ---------- CFD instruments (js/cfd.js) ---------- */
const CFD_LEV = [10, 50, 100, 200, 500, 1000], STOP_OUT = 20, CFD_MAX = 30, CUT = .2;
const SP = {};
function def(cat, sym, src, dp, size, typ, pt, kind){ SP[sym] = {sym, cat, src, dp, size, typ, pt, kind: kind || "q", sp: +(typ * CUT).toFixed(8)}; }
def("forex", "EURUSD", ["EURUSD"], 5, 100000, 1e-4, 1e-4); def("forex", "GBPUSD", ["GBPUSD"], 5, 100000, 1.3e-4, 1e-4);
def("forex", "USDJPY", ["USDJPY"], 3, 100000, .012, .01, "b"); def("forex", "AUDUSD", ["AUDUSD"], 5, 100000, 1.2e-4, 1e-4);
def("forex", "USDCAD", ["USDCAD"], 5, 100000, 1.5e-4, 1e-4, "b"); def("forex", "USDINR", ["USDINR"], 4, 100000, .03, .01, "b");
def("commodities", "XAUUSD", ["XAUUSD", "XAUUSDT"], 2, 100, .3, .01); def("commodities", "XAGUSD", ["XAGUSD", "XAGUSDT"], 3, 5000, .03, .001);
def("commodities", "USOIL", ["USOIL", "CLUSDT"], 3, 1000, .03, .01); def("commodities", "UKOIL", ["UKOIL", "BZUSDT"], 3, 1000, .04, .01);
def("commodities", "XNGUSD", ["XNGUSD", "NATGASUSDT"], 3, 10000, .005, .001);
def("indices", "US30", ["US30"], 2, 1, 3, 1); def("indices", "US500", ["US500"], 2, 1, .6, 1); def("indices", "NAS100", ["USTEC", "NAS100"], 2, 1, 1.5, 1);
def("indices", "GER40", ["DE30", "GER40"], 2, 1, 1.5, 1); def("indices", "UK100", ["UK100"], 2, 1, 1.2, 1);
def("crypto", "BTCUSD", ["BTCUSDT"], 2, 1, 30, 1); def("crypto", "ETHUSD", ["ETHUSDT"], 2, 1, 2, .1); def("crypto", "SOLUSD", ["SOLUSDT"], 2, 1, .15, .01);
def("crypto", "XRPUSD", ["XRPUSDT"], 4, 1, .003, .0001); def("crypto", "BNBUSD", ["BNBUSDT"], 2, 1, .6, .1);
const rndp = (v, dp) => { const k = Math.pow(10, dp); return Math.round(v * k) / k; };
const unitsOf = (d, lots) => +(lots * d.size).toFixed(6);
const notionalOf = (d, lots, price) => d.kind === "b" ? unitsOf(d, lots) : unitsOf(d, lots) * price;
function cpnl(p, at){ const d = SP[p.sym]; let v = (p.side === "buy" ? 1 : -1) * (at - p.entry) * p.units; if (d.kind === "b") v /= at; return v; }
const closePx = (p, q) => p.side === "buy" ? q.bid : q.ask;
function slipPts(){ const r = crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296; return r < .6 ? 0 : r < .88 ? 1 : 2; }

/* ================= per-user engine ================= */
function engine(env, ctx, uid, P, adm){
  const db = env.DB, E = ctx.E, now = () => Date.now();
  let balC = null;
  const X = {uid, P};
  X.bal = async w => { if (!balC) balC = await ctx.balances(db, uid); return +balC[ctx.canon(w)] || 0; };
  X.move = async (w, amt, kind, ref, note) => {
    amt = r6(amt); if (!amt) return; balC = null;
    let r; try { r = await ctx.move(db, uid, w, amt, kind, ref, note); }
    catch (e) { if (/Insufficient/.test(e.message || "")) throw new E(WMSG[w] || "Insufficient balance"); throw e; }
    return r;
  };
  /* v8.2 Rewards / referral volume (backend/eng_more.js): counted only when a trade is really filled, with the fee really charged.
     Placing or cancelling an order, changing leverage or adding margin is not volume. Zero-fee pairs (USDC/USDT) are not counted. */
  X.act = async (p, vol, fee) => { if (ctx.recordActivity && vol > 0) try { await ctx.recordActivity(db, uid, p, r6(vol), r6(fee)); } catch {} };
  /* v8.9 trade notifications (in-app row + background push). Used for events the server causes while the user may be away:
     TP / SL, liquidation + near-liquidation warning, limit fills, Up/Down + option results. The app does not repeat these itself (js/srv-trade.js).
     cat = the user's Preferences > Notifications switch (fill / tpsl / liq / binary), read from the user's synced settings. */
  const pref = {};
  X.prefOn = async cat => {
    if (!cat) return true;
    if (!pref.n){ pref.n = {}; try { const r = await db.prepare("SELECT v FROM docs WHERE uid = ? AND k = 'novatrade_real_v1'").bind(uid).first(); if (r && r.v){ const s = JSON.parse(await gunz(r.v)); pref.n = (s && s.settings && s.settings.notif) || {}; } } catch {} }
    return pref.n[cat] !== false;
  };
  X.note = async (cat, title, body, tone, link) => { try { if (await X.prefOn(cat)) await ctx.alert(env, uid, title, body, tone || "info", link || ""); } catch {} };
  const lbl = s => /USDT$/.test(s) ? s.replace(/USDT$/, "/USDT") : s, sgn = v => (v >= 0 ? "+" : "") + r2(v).toFixed(2);
  const fx = v => { v = +v; const a = Math.abs(v); return a >= 1000 ? v.toLocaleString("en-US", {maximumFractionDigits: 2}) : a >= 1 ? String(+v.toFixed(4)) : String(+v.toPrecision(5)); };
  /* v8.2 Trading bonus rules (check-in / reward bonus in the Futures wallet): while a bonus is active, a trade that uses it must be BTCUSDT and max 5x */
  X.bonusRule = async (w, need, sym, lev) => {
    w = ctx.canon(w);
    const b = await db.prepare("SELECT b FROM rw_bonus WHERE uid = ? AND w = ?").bind(uid, w).first().catch(() => null);
    if (!b || !(b.b > .004)) return;
    const free = (await X.bal(w)) - b.b;
    if (need <= free + 1e-9) return;
    if (sym !== "BTCUSDT" || lev > 5) throw new E(`Trading bonus can only be used on BTCUSDT with up to 5x leverage. Your own balance: ${Math.max(0, Math.floor(free * 100) / 100)} USDT.`);
  };
  X.rows = async (k, sym) => {
    const q = sym ? db.prepare("SELECT id, v FROM tpos WHERE uid = ? AND k = ? AND st = 0 AND sym = ?").bind(uid, k, sym) : db.prepare("SELECT id, v FROM tpos WHERE uid = ? AND k = ? AND st = 0").bind(uid, k);
    return (await q.all()).results.map(r => ({id: r.id, raw: r.v, v: JP(r.v)})).filter(r => r.v);
  };
  X.row = async id => { const r = await db.prepare("SELECT k, v FROM tpos WHERE uid = ? AND id = ? AND st = 0").bind(uid, String(id || "")).first(); return r ? {id, k: r.k, raw: r.v, v: JSON.parse(r.v)} : null; };
  /* v8.5.3 position changes as statements, so a change and its money move run in ONE D1 batch (all or nothing, one round trip) */
  X.sIns = (k, id, sym, v, due = 0, st = 0) => { const s = JSON.stringify(v), t = now();
    return {s, stmt: db.prepare("INSERT OR IGNORE INTO tpos (uid, id, k, st, sym, v, t, due, tc) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").bind(uid, id, k, st, sym || "", s, t, due, st ? t : 0)}; };
  X.sCas = (row, v, due) => { const s = JSON.stringify(v);
    return {s, ok: () => { row.raw = s; row.v = v; }, stmt: due == null ? db.prepare("UPDATE tpos SET v = ? WHERE uid = ? AND id = ? AND st = 0 AND v = ?").bind(s, uid, row.id, row.raw)
      : db.prepare("UPDATE tpos SET v = ?, due = ? WHERE uid = ? AND id = ? AND st = 0 AND v = ?").bind(s, due, uid, row.id, row.raw)}; };
  X.sClose = (row, hist) => ({stmt: db.prepare("UPDATE tpos SET st = 1, v = ?, tc = ? WHERE uid = ? AND id = ? AND st = 0 AND v = ?").bind(JSON.stringify(hist), now(), uid, row.id, row.raw)});
  X.sDel = row => ({stmt: db.prepare("DELETE FROM tpos WHERE uid = ? AND id = ? AND st = 0 AND v = ?").bind(uid, row.id, row.raw)});
  /* run a position change together with a wallet move. amt < 0: pay first, the change must happen too (else nothing happens).
     amt > 0: the change first, the payout only if the change happened (so it can never be paid twice). Returns false when the
     position changed in the meantime (caller says "busy"), throws when the balance is too low. */
  const G_BAL = "SELECT CASE WHEN changes() > 0 THEN 1 ELSE json('nt:insufficient') END", G_ST = "SELECT CASE WHEN changes() > 0 THEN 1 ELSE abs(-9223372036854775808) END";
  X.atomic = async (st, w, amt, kind, ref, note) => {
    amt = r6(amt);
    if (!amt){ const r = await st.stmt.run(); if (!r.meta.changes) return false; if (st.ok) st.ok(); return true; }
    balC = null;
    if (amt < 0){
      const m = ctx.moveStmts(db, uid, w, amt, kind, ref, note);
      try { await db.batch([m.ins, m.upd, m.led, db.prepare(G_BAL), st.stmt, db.prepare(G_ST)]); }
      catch (e) { const t = String((e && e.message) || e); if (/malformed JSON/i.test(t)) throw new E(WMSG[w] || "Insufficient balance"); if (/overflow/i.test(t)) return false; throw e; }
    } else {
      const m = ctx.moveStmts(db, uid, w, amt, kind, ref, note, true);
      const r = await db.batch([m.ins, st.stmt, m.upd, m.led]);
      if (!r[1].meta.changes) return false;
    }
    if (st.ok) st.ok(); return true;
  };
  X.ins = async (k, id, sym, v, due = 0, st = 0) => { const q = X.sIns(k, id, sym, v, due, st); return (await q.stmt.run()).meta.changes ? q.s : null; };
  X.newId = async cid => { if (cid && ID_RE.test(cid) && !(await db.prepare("SELECT 1 FROM tpos WHERE uid = ? AND id = ?").bind(uid, cid).first())) return cid; return gid(); };
  X.cas = (row, v, due) => X.atomic(X.sCas(row, v, due));
  X.close = (row, hist) => X.atomic(X.sClose(row, hist));
  X.del = row => X.atomic(X.sDel(row));
  X.hist = (k, v, sym) => X.ins(k, gid(), sym, v, 0, 1);
  const busy = () => new E("Busy, please try again.", 409);

  /* ---------------- Up / Down ---------------- */
  X.binOpen = async b => {
    const sym = String(b.sym || "").toUpperCase(), dir = b.dir === "down" ? "down" : b.dir === "up" ? "up" : null, amount = r2(+b.amount), expiry = +b.expiry;
    if (!dir) throw new E("Pick Up or Down.");
    if (!C.BIN_EXPS.includes(expiry)) throw new E("Pick an expiry time.");
    const mx = Math.min(5000, adm.maxBet || 5000);
    if (amount > mx) throw new E(`Maximum trade amount is ${mx.toLocaleString("en-US")} USDT.`);
    const m = await P.meta(sym); if (!m) throw new E("Unknown pair.");
    if (!(await P.binTradable(m))) throw new E("Up / Down is not available for this pair. Switch to Futures or pick a popular crypto, forex or metal pair.");
    const p = await P.px(sym); if (!p) throw new E("Market data offline. Reconnecting… please try again in a moment.");
    if (p.closed) throw new E("Market closed for " + sym + ". Trading resumes when the market opens.");
    if (!(amount > 0)) throw new E("Enter a valid amount.");
    if (amount < 0.1) throw new E("Minimum trade amount is 0.1 USDT.");
    const n = await db.prepare("SELECT COUNT(*) AS n FROM tpos WHERE uid = ? AND k = 'bin' AND st = 0").bind(uid).first();
    if (n.n >= C.MAX_OPEN) throw new E(`Maximum ${C.MAX_OPEN} open positions reached.`);
    const id = await X.newId(b.cid), t = now();
    const pos = {id, sym, dir, amount, entry: p.price, open: t, exp: t + expiry * 1000, expiry, payout: payoutOf(m, (await P.rankInfo()).top, adm), source: String(b.source || "manual").slice(0, 16)};
    if (!(await X.atomic(X.sIns("bin", id, sym, pos, pos.exp), "binary", -amount, "trade", id))) throw busy();
    await X.act("bin", amount, 0);   /* v9.3 Up / Down takes no fee: the recorded fee is what is really charged (0) */
    return {pos};
  };
  X.binSettle = async row => {
    const pos = row.v, t = now(); if (t < pos.exp + 1500) return false;
    let exit = await P.at(pos.sym, pos.exp), result, credit = 0;
    if (exit == null){ if (t - pos.exp < 600e3) return false; result = "refund"; credit = pos.amount; exit = pos.entry; }
    else { const diff = exit - pos.entry;
      if (diff === 0){ result = "draw"; credit = pos.amount; }
      else if ((pos.dir === "up") === (diff > 0)){ result = "win"; credit = r2(pos.amount * (1 + (pos.payout ?? C.PAYOUT))); }
      else result = "loss"; }
    const rec = Object.assign({}, pos, {exit, result, profit: r2(credit - pos.amount), credit, closed: Math.max(pos.exp, Math.min(t, pos.exp + 2000))});
    if (!(await X.atomic(X.sClose(row, rec), "binary", credit, "settle", pos.id))) return false;
    await X.note("binary", result === "win" ? "Trade won 🎉" : result === "loss" ? "Trade lost" : "Trade refunded", `${lbl(pos.sym)} ${pos.dir === "up" ? "Up" : "Down"} ${r2(pos.amount).toFixed(2)} USDT → ${sgn(rec.profit)} USDT`, result === "win" ? "ok" : result === "loss" ? "bad" : "info", "#/trade");
    return rec;
  };
  X.binEarly = async b => {
    const row = await X.row(b.id); if (!row || row.k !== "bin") throw new E("Position not found.");
    const pos = row.v, t = now(), total = pos.exp - pos.open, left = pos.exp - t, f = total > 0 ? clamp(left / total, 0, 1) : 0;
    if (!(f >= 0.5 && left > 0)) throw new E("Early close is only available during the first half of the trade.");
    const p = await P.px(pos.sym); if (!p || p.closed) throw new E("Market data offline. Try again in a moment.");
    const diff = p.price - pos.entry, win = diff === 0 ? null : pos.dir === "up" ? diff > 0 : diff < 0;
    /* v8.5.4 the early-win gain stays 5% below the early-loss cut at the same moment: Up + Down together can never make money */
    let value; const lossF = 0.4 + 0.4 * (1 - f) * 2;
    if (win === true) value = pos.amount * (1 + Math.min(pos.payout * f * 0.8, lossF - 0.05));
    else { const lf = win === false ? lossF : 0.1; value = pos.amount * (1 - lf); }
    value = r2(value); const profit = r2(value - pos.amount);
    const rec = Object.assign({}, pos, {exit: p.price, result: profit > 0 ? "win" : profit < 0 ? "loss" : "draw", profit, credit: value, closed: t, early: true});
    if (!(await X.atomic(X.sClose(row, rec), "binary", value, "settle", pos.id))) throw busy();
    return {rec};
  };
  /* admin: close an Up/Down trade now: mode "refund" (stake back) or "market" (result at the live price) */
  X.binAdmin = async b => {
    const row = await X.row(b.id); if (!row || row.k !== "bin") throw new E("Position not found.");
    const pos = row.v, t = now(); let exit = pos.entry, result = "refund", credit = pos.amount;
    if (b.mode === "market"){ const p = await P.px(pos.sym); if (!p) throw new E("No live price"); exit = p.price; const diff = exit - pos.entry;
      if (diff === 0){ result = "draw"; } else if ((pos.dir === "up") === (diff > 0)){ result = "win"; credit = r2(pos.amount * (1 + pos.payout)); } else { result = "loss"; credit = 0; } }
    const rec = Object.assign({}, pos, {exit, result, profit: r2(credit - pos.amount), credit, closed: t, admin: true});
    if (!(await X.atomic(X.sClose(row, rec), "binary", credit, "admin", pos.id, "Admin close"))) throw busy();
    return {rec};
  };

  /* ---------------- Futures ---------------- */
  const maxLev = (m, L) => { const t = C.LEVERAGE_MAX[m.type] || 125; return L && L.lev && m.type === "crypto" ? Math.min(t, L.lev) : t; };
  /* v9.3 liquidity guard (backend/prices.js liq / mark): only liquid coins, leverage + size caps by tier, a price checked against several sources */
  const NA = {futures: "This coin is not available for Futures right now", spot: "This coin is not available for Spot right now"};
  X.guard = async (m, prod) => { const L = await P.liq(m); if (!L || !L.ok) throw new E(NA[prod]); return L; };
  X.openPx = async (sym, L, prod) => {
    const mk = await P.mark(sym); if (!mk || !(mk.price > 0)) throw new E("Market data offline. Reconnecting…");
    if (mk.n < 2 && L.tier === "rest") throw new E(NA[prod]);   /* one source only: no new positions on smaller coins */
    return mk.price;
  };
  X.closePx = async sym => { const mk = await P.mark(sym).catch(() => null); if (mk && mk.price > 0) return mk.price; const p = await P.px(sym); return p ? p.price : null; };
  /* notional already open on a symbol (positions + open orders) */
  X.symNotional = async (k, sym) => (await X.rows(k, sym)).reduce((a, r) => a + (k === "fut" ? r.v.qty * r.v.entry : k === "ford" ? r.v.margin * r.v.lev : k === "hold" ? r.v.cost : r.v.side === "buy" ? r.v.qty * r.v.price : 0), 0);
  const flog = (o) => X.hist("flog", Object.assign({t: now()}, o), o.sym);
  X.favail = () => X.bal("futures");
  X.addToPos = async (sym, side, margin, lev, entry, fee, mode, tp, sl, cid, pay = 0) => {   /* pay: amount taken from the Futures wallet in the same batch */
    const qty = margin * lev / entry, avail = await X.favail();
    const ex = (await X.rows("fut", sym)).find(r => r.v.side === side);
    if (ex){
      const pos = Object.assign({}, ex.v), nq = pos.qty + qty;
      pos.entry = (pos.entry * pos.qty + entry * qty) / nq; pos.qty = nq; pos.margin += margin; pos.fee += fee; pos.maxQty = Math.max(pos.maxQty || 0, nq);
      pos.realized = (pos.realized || 0) - fee; pos.lev = Math.round(pos.qty * pos.entry / pos.margin);
      pos.rz = pos.rz || {openFee: pos.fee - fee, closeFee: 0, closePnl: 0, funding: 0}; pos.rz.openFee += fee;
      if (tp) pos.tp = tp; if (sl) pos.sl = sl; pos.tt = now();
      pos.liq = liqPrice(side, pos.entry, pos.lev, pos.mode, pos.qty, pos.margin, avail);
      if (!(await X.atomic(X.sCas(ex, pos), "futures", -pay, "futures", pos.id))) throw busy();
      return pos;
    }
    const id = await X.newId(cid), t = now();
    const pos = {id, sym, side, margin, lev, entry, qty, maxQty: qty, tp: tp || null, sl: sl || null, fee, realized: -fee, mode, open: t, fEp: Math.floor(t / FUND_MS), rz: {openFee: fee, closeFee: 0, closePnl: 0, funding: 0}};
    pos.liq = liqPrice(side, entry, lev, mode, qty, margin, avail);
    if (!(await X.atomic(X.sIns("fut", id, sym, pos), "futures", -pay, "futures", id))) throw busy();
    return pos;
  };
  X.futOpen = async b => {
    const sym = String(b.sym || "").toUpperCase(), side = b.side === "short" ? "short" : "long", mode = b.mode === "isolated" ? "isolated" : "cross";
    const margin = r2(+b.margin), lev = Math.round(+b.lev || 0), tif = ["GTC", "IOC", "FOK"].includes(b.tif) ? b.tif : "GTC";
    let type = b.type === "limit" ? "limit" : "market"; const price = type === "limit" ? +b.price : null;
    const tp = +b.tp > 0 ? +b.tp : null, sl = +b.sl > 0 ? +b.sl : null;
    const m = await P.meta(sym); if (!m) throw new E("Unknown pair.");
    const L = await X.guard(m, "futures");
    const p0 = await P.px(sym); if (!p0) throw new E("Market data offline. Reconnecting…");
    if (p0.closed) throw new E("Market closed for " + sym + ".");
    if (!(margin > 0)) throw new E("Please enter the amount.");
    const p = {price: await X.openPx(sym, L, "futures"), closed: false};
    if (margin * lev < 5) throw new E("Order value must be at least 5 USDT.");
    if (margin + margin * lev * C.FEE > (await X.bal("futures")) + 1e-9) throw new E("Insufficient Futures balance");
    if (lev < 1 || lev > maxLev(m, L)) throw new E(`Leverage must be 1x–${maxLev(m, L)}x.`);
    await X.bonusRule("futures", margin + margin * lev * C.FEE, sym, lev);
    if (margin * lev > 5000000) throw new E("Max position size is 5,000,000 USDT.");
    if (margin * lev + await X.symNotional("fut", sym) + await X.symNotional("ford", sym) > L.max + 1e-6) throw new E(`Max position size for this coin is ${L.max.toLocaleString("en-US")} USDT.`);
    if (type === "limit" && !(price > 0)) throw new E("Please enter the price.");
    if (type === "limit" && (price < p.price * 0.5 || price > p.price * 2)) throw new E("Limit price must be within 50% of the market price.");   /* v8.5.4 price band */
    let fee = r6(margin * lev * C.FEE * (type === "limit" ? 0.4 : 1));
    if (type === "limit"){
      if (side === "long" ? price >= p.price : price <= p.price){ type = "market"; fee = r6(margin * lev * C.FEE); }
      else {
        if (tif === "IOC" || tif === "FOK") throw new E(`${tif} order cannot be filled immediately at this price.`);
        const e2 = tpslCheck(side, price, tp, sl, null); if (e2) throw new E(e2);
        const no = await db.prepare("SELECT COUNT(*) AS n FROM tpos WHERE uid = ? AND k = 'ford' AND st = 0").bind(uid).first(); if (no.n >= 50) throw new E("Maximum 50 open orders.");
        const id = await X.newId(b.cid), o = {id, sym, side, margin, lev, price, tp, sl, fee, mode, tif, t: now()};
        if (!(await X.atomic(X.sIns("ford", id, sym, o), "futures", -margin - fee, "order", id))) throw busy();
        await flog({sym, side, type: "Limit", price, qty: margin * lev / price, fee, status: "New"});
        return {order: o};
      }
    }
    const avail = await X.bal("futures");
    const e2 = tpslCheck(side, p.price, tp, sl, liqPrice(side, p.price, lev, mode, margin * lev / p.price, margin, avail)); if (e2) throw new E(e2);
    const pos = await X.addToPos(sym, side, margin, lev, p.price, fee, mode, tp, sl, b.cid, margin + fee);
    await flog({sym, side, type: "Market", price: p.price, qty: margin * lev / p.price, fee, status: "Filled"});
    await X.act("fut", margin, fee);
    return {pos};
  };
  X.futClose = async (row, reason, px, frac = 1) => {
    const pos = Object.assign({}, row.v); frac = clamp(+frac || 1, 0, 1);
    const q = pos.qty * frac, m = pos.margin * frac;
    let pnl = (px - pos.entry) * q * (pos.side === "long" ? 1 : -1);
    const fee = r6(q * px * C.FEE), liq = reason === "liquidated";
    const cross = (pos.mode || "isolated") === "cross";
    if (liq && !cross) pnl = -m;
    let back = Math.max(0, m + pnl - (liq ? 0 : fee));
    /* v8.5.4 cross margin: a loss bigger than the margin is taken from the Futures wallet (up to its balance) */
    if (cross && m + pnl - (liq ? 0 : fee) < 0){ balC = null; back = -Math.min(-(m + pnl - (liq ? 0 : fee)), Math.floor((await X.bal("futures")) * 1e6) / 1e6); }
    pos.realized = (pos.realized || 0) + pnl - (liq ? 0 : fee);
    pos.rz = Object.assign({openFee: pos.fee || 0, closeFee: 0, closePnl: 0, funding: 0}, pos.rz); pos.rz.closePnl += pnl; pos.rz.closeFee += liq ? 0 : fee;
    pos.closedQty = (pos.closedQty || 0) + q; pos.closeNotional = (pos.closeNotional || 0) + q * px;
    let profit = r2(pnl - fee), hist = null;
    if (frac >= 0.9999 || liq){
      hist = {id: pos.id, sym: pos.sym, side: pos.side, lev: pos.lev, mode: pos.mode || "isolated", entry: pos.entry, exit: pos.closeNotional / pos.closedQty, closedVol: pos.closedQty, maxQty: pos.maxQty || pos.closedQty,
        margin: pos.margin, open: pos.open, closed: now(), profit: r2(pos.realized), roi: pos.realized / (pos.margin || 1) * 100, reason, fee: pos.fee, rz: pos.rz};
      if (!(await X.atomic(X.sClose(row, hist), "futures", back, "futures", pos.id))) throw busy();
      profit = r2(pos.realized);
    } else { pos.qty -= q; pos.margin -= m; pos.liq = liqPrice(pos.side, pos.entry, pos.lev, pos.mode, pos.qty, pos.margin, await X.favail()); if (!(await X.atomic(X.sCas(row, pos), "futures", back, "futures", pos.id))) throw busy(); }
    await flog({sym: pos.sym, side: pos.side === "long" ? "short" : "long", type: reason === "manual" ? "Market" : reason.toUpperCase(), price: px, qty: q, fee, pnl, status: "Filled"});
    return {profit, reason, px, hist, frac};
  };
  X.futCloseReq = async b => {
    const row = await X.row(b.id); if (!row || row.k !== "fut") throw new E("Position not found.");
    const px = await X.closePx(row.v.sym); if (!px) throw new E("Market data offline. Try again in a moment.");
    return X.futClose(row, "manual", px, b.frac == null ? 1 : +b.frac);
  };
  X.futCancel = async b => {
    const row = await X.row(b.id); if (!row || row.k !== "ford") throw new E("Order not found.");
    if (!(await X.atomic(X.sDel(row), "futures", row.v.margin + row.v.fee, "order", row.id))) throw busy();
    return {ok: true};
  };
  X.futTpSl = async b => {
    const row = await X.row(b.id); if (!row || row.k !== "fut") throw new E("Position not found.");
    const pos = Object.assign({}, row.v), p = await P.px(pos.sym), tp = +b.tp > 0 ? +b.tp : null, sl = +b.sl > 0 ? +b.sl : null;
    const e = tpslCheck(pos.side, p ? p.price : pos.entry, tp, sl, pos.liq); if (e) throw new E(e);
    pos.tp = tp; pos.sl = sl; pos.tt = now(); if (!(await X.cas(row, pos))) throw busy(); return {ok: true};
  };
  X.futLev = async b => {
    const row = await X.row(b.id); if (!row || row.k !== "fut") throw new E("Position not found.");
    const pos = Object.assign({}, row.v), lev = Math.round(+b.lev || 0), m = await P.meta(pos.sym);
    if (lev < 1 || lev > maxLev(m || {type: "crypto"})) throw new E("Leverage out of range.");
    if (lev > pos.lev){ const L = await X.guard(m, "futures"); if (lev > maxLev(m, L)) throw new E(`Leverage must be 1x–${maxLev(m, L)}x.`); }   /* v9.3 lowering is always allowed */
    const need = pos.qty * pos.entry / lev, diff = need - pos.margin;
    if (diff > (await X.bal("futures")) + 1e-9) throw new E("Insufficient Futures balance");
    /* v8.5.4 more leverage frees margin only while the position stays safe at the live price (no margin out of a losing position) */
    if (diff < 0){ const lp = await P.px(pos.sym); if (!lp) throw new E("Market data offline. Try again in a moment.");
      const nl = liqPrice(pos.side, pos.entry, lev, "isolated", pos.qty, need), pnl = (lp.price - pos.entry) * pos.qty * (pos.side === "long" ? 1 : -1);
      if (pnl < 0 || (pos.side === "long" ? nl >= lp.price * 0.99 : nl <= lp.price * 1.01)) throw new E("Leverage can't be raised while the position is in loss or close to liquidation."); }
    if (lev > 5) await X.bonusRule("futures", need, pos.sym, lev);
    pos.margin = need; pos.lev = lev; pos.tt = now();
    if (!(await X.atomic(X.sCas(row, pos), "futures", -diff, "futures", pos.id))) throw busy();
    pos.liq = liqPrice(pos.side, pos.entry, lev, pos.mode, pos.qty, pos.margin, await X.favail()); await X.cas(row, pos);
    return {ok: true};
  };
  X.futMargin = async b => {
    const row = await X.row(b.id); if (!row || row.k !== "fut") throw new E("Position not found.");
    const pos = Object.assign({}, row.v); if (pos.mode !== "isolated") throw new E("Margin can only be adjusted on isolated positions.");
    const delta = r2(+b.delta); if (!(Math.abs(delta) > 0)) throw new E("Please enter the amount.");
    const p = await P.px(pos.sym), px = p ? p.price : pos.entry, L = pos.side === "long";
    const pnl = (px - pos.entry) * pos.qty * (L ? 1 : -1), init = pos.qty * pos.entry / pos.lev;
    const safe = x => { const l = liqPrice(pos.side, pos.entry, pos.lev, "isolated", pos.qty, pos.margin - x); return L ? l < px * 0.999 : l > px * 1.001; };
    let rem = Math.max(0, pos.margin - init + Math.min(0, pnl));
    if (!safe(rem)){ let lo = 0, hi = rem; for (let i = 0; i < 30; i++){ const mid = (lo + hi) / 2; if (safe(mid)) lo = mid; else hi = mid; } rem = lo; }
    rem = Math.floor(rem * 100 + 1e-9) / 100;
    if (delta > 0){ if (delta > (await X.bal("futures")) + 1e-9) throw new E("Insufficient Futures balance"); }
    else if (-delta > rem + 1e-9) throw new E("Amount exceeds the maximum removable margin.");
    pos.margin = r2(pos.margin + delta); pos.liq = liqPrice(pos.side, pos.entry, pos.lev, "isolated", pos.qty, pos.margin); pos.tt = now();
    if (!(await X.atomic(X.sCas(row, pos), "futures", -delta, "margin", pos.id))) throw busy();
    return {ok: true};
  };
  /* funding every 8 h: longs pay shorts FUND_RATE of the notional */
  X.funding = async (row, px) => {
    const ep = Math.floor(now() / FUND_MS), pos = Object.assign({}, row.v);
    if (pos.fEp == null || pos.fEp >= ep) return;
    const pay = r2(pos.qty * px * FUND_RATE * (pos.side === "long" ? 1 : -1) * (ep - pos.fEp));
    pos.fEp = ep; pos.realized = (pos.realized || 0) - pay; pos.rz = Object.assign({openFee: pos.fee || 0, closeFee: 0, closePnl: 0, funding: 0}, pos.rz); pos.rz.funding -= pay;
    /* funding and the position update together; if the wallet can not cover a payment, the position is still updated (as before) */
    /* v8.5.4 if the wallet can't pay, the funding comes out of the position margin (never skipped) */
    try { await X.atomic(X.sCas(row, pos), "futures", -pay, "funding", pos.id); }
    catch { if (pay > 0){ pos.margin = Math.max(0, pos.margin - pay); pos.liq = liqPrice(pos.side, pos.entry, pos.lev, pos.mode, pos.qty, pos.margin, await X.favail()); } await X.cas(row, pos); }
  };
  /* limit fills, liquidation, TP / SL for one symbol. hi / lo = extremes since the last check (exact = live price only) */
  /* v8.5.4 cron checks 1-minute candles: an order / position / TP-SL made inside that window is checked against the live price only,
     so a high or low from BEFORE it existed can never fill or close it */
  const HL = (rt, last, hi, lo, exact, from) => !exact && from && (!rt || rt >= Math.floor(from / 60000) * 60000) ? [last, last] : [hi, lo];
  X.futCheck = async (sym, last, hi0, lo0, exact, events, from) => {
    for (const o of await X.rows("ford", sym)){
      const v = o.v, [hi, lo] = HL(v.t, last, hi0, lo0, exact, from); if (!(v.side === "long" ? lo <= v.price : hi >= v.price)) continue;
      if (!(await X.del(o))) continue;
      try { await X.addToPos(sym, v.side, v.margin, v.lev, v.price, v.fee, v.mode || "cross", v.tp, v.sl, null); }
      catch { await X.move("futures", v.margin + v.fee, "refund", v.id); continue; }
      await flog({sym, side: v.side, type: "Limit", price: v.price, qty: v.margin * v.lev / v.price, fee: v.fee, status: "Filled"});
      await X.act("fut", v.margin, v.fee);
      events.push({k: "fill", sym, side: v.side, price: v.price});
      await X.note("fill", "Limit order filled", `${lbl(sym)} ${v.side === "long" ? "Open Long" : "Open Short"} @ ${fx(v.price)}`, "ok", "#/futures");
    }
    const avail = await X.favail();
    for (const r of await X.rows("fut", sym)){
      await X.funding(r, last);
      const p = r.v, L = p.side === "long", [hi, lo] = HL(p.tt || p.open, last, hi0, lo0, exact, from);
      const liq = p.mode === "cross" ? liqPrice(p.side, p.entry, p.lev, "cross", p.qty, p.margin, avail) : p.liq;
      let why = null, at = last;
      if (liq > 0 && (L ? lo <= liq : hi >= liq)){ why = "liquidated"; at = liq; }
      else if (p.tp && (L ? hi >= p.tp : lo <= p.tp)){ why = "tp"; at = exact ? last : p.tp; }
      else if (p.sl && (L ? lo <= p.sl : hi >= p.sl)){ why = "sl"; at = exact ? last : p.sl; }
      if (!why){ await X.liqWarn(r, p, L, liq, last); continue; }
      try {
        const res = await X.futClose(r, why, at, 1); events.push({k: "fut", id: p.id, reason: why, profit: res.profit});
        await X.note(why === "liquidated" ? "liq" : "tpsl", why === "liquidated" ? "Position liquidated" : why === "tp" ? "Take profit triggered 🎯" : "Stop loss triggered",
          `${lbl(p.sym)} ${L ? "Long" : "Short"} ${p.lev}x · ${sgn(res.profit)} USDT`, res.profit >= 0 ? "ok" : "bad", "#/futures");
      } catch {}
    }
  };
  /* near-liquidation warning: ratio = how much of the way from the entry price to the liquidation price the market has gone (0 = at entry, 1 = liquidated).
     One warning at 80%, one more at 90%; the flag p.lw (0 / 1 / 2) is reset when it recovers below 70%. The flag is saved with the position (so cron + app requests never repeat it). */
  X.liqWarn = async (row, p, L, liq, last) => {
    if (!(liq > 0) || !(p.entry > 0)) return;
    const d = L ? p.entry - liq : liq - p.entry; if (!(d > 0)) return;
    const ratio = ((L ? p.entry - last : last - p.entry) / d), lw = p.lw || 0;
    let nl = lw;
    if (ratio < .7) nl = 0; else if (ratio >= .9) nl = 2; else if (ratio >= .8 && lw < 1) nl = 1;
    if (nl === lw || (nl < lw && nl !== 0)) return;
    const nv = Object.assign({}, p); if (nl) nv.lw = nl; else delete nv.lw;
    if (!(await X.cas(row, nv).catch(() => false))) return;
    if (nl > lw) await X.note("liq", "Liquidation warning", `${lbl(p.sym)} ${L ? "Long" : "Short"} ${p.lev}x is ${nl === 2 ? "90" : "80"}% of the way to its liquidation price ${fx(liq)}. Add margin or reduce the position.`, "bad", "#/futures");
  };

  /* ---------------- Spot (js/page-spot.js) ---------------- */
  const SFEE = 0.0002, UC = "USDCUSDT", feeR = sym => sym === UC ? 0 : SFEE;
  const keyOf = m => (m.type === "crypto" || m.type === "stock") ? m.sym.replace(/USDT$/, "") : m.sym;
  X.locked = async coin => (await X.rows("sord")).filter(o => o.v.side === "sell" && o.v.coin === coin).reduce((a, o) => a + o.v.qty, 0);
  X.holdRow = async coin => X.row("h:" + coin);
  X.applyFill = async (o, px, fromLimit, coin, fid) => {
    const fr = feeR(o.sym), fee = o.qty * px * fr;
    let row = await X.holdRow(coin);
    /* v8.6.1 race fix: a sell needs the holding to still be there NOW (20 sells at once used to find it gone and get paid without coins) */
    if (o.side === "sell" && !(row && row.v.qty >= o.qty - 1e-9)) throw new E("Insufficient balance");
    const h = Object.assign({qty: 0, cost: 0}, row ? row.v : {});
    if (o.side === "buy"){
      h.sym = o.sym; h.qty += o.qty * (1 - fr); h.cost += o.qty * px; if (o.tp) h.tp = o.tp; if (o.sl) h.sl = o.sl; if (o.tp || o.sl) h.tt = now();
    } else { const ac = h.qty > 0 ? h.cost / h.qty : 0; h.cost = Math.max(0, h.cost - ac * o.qty); h.qty = Math.max(0, h.qty - o.qty); }
    const due = h.tp || h.sl ? 1 : 0;
    /* holding change + Spot wallet in one batch: market buy pays, sell receives, limit buy was paid when the order was placed */
    const amt = o.side === "buy" ? (fromLimit ? 0 : -o.qty * px) : o.qty * px * (1 - fr);
    let ok;
    if (h.qty < 1e-9 && !row){ ok = true; if (amt) await X.move("spot", amt, "spot", o.sym); }
    else ok = await X.atomic(h.qty < 1e-9 ? X.sDel(row) : row ? X.sCas(row, h, due) : X.sIns("hold", "h:" + coin, o.sym, h, due), "spot", amt, "spot", o.sym);
    if (!ok) throw busy();
    const hid = await X.newId(fid);
    await X.ins("sfill", hid, o.sym, {id: hid, sym: o.sym, side: o.side, price: px, qty: o.qty, fee, ts: now(), type: fromLimit ? "limit" : "market"}, 0, 1);
    if (o.side === "buy" && fr > 0) await X.act("spot", o.qty * px, fee);
  };
  X.spotPlace = async b => {
    const sym = String(b.sym || "").toUpperCase(), side = b.side === "sell" ? "sell" : "buy", type = b.type === "limit" ? "limit" : "market", qty = +b.qty;
    const tp = side === "buy" && +b.tp > 0 ? +b.tp : null, sl = side === "buy" && +b.sl > 0 ? +b.sl : null;
    const m = await P.meta(sym); if (!m) throw new E("Price unavailable");
    const L = side === "buy" ? await X.guard(m, "spot") : null;   /* v9.3 buying needs a liquid coin; selling a holding is always allowed */
    const p0 = await P.px(sym); if (!p0) throw new E("Price unavailable");
    if (p0.closed) throw new E("Market closed — reopens with the next session");
    if (!(qty > 0)) throw new E("Please enter the amount");
    const p = {price: L ? await X.openPx(sym, L, "spot") : await X.closePx(sym) || p0.price, closed: false};
    const px = type === "market" ? p.price : +b.price;
    if (!(px > 0)) throw new E("Please enter the price");
    if (qty * px < 1) throw new E("Minimum order value is 1 USDT");
    /* v8.5.4 take-profit above and stop-loss below the buy price (and the market) */
    if (tp && !(tp > px && tp > p.price)) throw new E("Take-profit must be above the buy price");
    if (sl && !(sl < px && sl < p.price)) throw new E("Stop-loss must be below the buy price");
    const coin = keyOf(m);
    if (side === "buy"){ if (qty * px > (await X.bal("spot")) + 1e-9) throw new E("Insufficient Spot balance");
      if (qty * px + await X.symNotional("hold", sym) + await X.symNotional("sord", sym) > L.max + 1e-6) throw new E(`Max position size for this coin is ${L.max.toLocaleString("en-US")} USDT.`); }
    else { const h = await X.holdRow(coin), avail = Math.max(0, (h ? h.v.qty : 0) - await X.locked(coin)); if (qty > avail + 1e-9) throw new E(`Insufficient ${m.type === "crypto" || m.type === "stock" ? coin : sym} balance`); }
    if (type === "market"){ await X.applyFill({sym, side, qty, tp, sl}, px, false, coin, b.fid); return {ok: true, filled: true}; }
    const no = await db.prepare("SELECT COUNT(*) AS n FROM tpos WHERE uid = ? AND k = 'sord' AND st = 0").bind(uid).first(); if (no.n >= 50) throw new E("Maximum 50 open orders.");
    const id = await X.newId(b.cid), o = {id, sym, side, price: px, qty, ts: now(), tp, sl, coin};
    if (!(await X.atomic(X.sIns("sord", id, sym, o), "spot", side === "buy" ? -qty * px : 0, "spot", id))) throw busy();
    const ev = []; await X.spotCheck(sym, p.price, p.price, p.price, true, ev);
    return {ok: true, order: o, filled: ev.some(e => e.id === id)};
  };
  X.spotCancel = async b => {
    const row = await X.row(b.id); if (!row || row.k !== "sord") throw new E("Order not found.");
    if (!(await X.atomic(X.sDel(row), "spot", row.v.side === "buy" ? row.v.qty * row.v.price : 0, "spot", row.id))) throw busy();
    return {ok: true};
  };
  X.spotCheck = async (sym, last, hi0, lo0, exact, events, from) => {
    for (const r of await X.rows("sord", sym)){
      const o = r.v, [hi, lo] = HL(o.ts, last, hi0, lo0, exact, from); if (!(o.side === "buy" ? lo <= o.price : hi >= o.price)) continue;
      if (!(await X.del(r))) continue;
      let fp = o.price;
      if (sym === UC && last > 0){ fp = o.side === "buy" ? Math.min(o.price, last) : Math.max(o.price, last); if (o.side === "buy" && fp < o.price) await X.move("spot", o.qty * (o.price - fp), "spot", o.id); }
      try { await X.applyFill(o, fp, true, o.coin); events.push({k: "sfill", id: o.id, sym, side: o.side, price: fp, qty: o.qty});
        await X.note("fill", "Spot order filled", `${o.side === "buy" ? "Bought" : "Sold"} ${fx(o.qty)} ${lbl(sym)} @ ${fx(fp)}`, "ok", "#/spot"); }
      catch { if (o.side === "buy") await X.move("spot", o.qty * o.price, "refund", o.id); }
    }
    const holds = (await X.rows("hold", sym)).filter(h => h.v.tp || h.v.sl);
    for (const h of holds){
      const v = h.v, [hi, lo] = HL(v.tt, last, hi0, lo0, exact, from), tpHit = v.tp && hi >= v.tp, slHit = v.sl && lo <= v.sl; if (!tpHit && !slHit) continue;
      const coin = h.id.slice(2), q = Math.min(v.qty, Math.max(0, v.qty - await X.locked(coin))); if (!(q > 0)) continue;
      const nv = Object.assign({}, v); delete nv.tp; delete nv.sl; if (!(await X.cas(h, nv, 0))) continue;
      const at = exact ? last : tpHit ? v.tp : Math.min(v.sl, last);   /* v8.5.4 a stop-loss sells at the stop or lower, never above the market */
      try { await X.applyFill({sym, side: "sell", qty: q}, at, false, coin); events.push({k: "stpsl", sym, tp: !!tpHit, price: at});
        await X.note("tpsl", tpHit ? "Take profit triggered 🎯" : "Stop loss triggered", `${lbl(sym)} Spot · Sold ${fx(q)} @ ${fx(at)}`, tpHit ? "ok" : "bad", "#/spot"); } catch {}
    }
  };

  /* ---------------- Options ---------------- */
  X.optBuy = async b => {
    const base = String(b.base || "").toUpperCase().replace(/USDT$/, ""), type = b.type === "put" ? "put" : b.type === "call" ? "call" : null;
    if (!UNDERS.includes(base) || !type) throw new E("Unknown option.");
    const t = now(), exp = +b.exp;
    const ok = OKEYS.some(k => nextExp(k, t) === exp || nextExp(k, t - 20000) === exp);
    if (!ok) throw new E("This expiry is not available any more. Pick another.");
    if (exp - t < 30000) throw new E("This expiry is about to close. Pick another.");
    const p = await P.px(base + "USDT"); if (!p) throw new E("Waiting for the live price");
    const S = p.price, K = +b.strike, qty = +(+b.qty).toPrecision(8);
    if (!(K > 0) || K < S * 0.3 || K > S * 3) throw new E("Strike out of range.");
    if (!(qty >= MINQ[base] - 1e-12)) throw new E("Amount is below the minimum for this option.");
    if (qty * S > 1e6) throw new E("Max option size is 1,000,000 USDT notional.");
    const g = bs(base, type, S, K, exp, t), prem = g.price * qty * OSPREAD, fee = Math.min(qty * S * OFEE, prem * .1), cost = r2(prem + fee);
    if (!(cost >= 0.01)) throw new E("Premium too small: pick a strike closer to the price or a bigger amount.");
    const no = await db.prepare("SELECT COUNT(*) AS n FROM tpos WHERE uid = ? AND k = 'opt' AND st = 0").bind(uid).first(); if (no.n >= 50) throw new E("Maximum 50 open options.");
    if (cost > (await X.bal("options")) + 1e-9) throw new E("Insufficient Futures balance");
    const id = await X.newId(b.cid), pos = {id, base, type, strike: K, exp, qty, cost, entryMark: g.price, entrySpot: S, iv: g.iv, open: t};
    if (!(await X.atomic(X.sIns("opt", id, base + "USDT", pos, exp), "options", -cost, "option", id))) throw busy();
    await X.act("opt", cost, r6(g.price * qty * (OSPREAD - 1) + fee));   /* v9.3 the fee really taken = the 1% spread over the mark (+ the option fee, 0 today) */
    return {pos};
  };
  X.optClose = async b => {
    const row = await X.row(b.id); if (!row || row.k !== "opt") throw new E("Position already closed");
    const pos = row.v, t = now(); if (pos.exp <= t) throw new E("This option has expired and is being settled.");
    if (pos.exp - t < 60000) throw new E("Closing is off in the last minute. The option settles automatically at expiry.");
    const p = await P.px(pos.base + "USDT"); if (!p) throw new E("Waiting for the live price");
    const mark = bs(pos.base, pos.type, p.price, pos.strike, pos.exp, t).price * pos.qty, payout = mark * CLOSE_HAIRCUT, pnl = payout - pos.cost;
    if (!(await X.atomic(X.sClose(row, Object.assign({}, pos, {result: "Closed", payout, pnl, settle: p.price, closed: t})), "options", payout, "option", pos.id))) throw busy();
    return {payout, pnl};
  };
  /* admin: close an option and pay the amount the admin entered */
  /* v9.3 the payout is capped at the option's live value (Black-Scholes mark x qty, at least the intrinsic value; a put never more than strike x qty) */
  X.optAdmin = async b => {
    const row = await X.row(b.id); if (!row || row.k !== "opt") throw new E("Position already closed");
    const want = b.payout == null || b.payout === "" ? 0 : +b.payout;
    if (!Number.isFinite(want) || want < 0) throw new E("Enter a valid payout (0 or more).");
    const pos = row.v, p = await P.px(pos.base + "USDT"); if (!p || !(p.price > 0)) throw new E("No live price. Try again in a moment.");
    const t = now(), S = p.price;
    let cap = Math.max(bs(pos.base, pos.type, S, pos.strike, pos.exp, t).price, intrinsic(pos.type, S, pos.strike)) * pos.qty;
    if (pos.type === "put") cap = Math.min(cap, pos.strike * pos.qty);
    cap = Math.floor(cap * 100) / 100; if (!Number.isFinite(cap) || cap < 0) cap = 0;
    const v = Math.min(r2(want), cap), capped = v < r2(want);
    if (!(await X.atomic(X.sClose(row, Object.assign({}, pos, {result: "Closed", payout: v, pnl: v - pos.cost, settle: S, closed: t, admin: true})), "options", v, "admin", pos.id, "Admin close"))) throw busy();
    return {payout: v, capped, max: cap};
  };
  X.optSettle = async row => {
    const pos = row.v, t = now(); if (t < pos.exp + 1500) return false;
    const S = await P.at(pos.base + "USDT", pos.exp); if (S == null) return false;
    const payout = intrinsic(pos.type, S, pos.strike) * pos.qty, pnl = payout - pos.cost;
    const rec = Object.assign({}, pos, {result: payout > 0 ? "Exercised" : "Expired worthless", payout, pnl, settle: S, closed: t});
    if (!(await X.atomic(X.sClose(row, rec), "options", payout, "option", pos.id))) return false;
    await X.note(null, "Option settled", `${pos.base} ${pos.type} ${fx(pos.strike)} ${rec.result === "Exercised" ? "exercised" : "expired worthless"}. Payout ${r2(payout).toFixed(2)} USDT (${sgn(pnl)}).`, pnl > 0 ? "ok" : "info", "#/options");
    return rec;
  };

  /* ---------------- CFD ---------------- */
  const qC = new Map();
  X.cquote = async sym => {
    if (qC.has(sym)) return qC.get(sym);
    const d = SP[sym]; let best = null;
    for (const s of d.src){ const p = await P.px(s).catch(() => null); if (!p) continue; const c = {mid: p.price, live: !p.closed, closed: p.closed}; if (!best || (c.live && !best.live)) best = c; if (best.live) break; }
    let q = null; if (best){ const bid = rndp(best.mid - d.sp / 2, d.dp); q = {bid, ask: rndp(bid + d.sp, d.dp), mid: best.mid, live: best.live, closed: best.closed}; }
    qC.set(sym, q); return q;
  };
  X.cacct = async rows => {
    let used = 0, fl = 0, ok = true;
    for (const r of rows){ used += r.v.margin; const q = await X.cquote(r.v.sym); if (q && q.live) fl += cpnl(r.v, closePx(r.v, q)); else ok = false; }
    const b = await X.bal("cfd"), eq = b + used + fl;
    return {bal: b, used, fl, eq, free: b + fl, level: used > 0 ? eq / used * 100 : null, ok};
  };
  X.cfdOpen = async b => {
    const sym = String(b.sym || "").toUpperCase(), d = SP[sym]; if (!d) throw new E("Unknown market");
    const side = b.side === "sell" ? "sell" : "buy", q = await X.cquote(sym);
    if (!q) throw new E("No price yet: Waiting for the live price");
    if (!q.live) throw new E(q.closed ? "Market closed: This market is closed right now" : "Price not live: Waiting for the live price");
    const rows = await X.rows("cfd"); if (rows.length >= CFD_MAX) throw new E("Limit reached: Close a position first (max " + CFD_MAX + ")");
    const lots = r2(+b.lots); if (!(lots >= .01 && lots <= 100)) throw new E("Lot size: Use 0.01 to 100 lots");
    const lev = CFD_LEV.includes(+b.lev) ? +b.lev : 1000, tp = +b.tp || 0, sl = +b.sl || 0, slip = slipPts(), pt = Math.pow(10, -d.dp);
    const entry = rndp(side === "buy" ? q.ask + slip * pt : q.bid - slip * pt, d.dp);
    if (tp && (side === "buy" ? tp <= q.ask : tp >= q.bid)) throw new E("Take profit: Must be " + (side === "buy" ? "above" : "below") + " the " + (side === "buy" ? "buy" : "sell") + " price");
    if (sl && (side === "buy" ? sl >= q.bid : sl <= q.ask)) throw new E("Stop loss: Must be " + (side === "buy" ? "below" : "above") + " the " + (side === "buy" ? "sell" : "buy") + " price");
    const margin = r2(notionalOf(d, lots, entry) / lev), a = await X.cacct(rows);
    if (margin > a.bal + 1e-9 || margin > a.free + 1e-9) throw new E("Not enough margin: Add funds to your Futures wallet");
    const id = await X.newId(b.cid), pos = {id, sym, side, lots, lev, units: unitsOf(d, lots), entry, margin, tp, sl, t: now(), slip, req: side === "buy" ? q.ask : q.bid};
    if (!(await X.atomic(X.sIns("cfd", id, sym, pos), "cfd", -margin, "cfd", id))) throw busy();
    /* v9.3 the cost really charged is the spread (open at ask / close at bid): spread x units, in USDT (quote-currency pairs divided by the price) */
    await X.act("cfd", margin, r6(d.kind === "b" ? d.sp * pos.units / entry : d.sp * pos.units));
    return {pos, slip};
  };
  X.cfdClose = async (row, reason, lots, slip, hid) => {
    const p = row.v, d = SP[p.sym], q = await X.cquote(p.sym);
    if (!q || !q.live) throw new E(q && q.closed ? "Market closed: You can close once it reopens" : "Price not live: Try again in a moment");
    lots = r2(lots); const part = lots >= .01 && lots < r2(p.lots) - .001, pt = Math.pow(10, -d.dp);
    const at = rndp(closePx(p, q) + (p.side === "buy" ? -1 : 1) * slip * pt, d.dp);
    const cl = part ? {lots, units: unitsOf(d, lots), margin: r2(p.margin * lots / p.lots)} : {lots: p.lots, units: p.units, margin: p.margin};
    let pnl = cpnl(Object.assign({}, p, {units: cl.units}), at); if (cl.margin + pnl < 0) pnl = -cl.margin; pnl = r2(pnl);
    const h = {id: part ? (hid && ID_RE.test(hid) ? hid : gid()) : p.id, pid: p.id, sym: p.sym, side: p.side, lots: cl.lots, lev: p.lev, entry: p.entry, close: at, margin: cl.margin, pnl, roi: cl.margin > 0 ? pnl / cl.margin * 100 : 0, reason: reason || "manual", t: p.t, tc: now(), tp: p.tp, sl: p.sl, slip, part: part || undefined};
    const back = Math.max(0, r2(cl.margin + pnl));
    if (part){ const np = Object.assign({}, p, {lots: r2(p.lots - lots)}); np.units = unitsOf(d, np.lots); np.margin = r2(p.margin - cl.margin); if (!(await X.atomic(X.sCas(row, np), "cfd", back, "cfd", p.id))) throw busy(); await X.ins("cfd", h.id, p.sym, h, 0, 1); }
    else if (!(await X.atomic(X.sClose(row, h), "cfd", back, "cfd", p.id))) throw busy();
    return {h};
  };
  X.cfdCloseReq = async b => { const row = await X.row(b.id); if (!row || row.k !== "cfd") throw new E("Position not found"); return X.cfdClose(row, "manual", +b.lots || 0, slipPts(), b.hid); };
  X.cfdModify = async b => {
    const row = await X.row(b.id); if (!row || row.k !== "cfd") throw new E("Position not found");
    const p = Object.assign({}, row.v), q = await X.cquote(p.sym); if (!q) throw new E("No price yet");
    const tp = +b.tp || 0, sl = +b.sl || 0, buy = p.side === "buy";
    if (tp && (buy ? tp <= q.bid : tp >= q.ask)) throw new E("Take profit must be " + (buy ? "above" : "below") + " the current price.");
    if (sl && (buy ? sl >= q.bid : sl <= q.ask)) throw new E("Stop loss must be " + (buy ? "below" : "above") + " the current price.");
    p.tp = tp; p.sl = sl; if (!(await X.cas(row, p))) throw busy(); return {ok: true};
  };
  X.cfdCheck = async events => {
    let rows = await X.rows("cfd"); if (!rows.length) return;
    for (const r of rows){
      const p = r.v; if (!p.tp && !p.sl) continue; const q = await X.cquote(p.sym); if (!q || !q.live) continue;
      const at = closePx(p, q), buy = p.side === "buy"; let why = null;
      if (p.tp && (buy ? at >= p.tp : at <= p.tp)) why = "tp"; else if (p.sl && (buy ? at <= p.sl : at >= p.sl)) why = "sl";
      if (why) try { const x = await X.cfdClose(r, why, 0, 0); events.push({k: "cfd", reason: why, h: x.h}); await X.cfdNote(x.h, why); } catch {}
    }
    for (let g = 0; g < 10; g++){
      rows = await X.rows("cfd"); if (!rows.length) break;
      const a = await X.cacct(rows); if (!a.ok || a.level == null || a.level > STOP_OUT) break;
      let worst = null, wp = Infinity; for (const r of rows){ const q = await X.cquote(r.v.sym); const v = cpnl(r.v, closePx(r.v, q)); if (v < wp){ wp = v; worst = r; } }
      if (!worst) break; balC = null;
      try { const x = await X.cfdClose(worst, "stopout", 0, 0); events.push({k: "cfd", reason: "stopout", h: x.h}); await X.cfdNote(x.h, "stopout"); } catch { break; }
    }
    await X.cfdWarn();
  };
  X.cfdNote = async (h, why) => {
    const t = why === "tp" ? "Take profit hit" : why === "sl" ? "Stop loss hit" : "Stop-out";
    await X.note(why === "stopout" ? "liq" : "tpsl", t, `${h.sym} ${h.side === "buy" ? "Buy" : "Sell"} ${r2(h.lots).toFixed(2)} lot closed at ${h.close} · ${sgn(h.pnl)} USDT${why === "stopout" ? ". Equity fell to 20% of used margin." : ""}`, h.pnl >= 0 ? "ok" : "bad", "#/cfd");
  };
  /* CFD margin warning: ratio = stop-out level / current margin level (1 = stop-out). Warns at 80% and 90%, resets below 70%; the state is kept per account. */
  X.cfdWarn = async () => {
    const rows = await X.rows("cfd"), k = "cw:" + uid;
    const cur = await db.prepare("SELECT v FROM tkv WHERE k = ?").bind(k).first(), lw = cur ? +cur.v || 0 : 0;
    let nl = lw;
    if (!rows.length) nl = 0;
    else { const a = await X.cacct(rows); if (!a.ok || a.level == null) return; const ratio = a.level > 0 ? STOP_OUT / a.level : 1;
      if (ratio < .7) nl = 0; else if (ratio >= .9) nl = 2; else if (ratio >= .8 && lw < 1) nl = 1; }
    if (nl === lw || (nl < lw && nl !== 0)) return;
    await db.prepare("INSERT OR REPLACE INTO tkv (k, v, t) VALUES (?, ?, ?)").bind(k, String(nl), now()).run();
    if (nl > lw) await X.note("liq", "Liquidation warning", `Your CFD margin level is close to the ${STOP_OUT}% stop-out (${nl === 2 ? "90" : "80"}% of the way). Add funds to the Futures wallet or close a position.`, "bad", "#/cfd");
  };

  /* ---------------- checks for this user at the live price (every request) ---------------- */
  X.lazy = async () => {
    const t = now(), ev = [];
    const open = (await db.prepare("SELECT id, k, sym, v, due FROM tpos WHERE uid = ? AND st = 0").bind(uid).all()).results;
    let n = 0;
    for (const r of open){
      if (n >= 6) break;
      if ((r.k === "bin" || r.k === "opt") && r.due && r.due + 1500 <= t){
        n++; const row = {id: r.id, raw: r.v, v: JP(r.v)}; if (!row.v) continue;
        try { const rec = r.k === "bin" ? await X.binSettle(row) : await X.optSettle(row); if (rec) ev.push({k: r.k, rec}); } catch {}
      }
    }
    const syms = [...new Set(open.filter(r => r.k === "fut" || r.k === "ford" || r.k === "sord" || (r.k === "hold" && r.due)).map(r => r.sym))].slice(0, 8);
    if (syms.length){
      const px = await P.many(syms);
      for (const s of syms){ const p = px[s]; if (!p) continue;
        try { await X.futCheck(s, p.price, p.price, p.price, true, ev); } catch {}
        try { await X.spotCheck(s, p.price, p.price, p.price, true, ev); } catch {} }
    }
    if (open.some(r => r.k === "cfd")) try { await X.cfdCheck(ev); } catch {}
    return ev;
  };

  /* ---------------- state for the app ---------------- */
  X.out = async since => {
    since = Math.max(0, +since || 0);
    const op = (await db.prepare("SELECT id, k, v FROM tpos WHERE uid = ? AND st = 0").bind(uid).all()).results;
    const cl = (await db.prepare("SELECT k, v, tc FROM tpos WHERE uid = ? AND st = 1 AND k != 'flog' AND tc > ? ORDER BY tc DESC LIMIT 600").bind(uid, since).all()).results;
    const lg = (await db.prepare("SELECT v FROM tpos WHERE uid = ? AND st = 1 AND k = 'flog' ORDER BY tc DESC LIMIT 100").bind(uid).all()).results;
    const w = await ctx.balances(db, uid);
    const st = {bin: {positions: [], history: []}, fut: {positions: [], orders: [], history: [], log: []}, spot: {hold: {}, orders: [], history: []}, opt: {positions: [], history: []}, cfd: {positions: [], history: []}};
    for (const r of op){ const v = JP(r.v); if (!v) continue;
      if (r.k === "bin") st.bin.positions.push(v); else if (r.k === "fut"){ if (v.mode === "cross") v.liq = liqPrice(v.side, v.entry, v.lev, "cross", v.qty, v.margin, w.futures); st.fut.positions.push(v); }
      else if (r.k === "ford") st.fut.orders.push(v); else if (r.k === "hold") st.spot.hold[r.id.slice(2)] = v;
      else if (r.k === "sord"){ const o = Object.assign({}, v); delete o.coin; st.spot.orders.push(o); } else if (r.k === "opt") st.opt.positions.push(v); else if (r.k === "cfd") st.cfd.positions.push(v); }
    for (const r of cl){ const v = JP(r.v); if (!v) continue;
      if (r.k === "bin") st.bin.history.push(v); else if (r.k === "fut") st.fut.history.push(v); 
      else if (r.k === "sfill") st.spot.history.push(v); else if (r.k === "opt") st.opt.history.push(v); else if (r.k === "cfd") st.cfd.history.push(v); }
    st.fut.positions.sort((a, b) => a.open - b.open); st.bin.positions.sort((a, b) => a.open - b.open); for (const r of lg){ const v = JP(r.v); if (v) st.fut.log.unshift(v); }
    return {now: now(), since, state: st, wallets: w};
  };
  return X;
}

/* ================= routes ================= */
export function routes(R, ctx){
  const {E} = ctx;
  const make = async ({db, body, me, env}) => {
    let uid = me.id;
    if (body.uid && body.uid !== me.id){
      if (me.role !== "admin") throw new E("Not allowed", 403);
      if (!(await db.prepare("SELECT 1 FROM users WHERE id = ?").bind(String(body.uid)).first())) throw new E("User not found", 404);
      uid = String(body.uid);
    }
    const adm = await adminCfg(db);
    return engine(env, ctx, uid, prices(env), adm);
  };
  /* v9.3 the admin close routes move money: the owner only (never a team member), and every use goes to the admin audit log */
  const ownerOnly = me => { if (!me || me.role !== "admin" || me.staff || me.owner === false) throw new E("Not allowed", 403); };
  const audit = async (a, path, info) => { try {
    await a.db.prepare("CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY AUTOINCREMENT, uid TEXT NOT NULL, path TEXT NOT NULL, info TEXT DEFAULT '', ip TEXT DEFAULT '', t INTEGER NOT NULL)").run();
    await a.db.prepare("INSERT INTO audit (uid, path, info, ip, t) VALUES (?, ?, ?, ?, ?)").bind(a.me.id, path, JSON.stringify(info).slice(0, 600), a.ip || "", Date.now()).run(); } catch {} };
  /* act: rate-limited money action. Runs the lazy checks first, then fn, then returns the fresh state. */
  const act = (name, fn, limited = true) => {
    R["trade/" + name] = async a => {
      const X = await make(a);
      if (limited && a.me.role !== "admin") await ctx.limit(a.db, "tr:" + X.uid, 90, 60e3);
      const events = await X.lazy();
      const res = (await fn(X, a.body || {}, a)) || {};
      return Object.assign(res, {events}, await X.out(a.body.since));
    };
  };
  act("state", async () => ({}), false);
  act("bin/open", (X, b) => X.binOpen(b));
  act("bin/early", (X, b) => X.binEarly(b));
  act("bin/admin", async (X, b, a) => { ownerOnly(a.me); const r = await X.binAdmin(b); await audit(a, "trade/bin/admin", {uid: X.uid, id: String(b.id || "").slice(0, 40), mode: b.mode === "market" ? "market" : "refund", credit: r.rec && r.rec.credit}); return r; });
  act("fut/open", (X, b) => X.futOpen(b));
  act("fut/close", (X, b) => X.futCloseReq(b));
  act("fut/closeall", async (X, b) => { let tot = 0, n = 0; for (const r of await X.rows("fut")){ if (b.sym && r.v.sym !== b.sym) continue; const px = await X.closePx(r.v.sym); if (!px) continue; try { const x = await X.futClose(r, "manual", px, 1); tot += x.profit; n++; } catch {} } return {profit: r2(tot), n}; });
  act("fut/cancel", (X, b) => X.futCancel(b));
  act("fut/tpsl", (X, b) => X.futTpSl(b));
  act("fut/lev", (X, b) => X.futLev(b));
  act("fut/margin", (X, b) => X.futMargin(b));
  act("spot/place", (X, b) => X.spotPlace(b));
  act("spot/cancel", (X, b) => X.spotCancel(b));
  act("opt/buy", (X, b) => X.optBuy(b));
  act("opt/close", (X, b) => X.optClose(b));
  act("opt/admin", async (X, b, a) => { ownerOnly(a.me); const r = await X.optAdmin(b); await audit(a, "trade/opt/admin", {uid: X.uid, id: String(b.id || "").slice(0, 40), asked: +b.payout || 0, payout: r.payout, capped: r.capped}); return r; });
  act("cfd/open", (X, b) => X.cfdOpen(b));
  act("cfd/close", (X, b) => X.cfdCloseReq(b));
  act("cfd/modify", (X, b) => X.cfdModify(b));
  /* test-only: set / clear a forced price (env.TEST_PRICES === "1" AND admin). Never available in production. */
  R["trade/testprice"] = async ({db, body, me, env}) => {
    if (env.TEST_PRICES !== "1" || me.role !== "admin") throw new E("Not found", 404);
    const sym = String(body.sym || "").toUpperCase(); if (!/^[A-Z0-9]{3,24}$/.test(sym)) throw new E("Bad symbol");
    if (+body.price > 0) await db.prepare("INSERT OR REPLACE INTO tkv (k, v, t) VALUES (?, ?, ?)").bind("tp:" + sym, String(+body.price), Date.now()).run();
    else await db.prepare("DELETE FROM tkv WHERE k = ?").bind("tp:" + sym).run();
    return {ok: true};
  };
}

/* ================= cron (every minute, kept small for the free plan) ================= */
export async function cron(env, ctx, minute){
  const db = env.DB, t = Date.now(), P = prices(env), adm = await adminCfg(db), E = {};
  const X = uid => E[uid] ||= engine(env, ctx, uid, P, adm);
  /* 1) Up/Down + option expiries */
  const due = (await db.prepare("SELECT uid, id, k, v FROM tpos WHERE st = 0 AND k IN ('bin', 'opt') AND due > 0 AND due <= ? ORDER BY due LIMIT 6").bind(t - 1500).all()).results;
  for (const r of due){ const row = {id: r.id, raw: r.v, v: JSON.parse(r.v)}; try { if (r.k === "bin") await X(r.uid).binSettle(row); else await X(r.uid).optSettle(row); } catch {} }
  /* 2) futures + spot triggers from 1-minute candles since the last check (a few symbols per minute, rotating) */
  const syms = (await db.prepare("SELECT DISTINCT sym FROM tpos WHERE st = 0 AND (k IN ('fut', 'ford', 'sord') OR (k = 'hold' AND due = 1)) LIMIT 60").all()).results.map(r => r.sym);
  const pick = []; for (let i = 0; i < Math.min(3, syms.length); i++) pick.push(syms[(minute * 3 + i) % syms.length]);
  for (const sym of [...new Set(pick)]){
    try {
      const ck = await db.prepare("SELECT v FROM tkv WHERE k = ?").bind("ck:" + sym).first();
      const from = Math.max(t - 30 * 60e3, ck ? +ck.v : t - 120e3);
      const p = await P.px(sym); if (!p) continue;
      const rg = await P.range(sym, from, t) || {hi: p.price, lo: p.price};
      const hi = Math.max(rg.hi, p.price), lo = Math.min(rg.lo, p.price);
      const users = (await db.prepare("SELECT DISTINCT uid FROM tpos WHERE st = 0 AND sym = ? AND k IN ('fut', 'ford', 'sord', 'hold') LIMIT 8").bind(sym).all()).results;
      for (const u of users){ const x = X(u.uid); await x.futCheck(sym, p.price, hi, lo, false, [], from); await x.spotCheck(sym, p.price, hi, lo, false, [], from); }
      await db.prepare("INSERT OR REPLACE INTO tkv (k, v, t) VALUES (?, ?, ?)").bind("ck:" + sym, String(t), t).run();
    } catch {}
  }
  /* 3) CFD TP / SL / stop-out (every 2 minutes, a few accounts) */
  if (minute % 2 === 0){
    const us = (await db.prepare("SELECT DISTINCT uid FROM tpos WHERE st = 0 AND k = 'cfd' LIMIT 3").all()).results;
    for (const u of us) try { await X(u.uid).cfdCheck([]); } catch {}
  }
  /* 4) hourly: refresh the crypto rank cache; drop very old history rows */
  if (minute === 23){ try { await P.rankInfo(); } catch {} try { await db.prepare("DELETE FROM tpos WHERE st = 1 AND tc < ?").bind(t - 180 * 864e5).run(); } catch {} }
}
