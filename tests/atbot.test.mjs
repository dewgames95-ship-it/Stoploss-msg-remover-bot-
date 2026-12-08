/* v9.3 Telegram admin bot: edits instead of new messages, pagination, admin-only access, user card, commands. Mock fetch to api.telegram.org.
   Run: node tests/atbot.test.mjs */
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
const env = {DB, AT_MOCK: "1", API_VAULT_KEY: "test-vault-key-0123456789-abcdefghij", AT_BOT_TOKEN: "123:abc", AT_TG_SECRET: "tg-secret-0123456789"};
const R = ROUTES_TEST(), ph = await CTX.hashPass("secret123");
const H = {"x-telegram-bot-api-secret-token": "tg-secret-0123456789"};
const sent = []; globalThis.fetch = async (u, o) => { const m = String(u).split("/").pop(); const b = o && o.body ? JSON.parse(o.body) : {}; sent.push({m, b});
  return new Response(JSON.stringify({ok: true, result: m === "getMe" ? {username: "test_bot"} : {}}), {headers: {"content-type": "application/json"}}); };
const tg = b => R["apitrade/tg"]({db: DB, env, me: null, body: b, req: {headers: new Headers(H)}, ip: "1.2.3.4"});
const ADM = 424242, priv = id => ({id, type: "private"});
const msg = (id, text) => tg({message: {chat: priv(id), from: {id}, text}});
const tap = (id, data, mid = 55, type = "private") => tg({callback_query: {id: "q" + Math.random(), from: {id}, message: {chat: {id, type}, message_id: mid}, data}});
const out = () => sent.filter(x => x.m === "sendMessage" || x.m === "editMessageText");

/* admin list + 20 users with balances (to page through) */
await DB.prepare("INSERT INTO users (id, email, name, pass, role, created, updated) VALUES ('adm', 'adm@test.local', 'Adm', ?, 'admin', 0, 0)").bind(ph).run();
for (let i = 1; i <= 14; i++){
  await DB.prepare("INSERT INTO users (id, email, name, pass, role, created, updated) VALUES (?, ?, ?, ?, 'user', ?, ?)").bind("u_t" + i + "x", `user${i}@test.local`, "User" + i, ph, Date.now(), Date.now()).run();
  await DB.prepare("INSERT INTO wallets (uid, w, bal) VALUES (?, 'funding', ?)").bind("u_t" + i + "x", i * 1e6).run();
}
await DB.prepare("INSERT INTO withdrawals (id, uid, chain, addr, amt, fee, status, t) VALUES ('w1', 'u_t1x', 'BEP20', '0x1234567890abcdef1234567890abcdef12345678', 5000000, 1000000, 'pending', ?)").bind(Date.now()).run();
/* v9.3 owner admin writes need the Fund Password */
{ const me = {id: "adm", role: "admin", pass: ph, th: "th-adm"}, rq = {headers: new Headers()};
  await R["auth/fundpass"]({db: DB, env, me, body: {pass: "secret123", fp: "482915"}, req: rq, ip: "1.2.3.4"});
  await R["admin/atbot/ids"]({db: DB, env, me, body: {ids: String(ADM), fundpass: "482915"}, req: rq, ip: "1.2.3.4"}); }

/* 1. non-admin chats get nothing */
sent.length = 0; await msg(111, "/users"); await msg(111, "/stats"); await tap(111, "c:users");
ok(!out().some(x => /Total:|Users:|user\d+@test/.test(x.b.text || "")) && !sent.some(x => x.m === "editMessageText"), "non-admin: no data, no edits");
ok(sent.some(x => x.m === "answerCallbackQuery" && x.b.text === "Not allowed"), "non-admin button: Not allowed");
/* group chat of an admin id still gets nothing */
sent.length = 0; await tg({message: {chat: {id: ADM, type: "supergroup"}, from: {id: ADM}, text: "/users"}}); await tap(ADM, "c:users", 55, "supergroup");
ok(out().length === 0, "group chats are ignored (messages and buttons)");

/* 2. /menu sends ONE message; reply keyboard on /start */
sent.length = 0; await msg(ADM, "/start");
ok(sent.some(x => x.m === "sendMessage" && x.b.reply_markup && x.b.reply_markup.keyboard && x.b.reply_markup.keyboard[0].length === 3), "/start sets the persistent keyboard (3 buttons)");
sent.length = 0; await msg(ADM, "/menu");
ok(out().length === 1 && out()[0].m === "sendMessage" && out()[0].b.parse_mode === "HTML" && out()[0].b.reply_markup.inline_keyboard.length >= 5, "/menu sends exactly one HTML message with the inline menu");
sent.length = 0; await msg(ADM, "🏠 Menu");
ok(out().length === 1, "reply keyboard 'Menu' works");

/* 3. a button tap EDITS (no new sendMessage) */
sent.length = 0; await tap(ADM, "c:stats", 77);
ok(sent.some(x => x.m === "editMessageText" && x.b.message_id === 77 && /Users:/.test(x.b.text)) && !sent.some(x => x.m === "sendMessage"), "button tap edits the same message");
ok(sent.some(x => x.m === "answerCallbackQuery"), "callback answered");
ok(sent.find(x => x.m === "editMessageText").b.reply_markup.inline_keyboard.some(r => r.some(b => b.callback_data === "c:menu")), "same message keeps an inline keyboard with Menu");

/* 4. pagination */
sent.length = 0; await tap(ADM, "c:users", 78);
let e = sent.find(x => x.m === "editMessageText");
ok(e && /user14@test/.test(e.b.text) && !/user8@test/.test(e.b.text), "users page 1: top 6 by balance");
const pg = e.b.reply_markup.inline_keyboard.flat().find(b => /^c:users:1$/.test(b.callback_data || "") && b.text === "▶️");
ok(!!pg, "users has a next-page button");
sent.length = 0; await tap(ADM, "c:users:1", 78);
e = sent.find(x => x.m === "editMessageText");
ok(e && /user8@test/.test(e.b.text) && !/user14@test/.test(e.b.text) && !sent.some(x => x.m === "sendMessage"), "page 2 shown by editing");
sent.length = 0; await tap(ADM, "c:users:99", 78);
ok(sent.some(x => x.m === "editMessageText" && /user1@test|user2@test/.test(x.b.text)), "page number is clamped");

/* 5. user search -> card */
sent.length = 0; await msg(ADM, "/users user3@test.local");
ok(out().length === 1 && /user3@test\.local/.test(out()[0].b.text) && /Wallets/.test(out()[0].b.text), "/users <email> opens one user card");
sent.length = 0; await tap(ADM, "u:u_t5x", 80);
ok(sent.some(x => x.m === "editMessageText" && /user5@test\.local/.test(x.b.text)), "u:<id> card edits");

/* 6. withdrawals: no approve buttons, panel pointer */
sent.length = 0; await msg(ADM, "/withdrawals");
ok(out().length === 1 && /Pending: <b>1<\/b>/.test(out()[0].b.text) && /Fund Password/.test(out()[0].b.text), "withdrawals list says Fund Password -> panel");
ok(!JSON.stringify(out()[0].b.reply_markup).match(/approve|reject|"w:|"y:/i), "no approve / reject buttons in the bot");

/* 7. callback data is validated */
sent.length = 0; await tap(ADM, "c:evil';DROP", 81); await tap(ADM, "y:waive:abc", 81); await tap(ADM, "zzz", 81);
ok(!sent.some(x => x.m === "editMessageText"), "bad callback data ignored");

/* 8. due: waive asks first, then edits */
await DB.prepare("INSERT INTO at_comm (uid, acct, cycle, net, share, taken, status, t) VALUES ('u_t1x', 'a1', 1, 100000000, 10000000, 0, 'due', ?)").bind(Date.now()).run();
sent.length = 0; await tap(ADM, "c:due", 90);
ok(sent.some(x => x.m === "editMessageText" && JSON.stringify(x.b.reply_markup).includes("w:waive:")), "due rows have Waive / Carry");
const cid = (await DB.prepare("SELECT id FROM at_comm ORDER BY id DESC LIMIT 1").first()).id;
sent.length = 0; await tap(ADM, "w:waive:" + cid, 90);
ok(sent.some(x => x.m === "editMessageText" && /Waive/.test(x.b.text)) && (await DB.prepare("SELECT status FROM at_comm WHERE id = ?").bind(cid).first()).status === "due", "waive asks for confirmation first");
sent.length = 0; await tap(ADM, "y:waive:" + cid, 90);
ok((await DB.prepare("SELECT status FROM at_comm WHERE id = ?").bind(cid).first()).status === "waived", "confirmed waive done");

/* 9. help + commands */
sent.length = 0; await msg(ADM, "/help");
ok(out().length === 1 && /\/withdrawals/.test(out()[0].b.text) && /\/tickets/.test(out()[0].b.text), "/help lists every command");
sent.length = 0; await msg(ADM, "/wallets"); await msg(ADM, "/deposits"); await msg(ADM, "/tickets"); await msg(ADM, "/report"); await msg(ADM, "/accounts"); await msg(ADM, "/channels"); await msg(ADM, "/trades"); await msg(ADM, "/errors"); await msg(ADM, "/logins"); await msg(ADM, "/signups");
ok(out().length === 10 && out().every(x => x.b.text && x.b.text.length > 20), "all section commands answer");
ok(R["admin/apitrade/tgsetup"] && true, "tgsetup route present");
console.log(`\nSummary: ${pass} passed, ${fail} failed (of ${pass + fail})`);
await mf.dispose(); process.exit(fail ? 1 : 0);
