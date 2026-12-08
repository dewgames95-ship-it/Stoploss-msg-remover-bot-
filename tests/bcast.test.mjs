/* v8.7 broadcast + scheduled notifications on a real local D1 (Miniflare): audience counts, schedule -> cron delivers each user once (even when the cron
   runs twice at once), chunks with a cursor, cancel / edit, admin-only routes.   Run: npm run test:bcast */
import {Miniflare} from "miniflare";
import fs from "node:fs";
import {CTX, ROUTES_TEST} from "../backend/api.js";
import {cron} from "../backend/eng_bcast.js";

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL", m); } };
const mf = new Miniflare({modules: true, script: "export default {fetch(){return new Response('')}}", d1Databases: ["DB"]});
const DB = await mf.getD1Database("DB");
for (const f of fs.readdirSync(new URL("../backend/", import.meta.url)).filter(f => /^schema.*\.sql$/.test(f))){
  const sql = fs.readFileSync(new URL("../backend/" + f, import.meta.url), "utf8").replace(/--[^\n]*/g, "");
  for (const st of sql.split(/;\s*\n/).map(s => s.trim()).filter(Boolean)) try { await DB.prepare(st).run(); } catch {}
}
const env = {DB, BCAST_CHUNK: "3"};
const A = ROUTES_TEST();
const ph = await CTX.hashPass("secret123");
const T = Date.now(), DAY = 864e5;
const mk = (id, role = "user", o = {}) => DB.prepare("INSERT OR REPLACE INTO users (id, email, name, pass, role, blocked, extra, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)")
  .bind(id, id + "@test.local", id.toUpperCase(), ph, role, o.blocked ? 1 : 0, JSON.stringify(o.extra || {}), o.created != null ? o.created : T - 30 * DAY).run();
const adm = {id: "ra", role: "admin", name: "RA", pass: ph, th: "xa", extra: "{}"}, usr = {id: "uu", role: "user", name: "UU", pass: ph, th: "xu", extra: "{}"};
const req = {headers: new Headers(), cf: {country: "IN"}};
const go = (p, body, who = adm) => A[p]({db: DB, env, me: who, body, req, ip: "1.2.3.4"});
await mk("ra", "admin"); await mk("uu");
await mk("a1");                                   /* active: seen now */
await mk("a2");                                   /* active: login 1 day ago */
await mk("a3");                                   /* active: ledger row 1 hour ago, no deposit */
await mk("d1");                                   /* dead: nothing for 10 days; ledger old, deposited (hd_dep) */
await mk("d2");                                   /* dead: no activity at all, never deposited */
await mk("d3");                                   /* dead: legacy deposits row */
await mk("n1", "user", {created: T - 3600e3});    /* signed up an hour ago: active, no deposit */
await mk("bl", "user", {blocked: true});          /* blocked: never gets anything */
await mk("de", "user", {extra: {deleted: T}});    /* deleted: never */
await mk("dp", "user", {extra: {delUntil: T + DAY}}); /* deletion pending: never */
/* v9.3 owner admin writes need the Fund Password (then a 15-minute window for this session) */
await go("auth/fundpass", {pass: "secret123", fp: "482915"}); await go("admin/errclear", {fundpass: "482915"});
await go("admin/bcast/count", {aud: "all"});   /* creates the bcast + seen tables */
await DB.prepare("INSERT OR REPLACE INTO seen (uid, t) VALUES ('a1', ?)").bind(T - 60e3).run();
await DB.prepare("INSERT INTO acct_log (uid, kind, t) VALUES ('a2', 'login', ?)").bind(T - DAY).run();
await DB.prepare("INSERT INTO ledger (uid, w, amt, bal, kind, t) VALUES ('a3', 'spot', 1, 1, 'transfer_in', ?)").bind(T - 3600e3).run();
await DB.prepare("INSERT INTO ledger (uid, w, amt, bal, kind, t) VALUES ('d1', 'spot', 1, 1, 'deposit', ?)").bind(T - 10 * DAY).run();
await DB.prepare("INSERT INTO hd_dep (id, uid, net, coin, addr, raw, amt, usd, price, tx, block, status, t) VALUES ('h1', 'd1', 'bsc', 'USDT', 'x', '1', 1, 1000000, 1, 't', 1, 'credited', ?)").bind(T - 10 * DAY).run();
await DB.prepare("INSERT INTO deposits (id, uid, chain, addr, amt, status, t) VALUES ('l1', 'd3', 'bsc', 'x', 1000000, 'credited', ?)").bind(T - 10 * DAY).run();

const fails = async (p, body, who = adm) => { try { await go(p, body, who); return null; } catch (e) { return e; } };
const recsOf = async id => (await DB.prepare("SELECT uid, COUNT(*) n FROM recs WHERE k = 'nt_adm_msgq' AND id LIKE ? GROUP BY uid").bind("bc" + id + "_%").all()).results;
const row = id => DB.prepare("SELECT * FROM bcast WHERE id = ?").bind(id).first();
const cnt = async (aud, uid) => (await go("admin/bcast/count", {aud, uid})).n;

/* ---------- admin only ---------- */
for (const [p, b] of [["admin/bcast/count", {aud: "all"}], ["admin/bcast/send", {title: "t", body: "b", aud: "all"}], ["admin/bcast/cancel", {id: "x"}], ["admin/bcast/list", {}]]){
  const e = await fails(p, b, usr); ok(e && e.s === 403, `${p}: a normal user gets 403 (${e && e.s})`);
}

/* ---------- audience counts ---------- */
ok(await cnt("all") === 8, "all = 8 (" + await cnt("all") + ")");
ok(await cnt("active") === 4, "active = 4: seen / login / ledger / new sign-up (" + await cnt("active") + ")");
ok(await cnt("dead") === 4, "dead = 4 (" + await cnt("dead") + ")");
ok(await cnt("dep") === 2, "depositors = 2: hd_dep + legacy deposits (" + await cnt("dep") + ")");
ok(await cnt("nodep") === 6, "not deposited = 6 (" + await cnt("nodep") + ")");
ok(await cnt("active") + await cnt("dead") === await cnt("all"), "active + dead = all");
ok(await cnt("dep") + await cnt("nodep") === await cnt("all"), "depositors + not deposited = all");
ok(await cnt("one", "a1") === 1 && await cnt("one", "A2@test.local") === 1, "one user by id and by email");
ok(await cnt("one", "bl") === 0 && await cnt("one", "de") === 0 && await cnt("one", "nobody") === 0, "one user: blocked / deleted / unknown = 0");
{ const e = await fails("admin/bcast/count", {aud: "weird"}); ok(e && e.s === 400, "bad audience refused"); }

/* ---------- validation ---------- */
{ const ok1 = (e, m) => ok(e && e.s === 400, m + " (" + (e && e.s) + ")");
  ok1(await fails("admin/bcast/send", {title: "", body: "b", aud: "all"}), "empty title refused");
  ok1(await fails("admin/bcast/send", {title: "x".repeat(61), body: "b", aud: "all"}), "title over 60 refused");
  ok1(await fails("admin/bcast/send", {title: "t", body: "x".repeat(301), aud: "all"}), "message over 300 refused");
  ok1(await fails("admin/bcast/send", {title: "t", body: "b", aud: "all", link: "https://evil.example"}), "outside link refused");
  ok1(await fails("admin/bcast/send", {title: "t", body: "b", aud: "one", uid: "nobody"}), "unknown user refused");
  ok1(await fails("admin/bcast/send", {title: "t", body: "b", aud: "all", at: Date.now() + 200 * DAY}), "date too far refused"); }

/* ---------- send now to one user: delivered at once, in-app row exists ---------- */
{ const r = await go("admin/bcast/send", {type: "offer", title: "Hello", body: "Only you", link: "#/deposit", aud: "one", uid: "a1"});
  const rc = await recsOf(r.id), b = await row(r.id);
  ok(r.st === "sending" && r.n === 1 && rc.length === 1 && rc[0].uid === "a1" && rc[0].n === 1, "send now (one user): delivered at once " + JSON.stringify(rc));
  const m = JSON.parse((await DB.prepare("SELECT v FROM recs WHERE k = 'nt_adm_msgq' AND uid = 'a1' AND id LIKE ?").bind("bc" + r.id + "_%").first()).v);
  ok(m.title === "Hello" && m.link === "#/deposit" && m.tone === "ok" && m.uid === "a1", "in-app notification content " + JSON.stringify(m));
  await cron(env, CTX, 1); await cron(env, CTX, 2);
  ok((await row(r.id)).st === "done" && (await row(r.id)).total === 1 && (await recsOf(r.id))[0].n === 1, "cron finishes it, nobody gets it twice"); }

/* ---------- schedule -> nothing yet -> cron delivers each user once (cron run twice at once), in chunks of 3 ---------- */
{ const r = await go("admin/bcast/send", {type: "update", title: "Big news", body: "All users", aud: "all", at: Date.now() + 3600e3});
  ok(r.st === "scheduled" && r.n === 0 && (await recsOf(r.id)).length === 0, "future time = scheduled, nothing sent yet");
  await cron(env, CTX, 3); ok((await row(r.id)).st === "scheduled" && (await recsOf(r.id)).length === 0, "cron before its time does nothing");
  const l = (await go("admin/bcast/list", {})).list; ok(l[0].id === r.id && l[0].st === "scheduled", "list shows it first as scheduled");
  await DB.prepare("UPDATE bcast SET at = ? WHERE id = ?").bind(Date.now() - 1000, r.id).run();   /* time passes */
  await Promise.all([cron(env, CTX, 4), cron(env, CTX, 4)]);
  let b = await row(r.id), rc = await recsOf(r.id);
  ok(b.st === "sending" && b.sent === 3 && rc.length === 3, `one chunk (3 users) per minute even with two crons at once: sent ${b.sent}, rows ${rc.length}`);
  const first3 = (await DB.prepare("SELECT id FROM users u WHERE u.blocked = 0 AND u.role != 'admin' AND json_extract(u.extra, '$.deleted') IS NULL AND COALESCE(json_extract(u.extra, '$.delUntil'), 0) = 0 ORDER BY id LIMIT 3").all()).results.map(x => x.id);
  ok(b.cursor === first3[2] && rc.map(x => x.uid).sort().join() === first3.join(), "cursor = last user of the chunk (" + b.cursor + ")");
  for (let i = 0; i < 6; i++) await Promise.all([cron(env, CTX, 5), cron(env, CTX, 5), cron(env, CTX, 5)]);
  b = await row(r.id); rc = await recsOf(r.id);
  const want = (await DB.prepare("SELECT id FROM users u WHERE u.blocked = 0 AND u.role != 'admin' AND json_extract(u.extra, '$.deleted') IS NULL AND COALESCE(json_extract(u.extra, '$.delUntil'), 0) = 0").all()).results.map(x => x.id).sort();
  ok(b.st === "done" && b.sent === 8 && b.total === 8, `done: sent ${b.sent}, total ${b.total}, st ${b.st}`);
  ok(rc.length === 8 && rc.every(x => x.n === 1) && rc.map(x => x.uid).sort().join() === want.join(), "every user got it exactly once; blocked / deleted / admin got nothing");
  const dup = (await DB.prepare("SELECT COUNT(*) n FROM recs WHERE k = 'nt_adm_msgq' AND id LIKE ?").bind("bc" + r.id + "_%").first()).n; ok(dup === 8, "8 in-app rows in total (" + dup + ")"); }

/* ---------- segment delivery: Depositors only ---------- */
{ const r = await go("admin/bcast/send", {type: "alert", title: "For depositors", body: "x", aud: "dep"});
  const rc = await recsOf(r.id); ok(rc.length === 2 && rc.map(x => x.uid).sort().join() === "d1,d3" && (await DB.prepare("SELECT tone FROM bcast WHERE id = ?").bind(r.id).first()).tone === "warn", "depositors: only d1 + d3 (" + JSON.stringify(rc.map(x => x.uid)) + ")");
  await cron(env, CTX, 6); ok((await row(r.id)).st === "done", "small audience finishes in one chunk + one cron"); }

/* ---------- cancel / edit ---------- */
{ const r = await go("admin/bcast/send", {title: "Cancel me", body: "x", aud: "all", at: Date.now() + 3600e3});
  const c = await go("admin/bcast/cancel", {id: r.id}); ok(c.ok && (await row(r.id)).st === "cancelled", "cancel a scheduled broadcast");
  await DB.prepare("UPDATE bcast SET at = ? WHERE id = ?").bind(Date.now() - 1000, r.id).run(); await cron(env, CTX, 8);
  ok((await recsOf(r.id)).length === 0 && (await row(r.id)).st === "cancelled", "a cancelled broadcast is never delivered");
  const e2 = await fails("admin/bcast/cancel", {id: r.id}); ok(e2 && e2.s === 409, "cancel again = 409");
  const s1 = await go("admin/bcast/send", {title: "Old", body: "x", aud: "all", at: Date.now() + 3600e3});
  const s2 = await go("admin/bcast/send", {title: "New", body: "y", aud: "nodep", at: Date.now() + 7200e3, edit: s1.id});
  ok((await row(s1.id)).st === "cancelled" && (await row(s2.id)).st === "scheduled" && (await row(s2.id)).title === "New", "edit = old one cancelled, new one scheduled");
  const e3 = await fails("admin/bcast/send", {title: "Again", body: "z", aud: "all", at: Date.now() + 7200e3, edit: s1.id});
  ok(e3 && e3.s === 409 && !(await DB.prepare("SELECT 1 FROM bcast WHERE title = 'Again'").first()), "editing a cancelled one is refused and creates nothing");
  /* cancel while sending stops the rest */
  const s3 = await go("admin/bcast/send", {title: "Stop midway", body: "x", aud: "all"});
  const part = (await recsOf(s3.id)).length; await go("admin/bcast/cancel", {id: s3.id}); await cron(env, CTX, 9); await cron(env, CTX, 9);
  ok(part === 3 && (await recsOf(s3.id)).length === 3 && (await row(s3.id)).st === "cancelled", `cancel while sending stops the rest (${part} then ${(await recsOf(s3.id)).length})`);
  const l = (await go("admin/bcast/list", {})).list; ok(l.some(x => x.st === "done") && l.every(x => x.title && x.at), "list has sent history"); }

console.log(`bcast: ${pass}/${pass + fail} passed`);
await mf.dispose();
process.exit(fail ? 1 : 0);
