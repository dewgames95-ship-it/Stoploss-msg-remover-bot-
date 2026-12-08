/* v9.3 Money Game: separate player win chance for 2P and 3P (global + per user). Run: node tests/racer93.test.mjs */
import {Miniflare} from "miniflare";
import fs from "node:fs";
import {CTX, ROUTES_TEST} from "../backend/api.js";
import {move} from "../backend/wallet.js";
import {gcfgClear} from "../backend/eng_more.js";

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL", m); } };
const mf = new Miniflare({modules: true, script: "export default {fetch(){return new Response('')}}", d1Databases: ["DB"]});
const DB = await mf.getD1Database("DB");
for (const f of fs.readdirSync(new URL("../backend/", import.meta.url)).filter(f => /^schema.*\.sql$/.test(f))){
  const sql = fs.readFileSync(new URL("../backend/" + f, import.meta.url), "utf8").replace(/--[^\n]*/g, "");
  for (const st of sql.split(/;\s*\n/).map(s => s.trim()).filter(Boolean)) try { await DB.prepare(st).run(); } catch {}
}
/* an old database: rc_user without pct2 / pct3 (the route must add them) */
await DB.prepare("DROP TABLE IF EXISTS rc_user").run(); await DB.prepare("CREATE TABLE rc_user (uid TEXT PRIMARY KEY, seq INTEGER NOT NULL DEFAULT 0, pct REAL)").run();
const env = {DB, TEST_PRICES: "1"}, A = ROUTES_TEST(), ph = await CTX.hashPass("secret123");
for (const [id, role] of [["g1", "user"], ["g2", "user"], ["ga", "admin"]])
  await DB.prepare("INSERT OR IGNORE INTO users (id, email, name, pass, role, created, updated) VALUES (?, ?, ?, ?, ?, 0, 0)").bind(id, id + "@test.local", id, ph, role).run();
const U = id => ({id, role: "user", name: id, pass: ph, th: "t" + id, extra: "{}"}), adm = {id: "ga", role: "admin", name: "ga", pass: ph, th: "tga", extra: "{}"};
const req = {headers: new Headers(), cf: {country: "IN"}};
const go = (p, body, who) => A[p]({db: DB, env, me: who, body, req, ip: "1.2.3.4"});
const setRacer = async r => { await DB.prepare("INSERT OR REPLACE INTO gcfg (k, v, t) VALUES ('nt_admin', ?, 0)").bind(JSON.stringify({racer: r})).run().catch(async () => DB.prepare("INSERT OR REPLACE INTO gcfg (k, v) VALUES ('nt_admin', ?)").bind(JSON.stringify({racer: r})).run()); gcfgClear("nt_admin"); };
await DB.prepare("INSERT OR REPLACE INTO acct (uid, fp) VALUES ('ga', ?)").bind(await CTX.hashPass("739204")).run();
for (const u of ["g1", "g2"]) await move(DB, u, "games", 100000, "test");
/* N auto races; returns how many the player won */
async function wins(who, cars, n = 30){
  let w = 0; for (let i = 0; i < n; i++){ await DB.prepare("DELETE FROM attempts").run().catch(() => {});
    const b = await go("racer/bet", {amount: 1, cars, car: "red", drive: "auto"}, who); const s = await go("racer/settle", {betId: b.betId}, who); if (s.win) w++; }
  return w;
}
await setRacer({winPct2: 100, winPct3: 0});
ok(await wins(U("g1"), 2) === 30, "global 2P 100% -> every 2P race won");
ok(await wins(U("g1"), 3) === 0, "global 3P 0% -> no 3P race won");
await setRacer({playerWinPct: 100});
ok(await wins(U("g1"), 2, 10) === 10 && await wins(U("g1"), 3, 10) === 10, "old single playerWinPct still applies to 2P and 3P");
const st = await go("racer/state", {}, U("g1")); ok(st.config && !("winPct" in st.config) && !("playerWinPct" in st.config), "users never see the win %");
/* per user: 2P 0%, 3P empty = follows global */
await setRacer({winPct2: 100, winPct3: 100});
let r = await go("admin/racer", {uid: "g2", set: true, pct2: 0, pct3: null, fundpass: "739204"}, adm);
ok(r.pct2 === 0 && r.pct3 === null && r.global[2] === 100 && r.global[3] === 100, "admin/racer saves pct2 / pct3 " + JSON.stringify(r));
ok(await wins(U("g2"), 2) === 0, "per-user 2P 0% overrides global 100%");
ok(await wins(U("g2"), 3, 10) === 10, "per-user 3P empty follows global 3P");
ok(await wins(U("g1"), 2, 10) === 10, "other users keep the global value");
/* old client sending only pct sets both */
r = await go("admin/racer", {uid: "g2", set: true, pct: 0, fundpass: "739204"}, adm); ok(r.pct2 === 0 && r.pct3 === 0, "legacy pct sets 2P and 3P");
let bad = 0; try { await go("admin/racer", {uid: "g2", set: true, pct2: 150, fundpass: "739204"}, adm); } catch { bad = 1; } ok(bad, "pct2 above 100 refused");
let deny = 0; try { await go("admin/racer", {uid: "g2"}, U("g1")); } catch { deny = 1; } ok(deny, "normal user cannot read admin/racer");
console.log(`racer93: ${pass}/${pass + fail} passed`);
await mf.dispose(); process.exit(fail ? 1 : 0);
