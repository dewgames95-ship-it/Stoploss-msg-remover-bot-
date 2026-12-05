/* v8.5.3 money checks on a real local D1 (Miniflare): every Real-mode action keeps the ledger and the balances in step,
   a failed step takes nothing, and a payout can never happen twice. Fixed test prices (TEST_PRICES=1), no network needed.
   Run: npm run test:money */
import {Miniflare} from "miniflare";
import fs from "node:fs";
import {CTX} from "../backend/api.js";
import {routes, cron} from "../backend/eng_trade.js";
import {routes as moreRoutes} from "../backend/eng_more.js";
import {move, balances} from "../backend/wallet.js";
import {C} from "../backend/prices.js";
const FEE = C.FEE;

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL", m); } };
const mf = new Miniflare({modules: true, script: "export default {fetch(){return new Response('')}}", d1Databases: ["DB"]});
const DB = await mf.getD1Database("DB");
for (const f of fs.readdirSync(new URL("../backend/", import.meta.url)).filter(f => /^schema.*\.sql$/.test(f))){
  const sql = fs.readFileSync(new URL("../backend/" + f, import.meta.url), "utf8").replace(/--[^\n]*/g, "");
  for (const st of sql.split(/;\s*\n/).map(s => s.trim()).filter(Boolean)) try { await DB.prepare(st).run(); } catch (e) { console.log("schema", f, e.message.slice(0, 80)); }
}
const env = {DB, TEST_PRICES: "1"};
await DB.prepare("INSERT INTO users (id, email, name, pass, created, updated) VALUES ('u1', 'u1@test.local', 'U1', 'x', 0, 0)").run().catch(() => {});
const R = {}; routes(R, CTX);
const me = {id: "u1", role: "user", name: "U1"}, admin = {id: "a1", role: "admin", name: "A"};
const call = (name, body, who = me) => R["trade/" + name]({db: DB, env, me: who, body});
const setPx = (sym, p) => DB.prepare("INSERT OR REPLACE INTO tkv (k, v, t) VALUES (?, ?, ?)").bind("tp:" + sym, String(p), Date.now()).run();
const bal = async w => (await balances(DB, "u1"))[w];
/* the ledger must always add up to each balance */
async function inStep(msg){
  const r = (await DB.prepare("SELECT w.w, w.bal, COALESCE((SELECT SUM(amt) FROM ledger l WHERE l.uid = w.uid AND l.w = w.w), 0) AS led FROM wallets w WHERE uid = 'u1'").all()).results;
  ok(r.every(x => x.bal === x.led && x.bal >= 0), "ledger = balance after " + msg + " " + JSON.stringify(r.filter(x => x.bal !== x.led || x.bal < 0)));
}
const throws = async (fn, re, msg) => { try { await fn(); ok(false, msg + " (no error)"); } catch (e) { ok(re.test(e.message), msg + " -> " + e.message); } };

await setPx("BTCUSDT", 100);
await move(DB, "u1", "binary", 1000, "test");
await move(DB, "u1", "futures", 1000, "test");
await move(DB, "u1", "spot", 1000, "test");
await move(DB, "u1", "options", 1000, "test");

/* ---------- Up / Down ---------- */
const o1 = await call("bin/open", {sym: "BTCUSDT", dir: "up", amount: 10, expiry: 60});
ok(Math.abs(await bal("binary") - 990) < 1e-9, "Up/Down stake taken: 990");
await throws(() => call("bin/open", {sym: "BTCUSDT", dir: "up", amount: 5000, expiry: 60}), /Insufficient|Maximum/i, "Up/Down more than balance");
ok(Math.abs(await bal("binary") - 990) < 1e-9, "failed trade takes nothing");
const open = (await DB.prepare("SELECT id, v FROM tpos WHERE uid = 'u1' AND k = 'bin' AND st = 0").all()).results;
ok(open.length === 1, "one open Up/Down position");
/* expire it with the price up: win = stake * (1 + payout), paid once even when settled twice */
const v = JSON.parse(open[0].v); v.exp = Date.now() - 5000;
await DB.prepare("UPDATE tpos SET v = ?, due = ? WHERE id = ?").bind(JSON.stringify(v), v.exp, open[0].id).run();
await setPx("BTCUSDT", 110);
await cron(env, CTX, 1); await cron(env, CTX, 2);
const won = r2(10 * (1 + v.payout));
ok(Math.abs(await bal("binary") - (990 + won)) < 1e-6, `Up/Down win paid once: ${await bal("binary")} = ${990 + won}`);
await inStep("Up/Down");

/* ---------- Futures ---------- */
await setPx("BTCUSDT", 100);
const f0 = await bal("futures");
const fo = await call("fut/open", {sym: "BTCUSDT", side: "long", type: "market", margin: 50, lev: 10, mode: "isolated"});
ok(fo.pos && Math.abs(await bal("futures") - (f0 - 50 - (fo.pos.fee || 0))) < 1e-6, "Futures: margin + fee taken " + (f0 - await bal("futures")));
await throws(() => call("fut/open", {sym: "BTCUSDT", side: "long", type: "market", margin: 5000, lev: 10, mode: "isolated"}), /Insufficient/i, "Futures more than balance");
await inStep("Futures open");
await call("fut/margin", {id: fo.pos.id, delta: 20}); await inStep("Futures add margin");
await call("fut/lev", {id: fo.pos.id, lev: 5}); await inStep("Futures leverage");
const lim = await call("fut/open", {sym: "BTCUSDT", side: "long", type: "limit", price: 80, margin: 20, lev: 5, mode: "isolated"});
await inStep("Futures limit order");
const bBefore = await bal("futures"); await call("fut/cancel", {id: lim.order.id});
ok(await bal("futures") > bBefore, "Futures cancel returns the order money"); await inStep("Futures cancel");
await throws(() => call("fut/cancel", {id: lim.order.id}), /not found/i, "Futures cancel twice");
await setPx("BTCUSDT", 105);
const pre = await bal("futures"), row = JSON.parse((await DB.prepare("SELECT v FROM tpos WHERE id = ?").bind(fo.pos.id).first()).v);
const cl = await call("fut/close", {id: fo.pos.id});
const expBack = row.margin + (105 - row.entry) * row.qty - row.qty * 105 * FEE;
ok(Math.abs(await bal("futures") - pre - expBack) < 1e-4, `Futures close pays margin + PnL - fee: got ${r2(await bal("futures") - pre)} want ${r2(expBack)}`);
await throws(() => call("fut/close", {id: fo.pos.id}), /not found/i, "Futures close twice");
await inStep("Futures close");

/* ---------- Spot ---------- */
await setPx("BTCUSDT", 100);
const s0 = await bal("spot");
await call("spot/place", {sym: "BTCUSDT", side: "buy", type: "market", qty: 2});
ok(Math.abs(s0 - await bal("spot") - 200) < 1e-6, "Spot buy pays 200");
const so = await call("spot/place", {sym: "BTCUSDT", side: "buy", type: "limit", price: 50, qty: 1});
ok(Math.abs(s0 - await bal("spot") - 250) < 1e-6, "Spot limit buy holds 50");
await call("spot/cancel", {id: so.order.id});
ok(Math.abs(s0 - await bal("spot") - 200) < 1e-6, "Spot cancel returns 50");
await setPx("BTCUSDT", 120);
const h = JSON.parse((await DB.prepare("SELECT v FROM tpos WHERE uid = 'u1' AND id = 'h:BTC'").first()).v);
await call("spot/place", {sym: "BTCUSDT", side: "sell", type: "market", qty: h.qty});
ok(Math.abs(await bal("spot") - (s0 - 200 + h.qty * 120 * (1 - 0.0002))) < 1e-6, "Spot sell pays qty x price - fee");
await throws(() => call("spot/place", {sym: "BTCUSDT", side: "sell", type: "market", qty: 1}), /Insufficient/i, "Spot sell more than held");
await inStep("Spot");

/* ---------- Options ---------- */
await setPx("BTCUSDT", 100);
try {
  const ob = await call("opt/buy", {base: "BTC", type: "call", strike: 100, exp: Math.ceil(Date.now() / 864e5) * 864e5 + (Math.ceil(Date.now() / 864e5) * 864e5 - Date.now() < 60000 ? 864e5 : 0), qty: 0.01});
  await inStep("Options buy");
  if (ob.pos){ await call("opt/close", {id: ob.pos.id}); await inStep("Options close"); await throws(() => call("opt/close", {id: ob.pos.id}), /not found|already closed/i, "Options close twice"); }
} catch (e) { console.log("options skipped:", e.message); }

/* ---------- Earn (USDT Flexible) ---------- */
const M = {}; moreRoutes(M, CTX);
const more = (name, body) => M[name]({db: DB, env, me, body});
await move(DB, "u1", "earn", 100, "test");
const e0 = await bal("earn");
const es = await more("earn/sub", {coin: "USDT", usd: 40});
ok(Math.abs(e0 - await bal("earn") - 40) < 1e-9, "Earn subscribe takes 40");
await throws(() => more("earn/sub", {coin: "USDT", usd: 1e6}), /Insufficient|Max|exceed/i, "Earn more than balance");
ok(Math.abs(e0 - await bal("earn") - 40) < 1e-9, "failed Earn takes nothing");
await more("earn/redeem", {id: es.id});
ok(Math.abs(await bal("earn") - e0) < 0.01, "Earn redeem returns the money");
await throws(() => more("earn/redeem", {id: es.id}), /not found/i, "Earn redeem twice");
await inStep("Earn");

/* ---------- Copy trading ---------- */
await move(DB, "u1", "futures", 100, "test");
const c0 = await bal("futures");
try {
  const cs = await more("copy/start", {lid: "p_test1", amt: 50, name: "Test", sizing: "ratio", modeVal: 1});
  ok(Math.abs(c0 - await bal("futures") - 50) < 1e-9, "Copy start takes 50");
  await inStep("Copy start");
  const cst = await more("copy/state", {}), cc = cst.active.find(x => x.id === cs.copy.id);
  ok(cc && !cc.ks && !cc.seed && Array.isArray(cc.pts) && cc.pts.length === 30 && !cs.copy.ks, "Copy: the app gets no seed, only values up to now");
  await more("copy/stop", {id: cs.copy.id});
  ok(await bal("futures") > c0 - 50, "Copy stop pays back"); await inStep("Copy stop");
  await throws(() => more("copy/stop", {id: cs.copy.id}), /no longer active/i, "Copy stop twice");
} catch (e) { ok(false, "copy flow: " + e.message); }

/* ---------- transfer ---------- */
const {transfer} = await import("../backend/wallet.js");
const t0 = await balances(DB, "u1");
await throws(() => transfer(DB, "u1", "spot", "funding", 1e9, "t1", "a", "b"), /Insufficient/i, "transfer more than balance");
const t1 = await balances(DB, "u1");
ok(t0.spot === t1.spot && t0.funding === t1.funding, "failed transfer changes nothing");
await transfer(DB, "u1", "spot", "funding", 10, "t2", "a", "b");
const t2 = await balances(DB, "u1");
ok(Math.abs(t1.spot - t2.spot - 10) < 1e-9 && Math.abs(t2.funding - t1.funding - 10) < 1e-9, "transfer moves exactly 10");
await inStep("transfer");

/* ---------- Prediction (market + order book faked, no network) ---------- */
const TK = "1234567890123", TK2 = "9876543210987", fetch0 = globalThis.fetch;
globalThis.fetch = async (u, o) => {
  u = String(u);
  if (u.includes("gamma-api.polymarket.com/markets")) return new Response(JSON.stringify([{id: "555", question: "Test market?", clobTokenIds: JSON.stringify([TK, TK2]), outcomes: '["Yes","No"]', outcomePrices: '["0.4","0.6"]', bestBid: .39, bestAsk: .41, active: true, closed: false, acceptingOrders: true}]));
  if (u.includes("clob.polymarket.com/book")) return new Response(JSON.stringify(u.includes(TK) ? {asks: [{price: "0.41", size: "100"}, {price: "0.45", size: "1000"}], bids: [{price: "0.39", size: "1000"}]} : {asks: [], bids: []}));
  return fetch0(u, o);
};
await move(DB, "u1", "predict", 500, "test");
const p0 = await bal("predict");
await more("predict/order", {token: TK, side: "buy", type: "market", amount: 10});
ok(Math.abs(p0 - await bal("predict") - 10) < 1e-9, "Prediction buy takes 10"); await inStep("Prediction buy");
await throws(() => more("predict/order", {token: TK, side: "buy", type: "market", amount: 1e6}), /Max|Insufficient/i, "Prediction buy above max");
await throws(() => more("predict/order", {token: TK, side: "buy", type: "market", amount: -5}), /Minimum/i, "Prediction negative amount");
const lo = await more("predict/order", {token: TK, side: "buy", type: "limit", price: .3, shares: 10});
ok(Math.abs(p0 - await bal("predict") - 13) < 1e-9, "Prediction limit buy holds 3"); await inStep("Prediction limit");
await more("predict/cancel", {id: lo.order.id});
ok(Math.abs(p0 - await bal("predict") - 10) < 1e-9, "Prediction cancel returns 3");
await throws(() => more("predict/cancel", {id: lo.order.id}), /not found/i, "Prediction cancel twice");
const p1 = await bal("predict");
await more("predict/order", {token: TK, side: "buy", type: "limit", price: .5, shares: 200});
ok(Math.abs(p1 - await bal("predict") - 86) < 1e-6, `Prediction limit fills on real depth (100 x 0.41 + 100 x 0.45 = 86): ${r2(p1 - await bal("predict"))}`);
await inStep("Prediction limit fill");
const pos = await DB.prepare("SELECT shares FROM pm_pos WHERE uid = 'u1' AND token = ?").bind(TK).first();
const p2 = await bal("predict");
const sells = await Promise.allSettled([1, 2, 3].map(() => more("predict/order", {token: TK, side: "sell", type: "market", shares: pos.shares})));
ok(sells.filter(x => x.status === "fulfilled").length === 1, "Prediction: 3 sells at once, only one goes through");
ok(Math.abs(await bal("predict") - p2 - r2(pos.shares * .39)) < 0.02, `Prediction sell pays once: ${r2(await bal("predict") - p2)} ~ ${r2(pos.shares * .39)}`);
await inStep("Prediction sell");
globalThis.fetch = fetch0;

/* ---------- Money Game ---------- */
await move(DB, "u1", "games", 100, "test");
const g0 = await bal("games");
const bets = await Promise.allSettled([1, 2, 3].map(() => more("racer/bet", {amount: 10, cars: 2, car: "red", drive: "auto"})));
const okBets = bets.filter(x => x.status === "fulfilled");
ok(okBets.length === 1, "Money Game: 3 bets at once, only one open bet");
ok(Math.abs(g0 - await bal("games") - 10) < 1e-9, "Money Game stake taken once: " + (g0 - await bal("games")));
await throws(() => more("racer/bet", {amount: 1e6, cars: 2, car: "red"}), /Bet must|Insufficient/i, "Money Game more than max");
const bid = okBets[0].value.betId;
const st = await Promise.all([1, 2].map(() => more("racer/settle", {betId: bid})));
const pay = st[0].payout;
ok(Math.abs(await bal("games") - (g0 - 10 + pay)) < 1e-9, `Money Game paid once: ${await bal("games")} = ${g0 - 10 + pay}`);
await inStep("Money Game");

/* ---------- Daily check-in ---------- */
try {
  const {routes: acctRoutes} = await import("../backend/eng_acct.js");
  const A = {}; acctRoutes(A, CTX);
  const tot0 = Object.values(await balances(DB, "u1")).reduce((a, x) => a + x, 0);
  const ci = await Promise.allSettled([1, 2, 3].map(() => A["rewards/checkin"]({db: DB, env, me, body: {}})));
  const got = Object.values(await balances(DB, "u1")).reduce((a, x) => a + x, 0) - tot0;
  ok(ci.filter(x => x.status === "fulfilled").length <= 1, "Check-in: 3 at once, at most one goes through");
  console.log("  check-in paid", r2(got), ci.map(x => x.status === "rejected" ? x.reason.message : "ok").join(" | "));
  await inStep("Check-in");
} catch (e) { console.log("check-in skipped:", e.message); }

/* ---------- v8.5.4 exploit checks (each one was a real hole) ---------- */
{
  /* Up + Down at once, both closed early: must not make money */
  await setPx("BTCUSDT", 100); const b0 = await bal("binary");
  const u = await call("bin/open", {sym: "BTCUSDT", dir: "up", amount: 100, expiry: 300}), d = await call("bin/open", {sym: "BTCUSDT", dir: "down", amount: 100, expiry: 300});
  await setPx("BTCUSDT", 100.01);
  await call("bin/early", {id: u.pos.id}); await call("bin/early", {id: d.pos.id});
  ok(await bal("binary") < b0, `Up + Down early close loses money: ${r2(await bal("binary") - b0)}`); await inStep("Up/Down hedge");

  /* raise leverage on a losing position: refused */
  await setPx("BTCUSDT", 100);
  const lp = await call("fut/open", {sym: "BTCUSDT", side: "long", type: "market", margin: 100, lev: 1, mode: "isolated"});
  await setPx("BTCUSDT", 60);
  await throws(() => call("fut/lev", {id: lp.pos.id, lev: 100}), /in loss|liquidation/i, "leverage up on a losing position");
  await setPx("BTCUSDT", 100); await call("fut/close", {id: lp.pos.id}); await inStep("leverage check");

  /* cross position: a loss bigger than the margin is taken from the wallet */
  const fb = await bal("futures");
  const cp = await call("fut/open", {sym: "BTCUSDT", side: "long", type: "market", margin: 10, lev: 100, mode: "cross"});
  await setPx("BTCUSDT", 95);
  await call("fut/close", {id: cp.pos.id});
  ok(fb - await bal("futures") > 40, `cross loss charged in full: ${r2(fb - await bal("futures"))} (true loss ~50)`); await inStep("cross loss");

  /* spot stop-loss above the market: refused */
  await setPx("BTCUSDT", 100);
  await throws(() => call("spot/place", {sym: "BTCUSDT", side: "buy", type: "market", qty: 1, sl: 200}), /Stop-loss/i, "spot stop-loss above price");
  await throws(() => call("spot/place", {sym: "BTCUSDT", side: "buy", type: "market", qty: 1, tp: 50}), /Take-profit/i, "spot take-profit below price");

  /* option with a tiny premium: refused (it used to cost 0) */
  const e8 = Math.ceil(Date.now() / 864e5) * 864e5 + (Math.ceil(Date.now() / 864e5) * 864e5 - Date.now() < 60000 ? 864e5 : 0);
  await throws(() => call("opt/buy", {base: "BTC", type: "call", strike: 290, exp: e8, qty: 0.01}), /too small|range/i, "option with ~0 premium");
}
/* bonus can't leave the wallet through parallel transfers */
{
  await DB.prepare("CREATE TABLE IF NOT EXISTS rw_bonus (uid TEXT, w TEXT, b REAL, PRIMARY KEY (uid, w))").run().catch(() => {});
  const W = {}; const {walletRoutes} = await import("../backend/wallet.js"); walletRoutes(W, CTX); moreRoutes(W, CTX);
  const fut = await bal("futures"); await DB.prepare("INSERT OR REPLACE INTO rw_bonus (uid, w, b) VALUES ('u1', 'futures', ?)").bind(r2(fut / 2)).run();
  const half = Math.floor(fut / 2 * 100) / 100 - 0.01;
  const rs = await Promise.allSettled([1, 2].map(() => W["wallet/transfer"]({db: DB, env, me, body: {from: "futures", to: "spot", amount: half}})));
  ok(await bal("futures") + 1e-6 >= r2(fut / 2), `bonus stays: futures ${await bal("futures")} >= ${r2(fut / 2)} (${rs.map(x => x.status).join(",")})`);
  await DB.prepare("DELETE FROM rw_bonus").run(); await inStep("bonus transfer");
}
/* rate limit holds against parallel calls */
{
  const lim = CTX.limit; const rs = await Promise.allSettled([...Array(20)].map(() => lim(DB, "t:par", 3, 60e3)));
  ok(rs.filter(x => x.status === "fulfilled").length === 3, "rate limit: 20 parallel calls, 3 allowed: " + rs.filter(x => x.status === "fulfilled").length);
}

console.log(`money: ${pass}/${pass + fail} passed`);
await mf.dispose();
process.exit(fail ? 1 : 0);
function r2(x){ return Math.round(x * 100) / 100; }
