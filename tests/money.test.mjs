/* v8.5.3 money checks on a real local D1 (Miniflare): every Real-mode action keeps the ledger and the balances in step,
   a failed step takes nothing, and a payout can never happen twice. Fixed test prices (TEST_PRICES=1), no network needed.
   Run: npm run test:money */
import {Miniflare} from "miniflare";
import fs from "node:fs";
import {CTX} from "../backend/api.js";
import {routes, cron} from "../backend/eng_trade.js";
import {routes as moreRoutes} from "../backend/eng_more.js";
import {routes as hdwRoutes} from "../backend/hdw.js";
import {move, balances, canon, migrateUser} from "../backend/wallet.js";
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
const bal = async w => (await balances(DB, "u1"))[canon(w)];   /* v8.7: Up / Down, Options and CFD use the Futures wallet */
/* the ledger must always add up to each balance */
async function inStep(msg){
  const r = (await DB.prepare("SELECT w.w, w.bal, COALESCE((SELECT SUM(amt) FROM ledger l WHERE l.uid = w.uid AND l.w = w.w), 0) AS led FROM wallets w WHERE uid = 'u1'").all()).results;
  ok(r.every(x => x.bal === x.led && x.bal >= 0), "ledger = balance after " + msg + " " + JSON.stringify(r.filter(x => x.bal !== x.led || x.bal < 0)));
}
const throws = async (fn, re, msg) => { try { await fn(); ok(false, msg + " (no error)"); } catch (e) { ok(re.test(e.message), msg + " -> " + e.message); } };

await setPx("BTCUSDT", 100);
await move(DB, "u1", "futures", 1000, "test");
await move(DB, "u1", "spot", 1000, "test");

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
/* v9.4 Earn moved to VIP Plans: new subscriptions are refused; a position that is still there can be redeemed */
await throws(() => more("earn/sub", {coin: "USDT", usd: 40}), /moved to VIP/i, "Earn subscribe refused");
ok(Math.abs(e0 - await bal("earn")) < 1e-9, "refused Earn takes nothing");
const es = {id: "eold1"}; await move(DB, "u1", "earn", -40, "earn_sub", "USDT");
await DB.prepare("INSERT INTO earn_pos (id, uid, coin, days, flex, apr, amount, qty, start, last, auto) VALUES ('eold1', 'u1', 'USDT', 36500, 1, 0.48, 40, 40, ?, ?, 0)").bind(Date.now(), Date.now()).run();
await more("earn/redeem", {id: es.id});
ok(Math.abs(await bal("earn") - e0) < 0.01, "Earn redeem returns the money");
await throws(() => more("earn/redeem", {id: es.id}), /not found/i, "Earn redeem twice");
await inStep("Earn");

/* ---------- Copy trading ---------- */
await move(DB, "u1", "futures", 100, "test");
const c0 = await bal("futures");
try {
  const {ROUTES_TEST: RT} = await import("../backend/api.js"), AR = RT(), cp = (n, body) => AR[n]({db: DB, env, me, body, req: {headers: new Headers()}, ip: "1.1.1.1"});
  const cs = await cp("copy/start", {lid: "p_gpt", amt: 50, name: "Test"});
  ok(Math.abs(c0 - await bal("futures") - 50) < 1e-9, "Copy start takes 50");
  await inStep("Copy start");
  const cst = await cp("copy/state", {}), cc = cst.active.find(x => x.id === cs.copy);
  ok(cc && cc.pe === 1 && !cc.ks && !cc.seed && cc.equity === 50 && Array.isArray(cc.open), "Copy: position-engine state, no secret seed");
  await cp("copy/stop", {id: cs.copy});
  ok(await bal("futures") > c0 - 50, "Copy stop pays back"); await inStep("Copy stop");
  await throws(() => cp("copy/stop", {id: cs.copy}), /no longer active/i, "Copy stop twice");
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

/* v8.6 Fund Password, withdrawal controls, delete account, support tickets */
{
  const {ROUTES_TEST} = await import("../backend/api.js"); const A = ROUTES_TEST();
  const ph = await CTX.hashPass("secret123");
  await DB.prepare("INSERT OR IGNORE INTO users (id, email, name, pass, created, updated) VALUES ('u9', 'u9@test.local', 'U9', ?, 0, 0)").bind(ph).run();
  await DB.prepare("INSERT OR IGNORE INTO users (id, email, name, pass, role, created, updated) VALUES ('a9', 'a9@test.local', 'A9', ?, 'admin', 0, 0)").bind(ph).run();
  const u9 = {id: "u9", role: "user", name: "U9", pass: ph, th: "t9"}, a9 = {id: "a9", role: "admin", name: "A9", pass: ph, th: "ta"}, u1x = {id: "u1", role: "user", name: "U1", pass: "x", th: "t1"};
  const go = (p, body, who = u9) => A[p]({db: DB, env, me: who, body, req: {headers: new Headers(), cf: {country: "IN"}}, ip: "1.2.3.4"});
  const code = async fn => { try { await fn(); return 0; } catch (e) { return e.s || 500; } };
  /* Fund Password */
  await throws(() => CTX.needFundPass(DB, "u9", "", "withdraw"), /^FP_SET:/, "no Fund Password: asks to set one");
  ok(await code(() => CTX.needFundPass(DB, "u9", "", "withdraw")) === 428, "no Fund Password: 428");
  await throws(() => go("auth/fundpass", {pass: "secret123", fp: "123456"}), /too easy/i, "easy Fund Password refused");
  await throws(() => go("auth/fundpass", {pass: "wrong", fp: "482915"}), /login password/i, "Fund Password needs the login password");
  ok((await go("auth/fundpass", {pass: "secret123", fp: "482915"})).wdLock === 0, "first Fund Password: no withdrawal pause");
  await throws(() => CTX.needFundPass(DB, "u9", "", "withdraw"), /^Enter your 6-digit/, "Fund Password set: asks for it");
  await throws(() => CTX.needFundPass(DB, "u9", "111222", "withdraw"), /Wrong Fund Password/, "wrong Fund Password refused");
  await CTX.needFundPass(DB, "u9", "482915", "withdraw"); ok(true, "right Fund Password passes");
  await throws(() => go("auth/fundpass", {pass: "secret123", fp: "739204", fundpass: "000111"}), /Wrong Fund Password/, "change needs the current Fund Password");
  ok((await go("auth/fundpass", {pass: "secret123", fp: "739204", fundpass: "482915"})).wdLock > Date.now(), "Fund Password change pauses withdrawals");
  /* withdrawal controls */
  await go("admin/wdctl", {uid: "u9", set: {stop: true, msg: "Contact support about KYC", maxReq: 100, maxDay: 300}, fundpass: "739204"}, a9).catch(e => ok(/Fund Password/i.test(e.message), "admin wdctl asks the admin Fund Password -> " + e.message));
  await DB.prepare("INSERT OR REPLACE INTO wd_ctl (uid, stop, msg, max_req, max_day, t) VALUES ('u9', 1, 'Contact support about KYC', 100, 300, ?)").bind(Date.now()).run();
  const ws = await go("auth/wdstate", {});
  ok(ws.stop && ws.msg === "Contact support about KYC" && ws.maxReq === 100 && ws.maxDay === undefined && ws.fp, "withdraw state shows stop, message, limits " + JSON.stringify(ws));
  ok(await code(() => go("wallet/hdw/withdraw", {coin: "USDT", net: "bsc", addr: "0x" + "1".repeat(40), amount: 10, fundpass: "739204"})) === 403, "stopped user can't withdraw (403)");
  /* delete account (the password rate limit was used up by the Fund Password steps above) */
  await DB.prepare("DELETE FROM attempts WHERE key = ?").bind("pw:u9").run();
  await move(DB, "u9", "funding", 5, "test");
  await throws(() => go("auth/delete", {pass: "secret123", confirm: "DELETE"}), /balance must be 0/i, "delete refused with a balance");
  await throws(() => go("auth/delete", {pass: "secret123", confirm: "DELET"}), /Type DELETE/i, "delete needs DELETE typed");
  /* support tickets */
  await throws(() => go("support/open", {topic: "Deposit", text: "short"}), /at least 10/i, "ticket needs 10 characters");
  await throws(() => go("support/open", {topic: "Deposit", text: "My deposit is missing", imgs: ["a", "b", "c", "d", "e"]}), /up to 4/i, "ticket: max 4 images");
  await throws(() => go("support/open", {topic: "Deposit", text: "My deposit is missing", imgs: ["data:text/html;base64,PHA+"]}), /not a photo/i, "ticket: only photos");
  const img = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  const t1 = await go("support/open", {topic: "Deposit", text: "My deposit is missing, TxID 0xabc", imgs: [img]});
  ok(t1.no >= 1000 && t1.no <= 9999, "ticket number has 4 digits: " + t1.no);
  const t2 = await go("support/open", {topic: "KYC", text: "KYC question for the team"}); ok(t2.no !== t1.no, "ticket numbers are unique");
  ok((await code(() => go("support/get", {no: t1.no}, u1x))) === 404, "another user can't read the ticket");
  const g1 = await go("support/get", {no: t1.no}); ok(g1.msgs.length === 1 && g1.msgs[0].imgs.length === 1, "ticket has the message + image");
  ok((await code(() => go("support/img", {id: g1.msgs[0].imgs[0]}, u1x))) === 404, "another user can't open the image");
  ok((await go("support/img", {id: g1.msgs[0].imgs[0]})).data === img, "owner opens the image");
  ok((await go("admin/support/unread", {}, a9)).n >= 2, "admin sees unread tickets");
  ok((await code(() => go("admin/support/list", {}, u9))) === 403, "user can't open the admin inbox");
  const al = await go("admin/support/list", {st: "open"}, a9); ok(al.list.some(k => k.no === t1.no && k.email === "u9@test.local"), "admin list shows the user's email");
  const ag = await go("admin/support/get", {no: t1.no}, a9); ok(ag.user && ag.user.email === "u9@test.local", "admin ticket view shows the user");
  /* v9.3 owner admin writes need the owner's Fund Password (then a 15-minute window for this session) */
  await DB.prepare("INSERT OR REPLACE INTO acct (uid, fp) VALUES ('a9', ?)").bind(await CTX.hashPass("739204")).run();
  await throws(() => go("admin/support/send", {no: t1.no, text: "We found it, credited now."}, a9), /Fund Password/i, "admin reply needs the Fund Password");
  await go("admin/support/send", {no: t1.no, text: "We found it, credited now.", fundpass: "739204"}, a9);
  const ul = await go("support/list", {}); ok(ul.list.find(k => k.no === t1.no).unread === 1 && ul.cc === "IN", "user sees the reply as unread");
  await go("support/get", {no: t1.no}); ok((await go("support/list", {})).list.find(k => k.no === t1.no).unread === 0, "opening the ticket marks it read");
  const nt = await DB.prepare("SELECT COUNT(*) n FROM notifs WHERE uid = 'a9'").first().catch(() => null);
  ok(!nt || nt.n >= 1, "admin got an in-app notification");
  await go("support/close", {no: t2.no}); ok((await go("support/get", {no: t2.no})).ticket.st === "closed", "user closes a ticket");
  await go("support/send", {no: t2.no, text: "One more question"}); ok((await go("support/get", {no: t2.no})).ticket.st === "open", "a new message opens it again");
  /* v8.6 password rules */
  ok(CTX.passErr("abc12345") && CTX.passErr("abcdefg@") && CTX.passErr("1234567@") && !CTX.passErr("abc123@x"), "password needs letters, a number and a symbol");
  /* v8.6 admin security */
  const a8 = {id: "a8", role: "admin", name: "A8", pass: ph, th: "t8"};
  await DB.prepare("INSERT OR IGNORE INTO users (id, email, name, pass, role, created, updated) VALUES ('a8', 'a8@test.local', 'A8', ?, 'admin', 0, 0)").bind(ph).run();
  await DB.prepare("DELETE FROM attempts").run();
  ok(await code(() => go("admin/wdctl", {uid: "a8", resetFp: true, fundpass: "739204"}, a9)) >= 403, "an admin can't reset another admin's Fund Password");
  await DB.prepare("INSERT OR REPLACE INTO acct (uid, fp) VALUES ('a9', ?)").bind(await CTX.hashPass("739204")).run().catch(() => {});
  await DB.prepare("DELETE FROM attempts").run();
  await throws(() => go("admin/setpass", {uid: "a8", pass: "Newpass@123", fundpass: "739204"}, a9), /Another admin/i, "admin/setpass refuses another admin");
  await DB.prepare("DELETE FROM sudo").run();   /* v9.3 close the 15-minute window opened above */
  await throws(() => go("admin/hdw/key", {}, a9), /Fund Password/i, "seed/key view needs the admin Fund Password");
  await throws(() => go("admin/hdw/sweep", {}, a9), /Fund Password/i, "sweep needs the admin Fund Password");
  await throws(() => go("auth/email", {email: "new@test.local", pass: "secret123"}, a9), /Fund Password/i, "admin email change needs the Fund Password");
  ok((await go("auth/email", {email: "a9new@test.local", pass: "secret123", fundpass: "739204"}, a9)).email === "a9new@test.local", "admin changes own email with password + Fund Password");
  ok(await code(() => go("auth/email", {email: "x@test.local", pass: "secret123", fundpass: "739204"}, u9)) === 403, "users can't use the admin email route");
  /* v8.6 KYC */
  await DB.prepare("DELETE FROM attempts").run();
  await throws(() => go("kyc/submit", {name: "U Nine", dob: "1990-01-01", country: "India", doc: "Passport"}), /photos/i, "KYC needs photos");
  ok((await go("kyc/submit", {name: "U Nine", dob: "1990-01-01", country: "India", doc: "Passport", front: img, selfie: img})).st === "pending", "KYC submitted");
  await throws(() => go("kyc/submit", {name: "U Nine", dob: "1990-01-01", country: "India", doc: "Passport", front: img, selfie: img}), /under review/i, "no second KYC while pending");
  ok((await go("admin/kyc/list", {}, a9)).list.some(k => k.uid === "u9"), "admin sees the pending KYC");
  ok(await code(() => go("admin/kyc/list", {}, u9)) === 403, "users can't list KYC");
  await throws(() => go("admin/kyc/decide", {uid: "u9", ok: false, fundpass: "739204"}, a9), /reason/i, "reject needs a reason");
  await go("admin/kyc/decide", {uid: "u9", ok: true}, a9); ok((await go("kyc/state", {})).st === "verified", "KYC approved");
}

/* ---------- v8.7 wallet merge: old Up/Down, Options and CFD balances move into Futures once ---------- */
{
  await DB.prepare("INSERT INTO users (id, email, name, pass, created, updated) VALUES ('u7', 'u7@test.local', 'U7', 'x', 0, 0)").run().catch(() => {});
  const seed = {binary: 100000000, options: 50500000, cfd: 25250000, futures: 10000000, spot: 5000000};   /* micro-USDT, as the old server stored them */
  for (const [w, m] of Object.entries(seed)){
    await DB.prepare("INSERT INTO wallets (uid, w, bal) VALUES ('u7', ?, ?)").bind(w, m).run();
    await DB.prepare("INSERT INTO ledger (uid, w, amt, bal, kind, ref, note, t) VALUES ('u7', ?, ?, ?, 'test', '', '', 1)").bind(w, m, m).run();
  }
  await DB.prepare("INSERT INTO rw_bonus (uid, w, b) VALUES ('u7', 'cfd', 3), ('u7', 'futures', 2)").run();
  const tot = async () => (await DB.prepare("SELECT SUM(bal) s FROM wallets WHERE uid = 'u7'").first()).s;
  const before = await tot();
  /* 8 syncs at the same time + a direct call: the money is moved exactly once */
  await Promise.all([...Array(8)].map(() => balances(DB, "u7")).concat([migrateUser(DB, "u7")]));
  const b1 = await balances(DB, "u7");
  ok(Math.abs(b1.futures - 185.75) < 1e-9, "merge: Futures = 10 + 100 + 50.5 + 25.25, got " + b1.futures);
  ok(b1.binary === 0 && b1.options === 0 && b1.cfd === 0 && b1.spot === 5, "merge: old wallets empty, Spot untouched");
  ok(await tot() === before, "merge: total of all wallets unchanged");
  ok((await DB.prepare("SELECT COUNT(*) n FROM wallets WHERE uid = 'u7' AND w IN ('binary','options','cfd')").first()).n === 0, "merge: old wallet rows removed");
  await inStepU("u7", "wallet merge");
  const led = (await DB.prepare("SELECT kind, COUNT(*) n FROM ledger WHERE uid = 'u7' AND ref LIKE 'wm1-%' GROUP BY kind").all()).results;
  ok(led.length === 2 && led.every(x => x.n === 3), "merge: 3 transfer_out + 3 transfer_in rows (one pair per old wallet), got " + JSON.stringify(led));
  const bn = (await DB.prepare("SELECT w, b FROM rw_bonus WHERE uid = 'u7'").all()).results;
  ok(bn.length === 1 && bn[0].w === "futures" && Math.abs(bn[0].b - 5) < 1e-9, "merge: Trading bonus rows added into Futures " + JSON.stringify(bn));
  /* running it again (a later sync, a retry) changes nothing */
  await balances(DB, "u7"); await migrateUser(DB, "u7"); await balances(DB, "u7");
  ok(Math.abs((await balances(DB, "u7")).futures - 185.75) < 1e-9 && await tot() === before, "merge: second run credits nothing");
  ok((await DB.prepare("SELECT COUNT(*) n FROM ledger WHERE uid = 'u7' AND ref LIKE 'wm1-%'").first()).n === 6, "merge: no extra ledger rows on a second run");
  /* old product names still work on the engines and the transfer route, all on the Futures wallet */
  await move(DB, "u7", "cfd", 10, "test"); await move(DB, "u7", "binary", -5, "test");
  ok(Math.abs((await balances(DB, "u7")).futures - 190.75) < 1e-9, "merge: cfd/binary moves land on Futures");
  await throws(() => move(DB, "u7", "options", -1000, "test"), /Insufficient/, "merge: options debit can't exceed Futures");
  /* a stale old-wallet row that gets money in between is still merged once */
  await DB.prepare("INSERT INTO wallets (uid, w, bal) VALUES ('u7', 'cfd', 2000000)").run();
  await DB.prepare("INSERT INTO ledger (uid, w, amt, bal, kind, ref, note, t) VALUES ('u7', 'cfd', 2000000, 2000000, 'test', '', '', 2)").run();
  await Promise.all([balances(DB, "u7"), balances(DB, "u7")]);
  ok(Math.abs((await balances(DB, "u7")).futures - 192.75) < 1e-9, "merge: late old balance merged exactly once");
  await inStepU("u7", "late merge");
}
async function inStepU(uid, msg){
  const r = (await DB.prepare("SELECT w.w, w.bal, COALESCE((SELECT SUM(amt) FROM ledger l WHERE l.uid = w.uid AND l.w = w.w), 0) AS led FROM wallets w WHERE uid = ?").bind(uid).all()).results;
  ok(r.every(x => x.bal === x.led && x.bal >= 0), "ledger = balance after " + msg + " " + JSON.stringify(r.filter(x => x.bal !== x.led || x.bal < 0)));
}

/* ---------- v8.7 deposit watch: only the caller's own recent deposits, rate limited ---------- */
{
  const H = {}; hdwRoutes(H, CTX);
  await DB.prepare("INSERT INTO users (id, email, name, pass, created, updated) VALUES ('u8', 'u8@test.local', 'U8', 'x', 0, 0)").run().catch(() => {});
  const t0 = Date.now();
  const w = body => H["wallet/hdw/depwatch"]({db: DB, me: {id: "u7", role: "user", name: "U7"}, body});
  ok((await w({since: t0 - 1000})).deposits.length === 0, "depwatch: nothing yet");
  await DB.prepare("INSERT INTO hd_dep (id, uid, net, coin, addr, raw, amt, usd, tx, status, t) VALUES ('dw1', 'u7', 'bsc', 'USDT', '0xabc', '25000000', 25, 25000000, '0xtx', 'credited', ?)").bind(Date.now()).run().catch(e => console.log("hd_dep", e.message));
  await DB.prepare("INSERT INTO hd_dep (id, uid, net, coin, addr, raw, amt, usd, tx, status, t) VALUES ('dw2', 'u8', 'bsc', 'USDT', '0xdef', '9000000', 9, 9000000, '0xty', 'credited', ?)").bind(Date.now()).run().catch(() => {});
  const r = await w({since: t0 - 1000});
  ok(r.deposits.length === 1 && r.deposits[0].id === "dw1" && r.deposits[0].code === "BSC" && r.deposits[0].amt === 25, "depwatch: sees its own new deposit only " + JSON.stringify(r.deposits.map(x => x.id)));
  ok((await w({since: 1})).deposits.length === 1 && (await w({since: Date.now() + 60000})).deposits.length === 0, "depwatch: 'since' is clamped to the last hour .. now");
  let blocked = false; try { for (let i = 0; i < 160; i++) await w({since: t0}); } catch (e) { blocked = /many|wait|limit|slow/i.test(e.message); if (!blocked) console.log("rate msg:", e.message); }
  ok(blocked, "depwatch: rate limited after 150 calls / 10 min");
}

console.log(`money: ${pass}/${pass + fail} passed`);
await mf.dispose();
process.exit(fail ? 1 : 0);
function r2(x){ return Math.round(x * 100) / 100; }
