/* API-Trade VPS executor — the only place real exchange calls happen, from a fixed egress IP.
   The Cloudflare Worker (app backend) owns all policy (who may do what, commission, owner-only withdraw + allowlist).
   This service just executes HMAC-signed commands with ccxt. It stores NOTHING: keys arrive in each request and are used and dropped.
   Run on your VPS behind the fixed IP that users whitelist on their exchange keys.

   Setup:
     npm i ccxt express
     EXEC_SECRET=<same as the Worker PROXY_SECRET>  PORT=8787  node executor.js
     Put it behind HTTPS (nginx/caddy) at the URL you set as the Worker's PROXY_URL (…/exec is this service's POST path).

   Security:
     - Every request must carry x-sig = HMAC_SHA256(EXEC_SECRET, rawBody). Unsigned / wrong-sig requests are rejected.
     - Bind to 127.0.0.1 and let your reverse proxy terminate TLS, OR run on a private network. Never expose it without the HMAC check.
     - This service never decides amounts or addresses for a withdraw — it does exactly what the signed command says. All limits live in the Worker. */
'use strict';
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

// build a ccxt client for one account. hedge/one-way and margin mode are set per order.
function clientFor(p) {
  const id = p.ex === 'bingx' ? 'bingx' : 'binance';
  const cls = ccxt.pro && ccxt.pro[id] ? ccxt[id] : ccxt[id];
  const opt = {
    apiKey: p.key, secret: p.secret, enableRateLimit: true,
    options: { defaultType: id === 'binance' ? 'future' : 'swap' },
    timeout: 15000,
  };
  if (p.pass) opt.password = p.pass;
  return new cls(opt);
}

// map a raw exchange error to the app's error catalog codes
function mapErr(e) {
  const m = String(e && e.message || e || '');
  const low = m.toLowerCase();
  if (/-2015|ip|whitelist|100419/.test(low)) return { code: 'ip', reason: m };
  if (/-1022|signature|100001/.test(low)) return { code: 'sig', reason: m };
  if (/-2014|apikey|api key|100413/.test(low)) return { code: 'badkey', reason: m };
  if (/permission|-1002|100004/.test(low)) return { code: 'perm', reason: m };
  if (/451|location|eligib/.test(low)) return { code: 'geo', reason: m };
  if (/insufficient|balance|-2019/.test(low)) return { code: 'funds', reason: m };
  if (/rate limit|-1003|429/.test(low)) return { code: 'rate', reason: m };
  if (/timeout|timed out|ENOTFOUND|ECONN/i.test(m)) return { code: 'net', reason: m };
  return { code: 'ex', reason: m };
}

async function validate(p) {
  const ex = clientFor(p);
  const perms = { read: false, futures: false, transfer: false, withdraw: false, ip: false, wl: false };
  const bal = { futures: 0, spot: 0, funding: 0 };
  // read + futures: a signed futures balance call proves both
  try { const b = await ex.fetchBalance({ type: p.ex === 'bingx' ? 'swap' : 'future' }); perms.read = true; perms.futures = true; bal.futures = +(b.USDT && (b.USDT.total ?? b.USDT.free)) || 0; } catch (e) { throw mapErr(e); }
  // optional: spot / funding balances (best effort)
  try { const s = await ex.fetchBalance({ type: 'spot' }); bal.spot = +(s.USDT && (s.USDT.total ?? s.USDT.free)) || 0; } catch {}
  // Binance: read the key's API restrictions to learn permissions + ip flag
  if (p.ex === 'binance') {
    try {
      const r = await ex.sapiGetAccountApiRestrictions();
      perms.transfer = !!(r.permitsUniversalTransfer || r.enableInternalTransfer);
      perms.withdraw = !!r.enableWithdrawals;
      perms.ip = !!r.ipRestrict;   // Binance returns the flag, not the list
    } catch {}
    if (p.wantWl && p.wlAddress) {
      try { const list = await ex.sapiGetCapitalWithdrawAddressList(); perms.wl = (list || []).some(a => String(a.address || '').toLowerCase() === String(p.wlAddress).toLowerCase()); } catch {}
    }
  } else {
    // generic (BingX): a successful signed call already proves read+futures; transfer/withdraw/ip can't always be introspected
    perms.transfer = true;
  }
  return { perms, bal };
}

async function balancesOf(p) {
  const ex = clientFor(p); const bal = { futures: 0, spot: 0, funding: 0 };
  try { const b = await ex.fetchBalance({ type: p.ex === 'bingx' ? 'swap' : 'future' }); bal.futures = +(b.USDT && (b.USDT.total ?? b.USDT.free)) || 0; } catch (e) { throw mapErr(e); }
  try { const s = await ex.fetchBalance({ type: 'spot' }); bal.spot = +(s.USDT && (s.USDT.total ?? s.USDT.free)) || 0; } catch {}
  return { bal };
}

async function positionsOf(p) {
  const ex = clientFor(p);
  try {
    const ps = await ex.fetchPositions();
    const positions = (ps || []).filter(x => Math.abs(+x.contracts || +x.contractSize || 0) > 0 || Math.abs(+(x.info && x.info.positionAmt) || 0) > 0)
      .map(x => ({ symbol: x.symbol, side: x.side, contracts: +x.contracts || 0, entry: +x.entryPrice || 0, mark: +x.markPrice || 0, pnl: +x.unrealizedPnl || 0, lev: +x.leverage || 0, margin: +x.initialMargin || 0, liq: +x.liquidationPrice || 0 }));
    return { positions };
  } catch (e) { throw mapErr(e); }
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

async function transfer(p) {
  const ex = clientFor(p);
  try { await ex.transfer('USDT', +p.amount, p.from, p.to); return { ok: true }; }
  catch (e) { throw mapErr(e); }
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
  const ex = clientFor(p), c = MK[ex.id];
  if (c && Date.now() - c.t < 3600e3) ex.setMarkets(c.m, c.cur);
  else { await ex.loadMarkets(); MK[ex.id] = { t: Date.now(), m: ex.markets, cur: ex.currencies }; }
  return ex;
}
const openSide = s => s === 'long' ? 'buy' : 'sell';
const closeSide = s => s === 'long' ? 'sell' : 'buy';
const A = (ex, sym, q) => { try { return +ex.amountToPrecision(sym, q); } catch { return 0; } };
const P = (ex, sym, p) => +ex.priceToPrecision(sym, p);
const futType = p => p.ex === 'bingx' ? 'swap' : 'future';
async function freeUsdt(ex, p) { const b = await ex.fetchBalance({ type: futType(p) }); const u = b.USDT || {}; return { free: +(u.free ?? 0) || 0, total: +(u.total ?? u.free ?? 0) || 0 }; }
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
  const ex = await client(p), sym = p.symbol;
  if (!ex.markets[sym]) return { ok: false, code: 'sym', error: sym + ' is not available on this exchange' };
  try { await ex.setMarginMode(p.margin === 'cross' ? 'cross' : 'isolated', sym); } catch {}
  try { await ex.setLeverage(+p.lev, sym); } catch {}
  const { free } = await freeUsdt(ex, p);
  const last = +(await ex.fetchTicker(sym)).last;
  const ent = (p.entries || []).filter(e => e.px > 0), market = p.entryMode === 'market' || !ent.length;
  const ref = market ? last : ent[0].px;
  const sl = p.sl || (p.slPct > 0 ? (p.side === 'long' ? ref * (1 - p.slPct / 100) : ref * (1 + p.slPct / 100)) : null);
  const margin = marginFor(p, free, ref, sl);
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
    return { ok: true, qty, entry, filled: true, orders: { entry: [o.id] }, prot, sl: prot.sl || sl };
  }
  const ids = []; let left = qty;
  for (let i = 0; i < ent.length; i++) {
    const q = i === ent.length - 1 ? A(ex, sym, left) : A(ex, sym, qty * ent[i].share); if (!(q > 0)) continue; left -= q;
    const px = P(ex, sym, p.side === 'long' ? ent[i].px * (1 + p.grace) : ent[i].px * (1 - p.grace));
    const o = await ex.createOrder(sym, 'limit', openSide(p.side), q, px); ids.push(o.id);
  }
  return { ok: true, qty, entry: ent[0].px, filled: false, orders: { entry: ids }, sl };
}

async function closeOne(p) {
  const ex = await client(p), sym = p.symbol;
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
    if (p.ex === 'binance') return sum(await ex.fapiPrivateGetIncome({ symbol: id, startTime: from, limit: 1000 }), ['REALIZED_PNL', 'COMMISSION', 'FUNDING_FEE']);
    const r = await ex.swapV2PrivateGetUserIncome({ symbol: id, startTime: from, limit: 1000 });
    return sum(r && (r.data || r), ['REALIZED_PNL', 'TRADING_FEE', 'FUNDING_FEE']);
  } catch {
    const tr = await ex.fetchMyTrades(sym, from).catch(() => []);
    return (tr || []).reduce((a, x) => a + (+(x.info && (x.info.realizedPnl || x.info.profit)) || 0) - (+(x.fee && x.fee.cost) || 0), 0);
  }
}

/* one account: check every open copy, place protection after fill, re-size after the 2nd entry, SL -> entry after TP1, record closes */
async function syncOne(p) {
  const ex = await client(p), syms = [...new Set(p.trades.map(t => t.sym))];
  const ps = await ex.fetchPositions(syms);
  const pos = {}; (ps || []).forEach(x => { const q = Math.abs(+x.contracts || 0); if (q > 0) pos[x.symbol] = { q, entry: +x.entryPrice || 0 }; });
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
        out.push({ id: t.id, state: 'closed', pnl, exit: last }); continue;
      }
      if (q > (+t.protQty || 0) * 1.01) {   // 2nd entry filled: re-place SL/TP for the full size
        await cancelIds(ex, t.sym, [t.slId].concat(t.tpIds || []));
        const prot = await protect(ex, Object.assign({}, t, { sl: t.be ? t.entry : t.sl }), q, ps1.entry);
        out.push({ id: t.id, state: 'open', patch: { qty: q, entry: ps1.entry, protQty: q, slId: prot.slId, sl: prot.sl || t.sl, tpIds: prot.tpIds } }); continue;
      }
      if (t.beTp && !t.be && (t.tps || []).length > 1 && q < (+t.protQty || 0) * 0.99) {   // TP1 filled -> stop to entry
        await cancelIds(ex, t.sym, [t.slId]);
        const o = await ex.createOrder(t.sym, 'market', closeSide(t.side), q, undefined, { stopLossPrice: P(ex, t.sym, t.entry), reduceOnly: true });
        out.push({ id: t.id, state: 'open', patch: { be: true, slId: o.id, sl: t.entry, qty: q, tp1: true } }); continue;
      }
      out.push({ id: t.id, state: 'open', patch: q !== t.qty ? { qty: q } : undefined });
    } catch (e) { const m = mapErr(e); out.push({ id: t.id, state: 'error', code: m.code, error: m.reason }); }
  }
  return { acct: p.acct, trades: out };
}

const openBatch = async p => ({ results: await pool(p.jobs || [], 6, openOne) });
const closeBatch = async p => ({ results: await pool(p.jobs || [], 6, closeOne) });
const syncBatch = async p => ({ results: await pool(p.jobs || [], 6, syncOne) });


const ACTIONS = { validate, balances: balancesOf, positions: positionsOf, order, close, transfer, withdraw, open_batch: openBatch, close_batch: closeBatch, sync_batch: syncBatch };

app.post('/exec', async (req, res) => {
  if (!verify(req)) return res.status(403).json({ error: 'bad signature' });
  let msg; try { msg = JSON.parse(req.body); } catch { return res.status(400).json({ error: 'bad json' }); }
  const fn = ACTIONS[msg.action];
  if (!fn) return res.status(404).json({ error: 'unknown action' });
  if (Math.abs(Date.now() - (+msg.t || 0)) > 120000) return res.status(408).json({ error: 'stale request' });
  try { const out = await fn(msg.params || {}); res.json(out); }
  catch (e) { const m = e && e.code ? e : mapErr(e); res.status(200).json({ error: m.reason || 'exchange error', code: m.code || 'ex', reason: m.reason }); }
});
app.get('/health', (req, res) => res.json({ ok: true }));

app.listen(PORT, HOST, () => console.log(`API-Trade executor on ${HOST}:${PORT} (ccxt ${ccxt.version})`));
