/* v8.8 Copy trading POSITION ENGINE (Real account). Replaces the old secret random-walk curve for new copies.
   The 5 AI leaders (perp only) open and close real-price positions on the server (cl_pos, every minute, prices from backend/prices.js).
   A copier (cp_pos row, v.pe = 1) mirrors every NEW leader trade with a fixed ratio of its own equity. Results come from live prices only.
   Old curve copies (no pe flag) keep working: state / stop / edit are handed to the old handlers of backend/eng_more.js until they are stopped. */
import {prices} from "./prices.js";
import {gcfg, gcfgClear} from "./eng_more.js";

const FEE = .0001, MIN = 6e4, DAY = 864e5, WEEK = 7 * DAY, WEEK0 = Date.UTC(2026, 0, 5);   /* Monday 00:00 UTC */
const MAX_OPEN_L = 4, MAX_OPEN_C = 10, MAX_COPIES = 5, MIN_AMT = 10, MAX_AMT = 100000;
const r2 = v => Math.round((+v || 0) * 100) / 100, r6 = v => Math.round((+v || 0) * 1e6) / 1e6;
const P = (s, d) => { try { const v = JSON.parse(s); return v == null ? d : v; } catch { return d; } };
const now = () => Date.now();
const uid6 = () => now().toString(36) + Array.from(crypto.getRandomValues(new Uint8Array(4)), x => x.toString(16).padStart(2, "0")).join("");
const fnv = s => { let h = 2166136261; for (const c of String(s)){ h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
const fm = h => { h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16; return h >>> 0; };
/* v9.3 server secret mixed into every hash seed (daily ROI mode and leader randomness), so users cannot predict them. Set by setSec(env) before any use. */
let SEC = "";
const hm = s => fm(fnv(SEC + "|" + s)) / 4294967296;
async function setSec(env){
  if (env.SEED_KEY){ SEC = "k" + env.SEED_KEY; return; }
  try {
    let r = await env.DB.prepare("SELECT v FROM gcfg WHERE k = 'nt_secrets'").first(), o = {};
    if (r && r.v) try { o = JSON.parse(r.v) || {}; } catch {}
    if (!o.copy){
      o.copy = Array.from(crypto.getRandomValues(new Uint8Array(24)), x => x.toString(16).padStart(2, "0")).join("");
      await env.DB.prepare("INSERT OR IGNORE INTO gcfg (k, v, t) VALUES ('nt_secrets', ?, ?)").bind(JSON.stringify(o), now()).run();
      r = await env.DB.prepare("SELECT v FROM gcfg WHERE k = 'nt_secrets'").first(); try { o = JSON.parse(r.v) || o; } catch {}
    }
    SEC = "r" + o.copy;
  } catch (e) { if (!SEC) SEC = "r" + (env.SEED_KEY || "x"); }
}
const weekStart = t => WEEK0 + Math.floor((t - WEEK0) / WEEK) * WEEK;

/* same profiles as js/page-x2.js MPROF (perp traders) */
export const LEADERS = {
  p_gpt: {name: "ChatGPT", risk: "balanced", sty: "swing", sym: "BTCUSDT", wr: 63, lev: [5, 10, 20]},
  p_grok: {name: "Grok", risk: "aggressive", sty: "scalper", sym: "SOLUSDT", wr: 56, lev: [10, 20, 30]},
  p_gemini: {name: "Gemini", risk: "balanced", sty: "trend", sym: "ETHUSDT", wr: 61, lev: [5, 10, 20]},
  p_claude: {name: "Claude", risk: "conservative", sty: "swing", sym: "BTCUSDT", wr: 69, lev: [3, 5, 10]},
  p_deepseek: {name: "DeepSeek", risk: "aggressive", sty: "scalper", sym: "XRPUSDT", wr: 58, lev: [10, 20, 30]}
};
const iniOf = n => String(n).replace(/[^A-Za-z]/g, "").slice(0, 2).toUpperCase() || "AI";
const MAJ = ["BTCUSDT", "ETHUSDT", "SOLUSDT", "BNBUSDT", "XRPUSDT"];
/* open chance per minute (average gap: scalper 25 min, trend 90 min, swing 150 min), stop distance, hold time in minutes */
const STY = {scalper: {p: 1 / 25, sl: .006, hold: [10, 60]}, trend: {p: 1 / 90, sl: .02, hold: [240, 1440]}, swing: {p: 1 / 150, sl: .015, hold: [120, 720]}};

let TB = false, X = null;
async function tables(db){
  if (TB) return;
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS cp_pos (id TEXT PRIMARY KEY, uid TEXT NOT NULL, st INTEGER NOT NULL DEFAULT 0, v TEXT NOT NULL, t INTEGER NOT NULL)"),
    db.prepare("CREATE INDEX IF NOT EXISTS cp_pos_uid ON cp_pos(uid, st, t)"),
    db.prepare("CREATE TABLE IF NOT EXISTS cl_pos (id TEXT PRIMARY KEY, lid TEXT NOT NULL, sym TEXT NOT NULL, long INTEGER NOT NULL, lev INTEGER NOT NULL, entry REAL NOT NULL, frac REAL NOT NULL, tp REAL NOT NULL, sl REAL NOT NULL, t INTEGER NOT NULL, maxT INTEGER NOT NULL, st INTEGER NOT NULL DEFAULT 0, exit REAL, ct INTEGER, ret REAL, why TEXT)"),
    db.prepare("CREATE INDEX IF NOT EXISTS cl_pos_lid ON cl_pos(lid, st, t)"),
    db.prepare("CREATE TABLE IF NOT EXISTS ai_stats (lid TEXT PRIMARY KEY, pnl REAL NOT NULL DEFAULT 0, peak REAL NOT NULL DEFAULT 0, dd REAL NOT NULL DEFAULT 0, n INTEGER NOT NULL DEFAULT 0, wins INTEGER NOT NULL DEFAULT 0, copiers REAL NOT NULL DEFAULT 0, aum REAL NOT NULL DEFAULT 0, cpnl REAL NOT NULL DEFAULT 0)")]);
  try { await db.prepare("ALTER TABLE cl_pos ADD COLUMN fx REAL").run(); } catch {}   /* v8.9 planned exit price of a fixed daily ROI trade (null = live prices) */
  TB = true;
}
const peLike = '%"pe":1%', lidLike = lid => `%"lid":"${lid}"%`;

/* profit share percent (Admin setting nt_admin.copy.share, default 10, 0-50) */
async function shareOf(db){
  const c = await gcfg(db, "nt_admin"); let s = c && c.copy && c.copy.share; s = s == null || s === "" ? 10 : +s;
  return isFinite(s) ? Math.max(0, Math.min(50, s)) : 10;
}

/* ================= v8.9 admin-set AI trader stats =================
   Admin saves starting values per AI trader (gcfg nt_aistats: {lid: {t0, days, roi, wr, mdd, copiers, aum, cpnl}}; an empty field = automatic).
   From that moment the server records real activity into ai_stats (leader trade results -> PnL %, win rate, drawdown; copy start / stop / change ->
   copiers and AUM; copier realized profit -> copiers' profit) and shows start value + recorded. Duration keeps counting from the save time. */
const STAT_F = {days: [0, 36500], roi: [-99, 100000], wr: [0, 100], mdd: [0, 100], copiers: [0, 1e7], aum: [0, 1e12], cpnl: [-1e12, 1e12]};
const BASE_TRADES = 100;   /* the starting win rate counts like this many past trades */
async function rec(db, lid, d){
  try {
    const c = await gcfg(db, "nt_aistats"); if (!c || !c[lid] || !c[lid].t0) return;
    const pnl = +d.pnl || 0, n = d.n | 0, w = d.wins | 0, cp = +d.copiers || 0, au = +d.aum || 0, cn = +d.cpnl || 0;
    await db.prepare("INSERT OR IGNORE INTO ai_stats (lid) VALUES (?)").bind(lid).run();
    await db.prepare("UPDATE ai_stats SET peak = MAX(peak, pnl + ?1), dd = MAX(dd, MAX(peak, pnl + ?1) - (pnl + ?1)), pnl = pnl + ?1, n = n + ?2, wins = wins + ?3, copiers = copiers + ?4, aum = aum + ?5, cpnl = cpnl + ?6 WHERE lid = ?7")
      .bind(pnl, n, w, cp, au, cn, lid).run();
  } catch (e) { console.log("ai stats rec", e && e.message); }
}
async function liveStats(db){
  await tables(db); const c = await gcfg(db, "nt_aistats"), out = {}, t = now();
  const acc = new Map((await db.prepare("SELECT * FROM ai_stats").all()).results.map(r => [r.lid, r]));
  for (const [lid, b] of Object.entries(c || {})){
    if (!LEADERS[lid] || !b || !b.t0) continue; const a = acc.get(lid) || {pnl: 0, dd: 0, n: 0, wins: 0, copiers: 0, aum: 0, cpnl: 0}, o = {since: b.t0};
    if (b.days != null) o.days = +(b.days + (t - b.t0) / DAY).toFixed(4);
    if (b.roi != null) o.roi = +(b.roi + a.pnl).toFixed(4);
    if (b.wr != null) o.wr = +((b.wr * BASE_TRADES + a.wins * 100) / (BASE_TRADES + a.n)).toFixed(3);
    if (b.mdd != null) o.mdd = +Math.min(100, Math.max(b.mdd, a.dd)).toFixed(3);
    if (b.copiers != null) o.copiers = Math.max(0, Math.round(b.copiers + a.copiers));
    if (b.aum != null) o.aum = r2(Math.max(0, b.aum + a.aum));
    if (b.cpnl != null) o.cpnl = r2(b.cpnl + a.cpnl);
    o.rec = {trades: a.n, pnl: +(+a.pnl).toFixed(4)};
    out[lid] = o;
  }
  return out;
}

/* ================= v8.9 admin-set daily ROI per AI trader =================
   gcfg nt_airoi: {lid: {p, l, lc}} = profit-day ROI %, loss-day ROI %, share of loss days in %. Missing = live prices (the default engine).
   Each UTC day is a profit or a loss day (seeded per trader + day). New trades get a planned exit price (cl_pos.fx) so the day ends near the target:
   remaining target / trades still expected today, with some small opposite trades for a natural win rate. Open positions show a smooth simulated
   mark between entry and the planned exit (fxMark); the trade closes at its planned exit at maxT and that price goes into everyone's history. */
export const ROI_F = {p: [0, 100], l: [0, 100], lc: [0, 100]};
const dayOf = t => Math.floor(t / DAY);
export const fxDay = (lid, t, c) => hm(`${lid}:d${dayOf(t)}:loss`) < (+c.lc || 0) / 100 ? -(+c.l || 0) : (+c.p || 0);
/* smooth mark of a planned trade: moves from entry to the planned exit with a small deterministic wobble (same formula in js/x3.js AIFX) */
export function fxMark(o, t){
  if (!(o.fx > 0) || !(o.entry > 0)) return null;
  const t0 = o.t != null ? +o.t : t, t1 = Math.max(t0 + MIN, +o.maxT || t0 + MIN), g = Math.max(0, Math.min(1, (t - t0) / (t1 - t0)));
  const seed = (fnv(SEC + "|" + String(o.pid || o.id || o.entry)) % 6283) / 1000, amp = Math.abs(o.fx - o.entry) * .6 + o.entry * .0004 / Math.max(1, (+o.lev || 1) / 5);
  const w = Math.sin(t / 47e3 + seed) * .6 + Math.sin(t / 131e3 + seed * 2) * .4;
  return r6(o.entry + (o.fx - o.entry) * g + amp * w * Math.sin(Math.PI * g));
}
async function roiCfg(db){ const c = await gcfg(db, "nt_airoi"); return c && typeof c === "object" ? c : {}; }
/* planned exit for a new leader trade (portfolio % of the day still to reach, spread over the trades still expected today) */
async function planFx(db, lid, c, o, sty, rnd){
  const t = o.t, d0 = dayOf(t) * DAY, target = fxDay(lid, t, c);
  const done = await db.prepare("SELECT COALESCE(SUM(ret * frac * 100), 0) AS s FROM cl_pos WHERE lid = ? AND st = 1 AND ct >= ?").bind(lid, d0).first();
  const opn = (await db.prepare("SELECT entry, fx, lev, frac, long FROM cl_pos WHERE lid = ? AND st = 0 AND fx IS NOT NULL").bind(lid).all()).results;
  const planned = opn.reduce((a, p) => a + (p.lev * ((p.fx / p.entry - 1) * (p.long ? 1 : -1)) - p.lev * FEE) * p.frac * 100, 0);
  /* trades still expected after this one; in the last gap of the day this trade takes all that is left */
  const left = target - ((done && +done.s) || 0) - planned, minsLeft = Math.max(0, (d0 + DAY - t) / MIN - 1 / sty.p), more = 1 + minsLeft * sty.p;
  let pct = left / more * (.75 + .5 * rnd("fa"));
  const L = LEADERS[lid], flip = (1 - (L ? L.wr : 60) / 100) * .6;
  if (rnd("fb") < flip && more > 2) pct = -Math.sign(left || 1) * Math.abs(left / more) * (.3 + .5 * rnd("fc"));   /* a small trade the other way */
  const ret = Math.max(-.9, Math.min(3, pct / (o.frac * 100))), dir = o.long ? 1 : -1;
  return r6(o.entry * (1 + dir * (ret + o.lev * FEE) / o.lev));
}

/* ---------------- position math ---------------- */
const dirOf = o => o.long ? 1 : -1;
const unreal = (o, mark) => Math.max(-o.m, o.m * o.lev * ((mark / o.entry - 1) * dirOf(o)));
const closeFee = o => o.m * o.lev * FEE;
/* close one open position of a copy at `exit`; moves margin + pnl into cash */
function closePos(v, i, exit, why, ct){
  const o = v.open[i], pnl = r6(Math.max(-o.m, o.m * o.lev * ((exit / o.entry - 1) * dirOf(o))) - closeFee(o));
  v.open.splice(i, 1); v.cash = r6(v.cash + Math.max(0, o.m + pnl)); v.realized = r6(v.realized + pnl);
  v.closed.unshift({sym: o.sym, long: o.long, lev: o.lev, entry: r6(o.entry), exit: r6(exit), m: r6(o.m), pnl, t: o.t, ct, why}); if (v.closed.length > 40) v.closed.length = 40;
  return pnl;
}
/* equity view with live marks. strict: throw when a price is missing (money actions); else the entry price is used (display) */
async function view(v, pxc, strict, E){
  let un = 0, mm = 0; const open = [];
  for (const o of v.open){
    let mark = o.fx ? fxMark(o, now()) : null;
    if (mark == null){ const q = await pxc.px(o.sym); mark = q && q.price > 0 ? q.price : null; }
    if (mark == null){ if (strict) throw new E("Prices are temporarily unavailable. Please try again.", 503); mark = o.entry; }
    const pnl = unreal(o, mark); un += pnl; mm += o.m; open.push(Object.assign({}, o, {mark, pnl}));
  }
  return {eq: v.cash + mm + un, un, open};
}
const feeInfo = (v, eq, share) => ({paid: r2(v.fees), due: r2(Math.max(0, eq - v.inv - v.hwm) * share / 100), next: v.fw + WEEK, list: v.fl.slice(0, 20)});
function peOut(v, w, share, sig){
  const eq = w.eq;
  return {id: v.id, lid: v.lid, name: v.name, ini: v.ini, mk: "futures", pe: 1, srv: true, since: v.since, amt: r2(v.amt), inv: r2(v.inv), cash: r2(v.cash), equity: r2(eq),
    pct: +((eq / v.inv - 1) * 100).toFixed(4), pnl: r2(eq - v.inv), unrealized: r2(w.un), realized: r2(v.realized), fees: r2(v.fees), hwm: r2(v.hwm), sl: v.sl || 0, tp: v.tp || 0,
    open: w.open.map(o => ({pid: o.pid, m: r2(o.m), sym: o.sym, long: o.long, lev: o.lev, entry: r6(o.entry), t: o.t, utp: o.utp || 0, usl: o.usl || 0, mark: r6(o.mark), pnl: r2(o.pnl), pct: +(o.pnl / o.m * 100).toFixed(2)})),
    closed: v.closed, feeInfo: feeInfo(v, eq, share), sig};
}

/* compare-and-swap update of one active copy row, up to 3 tries. fn(v, row) -> {v: newV, out} or null (nothing to change) */
async function mutate(db, id, uid, fn, row){
  for (let i = 0; i < 3; i++){
    if (!row) row = uid ? await db.prepare("SELECT id, uid, v FROM cp_pos WHERE id = ? AND uid = ? AND st = 0").bind(id, uid).first() : await db.prepare("SELECT id, uid, v FROM cp_pos WHERE id = ? AND st = 0").bind(id).first();
    if (!row) return null;
    const r = await fn(P(row.v, {}), row); if (!r) return {skip: true};
    const nv = JSON.stringify(r.v), up = await db.prepare("UPDATE cp_pos SET v = ? WHERE id = ? AND st = 0 AND v = ?").bind(nv, row.id, row.v).run();
    if (up.meta.changes){ const dr = (+r.v.realized || 0) - (+P(row.v, {}).realized || 0); if (r.v.lid && Math.abs(dr) > 1e-9) await rec(db, r.v.lid, {cpnl: dr}); return {v: r.v, out: r.out, raw: nv}; }
    row = null;
  }
  return null;
}

/* ================= leaders (server-side AI traders) ================= */
async function closeLeader(db, p, exit, why, t){
  const d = p.long ? 1 : -1, ret = r6(p.lev * ((exit / p.entry - 1) * d) - p.lev * FEE);
  const u = await db.prepare("UPDATE cl_pos SET st = 1, exit = ?, ct = ?, ret = ?, why = ? WHERE id = ? AND st = 0").bind(exit, t, ret, why, p.id).run();
  if (u.meta.changes) await rec(db, p.lid, {pnl: ret * p.frac * 100, n: 1, wins: ret > 0 ? 1 : 0});   /* portfolio return of the trade = return on margin x share of equity used */
}
async function mirror(env, pxc, pos){
  const db = env.DB, E = X.E;
  const rows = (await db.prepare("SELECT id, uid, v FROM cp_pos WHERE st = 0 AND v LIKE ? AND v LIKE ?").bind(peLike, lidLike(pos.lid)).all()).results;
  for (const row of rows){
    try {
      await mutate(db, row.id, null, async v => {
        if (v.lid !== pos.lid || v.open.length >= MAX_OPEN_C || v.open.some(o => o.pid === pos.id)) return null;
        const w = await view(v, pxc, false, E), m = r6(Math.min(pos.frac * w.eq, v.cash));
        if (!(m >= 1)) return null;
        v.cash = r6(v.cash - m); v.open.push(Object.assign({pid: pos.id, m, sym: pos.sym, long: !!pos.long, lev: pos.lev, entry: pos.entry, t: pos.t}, pos.fx ? {fx: pos.fx, maxT: pos.maxT} : {}));
        return {v};
      }, row);
    } catch (e) { console.log("copy mirror", e && e.message); }
  }
}
/* open a leader position (used by the cron and by tests) */
async function openLeader(env, pxc, o){
  const db = env.DB;
  const r = await db.prepare("INSERT OR IGNORE INTO cl_pos (id, lid, sym, long, lev, entry, frac, tp, sl, t, maxT, st, fx) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)")
    .bind(o.id, o.lid, o.sym, o.long ? 1 : 0, o.lev, o.entry, o.frac, o.tp, o.sl, o.t, o.maxT, o.fx || null).run();
  if (!r.meta.changes) return null;
  await mirror(env, pxc, o); return o;
}
export async function leaderTick(env, tNow = now(), opts = {}){
  const db = env.DB; await tables(db); await setSec(env); const pxc = prices(env), mn = Math.floor(tNow / MIN);
  const open = (await db.prepare("SELECT * FROM cl_pos WHERE st = 0").all()).results, still = {};
  for (const p of open){
    if (p.fx > 0){   /* fixed daily ROI trade: closes at its planned exit when its time is up */
      if (tNow >= p.maxT){ const ret = p.lev * ((p.fx / p.entry - 1) * (p.long ? 1 : -1)) - p.lev * FEE; await closeLeader(db, p, p.fx, ret >= 0 ? "Take profit" : "Stop loss", tNow); }
      else still[p.lid] = (still[p.lid] || 0) + 1;
      continue;
    }
    const q = await pxc.px(p.sym), live = q && q.price > 0 && !q.closed ? q.price : null, d = p.long ? 1 : -1; let exit = null, why = "";
    if (live != null){ if ((live - p.tp) * d >= 0){ exit = p.tp; why = "Take profit"; } else if ((live - p.sl) * d <= 0){ exit = p.sl; why = "Stop loss"; } }
    if (exit == null && tNow >= p.maxT && live != null){ exit = live; why = "Time exit"; }
    if (exit != null) await closeLeader(db, p, exit, why, tNow); else still[p.lid] = (still[p.lid] || 0) + 1;
  }
  if (opts.noOpen) return;
  const rc = await roiCfg(db);
  for (const [lid, L] of Object.entries(LEADERS)){
    const S = STY[L.sty], r = k => hm(`${lid}:${mn}:${k}`);
    if ((still[lid] || 0) >= MAX_OPEN_L || !(r("o") < S.p)) continue;
    const others = MAJ.filter(s => s !== L.sym), sym = r("sym") < .6 ? L.sym : others[Math.floor(r("s2") * others.length)];
    const q = await pxc.px(sym); if (!q || !(q.price > 0) || q.closed) continue;
    const lev = L.lev[Math.floor(r("lev") * L.lev.length)], long = r("dir") > .42, d = long ? 1 : -1, wr = L.wr / 100;
    const slP = S.sl * (.7 + .6 * r("sl")), tpP = Math.max(slP * .3, slP * (1 - wr) / wr * 1.15), entry = q.price;
    const o = {id: `${lid}:${mn}`, lid, sym, long, lev, entry, frac: Math.min(.25, .02 / (lev * slP)), tp: r6(entry * (1 + d * tpP)), sl: r6(entry * (1 - d * slP)),
      t: tNow, maxT: tNow + Math.round((S.hold[0] + (S.hold[1] - S.hold[0]) * r("hold")) * MIN)};
    if (rc[lid]) try { o.fx = await planFx(db, lid, rc[lid], o, S, r); } catch (e) { console.log("planFx", e && e.message); }
    await openLeader(env, pxc, o);
  }
}

/* ================= copy side: settle closed leader trades, user TP/SL, weekly profit share, copy-level SL/TP ================= */
async function stopPe(env, pxc, uid, id, reason, strict = true){
  const db = env.DB, E = X.E;
  for (let i = 0; i < 3; i++){
    const row = await db.prepare("SELECT v FROM cp_pos WHERE id = ? AND uid = ? AND st = 0").bind(id, uid).first(); if (!row) return null;
    const v = P(row.v, {}), t = now(), share = await shareOf(db);
    const re0 = +v.realized || 0;
    for (let j = v.open.length - 1; j >= 0; j--){
      let px = v.open[j].fx ? fxMark(v.open[j], t) : null;
      if (px == null){ const q = await pxc.px(v.open[j].sym); px = q && q.price > 0 ? q.price : null; }
      if (px == null){ if (strict) throw new E("Prices are temporarily unavailable. Please try again.", 503); return null; }
      closePos(v, j, px, "Copy stopped", t);
    }
    const eq = v.cash, pct = (eq / v.inv - 1) * 100; let why = "Manual";
    if (reason === "Stop-loss" && v.sl && pct <= -v.sl) why = "Stop-loss"; else if (reason === "Take-profit" && v.tp && pct >= v.tp) why = "Take-profit";
    const fee = r6(Math.max(0, eq - v.inv - v.hwm) * share / 100), val = r6(Math.max(0, eq - fee));
    if (fee > 0) v.fl.unshift({t, profit: r2(Math.max(0, eq - v.inv - v.hwm)), fee: r2(fee)}); v.fl.length = Math.min(v.fl.length, 20);
    const h = Object.assign({}, v, {open: [], cash: 0, fees: r6(v.fees + fee), end: t, pct: +((val / v.inv - 1) * 100).toFixed(4), pnl: r6(val - v.inv), fee, val, equity: val, reason: why});
    const ok = await X.atomicMove(db, db.prepare("UPDATE cp_pos SET st = 1, v = ?, t = ? WHERE id = ? AND uid = ? AND st = 0 AND v = ?").bind(JSON.stringify(h), t, id, uid, row.v),
      [{uid, w: "futures", amt: val, kind: "copy", ref: id, note: `Copy closed · ${String(v.name).slice(0, 30)}`}]);
    if (!ok) continue;
    await rec(db, v.lid, {copiers: -1, aum: -v.inv, cpnl: (+v.realized || 0) - re0});
    if (fee > 0 && X.recordActivity) try { await X.recordActivity(db, uid, "copy", 0, fee, 0, 0); } catch {}
    try { await X.notify(db, uid, "Copy trading closed", `${v.name}: ${h.pnl >= 0 ? "+" : ""}${r2(h.pnl)} USDT${why !== "Manual" ? " (" + why + ")" : ""}`, h.pnl >= 0 ? "ok" : "bad", "#/copy/my"); } catch {}
    return h;
  }
  return null;
}
export async function copyTick(env, tNow = now()){
  const db = env.DB, E = X.E; await tables(db); await setSec(env); const pxc = prices(env), share = await shareOf(db);
  const rows = (await db.prepare("SELECT id, uid, v FROM cp_pos WHERE st = 0 AND v LIKE ? LIMIT 500").bind(peLike).all()).results; if (!rows.length) return;
  const lmap = new Map((await db.prepare("SELECT id, st, exit, why FROM cl_pos WHERE st = 0 OR ct > ?").bind(tNow - 3 * DAY).all()).results.map(x => [x.id, x]));
  for (const row of rows){
    try {
      const m = await mutate(db, row.id, null, async v => {
        let ch = false, fee = 0;
        for (let i = v.open.length - 1; i >= 0; i--){
          const o = v.open[i]; let L = lmap.get(o.pid); if (!L) L = await db.prepare("SELECT id, st, exit, why FROM cl_pos WHERE id = ?").bind(o.pid).first();
          if (!L){ closePos(v, i, o.entry, "Leader record missing", tNow); ch = true; continue; }
          if (L.st === 1){ closePos(v, i, L.exit, L.why || "Leader closed", tNow); ch = true; continue; }
          if (o.utp || o.usl){
            let px = o.fx ? fxMark(o, tNow) : null; if (px == null){ const q = await pxc.px(o.sym); px = q && q.price > 0 ? q.price : null; } const d = dirOf(o); if (px == null) continue;
            if (o.utp && (px - o.utp) * d >= 0){ closePos(v, i, o.utp, "Take profit", tNow); ch = true; }
            else if (o.usl && (px - o.usl) * d <= 0){ closePos(v, i, o.usl, "Stop loss", tNow); ch = true; }
          }
        }
        const ws = weekStart(tNow);
        if (ws > v.fw){
          const w = await view(v, pxc, false, E), Pf = w.eq - v.inv, gain = Pf - v.hwm; v.fw = ws; ch = true;
          if (gain > .005 && share > 0){
            const take = r6(Math.min(v.cash, gain * share / 100)); v.cash = r6(v.cash - take); v.fees = r6(v.fees + take); v.hwm = r6(Pf - take); fee = take;
            v.fl.unshift({t: ws, profit: r2(gain), fee: r2(take)}); v.fl.length = Math.min(v.fl.length, 20);
          }
        }
        return ch ? {v, out: {fee}} : null;
      }, row);
      let v = m && m.v || P(row.v, {});
      if (m && m.out && m.out.fee > 0){
        if (X.recordActivity) try { await X.recordActivity(db, row.uid, "copy", 0, m.out.fee, 0, 0); } catch {}
        try { await X.notify(db, row.uid, "Weekly profit share", `${v.name}: ${r2(m.out.fee)} USDT (${share}% of new profit) was deducted`, "info", "#/copy/my"); } catch {}
      }
      if (v.sl || v.tp){
        const w = await view(v, pxc, false, E), pct = (w.eq / v.inv - 1) * 100;
        if (v.sl && pct <= -v.sl) await stopPe(env, pxc, row.uid, row.id, "Stop-loss", false);
        else if (v.tp && pct >= v.tp) await stopPe(env, pxc, row.uid, row.id, "Take-profit", false);
      }
    } catch (e) { console.log("copyTick", e && e.message); }
  }
}
export async function cron(env, ctx, minute){
  X = X || ctx;
  try { await leaderTick(env); } catch (e) { console.log("leaderTick", e && e.message); }
  try { await copyTick(env); } catch (e) { console.log("copyTick", e && e.message); }
  if (minute === 41) try { await env.DB.prepare("DELETE FROM cl_pos WHERE st = 1 AND ct < ?").bind(now() - 14 * DAY).run(); } catch {}
}
export const COPY_TEST = {
  leaderTick, copyTick, tables, liveStats,
  /* force a leader trade: open(env, lid, sym, long, lev, entry, frac, tp, sl, t?, maxT?) -> mirrors it to the copiers like the cron does */
  async open(env, lid, sym, long, lev, entry, frac, tp, sl, t = now(), maxT = t + 6 * 36e5){
    await tables(env.DB); const id = lid + ":T" + uid6();
    await openLeader(env, prices(env), {id, lid, sym, long, lev, entry, frac, tp, sl, t, maxT}); return id;
  }
};

/* ================= routes ================= */
export function routes(R, ctx){
  X = ctx;
  const {E, limit, balances, atomicMove} = ctx;
  const real = me => { if (me.blocked) throw new E("Account suspended", 403); const ex = P(me.extra, {}); if (ex.frozen) throw new E("Your account is frozen. Please contact support.", 403); };
  const old = {stop: R["copy/stop"], edit: R["copy/edit"]};
  const cpOut = c => ctx.__oldCopy.cpOut(c);

  async function stateOf(db, env, uid){
    await tables(db); const pxc = prices(env), share = await shareOf(db);
    const act = (await db.prepare("SELECT v FROM cp_pos WHERE uid = ? AND st = 0 ORDER BY t DESC").bind(uid).all()).results;
    const his = (await db.prepare("SELECT v FROM cp_pos WHERE uid = ? AND st = 1 ORDER BY t DESC LIMIT 60").bind(uid).all()).results.map(r => P(r.v, null)).filter(Boolean);
    const active = [];
    for (const r of act){ const c = P(r.v, null); if (!c) continue; active.push(c.pe ? peOut(c, await view(c, pxc, false, E), share, fnv(r.v).toString(36)) : cpOut(c)); }
    return {active, history: his.map(c => c.pe ? c : cpOut(c)), wallets: await balances(db, uid), now: now(), share};
  }
  const lockRow = async (db, id, uid) => { const r = await db.prepare("SELECT v FROM cp_pos WHERE id = ? AND uid = ? AND st = 0").bind(id, uid).first(); if (!r) throw new E("This copy is no longer active"); return r; };
  const slTp = body => {
    const sl = +body.sl || 0, tp = +body.tp || 0;
    if (sl && !(sl >= 1 && sl <= 90)) throw new E("Stop-loss must be between 1% and 90%."); if (tp && !(tp >= 1 && tp <= 1000)) throw new E("Take-profit must be at least 1%.");
    return {sl, tp};
  };

  R["copy/state"] = async ({db, env, me}) => stateOf(db, env, me.id);

  R["copy/start"] = async ({db, env, body, me}) => {
    real(me); await limit(db, "cp:" + me.id, 30, 60e3); await tables(db);
    const lid = String(body.lid || ""), L = LEADERS[lid]; if (!L) throw new E("AI trader not found");
    const amt = r2(+body.amt); if (!(amt >= MIN_AMT)) throw new E("Minimum investment is 10 USDT."); if (amt > MAX_AMT) throw new E("Maximum investment is 100,000 USDT.");
    const {sl, tp} = slTp(body), id = "cp" + uid6(), t = now();
    /* v8.8: only NEW leader trades are copied. Trades the leader already has open when you start are not mirrored (no late entry at a worse price). */
    const v = {id, lid, name: String(body.name || L.name).slice(0, 40), ini: String(body.ini || iniOf(L.name)).slice(0, 3), mk: "futures", pe: 1, srv: true, since: t, amt, inv: amt, cash: amt,
      open: [], closed: [], realized: 0, hwm: 0, fees: 0, fw: weekStart(t), fl: [], sl, tp};
    const ins = db.prepare("INSERT INTO cp_pos (id, uid, st, v, t) SELECT ?, ?, 0, ?, ? WHERE NOT EXISTS (SELECT 1 FROM cp_pos WHERE uid = ? AND st = 0 AND v LIKE ?) AND (SELECT COUNT(*) FROM cp_pos WHERE uid = ? AND st = 0) < ?")
      .bind(id, me.id, JSON.stringify(v), t, me.id, lidLike(lid), me.id, MAX_COPIES);
    let ok; try { ok = await atomicMove(db, ins, [{uid: me.id, w: "futures", amt: -amt, kind: "copy", ref: id, note: `Copy started · ${v.name}`}]); }
    catch (e) { if (/Insufficient/i.test(e.message || "")) throw new E("Not enough balance in your Futures wallet."); throw e; }
    if (!ok){
      if (await db.prepare("SELECT 1 x FROM cp_pos WHERE uid = ? AND st = 0 AND v LIKE ?").bind(me.id, lidLike(lid)).first()) throw new E("You are already copying this AI trader. Change the amount from My copying.");
      throw new E(`You can copy up to ${MAX_COPIES} AI traders at a time.`);
    }
    await rec(db, lid, {copiers: 1, aum: amt});
    try { await ctx.notify(db, me.id, "Copy trading started", `Copying ${v.name} with ${amt} USDT`, "ok", "#/copy/my"); } catch {}
    return Object.assign(await stateOf(db, env, me.id), {copy: id});
  };

  R["copy/stop"] = async ({db, env, body, me}) => {
    await limit(db, "cp:" + me.id, 30, 60e3); await tables(db);
    const id = String(body.id || ""), r = await lockRow(db, id, me.id), c = P(r.v, {});
    if (!c.pe) return old.stop({db, env, body, me});
    const h = await stopPe(env, prices(env), me.id, id, String(body.reason || ""), true); if (!h) throw new E("This copy is no longer active");
    return Object.assign(await stateOf(db, env, me.id), {closed: h});
  };

  R["copy/edit"] = async ({db, env, body, me}) => {
    await tables(db); const id = String(body.id || ""), r = await lockRow(db, id, me.id), c = P(r.v, {});
    if (!c.pe) return old.edit({db, env, body, me});
    const {sl, tp} = slTp(body);
    if (!(await mutate(db, id, me.id, v => { v.sl = sl; v.tp = tp; return {v}; }))) throw new E("Please try again");
    return stateOf(db, env, me.id);
  };

  /* close one mirrored position at market */
  R["copy/close"] = async ({db, env, body, me}) => {
    real(me); await limit(db, "cp:" + me.id, 60, 60e3); await tables(db);
    const id = String(body.id || ""), pid = String(body.pid || ""), pxc = prices(env); let pnl = null;
    const m = await mutate(db, id, me.id, async v => {
      if (!v.pe) throw new E("Not available for this copy");
      const i = v.open.findIndex(o => o.pid === pid); if (i < 0) throw new E("This position is already closed");
      if (v.open[i].fx) throw new E("This trade is managed by the trader and closes automatically. You can stop the copy instead.");   /* v9.3 daily-ROI trades: no manual close at the simulated mark */
      let px = null;
      { const q = await pxc.px(v.open[i].sym); if (!q || !(q.price > 0)) throw new E("Prices are temporarily unavailable. Please try again.", 503); px = q.price; }
      pnl = closePos(v, i, px, "Manual", now()); return {v};
    });
    if (!m || m.skip) throw new E("Please try again");
    return Object.assign(await stateOf(db, env, me.id), {pnl: r2(pnl)});
  };
  /* user TP / SL price on a mirrored position (0 clears) */
  R["copy/pos"] = async ({db, env, body, me}) => {
    real(me); await limit(db, "cp:" + me.id, 60, 60e3); await tables(db);
    const id = String(body.id || ""), pid = String(body.pid || ""), num = x => { const n = +x; if (x == null || x === "" || n === 0) return 0; if (!(n > 0) || !isFinite(n)) throw new E("Enter a valid price."); return n; };
    const utp = num(body.utp), usl = num(body.usl);
    const m = await mutate(db, id, me.id, v => {
      if (!v.pe) throw new E("Not available for this copy");
      const o = v.open.find(x => x.pid === pid); if (!o) throw new E("This position is already closed");
      o.utp = utp || undefined; o.usl = usl || undefined; return {v};
    });
    if (!m || m.skip) throw new E("Please try again");
    return stateOf(db, env, me.id);
  };

  /* ---- add / take out money ---- */
  /* pure math of an increase (delta > 0) or a decrease (delta < 0); w = strict view */
  function calc(v, w, delta, share, bal){
    const E0 = w.eq, X0 = Math.abs(delta), t = now(), rows = w.open;
    const before = {equity: r2(E0), cash: r2(v.cash), positions: rows.map(o => ({pid: o.pid, sym: o.sym, long: o.long, lev: o.lev, entry: r6(o.entry), m: r2(o.m), pnl: r2(o.pnl)}))};
    const bad = error => ({ok: false, error, before, after: null, fee: 0});
    if (!isFinite(delta) || X0 < 1) return bad("Enter at least 1 USDT.");
    if (!(E0 > 0)) return bad("This copy has no value left. Stop copying instead.");
    const nv = JSON.parse(JSON.stringify(v)), sumU = rows.reduce((a, o) => a + o.pnl, 0);
    let out = {};
    if (delta > 0){
      if (r2(v.amt + X0) > MAX_AMT) return bad("Maximum total investment is 100,000 USDT.");
      if (bal != null && bal + 1e-9 < X0) return bad("Not enough balance in your Futures wallet.");
      const k = (E0 + X0) / E0; nv.cash = r6(k * v.cash + (k - 1) * sumU);
      if (nv.cash < -1e-9) return bad("Not enough free cash in this copy to add this much right now. Try a smaller amount.");
      nv.cash = Math.max(0, nv.cash);
      nv.open = rows.map(o => { const n = Object.assign({}, o); delete n.mark; delete n.pnl; n.m = r6(o.m * k); n.entry = o.mark / (1 + (o.mark / o.entry - 1) / k); return n; });
      nv.inv = r6(v.inv + X0); nv.amt = r2(v.amt + X0); out = {debit: r2(X0)};
    } else {
      const f = X0 / E0;
      if (E0 - X0 < MIN_AMT - 1e-9) return bad("To take out everything, stop copying.");
      const Pf = E0 - v.inv, due = Math.max(0, Pf - v.hwm), fee = r6(f * due * share / 100), real_ = r6(f * sumU);
      nv.open = rows.map(o => { const n = Object.assign({}, o); delete n.mark; delete n.pnl; n.m = r6(o.m * (1 - f)); return n; });
      rows.forEach(o => { nv.closed.unshift({sym: o.sym, long: o.long, lev: o.lev, entry: r6(o.entry), exit: r6(o.mark), m: r6(o.m * f), pnl: r6(f * o.pnl), t: o.t, ct: t, why: "Reduced"}); }); nv.closed.length = Math.min(nv.closed.length, 40);
      nv.cash = r6(v.cash * (1 - f)); nv.inv = r6(v.inv * (1 - f)); nv.hwm = r6(v.hwm * (1 - f)); nv.amt = r2(Math.max(0, v.amt - X0));
      nv.realized = r6(v.realized + real_); nv.fees = r6(v.fees + fee);
      if (fee > 0){ nv.fl.unshift({t, profit: r2(f * due), fee: r2(fee)}); nv.fl.length = Math.min(nv.fl.length, 20); }
      out = {realized: r2(real_), fee: r2(fee), payout: r6(X0 - fee), feeRaw: fee, realizedRaw: real_};
    }
    const mm = nv.open.reduce((a, o) => a + o.m, 0), eq2 = nv.cash + mm + (delta > 0 ? sumU : sumU * (1 - X0 / E0));
    const after = {equity: r2(eq2), cash: r2(nv.cash), positions: nv.open.map(o => ({pid: o.pid, sym: o.sym, long: o.long, lev: o.lev, entry: r6(o.entry), m: r2(o.m)}))};
    return Object.assign({ok: true, before, after, nv}, out);
  }
  const shape = c => { const o = {ok: c.ok, before: c.before, after: c.after}; if (c.error) o.error = c.error;
    if (c.ok){ if (c.payout != null){ o.realized = c.realized; o.fee = c.fee; o.payout = r2(c.payout); } else { o.debit = c.debit; o.fee = 0; } } else o.fee = 0; return o; };

  R["copy/adjust/preview"] = async ({db, env, body, me}) => {
    real(me); await limit(db, "cpv:" + me.id, 120, 60e3); await tables(db);
    const r = await lockRow(db, String(body.id || ""), me.id), v = P(r.v, {}); if (!v.pe) throw new E("Not available for this copy");
    const w = await view(v, prices(env), true, E), share = await shareOf(db), bal = (await balances(db, me.id)).futures;
    return Object.assign(shape(calc(v, w, r2(+body.delta), share, bal)), {sig: fnv(r.v).toString(36)});
  };
  R["copy/adjust"] = async ({db, env, body, me}) => {
    real(me); await limit(db, "cp:" + me.id, 30, 60e3); await tables(db);
    const id = String(body.id || ""), delta = r2(+body.delta), sig = body.sig ? String(body.sig) : "", pxc = prices(env);
    for (let i = 0; i < 3; i++){
      const r = await lockRow(db, id, me.id), v = P(r.v, {}); if (!v.pe) throw new E("Not available for this copy");
      if (sig && sig !== fnv(r.v).toString(36)) throw new E("Your copy changed. Please review the numbers again and confirm.", 409);
      const w = await view(v, pxc, true, E), share = await shareOf(db), c = calc(v, w, delta, share, null);
      if (!c.ok) throw new E(c.error);
      const stmt = db.prepare("UPDATE cp_pos SET v = ? WHERE id = ? AND uid = ? AND st = 0 AND v = ?").bind(JSON.stringify(c.nv), id, me.id, r.v);
      const mv = delta > 0 ? {uid: me.id, w: "futures", amt: -c.debit, kind: "copy", ref: id, note: `Copy increased · ${v.name}`.slice(0, 80)} : {uid: me.id, w: "futures", amt: c.payout, kind: "copy", ref: id, note: `Copy reduced · ${v.name}`.slice(0, 80)};
      let ok; try { ok = await atomicMove(db, stmt, [mv]); } catch (e) { if (/Insufficient/i.test(e.message || "")) throw new E("Not enough balance in your Futures wallet."); throw e; }
      if (!ok){ if (sig) throw new E("Your copy changed. Please review the numbers again and confirm.", 409); continue; }
      if (c.feeRaw > 0 && ctx.recordActivity) try { await ctx.recordActivity(db, me.id, "copy", 0, c.feeRaw, 0, 0); } catch {}
      await rec(db, v.lid, {aum: delta, cpnl: delta < 0 ? c.realizedRaw : 0});
      const done = delta > 0 ? {debit: c.debit} : {realized: c.realized, fee: c.fee, payout: r2(c.payout)};
      try { await ctx.notify(db, me.id, delta > 0 ? "Copy amount increased" : "Copy amount reduced", delta > 0 ? `${v.name}: +${c.debit} USDT added` : `${v.name}: ${r2(c.payout)} USDT paid to your Futures wallet`, "ok", "#/copy/my"); } catch {}
      return Object.assign(await stateOf(db, env, me.id), {done});
    }
    throw new E("Busy, please try again.", 409);
  };

  /* leaders: open positions with a live mark + last 30 closed trades */
  R["copy/leaders"] = async ({db, env}) => {
    await tables(db); const pxc = prices(env), out = [];
    for (const [lid, L] of Object.entries(LEADERS)){
      const op = (await db.prepare("SELECT id, sym, long, lev, entry, t, maxT, fx FROM cl_pos WHERE lid = ? AND st = 0 ORDER BY t DESC").bind(lid).all()).results;
      const cl = (await db.prepare("SELECT sym, long, lev, entry, exit, ret, t, ct FROM cl_pos WHERE lid = ? AND st = 1 ORDER BY ct DESC LIMIT 30").bind(lid).all()).results;
      const open = []; for (const p of op){ let mk = p.fx ? fxMark(Object.assign({pid: p.id}, p), now()) : null; if (mk == null){ const q = await pxc.px(p.sym); mk = q && q.price > 0 ? q.price : p.entry; }
        open.push({sym: p.sym, long: !!p.long, lev: p.lev, entry: p.entry, t: p.t, mark: mk, pid: p.id}); }   /* v9.3 never send fx / maxT */
      out.push({id: lid, name: L.name, ini: iniOf(L.name), open, closed: cl.map(p => ({sym: p.sym, long: !!p.long, lev: p.lev, entry: p.entry, exit: p.exit, ret: p.ret, t: p.t, ct: p.ct}))});
    }
    return {leaders: out, now: now()};
  };

  /* ---- v8.9 AI trader stats: everyone reads the live numbers, the admin sets the start values ---- */
  R["copy/stats"] = async ({db}) => ({stats: await liveStats(db), now: now()});
  const adm = me => { if (me.role !== "admin") throw new E("Not allowed", 403); };
  const cfgSave = async (db, c) => { await db.prepare("INSERT OR REPLACE INTO gcfg (k, v, t) VALUES ('nt_aistats', ?, ?)").bind(JSON.stringify(c), now()).run(); gcfgClear("nt_aistats"); };
  R["admin/aistats/get"] = async ({db, me}) => { adm(me); const c = await gcfg(db, "nt_aistats"); return {cfg: c || {}, droi: await roiCfg(db), live: await liveStats(db), leaders: Object.entries(LEADERS).map(([id, L]) => ({id, name: L.name})), now: now()}; };
  R["admin/aistats/save"] = async ({db, body, me}) => {
    adm(me); await tables(db); const lid = String(body.lid || ""); if (!LEADERS[lid]) throw new E("AI trader not found");
    const v = body.vals && typeof body.vals === "object" ? body.vals : {}, b = {t0: now()}; let any = false;
    for (const [k, [lo, hi]] of Object.entries(STAT_F)){
      const raw = v[k]; if (raw == null || raw === "") continue; const x = +raw;
      if (!isFinite(x) || x < lo || x > hi) throw new E(`${k} must be between ${lo} and ${hi}`); b[k] = k === "copiers" ? Math.round(x) : x; any = true;
    }
    if (!any) throw new E("Enter at least one value, or use Reset to automatic.");
    const c = Object.assign({}, await gcfg(db, "nt_aistats")); c[lid] = b; await cfgSave(db, c);
    await db.prepare("DELETE FROM ai_stats WHERE lid = ?").bind(lid).run();   /* recording starts from zero at the save time */
    return {cfg: c, live: await liveStats(db)};
  };
  R["admin/aistats/reset"] = async ({db, body, me}) => {
    adm(me); await tables(db); const lid = String(body.lid || ""), c = Object.assign({}, await gcfg(db, "nt_aistats")); delete c[lid]; await cfgSave(db, c);
    await db.prepare("DELETE FROM ai_stats WHERE lid = ?").bind(lid).run(); return {cfg: c, live: await liveStats(db)};
  };

  /* v8.9 daily ROI per AI trader: {lid, vals: {p, l, lc}} saves, {lid, reset: true} goes back to live prices (the default) */
  R["admin/airoi/save"] = async ({db, body, me}) => {
    adm(me); await tables(db); const lid = String(body.lid || ""); if (!LEADERS[lid]) throw new E("AI trader not found");
    const c = Object.assign({}, await roiCfg(db));
    if (body.reset) delete c[lid];
    else {
      const v = body.vals && typeof body.vals === "object" ? body.vals : {}, b = {t0: now()};
      for (const [k, [lo, hi]] of Object.entries(ROI_F)){ const x = +v[k]; if (v[k] == null || v[k] === "" || !isFinite(x) || x < lo || x > hi) throw new E(`${k === "p" ? "Profit day ROI %" : k === "l" ? "Loss day ROI %" : "Loss days %"} must be between ${lo} and ${hi}`); b[k] = x; }
      c[lid] = b;
    }
    await db.prepare("INSERT OR REPLACE INTO gcfg (k, v, t) VALUES ('nt_airoi', ?, ?)").bind(JSON.stringify(c), now()).run(); gcfgClear("nt_airoi");
    return {droi: c};
  };

  /* admin: active position-engine copies, money invested, profit share collected */
  R["admin/copy/list"] = async ({db, me}) => {
    if (me.role !== "admin") throw new E("Not allowed", 403); await tables(db);
    const rows = (await db.prepare("SELECT v FROM cp_pos WHERE st = 0 AND v LIKE ?").bind(peLike).all()).results.map(r => P(r.v, {}));
    const f = await db.prepare("SELECT COALESCE(SUM(f), 0) s FROM act_tot WHERE p = 'copy'").first().catch(() => ({s: 0}));
    return {active: rows.length, invested: r2(rows.reduce((a, c) => a + (+c.inv || 0), 0)), fees: r2(f ? f.s : 0)};
  };

  /* v9.3 every copy route loads the server secret first (it is mixed into the simulated marks) */
  for (const k of Object.keys(R)) if (k.startsWith("copy/") && !R[k].__sec){ const f = R[k]; R[k] = async a => { await setSec(a.env); return f(a); }; R[k].__sec = 1; }
}
