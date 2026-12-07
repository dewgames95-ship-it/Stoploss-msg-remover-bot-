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
app.use(express.text({ type: '*/*', limit: '64kb' }));   // read the raw body so the HMAC matches the Worker's signature exactly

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

const ACTIONS = { validate, balances: balancesOf, positions: positionsOf, order, close, transfer, withdraw };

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
