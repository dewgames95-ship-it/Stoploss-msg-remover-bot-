/* v9.5 IP block on a real local D1 (Miniflare). Run: npm run build && node tests/ipblock.test.mjs
   Routes admin/ipblock/list | add | del (owner only, Fund Password for writes, audit log), validation and normalising,
   own IP refused, private / loopback refused, 5000 row cap, team member + user refused,
   block a user (account + sessions + sign-up / recent login IPs, email refused at login and sign-up, unblock removes only its rows),
   worker.js fetch(): a blocked IP gets 403 on html pages and /api on every host, another IP is served, unblock restores, cache refresh. */
import {Miniflare} from "miniflare";
import fs from "node:fs";
import {CTX, ROUTES_TEST} from "../backend/api.js";
import worker from "../backend/worker.js";
import {IPB_TEST, parseIp, isPrivate} from "../backend/eng_ipblock.js";
import {gate as staffGate} from "../backend/eng_staff.js";

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL", m); } };
const mf = new Miniflare({modules: true, script: "export default {fetch(){return new Response('')}}", d1Databases: ["DB"]});
const DB = await mf.getD1Database("DB");
for (const f of fs.readdirSync(new URL("../backend/", import.meta.url)).filter(f => /^schema.*\.sql$/.test(f))){
  const sql = fs.readFileSync(new URL("../backend/" + f, import.meta.url), "utf8").replace(/--[^\n]*/g, "");
  for (const st of sql.split(/;\s*\n/).map(s => s.trim()).filter(Boolean)) try { await DB.prepare(st).run(); } catch {}
}
/* D1 wrapper that counts queries (cache test: one small query a minute) */
let QN = 0, QL = [];
const CDB = new Proxy(DB, {get(t, k){ if (k === "prepare") return sql => { QN++; QL.push(sql); return t.prepare(sql); }; const v = t[k]; return typeof v === "function" ? v.bind(t) : v; }});
const ASSETS = {fetch: async r => { const p = new URL(r.url).pathname; return new Response(p.endsWith(".js") ? "js" : "<!doctype html><title>NovaTrade</title>" + p, {status: 200, headers: {"content-type": p.endsWith(".js") ? "text/javascript" : "text/html; charset=utf-8"}}); }};
const env = {DB};
const R = ROUTES_TEST(), ph = await CTX.hashPass("secret123");
const U = {};
async function mk(id, role = "user"){
  await DB.prepare("INSERT OR IGNORE INTO users (id, email, name, pass, role, created, updated) VALUES (?, ?, ?, ?, ?, 0, 0)").bind(id, id + "@test.local", id.toUpperCase(), ph, role).run();
  U[id] = {id, role, name: id.toUpperCase(), pass: ph, extra: "{}", email: id + "@test.local", th: "th-" + id};
}
await mk("u1"); await mk("own", "admin"); await mk("m1");
const MYIP = "198.51.100.10";
let nn = 0;
const go = (p, body, who, ip = MYIP) => R[p]({db: DB, env, me: typeof who === "string" ? U[who] : who, body: Object.assign({n: ++nn}, body), req: {headers: new Headers({"cf-connecting-ip": ip}), cf: {}, url: "https://x.test/api/x"}, ip, wait: () => {}});
const err = async f => { try { await f(); return null; } catch (e) { return e; } };
const ctx = {waitUntil(){}};
const fetchAs = (url, ip, e = {}, init = {}) => { const h = new Headers(init.headers || {}); if (ip) h.set("cf-connecting-ip", ip); return worker.fetch(new Request(url, Object.assign({}, init, {headers: h})), Object.assign({DB: CDB, ASSETS}, e), ctx); };

/* ================= parsing ================= */
{
  const P = s => (parseIp(s) || {}).ip || null;
  ok(P(" 203.0.113.7 ") === "203.0.113.7" && P("203.000.113.007") === "203.0.113.7", "IPv4 trimmed and normalised");
  ok(P("2001:DB8:0:0:0:0:0:7") === "2001:db8::7" && P("[2001:db8::7]") === "2001:db8::7" && P("2001:0db8::0007") === "2001:db8::7", "IPv6 lowercase short form");
  ok(P("1:0:0:2:0:0:0:3") === "1:0:0:2::3", "IPv6: the longest zero run is shortened");
  ok(P("::ffff:203.0.113.9") === "203.0.113.9", "IPv4-mapped IPv6 -> IPv4");
  ok(["256.1.1.1", "1.2.3", "1.2.3.4/32", "2001:db8::/32", "1::2::3", "1:2:3:4:5:6:7:8:9", "fe80::1%eth0", "abc", "", "gg::1"].every(s => P(s) === null), "invalid / ranges refused");
  ok(["10.1.2.3", "127.0.0.1", "192.168.1.1", "172.16.0.1", "169.254.1.1", "100.64.0.1", "0.0.0.0", "224.0.0.1", "255.255.255.255", "::1", "::", "fe80::1", "fd12::1", "ff02::1"].every(s => isPrivate(parseIp(s))), "private / loopback / reserved detected");
  ok(!isPrivate(parseIp("203.0.113.7")) && !isPrivate(parseIp("8.8.8.8")) && !isPrivate(parseIp("2606:4700::1111")), "public addresses are not private");
}

/* ================= wrangler: the Worker runs first for every request (html + assets + api) ================= */
{
  const w = fs.readFileSync(new URL("../wrangler.toml", import.meta.url), "utf8");
  ok(/\[assets\][\s\S]*?run_worker_first\s*=\s*true/.test(w), "wrangler.toml [assets] run_worker_first = true (static files and HTML pass the IP check)");
}

/* ================= who may call ================= */
{
  await go("auth/fundpass", {pass: "secret123", fp: "739204"}, "own");
  for (const p of ["admin/ipblock/list", "admin/ipblock/add", "admin/ipblock/del"]){
    const e1 = await err(() => go(p, {ip: "203.0.113.50"}, "u1"));
    ok(e1 && e1.s === 403, p + ": normal user refused -> " + (e1 && e1.message));
    const mem = Object.assign({}, U.m1, {role: "admin", staff: ["users_view", "users_edit", "users_pii", "logs", "content", "support", "kyc", "finance_view", "withdraw_approve", "trading"]});
    const e2 = await err(() => go(p, {ip: "203.0.113.50"}, mem));
    ok(e2 && e2.s === 403, p + ": team member refused in the route -> " + (e2 && e2.message));
    ok(!!staffGate(p, {ip: "203.0.113.50"}, mem).deny, p + ": team member refused by the staff gate too (all permissions)");
  }
  const T = CTX.FP_TEST;
  ok(!T.fpWrite("admin/ipblock/list", {}) && T.fpWrite("admin/ipblock/add", {ip: "x"}) && T.fpWrite("admin/ipblock/del", {ip: "x"}), "list is a read, add / del need the Fund Password");
  const l = await go("admin/ipblock/list", {}, "own");
  ok(Array.isArray(l.rows) && l.count === 0 && l.max === 5000 && l.myIp === MYIP, "owner list works without the Fund Password, shows the caller's IP");
  let e = await err(() => go("admin/ipblock/add", {ip: "203.0.113.7", note: "bot"}, "own"));
  ok(e && e.s === 428 && /Fund Password/.test(e.message), "add asks the owner's Fund Password (428) -> " + (e && e.message));
  ok(!(await DB.prepare("SELECT 1 FROM ip_block").first()), "nothing saved without the Fund Password");
}

/* ================= add / list / del + validation ================= */
{
  const a = await go("admin/ipblock/add", {ip: " 203.0.113.7 ", note: "Spam\nbot sign-ups", fundpass: "739204"}, "own");
  ok(a.ok && a.ip === "203.0.113.7" && !a.already, "add works with the Fund Password");
  const r = await DB.prepare('SELECT ip, note, "by" AS by, t FROM ip_block WHERE ip = ?').bind("203.0.113.7").first();
  ok(r && r.note === "Spam bot sign-ups" && r.by === "own@test.local" && r.t > 0, "row has note (control chars cleaned), by, time");
  ok(!!(await DB.prepare("SELECT 1 FROM audit WHERE path = 'admin/ipblock/add' AND info LIKE '%203.0.113.7%'").first()), "add is in the admin audit log");
  ok((await go("admin/ipblock/add", {ip: "203.0.113.7", note: "again"}, "own")).already, "adding the same IP again: already blocked (inside the 15-minute window, no new Fund Password)");
  ok((await go("admin/ipblock/add", {ip: "2001:DB8:0:0::7", note: "v6"}, "own")).ip === "2001:db8::7", "IPv6 stored normalised");
  const bad = [["", /Enter an IP/], ["203.0.113.0/24", /ranges/], ["999.1.1.1", /not a valid/], ["hello", /not a valid/], ["10.0.0.5", /Private/], ["127.0.0.1", /Private/], ["::1", /Private/], ["fe80::1", /Private/], ["192.168.0.10", /Private/]];
  for (const [ip, re] of bad){ const e = await err(() => go("admin/ipblock/add", {ip}, "own")); ok(e && e.s === 400 && re.test(e.message), `refused ${JSON.stringify(ip)} -> ${e && e.message}`); }
  let e = await err(() => go("admin/ipblock/add", {ip: MYIP}, "own"));
  ok(e && e.message === "You can't block your own IP", "own current IP refused -> " + (e && e.message));
  e = await err(() => go("admin/ipblock/add", {ip: "2001:db8::abcd"}, "own", "2001:DB8:0::ABCD"));
  ok(e && e.message === "You can't block your own IP", "own IPv6 refused in another spelling");
  const l = await go("admin/ipblock/list", {}, "own");
  ok(l.count === 2 && l.rows[0].ip === "2001:db8::7" && l.rows[1].ip === "203.0.113.7" && l.rows[1].note === "again", "list newest first, with notes");
  ok((await go("admin/ipblock/list", {q: "SPAM"}, "own")).count === 2 && (await go("admin/ipblock/list", {q: "again"}, "own")).rows.length === 1 && (await go("admin/ipblock/list", {q: "2001:db8"}, "own")).rows[0].ip === "2001:db8::7", "search by note / IP");
  ok((await go("admin/ipblock/list", {q: "%"}, "own")).rows.length === 0, "search: % is a plain character");
  const c = await go("admin/ipblock/list", {check: ["203.0.113.7", "203.0.113.8", "2001:DB8::7", "x"]}, "own");
  ok(c.blocked.length === 2 && c.blocked.includes("203.0.113.7") && c.blocked.includes("2001:db8::7") && !c.rows, "check answers only which shown IPs are blocked");
  const d = await go("admin/ipblock/del", {ip: "2001:db8:0::7"}, "own");
  ok(d.ok && d.removed === 1 && (await go("admin/ipblock/list", {}, "own")).count === 1, "del removes (any spelling)");
  ok(!!(await DB.prepare("SELECT 1 FROM audit WHERE path = 'admin/ipblock/del'").first()), "del is in the admin audit log");
  e = await err(() => go("admin/ipblock/del", {ip: "nope"}, "own"));
  ok(e && e.s === 400, "del with a bad IP refused");
  /* 5000 row cap */
  await DB.prepare(`INSERT INTO ip_block (ip, note, "by", t) WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c WHERE x < 4999) SELECT '198.18.' || (x / 256) || '.' || (x % 256), 'bulk', 'test', 1 FROM c`).run();
  ok((await DB.prepare("SELECT COUNT(*) n FROM ip_block").first()).n === 5000, "5000 rows");
  e = await err(() => go("admin/ipblock/add", {ip: "203.0.113.99"}, "own"));
  ok(e && /full/.test(e.message), "the 5001st IP is refused -> " + (e && e.message));
  const big = await go("admin/ipblock/list", {}, "own");
  ok(big.count === 5000 && big.shown === 300, "list shows the newest 300 of 5000");
  await DB.prepare("DELETE FROM ip_block WHERE note = 'bulk'").run();
}

/* ================= worker.js fetch(): enforcement ================= */
{
  const BAD = "203.0.113.7", GOOD = "203.0.113.8";
  IPB_TEST.clearCache();
  /* one host (no DOMAIN): html, files and api */
  let r = await fetchAs("https://novatrade.test/", BAD), t = await r.text();
  ok(r.status === 403 && /Access blocked/.test(t) && /text\/html/.test(r.headers.get("content-type")) && !/NovaTrade/.test(t), "blocked IP: / -> 403 Access blocked page");
  ok(r.headers.get("content-security-policy") && r.headers.get("strict-transport-security") && r.headers.get("x-frame-options") === "DENY" && r.headers.get("cache-control") === "no-store", "403 page keeps the security headers, never cached");
  r = await fetchAs("https://novatrade.test/index.html", BAD); ok(r.status === 403, "blocked IP: /index.html -> 403");
  r = await fetchAs("https://novatrade.test/app.min.js", BAD); ok(r.status === 403, "blocked IP: static file -> 403");
  r = await fetchAs("https://novatrade.test/api/auth/me", BAD, {}, {method: "POST", body: "{}", headers: {"content-type": "application/json"}});
  let j = await r.json();
  ok(r.status === 403 && j.error === "Access blocked" && /json/.test(r.headers.get("content-type")), "blocked IP: /api -> 403 JSON {error: Access blocked}");
  r = await fetchAs("https://novatrade.test/", GOOD); ok(r.status === 200 && /NovaTrade/.test(await r.text()), "another IP: / -> 200 app");
  r = await fetchAs("https://novatrade.test/api/auth/me", GOOD, {}, {method: "POST", body: "{}", headers: {"content-type": "application/json"}});
  j = await r.json(); ok(r.status === 401 && j.error !== "Access blocked", "another IP: /api works normally (401 not signed in) -> " + r.status);
  r = await fetchAs("https://novatrade.test/", null); ok(r.status === 200, "no CF-Connecting-IP header: never blocked");
  r = await fetchAs("https://novatrade.test/", "::ffff:203.0.113.7"); ok(r.status === 403, "IPv4-mapped IPv6 spelling is blocked too");
  /* every host of the real domain setup */
  const D = {DOMAIN: "example.test", APP_HOST: "app", API_HOST: "api", ADMIN_HOST: "admin"};
  for (const u of ["https://example.test/", "https://example.test/index.html", "https://www.example.test/", "https://app.example.test/", "https://admin.example.test/", "https://admin.example.test/index.html", "http://app.example.test/", "https://example.test/api/site", "https://novatrade.x.workers.dev/"]){
    r = await fetchAs(u, BAD, D); ok(r.status === 403, "blocked IP: " + u + " -> " + r.status);
  }
  r = await fetchAs("https://api.example.test/api/auth/me", BAD, D, {method: "POST", body: "{}"}); j = await r.json();
  ok(r.status === 403 && j.error === "Access blocked", "blocked IP: api. host -> 403 JSON");
  r = await fetchAs("https://example.test/", GOOD, D); ok(r.status === 200 && /\/landing\//.test(await r.text()), "another IP: landing served");
  r = await fetchAs("https://admin.example.test/", GOOD, D); ok(r.status === 200 && r.headers.get("x-robots-tag"), "another IP: admin host served (noindex kept)");
  r = await fetchAs("https://api.example.test/api/auth/me", GOOD, D, {method: "POST", body: "{}"}); ok(r.status === 401, "another IP: api. host works -> " + r.status);
  /* IPv6 */
  await go("admin/ipblock/add", {ip: "2001:db8::66"}, "own");
  r = await fetchAs("https://novatrade.test/", "2001:DB8:0:0:0:0:0:66"); ok(r.status === 403, "IPv6 blocked in any spelling (add cleared this isolate's cache at once)");
  /* unblock restores at once in the isolate that handled it */
  await go("admin/ipblock/del", {ip: BAD}, "own");
  r = await fetchAs("https://novatrade.test/", BAD); ok(r.status === 200, "unblock: the IP is served again at once");
  await go("admin/ipblock/del", {ip: "2001:db8::66"}, "own");

  /* cache: another isolate changed the list -> picked up within 60 s; between refreshes no query at all; a refresh with no change = one 1-row query */
  await fetchAs("https://novatrade.test/", GOOD);   /* warm */
  QN = 0; for (let i = 0; i < 20; i++) await fetchAs("https://novatrade.test/", GOOD);
  ok(QN === 0, "cached: 20 requests, no D1 query -> " + QN);
  await DB.batch([DB.prepare('INSERT INTO ip_block (ip, note, "by", t) VALUES (?, ?, ?, ?)').bind("203.0.113.77", "other isolate", "x", Date.now()), DB.prepare("UPDATE ip_block_ver SET v = v + 1 WHERE k = 'v'")]);
  r = await fetchAs("https://novatrade.test/", "203.0.113.77"); ok(r.status === 200, "added by another isolate: not seen before the 60 s refresh");
  IPB_TEST.expire(); QN = 0;
  r = await fetchAs("https://novatrade.test/", "203.0.113.77"); ok(r.status === 403, "after the refresh it is blocked");
  ok(QN === 2, "changed version: version query + list query -> " + QN);
  IPB_TEST.expire(); QN = 0; QL = [];
  await fetchAs("https://novatrade.test/", GOOD);
  ok(QN === 1 && /ip_block_ver/.test(QL[0]), "unchanged version: one small query -> " + QN + " " + QL.join(" | "));
  await DB.batch([DB.prepare("DELETE FROM ip_block WHERE ip = '203.0.113.77'"), DB.prepare("UPDATE ip_block_ver SET v = v + 1 WHERE k = 'v'")]);
  r = await fetchAs("https://novatrade.test/", "203.0.113.77"); ok(r.status === 403, "removed by another isolate: still blocked until the refresh");
  IPB_TEST.expire();
  r = await fetchAs("https://novatrade.test/", "203.0.113.77"); ok(r.status === 200, "after the refresh it is served again");
  /* parallel requests during a refresh share one query */
  IPB_TEST.expire(); QN = 0;
  await Promise.all(Array.from({length: 10}, () => fetchAs("https://novatrade.test/", GOOD)));
  ok(QN === 1, "10 parallel requests at refresh time: one query -> " + QN);
  /* no table yet (old database): fail open */
  const mf2 = new Miniflare({modules: true, script: "export default {fetch(){return new Response('')}}", d1Databases: ["DB"]});
  const DB2 = await mf2.getD1Database("DB");
  IPB_TEST.clearCache();
  r = await worker.fetch(new Request("https://novatrade.test/", {headers: {"cf-connecting-ip": BAD}}), {DB: DB2, ASSETS}, ctx);
  ok(r.status === 200, "database without the table: requests are served (fail open)");
  await mf2.dispose();
  IPB_TEST.clearCache();
}

/* ================= block a USER (by email or uid) ================= */
{
  await mk("u2"); await DB.prepare("DELETE FROM attempts").run();
  const day = 864e5, t = Date.now();
  const lg = (ip, kind, ago) => DB.prepare("INSERT INTO acct_log (uid, kind, ip, cc, dev, t) VALUES ('u2', ?, ?, 'IN', 'x', ?)").bind(kind, ip, t - ago);
  await DB.batch([lg("203.0.113.20", "signup", 60 * day), lg("203.0.113.21", "login", day), lg("2001:DB8::21", "login", 2 * day), lg(MYIP, "login", 3 * day), lg("10.0.0.3", "login", 4 * day),
    lg("203.0.113.22", "login", 40 * day), lg("203.0.113.30", "login", 5 * day), lg("203.0.113.21", "login", 6 * day)]);
  await DB.prepare("INSERT INTO sessions (th, uid, created, exp) VALUES ('th-u2-x', 'u2', ?, ?)").bind(t, t + day).run();
  await go("admin/ipblock/add", {ip: "203.0.113.30", note: "by hand"}, "own");
  /* who may call */
  const mem = Object.assign({}, U.m1, {role: "admin", staff: ["users_view", "users_edit", "users_pii", "logs", "finance_view", "trading", "support", "kyc", "content", "withdraw_approve"]});
  for (const p of ["admin/ipblock/user", "admin/ipblock/users/list"]){
    let e = await err(() => go(p, {uid: "u2", block: true}, "u1")); ok(e && e.s === 403, p + ": user refused");
    e = await err(() => go(p, {uid: "u2", block: true}, mem)); ok(e && e.s === 403, p + ": team member refused");
    ok(!!staffGate(p, {}, mem).deny, p + ": staff gate denies");
  }
  ok(CTX.FP_TEST.fpWrite("admin/ipblock/user", {block: true}) && !CTX.FP_TEST.fpWrite("admin/ipblock/users/list", {uid: "u2"}), "block user needs the Fund Password, the preview is a read");
  let e = await err(() => go("admin/ipblock/user", {uid: "u2", block: true}, Object.assign({}, U.own, {th: "no-window"})));
  ok(e && e.s === 428, "block user asks the Fund Password (new session) -> " + (e && e.message));
  e = await err(() => go("admin/ipblock/user", {email: "own@test.local", block: true}, "own"));
  ok(e && /owner/.test(e.message), "the owner account can't be blocked -> " + (e && e.message));
  e = await err(() => go("admin/ipblock/user", {email: "nobody@test.local", block: true}, "own"));
  ok(e && e.s === 404, "unknown email -> 404");
  /* preview for the confirm sheet */
  const pv = await go("admin/ipblock/users/list", {uid: "u2"}, "own");
  ok(!pv.blocked && pv.preview.join() === "203.0.113.21,2001:db8::21,203.0.113.30,203.0.113.20", "preview: login IPs of 30 days + sign-up IP, newest first, distinct, normalised -> " + pv.preview.join());
  ok(pv.skipped.some(x => x.ip === MYIP && /own/.test(x.why)) && pv.skipped.some(x => x.ip === "10.0.0.3") && !pv.preview.includes("203.0.113.22"), "preview: own IP and private IP skipped, IP older than 30 days left out");
  /* block by email */
  ok((await go("auth/login", {email: "u2@test.local", pass: "secret123"}, null, "10.9.9.9")).user, "before: login works (from a private IP, so it is skipped below)");
  await DB.prepare("DELETE FROM attempts").run();
  const b = await go("admin/ipblock/user", {email: "U2@test.local", block: true, note: "spam"}, "own");
  ok(b.ok && b.blocked && b.added.length === 3 && b.already.join() === "203.0.113.30" && b.skipped.length === 3 && b.skipped.some(x => x.ip === MYIP), "block: 3 IPs added, the hand-added one kept, own + private skipped and reported -> " + JSON.stringify(b));
  ok((await DB.prepare("SELECT blocked FROM users WHERE id = 'u2'").first()).blocked === 1, "account blocked (users.blocked = Suspend flag)");
  ok(!(await DB.prepare("SELECT 1 FROM sessions WHERE uid = 'u2'").first()), "all sessions deleted");
  const rows = (await DB.prepare("SELECT ip, uid, note FROM ip_block WHERE uid = 'u2' ORDER BY ip").all()).results;
  ok(rows.length === 3 && rows.every(r => /^user u2\*\*\*@test\.local/.test(r.note)), "rows carry the uid and note 'user <masked email>' -> " + JSON.stringify(rows[0]));
  ok((await DB.prepare("SELECT uid FROM ip_block WHERE ip = '203.0.113.30'").first()).uid === "", "hand-added IP keeps no uid");
  ok(!!(await DB.prepare("SELECT 1 FROM audit WHERE path = 'admin/ipblock/user'").first()), "block user is in the audit log");
  e = await err(() => go("auth/login", {email: "u2@test.local", pass: "secret123"}, null, "203.0.113.99"));
  ok(e && e.s === 403 && e.message === "Access blocked", "login with the blocked email -> Access blocked");
  e = await err(() => go("auth/register", {name: "Bot", email: " U2@Test.local ", pass: "Strong@123"}, null, "203.0.113.98"));
  ok(e && e.s === 403 && e.message === "Access blocked", "sign-up with the blocked email -> Access blocked");
  const ul = await go("admin/ipblock/users/list", {}, "own");
  ok(ul.count === 1 && ul.users[0].email === "u2@test.local" && ul.users[0].ips === 3, "Blocked users list");
  ok((await go("admin/ipblock/users/list", {q: "u2@"}, "own")).users.length === 1 && (await go("admin/ipblock/users/list", {q: "zz"}, "own")).users.length === 0, "Blocked users search");
  /* every host refuses those IPs */
  const D = {DOMAIN: "example.test", APP_HOST: "app", API_HOST: "api", ADMIN_HOST: "admin"};
  for (const [u, ip] of [["https://example.test/", "203.0.113.21"], ["https://app.example.test/", "203.0.113.20"], ["https://admin.example.test/", "2001:db8:0::21"]]){
    const r = await fetchAs(u, ip, D); ok(r.status === 403 && /Access blocked/.test(await r.text()), "blocked user's IP " + ip + ": " + u + " -> 403");
  }
  let r = await fetchAs("https://api.example.test/api/auth/register", "203.0.113.21", D, {method: "POST", body: "{}"});
  ok(r.status === 403 && (await r.json()).error === "Access blocked", "blocked user's IP: sign-up API -> 403 JSON");
  r = await fetchAs("https://app.example.test/", "203.0.113.22", D); ok(r.status === 200, "old IP (40 days) not blocked");
  /* unblock */
  const ub = await go("admin/ipblock/user", {uid: "u2", block: false}, "own");
  ok(ub.ok && ub.removed === 3 && !ub.blocked, "unblock removes exactly the 3 rows added for the user");
  ok((await DB.prepare("SELECT blocked FROM users WHERE id = 'u2'").first()).blocked === 0 && !(await DB.prepare("SELECT 1 FROM ip_block_user").first()), "account unblocked");
  ok(!!(await DB.prepare("SELECT 1 FROM ip_block WHERE ip = '203.0.113.30'").first()), "hand-added IP stays blocked");
  r = await fetchAs("https://app.example.test/", "203.0.113.21", D); ok(r.status === 200, "unblocked user's IP served again");
  r = await fetchAs("https://app.example.test/", "203.0.113.30", D); ok(r.status === 403, "hand-added IP still refused");
  await DB.prepare("DELETE FROM attempts").run();
  ok((await go("auth/login", {email: "u2@test.local", pass: "secret123"}, null, "203.0.113.99")).user, "after unblock: login works");
  await go("admin/ipblock/del", {ip: "203.0.113.30"}, "own");
  IPB_TEST.clearCache();
}

console.log(`ipblock: ${pass} passed, ${fail} failed`);
await mf.dispose();
process.exit(fail ? 1 : 0);
