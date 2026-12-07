/* v8.9 API Trade engine on a real local D1 (Miniflare). Run: node --test or node tests/apitrade.test.mjs
   Covers: feature toggle, connect (user = read+futures, max 2), owner connect, owner-only withdraw gate + allowlist,
   settings validation, commission settlement from the APP wallet (due/paid/low-balance), key encryption round-trip. Mock executor (env.AT_MOCK). */
import {Miniflare} from "miniflare";
import fs from "node:fs";
import {CTX, ROUTES_TEST} from "../backend/api.js";
import {move, balances} from "../backend/wallet.js";
import {cron} from "../backend/eng_apitrade.js";

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL", m); } };
const near = (a, b, e = 1e-4) => Math.abs(a - b) < e;
const mf = new Miniflare({modules: true, script: "export default {fetch(){return new Response('')}}", d1Databases: ["DB"]});
const DB = await mf.getD1Database("DB");
for (const f of fs.readdirSync(new URL("../backend/", import.meta.url)).filter(f => /^schema.*\.sql$/.test(f))){
  const sql = fs.readFileSync(new URL("../backend/" + f, import.meta.url), "utf8").replace(/--[^\n]*/g, "");
  for (const st of sql.split(/;\s*\n/).map(s => s.trim()).filter(Boolean)) try { await DB.prepare(st).run(); } catch {}
}
const env = {DB, AT_MOCK: "1", API_VAULT_KEY: "test-vault-key-0123456789-abcdefghij"};
const R = ROUTES_TEST(), ph = await CTX.hashPass("secret123"), req = {headers: new Headers(), cf: {country: "IN"}};
const U = {};
async function mk(id, role = "user", fund = 0){
  await DB.prepare("INSERT OR IGNORE INTO users (id, email, name, pass, role, created, updated) VALUES (?, ?, ?, ?, ?, 0, 0)").bind(id, id + "@test.local", id.toUpperCase(), ph, role).run();
  U[id] = {id, role, name: id.toUpperCase(), pass: ph, extra: "{}"}; if (fund) await move(DB, id, "funding", fund, "test");
}
let nn = 0;
const go = (p, body, who) => R[p]({db: DB, env, me: U[who], body: Object.assign({n: ++nn}, body), req, ip: "1.2.3.4"});
const fails = async (f, re) => { try { await f(); return false; } catch (e) { return re ? re.test(e.message) : true; } };
const bal = async (u, w = "funding") => (await balances(DB, u))[w] || 0;
const KEY = "A".repeat(64), SEC = "B".repeat(64);

await mk("u1", "user", 0); await mk("u2", "user", 100); await mk("ad", "admin", 0);

/* toggle off by default */
ok((await go("apitrade/state", {}, "u1")).on === 0, "feature off by default");
ok(await fails(() => go("apitrade/connect", {ex: "binance", key: KEY, secret: SEC}, "u1"), /turned off/), "connect blocked when off");

/* admin turns it on */
await go("admin/apitrade/cfg", {set: {on: 1, comm: 20, min: 5, ip: "203.0.113.9"}}, "ad");
ok((await go("apitrade/state", {}, "u1")).on === 1, "feature on");
ok((await go("apitrade/state", {}, "u1")).ip === "203.0.113.9", "assigned ip shown");

/* user connect (read+futures) */
const c1 = await go("apitrade/connect", {ex: "binance", key: KEY, secret: SEC}, "u1");
ok(c1.ok === true, "user connect ok");
ok((await go("apitrade/state", {}, "u1")).accounts.length === 1, "one account");

/* format errors */
ok(await fails(() => go("apitrade/connect", {ex: "binance", key: "short", secret: SEC}, "u1"), /API Key format/), "bad key format");
ok(await fails(() => go("apitrade/connect", {ex: "binance", key: KEY, secret: KEY}, "u1"), /same as the API Key/), "secret == key rejected");

/* max 2 accounts */
await go("apitrade/connect", {ex: "bingx", key: "C".repeat(64), secret: "D".repeat(64)}, "u1");
ok(await fails(() => go("apitrade/connect", {ex: "binance", key: "E".repeat(64), secret: "F".repeat(64)}, "u1"), /maximum/), "max 2 accounts");

/* encryption round-trip: stored key is sealed, not plaintext */
const row = await DB.prepare("SELECT key_enc FROM at_acct WHERE uid = 'u1' LIMIT 1").first();
ok(!row.key_enc.includes(KEY) && row.key_enc.length > 40, "key stored encrypted");

/* settings validation */
const st = await go("apitrade/settings", {patch: {lev: 999, sl: "weird", sizeMode: "pct", size: 2}}, "u1");
ok(st.settings.lev === 125 && st.settings.sl === "signal" && st.settings.margin === "cross", "settings clamped");

/* owner account via admin, then owner-only withdraw gate */
const oc = await go("admin/apitrade/connect", {ex: "binance", key: "G".repeat(64), secret: "H".repeat(64), label: "Main", owner: 1}, "ad");
ok(oc.ok === true, "owner connect ok");
const accts = await go("admin/apitrade/accounts", {}, "ad");
ok(accts.owner.length === 1 && accts.users.length === 2, "admin sees owner + users");
const ownerId = accts.owner[0].id, userAcctId = accts.users[0].id;

/* withdraw blocked on a user account, and blocked without allowlist */
ok(await fails(() => go("admin/apitrade/withdraw", {acct: userAcctId, address: "0xabc", amount: 10}, "ad"), /your own accounts/), "withdraw blocked on user account");
ok(await fails(() => go("admin/apitrade/withdraw", {acct: ownerId, address: "0xabc", amount: 10}, "ad"), /allowlist/), "withdraw needs allowlist");
/* add to allowlist, then owner withdraw works */
await DB.prepare("INSERT OR REPLACE INTO gcfg (k, v, t) VALUES ('nt_at_wl', ?, ?)").bind(JSON.stringify([{addr: "0xMyOwnAddr"}]), Date.now()).run();
const wd = await go("admin/apitrade/withdraw", {acct: ownerId, address: "0xMyOwnAddr", coin: "USDT", network: "BEP20", amount: 10}, "ad");
ok(wd.ok === 1 && wd.txid, "owner withdraw to allowlisted addr ok");
/* a regular user cannot call admin routes */
ok(await fails(() => go("admin/apitrade/withdraw", {acct: ownerId, address: "0xMyOwnAddr", amount: 10}, "u1"), /Not allowed/), "user blocked from admin withdraw");

/* commission settlement from the APP wallet */
const DAY = 864e5, t = Date.now();
/* activate u2's account one cycle ago, with a closed trade of +100 net in cycle 0 */
const u2acct = (await go("apitrade/connect", {ex: "binance", key: "I".repeat(64), secret: "J".repeat(64)}, "u2")).id;
await DB.prepare("UPDATE at_acct SET act_at = ?, cyc_at = ? WHERE id = ?").bind(t - DAY - 1000, t - DAY - 1000, u2acct).run();
await DB.prepare("INSERT INTO at_trade (id, uid, acct, sym, side, st, cycle, pnl, v, t0, t) VALUES (?,?,?,?,?,1,0,?,?,?,?)").bind("tr1", "u2", u2acct, "BTCUSDT", "long", Math.round(100e6), "{}", t - DAY, t - DAY + 500).run();
const before = await bal("u2");
await cron(env, CTX, 1);
const after = await bal("u2");
ok(near(before - after, 20), `20% of +100 = $20 deducted from app wallet (got ${before - after})`);
const comm = await DB.prepare("SELECT status, taken FROM at_comm WHERE acct = ?").bind(u2acct).first();
ok(comm && comm.status === "paid" && near(comm.taken / 1e6, 20), "commission row paid $20");

/* loss cycle does not charge; low balance leaves it due */
await mk("u3", "user", 2);   /* only $2 funding */
const u3acct = (await go("apitrade/connect", {ex: "binance", key: "K".repeat(64), secret: "L".repeat(64)}, "u3")).id;
await DB.prepare("UPDATE at_acct SET act_at = ?, cyc_at = ? WHERE id = ?").bind(t - DAY - 1000, t - DAY - 1000, u3acct).run();
await DB.prepare("INSERT INTO at_trade (id, uid, acct, sym, side, st, cycle, pnl, v, t0, t) VALUES (?,?,?,?,?,1,0,?,?,?,?)").bind("tr2", "u3", u3acct, "ETHUSDT", "long", Math.round(50e6), "{}", t - DAY, t - DAY + 500).run();
await cron(env, CTX, 1);
ok(near(await bal("u3"), 2), "low funding not charged (stays $2)");
const c3 = await DB.prepare("SELECT status FROM at_comm WHERE acct = ?").bind(u3acct).first();
ok(c3 && c3.status === "due", "commission stays due when wallet low");

console.log(`\nSummary: ${pass} passed, ${fail} failed (of ${pass + fail})`);
process.exit(fail ? 1 : 0);
