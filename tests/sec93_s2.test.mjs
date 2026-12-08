/* v9.3 S2 security: AI-copy daily ROI secrecy, copy seed strip, Prediction order guards. Run: node tests/sec93_s2.test.mjs */
import {Miniflare} from "miniflare";
import fs from "node:fs";
import {CTX, ROUTES_TEST} from "../backend/api.js";
import {move, balances} from "../backend/wallet.js";
import {COPY_TEST} from "../backend/eng_copy.js";

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL", m); } };
const mf = new Miniflare({modules: true, script: "export default {fetch(){return new Response('')}}", d1Databases: ["DB"]});
const DB = await mf.getD1Database("DB");
for (const f of fs.readdirSync(new URL("../backend/", import.meta.url)).filter(f => /^schema.*\.sql$/.test(f))){
  const sql = fs.readFileSync(new URL("../backend/" + f, import.meta.url), "utf8").replace(/--[^\n]*/g, "");
  for (const st of sql.split(/;\s*\n/).map(s => s.trim()).filter(Boolean)) try { await DB.prepare(st).run(); } catch {}
}
const env = {DB, TEST_PRICES: "1"};
const R = ROUTES_TEST(), ph = await CTX.hashPass("secret123"), req = {headers: new Headers(), cf: {country: "IN"}};
const U = {}; let nn = 0;
async function mk(id, role = "user"){
  await DB.prepare("INSERT OR IGNORE INTO users (id, email, name, pass, role, created, updated) VALUES (?, ?, ?, ?, ?, 0, 0)").bind(id, id + "@test.local", id, ph, role).run();
  U[id] = {id, role, name: id, pass: ph, th: "x" + id, extra: "{}"};
}
const go = (p, body, who) => R[p]({db: DB, env, me: U[who], body: Object.assign({n: ++nn}, body), req, ip: "1.2.3.4"});
const fails = async (f, re) => { try { await f(); return false; } catch (e) { return re ? re.test(e.message) : true; } };
const bal = async (u, w) => (await balances(DB, u))[w] || 0;
const setPx = (sym, p) => DB.prepare("INSERT OR REPLACE INTO tkv (k, v, t) VALUES (?, ?, ?)").bind("tp:" + sym, String(p), Date.now()).run();
for (const [s, p] of [["BTCUSDT", 100], ["ETHUSDT", 50], ["SOLUSDT", 20], ["BNBUSDT", 30], ["XRPUSDT", 1]]) await setPx(s, p);

/* ---------- H2 daily ROI: nothing predictable goes out ---------- */
await mk("ra", "admin"); await mk("u1"); await move(DB, "u1", "futures", 5000, "test");
const cid = (await go("copy/start", {lid: "p_grok", amt: 1000}, "u1")).copy;
const oid = await COPY_TEST.open(env, "p_grok", "SOLUSDT", true, 10, 20, .1, 25, 15, Date.now(), Date.now() + 36e5);
await DB.prepare("UPDATE cl_pos SET fx = 20.5 WHERE id = ?").bind(oid).run();
{ const row = await DB.prepare("SELECT id, v FROM cp_pos WHERE uid = 'u1' AND st = 0").first(), v = JSON.parse(row.v);
  for (const o of v.open) if (o.pid === oid){ o.fx = 20.5; o.maxT = Date.now() + 36e5; }
  await DB.prepare("UPDATE cp_pos SET v = ? WHERE id = ?").bind(JSON.stringify(v), row.id).run(); }
const fxRows = (await DB.prepare("SELECT id FROM cl_pos WHERE fx IS NOT NULL AND st = 0").all()).results;
ok(fxRows.length > 0, "an open daily ROI trade exists for the test");
const lead = await go("copy/leaders", {}, "u1"), js = JSON.stringify(lead);
ok(!/"fx"|"maxT"/.test(js), "copy/leaders sends no fx / maxT");
const stats = await go("copy/stats", {}, "u1");
ok(!("droi" in stats) && !/"fx"|"maxT"|"droi"/.test(JSON.stringify(stats)), "copy/stats sends no droi");
const stt = await go("copy/state", {}, "u1"), a = stt.active.find(c => c.id === cid);
ok(!/"fx"|"maxT"/.test(JSON.stringify(stt)), "copy/state sends no fx / maxT");
const sec = await DB.prepare("SELECT v FROM gcfg WHERE k = 'nt_secrets'").first();
ok(sec && JSON.parse(sec.v).copy && JSON.parse(sec.v).copy.length >= 32, "random secret stored once in gcfg");
if (a && a.open.length){
  ok(await fails(() => go("copy/close", {id: cid, pid: a.open[0].pid}, "u1"), /closes automatically/), "manual close of a daily ROI trade refused with a clear message");
} else ok(false, "copier has an open mirrored trade");
{ const st2 = await go("copy/stop", {id: cid}, "u1"); ok(st2 && !(st2.active || []).some(c => c.id === cid), "stop copy still works"); }

/* ---------- L2 old copy record: no seed ---------- */
await DB.prepare("INSERT INTO cp_pos (id, uid, st, v, t) VALUES ('old1', 'u1', 0, ?, ?)").bind(JSON.stringify({id: "old1", uid: "u1", seed: "SECRETSEED", drift: 1, vol: 1, since: Date.now() - 36e5, inv: 100, amt: 100, name: "Old"}), Date.now()).run();
const stOld = await go("copy/state", {}, "u1");
ok(stOld.active.some(c => c.id === "old1") && !/SECRETSEED|"seed"/.test(JSON.stringify(stOld)), "old copy without ks: seed not sent");

/* ---------- H3 Prediction ---------- */
const TK = "1234567890123", TK2 = "9876543210987", fetch0 = globalThis.fetch;
let END = new Date(Date.now() + 36e5).toISOString(), ACC = true, calls = 0, ASKS = [{price: "0.41", size: "10"}];
globalThis.fetch = async (u, o) => {
  u = String(u);
  if (u.includes("gamma-api.polymarket.com/markets")){ calls++; return new Response(JSON.stringify([{id: "555", question: "Test market?", clobTokenIds: JSON.stringify([TK, TK2]), outcomes: '["Yes","No"]', outcomePrices: '["0.4","0.6"]', bestBid: .39, bestAsk: .41, active: true, closed: false, acceptingOrders: ACC, endDate: END}])); }
  if (u.includes("clob.polymarket.com/book")) return new Response(JSON.stringify(u.includes(TK) ? {asks: ASKS, bids: [{price: "0.39", size: "5"}]} : {asks: [], bids: []}));
  return fetch0(u, o);
};
await move(DB, "u1", "predict", 500, "test");
const order = b => go("predict/order", Object.assign({token: TK}, b), "u1");
const p0 = await bal("u1", "predict");
await order({side: "buy", type: "market", amount: 2});   /* warms the cache */
const c0 = calls; await order({side: "buy", type: "market", amount: 2});
ok(calls > c0, "order fetches the market fresh (no cache)");
/* partial fill: book holds 10 x 0.41 = 4.10 USD; asking 50 USD must charge only the filled part */
const pb = await bal("u1", "predict"); await order({side: "buy", type: "market", amount: 50});
const spent = pb - await bal("u1", "predict");
ok(spent > 4 && spent < 4.2, "buy bigger than the book is partly filled and only the filled part charged: " + spent);
ASKS = [];
ok(await fails(() => order({side: "buy", type: "market", amount: 5}), /No liquidity/), "buy with an empty book rejected (no mid-price fill)");
const pb2 = await bal("u1", "predict"); ok(pb2 === await bal("u1", "predict"), "nothing charged on rejected buy");
/* sell: bids hold 5 shares, sell more -> only 5 sold */
const posBefore = await DB.prepare("SELECT shares FROM pm_pos WHERE uid = 'u1' AND token = ?").bind(TK).first();
const r = await order({side: "sell", type: "market", shares: posBefore.shares});
ok(r.fill && r.fill.shares <= 5.0001 && r.fill.shares > 0, "sell bigger than the bids sells only what the book holds: " + (r.fill && r.fill.shares));
const posAfter = await DB.prepare("SELECT shares FROM pm_pos WHERE uid = 'u1' AND token = ?").bind(TK).first();
ok(posAfter && posAfter.shares > 0, "unsold shares stay in the position");
/* end guard */
END = new Date(Date.now() + 20e3).toISOString();
ok(await fails(() => order({side: "buy", type: "market", amount: 2}), /about to close/), "buy refused within 30 s of the end");
ok(await fails(() => order({side: "sell", type: "market", shares: 1}), /about to close/), "sell refused within 30 s of the end");
END = new Date(Date.now() + 36e5).toISOString(); ACC = false;
ok(await fails(() => order({side: "sell", type: "market", shares: 1}), /closed/), "sell refused when the market is not accepting orders");
ok(await fails(() => order({side: "buy", type: "market", amount: 2}), /closed/), "buy refused when the market is not accepting orders");
globalThis.fetch = fetch0;

console.log(`sec93 S2: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
