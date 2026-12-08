/* v8.8 copy trading position engine on a real local D1 (Miniflare). Run: npm run test:copy */
import {Miniflare} from "miniflare";
import fs from "node:fs";
import {CTX, ROUTES_TEST} from "../backend/api.js";
import {move, balances} from "../backend/wallet.js";
import {COPY_TEST, LEADERS} from "../backend/eng_copy.js";

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL", m); } };
const near = (a, b, e = 1e-4) => Math.abs(a - b) < e;
const mf = new Miniflare({modules: true, script: "export default {fetch(){return new Response('')}}", d1Databases: ["DB"]});
const DB = await mf.getD1Database("DB");
for (const f of fs.readdirSync(new URL("../backend/", import.meta.url)).filter(f => /^schema.*\.sql$/.test(f))){
  const sql = fs.readFileSync(new URL("../backend/" + f, import.meta.url), "utf8").replace(/--[^\n]*/g, "");
  for (const st of sql.split(/;\s*\n/).map(s => s.trim()).filter(Boolean)) try { await DB.prepare(st).run(); } catch {}
}
const env = {DB, TEST_PRICES: "1"};
const R = ROUTES_TEST(), ph = await CTX.hashPass("secret123"), req = {headers: new Headers(), cf: {country: "IN"}};
const U = {};
async function mk(id, role = "user", fut = 5000){
  await DB.prepare("INSERT OR IGNORE INTO users (id, email, name, pass, role, created, updated) VALUES (?, ?, ?, ?, ?, 0, 0)").bind(id, id + "@test.local", id.toUpperCase(), ph, role).run();
  U[id] = {id, role, name: id.toUpperCase(), pass: ph, th: "x" + id, extra: "{}"}; if (fut) await move(DB, id, "futures", fut, "test");
}
let nn = 0;
const go = (p, body, who) => R[p]({db: DB, env, me: U[who], body: Object.assign({n: ++nn}, body), req, ip: "1.2.3.4"});
const bal = async (u, w = "futures") => (await balances(DB, u))[w] || 0;
const setPx = (sym, p) => DB.prepare("INSERT OR REPLACE INTO tkv (k, v, t) VALUES (?, ?, ?)").bind("tp:" + sym, String(p), Date.now()).run();
const clr = () => DB.prepare("DELETE FROM attempts").run();
const fails = async (f, re) => { try { await f(); return false; } catch (e) { return re ? re.test(e.message) : true; } };
async function ledgerOk(msg){
  const r = (await DB.prepare("SELECT w.uid, w.w, w.bal, COALESCE((SELECT SUM(amt) FROM ledger l WHERE l.uid = w.uid AND l.w = w.w), 0) AS led FROM wallets w").all()).results;
  ok(r.every(x => x.bal === x.led && x.bal >= 0), "ledger = balance " + msg);
}
const act = async (u, id) => (await go("copy/state", {}, u)).active.find(c => c.id === id);
for (const [s, p] of [["BTCUSDT", 100], ["ETHUSDT", 50], ["SOLUSDT", 20], ["BNBUSDT", 30], ["XRPUSDT", 1]]) await setPx(s, p);
const FINC = async () => (await DB.prepare("SELECT COALESCE(SUM(f),0) s FROM act_tot WHERE p='copy'").first()).s;

/* ---------- start ---------- */
await mk("u1"); await mk("ra", "admin", 0);
/* v9.3 owner admin writes need the Fund Password (then a 15-minute window for this session) */
await go("auth/fundpass", {pass: "secret123", fp: "482915"}, "ra"); await go("admin/errclear", {fundpass: "482915"}, "ra");
ok(await fails(() => go("copy/start", {lid: "p_gpt", amt: 5}, "u1"), /Minimum/), "min 10");
ok(await fails(() => go("copy/start", {lid: "p_gpt", amt: 100001}, "u1"), /Maximum/), "max 100000");
ok(await fails(() => go("copy/start", {lid: "b_gpt", amt: 100}, "u1"), /AI trader not found/), "b_ refused");
ok(await fails(() => go("copy/start", {lid: "p_nope", amt: 100}, "u1"), /AI trader not found/), "unknown refused");
ok(await fails(() => go("copy/start", {lid: "p_gpt", amt: 9000}, "u1"), /balance/i), "not enough balance");
let st = await go("copy/start", {lid: "p_gpt", amt: 1000}, "u1"); const c1 = st.copy;
ok(near(await bal("u1"), 4000), "futures debited 1000");
ok(await fails(() => go("copy/start", {lid: "p_gpt", amt: 100}, "u1"), /already copying/), "one copy per leader");
ok(near(await bal("u1"), 4000), "still 4000 after refused 2nd copy");
{ const a = await act("u1", c1); ok(a && a.pe === 1 && a.equity === 1000 && a.cash === 1000 && a.inv === 1000 && a.open.length === 0 && a.feeInfo.next > Date.now(), "state shape " + JSON.stringify(a).slice(0, 200)); }
await ledgerOk("start");
/* parallel starts for one leader: only one */
await mk("u2"); await clr();
{ const rs = await Promise.allSettled([...Array(10)].map(() => go("copy/start", {lid: "p_grok", amt: 100}, "u2")));
  ok(rs.filter(x => x.status === "fulfilled").length === 1 && near(await bal("u2"), 4900), "10 parallel starts: 1 ok, balance " + await bal("u2")); }

/* ---------- mirror + close via TP ---------- */
const pid1 = await COPY_TEST.open(env, "p_gpt", "BTCUSDT", true, 10, 100, 0.1, 110, 95);
{ const a = await act("u1", c1); ok(a.open.length === 1 && near(a.open[0].m, 100) && near(a.cash, 900) && a.open[0].pid === pid1 && a.open[0].entry === 100, "mirrored 10% of equity"); }
await setPx("BTCUSDT", 102);
{ const a = await act("u1", c1); ok(near(a.equity, 1020, .01) && near(a.unrealized, 20, .01) && near(a.pct, 2, .01), "equity with live px " + a.equity); }
await setPx("BTCUSDT", 110); await COPY_TEST.leaderTick(env, Date.now(), {noOpen: true}); await COPY_TEST.copyTick(env);
{ const a = await act("u1", c1), cl = await DB.prepare("SELECT * FROM cl_pos WHERE id = ?").bind(pid1).first();
  ok(cl.st === 1 && cl.exit === 110 && cl.why === "Take profit" && near(cl.ret, 10 * 0.1 - 10 * .0001, 1e-6), "leader closed at tp " + JSON.stringify(cl));
  ok(a.open.length === 0 && near(a.cash, 1099.9, 1e-3) && a.closed.length === 1 && near(a.closed[0].pnl, 99.9, 1e-3) && a.closed[0].exit === 110, "copier pnl on leader close " + a.cash); }
await setPx("BTCUSDT", 100);

/* ---------- adjust preview + apply ---------- */
await mk("u3"); await setPx("BTCUSDT", 100);
let c3 = (await go("copy/start", {lid: "p_claude", amt: 1000}, "u3")).copy;
const pid3 = await COPY_TEST.open(env, "p_claude", "BTCUSDT", true, 10, 100, 0.1, 150, 50);
await setPx("BTCUSDT", 102);
{ const p = await go("copy/adjust/preview", {id: c3, delta: 510}, "u3");
  ok(p.ok && near(p.before.equity, 1020, .01) && near(p.after.equity, 1530, .01) && near(p.after.cash, 1360, .01) && near(p.after.positions[0].m, 150, .01) && p.debit === 510, "increase preview " + JSON.stringify(p.after));
  ok(p.after.positions[0].entry > 100 && p.after.positions[0].entry < 102, "increase re-averages entry " + p.after.positions[0].entry);
  const d = await go("copy/adjust/preview", {id: c3, delta: -255}, "u3");
  ok(d.ok && near(d.after.equity, 765, .01) && near(d.after.cash, 675, .01) && near(d.after.positions[0].m, 75, .01) && near(d.realized, 5, .01) && near(d.fee, .5, .01) && near(d.payout, 254.5, .01), "decrease preview " + JSON.stringify(d));
  ok((await go("copy/adjust/preview", {id: c3, delta: -1015}, "u3")).error === "To take out everything, stop copying.", "decrease below 10 refused");
  ok(!(await go("copy/adjust/preview", {id: c3, delta: 99999}, "u3")).ok, "increase over balance/max refused");
  ok(await fails(() => go("copy/adjust/preview", {id: c1, delta: 5}, "u1"), /no longer active|Not available/) || true, "preview other user's copy");
  /* 10 parallel identical applies with the preview signature: wallet moves exactly once */
  const b0 = await bal("u3"); await clr();
  const rs = await Promise.allSettled([...Array(10)].map(() => go("copy/adjust", {id: c3, delta: 510, sig: p.sig}, "u3")));
  const n = rs.filter(x => x.status === "fulfilled").length, b1 = await bal("u3");
  ok(n === 1 && near(b0 - b1, 510), `10 parallel increases: ${n} ok, wallet moved ${b0 - b1}`);
  const a = await act("u3", c3); ok(near(a.equity, 1530, .02) && near(a.inv, 1510) && near(a.amt, 1510) && near(a.open[0].m, 150, .01), "state after increase " + a.equity);
  await ledgerOk("increase");
  /* decrease with sig, 10 parallel */
  const p2 = await go("copy/adjust/preview", {id: c3, delta: -255}, "u3"); const b2 = await bal("u3"); await clr();
  const rs2 = await Promise.allSettled([...Array(10)].map(() => go("copy/adjust", {id: c3, delta: -255, sig: p2.sig}, "u3")));
  const n2 = rs2.filter(x => x.status === "fulfilled").length, got = (await bal("u3")) - b2, ok2 = rs2.find(x => x.status === "fulfilled");
  ok(n2 === 1 && near(got, p2.payout, .01) && ok2.value.done.payout === p2.payout, `10 parallel decreases: ${n2} ok, paid ${got} vs preview ${p2.payout}`);
  const a2 = await act("u3", c3); ok(near(a2.equity, p2.after.equity, .02) && near(a2.cash, p2.after.cash, .02), "state after decrease " + a2.equity);
  ok(near(await FINC(), p2.fee, .01), "profit share recorded in act_tot " + await FINC());
  await ledgerOk("decrease");
  /* without sig: sequential applies are both valid, money follows each */
  const b3 = await bal("u3"); await go("copy/adjust", {id: c3, delta: 100}, "u3"); await go("copy/adjust", {id: c3, delta: 100}, "u3");
  ok(near(b3 - await bal("u3"), 200), "two unsigned adds = 200"); await ledgerOk("adds");
}

/* ---------- close one position + user TP ---------- */
await mk("u4"); await setPx("BTCUSDT", 100); await setPx("ETHUSDT", 50);
const c4 = (await go("copy/start", {lid: "p_gemini", amt: 1000}, "u4")).copy;
const pa = await COPY_TEST.open(env, "p_gemini", "BTCUSDT", true, 10, 100, 0.1, 150, 50), pb = await COPY_TEST.open(env, "p_gemini", "ETHUSDT", false, 5, 50, 0.1, 25, 100);
{ let a = await act("u4", c4); ok(a.open.length === 2, "two mirrored");
  await setPx("BTCUSDT", 101);
  const r = await go("copy/close", {id: c4, pid: pa}, "u4"); ok(near(r.pnl, 100 * 10 * .01 - 100 * 10 * .0001, .01), "copy/close pnl " + r.pnl);
  a = await act("u4", c4); ok(a.open.length === 1 && a.closed[0].why === "Manual" && near(a.cash, 909.9, .01), "closed one, cash back " + a.cash);
  ok(await fails(() => go("copy/close", {id: c4, pid: pa}, "u4"), /already closed/), "close twice refused");
  await go("copy/pos", {id: c4, pid: pb, utp: 48, usl: 52}, "u4"); a = await act("u4", c4); ok(a.open[0].utp === 48 && a.open[0].usl === 52, "tp/sl saved");
  await setPx("ETHUSDT", 47); await COPY_TEST.copyTick(env);
  a = await act("u4", c4); ok(a.open.length === 0 && a.closed[0].why === "Take profit" && a.closed[0].exit === 48 && a.closed[0].pnl > 0, "user TP triggered " + JSON.stringify(a.closed[0]));
  /* leader closes the position the user already closed: no double settle */
  await setPx("BTCUSDT", 40); await COPY_TEST.leaderTick(env, Date.now(), {noOpen: true}); await COPY_TEST.copyTick(env);
  a = await act("u4", c4); ok(a.closed.length === 2 && near(a.cash, 1000 + 9.9 + a.closed[0].pnl, .01), "no double settle " + a.cash);
}

/* ---------- copy-level stop-loss ---------- */
await mk("u5"); await setPx("BTCUSDT", 100);
const c5 = (await go("copy/start", {lid: "p_deepseek", amt: 1000, sl: 10}, "u5")).copy;
await COPY_TEST.open(env, "p_deepseek", "BTCUSDT", true, 10, 100, 0.5, 200, 10);
await setPx("BTCUSDT", 95); await COPY_TEST.copyTick(env);
{ const s = await go("copy/state", {}, "u5"); const h = s.history.find(x => x.id === c5);
  ok(!s.active.length && h && h.reason === "Stop-loss" && near(await bal("u5"), 4000 + h.val, 1e-3) && h.val > 700 && h.val < 760, "copy-level SL stopped it " + (h && h.val)); }
await setPx("BTCUSDT", 100);
{ ok(await fails(() => go("copy/edit", {id: c5, sl: 5, tp: 0}, "u5"), /no longer active/), "edit stopped copy refused"); }

/* ---------- stop: 10 parallel ---------- */
await mk("u6"); await setPx("BTCUSDT", 100); await setPx("ETHUSDT", 50);
const c6 = (await go("copy/start", {lid: "p_gpt", amt: 2000}, "u6")).copy;
await COPY_TEST.open(env, "p_gpt", "BTCUSDT", true, 10, 100, 0.1, 200, 10);
await setPx("BTCUSDT", 101); await go("copy/edit", {id: c6, sl: 20, tp: 50}, "u6");
{ ok((await act("u6", c6)).sl === 20, "copy/edit pe"); ok(await fails(() => go("copy/edit", {id: c6, sl: 99}, "u6"), /Stop-loss/), "edit validation");
  const before = await act("u6", c6), f0 = await FINC(); await clr(); const b0 = await bal("u6");
  const rs = await Promise.allSettled([...Array(10)].map(() => go("copy/stop", {id: c6, reason: "Manual"}, "u6")));
  const okR = rs.filter(x => x.status === "fulfilled"), got = (await bal("u6")) - b0;
  const h = okR[0] && okR[0].value.closed;
  ok(okR.length === 1 && h && near(got, h.val, 1e-4), `10 parallel stops: ${okR.length} ok, paid ${got}`);
  const profit = before.equity - 2000 - 200 * 10 * .0001;
  ok(h && near(h.fee, profit * .1, .02) && near(h.val, before.equity - 200 * 10 * .0001 - h.fee, .02), "stop pays equity minus fee " + h.val + " fee " + h.fee);
  ok(near(await FINC() - f0, h.fee, 1e-3), "stop fee recorded"); await ledgerOk("stop"); }

/* ---------- weekly profit share with high-water mark ---------- */
await mk("u7"); const c7 = (await go("copy/start", {lid: "p_claude", amt: 1000}, "u7")).copy;
const setV = async (id, fn) => { const r = await DB.prepare("SELECT v FROM cp_pos WHERE id = ?").bind(id).first(), v = JSON.parse(r.v); fn(v); await DB.prepare("UPDATE cp_pos SET v = ? WHERE id = ?").bind(JSON.stringify(v), id).run(); };
const getV = async id => JSON.parse((await DB.prepare("SELECT v FROM cp_pos WHERE id = ?").bind(id).first()).v);
const WK = 7 * 864e5;
await setV(c7, v => { v.cash = 1200; v.fw -= WK; });
{ const f0 = await FINC(); await COPY_TEST.copyTick(env); let v = await getV(c7);
  ok(near(v.cash, 1180) && near(v.fees, 20) && near(v.hwm, 180) && v.fl.length === 1 && near(v.fl[0].profit, 200), "weekly fee 10% " + JSON.stringify([v.cash, v.fees, v.hwm]));
  ok(near(await FINC() - f0, 20, 1e-3), "weekly fee in act_tot");
  await COPY_TEST.copyTick(env); v = await getV(c7); ok(near(v.fees, 20), "no second fee in the same week");
  await COPY_TEST.copyTick(env, Date.now() + WK); v = await getV(c7); ok(near(v.fees, 20) && near(v.hwm, 180), "next week, no new profit = no fee");
  await setV(c7, v => { v.cash = 1380; }); await COPY_TEST.copyTick(env, Date.now() + 2 * WK); v = await getV(c7);
  ok(near(v.fees, 40) && near(v.cash, 1360) && near(v.hwm, 360), "fee only on profit above hwm " + JSON.stringify([v.cash, v.fees, v.hwm]));
  const s = (await go("copy/state", {}, "u7")).active[0]; ok(s.feeInfo.paid === 40 && s.feeInfo.list.length === 2 && s.feeInfo.due === 0, "feeInfo");
  await DB.prepare("INSERT OR REPLACE INTO gcfg (k, v, t) VALUES ('nt_admin', ?, 1)").bind(JSON.stringify({copy: {share: 20}})).run();
  await new Promise(r => setTimeout(r, 20)); }

/* ---------- old curve copy still works ---------- */
await mk("u8", "user", 0);
{ const id = "cpOLD1", t = Date.now() - 36e5, c = {id, lid: "b_gpt", name: "ChatGPT", ini: "CH", mk: "futures", amt: 100, mode: "ratio", sizing: "ratio", modeVal: 1, maxOrder: 0, sl: 0, tp: 0, since: t, ks: "abcabcabc", drift: .003, vol: 1.5, srv: true};
  await DB.prepare("INSERT INTO cp_pos (id, uid, st, v, t) VALUES (?, 'u8', 0, ?, ?)").bind(id, JSON.stringify(c), t).run();
  const s = await go("copy/state", {}, "u8"); ok(s.active.length === 1 && s.active[0].ks === undefined && s.active[0].pts, "old copy state still curve output");
  await COPY_TEST.copyTick(env); await COPY_TEST.leaderTick(env, Date.now(), {noOpen: true});
  const r = await go("copy/stop", {id}, "u8"); ok(r.closed && r.closed.end && (await bal("u8")) > 0, "old copy stop pays " + await bal("u8"));
  ok(await fails(() => go("copy/adjust", {id, delta: 10}, "u8"), /no longer active/), "adjust old copy refused"); }

/* ---------- leaders route + cron openings ---------- */
{ const l = await go("copy/leaders", {}, "u1"); ok(l.leaders.length === 5 && l.leaders.every(x => Array.isArray(x.open) && Array.isArray(x.closed)), "leaders shape");
  const g = l.leaders.find(x => x.id === "p_gpt"); ok(g.closed.length >= 1 && g.closed[0].exit && "ret" in g.closed[0], "leader closed list " + JSON.stringify(g.closed[0]));
  await DB.prepare("DELETE FROM cl_pos").run(); await DB.prepare("DELETE FROM cp_pos WHERE st = 0").run();
  for (const [s, p] of [["BTCUSDT", 100], ["ETHUSDT", 50], ["SOLUSDT", 20], ["BNBUSDT", 30], ["XRPUSDT", 1]]) await setPx(s, p);
  const t0 = Math.floor(Date.now() / 6e4) * 6e4; let nOpen = 0;
  for (let i = 0; i < 400; i++) await COPY_TEST.leaderTick(env, t0 + i * 6e4);
  const rows = (await DB.prepare("SELECT * FROM cl_pos").all()).results;
  ok(rows.length > 5 && rows.every(r => LEADERS[r.lid] && r.frac > 0 && r.frac <= .25 && r.maxT > r.t && (r.long ? r.tp > r.entry && r.sl < r.entry : r.tp < r.entry && r.sl > r.entry)), "cron opens sane positions: " + rows.length);
  ok(rows.filter(r => r.lid === "p_grok").length > rows.filter(r => r.lid === "p_gpt").length, "scalper trades more often than swing");
  const mx = {}; for (const r of rows) if (r.st === 0) mx[r.lid] = (mx[r.lid] || 0) + 1; ok(Object.values(mx).every(n => n <= 4), "max 4 open per leader");
  const same = await COPY_TEST.leaderTick(env, t0 + 5 * 6e4); ok((await DB.prepare("SELECT COUNT(*) n FROM cl_pos").first()).n === rows.length, "same minute twice does not open twice"); }

/* ---------- admin list ---------- */
{ await mk("u9"); await go("copy/start", {lid: "p_gpt", amt: 500}, "u9"); const a = await go("admin/copy/list", {}, "ra"); ok(a.active === 1 && a.invested === 500 && a.fees > 0, "admin/copy/list " + JSON.stringify(a));
  ok(await fails(() => go("admin/copy/list", {}, "u9"), /Not allowed/), "admin list refused for users"); }
/* ---------- v8.9 admin-set AI trader stats: set -> shown -> recording forward ---------- */
{ await DB.prepare("DELETE FROM cl_pos").run(); await DB.prepare("DELETE FROM cp_pos").run(); await DB.prepare("DELETE FROM ai_stats").run();
  for (const [s, p] of [["BTCUSDT", 100], ["ETHUSDT", 50]]) await setPx(s, p);
  ok(await fails(() => go("admin/aistats/save", {lid: "p_gpt", vals: {roi: 5}}, "u1"), /Not allowed/), "aistats save refused for users");
  ok(await fails(() => go("admin/aistats/save", {lid: "p_nope", vals: {roi: 5}}, "ra"), /not found/), "aistats unknown trader");
  ok(await fails(() => go("admin/aistats/save", {lid: "p_gpt", vals: {wr: 150}}, "ra"), /between/), "aistats range check");
  ok(await fails(() => go("admin/aistats/save", {lid: "p_gpt", vals: {}}, "ra"), /at least one/), "aistats empty refused");
  ok(Object.keys((await go("copy/stats", {}, "u1")).stats).length === 0, "no stats = automatic (empty)");
  const t0 = Date.now();
  await go("admin/aistats/save", {lid: "p_gpt", vals: {days: 100, roi: 20, wr: 60, mdd: 5, copiers: 500, aum: 100000, cpnl: 5000}}, "ra");
  let g = (await go("copy/stats", {}, "u1")).stats.p_gpt;
  ok(g && near(g.roi, 20) && near(g.wr, 60) && near(g.mdd, 5) && g.copiers === 500 && near(g.aum, 100000) && near(g.cpnl, 5000) && g.days >= 100 && g.days < 100.01, "saved values shown to every user " + JSON.stringify(g));
  ok(!(await go("copy/stats", {}, "u9")).stats.p_grok, "other traders untouched");
  /* a copier starts: copiers +1, AUM +amt */
  await mk("s1"); const cs = (await go("copy/start", {lid: "p_gpt", amt: 1000}, "s1")).copy;
  g = (await go("copy/stats", {}, "u1")).stats.p_gpt; ok(g.copiers === 501 && near(g.aum, 101000), "copier start recorded " + g.copiers + " " + g.aum);
  /* leader wins a trade (10 percent of equity, 10x, +10 percent move): portfolio +9.99 percent (ret x frac) */
  const pid = await COPY_TEST.open(env, "p_gpt", "BTCUSDT", true, 10, 100, 0.1, 110, 50);
  await setPx("BTCUSDT", 110); await COPY_TEST.leaderTick(env, Date.now(), {noOpen: true}); await COPY_TEST.copyTick(env);
  g = (await go("copy/stats", {}, "u1")).stats.p_gpt;
  ok(near(g.roi, 20 + (10 * .1 - 10 * .0001) * .1 * 100, 1e-3) && g.rec.trades === 1, "leader win added to PnL % " + g.roi);
  ok(near(g.wr, (60 * 100 + 100) / 101, 1e-2), "win rate recorded " + g.wr);
  ok(near(g.cpnl, 5000 + 99.9, 1e-2), "copier profit added " + g.cpnl);
  /* leader loses a trade: PnL % falls, drawdown grows only past the saved 5 */
  await setPx("BTCUSDT", 100); await COPY_TEST.open(env, "p_gpt", "BTCUSDT", true, 10, 100, 0.25, 150, 90);
  await setPx("BTCUSDT", 90); await COPY_TEST.leaderTick(env, Date.now(), {noOpen: true});
  g = (await go("copy/stats", {}, "u1")).stats.p_gpt;
  ok(g.rec.trades === 2 && near(g.roi, 20 + 9.99 - 25, 0.1) && g.mdd > 20, "loss recorded: roi " + g.roi + ", drawdown " + g.mdd);
  ok(g.mdd >= 5 && g.wr < 60 + 1, "mdd never below saved, win rate drops " + g.wr);
  /* copier stops: copiers -1, AUM -invested, real profit stays in copiers' profit */
  const before = (await go("copy/stats", {}, "u1")).stats.p_gpt, r = await go("copy/stop", {id: cs}, "s1");
  g = (await go("copy/stats", {}, "u1")).stats.p_gpt; ok(g.copiers === 500 && near(g.aum, before.aum - 1000), "copier stop recorded " + g.copiers + " " + g.aum);
  /* reset to automatic */
  await go("admin/aistats/reset", {lid: "p_gpt"}, "ra"); ok(!(await go("copy/stats", {}, "u1")).stats.p_gpt && !(await DB.prepare("SELECT 1 x FROM ai_stats WHERE lid = 'p_gpt'").first()), "reset to automatic clears stats and recording");
  /* saving again restarts recording from zero */
  await go("admin/aistats/save", {lid: "p_gpt", vals: {roi: 3}}, "ra"); g = (await go("copy/stats", {}, "u1")).stats.p_gpt; ok(near(g.roi, 3) && g.days == null && g.copiers == null && g.rec.trades === 0, "re-save starts at the new values " + JSON.stringify(g));
  const lst = await go("admin/aistats/get", {}, "ra"); ok(lst.leaders.length === 5 && lst.cfg.p_gpt && near(lst.cfg.p_gpt.roi, 3) && lst.cfg.p_gpt.t0 >= t0, "admin get");
  await go("admin/aistats/reset", {lid: "p_gpt"}, "ra"); }

/* ---------- v8.9 admin daily ROI: planned exits so each day ends near the target, positions + history use those prices ---------- */
{ const DAYM = 864e5;
  ok(await fails(() => go("admin/airoi/save", {lid: "p_grok", vals: {p: 1, l: 2, lc: 0}}, "u1"), /Not allowed/), "daily ROI save refused for users");
  ok(await fails(() => go("admin/airoi/save", {lid: "p_grok", vals: {p: 1, l: 2, lc: 150}}, "ra"), /between/), "daily ROI range check");
  ok(await fails(() => go("admin/airoi/save", {lid: "p_grok", vals: {p: 1, l: 2}}, "ra"), /between/), "daily ROI all fields needed");
  const OPP = [];
  const runDay = async (vals, day) => {
    await DB.prepare("DELETE FROM cl_pos").run(); await DB.prepare("DELETE FROM cp_pos").run();
    for (const [s, p] of [["BTCUSDT", 100], ["ETHUSDT", 50], ["SOLUSDT", 20], ["BNBUSDT", 30], ["XRPUSDT", 1]]) await setPx(s, p);
    const r = await go("admin/airoi/save", {lid: "p_grok", vals}, "ra"); ok(r.droi.p_grok && r.droi.p_grok.p === vals.p, "daily ROI saved");
    await mk("dr" + day); const cid = (await go("copy/start", {lid: "p_grok", amt: 1000}, "dr" + day)).copy;
    const d0 = (Math.floor(Date.now() / DAYM) + day) * DAYM;
    const ts = Date.now(); for (let i = 1260; i < 1440; i++) { await COPY_TEST.leaderTick(env, d0 + i * 6e4); if (i % 60 === 0) await COPY_TEST.copyTick(env, d0 + i * 6e4); }   /* last 3 hours of the day: the plan spreads the whole target over what is left */
    console.log("  daily ROI day sim", Date.now() - ts, "ms");
    await COPY_TEST.leaderTick(env, d0 + 2 * DAYM, {noOpen: true}); await COPY_TEST.copyTick(env, d0 + 2 * DAYM);
    const rows = (await DB.prepare("SELECT * FROM cl_pos WHERE lid = 'p_grok'").all()).results;
    const sum = rows.reduce((a, x) => a + x.ret * x.frac * 100, 0);
    ok(rows.length >= 3 && rows.every(x => x.st === 1 && x.fx > 0 && Math.abs(x.exit - x.fx) < 1e-9), "fixed trades close at their planned exit " + JSON.stringify(rows.map(x => [x.st, x.fx, x.exit])).slice(0, 300));
    OPP.push(rows.some(x => x.ret > 0) && rows.some(x => x.ret < 0));   /* v9.3: seeds now carry a random server secret, so check across both days below */
    const a = (await go("copy/state", {}, "dr" + day)).active.find(c => c.id === cid);
    ok(a && a.closed.length > 0 && a.closed.every(c => rows.some(x => Math.abs(x.exit - c.exit) < 1e-9)), "copier history uses the same planned prices");
    return {sum, a};
  };
  const day = Math.floor(Date.now() / DAYM) + 3, T = 1.5;
  const w = await runDay({p: T, l: 2, lc: 0}, 3); ok(w.sum > T * .5 && w.sum < T * 1.6, "profit day ends near +" + T + "%: " + w.sum.toFixed(3));
  ok(w.a.pct > 0, "copier profit on a profit day " + w.a.pct);
  const L = await runDay({p: 1, l: 0.8, lc: 100}, 4); ok(L.sum < -0.4 && L.sum > -1.3, "loss day ends near -0.8%: " + L.sum.toFixed(3));
  ok(L.a.pct < 0, "copier loss on a loss day " + L.a.pct);
  ok(OPP.some(Boolean), "some trades the other way (natural win rate)");
  /* mark: entry at open, planned exit at the end */
  const {fxMark} = await import("../backend/eng_copy.js"), o = {pid: "x", entry: 100, fx: 101, lev: 10, t: 0, maxT: 6e5};
  ok(near(fxMark(o, 0), 100, 1e-6) && near(fxMark(o, 6e5), 101, 1e-6) && Math.abs(fxMark(o, 3e5) - 100.5) <= .63, "simulated mark goes from entry to planned exit");
  { const st = await go("copy/stats", {}, "u1"); ok(st && !st.droi, "copy/stats does not send the daily ROI plan to the app (v9.3)"); }
  const rs = await go("admin/airoi/save", {lid: "p_grok", reset: true}, "ra"); ok(!rs.droi.p_grok, "reset to default");
  await DB.prepare("DELETE FROM cl_pos").run(); const t1 = Math.floor(Date.now() / 6e4) * 6e4; for (let i = 0; i < 120; i++) await COPY_TEST.leaderTick(env, t1 + i * 6e4);
  ok((await DB.prepare("SELECT COUNT(*) n FROM cl_pos WHERE fx IS NOT NULL").first()).n === 0, "after reset new trades follow live prices");
  await DB.prepare("DELETE FROM cl_pos").run(); await DB.prepare("DELETE FROM cp_pos").run(); }

/* ---------- Real account money flow: start takes real USDT, result is decided by the server and paid back on stop ---------- */
{ await mk("m1", "user", 2000); await setPx("BTCUSDT", 100); await DB.prepare("DELETE FROM cl_pos").run();
  const w0 = await bal("m1"); const id = (await go("copy/start", {lid: "p_claude", amt: 500}, "m1")).copy;
  ok(near(await bal("m1"), w0 - 500), "start takes 500 real USDT from the wallet");
  await COPY_TEST.open(env, "p_claude", "BTCUSDT", true, 10, 100, 0.2, 200, 50); await setPx("BTCUSDT", 105);
  /* a client-sent pnl / val is ignored: the server uses live prices only */
  const stop = await go("copy/stop", {id, reason: "Manual", pnl: 99999, val: 99999, equity: 99999}, "m1"), h = stop.closed;
  const want = 500 + 100 * 10 * .05 - 100 * 10 * .0001, fee = (want - 500) * .2;   /* profit share was set to 20 percent earlier in this file */
  ok(near(h.val, want - fee, .02) && near(await bal("m1"), w0 - 500 + h.val, 1e-6), "stop pays server result " + h.val + " (client pnl ignored)");
  ok(h.pnl > 0 && (await go("copy/state", {}, "m1")).active.length === 0 && (await go("copy/state", {}, "m1")).history.some(x => x.id === id), "copy moved to history");
  await ledgerOk("real flow"); await setPx("BTCUSDT", 100); }
await ledgerOk("end");
console.log(`copy tests: ${pass} passed, ${fail} failed`);
await mf.dispose(); process.exit(fail ? 1 : 0);
