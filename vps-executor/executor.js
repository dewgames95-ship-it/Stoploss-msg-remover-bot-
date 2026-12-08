/* API-Trade VPS executor — the only place real exchange calls happen, from a fixed egress IP.
   The Cloudflare Worker (app backend) owns all policy (who may do what, commission, owner-only withdraw + allowlist).
   This service just executes HMAC-signed commands with ccxt. It stores NOTHING: keys arrive in each request and are used and dropped.
   Run on your VPS behind the fixed IP that users whitelist on their exchange keys.

   Setup:
     npm i ccxt express   (config: env vars or a .env file next to this script, see .env.example)
     EXEC_SECRET=<same as the Worker PROXY_SECRET>  PORT=8787  node executor.js
     Put it behind HTTPS (nginx/caddy) at the URL you set as the Worker's PROXY_URL (…/exec is this service's POST path).

   Security:
     - Every request must carry x-sig = HMAC_SHA256(EXEC_SECRET, rawBody). Unsigned / wrong-sig requests are rejected.
     - v9.3: each command carries a random nonce; a repeated nonce (replay) within 10 minutes is refused. PROXY_URL must be https.
     - Bind to 127.0.0.1 and let your reverse proxy terminate TLS, OR run on a private network. Never expose it without the HMAC check.
     - This service never decides amounts or addresses for a withdraw — it does exactly what the signed command says. All limits live in the Worker. */
'use strict';
try { require('fs').readFileSync(require('path').join(__dirname, '.env'), 'utf8').split(/\r?\n/).forEach(l => { const m = l.match(/^\s*([A-Za-z_]\w*)\s*=\s*(.*?)\s*$/); if (m && !l.trim().startsWith('#') && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2'); }); } catch {}   // tiny .env loader (no dotenv)
const express = require('express');
const crypto = require('crypto');
const ccxt = require('ccxt');

const SECRET = process.env.EXEC_SECRET || '';
const PORT = +process.env.PORT || 8787;
const HOST = process.env.BIND || '127.0.0.1';
if (SECRET.length < 32) { console.error('EXEC_SECRET must be set (>=32 chars, same as the Worker PROXY_SECRET).'); process.exit(1); }

const app = express();
app.use(express.text({ type: '*/*', limit: '512kb' }));   // batch calls carry many accounts   // read the raw body so the HMAC matches the Worker's signature exactly

const hmac = s => crypto.createHmac('sha256', SECRET).update(s).digest('hex');
function verify(req) {
  const sig = req.get('x-sig') || '';
  const want = hmac(req.body || '');
  const a = Buffer.from(sig), b = Buffer.from(want);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/* exchange registry. cls = ccxt class, type = defaultType, pass = needs API passphrase, bt = fetchBalance type for the futures wallet (undefined = none),
   s = ccxt class used for spot-side / API-permission calls when the futures class can't do them, w = withdraw supported */
const REG = {
  binance: { cls: 'binance', type: 'future', bt: 'future', w: 1 },
  bingx: { cls: 'bingx', type: 'swap', bt: 'swap', w: 1 },
  bybit: { cls: 'bybit', type: 'swap', bt: 'swap', w: 1 },
  okx: { cls: 'okx', type: 'swap', bt: 'swap', pass: 1, w: 1 },
  bitget: { cls: 'bitget', type: 'swap', bt: 'swap', pass: 1, w: 1 },
  gate: { cls: 'gate', type: 'swap', bt: 'swap', w: 1 },
  kucoin: { cls: 'kucoinfutures', s: 'kucoin', pass: 1, w: 1 },
  kraken: { cls: 'krakenfutures', w: 0 },
  htx: { cls: 'htx', type: 'swap', bt: 'swap', w: 1 },
  phemex: { cls: 'phemex', type: 'swap', bt: 'swap', w: 1 },
};
const regOf = p => { const r = REG[String(p && p.ex || '').toLowerCase()]; if (!r || !ccxt[r.cls]) throw { code: 'ex', reason: 'Exchange not supported' }; return r; };
// build a ccxt client for one account. hedge/one-way and margin mode are set per order. spot=true -> the exchange's spot class (kucoin only differs)
function clientFor(p, spot) {
  const r = regOf(p), cls = ccxt[spot && r.s ? r.s : r.cls];
  const opt = { apiKey: p.key, secret: p.secret, enableRateLimit: true, timeout: 15000 };
  if (r.type) opt.options = { defaultType: r.type };
  if (p.pass) opt.password = p.pass;
  return new cls(opt);
}

// map a raw exchange error to the app's error catalog codes (binance / bingx / bybit / okx / bitget / kucoin / gate / htx / phemex / kraken)
function mapErr(e) {
  if (e && e.code && e.reason) return e;
  const m = String(e && e.message || e || '');
  const low = m.toLowerCase();
  if (/\b(50105|40012|400005)\b|passphrase/.test(low)) return { code: 'pass', reason: m };
  if (/-2015|\bip\b|\bips\b|whitelist|\b(100419|10010|50110|50111|40018|400006)\b|forbidden/.test(low)) return { code: 'ip', reason: m };
  if (/-1022|signature|\b(100001|10004|50113|40009)\b/.test(low)) return { code: 'sig', reason: m };
  if (/-2014|apikey|api key|api-key|invalid_key|\b(100413|10003|40006|40037|400003)\b/.test(low)) return { code: 'badkey', reason: m };
  if (/permission|-1002|\b(100004|10005)\b/.test(low)) return { code: 'perm', reason: m };
  if (/\b451\b|location|eligib/.test(low)) return { code: 'geo', reason: m };
  if (/insufficient|balance|-2019/.test(low)) return { code: 'funds', reason: m };
  if (/rate limit|-1003|\b429\b/.test(low)) return { code: 'rate', reason: m };
  if (/timeout|timed out|ENOTFOUND|ECONN/i.test(m)) return { code: 'net', reason: m };
  return { code: 'ex', reason: m };
}

const num = x => +x || 0;
const usdt = b => { const u = (b && (b.USDT || b.USD)) || {}; return num(u.total ?? u.free); };
const fb = (ex, p, t) => ex.fetchBalance(t ? { type: t } : (regOf(p).bt ? { type: regOf(p).bt } : {}));   // futures wallet balance (or another wallet type)
const spotBal = (p, ex) => (regOf(p).cls === 'krakenfutures' ? Promise.resolve(null) : (regOf(p).s ? clientFor(p, true) : ex).fetchBalance({ type: 'spot' }));
const lst = x => (Array.isArray(x) ? x : typeof x === 'string' ? x.split(/[,\s;]+/) : []).map(String).filter(a => a && a !== '*' && a !== '0.0.0.0/0' && a !== '0.0.0.0');
const has = (x, re) => (Array.isArray(x) ? x.join(',') : String(x || '')).search(re) >= 0;

// per-exchange API-key introspection (best effort). Returns { transfer, withdraw, ipList, ip?, read? } with null = unknown.
const INTRO = {
  async binance(ex) { const r = await ex.sapiGetAccountApiRestrictions(); return { transfer: !!(r.permitsUniversalTransfer || r.enableInternalTransfer), withdraw: !!r.enableWithdrawals, ip: !!r.ipRestrict }; },
  async bingx(ex) {
    const r = await ex.accountV1PrivateGetAccountApiPermissions(), d = r.data || r, pm = (d.permissions || []).map(Number), o = { transfer: pm.includes(4), withdraw: pm.includes(5), ipList: lst(d.ipAddresses || d.ipList || d.ips || d.ip) };
    return o;
  },
  async bybit(ex) {
    const r = (await ex.privateGetV5UserQueryApi()).result || {}, pm = r.permissions || {}, w = pm.Wallet || [];
    return { transfer: has(w, /AccountTransfer|SubMemberTransfer/), withdraw: has(w, /Withdraw/), ipList: lst(r.ips) };
  },
  async okx(ex) { const d = ((await ex.privateGetAccountConfig()).data || [])[0] || {}, perm = String(d.perm || ''); return { withdraw: /withdraw/.test(perm), ipList: lst(d.ip) }; },
  async bitget(ex) { const d = (await ex.privateSpotGetV2SpotAccountInfo()).data || {}, au = d.authorities || []; return { transfer: has(au, /transfer/i), withdraw: has(au, /withdraw/i), ipList: lst(d.ips) }; },
  async kucoin(ex, p) { const d = (await clientFor(p, true).privateGetUserApiKey()).data || {}, pm = String(d.permission || ''); return { transfer: /transfer/i.test(pm), withdraw: /withdraw/i.test(pm), ipList: lst(d.ipWhitelist) }; },
  async kraken() { return { withdraw: false }; },
};

async function validate(p) {
  const ex = clientFor(p), id = String(p.ex).toLowerCase();
  const perms = { read: false, futures: false, transfer: null, withdraw: null, ip: false, ipList: [], wl: false };
  const bal = { futures: 0, spot: 0, funding: 0 };
  // read + futures: a signed futures balance call proves both
  try { const b = await fb(ex, p); perms.read = true; perms.futures = true; bal.futures = usdt(b); } catch (e) { throw mapErr(e); }
  // optional: spot balance (best effort)
  try { const s = await spotBal(p, ex); if (s) bal.spot = usdt(s); } catch {}
  // API-key permissions + IP list (each exchange has its own call)
  if (INTRO[id]) {
    try {
      const r = await INTRO[id](ex, p);
      if (r.transfer != null) perms.transfer = r.transfer;
      if (r.withdraw != null) perms.withdraw = r.withdraw;
      if (r.ipList) { perms.ipList = r.ipList; perms.ip = r.ipList.length > 0; }
      if (r.ip != null) perms.ip = !!r.ip;
    } catch {}
  }
  if (p.ip && perms.ipList.length) perms.ipOk = perms.ipList.includes(String(p.ip));
  const out = { perms, bal };
  if (p.wantWl) {
    try { const w = await wl_list(p); out.wlAddrs = w.addrs; if (p.wlAddress) perms.wl = w.addrs.some(a => String(a.addr).toLowerCase() === String(p.wlAddress).toLowerCase()); } catch {}
  }
  return out;
}

// withdraw-address allowlist of the exchange account (only binance + htx expose it)
async function wl_list(p) {
  const ex = clientFor(p), id = String(p.ex).toLowerCase();
  try {
    if (id === 'binance') { const l = await ex.sapiGetCapitalWithdrawAddressList(); return { supported: true, addrs: (l || []).map(a => ({ addr: a.address || '', coin: a.coin || '', network: a.network || '', tag: a.addressTag || '', note: a.name || '' })) }; }
    if (id === 'htx' && typeof ex.fetchWithdrawAddresses === 'function') { const l = await ex.fetchWithdrawAddresses('USDT'); return { supported: true, addrs: (l || []).map(a => ({ addr: a.address || '', coin: a.currency || 'USDT', network: a.network || '', tag: a.tag || '', note: a.note || '' })) }; }
  } catch (e) { throw mapErr(e); }
  return { supported: false, addrs: [] };
}

async function balancesOf(p) {
  const ex = clientFor(p); const bal = { futures: 0, spot: 0, funding: 0 };
  try { bal.futures = usdt(await fb(ex, p)); } catch (e) { throw mapErr(e); }
  try { const s = await spotBal(p, ex); if (s) bal.spot = usdt(s); } catch {}
  return { bal };
}

const posMap = ps => (ps || []).filter(x => Math.abs(+x.contracts || +x.contractSize || 0) > 0 || Math.abs(+(x.info && x.info.positionAmt) || 0) > 0)
  .map(x => ({ symbol: x.symbol, side: x.side, contracts: +x.contracts || 0, entry: +x.entryPrice || 0, mark: +x.markPrice || 0, pnl: +x.unrealizedPnl || 0, lev: +x.leverage || 0, margin: +x.initialMargin || 0, liq: +x.liquidationPrice || 0 }));
async function positionsOf(p) {
  const ex = clientFor(p);
  try { return { positions: posMap(await ex.fetchPositions()) }; } catch (e) { throw mapErr(e); }
}

// full account view for the admin/user detail screen. Every piece is best effort; failures are listed in errors[].
async function detail(p) {
  const ex = clientFor(p), id = String(p.ex).toLowerCase(), errors = [];
  const bal = { futures: 0, spot: 0, funding: 0 }, assets = [], out = { equity: 0, bal, assets, positions: [], openOrders: null, trades: [], errors };
  const take = (b, wallet) => { const tot = (b && b.total) || {}; for (const c of Object.keys(tot)) { const t = +tot[c] || 0; if (t > 0 && assets.length < 40) assets.push({ coin: c, total: t, free: +((b.free || {})[c]) || 0, wallet }); } };
  const T = async (name, fn) => { try { return await fn(); } catch (e) { errors.push(name + ': ' + String(e && (e.reason || e.message) || e).slice(0, 160)); } };
  await T('futures', async () => { const b = await fb(ex, p); bal.futures = usdt(b); take(b, 'futures'); });
  await T('spot', async () => { const s = await spotBal(p, ex); if (s) { bal.spot = usdt(s); take(s, 'spot'); } });
  if (['binance', 'bybit', 'okx', 'bingx'].includes(id)) await T('funding', async () => { const f = await ex.fetchBalance({ type: 'funding' }); bal.funding = usdt(f); });
  out.equity = bal.futures + bal.spot;
  await T('positions', async () => { out.positions = posMap(await ex.fetchPositions()); });
  await T('openOrders', async () => { out.openOrders = (await ex.fetchOpenOrders()).length; });
  await T('trades', async () => {
    let rows = null;
    if (id === 'binance') rows = (await ex.fapiPrivateGetIncome({ incomeType: 'REALIZED_PNL', limit: 50 }) || []).map(r => ({ symbol: r.symbol, side: '', qty: 0, price: 0, pnl: num(r.income), fee: 0, t: num(r.time) }));
    else if (id === 'bingx') { const r = await ex.swapV2PrivateGetUserIncome({ incomeType: 'REALIZED_PNL', limit: 50 }); rows = ((r && r.data) || r || []).map(x => ({ symbol: x.symbol, side: '', qty: 0, price: 0, pnl: num(x.income), fee: 0, t: num(x.time) })); }
    else if (ex.has.fetchMyTrades) rows = ((await ex.fetchMyTrades(undefined, undefined, 50)) || []).map(x => ({ symbol: x.symbol, side: x.side, qty: num(x.amount), price: num(x.price), pnl: num(x.info && (x.info.realizedPnl || x.info.closedPnl || x.info.profit || x.info.pnl)), fee: num(x.fee && x.fee.cost), t: num(x.timestamp) }));
    out.trades = (rows || []).sort((a, b) => b.t - a.t).slice(0, 30);
  });
  return out;
}

async function order(p) {
  const ex = clientFor(p);
  try {
    if (p.leverage) { try { await ex.setLeverage(+p.leverage, p.symbol); } catch {} }
    if (p.marginMode) { try { await ex.setMarginMode(p.marginMode, p.symbol); } catch {} }
    const type = p.price ? 'limit' : 'market';
    const o = await ex.createOrder(p.symbol, type, p.side, +p.amount, p.price ? +p.price : undefined, p.params || {});
    return { ok: true, orderId: o.id, entry: +o.average || +o.price || +p.price || 0, raw: { status: o.status } };
  } catch (e) { throw mapErr(e); }
}

async function close(p) {
  const ex = clientFor(p);
  try {
    const side = p.side === 'long' ? 'sell' : 'buy';
    const o = await ex.createOrder(p.symbol, 'market', side, +p.amount, undefined, Object.assign({ reduceOnly: true }, p.params || {}));
    return { ok: true, orderId: o.id, pnl: +(o.info && o.info.realizedPnl) || 0 };
  } catch (e) { throw mapErr(e); }
}

/* transfer between wallets: from/to = 'spot' | 'futures' | 'funding', mapped to each exchange's ccxt account name (ex.options.accountsByType).
   Wallets that are the same account on an exchange (okx spot=futures, bitget/gate/htx/phemex funding=spot) are a no-op. bybit tries classic spot/contract accounts first, then the unified account. */
const TM = {
  binance: { spot: 'spot', futures: 'swap', funding: 'funding' },
  bingx: { spot: 'spot', futures: 'swap', funding: 'funding' },
  bybit: { spot: 'unified', futures: 'unified', funding: 'funding', alt: { spot: 'spot', futures: 'contract' } },
  okx: { spot: 'spot', futures: 'swap', funding: 'funding' },
  bitget: { spot: 'spot', futures: 'swap', funding: 'spot' },
  gate: { spot: 'spot', futures: 'swap', funding: 'spot' },
  kucoin: { spot: 'spot', futures: 'swap', funding: 'funding' },
  kraken: { spot: 'spot', futures: 'futures', funding: 'funding' },
  htx: { spot: 'spot', futures: 'swap', funding: 'spot', params: { subType: 'linear' } },
  phemex: { spot: 'spot', futures: 'swap', funding: 'spot' },
};
async function transfer(p) {
  const ex = clientFor(p, true), id = String(p.ex).toLowerCase(), tm = TM[id] || {}, coin = p.coin || 'USDT';
  const W = ['spot', 'futures', 'funding'], known = W.includes(p.from) && W.includes(p.to);
  const idOf = a => (ex.options.accountsByType || {})[a] || a;
  try {
    if (known) {
      if (p.from === p.to) throw { code: 'ex', reason: 'from and to are the same wallet' };
      const tryMap = async m => {
        const f = m[p.from], t = m[p.to];
        if (f === t || idOf(f) === idOf(t)) return { ok: true, noop: true };   // same underlying account
        await ex.transfer(coin, +p.amount, f, t, tm.params || {}); return { ok: true };
      };
      if (!tm.alt) return await tryMap(tm);
      try { return await tryMap(Object.assign({}, tm, tm.alt)); }   // bybit: classic accounts first (fails on unified), then the unified account
      catch { return await tryMap(tm); }
    }
    await ex.transfer(coin, +p.amount, p.from, p.to); return { ok: true };   // legacy: raw ccxt account names
  } catch (e) { throw mapErr(e); }
}

// withdraw: executes EXACTLY the signed command. The Worker guarantees this is an owner account and the address is on the owner's allowlist.
async function withdraw(p) {
  const ex = clientFor(p);
  try {
    const params = {};
    if (p.network) params.network = p.network;
    const w = await ex.withdraw(p.coin || 'USDT', +p.amount, p.address, undefined, params);
    return { ok: true, txid: w.id || (w.info && (w.info.id || w.info.txId)) || '' };
  } catch (e) { throw mapErr(e); }
}

/* ===================== v8.9.1 copy-trading actions (batch: one signed call from the Worker covers many accounts) =====================
   Port of the signal bot's trading rules: margin by fixed / % balance / risk %, capped by "max margin per trade" and the free balance;
   limit entry nudged by the grace % towards the market (long +g, short -g); split entry over entry + 2nd entry; TP split
   (fractions of the ORIGINAL qty, the last TP with a share closes the rest, parts below the exchange minimum merged forward);
   SL from the signal or fixed %, nudged by grace; after TP1 the SL moves to entry (beTp). One open copy per symbol per account. */
const MK = {};   // markets cache per exchange id (loadMarkets is heavy)
async function client(p) {
  const ex = clientFor(p), k = String(p.ex).toLowerCase(), c = MK[k];   // cache per registry id
  if (c && Date.now() - c.t < 3600e3) ex.setMarkets(c.m, c.cur);
  else { await ex.loadMarkets(); MK[k] = { t: Date.now(), m: ex.markets, cur: ex.currencies }; }
  return ex;
}
/* find the linear USDT perpetual for a base coin ('PEPE' -> PEPE/USDT:USDT, else 1000PEPE / kPEPE); kraken futures: USD-settled perpetual as a fallback */
function resolveSymbol(ex, base) {
  base = String(base || '').toUpperCase().replace(/[:/].*$/, ''); if (!base) return null;
  const ms = Object.values(ex.markets || {}).filter(m => m && m.swap && m.linear !== false && m.active !== false), q = ['USDT'].concat(ex.id === 'krakenfutures' ? ['USD', 'USDC'] : []);
  for (const qt of q) for (const b of [base, '1000' + base, 'k' + base]) { const m = ms.find(m => m.quote === qt && String(m.base) === b); if (m) return m.symbol; }
  return null;
}
const baseOf = sym => String(sym || '').split('/')[0];
const openSide = s => s === 'long' ? 'buy' : 'sell';
const closeSide = s => s === 'long' ? 'sell' : 'buy';
const A = (ex, sym, q) => { try { return +ex.amountToPrecision(sym, q); } catch { return 0; } };
const P = (ex, sym, p) => +ex.priceToPrecision(sym, p);
const futType = p => regOf(p).bt;   // futures-wallet balance type (undefined = default)
async function freeUsdt(ex, p) { const b = await ex.fetchBalance(futType(p) ? { type: futType(p) } : {}); const u = b.USDT || b.USD || {}; return { free: +(u.free ?? 0) || 0, total: +(u.total ?? u.free ?? 0) || 0 }; }
async function pool(items, n, fn) { const out = new Array(items.length); let i = 0; await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; try { out[k] = await fn(items[k]); } catch (e) { const m = e && e.code ? e : mapErr(e); out[k] = { ok: false, error: m.reason || String(e), code: m.code || 'ex' }; } } })); return out; }

function marginFor(p, bal, entry, sl) {
  const v = +p.size.val || 0; let m;
  if (p.size.mode === 'pct') m = bal * v / 100;
  else if (p.size.mode === 'risk' && sl) { const dist = Math.abs(entry - sl) / entry; m = dist > 0 ? (bal * v / 100) / dist / p.lev : 0; }
  else if (p.size.mode === 'risk') m = bal * v / 100;
  else m = v;
  if (+p.size.cap > 0) m = Math.min(m, +p.size.cap);
  return Math.max(0, bal > 0 ? Math.min(m, bal) : m);
}
function fitAlloc(alloc, qty, minQ) {
  const n = alloc.length;
  if (n <= 1 || qty <= 0 || alloc[0] >= 0.999 || !minQ || alloc.every(a => a <= 0 || qty * a + 1e-12 >= minQ)) return alloc.slice();
  for (let k = n - 1; k >= 1; k--) {
    if (k === 1) return [1].concat(Array(n - 1).fill(0));
    const head = alloc.slice(0, k - 1), rest = 1 - head.reduce((a, b) => a + b, 0), cand = head.concat([rest]);
    if (cand.every(a => a <= 0 || qty * a + 1e-12 >= minQ)) return cand.concat(Array(n - k).fill(0));
  }
  return [1].concat(Array(n - 1).fill(0));
}
function tpQty(ex, sym, alloc, qty, minQ) {
  alloc = fitAlloc(alloc, qty, minQ);
  const n = alloc.length, out = Array(n).fill(0); let last = -1; alloc.forEach((a, i) => { if (a > 0) last = i; }); if (last < 0) last = n - 1;
  let left = qty;
  for (let i = 0; i < n; i++) {
    if (i === last) { out[i] = left > 1e-12 ? A(ex, sym, left) : 0; break; }
    if (alloc[i] <= 0) continue;
    let q = A(ex, sym, qty * alloc[i]); if (q < minQ) q = 0; q = Math.min(q, left); out[i] = q; left -= q;
  }
  return out;
}
const minQty = (ex, sym) => { const m = ex.market(sym); return +(m.limits && m.limits.amount && m.limits.amount.min) || 0; };

/* place the exchange SL + one TP order per target for qty (after the entry filled). Returns ids + levels. */
async function protect(ex, t, qty, entry) {
  const sym = t.sym, g = +t.grace || 0, cs = closeSide(t.side), out = { slId: null, sl: null, tpIds: [], protQty: qty, errs: [] };
  let sl = t.be ? entry : (t.sl || (t.slPct > 0 ? (t.side === 'long' ? entry * (1 - t.slPct / 100) : entry * (1 + t.slPct / 100)) : null));
  if (sl) {
    const px = P(ex, sym, t.be ? sl : (t.side === 'long' ? sl * (1 - g) : sl * (1 + g)));
    try { const o = await ex.createOrder(sym, 'market', cs, qty, undefined, { stopLossPrice: px, reduceOnly: true }); out.slId = o.id; out.sl = px; } catch (e) { out.errs.push('sl: ' + (e.message || e)); }
  }
  const tps = (t.tps || []).filter(x => x > 0), q = tpQty(ex, sym, (t.alloc || []).slice(0, tps.length), qty, minQty(ex, sym));
  for (let i = 0; i < tps.length; i++) {
    if (!(q[i] > 0)) { out.tpIds.push(null); continue; }
    const px = P(ex, sym, t.side === 'long' ? tps[i] * (1 - g) : tps[i] * (1 + g));
    try { const o = await ex.createOrder(sym, 'market', cs, q[i], undefined, { takeProfitPrice: px, reduceOnly: true }); out.tpIds.push(o.id); } catch (e) { out.tpIds.push(null); out.errs.push('tp' + (i + 1) + ': ' + (e.message || e)); }
  }
  return out;
}
async function cancelIds(ex, sym, ids) { for (const id of (ids || []).filter(Boolean)) { try { await ex.cancelOrder(id, sym); } catch {} } }

async function openOne(p) {
  const ex = await client(p); let sym = p.symbol;
  if (!ex.markets[sym]) { const r = resolveSymbol(ex, p.base || baseOf(sym)); if (r) sym = r; }   // PEPE -> 1000PEPE / kPEPE etc.
  if (!ex.markets[sym]) return { ok: false, code: 'sym', error: p.symbol + ' is not available on this exchange' };
  try { await ex.setMarginMode(p.margin === 'cross' ? 'cross' : 'isolated', sym); } catch {}
  try { await ex.setLeverage(+p.lev, sym); } catch {}
  const { free, total } = await freeUsdt(ex, p);
  /* 80% rule (signal bot): all margin in use stays <= 80% of the futures balance (p.reserve = 0.2 keeps 20% free) */
  const reserve = p.reserve != null ? Math.max(0, Math.min(0.9, +p.reserve)) : 0.2, room = Math.max(0, free - total * reserve);
  if (room <= 0) return { ok: false, code: 'funds', error: 'Balance rule: ' + Math.round((1 - reserve) * 100) + '% of the futures balance is already in use' };
  const last = +(await ex.fetchTicker(sym)).last;
  const ent = (p.entries || []).filter(e => e.px > 0), market = p.entryMode === 'market' || !ent.length;
  const ref = market ? last : ent[0].px;
  const sl = p.sl || (p.slPct > 0 ? (p.side === 'long' ? ref * (1 - p.slPct / 100) : ref * (1 + p.slPct / 100)) : null);
  const margin = Math.min(marginFor(p, free, ref, sl), room);
  let qty = margin * p.lev / ref;
  const m = ex.market(sym), minQ = minQty(ex, sym), minCost = +(m.limits && m.limits.cost && m.limits.cost.min) || 0;
  const need = Math.max(minQ, minCost ? minCost * 1.02 / ref : 0);
  if (qty < need) { if (need * ref / p.lev <= free) qty = need; else return { ok: false, code: 'small', error: 'balance too low for the minimum order size' }; }
  qty = A(ex, sym, qty); if (!(qty > 0)) return { ok: false, code: 'small', error: 'order size rounds to 0' };
  const t = { sym, side: p.side, sl, slPct: p.slPct, tps: p.tps, alloc: p.alloc, grace: p.grace };
  if (market) {
    const o = await ex.createOrder(sym, 'market', openSide(p.side), qty);
    const entry = +o.average || +o.price || last;
    const prot = await protect(ex, t, qty, entry);
    return { ok: true, sym, qty, entry, filled: true, orders: { entry: [o.id] }, prot, sl: prot.sl || sl };
  }
  const ids = []; let left = qty;
  for (let i = 0; i < ent.length; i++) {
    const q = i === ent.length - 1 ? A(ex, sym, left) : A(ex, sym, qty * ent[i].share); if (!(q > 0)) continue; left -= q;
    const px = P(ex, sym, p.side === 'long' ? ent[i].px * (1 + p.grace) : ent[i].px * (1 - p.grace));
    const o = await ex.createOrder(sym, 'limit', openSide(p.side), q, px); ids.push(o.id);
  }
  return { ok: true, sym, qty, entry: ent[0].px, filled: false, orders: { entry: ids }, sl };
}

async function closeOne(p) {
  const ex = await client(p); let sym = p.symbol;
  if (!ex.markets[sym]) sym = resolveSymbol(ex, p.base || baseOf(sym)) || sym;
  try { await ex.cancelAllOrders(sym); } catch {}
  const ps = await ex.fetchPositions([sym]).catch(() => []);
  const pos = (ps || []).find(x => x.symbol === sym && Math.abs(+x.contracts || 0) > 0);
  if (pos) await ex.createOrder(sym, 'market', closeSide(p.side), Math.abs(+pos.contracts), undefined, { reduceOnly: true });
  return { ok: true, had: !!pos };
}

async function realized(ex, p, sym, since) {
  const id = ex.market(sym).id, from = Math.max(0, (+since || 0) - 60000);
  const sum = (rows, types) => (rows || []).filter(r => types.includes(String(r.incomeType || r.type || '').toUpperCase())).reduce((a, r) => a + (+r.income || 0), 0);
  try {
    if (ex.id === 'binance') return sum(await ex.fapiPrivateGetIncome({ symbol: id, startTime: from, limit: 1000 }), ['REALIZED_PNL', 'COMMISSION', 'FUNDING_FEE']);
    if (ex.id !== 'bingx') throw 0;   // other exchanges: use the trade history below
    const r = await ex.swapV2PrivateGetUserIncome({ symbol: id, startTime: from, limit: 1000 });
    return sum(r && (r.data || r), ['REALIZED_PNL', 'TRADING_FEE', 'FUNDING_FEE']);
  } catch {
    const tr = await ex.fetchMyTrades(sym, from).catch(() => []);
    return (tr || []).reduce((a, x) => a + (+(x.info && (x.info.realizedPnl || x.info.profit)) || 0) - (+(x.fee && x.fee.cost) || 0), 0);
  }
}

// qty fell below the last known qty -> a partial close happened: report it as an event { k:'partial', qty: closed amount, px: last price, t }
async function partial(ex, t, q) {
  const prev = +t.qty || 0; if (!(prev > 0 && q < prev * 0.999)) return {};
  let px = 0; try { px = +(await ex.fetchTicker(t.sym)).last || 0; } catch {}
  return { ev: [{ k: 'partial', qty: +(prev - q).toFixed(8), px, t: Date.now() }] };
}

/* one account: check every open copy, place protection after fill, re-size after the 2nd entry, SL -> entry after TP1, record closes */
async function syncOne(p) {
  const ex = await client(p), syms = [...new Set(p.trades.map(t => t.sym))];
  const ps = await ex.fetchPositions(syms);
  const pos = {}; (ps || []).forEach(x => { const q = Math.abs(+x.contracts || 0); if (q > 0) pos[x.symbol] = { q, entry: +x.entryPrice || 0, mark: +x.markPrice || 0, liq: +x.liquidationPrice || 0 }; });
  const out = [];
  for (const t of p.trades) {
    const ps1 = pos[t.sym], q = ps1 ? ps1.q : 0;
    try {
      if (!t.filled) {
        if (q > 0) { const prot = await protect(ex, t, q, ps1.entry); out.push({ id: t.id, state: 'open', patch: { filled: true, entry: ps1.entry, qty: q, protQty: q, slId: prot.slId, sl: prot.sl || t.sl, tpIds: prot.tpIds, perr: prot.errs } }); continue; }
        const last = +(await ex.fetchTicker(t.sym)).last, tp1 = (t.tps || [])[0];
        const reached = tp1 && (t.side === 'long' ? last >= tp1 : last <= tp1);
        let alive = false; for (const id of (t.orders && t.orders.entry) || []) { try { const o = await ex.fetchOrder(id, t.sym); if (o.status === 'open') alive = true; } catch {} }
        if (t.closing || reached || !alive || Date.now() - t.t0 > 48 * 3600e3) { await cancelIds(ex, t.sym, t.orders && t.orders.entry); out.push({ id: t.id, state: 'cancelled', reason: t.closing ? 'channel cancelled' : reached ? 'price reached TP1 before entry' : !alive ? 'entry order gone' : 'entry not filled in 48h' }); }
        else out.push({ id: t.id, state: 'pending' });
        continue;
      }
      if (q === 0) {
        try { await ex.cancelAllOrders(t.sym); } catch {}
        const pnl = await realized(ex, p, t.sym, t.t0), last = +(await ex.fetchTicker(t.sym)).last;
        out.push({ id: t.id, state: 'closed', pnl, exit: last, ev: [{ k: 'close', qty: +t.qty || 0, px: last, t: Date.now() }] }); continue;
      }
      if (q > (+t.protQty || 0) * 1.01) {   // 2nd entry filled: re-place SL/TP for the full size
        await cancelIds(ex, t.sym, [t.slId].concat(t.tpIds || []));
        const prot = await protect(ex, Object.assign({}, t, { sl: t.be ? t.entry : t.sl }), q, ps1.entry);
        out.push({ id: t.id, state: 'open', patch: { qty: q, entry: ps1.entry, protQty: q, slId: prot.slId, sl: prot.sl || t.sl, tpIds: prot.tpIds } }); continue;
      }
      if (t.beTp && !t.be && (t.tps || []).length > 1 && q < (+t.protQty || 0) * 0.99) {   // TP1 filled -> stop to entry
        await cancelIds(ex, t.sym, [t.slId]);
        const o = await ex.createOrder(t.sym, 'market', closeSide(t.side), q, undefined, { stopLossPrice: P(ex, t.sym, t.entry), reduceOnly: true });
        out.push(Object.assign({ id: t.id, state: 'open', patch: { be: true, slId: o.id, sl: t.entry, qty: q, tp1: true } }, await partial(ex, t, q))); continue;
      }
      out.push(Object.assign({ id: t.id, state: 'open', patch: q !== t.qty ? { qty: q } : undefined, risk: { mark: ps1.mark, liq: ps1.liq } }, await partial(ex, t, q)));
    } catch (e) { const m = mapErr(e); out.push({ id: t.id, state: 'error', code: m.code, error: m.reason }); }
  }
  return { acct: p.acct, trades: out };
}

const openBatch = async p => ({ results: await pool(p.jobs || [], 6, openOne) });
const closeBatch = async p => ({ results: await pool(p.jobs || [], 6, closeOne) });
const syncBatch = async p => ({ results: await pool(p.jobs || [], 6, syncOne) });


// v9.3 nonces seen in the last 10 minutes (requests older than 2 minutes are refused anyway)
const NONCES = new Map(), NONCE_MS = 10 * 60 * 1000;
function seenNonce(n) {
  const t = Date.now();
  const v = NONCES.get(n);
  if (v && t - v <= NONCE_MS) return true;
  NONCES.set(n, t); return false;
}
setInterval(() => { const t = Date.now(); for (const [k, v] of NONCES) if (t - v > NONCE_MS) NONCES.delete(k); }, 60 * 1000).unref();

const ACTIONS = { validate, balances: balancesOf, positions: positionsOf, wl_list, detail, order, close, transfer, withdraw, open_batch: openBatch, close_batch: closeBatch, sync_batch: syncBatch };

app.post('/exec', async (req, res) => {
  if (!verify(req)) return res.status(403).json({ error: 'bad signature' });
  let msg; try { msg = JSON.parse(req.body); } catch { return res.status(400).json({ error: 'bad json' }); }
  const fn = ACTIONS[msg.action];
  if (!fn) return res.status(404).json({ error: 'unknown action' });
  if (Math.abs(Date.now() - (+msg.t || 0)) > 120000) return res.status(408).json({ error: 'stale request' });
  // v9.3 replay guard: each signed command carries a random nonce; a nonce seen in the last 10 minutes is refused.
  // Commands without a nonce (older Worker) are still accepted for now, with a warning.
  if (msg.nonce != null) {
    const n = String(msg.nonce);
    if (!/^[0-9a-f]{16,64}$/.test(n)) return res.status(400).json({ error: 'bad nonce' });
    if (seenNonce(n)) return res.status(409).json({ error: 'replayed request' });
  } else console.warn('exec: command without nonce (update the Worker)');
  try { const out = await fn(msg.params || {}); res.json(out); }
  catch (e) { const m = e && e.code ? e : mapErr(e); res.status(200).json({ error: m.reason || 'exchange error', code: m.code || 'ex', reason: m.reason }); }
});
app.get('/health', (req, res) => res.json({ ok: true }));

app.listen(PORT, HOST, () => console.log(`API-Trade executor on ${HOST}:${PORT} (ccxt ${ccxt.version})`));
