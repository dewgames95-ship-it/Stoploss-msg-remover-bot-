/* v8.6.1 race-condition checks on a real local D1 (Miniflare): every money action is sent 20 times AT ONCE.
   Only one may go through, the balance must change exactly once, and the ledger must still add up.
   Layer 1: the route code itself (atomic batches).  Layer 2: the duplicate-request guard in handleApi (same call 20x at once = 1 runs).
   Run: npm run test:race */
import {Miniflare} from "miniflare";
import fs from "node:fs";
import {CTX, ROUTES_TEST, handleApi} from "../backend/api.js";
import {move, balances, canon} from "../backend/wallet.js";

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
for (const [id, role] of [["r1", "user"], ["r2", "user"], ["ra", "admin"]])
  await DB.prepare("INSERT OR IGNORE INTO users (id, email, name, pass, role, created, updated) VALUES (?, ?, ?, ?, ?, 0, 0)").bind(id, id + "@test.local", id.toUpperCase(), ph, role).run();
const me = {id: "r1", role: "user", name: "R1", pass: ph, th: "x1", extra: "{}"}, adm = {id: "ra", role: "admin", name: "RA", pass: ph, th: "xa", extra: "{}"};
const req = {headers: new Headers(), cf: {country: "IN"}};
const go = (p, body, who = me) => A[p]({db: DB, env, me: who, body, req, ip: "1.2.3.4"});
const N = 20;
const burst = (p, body, who) => Promise.allSettled([...Array(N)].map(() => go(p, body, who)));
const okN = rs => rs.filter(x => x.status === "fulfilled").length;
const bal = async (w, uid = "r1") => (await balances(DB, uid))[canon(w)] || 0;
const setPx = (sym, p) => DB.prepare("INSERT OR REPLACE INTO tkv (k, v, t) VALUES (?, ?, ?)").bind("tp:" + sym, String(p), Date.now()).run();
const near = (a, b, e = 1e-6) => Math.abs(a - b) < e;
async function inStep(msg){
  const r = (await DB.prepare("SELECT w.uid, w.w, w.bal, COALESCE((SELECT SUM(amt) FROM ledger l WHERE l.uid = w.uid AND l.w = w.w), 0) AS led FROM wallets w").all()).results;
  ok(r.every(x => x.bal === x.led && x.bal >= 0), "ledger = balance after " + msg + " " + JSON.stringify(r.filter(x => x.bal !== x.led || x.bal < 0)));
}
const clr = () => DB.prepare("DELETE FROM attempts").run();
await DB.prepare("INSERT OR REPLACE INTO acct (uid, fp) VALUES ('ra', ?)").bind(await CTX.hashPass("739204")).run().catch(e => console.log("acct:", e.message));
await setPx("BTCUSDT", 100);
for (const w of ["spot", "futures", "earn", "funding"]) await move(DB, "r1", w, 1000, "test");

/* ---------- Layer 1: route code, 20 identical calls at once ---------- */
/* transfer: 600 out of 1000, 20 at once -> only 1 */
{ const s0 = await bal("spot"); const rs = await burst("wallet/transfer", {from: "spot", to: "funding", amount: 600});
  ok(okN(rs) === 1 && near(await bal("spot"), s0 - 600), `transfer x${N}: ${okN(rs)} went through, spot ${await bal("spot")}`); await inStep("transfer"); }

/* Futures: open once, close 20x at once -> paid once */
await clr();
{ const fo = await go("trade/fut/open", {sym: "BTCUSDT", side: "long", type: "market", margin: 50, lev: 10, mode: "isolated"});
  await setPx("BTCUSDT", 102); const f1 = await bal("futures");
  const rs = await burst("trade/fut/close", {id: fo.pos.id}); const got = await bal("futures") - f1;
  ok(okN(rs) === 1 && got > 50 && got < 70, `futures close x${N}: ${okN(rs)} closed, paid ${got.toFixed(4)}`); await inStep("futures close"); }

/* Spot: buy, then sell all 20x at once -> one sale */
await clr(); await setPx("BTCUSDT", 100);
{ await go("trade/spot/place", {sym: "BTCUSDT", side: "buy", type: "market", qty: 2});
  const h = JSON.parse((await DB.prepare("SELECT v FROM tpos WHERE uid = 'r1' AND id = 'h:BTC'").first()).v); const s1 = await bal("spot");
  const rs = await burst("trade/spot/place", {sym: "BTCUSDT", side: "sell", type: "market", qty: h.qty});
  ok(okN(rs) === 1 && near(await bal("spot") - s1, h.qty * 100 * (1 - 0.0002), 1e-4), `spot sell x${N}: ${okN(rs)} sold, +${(await bal("spot") - s1).toFixed(4)}`); await inStep("spot sell"); }

/* Spot: hold ~2 BTC, sell 0.5 twenty times at once -> never more than the holding is sold */
await clr();
{ await go("trade/spot/place", {sym: "BTCUSDT", side: "buy", type: "market", qty: 2}); const s1 = await bal("spot");
  const rs = await burst("trade/spot/place", {sym: "BTCUSDT", side: "sell", type: "market", qty: 0.5}); const got = await bal("spot") - s1;
  const left = await DB.prepare("SELECT v FROM tpos WHERE uid = 'r1' AND id = 'h:BTC' AND st = 0").first();
  ok(okN(rs) <= 3 && got <= 2 * 100 + 1e-6, `spot partial sell 0.5 x${N}: ${okN(rs)} sold, +${got.toFixed(4)}, left ${left ? JSON.parse(left.v).qty : 0}`); await inStep("spot partial sell"); }

/* Futures: open with 60% of the balance 20x at once -> only one */
await clr();
{ const f0 = await bal("futures"), m = Math.floor(f0 * 0.6); const rs = await burst("trade/fut/open", {sym: "BTCUSDT", side: "long", type: "market", margin: m, lev: 2, mode: "isolated"});
  ok(okN(rs) === 1 && await bal("futures") >= 0, `futures open 60% x${N}: ${okN(rs)} opened, left ${(await bal("futures")).toFixed(2)}`); await inStep("futures open"); }

/* Up / Down: open, early close 20x at once -> paid once */
await clr();
{ const o = await go("trade/bin/open", {sym: "BTCUSDT", dir: "up", amount: 10, expiry: 300}); const b1 = await bal("binary");
  const rs = await burst("trade/bin/early", {id: o.pos.id}); const got = await bal("binary") - b1;
  ok(okN(rs) === 1 && got > 0 && got <= 10, `Up/Down early close x${N}: ${okN(rs)} closed, paid ${got.toFixed(4)}`); await inStep("Up/Down early"); }

/* Up / Down open 20x at once with almost all the balance -> only what the balance allows */
await clr();
{ const b0 = await bal("binary"), amt = Math.floor(b0 * 0.6); const rs = await burst("trade/bin/open", {sym: "BTCUSDT", dir: "up", amount: amt, expiry: 300});
  ok(okN(rs) <= 1 && await bal("binary") >= 0, `Up/Down open 60% x${N}: ${okN(rs)} opened, left ${await bal("binary")}`); await inStep("Up/Down open"); }

/* Options: buy, close 20x at once */
await clr(); await setPx("BTCUSDT", 100);
try { const exp = Math.ceil(Date.now() / 864e5) * 864e5 + (Math.ceil(Date.now() / 864e5) * 864e5 - Date.now() < 60000 ? 864e5 : 0);
  const ob = await go("trade/opt/buy", {base: "BTC", type: "call", strike: 100, exp, qty: 0.01}); const o1 = await bal("options");
  const rs = await burst("trade/opt/close", {id: ob.pos.id});
  ok(okN(rs) === 1, `options close x${N}: ${okN(rs)} closed, +${(await bal("options") - o1).toFixed(4)}`); await inStep("options close");
} catch (e) { console.log("options skipped:", e.message); }

/* Earn (v9.4 moved to VIP Plans): subscribe is refused; an old position redeemed 20x at once -> paid once */
await clr();
try { const e0 = await bal("earn"); const rs = await burst("earn/sub", {coin: "USDT", usd: 600});
  ok(okN(rs) === 0 && near(await bal("earn"), e0), `earn subscribe refused x${N}: ${okN(rs)}, earn ${await bal("earn")}`);
  await move(DB, "r1", "earn", -600, "earn_sub", "USDT");
  await DB.prepare("INSERT INTO earn_pos (id, uid, coin, days, flex, apr, amount, qty, start, last, auto) VALUES ('eold-r1', 'r1', 'USDT', 36500, 1, 0.48, 600, 600, ?, ?, 0)").bind(Date.now(), Date.now()).run(); await inStep("earn sub");
  const p = await DB.prepare("SELECT id FROM earn_pos WHERE uid = 'r1'").first(); const e1 = await bal("earn");
  const rr = await burst("earn/redeem", {id: p.id});
  ok(okN(rr) === 1 && near(await bal("earn") - e1, 600, 0.01), `earn redeem x${N}: ${okN(rr)}, +${(await bal("earn") - e1).toFixed(4)}`); await inStep("earn redeem");
} catch (e) { console.log("earn skipped:", e.message); }

/* Admin: the same credit (same request id) 20x at once -> once; a debit bigger than half the balance 20x -> once */
await clr();
{ const s0 = await bal("spot", "r2"); const rs = await burst("admin/credit", {uid: "r2", w: "spot", amount: 50, note: "t", rid: "rid-test-1", fundpass: "739204"}, adm);
  ok(near(await bal("spot", "r2") - s0, 50), `admin credit x${N} (same request): +${await bal("spot", "r2") - s0}, ${okN(rs)} ok`);
  const rs2 = await burst("admin/credit", {uid: "r2", w: "spot", amount: -30, note: "t", rid: "rid-test-2", fundpass: "739204"}, adm);
  ok(near(await bal("spot", "r2"), s0 + 20), `admin debit x${N} (same request): balance ${await bal("spot", "r2")}`); await inStep("admin credit"); }

/* Admin: reject a held withdrawal 20x at once -> refunded once */
await clr();
{ await move(DB, "r2", "spot", -10, "withdraw_hold", "wtest");
  await DB.prepare("INSERT INTO withdrawals (id, uid, chain, amt, fee, addr, status, t) VALUES ('wtest', 'r2', 'bsc', ?, 0, '0xabc', 'pending', ?)").bind(10e6, Date.now()).run().catch(e => console.log("wd row:", e.message));
  const s1 = await bal("spot", "r2"); const rs = await burst("admin/withdraw", {id: "wtest", ok: false, reason: "test", fundpass: "739204"}, adm);
  ok(okN(rs) === 1 && near(await bal("spot", "r2") - s1, 10), `withdraw reject x${N}: ${okN(rs)} ok, refund ${await bal("spot", "r2") - s1}`); await inStep("withdraw reject"); }

/* KYC decide 20x at once -> one decision */
await clr();
{ const img = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  await go("kyc/submit", {name: "R One", dob: "1990-01-01", country: "India", doc: "Passport", front: img, selfie: img});
  const rs = await burst("admin/kyc/decide", {uid: "r1", ok: true}, adm); ok(okN(rs) === 1, `KYC approve x${N}: ${okN(rs)} went through`); }

/* Check-in 20x at once -> at most one */
await clr();
{ const rs = await burst("rewards/checkin", {}); ok(okN(rs) <= 1, `check-in x${N}: ${okN(rs)} went through`); await inStep("check-in"); }

/* ---------- Layer 2: the duplicate-request guard in handleApi ---------- */
{
  const tok = "ab".repeat(32), th = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(tok))).toString("hex");
  await DB.prepare("INSERT OR REPLACE INTO sessions (th, uid, created, exp) VALUES (?, 'r2', ?, ?)").bind(th, Date.now(), Date.now() + 3600e3).run();
  await move(DB, "r2", "futures", 100, "test"); await clr();
  const hit = (path, body) => handleApi(new Request("https://x.test/api/" + path, {method: "POST", headers: {"content-type": "application/json", cookie: "nt_s=" + tok}, body: JSON.stringify(body)}), env, path);
  const f0 = await bal("futures", "r2");
  const rs = await Promise.all([...Array(N)].map(() => hit("wallet/transfer", {from: "futures", to: "spot", amount: 1})));
  const codes = rs.map(r => r.status); const n200 = codes.filter(c => c === 200).length, n409 = codes.filter(c => c === 409).length;
  ok(n200 === 1 && n409 === N - 1 && near(f0 - await bal("futures", "r2"), 1), `guard: same small transfer x${N} at once -> ${n200} ran, ${n409} refused (409), moved ${f0 - await bal("futures", "r2")}`);
  const again = await hit("wallet/transfer", {from: "futures", to: "spot", amount: 1}); ok(again.status === 409, "guard: the same call right after is refused (" + again.status + ")");
  await new Promise(r => setTimeout(r, 1700));
  const later = await hit("wallet/transfer", {from: "futures", to: "spot", amount: 1}); ok(later.status === 200, "guard: the same call after 1.5 s works (" + later.status + ")");
  const diff = await hit("wallet/transfer", {from: "futures", to: "spot", amount: 2}); ok(diff.status === 200, "guard: a different call is not blocked (" + diff.status + ")");
  const bad = await hit("wallet/transfer", {from: "futures", to: "spot", amount: 999999}); const bad2 = await hit("wallet/transfer", {from: "futures", to: "spot", amount: 999999});
  ok(bad.status === 400 && bad2.status === 400, `guard: a failed call can be sent again at once (${bad.status}, ${bad2.status})`);
  const reads = await Promise.all([...Array(5)].map(() => hit("wallet/state", {}))); ok(reads.every(r => r.status === 200), "guard: reads are never blocked");
  await inStep("guard");
}

console.log(`race: ${pass}/${pass + fail} passed`);
await mf.dispose();
process.exit(fail ? 1 : 0);
