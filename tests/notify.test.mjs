/* v8.9 trade notifications on the server (Real): TP / SL, liquidation, near-liquidation warning (80% / 90%, reset below 70%), limit fills,
   Up/Down results, CFD TP / SL / margin warning, price alerts, and the user's Preferences > Notifications switches.
   Same local D1 (Miniflare) + fixed test prices as tests/money.test.mjs. No network needed. Run: npm run test:notify */
import {Miniflare} from "miniflare";
import fs from "node:fs";
import {CTX} from "../backend/api.js";
import {routes, cron} from "../backend/eng_trade.js";
import {routes as alertRoutes, cron as alertCron} from "../backend/eng_alert.js";
import {move} from "../backend/wallet.js";

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL", m); } };
const mf = new Miniflare({modules: true, script: "export default {fetch(){return new Response('')}}", d1Databases: ["DB"]});
const DB = await mf.getD1Database("DB");
for (const f of fs.readdirSync(new URL("../backend/", import.meta.url)).filter(f => /^schema.*\.sql$/.test(f))){
  const sql = fs.readFileSync(new URL("../backend/" + f, import.meta.url), "utf8").replace(/--[^\n]*/g, "");
  for (const st of sql.split(/;\s*\n/).map(s => s.trim()).filter(Boolean)) try { await DB.prepare(st).run(); } catch {}
}
const env = {DB, TEST_PRICES: "1"};
const R = {}; routes(R, CTX); alertRoutes(R, CTX);
const user = async (id, fut = 1000) => {
  await DB.prepare("INSERT INTO users (id, email, name, pass, created, updated) VALUES (?, ?, ?, 'x', 0, 0)").bind(id, id + "@test.local", id).run().catch(() => {});
  await move(DB, id, "futures", fut, "test"); await move(DB, id, "spot", 1000, "test"); return {id, role: "user", name: id};
};
const call = (me, name, body) => R["trade/" + name]({db: DB, env, me, body});
const setPx = (sym, p) => DB.prepare("INSERT OR REPLACE INTO tkv (k, v, t) VALUES (?, ?, ?)").bind("tp:" + sym, String(p), Date.now()).run();
const notes = async uid => (await DB.prepare("SELECT v FROM recs WHERE k = 'nt_adm_msgq' AND uid = ? ORDER BY t, id").bind(uid).all()).results.map(r => JSON.parse(r.v));
const count = async (uid, re) => (await notes(uid)).filter(n => re.test(n.title)).length;
const pos = async id => { const r = await DB.prepare("SELECT v FROM tpos WHERE id = ?").bind(id).first(); return r ? JSON.parse(r.v) : null; };
let minute = 1;
const tick = async () => { await cron(env, CTX, minute++); };
const expire = async uid => {
  const r = await DB.prepare("SELECT id, v FROM tpos WHERE uid = ? AND k = 'bin' AND st = 0").bind(uid).first(), v = JSON.parse(r.v); v.exp = Date.now() - 5000;
  await DB.prepare("UPDATE tpos SET v = ?, due = ? WHERE id = ?").bind(JSON.stringify(v), v.exp, r.id).run();
};

/* ---------- Futures: near-liquidation warning 80% -> 90% -> reset below 70% -> again, then liquidation ---------- */
{
  const me = await user("n1"); await setPx("BTCUSDT", 100);
  const p = (await call(me, "fut/open", {sym: "BTCUSDT", side: "long", type: "market", margin: 50, lev: 10, mode: "isolated"})).pos, liq = p.liq, d = p.entry - liq;
  ok(liq > 0 && d > 0, "long has a liquidation price below the entry");
  await setPx("BTCUSDT", p.entry - d * .5); await tick();
  ok((await notes("n1")).length === 0, "ratio 50%: no warning");
  await setPx("BTCUSDT", p.entry - d * .82); await tick();
  ok(await count("n1", /^Liquidation warning/) === 1, "ratio 82%: one warning");
  const w1 = (await notes("n1"))[0]; ok(/80%/.test(w1.body) && w1.tone === "bad" && w1.link === "#/futures", "80% warning text + link: " + w1.body);
  await tick(); await tick();
  ok(await count("n1", /^Liquidation warning/) === 1, "same ratio again: no duplicate");
  await setPx("BTCUSDT", p.entry - d * .93); await tick();
  ok(await count("n1", /^Liquidation warning/) === 2 && /90%/.test((await notes("n1"))[1].body), "ratio 93%: second warning (90%)");
  await tick();
  ok(await count("n1", /^Liquidation warning/) === 2, "ratio 93% again: no duplicate");
  await setPx("BTCUSDT", p.entry - d * .75); await tick();
  ok(await count("n1", /^Liquidation warning/) === 2 && (await pos(p.id)).lw === 2, "ratio 75% (between 70% and 80%): flag kept, no new warning");
  await setPx("BTCUSDT", p.entry - d * .5); await tick();
  ok((await pos(p.id)).lw == null, "ratio 50%: warning flag reset");
  await setPx("BTCUSDT", p.entry - d * .85); await tick();
  ok(await count("n1", /^Liquidation warning/) === 3, "after the reset the 80% warning comes again");
  await setPx("BTCUSDT", liq - 0.5); await tick();
  ok(await count("n1", /^Position liquidated/) === 1, "liquidation notifies");
  const li = (await notes("n1")).find(n => /liquidated/.test(n.title)); ok(li && /BTC\/USDT Long 10x/.test(li.body) && li.tone === "bad", "liquidation text: " + (li && li.body));
  await tick(); ok(await count("n1", /^Position liquidated/) === 1, "liquidation is not repeated");
}
/* short side warns in the other direction */
{
  const me = await user("n2"); await setPx("BTCUSDT", 100);
  const p = (await call(me, "fut/open", {sym: "BTCUSDT", side: "short", type: "market", margin: 50, lev: 10, mode: "isolated"})).pos, d = p.liq - p.entry;
  await setPx("BTCUSDT", p.entry + d * .81); await tick();
  ok(await count("n2", /^Liquidation warning/) === 1, "short: 81% warning");
}

/* ---------- Futures: TP / SL + limit fill ---------- */
{
  const me = await user("n3"); await setPx("BTCUSDT", 100);
  await call(me, "fut/open", {sym: "BTCUSDT", side: "long", type: "market", margin: 50, lev: 5, mode: "isolated", tp: 110, sl: 95});
  await setPx("BTCUSDT", 111); await tick();
  ok(await count("n3", /^Take profit triggered/) === 1, "Futures TP notifies");
  const t = (await notes("n3")).find(n => /Take profit/.test(n.title)); ok(t && t.tone === "ok" && /BTC\/USDT Long 5x · \+/.test(t.body), "TP text: " + (t && t.body));
  await setPx("BTCUSDT", 100);
  await call(me, "fut/open", {sym: "BTCUSDT", side: "long", type: "market", margin: 50, lev: 5, mode: "isolated", tp: 120, sl: 95});
  await setPx("BTCUSDT", 94); await tick();
  const s = (await notes("n3")).find(n => /^Stop loss triggered/.test(n.title)); ok(s && s.tone === "bad" && /· -/.test(s.body), "Futures SL notifies (loss)");
  await setPx("BTCUSDT", 100);
  await call(me, "fut/open", {sym: "BTCUSDT", side: "long", type: "limit", price: 90, margin: 20, lev: 5, mode: "isolated"});
  await tick(); ok(await count("n3", /^Limit order filled/) === 0, "limit order not filled yet: no notification");
  await setPx("BTCUSDT", 89); await tick();
  ok(await count("n3", /^Limit order filled/) === 1, "Futures limit fill notifies");
  await setPx("BTCUSDT", 100);
  const b = (await call(me, "fut/open", {sym: "BTCUSDT", side: "long", type: "market", margin: 10, lev: 2, mode: "isolated"})).pos;
  const n0 = (await notes("n3")).length; await call(me, "fut/close", {id: b.id}); ok((await notes("n3")).length === n0, "manual close: no server notification (the app shows its own)");
  /* a TP seen first by the user's own request (lazy check) is notified exactly once */
  await call(me, "fut/open", {sym: "BTCUSDT", side: "short", type: "market", margin: 10, lev: 2, mode: "isolated", tp: 90});
  await setPx("BTCUSDT", 89); await call(me, "state", {}); await tick(); await tick();
  ok(await count("n3", /^Take profit triggered/) === 2, "TP found by the request path + cron: notified once (total TP " + await count("n3", /^Take profit triggered/) + ")");
}

/* ---------- Spot: limit fill, TP, SL ---------- */
{
  const me = await user("n4"); await setPx("BTCUSDT", 100);
  await call(me, "spot/place", {sym: "BTCUSDT", side: "buy", type: "limit", price: 90, qty: 1});
  await setPx("BTCUSDT", 89); await tick();
  ok(await count("n4", /^Spot order filled/) === 1, "Spot limit fill notifies");
  await setPx("BTCUSDT", 100);
  await call(me, "spot/place", {sym: "BTCUSDT", side: "buy", type: "market", qty: 1, tp: 110, sl: 90});
  await setPx("BTCUSDT", 111); await tick();
  ok(await count("n4", /^Take profit triggered/) === 1, "Spot TP notifies");
  await setPx("BTCUSDT", 100);
  await call(me, "spot/place", {sym: "BTCUSDT", side: "buy", type: "market", qty: 1, tp: 130, sl: 90});
  await setPx("BTCUSDT", 85); await tick();
  ok(await count("n4", /^Stop loss triggered/) === 1, "Spot SL notifies");
}

/* ---------- Up/Down results ---------- */
{
  const me = await user("n5"); await setPx("BTCUSDT", 100);
  await call(me, "bin/open", {sym: "BTCUSDT", dir: "up", amount: 10, expiry: 60}); await expire("n5");
  await setPx("BTCUSDT", 110); await tick(); await tick();
  ok(await count("n5", /^Trade won/) === 1, "Up/Down win notifies once");
  await setPx("BTCUSDT", 100);
  await call(me, "bin/open", {sym: "BTCUSDT", dir: "up", amount: 10, expiry: 60}); await expire("n5");
  await setPx("BTCUSDT", 90); await tick();
  ok(await count("n5", /^Trade lost/) === 1, "Up/Down loss notifies");
}

/* ---------- CFD: TP, margin warning, stop-out ---------- */
{
  const me = await user("n6", 650); await setPx("BTCUSDT", 50000);
  const c = (await call(me, "cfd/open", {sym: "BTCUSD", side: "buy", lots: 1, lev: 100, tp: 50300, sl: 0})).pos;
  ok(c.margin > 400, "cfd margin " + c.margin);
  await setPx("BTCUSDT", c.entry + 300 + 4); await tick(); await tick();
  ok(await count("n6", /^Take profit hit/) === 1, "CFD TP notifies");
  await setPx("BTCUSDT", 50000);
  const c2 = (await call(me, "cfd/open", {sym: "BTCUSD", side: "buy", lots: 1, lev: 100, tp: 0, sl: 0})).pos, used = c2.margin;
  const free = (await DB.prepare("SELECT bal FROM wallets WHERE uid = 'n6' AND w = 'futures'").first()).bal / 1e6;
  /* ratio = stop-out level / margin level. equity = free + used + floating, level = equity / used * 100 */
  const setRatio = async ratio => { const fl = (20 / ratio) / 100 * used - free - used; await setPx("BTCUSDT", c2.entry + fl + 3); await tick(); await tick(); };
  const warns = () => count("n6", /^Liquidation warning/);
  await setRatio(.5); ok(await warns() === 0, "CFD ratio 50%: no warning");
  await setRatio(.85); ok(await warns() === 1, "CFD ratio 85%: one margin warning (" + await warns() + ")");
  await tick(); await tick(); ok(await warns() === 1, "CFD same ratio: no duplicate");
  await setRatio(.95); ok(await warns() === 2, "CFD ratio 95%: second warning (" + await warns() + ")");
  await setRatio(.4); await setRatio(.85); ok(await warns() === 3, "CFD warning comes again after it recovered below 70% (" + await warns() + ")");
  await setRatio(1.3); ok(await count("n6", /^Stop-out/) === 1, "CFD stop-out notifies (" + await count("n6", /^Stop-out/) + ")");
}

/* ---------- Preferences > Notifications: switched-off event types send nothing ---------- */
{
  const me = await user("n7"); await setPx("BTCUSDT", 100);
  await DB.prepare("INSERT OR REPLACE INTO docs (uid, k, v, t) VALUES ('n7', 'novatrade_real_v1', ?, 1)").bind(JSON.stringify({settings: {notif: {tpsl: false, liq: false, fill: true}}})).run();
  const p = (await call(me, "fut/open", {sym: "BTCUSDT", side: "long", type: "market", margin: 50, lev: 10, mode: "isolated", tp: 110})).pos, d = p.entry - p.liq;
  await setPx("BTCUSDT", p.entry - d * .85); await tick();
  ok(await count("n7", /^Liquidation warning/) === 0, "warning switched off: nothing sent");
  await setPx("BTCUSDT", 111); await tick();
  ok(await count("n7", /^Take profit/) === 0, "TP/SL switched off: nothing sent");
  await setPx("BTCUSDT", 100);
  await call(me, "fut/open", {sym: "BTCUSDT", side: "long", type: "limit", price: 90, margin: 20, lev: 5, mode: "isolated"});
  await setPx("BTCUSDT", 89); await tick();
  ok(await count("n7", /^Limit order filled/) === 1, "fills still on: sent");
}

/* ---------- Price alerts: sync -> cron fires (Demo and Real), the app's own fire is never repeated ---------- */
{
  const me = await user("n8"); await setPx("ETHUSDT", 2000);
  for (const mode of ["demo", "real"]){
    const s = await R["alerts/sync"]({db: DB, me, body: {mode, list: [{id: "al" + mode, sym: "ETHUSDT", price: 2100, last: 2000}]}});
    ok(Array.isArray(s.fired) && !s.fired.length, "alerts/sync " + mode + ": accepted, none fired yet");
  }
  await DB.prepare("UPDATE pa_alert SET t = t - 60000").run();
  await alertCron(env, CTX, 1); ok(await count("n8", /^Price alert/) === 0, "price below the alert: nothing");
  await setPx("ETHUSDT", 2101); await alertCron(env, CTX, 2);
  const n = (await notes("n8")).filter(x => /^Price alert/.test(x.title));
  ok(n.length === 2 && n.some(x => /\(Demo\)/.test(x.body)) && n.some(x => !/Demo/.test(x.body)), "Demo and Real alerts both fire once: " + n.map(x => x.body));
  await alertCron(env, CTX, 3); ok(await count("n8", /^Price alert/) === 2, "alert not fired twice");
  const s2 = await R["alerts/sync"]({db: DB, me, body: {mode: "real", list: [{id: "alreal", sym: "ETHUSDT", price: 2100, last: 2000, done: true}]}});
  ok(s2.fired.some(f => f.id === "alreal"), "sync returns the fired ids so the app marks them done");
  await R["alerts/sync"]({db: DB, me, body: {mode: "real", list: [{id: "alapp", sym: "ETHUSDT", price: 2200, last: 2000}]}});
  await R["alerts/sync"]({db: DB, me, body: {mode: "real", list: [{id: "alapp", sym: "ETHUSDT", price: 2200, last: 2000, done: true}]}});
  await DB.prepare("UPDATE pa_alert SET t = t - 60000").run(); await setPx("ETHUSDT", 2300); await alertCron(env, CTX, 4);
  ok(await count("n8", /^Price alert/) === 2, "alert the app already fired is not sent again");
  await R["alerts/sync"]({db: DB, me, body: {mode: "real", list: [{id: "aldel", sym: "ETHUSDT", price: 2400, last: 2300}]}});
  await R["alerts/sync"]({db: DB, me, body: {mode: "real", list: []}});
  ok(!(await DB.prepare("SELECT 1 FROM pa_alert WHERE id = 'aldel'").first()), "deleted alert is removed on the server");
}

console.log(`notify: ${pass}/${pass + fail} passed`);
await mf.dispose();
process.exit(fail ? 1 : 0);
