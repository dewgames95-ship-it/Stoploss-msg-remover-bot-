/* v9.3 security fixes (S3 part) on a real local D1 (Miniflare). Run: node tests/sec93.test.mjs
   M1 backup code (Fund Password to see it, one-time, new on password change, never plain), M2 owner admin writes need the Fund Password
   (deny by default, 15-minute window, media parts), M3 quotas (sync/push, trade/state, support images), L1 team members vs the owner's data,
   L3 one login message, L4 executor nonce + https PROXY_URL + INGEST_SECRET. */
import {Miniflare} from "miniflare";
import fs from "node:fs";
import nodeCrypto from "node:crypto";
import {CTX, ROUTES_TEST, handleApi} from "../backend/api.js";

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL", m); } };
const mf = new Miniflare({modules: true, script: "export default {fetch(){return new Response('')}}", d1Databases: ["DB"]});
const DB = await mf.getD1Database("DB");
for (const f of fs.readdirSync(new URL("../backend/", import.meta.url)).filter(f => /^schema.*\.sql$/.test(f))){
  const sql = fs.readFileSync(new URL("../backend/" + f, import.meta.url), "utf8").replace(/--[^\n]*/g, "");
  for (const st of sql.split(/;\s*\n/).map(s => s.trim()).filter(Boolean)) try { await DB.prepare(st).run(); } catch {}
}
const env = {DB, TEST_PRICES: "1", AT_MOCK: "1", API_VAULT_KEY: "test-vault-key-0123456789-abcdefghij"};
const R = ROUTES_TEST(), ph = await CTX.hashPass("secret123"), req = {headers: new Headers(), cf: {country: "IN"}, url: "https://x.test/api/x"};
const U = {};
async function mk(id, role = "user"){
  await DB.prepare("INSERT OR IGNORE INTO users (id, email, name, pass, role, created, updated) VALUES (?, ?, ?, ?, ?, 0, 0)").bind(id, id + "@test.local", id.toUpperCase(), ph, role).run();
  U[id] = {id, role, name: id.toUpperCase(), pass: ph, extra: "{}", email: id + "@test.local", th: "th-" + id};
}
await mk("u1"); await mk("u2"); await mk("own", "admin"); await mk("m1");
let nn = 0;
const go = (p, body, who, e = env) => R[p]({db: DB, env: e, me: typeof who === "string" ? U[who] : who, body: Object.assign({n: ++nn}, body), req, ip: "1.2.3.4", wait: () => {}});
const err = async f => { try { await f(); return null; } catch (e) { return e; } };
const clr = () => DB.prepare("DELETE FROM attempts").run();
const hex = u => [...new Uint8Array(u)].map(x => x.toString(16).padStart(2, "0")).join("");
const hmac = async (k, m) => hex(await crypto.subtle.sign("HMAC", await crypto.subtle.importKey("raw", new TextEncoder().encode(k), {name: "HMAC", hash: "SHA-256"}, false, ["sign"]), new TextEncoder().encode(m)));

/* ================= M1 backup code ================= */
{
  const envK = Object.assign({}, env, {SEED_KEY: "seed-key-for-tests-0123456789"});
  /* no SEED_KEY: only the hash is stored, the code is shown once */
  const c0 = (await go("auth/recovery", {pass: "secret123"}, "u1")).code;
  ok(/^[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/.test(c0), "backup code created");
  let a = await DB.prepare("SELECT rec, rec_enc FROM acct WHERE uid = 'u1'").first();
  ok(a.rec && !a.rec_enc && !JSON.stringify(a).includes(c0.replace(/-/g, "")) && !JSON.stringify(a).includes(c0), "without SEED_KEY no copy of the code is stored (hash only)");
  let e = await err(() => go("auth/recovery", {pass: "secret123", view: true}, "u1"));
  ok(e && /can't be shown again/.test(e.message), "without an encrypted copy the code can't be shown again -> " + (e && e.message));
  /* an older plain-text copy is never shown and is removed */
  await DB.prepare("UPDATE acct SET rec_enc = ? WHERE uid = 'u1'").bind("p1:" + c0).run();
  e = await err(() => go("auth/recovery", {pass: "secret123", view: true}, "u1"));
  ok(e && (await DB.prepare("SELECT rec_enc FROM acct WHERE uid = 'u1'").first()).rec_enc === "", "old plain-text copy is not shown and is removed");
  /* with SEED_KEY: stored encrypted, view works, needs the Fund Password once one is set */
  await clr();
  const c1 = (await go("auth/recovery", {pass: "secret123"}, "u1", envK)).code;
  a = await DB.prepare("SELECT rec_enc FROM acct WHERE uid = 'u1'").first();
  ok(a.rec_enc.startsWith("e1:") && !a.rec_enc.includes(c1), "with SEED_KEY the copy is stored encrypted");
  ok((await go("auth/recovery", {pass: "secret123", view: true}, "u1", envK)).code === c1, "no Fund Password set: login password shows the code");
  await go("auth/fundpass", {pass: "secret123", fp: "482915"}, "u1");
  await clr();
  e = await err(() => go("auth/recovery", {pass: "secret123", view: true}, "u1", envK));
  ok(e && e.s === 428 && /Fund Password/.test(e.message), "Fund Password set: seeing the code asks for it (428)");
  e = await err(() => go("auth/recovery", {pass: "secret123"}, "u1", envK));
  ok(e && e.s === 428, "Fund Password set: a new code asks for it too");
  ok((await go("auth/recovery", {pass: "secret123", view: true, fundpass: "482915"}, "u1", envK)).code === c1, "with the Fund Password the code is shown");
  /* password change makes a new code; the old one stops working */
  await clr();
  const pw = await go("auth/password", {old: "secret123", pass: "Newpass@123"}, "u1", envK);
  ok(pw.code && pw.code !== c1, "password change returns a new backup code");
  let r = await err(() => go("auth/recover", {email: "u1@test.local", code: c1, pass: "Other@1234"}, null, envK));
  ok(r && r.s === 403, "old code no longer works after a password change");
  /* the code works once */
  await clr();
  const rc = await go("auth/recover", {email: "u1@test.local", code: pw.code, pass: "Other@1234"}, null, envK);
  ok(rc.ok && rc.code && rc.code !== pw.code, "recover works and gives a new code");
  await clr();
  r = await err(() => go("auth/recover", {email: "u1@test.local", code: pw.code, pass: "Third@1234"}, null, envK));
  ok(r && r.s === 403, "a used code can't be used again");
  await clr();
  ok((await go("auth/recover", {email: "u1@test.local", code: rc.code, pass: "Third@1234"}, null, envK)).ok, "the new code works");
  await clr();
}

/* ================= M2 owner admin writes ================= */
{
  await go("auth/fundpass", {pass: "secret123", fp: "739204"}, "own");
  /* every FP_READ / COND name is a real route (typos would silently make a route a write, never a read: still checked) */
  const T = CTX.FP_TEST;
  ok([...T.FP_READ].every(p => R[p]) && Object.keys(T.COND).every(p => R[p]), "every listed read route exists");
  const writes = Object.keys(R).filter(p => p.startsWith("admin/") && T.fpWrite(p, {}));
  ok(writes.includes("admin/bcast/send") && writes.includes("admin/setdoc") && writes.includes("admin/aiconfig") && writes.includes("admin/kyc/decide") && writes.includes("admin/staff/grant"), "writes need the Fund Password: " + writes.length);
  ok(!T.fpWrite("admin/apitrade/cfg", {}) && T.fpWrite("admin/apitrade/cfg", {set: {on: 1}}), "admin/apitrade/cfg: read without set, write with set");
  /* a read works without the Fund Password */
  ok(Array.isArray((await go("admin/logs", {}, "own")).list), "admin read (logs) without the Fund Password");
  /* a write asks */
  let e = await err(() => go("admin/bcast/send", {title: "Hi", body: "Hello", aud: "all"}, "own"));
  ok(e && e.s === 428 && /Fund Password/.test(e.message), "admin/bcast/send asks the Fund Password -> " + (e && e.message));
  e = await err(() => go("admin/setdoc", {uid: "u2", k: "nt_x", v: "1"}, "own"));
  ok(e && e.s === 428, "admin/setdoc asks the Fund Password");
  for (const p of ["trade/opt/admin", "trade/bin/admin"]){
    e = await err(() => go(p, {id: "x", act: "win"}, "own"));
    ok(e && e.s === 428, p + " asks the Fund Password -> " + (e && e.message));
  }
  e = await err(() => go("admin/setdoc", {uid: "u2", k: "nt_x", v: "1", fundpass: "111111"}, "own"));
  ok(e && /Wrong Fund Password/.test(e.message), "wrong Fund Password refused");
  await clr();
  ok((await go("admin/setdoc", {uid: "u2", k: "nt_x", v: "1", fundpass: "739204"}, "own")).ok, "right Fund Password: write works");
  /* 15-minute window for this session */
  ok((await go("admin/setdoc", {uid: "u2", k: "nt_x", v: "2"}, "own")).ok, "next write in the window: no Fund Password needed");
  e = await err(() => go("admin/setdoc", {uid: "u2", k: "nt_x", v: "3"}, Object.assign({}, U.own, {th: "other-session"})));
  ok(e && e.s === 428, "the window belongs to that session only");
  e = await err(() => go("admin/hdw/key", {confirm: "SHOW KEY", uid: "u2"}, "own"));
  ok(e && e.s === 428, "showing a key always asks, even in the window");
  await DB.prepare("UPDATE sudo SET until = ? WHERE th = 'th-own'").bind(Date.now() - 1).run();
  e = await err(() => go("admin/setdoc", {uid: "u2", k: "nt_x", v: "4"}, "own"));
  ok(e && e.s === 428, "after 15 minutes it asks again");
  /* sync/push of the owner's settings */
  e = await err(() => go("sync/push", {cfg: [{k: "nt_brand", v: JSON.stringify({name: "X"})}]}, "own"));
  ok(e && e.s === 428, "owner settings change via sync/push asks the Fund Password");
  await go("sync/push", {cfg: [{k: "nt_brand", v: JSON.stringify({name: "X"})}], fundpass: "739204"}, "own");
  ok((await DB.prepare("SELECT v FROM gcfg WHERE k = 'nt_brand'").first()).v === JSON.stringify({name: "X"}), "with the Fund Password the setting is saved");
  await DB.prepare("DELETE FROM sudo").run();
  ok((await go("sync/push", {cfg: [{k: "nt_brand", v: JSON.stringify({name: "X"})}], docs: [{k: "nt_own", v: "1"}]}, "own")).now > 0, "unchanged settings + own data: no Fund Password");
  /* team members are not asked (their permissions decide) and plain users are refused as before */
  const mem = Object.assign({}, U.m1, {role: "admin", staff: ["users_view"]});
  ok((await go("admin/userdocs", {uid: "u2"}, mem)).docs, "team member: read without Fund Password");
  /* media part (raw upload) needs the window */
  const tok = "0a".repeat(32), th = hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(tok)));
  await DB.prepare("INSERT INTO sessions (th, uid, created, exp) VALUES (?, 'own', ?, ?)").bind(th, Date.now(), Date.now() + 3600e3).run();
  const part = () => handleApi(new Request("https://x.test/api/admin/media/part?key=m/x.mp4&up=1&n=1", {method: "POST", headers: {cookie: "nt_s=" + tok}, body: "x"}), {DB}, "admin/media/part");
  let res = await part(), j = await res.json();
  ok(res.status === 403 && /Fund Password/.test(j.error), "media part without the window refused -> " + res.status + " " + j.error);
  await DB.prepare("INSERT OR REPLACE INTO sudo (th, uid, until) VALUES (?, 'own', ?)").bind(th, Date.now() + 60e3).run();
  res = await part(); j = await res.json();
  ok(!/Fund Password/.test(j.error || ""), "media part inside the window passes the check -> " + res.status + " " + j.error);
}

/* ================= M3 quotas ================= */
{
  /* sync/push docs: max 300 */
  await clr();
  let e = null;
  for (let b = 0; b < 4 && !e; b++){ const docs = []; for (let i = 0; i < 80; i++) docs.push({k: "nt_q" + (b * 80 + i), v: "x"}); e = await err(() => go("sync/push", {docs}, "u2")); }
  ok(e && e.s === 413 && /too many/.test(e.message), "sync/push: more than 300 documents refused -> " + (e && e.message));
  ok((await DB.prepare("SELECT COUNT(*) n FROM docs WHERE uid = 'u2'").first()).n <= 300, "at most 300 documents stored");
  ok((await go("sync/push", {docs: [{k: "nt_q1", v: null}]}, "u2")).now > 0, "removing a document always works");
  /* 3 MB total */
  await DB.prepare("DELETE FROM docs WHERE uid = 'u2'").run();
  const big = "y".repeat(100_000);
  for (let i = 1; i <= 29; i++) await DB.prepare("INSERT INTO docs (uid, k, v, t) VALUES ('u2', ?, ?, 1)").bind("nt_b" + i, big).run();
  ok((await go("sync/push", {docs: [{k: "nt_b30", v: big}]}, "u2")).now > 0, "up to 3 MB accepted");
  e = await err(() => go("sync/push", {docs: [{k: "nt_b31", v: big}]}, "u2"));
  ok(e && e.s === 413 && /3 MB/.test(e.message), "sync/push: more than 3 MB refused");
  ok((await go("sync/push", {docs: [{k: "nt_b1", v: "small"}]}, "u2")).now > 0, "making a document smaller works");
  /* 2000 records */
  await DB.prepare("WITH RECURSIVE c(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM c WHERE i < 1999) INSERT INTO recs (k, id, uid, v, t) SELECT 'nt_kyc_req', 'r' || i, 'u2', 'x', 1 FROM c").run();
  ok((await go("sync/push", {recs: [{k: "nt_kyc_req", id: "new1", uid: "u2", v: "x"}]}, "u2")).now > 0, "record 2000 accepted");
  e = await err(() => go("sync/push", {recs: [{k: "nt_kyc_req", id: "new2", uid: "u2", v: "x"}]}, "u2"));
  ok(e && e.s === 413, "record 2001 refused");
  ok((await go("sync/push", {recs: [{k: "nt_kyc_req", id: "new1", uid: "u2", v: "changed"}]}, "u2")).now > 0, "changing an existing record works at the limit");
  /* trade/state: 60 a minute */
  await clr();
  ok(!!(await go("trade/state", {}, "u2")), "trade/state works");
  await DB.prepare("UPDATE attempts SET n = 60 WHERE key = 'trs:u2'").run();
  e = await err(() => go("trade/state", {}, "u2"));
  ok(e && e.s === 429, "trade/state: 61st call in a minute refused");
  ok(!!(await go("trade/state", {}, Object.assign({}, U.own))), "the owner is not limited");
  /* support images: 10 a day */
  await clr();
  const img = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  const t1 = await go("support/open", {topic: "Deposit", text: "My deposit is missing, please check", imgs: [img, img, img, img]}, "u2");
  await go("support/send", {no: t1.no, text: "more", imgs: [img, img, img, img]}, "u2");
  await go("support/send", {no: t1.no, text: "two more", imgs: [img, img]}, "u2");
  e = await err(() => go("support/send", {no: t1.no, text: "one more", imgs: [img]}, "u2"));
  ok(e && /10 images a day/.test(e.message), "support: the 11th image in a day refused -> " + (e && e.message));
}

/* ================= L1 team members vs the owner's data ================= */
{
  const mem = Object.assign({}, U.m1, {role: "admin", staff: ["users_view", "users_edit"]});
  await DB.prepare("INSERT OR REPLACE INTO docs (uid, k, v, t) VALUES ('own', 'nt_secret', 'owner data', 1)").run();
  let e = await err(() => go("admin/userdocs", {uid: "own"}, mem));
  ok(e && e.s === 403, "team member can't read the owner's data");
  e = await err(() => go("admin/setdoc", {uid: "own", k: "nt_secret", v: "x"}, mem));
  ok(e && e.s === 403, "team member can't overwrite the owner's data");
  ok((await DB.prepare("SELECT v FROM docs WHERE uid = 'own' AND k = 'nt_secret'").first()).v === "owner data", "owner data unchanged");
  ok((await go("admin/userdocs", {uid: "u2"}, mem)).docs, "team member can still read a user's data");
  ok((await go("admin/userdocs", {uid: "own"}, "own")).docs.nt_secret, "the owner reads their own data");
}

/* ================= L3 one login message ================= */
{
  await clr();
  const login = async (email, pw) => { const r = await handleApi(new Request("https://x.test/api/auth/login", {method: "POST", headers: {"content-type": "application/json"}, body: JSON.stringify({email, pass: pw})}), env, "auth/login"); return {s: r.status, e: (await r.json()).error}; };
  const a = await login("nobody@test.local", "Wrong@1234"), b = await login("u2@test.local", "Wrong@1234");
  ok(a.s === b.s && a.e === b.e && /Incorrect email or password/.test(a.e), `unknown email and wrong password answer the same: "${a.e}" / "${b.e}"`);
}

/* ================= L4 executor: https, nonce, ingest secret ================= */
{
  const envX = {DB, API_VAULT_KEY: env.API_VAULT_KEY, PROXY_URL: "http://exec.test", PROXY_SECRET: "p".repeat(40)};
  const own = Object.assign({}, U.own); await DB.prepare("INSERT OR REPLACE INTO sudo (th, uid, until) VALUES ('th-own', 'own', ?)").bind(Date.now() + 600e3).run();
  let e = await err(() => go("admin/apitrade/connect", {ex: "binance", key: "G".repeat(64), secret: "H".repeat(64), owner: 1}, own, envX));
  ok(e && /PROXY_URL must be https/.test(e.message), "http PROXY_URL refused -> " + (e && e.message));
  const bodies = [], f0 = globalThis.fetch;
  globalThis.fetch = async (u, o) => { bodies.push(JSON.parse(o.body)); return new Response(JSON.stringify({error: "test"}), {headers: {"content-type": "application/json"}}); };
  envX.PROXY_URL = "https://exec.test";
  for (let i = 0; i < 2; i++) await err(() => go("admin/apitrade/connect", {ex: "binance", key: "G".repeat(64), secret: "H".repeat(64), owner: 1}, own, envX));
  globalThis.fetch = f0;
  ok(bodies.length === 2 && bodies.every(b => /^[0-9a-f]{32}$/.test(b.nonce)) && bodies[0].nonce !== bodies[1].nonce, "every command carries a new nonce");
  /* executor: a repeated nonce is refused, a command without one still works (old Worker) */
  const src = fs.readFileSync(new URL("../vps-executor/executor.js", import.meta.url), "utf8");
  const H = {}, app = {use(){}, post(p, fn){ H[p] = fn; }, get(){}, listen(){}};
  const express = () => app; express.text = () => () => {};
  const fakeReq = m => ({ "express": express, "crypto": nodeCrypto, "ccxt": {version: "test"}, "fs": {readFileSync(){ throw new Error("no .env"); }}, "path": {join: () => ""} })[m];
  const SECRET = "s".repeat(40), warn = console.warn; let warned = 0; console.warn = () => { warned++; };
  new Function("require", "process", "__dirname", src)(fakeReq, {env: {EXEC_SECRET: SECRET}, exit(){ throw new Error("exit"); }}, "/tmp");
  const crypto2 = nodeCrypto;
  const send = async msg => { const body = JSON.stringify(msg), sig = crypto2.createHmac("sha256", SECRET).update(body).digest("hex"); const res = {c: 200, status(c){ this.c = c; return this; }, json(o){ this.o = o; return this; }};
    await H["/exec"]({get: h => h === "x-sig" ? sig : "", body}, res); return res; };
  const n1 = "ab".repeat(16);
  const r1 = await send({action: "balances", params: {ex: "nope"}, t: Date.now(), nonce: n1});
  const r2 = await send({action: "balances", params: {ex: "nope"}, t: Date.now(), nonce: n1});
  const r3 = await send({action: "balances", params: {ex: "nope"}, t: Date.now()});
  console.warn = warn;
  ok(r1.c === 200 && r2.c === 409 && /replayed/.test(r2.o.error), "executor refuses a repeated nonce (" + r1.c + ", " + r2.c + ")");
  ok(r3.c === 200 && warned >= 1, "executor still accepts a command without a nonce, with a warning");
  /* ingest: INGEST_SECRET when set, else PROXY_SECRET */
  const payload = {channel_id: "-1001234567", msg_id: 5, text: "hello"}, raw = JSON.stringify(payload);
  const withSig = async (e2, key) => { req.headers = new Headers({"x-sig": await hmac(key, raw)}); const r = await R["apitrade/ingest"]({db: DB, env: e2, me: null, body: {payload}, req, ip: "1.2.3.4"}).catch(x => x); req.headers = new Headers(); return r; };
  const eI = {DB, PROXY_SECRET: "p".repeat(40), INGEST_SECRET: "i".repeat(40)};
  let x = await withSig(eI, "p".repeat(40)); ok(x && x.s === 403, "INGEST_SECRET set: the PROXY_SECRET signature is refused");
  x = await withSig(eI, "i".repeat(40)); ok(!(x && x.s === 403), "INGEST_SECRET set: its signature is accepted");
  x = await withSig({DB, PROXY_SECRET: "p".repeat(40)}, "p".repeat(40)); ok(!(x && x.s === 403), "no INGEST_SECRET: PROXY_SECRET still works");
}

console.log(`\nSummary: ${pass} passed, ${fail} failed (of ${pass + fail})`);
process.exit(fail ? 1 : 0);
