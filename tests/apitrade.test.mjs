/* v8.9 API Trade engine on a real local D1 (Miniflare). Run: node --test or node tests/apitrade.test.mjs
   Covers: feature toggle, connect (user = read+futures, max 2), owner connect, owner-only withdraw gate + allowlist,
   settings validation, commission settlement from the APP wallet (due/paid/low-balance), key encryption round-trip. Mock executor (env.AT_MOCK). */
import {Miniflare} from "miniflare";
import fs from "node:fs";
import {CTX, ROUTES_TEST} from "../backend/api.js";
import {move, balances} from "../backend/wallet.js";
import {_chStats, cron, tpAlloc, entrySplit, resolveSl, retryDue, _takePost, _syncTrades, _nudge} from "../backend/eng_apitrade.js";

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
  U[id] = {id, role, name: id.toUpperCase(), pass: ph, extra: "{}", th: "th-" + id}; if (fund) await move(DB, id, "funding", fund, "test");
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

/* admin turns it on (v9.3: owner admin writes need the Fund Password, then a 15-minute window for this session) */
await go("auth/fundpass", {pass: "secret123", fp: "482915"}, "ad");
ok(await fails(() => go("admin/apitrade/cfg", {set: {on: 1, comm: 20, min: 5, ip: "203.0.113.9"}}, "ad"), /Fund Password/), "owner settings change needs the Fund Password");
await go("admin/apitrade/cfg", {set: {on: 1, comm: 20, min: 5, ip: "203.0.113.9"}, fundpass: "482915"}, "ad");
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
ok(await fails(() => go("admin/apitrade/withdraw", {acct: ownerId, address: "0xMyOwnAddr", coin: "USDT", network: "BEP20", amount: 10}, "ad"), /Fund Password/), "owner withdraw needs the Fund Password");
const wd = await go("admin/apitrade/withdraw", {acct: ownerId, address: "0xMyOwnAddr", coin: "USDT", network: "BEP20", amount: 10, fundpass: "482915"}, "ad");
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

/* ================= v8.9.1 copy engine ================= */
ok(JSON.stringify(tpAlloc("smart", 3)) === "[0.5,0.25,0.25]" && tpAlloc("tp1_all", 3)[0] === 1 && tpAlloc("even", 4)[3] === 0.25, "TP split like the bot");
ok(entrySplit("even", 100, 98).length === 2 && entrySplit("market", 100).length === 1 && entrySplit("limit", 100)[0].px === 100, "entry split");
ok(Math.abs(resolveSl({sl: "fixed", slPct: 5}, "long", 100, 90) - 95) < 1e-9 && resolveSl({sl: "signal", slPct: 5}, "short", 100, 103) === 103 && resolveSl({sl: "off"}, "long", 100, 90) === null, "stop loss resolve");

/* a user key with Withdraw ON is refused */
await mk("u5", "user", 0);
env.AT_MOCK_WD = 1; const w5 = await go("apitrade/connect", {ex: "binance", key: "M".repeat(64), secret: "N".repeat(64)}, "u5"); env.AT_MOCK_WD = 0;
ok(w5.ok === false && w5.miss.some(m => m.k === "nowd"), "user key with Withdraw ON refused");

/* commission 0 % can be set; channels list */
const CH = "-1001234567890";
ok((await go("admin/apitrade/cfg", {set: {comm: 0}}, "ad")).cfg.comm === 0, "commission 0% allowed");
const cf = await go("admin/apitrade/cfg", {set: {comm: 20, chans: [{id: CH, name: "VIP"}, {id: "bad", name: "x"}]}}, "ad");
ok(cf.cfg.comm === 20 && cf.cfg.chans.length === 1 && cf.cfg.chans[0].name === "VIP", "channels saved (bad id dropped)");

/* a channel signal opens a copy on a following account */
await mk("u4", "user", 100);
const a4 = (await go("apitrade/connect", {ex: "binance", key: "O".repeat(64), secret: "P".repeat(64)}, "u4")).id;
await go("apitrade/settings", {patch: {chans: [CH, "nope"], entry: "market"}}, "u4");
ok(JSON.stringify((await go("apitrade/state", {}, "u4")).settings.chans) === JSON.stringify([CH]), "settings: channel list cleaned");
await go("apitrade/follow", {ch: CH, on: true, settings: {amt: 2, entry: "market"}}, "u4");   /* v9.1 users copy only channels they tapped Copy on */
const SIG = "#BTC/USDT LONG\nEntry: 84000\nTarget 1: 85000\nTarget 2: 86000\nStop Loss: 82000\nLeverage 10x";
const r1 = await _takePost(DB, env, CTX, CH, 101, SIG);
ok(r1.opened >= 1, `signal copied (opened ${r1.opened})`);
const tr4 = await DB.prepare("SELECT * FROM at_trade WHERE acct = ? AND st = 0").bind(a4).all();
ok(tr4.results.length === 1 && JSON.parse(tr4.results[0].v).filled === true, "copy recorded as open (market entry filled)");
ok(!(await DB.prepare("SELECT COUNT(*) n FROM at_trade t JOIN at_acct a ON a.id = t.acct WHERE a.uid = 'u2' AND t.ch = '" + CH + "'").first()).n, "v9.1: a connected user who never tapped Copy gets no trade");
ok((await DB.prepare("SELECT act_at FROM at_acct WHERE id = ?").bind(a4).first()).act_at > 0, "24h cycle starts at the first copy");
ok((await _takePost(DB, env, CTX, CH, 101, SIG)).skipped === "duplicate", "same post twice is ignored");
ok((await _takePost(DB, env, CTX, "-1009999999999", 5, SIG)).skipped, "channel not in the list ignored");
await _takePost(DB, env, CTX, CH, 102, SIG.replace("Entry: 84000", "Entry: 84100"));
ok((await DB.prepare("SELECT COUNT(*) n FROM at_trade WHERE acct = ? AND st = 0").bind(a4).first()).n === 1, "one open copy per symbol per account");
ok((await _takePost(DB, env, CTX, CH, 103, "#BTC/USDT Target 1 hit ✅")).update === "tp1", "TP-hit post is an update, not a signal");
ok((await _takePost(DB, env, CTX, CH, 104, "#BTC/USDT LONG Entry 84000 Target 1: 83000 SL 82000")).skipped, "invalid signal (TP below entry) skipped");

/* sync: the executor reports the BTC copy closed with +40 -> recorded with PnL + cycle */
env.AT_MOCK_SYNC = x => x.sym === "BTC/USDT:USDT" ? {id: x.id, state: "closed", pnl: 40, exit: 85000} : {id: x.id, state: "open", patch: {qty: 1}};
await _syncTrades(env, CTX);
const c4 = await DB.prepare("SELECT st, pnl, cycle FROM at_trade WHERE acct = ?").bind(a4).first();
ok(c4.st === 1 && c4.pnl === 40e6 && c4.cycle === 0, "closed copy recorded (+40, cycle 0)");

/* channel "close" post closes an open copy */
await _takePost(DB, env, CTX, CH, 105, "#ETH/USDT SHORT\nEntry: 3000\nTarget 1: 2900\nStop Loss: 3100");
const cl = await _takePost(DB, env, CTX, CH, 106, "ETH/USDT close now");
ok(cl.update === "close" && cl.closing >= 1, "close post marks the copies closing");

/* settlement: +40 net -> $8 share; wallet only $3 -> due + 12h grace (not paused yet) */
await move(DB, "u4", "funding", -97, "test");
await DB.prepare("UPDATE at_acct SET act_at = act_at - ?, cyc_at = cyc_at - ? WHERE id = ?").bind(DAY + 1000, DAY + 1000, a4).run();
await cron(env, CTX, 1);
let s4 = await DB.prepare("SELECT pend, grace, paused FROM at_acct WHERE id = ?").bind(a4).first();
ok(near(s4.pend / 1e6, 8) && s4.grace > Date.now() + 11 * 3600e3 && s4.paused === 0, "low wallet: $8 due, 12h grace, still copying");
ok(near(await bal("u4"), 3), "nothing taken while the wallet is low");
/* grace over -> new copies pause */
await DB.prepare("UPDATE at_acct SET grace = ? WHERE id = ?").bind(Date.now() - 1000, a4).run();
await retryDue(env, CTX);
ok((await DB.prepare("SELECT paused FROM at_acct WHERE id = ?").bind(a4).first()).paused === 2, "after 12h unpaid: new copies paused");
ok((await go("apitrade/state", {}, "u4")).onHold === true, "state shows on hold");
const before4 = (await DB.prepare("SELECT COUNT(*) n FROM at_trade WHERE acct = ?").bind(a4).first()).n;
await _takePost(DB, env, CTX, CH, 107, "#SOL/USDT LONG\nEntry: 150\nTarget 1: 155\nStop Loss: 145");
ok((await DB.prepare("SELECT COUNT(*) n FROM at_trade WHERE acct = ?").bind(a4).first()).n === before4, "paused account gets no new copies");
/* top-up -> auto-retry settles it and copying resumes */
await move(DB, "u4", "funding", 20, "test");
await retryDue(env, CTX);
s4 = await DB.prepare("SELECT pend, grace, paused FROM at_acct WHERE id = ?").bind(a4).first();
ok(s4.pend === 0 && s4.grace === 0 && s4.paused === 0 && near(await bal("u4"), 15), "top-up: $8 taken automatically, copying resumes");
ok((await DB.prepare("SELECT status FROM at_comm WHERE acct = ?").bind(a4).first()).status === "paid", "commission row marked paid");

/* remove detaches open copies */
const a5open = (await DB.prepare("SELECT COUNT(*) n FROM at_trade WHERE acct = ? AND st = 0").bind(a4).first()).n;
await go("apitrade/remove", {acct: a4}, "u4");
ok((await DB.prepare("SELECT COUNT(*) n FROM at_trade WHERE acct = ? AND st = 3").bind(a4).first()).n === a5open, "remove: open copies detached");

/* Telegram webhook needs the secret header */
env.AT_BOT_TOKEN = "123:abc"; env.AT_TG_SECRET = "tg-secret-0123456789";
const tg = (h, b) => R["apitrade/tg"]({db: DB, env, me: null, body: b, req: {headers: new Headers(h)}, ip: "1.2.3.4"});
ok(await fails(() => tg({}, {channel_post: {chat: {id: CH}, message_id: 200, text: SIG}}), /Forbidden/), "webhook without the secret refused");
ok((await tg({"x-telegram-bot-api-secret-token": "tg-secret-0123456789"}, {channel_post: {chat: {id: +CH}, message_id: 201, text: "hello"}})).ok === 1, "webhook with the secret accepted");
ok((await DB.prepare("SELECT kind FROM at_sig WHERE ch = ? AND msgid = 201").bind(CH).first()).kind === "other", "webhook post recorded");

/* ===== v8.9.2: exchanges, owner tools, Telegram admin bot, login lockout ===== */
ok((await go("apitrade/state", {}, "u2")).exs.length === 10, "10 exchanges listed");
ok(await fails(() => go("admin/apitrade/connect", {ex: "okx", key: "K".repeat(36), secret: "S".repeat(32)}, "ad"), /Passphrase/), "okx needs a passphrase");
const ok2 = await go("admin/apitrade/connect", {ex: "okx", key: "a1b2c3d4-0000-1111-2222-333344445555", secret: "S".repeat(32), pass: "My pass 1", label: "OKX test"}, "ad");
ok(ok2.ok === true && Array.isArray(ok2.wlFound) && ok2.wlFound.length === 1, "okx owner connect + whitelist detected");
const det = await go("admin/apitrade/detail", {acct: ok2.id}, "ad");
ok(det.detail && det.detail.equity === 1000 && Array.isArray(det.copies), "owner detail");
ok(await fails(() => go("admin/apitrade/detail", {acct: userAcctId}, "ad"), /own accounts/), "detail only on owner accounts");
const wli = await go("admin/apitrade/wl", {acct: ok2.id, import: true}, "ad");
ok(wli.supported && wli.wl.some(x => x.addr.startsWith("0xMOCKWL")), "exchange whitelist imported into allowlist");
ok(await fails(() => go("admin/apitrade/transfer", {acct: ok2.id, from: "spot", to: "futures", amount: 5}, "ad"), /Fund Password/), "transfer needs the Fund Password");
ok((await go("admin/apitrade/transfer", {acct: ok2.id, from: "spot", to: "futures", amount: 5, fundpass: "482915"}, "ad")).ok === 1, "owner transfer ok");
ok(await fails(() => go("admin/apitrade/transfer", {acct: ok2.id, from: "spot", to: "spot", amount: 5, fundpass: "482915"}, "ad"), /two different/), "transfer same wallet refused");
ok((await go("admin/apitrade/toggle", {acct: ok2.id, on: false}, "ad")).paused === true, "owner account toggled off");
ok((await DB.prepare("SELECT paused FROM at_acct WHERE id = ?").bind(ok2.id).first()).paused === 1, "toggle stored");
await go("admin/apitrade/toggle", {acct: ok2.id, on: true}, "ad");
ok(await fails(() => go("admin/apitrade/detail", {acct: ok2.id}, "u2"), /Not allowed/), "user can't call owner tools");
ok((await go("apitrade/channels", {}, "u2")).chans.length >= 1, "channels list for users");
ok(typeof (await go("apitrade/history", {}, "u2")).stats.pnlAll === "number", "history stats");

/* OFF: users stop, owner accounts keep copying */
await go("admin/apitrade/cfg", {set: {on: 0}}, "ad");
const offRes = await _takePost(DB, env, CTX, CH, 9001, SIG.replace(/BTC/g, "SOL"));
const offRows = (await DB.prepare("SELECT a.owner FROM at_trade t JOIN at_acct a ON a.id = t.acct WHERE t.ch = ? AND json_extract(t.v, '$.msgid') = 9001").bind(CH).all()).results;
ok(offRows.length > 0 && offRows.every(r => r.owner === 1), "API Trade OFF: only owner accounts copy");
await go("admin/apitrade/cfg", {set: {on: 1}}, "ad");

/* Telegram admin bot: link with a one-time code, then commands answer only in the linked chat */
const sent = []; const fetch0 = globalThis.fetch;
globalThis.fetch = async (u, o) => { const m = String(u).split("/").pop(); const b = o && o.body ? JSON.parse(o.body) : {}; sent.push({m, b});
  return new Response(JSON.stringify({ok: true, result: m === "getMe" ? {username: "test_bot"} : m === "getChat" ? {title: "Test Channel"} : {}}), {headers: {"content-type": "application/json"}}); };
const H = {"x-telegram-bot-api-secret-token": "tg-secret-0123456789"};
const lk = await go("admin/atbot/link", {}, "ad");
ok(/^[A-Z2-9]{6}$/.test(lk.code) && lk.url.includes("test_bot"), "link code made");
await tg(H, {message: {chat: {id: 777, type: "private"}, from: {id: 777, first_name: "Own"}, text: "/start WRONG1"}});
ok(!(await go("admin/atbot/state", {}, "ad")).chats.length, "wrong code does not link");
await tg(H, {message: {chat: {id: 777, type: "private"}, from: {id: 777, first_name: "Own"}, text: "/start " + lk.code}});
ok((await go("admin/atbot/state", {}, "ad")).chats.some(c => c.id === "777"), "chat linked with the code");
sent.length = 0; await tg(H, {message: {chat: {id: 777, type: "private"}, from: {id: 777}, text: "/stats"}});
ok(sent.some(x => x.m === "sendMessage" && /Users:/.test(x.b.text)), "/stats answered");
sent.length = 0; await tg(H, {message: {chat: {id: 999, type: "private"}, from: {id: 999}, text: "/stats"}});
ok(sent.some(x => x.m === "sendMessage" && /private bot/.test(x.b.text)) && !sent.some(x => /Users:/.test(x.b.text || "")), "unlinked chat gets nothing");
sent.length = 0; await tg(H, {message: {chat: {id: 777, type: "private"}, from: {id: 777}, text: "/off"}});
ok((await go("apitrade/state", {}, "u2")).on === 0, "/off turns API Trade off");
await tg(H, {message: {chat: {id: 777, type: "private"}, from: {id: 777}, text: "/on"}});
sent.length = 0; await tg(H, {my_chat_member: {chat: {id: -1009998887776, type: "channel", title: "New Ch"}, new_chat_member: {status: "administrator"}}});
ok(sent.some(x => x.b.reply_markup && JSON.stringify(x.b.reply_markup).includes("addch:-1009998887776")), "bot added to channel -> add button");
await tg(H, {callback_query: {id: "q1", from: {id: 777}, message: {chat: {id: 777}}, data: "addch:-1009998887776"}});
ok((await go("admin/apitrade/cfg", {}, "ad")).cfg.chans.some(c => c.id === "-1009998887776" && c.name === "Test Channel"), "channel added from the bot button");
await tg(H, {callback_query: {id: "q2", from: {id: 999}, message: {chat: {id: 999}}, data: "c:off"}});
ok((await go("apitrade/state", {}, "u2")).on === 1, "button from unlinked chat ignored");
/* v9.1 admin Telegram IDs: no code needed */
ok(await fails(() => go("admin/atbot/ids", {ids: "abc"}, "ad")), "ids: only digits");
ok(await fails(() => go("admin/atbot/ids", {ids: "5555"}, "u1")), "ids: users can't set them");
await go("admin/atbot/ids", {ids: "5551234, 5551234"}, "ad");
ok(JSON.stringify((await go("admin/atbot/state", {}, "ad")).ids) === '["5551234"]', "ids saved (deduped)");
sent.length = 0; await tg(H, {message: {chat: {id: 5551234, type: "private"}, from: {id: 5551234, first_name: "Boss"}, text: "/start"}});
ok(sent.some(x => /Welcome, admin/.test(x.b.text || "")) && (await go("admin/atbot/state", {}, "ad")).chats.some(c => c.id === "5551234"), "listed id: /start works without a code and joins alerts");
sent.length = 0; await tg(H, {message: {chat: {id: 5551234, type: "private"}, from: {id: 5551234}, text: "/stats"}});
ok(sent.some(x => /Users:/.test(x.b.text || "")), "listed id: commands answered");
sent.length = 0; await tg(H, {message: {chat: {id: 4440000, type: "private"}, from: {id: 4440000}, text: "/start"}});
ok(sent.some(x => /private bot/.test(x.b.text || "") && /4440000/.test(x.b.text || "")), "other id: private bot + shows its id");
await go("admin/atbot/ids", {ids: ""}, "ad");
ok(!(await go("admin/atbot/state", {}, "ad")).chats.some(c => c.id === "5551234"), "removing the id removes its chat");
sent.length = 0; await tg(H, {message: {chat: {id: 5551234, type: "private"}, from: {id: 5551234}, text: "/stats"}});
ok(!sent.some(x => /Users:/.test(x.b.text || "")), "removed id: no access");

/* sign-up alert with country + same-IP check, sign-in list */
const rq2 = {headers: new Headers({"cf-connecting-ip": "9.9.9.9", "user-agent": "Mozilla/5.0 (Linux; Android 14) Chrome/120"}), cf: {country: "DE", city: "Berlin"}, url: "https://api.x/api/auth/register"};
const reg = (email) => R["auth/register"]({db: DB, env, me: null, body: {name: "Neo", email, pass: "Abcdef1!x"}, req: rq2, ip: "9.9.9.9"});
sent.length = 0; await reg("n1@test.local"); await new Promise(r => setTimeout(r, 30));
ok(sent.some(x => /New sign-up/.test(x.b.text || "") && x.b.text.includes("🇩🇪")), "sign-up alert with flag");
sent.length = 0; await reg("n2@test.local"); await new Promise(r => setTimeout(r, 30));
ok(sent.some(x => /Same IP as 1/.test(x.b.text || "")), "same-IP multi-account flagged");
const si = await go("admin/atbot/signins", {kind: "signup"}, "ad");
ok(si.list.length >= 2 && si.list[0].flag === "🇩🇪" && si.list[0].sameIp >= 1, "sign-ins list with flag + shared IP");
ok(await fails(() => go("admin/atbot/signins", {}, "u2"), /Not allowed/), "users can't read sign-ins");

/* login: 5 wrong tries, then a timer */
const login = p => R["auth/login"]({db: DB, env, me: null, body: {email: "n1@test.local", pass: p}, req: rq2, ip: "9.9.9.9"});
let lastMsg = ""; for (let i = 0; i < 4; i++) { try { await login("Wrong1!x"); } catch (e) { lastMsg = e.message; } }
ok(/1 try left/.test(lastMsg), "tries left counted down");
let m5 = ""; try { await login("Wrong1!x"); } catch (e) { m5 = e.message; }
ok(/Try again in 15 min/.test(m5), "5th wrong try locks");
let m6 = ""; try { await login("Abcdef1!x"); } catch (e) { m6 = e.message; }
ok(/Try again in \d+ min/.test(m6), "locked even with the right password");
globalThis.fetch = fetch0;

/* ===== v8.9.2 signal-bot parity ===== */
const ua = (await go("apitrade/state", {}, "u2")).accounts[0];
ok((await go("apitrade/pause", {acct: ua.id, on: false}, "u2")).paused === true, "user pauses own account");
ok((await go("apitrade/state", {}, "u2")).accounts[0].paused === true, "pause stored");
await go("apitrade/pause", {acct: ua.id, on: true}, "u2");
await go("admin/apitrade/toggle", {acct: ua.id, on: false}, "ad");
ok(await fails(() => go("apitrade/pause", {acct: ua.id, on: true}, "u2"), /admin paused/), "user can't resume an admin pause");
await go("admin/apitrade/toggle", {acct: ua.id, on: true}, "ad");
ok((await go("apitrade/settings", {patch: {levMode: "signal"}}, "u2")).settings.levMode === "signal", "leverage from signal setting");
ok((await go("admin/apitrade/ucomm", {uid: "u2", pct: 10}, "ad")).map.u2 === 10, "per-user commission set");
const us = await go("admin/apitrade/ustate", {uid: "u2"}, "ad");
ok(us.comm === 10 && us.settings.levMode === "signal" && us.accounts.length >= 1, "admin user overview");
ok((await go("admin/apitrade/uset", {uid: "u2", patch: {lev: 7}}, "ad")).settings.lev === 7, "admin edits user settings");
ok(await fails(() => go("admin/apitrade/ucomm", {uid: "u2", pct: 5}, "u2"), /Not allowed/), "user can't set commission");
const stt = await go("admin/apitrade/stats", {}, "ad");
ok(Array.isArray(stt.top) && typeof stt.totals.pnl === "number", "copy stats");
await go("admin/apitrade/ucomm", {uid: "u2", pct: ""}, "ad");
ok(!("u2" in (await go("admin/apitrade/ucomm", {}, "ad")).map), "per-user commission cleared");

/* v8.9.2 symbol blacklist: admin list stops everyone, user list only that user */
const cf0 = (await go("admin/apitrade/cfg", {}, "ad")).cfg;
const cf1 = (await go("admin/apitrade/cfg", {set: {blk: "btc, pepeusdt;  doge"}}, "ad")).cfg;
ok(JSON.stringify(cf1.blk) === JSON.stringify(["BTC", "PEPE", "DOGE"]), "admin blacklist cleaned (" + cf1.blk + ")");
ok(cf1.comm === cf0.comm && cf1.chans.length === cf0.chans.length, "blacklist save keeps other settings");
ok((await _takePost(DB, env, CTX, CH, 9501, SIG)).skipped === "blocked symbol", "blocked coin is not copied");
await go("admin/apitrade/cfg", {set: {blk: ""}}, "ad");
ok(((await go("admin/apitrade/cfg", {}, "ad")).cfg.blk || []).length === 0, "admin blacklist cleared");
ok(JSON.stringify((await go("apitrade/settings", {patch: {blk: ["eth", "x$y", "SOLUSDT"]}}, "u2")).settings.blk) === JSON.stringify(["ETH", "XY", "SOL"]), "user blacklist cleaned");
await go("apitrade/settings", {patch: {blk: []}}, "u2");

/* v8.9.2 liquidation warning: mark within 3% of liq -> trade marked + warned once */
await _takePost(DB, env, CTX, CH, 9601, "#XRP/USDT LONG\nEntry: 0.5\nTarget 1: 0.55\nStop Loss: 0.45");
env.AT_MOCK_SYNC = x => /XRP/.test(x.sym) ? {id: x.id, state: "open", risk: {mark: 0.5, liq: 0.49}} : {id: x.id, state: "open"};
await _syncTrades(env, CTX);
const xr = (await DB.prepare("SELECT v FROM at_trade WHERE sym LIKE '%XRP%' AND st = 0").all()).results.map(r => JSON.parse(r.v));
ok(xr.length > 0 && xr.every(v => v.lw > 0 && v.liq === 0.49), "close-to-liquidation copies warned (" + xr.length + ")");
const lw0 = xr[0] && xr[0].lw; await _syncTrades(env, CTX);
ok(JSON.parse((await DB.prepare("SELECT v FROM at_trade WHERE sym LIKE '%XRP%' AND st = 0").first()).v).lw === lw0, "warned only once per 6 h");
delete env.AT_MOCK_SYNC;

/* v8.9.2 re-engagement: user who signed up yesterday without an exchange gets one reminder, once a day */
await go("admin/apitrade/cfg", {set: {on: 1}}, "ad");
await DB.prepare("INSERT INTO users (id, email, name, pass, role, created, updated) VALUES ('nw1', 'nw1@test.local', 'NW', ?, 'user', ?, 0)").bind(ph, Date.now() - 30 * 3600e3).run();
ok(await _nudge(env, CTX) === 1, "new user without an exchange nudged");
ok((await DB.prepare("SELECT COUNT(*) n FROM recs WHERE k = 'nt_adm_msgq' AND uid = 'nw1'").first()).n === 1, "reminder stored for the user");
ok(await _nudge(env, CTX) === 0, "only once a day");

/* v8.9.2 OFF: state still returns the user's own data (new screens show), connect stays blocked */
await go("admin/apitrade/cfg", {set: {on: 0}}, "ad");
const so = await go("apitrade/state", {}, "u2");
ok(so.on === 0 && Array.isArray(so.accounts) && so.accounts.length >= 1 && Array.isArray(so.exs), "OFF: own accounts still shown");
ok(await fails(() => go("apitrade/connect", {ex: "binance", key: "k".repeat(40), secret: "s".repeat(40)}, "u2"), /turned off/), "OFF: connect blocked");
await go("admin/apitrade/cfg", {set: {on: 1}}, "ad");

/* ===== v9: channel profile + stats, per-channel copy, positions, history ===== */
const CH2 = "-1005550001111";
{
  const c0 = (await go("admin/apitrade/cfg", {}, "ad")).cfg;
  await go("admin/apitrade/cfg", {set: {chans: c0.chans.concat([{id: CH2, name: "Alpha"}])}}, "ad");
  const m0 = await go("admin/apitrade/chmeta", {}, "ad");
  ok(m0.meta[CH2].wr === 65 && m0.meta[CH2].roi30 === 21 && m0.meta[CH2].verified === true && m0.meta[CH2].lo === -1.5 && m0.meta[CH2].hi === 2.5 && m0.meta[CH2].realMin === 20 && /^Futures signals/.test(m0.meta[CH2].bio), "chmeta defaults");
  ok(m0.stats[CH2].real === false && m0.stats[CH2].spark.length === 30, "chmeta read returns stats");
  ok(await fails(() => go("admin/apitrade/chmeta", {}, "u2"), /Not allowed/), "chmeta admin only");
  const m1 = await go("admin/apitrade/chmeta", {id: CH2, set: {name: "Alpha Pro", bio: "x".repeat(400), wr: 500, roi30: 30, lo: -1, hi: 1, realMin: 3, verified: false}}, "ad");
  ok(m1.meta[CH2].wr === 100 && m1.meta[CH2].bio.length === 300 && m1.meta[CH2].roi30 === 30 && m1.meta[CH2].verified === false && m1.meta[CH2].realMin === 3, "chmeta save + clamp");
  ok((await go("admin/apitrade/cfg", {}, "ad")).cfg.chans.find(x => x.id === CH2).name === "Alpha Pro", "chmeta name updates the channel");
  ok(await fails(() => go("admin/apitrade/chmeta", {id: CH2, set: {lo: 5, hi: 1}}, "ad"), /low/), "chmeta lo > hi refused");
  ok(await fails(() => go("admin/apitrade/chmeta", {id: "-1009990000000", set: {wr: 1}}, "ad"), /Unknown/), "chmeta unknown channel");
  await go("admin/apitrade/chmeta", {id: CH2, set: {wr: 60, roi1: 1, roi7: 7, roi30: 30, lo: -1, hi: 1}}, "ad");

  /* admin mode: numbers move day by day inside the range, same day = same numbers */
  const meta = {bio: "", verified: true, wr: 60, roi1: 1, roi7: 7, roi30: 30, lo: -1, hi: 1, realMin: 3}, vals = new Set(); let inRange = true;
  for (let i = 0; i < 12; i++){ const s = await _chStats(DB, CH2, meta, Date.now() + i * DAY); vals.add(s.roi30); if (s.roi30 < 29 - 0.01 || s.roi30 > 31 + 0.01 || s.wr < 59.4 || s.wr > 60.6 || s.roi1 < 0.79 || s.roi1 > 1.21 || s.roi7 < 6.39 || s.roi7 > 7.61) inRange = false; }
  const sa = await _chStats(DB, CH2, meta, Date.now()), sb = await _chStats(DB, CH2, meta, Date.now());
  ok(inRange && vals.size > 3, "admin-mode stats move within the range (" + vals.size + " distinct)");
  ok(sa.roi30 === sb.roi30 && sa.spark.length === 30 && sa.spark[29] === sa.roi30 && sa.real === false, "stats deterministic, spark ends at roi30");

  /* real mode: realMin closed copies in 30 days switch to real numbers (alloc = margin) */
  await mk("v1", "user", 0);
  const tn = Date.now(); let k = 0;
  for (const pnl of [10, 10, -5]) await DB.prepare("INSERT INTO at_trade (id, uid, acct, ch, sym, side, st, cycle, pnl, v, t0, t) VALUES (?,?,?,?,?,?,1,0,?,?,?,?)").bind("rm" + (k++), "v1", "none", CH2, "ZZZUSDT", "long", Math.round(pnl * 1e6), JSON.stringify({alloc: 100}), tn - 3600e3, tn - 1800e3).run();
  const sr = await _chStats(DB, CH2, meta, tn);
  ok(sr.real === true && sr.n === 3 && near(sr.wr, 66.67, 0.01) && near(sr.roi30, 5, 0.01) && near(sr.roi7, 5, 0.01), "real mode switches on at realMin (" + JSON.stringify([sr.wr, sr.roi30, sr.real]) + ")");
  ok((await go("apitrade/channels", {}, "v1")).chans.find(x => x.id === CH2).stats.real === true, "channels route shows real stats");
  await DB.prepare("DELETE FROM at_trade WHERE uid = 'v1'").run();

  /* follow on / off */
  await mk("f1", "user", 0); await mk("f2", "user", 0);
  const fa = (await go("apitrade/connect", {ex: "binance", key: "Q".repeat(64), secret: "R".repeat(64)}, "f1")).id;
  const fb = (await go("apitrade/connect", {ex: "binance", key: "S".repeat(64), secret: "T".repeat(64)}, "f2")).id;
  ok((await go("apitrade/state", {}, "f1")).accounts[0].bal.futures === 1000, "futures balance filled after connect");
  ok(await fails(() => go("apitrade/follow", {ch: CH2, on: true, settings: {}}, "f1"), /amount/), "follow needs an amount");
  ok(await fails(() => go("apitrade/follow", {ch: "-1002223334445", on: true, settings: {amt: 10}}, "f1"), /not available/), "follow unknown channel refused");
  const f1 = await go("apitrade/follow", {ch: CH2, on: true, settings: {amt: 25, entry: "market", lev: 7, margin: "isolated", blk: ["doge"]}}, "f1");
  ok(f1.follows[CH2].on === 1 && f1.follows[CH2].amt === 25 && f1.follows[CH2].sizeMode === "fixed" && f1.follows[CH2].size === 25 && f1.follows[CH2].lev === 7 && f1.follows[CH2].margin === "isolated", "follow saves the channel settings");
  const stF = await go("apitrade/state", {}, "f1");
  ok(stF.follows[CH2].amt === 25 && stF.chans.every(x => x.stats && x.bio !== undefined), "state returns follows + channel stats");
  ok((await go("apitrade/channels", {}, "f1")).chans.find(x => x.id === CH2).following === true && (await go("apitrade/channels", {}, "f2")).chans.find(x => x.id === CH2).following === false, "channels shows following");
  await go("apitrade/follow", {ch: CH, on: true, settings: {amt: 40, entry: "market"}}, "f2");
  const off = await go("apitrade/follow", {ch: CH2, on: false}, "f1");
  ok(off.follows[CH2].on === 0 && off.follows[CH2].amt === 25, "stop copying keeps the settings");
  await go("apitrade/follow", {ch: CH2, on: true, settings: {amt: 25, entry: "market", lev: 7}}, "f1");

  /* per-channel copy: only followed channels, with the channel's amount; owners / legacy users unchanged */
  const LS = "#LINK/USDT LONG\nEntry: 15\nTarget 1: 16\nTarget 2: 17\nStop Loss: 14";
  await _takePost(DB, env, CTX, CH2, 7001, LS);
  const t1 = (await DB.prepare("SELECT v FROM at_trade WHERE acct = ? AND st = 0").bind(fa).all()).results.map(r => JSON.parse(r.v));
  ok(t1.length === 1 && t1[0].mu === 25 && t1[0].lev === 7 && t1[0].ch === CH2, "follower copies the followed channel with its amount");
  ok((await DB.prepare("SELECT COUNT(*) n FROM at_trade WHERE acct = ?").bind(fb).first()).n === 0, "user following another channel is skipped");
  await go("apitrade/follow", {ch: CH2, on: false}, "f1");
  await _takePost(DB, env, CTX, CH2, 7002, "#ADA/USDT LONG\nEntry: 0.5\nTarget 1: 0.55\nStop Loss: 0.45");
  ok((await DB.prepare("SELECT COUNT(*) n FROM at_trade WHERE acct = ?").bind(fa).first()).n === 1, "stopped channel is not copied");
  ok((await DB.prepare("SELECT COUNT(*) n FROM at_trade t JOIN at_acct a ON a.id = t.acct WHERE t.ch = ? AND a.owner = 1 AND json_extract(t.v, '$.msgid') = 7002").bind(CH2).first()).n >= 1, "owner accounts still copy via the legacy row");

  /* positions: merged with copy rows, manual positions marked, errors per account */
  env.AT_MOCK_POS = () => [{symbol: "LINK/USDT:USDT", side: "long", contracts: 10, entry: 15, mark: 15.5, pnl: 5, lev: 7, margin: 15, liq: 13}, {symbol: "DOGE/USDT:USDT", side: "short", contracts: 100, entry: 0.1, mark: 0.09, pnl: 1, lev: 5, margin: 2, liq: 0.12}];
  const ps = await go("apitrade/positions", {}, "f1");
  const pl = ps.positions.find(x => x.symbol === "LINK/USDT"), pd = ps.positions.find(x => x.symbol === "DOGE/USDT");
  ok(ps.positions.length === 2 && pl.copy === true && pl.chId === CH2 && pl.chName === "Alpha Pro" && pl.sl === 14 && pl.tps.length === 2 && pl.t0 > 0 && near(pl.pnlPct, 33.33, 0.01) && pl.acct === fa && pl.exName === "Binance", "positions: copy row merged");
  ok(pd.copy === false && pd.chName === "" && pd.side === "short" && near(pd.pnlPct, 50, 0.01), "positions: manual position has copy:false");
  env.AT_MOCK_POS = () => { throw new Error("boom"); };
  const pe = await go("apitrade/positions", {}, "f1");
  ok(pe.positions.length === 0 && pe.errors.length === 1 && pe.errors[0].acct === fa && /boom/.test(pe.errors[0].error), "positions: per-account error");
  delete env.AT_MOCK_POS;

  /* history: pnl in $ and % over the margin */
  env.AT_MOCK_SYNC = x => /LINK/.test(x.sym) ? {id: x.id, state: "closed", pnl: 3, exit: 16} : {id: x.id, state: "open"};
  await _syncTrades(env, CTX); delete env.AT_MOCK_SYNC;
  const hh = await go("apitrade/history", {}, "f1"), hi = hh.history[0];
  ok(hi && hi.pnl === 3 && hi.margin === 25 && hi.pnlPct === 12 && hi.chName === "Alpha Pro" && hi.chId === CH2 && hi.exit === 16 && hi.side === "long" && hi.lev === 7 && hi.closed > 0 && typeof hi.why === "string" && hi.entry > 0, "history item has pnlPct, margin, channel");
  ok(hh.stats.pnlPct7 === 12 && hh.stats.pnlPctAll === 12 && hh.stats.pnlAll === 3 && hh.stats.wins === 1, "history stats pnlPct7 / pnlPctAll");
}

console.log(`\nSummary: ${pass} passed, ${fail} failed (of ${pass + fail})`);
process.exit(fail ? 1 : 0);
