/* Step 6, Agent 2: server engines for Prediction ("predict"), Money Game ("racer"), Earn ("earn"), Rewards / Referral ("rewards").
   Real account only. Every price, result, fee and payout is decided here; the client only sends what the user clicked.
   Wallets: predict -> "predict", Money Game -> "games", Earn -> "earn" (+ interest to "funding"), rewards -> their own wallet, referral -> "spot".
   Other engines can count volume / fees for Rewards and referral commission with ctx.recordActivity(db, uid, product, volume, fee).
   products: fut spot bin opt cfd pred game copy earn */
import {atomicMove as aMove, balances as wBal, notify as wNotify} from "./wallet.js";   /* v9.4 old Earn refund */
const GAMMA = "https://gamma-api.polymarket.com", CLOB = "https://clob.polymarket.com";
const DAY = 864e5, YR = 365 * DAY;
const r2 = v => Math.round((+v || 0) * 100) / 100, r4 = v => Math.round((+v || 0) * 1e4) / 1e4, r6 = v => Math.round((+v || 0) * 1e6) / 1e6;
const now = () => Date.now();
const J = s => { try { return typeof s === "string" ? JSON.parse(s) : (s || []); } catch { return []; } };
const P = (s, d) => { try { const v = JSON.parse(s); return v == null ? d : v; } catch { return d; } };
const rnd = () => { const u = new Uint32Array(1); crypto.getRandomValues(u); return u[0] / 4294967296; };
const uid6 = () => now().toString(36) + Array.from(crypto.getRandomValues(new Uint8Array(4)), x => x.toString(16).padStart(2, "0")).join("");

async function getJ(url, opt = {}, ms = 6000){
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), ms);
  try { const r = await fetch(url, Object.assign({signal: ac.signal}, opt)); if (!r.ok) throw new Error("HTTP " + r.status); return await r.json(); }
  finally { clearTimeout(t); }
}
async function gunz(v){
  if (v == null) return null; v = String(v); if (!v.startsWith("z:")) return v;
  const bin = atob(v.slice(2)), b = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
  return await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
}
const CC = new Map();
/* admin settings (gcfg: nt_admin, nt_adm_rw, nt_adm_ref), cached 15 s */
export const gcfgClear = k => CC.delete(k);
export async function gcfg(db, k){
  const c = CC.get(k); if (c && now() - c.t < 15000) return c.v;
  let v = {}; try { const r = await db.prepare("SELECT v FROM gcfg WHERE k = ?").bind(k).first(); if (r && r.v) v = P(await gunz(r.v), {}) || {}; } catch {}
  CC.set(k, {t: now(), v}); return v;
}

/* ================= v9.4 Earn -> VIP Plans: one-time refund of every old Earn position =================
   For each user: every earn_pos (principal "amount" in USDT as stored + interest accrued since the last payout, full 24 h periods,
   the same formula the old code used) -> Funding (ledger "earn_refund"), row deleted; any balance in the "earn" wallet -> Funding.
   One D1 batch per user (rows deleted with "AND last = ?" guards, the earn wallet debit needs the exact balance), so a parallel run
   or a redeem at the same moment can never pay twice. When no user is left the flag gcfg "nt_mig_earn_v94" is written and it never runs again. */
const MIG_K = "nt_mig_earn_v94";
let MIG_DONE = false;
export const earnMigDone = () => MIG_DONE;
export const EARN_MIG_TEST = {reset(){ MIG_DONE = false; }};
const accOfP = (p, t = now()) => p.amount * p.apr * Math.floor(Math.max(0, Math.min(t, p.flex ? Infinity : p.start + p.days * DAY) - p.last) / DAY) * DAY / YR;
export async function earnRefundUser(db, uid){
  const ps = (await db.prepare("SELECT * FROM earn_pos WHERE uid = ? ORDER BY start LIMIT 40").bind(uid).all()).results;
  const w = await db.prepare("SELECT bal FROM wallets WHERE uid = ? AND w = 'earn'").bind(uid).first(), eb = w ? Math.max(0, +w.bal || 0) / 1e6 : 0;
  if (!ps.length && !(eb > 0)) return 0;
  const mv = [], st = [];
  let tot = 0;
  for (const p of ps){
    const v = r6(p.amount + accOfP(p)); st.push(db.prepare("DELETE FROM earn_pos WHERE id = ? AND last = ?").bind(p.id, p.last));
    if (v > 0){ mv.push({uid, w: "funding", amt: v, kind: "earn_refund", ref: p.id, note: `Earn closed (${p.coin} ${p.flex ? "Flexible" : p.days + "D Locked"}): principal + interest`}); tot += v; }
  }
  if (eb > 0){
    mv.unshift({uid, w: "earn", amt: -eb, kind: "earn_refund", ref: "earn94", note: "Earn closed: balance moved to Funding"});
    mv.push({uid, w: "funding", amt: eb, kind: "earn_refund", ref: "earn94", note: "Earn wallet balance moved to Funding"}); tot += eb;
  }
  if (!st.length) st.push(db.prepare("UPDATE wallets SET bal = bal WHERE uid = ? AND w = 'earn'").bind(uid));
  if (!(await aMove(db, st, mv))) return 0;
  tot = r6(tot);
  try { await wNotify(db, uid, "Earn moved to VIP Plans", `Your Earn balance and positions were closed: ${r2(tot)} USDT (principal + interest) is now in your Funding wallet.`, "ok", "#/earn"); } catch {}
  return tot;
}
export async function earnRefundAll(env){
  if (MIG_DONE) return 0;
  const db = env.DB;
  try { if (await db.prepare("SELECT 1 FROM gcfg WHERE k = ?").bind(MIG_K).first()){ MIG_DONE = true; return 0; } } catch { return 0; }
  const us = (await db.prepare("SELECT uid FROM (SELECT DISTINCT uid FROM earn_pos UNION SELECT uid FROM wallets WHERE w = 'earn' AND bal > 0) LIMIT 50").all()).results;
  let n = 0;
  for (const u of us) try { if (await earnRefundUser(db, u.uid)) n++; } catch (e) { console.log("earnRefund", u.uid, e && e.message); }
  if (!us.length){
    await db.prepare("INSERT OR REPLACE INTO gcfg (k, v, t) VALUES (?, ?, ?)").bind(MIG_K, JSON.stringify({t: now()}), now()).run();
    MIG_DONE = true;
  }
  return n;
}

export function routes(R, ctx){
  const {E, limit, move, balances, notify, feed, atomicMove, canon} = ctx;
  const adm = me => { if (me.role !== "admin") throw new E("Not allowed", 403); };
  const real = me => { if (me.blocked) throw new E("Account suspended", 403); let ex = P(me.extra, {}); if (ex.frozen) throw new E("Your account is frozen. Please contact support.", 403); };

  /* ================= Rewards activity + referral commission (used by every engine) ================= */
  const REF_DEF = {base: 40, boost: 60, need: 5, minDep: 20, minVol: 100, over: {}};
  async function refCfg(db){ const c = Object.assign({}, REF_DEF, await gcfg(db, "nt_adm_ref")); c.over = c.over || {}; ["base", "boost", "need", "minDep", "minVol"].forEach(k => { c[k] = +c[k] >= 0 ? +c[k] : REF_DEF[k]; }); return c; }
  const LEDGER_P = {futures: "fut", spot: "spot", binary: "bin", options: "opt", cfd: "cfd"};
  /* friends of a referral code with deposit + volume. v8.3.1: volume = only the activity each engine records on a real fill (ctx.recordActivity) */
  async function friends(db, code, ownerId){
    if (!code) return [];
    const us = (await db.prepare("SELECT id, name, email, created FROM users WHERE ref = ? AND id != ? AND role != 'admin' LIMIT 200").bind(code, ownerId || "").all()).results;
    if (!us.length) return [];
    const ids = us.map(u => u.id), ph = ids.map(() => "?").join(",");
    const dep = (await db.prepare(`SELECT uid, SUM(s) s FROM (SELECT uid, amt s FROM deposits WHERE status = 'credited' UNION ALL SELECT uid, usd s FROM hd_dep WHERE status = 'credited') WHERE uid IN (${ph}) GROUP BY uid`).bind(...ids).all().catch(() => ({results: []}))).results;
    const act = (await db.prepare(`SELECT uid, p, v, f FROM act_tot WHERE uid IN (${ph})`).bind(...ids).all()).results;
    const comm = (await db.prepare("SELECT aid, earned FROM ref_comm WHERE code = ?").bind(code).all()).results;
    return us.map(u => {
      const p = {}; let fee = 0;
      act.filter(a => a.uid === u.id).forEach(a => { if (a.p !== "earn") p[a.p] = a.v; fee += a.f; });
      const d = (dep.find(x => x.uid === u.id) || {s: 0}).s / 1e6, vol = r2(Object.values(p).reduce((a, b) => a + b, 0));
      return {id: u.id, name: u.name, email: u.email, createdAt: u.created, dep: r2(d), vol, fee: r6(fee), p, comm: r6((comm.find(x => x.aid === u.id) || {earned: 0}).earned)};
    });
  }
  const isValid = (f, c) => f.dep >= c.minDep - 1e-9 && f.vol >= c.minVol - 1e-9;
  const codeOf = u => String(P(u.extra, {}).code || "").toUpperCase();
  let UCI = false;   /* v8.5.2: index on the invite code, so a referral lookup does not read every user */
  async function ownerOf(db, code){ if (!code) return null; if (!UCI){ UCI = true; await db.prepare("CREATE INDEX IF NOT EXISTS users_code ON users(json_extract(extra, '$.code'))").run().catch(() => {}); } return await db.prepare("SELECT * FROM users WHERE json_extract(extra, '$.code') = ? AND role != 'admin' LIMIT 1").bind(code).first(); }

  const REF_PRODUCTS = new Set(["fut", "spot", "cfd"]);
  let RPT = false;
  async function refPayTable(db){ if (RPT) return; await db.prepare("CREATE TABLE IF NOT EXISTS ref_pay (code TEXT NOT NULL, d TEXT NOT NULL, amt REAL NOT NULL, t INTEGER NOT NULL, PRIMARY KEY (code, d))").run(); RPT = true; }
  /* v8.6: once a day (00:00 UTC) credit each referrer's accrued commission to the FUNDING wallet. One batch per referrer: every ref_comm row must move, the ref_pay row (code, day) must be new, else nothing is paid (safe to run twice). */
  async function refPayCron(env, force){
    const db = env.DB, nowD = new Date(); if (!force && !(nowD.getUTCHours() === 0 && nowD.getUTCMinutes() < 5)) return 0;
    await refPayTable(db);
    const day = new Date(nowD.getTime() - 36e5).toISOString().slice(0, 10), codes = (await db.prepare("SELECT DISTINCT code FROM ref_comm WHERE earned - paid > 0.000001 LIMIT 300").all()).results; let n = 0;
    for (const {code} of codes){
      try {
        const o = await ownerOf(db, code); if (!o) continue;
        const rows = (await db.prepare("SELECT aid, earned, paid FROM ref_comm WHERE code = ? AND earned - paid > 0.000001").bind(code).all()).results; if (!rows.length) continue;
        const due = rows.map(r => ({r, d: r6(r.earned - r.paid)})), tot = r6(due.reduce((a, x) => a + x.d, 0)); if (!(tot >= .01)) continue;
        const st = due.map(x => db.prepare("UPDATE ref_comm SET paid = paid + ? WHERE code = ? AND aid = ? AND paid = ?").bind(x.d, code, x.r.aid, x.r.paid));
        st.push(db.prepare("INSERT OR IGNORE INTO ref_pay (code, d, amt, t) VALUES (?, ?, ?, ?)").bind(code, day, tot, now()));
        if (await atomicMove(db, st, [{uid: o.id, w: "funding", amt: tot, kind: "referral", ref: code, note: "Referral commission · " + day}])){ n++; await notify(db, o.id, "Referral commission", `+${tot} USDT from your friends' trading fees (${day})`, "ok", "#/referral"); }
      } catch {}
    }
    return n;
  }
  ctx.__refPayCron = refPayCron;
  async function recordActivity(db, uid, p, vol, fee = 0, n = 1, w = 0){
    vol = +vol || 0; fee = +fee || 0;
    await db.prepare("INSERT INTO act_tot (uid, p, v, f, n, w) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(uid, p) DO UPDATE SET v = v + excluded.v, f = f + excluded.f, n = n + excluded.n, w = CASE WHEN ? = 'earn' THEN MAX(w, excluded.w) ELSE w + excluded.w END")
      .bind(uid, p, vol, fee, n, w, p).run();
    if (!(fee > 0) || !REF_PRODUCTS.has(p)) return;   /* v8.6: commission only on products that really charge a fee (Futures, Spot, CFD); volume above still counts for Rewards */
    try {
      const u = await db.prepare("SELECT ref FROM users WHERE id = ?").bind(uid).first(); const code = u && String(u.ref || "").toUpperCase(); if (!code) return;
      const o = await ownerOf(db, code); if (!o || o.id === uid) return;
      const c = await refCfg(db);
      let rate = c.over[o.id] != null && c.over[o.id] !== "" && +c.over[o.id] >= 0 ? +c.over[o.id] : null;
      if (rate == null){ const fr = await friends(db, code, o.id); rate = fr.filter(f => isValid(f, c)).length >= c.need ? c.boost : c.base; }
      const v = r6(fee * rate / 100); if (!(v > 0)) return;
      /* v8.6: the commission only accrues here; refPayCron credits it once a day (00:00 UTC) to the Funding wallet */
      await db.prepare("INSERT INTO ref_comm (code, aid, earned, paid) VALUES (?, ?, ?, 0) ON CONFLICT(code, aid) DO UPDATE SET earned = earned + excluded.earned").bind(code, uid, v).run();
    } catch {}
  }
  ctx.recordActivity = recordActivity;
  /* v8.2: total credited deposits of a user (USDT) */
  async function depTotal(db, uid){
    const a = await db.prepare("SELECT COALESCE(SUM(amt), 0) s FROM deposits WHERE uid = ? AND status = 'credited'").bind(uid).first().catch(() => ({s: 0}));
    const b = await db.prepare("SELECT COALESCE(SUM(usd), 0) s FROM hd_dep WHERE uid = ? AND status = 'credited'").bind(uid).first().catch(() => ({s: 0}));
    return ((a && a.s) || 0) / 1e6 + ((b && b.s) || 0) / 1e6;
  }
  ctx.depTotal = depTotal;
  /* v8.2 Trading bonus: each grant expires 24 h after it was given (unused part is removed). Grants: tkv "bx:<uid>:<wallet>" = [[amount, expiry], ...] */
  const BONUS_MS = DAY, WD_MIN_DEP = 10;
  async function bonusAdd(db, uid, w, amt){
    w = canon(w);
    await db.prepare("INSERT INTO rw_bonus (uid, w, b) VALUES (?, ?, ?) ON CONFLICT(uid, w) DO UPDATE SET b = b + excluded.b").bind(uid, w, amt).run();
    const k = `bx:${uid}:${w}`, cur = await db.prepare("SELECT v FROM tkv WHERE k = ?").bind(k).first(), g = cur ? P(cur.v, []) : [];
    g.push([r2(amt), now() + BONUS_MS]);
    await db.prepare("INSERT OR REPLACE INTO tkv (k, v, t) VALUES (?, ?, ?)").bind(k, JSON.stringify(g.slice(-60)), Math.min(...g.map(x => x[1]))).run();
  }
  ctx.bonusAdd = bonusAdd;
  async function bonusExpire(db, uid, w){
    w = canon(w);
    const k = `bx:${uid}:${w}`, cur = await db.prepare("SELECT v, t FROM tkv WHERE k = ?").bind(k).first(); if (!cur) return 0;
    const g = P(cur.v, []), t = now(), old = g.filter(x => x[1] <= t), keep = g.filter(x => x[1] > t); if (!old.length) return 0;
    const up = keep.length ? await db.prepare("UPDATE tkv SET v = ?, t = ? WHERE k = ? AND v = ?").bind(JSON.stringify(keep), Math.min(...keep.map(x => x[1])), k, cur.v).run()
      : await db.prepare("DELETE FROM tkv WHERE k = ? AND v = ?").bind(k, cur.v).run();
    if (!up.meta.changes) return 0;
    const b = await db.prepare("SELECT b FROM rw_bonus WHERE uid = ? AND w = ?").bind(uid, w).first(), left = b ? b.b : 0;
    const want = Math.min(old.reduce((a, x) => a + x[0], 0), left); if (!(want > .004)) return 0;
    const bal = (await balances(db, uid))[w] || 0, take = Math.floor(Math.min(want, bal) * 100) / 100;
    await db.prepare("UPDATE rw_bonus SET b = MAX(0, b - ?) WHERE uid = ? AND w = ?").bind(want, uid, w).run();
    if (take >= .01){ try { await move(db, uid, w, -take, "bonus_expired", "bonus", "Trading bonus expired (24 h)"); } catch {}
      await notify(db, uid, "Trading bonus expired", `${take} USDT unused Trading bonus expired after 24 hours`, "info", "#/rewards"); }
    return take;
  }
  /* withdrawals: an account that got a Trading bonus must have deposited at least 10 USDT (bonus winnings need a real deposit) */
  ctx.bonusWdCheck = async (db, uid) => {
    const got = await db.prepare("SELECT 1 FROM rw_log WHERE uid = ? AND kind = 'bonus' LIMIT 1").bind(uid).first().catch(() => null);
    if (!got) return;
    if ((await depTotal(db, uid)) + 1e-9 < WD_MIN_DEP) throw new E(`Deposit at least ${WD_MIN_DEP} USDT to withdraw. Accounts that received a Trading bonus need a real deposit first.`, 403);
  };

  /* ================= Prediction ================= */
  const pmCfg = async db => { const a = Object.assign({enabled: true, maxBet: 5000, feePct: 0}, (await gcfg(db, "nt_admin")).predict || {}); a.maxBet = +a.maxBet || 5000; a.feePct = Math.max(0, +a.feePct || 0); return a; };
  const MC = new Map();
  async function market(token, fresh){   /* fresh = no cache (order placement, v9.3) */
    const c = fresh ? null : MC.get(token); if (c && now() - c.t < 8000) return c.v;
    const arr = await getJ(`${GAMMA}/markets?clob_token_ids=${encodeURIComponent(token)}`).catch(() => null);
    const m = arr && arr[0]; if (!m) throw new E("Market not found");
    const tokens = J(m.clobTokenIds).map(String); if (tokens.length !== 2 || !tokens.includes(token)) throw new E("Market not found");
    const outs = J(m.outcomes), prices = J(m.outcomePrices).map(Number), ev = (m.events || [])[0] || {}, oi = tokens.indexOf(token);
    const v = {mid: String(m.id), eid: String(ev.id || m.id), slug: ev.slug || m.slug, q: m.question || "", title: ev.markets && ev.markets.length > 1 ? (m.groupItemTitle || m.question) : (m.groupItemTitle && ev.title !== m.question ? m.groupItemTitle : ""),
      img: m.icon || m.image || ev.icon || ev.image || "", end: m.endDate || "", tokens, outs: outs.length === 2 ? outs : ["Yes", "No"], prices: prices.length === 2 ? prices : [.5, .5],
      bid: +m.bestBid || 0, ask: +m.bestAsk || 0, closed: !!m.closed, active: m.active !== false, accepting: m.acceptingOrders !== false, oi};
    MC.set(token, {t: now(), v}); return v;
  }
  /* order book of one outcome token: {bids: [[p, s] best first], asks: [[p, s] best first]}; the No side is derived from the Yes book when empty */
  async function book(m, oi){
    const one = async tk => { const b = await getJ(`${CLOB}/book?token_id=${tk}`).catch(() => null); if (!b) return {bids: [], asks: []};
      const cv = l => (l || []).map(x => [+x.price, +x.size]).filter(x => x[0] > 0 && x[0] < 1 && x[1] > 0);
      return {bids: cv(b.bids).sort((a, c) => c[0] - a[0]), asks: cv(b.asks).sort((a, c) => a[0] - c[0])}; };
    let B = await one(m.tokens[oi]);
    if (!B.bids.length && !B.asks.length){ const O = await one(m.tokens[1 - oi]); B = {bids: O.asks.map(([p, s]) => [r4(1 - p), s]).sort((a, c) => c[0] - a[0]), asks: O.bids.map(([p, s]) => [r4(1 - p), s]).sort((a, c) => a[0] - c[0])}; }
    return B;
  }
  const fbBuy = (m, oi) => (m.ask > 0 && m.bid > 0 ? (oi ? r4(1 - m.bid) : m.ask) : m.prices[oi]) || 0;
  const fbSell = (m, oi) => (m.ask > 0 && m.bid > 0 ? (oi ? r4(1 - m.ask) : m.bid) : m.prices[oi]) || 0;
  /* v9.3 fills only what the real order book holds: the rest is NOT filled (no cached / mid price fallback). spent = money really used, sold = shares really sold */
  function walkBuy(L, usd){
    let left = usd, sh = 0;
    for (const [p, s] of L){ if (left <= 1e-9) break; const take = Math.min(s, left / p); sh += take; left -= take * p; }
    if (!(sh > 0)) throw new E("No liquidity for this market right now");
    const spent = usd - Math.max(0, left);
    return {shares: sh, avg: spent / sh, spent};
  }
  function walkSell(L, shares){
    let left = shares, got = 0;
    for (const [p, s] of L){ if (left <= 1e-9) break; const take = Math.min(s, left); got += take * p; left -= take; }
    const sold = shares - Math.max(0, left);
    if (!(sold > 0)) throw new E("No buyers for this market right now");
    return {proceeds: got, avg: got / sold, sold};
  }
  /* v9.3 orders (buy and sell) are refused in the last 30 s before the market end, or when the market is closed / not taking orders */
  function pmOpen(m){
    const e = Date.parse(m.end || ""); if (m.closed || !m.active || !m.accepting) return false;
    return !(e > 0 && now() >= e - 30e3);
  }
  const metaOf = (m, oi, extra) => Object.assign({mid: m.mid, eid: m.eid, slug: m.slug, q: m.q, title: m.title, img: m.img, end: m.end, outcome: m.outs[oi], oi, tokens: m.tokens, outs: m.outs}, extra || {});
  async function pmHist(db, uid, kind, meta, x){
    const id = uid6() + Math.random().toString(36).slice(2, 5);
    await db.prepare("INSERT INTO pm_hist (id, uid, t, kind, v) VALUES (?, ?, ?, ?, ?)").bind(id, uid, now(), kind, JSON.stringify(Object.assign({}, meta, x, {kind}))).run();
    if (Math.random() < .1) await db.prepare("DELETE FROM pm_hist WHERE uid = ? AND id NOT IN (SELECT id FROM pm_hist WHERE uid = ? ORDER BY t DESC LIMIT 300)").bind(uid, uid).run();
  }
  async function pmStat(db, uid, dReal, dVol){
    const u = await db.prepare("SELECT * FROM pm_user WHERE uid = ?").bind(uid).first();
    const realized = r2((u ? u.realized : 0) + dReal), pnl = u ? P(u.pnl, []) : [];
    if (dReal) pnl.push({t: now(), v: realized}); if (pnl.length > 200) pnl.splice(0, pnl.length - 200);
    await db.prepare("INSERT OR REPLACE INTO pm_user (uid, realized, vol, pnl) VALUES (?, ?, ?, ?)").bind(uid, realized, r2((u ? u.vol : 0) + dVol), JSON.stringify(pnl)).run();
  }
  const posOut = r => { const v = P(r.v, {}); return Object.assign(v, {id: r.token, token: r.token, mid: r.mid, shares: r4(r.shares), locked: r4(r.locked), cost: r4(r.cost), avg: r.shares ? r.cost / r.shares : 0, t: r.t, last: r.shares ? r.cost / r.shares : 0}); };
  const ordOut = r => Object.assign(P(r.v, {}), {id: r.id, token: r.token, mid: r.mid, side: r.side, price: r.price, shares: r.shares, reserved: r.reserved, t: r.t});
  async function pmState(db, uid){
    const [ps, os, hs, us, bal] = await Promise.all([
      db.prepare("SELECT * FROM pm_pos WHERE uid = ? ORDER BY t DESC").bind(uid).all(), db.prepare("SELECT * FROM pm_ord WHERE uid = ? ORDER BY t DESC").bind(uid).all(),
      db.prepare("SELECT id, t, v FROM pm_hist WHERE uid = ? ORDER BY t DESC LIMIT 300").bind(uid).all(), db.prepare("SELECT * FROM pm_user WHERE uid = ?").bind(uid).first(), balances(db, uid)]);
    return {positions: ps.results.map(posOut), orders: os.results.map(ordOut), history: hs.results.map(h => Object.assign(P(h.v, {}), {id: h.id, t: h.t})),
      realized: us ? us.realized : 0, vol: us ? us.vol : 0, pnl: us ? P(us.pnl, []) : [], balance: bal.predict};
  }
  /* v8.5.4 position changes are statements, run in one batch with the money move (atomicMove) */
  const addPosS = (db, uid, m, oi, shares, cost, cp) => db.prepare("INSERT INTO pm_pos (uid, token, mid, shares, locked, cost, t, v) VALUES (?, ?, ?, ?, 0, ?, ?, ?) ON CONFLICT(uid, token) DO UPDATE SET shares = shares + excluded.shares, cost = cost + excluded.cost")
    .bind(uid, m.tokens[oi], m.mid, r4(shares), r4(cost), now(), JSON.stringify(metaOf(m, oi, cp ? {cp: cp.name, cpw: cp.w} : null)));
  /* take shares out of a position (changes nothing when there are not enough shares, so a double sell fails); basis from the current row */
  async function takePosS(db, uid, token, sh, fromLocked){
    const p = await db.prepare("SELECT * FROM pm_pos WHERE uid = ? AND token = ?").bind(uid, token).first(); if (!p) return null;
    const basis = r4(p.shares > 0 ? p.cost / p.shares * sh : 0);
    const s = fromLocked ? db.prepare("UPDATE pm_pos SET shares = shares - ?, locked = MAX(0, locked - ?), cost = MAX(0, cost - ?) WHERE uid = ? AND token = ? AND shares >= ? - 1e-9 AND shares = ?").bind(sh, sh, basis, uid, token, sh, p.shares)
      : db.prepare("UPDATE pm_pos SET shares = shares - ?, cost = MAX(0, cost - ?) WHERE uid = ? AND token = ? AND shares - locked >= ? - 1e-9 AND shares = ?").bind(sh, basis, uid, token, sh, p.shares);
    return {s, basis};
  }
  const dustPos = (db, uid, token) => db.prepare("DELETE FROM pm_pos WHERE uid = ? AND token = ? AND shares < 0.005 AND locked < 0.005").bind(uid, token).run();
  async function sellMarket(db, me, m, oi, sh, o){
    const c = await pmCfg(db), fee = c.feePct / 100, B = await book(m, oi);
    const w = walkSell(B.bids, sh); sh = r4(w.sold); const gross = r2(w.proceeds), f = r2(gross * fee), net = r2(gross - f);
    const old = P((await db.prepare("SELECT v FROM pm_pos WHERE uid = ? AND token = ?").bind(me.id, m.tokens[oi]).first() || {}).v, {});
    const tp = await takePosS(db, me.id, m.tokens[oi], sh, false);
    if (!tp || !(await atomicMove(db, [tp.s], [{uid: me.id, w: "predict", amt: net, kind: "predict_sell", ref: m.mid, note: m.q.slice(0, 80)}]))) throw new E("Shares are locked in open sell orders or already sold");
    const basis = tp.basis, pnl = r2(net - basis); await dustPos(db, me.id, m.tokens[oi]);
    await pmStat(db, me.id, pnl, gross); await recordActivity(db, me.id, "pred", gross, gross * (c.feePct / 100));
    await pmHist(db, me.id, "sell", metaOf(m, oi, o && o.cp ? {cp: o.cp.name, cpw: o.cp.w} : (old.cp ? {cp: old.cp, cpw: old.cpw} : null)), {shares: sh, price: w.avg, amount: net, fee: f, pnl});
    return {shares: sh, avg: w.avg, amount: net, fee: f, pnl};
  }
  const cpOf = b => b.cp && typeof b.cp === "object" ? {name: String(b.cp.name || "").slice(0, 40), w: String(b.cp.w || "").slice(0, 60)} : null;

  R["predict/state"] = async ({db, me}) => pmState(db, me.id);
  R["predict/order"] = async ({db, body, me}) => {
    real(me); const c = await pmCfg(db); if (!c.enabled) throw new E("Prediction market is under maintenance");
    await limit(db, "pm:" + me.id, 90, 60e3);
    const token = String(body.token || ""); if (!/^\d{10,100}$/.test(token)) throw new E("Market not found");
    const m = await market(token, true), oi = m.oi, fee = c.feePct / 100, side = body.side === "sell" ? "sell" : "buy", type = body.type === "limit" ? "limit" : "market", cp = cpOf(body);
    if (!pmOpen(m)) throw new E(m.closed || !m.active || !m.accepting ? "This market is closed" : "This market is about to close. Orders are stopped 30 seconds before the end.");
    if (side === "buy"){
      if (type === "market"){
        const amt = r2(+body.amount), min = body.copy ? .01 : 1; if (!(amt >= min)) throw new E(min === 1 ? "Minimum order is $1" : "Minimum copied order is $0.01");
        if (amt > c.maxBet) throw new E(`Max per order is $${c.maxBet}`);
        const B = await book(m, oi), w = walkBuy(B.asks, amt - r2(amt * fee));
        const use = Math.min(amt, r2(w.spent / (1 - fee))), f = r2(use - w.spent);   /* partial fill: only the filled part is charged, the rest stays in the wallet */
        if (!(use >= .01)) throw new E("No liquidity for this market right now");
        await atomicMove(db, [addPosS(db, me.id, m, oi, w.shares, use, cp)], [{uid: me.id, w: "predict", amt: -use, kind: "predict_buy", ref: m.mid, note: m.q.slice(0, 80)}]);
        await pmHist(db, me.id, "buy", metaOf(m, oi, cp ? {cp: cp.name, cpw: cp.w} : null), {shares: w.shares, price: w.avg, amount: use, fee: f});
        await pmStat(db, me.id, 0, use); await recordActivity(db, me.id, "pred", use, f);
        return Object.assign(await pmState(db, me.id), {fill: {shares: w.shares, avg: w.avg, amount: use, fee: f}});
      }
      const p = r4(+body.price), sh = r2(+body.shares);
      if (!(p >= .001 && p <= .999)) throw new E("Limit price must be between 0.1¢ and 99.9¢"); if (!(sh >= 1)) throw new E("Order too small: increase the amount");
      const total = r2(p * sh * (1 + fee)); if (total < 1) throw new E("Minimum order is $1"); if (total > c.maxBet) throw new E(`Max per order is $${c.maxBet}`);
      const B = await book(m, oi), ask = B.asks[0] ? B.asks[0][0] : null;
      if (ask != null && ask <= p + 1e-9){
        /* v8.6 fills only what the book really has at or below the limit; the rest rests as a limit order at the limit price (it no longer fills at once) */
        let left = sh, usd = 0; for (const [ap, as] of B.asks){ if (ap > p + 1e-9 || left <= 1e-9) break; const t = Math.min(as, left); usd += t * ap; left -= t; }
        const got = r4(sh - left); left = r2(left);
        if (got > 0){
          const avg = usd / got, cost = r2(usd * (1 + fee)), f = r2(usd * fee), rest = left >= 1 ? r2(p * left * (1 + fee)) : 0, oid = rest ? uid6() : "";
          const st = [addPosS(db, me.id, m, oi, got, cost, cp)], mv = [{uid: me.id, w: "predict", amt: -cost, kind: "predict_buy", ref: m.mid, note: m.q.slice(0, 80)}];
          if (rest){ st.push(db.prepare("INSERT INTO pm_ord (id, uid, token, mid, side, price, shares, reserved, t, v) VALUES (?, ?, ?, ?, 'buy', ?, ?, ?, ?, ?)").bind(oid, me.id, token, m.mid, p, left, rest, now(), JSON.stringify(metaOf(m, oi))));
            mv.push({uid: me.id, w: "predict", amt: -rest, kind: "predict_limit", ref: m.mid, note: m.q.slice(0, 80)}); }
          await atomicMove(db, st, mv);
          await pmHist(db, me.id, "buy", metaOf(m, oi), {shares: got, price: avg, amount: cost, fee: f}); await pmStat(db, me.id, 0, cost);
          if (rest) await pmHist(db, me.id, "limit", metaOf(m, oi), {side: "buy", shares: left, price: p, amount: rest});
          await recordActivity(db, me.id, "pred", cost, f);
          return Object.assign(await pmState(db, me.id), {fill: {shares: got, avg, amount: cost, fee: f}}, rest ? {order: {id: oid}} : {});
        }
      }
      const id = uid6();
      await atomicMove(db, [db.prepare("INSERT INTO pm_ord (id, uid, token, mid, side, price, shares, reserved, t, v) VALUES (?, ?, ?, ?, 'buy', ?, ?, ?, ?, ?)").bind(id, me.id, token, m.mid, p, sh, total, now(), JSON.stringify(metaOf(m, oi)))],
        [{uid: me.id, w: "predict", amt: -total, kind: "predict_limit", ref: m.mid, note: m.q.slice(0, 80)}]);
      await pmHist(db, me.id, "limit", metaOf(m, oi), {side: "buy", shares: sh, price: p, amount: total});
      return Object.assign(await pmState(db, me.id), {order: {id}});
    }
    /* sell */
    const pos = await db.prepare("SELECT * FROM pm_pos WHERE uid = ? AND token = ?").bind(me.id, token).first(); if (!pos) throw new E("You have no shares to sell");
    if (m.closed) throw new E("This market is closed. It settles automatically.");
    const free = r4(pos.shares - pos.locked); let sh = r4(Math.min(+body.shares || 0, free)); if (free - sh < .01) sh = free;
    if (!(sh > 0)) throw new E(free > 0 ? "Enter shares to sell" : "Shares are locked in open sell orders");
    if (type === "market"){ const fill = await sellMarket(db, me, m, oi, sh, {cp}); return Object.assign(await pmState(db, me.id), {fill}); }
    const p = r4(+body.price); if (!(p >= .001 && p <= .999)) throw new E("Limit price must be between 0.1¢ and 99.9¢");
    const B = await book(m, oi); if (B.bids[0] && B.bids[0][0] >= p - 1e-9){ const fill = await sellMarket(db, me, m, oi, sh, {cp}); return Object.assign(await pmState(db, me.id), {fill}); }
    const id = uid6();
    if (!(await atomicMove(db, [db.prepare("UPDATE pm_pos SET locked = locked + ? WHERE uid = ? AND token = ? AND shares - locked >= ? - 1e-9").bind(sh, me.id, token, sh),
      db.prepare("INSERT INTO pm_ord (id, uid, token, mid, side, price, shares, reserved, t, v) VALUES (?, ?, ?, ?, 'sell', ?, ?, 0, ?, ?)").bind(id, me.id, token, m.mid, p, sh, now(), JSON.stringify(metaOf(m, oi)))], []))) throw new E("Shares are locked in open sell orders");
    await pmHist(db, me.id, "limit", metaOf(m, oi), {side: "sell", shares: sh, price: p, amount: r2(p * sh)});
    return Object.assign(await pmState(db, me.id), {order: {id}});
  };
  R["predict/cancel"] = async ({db, body, me}) => {
    const o = await db.prepare("SELECT * FROM pm_ord WHERE id = ? AND uid = ?").bind(String(body.id || ""), me.id).first(); if (!o) throw new E("Order not found");
    const meta = P(o.v, {}); let refund = 0;
    if (o.side === "buy") refund = o.reserved;
    /* v8.5.3 delete the order + refund in one batch; v8.5.4 a sell order unlocks its shares in the same batch */
    if (o.side === "buy"){ if (!(await atomicMove(db, db.prepare("DELETE FROM pm_ord WHERE id = ?").bind(o.id), [{uid: me.id, w: "predict", amt: refund, kind: "predict_refund", ref: o.mid, note: "Order cancelled"}]))) throw new E("Order not found"); }
    else { const r = await db.batch([db.prepare("DELETE FROM pm_ord WHERE id = ?").bind(o.id), db.prepare("UPDATE pm_pos SET locked = MAX(0, locked - ?) WHERE uid = ? AND token = ? AND changes() > 0").bind(o.shares, me.id, o.token)]);
      if (!r[0].meta.changes) throw new E("Order not found"); }
    await pmHist(db, me.id, "cancel", meta, {side: o.side, shares: o.shares, price: o.price, amount: refund});
    return Object.assign(await pmState(db, me.id), {ok: true, refund});
  };
  /* resting limit order: filled only if the SERVER book crosses the price (the client only asks) */
  async function fillOrder(db, o, bk){
    const meta = P(o.v, {}), c = await pmCfg(db), fee = c.feePct / 100, oi = meta.oi || 0;
    const hit = o.side === "buy" ? bk.asks[0] && bk.asks[0][0] <= o.price + 1e-9 : bk.bids[0] && bk.bids[0][0] >= o.price - 1e-9; if (!hit) return false;
    let del = db.prepare("DELETE FROM pm_ord WHERE id = ?").bind(o.id);
    /* v8.6 fills only the shares the book really has at the price; the rest stays open (partial fill) */
    const lv = o.side === "buy" ? bk.asks.filter(([p]) => p <= o.price + 1e-9) : bk.bids.filter(([p]) => p >= o.price - 1e-9);
    const q = r4(Math.min(o.shares, lv.reduce((a, [, z]) => a + (+z || 0), 0))); if (!(q > 0)) return false;
    if (o.shares - q >= .01){
      const part = r2(o.reserved * q / o.shares);
      del = db.prepare("UPDATE pm_ord SET shares = shares - ?, reserved = reserved - ? WHERE id = ? AND shares >= ?").bind(q, part, o.id, q - 1e-9);
      o = Object.assign({}, o, {shares: q, reserved: part});
    }
    if (o.side === "buy"){
      /* v8.5.4 order removed + position added in one batch */
      if (!(await atomicMove(db, [del, db.prepare("INSERT INTO pm_pos (uid, token, mid, shares, locked, cost, t, v) VALUES (?, ?, ?, ?, 0, ?, ?, ?) ON CONFLICT(uid, token) DO UPDATE SET shares = shares + excluded.shares, cost = cost + excluded.cost").bind(o.uid, o.token, o.mid, r4(o.shares), r4(o.reserved), now(), o.v)], []))) return false;
      await pmHist(db, o.uid, "fill", meta, {side: "buy", shares: o.shares, price: o.price, amount: o.reserved}); await pmStat(db, o.uid, 0, o.reserved);
      await recordActivity(db, o.uid, "pred", o.reserved, o.reserved * (c.feePct / 100));
    } else {
      const gross = r2(o.price * o.shares), net = r2(gross * (1 - fee)), tp = await takePosS(db, o.uid, o.token, o.shares, true); if (!tp) return false;
      if (!(await atomicMove(db, [del, tp.s], [{uid: o.uid, w: "predict", amt: net, kind: "predict_sell", ref: o.mid, note: "Limit sell filled"}]))) return false;
      await dustPos(db, o.uid, o.token); const pnl = r2(net - tp.basis);
      await pmHist(db, o.uid, "fill", meta, {side: "sell", shares: o.shares, price: o.price, amount: net, pnl}); await pmStat(db, o.uid, pnl, gross);
      await recordActivity(db, o.uid, "pred", gross, gross * (c.feePct / 100));
    }
    await notify(db, o.uid, "Limit order filled", `${o.side === "buy" ? "Bought" : "Sold"} ${r2(o.shares)} ${meta.outcome || ""} at ${Math.round(o.price * 100)}¢ · ${String(meta.q || "").slice(0, 60)}`, "ok", "#/predict/portfolio");
    return true;
  }
  R["predict/fill"] = async ({db, body, me}) => {
    const o = await db.prepare("SELECT * FROM pm_ord WHERE id = ? AND uid = ?").bind(String(body.id || ""), me.id).first(); if (!o) return Object.assign(await pmState(db, me.id), {filled: false});
    const m = await market(o.token), B = await book(m, m.oi); await fillOrder(db, o, B);
    return Object.assign(await pmState(db, me.id), {filled: true});
  };
  async function settleMarket(db, ctxx, env, mid, prices){
    let n = 0;
    const ords = (await db.prepare("SELECT * FROM pm_ord WHERE mid = ?").bind(mid).all()).results;
    for (const o of ords) await atomicMove(db, db.prepare("DELETE FROM pm_ord WHERE id = ?").bind(o.id), o.side === "buy" ? [{uid: o.uid, w: "predict", amt: o.reserved, kind: "predict_refund", ref: mid, note: "Market resolved"}] : []);
    const ps = (await db.prepare("SELECT * FROM pm_pos WHERE mid = ?").bind(mid).all()).results;
    for (const p of ps){
      const meta = P(p.v, {}), won = +prices[meta.oi || 0] || 0, pay = r2(p.shares * won), pnl = r2(pay - p.cost);
      if (!(await atomicMove(db, db.prepare("DELETE FROM pm_pos WHERE uid = ? AND token = ? AND shares = ?").bind(p.uid, p.token, p.shares), [{uid: p.uid, w: "predict", amt: pay, kind: "predict_win", ref: mid, note: String(meta.q || "").slice(0, 80)}]))) continue;
      await pmStat(db, p.uid, pnl, 0); await pmHist(db, p.uid, pay > 0 ? "won" : "lost", meta, {shares: p.shares, price: won, amount: pay, pnl});
      n++; if (meta.cp) continue;
      if (pay > 0) await ctx.alert(env, p.uid, "Prediction won", `${String(meta.q || "").slice(0, 70)} · You won ${pay} USDT`, "ok", "#/predict/portfolio");
      else await notify(db, p.uid, "Prediction lost", `${String(meta.q || "").slice(0, 70)} · Position expired at $0`, "bad", "#/predict/portfolio");
    }
    return n;
  }
  async function predictCron(env, minute){
    const db = env.DB;
    /* resolved markets: 3 markets per minute, least recently checked first */
    const rows = (await db.prepare("SELECT x.mid FROM (SELECT mid FROM pm_pos UNION SELECT mid FROM pm_ord) x LEFT JOIN pm_mkt k ON k.mid = x.mid ORDER BY COALESCE(k.chk, 0) LIMIT 3").all()).results;
    if (rows.length){
      await db.batch(rows.map(r => db.prepare("INSERT OR REPLACE INTO pm_mkt (mid, chk) VALUES (?, ?)").bind(r.mid, now())));   /* one round trip */
      const ms = await getJ(`${GAMMA}/markets?closed=true&limit=10&` + rows.map(r => "id=" + r.mid).join("&")).catch(() => []);
      for (const raw of ms || []){
        if (!raw.closed) continue; const pr = J(raw.outcomePrices).map(Number); if (pr.length !== 2) continue;
        if (!(pr.some(v => v >= .99) || pr.every(v => v === .5))) continue;
        await settleMarket(db, ctx, env, String(raw.id), pr);
      }
    }
    /* resting limit orders: every 3rd minute, up to 6 orders */
    if (minute % 3 === 0){
      const os = (await db.prepare("SELECT * FROM pm_ord ORDER BY t LIMIT 6").all()).results;
      for (const o of os){ try { const m = await market(o.token), B = await book(m, m.oi); await fillOrder(db, o, B); } catch {} }
    }
  }

  /* ================= Money Game ================= */
  const CARS = ["red", "blue", "yellow"];
  const rcCfg = async db => {
    const a = Object.assign({enabled: true, minBet: 1, maxBet: 1000, odds2: 1.9, odds3: 2.5, playerWinPct: null}, (await gcfg(db, "nt_admin")).racer || {});
    const num = (v, d) => isFinite(+v) && +v > 0 ? +v : d, pc = v => v === null || v === undefined || v === "" || !isFinite(+v) ? null : Math.max(0, Math.min(100, +v));
    /* v9.3 separate win % for 2P and 3P (winPct2 / winPct3); an old single playerWinPct is used for both until the admin saves again */
    const w2 = "winPct2" in a ? pc(a.winPct2) : pc(a.playerWinPct), w3 = "winPct3" in a ? pc(a.winPct3) : pc(a.playerWinPct);
    return {enabled: a.enabled !== false, minBet: num(a.minBet, 1), maxBet: num(a.maxBet, 1000), odds: {2: num(a.odds2, 1.9), 3: num(a.odds3, 2.5)},
      winPct: {2: w2, 3: w3}, playerWinPct: w3, mode: "real", wallet: "games"};
  };
  /* v9.3 per-user win % for 2P and 3P (pct2 / pct3); the old single pct is used for both until the admin saves again */
  let RCU = false;
  async function rcuCols(db){ if (RCU) return; for (const k of ["pct2", "pct3"]) try { await db.prepare(`ALTER TABLE rc_user ADD COLUMN ${k} REAL`).run(); } catch {} RCU = true; }
  const pad3 = n => "#" + String(n).padStart(3, "0");
  const betOut = b => ({id: pad3(b.no), raceId: pad3(b.no), car: b.car, cars: b.cars, amount: b.amount, mult: b.mult, win: !!b.win, payout: b.payout, mode: "real", t: b.done || b.t, drive: b.drive, rank: b.rank || (b.win ? 1 : null)});
  const raceOut = b => ({id: pad3(b.no), winner: b.target, cars: b.cars, dur: b.len, t: b.done || b.t, fin: b.fin, car: b.car});
  async function rcSettle(db, env, b, rank, fin){
    if (b.room){ await rmStart(db, env, b.room, true); b = await db.prepare("SELECT * FROM rc_bet WHERE id = ?").bind(b.id).first(); if (!b || b.status !== "open") return null; }   /* v8.3: matched room result first */
    const win = b.target === b.car, payout = win ? r2(b.amount * b.mult) : 0;
    /* v8.5.3 result + payout in one batch: a win is paid exactly once */
    const done = await atomicMove(db, db.prepare("UPDATE rc_bet SET status = 'done', win = ?, payout = ?, rank = ?, fin = ?, done = ? WHERE id = ? AND status = 'open'").bind(win ? 1 : 0, payout, rank || (win ? 1 : 2), fin || null, now(), b.id),
      [{uid: b.uid, w: "games", amt: payout, kind: "game_win", ref: b.id, note: "Money Game win"}]);
    if (!done) return null;
    if (win) await db.prepare("INSERT INTO act_tot (uid, p, v, f, n, w) VALUES (?, 'game', 0, 0, 0, 1) ON CONFLICT(uid, p) DO UPDATE SET w = w + 1").bind(b.uid).run();
    if (win && payout >= 100) await ctx.alert(env, b.uid, "Big win in Money Game", `You won ${payout} USDT (${b.mult}x)`, "ok", "#/racer");
    return Object.assign({}, b, {status: "done", win: win ? 1 : 0, payout, rank: rank || (win ? 1 : 2), fin: fin || null, done: now()});
  }
  async function rcOrphan(db, env, uid){
    const o = (await db.prepare("SELECT * FROM rc_bet WHERE uid = ? AND status = 'open' ORDER BY t").bind(uid).all()).results;
    for (const b of o) if (now() - b.t > (b.len + 180) * 1000) await rcSettle(db, env, b, null, null);
  }
  const rcPending = async (db, uid) => { const b = await db.prepare("SELECT * FROM rc_bet WHERE uid = ? AND status = 'open' ORDER BY t DESC LIMIT 1").bind(uid).first();
    return b ? {betId: pad3(b.no), raceId: pad3(b.no), no: b.no, car: b.car, cars: b.cars, field: P(b.field, []), amount: b.amount, mult: b.mult, drive: b.drive, target: b.target, mode: "real", len: b.len, t: b.t} : null; };
  /* ---------- v8.3 matchmaking (Play / Manual Drive only, Demo and Real kept apart) ----------
     Players who start a Play race with the same amount, the same car count (2P / 3P) and the same account type
     within 5 seconds of each other race together in one room. Each player gets their own car colour; empty seats are bots.
     Rooms: rc_room(id, mode, cars, amount, len, t0, st 0=waiting 1=started, seats JSON [{k, car, pid, bet}], target, v).
     A matched room (2+ players) has a fair result picked by the server (crypto RNG, every car the same chance);
     a single player keeps the normal solo result. The race starts 10 s after the room opened. */
  const RM_JOIN = 5000, RM_START = 10000;
  let RM_T = false;
  async function rmTable(db){
    if (RM_T) return;
    await db.prepare("CREATE TABLE IF NOT EXISTS rc_room (id TEXT PRIMARY KEY, mode TEXT NOT NULL, cars INTEGER NOT NULL, amount REAL NOT NULL, len INTEGER NOT NULL, t0 INTEGER NOT NULL, st INTEGER NOT NULL DEFAULT 0, seats TEXT NOT NULL, target TEXT, v INTEGER NOT NULL DEFAULT 0)").run();
    await db.prepare("CREATE INDEX IF NOT EXISTS rc_room_q ON rc_room(mode, cars, amount, st, t0)").run();
    try { await db.prepare("ALTER TABLE rc_bet ADD COLUMN room TEXT").run(); } catch {}
    RM_T = true;
  }
  const pidOf = (body, me) => { const d = String(body.pid || "").replace(/\D/g, "").slice(-10); return d.length >= 4 ? d : String(parseInt(String(me.id).replace(/[^0-9a-f]/gi, "").slice(-8) || "0", 16) % 1e10).padStart(10, "0"); };
  /* public view of a room for one player (other players only show a masked id) */
  function rmView(r, uid){
    const seats = P(r.seats, []), me = seats.find(x => x.k === uid), humans = seats.length;
    const used = seats.map(x => x.car), bots = CARS.filter(k => !used.includes(k)).slice(0, Math.max(0, r.cars - humans));
    const slots = seats.map((x, i) => ({slot_index: i, car: x.car, uid: x.k === uid ? "me" : "p" + i, masked_id: x.pid, is_bot: false, me: x.k === uid}))
      .concat(bots.map((k, i) => ({slot_index: humans + i, car: k, uid: null, masked_id: null, is_bot: true})));
    return {room_id: r.id, mode: r.mode, cars: r.cars, amount: r.amount, joined_count: humans, slots, assigned_car: me ? me.car : null,
      remaining_sec: Math.max(0, (r.t0 + RM_START - now()) / 1000), started: r.st === 1, winner_car: r.st === 1 && humans >= 2 ? r.target : null, race_duration_sec: r.len};
  }
  /* join an open room with the same settings, or open a new one */
  async function rmJoin(db, me, o){
    await rmTable(db);
    const t = now(), want = CARS.includes(o.car) ? o.car : "red";
    const open = (await db.prepare("SELECT * FROM rc_room WHERE mode = ? AND cars = ? AND amount = ? AND st = 0 AND t0 > ? ORDER BY t0 LIMIT 6").bind(o.mode, o.cars, o.amount, t - RM_JOIN).all()).results;
    for (const r of open){
      const seats = P(r.seats, []); if (seats.length >= r.cars || seats.some(x => x.k === me.id)) continue;
      const used = seats.map(x => x.car), car = used.includes(want) ? CARS.find(k => !used.includes(k)) : want;
      const ns = seats.concat([{k: me.id, car, pid: o.pid, bet: o.bet || null}]);
      const up = await db.prepare("UPDATE rc_room SET seats = ?, v = v + 1 WHERE id = ? AND v = ? AND st = 0").bind(JSON.stringify(ns), r.id, r.v).run();
      if (up.meta.changes) return Object.assign({}, r, {seats: JSON.stringify(ns), v: r.v + 1});
    }
    const r = {id: "R" + uid6(), mode: o.mode, cars: o.cars, amount: o.amount, len: o.len, t0: t, st: 0, seats: JSON.stringify([{k: me.id, car: want, pid: o.pid, bet: o.bet || null}]), target: null, v: 0};
    await db.prepare("INSERT INTO rc_room (id, mode, cars, amount, len, t0, st, seats, target, v) VALUES (?, ?, ?, ?, ?, ?, 0, ?, NULL, 0)").bind(r.id, r.mode, r.cars, r.amount, r.len, r.t0, r.seats).run();
    return r;
  }
  /* close the room once the join window is over (or it is full) and fix the result for everyone in it */
  async function rmStart(db, env, id, force){
    let r = await db.prepare("SELECT * FROM rc_room WHERE id = ?").bind(id).first(); if (!r) return null;
    if (r.st === 1) return r;
    const seats = P(r.seats, []); if (!force && now() < r.t0 + RM_JOIN && seats.length < r.cars) return r;
    const used = seats.map(x => x.car), field = used.concat(CARS.filter(k => !used.includes(k))).slice(0, r.cars);
    const target = seats.length >= 2 ? field[Math.floor(rnd() * field.length)] : null;
    const up = await db.prepare("UPDATE rc_room SET st = 1, target = ?, v = v + 1 WHERE id = ? AND st = 0 AND v = ?").bind(target, id, r.v).run();
    if (!up.meta.changes) return db.prepare("SELECT * FROM rc_room WHERE id = ?").bind(id).first();
    if (r.mode === "real") for (const x of seats) if (x.bet){
      /* matched Real bets follow the room result; a single player keeps the solo result from racer/bet */
      if (target) await db.prepare("UPDATE rc_bet SET target = ?, field = ?, car = ?, len = ? WHERE id = ? AND status = 'open'").bind(target, JSON.stringify(field), x.car, r.len, x.bet).run();
      else await db.prepare("UPDATE rc_bet SET car = ?, len = ? WHERE id = ? AND status = 'open'").bind(x.car, r.len, x.bet).run();
    }
    return Object.assign({}, r, {st: 1, target});
  }
  ctx.__rm = {rmStart};
  /* Demo Play: join a Demo room (no money on the server; the Demo wallet stays on the device) */
  R["racer/join"] = async ({db, body, me}) => {
    await limit(db, "rcj:" + me.id, 60, 60e3);
    const c = await rcCfg(db); if (!c.enabled) throw new E("Money Game is under maintenance");
    const amount = r2(body.amount), cars = +body.cars === 2 ? 2 : 3;
    if (!(amount >= c.minBet && amount <= c.maxBet)) throw new E(`Bet must be ${c.minBet}–${c.maxBet} USDT`);
    const r = await rmJoin(db, me, {mode: "demo", cars, amount, car: body.car, len: Math.max(10, Math.min(300, +body.len || 60)), pid: pidOf(body, me)});
    return {room: rmView(r, me.id)};
  };
  /* poll a room; start:true closes it when the join window is over */
  R["racer/room"] = async ({db, body, me, env}) => {
    await rmTable(db);
    let r = await db.prepare("SELECT * FROM rc_room WHERE id = ?").bind(String(body.id || "")).first();
    if (!r || !P(r.seats, []).some(x => x.k === me.id)) throw new E("Room not found", 404);
    if (r.st === 0 && (body.start || now() >= r.t0 + RM_JOIN)) r = await rmStart(db, env, r.id);
    const v = rmView(r, me.id);
    if (r.st === 1 && !v.winner_car && r.mode === "real"){   /* single player in a Real room: the solo result fixed at bet time */
      const mine = P(r.seats, []).find(x => x.k === me.id), b = mine && mine.bet ? await db.prepare("SELECT target FROM rc_bet WHERE id = ?").bind(mine.bet).first() : null;
      if (b) v.winner_car = b.target;
    }
    return {room: v};
  };
  /* v8.9.2 the house win % stays on the server (users don't see it) */
  const pubRc = c => { const o = Object.assign({}, c); delete o.playerWinPct; delete o.winPct; return o; };
  R["racer/config"] = async ({db}) => pubRc(await rcCfg(db));
  R["racer/state"] = async ({db, body, me, env}) => {
    if (body.boot){ for (const b of (await db.prepare("SELECT * FROM rc_bet WHERE uid = ? AND status = 'open'").bind(me.id).all()).results) await rcSettle(db, env, b, null, null); } else await rcOrphan(db, env, me.id);
    const u = await db.prepare("SELECT seq FROM rc_user WHERE uid = ?").bind(me.id).first(), seq = u ? u.seq : 0;
    return {balance: (await balances(db, me.id)).games, mode: "real", config: pubRc(await rcCfg(db)), seeded: true, pending: await rcPending(db, me.id), seq, raceSeq: seq};
  };
  R["racer/bet"] = async ({db, body, me, env}) => {
    real(me); const c = await rcCfg(db); if (!c.enabled) throw new E("Money Game is under maintenance");
    await limit(db, "rc:" + me.id, 120, 60e3);
    await rmTable(db);
    const amount = r2(body.amount), cars = +body.cars === 2 ? 2 : 3; let car = CARS.includes(body.car) ? body.car : "red";
    if (!(amount >= c.minBet && amount <= c.maxBet)) throw new E(`Bet must be ${c.minBet}–${c.maxBet} USDT`);
    await rcOrphan(db, env, me.id);
    if (await db.prepare("SELECT 1 FROM rc_bet WHERE uid = ? AND status = 'open'").bind(me.id).first()) throw new E("Finish your current race first");
    if ((await balances(db, me.id)).games + 1e-9 < amount) throw new E("Insufficient balance");
    /* v8.3: Play (Manual Drive) joins a room with players who bet the same amount in the same mode; Car Bet never matches */
    const id = "rb" + uid6(), len = Math.max(10, Math.min(300, +body.len || 60)); let room = null;
    if (body.drive === "manual"){ try { room = await rmJoin(db, me, {mode: "real", cars, amount, car, len, pid: pidOf(body, me), bet: id}); } catch (e) { console.log("rmJoin", e && e.message); } }
    if (room){ const s0 = P(room.seats, []).find(x => x.k === me.id); if (s0) car = s0.car; }
    let field = Array.isArray(body.field) ? body.field.filter(k => CARS.includes(k)) : [];
    if (field.length !== cars || !field.includes(car)) field = [car].concat(CARS.filter(k => k !== car)).slice(0, cars);
    /* the SERVER decides now: per-user win % > global win % > fair odds (crypto RNG) */
    await rcuCols(db); const ur = await db.prepare("SELECT * FROM rc_user WHERE uid = ?").bind(me.id).first(), upc = ur ? (ur["pct" + cars] != null ? ur["pct" + cars] : ur.pct) : null;
    const pct = upc != null ? +upc : c.winPct[cars], others = field.filter(k => k !== car);
    const target = pct != null ? (rnd() * 100 < pct ? car : others[Math.floor(rnd() * others.length)]) : field[Math.floor(rnd() * field.length)];
    await db.prepare("INSERT INTO rc_user (uid, seq) VALUES (?, 1) ON CONFLICT(uid) DO UPDATE SET seq = seq + 1").bind(me.id).run();
    const no = (await db.prepare("SELECT seq FROM rc_user WHERE uid = ?").bind(me.id).first()).seq, mult = c.odds[cars];
    /* v8.5.4 stake + bet record in one batch (no stake taken without a bet, no bet without a stake); one open bet per user */
    await atomicMove(db, [db.prepare("INSERT INTO rc_bet (id, uid, no, car, cars, field, amount, mult, drive, target, len, status, t, room) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ? WHERE NOT EXISTS (SELECT 1 FROM rc_bet WHERE uid = ? AND status = 'open')")
      .bind(id, me.id, no, car, cars, JSON.stringify(field), amount, mult, body.drive === "manual" ? "manual" : "auto", target, room ? room.len : len, now(), room ? room.id : null, me.id)],
      [{uid: me.id, w: "games", amt: -amount, kind: "game_bet", ref: id, note: "Money Game bet"}]) || (() => { throw new E("Finish your current race first"); })();
    await recordActivity(db, me.id, "game", amount, 0, 1, 0);   /* v8.3: Money Game pays no referral commission */
    return {betId: pad3(no), raceId: pad3(no), no, raceNo: no, car, cars, amount, mult, target: room ? null : target, balance: (await balances(db, me.id)).games, room: room ? rmView(room, me.id) : null};
  };
  R["racer/settle"] = async ({db, body, me, env}) => {
    const m = /^#(\d{3,})$/.exec(String(body.betId || "")); if (!m) throw new E("Bet not found");
    const b = await db.prepare("SELECT * FROM rc_bet WHERE uid = ? AND no = ?").bind(me.id, +m[1]).first(); if (!b) throw new E("Bet not found");
    let done = b;
    if (b.status === "open"){ const s = await rcSettle(db, env, b, +body.rank || null, +body.fin || null); if (s) done = s; else done = await db.prepare("SELECT * FROM rc_bet WHERE id = ?").bind(b.id).first(); }   /* the client winner is ignored */
    return {betId: pad3(b.no), win: !!done.win, payout: done.payout, mult: done.mult, balance: (await balances(db, me.id)).games, bet: betOut(done), race: raceOut(done), already: b.status !== "open"};
  };
  R["racer/history"] = async ({db, body, me}) => {
    const n = Math.max(1, Math.min(300, +(body && body.limit) || 100));
    const bs = (await db.prepare("SELECT * FROM rc_bet WHERE uid = ? AND status = 'done' ORDER BY t DESC LIMIT ?").bind(me.id, n).all()).results;
    const tx = (await db.prepare("SELECT amt, kind, note, t FROM ledger WHERE uid = ? AND w = 'games' AND kind IN ('transfer_in','transfer_out') ORDER BY id DESC LIMIT ?").bind(me.id, n).all()).results
      .map(x => ({type: x.kind === "transfer_in" ? "in" : "out", amt: Math.abs(x.amt) / 1e6, t: x.t, from: x.kind === "transfer_in" ? String(x.note).replace("From ", "") : "games", to: x.kind === "transfer_in" ? "games" : String(x.note).replace("To ", "")}));
    return {bets: bs.map(betOut), races: bs.map(raceOut), tx, balance: (await balances(db, me.id)).games};
  };
  /* admin: per-user win % (null = follow the global setting) */
  R["admin/racer"] = async ({db, body, me}) => {
    adm(me); const uid = String(body.uid || "");
    if (!(await db.prepare("SELECT 1 FROM users WHERE id = ?").bind(uid).first())) throw new E("User not found", 404);
    await rcuCols(db);
    const rd = v => { if (v === null || v === "" || v === undefined) return null; const n = +v; if (!isFinite(n) || n < 0 || n > 100) throw new E("Win % must be 0-100"); return n; };
    if (body.set){
      /* v9.3: pct2 / pct3 separately; an old client sending only pct sets both */
      const p2 = rd("pct2" in body ? body.pct2 : body.pct), p3 = rd("pct3" in body ? body.pct3 : body.pct);
      await db.prepare("INSERT INTO rc_user (uid, seq, pct, pct2, pct3) VALUES (?, 0, NULL, ?, ?) ON CONFLICT(uid) DO UPDATE SET pct = NULL, pct2 = excluded.pct2, pct3 = excluded.pct3").bind(uid, p2, p3).run();
    }
    const u0 = await db.prepare("SELECT * FROM rc_user WHERE uid = ?").bind(uid).first();
    const u = u0 ? {pct2: u0.pct2 != null ? u0.pct2 : u0.pct, pct3: u0.pct3 != null ? u0.pct3 : u0.pct} : null;
    const s = await db.prepare("SELECT COUNT(*) n, COALESCE(SUM(amount), 0) w, COALESCE(SUM(payout), 0) p, COALESCE(SUM(win), 0) wins FROM rc_bet WHERE uid = ? AND status = 'done'").bind(uid).first();
    return {pct2: u ? u.pct2 : null, pct3: u ? u.pct3 : null, global: (await rcCfg(db)).winPct, bets: s.n, wagered: r2(s.w), paid: r2(s.p), wins: s.wins};
  };

  /* ================= Earn ================= */
  const EARN_COINS = ["BTC", "ETH", "SOL", "USDT"], TERMS = [30, 60, 90, 120];
  const EARN_FLEX = {BTC: 5.40, ETH: 16.80, SOL: 36.00, USDT: 48.00}, EARN_LM = {30: 1.35, 60: 1.5, 90: 1.65, 120: 1.8};   /* v8.7: rates doubled (2x) */
  /* v8.7 admin override: nt_admin.earn.apr[coin][0 | 30 | 60 | 90 | 120] = % per year (Admin -> Trading -> Earn). Missing / invalid = default. */
  const eApr = (c, d, adm) => { const o = adm && adm.earn && adm.earn.apr && adm.earn.apr[c], v = o && o[d || 0]; if (v != null && v !== "" && isFinite(+v) && +v >= 0 && +v <= 500) return +v / 100; return (d ? Math.round(EARN_FLEX[c] * EARN_LM[d] * 100) / 100 : EARN_FLEX[c]) / 100; };
  const eDp = c => c === "BTC" ? 6 : c === "ETH" ? 5 : c === "SOL" ? 3 : 2;
  const eFloor = (v, c) => { const k = Math.pow(10, eDp(c)); return Math.floor(v * k + 1e-9) / k; };
  const PC = new Map();
  async function price(coin){
    if (coin === "USDT") return 1;
    const c = PC.get(coin); if (c && now() - c.t < 20000) return c.v;
    let v = 0;
    for (const u of [`https://data-api.binance.vision/api/v3/ticker/price?symbol=${coin}USDT`, `https://api.binance.com/api/v3/ticker/price?symbol=${coin}USDT`, `https://api.binance.us/api/v3/ticker/price?symbol=${coin}USDT`]){
      try { v = +(await getJ(u, {}, 4000)).price; if (v > 0) break; } catch {}
    }
    if (!(v > 0)) throw new E("Price unavailable. Try again shortly."); PC.set(coin, {t: now(), v}); return v;
  }
  const epOut = p => Object.assign({id: p.id, coin: p.coin, apr: p.apr, amount: p.amount, qty: p.qty, start: p.start, last: p.last, auto: !!p.auto}, p.flex ? {flex: true, days: 36500} : {days: p.days});
  async function earnState(db, uid){
    const ps = (await db.prepare("SELECT * FROM earn_pos WHERE uid = ? ORDER BY start").bind(uid).all()).results, u = await db.prepare("SELECT * FROM earn_user WHERE uid = ?").bind(uid).first();
    return {locked: ps.map(epOut), flexInt: u ? u.flexint : 0, lockedInt: u ? u.lockedint : 0, balance: (await balances(db, uid)).earn};
  }
  const addInt = (db, uid, flex, v) => db.prepare(`INSERT INTO earn_user (uid, ${flex ? "flexint" : "lockedint"}) VALUES (?, ?) ON CONFLICT(uid) DO UPDATE SET ${flex ? "flexint = flexint" : "lockedint = lockedint"} + excluded.${flex ? "flexint" : "lockedint"}`).bind(uid, v).run();
  /* v8.2: interest only for full 24 h periods. A day that is not finished (less than 24 h) earns nothing. */
  const accOf = (p, t = now()) => p.amount * p.apr * Math.floor(Math.max(0, Math.min(t, p.flex ? Infinity : p.start + p.days * DAY) - p.last) / DAY) * DAY / YR;
  /* v9.4 Earn has moved to VIP Plans: state is empty (the user's old positions are refunded first), new subscriptions are refused */
  R["earn/state"] = async ({db, me}) => { if (!MIG_DONE) try { await earnRefundUser(db, me.id); } catch {} const st = await earnState(db, me.id); return Object.assign(st, {locked: [], moved: true}); };
  R["earn/sub"] = async ({db, body, me}) => {
    throw new E("Earn has moved to VIP Plans. Open VIP Plans to invest.");
    real(me); const coin = String(body.coin || ""), d = +body.days || 0;
    if (!EARN_COINS.includes(coin)) throw new E("Choose a coin"); if (d && !TERMS.includes(d)) throw new E("Choose a term");
    const usd = r2(+body.usd), min = d ? 10 : 1; if (!(usd >= min)) throw new E(`Minimum subscription is ${min} USDT.`);
    const px = await price(coin), qty = eFloor(usd / px, coin); if (!(qty > 0)) throw new E("Enter a valid amount.");
    const id = "e" + uid6(), t = now();
    /* v8.5.3 payment + position in one batch */
    if (!(await atomicMove(db, db.prepare("INSERT INTO earn_pos (id, uid, coin, days, flex, apr, amount, qty, start, last, auto) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").bind(id, me.id, coin, d || 36500, d ? 0 : 1, eApr(coin, d, await gcfg(db, "nt_admin")), usd, qty, t, t, body.auto ? 1 : 0),
      [{uid: me.id, w: "earn", amt: -usd, kind: "earn_sub", ref: coin, note: `Earn ${coin} ${d ? d + "D Locked" : "Flexible"}`}]))) throw new E("Busy, please try again.", 409);
    /* v8.5.4 Staking volume for Rewards is counted when a Locked position finishes (earnCron), not at subscribe: subscribe + redeem can't farm rewards */
    return Object.assign(await earnState(db, me.id), {id, qty});
  };
  R["earn/redeem"] = async ({db, body, me}) => {
    const p = await db.prepare("SELECT * FROM earn_pos WHERE id = ? AND uid = ?").bind(String(body.id || ""), me.id).first(); if (!p) throw new E("Position not found");
    const early = !p.flex; if (early && now() >= p.start + p.days * DAY) throw new E("This position has matured and is being paid out");
    /* v8.5.4 Locked early redemption (like Binance): no interest. Interest already paid for it is taken back from the principal */
    let acc = early ? 0 : r2(accOf(p)), back = p.amount, lost = 0;
    if (early){
      const days = Math.max(0, Math.floor((p.last - p.start) / DAY));
      if (p.auto) back = p.amount / Math.pow(1 + p.apr * DAY / YR, days);
      else { const g = await db.prepare("SELECT COALESCE(SUM(amt), 0) s FROM ledger WHERE uid = ? AND ref = ? AND kind = 'earn_interest'").bind(me.id, p.id).first(); back = p.amount - (g ? g.s : 0) / 1e6; }
      back = Math.max(0, Math.floor(back * 1e6) / 1e6); lost = r2(p.amount - back);
    }
    if (!(await atomicMove(db, db.prepare("DELETE FROM earn_pos WHERE id = ? AND last = ?").bind(p.id, p.last),
      [{uid: me.id, w: "earn", amt: r6(back + acc), kind: early ? "earn_early" : "earn_redeem", ref: p.id, note: early ? "Early redemption (interest returned)" : "Redemption"}]))) throw new E("Position not found");
    if (acc > 0) await addInt(db, me.id, true, acc);
    return Object.assign(await earnState(db, me.id), {amount: r6(back + acc), interest: acc, lost});
  };
  async function earnCron(env){
    const db = env.DB, t = now();
    const rows = (await db.prepare("SELECT * FROM earn_pos WHERE last <= ? OR (flex = 0 AND start + days * 86400000 <= ?) ORDER BY last LIMIT 15").bind(t - DAY, t).all()).results;
    const sum = new Map(), mat = [];
    for (const p of rows){
      const end = p.flex ? Infinity : p.start + p.days * DAY; let last = p.last, amount = p.amount, qty = p.qty, got = 0, n = 0;
      const pay = int => { int = r6(int); if (int <= 0) return; got += int; if (p.auto){ const old = amount; amount = r6(old + int); if (qty && old > 0) qty = qty * amount / old; } };
      for (let b = last + DAY; b <= Math.min(t, end) && n < 800; b += DAY, n++){ pay(amount * p.apr * DAY / YR); last = b; }   /* v8.2: full 24 h periods from the start */
      const matured = !p.flex && t >= end;
      if (matured) pay(amount * p.apr * Math.max(0, end - last) / YR);
      /* v8.5.3 position update + interest + principal in one batch: paid exactly once per period */
      const st = matured ? db.prepare("DELETE FROM earn_pos WHERE id = ? AND last = ?").bind(p.id, p.last)
        : db.prepare("UPDATE earn_pos SET amount = ?, qty = ?, last = ? WHERE id = ? AND last = ?").bind(amount, qty, last, p.id, p.last);
      const mv = [];
      if (got > 0 && !p.auto) mv.push({uid: p.uid, w: "funding", amt: r6(got), kind: "earn_interest", ref: p.id, note: `Earn interest · ${p.coin}${p.flex ? " Flexible" : " " + p.days + "D"}`});
      if (matured) mv.push({uid: p.uid, w: "earn", amt: amount, kind: "earn_maturity", ref: p.id, note: "Earn maturity"});
      if (!(await atomicMove(db, st, mv))) continue;
      if (got > 0){ await addInt(db, p.uid, !!p.flex, got); if (!p.auto) sum.set(p.uid, (sum.get(p.uid) || 0) + got); }
      if (matured){ mat.push([p.uid, p.days, p.coin, amount]); try { await recordActivity(db, p.uid, "earn", amount, 0, 1, amount); } catch {} }
    }
    for (const [uid, v] of sum) await notify(db, uid, "Earn interest credited", `${r2(v)} USDT daily interest was credited to your Funding wallet`, "ok", "#/earn");
    for (const [uid, d, c, a] of mat) await ctx.alert(env, uid, "Earn position matured", `${d}D Locked ${c}: ${r2(a)} USDT principal returned to your Earn wallet`, "ok", "#/earn");
  }

  /* ================= Rewards ================= */
  const TASKS = [
    {id: "fut", m: "fut", per: 100, amt: 1, cap: 20, kind: "cash", w: "futures"}, {id: "spot", m: "spot", per: 500, amt: 1, cap: 10, kind: "cash", w: "spot"},
    {id: "cfd", m: "cfd", per: 1000, amt: 1, cap: 10, kind: "bonus", w: "cfd"}, {id: "opt", m: "opt", per: 100, amt: 1, cap: 10, kind: "bonus", w: "options"},
    {id: "bin", m: "bin", per: 100, amt: 1, cap: 10, kind: "bonus", w: "binary"}, {id: "pred", m: "pred", per: 100, amt: 1, cap: 10, kind: "bonus", w: "predict"},
    {id: "race", m: "races", per: 5, amt: 1, cap: 5, kind: "bonus", w: "games"}, {id: "win", m: "wins", per: 3, amt: 2, cap: 6, kind: "bonus", w: "games"},
    {id: "stake", type: "once", m: "stake1", per: 50, amt: 2, kind: "cash", w: "spot"}, {id: "stake5", type: "once", m: "stakeT", per: 500, amt: 5, kind: "cash", w: "spot"},
    {id: "copy1", type: "once", m: "copyD", per: 1, amt: 0.5, kind: "bonus", w: "futures"}, {id: "copy5", type: "once", m: "copyD", per: 5, amt: 2, kind: "bonus", w: "futures"},
    {id: "ref1", type: "once", m: "valid", per: 1, amt: 5, kind: "cash", w: "spot"}, {id: "ref5", type: "once", m: "valid", per: 5, amt: 30, kind: "cash", w: "spot"}];
  const BW = ["futures", "binary", "options", "cfd", "predict", "games"];
  const VOL_M = new Set(["fut", "spot", "cfd", "opt", "bin", "pred"]), VOL_T = TASKS.filter(t => t.type !== "once" && VOL_M.has(t.m)).map(t => t.id);
  const WN = {spot: "Spot", funding: "Funding", futures: "Futures", binary: "Up / Down", options: "Options", earn: "Earn", games: "Money Game", predict: "Prediction", cfd: "CFD Trade"};
  async function rwCfg(db){
    const c = await gcfg(db, "nt_adm_rw"), out = {on: c.on !== false, t: {}};
    TASKS.forEach(t => { const o = (c.t && c.t[t.id]) || {}; out.t[t.id] = {on: o.on !== false, amt: +o.amt > 0 ? +o.amt : t.amt, per: +o.per > 0 ? +o.per : t.per, cap: o.cap != null && +o.cap >= 0 ? +o.cap : (t.cap || 0), kind: o.kind === "cash" || o.kind === "bonus" ? o.kind : t.kind}; });
    return out;
  }
  async function myTotals(db, uid){
    const tot = {}; (await db.prepare("SELECT p, v, f, n, w FROM act_tot WHERE uid = ?").bind(uid).all()).results.forEach(a => { tot[a.p] = {v: a.v, f: a.f, n: a.n, w: a.w}; });
    /* v8.3.1: AI copy days = longest single copy (running or closed) on the server copy engine */
    try { await cpTable(db); let ms = 0, t = now();
      for (const r of (await db.prepare("SELECT v FROM cp_pos WHERE uid = ?").bind(uid).all()).results){ const c = P(r.v, {}); if (+c.since > 0) ms = Math.max(ms, (+c.end || t) - +c.since); }
      tot.copy = {v: 0, f: 0, n: 0, w: 0, d: Math.floor(ms / 864e5)}; } catch {}
    return tot;
  }
  async function rwState(db, me){
    const uid = me.id, tot = await myTotals(db, uid), rc = await refCfg(db), code = codeOf(me) || String(P(me.extra, {}).code || "").toUpperCase();
    const fr = code ? await friends(db, code, uid) : [], valid = fr.filter(f => isValid(f, rc)).length;
    const claims = (await db.prepare("SELECT id, units, t FROM rw_claim WHERE uid = ?").bind(uid).all()).results;
    const dkey = new Date().toISOString().slice(0, 10), days = (await db.prepare("SELECT id, amt FROM rw_day WHERE uid = ? AND d = ?").bind(uid, dkey).all()).results;
    const log = (await db.prepare("SELECT t, tid, amt, kind, w FROM rw_log WHERE uid = ? ORDER BY id DESC LIMIT 80").bind(uid).all()).results.map(x => ({t: x.t, id: x.tid, amt: x.amt, kind: x.kind, w: x.w}));
    const bal = await balances(db, uid), bonus = {};
    for (const b of (await db.prepare("SELECT w, b FROM rw_bonus WHERE uid = ?").bind(uid).all()).results){
      const e = Math.min(b.b, bal[b.w] || 0); if (!(e > .004)) continue;
      const g = await db.prepare("SELECT t FROM tkv WHERE k = ?").bind(`bx:${uid}:${b.w}`).first().catch(() => null);
      bonus[b.w] = {b: r2(e), f0: null, x: 0, exp: g ? g.t : 0, rule: b.w === "futures" ? "BTCUSDT only · max 5x" : ""}; }
    const cm = {}, by = {}; const mine = (await db.prepare("SELECT aid, earned, paid FROM ref_comm WHERE code = ?").bind(code || "-").all()).results;
    if (code) cm[code] = {earned: r6(mine.reduce((a, x) => a + x.earned, 0)), paid: r6(mine.reduce((a, x) => a + x.paid, 0)), by: Object.fromEntries(mine.map(x => [x.aid, x.earned]))};
    fr.forEach(f => { by[f.id] = {vol: f.vol, fee: f.fee, dep: f.dep, p: f.p, t: f.createdAt}; });
    const sum = (await db.prepare("SELECT kind, SUM(amt) s FROM rw_log WHERE uid = ? GROUP BY kind").bind(uid).all()).results, sm = {cash: 0, bonus: 0}; sum.forEach(x => { sm[x.kind] = r2(x.s); });
    return {tot, by, comm: cm, refs: fr.map(f => ({id: f.id, name: f.name, createdAt: f.createdAt})), valid,
      rx: {claimed: Object.fromEntries(claims.map(c => [c.id, TASKS.find(t => t.id === c.id && t.type === "once") ? c.t : c.units])), day: {d: dkey, amt: Object.fromEntries(days.map(x => [x.id, x.amt]))}, log, sum: sm}, bonus, balances: bal};
  }
  function metric(m, tot, valid){
    const t = tot;
    switch (m){
      case "races": return (t.game && t.game.n) || 0; case "wins": return (t.game && t.game.w) || 0;
      case "stake1": return (t.earn && t.earn.w) || 0; case "stakeT": return (t.earn && t.earn.v) || 0;
      case "copyD": return (t.copy && t.copy.d) || 0;
      case "valid": return valid; default: return (t[m] && t[m].v) || 0;
    }
  }
  R["rewards/state"] = async ({db, me}) => rwState(db, me);
  /* v8.6: referral dashboard for the signed-in referrer only: totals, daily payouts, own friends (nickname only, never the email) */
  R["rewards/refstats"] = async ({db, me}) => {
    const uid = me.id, code = codeOf(me) || String(P(me.extra, {}).code || "").toUpperCase(), rc = await refCfg(db);
    if (!code) return {code: "", totals: {earned: 0, paid: 0, pending: 0}, pays: [], friends: []};
    await refPayTable(db);
    const fr = await friends(db, code, uid), mine = (await db.prepare("SELECT earned, paid FROM ref_comm WHERE code = ?").bind(code).all()).results;
    const earned = r6(mine.reduce((a, x) => a + x.earned, 0)), paid = r6(mine.reduce((a, x) => a + x.paid, 0));
    const pays = (await db.prepare("SELECT d, amt, t FROM ref_pay WHERE code = ? ORDER BY d DESC LIMIT 60").bind(code).all()).results;
    const valid = fr.filter(f => isValid(f, rc)).length;
    return {code, totals: {earned, paid, pending: Math.max(0, r6(earned - paid))}, pays, valid, need: rc.need, base: rc.base, boost: rc.boost, nextPayUtc: "00:00",
      friends: fr.map(f => ({name: (n => n.length > 3 ? n.slice(0, 2) + "***" : n)(String(f.name || "Friend")),   /* v8.9.2 friends' names shortened */ joined: f.createdAt, dep: f.dep, vol: f.vol, p: f.p, comm: f.comm, valid: isValid(f, rc)})).sort((a, b) => b.joined - a.joined)};
  };
  R["rewards/claim"] = async ({db, body, me}) => {
    real(me); const tk = TASKS.find(x => x.id === String(body.id || "")); if (!tk) throw new E("Reward not found");
    await limit(db, "rw:" + me.id, 40, 60e3);
    const cfg = await rwCfg(db), c = cfg.t[tk.id]; if (!cfg.on || !c.on) throw new E("This reward is not available");
    const uid = me.id, tot = await myTotals(db, uid), rc = await refCfg(db), code = codeOf(me);
    const valid = tk.m === "valid" && code ? (await friends(db, code, uid)).filter(f => isValid(f, rc)).length : 0;
    const cur = metric(tk.m, tot, valid), dkey = new Date().toISOString().slice(0, 10);
    let amt = 0, units = 1, claim = null, day = null, busy = "Please try again", capFees = null;
    if (tk.type === "once"){
      if (!(cur >= c.per - 1e-9)) throw new E("Not completed yet");
      claim = db.prepare("INSERT OR IGNORE INTO rw_claim (uid, id, units, t) VALUES (?, ?, 1, ?)").bind(uid, tk.id, now()); busy = "Already claimed";
      amt = c.amt;
    } else {
      const cl = await db.prepare("SELECT units FROM rw_claim WHERE uid = ? AND id = ?").bind(uid, tk.id).first(), got = cl ? cl.units : 0;
      const availU = Math.max(0, Math.floor(cur / c.per + 1e-9) - got); if (!availU) throw new E("Nothing to claim yet");
      const today = ((await db.prepare("SELECT amt FROM rw_day WHERE uid = ? AND d = ? AND id = ?").bind(uid, dkey, tk.id).first()) || {amt: 0}).amt;
      const room = c.cap > 0 ? Math.max(0, c.cap - today) : Infinity; let canU = Math.min(availU, Math.floor(room / c.amt + 1e-9)); if (canU < 1) throw new E("Daily limit reached, more tomorrow");
      /* v8.2: cash rewards for trading volume can't be more than the trading fees this account really paid */
      if (c.kind === "cash" && VOL_M.has(tk.m)){
        const fees = Object.entries(tot).filter(([k]) => k !== "earn").reduce((a, [, x]) => a + (+x.f || 0), 0); capFees = fees;
        const paid = ((await db.prepare(`SELECT COALESCE(SUM(amt), 0) s FROM rw_log WHERE uid = ? AND kind = 'cash' AND tid IN (${[...VOL_T].map(() => "?").join(",")})`).bind(uid, ...VOL_T).first()) || {s: 0}).s;
        canU = Math.min(canU, Math.floor((fees - paid) / c.amt + 1e-9));
        if (canU < 1) throw new E(`Trade more to unlock this reward: cash rewards can't be more than the trading fees you paid (${r2(fees)} USDT paid, ${r2(paid)} USDT already rewarded).`);
      }
      units = canU; amt = r2(canU * c.amt);
      claim = cl ? db.prepare("UPDATE rw_claim SET units = units + ?, t = ? WHERE uid = ? AND id = ? AND units = ?").bind(canU, now(), uid, tk.id, got)
        : db.prepare("INSERT OR IGNORE INTO rw_claim (uid, id, units, t) VALUES (?, ?, ?, ?)").bind(uid, tk.id, canU, now());
      day = db.prepare("INSERT INTO rw_day (uid, d, id, amt) VALUES (?, ?, ?, ?) ON CONFLICT(uid, d, id) DO UPDATE SET amt = amt + excluded.amt").bind(uid, dkey, tk.id, amt);
    }
    const wal = c.kind === "bonus" ? (BW.includes(tk.w) ? canon(tk.w) : "futures") : canon(tk.w);
    /* v8.5.4 claim record + reward credit in one batch: a reward is paid exactly once */
    /* v8.5.4 the reward log row is written in the same batch; a cash reward for volume is written only while all such rewards stay within the fees paid */
    const logS = capFees == null ? db.prepare("INSERT INTO rw_log (uid, t, tid, amt, kind, w) VALUES (?, ?, ?, ?, ?, ?)").bind(uid, now(), tk.id, amt, c.kind, wal)
      : db.prepare(`INSERT INTO rw_log (uid, t, tid, amt, kind, w) SELECT ?, ?, ?, ?, ?, ? WHERE (SELECT COALESCE(SUM(amt), 0) FROM rw_log WHERE uid = ? AND kind = 'cash' AND tid IN (${VOL_T.map(() => "?").join(",")})) + ? <= ? + 1e-6`)
        .bind(uid, now(), tk.id, amt, c.kind, wal, uid, ...VOL_T, amt, capFees);
    if (!(await atomicMove(db, day ? [claim, day, logS] : [claim, logS], [{uid, w: wal, amt, kind: "reward", ref: tk.id, note: `Reward · ${tk.id}`}]))) throw new E(busy);
    if (c.kind === "bonus") await bonusAdd(db, uid, wal, amt);
    await notify(db, uid, "Reward claimed", `+${amt} USDT${c.kind === "bonus" ? " Trading bonus" : ""} · ${tk.id}`, "ok", "#/rewards");
    return Object.assign(await rwState(db, me), {amt, kind: c.kind, w: wal, name: WN[wal]});
  };
  /* Trading bonus principal is margin only: transfers out of a trading wallet may only move the part above the bonus */
  const tr0 = R["wallet/transfer"];
  if (tr0) R["wallet/transfer"] = async a => {
    const from = canon(String(a.body.from || ""));
    if (BW.includes(from)){
      const b = await a.db.prepare("SELECT b FROM rw_bonus WHERE uid = ? AND w = ?").bind(a.me.id, from).first();
      if (b && b.b > .004){
        const bal = (await balances(a.db, a.me.id))[from], lock = Math.min(b.b, bal), free = Math.max(0, Math.floor((bal - lock) * 100) / 100);
        if (b.b > bal) await a.db.prepare("UPDATE rw_bonus SET b = ? WHERE uid = ? AND w = ?").bind(bal, a.me.id, from).run();   /* losses used the bonus up */
        if ((+a.body.amount || 0) > free + 1e-9) throw new E(`Trading bonus can't be transferred. Available: ${free} USDT (${r2(lock)} USDT bonus stays for trading)`);
        return tr0(Object.assign({}, a, {keepBonus: true}));
      }
    }
    return tr0(a);
  };

  /* ================= v8.2 Copy Trading (Real wallet) =================
     Same rules and numbers as the app's copy page (js/page-x2.js copyPct): a time-based curve per copy from its seed, drift and volatility.
     The server keeps the money and the copy record; start debits the Futures (or Up / Down) wallet, stop pays the value back (10% profit share). */
  const fnv = s => { let h = 2166136261; for (const c of String(s)){ h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
  const h01 = s => fnv(s) / 4294967296;
  function cpPct(c, t = now()){
    if (c.ks) return cpPct2(c, t);
    const ms = t - c.since; if (ms <= 0) return 0;
    const h = ms / 36e5, x = ms / 3e5, i = Math.floor(x), f = x - i, sm = f * f * (3 - 2 * f);
    const nz = k => h01(c.seed + ":" + k) - .5, nv = nz(i) * (1 - sm) + nz(i + 1) * sm, ph = h01(c.seed + "p") * 6.28;
    const v = c.drift * h + c.vol * 2 * (nv - nz(0)) + c.vol * 1.4 * (Math.sin(h * .9 + ph) - Math.sin(ph)) * Math.min(1, h / 2);
    return Math.max(-95, Math.min(1000, v));
  }
  /* v8.5.4 Real copies (c.ks set): a random walk from a SECRET seed that never leaves the server (Brownian bridge, O(log n) per value).
     The future is unknown to the app, so stopping at a chosen moment gives no edge; the app only gets the values up to now (cpOut). */
  const fm = h => { h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16; return h >>> 0; };
  const hm = s => fm(fnv(s)) / 4294967296;   /* well-mixed hash (plain fnv is biased for close keys) */
  const gauss = k => { const u = Math.max(1e-12, hm(k + "a")), v = hm(k + "b"); return Math.sqrt(-2 * Math.log(u)) * Math.cos(6.283185307 * v); };
  const BN = 131072;   /* minutes per block (~91 days); blocks chain one after another */
  function walk(ks, i){
    const b = Math.floor(i / BN); let base = 0; for (let j = 0; j < b; j++) base += gauss(ks + ":B" + j) * Math.sqrt(BN);
    let l = 0, r = BN, wl = 0, wr = gauss(ks + ":B" + b) * Math.sqrt(BN), x = i - b * BN;
    while (r - l > 1){ const m = (l + r) >> 1, wm = (wl + wr) / 2 + gauss(ks + ":" + b + ":" + m) * Math.sqrt((r - l) / 4); if (x < m){ r = m; wr = wm; } else { l = m; wl = wm; } }
    return base + (x === l ? wl : wr);
  }
  function cpPct2(c, t){
    const ms = Math.min(t, now()) - c.since; if (ms <= 0) return 0;
    const i = Math.floor(ms / 6e4), v = c.drift * (i / 60) + c.vol * 2 / Math.sqrt(1440) * walk(c.ks, i);
    return Math.max(-95, Math.min(1000, v));
  }
  /* what the app sees of a Real copy: no seed, the value now and 30 points of the past curve for the charts */
  function cpOut(c){
    const o = Object.assign({}, c); delete o.ks; delete o.seed;   /* v9.3 the seed never leaves the server (old copies without ks get the same server-computed curve) */
    if (o.end == null){ const t = now(); o.pct = cpPct(c, t); o.at = t; o.pts = [...Array(30)].map((_, k) => { const tt = c.since + (t - c.since) * k / 29; return [Math.round(tt), +cpPct(c, tt).toFixed(4)]; }); }
    return o;
  }
  const CP_SHARE = .1, CP_MAX = 20;
  let CPT = false;
  async function cpTable(db){ if (CPT) return; await db.batch([db.prepare("CREATE TABLE IF NOT EXISTS cp_pos (id TEXT PRIMARY KEY, uid TEXT NOT NULL, st INTEGER NOT NULL DEFAULT 0, v TEXT NOT NULL, t INTEGER NOT NULL)"), db.prepare("CREATE INDEX IF NOT EXISTS cp_pos_uid ON cp_pos(uid, st, t)")]); CPT = true; }
  async function cpState(db, uid){
    await cpTable(db);
    const a = (await db.prepare("SELECT v FROM cp_pos WHERE uid = ? AND st = 0 ORDER BY t DESC").bind(uid).all()).results.map(r => P(r.v, null)).filter(Boolean);
    const h = (await db.prepare("SELECT v FROM cp_pos WHERE uid = ? AND st = 1 ORDER BY t DESC LIMIT 60").bind(uid).all()).results.map(r => P(r.v, null)).filter(Boolean);
    return {active: a.map(cpOut), history: h.map(cpOut), wallets: await balances(db, uid), now: now()};
  }
  async function cpStop(db, uid, id, reason){
    const r = await db.prepare("SELECT v FROM cp_pos WHERE id = ? AND uid = ? AND st = 0").bind(id, uid).first(); if (!r) return null;
    const c = P(r.v, {}), t = now(), pct = cpPct(c, t), gross = c.amt * pct / 100, fee = gross > 0 ? r6(gross * CP_SHARE) : 0, pnl = r6(gross - fee), val = r2(Math.max(0, c.amt + pnl));
    const h = Object.assign({}, c, {end: t, pct, pnl, fee, val, reason: reason || "Manual"});
    if (!(await atomicMove(db, db.prepare("UPDATE cp_pos SET st = 1, v = ?, t = ? WHERE id = ? AND uid = ? AND st = 0").bind(JSON.stringify(h), t, id, uid),
      [{uid, w: c.mk === "binary" ? "binary" : "futures", amt: val, kind: "copy", ref: id, note: `Copy closed · ${String(c.name).slice(0, 30)}`}]))) return null;
    await notify(db, uid, "Copy trading closed", `${c.name}: ${pnl >= 0 ? "+" : ""}${r2(pnl)} USDT${reason && reason !== "Manual" ? " (" + reason + ")" : ""}`, pnl >= 0 ? "ok" : "bad", "#/copy/my");
    return h;
  }
  /* ---------- v8.3.1 Community: real shared channels (no fake members or messages) ---------- */
  const CM_CH = ["announce", "crypto", "forex", "strategy"];
  let CMT = false;
  async function cmTable(db){ if (CMT) return; await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS cm_msg (id INTEGER PRIMARY KEY AUTOINCREMENT, ch TEXT NOT NULL, uid TEXT NOT NULL, name TEXT NOT NULL, text TEXT NOT NULL, t INTEGER NOT NULL, del INTEGER NOT NULL DEFAULT 0)"),
    db.prepare("CREATE INDEX IF NOT EXISTS cm_msg_ch ON cm_msg (ch, id)"),
    db.prepare("CREATE TABLE IF NOT EXISTS cm_join (uid TEXT PRIMARY KEY, t INTEGER NOT NULL)")]); CMT = true; }
  const cmName = me => { const n = String(me.name || "").replace(/\s+/g, " ").trim(); return (n && !/@/.test(n) ? n : "Trader " + String(me.id || "").slice(-4).toUpperCase()).slice(0, 24); };
  const cmOut = (m, me) => ({id: m.id, ch: m.ch, name: m.name, text: m.text, t: m.t, mine: m.uid === me.id, team: !!m.team});
  R["community/state"] = async ({db, me}) => {
    await cmTable(db); const wk = now() - 7 * 864e5;
    const mem = await db.prepare("SELECT COUNT(*) n FROM cm_join").first(), j = await db.prepare("SELECT 1 FROM cm_join WHERE uid = ?").bind(me.id).first();
    const last = (await db.prepare("SELECT ch, MAX(t) t, COUNT(*) n FROM cm_msg WHERE del = 0 GROUP BY ch").all()).results;
    const top = (await db.prepare("SELECT name, COUNT(*) n FROM cm_msg WHERE del = 0 AND t > ? AND ch != 'announce' GROUP BY uid ORDER BY n DESC LIMIT 5").bind(wk).all()).results;
    return {members: mem ? mem.n : 0, joined: !!j, admin: me.role === "admin", ch: Object.fromEntries(CM_CH.map(k => { const x = last.find(y => y.ch === k); return [k, {n: x ? x.n : 0, t: x ? x.t : 0}]; })), top};
  };
  R["community/join"] = async ({db, body, me}) => {
    real(me); await limit(db, "cmj:" + me.id, 20, 60e3); await cmTable(db);
    if (body.on === false) await db.prepare("DELETE FROM cm_join WHERE uid = ?").bind(me.id).run();
    else await db.prepare("INSERT OR IGNORE INTO cm_join (uid, t) VALUES (?, ?)").bind(me.id, now()).run();
    return R["community/state"]({db, me});
  };
  R["community/list"] = async ({db, body, me}) => {
    await cmTable(db); const ch = String(body.ch || ""); if (!CM_CH.includes(ch)) throw new E("Channel not found");
    const after = Math.max(0, +body.after || 0);
    const rows = after ? (await db.prepare("SELECT m.*, (u.role = 'admin') team FROM cm_msg m LEFT JOIN users u ON u.id = m.uid WHERE m.ch = ? AND m.id > ? AND m.del = 0 ORDER BY m.id LIMIT 100").bind(ch, after).all()).results
      : (await db.prepare("SELECT * FROM (SELECT m.*, (u.role = 'admin') team FROM cm_msg m LEFT JOIN users u ON u.id = m.uid WHERE m.ch = ? AND m.del = 0 ORDER BY m.id DESC LIMIT 60) ORDER BY id").bind(ch).all()).results;
    return {msgs: rows.map(m => cmOut(m, me)), admin: me.role === "admin"};
  };
  R["community/post"] = async ({db, body, me, env}) => {
    real(me); await cmTable(db);
    const ch = String(body.ch || ""); if (!CM_CH.includes(ch)) throw new E("Channel not found");
    if (ch === "announce" && me.role !== "admin") throw new E("Only the team posts in Announcements");
    const text = String(body.text || "").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").replace(/\n{3,}/g, "\n\n").trim();
    if (!text) throw new E("Message can't be empty"); if (text.length > 300) throw new E("Keep messages under 300 characters");
    if (me.role !== "admin" && /(https?:\/\/|www\.|t\.me\/|\b[\w-]+\.(com|net|org|io|xyz|ru|cn|me|app|link|ly)\b)/i.test(text)) throw new E("Links are not allowed in community messages");
    await limit(db, "cmp:" + me.id, 5, 60e3); await limit(db, "cmpd:" + me.id, 100, 864e5);
    const dup = await db.prepare("SELECT 1 FROM cm_msg WHERE uid = ? AND text = ? AND t > ?").bind(me.id, text, now() - 10 * 60e3).first(); if (dup) throw new E("You already posted this message");
    await db.prepare("INSERT OR IGNORE INTO cm_join (uid, t) VALUES (?, ?)").bind(me.id, now()).run();
    const r = await db.prepare("INSERT INTO cm_msg (ch, uid, name, text, t) VALUES (?, ?, ?, ?, ?)").bind(ch, me.id, me.role === "admin" ? String((env && env.APP_NAME) || "NovaTrade").slice(0, 18) + " Team" : cmName(me), text, now()).run();
    return {id: r.meta.last_row_id};
  };
  R["community/del"] = async ({db, body, me}) => {
    await cmTable(db); const id = +body.id || 0, m = await db.prepare("SELECT uid FROM cm_msg WHERE id = ?").bind(id).first(); if (!m) throw new E("Message not found");
    if (m.uid !== me.id && me.role !== "admin") throw new E("Not allowed", 403);
    await db.prepare("UPDATE cm_msg SET del = 1 WHERE id = ?").bind(id).run(); return {ok: true};
  };
  R["copy/state"] = async ({db, me}) => cpState(db, me.id);
  R["copy/stop"] = async ({db, body, me}) => {
    await limit(db, "cp:" + me.id, 30, 60e3); await cpTable(db);
    const id = String(body.id || ""), r = await db.prepare("SELECT v FROM cp_pos WHERE id = ? AND uid = ? AND st = 0").bind(id, me.id).first(); if (!r) throw new E("This copy is no longer active");
    const c = P(r.v, {}), p = cpPct(c); let reason = "Manual";
    if (body.reason === "Stop-loss" && c.sl && p <= -c.sl) reason = "Stop-loss"; else if (body.reason === "Take-profit" && c.tp && p >= c.tp) reason = "Take-profit";
    const h = await cpStop(db, me.id, id, reason); if (!h) throw new E("This copy is no longer active");
    return Object.assign(await cpState(db, me.id), {closed: cpOut(h)});
  };
  R["copy/edit"] = async ({db, body, me}) => {
    await cpTable(db);
    const id = String(body.id || ""), r = await db.prepare("SELECT v FROM cp_pos WHERE id = ? AND uid = ? AND st = 0").bind(id, me.id).first(); if (!r) throw new E("This copy is no longer active");
    const c = P(r.v, {}), mv = +body.modeVal, mo = Math.max(0, +body.maxOrder || 0), sl = +body.sl || 0, tp = +body.tp || 0;
    if (!(mv > 0)) throw new E("Enter a valid copy amount."); if (sl && !(sl >= 1 && sl <= 90)) throw new E("Stop-loss must be between 1% and 90%."); if (tp && !(tp >= 1 && tp <= 1000)) throw new E("Take-profit must be at least 1%.");
    Object.assign(c, {modeVal: r2(mv), maxOrder: r2(mo), sl, tp});
    const up = await db.prepare("UPDATE cp_pos SET v = ? WHERE id = ? AND uid = ? AND st = 0 AND v = ?").bind(JSON.stringify(c), id, me.id, r.v).run(); if (!up.meta.changes) throw new E("Please try again");
    return cpState(db, me.id);
  };
  /* every minute: stop-loss / take-profit of a few Real copies */
  async function copyCron(env){
    const db = env.DB; await cpTable(db);
    const rows = (await db.prepare(`SELECT id, uid, v FROM cp_pos WHERE st = 0 AND v NOT LIKE '%"pe":1%' ORDER BY t LIMIT 40`).all()).results;
    for (const r of rows){ const c = P(r.v, {}); if (c.pe) continue;   /* v8.8: position-engine copies are run by backend/eng_copy.js */
      const p = cpPct(c);
      if (c.sl && p <= -c.sl) await cpStop(db, r.uid, r.id, "Stop-loss").catch(() => null);
      else if (c.tp && p >= c.tp) await cpStop(db, r.uid, r.id, "Take-profit").catch(() => null); }
  }

  async function bonusCron(env){
    const db = env.DB, rows = (await db.prepare("SELECT k FROM tkv WHERE k LIKE 'bx:%' AND t <= ? LIMIT 20").bind(now()).all()).results;
    for (const r of rows){ const [, uid, w] = r.k.split(":"); if (uid && w) try { await bonusExpire(db, uid, w); } catch {} }
  }
  ctx.__oldCopy = {cpOut};   /* v8.8: backend/eng_copy.js keeps old curve copies (no pe flag) working through these */
  ctx.__more = {predictCron, earnCron, bonusCron, copyCron, refPayCron};
  /* admin: one overview for the user page */
  R["admin/moreuser"] = async ({db, body, me}) => {
    adm(me); const uid = String(body.uid || "");
    const tot = await myTotals(db, uid), st = await earnState(db, uid);
    return {tot, earn: st, racer: await db.prepare("SELECT pct FROM rc_user WHERE uid = ?").bind(uid).first()};
  };
}

export async function cron(env, ctx, minute){
  /* spread: prediction every minute (3 markets); cheap when there is nothing to do */
  try { await ctx.__more.predictCron(env, minute); } catch (e) { console.log("predictCron", e && e.message); }
  /* v9.4 the old Earn payout cron is off: Earn was refunded and replaced by VIP Plans (backend/eng_vip.js runs earnRefundAll) */
  try { await ctx.__more.bonusCron(env); } catch (e) { console.log("bonusCron", e && e.message); }
  try { await ctx.__more.copyCron(env); } catch (e) { console.log("copyCron", e && e.message); }
  try { await ctx.__more.refPayCron(env); } catch (e) { console.log("refPayCron", e && e.message); }
}
