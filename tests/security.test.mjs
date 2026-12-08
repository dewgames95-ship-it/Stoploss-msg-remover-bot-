/* v9.1 security sweep on a real local D1 (Miniflare). Run: node tests/security.test.mjs
   Every "admin/..." route, called by an ordinary signed-in user, must refuse with 403 (or "Not allowed"), whatever the body.
   A user can't read or change another user's API Trade account. */
import {Miniflare} from "miniflare";
import fs from "node:fs";
import {CTX, ROUTES_TEST} from "../backend/api.js";

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL", m); } };
const mf = new Miniflare({modules: true, script: "export default {fetch(){return new Response('')}}", d1Databases: ["DB"]});
const DB = await mf.getD1Database("DB");
for (const f of fs.readdirSync(new URL("../backend/", import.meta.url)).filter(f => /^schema.*\.sql$/.test(f))){
  const sql = fs.readFileSync(new URL("../backend/" + f, import.meta.url), "utf8").replace(/--[^\n]*/g, "");
  for (const st of sql.split(/;\s*\n/).map(s => s.trim()).filter(Boolean)) try { await DB.prepare(st).run(); } catch {}
}
const env = {DB, AT_MOCK: "1", API_VAULT_KEY: "test-vault-key-0123456789-abcdefghij"};
const R = ROUTES_TEST(), ph = await CTX.hashPass("secret123"), req = {headers: new Headers(), cf: {country: "IN"}, url: "https://x.test/api/x"};
const U = {};
async function mk(id, role = "user"){
  await DB.prepare("INSERT OR IGNORE INTO users (id, email, name, pass, role, created, updated) VALUES (?, ?, ?, ?, ?, 0, 0)").bind(id, id + "@test.local", id.toUpperCase(), ph, role).run();
  U[id] = {id, role, name: id.toUpperCase(), pass: ph, extra: "{}", email: id + "@test.local", th: "th-" + id};
}
await mk("u1"); await mk("u2"); await mk("ad", "admin");
let nn = 0;
const go = (p, body, who) => R[p]({db: DB, env, me: U[who], body: Object.assign({n: ++nn}, body), req, ip: "1.2.3.4", wait: () => {}});
const denied = e => e && (e.s === 403 || e.s === 401 || /not allowed|admin only|only the owner|only admins/i.test(e.message || ""));
const BODIES = [{}, {set: {on: 1}}, {id: "x", uid: "u2", set: {}}, {uid: "u2", amount: 5, fundpass: "123456"}];
const adminRoutes = Object.keys(R).filter(p => p.startsWith("admin/"));
ok(adminRoutes.length > 50, "found admin routes: " + adminRoutes.length);
for (const p of adminRoutes) for (const b of BODIES){
  let err = null, res;
  try { res = await go(p, b, "u1"); } catch (e) { err = e; }
  ok(err && denied(err), `${p} ${JSON.stringify(b)} as user -> ${err ? (err.s || "") + " " + err.message : "ALLOWED " + JSON.stringify(res).slice(0, 80)}`);
}
/* API Trade: u2 can't touch u1's account */
/* v9.3 owner admin writes need the Fund Password (then a 15-minute window for this session) */
await go("auth/fundpass", {pass: "secret123", fp: "482915"}, "ad");
await go("admin/apitrade/cfg", {set: {on: 1, comm: 20, min: 5, ip: "203.0.113.9"}, fundpass: "482915"}, "ad");
const a1 = (await go("apitrade/connect", {ex: "binance", key: "A".repeat(64), secret: "B".repeat(64)}, "u1")).id;
for (const [p, b] of [["apitrade/remove", {acct: a1}], ["apitrade/recheck", {acct: a1}], ["apitrade/positions", {acct: a1}], ["apitrade/toggle", {acct: a1, on: false}]]){
  if (!R[p]) continue;
  let err = null; try { await go(p, b, "u2"); } catch (e) { err = e; }
  ok(!!err, `${p} on another user's account is refused (${err ? err.message : "ALLOWED"})`);
}
const st2 = await go("apitrade/state", {}, "u2");
ok(!(st2.accounts || []).some(a => a.id === a1), "state never lists another user's account");
console.log(`\nSummary: ${pass} passed, ${fail} failed (of ${pass + fail})`);
process.exit(fail ? 1 : 0);
