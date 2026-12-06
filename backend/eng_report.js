/* v8.7 Reports, payments tracking and user segments (admin only, read-only).
   Routes (all POST, admin only; the "/list" copies exist so the duplicate-request guard and the audit log treat them as reads):
     admin/report/stats     {from, to, tz}  KPIs + daily / weekly series for charts
     admin/report/payments  {from, to, status, type, q}  deposits + withdrawals, newest first (max 500)
     admin/report/segments  {seg, from, to, q}  users (max 1000) with totals, never any password or secret
   Definitions (exactly):
     Active user    = seen, login (acct_log) or ledger activity in the last 2 days.
     Dead user      = signed up more than 2 days ago and no seen / login / ledger activity in the last 2 days.
     Depositor      = at least one credited deposit (hd_dep status credited, or the old deposits table).
     Real activity  = ledger rows (the Real account lives on the server; Demo is local).
   Payment status: deposit credited = success, below_min = failed, anything else = pending.
                   withdrawal paid = success, cancelled / rejected = refunded, failed = failed, review / queued / sending / sent / pending = pending.
   Trading volume and trading fees come from act_tot (backend/eng_more.js recordActivity), which has no dates: a snapshot of its total
   is stored in rep_snap (cron every 30 min and on every stats call), the daily numbers are the differences between snapshots.
   Charts of volume and fees therefore start the day the first snapshot was taken (stats.trackSince); all-time totals use act_tot directly.
   Dates are bucketed by the admin's own time zone (body.tz = minutes east of UTC, default 0). Amounts are USDT. */
const MICRO = 1e6, DAY = 864e5, TWO = 2 * DAY;
const now = () => Date.now();
const num = (v, d = 0) => { v = +v; return Number.isFinite(v) ? v : d; };
const r4 = v => Math.round((+v || 0) * 1e4) / 1e4;
const usd = v => r4((+v || 0) / MICRO);

/* tables this module owns or may need (the others come from the other schema files) */
let READY = null;
function ensure(db){
  return READY || (READY = (async () => {
    try { await db.batch([
      db.prepare("CREATE TABLE IF NOT EXISTS seen (uid TEXT PRIMARY KEY, t INTEGER NOT NULL)"),
      db.prepare("CREATE TABLE IF NOT EXISTS acct_log (id INTEGER PRIMARY KEY AUTOINCREMENT, uid TEXT NOT NULL, kind TEXT NOT NULL, ip TEXT DEFAULT '', cc TEXT DEFAULT '', dev TEXT DEFAULT '', t INTEGER NOT NULL, region TEXT DEFAULT '', city TEXT DEFAULT '')"),
      db.prepare("CREATE TABLE IF NOT EXISTS rep_snap (d TEXT PRIMARY KEY, v REAL NOT NULL DEFAULT 0, f REAL NOT NULL DEFAULT 0, t INTEGER NOT NULL DEFAULT 0)")]); }
    catch { READY = null; }
  })());
}
/* a read that never breaks the report when an optional table does not exist yet */
async function all(db, sql, ...b){ try { return (await db.prepare(sql).bind(...b).all()).results || []; } catch { return []; } }
async function one(db, sql, ...b){ return (await all(db, sql, ...b))[0] || {}; }

/* ---------- unified payments ---------- */
const DEP = `SELECT id, uid, 'deposit' AS type, coin, net, amt AS amount, usd, 0 AS fee, CASE status WHEN 'credited' THEN 'success' WHEN 'below_min' THEN 'failed' ELSE 'pending' END AS st, 0 AS auto, tx, t FROM hd_dep
  UNION ALL SELECT id, uid, 'deposit', 'USDT', chain, amt / 1000000.0, amt, 0, CASE status WHEN 'credited' THEN 'success' WHEN 'below_min' THEN 'failed' ELSE 'pending' END, 0, tx, t FROM deposits`;
const WD = `SELECT id, uid, 'withdrawal' AS type, coin, net, CAST(amt AS REAL) AS amount, usd,
    CASE WHEN CAST(amt AS REAL) > 0 THEN usd * CAST(fee AS REAL) / CAST(amt AS REAL) ELSE 0 END AS fee,
    CASE status WHEN 'paid' THEN 'success' WHEN 'cancelled' THEN 'refunded' WHEN 'rejected' THEN 'refunded' WHEN 'failed' THEN 'failed' ELSE 'pending' END AS st, auto, tx, t FROM hd_wd
  UNION ALL SELECT id, uid, 'withdrawal', 'USDT', chain, amt / 1000000.0, amt, fee,
    CASE status WHEN 'paid' THEN 'success' WHEN 'rejected' THEN 'refunded' WHEN 'cancelled' THEN 'refunded' ELSE 'pending' END, 0, tx, t FROM withdrawals`;
const PAY = `${DEP} UNION ALL ${WD}`;
/* last activity of a user: seen, last ledger row, last login (index lookups, no scan) */
const LS = `MAX(COALESCE((SELECT t FROM seen WHERE uid = u.id), 0), COALESCE((SELECT t FROM ledger WHERE uid = u.id ORDER BY id DESC LIMIT 1), 0), COALESCE((SELECT t FROM acct_log WHERE uid = u.id ORDER BY id DESC LIMIT 1), 0))`;
const IS_DEPOSITOR = `(EXISTS (SELECT 1 FROM hd_dep WHERE uid = u.id AND status = 'credited') OR EXISTS (SELECT 1 FROM deposits WHERE uid = u.id AND status = 'credited'))`;

export function routes(R, ctx){
  const {E} = ctx;
  const adm = me => { if (!me || me.role !== "admin") throw new E("Not allowed", 403); };
  const rng = b => { const to = num(b.to, 0) > 0 ? num(b.to) : now(), from = Math.max(0, num(b.from, 0)); return {from, to: Math.max(to, from)}; };
  const tzOf = b => { const z = Math.round(num(b.tz, 0)); return Math.abs(z) <= 14 * 60 ? z : 0; };
  const sear = q => String(q || "").trim().toLowerCase().slice(0, 80);
  const dayKey = (t, tz) => new Date(t + tz * 60000).toISOString().slice(0, 10);
  const wkKey = d => { const t = Date.parse(d + "T00:00:00Z"), wd = (new Date(t).getUTCDay() + 6) % 7; return new Date(t - wd * DAY).toISOString().slice(0, 10); };

  /* trading volume / fee snapshot (see header) */
  async function snapshot(db, force){
    await ensure(db); const t = now(), d = dayKey(t, 0);
    if (!force){ const last = await one(db, "SELECT MAX(t) AS t FROM rep_snap WHERE d != '0000-00-00'"); if (last.t && t - last.t < 120e3) return; }
    const a = await one(db, "SELECT COALESCE(SUM(v), 0) AS v, COALESCE(SUM(f), 0) AS f FROM act_tot WHERE p NOT IN ('earn', 'game')");
    const st = [];
    st.push(db.prepare("INSERT OR IGNORE INTO rep_snap (d, v, f, t) VALUES ('0000-00-00', ?, ?, ?)").bind(a.v || 0, a.f || 0, t));
    st.push(db.prepare("INSERT INTO rep_snap (d, v, f, t) VALUES (?, ?, ?, ?) ON CONFLICT(d) DO UPDATE SET v = excluded.v, f = excluded.f, t = excluded.t").bind(d, a.v || 0, a.f || 0, t));
    try { await db.batch(st); } catch {}
  }
  /* day -> {v, f} differences between snapshots. The baseline row (0000-00-00) is the total at the first snapshot, so it adds nothing. */
  async function snapDays(db){
    const rows = await all(db, "SELECT d, v, f FROM rep_snap ORDER BY d"), out = {}; let pv = null, pf = null, since = "";
    for (const r of rows){
      if (pv != null && r.d !== "0000-00-00"){ if (!since) since = r.d; out[r.d] = {v: Math.max(0, r.v - pv), f: Math.max(0, r.f - pf)}; }
      pv = r.v; pf = r.f;
    }
    return {days: out, since};
  }
  /* segments: counts of every group in one pass over the customers */
  async function segCounts(db, t0, from, to){
    const cut = t0 - TWO;
    const r = await one(db, `WITH lu AS (SELECT u.id, u.created, ${LS} AS ls, ${IS_DEPOSITOR} AS dep FROM users u WHERE u.role = 'user')
      SELECT COUNT(*) AS total, COALESCE(SUM(ls >= ?), 0) AS active, COALESCE(SUM(created < ? AND ls < ?), 0) AS dead, COALESCE(SUM(dep), 0) AS depositors, COALESCE(SUM(created >= ? AND created <= ?), 0) AS fresh FROM lu`, cut, cut, cut, from, to);
    return {total: r.total || 0, active: r.active || 0, dead: r.dead || 0, depositors: r.depositors || 0, fresh: r.fresh || 0};
  }

  R["admin/report/stats"] = async ({db, body, me}) => {
    adm(me); await ensure(db); await snapshot(db);
    const t0 = now(), {from, to} = rng(body), tz = tzOf(body), cnt = await segCounts(db, t0, from, to);
    const today0 = Math.floor((t0 + tz * 60000) / DAY) * DAY - tz * 60000;
    const [nToday, dep, depBad, wdPaid, wdPend, wdFail, wdRef, wdFee, bal, act] = await Promise.all([
      one(db, "SELECT COUNT(*) AS n FROM users WHERE role = 'user' AND created >= ?", today0),
      one(db, "SELECT COUNT(*) AS n, COALESCE(SUM(usd), 0) AS s FROM (SELECT usd, t FROM hd_dep WHERE status = 'credited' UNION ALL SELECT amt, t FROM deposits WHERE status = 'credited') WHERE t >= ? AND t <= ?", from, to),
      one(db, "SELECT COUNT(*) AS n, COALESCE(SUM(usd), 0) AS s FROM hd_dep WHERE status = 'below_min' AND t >= ? AND t <= ?", from, to),
      all(db, "SELECT auto, COUNT(*) AS n, COALESCE(SUM(usd), 0) AS s FROM (SELECT auto, usd, t FROM hd_wd WHERE status = 'paid' UNION ALL SELECT 0, amt, t FROM withdrawals WHERE status = 'paid') WHERE t >= ? AND t <= ? GROUP BY auto", from, to),
      one(db, "SELECT COUNT(*) AS n, COALESCE(SUM(usd), 0) AS s FROM (SELECT usd FROM hd_wd WHERE status IN ('review', 'queued', 'sending', 'sent') UNION ALL SELECT amt FROM withdrawals WHERE status = 'pending')"),
      one(db, "SELECT COUNT(*) AS n, COALESCE(SUM(usd), 0) AS s FROM hd_wd WHERE status = 'failed' AND t >= ? AND t <= ?", from, to),
      one(db, "SELECT COUNT(*) AS n, COALESCE(SUM(usd), 0) AS s FROM (SELECT usd, t FROM hd_wd WHERE status = 'cancelled' UNION ALL SELECT amt, t FROM withdrawals WHERE status IN ('rejected', 'cancelled')) WHERE t >= ? AND t <= ?", from, to),
      one(db, `SELECT COALESCE(SUM(fee), 0) AS s FROM (${WD}) WHERE st = 'success' AND t >= ? AND t <= ?`, from, to),
      one(db, "SELECT COALESCE(SUM(w.bal), 0) AS s FROM wallets w JOIN users u ON u.id = w.uid AND u.role = 'user'"),
      one(db, "SELECT COALESCE(SUM(v), 0) AS v, COALESCE(SUM(f), 0) AS f FROM act_tot WHERE p NOT IN ('earn', 'game')")]);
    const sd = await snapDays(db);
    /* ----- series, bucketed by day (or by week above 120 days) ----- */
    let start = from;
    if (!start){ const m = await one(db, "SELECT MIN(created) AS t FROM users WHERE role = 'user'"); start = m.t || to; }
    const fk = dayKey(start, tz), tk = dayKey(to, tz), days = [];
    for (let t = Date.parse(fk + "T00:00:00Z"), end = Date.parse(tk + "T00:00:00Z"), n = 0; t <= end && n < 4000; t += DAY, n++) days.push(new Date(t).toISOString().slice(0, 10));
    const wk = days.length > 120, bk = d => wk ? wkKey(d) : d, ser = {}, g = d => (ser[bk(d)] ||= {d: bk(d), deposits: 0, withdrawals: 0, newUsers: 0, volume: 0, fees: 0});
    days.forEach(g);
    const off = tz * 60;
    const [sDep, sWd, sNew, sFee] = await Promise.all([
      all(db, `SELECT strftime('%Y-%m-%d', t / 1000 + ?, 'unixepoch') AS d, SUM(usd) AS s FROM (SELECT usd, t FROM hd_dep WHERE status = 'credited' UNION ALL SELECT amt, t FROM deposits WHERE status = 'credited') WHERE t >= ? AND t <= ? GROUP BY d`, off, from, to),
      all(db, `SELECT strftime('%Y-%m-%d', t / 1000 + ?, 'unixepoch') AS d, SUM(usd) AS s FROM (SELECT usd, t FROM hd_wd WHERE status = 'paid' UNION ALL SELECT amt, t FROM withdrawals WHERE status = 'paid') WHERE t >= ? AND t <= ? GROUP BY d`, off, from, to),
      all(db, `SELECT strftime('%Y-%m-%d', created / 1000 + ?, 'unixepoch') AS d, COUNT(*) AS n FROM users WHERE role = 'user' AND created >= ? AND created <= ? GROUP BY d`, off, from, to),
      all(db, `SELECT strftime('%Y-%m-%d', t / 1000 + ?, 'unixepoch') AS d, SUM(fee) AS s FROM (${WD}) WHERE st = 'success' AND t >= ? AND t <= ? GROUP BY d`, off, from, to)]);
    for (const r of sDep) if (r.d) g(r.d).deposits += usd(r.s);
    for (const r of sWd) if (r.d) g(r.d).withdrawals += usd(r.s);
    for (const r of sNew) if (r.d) g(r.d).newUsers += r.n;
    for (const r of sFee) if (r.d) g(r.d).fees += usd(r.s);
    /* snapshot days are UTC days; they land on the bucket of the same date */
    let sv = 0, sf = 0;
    for (const [d, x] of Object.entries(sd.days)){ if (d < fk || d > tk) continue; g(d).volume += x.v; g(d).fees += x.f; sv += x.v; sf += x.f; }
    const series = Object.values(ser).sort((a, b) => a.d < b.d ? -1 : 1).map(s => ({d: s.d, deposits: r4(s.deposits), withdrawals: r4(s.withdrawals), newUsers: s.newUsers, volume: r4(s.volume), fees: r4(s.fees)}));
    const paid = {n: 0, usd: 0, auto: {n: 0, usd: 0}, manual: {n: 0, usd: 0}};
    for (const r of wdPaid){ const k = r.auto ? "auto" : "manual"; paid[k] = {n: r.n, usd: usd(r.s)}; paid.n += r.n; paid.usd = r4(paid.usd + usd(r.s)); }
    const allTime = !from, tradeVol = allTime ? r4(act.v) : r4(sv), tradeFee = allTime ? r4(act.f) : r4(sf), wdFees = usd(wdFee.s);
    return {
      range: {from, to}, now: t0, tz, bucket: wk ? "week" : "day", trackSince: sd.since,
      users: {total: cnt.total, newInRange: cnt.fresh, today: nToday.n || 0, active: cnt.active, dead: cnt.dead, depositors: cnt.depositors},
      deposits: {n: dep.n || 0, usd: usd(dep.s), belowMin: {n: depBad.n || 0, usd: usd(depBad.s)}},
      withdrawals: {paid, pending: {n: wdPend.n || 0, usd: usd(wdPend.s)}, failed: {n: wdFail.n || 0, usd: usd(wdFail.s)}, refunded: {n: wdRef.n || 0, usd: usd(wdRef.s)}},
      volume: tradeVol, fees: {trading: tradeFee, withdrawal: wdFees, total: r4(tradeFee + wdFees)},
      netFlow: r4(usd(dep.s) - paid.usd), balances: usd(bal.s), series};
  };

  R["admin/report/payments"] = async ({db, body, me}) => {
    adm(me); await ensure(db);
    const {from, to} = rng(body), st = ["success", "failed", "refunded", "pending"].includes(body.status) ? body.status : "all", ty = ["deposit", "withdrawal"].includes(body.type) ? body.type : "all", q = sear(body.q);
    const w = ["p.t >= ?", "p.t <= ?"], b = [from, to];
    if (st !== "all"){ w.push("p.st = ?"); b.push(st); }
    if (ty !== "all"){ w.push("p.type = ?"); b.push(ty); }
    if (q){ w.push("(instr(lower(COALESCE(u.email, '')), ?) > 0 OR instr(lower(COALESCE(u.name, '')), ?) > 0 OR instr(lower(p.tx), ?) > 0 OR p.uid = ? OR p.id = ?)"); b.push(q, q, q, String(body.q).trim(), String(body.q).trim()); }
    const from_ = `FROM (${PAY}) p LEFT JOIN users u ON u.id = p.uid WHERE ${w.join(" AND ")}`;
    const rows = await all(db, `SELECT p.id, p.uid, u.name, u.email, p.type, p.coin, p.net, p.amount, p.usd, p.fee, p.st, p.auto, p.tx, p.t ${from_} ORDER BY p.t DESC LIMIT 500`, ...b);
    const tot = await one(db, `SELECT COUNT(*) AS n, COALESCE(SUM(p.usd), 0) AS s ${from_}`, ...b);
    return {rows: rows.map(r => ({id: r.id, uid: r.uid, name: r.name || "", email: r.email || "", type: r.type, coin: r.coin, net: r.net, amount: r4(r.amount), usd: usd(r.usd), fee: usd(r.fee), status: r.st,
      mode: r.type === "withdrawal" ? (r.auto ? "auto" : "manual") : "", tx: r.tx || "", time: r.t})), total: {n: tot.n || 0, usd: usd(tot.s)}, truncated: (tot.n || 0) > rows.length};
  };

  R["admin/report/segments"] = async ({db, body, me}) => {
    adm(me); await ensure(db);
    const t0 = now(), cut = t0 - TWO, {from, to} = rng(body), seg = ["all", "active", "dead", "depositors", "new"].includes(body.seg) ? body.seg : "all", q = sear(body.q);
    const counts = await segCounts(db, t0, from, to);
    const w = [], b = [];
    if (seg === "active"){ w.push("lu.ls >= ?"); b.push(cut); }
    else if (seg === "dead"){ w.push("lu.created < ? AND lu.ls < ?"); b.push(cut, cut); }
    else if (seg === "depositors") w.push("lu.dep = 1");
    else if (seg === "new"){ w.push("lu.created >= ? AND lu.created <= ?"); b.push(from, to); }
    if (q){ w.push("(instr(lower(lu.email), ?) > 0 OR instr(lower(lu.name), ?) > 0 OR lu.id = ?)"); b.push(q, q, String(body.q).trim()); }
    const rows = await all(db, `WITH lu AS (SELECT u.id, u.name, u.email, u.created, u.blocked, u.extra, ${LS} AS ls, ${IS_DEPOSITOR} AS dep FROM users u WHERE u.role = 'user')
      SELECT lu.id, lu.name, lu.email, lu.created, lu.ls, lu.blocked, json_extract(lu.extra, '$.kyc') AS kyc,
        COALESCE((SELECT SUM(usd) FROM hd_dep WHERE uid = lu.id AND status = 'credited'), 0) + COALESCE((SELECT SUM(amt) FROM deposits WHERE uid = lu.id AND status = 'credited'), 0) AS dep_usd,
        COALESCE((SELECT SUM(usd) FROM hd_wd WHERE uid = lu.id AND status = 'paid'), 0) + COALESCE((SELECT SUM(amt) FROM withdrawals WHERE uid = lu.id AND status = 'paid'), 0) AS wd_usd,
        COALESCE((SELECT SUM(bal) FROM wallets WHERE uid = lu.id), 0) AS bal
      FROM lu ${w.length ? "WHERE " + w.join(" AND ") : ""} ORDER BY ${seg === "active" ? "lu.ls" : "lu.created"} DESC LIMIT 1000`, ...b);
    return {users: rows.map(r => ({id: r.id, name: r.name || "", email: r.email || "", joined: r.created, lastSeen: r.ls || 0, totalDeposit: usd(r.dep_usd), totalWithdraw: usd(r.wd_usd), balance: usd(r.bal), blocked: !!r.blocked, kyc: typeof r.kyc === "string" ? r.kyc : ""})),
      counts: {all: counts.total, active: counts.active, dead: counts.dead, depositors: counts.depositors, new: counts.fresh}, truncated: false};
  };

  /* "/list" copies: same code, treated as reads by the duplicate-request guard and the audit log */
  for (const k of ["stats", "payments", "segments"]) R["admin/report/" + k + "/list"] = R["admin/report/" + k];
}

export async function cron(env, ctx, minute){
  if (minute % 30 !== 5 || !env.DB) return;
  try { await ensure(env.DB); const t = now(), d = new Date(t).toISOString().slice(0, 10);
    const a = (await env.DB.prepare("SELECT COALESCE(SUM(v), 0) AS v, COALESCE(SUM(f), 0) AS f FROM act_tot WHERE p NOT IN ('earn', 'game')").first()) || {v: 0, f: 0};
    await env.DB.batch([
      env.DB.prepare("INSERT OR IGNORE INTO rep_snap (d, v, f, t) VALUES ('0000-00-00', ?, ?, ?)").bind(a.v, a.f, t),
      env.DB.prepare("INSERT INTO rep_snap (d, v, f, t) VALUES (?, ?, ?, ?) ON CONFLICT(d) DO UPDATE SET v = excluded.v, f = excluded.f, t = excluded.t").bind(d, a.v, a.f, t)]);
  } catch {}
}
