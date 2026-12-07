/* v8.9 API Trade — copy signal trades onto the user's OWN exchange account (real), with the commission taken from the user's APP wallet.
   Safety model (never weaken):
     - Regular users connect READ + FUTURES only. The server never asks for, stores a working path to, or uses a withdraw permission on a user's key.
     - Commission (default 20% of a 24h cycle's net profit, due at $5) is deducted from the user's APP wallet (funding), never their exchange.
     - "My Accounts" (owner = 1) are the platform owner's own / testing accounts, connected from Admin. They alone allow withdraw, and only to an
       address on the owner's own allowlist (gcfg nt_at_wl). Owner accounts are never charged commission.
     - Every exchange HTTP call egresses through the VPS executor (env.PROXY_URL + HMAC env.PROXY_SECRET) so the exchange IP whitelist is one fixed IP.
   Keys are AES-GCM sealed with the Worker secret API_VAULT_KEY (never in D1 or code). The raw key/secret are only ever sent to the executor.
   Tables: backend/schema_apitrade.sql. Config: gcfg nt_at {on, comm, min, ip}. Owner withdraw allowlist: gcfg nt_at_wl [addresses].
   Routes (user):  apitrade/state, apitrade/connect, apitrade/recheck, apitrade/settings, apitrade/remove, apitrade/positions, apitrade/history
   Routes (admin): admin/apitrade/accounts, admin/apitrade/connect, admin/apitrade/remove, admin/apitrade/balances,
                   admin/apitrade/withdraw (owner-only), admin/apitrade/comm, admin/apitrade/commaction, admin/apitrade/cfg
   Ingest (VPS worker, HMAC): apitrade/ingest  (parsed SignalDTO) — guarded by env.PROXY_SECRET, not a user route. */
import {seal, unseal} from "./hdw_crypto.js";

const now = () => Date.now();
const DAY = 864e5, GRACE_MS = 12 * 3600e3;
const r2 = v => Math.round((+v || 0) * 100) / 100;
const toM = v => Math.round((+v || 0) * 1e6);
const fromM = m => (+m || 0) / 1e6;
const JP = s => { try { return JSON.parse(s); } catch { return null; } };
const gid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const EXS = {binance: "Binance", bingx: "BingX"};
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
    db.prepare("CREATE TABLE IF NOT EXISTS at_set (uid TEXT NOT NULL, ch TEXT NOT NULL DEFAULT '0', v TEXT NOT NULL DEFAULT '{}', t INTEGER NOT NULL, PRIMARY KEY (uid, ch))"),
    db.prepare("CREATE TABLE IF NOT EXISTS at_comm (id INTEGER PRIMARY KEY AUTOINCREMENT, uid TEXT NOT NULL, acct TEXT NOT NULL, cycle INTEGER NOT NULL, net INTEGER NOT NULL DEFAULT 0, share INTEGER NOT NULL DEFAULT 0, taken INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'pending', txid TEXT DEFAULT '', t INTEGER NOT NULL, UNIQUE (acct, cycle))"),
    db.prepare("CREATE INDEX IF NOT EXISTS at_comm_uid ON at_comm(uid, t)"),
    db.prepare("CREATE TABLE IF NOT EXISTS at_sig (id INTEGER PRIMARY KEY AUTOINCREMENT, ch TEXT NOT NULL, msgid INTEGER NOT NULL, kind TEXT NOT NULL, sym TEXT DEFAULT '', side TEXT DEFAULT '', v TEXT NOT NULL DEFAULT '{}', t INTEGER NOT NULL, UNIQUE (ch, msgid))")]);
  READY = true;
}

/* ---------- config (gcfg nt_at) ---------- */
async function cfg(db){
  let c = {}; try { const r = await db.prepare("SELECT v FROM gcfg WHERE k = 'nt_at'").first(); if (r && r.v) c = JP(r.v) || {}; } catch {}
  return {on: c.on ? 1 : 0, comm: c.comm > 0 ? +c.comm : 20, min: c.min >= 0 ? +c.min : 5, ip: String(c.ip || "")};
}
async function saveCfg(db, c){ await db.prepare("INSERT OR REPLACE INTO gcfg (k, v, t) VALUES ('nt_at', ?, ?)").bind(JSON.stringify(c), now()).run(); }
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
  if (env.AT_MOCK) return mockExec(action, params);
  if (!env.PROXY_URL || !env.PROXY_SECRET) { const e = new Error("exchange connection is not set up on the server yet"); e.code = "noproxy"; throw e; }
  const body = JSON.stringify({action, params, t: now()});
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
function mockExec(action, p){
  if (action === "validate") return {perms: {read: true, futures: true, withdraw: !!p.wantWithdraw, transfer: true, ip: true, wl: !!p.wantWl}, bal: {futures: 1000, spot: 0, funding: 0}};
  if (action === "balances") return {bal: {futures: 1000, spot: 0, funding: 0}};
  if (action === "positions") return {positions: []};
  if (action === "order") return {ok: true, orderId: "mock" + gid(), entry: p.price || 100};
  if (action === "close") return {ok: true, pnl: 0};
  if (action === "transfer") return {ok: true};
  if (action === "withdraw") return {ok: true, txid: "0xmock" + gid()};
  return {ok: true};
}

/* ---------- validate a connect ---------- */
const PERM_LABEL = {read: "Read", futures: "Futures trading", transfer: "Universal Transfer", withdraw: "Withdraw", ip: "IP whitelist", wl: "Withdraw address whitelist"};
function checkPerms(perms, owner){
  const need = owner ? ["read", "futures"] : ["read", "futures"];   /* both require read+futures; withdraw is NEVER required for a user */
  const miss = need.filter(k => !perms[k]);
  return {ok: miss.length === 0, miss, perms};
}

export function routes(R, ctx){
  const {E, limit, move, balances, alert} = ctx;
  const clean = s => String(s || "").replace(/[\s​-‏]/g, "");
  const acctOut = (a, full) => ({id: a.id, ex: a.ex, exName: EXS[a.ex] || a.ex, owner: !!a.owner, label: a.label || "",
    st: a.st, reason: a.reason || "", perms: JP(a.perms) || {}, ip: a.ip || "", paused: !!a.paused,
    active: a.act_at > 0, pending: r2(fromM(a.pend)), bal: a.last_bal ? JP(a.last_bal) : null, t: a.t,
    key: full ? undefined : null});
  const mustCfgOn = async db => { const c = await cfg(db); if (!c.on) throw new E("API Trade is turned off right now.", 403); return c; };

  async function doConnect(db, env, me, body, owner){
    await ensure(db); const c = await cfg(db);
    const ex = String(body.ex || "").toLowerCase();
    if (!EXS[ex]) throw new E("Choose Binance or BingX.");
    const key = clean(body.key), secret = clean(body.secret), pass = clean(body.pass);
    if (!/^[A-Za-z0-9_-]{16,128}$/.test(key)) throw new E("API Key format is wrong. It should be one line of letters and numbers (no spaces).");
    if (!/^[A-Za-z0-9_\-+/=]{16,256}$/.test(secret)) throw new E("Secret Key format is wrong.");
    if (secret === key) throw new E("The Secret Key is the same as the API Key. Please send the Secret Key, not the API Key.");
    /* slot limit: regular users max 2 */
    if (!owner){
      const n = (await db.prepare("SELECT COUNT(*) n FROM at_acct WHERE uid = ? AND owner = 0 AND deleted = 0").bind(me.id).first()).n;
      if (n >= 2) throw new E("You already have 2 accounts connected (maximum).");
    }
    const ip = c.ip || "";
    let v; try { v = await exec(env, "validate", {ex, key, secret, pass, ip, wantWithdraw: owner, wantWl: owner}); }
    catch (e) { throw new E(e.code === "noproxy" ? "Exchange connection is not set up on the server yet. Add the VPS executor (PROXY_URL / PROXY_SECRET), then try again." : "Connection failed: " + e.message); }
    const chk = checkPerms(v.perms || {}, owner);
    const enc = await vaultEnc(env, {key, secret, pass: pass || undefined});
    const id = gid(), t = now();
    await db.prepare("INSERT INTO at_acct (id, uid, owner, ex, label, key_enc, ip, perms, st, reason, last_bal, created, t) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .bind(id, me.id, owner ? 1 : 0, ex, String(body.label || "").slice(0, 40), enc, ip, JSON.stringify(v.perms || {}), chk.ok ? "ok" : "bad", chk.ok ? "" : "Missing: " + chk.miss.map(k => PERM_LABEL[k]).join(", "), JSON.stringify(v.bal || {}), t, t).run();
    return {id, ok: chk.ok, miss: chk.miss.map(k => ({k, label: PERM_LABEL[k]})), ip, bal: v.bal || {}};
  }

  async function recheck(db, env, a){
    const dec = await vaultDec(env, a.key_enc);
    const v = await exec(env, "validate", {ex: a.ex, key: dec.key, secret: dec.secret, pass: dec.pass, ip: a.ip, wantWithdraw: !!a.owner, wantWl: !!a.owner});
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
    if (!c.on) return {on: 0};
    const accts = (await db.prepare("SELECT * FROM at_acct WHERE uid = ? AND owner = 0 AND deleted = 0 ORDER BY created").bind(me.id).all()).results;
    const set = await db.prepare("SELECT v FROM at_set WHERE uid = ? AND ch = '0'").bind(me.id).first();
    const open = (await db.prepare("SELECT v FROM at_trade WHERE uid = ? AND st = 0 ORDER BY t DESC LIMIT 50").bind(me.id).all()).results.map(r => JP(r.v));
    const pend = accts.reduce((s, a) => s + a.pend, 0);
    return {on: 1, comm: c.comm, min: c.min, ip: c.ip, accounts: accts.map(a => acctOut(a)), settings: set ? JP(set.v) : {}, open, pending: r2(fromM(pend))};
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
    const v = sanitizeSettings(Object.assign(cur, patch), E);
    await db.prepare("INSERT OR REPLACE INTO at_set (uid, ch, v, t) VALUES (?, '0', ?, ?)").bind(me.id, JSON.stringify(v), now()).run();
    return {settings: v};
  };
  R["apitrade/remove"] = async ({db, body, me, env}) => {
    const a = await getAcct(db, me, body.acct);
    await db.prepare("UPDATE at_acct SET deleted = 1, paused = 1, key_enc = '', t = ? WHERE id = ?").bind(now(), a.id).run();
    return {ok: 1};
  };
  R["apitrade/positions"] = async ({db, body, me, env}) => {
    const a = await getAcct(db, me, body.acct); const dec = await vaultDec(env, a.key_enc);
    try { const v = await exec(env, "positions", {ex: a.ex, key: dec.key, secret: dec.secret, pass: dec.pass, ip: a.ip}); return {positions: v.positions || []}; }
    catch (e) { throw new E("Could not read positions: " + e.message); }
  };
  R["apitrade/history"] = async ({db, me}) => {
    await ensure(db);
    const h = (await db.prepare("SELECT v, pnl FROM at_trade WHERE uid = ? AND st = 1 ORDER BY t DESC LIMIT 100").bind(me.id).all()).results.map(r => JP(r.v));
    const comm = (await db.prepare("SELECT acct, cycle, net, share, taken, status, txid, t FROM at_comm WHERE uid = ? ORDER BY t DESC LIMIT 60").bind(me.id).all()).results
      .map(r => ({cycle: r.cycle, net: r2(fromM(r.net)), share: r2(fromM(r.share)), taken: r2(fromM(r.taken)), status: r.status, txid: r.txid, t: r.t}));
    return {history: h, commissions: comm};
  };

  /* ---------------- admin routes ---------------- */
  const adm = me => { if (me.role !== "admin") throw new E("Not allowed", 403); };
  R["admin/apitrade/cfg"] = async ({db, body, me, env}) => {
    adm(me); await ensure(db);
    if (body.set){ const c = await cfg(db); const n = {on: body.set.on ? 1 : 0, comm: body.set.comm != null ? Math.max(0, Math.min(90, +body.set.comm || 0)) : c.comm, min: body.set.min != null ? Math.max(0, +body.set.min || 0) : c.min, ip: body.set.ip != null ? String(body.set.ip).slice(0, 64) : c.ip}; await saveCfg(db, n); return {cfg: n}; }
    if (body.wl != null && Array.isArray(body.wl)){ const list = body.wl.map(x => ({addr: String(x.addr || x).trim(), note: String(x.note || "").slice(0, 40)})).filter(x => x.addr).slice(0, 20); await db.prepare("INSERT OR REPLACE INTO gcfg (k, v, t) VALUES ('nt_at_wl', ?, ?)").bind(JSON.stringify(list), now()).run(); return {wl: list.map(x => x.addr)}; }
    return {cfg: await cfg(db), wl: await wlAddrs(db), proxy: !!(env && env.PROXY_URL && env.PROXY_SECRET), vault: !!(env && env.API_VAULT_KEY)};
  };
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
    adm(me); const a = await getAcct(db, me, body.acct, true);
    await db.prepare("UPDATE at_acct SET deleted = 1, paused = 1, key_enc = '', t = ? WHERE id = ?").bind(now(), a.id).run();
    return {ok: 1};
  };
  R["admin/apitrade/balances"] = async ({db, body, me, env}) => {
    adm(me); const a = await getAcct(db, me, body.acct, true); const dec = await vaultDec(env, a.key_enc);
    const v = await exec(env, "balances", {ex: a.ex, key: dec.key, secret: dec.secret, pass: dec.pass, ip: a.ip});
    await db.prepare("UPDATE at_acct SET last_bal = ?, t = ? WHERE id = ?").bind(JSON.stringify(v.bal || {}), now(), a.id).run();
    return {bal: v.bal || {}};
  };
  /* owner-only withdraw — ONLY an owner account, ONLY to an address on the owner's own allowlist */
  R["admin/apitrade/withdraw"] = async ({db, body, me, env}) => {
    adm(me); const a = await getAcct(db, me, body.acct, true);
    if (!a.owner) throw new E("Withdraw is only allowed on your own accounts.", 403);
    const addr = String(body.address || "").trim(), coin = String(body.coin || "USDT").toUpperCase().slice(0, 12), net = String(body.network || "").slice(0, 20), amt = +body.amount;
    const wl = await wlAddrs(db);
    if (!wl.includes(addr)) throw new E("That address is not on your withdraw allowlist. Add it in Admin -> My Accounts -> Allowlist first.", 403);
    if (!(amt > 0)) throw new E("Enter an amount.");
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
  R["apitrade/ingest"] = async ({db, body, req, env}) => {
    if (!env.PROXY_SECRET) throw new E("Not found", 404);
    const raw = JSON.stringify(body.payload || {});
    const sig = req.headers.get("x-sig") || "";
    if (!body.payload || sig !== await hmac(env.PROXY_SECRET, raw)) throw new E("Forbidden", 403);
    await ensure(db);
    const p = body.payload, ch = String(p.channel_id || ""), mid = +p.msg_id || 0;
    try { await db.prepare("INSERT OR IGNORE INTO at_sig (ch, msgid, kind, sym, side, v, t) VALUES (?,?,?,?,?,?,?)")
      .bind(ch, mid, String(p.kind || "signal"), String((p.signal || {}).symbol || ""), String((p.signal || {}).side || ""), raw, now()).run(); } catch {}
    /* Execution onto accounts runs in the monitor increment; here we only record + dedup so nothing is lost. */
    return {ok: 1};
  };
}

/* ---------- settings validation (user default) ---------- */
function sanitizeSettings(s, E){
  const num = (v, lo, hi, d) => { const n = +v; return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
  const out = {};
  out.lev = num(s.lev, 1, 125, 20);
  out.margin = s.margin === "isolated" ? "isolated" : "cross";
  out.sizeMode = ["fixed", "pct", "risk"].includes(s.sizeMode) ? s.sizeMode : "pct";
  out.size = out.sizeMode === "fixed" ? num(s.size, 1, 100000, 10) : out.sizeMode === "risk" ? num(s.size, 0.1, 20, 2) : num(s.size, 0.1, 100, 2);
  out.capMax = num(s.capMax, 0, 100000, 10);
  out.entry = ["limit", "market", "even"].includes(s.entry) ? s.entry : "limit";
  out.tp = ["smart", "even", "tp1_30", "tp1_all", "custom"].includes(s.tp) ? s.tp : "smart";
  out.sl = ["signal", "fixed", "off"].includes(s.sl) ? s.sl : "signal";
  out.slPct = num(s.slPct, 0.1, 50, 5);
  out.beTp = s.beTp !== false;
  out.grace = num(s.grace, 0.05, 0.2, 0.05);
  out.maxTrades = s.maxTrades === 0 ? 0 : num(s.maxTrades, 1, 50, 0);
  out.alerts = {tp: s.alerts?.tp !== false, daily: s.alerts?.daily !== false, warn: s.alerts?.warn !== false};
  return out;
}

/* ---------- cron: 24h commission settlement from the APP wallet ---------- */
export async function cron(env, ctx, minute){
  const db = env.DB; if (!READY){ try { await db.prepare("SELECT 1 FROM at_acct LIMIT 1").first(); READY = true; } catch { return; } }
  const c = await cfg(db); if (!c.on) return;
  const t = now(), commPct = c.comm, minM = toM(c.min);
  /* accounts whose current cycle has ended (regular users only; owner accounts are never charged) */
  const due = (await db.prepare("SELECT * FROM at_acct WHERE owner = 0 AND deleted = 0 AND act_at > 0 AND cyc_at > 0 AND cyc_at <= ? LIMIT 40").bind(t - DAY).all()).results;
  for (const a of due){
    const cycle = Math.round((a.cyc_at - a.act_at) / DAY);
    const netRow = await db.prepare("SELECT COALESCE(SUM(pnl),0) s FROM at_trade WHERE acct = ? AND st = 1 AND cycle = ?").bind(a.id, cycle).first();
    const net = netRow.s | 0, share = net > 0 ? Math.round(net * commPct / 100) : 0;
    let pend = a.pend + share;
    await db.prepare("INSERT OR IGNORE INTO at_comm (uid, acct, cycle, net, share, status, t) VALUES (?,?,?,?,?,?,?)").bind(a.uid, a.id, cycle, net, share, pend >= minM ? "due" : "pending", t).run();
    let status = pend >= minM ? "due" : "carried", taken = 0, txid = "";
    if (pend >= minM){
      try {
        await ctx.move(db, a.uid, "funding", -fromM(pend), "apitrade_comm", a.id, `Profit share ${commPct}%`);
        taken = pend; pend = 0; status = "paid"; txid = "wallet:" + a.id + ":" + cycle;
        await ctx.alert(env, a.uid, "Profit share settled", `$${r2(fromM(taken))} profit share was deducted from your Funding wallet. Thank you!`, "info", "#/apitrade");
      } catch {
        /* app wallet too low — leave due, notify, start/keep the 12h window before pausing */
        status = "due";
        await ctx.alert(env, a.uid, "Funding wallet balance low", `Add at least $${r2(fromM(pend))} USDT to your Funding wallet for the profit share. It is settled automatically once the balance is there.`, "warn", "#/apitrade");
      }
    }
    const pauseAt = a.grace > t ? 0 : (status === "due" ? 1 : 0);   /* pause only if still due and no active grace */
    await db.batch([
      db.prepare("UPDATE at_comm SET taken = ?, status = ?, txid = ?, t = ? WHERE acct = ? AND cycle = ?").bind(taken, status === "paid" ? "paid" : (pend >= minM ? "due" : "carried"), txid, t, a.id, cycle),
      db.prepare("UPDATE at_acct SET pend = ?, cyc_at = cyc_at + ?, paused = CASE WHEN ? = 1 AND grace <= ? THEN 1 ELSE paused END, t = ? WHERE id = ?").bind(pend, DAY, pauseAt, t, t, a.id)]);
    if (pauseAt && a.grace <= t) await ctx.alert(env, a.uid, "New copies paused", "Profit share is unpaid 12 hours after settlement. Add USDT to your Funding wallet, then tap Re-check.", "warn", "#/apitrade");
  }
}
