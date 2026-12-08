/* v9.3 security fixes S1 (trading engine) on a real local D1 (Miniflare). Network is mocked (globalThis.fetch), so no real calls.
   C1: trade/bin/admin + trade/opt/admin owner only, option admin payout capped at the live value, audit row.
   H1: the fee recorded for Rewards / referral = the fee really charged (Up/Down 0, Options spread, CFD spread x units).
   H4: Futures / Spot liquidity guard (24h volume, tiers, leverage + size caps, multi-source mark price).
   Run: node tests/sec93s1.test.mjs */
import {Miniflare} from "miniflare";
import fs from "node:fs";
import {CTX} from "../backend/api.js";
import {routes} from "../backend/eng_trade.js";
import {prices, LIQ} from "../backend/prices.js";
import {gate} from "../backend/eng_staff.js";
import {move} from "../backend/wallet.js";

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL", m); } };
const throws = async (fn, re, msg) => { try { await fn(); ok(false, msg + " (no error)"); } catch (e) { ok(re.test(e.message), msg + " -> " + e.message); } };

/* ---------- mocked market data ---------- */
const MK = {spot: {}, fmark: {}, bybit: {}, okx: {}};
const VOLS = [["BTCUSDT", 2e10], ["ETHUSDT", 1e10]];
for (let i = 0; i < 25; i++) VOLS.push(["C" + i + "XUSDT", 1e9 - i * 1e6]);
VOLS.push(["MIDUSDT", 3e7], ["THINUSDT", 1e6]);
const J = (o, s = 200) => new Response(JSON.stringify(o), {status: s, headers: {"content-type": "application/json"}});
globalThis.fetch = async url => {
  url = String(url); const q = new URL(url), sym = q.searchParams.get("symbol") || "";
  if (url.includes("/api/v3/ticker/24hr") && !sym) return J(VOLS.map(([symbol, v]) => ({symbol, quoteVolume: String(v)})));
  if (url.includes("/fapi/v1/ticker/24hr")) return J([]);
  if (url.includes("/api/v3/ticker/price") && MK.spot[sym]) return J({symbol: sym, price: String(MK.spot[sym])});
  if (url.includes("/fapi/v1/premiumIndex") && MK.fmark[sym]) return J({symbol: sym, markPrice: String(MK.fmark[sym])});
  if (url.includes("api.bybit.com") && MK.bybit[sym]) return J({result: {list: [{lastPrice: String(MK.bybit[sym])}]}});
  if (url.includes("okx.com")){ const id = q.searchParams.get("instId"), s2 = id.replace(/-USDT.*$/, "") + "USDT"; if (MK.okx[s2]) return J({data: [{last: String(MK.okx[s2])}]}); }
  return J({code: -1121, msg: "Invalid symbol."}, 400);
};

const mf = new Miniflare({modules: true, script: "export default {fetch(){return new Response('')}}", d1Databases: ["DB"]});
const DB = await mf.getD1Database("DB");
for (const f of fs.readdirSync(new URL("../backend/", import.meta.url)).filter(f => /^schema.*\.sql$/.test(f))){
  const sql = fs.readFileSync(new URL("../backend/" + f, import.meta.url), "utf8").replace(/--[^\n]*/g, "");
  for (const st of sql.split(/;\s*\n/).map(s => s.trim()).filter(Boolean)) try { await DB.prepare(st).run(); } catch {}
}
const envT = {DB, TEST_PRICES: "1"}, envN = {DB};
for (const u of ["u1", "u2"]) await DB.prepare("INSERT OR IGNORE INTO users (id, email, name, pass, created, updated) VALUES (?, ?, ?, 'x', 0, 0)").bind(u, u + "@test.local", u).run();
const acts = [];
const ctx = Object.assign({}, CTX, {recordActivity: async (db, uid, p, vol, fee) => { acts.push({uid, p, vol, fee}); }});
const R = {}; routes(R, ctx);
const me = {id: "u1", role: "user", name: "U1"}, owner = {id: "own", role: "admin", owner: true, name: "O"}, member = {id: "m1", role: "admin", staff: ["trading", "users_view"], owner: false};
const call = (name, body, who = me, env = envT) => R["trade/" + name]({db: DB, env, me: who, body, ip: "1.2.3.4"});
const setPx = (sym, p) => DB.prepare("INSERT OR REPLACE INTO tkv (k, v, t) VALUES (?, ?, ?)").bind("tp:" + sym, String(p), Date.now()).run();
await move(DB, "u1", "futures", 1e6, "test"); await move(DB, "u1", "spot", 1e6, "test");

/* ---------- C1: team members never reach the admin close routes ---------- */
for (const p of ["trade/bin/admin", "trade/opt/admin"]){
  const g = gate(p, {uid: "u1", id: "x"}, {id: "m1", staff: ["trading", "users_view", "users_edit", "finance_view", "withdraw_approve"]});
  ok(!!g.deny, p + " denied to a team member with every permission");
}
await setPx("BTCUSDT", 100000);
const nextExp = Math.ceil(Date.now() / 3600e3) * 3600e3 + (Math.ceil(Date.now() / 3600e3) * 3600e3 - Date.now() < 60e3 ? 3600e3 : 0);
const ob = await call("opt/buy", {base: "BTC", type: "call", strike: 100000, exp: nextExp, qty: 0.01});
ok(ob.pos && ob.pos.cost > 0, "option bought " + (ob.pos && ob.pos.cost));
await throws(() => call("opt/admin", {uid: "u1", id: ob.pos.id, payout: 1e6}, member), /Not allowed/, "team member (as admin) refused on opt/admin");
await throws(() => call("bin/admin", {uid: "u1", id: "x", mode: "refund"}, member), /Not allowed/, "team member refused on bin/admin");
await throws(() => call("opt/admin", {uid: "u1", id: ob.pos.id, payout: 5}, me), /Not allowed/, "normal user refused on opt/admin");
await throws(() => call("opt/admin", {uid: "u1", id: ob.pos.id, payout: -5}, owner), /valid payout/, "negative payout refused");
await throws(() => call("opt/admin", {uid: "u1", id: ob.pos.id, payout: "abc"}, owner), /valid payout/, "NaN payout refused");
await throws(() => call("opt/admin", {uid: "u1", id: ob.pos.id, payout: 1e400}, owner), /valid payout/, "Infinity payout refused");
const fBefore = (await DB.prepare("SELECT bal FROM wallets WHERE uid = 'u1' AND w = 'futures'").first()).bal / 1e6;
const oa = await call("opt/admin", {uid: "u1", id: ob.pos.id, payout: 1e6}, owner);
const fAfter = (await DB.prepare("SELECT bal FROM wallets WHERE uid = 'u1' AND w = 'futures'").first()).bal / 1e6;
ok(oa.capped === true && oa.payout <= ob.pos.cost * 1.5 && oa.payout > 0, "1,000,000 payout capped at the live option value: " + oa.payout + " (cost " + ob.pos.cost + ")");
ok(Math.abs(fAfter - fBefore - oa.payout) < 1e-6, "only the capped amount was paid: " + (fAfter - fBefore));
const au = await DB.prepare("SELECT * FROM audit WHERE path = 'trade/opt/admin' ORDER BY id DESC").first();
ok(au && au.uid === "own" && /"capped":true/.test(au.info), "audit row for trade/opt/admin " + (au && au.info));
const bo = await call("bin/open", {sym: "BTCUSDT", dir: "up", amount: 10, expiry: 60});
const ba = await call("bin/admin", {uid: "u1", id: bo.pos.id, mode: "refund"}, owner);
ok(ba.rec && ba.rec.credit === 10, "owner can still refund an Up/Down trade");
ok(!!(await DB.prepare("SELECT 1 FROM audit WHERE path = 'trade/bin/admin'").first()), "audit row for trade/bin/admin");

/* ---------- H1: recorded fee = fee really charged ---------- */
const lastAct = p => acts.filter(a => a.p === p).pop();
ok(lastAct("bin") && lastAct("bin").fee === 0, "Up/Down records fee 0 (nothing charged): " + JSON.stringify(lastAct("bin")));
const oAct = lastAct("opt"), spreadOpt = ob.pos.entryMark * ob.pos.qty * 0.01;
ok(oAct && Math.abs(oAct.fee - spreadOpt) < 1e-5, "Options records the 1% spread really taken: " + (oAct && oAct.fee) + " = " + spreadOpt);
const c0 = (await DB.prepare("SELECT bal FROM wallets WHERE uid = 'u1' AND w = 'futures'").first()).bal / 1e6;
const co = await call("cfd/open", {sym: "BTCUSD", side: "buy", lots: 0.5, lev: 100});
const cAct = lastAct("cfd");
ok(cAct && Math.abs(cAct.fee - 6 * 0.5) < 1e-9, "CFD records spread x units (6 x 0.5 = 3): " + (cAct && cAct.fee));
const cc = await call("cfd/close", {id: co.pos.id});
const c1 = (await DB.prepare("SELECT bal FROM wallets WHERE uid = 'u1' AND w = 'futures'").first()).bal / 1e6;
ok(c1 <= c0 + 1e-9 && c0 - c1 <= cAct.fee + 0.5 * 2 * 1 + 1e-6, "CFD round trip costs the spread (+ slippage): " + r(c0 - c1));
function r(v){ return Math.round(v * 1e6) / 1e6; }

/* ---------- H4 (test prices): built-in list decides, tiers + caps ---------- */
ok(LIQ.FALLBACK_TOP.length + LIQ.FALLBACK_REST.length + LIQ.MAJOR.length >= 40, "fallback list has ~40 pairs");
await setPx("FOOUSDT", 1); await setPx("DOGEUSDT", 0.2); await setPx("BONKUSDT", 0.00002);
await throws(() => call("fut/open", {sym: "FOOUSDT", side: "long", type: "market", margin: 10, lev: 2, mode: "isolated"}), /not available for Futures/, "illiquid coin refused for Futures");
await throws(() => call("spot/place", {sym: "FOOUSDT", side: "buy", type: "market", qty: 100}), /not available for Spot/, "illiquid coin refused for Spot buy");
await DB.prepare("INSERT INTO tpos (uid, id, k, st, sym, v, t, due, tc) VALUES ('u1', 'h:FOO', 'hold', 0, 'FOOUSDT', ?, ?, 0, 0)").bind(JSON.stringify({sym: "FOOUSDT", qty: 50, cost: 50}), Date.now()).run();
const sold = await call("spot/place", {sym: "FOOUSDT", side: "sell", type: "market", qty: 50});
ok(sold.filled, "selling an existing holding of a delisted coin still works");
await throws(() => call("fut/open", {sym: "DOGEUSDT", side: "long", type: "market", margin: 10, lev: 75, mode: "isolated"}), /1x–50x/, "top-tier coin max 50x");
const dg = await call("fut/open", {sym: "DOGEUSDT", side: "long", type: "market", margin: 10, lev: 50, mode: "isolated"});
ok(dg.pos && dg.pos.lev === 50, "top-tier coin at 50x opens");
await throws(() => call("fut/open", {sym: "BONKUSDT", side: "long", type: "market", margin: 10, lev: 25, mode: "isolated"}), /1x–20x/, "smaller coin max 20x");
const bk = await call("fut/open", {sym: "BONKUSDT", side: "long", type: "market", margin: 9000, lev: 20, mode: "isolated"});
ok(bk.pos, "smaller coin 180k notional opens");
await throws(() => call("fut/open", {sym: "BONKUSDT", side: "short", type: "market", margin: 1500, lev: 20, mode: "isolated"}), /Max position size for this coin is 200,000/, "smaller coin max 200k notional per symbol");
await throws(() => call("fut/open", {sym: "DOGEUSDT", side: "long", type: "market", margin: 30000, lev: 50, mode: "isolated"}), /1,000,000/, "top-tier max 1M notional");
const bt = await call("fut/open", {sym: "BTCUSDT", side: "long", type: "market", margin: 10, lev: 125, mode: "isolated"});
ok(bt.pos && bt.pos.lev === 125, "BTC keeps 125x");
await throws(() => call("fut/lev", {id: bk.pos.id, lev: 30}), /1x–20x/, "raising leverage over the tier cap refused");
await call("fut/lev", {id: bk.pos.id, lev: 10}); ok(true, "lowering leverage allowed");
await DB.prepare("DELETE FROM tkv WHERE k = 'tp:BONKUSDT'").run(); await setPx("BONKUSDT", 0.00002);
const cl = await call("fut/close", {id: dg.pos.id}); ok(cl.reason === "manual", "closing a position works");

/* ---------- H4 (mocked network): 24h volume table, mark price median, single source ---------- */
const P = prices(envN);
MK.spot.MIDUSDT = 101; MK.fmark.MIDUSDT = 100; MK.bybit.MIDUSDT = 102;
MK.spot.THINUSDT = 5; MK.spot.C3XUSDT = 10; MK.spot.BTCUSDT = 50000;
const lMid = await P.liq(await P.meta("MIDUSDT")), lThin = await P.liq(await P.meta("THINUSDT")), lTop = await P.liq(await P.meta("C3XUSDT")), lBtc = await P.liq(await P.meta("BTCUSDT"));
ok(lMid.ok && lMid.tier === "rest" && lMid.lev === 20, "30M volume coin outside the top 20 = rest tier " + JSON.stringify(lMid));
ok(!lThin.ok, "1M volume coin refused");
ok(lTop.ok && lTop.tier === "top" && lTop.lev === 50, "top-20 coin by volume = top tier");
ok(lBtc.ok && lBtc.tier === "major" && lBtc.lev === 125, "BTC = major tier");
const mk = await P.mark("MIDUSDT"); ok(mk && mk.price === 101 && mk.n === 3, "mark = median of 3 sources " + JSON.stringify(mk));
MK.okx.MIDUSDT = 200; const mk4 = await prices(envN).mark("MIDUSDT"); ok(mk4.n === 4 && mk4.price === 101.5, "4 sources: median of the middle two " + JSON.stringify(mk4));
delete MK.okx.MIDUSDT; delete MK.fmark.MIDUSDT; delete MK.bybit.MIDUSDT;
await move(DB, "u2", "futures", 1000, "test");
const me2 = {id: "u2", role: "user"};
await throws(() => call("fut/open", {sym: "MIDUSDT", side: "long", type: "market", margin: 10, lev: 5, mode: "isolated"}, me2, envN), /not available for Futures/, "rest-tier coin with one price source refused");
await throws(() => call("fut/open", {sym: "THINUSDT", side: "long", type: "market", margin: 10, lev: 5, mode: "isolated"}, me2, envN), /not available for Futures/, "thin coin refused (live data)");
const t1 = await call("fut/open", {sym: "C3XUSDT", side: "long", type: "market", margin: 10, lev: 5, mode: "isolated"}, me2, envN);
ok(t1.pos && t1.pos.entry === 10, "top-tier coin with one source still opens");
MK.fmark.MIDUSDT = 100; MK.bybit.MIDUSDT = 102;
const t2 = await call("fut/open", {sym: "MIDUSDT", side: "long", type: "market", margin: 10, lev: 20, mode: "isolated"}, me2, envN);
ok(t2.pos && t2.pos.entry === 101, "rest-tier coin with 3 sources opens at the median " + (t2.pos && t2.pos.entry));

console.log(`sec93 S1: ${pass} passed, ${fail} failed`);
await mf.dispose();
process.exit(fail ? 1 : 0);
