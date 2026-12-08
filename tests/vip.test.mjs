/* v9.4 VIP Investment Plans on a real local D1 (Miniflare). Run: npm run test:vip
   Invest from Spot / Funding, min / max / balance / plan off / paused / Demo / frozen refused, max 20 running plans (also in parallel),
   daily profit to Funding with exact amounts over simulated days (fake clock VIP_TEST.setNow), exactly once under 20 parallel crons,
   principal back at the end, an admin edit never changes a running plan, the one-time old Earn refund (exact, runs once), ledger == balance. */
import {Miniflare} from "miniflare";
import fs from "node:fs";
import {CTX, ROUTES_TEST} from "../backend/api.js";
import {cron as vipCron, VIP_TEST} from "../backend/eng_vip.js";
import {earnRefundAll, gcfgClear} from "../backend/eng_more.js";
import {move, balances} from "../backend/wallet.js";

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL", m); } };
const mf = new Miniflare({modules: true, script: "export default {fetch(){return new Response('')}}", d1Databases: ["DB"]});
const DB = await mf.getD1Database("DB");
for (const f of fs.readdirSync(new URL("../backend/", import.meta.url)).filter(f => /^schema.*\.sql$/.test(f))){
  const sql = fs.readFileSync(new URL("../backend/" + f, import.meta.url), "utf8").replace(/--[^\n]*/g, "");
  for (const st of sql.split(/;\s*\n/).map(s => s.trim()).filter(Boolean)) try { await DB.prepare(st).run(); } catch {}
}
const env = {DB, TEST_PRICES: "1"};
const R = ROUTES_TEST(), ph = await CTX.hashPass("secret123"), req = {headers: new Headers(), cf: {country: "IN"}, url: "https://x.test/api/x"};
const U = {};
async function mk(id, role = "user"){
  await DB.prepare("INSERT OR IGNORE INTO users (id, email, name, pass, role, created, updated) VALUES (?, ?, ?, ?, ?, 0, 0)").bind(id, id + "@test.local", id.toUpperCase(), ph, role).run();
  U[id] = {id, role, name: id.toUpperCase(), pass: ph, extra: "{}", email: id + "@test.local", th: "th-" + id};
}
for (const u of ["u1", "u2", "u3", "u4"]) await mk(u); await mk("own", "admin");
let nn = 0;
const go = (p, body, who) => R[p]({db: DB, env, me: typeof who === "string" ? U[who] : who, body: Object.assign({n: ++nn}, body), req, ip: "1.2.3.4", wait: () => {}});
const err = async f => { try { await f(); return null; } catch (e) { return e; } };
const clr = () => DB.prepare("DELETE FROM attempts").run();
const bal = async (w, uid = "u1") => (await balances(DB, uid))[w] || 0;
const near = (a, b, e = 1e-6) => Math.abs(a - b) < e;
const r6 = v => Math.round(v * 1e6) / 1e6;
const DAY = 864e5, YR = 365 * DAY;
async function inStep(msg){
  const r = (await DB.prepare("SELECT w.uid, w.w, w.bal, COALESCE((SELECT SUM(amt) FROM ledger l WHERE l.uid = w.uid AND l.w = w.w), 0) AS led FROM wallets w").all()).results;
  ok(r.every(x => x.bal === x.led && x.bal >= 0), "ledger = balance after " + msg + " " + JSON.stringify(r.filter(x => x.bal !== x.led || x.bal < 0)));
}
const led = async (uid, kind, ref) => (await DB.prepare("SELECT COUNT(*) n, COALESCE(SUM(amt), 0) s FROM ledger WHERE uid = ? AND kind = ?" + (ref ? " AND ref = ?" : "")).bind(...[uid, kind].concat(ref ? [ref] : [])).first());
/* owner Fund Password, then admin settings through sync/push like the panel (A.saveAdmin) */
await go("auth/fundpass", {pass: "secret123", fp: "739204"}, "own");
const setVip = async vip => { await go("sync/push", {cfg: [{k: "nt_admin", v: JSON.stringify({vip})}], fundpass: "739204"}, "own"); gcfgClear("nt_admin"); };

/* ================= old Earn refund migration (first: the cron below would otherwise find nothing and mark it done) ================= */
{
  const t = Date.now(), l1 = t - 3 * DAY - 3600e3, l2 = t - 40 * DAY - 7200e3;
  await move(DB, "u3", "earn", 25, "test");   /* a balance left in the Earn wallet */
  await DB.prepare("INSERT INTO earn_pos (id, uid, coin, days, flex, apr, amount, qty, start, last, auto) VALUES ('ea1', 'u3', 'USDT', 36500, 1, 0.48, 100, 100, ?, ?, 0)").bind(l1 - DAY, l1).run();
  await DB.prepare("INSERT INTO earn_pos (id, uid, coin, days, flex, apr, amount, qty, start, last, auto) VALUES ('ea2', 'u3', 'BTC', 60, 0, 0.1, 200, 0.002, ?, ?, 0)").bind(l2, l2).run();
  await DB.prepare("INSERT INTO earn_pos (id, uid, coin, days, flex, apr, amount, qty, start, last, auto) VALUES ('ea3', 'u4', 'ETH', 30, 0, 0.2, 50, 0.01, ?, ?, 1)").bind(t - 31 * DAY, t - 31 * DAY).run();
  const e1 = r6(100 + 100 * 0.48 * 3 * DAY / YR), e2 = r6(200 + 200 * 0.1 * 40 * DAY / YR), e3 = r6(50 + 50 * 0.2 * 30 * DAY / YR);
  const f3 = await bal("funding", "u3"), f4 = await bal("funding", "u4");
  const st = await go("earn/state", {}, "u3");   /* the user's own refund runs on first open too */
  ok(st.locked.length === 0 && st.moved, "earn/state returns no positions");
  ok(near(await bal("funding", "u3") - f3, e1 + e2 + 25, 1e-5), `u3 refund exact: +${(await bal("funding", "u3") - f3).toFixed(6)} = ${(e1 + e2 + 25).toFixed(6)}`);
  ok(near(await bal("earn", "u3"), 0), "u3 Earn wallet emptied");
  await Promise.all([...Array(20)].map(() => earnRefundAll(env)));
  ok(near(await bal("funding", "u4") - f4, e3, 1e-5), `u4 refund exact under 20 parallel runs: +${(await bal("funding", "u4") - f4).toFixed(6)} = ${e3}`);
  ok(near(await bal("funding", "u3") - f3, e1 + e2 + 25, 1e-5), "u3 not paid again by the cron");
  ok((await DB.prepare("SELECT COUNT(*) n FROM earn_pos").first()).n === 0, "every old Earn position is closed");
  const lr = await led("u3", "earn_refund"); ok(lr.n === 4, "u3 ledger: 2 positions + earn debit + funding credit = 4 rows (" + lr.n + ")");
  await earnRefundAll(env);
  ok(!!(await DB.prepare("SELECT 1 FROM gcfg WHERE k = 'nt_mig_earn_v94'").first()), "done flag written once nothing is left");
  await DB.prepare("INSERT INTO earn_pos (id, uid, coin, days, flex, apr, amount, qty, start, last, auto) VALUES ('ea9', 'u4', 'USDT', 36500, 1, 0.48, 10, 10, ?, ?, 0)").bind(t - 5 * DAY, t - 5 * DAY).run();
  const f4b = await bal("funding", "u4"); await earnRefundAll(env); await vipCron(env, CTX);
  ok(near(await bal("funding", "u4"), f4b) && (await DB.prepare("SELECT COUNT(*) n FROM earn_pos").first()).n === 1, "migration runs only once (flag)");
  await DB.prepare("DELETE FROM earn_pos WHERE id = 'ea9'").run();
  const e = await err(() => go("earn/sub", {coin: "USDT", usd: 20}, "u3")); ok(e && /moved to VIP/i.test(e.message), "earn/sub refused: " + (e && e.message));
  await inStep("earn refund");
}

/* ================= plans ================= */
const pl = await go("vip/plans", {}, "u1");
ok(pl.enabled && pl.plans.length === 5 && pl.plans[0].id === "p1" && pl.plans[2].popular && pl.plans[4].tag === "Best rate", "default plans: 5, p3 popular, p5 Best rate");
ok(pl.plans[1].min === 100 && pl.plans[1].max === 1000 && pl.plans[1].days === 60 && pl.plans[1].rate === 0.011 && pl.plans[1].fee === 10, "VIP 2 terms");

/* ================= invest ================= */
const T0 = Date.UTC(2026, 0, 1, 10, 0, 0);
VIP_TEST.setNow(() => T0);
await move(DB, "u1", "spot", 1000, "test"); await move(DB, "u1", "funding", 500, "test");
const s1 = await go("vip/invest", {pid: "p2", amount: 300, from: "spot"}, "u1");
ok(near(await bal("spot"), 700) && s1.active.length === 1 && s1.active[0].amount === 300 && s1.active[0].src === "spot", "invest 300 from Spot");
const s2 = await go("vip/invest", {pid: "p1", amount: 50.129, from: "funding"}, "u1");
ok(near(await bal("funding"), 500 - 50.12) && s2.active.length === 2, "invest 50.12 from Funding (2 decimals)");
ok(near(s2.totals.invested, 350.12) && s2.balances.spot === 700 && near(s2.balances.funding, 449.88) && s2.totals.nextPayAt === T0 + DAY, "state totals + balances + next payout");
for (const [b, re, m] of [[{pid: "p1", amount: 5, from: "spot"}, /Minimum/, "below min"], [{pid: "p1", amount: 101, from: "spot"}, /Maximum/, "above max"],
  [{pid: "p3", amount: 1000, from: "funding"}, /Insufficient/, "more than balance"], [{pid: "p1", amount: 20, from: "futures"}, /Spot or Funding/, "bad wallet"],
  [{pid: "p1", amount: "abc", from: "spot"}, /valid amount/, "not a number"], [{pid: "p1", amount: Infinity, from: "spot"}, /valid amount/, "Infinity"],
  [{pid: "zz", amount: 20, from: "spot"}, /not available/, "unknown plan"], [{pid: "p1", amount: 20, from: "spot", demo: true}, /Demo/, "Demo not on the server"]]){
  await clr(); const e = await err(() => go("vip/invest", b, "u1")); ok(e && re.test(e.message), m + ": " + (e && e.message));
}
ok(near(await bal("spot"), 700) && near(await bal("funding"), 449.88), "refused invests take nothing");
{ const fr = Object.assign({}, U.u1, {extra: JSON.stringify({frozen: true})}); const e = await err(() => go("vip/invest", {pid: "p1", amount: 20, from: "spot"}, fr)); ok(e && /frozen/i.test(e.message), "frozen account refused"); }
await inStep("invest");

/* ================= daily profit ================= */
const net2 = r6(300 * 0.011 / 100 * 0.9), net1 = r6(50.12 * 0.010 / 100 * 0.9);
VIP_TEST.setNow(() => T0 + 3 * DAY - 1000);
const fA = await bal("funding"); await go("vip/state", {}, "u1");
ok(near(await bal("funding"), fA + 2 * net2 + 2 * net1), `day 2.99: 2 days paid (${(await bal("funding") - fA).toFixed(6)})`);
VIP_TEST.setNow(() => T0 + 3 * DAY + 5000);
const st3 = await go("vip/state", {}, "u1");
ok(near(await bal("funding"), fA + 3 * net2 + 3 * net1), `day 3: exactly 3 days paid: +${(await bal("funding") - fA).toFixed(6)} = ${(3 * net2 + 3 * net1).toFixed(6)}`);
const p2 = st3.active.find(p => p.pid === "p2");
ok(p2.last === 3 && near(p2.paid, 3 * net2) && p2.daily === net2 && p2.nextPayAt === T0 + 4 * DAY, "position: day 3, paid, daily, next payout");
ok(near(st3.totals.paidTotal, 3 * net2 + 3 * net1) && near(st3.totals.paidToday, 3 * net2 + 3 * net1), `totals paidTotal / paidToday (${st3.totals.paidToday})`);
{ const l = await led("u1", "vip_profit"); ok(l.n === 6, "one ledger row per day per plan (" + l.n + ")"); }
await inStep("daily");

/* admin edit (rate x 100, fee 0) never changes a running plan */
await setVip({enabled: true, plans: [{id: "p1", tier: "VIP 1", name: "Beginner", days: 90, rate: 1, fee: 0, min: 10, max: 100, on: true, order: 1},
  {id: "p2", tier: "VIP 2", name: "Starter", days: 60, rate: 2, fee: 0, min: 100, max: 1000, on: false, order: 2, banner: "javascript:alert(1)", logo: "/media/x.png"}]});
{ const pv = await go("vip/plans", {}, "u1"); ok(pv.plans.length === 1 && pv.plans[0].rate === 1, "admin plans: p2 hidden when off"); }
await clr(); { const e = await err(() => go("vip/invest", {pid: "p2", amount: 100, from: "spot"}, "u1")); ok(e && /not available/.test(e.message), "plan off: invest refused"); }

/* ================= exactly once: 20 crons at once ================= */
VIP_TEST.setNow(() => T0 + 10 * DAY + 1000);
const fB = await bal("funding");
await Promise.all([...Array(20)].map(() => vipCron(env, CTX)));
ok(near(await bal("funding"), fB + 7 * net2 + 7 * net1), `20 parallel crons: days 4-10 paid once: +${(await bal("funding") - fB).toFixed(6)} = ${(7 * net2 + 7 * net1).toFixed(6)}`);
{ const l = await led("u1", "vip_profit"); ok(l.n === 20, "20 profit rows after 10 days (" + l.n + ")"); }
await inStep("parallel crons");

/* ================= principal at the end (p2: 60 days) ================= */
VIP_TEST.setNow(() => T0 + 75 * DAY);
const fC = await bal("funding"), id2 = p2.id;
await Promise.all([...Array(20)].map((_, i) => i % 2 ? vipCron(env, CTX) : go("vip/state", {}, "u1")));
ok(near(await bal("funding"), fC + 50 * net2 + 300 + 65 * net1), `p2 finished: 50 days + 300 principal, p1 to day 75: +${(await bal("funding") - fC).toFixed(6)}`);
{ const l = await led("u1", "vip_principal", id2); ok(l.n === 1 && l.s === 300e6, "principal paid once"); }
{ const l = await led("u1", "vip_profit", id2); ok(l.n === 60 && near(l.s / 1e6, 60 * net2, 1e-5), "p2: exactly 60 profit rows at the ORIGINAL rate"); }
const st4 = await go("vip/state", {}, "u1");
ok(st4.active.length === 1 && st4.history.length === 1 && st4.history[0].st === 1 && near(st4.history[0].paid, 60 * net2) && st4.history[0].doneT === T0 + 75 * DAY, "history: finished plan with total profit");
VIP_TEST.setNow(() => T0 + 200 * DAY); await vipCron(env, CTX);
{ const l = await led("u1", "vip_principal"); const s5 = await go("vip/state", {}, "u1"); ok(l.n === 2 && s5.active.length === 0 && s5.totals.nextPayAt === null, "p1 finished after 90 days, principal back"); }
await inStep("principal");

/* ================= paused / max 20 running plans ================= */
await setVip({enabled: false, plans: [{id: "p1", tier: "VIP 1", name: "Beginner", days: 90, rate: 0.01, fee: 10, min: 10, max: 100, on: true, order: 1}]});
await clr(); { const e = await err(() => go("vip/invest", {pid: "p1", amount: 20, from: "spot"}, "u2")); ok(e && /paused/i.test(e.message), "VIP paused: invest refused"); }
await setVip({enabled: true, plans: [{id: "p1", tier: "VIP 1", name: "Beginner", days: 90, rate: 0.01, fee: 10, min: 10, max: 100, on: true, order: 1}]});
await move(DB, "u2", "spot", 1000, "test");
for (let i = 0; i < 19; i++) await DB.prepare("INSERT INTO vip_pos (id, uid, pid, tier, name, amount, rate, fee, days, src, start, last, paid, st) VALUES (?, 'u2', 'p1', 'VIP 1', 'Beginner', 0, 0.01, 10, 90, 'spot', ?, 0, 0, 0)").bind("vx" + i, T0 + 200 * DAY).run();
await clr();
const rs = await Promise.allSettled([...Array(6)].map((_, i) => go("vip/invest", {pid: "p1", amount: 10 + i, from: "spot"}, "u2")));
const nOk = rs.filter(x => x.status === "fulfilled").length, spent = 1000 - await bal("spot", "u2");
ok(nOk === 1 && (await DB.prepare("SELECT COUNT(*) n FROM vip_pos WHERE uid = 'u2' AND st = 0").first()).n === 20, `max 20 running plans, 6 at once: ${nOk} went through`);
ok(rs.some(x => x.status === "rejected" && /at most 20/.test(x.reason.message)) && spent >= 10 && spent <= 15, "refused invests take nothing (spent " + spent + ")");
await inStep("max 20");

/* ================= admin list ================= */
{ const e = await err(() => go("admin/vip/list", {}, "u1")); ok(e && e.s === 403, "admin/vip/list refuses a user"); }
const al = await go("admin/vip/list", {status: "all"}, "own");
ok(al.totals.active === 20 && al.positions.length === 22 && al.positions.some(p => p.email === "u1@test.local"), "admin list: totals + positions with email");
const ad = await go("admin/vip/list", {status: "done", q: "u1@"}, "own");
ok(ad.positions.length === 2 && ad.positions.every(p => p.st === 1), "admin list: status + search");
ok(near(al.totals.paidOut, 60 * net2 + 90 * net1, 1e-5) && al.totals.due24h >= 0, "admin list: paid out");

VIP_TEST.setNow(null);
console.log(`vip: ${pass}/${pass + fail} passed`);
await mf.dispose();
process.exit(fail ? 1 : 0);
