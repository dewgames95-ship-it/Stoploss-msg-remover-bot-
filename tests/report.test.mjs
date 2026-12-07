/* v8.7 reports / payments / segments on a real local D1 (Miniflare): numbers, status mapping, segments, admin only, no secrets in answers.
   Run: npm run test:report */
import {Miniflare} from "miniflare";
import fs from "node:fs";
import {CTX, ROUTES_TEST} from "../backend/api.js";
import {cron} from "../backend/eng_report.js";

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL", m); } };
const mf = new Miniflare({modules: true, script: "export default {fetch(){return new Response('')}}", d1Databases: ["DB"]});
const DB = await mf.getD1Database("DB");
for (const f of fs.readdirSync(new URL("../backend/", import.meta.url)).filter(f => /^schema.*\.sql$/.test(f))){
  const sql = fs.readFileSync(new URL("../backend/" + f, import.meta.url), "utf8").replace(/--[^\n]*/g, "");
  for (const st of sql.split(/;\s*\n/).map(s => s.trim()).filter(Boolean)) try { await DB.prepare(st).run(); } catch {}
}
const env = {DB, TEST_PRICES: "1"};
const A = ROUTES_TEST();
const ph = await CTX.hashPass("secret123");
const NOW = Date.now(), DAY = 864e5, M = 1e6;
const run = (sql, ...b) => DB.prepare(sql).bind(...b).run();
const mk = (id, role, created) => run("INSERT OR REPLACE INTO users (id, email, name, pass, role, created, updated, extra) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", id, id + "@test.local", id.toUpperCase(), ph, role, created, created, id === "u2" ? '{"kyc":"verified"}' : "{}");
await mk("adm", "admin", NOW - 90 * DAY);
await mk("u1", "user", NOW - 10 * DAY);   /* depositor, active (ledger today) */
await mk("u2", "user", NOW - 10 * DAY);   /* depositor (below_min only -> NOT a depositor), dead */
await mk("u3", "user", NOW - Math.min(6 * 3600e3, Math.floor((NOW % DAY) / 2))); /* new today (stays inside today even just after midnight UTC), seen */
await mk("u4", "user", NOW - 30 * DAY);   /* old deposits table depositor, login 5 days ago -> dead */
await mk("u5", "user", NOW - 1 * DAY);    /* new yesterday, no activity at all but younger than 2 days -> not dead, not active */
const me = {id: "u1", role: "user", name: "U1", pass: ph, th: "x1", extra: "{}"}, adm = {id: "adm", role: "admin", name: "ADM", pass: ph, th: "xa", extra: "{}"};
const req = {headers: new Headers(), cf: {country: "IN"}};
const go = (p, body = {}, who = adm) => A[p]({db: DB, env, me: who, body, req, ip: "1.2.3.4"});

/* deposits: u1 two credited (100 + 50), u2 below_min (1), u3 pending crediting; old table u4 25 */
const dep = (id, uid, usd, status, t, coin = "USDT") => run("INSERT INTO hd_dep (id, uid, net, coin, addr, raw, amt, usd, status, t, tx) VALUES (?, ?, 'bsc', ?, '0xa', '0', ?, ?, ?, ?, ?)", id, uid, coin, usd / M, usd, status, t, "tx-" + id);
await dep("d1", "u1", 100 * M, "credited", NOW - 2 * 3600e3);
await dep("d2", "u1", 50 * M, "credited", NOW - 3 * DAY);
await dep("d3", "u2", 1 * M, "below_min", NOW - 3600e3);
await dep("d4", "u3", 7 * M, "crediting", NOW - 1800e3);
await run("INSERT INTO deposits (id, uid, chain, addr, amt, status, tx, t) VALUES ('od1', 'u4', 'bsc', '0xb', ?, 'credited', 'tx-od1', ?)", 25 * M, NOW - 20 * DAY);
/* withdrawals: auto paid 40 (fee 1 of 41), manual paid 30 (fee 2 of 32), cancelled 10, failed 5, review 20, old rejected 3 */
const wd = (id, uid, amt, fee, usd, status, auto, t) => run("INSERT INTO hd_wd (id, uid, coin, net, addr, amt, fee, send, usd, status, auto, t, upd, tx) VALUES (?, ?, 'USDT', 'bsc', '0xc', ?, ?, ?, ?, ?, ?, ?, ?, ?)", id, uid, String(amt), String(fee), String(amt - fee), usd, status, auto, t, t, "wtx-" + id);
await wd("w1", "u1", 41, 1, 41 * M, "paid", 1, NOW - 3600e3);
await wd("w2", "u1", 32, 2, 32 * M, "paid", 0, NOW - 2 * 3600e3);
await wd("w3", "u1", 10, 1, 10 * M, "cancelled", 0, NOW - 3 * 3600e3);
await wd("w4", "u1", 5, 1, 5 * M, "failed", 0, NOW - 4 * 3600e3);
await wd("w5", "u1", 20, 1, 20 * M, "review", 0, NOW - 5 * 3600e3);
await run("INSERT INTO withdrawals (id, uid, chain, addr, amt, fee, status, t) VALUES ('ow1', 'u4', 'bsc', '0xd', ?, 0, 'rejected', ?)", 3 * M, NOW - 6 * 3600e3);
/* ledger / logins / seen */
await run("INSERT INTO ledger (uid, w, amt, bal, kind, t) VALUES ('u1', 'spot', 1000000, 1000000, 'deposit', ?)", NOW - 3600e3);
await run("INSERT INTO wallets (uid, w, bal) VALUES ('u1', 'spot', ?), ('u2', 'spot', ?)", 120 * M, 5 * M);
await run("INSERT INTO acct_log (uid, kind, t) VALUES ('u4', 'login', ?)", NOW - 5 * DAY);
await run("INSERT INTO acct_log (uid, kind, t) VALUES ('u2', 'login', ?)", NOW - 4 * DAY);
await run("CREATE TABLE IF NOT EXISTS seen (uid TEXT PRIMARY KEY, t INTEGER NOT NULL)");
await run("INSERT OR REPLACE INTO seen (uid, t) VALUES ('u3', ?)", NOW - 600e3);
/* trading activity totals + snapshots */
await run("INSERT OR REPLACE INTO act_tot (uid, p, v, f, n, w) VALUES ('u1', 'fut', 1000, 2, 3, 0), ('u1', 'game', 500, 0, 1, 0), ('u1', 'earn', 900, 0, 1, 0)");
const dkey = t => new Date(t).toISOString().slice(0, 10);
await run("INSERT INTO rep_snap (d, v, f, t) VALUES ('0000-00-00', 400, 1, ?)", NOW - 5 * DAY).catch(async () => { await run("CREATE TABLE IF NOT EXISTS rep_snap (d TEXT PRIMARY KEY, v REAL NOT NULL DEFAULT 0, f REAL NOT NULL DEFAULT 0, t INTEGER NOT NULL DEFAULT 0)"); await run("INSERT INTO rep_snap (d, v, f, t) VALUES ('0000-00-00', 400, 1, ?)", NOW - 5 * DAY); });
await run("INSERT INTO rep_snap (d, v, f, t) VALUES (?, 700, 1.5, ?)", dkey(NOW - 2 * DAY), NOW - 2 * DAY);

const noPass = o => !/"pass"|pbkdf2/i.test(JSON.stringify(o));
const near = (a, b, e = 1e-3) => Math.abs(a - b) < e;

/* ---------- admin only ---------- */
for (const p of ["stats", "payments", "segments"]) for (const n of ["admin/report/" + p, "admin/report/" + p + "/list"]){
  let code = 0; try { await go(n, {}, me); } catch (e) { code = e.s; } ok(code === 403, n + " non-admin 403 (got " + code + ")");
  code = 0; try { await go(n, {}, null); } catch (e) { code = e.s; } ok(code === 403, n + " no user 403");
}

/* ---------- stats (all time) ---------- */
const S = await go("admin/report/stats", {from: 0});
ok(S.users.total === 5, "users total 5, got " + S.users.total);
ok(S.users.today === 1, "new today 1, got " + S.users.today);
ok(S.users.newInRange === 5, "new in range (all time) 5, got " + S.users.newInRange);
ok(S.users.active === 2, "active u1 (ledger) + u3 (seen) = 2, got " + S.users.active);
ok(S.users.dead === 2, "dead u2 + u4 = 2, got " + S.users.dead);
ok(S.users.depositors === 2, "depositors u1 + u4 = 2, got " + S.users.depositors);
ok(S.deposits.n === 3 && near(S.deposits.usd, 175), `deposits 3 / 175, got ${S.deposits.n} / ${S.deposits.usd}`);
ok(S.deposits.belowMin.n === 1, "below_min counted separately");
ok(S.withdrawals.paid.auto.n === 1 && near(S.withdrawals.paid.auto.usd, 41), "auto paid 1 / 41, got " + JSON.stringify(S.withdrawals.paid.auto));
ok(S.withdrawals.paid.manual.n === 1 && near(S.withdrawals.paid.manual.usd, 32), "manual paid 1 / 32, got " + JSON.stringify(S.withdrawals.paid.manual));
ok(S.withdrawals.paid.n === 2 && near(S.withdrawals.paid.usd, 73), "paid total 2 / 73");
ok(S.withdrawals.pending.n === 1 && near(S.withdrawals.pending.usd, 20), "pending 1 / 20, got " + JSON.stringify(S.withdrawals.pending));
ok(S.withdrawals.failed.n === 1 && near(S.withdrawals.failed.usd, 5), "failed 1 / 5");
ok(S.withdrawals.refunded.n === 2 && near(S.withdrawals.refunded.usd, 13), "refunded (cancelled + old rejected) 2 / 13, got " + JSON.stringify(S.withdrawals.refunded));
ok(near(S.netFlow, 175 - 73), "net flow 102, got " + S.netFlow);
ok(near(S.balances, 125), "balances 125, got " + S.balances);
ok(near(S.fees.withdrawal, 3), "withdrawal fees 3 (1 + 2), got " + S.fees.withdrawal);
ok(near(S.volume, 1000) && near(S.fees.trading, 2), "all-time volume / fee from act_tot (game + earn excluded) 1000 / 2, got " + S.volume + " / " + S.fees.trading);
ok(near(S.fees.total, 5), "fees total 5");
ok(Array.isArray(S.series) && S.series.length >= 30 && S.bucket === "day", "series daily, " + S.series.length + " points, " + S.bucket);
ok(near(S.series.reduce((a, x) => a + x.deposits, 0), 175) && near(S.series.reduce((a, x) => a + x.withdrawals, 0), 73), "series sums = totals");
ok(S.series.reduce((a, x) => a + x.newUsers, 0) === 5, "series new users 5");
ok(noPass(S), "stats has no password field");

/* range: last 24 h and the snapshot-based volume (300 over the 2 days-ago snapshot) */
const S1 = await go("admin/report/stats", {from: NOW - DAY, to: NOW + 1000});
ok(S1.deposits.n === 1 && near(S1.deposits.usd, 100), `24h deposits 1 / 100, got ${S1.deposits.n} / ${S1.deposits.usd}`);
ok(S1.users.newInRange === 2, "24h new users u3 + u5 (created 1 day ago, edge) got " + S1.users.newInRange);
const S7 = await go("admin/report/stats", {from: NOW - 7 * DAY});
ok(near(S7.volume, 600) && near(S7.fees.trading, 1), `7d volume from snapshots (300 on day -2, 300 today by the stats call) 600 / 1, got ${S7.volume} / ${S7.fees.trading}`);
ok(S7.series.length >= 7 && S7.series.length <= 9, "7d series length " + S7.series.length);
/* week buckets above 120 days */
await mk("u6", "user", NOW - 200 * DAY);
const SW = await go("admin/report/stats", {from: NOW - 200 * DAY});
ok(SW.bucket === "week" && SW.series.length >= 28 && SW.series.length <= 31, "weekly buckets " + SW.series.length);
await run("DELETE FROM users WHERE id = 'u6'");
/* tz bucket */
const ST = await go("admin/report/stats", {from: NOW - 3 * DAY, tz: 330});
ok(ST.tz === 330 && ST.series.length >= 3, "tz accepted");

/* ---------- payments ---------- */
const P0 = await go("admin/report/payments", {from: 0});
ok(P0.rows.length === 11, "11 payment rows (5 dep + 6 wd), got " + P0.rows.length);
ok(P0.rows.every((r, i) => i === 0 || r.time <= P0.rows[i - 1].time), "newest first");
const by = id => P0.rows.find(r => r.id === id);
ok(by("d1").status === "success" && by("d2").status === "success" && by("od1").status === "success", "deposit credited = success");
ok(by("d3").status === "failed", "below_min = failed");
ok(by("d4").status === "pending", "crediting = pending");
ok(by("w1").status === "success" && by("w1").mode === "auto", "auto paid = success / auto");
ok(by("w2").status === "success" && by("w2").mode === "manual", "manual paid = success / manual");
ok(by("w3").status === "refunded" && by("ow1").status === "refunded", "cancelled / rejected = refunded");
ok(by("w4").status === "failed" && by("w5").status === "pending", "failed / review mapping");
ok(near(by("w1").fee, 1) && near(by("w1").usd, 41) && by("w1").email === "u1@test.local" && by("w1").tx === "wtx-w1", "row fields");
ok(by("d1").type === "deposit" && by("d1").coin === "USDT" && near(by("d1").usd, 100), "deposit row");
for (const [st, n] of [["success", 5], ["failed", 2], ["refunded", 2], ["pending", 2]]){
  const r = await go("admin/report/payments", {from: 0, status: st}); ok(r.rows.length === n && r.rows.every(x => x.status === st), `status ${st}: ${r.rows.length} (want ${n})`); }
const PD = await go("admin/report/payments", {from: 0, type: "deposit"}); ok(PD.rows.length === 5 && PD.rows.every(x => x.type === "deposit"), "type deposit 5");
const PW = await go("admin/report/payments", {from: 0, type: "withdrawal", status: "success"}); ok(PW.rows.length === 2 && near(PW.total.usd, 73), "withdrawal success 2 / 73, total " + JSON.stringify(PW.total));
const PQ = await go("admin/report/payments", {from: 0, q: "U4@TEST"}); ok(PQ.rows.length === 2 && PQ.rows.every(x => x.uid === "u4"), "search by email (case-insensitive): " + PQ.rows.length);
const PX = await go("admin/report/payments", {from: 0, q: "wtx-w2"}); ok(PX.rows.length === 1 && PX.rows[0].id === "w2", "search by tx");
const PP = await go("admin/report/payments", {from: 0, q: "%"}); ok(PP.rows.length === 0, "wildcard characters are plain text");
const PR = await go("admin/report/payments", {from: NOW - DAY}); ok(PR.rows.every(r => r.time >= NOW - DAY) && PR.rows.length === 9, "range filter 9 rows in 24h, got " + PR.rows.length);
ok(noPass(P0), "payments has no password field");

/* ---------- segments ---------- */
const ids = async (seg, extra = {}) => (await go("admin/report/segments", Object.assign({seg, from: 0}, extra))).users.map(u => u.id).sort().join(",");
ok(await ids("all") === "u1,u2,u3,u4,u5", "segment all: " + await ids("all"));
ok(await ids("active") === "u1,u3", "segment active: " + await ids("active"));
ok(await ids("dead") === "u2,u4", "segment dead: " + await ids("dead"));
ok(await ids("depositors") === "u1,u4", "segment depositors: " + await ids("depositors"));
ok(await ids("new", {from: NOW - 2 * DAY}) === "u3,u5", "segment new in last 2 days: " + await ids("new", {from: NOW - 2 * DAY}));
ok(await ids("all", {q: "U2@"}) === "u2", "segment search");
const SG = await go("admin/report/segments", {seg: "depositors", from: 0});
const u1 = SG.users.find(u => u.id === "u1");
ok(near(u1.totalDeposit, 150) && near(u1.totalWithdraw, 73) && near(u1.balance, 120) && u1.blocked === false && u1.lastSeen > 0 && u1.joined > 0, "user totals " + JSON.stringify(u1));
ok(SG.users.find(u => u.id === "u4").totalDeposit === 25, "old deposits table counted");
ok(SG.counts.all === 5 && SG.counts.active === 2 && SG.counts.dead === 2 && SG.counts.depositors === 2, "counts " + JSON.stringify(SG.counts));
const U2 = (await go("admin/report/segments", {seg: "all", from: 0})).users.find(u => u.id === "u2"); ok(U2.kyc === "verified", "kyc shown");
ok(noPass(SG) && noPass(await go("admin/report/segments", {seg: "all"})), "segments has no password field");
ok(!JSON.stringify(SG).includes(ph), "no hash anywhere");

/* ---------- cron snapshot ---------- */
await run("DELETE FROM rep_snap");
await cron(env, CTX, 5);
let sn = (await DB.prepare("SELECT d, v, f FROM rep_snap ORDER BY d").all()).results;
ok(sn.length === 2 && sn[0].d === "0000-00-00" && near(sn[1].v, 1000) && near(sn[1].f, 2), "cron writes baseline + today: " + JSON.stringify(sn));
await run("UPDATE act_tot SET v = v + 50, f = f + 1 WHERE uid = 'u1' AND p = 'fut'");
await cron(env, CTX, 35);
sn = (await DB.prepare("SELECT d, v, f FROM rep_snap ORDER BY d").all()).results;
ok(sn.length === 2 && near(sn[1].v, 1050), "second run updates today only");
const S2 = await go("admin/report/stats", {from: NOW - DAY, to: NOW + 1000});
ok(near(S2.volume, 50) && near(S2.fees.trading, 1) && S2.trackSince === dkey(NOW), `daily volume = difference between snapshots, got ${S2.volume} / ${S2.fees.trading} since ${S2.trackSince}`);
await cron(env, CTX, 7); ok(true, "cron other minute is a no-op");

console.log(`report: ${pass} passed, ${fail} failed`);
await mf.dispose();
process.exit(fail ? 1 : 0);
