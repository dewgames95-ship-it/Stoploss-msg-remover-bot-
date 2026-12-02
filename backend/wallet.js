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
/* atomic: credit (amt > 0) or debit (amt < 0, only if enough balance). Returns new balance (USDT) or throws */
export async function move(db, uid, w, amtUsdt, kind, ref = "", note = ""){
  if (!WALLETS.includes(w)) throw new WErr("Unknown wallet");
  const m = toM(amtUsdt); if (!m) return null;
  if (!Number.isSafeInteger(m) || Math.abs(m) > 1e15) throw new WErr("Invalid amount");   /* v7.9: no NaN / Infinity / huge values in the ledger */
  await db.prepare("INSERT OR IGNORE INTO wallets (uid, w, bal) VALUES (?, ?, 0)").bind(uid, w).run();
  const r = m > 0 ? await db.prepare("UPDATE wallets SET bal = bal + ? WHERE uid = ? AND w = ?").bind(m, uid, w).run()
                  : await db.prepare("UPDATE wallets SET bal = bal + ? WHERE uid = ? AND w = ? AND bal >= ?").bind(m, uid, w, -m).run();
  if (!r.meta.changes) throw new WErr("Insufficient balance");
  const b = await db.prepare("SELECT bal FROM wallets WHERE uid = ? AND w = ?").bind(uid, w).first();
  await db.prepare("INSERT INTO ledger (uid, w, amt, bal, kind, ref, note, t) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").bind(uid, w, m, b.bal, kind, String(ref).slice(0, 120), String(note).slice(0, 200), now()).run();
  return fromM(b.bal);
}

/* user notification + admin feed rows (read by the app through sync like any record) */
export async function notify(db, uid, title, body, tone = "info", link = ""){
  const id = "s" + now().toString(36) + Math.random().toString(36).slice(2, 6);
  const m = {id, t: now(), uid, title, body, tone, link, popup: false, pushed: false, seen: false};
  await db.prepare("INSERT OR REPLACE INTO recs (k, id, uid, v, t) VALUES ('nt_adm_msgq', ?, ?, ?, ?)").bind(id, uid, JSON.stringify(m), now()).run();
}
export async function feed(db, uid, name, k, text, link){
  const id = "f" + now().toString(36) + Math.random().toString(36).slice(2, 6);
  const e = {id, t: now(), k, uid, name: name || "User", a: text, link: link || "#/admin/realfin", mode: "real"};
  await db.prepare("INSERT OR REPLACE INTO recs (k, id, uid, v, t) VALUES ('nt_adm_feed', ?, ?, ?, ?)").bind(id, uid, JSON.stringify(e), now()).run();
}

const rows = async (q) => (await q.all()).results;

export function walletRoutes(R, {E, limit}){
  R["wallet/state"] = async ({db, me}) => ({wallets: await balances(db, me.id),
    ledger: (await rows(db.prepare("SELECT w, amt, bal, kind, ref, note, t FROM ledger WHERE uid = ? ORDER BY id DESC LIMIT 60").bind(me.id))).map(x => Object.assign(x, {amt: fromM(x.amt), bal: fromM(x.bal)}))});
  R["wallet/transfer"] = async ({db, body, me}) => {
    const from = String(body.from || ""), to = String(body.to || ""), a = Math.floor((+body.amount || 0) * 100) / 100;
    if (!WALLETS.includes(from) || !WALLETS.includes(to) || from === to) throw new E("Choose two different wallets");
    if (!(a > 0)) throw new E("Enter a valid amount");
    await limit(db, "xfer:" + me.id, 60, 60e3);   /* v7.9: no request flooding */
    const ref = "tr" + now().toString(36);
    await move(db, me.id, from, -a, "transfer_out", ref, "To " + to);
    await move(db, me.id, to, a, "transfer_in", ref, "From " + from);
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
      const r = await db.prepare("UPDATE withdrawals SET status = 'rejected', done = ? WHERE id = ? AND status = 'pending'").bind(now(), w.id).run();
      if (!r.meta.changes) throw new E("Already handled");
      await move(db, w.uid, "spot", fromM(w.amt + w.fee), "withdraw_refund", w.id, String(body.reason || "Rejected"));
      await notify(db, w.uid, "Withdrawal rejected", `${fromM(w.amt)} USDT was returned to your Spot wallet${body.reason ? ": " + String(body.reason).slice(0, 120) : "."}`, "bad", "#/withdraw");
    }
    return {ok: true};
  };
  R["admin/credit"] = async ({db, body, me}) => {
    adm(me);
    const uid = String(body.uid || ""), w = String(body.w || "spot"), a = Math.round((+body.amount || 0) * 100) / 100, note = String(body.note || "Admin adjustment").slice(0, 120);
    if (!(await db.prepare("SELECT 1 FROM users WHERE id = ?").bind(uid).first())) throw new E("User not found", 404);
    if (!a) throw new E("Enter an amount");
    await move(db, uid, w, a, "admin", "adm" + now().toString(36), note);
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
