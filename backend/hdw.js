/* Agent 3: HD wallet on the server (Real money). All amounts the user owns stay in USDT (wallet.js ledger); coins are converted at the Binance price.
   - Seed: the admin sends it once; it is stored AES-GCM encrypted with the Worker secret SEED_KEY (never in D1, never in code) together with the
     derived change-level xprvs and the two hot-wallet keys, so the cron never runs PBKDF2. The seed is never returned. xpub (watch-only) mode still works.
   - Addresses: EVM m/44'/60'/0'/0/i (same on every EVM chain, = the v7.8 addresses in table addrs), TRON m/44'/195'/0'/0/i.
     Hot wallets (pay withdrawals + send gas for sweeps): m/44'/60'/1'/0/0 and m/44'/195'/1'/0/0 (separate account, never a user index).
   - Deposits (cron, spread over minutes): EVM token Transfer logs (eth_getLogs), EVM native coins by balance bookkeeping (hd_nbal + hd_op), TRON via TronGrid.
   - Withdrawals: held at once (USDT value), auto-paid by rules or queued for the admin (Pay now / Mark paid / Cancel with reason = refund).
   - Sweeps: credited deposits are moved to the admin destination address (tokens: the hot wallet first sends gas).
   BTC / LTC / DOGE / SOL are not implemented (TODO): they need UTXO / ed25519 signing and are left out rather than shipped half-working. */
import * as K from "./hdw_crypto.js";

const MICRO = 1e6, now = () => Date.now(), GWEI = 10n ** 9n;
export const NETS = {
  eth:  {fam: "evm", code: "ETH", name: "Ethereum (ERC20)", chainId: 1, rpc: ["https://ethereum-rpc.publicnode.com"], eip1559: true, conf: 12, bps: 1 / 12, eta: 5, native: "ETH", range: 400},
  bsc:  {fam: "evm", code: "BSC", name: "BNB Smart Chain (BEP20)", chainId: 56, rpc: ["https://bsc-rpc.publicnode.com"], eip1559: false, conf: 20, bps: 1.4, eta: 1, native: "BNB", range: 3000},
  pol:  {fam: "evm", code: "POL", name: "Polygon POS", chainId: 137, rpc: ["https://polygon-bor-rpc.publicnode.com"], eip1559: true, conf: 64, bps: 0.5, eta: 3, native: "POL", range: 3000, minTip: 30n * GWEI},
  arb:  {fam: "evm", code: "ARBITRUM", name: "Arbitrum One", chainId: 42161, rpc: ["https://arb1.arbitrum.io/rpc", "https://arbitrum-one-rpc.publicnode.com"], eip1559: true, conf: 40, bps: 4, eta: 2, native: "ETH", range: 3000},
  op:   {fam: "evm", code: "OPTIMISM", name: "Optimism", chainId: 10, rpc: ["https://optimism-rpc.publicnode.com", "https://mainnet.optimism.io"], eip1559: true, conf: 30, bps: 0.5, eta: 2, native: "ETH", range: 3000, l1: true},
  base: {fam: "evm", code: "BASE", name: "Base", chainId: 8453, rpc: ["https://base-rpc.publicnode.com", "https://mainnet.base.org"], eip1559: true, conf: 30, bps: 0.5, eta: 2, native: "ETH", range: 3000, l1: true},
  avax: {fam: "evm", code: "AVAXC", name: "AVAX C-Chain", chainId: 43114, rpc: ["https://avalanche-c-chain-rpc.publicnode.com", "https://api.avax.network/ext/bc/C/rpc"], eip1559: true, conf: 12, bps: 0.6, eta: 2, native: "AVAX", range: 2000},
  tron: {fam: "tron", code: "TRX", name: "Tron (TRC20)", api: "https://api.trongrid.io", conf: 19, eta: 2, native: "TRX"},
  /* v8.2 Solana: SOL deposits only (needs the seed on the server: ed25519 addresses can't come from an xpub) */
  sol:  {fam: "sol", code: "SOL", name: "Solana", rpc: ["https://solana-rpc.publicnode.com", "https://api.mainnet-beta.solana.com"], conf: 32, eta: 1, native: "SOL"}
};
const EVM_NETS = Object.keys(NETS).filter(k => NETS[k].fam === "evm");
/* default coins: c, net, contract ("" = native coin), decimals, withdrawal fee, min withdrawal, min deposit (coin units), sweep minimum (USDT value) */
const T = (c, net, contract, dec, fee, minWd, minDep, sweepMin, off) => ({c, net, contract, dec, fee, minWd, minDep, sweepMin, stable: c === "USDT" || c === "USDC", dep: !off, wd: !off});
export const DEF_COINS = [
  T("USDT", "eth", "0xdAC17F958D2ee523a2206206994597C13D831ec7", 6, 1.5, 10, 1, 100), T("USDC", "eth", "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", 6, 1.5, 10, 1, 100), T("ETH", "eth", "", 18, 0.0004, 0.002, 0.0005, 100),
  T("USDT", "bsc", "0x55d398326f99059fF775485246999027B3197955", 18, 0.1, 10, 1, 10), T("USDC", "bsc", "0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d", 18, 0.1, 10, 1, 10), T("BNB", "bsc", "", 18, 0.0005, 0.01, 0.001, 10),
  T("USDT", "pol", "0xc2132D05D31c914a87C6611C10748AEb04B58e8F", 6, 0.1, 10, 1, 10), T("USDC", "pol", "0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359", 6, 0.1, 10, 1, 10), T("POL", "pol", "", 18, 0.1, 2, 1, 10),
  T("USDT", "arb", "0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9", 6, 0.1, 10, 1, 10), T("USDC", "arb", "0xaf88d065e77c8cC2239327C5EDb3A432268e5831", 6, 0.1, 10, 1, 10), T("ETH", "arb", "", 18, 0.0001, 0.002, 0.0005, 10),
  T("USDT", "op", "0x94b008aA00579c1307B0EF2c499aD98a8ce58e58", 6, 0.1, 10, 1, 10), T("USDC", "op", "0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85", 6, 0.1, 10, 1, 10), T("ETH", "op", "", 18, 0.0001, 0.002, 0.0005, 10),
  T("USDC", "base", "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", 6, 0.1, 10, 1, 10), T("USDT", "base", "0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2", 6, 0.1, 10, 1, 10, true), T("ETH", "base", "", 18, 0.0001, 0.002, 0.0005, 10),
  T("USDT", "avax", "0x9702230A8Ea53601f5cD2dc00fDBc13d4dF4A8c7", 6, 0.1, 10, 1, 10), T("USDC", "avax", "0xB97EF9Ef8734C71904D8002F8b6Bc66Dd9c48a6E", 6, 0.1, 10, 1, 10), T("AVAX", "avax", "", 18, 0.01, 0.1, 0.01, 10),
  T("USDT", "tron", "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t", 6, 1, 10, 1, 50), Object.assign(T("TRX", "tron", "", 6, 1, 10, 1, 10), {wd: false}),   /* v8.2: TRX = deposit only */
  Object.assign(T("SOL", "sol", "", 9, 0.01, 0.1, 0.01, 10), {wd: false})                                                                        /* v8.2: SOL = deposit only */
];
const DEF_CFG = {mode: "", xpub: "", xpubTron: "", hot: {}, dest: {evm: "", tron: ""}, nets: {}, coins: {}, custom: [], rpc: {},
  auto: {on: false, min: 0, max: 100, cooldownMin: 60, dayMax: 1000}, tronFeeLimit: 60, keyViews: true};

/* ---------- config ---------- */
const rows = async q => (await q.all()).results;
export async function loadCfg(db){
  let c = {}; try { const r = await db.prepare("SELECT v FROM secrets WHERE k = 'hdw'").first(); c = r ? JSON.parse(r.v) : {}; } catch {}
  const o = Object.assign({}, DEF_CFG, c);
  ["hot", "dest", "nets", "coins", "rpc"].forEach(k => o[k] = Object.assign({}, DEF_CFG[k], c[k] || {}));
  o.auto = Object.assign({}, DEF_CFG.auto, c.auto || {});
  if (!o.mode && o.xpub) o.mode = "xpub";              /* v7.8 xpub config */
  return o;
}
async function saveCfg(db, c){ await db.prepare("INSERT OR REPLACE INTO secrets (k, v, t) VALUES ('hdw', ?, ?)").bind(JSON.stringify(c), now()).run(); }
const cid = (c, net) => c + "@" + net;
export function coinList(cfg){
  const base = DEF_COINS.concat((cfg.custom || []).map(x => Object.assign({sweepMin: 10, dep: true, wd: true, fee: 0, minWd: 0, minDep: 0}, x, {custom: true})));
  return base.map(x => { const o = Object.assign({}, x, cfg.coins[cid(x.c, x.net)] || {}); o.id = cid(o.c, o.net); return o; }).filter(x => NETS[x.net]);
}
const netOn = (cfg, net, k) => { const n = cfg.nets[net] || {}, f = NETS[net].fam; return n[k] !== false && (f !== "tron" || !!cfg.xpubTron) && (f !== "sol" || (cfg.mode === "seed" && k === "dep")); };
const coinOf = (cfg, c, net) => coinList(cfg).find(x => x.c === c && x.net === net);
const rpcUrls = (cfg, net) => { const u = String(cfg.rpc[net] || "").trim(); return (u ? [u] : []).concat(NETS[net].rpc || []); };
const destOf = (cfg, net, coin) => { const d = cfg.dest || {}; return String((coin && d[coin + "@" + net]) || d[net] || d[NETS[net].fam] || "").trim(); };   /* v8.3: coin@net > network > family */

/* ---------- encrypted keys ---------- */
async function keyRow(db){ const r = await db.prepare("SELECT v FROM secrets WHERE k = 'hdw_keys'").first(); return r ? JSON.parse(r.v) : null; }
/* decrypts what is needed for signing; throws a clear error when the seed or SEED_KEY is missing */
async function keys(env, db, which){
  const r = await keyRow(db); if (!r) throw new Error("No seed on the server (watch-only mode)");
  if (!env.SEED_KEY) throw new Error("SEED_KEY secret is missing on the server");
  if (r.tag !== K.keyTag(env.SEED_KEY)) throw new Error("SEED_KEY changed: enter the seed phrase again");
  return K.unseal(env.SEED_KEY, which, r[which]);
}
async function seedState(env, db){
  const r = await keyRow(db);
  return {stored: !!r, keyOk: !!env.SEED_KEY && !!r && r.tag === K.keyTag(env.SEED_KEY), hasKey: !!env.SEED_KEY, t: r ? r.t : 0};
}

/* ---------- network helpers ---------- */
const TO = ms => AbortSignal.timeout(ms);
class RpcErr extends Error { constructor(m, rpc){ super(m); this.rpc = rpc; } }
async function rpc(cfg, net, method, params){
  let last;
  for (const url of rpcUrls(cfg, net)){
    try {
      const r = await fetch(url, {method: "POST", headers: {"content-type": "application/json"}, body: JSON.stringify({jsonrpc: "2.0", id: 1, method, params}), signal: TO(9000)});
      const j = await r.json();
      if (j.error){ const m = String(j.error.message || "rpc error"); if (/archive|limit|rate|too many|not supported|range|unauthor|token/i.test(m) && method !== "eth_sendRawTransaction"){ last = new RpcErr(m, true); continue; } throw new RpcErr(m, true); }
      return j.result;
    } catch (e) { if (e instanceof RpcErr && !(/archive|limit|rate|too many|not supported|range|unauthor|token/i.test(e.message))) throw e; last = e; }
  }
  throw last || new Error("rpc failed");
}
async function rpcBatch(cfg, net, calls){
  for (const url of rpcUrls(cfg, net)){
    try {
      const r = await fetch(url, {method: "POST", headers: {"content-type": "application/json"}, body: JSON.stringify(calls.map((c, i) => ({jsonrpc: "2.0", id: i, method: c[0], params: c[1]}))), signal: TO(9000)});
      const j = await r.json(); if (!Array.isArray(j)) continue;
      const out = new Array(calls.length).fill(undefined); for (const x of j) out[x.id] = x.error ? undefined : x.result;
      if (out.every(x => x === undefined)) continue;
      return out;
    } catch {}
  }
  throw new Error("rpc failed");
}
const H = n => "0x" + BigInt(n).toString(16);
async function tg(env, path, body){
  const h = {"content-type": "application/json"}; if (env.TRONGRID_KEY) h["TRON-PRO-API-KEY"] = env.TRONGRID_KEY;
  const r = await fetch(NETS.tron.api + path, body === undefined ? {headers: h, signal: TO(9000)} : {method: "POST", headers: h, body: JSON.stringify(body), signal: TO(9000)});
  const j = await r.json(); if (j && j.Error) throw new Error(String(j.Error).slice(0, 120)); return j;
}
const PX = new Map();
async function price(co){
  if (co.stable) return 1;
  const sym = (co.sym || co.c + "USDT").toUpperCase(), c = PX.get(sym); if (c && now() - c.t < 30e3) return c.p;
  for (const h of ["https://data-api.binance.vision", "https://api.binance.com", "https://api1.binance.com"]){
    try { const j = await (await fetch(`${h}/api/v3/ticker/price?symbol=${sym}`, {signal: TO(6000)})).json(); const p = +j.price; if (p > 0){ PX.set(sym, {p, t: now()}); return p; } } catch {}
  }
  return 0;
}
/* USDT micro value of a raw amount */
function usdOf(co, raw, px){
  if (co.stable) return Number(co.dec >= 6 ? BigInt(raw) / 10n ** BigInt(co.dec - 6) : BigInt(raw) * 10n ** BigInt(6 - co.dec));
  return Math.floor(Number(K.formatUnits(raw, co.dec)) * px * MICRO);
}
async function st(db, k){ const r = await db.prepare("SELECT v FROM hd_state WHERE k = ?").bind(k).first(); return r ? JSON.parse(r.v) : null; }
async function setSt(db, k, v){ await db.prepare("INSERT OR REPLACE INTO hd_state (k, v, t) VALUES (?, ?, ?)").bind(k, JSON.stringify(v), now()).run(); }
async function lock(db, k, ms){
  const t = now();
  const r = await db.prepare("INSERT INTO hd_lock (k, until) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET until = excluded.until WHERE hd_lock.until < ?").bind(k, t + ms, t).run();
  return !!r.meta.changes;
}
const unlock = (db, k) => db.prepare("DELETE FROM hd_lock WHERE k = ?").bind(k).run();
const rid = p => p + now().toString(36) + Math.random().toString(36).slice(2, 7);
const short = a => String(a || "").slice(0, 8) + "…" + String(a || "").slice(-4);

/* ---------- addresses ---------- */
async function evmAddr(db, uid, cfg, create = true){
  let r = await db.prepare("SELECT idx, addr FROM addrs WHERE uid = ?").bind(uid).first();
  if (r || !create) return r;
  if (!cfg.xpub) return null;
  for (let tries = 0; tries < 4; tries++){
    const mx = await db.prepare("SELECT COALESCE(MAX(idx), -1) AS m FROM addrs").first();
    const idx = mx.m + 1, addr = K.evmAddrAt(cfg.xpub, idx).toLowerCase();
    const ins = await db.prepare("INSERT OR IGNORE INTO addrs (uid, idx, addr, t) VALUES (?, ?, ?, ?)").bind(uid, idx, addr, now()).run();
    if (ins.meta.changes) return {idx, addr};
    r = await db.prepare("SELECT idx, addr FROM addrs WHERE uid = ?").bind(uid).first(); if (r) return r;
  }
  throw new Error("Could not create a deposit address. Try again.");
}
async function tronAddr(db, uid, cfg, create = true){
  let r = await db.prepare("SELECT idx, addr FROM hd_tron WHERE uid = ?").bind(uid).first();
  if (r || !create || !cfg.xpubTron) return r;
  const e = await evmAddr(db, uid, cfg); if (!e) return null;              /* same index as the EVM address */
  const addr = K.tronAddrAt(cfg.xpubTron, e.idx);
  await db.prepare("INSERT OR IGNORE INTO hd_tron (uid, idx, addr, t) VALUES (?, ?, ?, ?)").bind(uid, e.idx, addr, now()).run();
  return db.prepare("SELECT idx, addr FROM hd_tron WHERE uid = ?").bind(uid).first();
}
/* v8.2 Solana addresses (same index as the EVM address). The m/44'/501' node is kept sealed with SEED_KEY in hdw_keys.solX */
let SOL_T = false;
async function solTable(db){ if (SOL_T) return; await db.prepare("CREATE TABLE IF NOT EXISTS hd_sol (uid TEXT PRIMARY KEY, idx INTEGER NOT NULL UNIQUE, addr TEXT NOT NULL UNIQUE, t INTEGER NOT NULL)").run(); SOL_T = true; }
async function solRoot(env, db){
  const r = await keyRow(db); if (!r) throw new Error("No seed on the server (watch-only mode)");
  if (r.solX) return keys(env, db, "solX");
  const mn = await keys(env, db, "mn"), root = K.solRootFromSeed(await K.mnemonicSeed(mn));
  r.solX = await K.seal(env.SEED_KEY, "solX", root);
  await db.prepare("INSERT OR REPLACE INTO secrets (k, v, t) VALUES ('hdw_keys', ?, ?)").bind(JSON.stringify(r), now()).run();
  return root;
}
async function solAddr(env, db, uid, cfg, create = true){
  await solTable(db);
  let r = await db.prepare("SELECT idx, addr FROM hd_sol WHERE uid = ?").bind(uid).first();
  if (r || !create || cfg.mode !== "seed") return r;
  const e = await evmAddr(db, uid, cfg); if (!e) return null;
  const addr = K.solAddrAt(await solRoot(env, db), e.idx);
  await db.prepare("INSERT OR IGNORE INTO hd_sol (uid, idx, addr, t) VALUES (?, ?, ?, ?)").bind(uid, e.idx, addr, now()).run();
  return db.prepare("SELECT idx, addr FROM hd_sol WHERE uid = ?").bind(uid).first();
}
const isOurs = async (db, a) => { try { await solTable(db); } catch {} return !!(await db.prepare("SELECT 1 FROM addrs WHERE addr = ? UNION SELECT 1 FROM hd_tron WHERE addr = ? UNION SELECT 1 FROM hd_sol WHERE addr = ?").bind(String(a).toLowerCase(), a, a).first()); };

/* ---------- credit a deposit ---------- */
async function credit(env, ctx, cfg, d){
  const db = env.DB, co = coinOf(cfg, d.coin, d.net); if (!co) return;
  if (await db.prepare("SELECT 1 FROM hd_dep WHERE id = ?").bind(d.id).first()) return;
  if (await db.prepare("SELECT 1 FROM deposits WHERE id = ?").bind(d.id).first()) return;   /* already credited by v7.8 */
  const px = await price(co); if (!px) throw new Error("price unavailable");               /* retry next run */
  const amt = Number(K.formatUnits(d.raw, co.dec)), usd = usdOf(co, d.raw, px), ok = amt + 1e-12 >= +co.minDep;
  const ins = await db.prepare("INSERT OR IGNORE INTO hd_dep (id, uid, net, coin, addr, raw, amt, usd, price, tx, block, status, t) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(d.id, d.uid, d.net, d.coin, d.addr, String(d.raw), amt, usd, px, d.tx || "", d.block || 0, ok ? "crediting" : "below_min", now()).run();
  if (!ins.meta.changes) return;
  const nn = NETS[d.net].name;
  if (!ok){ await ctx.notify(db, d.uid, "Deposit below minimum", `${amt} ${d.coin} (${nn}) is below the minimum deposit of ${co.minDep} ${d.coin} and was not credited. Please contact support.`, "bad", "#/deposit"); return; }
  await finishCredit(env, ctx, {id: d.id, uid: d.uid, coin: d.coin, net: d.net, amt, usd, addr: d.addr});
}
async function finishCredit(env, ctx, d){
  const db = env.DB;
  const led = await db.prepare("SELECT 1 FROM ledger WHERE ref = ? AND kind = 'deposit'").bind(d.id).first();
  /* v8.5.3 status change + Spot credit in one batch: a deposit is credited exactly once, even if the cron runs it twice */
  const m = led ? null : ctx.moveStmts(db, d.uid, "spot", d.usd / MICRO, "deposit", d.id, `${d.coin} deposit (${NETS[d.net].name})`, true);
  const up = db.prepare("UPDATE hd_dep SET status = 'credited' WHERE id = ? AND status != 'credited'").bind(d.id);
  const r = m ? await db.batch([m.ins, up, m.upd, m.led]) : [null, await up.run()];
  if (!r[1].meta.changes) return;   /* already credited by another run: no second message */
  /* v8.5.4 the money is in: messages and the sweep can't fail the scan (a failure here used to let a native deposit be scanned again) */
  try {
  const u = await db.prepare("SELECT name FROM users WHERE id = ?").bind(d.uid).first();
  const usd = (d.usd / MICRO).toFixed(2), coinTxt = `${+d.amt.toFixed(8)} ${d.coin}`;
  await ctx.alert(env, d.uid, "Deposit received", `+${coinTxt} (${NETS[d.net].name})${d.coin === "USDT" ? "" : " ≈ " + usd + " USDT"} credited to your Spot wallet`, "ok", "#/assets",
    {admins: true, adminTitle: "New deposit", adminBody: `${u ? u.name : "User"}: ${coinTxt} on ${NETS[d.net].name} (${usd} USDT)`, adminLink: "#/admin/realfin"});
  await ctx.feed(db, d.uid, u ? u.name : "User", "dep", `Deposit ${coinTxt} (${NETS[d.net].name}) = ${usd} USDT`, "#/admin/realfin");
  await queueSweep(db, d.net, d.coin, d.addr, d.uid);
  } catch (e) { console.log("deposit after-credit", e && e.message); }
}
async function queueSweep(db, net, coin, addr, uid){
  const a = await db.prepare("SELECT id, status FROM hd_sweep WHERE net = ? AND coin = ? AND addr = ? AND status IN ('new','wait','gas_sent','sent','failed')").bind(net, coin, addr).first();
  if (a){ if (a.status === "wait") await db.prepare("UPDATE hd_sweep SET status = 'new', err = '', upd = ? WHERE id = ?").bind(now(), a.id).run(); return; }
  const f = NETS[net].fam, r = await db.prepare(`SELECT idx FROM ${f === "tron" ? "hd_tron" : f === "sol" ? "hd_sol" : "addrs"} WHERE uid = ?`).bind(uid).first();
  if (!r) return;
  await db.prepare("INSERT INTO hd_sweep (id, net, coin, addr, uid, idx, status, t, upd) VALUES (?, ?, ?, ?, ?, ?, 'new', ?, ?)").bind(rid("s"), net, coin, addr, uid, r.idx, now(), now()).run();
}

/* ---------- deposit scanners ---------- */
const TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
async function scanLogs(env, ctx, cfg, net){
  const db = env.DB, n = NETS[net], toks = coinList(cfg).filter(x => x.net === net && x.contract);
  if (!toks.length) return;
  const latest = parseInt(await rpc(cfg, net, "eth_blockNumber", []), 16), safe = latest - n.conf;
  let cur = await st(db, "logs:" + net);
  if (!cur){ const old = (net === "bsc" || net === "eth") ? await db.prepare("SELECT last FROM chainstate WHERE chain = ?").bind(net).first() : null; cur = {last: old ? old.last : safe - 20}; }
  const all = await rows(db.prepare("SELECT uid, addr FROM addrs"));
  const by = new Map(all.map(x => [x.addr.toLowerCase(), x]));
  for (let loop = 0; loop < 2; loop++){
    const from = cur.last + 1, to = Math.min(safe, from + n.range - 1); if (to < from) break;
    if (by.size){
      const keys = [...by.keys()];
      for (let i = 0; i < keys.length; i += 400){
        const logs = await rpc(cfg, net, "eth_getLogs", [{address: toks.map(x => x.contract), fromBlock: H(from), toBlock: H(to), topics: [TRANSFER, null, keys.slice(i, i + 400).map(a => "0x" + a.slice(2).padStart(64, "0"))]}]);
        for (const lg of logs || []){
          if (lg.removed) continue;
          const dest = "0x" + String(lg.topics[2]).slice(-40).toLowerCase(), u = by.get(dest), co = toks.find(x => x.contract.toLowerCase() === String(lg.address).toLowerCase());
          if (!u || !co) continue;
          const raw = BigInt(lg.data === "0x" ? 0 : lg.data); if (raw <= 0n) continue;
          await credit(env, ctx, cfg, {id: `${net}:${lg.transactionHash}:${parseInt(lg.logIndex, 16)}`, uid: u.uid, net, coin: co.c, addr: dest, raw, tx: lg.transactionHash, block: parseInt(lg.blockNumber, 16)});
        }
      }
    }
    cur = {last: to, t: now()}; await setSt(db, "logs:" + net, cur);
  }
}
/* pick deposit addresses to check: recently opened first, then a rotating slice of everyone */
async function pickAddrs(db, table, k, n){
  const hot = await rows(db.prepare(`SELECT a.uid, a.idx, a.addr FROM ${table} a JOIN hd_seen s ON s.uid = a.uid WHERE s.t > ? ORDER BY s.t DESC LIMIT ?`).bind(now() - 3 * 864e5, Math.ceil(n / 2)));
  const c = (await st(db, "rot:" + k)) || {i: -1};
  let rest = await rows(db.prepare(`SELECT uid, idx, addr FROM ${table} WHERE idx > ? ORDER BY idx LIMIT ?`).bind(c.i, n - hot.length));
  if (rest.length < n - hot.length){ const more = await rows(db.prepare(`SELECT uid, idx, addr FROM ${table} WHERE idx <= ? ORDER BY idx LIMIT ?`).bind(c.i, n - hot.length - rest.length)); rest = rest.concat(more); }
  if (rest.length) await setSt(db, "rot:" + k, {i: rest[rest.length - 1].idx});
  const m = new Map(); hot.concat(rest).forEach(x => m.set(x.uid, x)); return [...m.values()];
}
/* EVM native coins: balance at a confirmed block minus what we expect (our own sweeps / gas top-ups are booked in hd_op) */
async function scanNative(env, ctx, cfg, net){
  const db = env.DB, n = NETS[net], co = coinList(cfg).find(x => x.net === net && !x.contract); if (!co) return;
  const list = await pickAddrs(db, "addrs", "nat:" + net, 40); if (!list.length) return;
  const latest = parseInt(await rpc(cfg, net, "eth_blockNumber", []), 16), safe = latest - Math.min(n.conf, 60);
  const bals = await rpcBatch(cfg, net, list.map(a => ["eth_getBalance", [a.addr, H(safe)]]));
  for (let i = 0; i < list.length; i++){
    const a = list[i], b = bals[i]; if (b === undefined || b === null) continue;
    const ops = await rows(db.prepare("SELECT id, delta, block FROM hd_op WHERE net = ? AND addr = ?").bind(net, a.addr));
    if (ops.some(o => o.block == null || o.delta == null)) continue;                 /* our own tx not settled yet */
    const nb = await db.prepare("SELECT known FROM hd_nbal WHERE net = ? AND addr = ?").bind(net, a.addr).first();
    let known = BigInt(nb ? nb.known : 0);
    const fold = ops.filter(o => o.block <= safe); fold.forEach(o => known += BigInt(o.delta));
    const bal = BigInt(b), diff = bal - known;
    if (diff > 0n){
      /* v8.5.4 id from the balance change itself (not the block): the same change can never be credited twice */
      await credit(env, ctx, cfg, {id: `${net}:nat:${a.addr}:${known}:${bal}`, uid: a.uid, net, coin: co.c, addr: a.addr, raw: diff, tx: "", block: safe});
    }
    /* diff < 0: something left the address that we did not send (e.g. the admin used the exported key): follow the chain */
    const stmts = fold.map(o => db.prepare("DELETE FROM hd_op WHERE id = ?").bind(o.id));
    stmts.push(db.prepare("INSERT OR REPLACE INTO hd_nbal (net, addr, known, t) VALUES (?, ?, ?, ?)").bind(net, a.addr, bal.toString(), now()));
    await db.batch(stmts);
  }
}
async function scanTron(env, ctx, cfg){
  const db = env.DB, toks = coinList(cfg).filter(x => x.net === "tron"), nat = toks.find(x => !x.contract);
  const list = await pickAddrs(db, "hd_tron", "tron", env.TRONGRID_KEY ? 8 : 4); if (!list.length) return;
  const hotHex = cfg.hot && cfg.hot.tron ? K.tronToHex(cfg.hot.tron) : "", since = now() - 7 * 864e5;
  /* v8.5.4 dust can't hide a deposit: tokens are asked for by their own contract (fake-token spam never shows up), every list is paged
     (up to 4 pages of 50), and pure dust (< 1% of the minimum deposit) is skipped without a "below minimum" message */
  const pages = async url => { const out = []; let fp = "";
    for (let i = 0; i < 4; i++){ const j = await tg(env, url + (fp ? "&fingerprint=" + encodeURIComponent(fp) : "")); out.push(...(j.data || [])); fp = j.meta && j.meta.fingerprint; if (!fp || !(j.data || []).length) break; }
    return out; };
  const dust = (co, raw) => { try { return raw * 100n < K.parseUnits(String(co.minDep || 0), co.dec); } catch { return false; } };
  for (const a of list){
    for (const co of toks.filter(t => t.contract)){
      for (const x of await pages(`/v1/accounts/${a.addr}/transactions/trc20?only_to=true&only_confirmed=true&limit=50&min_timestamp=${since}&contract_address=${co.contract}`)){
        if (!x.token_info || x.token_info.address !== co.contract || x.type !== "Transfer" || x.to !== a.addr || x.from === (cfg.hot || {}).tron) continue;
        const raw = BigInt(x.value); if (dust(co, raw)) continue;
        await credit(env, ctx, cfg, {id: `tron:${x.transaction_id}:${co.c}:${x.value}`, uid: a.uid, net: "tron", coin: co.c, addr: a.addr, raw, tx: x.transaction_id, block: 0});
      }
    }
    if (!nat) continue;
    const me = K.tronToHex(a.addr);
    for (const x of await pages(`/v1/accounts/${a.addr}/transactions?only_to=true&only_confirmed=true&limit=50&min_timestamp=${since}`)){
      const c = x.raw_data && x.raw_data.contract && x.raw_data.contract[0], v = c && c.parameter && c.parameter.value;
      if (!c || c.type !== "TransferContract" || !v || String(v.to_address).toLowerCase() !== me || (x.ret && x.ret[0] && x.ret[0].contractRet !== "SUCCESS")) continue;
      if (hotHex && String(v.owner_address).toLowerCase() === hotHex) continue;          /* our own gas top-up */
      if (dust(nat, BigInt(v.amount))) continue;
      await credit(env, ctx, cfg, {id: `tron:${x.txID}`, uid: a.uid, net: "tron", coin: "TRX", addr: a.addr, raw: BigInt(v.amount), tx: x.txID, block: x.blockNumber || 0});
    }
  }
}

/* v8.2 Solana: finalized balance minus what we expect (same bookkeeping as EVM native coins: hd_nbal + hd_op) */
async function scanSol(env, ctx, cfg){
  const db = env.DB, co = coinOf(cfg, "SOL", "sol"); if (!co) return; await solTable(db);
  const list = await pickAddrs(db, "hd_sol", "sol", 60); if (!list.length) return;
  const res = await rpc(cfg, "sol", "getMultipleAccounts", [list.map(a => a.addr), {commitment: "finalized", encoding: "base64", dataSlice: {offset: 0, length: 0}}]);
  const slot = res && res.context ? +res.context.slot : 0; if (!slot || !Array.isArray(res.value)) throw new Error("Solana RPC returned no data");
  for (let i = 0; i < list.length; i++){
    const a = list[i], v = res.value[i], bal = BigInt(v ? v.lamports : 0);
    const ops = await rows(db.prepare("SELECT id, delta, block FROM hd_op WHERE net = 'sol' AND addr = ?").bind(a.addr));
    if (ops.some(o => o.block == null || o.delta == null)) continue;
    const nb = await db.prepare("SELECT known FROM hd_nbal WHERE net = 'sol' AND addr = ?").bind(a.addr).first();
    let known = BigInt(nb ? nb.known : 0);
    const fold = ops.filter(o => o.block <= slot); fold.forEach(o => known += BigInt(o.delta));
    const diff = bal - known;
    if (diff > 0n) await credit(env, ctx, cfg, {id: `sol:nat:${a.addr}:${slot}`, uid: a.uid, net: "sol", coin: "SOL", addr: a.addr, raw: diff, tx: "", block: slot});
    const stmts = fold.map(o => db.prepare("DELETE FROM hd_op WHERE id = ?").bind(o.id));
    stmts.push(db.prepare("INSERT OR REPLACE INTO hd_nbal (net, addr, known, t) VALUES ('sol', ?, ?, ?)").bind(a.addr, bal.toString(), now()));
    await db.batch(stmts);
  }
}
/* v8.2 Solana sweep: the deposit address pays its own fee (5000 lamports) and sends everything else to the destination */
const SOL_FEE = 5000n;
async function sweepSol(env, ctx, cfg, s, co, dest){
  const db = env.DB, addr = s.addr;
  if (s.status === "sent"){
    const st = await rpc(cfg, "sol", "getSignatureStatuses", [[s.tx], {searchTransactionHistory: true}]), x = st && st.value && st.value[0];
    if (x && x.confirmationStatus === "finalized"){
      if (!x.err){ await db.prepare("UPDATE hd_op SET block = ? WHERE id = ?").bind(+x.slot, "s" + s.id).run(); return setSw(db, s, {status: "done", err: ""}); }
      await db.prepare("UPDATE hd_op SET delta = ?, block = ? WHERE id = ?").bind((-SOL_FEE).toString(), +x.slot, "s" + s.id).run();
      return setSw(db, s, {status: "failed", err: "Sweep failed on chain"});
    }
    if (!x && now() - s.upd > 150e3){ await db.prepare("DELETE FROM hd_op WHERE id = ?").bind("s" + s.id).run(); return setSw(db, s, {status: "new", err: "Sweep dropped, retrying"}); }
    return;
  }
  if ((await rows(db.prepare("SELECT 1 FROM hd_op WHERE net = 'sol' AND addr = ? AND block IS NULL").bind(addr))).length) return;
  const priv = K.solPrivAt(await solRoot(env, db), s.idx);
  if (K.solAddrOfPriv(priv) !== addr) return setSw(db, s, {status: "failed", err: "Key does not match the deposit address"});
  const b = await rpc(cfg, "sol", "getBalance", [addr, {commitment: "finalized"}]), bal = BigInt(b && b.value != null ? b.value : 0);
  if (bal <= SOL_FEE) return setSw(db, s, {status: "done", err: "Nothing to sweep"});
  const px = await price(co); if (!px) return;
  if (!s.force && usdOf(co, bal, px) < (+co.sweepMin || 0) * MICRO) return setSw(db, s, {status: "wait", err: `Below sweep minimum (${co.sweepMin} USDT)`});
  const bh = await rpc(cfg, "sol", "getLatestBlockhash", [{commitment: "finalized"}]), amt = bal - SOL_FEE;
  const t = K.solTransfer(priv, dest, amt, bh.value.blockhash);
  await db.prepare("INSERT OR REPLACE INTO hd_op (id, net, addr, delta, tx, block, t) VALUES (?, 'sol', ?, ?, ?, NULL, ?)").bind("s" + s.id, addr, (-bal).toString(), t.sig, now()).run();
  try { await rpc(cfg, "sol", "sendTransaction", [t.raw, {encoding: "base64", preflightCommitment: "finalized"}]); }
  catch (e){ await db.prepare("DELETE FROM hd_op WHERE id = ?").bind("s" + s.id).run(); return setSw(db, s, {status: "failed", err: String(e.message || e).slice(0, 150)}); }
  return setSw(db, s, {status: "sent", tx: t.sig, raw: t.raw, amt: amt.toString(), err: ""});
}

/* ---------- sending (hot wallet + deposit addresses) ---------- */
async function feeData(cfg, net){
  const n = NETS[net];
  if (!n.eip1559){ const gp = BigInt(await rpc(cfg, net, "eth_gasPrice", [])); const p = gp * 11n / 10n; return {gasPrice: p, max: p}; }
  const [blk, tipH] = await rpcBatch(cfg, net, [["eth_getBlockByNumber", ["latest", false]], ["eth_maxPriorityFeePerGas", []]]);
  const base = BigInt((blk && blk.baseFeePerGas) || 0); let tip = tipH ? BigInt(tipH) : GWEI;
  if (n.minTip && tip < n.minTip) tip = n.minTip;
  const maxFee = base * 2n + tip; return {maxFee, tip, max: maxFee};
}
async function l1Fee(cfg, net){
  if (!NETS[net].l1) return 0n;
  try { const r = await rpc(cfg, net, "eth_call", [{to: "0x420000000000000000000000000000000000000F", data: "0xf1c7a58b" + (300).toString(16).padStart(64, "0")}, "latest"]); return BigInt(r) * 2n; }
  catch { return 20000000000000n; }      /* 0.00002 ETH when the oracle can not be read */
}
async function estGas(cfg, net, from, to, value, data){
  try { const g = BigInt(await rpc(cfg, net, "eth_estimateGas", [{from, to, value: H(value), data}])); return g * 13n / 10n + 1000n; }
  catch (e) { if (data && data !== "0x") return null; return net === "arb" ? 600000n : 21000n; }
}
/* hot wallet nonce: max(chain pending count, our last used + 1 if recent) */
async function hotNonce(db, cfg, net, addr){
  const p = parseInt(await rpc(cfg, net, "eth_getTransactionCount", [addr, "pending"]), 16), s = await st(db, "nonce:" + net);
  return s && now() - s.t < 15 * 60e3 && s.n > p ? s.n : p;
}
async function send(cfg, net, raw){
  try { return {ok: true, hash: await rpc(cfg, net, "eth_sendRawTransaction", [raw])}; }
  catch (e) { const m = String(e.message || e); if (/already known|known transaction|already imported/i.test(m)) return {ok: true}; return {ok: false, fatal: e instanceof RpcErr, msg: m}; }
}
async function tronRef(env){ const b = await tg(env, "/wallet/getblock", {detail: false}); const h = b.block_header.raw_data; return {number: h.number, id: b.blockID, timestamp: h.timestamp}; }
async function tronBroadcast(env, hexTx){
  try { const r = await tg(env, "/wallet/broadcasthex", {transaction: hexTx}); if (r.result) return {ok: true};
    let m = r.message || r.code || "rejected"; try { if (/^[0-9a-f]+$/i.test(m)) m = new TextDecoder().decode(K.unhex(m)); } catch {}
    return {ok: false, fatal: true, msg: String(r.code || "") + " " + m}; }
  catch (e) { return {ok: false, fatal: false, msg: String(e.message || e)}; }
}
const tronBal = async (env, a) => { const j = await tg(env, "/wallet/getaccount", {address: a, visible: true}); return {sun: BigInt(j.balance || 0), exists: !!j.address}; };
async function trc20Bal(env, contract, a){
  const j = await tg(env, "/wallet/triggerconstantcontract", {owner_address: a, contract_address: contract, function_selector: "balanceOf(address)", parameter: K.tronToHex(a).slice(2).padStart(64, "0"), visible: true});
  return BigInt("0x" + ((j.constant_result || [])[0] || "0"));
}
let EFEE = null;
async function energyFee(env){ if (EFEE && now() - EFEE.t < 3600e3) return EFEE.v; const j = await tg(env, "/wallet/getchainparameters"); const p = (j.chainParameter || []).find(x => x.key === "getEnergyFee"); EFEE = {v: BigInt((p && p.value) || 210), t: now()}; return EFEE.v; }
async function trc20Energy(env, from, contract, to, amount){
  const j = await tg(env, "/wallet/triggerconstantcontract", {owner_address: from, contract_address: contract, function_selector: "transfer(address,uint256)", parameter: K.trc20Data(to, amount), visible: true});
  return BigInt(j.energy_used || 130000);
}
/* EVM receipt check -> "ok" | "fail" | "wait" | "gone" (not found and its nonce was used by something else) */
async function evmTxState(cfg, net, hash, from, nonce){
  const [rc, latest, cnt] = await rpcBatch(cfg, net, [["eth_getTransactionReceipt", [hash]], ["eth_blockNumber", []], ["eth_getTransactionCount", [from, "latest"]]]);
  if (rc){ const conf = parseInt(latest, 16) - parseInt(rc.blockNumber, 16); if (rc.status !== "0x1") return {s: "fail", rc}; return conf >= Math.min(NETS[net].conf, 12) ? {s: "ok", rc} : {s: "wait"}; }
  if (nonce != null && cnt != null && parseInt(cnt, 16) > nonce){ const tx = await rpc(cfg, net, "eth_getTransactionByHash", [hash]).catch(() => null); if (!tx) return {s: "gone"}; }
  return {s: "missing"};
}
async function tronTxState(env, id, exp){
  const j = await tg(env, "/walletsolidity/gettransactioninfobyid", {value: id});
  if (j && j.id){ const r = j.receipt && j.receipt.result; if (j.result === "FAILED" || (r && r !== "SUCCESS")) return {s: "fail", info: j}; return {s: "ok", info: j}; }
  if (exp && now() > exp + 90e3){ const u = await tg(env, "/wallet/gettransactionbyid", {value: id}); if (!u || !u.txID) return {s: "gone"}; }
  return {s: "missing"};
}
const evmCost = rc => BigInt(rc.gasUsed) * BigInt(rc.effectiveGasPrice || 0) + BigInt(rc.l1Fee || 0);

/* ---------- withdrawals ---------- */
const WD_OPEN = ["review", "queued", "sending", "sent", "failed"];
const wdLabel = w => ({review: "Processing", queued: "Processing", sending: "Sending", sent: "Sending", failed: "Processing", paid: "Completed", cancelled: "Cancelled" + (w.reason ? ": " + w.reason : "")}[w.status] || w.status);
async function hotKey(env, db, fam){ const h = await keys(env, db, fam === "tron" ? "tronHot" : "evmHot"); return K.unhex(h); }
/* sign + broadcast one payout from the hot wallet. Caller has claimed the row (status 'sending'). */
async function payOut(env, ctx, cfg, w){
  const db = env.DB, n = NETS[w.net], co = coinOf(cfg, w.coin, w.net);
  let stage = 0;   /* 1 = signed tx saved as 'sent': from here on never hand the row back (that could pay twice) */
  const back = async (status, err) => { await db.prepare("UPDATE hd_wd SET status = ?, err = ?, upd = ? WHERE id = ?").bind(status, String(err).slice(0, 200), now(), w.id).run(); return {ok: false, err, status}; };
  if (!co) return back("review", "Coin is no longer configured");
  if (cfg.mode !== "seed") return back("review", "Watch-only mode: pay from your own wallet and use Mark paid");
  const lk = "hot:" + w.net; if (!(await lock(db, lk, 60e3))) return back(w.prev || "queued", "Hot wallet busy, try again in a minute");
  try {
    const priv = await hotKey(env, db, n.fam), raw = BigInt(K.parseUnits(w.send, co.dec));
    if (n.fam === "tron"){
      const from = cfg.hot.tron; if (K.tronAddrOfPriv(priv) !== from) return back("review", "Hot wallet key mismatch");
      const acct = await tronBal(env, from), feeLim = BigInt(Math.round((+cfg.tronFeeLimit || 60) * 1e6));
      let c;
      if (!co.contract){ if (acct.sun < raw + 2000000n) return back("review", "Hot wallet TRX balance too low"); c = {type: "transfer", from, to: w.addr, amount: raw}; }
      else { if ((await trc20Bal(env, co.contract, from)) < raw) return back("review", `Hot wallet ${w.coin} balance too low`); if (acct.sun < feeLim / 2n) return back("review", "Hot wallet needs TRX for energy fees");
        c = {type: "trigger", from, contract: co.contract, data: K.TRC20_TRANSFER + K.trc20Data(w.addr, raw)}; }
      const t = K.tronRaw(await tronRef(env), c, co.contract ? Number(feeLim) : 0), sg = K.signTron(t, priv);
      await db.prepare("UPDATE hd_wd SET status = 'sent', tx = ?, raw = ?, exp = ?, err = '', upd = ? WHERE id = ?").bind(t.txID, sg.hex, t.expiration, now(), w.id).run(); stage = 1;
      const b = await tronBroadcast(env, sg.hex);
      if (!b.ok && b.fatal) return back("failed", "Broadcast rejected: " + b.msg);
      return {ok: true, tx: t.txID};
    }
    const from = cfg.hot.evm; if (K.evmAddrOfPriv(priv) !== from) return back("review", "Hot wallet key mismatch");
    const fd = await feeData(cfg, w.net), l1 = await l1Fee(cfg, w.net);
    const to = co.contract || w.addr, data = co.contract ? K.erc20Transfer(w.addr, raw) : "0x", value = co.contract ? 0n : raw;
    const gas = await estGas(cfg, w.net, from, to, value, data); if (!gas) return back("review", "Gas estimate failed (hot wallet token balance too low?)");
    const nb = BigInt(await rpc(cfg, w.net, "eth_getBalance", [from, "latest"]));
    if (nb < value + gas * fd.max + l1) return back("review", `Hot wallet ${n.native} balance too low for this payout + gas`);
    if (co.contract){ const tb = BigInt(await rpc(cfg, w.net, "eth_call", [{to: co.contract, data: K.erc20BalanceOf(from)}, "latest"])); if (tb < raw) return back("review", `Hot wallet ${w.coin} balance too low`); }
    let nonce = await hotNonce(db, cfg, w.net, from), bump = 10n;
    if (w.nonce != null && w.tx){ const cnt = parseInt(await rpc(cfg, w.net, "eth_getTransactionCount", [from, "latest"]), 16); if (cnt <= w.nonce){ nonce = w.nonce; bump = 13n; } }   /* replace the old attempt (same nonce = only one can confirm), never pay twice */
    const tx = Object.assign({chainId: n.chainId, nonce, to, value, data, gas}, n.eip1559 ? {maxFee: fd.maxFee * bump / 10n, tip: fd.tip * bump / 10n} : {gasPrice: fd.gasPrice * bump / 10n});
    const sg = K.signEvm(tx, priv);
    await db.prepare("UPDATE hd_wd SET status = 'sent', tx = ?, raw = ?, nonce = ?, err = '', upd = ? WHERE id = ?").bind(sg.hash, sg.raw, nonce, now(), w.id).run(); stage = 1;
    const b = await send(cfg, w.net, sg.raw);
    if (!b.ok && b.fatal) return back("failed", "Broadcast rejected: " + b.msg);
    await setSt(db, "nonce:" + w.net, {n: nonce + 1, t: now()});
    return {ok: true, tx: sg.hash};
  } catch (e) {
    if (stage){ try { await db.prepare("UPDATE hd_wd SET err = ? WHERE id = ?").bind("Check pending: " + String(e.message || e).slice(0, 150), w.id).run(); } catch {} return {ok: true}; }
    return back(w.prev === "queued" ? "review" : (w.prev || "review"), e.message || "Payout error");
  }
  finally { await unlock(db, lk); }
}
async function claimWd(db, id, from){
  const w = await db.prepare("SELECT * FROM hd_wd WHERE id = ?").bind(id).first(); if (!w || !from.includes(w.status)) return null;
  const r = await db.prepare(`UPDATE hd_wd SET status = 'sending', upd = ? WHERE id = ? AND status = ?`).bind(now(), id, w.status).run();
  return r.meta.changes ? Object.assign(w, {prev: w.status}) : null;
}
async function wdDone(env, ctx, w, tx){
  const db = env.DB, r = await db.prepare("UPDATE hd_wd SET status = 'paid', tx = ?, done = ?, upd = ? WHERE id = ? AND status IN ('sent','review','failed','queued')").bind(tx || w.tx || "", now(), now(), w.id).run();
  if (!r.meta.changes) return false;
  await ctx.alert(env, w.uid, "Withdrawal completed", `${w.send} ${w.coin} was sent to ${short(w.addr)} (${NETS[w.net].name})${tx || w.tx ? " · Tx " + String(tx || w.tx).slice(0, 12) + "…" : ""}`, "ok", "#/withdraw");
  return true;
}
async function checkWd(env, ctx, cfg, w){
  const db = env.DB, n = NETS[w.net];
  const s = n.fam === "tron" ? await tronTxState(env, w.tx, w.exp) : await evmTxState(cfg, w.net, w.tx, cfg.hot.evm, w.nonce);
  if (s.s === "ok") return wdDone(env, ctx, w, w.tx);
  if (s.s === "fail" || s.s === "gone"){
    await db.prepare("UPDATE hd_wd SET status = 'failed', err = ?, upd = ? WHERE id = ? AND status = 'sent'").bind(s.s === "fail" ? "Transaction failed on chain" : "Transaction dropped", now(), w.id).run();
    await ctx.alert(env, null, "Withdrawal payout failed", `${w.send} ${w.coin} (${n.name}) to ${short(w.addr)}: ${s.s === "fail" ? "failed on chain" : "dropped"}. Open Real money to retry or cancel.`, "bad", "#/admin/realfin", {admins: true, adminLink: "#/admin/realfin"});
    return;
  }
  if (s.s === "missing" && n.fam === "evm" && now() - w.upd > 3 * 60e3 && w.raw){ await send(cfg, w.net, w.raw); await db.prepare("UPDATE hd_wd SET upd = ? WHERE id = ?").bind(now(), w.id).run(); }
}
/* auto-pay rules: on, seed mode, amount inside [min, max], no withdrawal to the same address inside the cooldown, daily auto total */
async function autoOk(db, cfg, env, addr, usd, id){
  const a = cfg.auto; if (!a.on || cfg.mode !== "seed" || !env.SEED_KEY) return false;
  if (usd < (+a.min || 0) * MICRO || usd > (+a.max || 0) * MICRO) return false;
  const cd = await db.prepare("SELECT 1 FROM hd_wd WHERE lower(addr) = lower(?) AND id != ? AND t > ? AND status != 'cancelled' LIMIT 1").bind(addr, id, now() - (+a.cooldownMin || 0) * 60e3).first();
  if (cd) return false;
  const day = await db.prepare("SELECT COALESCE(SUM(usd), 0) AS s FROM hd_wd WHERE auto = 1 AND t > ? AND status != 'cancelled'").bind(now() - 864e5).first();
  return day.s + usd <= (+a.dayMax || 0) * MICRO;
}
async function refund(env, ctx, w, reason){
  const db = env.DB;
  let src = {}; try { src = JSON.parse(w.src || "{}"); } catch {}
  const parts = Object.entries(src).filter(([, v]) => v > 0); if (!parts.length) parts.push(["spot", w.usd]);
  /* v8.5.3 cancel + every refund in one batch: each refund needs the step before it to have happened, so the money comes back exactly once */
  const ms = parts.map(([wl, m]) => ctx.moveStmts(db, w.uid, wl, m / MICRO, "withdraw_refund", w.id, "Cancelled: " + reason, true));
  const r = await db.batch([...ms.map(m => m.ins), db.prepare("UPDATE hd_wd SET status = 'cancelled', reason = ?, done = ?, upd = ? WHERE id = ? AND status IN ('review','queued','failed')").bind(reason, now(), now(), w.id), ...ms.flatMap(m => [m.upd, m.led])]);
  if (!r[ms.length].meta.changes) throw new Error("This withdrawal can not be cancelled now (it may be sending)");
  await ctx.alert(env, w.uid, "Withdrawal cancelled", `${w.amt} ${w.coin} was returned to your wallet. Reason: ${reason}`, "bad", "#/withdraw");
}

/* ---------- sweeps ---------- */
async function setSw(db, s, f){ const k = Object.keys(f); await db.prepare(`UPDATE hd_sweep SET ${k.map(x => x + " = ?").join(", ")}, upd = ? WHERE id = ?`).bind(...k.map(x => f[x]), now(), s.id).run(); }
async function sweepStep(env, ctx, cfg, s){
  const db = env.DB, n = NETS[s.net], co = coinOf(cfg, s.coin, s.net), dest = destOf(cfg, s.net, s.coin);
  if (!co) return setSw(db, s, {status: "failed", err: "Coin not configured"});
  if (cfg.mode !== "seed") return setSw(db, s, {status: "wait", err: "Watch-only mode (no seed on the server)"});
  if (!dest || (n.fam === "evm" ? !K.isEvmAddr(dest) : n.fam === "sol" ? !K.isSolAddr(dest) : !K.isTronAddr(dest))) return setSw(db, s, {status: "wait", err: "Set a destination address first"});
  if (n.fam === "evm") return sweepEvm(env, ctx, cfg, s, n, co, dest);
  if (n.fam === "sol") return sweepSol(env, ctx, cfg, s, co, dest);
  return sweepTron(env, ctx, cfg, s, co, dest);
}
async function sweepEvm(env, ctx, cfg, s, n, co, dest){
  const db = env.DB, net = s.net, addr = s.addr;
  if (s.status === "gas_sent"){
    const r = await evmTxState(cfg, net, s.gas_tx, cfg.hot.evm, s.exp || null);   /* exp = hot wallet nonce of the gas top-up */
    if (r.s === "ok"){ await db.prepare("UPDATE hd_op SET block = ? WHERE id = ?").bind(parseInt(r.rc.blockNumber, 16), "g" + s.id).run(); return setSw(db, s, {status: "new", err: ""}); }
    if (r.s === "fail"){ await db.prepare("UPDATE hd_op SET block = ?, delta = '0' WHERE id = ?").bind(parseInt(r.rc.blockNumber, 16), "g" + s.id).run(); return setSw(db, s, {status: "failed", err: "Gas top-up failed on chain"}); }
    if (r.s === "gone"){ await db.prepare("DELETE FROM hd_op WHERE id = ?").bind("g" + s.id).run(); return setSw(db, s, {status: "new", err: "Gas top-up dropped, retrying", tries: (s.tries || 0) + 1}); }
    if (r.s === "missing" && now() - s.upd > 3 * 60e3 && s.gas_raw){ await send(cfg, net, s.gas_raw); await setSw(db, s, {}); }
    return;
  }
  if (s.status === "sent"){
    const r = await evmTxState(cfg, net, s.tx, addr, s.nonce);
    if (r.s === "ok" || r.s === "fail"){
      const cost = evmCost(r.rc) + (r.s === "ok" && !co.contract ? BigInt(s.amt || 0) : 0n);
      await db.prepare("UPDATE hd_op SET delta = ?, block = ? WHERE id = ?").bind((-cost).toString(), parseInt(r.rc.blockNumber, 16), "s" + s.id).run();
      return setSw(db, s, r.s === "ok" ? {status: "done", err: ""} : {status: "failed", err: "Sweep failed on chain"});
    }
    if (r.s === "gone"){ await db.prepare("DELETE FROM hd_op WHERE id = ?").bind("s" + s.id).run(); return setSw(db, s, {status: "failed", err: "Sweep dropped"}); }
    if (now() - s.upd > 3 * 60e3 && s.raw){ await send(cfg, net, s.raw); await setSw(db, s, {}); }
    return;
  }
  /* new: work out what to move */
  const priv = K.privAt(await keys(env, db, "evmX"), s.idx);
  if (K.evmAddrOfPriv(priv).toLowerCase() !== addr) return setSw(db, s, {status: "failed", err: "Key does not match the deposit address"});
  const px = await price(co); if (!px) return;
  const fd = await feeData(cfg, net), l1 = await l1Fee(cfg, net);
  const nb = BigInt(await rpc(cfg, net, "eth_getBalance", [addr, "latest"]));
  if (co.contract){
    const bal = BigInt(await rpc(cfg, net, "eth_call", [{to: co.contract, data: K.erc20BalanceOf(addr)}, "latest"]));
    if (bal <= 0n) return setSw(db, s, {status: "done", err: "Nothing to sweep"});
    if (!s.force && usdOf(co, bal, px) < (+co.sweepMin || 0) * MICRO) return setSw(db, s, {status: "wait", err: `Below sweep minimum (${co.sweepMin} USDT)`});
    const data = K.erc20Transfer(dest, bal), gas = (await estGas(cfg, net, addr, co.contract, 0n, data)) || 100000n;
    const need = gas * fd.max + l1;
    if (nb < need){
      /* hot wallet sends just enough gas */
      const top = need - nb + need / 10n, lk = "hot:" + net; if (!(await lock(db, lk, 60e3))) return;
      try {
        const hp = await hotKey(env, db, "evm"), from = cfg.hot.evm; if (K.evmAddrOfPriv(hp) !== from) return setSw(db, s, {status: "failed", err: "Hot wallet key mismatch"});
        const hb = BigInt(await rpc(cfg, net, "eth_getBalance", [from, "latest"])), g2 = await estGas(cfg, net, from, addr, top, "0x");
        if (hb < top + g2 * fd.max + l1){ await ctx.alert(env, null, "Hot wallet needs gas", `${n.name}: add ${n.native} to the hot wallet ${short(from)} so deposits can be swept.`, "bad", "#/admin/realfin", {admins: true}); return setSw(db, s, {err: `Hot wallet ${n.native} too low for gas`}); }
        const nonce = await hotNonce(db, cfg, net, from);
        const sg = K.signEvm(Object.assign({chainId: n.chainId, nonce, to: addr, value: top, data: "0x", gas: g2}, n.eip1559 ? {maxFee: fd.maxFee, tip: fd.tip} : {gasPrice: fd.gasPrice}), hp);
        await db.batch([db.prepare("INSERT OR REPLACE INTO hd_op (id, net, addr, delta, tx, block, t) VALUES (?, ?, ?, ?, ?, NULL, ?)").bind("g" + s.id, net, addr, top.toString(), sg.hash, now()),
          db.prepare("UPDATE hd_sweep SET status = 'gas_sent', gas_tx = ?, gas_raw = ?, exp = ?, err = '', upd = ? WHERE id = ?").bind(sg.hash, sg.raw, nonce, now(), s.id)]);
        const b = await send(cfg, net, sg.raw);
        if (!b.ok && b.fatal){ await db.prepare("DELETE FROM hd_op WHERE id = ?").bind("g" + s.id).run(); return setSw(db, s, {status: "new", err: "Gas top-up rejected: " + b.msg.slice(0, 120), tries: (s.tries || 0) + 1}); }
        await setSt(db, "nonce:" + net, {n: nonce + 1, t: now()});
      } finally { await unlock(db, lk); }
      return;
    }
    return sweepSend(env, cfg, s, n, priv, {to: co.contract, value: 0n, data, gas}, fd, "0");
  }
  const gas = await estGas(cfg, net, addr, dest, 1n, "0x"), value = nb - gas * fd.max - l1 * 2n;
  if (value <= 0n) return setSw(db, s, {status: "done", err: "Balance only covers gas"});
  if (!s.force && usdOf(co, value, px) < (+co.sweepMin || 0) * MICRO) return setSw(db, s, {status: "wait", err: `Below sweep minimum (${co.sweepMin} USDT)`});
  return sweepSend(env, cfg, s, n, priv, {to: dest, value, data: "0x", gas}, fd, value.toString());
}
async function sweepSend(env, cfg, s, n, priv, t, fd, amt){
  const db = env.DB;
  const nonce = parseInt(await rpc(cfg, s.net, "eth_getTransactionCount", [s.addr, "pending"]), 16);
  const sg = K.signEvm(Object.assign({chainId: n.chainId, nonce}, t, n.eip1559 ? {maxFee: fd.maxFee, tip: fd.tip} : {gasPrice: fd.gasPrice}), priv);
  await db.batch([db.prepare("INSERT OR REPLACE INTO hd_op (id, net, addr, delta, tx, block, t) VALUES (?, ?, ?, NULL, ?, NULL, ?)").bind("s" + s.id, s.net, s.addr, sg.hash, now()),
    db.prepare("UPDATE hd_sweep SET status = 'sent', tx = ?, raw = ?, nonce = ?, amt = ?, err = '', upd = ? WHERE id = ?").bind(sg.hash, sg.raw, nonce, amt, now(), s.id)]);
  const b = await send(cfg, s.net, sg.raw);
  if (!b.ok && b.fatal){ await db.prepare("DELETE FROM hd_op WHERE id = ?").bind("s" + s.id).run(); await setSw(db, s, {status: "failed", err: "Rejected: " + b.msg.slice(0, 150), tries: (s.tries || 0) + 1}); }
}
async function sweepTron(env, ctx, cfg, s, co, dest){
  const db = env.DB, addr = s.addr;
  if (s.status === "gas_sent"){
    const r = await tronTxState(env, s.gas_tx, s.exp);
    if (r.s === "ok") return setSw(db, s, {status: "new", err: ""});
    if (r.s === "fail" || r.s === "gone") return setSw(db, s, {status: "new", err: "Gas top-up did not confirm, retrying", tries: (s.tries || 0) + 1});
    return;
  }
  if (s.status === "sent"){
    const r = await tronTxState(env, s.tx, s.exp);
    if (r.s === "ok") return setSw(db, s, {status: "done", err: ""});
    if (r.s === "fail") return setSw(db, s, {status: "failed", err: "Sweep failed on chain (energy?)"});
    if (r.s === "gone") return setSw(db, s, {status: "failed", err: "Sweep expired"});
    return;
  }
  const priv = K.privAt(await keys(env, db, "tronX"), s.idx);
  if (K.tronAddrOfPriv(priv) !== addr) return setSw(db, s, {status: "failed", err: "Key does not match the deposit address"});
  const px = await price(co); if (!px) return;
  const acct = await tronBal(env, addr);
  if (co.contract){
    const bal = await trc20Bal(env, co.contract, addr);
    if (bal <= 0n) return setSw(db, s, {status: "done", err: "Nothing to sweep"});
    if (!s.force && usdOf(co, bal, px) < (+co.sweepMin || 0) * MICRO) return setSw(db, s, {status: "wait", err: `Below sweep minimum (${co.sweepMin} USDT)`});
    const need = (await trc20Energy(env, addr, co.contract, dest, bal)) * (await energyFee(env)) * 13n / 10n + 1000000n;   /* energy burn + bandwidth */
    if (acct.sun < need){
      const top = need - acct.sun + 500000n, lk = "hot:tron"; if (!(await lock(db, lk, 60e3))) return;
      try {
        const hp = await hotKey(env, db, "tron"), from = cfg.hot.tron; if (K.tronAddrOfPriv(hp) !== from) return setSw(db, s, {status: "failed", err: "Hot wallet key mismatch"});
        const hb = await tronBal(env, from);
        if (hb.sun < top + 2000000n){ await ctx.alert(env, null, "Hot wallet needs TRX", `TRON: add TRX to the hot wallet ${short(from)} so deposits can be swept.`, "bad", "#/admin/realfin", {admins: true}); return setSw(db, s, {err: "Hot wallet TRX too low for fees"}); }
        const t = K.tronRaw(await tronRef(env), {type: "transfer", from, to: addr, amount: top}), sg = K.signTron(t, hp);
        await setSw(db, s, {status: "gas_sent", gas_tx: t.txID, gas_raw: sg.hex, exp: t.expiration, err: ""});
        const b = await tronBroadcast(env, sg.hex); if (!b.ok && b.fatal) return setSw(db, s, {status: "new", err: "Gas top-up rejected: " + b.msg.slice(0, 120), tries: (s.tries || 0) + 1});
      } finally { await unlock(db, lk); }
      return;
    }
    const t = K.tronRaw(await tronRef(env), {type: "trigger", from: addr, contract: co.contract, data: K.TRC20_TRANSFER + K.trc20Data(dest, bal)}, Number(need)), sg = K.signTron(t, priv);
    await setSw(db, s, {status: "sent", tx: t.txID, raw: sg.hex, exp: t.expiration, amt: bal.toString(), err: ""});
    const b = await tronBroadcast(env, sg.hex); if (!b.ok && b.fatal) await setSw(db, s, {status: "failed", err: "Rejected: " + b.msg.slice(0, 150), tries: (s.tries || 0) + 1});
    return;
  }
  const value = acct.sun - 1100000n;            /* keep 1.1 TRX for bandwidth */
  if (value <= 0n) return setSw(db, s, {status: "done", err: "Balance too small"});
  if (!s.force && usdOf(co, value, px) < (+co.sweepMin || 0) * MICRO) return setSw(db, s, {status: "wait", err: `Below sweep minimum (${co.sweepMin} USDT)`});
  const t = K.tronRaw(await tronRef(env), {type: "transfer", from: addr, to: dest, amount: value}), sg = K.signTron(t, priv);
  await setSw(db, s, {status: "sent", tx: t.txID, raw: sg.hex, exp: t.expiration, amt: value.toString(), err: ""});
  const b = await tronBroadcast(env, sg.hex); if (!b.ok && b.fatal) await setSw(db, s, {status: "failed", err: "Rejected: " + b.msg.slice(0, 150), tries: (s.tries || 0) + 1});
}
/* one sweep at a time per deposit address (nonces) */
async function nextSweep(db, seen = []){
  /* v8.3: a newly queued sweep runs right away; steps waiting on the chain (gas_sent / sent) are checked again after 50 s */
  return db.prepare(`SELECT * FROM hd_sweep s WHERE status IN ('gas_sent','sent','new') AND (upd < ? OR (status = 'new' AND (err IS NULL OR err = '')))${seen.length ? ` AND id NOT IN (${seen.map(() => "?").join(",")})` : ""} AND NOT EXISTS (SELECT 1 FROM hd_sweep o WHERE o.net = s.net AND o.addr = s.addr AND o.id != s.id AND o.status IN ('gas_sent','sent'))
    ORDER BY CASE status WHEN 'sent' THEN 0 WHEN 'gas_sent' THEN 1 ELSE 2 END, upd LIMIT 1`).bind(now() - 50e3, ...seen).first();
}

/* ---------- public coin list for the app ---------- */
async function appCoins(cfg){
  const l = coinList(cfg).filter(x => (x.dep && netOn(cfg, x.net, "dep")) || (x.wd && netOn(cfg, x.net, "wd")));
  const px = {}; for (const c of [...new Set(l.filter(x => !x.stable).map(x => x.c))]) px[c] = await price(coinOf(cfg, c, l.find(x => x.c === c).net));
  return {coins: l.map(x => ({c: x.c, net: x.net, code: NETS[x.net].code, name: NETS[x.net].name, fam: NETS[x.net].fam, dec: x.dec, stable: !!x.stable,
    dep: !!x.dep && netOn(cfg, x.net, "dep"), wd: !!x.wd && netOn(cfg, x.net, "wd"), fee: +x.fee, minWd: +x.minWd, minDep: +x.minDep, eta: NETS[x.net].eta + 2, conf: NETS[x.net].conf, contract: x.contract || ""})), px};
}

export function routes(R, ctx){
  const {E, limit, move, moveStmts, balances} = ctx;
  const adm = me => { if (me.role !== "admin") throw new E("Not allowed", 403); };
  const userLists = async (db, uid) => {
    const deps = (await rows(db.prepare("SELECT id, net, coin, amt, usd, tx, status, t FROM hd_dep WHERE uid = ? ORDER BY t DESC LIMIT 50").bind(uid))).map(x => Object.assign(x, {usd: x.usd / MICRO, code: (NETS[x.net] || {}).code, nname: (NETS[x.net] || {}).name}));
    const old = (await rows(db.prepare("SELECT id, chain, amt, status, t, tx FROM deposits WHERE uid = ? ORDER BY t DESC LIMIT 20").bind(uid))).map(x => ({id: x.id, net: x.chain, coin: "USDT", amt: x.amt / MICRO, usd: x.amt / MICRO, tx: x.tx, status: x.status, t: x.t, code: (NETS[x.chain] || {}).code, nname: (NETS[x.chain] || {}).name}));
    const wds = (await rows(db.prepare("SELECT id, coin, net, addr, amt, fee, send, usd, status, reason, tx, t, done FROM hd_wd WHERE uid = ? ORDER BY t DESC LIMIT 50").bind(uid))).map(x => Object.assign(x, {usd: x.usd / MICRO, label: wdLabel(x), code: (NETS[x.net] || {}).code, nname: (NETS[x.net] || {}).name}));
    const ow = (await rows(db.prepare("SELECT id, chain, addr, amt, fee, status, tx, t FROM withdrawals WHERE uid = ? ORDER BY t DESC LIMIT 20").bind(uid))).map(x => ({id: x.id, coin: "USDT", net: x.chain, addr: x.addr, amt: String((x.amt + x.fee) / MICRO), fee: String(x.fee / MICRO), send: String(x.amt / MICRO), usd: (x.amt + x.fee) / MICRO, status: x.status, tx: x.tx, t: x.t, code: (NETS[x.chain] || {}).code, nname: (NETS[x.chain] || {}).name,
      label: x.status === "paid" ? "Completed" : x.status === "rejected" ? "Cancelled: refunded" : "Processing"}));
    return {deposits: deps.concat(old).sort((a, b) => b.t - a.t), withdrawals: wds.concat(ow).sort((a, b) => b.t - a.t)};
  };

  /* ----- user ----- */
  R["wallet/hdw/info"] = async ({db, me}) => {
    const cfg = await loadCfg(db), c = await appCoins(cfg);
    return Object.assign(c, {ready: !!cfg.xpub, tron: !!cfg.xpubTron, wallets: await balances(db, me.id)}, await userLists(db, me.id));
  };
  R["wallet/hdw/address"] = async ({db, me, body, env}) => {
    const cfg = await loadCfg(db), fam = body.fam === "tron" ? "tron" : body.fam === "sol" ? "sol" : "evm";
    if (!cfg.xpub) throw new E("Deposits are not open yet. Please try later.", 503);
    if (fam === "tron" && !cfg.xpubTron) throw new E("TRON deposits are not open yet.", 503);
    if (fam === "sol" && !netOn(cfg, "sol", "dep")) throw new E("Solana deposits are not open yet.", 503);
    const a = fam === "tron" ? await tronAddr(db, me.id, cfg) : fam === "sol" ? await solAddr(env, db, me.id, cfg) : await evmAddr(db, me.id, cfg);
    if (!a) throw new E("Could not create a deposit address. Try again.");
    await db.prepare("INSERT OR REPLACE INTO hd_seen (uid, t) VALUES (?, ?)").bind(me.id, now()).run();
    return {addr: fam === "evm" ? K.checksum(a.addr) : a.addr};
  };
  /* v8.7 deposit watch: the deposit page asks every ~5 s (for up to 10 min) whether a new deposit of this user showed up.
     Light: two indexed reads, no chain calls (the cron scans every minute and looks at users who have the deposit page open first, via hd_seen).
     Rate limit 150 calls / 10 min per user. Only this user's own rows are returned. */
  R["wallet/hdw/depwatch"] = async ({db, me, body}) => {
    await limit(db, "dw:" + me.id, 150, 600e3);
    const since = Math.max(now() - 3600e3, Math.min(now(), +body.since || now()));
    await db.prepare("INSERT OR REPLACE INTO hd_seen (uid, t) VALUES (?, ?)").bind(me.id, now()).run();
    const deps = (await rows(db.prepare("SELECT id, net, coin, amt, usd, tx, status, t FROM hd_dep WHERE uid = ? AND t >= ? ORDER BY t DESC LIMIT 20").bind(me.id, since))).map(x => Object.assign(x, {usd: x.usd / MICRO, code: (NETS[x.net] || {}).code, nname: (NETS[x.net] || {}).name}));
    const old = (await rows(db.prepare("SELECT id, chain, amt, status, t, tx FROM deposits WHERE uid = ? AND t >= ? ORDER BY t DESC LIMIT 10").bind(me.id, since))).map(x => ({id: x.id, net: x.chain, coin: "USDT", amt: x.amt / MICRO, usd: x.amt / MICRO, tx: x.tx, status: x.status, t: x.t, code: (NETS[x.chain] || {}).code, nname: (NETS[x.chain] || {}).name}));
    return {now: now(), deposits: deps.concat(old).sort((a, b) => b.t - a.t), wallets: await balances(db, me.id)};
  };
  R["wallet/hdw/withdraw"] = async ({db, body, me, env, wdMax}) => {
    const cfg = await loadCfg(db), co = coinOf(cfg, String(body.coin || ""), String(body.net || ""));
    if (!co || !co.wd || !netOn(cfg, co.net, "wd")) throw new E("Withdrawals of this coin on this network are closed right now");
    if (me.blocked) throw new E("Account suspended", 403);
    let ex = {}; try { ex = JSON.parse(me.extra || "{}"); } catch {}
    if (ex.frozen) throw new E("Your account is frozen. Please contact support.", 403);
    const n = NETS[co.net], addr = String(body.addr || "").trim();
    if (n.fam === "evm" ? !K.isEvmAddr(addr) : !K.isTronAddr(addr)) throw new E(`Invalid ${n.name} address`);
    if (await isOurs(db, addr)) throw new E("This is a deposit address on this exchange. Use Transfer instead.");
    let raw; try { raw = K.parseUnits(String(body.amount || ""), co.dec); } catch { throw new E("Enter a valid amount"); }
    const fee = K.parseUnits(String(co.fee), co.dec), min = K.parseUnits(String(co.minWd), co.dec);
    if (raw < min) throw new E(`Minimum withdrawal is ${co.minWd} ${co.c}`);
    if (raw <= fee) throw new E("Amount must be greater than the fee");
    await limit(db, "wd:" + me.id, 10, 864e5);
    const px = await price(co); if (!px) throw new E("Price unavailable. Try again in a minute.", 503);
    const usd = co.stable ? usdOf(co, raw, 1) : Math.ceil(Number(K.formatUnits(raw, co.dec)) * px * MICRO);
    /* v8.6 per-user limits from Admin (eng_acct.js wrapper): per request and per 24 h, in USDT */
    if (wdMax && wdMax.req > 0 && usd > wdMax.req * MICRO) throw new E(`The most you can withdraw at once is ${wdMax.req} USDT.`);
    if (wdMax && wdMax.day > 0){ const r = await db.prepare("SELECT COALESCE(SUM(usd), 0) s FROM hd_wd WHERE uid = ? AND t > ? AND status NOT IN ('rejected', 'cancelled', 'failed')").bind(me.id, now() - 864e5).first();
      const left = wdMax.day * MICRO - (+(r && r.s) || 0); if (usd > left) throw new E(`Your 24-hour withdrawal limit is ${wdMax.day} USDT. You can withdraw up to ${Math.max(0, left / MICRO).toFixed(2)} USDT now.`); }
    /* take the money: Funding first, then Spot (same order as the screen) */
    const from = body.from && typeof body.from === "object" ? body.from : {spot: true};
    const bal = await balances(db, me.id), src = {}; let left = usd;
    for (const w of ["funding", "spot"]){ if (!from[w] || left <= 0) continue; const take = Math.min(left, Math.floor((bal[w] || 0) * MICRO)); if (take > 0){ src[w] = take; left -= take; } }
    if (left > 0) throw new E("Insufficient balance in the selected accounts");
    const id = rid("w");
    let auto = await autoOk(db, cfg, env, addr, usd, id);
    /* v8.5.3 freeze the money + create the request in ONE batch: if any part fails (balance changed meanwhile), nothing is taken */
    const G = db.prepare("SELECT CASE WHEN changes() > 0 THEN 1 ELSE json('nt:insufficient') END");
    const holds = Object.entries(src).map(([w, m]) => moveStmts(db, me.id, w, -m / MICRO, "withdraw_hold", id, `${K.formatUnits(raw, co.dec)} ${co.c} to ${short(addr)} (${n.name})`));
    try {
      await db.batch([...holds.flatMap(h => [h.ins, h.upd, h.led, G]),
        db.prepare("INSERT INTO hd_wd (id, uid, coin, net, addr, amt, fee, send, usd, price, src, status, auto, t, upd) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
          .bind(id, me.id, co.c, co.net, addr, K.formatUnits(raw, co.dec), String(co.fee), K.formatUnits(raw - fee, co.dec), usd, px, JSON.stringify(src), auto ? "queued" : "review", auto ? 1 : 0, now(), now()),
        /* v8.5.4 auto-pay rules checked again INSIDE the batch (sees requests sent at the same moment): over the day limit or inside the address cooldown = manual review */
        db.prepare("UPDATE hd_wd SET status = 'review', auto = 0 WHERE id = ? AND auto = 1 AND ((SELECT COALESCE(SUM(usd), 0) FROM hd_wd WHERE auto = 1 AND t > ? AND status != 'cancelled') > ? OR EXISTS (SELECT 1 FROM hd_wd WHERE lower(addr) = lower(?) AND id != ? AND t > ? AND status != 'cancelled'))")
          .bind(id, now() - 864e5, (+cfg.auto.dayMax || 0) * MICRO, addr, id, now() - (+cfg.auto.cooldownMin || 0) * 60e3)]);
    } catch (e) { if (/malformed JSON/i.test(String((e && e.message) || e))) throw new E("Insufficient balance in the selected accounts"); throw e; }
    if (auto) auto = !!((await db.prepare("SELECT auto FROM hd_wd WHERE id = ?").bind(id).first()) || {}).auto;
    const txt = `${K.formatUnits(raw, co.dec)} ${co.c} (${n.name}) ≈ ${(usd / MICRO).toFixed(2)} USDT`;
    await ctx.feed(db, me.id, me.name, "wd", `Withdrawal request ${txt}${auto ? " · auto-pay" : ""}`, "#/admin/realfin");
    if (!auto) await ctx.alert(env, null, "Withdrawal to approve", `${me.name}: ${txt}`, "info", "#/admin/realfin", {admins: true, adminTitle: "Withdrawal to approve", adminLink: "#/admin/realfin"});
    return {id, auto, wallets: await balances(db, me.id)};
  };

  /* ----- admin ----- */
  const status = async (db, env) => {
    const cfg = await loadCfg(db), ss = await seedState(env, db);
    const cnt = await db.prepare("SELECT (SELECT COUNT(*) FROM addrs) AS e, (SELECT COUNT(*) FROM hd_tron) AS t").first();
    const scan = await rows(db.prepare("SELECT k, v, t FROM hd_state WHERE k LIKE 'logs:%' OR k LIKE 'err:%'"));
    return {mode: cfg.mode, seed: ss, xpub: cfg.xpub ? cfg.xpub.slice(0, 12) + "…" + cfg.xpub.slice(-6) : "", xpubTron: cfg.xpubTron ? cfg.xpubTron.slice(0, 12) + "…" + cfg.xpubTron.slice(-6) : "",
      hot: cfg.hot, dest: cfg.dest, auto: cfg.auto, nets: Object.fromEntries(Object.keys(NETS).map(k => [k, {code: NETS[k].code, name: NETS[k].name, fam: NETS[k].fam, native: NETS[k].native, dep: netOn(cfg, k, "dep"), wd: netOn(cfg, k, "wd"), rpc: cfg.rpc[k] || "", rpcDefault: (NETS[k].rpc || [NETS[k].api])[0]}])),
      coins: coinList(cfg), custom: cfg.custom, tronFeeLimit: cfg.tronFeeLimit, addresses: cnt.e, tronAddresses: cnt.t, scan: scan.map(x => ({k: x.k, v: JSON.parse(x.v), t: x.t})), trongridKey: !!env.TRONGRID_KEY};
  };
  R["admin/hdw/status"] = async ({db, me, env}) => { adm(me); return status(db, env); };
  R["admin/hdw/seed"] = async ({db, me, env, body}) => {
    adm(me); await limit(db, "hdseed:" + me.id, 10, 3600e3);
    const cfg = await loadCfg(db);
    const sameAs = async (xpub, xpubTron) => {
      for (const r of await rows(db.prepare("SELECT idx, addr FROM addrs ORDER BY idx LIMIT 3"))) if (K.evmAddrAt(xpub, r.idx).toLowerCase() !== r.addr.toLowerCase()) throw new E("This wallet does not match the deposit addresses users already have. Use the same seed / xpub as before.");
      if (xpubTron) for (const r of await rows(db.prepare("SELECT idx, addr FROM hd_tron ORDER BY idx LIMIT 3"))) if (K.tronAddrAt(xpubTron, r.idx) !== r.addr) throw new E("This wallet does not match the TRON deposit addresses users already have.");
    };
    if (body.remove){
      await db.prepare("DELETE FROM secrets WHERE k = 'hdw_keys'").run();
      cfg.mode = cfg.xpub ? "xpub" : ""; cfg.hot = {}; await saveCfg(db, cfg);
      await ctx.feed(db, me.id, me.name, "admin", "HD seed removed from the server (watch-only now)", "#/admin/realfin");
      return status(db, env);
    }
    if (body.mnemonic){
      if (!env.SEED_KEY || String(env.SEED_KEY).length < 32) throw new E("The server secret SEED_KEY is not set, so the seed can not be stored safely. Run the setup (node scripts/cf.js setup) and try again.", 503);
      const m = K.cleanMnemonic(body.mnemonic); try { K.checkMnemonic(m); } catch (e) { throw new E(e.message); }
      const k = K.keysFromSeed(await K.mnemonicSeed(m));
      await sameAs(k.xpub, k.xpubTron);
      const seedB = await K.mnemonicSeed(m), solR = K.solRootFromSeed(seedB);
      try { await solTable(db); for (const r of await rows(db.prepare("SELECT idx, addr FROM hd_sol ORDER BY idx LIMIT 3"))) if (K.solAddrAt(solR, r.idx) !== r.addr) throw new E("This wallet does not match the Solana deposit addresses users already have."); } catch (e) { if (e instanceof E) throw e; }
      const S = env.SEED_KEY, blob = {tag: K.keyTag(S), t: now(), mn: await K.seal(S, "mn", m), evmX: await K.seal(S, "evmX", k.evmX), tronX: await K.seal(S, "tronX", k.tronX), evmHot: await K.seal(S, "evmHot", k.evmHot), tronHot: await K.seal(S, "tronHot", k.tronHot), solX: await K.seal(S, "solX", solR)};
      await db.prepare("INSERT OR REPLACE INTO secrets (k, v, t) VALUES ('hdw_keys', ?, ?)").bind(JSON.stringify(blob), now()).run();
      Object.assign(cfg, {mode: "seed", xpub: k.xpub, xpubTron: k.xpubTron, hot: k.hot}); await saveCfg(db, cfg);
      await ctx.feed(db, me.id, me.name, "admin", "HD seed saved on the server (encrypted)", "#/admin/realfin");
      return status(db, env);
    }
    if (body.xpub !== undefined || body.xpubTron !== undefined){
      if (await keyRow(db)) throw new E("A seed is stored on the server. Remove it first to switch to watch-only.");
      const chk = (x, need) => { let n; try { n = K.changeNode(x); } catch { throw new E("That is not a valid account-level xpub"); } if (n.privateKey) throw new E("That is a private key. Paste the public key (xpub) only."); return x; };
      const x = String(body.xpub || cfg.xpub || "").trim(), xt = String(body.xpubTron || cfg.xpubTron || "").trim();
      if (x) chk(x); if (xt) chk(xt);
      if (x) await sameAs(x, xt || null);
      Object.assign(cfg, {xpub: x, xpubTron: xt, mode: x ? "xpub" : "", hot: {}}); await saveCfg(db, cfg);
      return status(db, env);
    }
    throw new E("Nothing to save");
  };
  R["admin/hdw/cfg"] = async ({db, me, env, body}) => {
    adm(me); const cfg = await loadCfg(db);
    if (body.dest){ for (const [k, v] of Object.entries(body.dest)){ const a = String(v || "").trim();
      const ci = k.includes("@") ? k.split("@") : null; if (ci ? !(NETS[ci[1]] && coinOf(cfg, ci[0], ci[1])) : !["evm", "tron", ...Object.keys(NETS)].includes(k)) continue;
      const fam = ci ? NETS[ci[1]].fam : k === "evm" || k === "tron" ? k : NETS[k].fam; if (a && (fam === "evm" ? !K.isEvmAddr(a) : fam === "sol" ? !K.isSolAddr(a) : !K.isTronAddr(a))) throw new E(`Destination for ${k.toUpperCase()} is not a valid address`); cfg.dest[k] = a; } }
    if (body.nets) for (const [k, v] of Object.entries(body.nets)) if (NETS[k]) cfg.nets[k] = {dep: !!v.dep, wd: !!v.wd};
    if (body.coins) for (const [id, v] of Object.entries(body.coins)){
      const [c, net] = id.split("@"); if (!coinOf(cfg, c, net)) continue; const o = {};
      ["dep", "wd"].forEach(k => { if (v[k] !== undefined) o[k] = !!v[k]; });
      ["fee", "minWd", "minDep", "sweepMin"].forEach(k => { if (v[k] !== undefined){ const x = +v[k]; if (!(x >= 0) || x > 1e9) throw new E(`Bad ${k} for ${id}`); o[k] = x; } });
      cfg.coins[id] = Object.assign({}, cfg.coins[id] || {}, o);
    }
    if (body.auto){ const a = body.auto; cfg.auto = {on: !!a.on, min: Math.max(0, +a.min || 0), max: Math.max(0, +a.max || 0), cooldownMin: Math.max(0, Math.min(100000, +a.cooldownMin || 0)), dayMax: Math.max(0, +a.dayMax || 0)}; }
    if (body.rpc) for (const [k, v] of Object.entries(body.rpc)) if (NETS[k] && NETS[k].fam === "evm"){ const u = String(v || "").trim(); if (u && !/^https:\/\/[^\s]+$/.test(u)) throw new E("RPC must be an https URL"); cfg.rpc[k] = u; }
    if (body.tronFeeLimit != null) cfg.tronFeeLimit = Math.max(5, Math.min(1000, +body.tronFeeLimit || 60));
    if (body.addToken){
      const t = body.addToken, net = String(t.net || ""), c = String(t.c || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10), dec = Math.floor(+t.dec);
      if (!NETS[net]) throw new E("Choose a network"); if (!c) throw new E("Enter the coin symbol");
      const ca = String(t.contract || "").trim(); if (NETS[net].fam === "evm" ? !K.isEvmAddr(ca) : !K.isTronAddr(ca)) throw new E("Contract address is not valid for this network");
      if (!(dec >= 0 && dec <= 30)) throw new E("Decimals must be 0-30");
      if (coinOf(cfg, c, net)) throw new E(`${c} on ${NETS[net].name} already exists`);
      cfg.custom = (cfg.custom || []).concat([{c, net, contract: NETS[net].fam === "evm" ? K.checksum(ca) : ca, dec, stable: !!t.stable, sym: String(t.sym || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 16) || undefined, fee: +t.fee || 0, minWd: +t.minWd || 0, minDep: +t.minDep || 0, sweepMin: +t.sweepMin || 10, dep: true, wd: true}]);
    }
    if (body.delToken){ const [c, net] = String(body.delToken).split("@"); cfg.custom = (cfg.custom || []).filter(x => !(x.c === c && x.net === net)); delete cfg.coins[body.delToken]; }
    await saveCfg(db, cfg);
    return status(db, env);
  };
  R["admin/hdw/hot"] = async ({db, me, env}) => {
    adm(me); const cfg = await loadCfg(db); if (cfg.mode !== "seed") return {nets: []};
    const out = [];
    await Promise.all(Object.keys(NETS).map(async net => {
      const n = NETS[net], toks = coinList(cfg).filter(x => x.net === net && x.contract), o = {net, name: n.name, native: n.native, addr: n.fam === "evm" ? cfg.hot.evm : cfg.hot.tron, bal: null, tokens: []};
      try {
        if (n.fam === "evm"){
          const r = await rpcBatch(cfg, net, [["eth_getBalance", [o.addr, "latest"]], ...toks.map(t => ["eth_call", [{to: t.contract, data: K.erc20BalanceOf(o.addr)}, "latest"]])]);
          o.bal = r[0] != null ? Number(K.formatUnits(BigInt(r[0]), 18)) : null; o.tokens = toks.map((t, i) => ({c: t.c, bal: r[i + 1] != null ? Number(K.formatUnits(BigInt(r[i + 1]), t.dec)) : null}));
        } else if (cfg.hot.tron){ o.bal = Number((await tronBal(env, o.addr)).sun) / 1e6; for (const t of toks) o.tokens.push({c: t.c, bal: Number(K.formatUnits(await trc20Bal(env, t.contract, o.addr), t.dec))}); }
      } catch (e) { o.err = String(e.message || e).slice(0, 80); }
      out.push(o);
    }));
    return {nets: out.sort((a, b) => Object.keys(NETS).indexOf(a.net) - Object.keys(NETS).indexOf(b.net))};
  };
  R["admin/hdw/lists"] = async ({db, me}) => {
    adm(me);
    const wds = (await rows(db.prepare("SELECT w.id, w.uid, w.coin, w.net, w.addr, w.amt, w.fee, w.send, w.usd, w.status, w.reason, w.tx, w.err, w.auto, w.exp, w.t, w.done, u.name, u.email FROM hd_wd w LEFT JOIN users u ON u.id = w.uid ORDER BY (w.status IN ('review','failed','queued','sending','sent')) DESC, w.t DESC LIMIT 100"))).map(x => Object.assign(x, {usd: x.usd / MICRO}));
    const legacy = (await rows(db.prepare("SELECT x.*, u.name FROM withdrawals x LEFT JOIN users u ON u.id = x.uid WHERE x.status = 'pending' ORDER BY x.t DESC LIMIT 50"))).map(x => Object.assign(x, {amt: x.amt / MICRO, fee: x.fee / MICRO}));
    const deps = (await rows(db.prepare("SELECT d.id, d.uid, d.net, d.coin, d.addr, d.amt, d.usd, d.tx, d.status, d.t, u.name FROM hd_dep d LEFT JOIN users u ON u.id = d.uid ORDER BY d.t DESC LIMIT 100"))).map(x => Object.assign(x, {usd: x.usd / MICRO}));
    const sweeps = await rows(db.prepare("SELECT s.id, s.net, s.coin, s.addr, s.uid, s.status, s.amt, s.tx, s.gas_tx, s.err, s.tries, s.t, s.upd, u.name FROM hd_sweep s LEFT JOIN users u ON u.id = s.uid ORDER BY (s.status IN ('failed','new','gas_sent','sent')) DESC, s.upd DESC LIMIT 100"));
    const tot = await rows(db.prepare("SELECT w, SUM(bal) AS s FROM wallets GROUP BY w"));
    return {wds, legacy, deps, sweeps, totals: Object.fromEntries(tot.map(x => [x.w, x.s / MICRO]))};
  };
  R["admin/hdw/wd"] = async ({db, me, env, body}) => {
    adm(me); const cfg = await loadCfg(db), id = String(body.id || ""), act = String(body.act || "");
    const w = await db.prepare("SELECT * FROM hd_wd WHERE id = ?").bind(id).first(); if (!w) throw new E("Withdrawal not found", 404);
    if (act === "pay"){
      if (w.tx && NETS[w.net].fam === "tron" && now() < (w.exp || 0) + 90e3) throw new E("The last attempt may still confirm. Try again after " + new Date(w.exp + 90e3).toISOString().slice(11, 16) + " UTC");
      if (w.tx){ const s = NETS[w.net].fam === "tron" ? await tronTxState(env, w.tx, w.exp) : await evmTxState(cfg, w.net, w.tx, cfg.hot.evm, w.nonce);
        if (s.s === "ok"){ await wdDone(env, ctx, w, w.tx); return {ok: true, paid: true}; }
        if (s.s === "wait") throw new E("The last payout is confirming on chain right now. Refresh in a minute."); }
      const c = await claimWd(db, id, ["review", "queued", "failed"]); if (!c) throw new E("This withdrawal is already being handled");
      const r = await payOut(env, ctx, cfg, c);
      if (!r.ok) throw new E(r.err || "Payout failed");
      await ctx.feed(db, w.uid, me.name, "admin", `Paid withdrawal ${w.send} ${w.coin} (${NETS[w.net].name}) from the hot wallet`, "#/admin/realfin");
      return {ok: true, tx: r.tx};
    }
    if (act === "mark"){
      const tx = String(body.tx || "").trim();
      if (tx && !(NETS[w.net].fam === "evm" ? /^0x[0-9a-fA-F]{64}$/ : /^[0-9a-fA-F]{64}$/).test(tx)) throw new E("Transaction hash looks wrong");
      if (!["review", "queued", "failed"].includes(w.status)) throw new E("Only waiting or failed withdrawals can be marked paid");
      if (!(await wdDone(env, ctx, w, tx))) throw new E("This withdrawal is being sent right now. Refresh in a minute.");
      await ctx.feed(db, w.uid, me.name, "admin", `Marked withdrawal paid ${w.send} ${w.coin}`, "#/admin/realfin");
      return {ok: true};
    }
    if (act === "cancel"){
      const reason = String(body.reason || "").trim().slice(0, 140); if (reason.length < 3) throw new E("Type the reason (the user sees it)");
      if (w.tx){
        const s = NETS[w.net].fam === "tron" ? await tronTxState(env, w.tx, w.exp) : await evmTxState(cfg, w.net, w.tx, cfg.hot.evm, w.nonce);
        if (s.s === "ok" || s.s === "wait") throw new E("This payout is confirmed on chain. It can not be cancelled.");
        const rejected = /^Broadcast rejected/.test(w.err || "") && NETS[w.net].fam === "evm" && !(await rpc(cfg, w.net, "eth_getTransactionByHash", [w.tx]).catch(() => 1));
        if (s.s === "missing" && !rejected) throw new E("The last payout attempt can still confirm. Try again in a few minutes.");
      }
      try { await refund(env, ctx, w, reason); } catch (e) { throw new E(e.message); }
      await ctx.feed(db, w.uid, me.name, "admin", `Cancelled withdrawal ${w.amt} ${w.coin}: ${reason}`, "#/admin/realfin");
      return {ok: true};
    }
    throw new E("Unknown action");
  };
  R["admin/hdw/sweep"] = async ({db, me, env, body}) => {
    adm(me); const cfg = await loadCfg(db);
    let s = null;
    if (body.id){ s = await db.prepare("SELECT * FROM hd_sweep WHERE id = ?").bind(String(body.id)).first(); if (!s) throw new E("Sweep not found", 404);
      /* v8.6.1 one manual sweep per sweep at a time (parallel taps can't send gas or the sweep twice) */
      await limit(db, "swp:" + s.id, 1, 30e3);
      if (!["failed", "wait", "new", "done"].includes(s.status)) throw new E("This sweep is in progress");
      await db.prepare("UPDATE hd_sweep SET status = 'new', force = 1, err = '', upd = 0 WHERE id = ?").bind(s.id).run(); }
    else throw new E("Choose a sweep");
    s = await db.prepare("SELECT * FROM hd_sweep WHERE id = ?").bind(s.id).first();
    const busy = await db.prepare("SELECT 1 FROM hd_sweep WHERE net = ? AND addr = ? AND id != ? AND status IN ('gas_sent','sent')").bind(s.net, s.addr, s.id).first();
    if (!busy){ try { await sweepStep(env, ctx, cfg, s); } catch (e) { await setSw(db, s, {err: String(e.message || e).slice(0, 150)}); } }
    return db.prepare("SELECT id, status, err, tx, gas_tx FROM hd_sweep WHERE id = ?").bind(s.id).first();
  };
  /* private key of a deposit address that has received funds (explicit confirm in the app, admin only, rate limited, logged) */
  R["admin/hdw/key"] = async ({db, me, env, body}) => {
    adm(me); if (body.confirm !== "SHOW KEY") throw new E("Confirmation missing");
    let uid = String(body.uid || ""), fam = body.fam === "tron" ? "tron" : body.fam === "sol" ? "sol" : "evm", a = null;
    const ad = String(body.addr || "").trim();
    if (ad){   /* v8.3: look the deposit address up directly (EVM, TRON or SOL) */
      if (K.isEvmAddr(ad)){ fam = "evm"; a = await db.prepare("SELECT uid, idx, addr FROM addrs WHERE lower(addr) = lower(?)").bind(ad).first(); }
      else if (K.isTronAddr(ad)){ fam = "tron"; a = await db.prepare("SELECT uid, idx, addr FROM hd_tron WHERE addr = ?").bind(ad).first(); }
      else if (K.isSolAddr(ad)){ fam = "sol"; await solTable(db); a = await db.prepare("SELECT uid, idx, addr FROM hd_sol WHERE addr = ?").bind(ad).first(); }
      else throw new E("Not a valid EVM, TRON or SOL address");
      if (!a) throw new E("This address is not one of our deposit addresses", 404); uid = a.uid;
    } else a = await db.prepare(`SELECT idx, addr FROM ${fam === "tron" ? "hd_tron" : fam === "sol" ? "hd_sol" : "addrs"} WHERE uid = ?`).bind(uid).first().catch(() => null);
    if (!a) throw new E("No address", 404);
    const used = await db.prepare(fam !== "evm" ? "SELECT 1 FROM hd_dep WHERE uid = ? AND net = ? LIMIT 1" : "SELECT 1 FROM hd_dep WHERE uid = ? AND net NOT IN ('tron', 'sol') UNION SELECT 1 FROM deposits WHERE uid = ? LIMIT 1").bind(...(fam !== "evm" ? [uid, fam] : [uid, uid])).first();
    if (!used) throw new E("Keys are shown only for addresses that have received deposits");
    await limit(db, "pkview:" + me.id, 5, 3600e3);
    let priv; try { priv = fam === "sol" ? K.solPrivAt(await solRoot(env, db), a.idx) : K.privAt(await keys(env, db, fam === "tron" ? "tronX" : "evmX"), a.idx); } catch (e) { throw new E(e.message, 503); }
    const chk = fam === "sol" ? K.solAddrOfPriv(priv) === a.addr : fam === "tron" ? K.tronAddrOfPriv(priv) === a.addr : K.evmAddrOfPriv(priv).toLowerCase() === a.addr.toLowerCase();
    if (!chk) throw new E("Key check failed", 500);
    await ctx.feed(db, uid, me.name, "admin", `Admin viewed the ${fam.toUpperCase()} deposit key of this user (${short(a.addr)})`, "#/admin/realfin");
    return {addr: a.addr, fam, key: fam === "sol" ? K.solSecretB58(priv) : K.hex(priv)};
  };
  R["admin/hdw/user"] = async ({db, me, body}) => {
    adm(me); const uid = String(body.uid || "");
    const e = await db.prepare("SELECT idx, addr FROM addrs WHERE uid = ?").bind(uid).first(), t = await db.prepare("SELECT idx, addr FROM hd_tron WHERE uid = ?").bind(uid).first();
    return Object.assign({evm: e ? K.checksum(e.addr) : "", tron: t ? t.addr : "", idx: e ? e.idx : null}, await userLists(db, uid));
  };
}

/* ---------- cron: each minute a few light steps ---------- */
export async function cron(env, ctx, minute){
  const db = env.DB; let cfg; try { cfg = await loadCfg(db); } catch { return; }
  if (!cfg.xpub) return;
  if (!(await lock(db, "cron", 55e3))) return;
  const err = async (k, e) => { try { await setSt(db, "err:" + k, {m: String(e && e.message || e).slice(0, 160)}); } catch {} };
  const ok = async k => { try { await db.prepare("DELETE FROM hd_state WHERE k = ?").bind("err:" + k).run(); } catch {} };
  try {
    /* finish credits that were interrupted */
    for (const d of await rows(db.prepare("SELECT * FROM hd_dep WHERE status = 'crediting' AND t < ? LIMIT 5").bind(now() - 60e3))){ try { await finishCredit(env, ctx, d); } catch {} }
    /* token logs: two EVM networks per minute */
    const ev = EVM_NETS.filter(k => netOn(cfg, k, "dep")), forced = env.HDW_TEST_NETS ? String(env.HDW_TEST_NETS).split(",") : null;   /* HDW_TEST_NETS: local tests only */
    const pick = forced || (ev.length ? [...new Set([ev[minute % ev.length], ev[(minute + Math.ceil(ev.length / 2)) % ev.length]])] : []);
    for (const net of pick){ try { await scanLogs(env, ctx, cfg, net); await ok("logs:" + net); } catch (e) { await err("logs:" + net, e); } }
    /* native coins: one network per minute */
    for (const net of forced || (ev.length ? [ev[(minute + 1) % ev.length]] : [])){ try { await scanNative(env, ctx, cfg, net); await ok("nat:" + net); } catch (e) { await err("nat:" + net, e); } }
    if (cfg.xpubTron && netOn(cfg, "tron", "dep") && minute % 2 === 0){ try { await scanTron(env, ctx, cfg); await ok("tron"); } catch (e) { await err("tron", e); } }
    if (netOn(cfg, "sol", "dep") && env.SEED_KEY && minute % 2 === 1){ try { await scanSol(env, ctx, cfg); await ok("sol"); } catch (e) { await err("sol", e); } }
    if (cfg.mode !== "seed" || !env.SEED_KEY) return;
    /* payouts: confirm sent ones, then send one queued auto-payout */
    for (const w of await rows(db.prepare("SELECT * FROM hd_wd WHERE status = 'sent' ORDER BY upd LIMIT 3"))){ try { await checkWd(env, ctx, cfg, w); } catch {} }
    for (const w of await rows(db.prepare("SELECT * FROM hd_wd WHERE status = 'sending' AND upd < ?").bind(now() - 10 * 60e3))){
      /* a run died while signing: never resend blindly, hand it to the admin */
      await db.prepare("UPDATE hd_wd SET status = 'failed', err = 'Interrupted while sending: check the hot wallet history before retrying', upd = ? WHERE id = ? AND status = 'sending'").bind(now(), w.id).run();
    }
    const q = await db.prepare("SELECT id FROM hd_wd WHERE status = 'queued' ORDER BY t LIMIT 1").first();
    if (q){ const c = await claimWd(db, q.id, ["queued"]); if (c){ const r = await payOut(env, ctx, cfg, c);
      if (!r.ok && r.status !== "queued") await ctx.alert(env, null, "Auto-pay stopped", `A withdrawal needs you: ${r.err}`, "bad", "#/admin/realfin", {admins: true}); } }
    /* sweeps: v8.3 up to 4 steps per minute, so a new deposit is swept in the same minute it is credited */
    const seen = [];
    for (let i = 0; i < 4; i++){ const s = await nextSweep(db, seen); if (!s) break; seen.push(s.id);
      try { await sweepStep(env, ctx, cfg, s); } catch (e) { await setSw(db, s, {err: String(e.message || e).slice(0, 150)}); } }
  } finally { await unlock(db, "cron"); }
}
