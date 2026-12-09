/* v9.4 VIP Investment Plans on a real local D1 (Miniflare). Run: npm run test:vip
   Invest from Spot / Funding, min / max / balance / plan off / paused / Demo / frozen refused, max 20 running plans (also in parallel),
   daily profit to Funding with exact amounts over simulated days (fake clock VIP_TEST.setNow), exactly once under 20 parallel crons,
   principal back at the end, an admin edit never changes a running plan, the one-time old Earn refund (exact, runs once), ledger == balance.
   v9.4 rules: day 1 paid in advance at invest, day i at start + i*24h, principal at start + days*24h, auto-reinvest (compounding + toggle),
   credit notices (alerts, vip/state credits, vip/seen), Profit share defaults + feeLabel, activation steps, activity hook (vip_act). */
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
for (const u of ["u1", "u2", "u3", "u4", "u5"]) await mk(u); await mk("own", "admin");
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
ok(pl.plans[1].min === 100 && pl.plans[1].max === 1000 && pl.plans[1].days === 60 && pl.plans[1].rate === 0.011, "VIP 2 terms");
ok(pl.plans.map(p => p.fee).join() === "30,20,15,10,5" && pl.plans.every(p => p.feeLabel === "Profit share"), "Profit share defaults 30/20/15/10/5 + label");
ok(pl.plans.every((p, i) => p.banner === `assets/vip/banner${i + 1}.svg` && p.logo === `assets/vip/logo${i + 1}.svg`), "default banner / logo assets");

/* notifications written by ctx.alert (in-app rows) */
const alerts = async (uid, title) => (await DB.prepare("SELECT v FROM recs WHERE k = 'nt_adm_msgq' AND uid = ?").bind(uid).all()).results.map(r => JSON.parse(r.v)).filter(m => m.title === title);

/* ================= invest: day 1 in advance ================= */
const T0 = Date.UTC(2026, 0, 1, 10, 0, 0);
VIP_TEST.setNow(() => T0);
await move(DB, "u1", "spot", 1000, "test"); await move(DB, "u1", "funding", 500, "test");
const net2 = r6(300 * 0.011 / 100 * 0.8), net1 = r6(50.12 * 0.010 / 100 * 0.7);
const s1 = await go("vip/invest", {pid: "p2", amount: 300, from: "spot"}, "u1");
ok(near(await bal("spot"), 700) && s1.active.length === 1 && s1.active[0].amount === 300 && s1.active[0].src === "spot", "invest 300 from Spot");
ok(near(await bal("funding"), 500 + net2) && s1.active[0].last === 1 && near(s1.active[0].paid, net2), `day 1 profit credited at invest: +${net2}, last = 1`);
ok(s1.active[0].nextPayAt === T0 + DAY && s1.active[0].endAt === T0 + 60 * DAY && s1.active[0].auto === false && s1.active[0].amount0 === 300, "next payout = same clock time tomorrow, end = start + 60 days");
ok(JSON.stringify(s1.steps) === JSON.stringify(["Checking your Spot balance", "Reserving 300 USDT for VIP 2 Starter", "Starting your 60-day plan", "Crediting today's profit to your Funding wallet", "Plan active"]), "activation steps: " + JSON.stringify(s1.steps));
{ const a = await alerts("u1", "Daily profit credited"); ok(a.length === 1 && a[0].body === `${net2} USDT from VIP 2 Starter was credited to your Funding wallet. You can withdraw it now.` && a[0].link === "#/earn", "credit alert at invest: " + (a[0] && a[0].body)); }
const s2 = await go("vip/invest", {pid: "p1", amount: 50.129, from: "funding"}, "u1");
ok(near(await bal("funding"), 500 + net2 - 50.12 + net1) && s2.active.length === 2, "invest 50.12 from Funding (2 decimals) + its day 1");
ok(s2.steps[0] === "Checking your Funding balance" && s2.steps[2] === "Starting your 90-day plan", "steps follow the wallet and days");
ok(near(s2.totals.invested, 350.12) && s2.balances.spot === 700 && s2.totals.nextPayAt === T0 + DAY, "state totals + balances + next payout");
ok(s2.credits.length === 2 && s2.credits[0].auto === false && s2.credits.some(c => c.pos === s1.id && near(c.amount, net2) && c.name === "VIP 2 Starter"), "credits: the two day-1 credits");
ok(s2.active.every(p => Array.isArray(p.activity) && p.activity.length === 0), "activity is empty (no made-up rows)");
for (const [b, re, m] of [[{pid: "p1", amount: 5, from: "spot"}, /Minimum/, "below min"], [{pid: "p1", amount: 101, from: "spot"}, /Maximum/, "above max"],
  [{pid: "p3", amount: 1000, from: "funding"}, /Insufficient/, "more than balance"], [{pid: "p1", amount: 20, from: "futures"}, /Spot or Funding/, "bad wallet"],
  [{pid: "p1", amount: "abc", from: "spot"}, /valid amount/, "not a number"], [{pid: "p1", amount: Infinity, from: "spot"}, /valid amount/, "Infinity"],
  [{pid: "zz", amount: 20, from: "spot"}, /not available/, "unknown plan"], [{pid: "p1", amount: 20, from: "spot", demo: true}, /Demo/, "Demo not on the server"]]){
  await clr(); const e = await err(() => go("vip/invest", b, "u1")); ok(e && re.test(e.message), m + ": " + (e && e.message));
}
const fI = await bal("funding");
ok(near(await bal("spot"), 700) && (await DB.prepare("SELECT COUNT(*) n FROM vip_pos WHERE uid = 'u1'").first()).n === 2, "refused invests take nothing and pay nothing");
{ const fr = Object.assign({}, U.u1, {extra: JSON.stringify({frozen: true})}); const e = await err(() => go("vip/invest", {pid: "p1", amount: 20, from: "spot"}, fr)); ok(e && /frozen/i.test(e.message), "frozen account refused"); }
await inStep("invest");

/* ================= credits seen ================= */
{ const r = await go("vip/seen", {t: T0}, "u1"); const st = await go("vip/state", {}, "u1"); ok(r.seenT === T0 && st.credits.length === 0, "vip/seen hides the credits up to t"); }
{ await go("vip/seen", {t: T0 - 5000}, "u1"); const r = await go("vip/seen", {t: T0 + 99 * DAY}, "u1"); ok(r.seenT === T0, "seen never goes back, never past now"); }

/* ================= exact payout times ================= */
VIP_TEST.setNow(() => T0 + DAY - 1000);
await go("vip/state", {}, "u1"); ok(near(await bal("funding"), fI), "1 s before 24 h: nothing more paid");
VIP_TEST.setNow(() => T0 + DAY);
{ const st = await go("vip/state", {}, "u1"); ok(near(await bal("funding"), fI + net2 + net1) && st.active.every(p => p.last === 2), "exactly at start + 24 h: day 2 paid");
  ok(st.credits.length === 2 && st.credits.every(c => c.day === 2 && c.t === T0 + DAY), "credits: the 2 new day-2 credits after seen"); }
VIP_TEST.setNow(() => T0 + 3 * DAY + 5000);
const st3 = await go("vip/state", {}, "u1");
ok(near(await bal("funding"), fI + 3 * net2 + 3 * net1), `day 3 + 5 s: days 2-4 paid: +${(await bal("funding") - fI).toFixed(6)}`);
const p2 = st3.active.find(p => p.pid === "p2");
ok(p2.last === 4 && near(p2.paid, 4 * net2) && p2.daily === net2 && p2.nextPayAt === T0 + 4 * DAY, "position: 4 payments, paid, daily, next payout");
ok(near(st3.totals.paidTotal, 4 * net2 + 4 * net1) && near(st3.totals.paidToday, 2 * net2 + 2 * net1), `totals paidTotal / paidToday (${st3.totals.paidToday})`);
{ const l = await led("u1", "vip_profit"); ok(l.n === 8, "one ledger row per day per plan (" + l.n + ")"); }
{ const a = await alerts("u1", "Daily profit credited"); ok(a.length === 2 + 2 + 2, "an alert for every credit batch (invest, day 2, days 3-4) (" + a.length + ")"); }
await inStep("daily");

/* admin edit (rate x 100, fee 0) never changes a running plan; feeLabel */
await setVip({enabled: true, plans: [{id: "p1", tier: "VIP 1", name: "Beginner", days: 90, rate: 1, fee: 0, feeLabel: "Platform fee for this plan is long text", min: 10, max: 100, on: true, order: 1},
  {id: "p2", tier: "VIP 2", name: "Starter", days: 60, rate: 2, fee: 0, min: 100, max: 1000, on: false, order: 2, banner: "javascript:alert(1)", logo: "/media/x.png"}]});
{ const pv = await go("vip/plans", {}, "u1"); ok(pv.plans.length === 1 && pv.plans[0].rate === 1 && pv.plans[0].feeLabel === "Platform fee for this plan is", "admin plans: p2 hidden when off, feeLabel cut to 30"); }
await clr(); { const e = await err(() => go("vip/invest", {pid: "p2", amount: 100, from: "spot"}, "u1")); ok(e && /not available/.test(e.message), "plan off: invest refused"); }

/* ================= exactly once: 20 crons at once ================= */
VIP_TEST.setNow(() => T0 + 10 * DAY + 1000);
const fB = await bal("funding");
await Promise.all([...Array(20)].map((_, i) => vipCron(env, CTX, i)));
ok(near(await bal("funding"), fB + 7 * net2 + 7 * net1), `20 parallel crons: days 5-11 paid once: +${(await bal("funding") - fB).toFixed(6)} = ${(7 * net2 + 7 * net1).toFixed(6)}`);
{ const l = await led("u1", "vip_profit"); ok(l.n === 22, "22 profit rows after 10 days + 1 s (" + l.n + ")"); }
await inStep("parallel crons");

/* ================= principal at the end (p2: 60 days) ================= */
VIP_TEST.setNow(() => T0 + 60 * DAY - 1000);
await vipCron(env, CTX, 1);
{ const r = await DB.prepare("SELECT last, st FROM vip_pos WHERE id = ?").bind(p2.id).first(); ok(r.last === 60 && r.st === 0, "all 60 profit days paid before the end, principal not yet"); }
VIP_TEST.setNow(() => T0 + 75 * DAY);
const fC = await bal("funding"), id2 = p2.id;
await Promise.all([...Array(20)].map((_, i) => i % 2 ? vipCron(env, CTX, i) : go("vip/state", {}, "u1")));
ok(near(await bal("funding"), fC + 300 + 16 * net1), `p2 principal back, p1 days 61-76: +${(await bal("funding") - fC).toFixed(6)}`);
{ const l = await led("u1", "vip_principal", id2); ok(l.n === 1 && l.s === 300e6, "principal paid once"); }
{ const l = await led("u1", "vip_profit", id2); ok(l.n === 60 && near(l.s / 1e6, 60 * net2, 1e-5), "p2: exactly 60 profit rows (= days) at the ORIGINAL rate"); }
const st4 = await go("vip/state", {}, "u1");
ok(st4.active.length === 1 && st4.history.length === 1 && st4.history[0].st === 1 && near(st4.history[0].paid, 60 * net2) && st4.history[0].nextPayAt === null, "history: finished plan with total profit");
{ const a = await alerts("u1", "VIP plan completed"); ok(a.length === 1, "completion alert once"); }
VIP_TEST.setNow(() => T0 + 200 * DAY); await vipCron(env, CTX, 2);
{ const l = await led("u1", "vip_principal"); const lp = await led("u1", "vip_profit"); const s5 = await go("vip/state", {}, "u1");
  ok(l.n === 2 && lp.n === 150 && s5.active.length === 0 && s5.totals.nextPayAt === null, "p1 finished: 90 profit days + principal"); }
await inStep("principal");

/* ================= auto-reinvest ================= */
await setVip({enabled: true, plans: [{id: "a1", tier: "VIP 1", name: "Beginner", days: 5, rate: 1, fee: 30, min: 10, max: 1000, on: true, order: 1}]});
const TA = T0 + 300 * DAY; VIP_TEST.setNow(() => TA);
await move(DB, "u5", "spot", 1000, "test");
const sa = await go("vip/invest", {pid: "a1", amount: 100, from: "spot", auto: true}, "u5");
let amt = 100; const grow = () => { const n = r6(amt * 1 / 100 * 0.7); amt = r6(amt + n); return n; };
const g1 = grow();
ok(near(await bal("funding", "u5"), 0) && near(sa.active[0].amount, amt) && near(sa.active[0].reinvested, g1) && sa.active[0].auto && sa.active[0].amount0 === 100, `auto: day 1 added to the amount (${sa.active[0].amount})`);
ok(sa.steps[3] === "Adding today's profit to your plan", "auto steps");
ok(sa.credits.length === 1 && sa.credits[0].auto === true, "auto credit listed");
{ const a = await alerts("u5", "Daily profit credited"); ok(a.length === 1 && a[0].body === `${g1} USDT was added to your VIP 1 Beginner plan (auto-reinvest).`, "auto alert: " + (a[0] && a[0].body)); }
VIP_TEST.setNow(() => TA + 2 * DAY);
await Promise.all([...Array(10)].map((_, i) => vipCron(env, CTX, i)));
const g2 = grow(), g3 = grow();
{ const st = await go("vip/state", {}, "u5"); const p = st.active[0];
  ok(near(p.amount, amt) && near(p.reinvested, g1 + g2 + g3) && p.last === 3 && near(await bal("funding", "u5"), 0), `auto compounding over 3 days: amount ${p.amount} = ${amt}`); }
{ const e = await err(() => go("vip/auto", {id: sa.id, auto: false}, "u1")); ok(e && /not found/i.test(e.message), "another user can't toggle"); }
{ const e = await err(() => go("vip/auto", {id: sa.id, auto: false, demo: true}, "u5")); ok(e && /Demo/.test(e.message), "vip/auto is not a Demo route"); }
{ const st = await go("vip/auto", {id: sa.id, auto: false}, "u5"); ok(st.active[0].auto === false, "toggle auto off"); }
VIP_TEST.setNow(() => TA + 3 * DAY);
await go("vip/state", {}, "u5");
const c4 = r6(amt * 1 / 100 * 0.7);
ok(near(await bal("funding", "u5"), c4), `auto off: day 4 profit on the grown amount goes to Funding (${await bal("funding", "u5")} = ${c4})`);
await go("vip/auto", {id: sa.id, auto: true}, "u5");
VIP_TEST.setNow(() => TA + 5 * DAY);
await Promise.all([...Array(10)].map((_, i) => i % 2 ? vipCron(env, CTX, i) : go("vip/state", {}, "u5")));
const g5 = grow();
{ const pr = await led("u5", "vip_principal"); const pp = await led("u5", "vip_profit"); const r = await DB.prepare("SELECT * FROM vip_pos WHERE id = ?").bind(sa.id).first();
  ok(pr.n === 1 && near(pr.s / 1e6, amt) && pp.n === 1 && r.st === 1 && r.last === 5 && near(r.reinv, g1 + g2 + g3 + g5) && near(r.paid, g1 + g2 + g3 + c4 + g5),
    `auto end: grown amount ${amt} back as principal once, 1 cash profit row, reinvested ${r.reinv}`);
  ok(near(await bal("funding", "u5"), c4 + amt), "u5 Funding = day-4 cash + grown principal"); }
{ const e = await err(() => go("vip/auto", {id: sa.id, auto: false}, "u5")); ok(e && /finished/i.test(e.message), "can't toggle a finished plan"); }
await inStep("auto-reinvest");

/* ================= activity hook (vip_act, filled by the future backend) ================= */
for (let i = 0; i < 12; i++) await DB.prepare("INSERT INTO vip_act (pos_id, uid, pair, side, entry, exit, pnl, t) VALUES (?, 'u5', 'BTCUSDT', 'long', 100, 101, 0.5, ?)").bind(sa.id, TA + i).run();
{ const st = await go("vip/state", {}, "u5"); const a = st.history[0].activity; ok(a.length === 10 && a[0].t === TA + 11 && a[9].t === TA + 2 && a[0].pair === "BTCUSDT", "state: last 10 activity rows, newest first"); }
{ const r = await go("admin/vip/act", {pos_id: sa.id}, "own"); ok(r.activity.length === 12 && r.activity[0].t === TA + 11, "admin/vip/act lists the rows"); }
{ const e = await err(() => go("admin/vip/act", {pos_id: sa.id}, "u5")); ok(e && e.s === 403, "admin/vip/act refuses a user"); }

/* ================= paused / max 20 running plans ================= */
await setVip({enabled: false, plans: [{id: "p1", tier: "VIP 1", name: "Beginner", days: 90, rate: 0.01, fee: 10, min: 10, max: 100, on: true, order: 1}]});
await clr(); { const e = await err(() => go("vip/invest", {pid: "p1", amount: 20, from: "spot"}, "u2")); ok(e && /paused/i.test(e.message), "VIP paused: invest refused"); }
await setVip({enabled: true, plans: [{id: "p1", tier: "VIP 1", name: "Beginner", days: 90, rate: 0.01, fee: 10, min: 10, max: 100, on: true, order: 1}]});
await move(DB, "u2", "spot", 1000, "test");
for (let i = 0; i < 19; i++) await DB.prepare("INSERT INTO vip_pos (id, uid, pid, tier, name, amount, rate, fee, days, src, start, last, paid, st) VALUES (?, 'u2', 'p1', 'VIP 1', 'Beginner', 0, 0.01, 10, 90, 'spot', ?, 1, 0, 0)").bind("vx" + i, TA + 5 * DAY).run();
await clr();
const rs = await Promise.allSettled([...Array(6)].map((_, i) => go("vip/invest", {pid: "p1", amount: 10 + i, from: "spot"}, "u2")));
const nOk = rs.filter(x => x.status === "fulfilled").length, spent = 1000 - await bal("spot", "u2");
ok(nOk === 1 && (await DB.prepare("SELECT COUNT(*) n FROM vip_pos WHERE uid = 'u2' AND st = 0").first()).n === 20, `max 20 running plans, 6 at once: ${nOk} went through`);
ok(rs.some(x => x.status === "rejected" && /at most 20/.test(x.reason.message)) && spent >= 10 && spent <= 15 && (await led("u2", "vip_profit")).n === 1, "refused invests take nothing and pay no day 1 (spent " + spent + ")");
await inStep("max 20");

/* ================= only the owner changes VIP plans ================= */
{
  const cur = async () => JSON.parse((await DB.prepare("SELECT v FROM gcfg WHERE k = 'nt_admin'").first()).v);
  const before = JSON.stringify((await cur()).vip);
  const evil = v => [{k: "nt_admin", v: JSON.stringify(Object.assign({}, v, {vip: {enabled: true, plans: [{id: "p1", tier: "VIP 1", name: "Beginner", days: 1, rate: 5, fee: 0, min: 10, max: 1e6, on: true, order: 1}]}}))}];
  const ALL = ["users_view", "users_pii", "users_edit", "kyc", "support", "content", "finance_view", "withdraw_approve", "trading", "logs"];
  const mem = Object.assign({}, U.u4, {role: "admin", staff: ALL, owner: false});
  const e1 = await err(async () => go("sync/push", {cfg: evil(await cur())}, mem));
  ok(e1 && e1.s === 403 && /Only the owner can change VIP plans/.test(e1.message) && JSON.stringify((await cur()).vip) === before, "team member with every permission can't change nt_admin.vip: " + (e1 && e1.message));
  const e1b = await err(async () => go("sync/push", {cfg: [{k: "nt_admin", v: JSON.stringify(Object.assign({}, await cur(), {vip: undefined}))}]}, mem));
  ok(e1b && e1b.s === 403 && JSON.stringify((await cur()).vip) === before, "team member can't remove nt_admin.vip either");
  const keep = await cur(); keep.racer = Object.assign({}, keep.racer || {}, {note: "x"});
  ok(!(await err(() => go("sync/push", {cfg: [{k: "nt_admin", v: JSON.stringify(keep)}]}, mem))), "team member can still save other nt_admin parts (vip unchanged)");
  await clr(); await go("sync/push", {cfg: evil(await cur())}, "u1");
  ok(JSON.stringify((await cur()).vip) === before, "a normal user can't change nt_admin.vip");
  const e2 = await err(async () => go("sync/push", {cfg: evil(await cur())}, Object.assign({}, U.own, {th: "th-new-session"})));
  ok(e2 && e2.s === 428 && JSON.stringify((await cur()).vip) === before, "owner without the Fund Password is asked for it (" + (e2 && e2.s) + ")");
  await go("sync/push", {cfg: evil(await cur()), fundpass: "739204"}, "own");
  ok((await cur()).vip.plans[0].rate === 5, "owner with the Fund Password can change it");
  /* vip/auto only flips auto: other fields in the body are ignored */
  const r0 = await DB.prepare("SELECT * FROM vip_pos WHERE uid = 'u2' AND st = 0 AND amount > 0").first();
  await go("vip/auto", {id: r0.id, auto: true, amount: 1e6, rate: 5, fee: 0, days: 1, last: 0}, "u2");
  const r1 = await DB.prepare("SELECT * FROM vip_pos WHERE id = ?").bind(r0.id).first();
  ok(r1.auto === 1 && ["amount", "rate", "fee", "days", "last", "paid", "start", "src"].every(k => r1[k] === r0[k]), "vip/auto changes nothing but auto");
  ok(Object.keys(R).filter(k => k.startsWith("vip/")).sort().join() === "vip/auto,vip/invest,vip/plans,vip/public,vip/seen,vip/state,vip/topup,vip/upgrade", "user VIP routes: " + Object.keys(R).filter(k => k.startsWith("vip/")).join());
}

/* ================= admin list ================= */
{ const e = await err(() => go("admin/vip/list", {}, "u1")); ok(e && e.s === 403, "admin/vip/list refuses a user"); }
const al = await go("admin/vip/list", {status: "all"}, "own");
ok(al.totals.active === 20 && al.positions.length === 23 && al.positions.some(p => p.email === "u1@test.local"), "admin list: totals + positions with email");
const ad = await go("admin/vip/list", {status: "done", q: "u1@"}, "own");
ok(ad.positions.length === 2 && ad.positions.every(p => p.st === 1), "admin list: status + search");
ok(near(al.totals.reinvested, g1 + g2 + g3 + g5, 1e-5) && al.totals.due24h >= 0, "admin list: reinvested total");
ok(near(al.totals.paidOut, 60 * net2 + 90 * net1 + c4 + (await led("u2", "vip_profit")).s / 1e6, 1e-5), "admin list: cash paid out " + al.totals.paidOut);

/* ================= v9.5 topup / upgrade / vip/public / tr ================= */
{
  await mk("u6"); await move(DB, "u6", "spot", 5000, "test"); await move(DB, "u6", "funding", 100, "test");
  const T0 = Date.now() + 400 * DAY; VIP_TEST.setNow(() => T0);
  const P = (id, o) => Object.assign({id, tier: "VIP " + o.order, name: "N" + o.order, days: 10, rate: 1, fee: 20, min: 100, max: 500, on: true}, o);
  await setVip({enabled: true, plans: [P("t1", {order: 1, min: 100, max: 500, tr: {"hi-en": {name: "Shuruaat", bio: "x".repeat(400), banner: "javascript:alert(1)", logo: "https://a.b/l.png", perks: ["a", "", "b"]}, en: {name: "no"}, "bad key!": {name: "no"}, fr: {banner: "<x>"}}}),
    P("t2", {order: 2, min: 600, max: 2000, days: 5, rate: 2, fee: 10}), P("t3", {order: 3, min: 2000, max: 9000, on: false}), P("t0", {order: 0, min: 10, max: 50})]});
  await clr();
  const inv = await go("vip/invest", {pid: "t1", amount: 300, from: "spot"}, "u6"); const id = inv.id;
  /* tr sanitised */
  const pub = await go("vip/public", {}, null);
  ok(pub.enabled && pub.plans.map(p => p.id).join() === "t0,t1,t2", "vip/public: visible plans by order, off plan hidden: " + pub.plans.map(p => p.id));
  const t1 = pub.plans.find(p => p.id === "t1");
  ok(t1.tr["hi-en"].name === "Shuruaat" && t1.tr["hi-en"].bio.length === 300 && !("banner" in t1.tr["hi-en"]) && t1.tr["hi-en"].logo === "https://a.b/l.png" && t1.tr["hi-en"].perks.join() === "a,b" && !t1.tr.en && !t1.tr["bad key!"] && !t1.tr.fr, "tr sanitised: " + JSON.stringify(t1.tr));
  ok(!JSON.stringify(pub).match(/"on"|"order"|"uid"|"email"/) && !("_cookie" in pub), "vip/public has no secrets");
  { const st = await go("vip/state", {}, "u6"); ok(st.plans.find(p => p.id === "t1").tr["hi-en"], "vip/state plans carry tr"); const pl = await go("vip/plans", {}, "u6"); ok(pl.plans.find(p => p.id === "t1").tr["hi-en"], "vip/plans carry tr"); }
  /* public route needs no login: no `me` at all */
  ok(!(await err(() => go("vip/public", {}, null))), "vip/public works without a user");
  /* topup */
  const sp0 = await bal("spot", "u6");
  const tp = await go("vip/topup", {id, amount: 150.567, from: "spot"}, "u6");
  const a1 = tp.active.find(p => p.id === id);
    ok(near(a1.amount, 450.56) && near(a1.amount0, 450.56) && near(sp0 - await bal("spot", "u6"), 150.56), "topup: principal 450.56, spot -150.56 (2 decimals floor)");
  ok((await led("u6", "vip_topup", id)).n === 1, "topup: one ledger row vip_topup");
  { const e = await err(() => go("vip/topup", {id, amount: 60, from: "spot"}, "u6")); ok(e && /Above this plan's max/.test(e.message), "topup over max refused"); }
  { const e = await err(() => go("vip/topup", {id, amount: 10, from: "x"}, "u6")); ok(e && /Spot or Funding/.test(e.message), "topup bad wallet refused"); }
  { const e = await err(() => go("vip/topup", {id, amount: 10, from: "spot"}, "u1")); ok(e && /not found/.test(e.message), "topup of another user's plan refused"); }
  { const e = await err(() => go("vip/topup", {id, amount: 10, from: "funding"}, "u6")); ok(!e, "topup from funding ok"); }
  { const e = await err(() => go("vip/topup", {id, amount: 40, from: "spot", demo: true}, "u6")); ok(e && /Demo/.test(e.message), "topup demo refused"); }
  await inStep("topup");
  /* parallel topups: never above max, ledger = balance */
  await clr(); { const b = await bal("spot", "u6");
    const rs = await Promise.allSettled([...Array(6)].map(() => go("vip/topup", {id, amount: 20, from: "spot"}, "u6")));
    const pos = await DB.prepare("SELECT amount, amt0 FROM vip_pos WHERE id = ?").bind(id).first();
    ok(pos.amount <= 500 + 1e-9 && near(b - await bal("spot", "u6"), pos.amount - 460.56) && near(pos.amt0, pos.amount) && pos.amount > 460.56, `6 parallel topups: principal ${pos.amount} <= max, exact debit`); await inStep("parallel topup"); }
  const PR = (await DB.prepare("SELECT amount FROM vip_pos WHERE id = ?").bind(id).first()).amount;
  /* future profit uses the new amount: day 2 pays on 500 */
  VIP_TEST.setNow(() => T0 + DAY + 1000); { const f0 = await bal("funding", "u6"); await go("vip/state", {}, "u6");
    ok(near(await bal("funding", "u6") - f0, PR * 0.01 * 0.8, 1e-5), "next daily profit on the new principal"); }
  /* upgrade */
  VIP_TEST.setNow(() => T0 + 2 * DAY);
  await clr(); { const e = await err(() => go("vip/upgrade", {id, pid: "t2", amount: 50, from: "spot"}, "u6")); ok(e && /Minimum for this plan is 600/.test(e.message), "upgrade below min refused"); }
  { const e = await err(() => go("vip/upgrade", {id, pid: "t3", amount: 500, from: "spot"}, "u6")); ok(e && /not available/.test(e.message), "upgrade to an off plan refused"); }
  { const e = await err(() => go("vip/upgrade", {id, pid: "t0", amount: 0}, "u6")); ok(e && /higher/.test(e.message), "upgrade to a lower plan refused"); }
  { const e = await err(() => go("vip/upgrade", {id, pid: "t2", amount: 150}, "u6")); ok(e && /Spot or Funding/.test(e.message), "upgrade with money needs a wallet"); }
  const before = await DB.prepare("SELECT * FROM vip_pos WHERE id = ?").bind(id).first(), sp1 = await bal("spot", "u6"), fu1 = await bal("funding", "u6");
  await go("vip/state", {}, "u6");   /* settles the due day 3 payment first, like the route does */
  const mid = await DB.prepare("SELECT * FROM vip_pos WHERE id = ?").bind(id).first(), fu2 = await bal("funding", "u6");
  const up = await go("vip/upgrade", {id, pid: "t2", amount: 150, from: "spot"}, "u6");
  const a2 = up.active.find(p => p.id === id), net = Math.round((PR + 150) * 0.02 * 0.9 * 1e6) / 1e6;
  ok(a2.pid === "t2" && a2.tier === "VIP 2" && a2.rate === 2 && a2.fee === 10 && a2.days === 5 && near(a2.amount, PR + 150) && a2.start === T0 + 2 * DAY && a2.last === 1 && near(a2.endAt, T0 + 2 * DAY + 5 * DAY, 1) && a2.nextPayAt === T0 + 3 * DAY, "upgrade: restarts on the new plan (new rate/fee/days/start)");
  ok(near(await bal("spot", "u6"), sp1 - 150) && near(await bal("funding", "u6") - fu2, net, 1e-5) && near(a2.paid, mid.paid + net, 1e-5) && near(a2.daily, net, 1e-6), "upgrade: spot -150, day 1 of the new plan paid, paid total kept");
  ok((await led("u6", "vip_upgrade", id)).n === 1, "upgrade: ledger vip_upgrade");
  ok(up.active.find(p => p.id === id).activity.some(a => a.pair === "Upgraded from VIP 1 to VIP 2"), "upgrade: activity row");
  await inStep("upgrade");
  { const f = await bal("funding", "u6"); VIP_TEST.setNow(() => T0 + 2 * DAY + 3600e3); await go("vip/state", {}, "u6"); ok(near(await bal("funding", "u6"), f), "after upgrade: nothing more paid before 24 h"); }
  { const e = await err(() => go("vip/upgrade", {id, pid: "t2", amount: 0}, "u6")); ok(e && /higher/.test(e.message), "upgrade to the same plan refused"); }
  /* upgrade with amount 0 when principal already fits, and parallel double upgrade pays once */
  await move(DB, "u6", "spot", 3000, "test");
  await go("vip/upgrade", {id, pid: "t2", amount: 0}, "u6").catch(() => {});
  await setVip({enabled: true, plans: [P("t1", {order: 1, min: 100, max: 500}), P("t2", {order: 2, min: 600, max: 2000, days: 5, rate: 2, fee: 10}), P("t4", {order: 4, min: 500, max: 5000, days: 3, rate: 3, fee: 0})]});
  await clr(); { const f = await bal("funding", "u6");
    const rs = await Promise.allSettled([...Array(5)].map(() => go("vip/upgrade", {id, pid: "t4", amount: 0}, "u6")));
    const n = rs.filter(x => x.status === "fulfilled").length, pay = await bal("funding", "u6") - f;
    ok(n === 1 && near(pay, (PR + 150) * 0.03, 1e-5) && (await DB.prepare("SELECT COUNT(*) n FROM vip_act WHERE pos_id = ? AND side = 'upgrade'").bind(id).first()).n === 2, `5 parallel upgrades: ${n} went through, day 1 paid once`); await inStep("parallel upgrade"); }
  VIP_TEST.setNow(null);
}

VIP_TEST.setNow(null);
console.log(`vip: ${pass}/${pass + fail} passed`);
await mf.dispose();
process.exit(fail ? 1 : 0);
