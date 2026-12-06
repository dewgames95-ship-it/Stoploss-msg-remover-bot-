/* NovaTrade Real-money wallet (server is the only source of truth).
   - Balances in micro-USDT (integer, 1 USDT = 1,000,000) per user per wallet; every change is a ledger row.
   - Deposit addresses, deposit scanning, withdrawals, sweeps and the hot wallet live in backend/hdw.js (Step 6, all networks).
   - Legacy v7.8 tables (deposits / withdrawals, USDT BEP20/ERC20) are still read for history; old pending withdrawals can be paid/rejected here. */
export const WALLETS = ["spot", "funding", "futures", "binary", "options", "earn", "games", "predict", "cfd"];
export const MICRO = 1e6;
const toM = v => Math.round((+v || 0) * MICRO), fromM = m => Math.round(+m || 0) / MICRO;
const now = () => Date.now();
export class WErr extends Error { constructor(m, s = 400){ super(m); this.s = s; } }

export async function balances(db, uid){
  const r = await db.prepare("SELECT w, bal FROM wallets WHERE uid = ?").bind(uid).all();
  const o = {}; WALLETS.forEach(w => o[w] = 0); for (const x of r.results) o[x.w] = fromM(x.bal);
  return o;
}
/* v8.5.3 one balance change as D1 statements: {ins, upd, led}. Run together in one db.batch (one round trip, all or nothing).
   upd returns the new balance (RETURNING bal) and changes nothing when a debit is bigger than the balance; led writes the ledger row
   only when upd changed the balance. cond = true: upd also needs the statement just before it to have changed a row (e.g. "close this
   position" first, then pay), so a payout can never happen twice. */
export function moveStmts(db, uid, w, amtUsdt, kind, ref = "", note = "", cond = false){
  if (!WALLETS.includes(w)) throw new WErr("Unknown wallet");
  const m = toM(amtUsdt);
  if (!m || !Number.isSafeInteger(m) || Math.abs(m) > 1e15) throw new WErr("Invalid amount");   /* v7.9: no NaN / Infinity / huge values in the ledger */
  return {m,
    ins: db.prepare("INSERT OR IGNORE INTO wallets (uid, w, bal) VALUES (?, ?, 0)").bind(uid, w),
    upd: db.prepare("UPDATE wallets SET bal = bal + ? WHERE uid = ? AND w = ? AND bal >= ?" + (cond ? " AND changes() > 0" : "") + " RETURNING bal").bind(m, uid, w, m < 0 ? -m : -9e15),
    led: db.prepare("INSERT INTO ledger (uid, w, amt, bal, kind, ref, note, t) SELECT ?, ?, ?, bal, ?, ?, ?, ? FROM wallets WHERE uid = ? AND w = ? AND changes() > 0")
      .bind(uid, w, m, kind, String(ref).slice(0, 120), String(note).slice(0, 200), now(), uid, w)};
}
const newBal = res => { const x = res && res.results && res.results[0]; return x ? fromM(x.bal) : null; };
/* atomic: credit (amt > 0) or debit (amt < 0, only if enough balance). Returns new balance (USDT) or throws */
export async function move(db, uid, w, amtUsdt, kind, ref = "", note = ""){
  if (!toM(amtUsdt)) { if (!WALLETS.includes(w)) throw new WErr("Unknown wallet"); return null; }
  const s = moveStmts(db, uid, w, amtUsdt, kind, ref, note);
  const r = await db.batch([s.ins, s.upd, s.led]);
  const b = newBal(r[1]); if (b == null) throw new WErr("Insufficient balance");
  return b;
}
/* atomic transfer between two wallets of one user: both sides happen or neither */
export async function transfer(db, uid, from, to, amtUsdt, ref, noteOut, noteIn, keepBonus = false){
  const a = moveStmts(db, uid, from, -amtUsdt, "transfer_out", ref, noteOut), b = moveStmts(db, uid, to, amtUsdt, "transfer_in", ref, noteIn, true);
  /* v8.5.4 keepBonus: the Trading bonus of the source wallet must stay in it, checked inside the same statement (no parallel bypass) */
  if (keepBonus) a.upd = db.prepare("UPDATE wallets SET bal = bal + ? WHERE uid = ? AND w = ? AND bal + ? >= COALESCE((SELECT CAST(ROUND(MIN(b, ?) * 1000000) AS INTEGER) FROM rw_bonus WHERE uid = ? AND w = ?), 0) AND bal >= ? RETURNING bal")
    .bind(a.m, uid, from, a.m, 1e9, uid, from, -a.m);
  const r = await db.batch([a.ins, b.ins, a.upd, a.led, b.upd, b.led]);
  if (newBal(r[2]) == null) throw new WErr("Insufficient balance");
  if (newBal(r[4]) == null) throw new WErr("Transfer failed, please try again", 500);   /* not reachable: the debit row always makes changes() > 0 */
}
export {newBal};
/* v8.5.3 a record change (stmt) together with wallet moves, in ONE batch.
   One debit (amt < 0): the money is taken first and the record change must happen too, else nothing happens (throws WErr on low balance,
   returns false when the record changed meanwhile). Credits (amt > 0): the record change first, each payout only if the step before it
   happened, so a payout can never happen twice. Returns true when the record changed. */
const G_BAL = db => db.prepare("SELECT CASE WHEN changes() > 0 THEN 1 ELSE json('nt:insufficient') END");
const G_ST = db => db.prepare("SELECT CASE WHEN changes() > 0 THEN 1 ELSE abs(-9223372036854775808) END");
const guarded = async (db, list) => {
  try { await db.batch(list); return true; }
  catch (e) { const t = String((e && e.message) || e); if (/malformed JSON/i.test(t)) throw new WErr("Insufficient balance"); if (/overflow/i.test(t)) return false; throw e; }
};
export async function atomicMove(db, stmt, moves){
  moves = moves.filter(m => toM(m.amt));
  /* v8.5.4 several record changes: each one must change a row, else the whole batch (money included) is rolled back */
  if (Array.isArray(stmt)){
    const st = stmt.flatMap(s => [s, G_ST(db)]);
    if (moves.filter(m => m.amt < 0).length > 1) throw new WErr("One debit per batch", 500);
    const ms = moves.map(x => moveStmts(db, x.uid, x.w, x.amt, x.kind, x.ref, x.note));
    const deb = ms.filter(m => m.m < 0), cr = ms.filter(m => m.m > 0);
    return guarded(db, [...ms.map(m => m.ins), ...deb.flatMap(m => [m.upd, m.led, G_BAL(db)]), ...st, ...cr.flatMap(m => [m.upd, m.led])]);
  }
  if (!moves.length) return !!(await stmt.run()).meta.changes;
  const debit = moves.find(m => m.amt < 0);
  if (debit){
    if (moves.length > 1) throw new WErr("One debit per batch", 500);
    const m = moveStmts(db, debit.uid, debit.w, debit.amt, debit.kind, debit.ref, debit.note);
    try { await db.batch([m.ins, m.upd, m.led, db.prepare("SELECT CASE WHEN changes() > 0 THEN 1 ELSE json('nt:insufficient') END"), stmt,
      db.prepare("SELECT CASE WHEN changes() > 0 THEN 1 ELSE abs(-9223372036854775808) END")]); }
    catch (e) { const t = String((e && e.message) || e); if (/malformed JSON/i.test(t)) throw new WErr("Insufficient balance"); if (/overflow/i.test(t)) return false; throw e; }
    return true;
  }
  const ms = moves.map(x => moveStmts(db, x.uid, x.w, x.amt, x.kind, x.ref, x.note, true));
  const r = await db.batch([...ms.map(m => m.ins), stmt, ...ms.flatMap(m => [m.upd, m.led])]);
  return !!r[ms.length].meta.changes;
}

/* user notification + admin feed rows (read by the app through sync like any record) */
export async function notify(db, uid, title, body, tone = "info", link = ""){
  const id = "s" + now().toString(36) + Math.random().toString(36).slice(2, 6);
  const m = {id, t: now(), uid, title, body, tone, link, popup: false, pushed: false, seen: false};
  await db.prepare("INSERT OR REPLACE INTO recs (k, id, uid, v, t) VALUES ('nt_adm_msgq', ?, ?, ?, ?)").bind(id, uid, JSON.stringify(m), now()).run();
}
export async function feed(db, uid, name, k, text, link){
  const id = "f" + now().toString(36) + Math.random().toString(36).slice(2, 6);
  const e = {id, t: now(), k, uid, name: name || "User", a: text, link: link || "#/admin/realfin", mode: "real", srv: 1};   /* srv: written by the server (users can never set it) */
  await db.prepare("INSERT OR REPLACE INTO recs (k, id, uid, v, t) VALUES ('nt_adm_feed', ?, ?, ?, ?)").bind(id, uid, JSON.stringify(e), now()).run();
}

const rows = async (q) => (await q.all()).results;

export function walletRoutes(R, {E, limit}){
  R["wallet/state"] = async ({db, me}) => ({wallets: await balances(db, me.id),
    ledger: (await rows(db.prepare("SELECT w, amt, bal, kind, ref, note, t FROM ledger WHERE uid = ? ORDER BY id DESC LIMIT 60").bind(me.id))).map(x => Object.assign(x, {amt: fromM(x.amt), bal: fromM(x.bal)}))});
  R["wallet/transfer"] = async ({db, body, me, keepBonus}) => {
    const from = String(body.from || ""), to = String(body.to || ""), a = Math.floor((+body.amount || 0) * 100) / 100;
    if (!WALLETS.includes(from) || !WALLETS.includes(to) || from === to) throw new E("Choose two different wallets");
    if (!(a > 0)) throw new E("Enter a valid amount");
    await limit(db, "xfer:" + me.id, 60, 60e3);   /* v7.9: no request flooding */
    const ref = "tr" + now().toString(36);
    try { await transfer(db, me.id, from, to, a, ref, "To " + to, "From " + from, !!keepBonus); }
    catch (e) { if (keepBonus && /Insufficient/.test(e.message || "")) throw new E("Trading bonus can't be transferred. Lower the amount: the bonus stays for trading."); throw e; }
    return {wallets: await balances(db, me.id)};
  };
  /* ---------- admin ---------- */
  const adm = me => { if (me.role !== "admin") throw new E("Not allowed", 403); };
  R["admin/realfin"] = async ({db, me}) => {
    adm(me);
    const tot = await rows(db.prepare("SELECT w, SUM(bal) AS s FROM wallets GROUP BY w"));
    return {
      totals: Object.fromEntries(tot.map(x => [x.w, fromM(x.s)])),
      withdrawals: (await rows(db.prepare("SELECT x.*, u.name, u.email FROM withdrawals x LEFT JOIN users u ON u.id = x.uid ORDER BY (x.status = 'pending') DESC, x.t DESC LIMIT 100"))).map(x => Object.assign(x, {amt: fromM(x.amt), fee: fromM(x.fee)})),
      deposits: (await rows(db.prepare("SELECT d.*, u.name, u.email FROM deposits d LEFT JOIN users u ON u.id = d.uid ORDER BY d.t DESC LIMIT 100"))).map(x => Object.assign(x, {amt: fromM(x.amt)}))
    };
  };
  R["admin/withdraw"] = async ({db, body, me}) => {
    adm(me);
    const w = await db.prepare("SELECT * FROM withdrawals WHERE id = ?").bind(String(body.id || "")).first();
    if (!w || w.status !== "pending") throw new E("Request not found or already handled");
    if (body.ok){
      const tx = String(body.tx || "").trim(); if (tx && !/^0x[0-9a-fA-F]{64}$/.test(tx)) throw new E("Transaction hash looks wrong (0x + 64 characters)");
      const r = await db.prepare("UPDATE withdrawals SET status = 'paid', tx = ?, done = ? WHERE id = ? AND status = 'pending'").bind(tx, now(), w.id).run();
      if (!r.meta.changes) throw new E("Already handled");
      await notify(db, w.uid, "Withdrawal sent", `${fromM(w.amt)} USDT was sent to ${w.addr.slice(0, 8)}…${tx ? " · Tx " + tx.slice(0, 10) + "…" : ""}`, "ok", "#/withdraw");
    } else {
      /* v8.5.3 mark rejected + refund in one batch: the refund happens exactly once, together with the status change */
      const m = moveStmts(db, w.uid, "spot", fromM(w.amt + w.fee), "withdraw_refund", w.id, String(body.reason || "Rejected"), true);
      const r = await db.batch([m.ins, db.prepare("UPDATE withdrawals SET status = 'rejected', done = ? WHERE id = ? AND status = 'pending'").bind(now(), w.id), m.upd, m.led]);
      if (!r[1].meta.changes) throw new E("Already handled");
      await notify(db, w.uid, "Withdrawal rejected", `${fromM(w.amt)} USDT was returned to your Spot wallet${body.reason ? ": " + String(body.reason).slice(0, 120) : "."}`, "bad", "#/withdraw");
    }
    return {ok: true};
  };
  R["admin/credit"] = async ({db, body, me}) => {
    adm(me);
    const uid = String(body.uid || ""), w = String(body.w || "spot"), a = Math.round((+body.amount || 0) * 100) / 100, note = String(body.note || "Admin adjustment").slice(0, 120);
    if (!(await db.prepare("SELECT 1 FROM users WHERE id = ?").bind(uid).first())) throw new E("User not found", 404);
    if (!a) throw new E("Enter an amount");
    /* v8.6.1 idempotent: the request id is recorded in the same batch as the money move, so the same credit can never be applied twice */
    const rq = /^[\w-]{6,40}$/.test(String(body.rid || "")) ? String(body.rid) : "t" + now().toString(36) + Math.random().toString(36).slice(2, 8);
    if (!(await atomicMove(db, db.prepare("INSERT OR IGNORE INTO tkv (k, v, t) VALUES (?, ?, ?)").bind("crd:" + rq, uid, now()), [{uid, w, amt: a, kind: "admin", ref: "adm" + now().toString(36), note}])))
      throw new E("This change was already applied");
    await notify(db, uid, a > 0 ? "Balance credited" : "Balance adjusted", `${a > 0 ? "+" : ""}${a} USDT · ${note}`, a > 0 ? "ok" : "info", "#/assets");
    return {wallets: await balances(db, uid)};
  };
  R["admin/userwallet"] = async ({db, body, me}) => {
    adm(me); const uid = String(body.uid || "");
    const a = await db.prepare("SELECT addr FROM addrs WHERE uid = ?").bind(uid).first();
    return {wallets: await balances(db, uid), addr: a ? a.addr : "", ledger: (await rows(db.prepare("SELECT w, amt, bal, kind, ref, note, t FROM ledger WHERE uid = ? ORDER BY id DESC LIMIT 100").bind(uid))).map(x => Object.assign(x, {amt: fromM(x.amt), bal: fromM(x.bal)}))};
  };
}

/* v7.8 USDT scanner replaced by the HD wallet cron in backend/hdw.js (it continues from the same block cursors). */
export async function scanDeposits(){}
