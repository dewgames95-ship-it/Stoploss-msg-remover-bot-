/* v8.7 team members (roles and permissions) on a real local D1 (Miniflare), through handleApi with real sessions.
   Run: npm run test:staff */
import {Miniflare} from "miniflare";
import fs from "node:fs";
import {CTX, ROUTES_TEST, handleApi} from "../backend/api.js";
import {alertTo} from "../backend/eng_staff.js";

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL", m); } };
const mf = new Miniflare({modules: true, script: "export default {fetch(){return new Response('')}}", d1Databases: ["DB"]});
const DB = await mf.getD1Database("DB");
for (const f of fs.readdirSync(new URL("../backend/", import.meta.url)).filter(f => /^schema.*\.sql$/.test(f))){
  const sql = fs.readFileSync(new URL("../backend/" + f, import.meta.url), "utf8").replace(/--[^\n]*/g, "");
  for (const st of sql.split(/;\s*\n/).map(s => s.trim()).filter(Boolean)) try { await DB.prepare(st).run(); } catch {}
}
const env = {DB, TEST_PRICES: "1"};
const R = ROUTES_TEST();
R["admin/zz-unknown"] = async () => ({ok: true});               /* an admin route nobody mapped: members must be denied */
R["admin/report/zz"] = async () => ({list: [{email: "abcdef@gmail.com", name: "X"}], email: "zz@mail.com"});   /* finance_view prefix, with emails to mask */
R["admin/bcast/zz"] = async () => ({ok: true});                  /* content prefix */

const ph = await CTX.hashPass("secret123");
const FP = "739204";
const TOK = {}; let nonce = 0;
async function mk(id, role, email){
  await DB.prepare("INSERT OR IGNORE INTO users (id, email, name, pass, role, created, updated) VALUES (?, ?, ?, ?, ?, 1, 1)").bind(id, email || id + "@test.local", id.toUpperCase(), ph, role).run();
  const tok = (id.padEnd(2, "0") + "ab").repeat(64).slice(0, 64).replace(/[^0-9a-f]/g, "a");
  const th = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(tok))).toString("hex");
  await DB.prepare("INSERT OR REPLACE INTO sessions (th, uid, created, exp) VALUES (?, ?, ?, ?)").bind(th, id, Date.now(), Date.now() + 3600e3).run();
  TOK[id] = tok;
}
await mk("owner", "admin", "boss@test.local"); await mk("m1", "user", "member1@test.local"); await mk("m2", "user", "member2@test.local"); await mk("u1", "user", "alice.user@gmail.com"); await mk("u2", "user", "bob.user@gmail.com");
TOK.owner = "01".repeat(32); TOK.m1 = "02".repeat(32); TOK.m2 = "03".repeat(32); TOK.u1 = "04".repeat(32); TOK.u2 = "05".repeat(32);
for (const id of Object.keys(TOK)){
  const th = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(TOK[id]))).toString("hex");
  await DB.prepare("DELETE FROM sessions WHERE uid = ?").bind(id).run();
  await DB.prepare("INSERT INTO sessions (th, uid, created, exp) VALUES (?, ?, ?, ?)").bind(th, id, Date.now(), Date.now() + 3600e3).run();
}
await DB.prepare("INSERT OR REPLACE INTO acct (uid, fp) VALUES ('owner', ?)").bind(await CTX.hashPass(FP)).run().catch(e => console.log("acct:", e.message));

/* every call carries a nonce so the duplicate-request guard never refuses a repeated test call */
const hit = async (who, path, body = {}) => {
  const r = await handleApi(new Request("https://x.test/api/" + path, {method: "POST", headers: {"content-type": "application/json", cookie: "nt_s=" + TOK[who]}, body: JSON.stringify(Object.assign({_n: ++nonce}, body))}), env, path);
  let j = {}; try { j = await r.json(); } catch {} return {s: r.status, j};
};
const clr = () => DB.prepare("DELETE FROM attempts").run();
const staffRow = uid => DB.prepare("SELECT * FROM staff WHERE uid = ?").bind(uid).first();

/* ---------- grant needs the owner's Fund Password ---------- */
let r = await hit("owner", "admin/staff/grant", {email: "member1@test.local", perms: ["users_view", "kyc"]});
ok(r.s === 428, "grant without Fund Password -> 428 (" + r.s + " " + r.j.error + ")");
ok(!(await staffRow("m1")), "nothing written without the Fund Password");
r = await hit("owner", "admin/staff/grant", {email: "member1@test.local", perms: ["users_view", "kyc"], fundpass: "111111"});
ok(r.s === 428, "wrong Fund Password -> 428 (" + r.s + ")"); await clr();
r = await hit("owner", "admin/staff/grant", {email: "member1@test.local", perms: ["bogus"], fundpass: FP});
ok(r.s === 400, "unknown permission only -> 400 (" + r.s + ")");
r = await hit("owner", "admin/staff/grant", {email: "boss@test.local", perms: ["logs"], fundpass: FP});
ok(r.s === 400, "the owner can't be a member (" + r.s + ")");
r = await hit("owner", "admin/staff/grant", {email: "nobody@test.local", perms: ["logs"], fundpass: FP});
ok(r.s === 404, "unknown email -> 404 (" + r.s + ")");
r = await hit("owner", "admin/staff/grant", {email: "member1@test.local", perms: ["users_view", "kyc", "bogus"], fundpass: FP});
ok(r.s === 200 && JSON.stringify(r.j.perms) === '["users_view","kyc"]', "grant with Fund Password works, unknown keys dropped (" + r.s + " " + JSON.stringify(r.j) + ")");
{ const row = await staffRow("m1"); ok(row && row.by_uid === "owner" && JSON.parse(row.perms).length === 2, "staff row written"); }
{ const n = await DB.prepare("SELECT COUNT(*) n FROM notifs WHERE uid = 'm1'").first().catch(() => null); if (n) ok(n.n >= 1, "member got an in-app alert"); }

/* ---------- what the member sees about themselves ---------- */
r = await hit("m1", "auth/me");
ok(r.s === 200 && r.j.user.role === "admin" && r.j.user.owner === false && r.j.user.staff.join() === "users_view,kyc", "auth/me: role admin + staff + owner:false " + JSON.stringify(r.j.user && [r.j.user.role, r.j.user.owner, r.j.user.staff]));
r = await hit("owner", "auth/me"); ok(r.j.user.role === "admin" && r.j.user.owner === true && !r.j.user.staff, "owner: owner:true, no staff list");
r = await hit("u1", "auth/me"); ok(r.j.user.role === "user" && r.j.user.owner === undefined && r.j.user.staff === undefined, "plain user has neither flag");
{ const lg = await handleApi(new Request("https://x.test/api/auth/login", {method: "POST", headers: {"content-type": "application/json"}, body: JSON.stringify({email: "member1@test.local", pass: "secret123"})}), env, "auth/login");
  const j = await lg.json(); ok(lg.status === 200 && j.user.role === "admin" && j.user.staff && j.user.owner === false, "login of a member: role admin + staff + owner:false (" + lg.status + " " + (j.error || "") + ")"); }

/* ---------- allowed and denied admin routes ---------- */
r = await hit("m1", "admin/userdocs", {uid: "u1"}); ok(r.s === 200, "users_view: admin/userdocs allowed (" + r.s + ")");
r = await hit("m1", "admin/kyc/list", {st: "pending"}); ok(r.s === 200, "kyc: admin/kyc/list allowed (" + r.s + " " + (r.j.error || "") + ")");
r = await hit("m1", "admin/code"); ok(r.s === 200 && typeof r.j.code === "string", "admin/code (panel code) allowed");
for (const p of ["admin/support/list", "admin/support/unread", "admin/logs", "admin/errclear", "admin/realfin", "admin/withdraw", "admin/racer", "admin/setdoc", "admin/report/zz", "admin/bcast/zz", "admin/hdw/lists", "admin/hdw/wd", "admin/zz-unknown"]){
  r = await hit("m1", p, {uid: "u1", id: "x"}); ok(r.s === 403, `not granted: ${p} -> 403 (${r.s})`);
}
for (const p of ["admin/hdw/key", "admin/hdw/seed", "admin/hdw/cfg", "admin/hdw/hot", "admin/hdw/sweep", "admin/hdw/status", "admin/credit", "admin/setpass", "admin/aiconfig", "admin/aiconfig/get", "admin/staff/grant", "admin/staff/update", "admin/staff/revoke", "admin/staff/list", "admin/staff/activity", "auth/email"]){
  r = await hit("m1", p, {uid: "u1", email: "x@y.zz", pass: "secret123", amount: 5, w: "spot", confirm: "SHOW KEY", fundpass: FP});
  ok(r.s === 403 && /Only the owner/.test(r.j.error || ""), `owner only: ${p} -> 403 "Only the owner" (${r.s} ${r.j.error})`);
}
r = await hit("m1", "admin/wdctl", {uid: "u1"}); ok(r.s === 200, "users_view can read admin/wdctl");
r = await hit("m1", "admin/wdctl", {uid: "u1", set: {stop: true}}); ok(r.s === 403, "users_view can't set a withdrawal stop (" + r.s + ")");
r = await hit("m1", "admin/wdctl", {uid: "u1", resetFp: true}); ok(r.s === 403 && /Only the owner/.test(r.j.error), "resetFp is owner only");
/* a plain user and a member without the staff routes */
r = await hit("u1", "admin/staff/list"); ok(r.s === 403, "plain user can't use staff routes (" + r.s + ")");
r = await hit("u1", "admin/code"); ok(r.s === 403, "plain user gets no admin code");
r = await hit("u1", "admin/staff/grant", {email: "member2@test.local", perms: ["logs"], fundpass: FP}); ok(r.s === 403, "plain user can't grant (" + r.s + ")");
ok(!(await staffRow("m2")), "no row for m2");
/* the owner keeps everything */
r = await hit("owner", "admin/staff/list"); ok(r.s === 200 && r.j.members.length === 1 && r.j.members[0].uid === "m1" && r.j.members[0].lastSeen > 0, "owner list shows the member with lastSeen " + JSON.stringify(r.j.members));
r = await hit("owner", "admin/hdw/status"); ok(r.s !== 403, "owner still reaches admin/hdw/status (" + r.s + ")");

/* ---------- permissions are checked on every call, edits take effect at once ---------- */
r = await hit("owner", "admin/staff/update", {uid: "m1", perms: ["users_view", "support", "finance_view"]}); ok(r.s === 428, "update needs the Fund Password (" + r.s + ")");
r = await hit("owner", "admin/staff/update", {uid: "m1", perms: ["users_view", "support", "finance_view"], fundpass: FP}); ok(r.s === 200, "update works (" + r.s + ")");
r = await hit("m1", "admin/kyc/list", {st: "pending"}); ok(r.s === 403, "kyc removed -> 403 at once (" + r.s + ")");
r = await hit("m1", "admin/report/zz"); ok(r.s === 200, "finance_view -> admin/report/* allowed (" + r.s + ")");

/* ---------- email masking ---------- */
r = await hit("m1", "admin/report/zz");
ok(r.j.list[0].email === "ab***@gmail.com" && r.j.email === "zz***@mail.com", "emails masked without users_pii: " + JSON.stringify(r.j));
await hit("u1", "support/open", {topic: "Other", text: "Hello this is a long enough text"});
r = await hit("m1", "admin/support/list", {st: "all"}); ok(r.s === 200 && r.j.list.length >= 1 && r.j.list.every(x => /\*\*\*@/.test(x.email)), "support list emails masked: " + JSON.stringify((r.j.list || []).map(x => x.email)));
r = await hit("m1", "sync/pull", {since: 0});
{ const a = (r.j.accounts || []).find(x => x.id === "u1"), me2 = (r.j.accounts || []).find(x => x.id === "m1");
  ok(r.s === 200 && a && a.email === "al***@gmail.com", "sync/pull accounts masked: " + (a && a.email));
  ok(r.j.me.email === "member1@test.local" && me2 && me2.role === "admin" && me2.staff && me2.email === "member1@test.local", "own account stays whole and keeps role admin + staff"); }
r = await hit("owner", "admin/staff/update", {uid: "m1", perms: ["users_view", "users_pii", "support", "finance_view"], fundpass: FP}); ok(r.s === 200, "add users_pii");
r = await hit("m1", "admin/report/zz"); ok(r.j.list[0].email === "abcdef@gmail.com", "users_pii -> full emails: " + JSON.stringify(r.j.list));
r = await hit("m1", "admin/support/list", {st: "all"}); ok(r.j.list.some(x => x.email === "alice.user@gmail.com"), "support list shows the full email with users_pii");
r = await hit("m1", "sync/pull", {since: 0}); ok((r.j.accounts.find(x => x.id === "u1") || {}).email === "alice.user@gmail.com", "sync/pull full emails with users_pii");

/* ---------- sync/pull + sync/push scopes ---------- */
r = await hit("owner", "admin/staff/update", {uid: "m1", perms: ["logs", "content"], fundpass: FP});
r = await hit("m1", "sync/pull", {since: 0}); ok(!(r.j.accounts || []).some(x => x.id === "u1") && (r.j.accounts || []).some(x => x.id === "m1"), "logs + content member does not get the users list, only their own account");
r = await hit("owner", "admin/staff/update", {uid: "m1", perms: ["kyc", "content"], fundpass: FP});
r = await hit("m1", "sync/push", {accounts: [{id: "u1", blocked: true, name: "Hacked", frozen: true}]});
{ const u = await DB.prepare("SELECT blocked, name, extra FROM users WHERE id = 'u1'").first(); ok(!u.blocked && u.name === "U1" && !/frozen/.test(u.extra), "no users_edit -> account changes ignored"); }
r = await hit("m1", "sync/push", {accounts: [{id: "u1", kyc: "verified"}]});
{ const u = await DB.prepare("SELECT extra FROM users WHERE id = 'u1'").first(); ok(/"kyc":"verified"/.test(u.extra), "kyc permission may set the kyc field"); }
r = await hit("m1", "sync/push", {cfg: [{k: "nt_brand", v: "{\"name\":\"X\"}"}, {k: "nt_adm_fin", v: "{\"autoPay\":true}"}, {k: "nt_banners", v: "{}"}]});
{ const g = async k => (await DB.prepare("SELECT v FROM gcfg WHERE k = ?").bind(k).first()); ok((await g("nt_brand")) && (await g("nt_banners")) && !(await g("nt_adm_fin")), "content writes brand + banners, the payment settings (nt_adm_fin) stay owner only"); }
r = await hit("m1", "sync/push", {cfg: [{k: "nt_admin", v: JSON.stringify({banner: "Hi", updated: 1})}]});
{ const g = await DB.prepare("SELECT v FROM gcfg WHERE k = 'nt_admin'").first(); ok(g && /Hi/.test(g.v), "content may change the banner text"); }
r = await hit("m1", "sync/push", {cfg: [{k: "nt_admin", v: JSON.stringify({banner: "Hi", racer: {playerWinPct: 99}, updated: 2})}]});
{ const g = await DB.prepare("SELECT v FROM gcfg WHERE k = 'nt_admin'").first(); ok(g && !/99/.test(g.v), "content without trading can't change Money Game settings inside nt_admin"); }
r = await hit("owner", "admin/staff/update", {uid: "m1", perms: ["users_edit"], fundpass: FP});
r = await hit("m1", "sync/push", {accounts: [{id: "u1", blocked: true, code: "HACK12", kyc: "rejected"}, {id: "owner", blocked: true}, {id: "m1", name: "MemberOne", role: "admin"}]});
{ const u = await DB.prepare("SELECT blocked, extra FROM users WHERE id = 'u1'").first(), o = await DB.prepare("SELECT blocked FROM users WHERE id = 'owner'").first(), m = await DB.prepare("SELECT name, role FROM users WHERE id = 'm1'").first();
  ok(u.blocked === 1, "users_edit may block a user"); ok(!/HACK12/.test(u.extra) && !/"kyc":"rejected"/.test(u.extra), "users_edit can't touch referral code or the kyc field");
  ok(!o.blocked, "a member can't block the owner"); ok(m.name === "MemberOne" && m.role === "user", "own account follows the user rules (role not changed)"); }
r = await hit("owner", "admin/staff/grant", {email: "member2@test.local", perms: ["users_edit"], fundpass: FP}); ok(r.s === 200, "second member");
r = await hit("m1", "sync/push", {accounts: [{id: "m2", blocked: true}]});
{ const u = await DB.prepare("SELECT blocked FROM users WHERE id = 'm2'").first(); ok(!u.blocked, "a member can't block another member"); }
await DB.prepare("UPDATE users SET blocked = 0 WHERE id = 'u1'").run();

/* ---------- other routes where admin behaves differently ---------- */
r = await hit("m1", "community/post", {ch: "announce", text: "Team news"}); ok(r.s === 403 || r.s === 400, "no content permission -> can't post in Announcements (" + r.s + " " + r.j.error + ")");
r = await hit("m1", "trade/state", {uid: "u1", since: 0}); ok(r.s === 403, "trade/state of another user needs users_view (" + r.s + ")");
r = await hit("m1", "trade/bin/admin", {}); ok(r.s === 403 || r.s === 400, "trade/bin/admin needs trading (" + r.s + ")");
r = await hit("m1", "pushn/devices", {}); ok(r.s === 403, "pushn/devices stays admin only (" + r.s + ")");
r = await hit("owner", "admin/staff/update", {uid: "m1", perms: ["users_view", "content", "trading"], fundpass: FP});
r = await hit("m1", "trade/state", {uid: "u1", since: 0}); ok(r.s === 200, "users_view: trade/state of a user (" + r.s + " " + r.j.error + ")");
r = await hit("m1", "community/post", {ch: "announce", text: "Team news " + nonce}); ok(r.s === 200, "content: may post in Announcements (" + r.s + " " + r.j.error + ")");
r = await hit("m1", "trade/fut/close", {uid: "u1", id: "nope"}); ok(r.s === 403, "acting as another user needs users_edit (" + r.s + ")");
r = await hit("m1", "admin/racer", {uid: "u1"}); ok(r.s === 200, "trading: admin/racer allowed (" + r.s + " " + r.j.error + ")");
r = await hit("m1", "admin/racer", {uid: "u1", set: true, pct: 10}); ok(r.s === 428, "...and asks the member for their OWN Fund Password (" + r.s + ")");

/* ---------- activity ---------- */
r = await hit("owner", "admin/staff/activity", {uid: "m1", limit: 50});
ok(r.s === 200 && Array.isArray(r.j.list) && r.j.list.some(x => x.kind === "admin") && r.j.lastSeen > 0, "activity shows the member's admin actions: " + JSON.stringify((r.j.list || []).slice(0, 3)));
r = await hit("owner", "admin/logs", {kind: "audit"}); ok(r.s === 200 && r.j.list.some(x => x.path === "admin/staff/grant"), "grants are in the admin change log");

/* ---------- new KYC / ticket alerts: owner + only members with that permission ---------- */
{ await DB.prepare("INSERT OR REPLACE INTO staff (uid, perms, by_uid, t, upd) VALUES ('m1', '[\"kyc\"]', 'owner', 1, 1)").run();
  await DB.prepare("INSERT OR REPLACE INTO staff (uid, perms, by_uid, t, upd) VALUES ('m2', '[\"support\"]', 'owner', 1, 1)").run();
  const k = (await alertTo(DB, "kyc")).sort().join(), sp = (await alertTo(DB, "support")).sort().join(), lg = (await alertTo(DB, "logs")).sort().join();
  ok(k === "m1,owner", "KYC alert: owner + kyc member only (" + k + ")");
  ok(sp === "m2,owner", "ticket alert: owner + support member only (" + sp + ")");
  ok(lg === "owner", "no member has the permission: owner only (" + lg + ")");
  await DB.prepare("UPDATE users SET blocked = 1 WHERE id = 'm2'").run();
  ok((await alertTo(DB, "support")).join() === "owner", "blocked member gets no alert");
  await DB.prepare("UPDATE users SET blocked = 0 WHERE id = 'm2'").run(); }

/* ---------- revoke ---------- */
r = await hit("owner", "admin/staff/revoke", {uid: "m1"}); ok(r.s === 428, "revoke needs the Fund Password (" + r.s + ")");
r = await hit("owner", "admin/staff/revoke", {uid: "m1", fundpass: FP}); ok(r.s === 200 && !(await staffRow("m1")), "revoke deletes the row");
r = await hit("m1", "admin/userdocs", {uid: "u1"}); ok(r.s === 403, "revoked: admin route denied at once (" + r.s + ")");
r = await hit("m1", "admin/code"); ok(r.s === 403, "revoked: no admin code");
r = await hit("m1", "auth/me"); ok(r.s === 200 && r.j.user.role === "user" && !r.j.user.staff, "revoked: auth/me says plain user");
r = await hit("m1", "sync/push", {cfg: [{k: "nt_brand", v: "{\"name\":\"Evil\"}"}]});
{ const g = await DB.prepare("SELECT v FROM gcfg WHERE k = 'nt_brand'").first(); ok(!/Evil/.test((g && g.v) || ""), "revoked: settings can't be saved"); }
r = await hit("m1", "wallet/state"); ok(r.s === 200, "revoked member still signs in as a normal user (" + r.s + ")");

/* ---------- last seen ---------- */
{ const s = await DB.prepare("SELECT t FROM seen WHERE uid = 'u2'").first(); ok(!s, "u2 has not called anything yet");
  await hit("u2", "auth/me"); const s2 = await DB.prepare("SELECT t FROM seen WHERE uid = 'u2'").first(); ok(s2 && Math.abs(s2.t - Date.now()) < 10000, "auth writes the seen row");
  const t1 = s2.t; await new Promise(r => setTimeout(r, 30)); await hit("u2", "auth/me"); const s3 = await DB.prepare("SELECT t FROM seen WHERE uid = 'u2'").first(); ok(s3.t === t1, "...at most once per 5 minutes"); }

console.log(`staff: ${pass}/${pass + fail} passed`);
await mf.dispose();
process.exit(fail ? 1 : 0);
