/* v8.9 API Trade — copy signal trades onto the user's OWN exchange account (real), with the commission taken from the user's APP wallet.
   Safety model (never weaken):
     - Regular users connect READ + FUTURES only. The server never asks for, stores a working path to, or uses a withdraw permission on a user's key.
     - Commission (default 10% of a 24h cycle's net profit, due at $5) is deducted from the user's APP wallet (funding), never their exchange.
     - "My Accounts" (owner = 1) are the platform owner's own / testing accounts, connected from Admin. They alone allow withdraw, and only to an
       address on the owner's own allowlist (gcfg nt_at_wl). Owner accounts are never charged commission.
     - Every exchange HTTP call egresses through the VPS executor (env.PROXY_URL + HMAC env.PROXY_SECRET) so the exchange IP whitelist is one fixed IP.
   Keys are AES-GCM sealed with the Worker secret API_VAULT_KEY (never in D1 or code). The raw key/secret are only ever sent to the executor.
   Tables: backend/schema_apitrade.sql. Config: gcfg nt_at {on, comm, min, ip}. Owner withdraw allowlist: gcfg nt_at_wl [addresses].
   Routes (user):  apitrade/state, apitrade/connect, apitrade/recheck, apitrade/settings, apitrade/remove, apitrade/positions, apitrade/history
   Routes (admin): admin/apitrade/accounts, admin/apitrade/connect, admin/apitrade/remove, admin/apitrade/balances,
                   admin/apitrade/withdraw (owner-only), admin/apitrade/comm, admin/apitrade/commaction, admin/apitrade/cfg
   Ingest (VPS worker, HMAC): apitrade/ingest  (parsed SignalDTO) — guarded by env.INGEST_SECRET (or env.PROXY_SECRET when not set), not a user route. */
import {seal, unseal} from "./hdw_crypto.js";
import {parseSignal, parseUpdate, validateSignal} from "./at_parser.js";
/* v8.9.1 copy engine: Telegram channel post -> apitrade/tg (or apitrade/ingest) -> parse -> open on every following account through the
   executor (one batch call) -> sync every 2 min (protection after fill, 2nd entry re-size, SL to entry after TP1, realised PnL on close)
   -> 24h commission from the APP wallet (12h grace, then new copies pause; auto-retry every 5 min). Removing an account detaches its copies. */

const now = () => Date.now();
const DAY = 864e5, GRACE_MS = 12 * 3600e3;
const r2 = v => Math.round((+v || 0) * 100) / 100;
const toM = v => Math.round((+v || 0) * 1e6);
const fromM = m => (+m || 0) / 1e6;
const JP = s => { try { return JSON.parse(s); } catch { return null; } };
const gid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
/* v8.9.2 exchanges: rec = Recommended, sup = Supported, other = shown under "Others". pass = the key also has a passphrase. */
export const EXS = {binance: {n: "Binance", tier: "rec"}, bingx: {n: "BingX", tier: "rec"}, bybit: {n: "Bybit", tier: "sup"}, okx: {n: "OKX", tier: "sup", pass: 1},
  bitget: {n: "Bitget", tier: "sup", pass: 1}, gate: {n: "Gate", tier: "other"}, kucoin: {n: "KuCoin", tier: "other", pass: 1}, kraken: {n: "Kraken", tier: "other"},
  htx: {n: "HTX", tier: "other"}, phemex: {n: "Phemex", tier: "other"}};
const exName = id => (EXS[id] && EXS[id].n) || id;
const exList = () => Object.keys(EXS).map(id => ({id, name: EXS[id].n, tier: EXS[id].tier, pass: !!EXS[id].pass}));
let READY = false;

async function ensure(db){
  if (READY) return;
  const sql = `CREATE TABLE IF NOT EXISTS at_acct (id TEXT PRIMARY KEY, uid TEXT NOT NULL, owner INTEGER NOT NULL DEFAULT 0, ex TEXT NOT NULL, label TEXT DEFAULT '', key_enc TEXT NOT NULL, ip TEXT DEFAULT '', perms TEXT DEFAULT '{}', st TEXT NOT NULL DEFAULT 'pending', reason TEXT DEFAULT '', paused INTEGER NOT NULL DEFAULT 0, grace INTEGER NOT NULL DEFAULT 0, act_at INTEGER NOT NULL DEFAULT 0, cyc_at INTEGER NOT NULL DEFAULT 0, pend INTEGER NOT NULL DEFAULT 0, last_bal TEXT DEFAULT '', created INTEGER NOT NULL, t INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0)`;
  await db.batch([
    db.prepare(sql),
    db.prepare("CREATE INDEX IF NOT EXISTS at_acct_uid ON at_acct(uid, deleted)"),
    db.prepare("CREATE INDEX IF NOT EXISTS at_acct_owner ON at_acct(owner, deleted)"),
    db.prepare("CREATE TABLE IF NOT EXISTS at_trade (id TEXT PRIMARY KEY, uid TEXT NOT NULL, acct TEXT NOT NULL, ch TEXT DEFAULT '', sym TEXT NOT NULL, side TEXT NOT NULL, st INTEGER NOT NULL DEFAULT 0, cycle INTEGER NOT NULL DEFAULT 0, pnl INTEGER NOT NULL DEFAULT 0, v TEXT NOT NULL, t0 INTEGER NOT NULL, t INTEGER NOT NULL)"),
    db.prepare("CREATE INDEX IF NOT EXISTS at_trade_acct ON at_trade(acct, st, t)"),
    db.prepare("CREATE INDEX IF NOT EXISTS at_trade_uid ON at_trade(uid, st, t)"),
    db.prepare("CREATE INDEX IF NOT EXISTS at_trade_ch ON at_trade(ch, st, t)"),
    db.prepare("CREATE TABLE IF NOT EXISTS at_set (uid TEXT NOT NULL, ch TEXT NOT NULL DEFAULT '0', v TEXT NOT NULL DEFAULT '{}', t INTEGER NOT NULL, PRIMARY KEY (uid, ch))"),
    db.prepare("CREATE TABLE IF NOT EXISTS at_comm (id INTEGER PRIMARY KEY AUTOINCREMENT, uid TEXT NOT NULL, acct TEXT NOT NULL, cycle INTEGER NOT NULL, net INTEGER NOT NULL DEFAULT 0, share INTEGER NOT NULL DEFAULT 0, taken INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'pending', txid TEXT DEFAULT '', t INTEGER NOT NULL, UNIQUE (acct, cycle))"),
    db.prepare("CREATE INDEX IF NOT EXISTS at_comm_uid ON at_comm(uid, t)"),
    db.prepare("CREATE TABLE IF NOT EXISTS at_sig (id INTEGER PRIMARY KEY AUTOINCREMENT, ch TEXT NOT NULL, msgid INTEGER NOT NULL, kind TEXT NOT NULL, sym TEXT DEFAULT '', side TEXT DEFAULT '', v TEXT NOT NULL DEFAULT '{}', t INTEGER NOT NULL, UNIQUE (ch, msgid))")]);
  try { await db.prepare("ALTER TABLE at_acct ADD COLUMN chk INTEGER NOT NULL DEFAULT 0").run(); } catch {}   /* v8.9.2 last key health check */
  READY = true;
}

/* ---------- config (gcfg nt_at) ---------- */
async function cfg(db){
  let c = {}; try { const r = await db.prepare("SELECT v FROM gcfg WHERE k = 'nt_at'").first(); if (r && r.v) c = JP(r.v) || {}; } catch {}
  const chans = Array.isArray(c.chans) ? c.chans.map(x => ({id: String(x.id || "").trim(), name: String(x.name || "").slice(0, 40), on: x.on === 0 || x.on === false ? 0 : 1})).filter(x => /^-?\d{5,20}$/.test(x.id)).slice(0, 30) : [];
  return {on: c.on ? 1 : 0, comm: c.comm != null && +c.comm >= 0 ? +c.comm : 10, min: c.min != null && +c.min >= 0 ? +c.min : 5, ip: String(c.ip || ""), chans, blk: blkList(c.blk, 100)};
}
/* v8.9.2 symbol blacklist: base coins (BTC, PEPE ...) that are never copied. Admin list = everyone, user list = that user only */
function blkList(v, max){
  const a = Array.isArray(v) ? v : String(v || "").split(/[\s,;]+/);
  return [...new Set(a.map(x => String(x || "").toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/(USDT|USDC|USD|PERP)$/, "")).filter(x => x && x.length <= 15))].slice(0, max);
}
/* channel pictures (data URIs, small) are kept apart from the config so the config stays light */
async function chPics(db){ try { const r = await db.prepare("SELECT v FROM gcfg WHERE k = 'nt_at_chpic'").first(); return (r && JP(r.v)) || {}; } catch { return {}; } }
async function setChPic(db, id, pic){ const m = await chPics(db); if (pic) m[id] = pic; else delete m[id]; await db.prepare("INSERT OR REPLACE INTO gcfg (k, v, t) VALUES ('nt_at_chpic', ?, ?)").bind(JSON.stringify(m), now()).run(); }
const picOk = p => typeof p === "string" && /^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/=]+$/.test(p) && p.length <= 120000;
/* v9 channel profile + shown stats. meta map in gcfg nt_at_chmeta {chId: {bio, verified, wr, roi1, roi7, roi30, lo, hi, realMin}}.
   Admin numbers move a little every UTC day inside [lo, hi]; with >= realMin closed copies in 30 days the stats come from real trades. */
const CMD = {bio: "Futures signals with entry, targets and stop loss.", verified: true, wr: 65, roi1: 0.8, roi7: 6.5, roi30: 21, lo: -1.5, hi: 2.5, realMin: 20};
const MG = "(CASE WHEN json_type(v,'$.alloc') IN ('integer','real') THEN json_extract(v,'$.alloc') ELSE COALESCE(json_extract(v,'$.mu'),0) END)";   /* margin of a trade (v.alloc is the TP split array on new copies, v.mu the margin used) */
async function chMetaMap(db){ try { const r = await db.prepare("SELECT v FROM gcfg WHERE k = 'nt_at_chmeta'").first(); const m = r && JP(r.v); return m && typeof m === "object" ? m : {}; } catch { return {}; } }
const metaOf = (m, id) => Object.assign({}, CMD, (m && m[id]) || {});
function rnd(s, d){ let h = 2166136261; for (const c of s + ":" + d) h = Math.imul(h ^ c.charCodeAt(0), 16777619); h ^= h >>> 15; h = Math.imul(h, 2246822507); h ^= h >>> 13; h = Math.imul(h, 3266489909); h ^= h >>> 16; return (h >>> 0) / 4294967296; }
/* v9.1 closed copies per channel are cached for a minute (the Channels tab refreshes often; D1 free plan reads) */
const CH_ROWS = new Map();
/* v9.2 channel stats are summed in SQL (one row per day + totals), so a busy channel never loads thousands of rows into the Worker */
async function chAgg(db, id, t){
  const day = Math.floor(t / DAY), sub = `SELECT t, pnl, ${MG} m FROM at_trade WHERE ch = ? AND st = 1 AND t > ?`;
  const [tot, days] = await db.batch([
    db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(CASE WHEN pnl > 0 THEN 1 ELSE 0 END),0) w,
      COALESCE(SUM(CASE WHEN t > ? THEN pnl ELSE 0 END),0) p1, COALESCE(SUM(CASE WHEN t > ? THEN m ELSE 0 END),0) m1,
      COALESCE(SUM(CASE WHEN t > ? THEN pnl ELSE 0 END),0) p7, COALESCE(SUM(CASE WHEN t > ? THEN m ELSE 0 END),0) m7,
      COALESCE(SUM(pnl),0) p30, COALESCE(SUM(m),0) m30 FROM (${sub}) WHERE m > 0`).bind(t - DAY, t - DAY, t - 7 * DAY, t - 7 * DAY, id, t - 30 * DAY),
    db.prepare(`SELECT ? - (t / ${DAY}) i, SUM(pnl) p, SUM(m) m FROM (${sub}) WHERE m > 0 GROUP BY t / ${DAY}`).bind(day, id, t - 30 * DAY)]);
  return {tot: (tot.results && tot.results[0]) || {n: 0}, days: days.results || []};
}
async function chRows(db, id, t){
  const c = CH_ROWS.get(id); if (c && t - c.t < 60e3 && t >= c.t) return c.rows;
  const rows = await chAgg(db, id, t);
  if (CH_ROWS.size > 200) CH_ROWS.clear(); CH_ROWS.set(id, {t, rows}); return rows;
}
async function chStats(db, id, meta, t, cached){
  const live = !!cached && !(globalThis.process && process.env && process.env.AT_NOCACHE); t = t || now(); meta = meta || CMD;
  const ag = live ? await chRows(db, id, t) : await chAgg(db, id, t), T = ag.tot, n = +T.n || 0, day = Math.floor(t / DAY);
  if (n >= meta.realMin){
    const roi = (p, m) => (+m > 0 ? r2(fromM(p) / m * 100) : 0);
    const P = Array(30).fill(0), M = Array(30).fill(0); for (const r of ag.days){ const i = +r.i; if (i >= 0 && i < 30){ P[i] += fromM(r.p); M[i] += +r.m || 0; } }
    let c = 0; const spark = []; for (let i = 29; i >= 0; i--){ c += M[i] > 0 ? P[i] / M[i] * 100 : 0; spark.push(r2(c)); }
    return {wr: r2((+T.w || 0) / n * 100), roi1: roi(T.p1, T.m1), roi7: roi(T.p7, T.m7), roi30: roi(T.p30, T.m30), spark, real: true, n};
  }
  const d = k => meta.lo + rnd(id, k) * (meta.hi - meta.lo), dt = d(day), roi30 = meta.roi30 + dt;
  const cum = []; let c = 0; for (let k = day - 29; k <= day; k++){ c += d(k); cum.push(c); }
  const spark = cum.map((x, i) => r2(roi30 * (i + 1) / 30 + x - cum[29] * (i + 1) / 30));
  return {wr: r2(Math.max(0, Math.min(100, meta.wr + dt * 0.5))), roi1: r2(meta.roi1 + dt * 0.2), roi7: r2(meta.roi7 + dt * 0.6), roi30: r2(roi30), spark, real: false, n};
}
/* the user's per-channel copy rows (at_set ch != '0'): {chId: {...sanitized settings, on, amt}} */
async function follows(db, uid){
  const out = {}; for (const r of (await db.prepare("SELECT ch, v FROM at_set WHERE uid = ? AND ch != '0'").bind(uid).all()).results){ const v = JP(r.v) || {}; out[r.ch] = Object.assign(sanitizeSettings(v), {on: v.on === 1 || v.on === true ? 1 : 0, amt: +v.amt || sanitizeSettings(v).size}); }
  return out;
}
/* Telegram: channel title + small photo as a data URI (the file URL carries the bot token, so it never reaches the browser) */
export async function fetchChan(env, id){
  if (!env.AT_BOT_TOKEN) throw new Error("Set the Worker secret AT_BOT_TOKEN first.");
  const base = `https://api.telegram.org/bot${env.AT_BOT_TOKEN}`;
  const j = await (await fetch(`${base}/getChat`, {method: "POST", headers: {"content-type": "application/json"}, body: JSON.stringify({chat_id: id})})).json().catch(() => ({}));
  if (!j.ok) throw new Error("Telegram: " + (j.description || "the bot can't see this channel (add the bot as an admin first)"));
  const out = {title: String(j.result.title || "").slice(0, 40), pic: ""};
  const fid = j.result.photo && j.result.photo.small_file_id;
  if (fid){ try {
    const f = await (await fetch(`${base}/getFile`, {method: "POST", headers: {"content-type": "application/json"}, body: JSON.stringify({file_id: fid})})).json();
    if (f.ok && f.result.file_path){ const b = new Uint8Array(await (await fetch(`https://api.telegram.org/file/bot${env.AT_BOT_TOKEN}/${f.result.file_path}`)).arrayBuffer());
      if (b.length < 85000){ let s = ""; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); out.pic = "data:image/jpeg;base64," + btoa(s); } }
  } catch {} }
  return out;
}
export {cfg as atCfg, saveCfg as atSaveCfg, ensure as atEnsure, chPics as atChPics, setChPic as atSetChPic};
async function ucomm(db){ try { const r = await db.prepare("SELECT v FROM gcfg WHERE k = 'nt_at_ucomm'").first(); return (r && JP(r.v)) || {}; } catch { return {}; } }
const throttle = async (db, key, ms) => { try { const t = now(), r = await db.prepare("INSERT INTO attempts (key, n, t) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET n = CASE WHEN ? - t >= ? THEN 1 ELSE n + 1 END, t = CASE WHEN ? - t >= ? THEN ? ELSE t END RETURNING n").bind(key, t, t, ms, t, ms, t).first(); return !r || r.n <= 1; } catch { return true; } };   /* true = first time in this window */
async function saveCfg(db, c){ await db.prepare("INSERT OR REPLACE INTO gcfg (k, v, t) VALUES ('nt_at', ?, ?)").bind(JSON.stringify(c), now()).run(); }
async function wlFull(db){ try { const r = await db.prepare("SELECT v FROM gcfg WHERE k = 'nt_at_wl'").first(); const a = r ? JP(r.v) : null; return Array.isArray(a) ? a.map(x => typeof x === "string" ? {addr: x, note: ""} : {addr: String(x.addr || ""), note: String(x.note || ""), coin: x.coin || "", network: x.network || ""}).filter(x => x.addr) : []; } catch { return []; } }
async function wlAddrs(db){ try { const r = await db.prepare("SELECT v FROM gcfg WHERE k = 'nt_at_wl'").first(); const a = r ? JP(r.v) : null; return Array.isArray(a) ? a.map(x => String(x.addr || x).trim()).filter(Boolean) : []; } catch { return []; } }

/* ---------- vault ---------- */
async function vaultEnc(env, obj){
  if (!env.API_VAULT_KEY || String(env.API_VAULT_KEY).length < 32) throw new Error("API_VAULT_KEY secret is not set on the server");
  return JSON.stringify(await seal(env.API_VAULT_KEY, "at", JSON.stringify(obj)));
}
async function vaultDec(env, s){
  if (!env.API_VAULT_KEY) throw new Error("API_VAULT_KEY secret is not set on the server");
  return JP(await unseal(env.API_VAULT_KEY, "at", JP(s)));
}

/* ---------- executor (VPS, ccxt). All real exchange I/O goes here through the fixed egress IP. ----------
   Mock mode (env.AT_MOCK) returns deterministic data so the app and tests run without the VPS. */
async function exec(env, action, params){
  if (env.AT_MOCK) return mockExec(action, params, env);
  if (!env.PROXY_URL || !env.PROXY_SECRET) { const e = new Error("exchange connection is not set up on the server yet"); e.code = "noproxy"; throw e; }
  /* v9.3 the exchange keys travel in this call: only over https */
  if (!/^https:\/\//i.test(String(env.PROXY_URL))) { const e = new Error("PROXY_URL must be https"); e.code = "proxy"; throw e; }
  /* v9.3 nonce: a random id per command, so the executor refuses a replayed (copied) command */
  const nonce = [...crypto.getRandomValues(new Uint8Array(16))].map(x => x.toString(16).padStart(2, "0")).join("");
  const body = JSON.stringify({action, params, t: now(), nonce});
  const sig = await hmac(env.PROXY_SECRET, body);
  let r;
  try {
    r = await fetch(env.PROXY_URL.replace(/\/$/, "") + "/exec", {method: "POST", headers: {"content-type": "application/json", "x-sig": sig}, body});
  } catch { const e = new Error("the exchange could not be reached right now"); e.code = "proxy"; throw e; }
  const out = await r.json().catch(() => ({}));
  if (!r.ok || out.error) { const e = new Error(String(out.error || "exchange error")); e.code = out.code || "ex"; e.reason = out.reason; throw e; }
  return out;
}
async function hmac(secret, msg){
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), {name: "HMAC", hash: "SHA-256"}, false, ["sign"]);
  const s = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(msg));
  return [...new Uint8Array(s)].map(x => x.toString(16).padStart(2, "0")).join("");
}
/* v9 the Futures balance must always be there after connect / recheck: ask "balances" when validate did not return it */
async function balOf(env, creds, bal){
  if (bal && bal.futures != null) return bal;
  try { const r = await exec(env, "balances", creds); return Object.assign({}, bal || {}, r.bal || {}); } catch { return bal || {}; }
}
function mockExec(action, p, env){
  if (action === "open_batch") return {results: (p.jobs || []).map(j => env.AT_MOCK_OPEN ? env.AT_MOCK_OPEN(j) : ({ok: true, qty: j.size && j.size.mode === "fixed" && j.lev ? j.size.val * j.lev / ((j.entries.find(e => e.px > 0) || {}).px || 100) : 1, entry: (j.entries.find(e => e.px > 0) || {}).px || 100, filled: j.entryMode === "market", orders: {entry: ["m" + gid()]}, sl: j.sl}))};
  if (action === "close_batch") return {results: (p.jobs || []).map(() => ({ok: true}))};
  if (action === "sync_batch") return {results: (p.jobs || []).map(j => ({acct: j.acct, trades: j.trades.map(t => env.AT_MOCK_SYNC ? env.AT_MOCK_SYNC(t) : {id: t.id, state: "open"})}))};
  if (action === "validate") return {perms: {read: true, futures: true, withdraw: !!p.wantWithdraw || !!(env && env.AT_MOCK_WD), transfer: true, ip: true, wl: !!p.wantWl}, bal: {futures: 1000, spot: 0, funding: 0},
    wlAddrs: p.wantWl ? [{addr: "0xMOCKWL000000000000000000000000000000001", coin: "USDT", network: "BSC", note: "mock"}] : undefined};
  if (action === "wl_list") return {supported: true, addrs: [{addr: "0xMOCKWL000000000000000000000000000000001", coin: "USDT", network: "BSC", note: "mock"}]};
  if (action === "detail") return {equity: 1000, bal: {futures: 1000, spot: 0, funding: 0}, assets: [{coin: "USDT", total: 1000, free: 900, wallet: "futures"}], positions: [], openOrders: 0, trades: [], errors: []};
  if (action === "balances") return {bal: {futures: 1000, spot: 0, funding: 0}};
  if (action === "positions") return {positions: env && env.AT_MOCK_POS ? env.AT_MOCK_POS(p) : []};
  if (action === "order") return {ok: true, orderId: "mock" + gid(), entry: p.price || 100};
  if (action === "close") return {ok: true, pnl: 0};
  if (action === "transfer") return {ok: true};
  if (action === "withdraw") return {ok: true, txid: "0xmock" + gid()};
  return {ok: true};
}

/* ---------- validate a connect ---------- */
const PERM_LABEL = {read: "Read", futures: "Futures trading", transfer: "Universal Transfer", withdraw: "Withdraw", ip: "IP whitelist", wl: "Withdraw address whitelist", nowd: "Withdraw must be OFF on this key", ipwrong: "The key's IP whitelist must include the server IP"};
function checkPerms(perms, owner){
  const miss = ["read", "futures"].filter(k => !perms[k]);   /* both require read+futures; withdraw is NEVER required for a user */
  if (!owner && perms.withdraw === true) miss.push("nowd");   /* v8.9.1: a user key with Withdraw ON is refused (safer for the user). null = the exchange can't tell */
  if (perms.ipOk === false) miss.push("ipwrong");             /* v8.9.2: an IP list is set on the key but our IP is not in it */
  return {ok: miss.length === 0, miss, perms};
}
const safeEq = (a, b) => { a = String(a || ""); b = String(b || ""); if (!a || a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };

/* ---------- trading plan helpers (pure; port of the bot's rules) ---------- */
export function tpAlloc(mode, n, book){
  if (n <= 0) return [];
  if (n === 1) return [1];
  if (mode === "smart") return [0.5].concat(Array(n - 1).fill(0.5 / (n - 1)));
  if (mode === "tp1_all") return [1].concat(Array(n - 1).fill(0));
  if (mode === "tp1_30") return [0.3].concat(Array(n - 1).fill(0.7 / (n - 1)));
  if (mode === "signal" && book){ const f = book / 100; return [f].concat(Array(n - 1).fill((1 - f) / (n - 1))); }
  return Array(n).fill(1 / n);   /* even (and custom without a list) */
}
export function entrySplit(mode, entry, second){
  if (mode === "market" || !(entry > 0)) return [{px: null, share: 1}];
  if (mode === "even" && second > 0 && Math.abs(second - entry) > 1e-12) return [{px: entry, share: 0.5}, {px: second, share: 0.5}];
  return [{px: entry, share: 1}];
}
export function resolveSl(s, side, entry, sigSl){
  if (s.sl === "off") return null;
  if (s.sl === "signal" && sigSl > 0) return sigSl;
  if (!(entry > 0)) return null;   /* market entry: the executor applies slPct to the fill price */
  const p = s.slPct / 100; return side === "long" ? entry * (1 - p) : entry * (1 + p);
}

export function routes(R, ctx){
  const {E, limit, move, balances, alert} = ctx;
  const clean = s => String(s || "").replace(/[\s​-‏]/g, "");
  const acctOut = (a, full) => ({id: a.id, ex: a.ex, exName: exName(a.ex), owner: !!a.owner, label: a.label || "",
    st: a.st, reason: a.reason || "", perms: JP(a.perms) || {}, ip: a.ip || "", paused: !!a.paused, hold: a.paused === 2,
    active: a.act_at > 0, pending: r2(fromM(a.pend)), bal: a.last_bal ? JP(a.last_bal) : null, t: a.t,
    key: full ? undefined : null});
  const mustCfgOn = async db => { const c = await cfg(db); if (!c.on) throw new E("API Trade is turned off right now.", 403); return c; };

  async function doConnect(db, env, me, body, owner){
    await ensure(db); const c = await cfg(db);
    const ex = String(body.ex || "").toLowerCase();
    if (!EXS[ex]) throw new E("Choose an exchange from the list.");
    const key = clean(body.key), secret = clean(body.secret), pass = String(body.pass || "").trim();
    if (!/^[A-Za-z0-9_\-+/=]{8,256}$/.test(key)) throw new E("API Key format is wrong. It should be one line of letters and numbers (no spaces).");
    if (!/^[A-Za-z0-9_\-+/=]{8,512}$/.test(secret)) throw new E("Secret Key format is wrong.");
    if (EXS[ex].pass && (!pass || pass.length > 64)) throw new E(`${EXS[ex].n} keys also have a Passphrase. Enter the Passphrase you set when you created the key.`);
    if (secret === key) throw new E("The Secret Key is the same as the API Key. Please send the Secret Key, not the API Key.");
    /* slot limit: regular users max 2 */
    if (!owner){
      const n = (await db.prepare("SELECT COUNT(*) n FROM at_acct WHERE uid = ? AND owner = 0 AND deleted = 0").bind(me.id).first()).n;
      if (n >= 2) throw new E("You already have 2 accounts connected (maximum).");
    }
    const ip = c.ip || "";
    let v; try { v = await exec(env, "validate", {ex, key, secret, pass: EXS[ex].pass ? pass : undefined, ip, wantWithdraw: owner, wantWl: owner}); }
    catch (e) { throw new E(e.code === "noproxy" ? (me.role === "admin" ? "Exchange connection is not set up on the server yet. Add the VPS executor (PROXY_URL / PROXY_SECRET), then try again." : "Connecting an exchange is not available right now. Please try again later.") : "Connection failed: " + e.message); }
    v.bal = await balOf(env, {ex, key, secret, pass: EXS[ex].pass ? pass : undefined, ip}, v.bal);
    const chk = checkPerms(v.perms || {}, owner);
    const enc = await vaultEnc(env, {key, secret, pass: pass || undefined});
    const id = gid(), t = now();
    await db.prepare("INSERT INTO at_acct (id, uid, owner, ex, label, key_enc, ip, perms, st, reason, last_bal, created, t) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .bind(id, me.id, owner ? 1 : 0, ex, String(body.label || "").slice(0, 40), enc, ip, JSON.stringify(v.perms || {}), chk.ok ? "ok" : "bad", chk.ok ? "" : "Missing: " + chk.miss.map(k => PERM_LABEL[k]).join(", "), JSON.stringify(v.bal || {}), t, t).run();
    return {id, ok: chk.ok, miss: chk.miss.map(k => ({k, label: PERM_LABEL[k]})), ip, bal: v.bal || {}, wdUnknown: !owner && v.perms && v.perms.withdraw == null,
      wlFound: owner && Array.isArray(v.wlAddrs) ? v.wlAddrs.slice(0, 30) : undefined};
  }

  async function recheck(db, env, a){
    const dec = await vaultDec(env, a.key_enc);
    const v = await exec(env, "validate", {ex: a.ex, key: dec.key, secret: dec.secret, pass: dec.pass, ip: a.ip, wantWithdraw: !!a.owner, wantWl: !!a.owner});
    v.bal = await balOf(env, {ex: a.ex, key: dec.key, secret: dec.secret, pass: dec.pass, ip: a.ip}, v.bal);
    const chk = checkPerms(v.perms || {}, !!a.owner);
    await db.prepare("UPDATE at_acct SET perms = ?, st = ?, reason = ?, last_bal = ?, t = ? WHERE id = ?")
      .bind(JSON.stringify(v.perms || {}), chk.ok ? "ok" : "bad", chk.ok ? "" : "Missing: " + chk.miss.map(k => PERM_LABEL[k]).join(", "), JSON.stringify(v.bal || {}), now(), a.id).run();
    return {ok: chk.ok, miss: chk.miss.map(k => ({k, label: PERM_LABEL[k]})), perms: v.perms || {}, bal: v.bal || {}};
  }
  const getAcct = async (db, me, id, ownerCtx) => {
    const a = await db.prepare("SELECT * FROM at_acct WHERE id = ? AND deleted = 0").bind(String(id || "")).first();
    if (!a) throw new E("Account not found.", 404);
    if (ownerCtx){ if (!a.owner && me.role !== "admin") throw new E("Not allowed", 403); }
    else if (a.uid !== me.id) throw new E("Not allowed", 403);
    return a;
  };

  /* ---------------- user routes ---------------- */
  R["apitrade/state"] = async ({db, me, env}) => {
    await ensure(db); const c = await cfg(db);
    /* v8.9.2 OFF still returns the user's own data: the new screens show with a "turned off" note (connect / recheck stay blocked) */
    const accts = (await db.prepare("SELECT * FROM at_acct WHERE uid = ? AND owner = 0 AND deleted = 0 ORDER BY created").bind(me.id).all()).results;
    const set = await db.prepare("SELECT v FROM at_set WHERE uid = ? AND ch = '0'").bind(me.id).first();
    const open = (await db.prepare("SELECT v FROM at_trade WHERE uid = ? AND st = 0 ORDER BY t DESC LIMIT 50").bind(me.id).all()).results.map(r => JP(r.v));
    /* pending includes removed accounts: a profit share still owed does not disappear with the key */
    const pr = await db.prepare("SELECT COALESCE(SUM(pend),0) p, MAX(grace) g, MAX(CASE WHEN paused = 2 THEN 1 ELSE 0 END) hold FROM at_acct WHERE uid = ? AND owner = 0").bind(me.id).first();
    const pics = await chPics(db), mm = await chMetaMap(db), t = now(), fl = await follows(db, me.id);
    const chans = await Promise.all(c.chans.filter(x => x.on !== 0).map(async x => { const m = metaOf(mm, x.id); return {id: x.id, name: x.name, pic: pics[x.id] || "", bio: m.bio, verified: !!m.verified, stats: await chStats(db, x.id, m, t, 1)}; }));
    return {on: c.on ? 1 : 0, comm: c.comm, min: c.min, ip: c.ip, exs: exList(), chans, follows: fl, accounts: accts.map(a => acctOut(a)), settings: set ? sanitizeSettings(JP(set.v) || {}) : {}, open,
      pending: r2(fromM(pr.p)), graceUntil: pr.g > now() ? pr.g : 0, onHold: !!pr.hold};
  };
  R["apitrade/connect"] = async ({db, body, me, env}) => {
    await mustCfgOn(db); await limit(db, "atcon:" + me.id, 12, 3600e3);
    if (!env.API_VAULT_KEY) throw new E("The server secret API_VAULT_KEY is not set, so keys can't be stored safely. Run setup, then try again.", 503);
    return await doConnect(db, env, me, body, false);
  };
  R["apitrade/recheck"] = async ({db, body, me, env}) => { await mustCfgOn(db); const a = await getAcct(db, me, body.acct); await limit(db, "atrc:" + me.id, 20, 3600e3); return await recheck(db, env, a); };
  R["apitrade/settings"] = async ({db, body, me}) => {
    await ensure(db); const patch = (body.patch && typeof body.patch === "object" && !Array.isArray(body.patch)) ? body.patch : {};
    const cur = JP((await db.prepare("SELECT v FROM at_set WHERE uid = ? AND ch = '0'").bind(me.id).first() || {}).v) || {};
    const v = sanitizeSettings(Object.assign(cur, patch));
    await db.prepare("INSERT OR REPLACE INTO at_set (uid, ch, v, t) VALUES (?, '0', ?, ?)").bind(me.id, JSON.stringify(v), now()).run();
    return {settings: v};
  };
  /* v8.9.2 pause / resume copying on one account without removing the key (a hold for an unpaid share can't be lifted here) */
  R["apitrade/pause"] = async ({db, body, me}) => {
    await ensure(db); const a = await getAcct(db, me, body.acct);
    if (a.paused === 2 && body.on) throw new E("Copying is on hold until the profit share is paid. Add USDT to your Funding wallet.", 403);
    if (a.paused === 3 && body.on) throw new E("The admin paused this account. Contact support.", 403);
    await db.prepare("UPDATE at_acct SET paused = ?, t = ? WHERE id = ? AND paused IN (0, 1)").bind(body.on ? 0 : 1, now(), a.id).run();
    return {ok: 1, paused: !body.on};
  };
  /* revoke: the key is wiped at once; open copies stay on the exchange but are no longer managed (detached, st 3) */
  const removeAcct = (db, a) => db.batch([
    db.prepare("UPDATE at_acct SET deleted = 1, paused = 1, key_enc = '', t = ? WHERE id = ?").bind(now(), a.id),
    db.prepare("UPDATE at_trade SET st = 3, t = ? WHERE acct = ? AND st = 0").bind(now(), a.id)]);
  R["apitrade/remove"] = async ({db, body, me, env}) => {
    await ensure(db); const a = await getAcct(db, me, body.acct);
    /* v9.1 removing an exchange account needs the 6-digit Fund Password (js/cloud.js asks on 428) */
    if (ctx.needFundPass && !env.AT_MOCK) await ctx.needFundPass(db, me.id, body.fundpass, "remove this exchange account");
    await removeAcct(db, a);
    return {ok: 1};
  };
  /* v9 positions of all the user's connected exchanges, merged with the open copy rows (copy:true = opened by a channel copy) */
  const symKey = x => String(x || "").toUpperCase().split(":")[0].replace(/[^A-Z0-9]/g, "");
  R["apitrade/positions"] = async ({db, body, me, env}) => {
    await ensure(db); await limit(db, "atpos:" + me.id, 30, 60e3);
    const list = body.acct ? [await getAcct(db, me, body.acct)] : (await db.prepare("SELECT * FROM at_acct WHERE uid = ? AND owner = 0 AND deleted = 0 AND st = 'ok' ORDER BY created LIMIT 5").bind(me.id).all()).results;
    const open = (await db.prepare("SELECT acct, sym, t0, v FROM at_trade WHERE uid = ? AND st = 0").bind(me.id).all()).results;
    const positions = [], errors = [];
    await Promise.all(list.map(async a => {
      try {
        const dec = await vaultDec(env, a.key_enc), v = await exec(env, "positions", {ex: a.ex, key: dec.key, secret: dec.secret, pass: dec.pass, ip: a.ip});
        for (const p of v.positions || []){
          const k = symKey(p.symbol), row = open.find(r => r.acct === a.id && [r.sym, (JP(r.v) || {}).sym, (JP(r.v) || {}).symbol].some(x => symKey(x) === k)), tv = row ? JP(row.v) || {} : null;
          const margin = r2(+p.margin), pnl = r2(+p.pnl);
          positions.push({acct: a.id, ex: a.ex, exName: exName(a.ex), symbol: String(p.symbol || "").split(":")[0], side: String(p.side || "").toLowerCase(), lev: +p.lev || 0, qty: +p.qty || +p.contracts || 0, entry: +p.entry || 0, mark: +p.mark || 0,
            margin, pnl, pnlPct: margin > 0 ? r2(pnl / margin * 100) : 0, liq: +p.liq || 0, sl: tv ? tv.sl || 0 : +p.sl || 0, tps: tv ? tv.tps || [] : Array.isArray(p.tps) ? p.tps : [], chName: tv ? tv.chName || "" : "", chId: tv ? tv.ch || "" : "", t0: tv ? row.t0 : 0, copy: !!tv});
        }
      } catch (e) { errors.push({acct: a.id, exName: exName(a.ex), error: String(e.message || "error").slice(0, 160)}); }
    }));
    return {positions, errors};
  };
  R["apitrade/history"] = async ({db, me}) => {
    await ensure(db);
    const h = (await db.prepare("SELECT v, pnl FROM at_trade WHERE uid = ? AND st = 1 ORDER BY t DESC LIMIT 100").bind(me.id).all()).results.map(r => {
      const v = JP(r.v) || {}, al = Array.isArray(v.alloc) ? 0 : +v.alloc || 0, margin = al > 0 ? al : +v.mu || 0, pnl = r2(fromM(r.pnl));
      return Object.assign(v, {pnl, margin: r2(margin), pnlPct: margin > 0 ? r2(pnl / margin * 100) : 0, chName: v.chName || "", chId: v.ch || "", entry: v.entry || 0, exit: v.exit || 0, side: v.side || "", lev: v.lev || 0, closed: v.closed || 0, why: v.why || ""});
    });
    const comm = (await db.prepare("SELECT acct, cycle, net, share, taken, status, txid, t FROM at_comm WHERE uid = ? ORDER BY t DESC LIMIT 60").bind(me.id).all()).results
      .map(r => ({cycle: r.cycle, net: r2(fromM(r.net)), share: r2(fromM(r.share)), taken: r2(fromM(r.taken)), status: r.status, txid: r.txid, t: r.t}));
    /* v8.9.2 PnL summary (closed copies); v9 adds the % over the margin used */
    const t = now(), sum = (await db.prepare(`SELECT COALESCE(SUM(CASE WHEN t > ? THEN pnl END),0) d1, COALESCE(SUM(CASE WHEN t > ? THEN pnl END),0) d7, COALESCE(SUM(pnl),0) a, SUM(CASE WHEN pnl > 0 THEN 1 ELSE 0 END) w, SUM(CASE WHEN pnl < 0 THEN 1 ELSE 0 END) l, COUNT(*) n,
      COALESCE(SUM(CASE WHEN m > 0 AND t > ? THEN pnl END),0) p7, COALESCE(SUM(CASE WHEN m > 0 AND t > ? THEN m END),0) m7, COALESCE(SUM(CASE WHEN m > 0 THEN pnl END),0) pa, COALESCE(SUM(m),0) ma
      FROM (SELECT t, pnl, ${MG} m FROM at_trade WHERE uid = ? AND st = 1)`).bind(t - DAY, t - 7 * DAY, t - 7 * DAY, t - 7 * DAY, me.id).first()) || {};
    return {history: h, commissions: comm, stats: {pnl24: r2(fromM(sum.d1)), pnl7: r2(fromM(sum.d7)), pnlAll: r2(fromM(sum.a)), pnlPct7: sum.m7 > 0 ? r2(fromM(sum.p7) / sum.m7 * 100) : 0, pnlPctAll: sum.ma > 0 ? r2(fromM(sum.pa) / sum.ma * 100) : 0, wins: sum.w || 0, losses: sum.l || 0, trades: sum.n || 0}};
  };
  /* v8.9.2 live channels: name, picture and the latest signals of each channel the copy engine follows. v9: bio, verified, stats, following */
  R["apitrade/channels"] = async ({db, me}) => {
    await ensure(db); const c = await cfg(db), pics = await chPics(db), mm = await chMetaMap(db), t = now(), fl = await follows(db, me.id);
    const rows = (await db.prepare("SELECT ch, kind, sym, side, v, t FROM at_sig WHERE kind IN ('signal','close','cancel','tp1','tp2','tp3','tp4','sl') ORDER BY id DESC LIMIT 120").all()).results;
    return {on: c.on ? 1 : 0, chans: await Promise.all(c.chans.filter(x => x.on !== 0).map(async x => { const m = metaOf(mm, x.id); return {id: x.id, name: x.name, bio: m.bio, pic: pics[x.id] || "", verified: !!m.verified, stats: await chStats(db, x.id, m, t, 1), following: !!(fl[x.id] && fl[x.id].on), posts: rows.filter(r => r.ch === x.id).slice(0, 10).map(r => {
      const v = JP(r.v) || {}, g = v.sig || {};
      return {kind: r.kind, sym: r.sym, side: r.side, t: r.t, entry: g.entry || 0, sl: g.stop_loss || 0, tps: (g.targets || []).slice(0, 6), lev: g.leverage || 0};
    })}; }))};
  };
  /* v9 copy one channel with its own amount + advanced settings (at_set row ch = channel id). on:false keeps the settings (on:0) */
  R["apitrade/follow"] = async ({db, body, me}) => {
    await ensure(db); const ch = String(body.ch || "").trim(); if (!/^-?\d{5,20}$/.test(ch)) throw new E("Unknown channel.");
    await limit(db, "atfol:" + me.id, 60, 3600e3);
    const row = await db.prepare("SELECT v FROM at_set WHERE uid = ? AND ch = ?").bind(me.id, ch).first(), cur = row ? JP(row.v) || {} : null;
    if (body.on){
      const c = await mustCfgOn(db); if (!c.chans.some(x => x.id === ch && x.on !== 0)) throw new E("This channel is not available.", 404);
      const s = body.settings && typeof body.settings === "object" && !Array.isArray(body.settings) ? body.settings : {}, amt = +s.amt;
      if (!(amt >= 1 && amt <= 100000)) throw new E("Enter an amount per trade between 1 and 100000 USDT.");
      const v = Object.assign(sanitizeSettings(Object.assign({}, s, {sizeMode: "fixed", size: amt, chans: []})), {on: 1, amt});
      await db.prepare("INSERT OR REPLACE INTO at_set (uid, ch, v, t) VALUES (?, ?, ?, ?)").bind(me.id, ch, JSON.stringify(v), now()).run();
    } else if (cur) await db.prepare("UPDATE at_set SET v = ?, t = ? WHERE uid = ? AND ch = ?").bind(JSON.stringify(Object.assign(cur, {on: 0})), now(), me.id, ch).run();
    return {follows: await follows(db, me.id)};
  };

  /* ---------------- admin routes ---------------- */
  const adm = me => { if (me.role !== "admin") throw new E("Not allowed", 403); };
  R["admin/apitrade/cfg"] = async ({db, body, me, env}) => {
    adm(me); await ensure(db);
    if (body.set){ const c = await cfg(db); const n = {on: body.set.on != null ? (body.set.on ? 1 : 0) : c.on, comm: body.set.comm != null ? Math.max(0, Math.min(90, +body.set.comm || 0)) : c.comm, min: body.set.min != null ? Math.max(0, +body.set.min || 0) : c.min, ip: body.set.ip != null ? String(body.set.ip).slice(0, 64) : c.ip,
      chans: Array.isArray(body.set.chans) ? body.set.chans : c.chans, blk: body.set.blk != null ? blkList(body.set.blk, 100) : c.blk}; await saveCfg(db, n); return {cfg: await cfg(db)}; }
    if (body.wl != null && Array.isArray(body.wl)){ const list = body.wl.map(x => ({addr: String(x.addr || x).trim().slice(0, 120), note: String(x.note || "").slice(0, 40), coin: String(x.coin || "").slice(0, 12), network: String(x.network || "").slice(0, 20)})).filter(x => x.addr).slice(0, 40); await db.prepare("INSERT OR REPLACE INTO gcfg (k, v, t) VALUES ('nt_at_wl', ?, ?)").bind(JSON.stringify(list), now()).run(); return {wl: list.map(x => x.addr)}; }
    const sig = (await db.prepare("SELECT ch, kind, sym, side, t FROM at_sig ORDER BY id DESC LIMIT 15").all()).results;
    return {cfg: await cfg(db), pics: await chPics(db), exs: exList(), wl: await wlAddrs(db), wlFull: await wlFull(db), proxy: !!(env && env.PROXY_URL && env.PROXY_SECRET), vault: !!(env && env.API_VAULT_KEY), tg: !!(env && env.AT_BOT_TOKEN && env.AT_TG_SECRET), signals: sig};
  };
  /* connect the Telegram bot webhook: channel posts -> https://<this host>/api/apitrade/tg (secret header AT_TG_SECRET) */
  R["admin/apitrade/tgsetup"] = async ({db, body, me, env, req}) => {
    adm(me);
    if (!env.AT_BOT_TOKEN || !env.AT_TG_SECRET) throw new E("Set the Worker secrets AT_BOT_TOKEN and AT_TG_SECRET first.", 503);
    const host = new URL(req.url).host, url = `https://${host}/api/apitrade/tg`, base = `https://api.telegram.org/bot${env.AT_BOT_TOKEN}`;
    const tg = async (m, p) => { const r = await fetch(`${base}/${m}`, {method: "POST", headers: {"content-type": "application/json"}, body: JSON.stringify(p || {})}); const j = await r.json().catch(() => ({})); if (!j.ok) throw new E("Telegram: " + (j.description || "request failed")); return j.result; };
    const bot = await tg("getMe");
    if (!body.check){
      await tg("setWebhook", {url, secret_token: env.AT_TG_SECRET, allowed_updates: ["channel_post", "edited_channel_post", "message", "callback_query", "my_chat_member"], drop_pending_updates: true});
      /* v8.9.2 the bot's command menu (admin chats only answer after linking) + the admin panel address for the "Open panel" button */
      try { await tg("setMyCommands", {commands: [["menu", "Admin menu"], ["stats", "Today at a glance"], ["users", "Users, top balances, search"], ["signups", "New sign-ups"], ["logins", "Latest logins"], ["deposits", "Latest deposits"], ["withdrawals", "Pending withdrawals"], ["wallets", "Wallet totals"], ["trades", "API Trade copies"], ["accounts", "Exchange accounts"], ["channels", "Signal channels"], ["due", "Profit share due"], ["errors", "App errors"], ["tickets", "Support tickets"], ["report", "Last 7 days"], ["onoff", "API Trade on / off"], ["help", "All commands"]].map(([command, description]) => ({command, description}))}); } catch {}
      try { const base = host.replace(/^api\./, ""); const r = await db.prepare("SELECT v FROM gcfg WHERE k = 'nt_at_tgadm'").first(); const st = (r && JP(r.v)) || {}; st.panel = `https://admin.${base}/`; st.bot = bot.username; await db.prepare("INSERT OR REPLACE INTO gcfg (k, v, t) VALUES ('nt_at_tgadm', ?, ?)").bind(JSON.stringify(st), now()).run(); } catch {}
    }
    const info = await tg("getWebhookInfo");
    return {ok: 1, bot: bot.username, url: info.url || "", pending: info.pending_update_count || 0, lastError: info.last_error_message || ""};
  };
  /* try a post through the parser without trading (admin preview) */
  R["admin/apitrade/parse"] = async ({body, me}) => { adm(me); const text = String(body.text || "").slice(0, 4000); const sig = parseSignal(text); return {sig, problems: sig ? validateSignal(sig) : [], update: sig ? null : parseUpdate(text)}; };
  R["admin/apitrade/accounts"] = async ({db, me}) => {
    adm(me); await ensure(db);
    const all = (await db.prepare("SELECT * FROM at_acct WHERE deleted = 0 ORDER BY owner DESC, created").all()).results;
    return {owner: all.filter(a => a.owner).map(a => acctOut(a)), users: all.filter(a => !a.owner).map(a => Object.assign(acctOut(a), {uid: a.uid}))};
  };
  R["admin/apitrade/connect"] = async ({db, body, me, env}) => {
    adm(me); await ensure(db);
    if (!env.API_VAULT_KEY) throw new E("The server secret API_VAULT_KEY is not set.", 503);
    return await doConnect(db, env, me, body, true);   /* owner account: full control */
  };
  R["admin/apitrade/remove"] = async ({db, body, me, env}) => {
    adm(me); await ensure(db); const a = await getAcct(db, me, body.acct, true);
    await removeAcct(db, a);
    return {ok: 1};
  };
  R["admin/apitrade/balances"] = async ({db, body, me, env}) => {
    adm(me); const a = await getAcct(db, me, body.acct, true); const dec = await vaultDec(env, a.key_enc);
    const v = await exec(env, "balances", {ex: a.ex, key: dec.key, secret: dec.secret, pass: dec.pass, ip: a.ip});
    await db.prepare("UPDATE at_acct SET last_bal = ?, t = ? WHERE id = ?").bind(JSON.stringify(v.bal || {}), now(), a.id).run();
    return {bal: v.bal || {}};
  };
  /* ---- v8.9.2 owner tools: full view, exchange whitelist, transfer, recheck, on/off, trades ---- */
  const credsOf = async (env, a) => { const d = await vaultDec(env, a.key_enc); return {ex: a.ex, key: d.key, secret: d.secret, pass: d.pass, ip: a.ip}; };
  const ownerOnly = a => { if (!a.owner) throw new E("This works only on your own accounts (My Accounts).", 403); };
  R["admin/apitrade/detail"] = async ({db, body, me, env}) => {
    adm(me); const a = await getAcct(db, me, body.acct, true); ownerOnly(a);
    let v; try { v = await exec(env, "detail", await credsOf(env, a)); } catch (e) { throw new E("Could not read the account: " + e.message); }
    if (v.bal) await db.prepare("UPDATE at_acct SET last_bal = ?, t = ? WHERE id = ?").bind(JSON.stringify(v.bal), now(), a.id).run();
    const tr = (await db.prepare("SELECT v, st, pnl FROM at_trade WHERE acct = ? ORDER BY t DESC LIMIT 60").bind(a.id).all()).results.map(r => Object.assign(JP(r.v) || {}, {st: r.st}));
    return {acct: acctOut(a), detail: v, copies: tr};
  };
  R["admin/apitrade/wl"] = async ({db, body, me, env}) => {
    adm(me); const a = await getAcct(db, me, body.acct, true); ownerOnly(a);
    let v; try { v = await exec(env, "wl_list", await credsOf(env, a)); } catch (e) { throw new E("Could not read the whitelist: " + e.message); }
    const found = (v.addrs || []).slice(0, 40);
    if (body.import && found.length){
      const cur = await wlFull(db), have = new Set(cur.map(x => x.addr));
      for (const x of found) if (x.addr && !have.has(x.addr)) cur.push({addr: String(x.addr).slice(0, 120), note: (exName(a.ex) + " " + (x.note || "")).trim().slice(0, 40), coin: String(x.coin || "").slice(0, 12), network: String(x.network || "").slice(0, 20)});
      await db.prepare("INSERT OR REPLACE INTO gcfg (k, v, t) VALUES ('nt_at_wl', ?, ?)").bind(JSON.stringify(cur.slice(0, 40)), now()).run();
      return {supported: v.supported !== false, addrs: found, wl: await wlFull(db)};
    }
    return {supported: v.supported !== false, addrs: found};
  };
  R["admin/apitrade/transfer"] = async ({db, body, me, env}) => {
    adm(me); const a = await getAcct(db, me, body.acct, true); ownerOnly(a);
    const W = ["spot", "futures", "funding"], from = String(body.from || ""), to = String(body.to || ""), amt = +body.amount, coin = String(body.coin || "USDT").toUpperCase().slice(0, 12);
    if (!W.includes(from) || !W.includes(to) || from === to) throw new E("Choose two different wallets.");
    if (!(amt > 0)) throw new E("Enter an amount.");
    await limit(db, "attr:" + me.id, 20, 3600e3);
    if (ctx.needFundPass) await ctx.needFundPass(db, me.id, body.fundpass, "move funds on your exchange account");
    try { await exec(env, "transfer", Object.assign(await credsOf(env, a), {from, to, coin, amount: amt})); } catch (e) { throw new E("Transfer failed: " + e.message); }
    return {ok: 1};
  };
  R["admin/apitrade/recheck"] = async ({db, body, me, env}) => { adm(me); const a = await getAcct(db, me, body.acct, true); try { return await recheck(db, env, a); } catch (e) { throw new E("Check failed: " + e.message); } };
  /* turn one account's copying on / off (owner accounts; also lets the admin pause a user account) */
  R["admin/apitrade/toggle"] = async ({db, body, me, env}) => {
    adm(me); const a = await getAcct(db, me, body.acct, true);
    await db.prepare("UPDATE at_acct SET paused = ?, t = ? WHERE id = ?").bind(body.on ? 0 : (a.owner ? 1 : 3), now(), a.id).run();   /* 3 = paused by the admin */
    if (!a.owner) try { await alert(env, a.uid, body.on ? "Copying resumed" : "Copying paused", body.on ? `The admin resumed copy trading on your ${exName(a.ex)} account.` : `The admin paused copy trading on your ${exName(a.ex)} account. Open trades stay as they are.`, body.on ? "info" : "warn", "#/apitrade/connect"); } catch {}
    return {ok: 1, paused: !body.on};
  };
  R["admin/apitrade/trades"] = async ({db, body, me}) => {
    adm(me); await ensure(db);
    const own = String(body.scope || "owner") === "owner";
    const q = `SELECT t.v, t.st, t.pnl, t.uid, u.email FROM at_trade t JOIN at_acct a ON a.id = t.acct LEFT JOIN users u ON u.id = t.uid WHERE a.owner = ? ${body.open ? "AND t.st = 0" : ""} ORDER BY t.t DESC LIMIT 150`;
    const rows = (await db.prepare(q).bind(own ? 1 : 0).all()).results.map(r => Object.assign(JP(r.v) || {}, {st: r.st, email: own ? undefined : r.email}));
    return {list: rows};
  };
  /* ---- v8.9.2 per-user control (signal bot parity): commission %, copy settings, overview ---- */
  R["admin/apitrade/ucomm"] = async ({db, body, me}) => {
    adm(me); await ensure(db); const m = await ucomm(db), uid = String(body.uid || "");
    if (uid){ if (body.pct == null || body.pct === "") delete m[uid]; else m[uid] = Math.max(0, Math.min(90, +body.pct || 0));
      await db.prepare("INSERT OR REPLACE INTO gcfg (k, v, t) VALUES ('nt_at_ucomm', ?, ?)").bind(JSON.stringify(m), now()).run(); }
    return {map: m};
  };
  R["admin/apitrade/ustate"] = async ({db, body, me}) => {
    adm(me); await ensure(db); const uid = String(body.uid || "");
    const accts = (await db.prepare("SELECT * FROM at_acct WHERE uid = ? AND owner = 0 ORDER BY created").bind(uid).all()).results;
    const set = await db.prepare("SELECT v FROM at_set WHERE uid = ? AND ch = '0'").bind(uid).first();
    const tr = (await db.prepare("SELECT v, st, pnl FROM at_trade WHERE uid = ? ORDER BY t DESC LIMIT 60").bind(uid).all()).results.map(r => Object.assign(JP(r.v) || {}, {st: r.st}));
    const comm = (await db.prepare("SELECT cycle, net, share, taken, status, t FROM at_comm WHERE uid = ? ORDER BY t DESC LIMIT 30").bind(uid).all()).results.map(r => ({cycle: r.cycle, net: r2(fromM(r.net)), share: r2(fromM(r.share)), taken: r2(fromM(r.taken)), status: r.status, t: r.t}));
    const m = await ucomm(db), c = await cfg(db);
    return {accounts: accts.map(a => Object.assign(acctOut(a), {deleted: !!a.deleted})), settings: sanitizeSettings((set && JP(set.v)) || {}), trades: tr, commissions: comm, comm: m[uid] != null ? m[uid] : null, commDefault: c.comm};
  };
  R["admin/apitrade/uset"] = async ({db, body, me}) => {
    adm(me); await ensure(db); const uid = String(body.uid || ""); if (!uid) throw new E("Pick a user.");
    const patch = body.patch && typeof body.patch === "object" && !Array.isArray(body.patch) ? body.patch : {};
    const cur = JP((await db.prepare("SELECT v FROM at_set WHERE uid = ? AND ch = '0'").bind(uid).first() || {}).v) || {};
    const v = sanitizeSettings(Object.assign(cur, patch));
    await db.prepare("INSERT OR REPLACE INTO at_set (uid, ch, v, t) VALUES (?, '0', ?, ?)").bind(uid, JSON.stringify(v), now()).run();
    return {settings: v};
  };
  R["admin/apitrade/stats"] = async ({db, me}) => {
    adm(me); await ensure(db); const t = now(), d30 = t - 30 * DAY;
    const top = (await db.prepare("SELECT t.uid, u.email, SUM(t.pnl) p, COUNT(*) n, SUM(CASE WHEN t.pnl > 0 THEN 1 ELSE 0 END) w FROM at_trade t JOIN at_acct a ON a.id = t.acct LEFT JOIN users u ON u.id = t.uid WHERE t.st = 1 AND a.owner = 0 AND t.t > ? GROUP BY t.uid ORDER BY p DESC LIMIT 10").bind(d30).all()).results.map(r => ({uid: r.uid, email: r.email, pnl: r2(fromM(r.p)), trades: r.n, wins: r.w}));
    const ch = (await db.prepare("SELECT ch, COUNT(*) n, SUM(pnl) p, SUM(CASE WHEN pnl > 0 THEN 1 ELSE 0 END) w FROM at_trade WHERE st = 1 AND t > ? GROUP BY ch").bind(d30).all()).results;
    const c = await cfg(db);
    const tot = await db.prepare("SELECT SUM(CASE WHEN st = 0 THEN 1 ELSE 0 END) open, SUM(CASE WHEN st = 1 THEN 1 ELSE 0 END) closed, COALESCE(SUM(CASE WHEN st = 1 THEN pnl END),0) p FROM at_trade WHERE t > ?").bind(d30).first();
    const cm = await db.prepare("SELECT COALESCE(SUM(CASE WHEN status = 'paid' THEN taken END),0) paid, COALESCE(SUM(CASE WHEN status IN ('pending','due') THEN share - taken END),0) due FROM at_comm WHERE t > ?").bind(d30).first();
    const inv = (await db.prepare("SELECT ch, kind, v, t FROM at_sig WHERE kind = 'invalid' ORDER BY id DESC LIMIT 10").all()).results.map(r => ({ch: r.ch, t: r.t, bad: (JP(r.v) || {}).bad || []}));
    return {top, channels: ch.map(r => ({id: r.ch, name: (c.chans.find(x => x.id === r.ch) || {}).name || r.ch, trades: r.n, wins: r.w, pnl: r2(fromM(r.p))})),
      totals: {open: tot.open || 0, closed: tot.closed || 0, pnl: r2(fromM(tot.p)), commPaid: r2(fromM(cm.paid)), commDue: r2(fromM(cm.due))}, parseFails: inv};
  };
  /* v9 channel profile + admin numbers (name, bio, verified, wr, roi 1D/7D/30D, daily range, switch-to-real count) */
  const chmetaOut = async db => { const c = await cfg(db), mm = await chMetaMap(db), t = now(), meta = {}, stats = {};
    await Promise.all(c.chans.map(async x => { meta[x.id] = metaOf(mm, x.id); stats[x.id] = await chStats(db, x.id, meta[x.id], t); })); return {meta, stats}; };
  R["admin/apitrade/chmeta"] = async ({db, body, me}) => {
    adm(me); await ensure(db);
    if (body.set && typeof body.set === "object"){
      const id = String(body.id || "").trim(), c = await cfg(db), ch = c.chans.find(x => x.id === id); if (!ch) throw new E("Unknown channel.");
      const S = body.set, mm = await chMetaMap(db), m = Object.assign({}, mm[id] || {});
      const num = (k, lo, hi) => { if (S[k] == null || S[k] === "") return; const n = +S[k]; if (!Number.isFinite(n)) throw new E(k + " must be a number."); m[k] = Math.max(lo, Math.min(hi, n)); };
      if (S.bio != null) m.bio = String(S.bio).slice(0, 300);
      if (S.verified != null) m.verified = !!S.verified;
      num("wr", 0, 100); num("roi1", -100, 10000); num("roi7", -100, 10000); num("roi30", -100, 10000); num("lo", -50, 50); num("hi", -50, 50); num("realMin", 1, 1000);
      if (m.realMin != null) m.realMin = Math.round(m.realMin);
      const f = metaOf({[id]: m}, id); if (f.lo > f.hi) throw new E("The daily range low must not be above the high.");
      mm[id] = m; await db.prepare("INSERT OR REPLACE INTO gcfg (k, v, t) VALUES ('nt_at_chmeta', ?, ?)").bind(JSON.stringify(mm), now()).run();
      if (S.name != null){ const nm = String(S.name).trim().slice(0, 40); if (nm){ ch.name = nm; await saveCfg(db, c); } }
    }
    return await chmetaOut(db);
  };
  R["admin/apitrade/chfetch"] = async ({db, body, me, env}) => {
    adm(me); const id = String(body.id || "").trim(); if (!/^-?\d{5,20}$/.test(id)) throw new E("Enter the channel id (like -1001234567890).");
    let f; try { f = await fetchChan(env, id); } catch (e) { throw new E(e.message); }
    const c = await cfg(db), ch = c.chans.find(x => x.id === id);
    if (ch){ if (f.title) ch.name = f.title; } else if (body.add) c.chans.push({id, name: f.title});
    await saveCfg(db, c); if (f.pic) await setChPic(db, id, f.pic);
    return {name: f.title, pic: f.pic, cfg: await cfg(db), pics: await chPics(db)};
  };
  R["admin/apitrade/chpic"] = async ({db, body, me}) => {
    adm(me); const id = String(body.id || "").trim(); if (!/^-?\d{5,20}$/.test(id)) throw new E("Unknown channel.");
    if (body.pic && !picOk(body.pic)) throw new E("Use a PNG, JPG or WEBP picture under 85 KB.");
    await setChPic(db, id, body.pic || ""); return {pics: await chPics(db)};
  };
  /* owner-only withdraw — ONLY an owner account, ONLY to an address on the owner's own allowlist */
  R["admin/apitrade/withdraw"] = async ({db, body, me, env}) => {
    adm(me); const a = await getAcct(db, me, body.acct, true);
    if (!a.owner) throw new E("Withdraw is only allowed on your own accounts.", 403);
    const addr = String(body.address || "").trim(), coin = String(body.coin || "USDT").toUpperCase().slice(0, 12), net = String(body.network || "").slice(0, 20), amt = +body.amount;
    const wl = await wlAddrs(db);
    if (!wl.includes(addr)) throw new E("That address is not on your withdraw allowlist. Add it in Admin -> My Accounts -> Allowlist first.", 403);
    if (!(amt > 0)) throw new E("Enter an amount.");
    await limit(db, "atwd:" + me.id, 10, 3600e3);
    if (ctx.needFundPass) await ctx.needFundPass(db, me.id, body.fundpass, "withdraw from your exchange account");
    const dec = await vaultDec(env, a.key_enc);
    const v = await exec(env, "withdraw", {ex: a.ex, key: dec.key, secret: dec.secret, pass: dec.pass, ip: a.ip, coin, network: net, address: addr, amount: amt});
    return {ok: 1, txid: v.txid || ""};
  };
  R["admin/apitrade/comm"] = async ({db, me}) => {
    adm(me); await ensure(db);
    const rows = (await db.prepare("SELECT c.*, u.email FROM at_comm c LEFT JOIN users u ON u.id = c.uid WHERE c.status IN ('due','pending') ORDER BY c.t DESC LIMIT 200").all()).results
      .map(r => ({id: r.id, uid: r.uid, email: r.email, acct: r.acct, cycle: r.cycle, net: r2(fromM(r.net)), share: r2(fromM(r.share)), taken: r2(fromM(r.taken)), status: r.status, t: r.t}));
    return {list: rows};
  };
  R["admin/apitrade/commaction"] = async ({db, body, me}) => {
    adm(me); await ensure(db);
    const row = await db.prepare("SELECT * FROM at_comm WHERE id = ?").bind(+body.id || 0).first();
    if (!row) throw new E("Not found", 404);
    if (body.action === "waive"){ await db.prepare("UPDATE at_comm SET status = 'waived', t = ? WHERE id = ?").bind(now(), row.id).run(); await db.prepare("UPDATE at_acct SET pend = MAX(0, pend - ?) WHERE id = ?").bind(row.share - row.taken, row.acct).run(); return {ok: 1}; }
    if (body.action === "carry"){ await db.prepare("UPDATE at_comm SET status = 'carried', t = ? WHERE id = ?").bind(now(), row.id).run(); return {ok: 1}; }
    throw new E("Unknown action");
  };

  /* ---------------- signal ingest from the VPS worker (HMAC, not a user) ---------------- */
  /* payload {channel_id, msg_id, text} signed with INGEST_SECRET (v9.3; PROXY_SECRET when INGEST_SECRET is not set) by a custom listener.
     The channel must be in Admin -> API Trade -> Channels. */
  R["apitrade/ingest"] = async ({db, body, req, env}) => {
    const key = env.INGEST_SECRET || env.PROXY_SECRET;
    if (!key) throw new E("Not found", 404);
    const raw = JSON.stringify(body.payload || {});
    if (!body.payload || !safeEq(req.headers.get("x-sig") || "", await hmac(key, raw))) throw new E("Forbidden", 403);
    const p = body.payload;
    return await takePost(db, env, ctx, String(p.channel_id || ""), +p.msg_id || 0, String(p.text || ""));
  };
  /* Telegram webhook: the bot is an admin of each signal channel; Telegram sends every channel post here */
  R["apitrade/tg"] = async ({db, body, req, env}) => {
    if (!env.AT_TG_SECRET || !env.AT_BOT_TOKEN) throw new E("Not found", 404);
    if (!safeEq(req.headers.get("x-telegram-bot-api-secret-token") || "", env.AT_TG_SECRET)) throw new E("Forbidden", 403);
    const p = body.channel_post; if (!p || !p.chat) return {ok: 1, other: 1};   /* private messages / buttons: backend/eng_atbot.js */
    try { await takePost(db, env, ctx, String(p.chat.id), +p.message_id || 0, String(p.text || p.caption || "")); } catch {}   /* never make Telegram retry: posts are de-duplicated anyway */
    return {ok: 1};
  };
}

/* ======================= copy engine ======================= */
/* how to fix an exchange error (shown with the alert) */
const FIX = {ip: "Add the server IP to the key's IP whitelist (API Trade -> Exchange shows it).", badkey: "The key was deleted or is wrong: connect a new key.",
  perm: "Turn ON Read + Futures trading on the key.", sig: "The Secret Key is wrong: connect the key again.", pass: "The Passphrase is wrong: connect the key again.",
  funds: "Add USDT to your futures wallet.", sym: "This coin is not on your exchange.", geo: "Your exchange blocks this server's region."};
/* push budget per run: Web Push is a fetch per device and the free plan allows ~50 per invocation; after 25 pushes the
   rest still get the in-app notification (same text), only without the phone push */
const pushBudget = () => ({n: 25});
async function say(env, ctx, bud, uid, title, body, tone, link){
  if (bud.n-- > 0) return ctx.alert(env, uid, title, body, tone, link);
  try { await ctx.notify(env.DB, uid, title, body, tone, link); } catch {}
}
async function takePost(db, env, ctx, ch, msgid, text){
  await ensure(db); const c = await cfg(db);
  /* v8.9.2 OFF = users stop copying; the owner's own accounts (My Accounts) keep copying */
  if (!c.on && !(await db.prepare("SELECT 1 FROM at_acct WHERE owner = 1 AND deleted = 0 AND st = 'ok' AND paused = 0 LIMIT 1").first())) return {ok: 1, skipped: "off"};
  const chan = c.chans.find(x => x.id === ch); if (!chan) return {ok: 1, skipped: "channel not in the list"};
  if (chan.on === 0) return {ok: 1, skipped: "channel turned off"};
  const ins = await db.prepare("INSERT OR IGNORE INTO at_sig (ch, msgid, kind, sym, side, v, t) VALUES (?,?,?,?,?,?,?)").bind(ch, msgid, "post", "", "", JSON.stringify({text: text.slice(0, 1500)}), now()).run();
  if (!ins.meta || !ins.meta.changes) return {ok: 1, skipped: "duplicate"};
  const mark = (kind, sym, side, v) => db.prepare("UPDATE at_sig SET kind = ?, sym = ?, side = ?, v = ? WHERE ch = ? AND msgid = ?").bind(kind, sym || "", side || "", JSON.stringify(v), ch, msgid).run();
  const sig = parseSignal(text);
  if (sig){
    const bad = validateSignal(sig);
    if (bad.length){ await mark("invalid", sig.symbol, sig.side, {sig, bad}); return {ok: 1, skipped: bad.join(", ")}; }
    if (c.blk.includes(String(sig.base || "").toUpperCase())){ await mark("blocked", sig.symbol, sig.side, {sig}); return {ok: 1, skipped: "blocked symbol"}; }
    const r = await openSignal(db, env, ctx, c, chan, msgid, sig);
    await mark("signal", sig.symbol, sig.side, {sig, opened: r.opened, failed: r.failed});
    return Object.assign({ok: 1}, r);
  }
  const up = parseUpdate(text);
  if (up){
    let n = 0; if (up.act === "cancel" || up.act === "close") n = await closeSymbol(db, env, ch, up.symbol);
    await mark(up.act, up.symbol, "", {closing: n});
    return {ok: 1, update: up.act, closing: n};
  }
  await mark("other", "", "", {});
  return {ok: 1};
}

async function openSignal(db, env, ctx, c, chan, msgid, sig){
  const t = now(), minM = toM(c.min);
  const accts = (await db.prepare(`SELECT a.*, s.v sv, s2.v sv2 FROM at_acct a LEFT JOIN at_set s ON s.uid = a.uid AND s.ch = '0' LEFT JOIN at_set s2 ON s2.uid = a.uid AND s2.ch = ? WHERE a.deleted = 0 AND a.st = 'ok' AND a.paused = 0 ${c.on ? "AND (a.owner = 1 OR json_extract(s2.v, '$.on') IN (1, 'true'))" : "AND a.owner = 1"} ORDER BY a.owner DESC, a.created LIMIT 150`).bind(chan.id).all()).results;
  /* v9.1 users copy ONLY the channels they tapped Copy on (per-channel row with on:1), with that channel's settings. No row = no copy.
     Owner accounts keep the global '0' row (they copy every channel). */
  if (!accts.length) return {opened: 0, failed: 0};
  const openRows = (await db.prepare("SELECT acct, sym FROM at_trade WHERE st = 0").all()).results;
  const debt = new Set((await db.prepare("SELECT DISTINCT uid FROM at_acct WHERE owner = 0 AND pend > 0 AND pend >= ? AND grace > 0 AND grace <= ?").bind(minM, t).all()).results.map(r => r.uid));
  const jobs = [], meta = [], skips = [];
  for (const a of accts){
    let sv = a.sv;
    if (!a.owner){ const f = JP(a.sv2); if (!f || !(f.on === 1 || f.on === true)) continue; sv = a.sv2; }
    const s = sanitizeSettings(JP(sv) || {});
    if (s.chans.length && !s.chans.includes(chan.id)) continue;
    if (s.blk.includes(String(sig.base || "").toUpperCase())) continue;   /* user's own blocked coins */
    if (!a.owner && debt.has(a.uid)){ skips.push([a, s, "your profit share is unpaid (add USDT to your Funding wallet)"]); continue; }
    const mine = openRows.filter(r => r.acct === a.id);
    if (mine.some(r => r.sym === sig.symbol)){ skips.push([a, s, `${sig.base} is already open on this account`]); continue; }
    if (s.maxTrades > 0 && mine.length >= s.maxTrades){ skips.push([a, s, `max open trades (${s.maxTrades}) reached`]); continue; }
    let dec; try { dec = await vaultDec(env, a.key_enc); } catch { continue; }
    const sl = resolveSl(s, sig.side, sig.entry, sig.stop_loss);
    const lev = s.levMode === "signal" && +sig.leverage > 0 ? Math.max(1, Math.min(125, Math.round(+sig.leverage))) : s.lev;   /* v8.9.2 leverage from the signal */
    jobs.push({ex: a.ex, key: dec.key, secret: dec.secret, pass: dec.pass, symbol: sig.symbol, base: sig.base, side: sig.side, lev, margin: s.margin, reserve: 0.2,
      size: {mode: s.sizeMode, val: s.size, cap: s.capMax}, entryMode: s.entry, entries: entrySplit(s.entry, sig.entry, sig.second_entry), grace: s.grace / 100,
      sl, slPct: s.sl === "off" || sl ? 0 : s.slPct, tps: sig.targets, alloc: tpAlloc(s.tp, sig.targets.length, sig.book_pct_tp1)});
    meta.push({a, s, sl, lev});
  }
  /* skipped signals: tell the user, at most once an hour */
  for (const [a, s, why] of skips.slice(0, 20)) if (s.alerts.warn && await throttle(db, "atsk:" + a.id, 3600e3))
    try { await ctx.notify(db, a.uid, `Signal skipped: ${sig.base}`, `${sig.base}/USDT ${sig.side.toUpperCase()} from ${chan.name || "the channel"} was not copied: ${why}.`, "warn", "#/apitrade/trades"); } catch {}
  if (!jobs.length) return {opened: 0, failed: 0};
  let res; try { res = (await exec(env, "open_batch", {jobs})).results || []; } catch (e) { return {opened: 0, failed: jobs.length, error: e.message}; }
  let opened = 0, failed = 0; const st = [], bud = pushBudget();
  for (let i = 0; i < meta.length; i++){
    const {a, s, lev} = meta[i], r = res[i] || {ok: false, error: "no answer"}, j = jobs[i];
    if (!r.ok){
      failed++;
      const keyBad = ["ip", "badkey", "perm", "sig", "pass"].includes(r.code);
      if (keyBad) st.push(db.prepare("UPDATE at_acct SET st = 'bad', reason = ?, t = ? WHERE id = ?").bind("Exchange said: " + String(r.error || r.code).slice(0, 160), t, a.id));
      /* the same failure reason is told once per 6 h (the bot's error cooldown) */
      if (s.alerts.warn && await throttle(db, "atw:" + a.id + ":" + (r.code || "ex"), 6 * 3600e3))
        await say(env, ctx, bud, a.uid, "Copy failed: " + sig.base, `${sig.base}/USDT ${sig.side.toUpperCase()} was not copied: ${String(r.error || "exchange error").slice(0, 140)}${FIX[r.code] ? " " + FIX[r.code] : ""}`, "warn", "#/apitrade/connect");
      if (ctx.botAlert && await throttle(db, "atwa:" + a.id + ":" + (r.code || "ex"), 6 * 3600e3)) try { await ctx.botAlert(env, keyBad ? "key" : "trade", `⚠️ <b>Copy failed</b> ${sig.base} ${sig.side.toUpperCase()}\n${a.owner ? "My account" : "User"} · ${exName(a.ex)} · code ${r.code || "ex"}\n${String(r.error || "").slice(0, 160).replace(/[<>&]/g, "")}`); } catch {}
      continue;
    }
    opened++;
    const id = gid(), sym = r.sym || sig.symbol, v = {id, acct: a.id, sym, symbol: sig.base + "/" + sig.quote, side: sig.side, ch: chan.id, chName: chan.name, msgid,
      lev, mu: r2(r.margin > 0 ? r.margin : +r.qty > 0 && +r.entry > 0 ? +r.qty * +r.entry / lev : s.sizeMode === "fixed" ? s.size : 0), qty: r.qty, entry: r.entry, filled: !!r.filled, orders: r.orders || {}, sl: r.sl || j.sl, slPct: j.slPct, tps: j.tps, alloc: j.alloc, grace: j.grace, beTp: s.beTp,
      protQty: r.filled ? r.qty : 0, slId: r.prot ? r.prot.slId : null, tpIds: r.prot ? r.prot.tpIds : [], be: false, t0: t, owner: !!a.owner};
    st.push(db.prepare("INSERT INTO at_trade (id, uid, acct, ch, sym, side, st, cycle, pnl, v, t0, t) VALUES (?,?,?,?,?,?,0,0,0,?,?,?)").bind(id, a.uid, a.id, chan.id, sig.symbol, sig.side, JSON.stringify(v), t, t));   /* column = the signal symbol; v.sym = the exchange market (PEPE may be 1000PEPE) */
    if (!a.act_at) st.push(db.prepare("UPDATE at_acct SET act_at = ?, cyc_at = ? WHERE id = ? AND act_at = 0").bind(t, t, a.id));   /* the 24h cycles start at the first copy */
    if (s.alerts.tp) await say(env, ctx, bud, a.uid, `Copied ${sig.base} ${sig.side.toUpperCase()}`, `${chan.name || "Signal"}: ${r.filled ? "opened at " + r.entry : "entry order placed at " + r.entry}, ${lev}x.`, "info", "#/apitrade/live");
  }
  if (st.length) await db.batch(st);
  return {opened, failed};
}

async function closeSymbol(db, env, ch, symbol){
  const rows = (await db.prepare("SELECT t.id, t.v, a.ex, a.key_enc FROM at_trade t JOIN at_acct a ON a.id = t.acct WHERE t.st = 0 AND t.sym = ? AND t.ch = ? AND a.deleted = 0 LIMIT 150").bind(symbol, ch).all()).results;
  if (!rows.length) return 0;
  const jobs = []; const ids = [];
  for (const r of rows){ let dec; try { dec = await vaultDec(env, r.key_enc); } catch { continue; } const v = JP(r.v) || {}; jobs.push({ex: r.ex, key: dec.key, secret: dec.secret, pass: dec.pass, symbol: v.sym || symbol, side: v.side}); ids.push([r.id, v]); }
  try { await exec(env, "close_batch", {jobs}); } catch {}
  const t = now();
  await db.batch(ids.map(([id, v]) => db.prepare("UPDATE at_trade SET v = ?, t = ? WHERE id = ? AND st = 0").bind(JSON.stringify(Object.assign(v, {closing: true})), t, id)));
  return ids.length;   /* the next sync records the realised PnL */
}

/* every 2 min: ask the executor about every open copy (one batch call) and apply the answers */
async function syncTrades(env, ctx){
  const db = env.DB, t = now();
  const rows = (await db.prepare("SELECT t.id, t.uid, t.acct, t.v, a.ex, a.key_enc, a.act_at, a.owner, s.v sv FROM at_trade t JOIN at_acct a ON a.id = t.acct LEFT JOIN at_set s ON s.uid = t.uid AND s.ch = (CASE WHEN a.owner = 1 THEN '0' ELSE t.ch END) WHERE t.st = 0 AND a.deleted = 0 ORDER BY t.t LIMIT 120").all()).results;
  if (!rows.length) return 0;
  const by = new Map();
  for (const r of rows){ if (!by.has(r.acct)){ if (by.size >= 30) continue; by.set(r.acct, {r, trades: []}); } by.get(r.acct).trades.push(Object.assign(JP(r.v) || {}, {id: r.id})); }
  const jobs = [], accts = [];
  for (const [acct, g] of by){ let dec; try { dec = await vaultDec(env, g.r.key_enc); } catch { continue; } jobs.push({acct, ex: g.r.ex, key: dec.key, secret: dec.secret, pass: dec.pass, trades: g.trades}); accts.push(g); }
  if (!jobs.length) return 0;
  let res; try { res = (await exec(env, "sync_batch", {jobs})).results || []; } catch { return 0; }
  const st = [], bud = pushBudget(); let closed = 0;
  for (let i = 0; i < accts.length; i++){
    const g = accts[i], out = (res[i] && res[i].trades) || [], s = sanitizeSettings(JP(g.r.sv) || {});
    for (const x of out){
      const v = g.trades.find(y => y.id === x.id); if (!v) continue;
      /* v8.9.2 liquidation warning: mark price within 3% of the liquidation price, at most once per 6 h per trade */
      let lw = false;
      if (x.state === "open" && x.risk && +x.risk.liq > 0 && +x.risk.mark > 0){
        const mk = +x.risk.mark, lq = +x.risk.liq, d = Math.abs(mk - lq) / mk;
        v.liq = lq;
        if (d < 0.03 && (!v.lw || t - v.lw > 6 * 3600e3)){
          v.lw = t; lw = true;
          if (s.alerts.warn) await say(env, ctx, bud, g.r.uid, `${v.symbol || v.sym}: close to liquidation`, `Mark price ${mk} is ${(d * 100).toFixed(1)}% from the liquidation price ${lq}. Add margin or reduce the position.`, "warn", "#/apitrade/trades");
          if (g.r.owner && ctx.botAlert) try { await ctx.botAlert(env, "trade", `🚨 <b>Close to liquidation</b> ${String(v.symbol || v.sym).replace(/[<>&]/g, "")} ${(v.side || "").toUpperCase()} ${v.lev || ""}x\nMark ${mk} · liq ${lq} (${(d * 100).toFixed(1)}% away) · ${exName(g.r.ex)}`); } catch {}
        }
      }
      const newEv = Array.isArray(x.ev) ? x.ev.filter(e => e && e.k === "partial") : [], nTp = (v.events || []).filter(e => e.k === "partial").length;
      for (let k = 0; k < newEv.length && k < 3; k++) if (s.alerts.tp)
        await say(env, ctx, bud, g.r.uid, `${v.symbol || v.sym} TP${nTp + k + 1} hit`, `${(v.side || "").toUpperCase()} ${v.lev || ""}x: ${+newEv[k].qty || ""} closed at ${+newEv[k].px || ""}.${v.beTp && !v.be && nTp + k === 0 ? " Stop moves to entry." : ""}`, "info", "#/apitrade/trades");
      if (Array.isArray(x.ev) && x.ev.length) v.events = (v.events || []).concat(x.ev.slice(0, 5).map(e => ({k: String(e.k || "partial").slice(0, 10), qty: +e.qty || 0, px: +e.px || 0, t: +e.t || t}))).slice(-20);   /* v8.9.2 partial closes */
      if (x.state === "closed"){
        const pnl = +x.pnl || 0, cycle = g.r.act_at ? Math.max(0, Math.floor((t - g.r.act_at) / DAY)) : 0;
        Object.assign(v, {pnl: r2(pnl), exit: x.exit || 0, closed: t, st: "closed"});
        const L = v.side === "long", ex = +x.exit || 0, lastTp = (v.tps || []).slice(-1)[0];
        const why = v.closing ? "Closed by the channel" : v.be && Math.abs(pnl) < Math.max(0.5, Math.abs(+v.qty * +v.entry) * 0.002) ? "Breakeven hit" : lastTp && ex && (L ? ex >= lastTp * 0.999 : ex <= lastTp * 1.001) ? "All targets hit" : pnl < 0 ? "Stop loss hit" : "Closed";
        v.why = why;   /* v9.1 saved with the row (History shows it) */
        st.push(db.prepare("UPDATE at_trade SET st = 1, pnl = ?, cycle = ?, v = ?, t = ? WHERE id = ? AND st = 0").bind(toM(pnl), cycle, JSON.stringify(v), t, x.id));
        closed++;
        if (s.alerts.tp) await say(env, ctx, bud, g.r.uid, `${v.symbol || v.sym}: ${why} ${pnl >= 0 ? "+" : ""}${r2(pnl)} USDT`, `${(v.side || "").toUpperCase()} ${v.lev || ""}x copy from ${v.chName || "the channel"} is closed.`, pnl >= 0 ? "info" : "warn", "#/apitrade/trades");
      } else if (x.state === "cancelled"){
        Object.assign(v, {st: "cancelled", reason: x.reason || "", closed: t});
        if (s.alerts.warn) await say(env, ctx, bud, g.r.uid, `${v.symbol || v.sym}: entry cancelled`, `${(v.side || "").toUpperCase()} copy was not filled: ${x.reason || "entry order cancelled"}.`, "info", "#/apitrade/trades");
        st.push(db.prepare("UPDATE at_trade SET st = 2, v = ?, t = ? WHERE id = ? AND st = 0").bind(JSON.stringify(v), t, x.id));
      } else if (x.patch || (x.ev && x.ev.length) || lw){
        if (x.patch && x.patch.filled && !v.filled && s.alerts.tp) await say(env, ctx, bud, g.r.uid, `${v.symbol || v.sym} entry filled`, `${(v.side || "").toUpperCase()} ${v.lev || ""}x at ${+x.patch.entry || v.entry}. Stop loss and targets are set.`, "info", "#/apitrade/trades");
        Object.assign(v, x.patch || {});
        st.push(db.prepare("UPDATE at_trade SET v = ?, t = ? WHERE id = ? AND st = 0").bind(JSON.stringify(v), t, x.id));
      }
    }
  }
  if (st.length) await db.batch(st);
  return closed;
}

/* ---------- settings validation (user default) ---------- */
function sanitizeSettings(s){
  const num = (v, lo, hi, d) => { const n = +v; return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
  const out = {};
  out.lev = num(s.lev, 1, 125, 20);
  out.levMode = s.levMode === "signal" ? "signal" : "fixed";   /* v8.9.2 "signal" = use the channel's leverage */
  out.margin = s.margin === "isolated" ? "isolated" : "cross";
  out.sizeMode = ["fixed", "pct", "risk"].includes(s.sizeMode) ? s.sizeMode : "pct";
  out.size = out.sizeMode === "fixed" ? num(s.size, 1, 100000, 10) : out.sizeMode === "risk" ? num(s.size, 0.1, 20, 2) : num(s.size, 0.1, 100, 2);
  out.capMax = num(s.capMax, 0, 100000, 0);
  out.entry = ["limit", "market", "even"].includes(s.entry) ? s.entry : "limit";
  out.tp = ["smart", "even", "tp1_30", "tp1_all", "custom"].includes(s.tp) ? s.tp : "smart";
  out.sl = ["signal", "fixed", "off"].includes(s.sl) ? s.sl : "signal";
  out.slPct = num(s.slPct, 0.1, 50, 5);
  out.beTp = s.beTp !== false;
  out.grace = num(s.grace, 0.05, 0.2, 0.05);
  out.maxTrades = +s.maxTrades === 0 ? 0 : Math.round(num(s.maxTrades, 1, 50, 0));
  out.chans = Array.isArray(s.chans) ? [...new Set(s.chans.map(x => String(x).trim()).filter(x => /^-?\d{5,20}$/.test(x)))].slice(0, 30) : [];
  out.alerts = {tp: s.alerts?.tp !== false, daily: s.alerts?.daily !== false, warn: s.alerts?.warn !== false};
  out.blk = blkList(s.blk, 30);
  return out;
}

/* ---------- cron: 24h commission settlement from the APP wallet ----------
   Every 24h cycle (from the first copy): share = comm % of the cycle's net closed PnL (a loss gives 0) -> added to pending.
   Pending >= minimum -> deducted from the user's Funding wallet at once. Wallet low -> notify + 12h grace (grace = deadline);
   after the grace, new copies pause (paused = 2) until it is paid. Due amounts are retried every 5 min, so a top-up settles by itself.
   Removed accounts are still settled for their last cycle (a share already earned is not lost by removing the key). */
async function collect(db, env, ctx, a, pend, t){
  try {
    await ctx.move(db, a.uid, "funding", -fromM(pend), "apitrade_comm", a.id, "API Trade profit share");
  } catch { return false; }
  await db.batch([
    db.prepare("UPDATE at_comm SET taken = share, status = 'paid', txid = ?, t = ? WHERE acct = ? AND status IN ('pending','due')").bind("wallet:" + a.id + ":" + t, t, a.id),
    db.prepare("UPDATE at_acct SET pend = MAX(0, pend - ?), grace = 0, paused = CASE WHEN paused = 2 THEN 0 ELSE paused END, t = CASE WHEN deleted = 1 THEN t ELSE ? END WHERE id = ?").bind(pend, t, a.id)]);
  await ctx.alert(env, a.uid, "Profit share settled", `$${r2(fromM(pend))} profit share was deducted from your Funding wallet.`, "info", "#/apitrade/live");
  return true;
}
export async function settle(env, ctx){
  const db = env.DB, c = await cfg(db), t = now(), minM = Math.max(1, toM(c.min));
  const due = (await db.prepare("SELECT * FROM at_acct WHERE owner = 0 AND act_at > 0 AND cyc_at > 0 AND cyc_at <= ? LIMIT 40").bind(t - DAY).all()).results;
  const uc = due.length ? await ucomm(db) : {};
  for (const a of due){
    const cycle = Math.round((a.cyc_at - a.act_at) / DAY), pct = uc[a.uid] != null ? +uc[a.uid] : c.comm;   /* v8.9.2 per-user commission % */
    const net = ((await db.prepare("SELECT COALESCE(SUM(pnl),0) s FROM at_trade WHERE acct = ? AND st = 1 AND cycle = ?").bind(a.id, cycle).first()).s) | 0;
    /* v8.9.2 loss offset (signal bot): a losing cycle lowers a share that is still pending */
    const share = net > 0 ? Math.round(net * pct / 100) : 0, off = net < 0 && a.pend > 0 ? Math.min(a.pend, Math.round(-net * pct / 100)) : 0, pend = a.pend + share - off;
    if (off > 0) try { await ctx.notify(db, a.uid, "Loss offset", `This cycle closed at ${r2(fromM(net))} USDT, so your pending profit share went down by $${r2(fromM(off))}.`, "info", "#/apitrade/live"); } catch {}
    const next = a.cyc_at + DAY, stop = a.deleted && a.t < next;   /* removed during this cycle: this was its last one */
    await db.batch([
      db.prepare("INSERT OR IGNORE INTO at_comm (uid, acct, cycle, net, share, status, t) VALUES (?,?,?,?,?,?,?)").bind(a.uid, a.id, cycle, net, share, share > 0 ? "pending" : "none", t),
      db.prepare("UPDATE at_acct SET pend = ?, cyc_at = ?, act_at = CASE WHEN ? THEN 0 ELSE act_at END, t = CASE WHEN deleted = 1 THEN t ELSE ? END WHERE id = ?").bind(pend, next, stop ? 1 : 0, t, a.id)]);   /* a removed row keeps t = removal time */
    /* v8.9.2 24h report for the user (Settings -> Alerts -> Daily report) */
    if (!a.deleted){ try {
      const sv = await db.prepare("SELECT v FROM at_set WHERE uid = ? AND ch = '0'").bind(a.uid).first(), ss = sanitizeSettings((sv && JP(sv.v)) || {});
      const k = await db.prepare("SELECT COUNT(*) n, SUM(CASE WHEN pnl > 0 THEN 1 ELSE 0 END) w FROM at_trade WHERE acct = ? AND st = 1 AND cycle = ?").bind(a.id, cycle).first();
      const op = await db.prepare("SELECT COUNT(*) n FROM at_trade WHERE acct = ? AND st = 0").bind(a.id).first();
      if (ss.alerts.daily) await ctx.notify(db, a.uid, "API Trade: 24h report", `${exName(a.ex)}: ${k.n || 0} closed (${k.w || 0} in profit), net ${net >= 0 ? "+" : ""}${r2(fromM(net))} USDT, ${op.n || 0} still open.${share > 0 ? ` Profit share: $${r2(fromM(share))}.` : ""}`, net >= 0 ? "info" : "warn", "#/apitrade/live");
    } catch {} }
    if (pend >= minM && !(await collect(db, env, ctx, a, pend, t))){
      await db.batch([
        db.prepare("UPDATE at_comm SET status = 'due', t = ? WHERE acct = ? AND status = 'pending'").bind(t, a.id),
        db.prepare("UPDATE at_acct SET grace = CASE WHEN grace = 0 THEN ? ELSE grace END WHERE id = ?").bind(t + GRACE_MS, a.id)]);
      if (ctx.botAlert) try { await ctx.botAlert(env, "comm", `💰 <b>Profit share due</b> $${r2(fromM(pend))} · wallet low · 12 h grace started (user ${a.uid})`); } catch {}
      await ctx.alert(env, a.uid, "Funding wallet balance low", `Add at least $${r2(fromM(pend))} USDT to your Funding wallet for the API Trade profit share within 12 hours. It is settled automatically once the balance is there; after 12 hours new copies pause until it is paid.`, "warn", "#/apitrade/live");
    }
  }
  return due.length;
}
export async function retryDue(env, ctx){
  const db = env.DB, c = await cfg(db), t = now(), minM = Math.max(1, toM(c.min));
  const rows = (await db.prepare("SELECT * FROM at_acct WHERE owner = 0 AND pend >= ? LIMIT 40").bind(minM).all()).results;
  for (const a of rows){
    if (await collect(db, env, ctx, a, a.pend, t)) continue;
    if (!a.grace) await db.prepare("UPDATE at_acct SET grace = ? WHERE id = ?").bind(t + GRACE_MS, a.id).run();
    else if (a.grace <= t && a.paused === 0 && !a.deleted){
      await db.prepare("UPDATE at_acct SET paused = 2, t = ? WHERE id = ?").bind(t, a.id).run();
      if (ctx.botAlert) try { await ctx.botAlert(env, "comm", `⏸ <b>User paused</b> (profit share unpaid after 12 h) · $${r2(fromM(a.pend))} · user ${a.uid}`); } catch {}
      await ctx.alert(env, a.uid, "New copies paused", "The API Trade profit share is still unpaid 12 hours later. Add USDT to your Funding wallet: it is settled automatically and copying resumes.", "warn", "#/apitrade/live");
    }
  }
}
/* v8.9.2 key health check (signal bot "daily API check"): a few accounts each run, oldest check first. ok -> bad and bad -> ok are told
   to the user (with the fix) and to the admin bot; a low futures balance (< $50) is told once a day. Network trouble never marks a key bad. */
const KEYBAD = new Set(["ip", "badkey", "perm", "sig", "pass"]);
async function healthKeys(env, ctx){
  const db = env.DB, t = now();
  const rows = (await db.prepare("SELECT * FROM at_acct WHERE deleted = 0 AND chk < ? ORDER BY chk LIMIT 8").bind(t - 6 * 3600e3).all()).results;
  for (const a of rows){
    await db.prepare("UPDATE at_acct SET chk = ? WHERE id = ?").bind(t, a.id).run();
    let dec; try { dec = await vaultDec(env, a.key_enc); } catch { continue; }
    let v, err = null; try { v = await exec(env, "validate", {ex: a.ex, key: dec.key, secret: dec.secret, pass: dec.pass, ip: a.ip, wantWithdraw: !!a.owner}); } catch (e) { err = e; }
    if (err && !KEYBAD.has(err.code)) continue;
    const chk = err ? {ok: false, miss: []} : checkPerms(v.perms || {}, !!a.owner);
    const reason = err ? "Exchange said: " + String(err.message).slice(0, 160) : chk.ok ? "" : "Missing: " + chk.miss.map(k => PERM_LABEL[k]).join(", ");
    await db.prepare("UPDATE at_acct SET st = ?, reason = ?, perms = CASE WHEN ? THEN ? ELSE perms END, last_bal = CASE WHEN ? THEN ? ELSE last_bal END WHERE id = ?")
      .bind(chk.ok ? "ok" : "bad", reason, v ? 1 : 0, JSON.stringify((v && v.perms) || {}), v ? 1 : 0, JSON.stringify((v && v.bal) || {}), a.id).run();
    const was = a.st === "ok";
    if (was && !chk.ok){
      try { await ctx.alert(env, a.uid, "API key problem", `${exName(a.ex)}: ${reason}. ${err && FIX[err.code] ? FIX[err.code] : "Open API Trade -> Exchange and tap Recheck after fixing it."} New copies are paused until it is fixed.`, "warn", "#/apitrade/connect"); } catch {}
      if (ctx.botAlert) try { await ctx.botAlert(env, "key", `🔑 <b>API key problem</b> · ${a.owner ? "My account" : "user " + a.uid} · ${exName(a.ex)}\n${reason.replace(/[<>&]/g, "")}`); } catch {}
    } else if (!was && chk.ok && a.st === "bad"){
      try { await ctx.alert(env, a.uid, "API key OK again", `${exName(a.ex)}: the key works again. Copying resumed.`, "info", "#/apitrade/connect"); } catch {}
    }
    const fut = v && v.bal ? +v.bal.futures || 0 : null;
    if (fut != null && fut < 50 && !a.owner && await throttle(db, "atlow:" + a.id, DAY))
      try { await ctx.notify(db, a.uid, "Futures balance low", `${exName(a.ex)} futures balance is $${r2(fut)}. Copies may be skipped below the exchange's minimum order size.`, "warn", "#/apitrade/connect"); } catch {}
  }
}
async function healthExec(env, ctx){
  if (!env.PROXY_URL || env.AT_MOCK) return;
  let up = false; try { const r = await fetch(env.PROXY_URL.replace(/\/$/, "") + "/health"); up = r.ok; } catch {}
  const r = await env.DB.prepare("SELECT v FROM gcfg WHERE k = 'nt_at_exec'").first().catch(() => null), st = (r && JP(r.v)) || {down: 0};
  if (!up === !!st.down) return;
  await env.DB.prepare("INSERT OR REPLACE INTO gcfg (k, v, t) VALUES ('nt_at_exec', ?, ?)").bind(JSON.stringify({down: up ? 0 : 1, t: now()}), now()).run();
  if (ctx.botAlert) try { await ctx.botAlert(env, "exec", up ? "✅ <b>VPS executor is back</b>. Exchange calls work again." : "🔴 <b>VPS executor is down</b> (no answer from /health). Copies can't open or sync until it is back."); } catch {}
}
export async function cron(env, ctx, minute){
  const db = env.DB; if (!READY){ try { await ensure(db); } catch { return; } }
  /* v8.9.2 runs even when API Trade is OFF: open copies are still followed and owed shares still settle */
  await settle(env, ctx);
  if (minute % 5 === 0) await retryDue(env, ctx);
  if (minute % 5 === 3) try { await healthExec(env, ctx); } catch {}
  if (minute % 15 === 7) try { await healthKeys(env, ctx); } catch {}
  if (minute % 2 === 0) await syncTrades(env, ctx);
  if (new Date().getUTCHours() === 10 && minute === 21) try { await nudge(env, ctx); } catch {}
}
/* v8.9.2 re-engagement: once a day, users who signed up 1-2 days ago and have not connected an exchange get one in-app reminder */
async function nudge(env, ctx){
  const db = env.DB, t = now(), c = await cfg(db); if (!c.on || !c.chans.length) return 0;
  const d = new Date(t).toISOString().slice(0, 10);
  if (!(await throttle(db, "atnudge:" + d, 20 * 3600e3))) return 0;
  const rows = (await db.prepare("SELECT u.id FROM users u WHERE u.created > ? AND u.created <= ? AND NOT EXISTS (SELECT 1 FROM at_acct a WHERE a.uid = u.id) LIMIT 200").bind(t - 2 * DAY, t - DAY).all()).results;
  for (const r of rows) try { await ctx.notify(db, r.id, "Copy signals on your own exchange", "Connect a Futures API key (no withdraw) and trades from the signal channels open for you automatically.", "info", "#/apitrade/connect"); } catch {}
  return rows.length;
}
export {chStats as _chStats, takePost as _takePost, syncTrades as _syncTrades, nudge as _nudge};
