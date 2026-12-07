'use strict';
/* Landing hero screenshots: captures the REAL app (guest / Demo) for every language x theme x page and writes
   landing/shots/<lang>/<theme>-<page>.webp. Needs a fresh `npm run build` (serves dist/).
   Usage: node scripts/lp-shots.js [--lang=en,de] [--theme=dark] [--page=home,markets] */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
let sharp;
for (const p of ['sharp', '/opt/node-tools/node_modules/sharp', '/home/user/Stoploss-msg-remover-bot-/node_modules/sharp']) { try { sharp = require(p); break; } catch {} }
if (!sharp) { console.error('sharp not found (needed for WebP)'); process.exit(1); }
const ROOT = path.resolve(__dirname, '..'), DIST = path.join(ROOT, 'dist'), OUT = path.join(ROOT, 'landing', 'shots');
const arg = (k, all) => { const a = process.argv.find(x => x.startsWith('--' + k + '=')); return a ? a.slice(k.length + 3).split(',').filter(Boolean) : all; };
const LANGS = arg('lang', ['en', 'hi-en', 'zh-CN', 'zh-TW', 'es', 'pt-BR', 'ru', 'uk', 'tr', 'vi', 'id', 'th', 'ko', 'ja', 'fr', 'de', 'ar', 'ur', 'bn', 'fil']);
const THEMES = arg('theme', ['light', 'dark']);
const PAGES = { home: '#/home', markets: '#/markets', updown: '#/trade/BTCUSDT', futures: '#/futures/BTCUSDT', assets: '#/assets', predict: '#/predict', copy: '#/copy' };
const WANT = arg('page', Object.keys(PAGES));
const MAXH = 2400;
const META_F = path.join(OUT, 'meta.json'); let META = {}; try { META = JSON.parse(fs.readFileSync(META_F, 'utf8')); } catch {}
/* header = sticky-at-top elements in the page, bottom bars = visible fixed elements anchored to the bottom (nav, trade bars...). Fixed ones are tagged so the tall shot can hide them. */
const MEASURE = `(() => {
  let h = 0, top = 760; const st = []; document.querySelectorAll('[data-lp-fix]').forEach(e => e.removeAttribute('data-lp-fix'));
  const vh = innerHeight;
  for (const e of document.querySelectorAll('body *')) {
    const cs = getComputedStyle(e); if (cs.position !== 'sticky' && cs.position !== 'fixed') continue;
    if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) continue;
    const r = e.getBoundingClientRect(); if (r.width < 200 || r.height < 8) continue;
    if (cs.position === 'sticky' && r.bottom < 220) st.push([r.top, r.bottom]);
    else if (cs.position === 'fixed' && r.top > vh * .45 && r.top < vh - 4 && r.bottom >= vh * .8) { top = Math.min(top, Math.floor(r.top)); e.setAttribute('data-lp-fix', '1'); }
    else if (cs.position === 'fixed' && r.top <= 1.5 && r.bottom < 200 && r.width > 300) h = Math.max(h, Math.ceil(r.bottom));
  }
  st.sort((a, b) => a[0] - b[0]); for (const [t, b] of st) if (t <= 120) h = Math.max(h, Math.ceil(b));
  return { h, n: Math.max(0, vh - top) };
})()`;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2' };
const server = () => new Promise(res => {
  const s = http.createServer((req, rs) => {
    let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(DIST, p);
    if (!f.startsWith(DIST) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { rs.writeHead(404); return rs.end('nf'); }
    rs.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(rs);
  }).listen(0, '127.0.0.1', () => res(s));
});

/* ---- offline mock of the exchange feeds so every screen is populated (fixed, repeatable numbers) ---- */
const COINS = [['BTC', 96412.3, 1.32, 9e9], ['ETH', 3421.55, 2.1, 5e9], ['BNB', 712.4, -0.6, 8e8], ['SOL', 188.92, 4.35, 2.2e9], ['XRP', 2.384, -1.8, 1.6e9], ['DOGE', 0.3921, 3.2, 1.3e9], ['ADA', 0.9873, -0.9, 6e8], ['TRX', 0.2514, 0.7, 4e8], ['AVAX', 41.27, 5.4, 5e8], ['LINK', 24.18, 2.9, 4.5e8], ['TON', 5.912, -2.2, 3e8], ['DOT', 7.83, 1.1, 2.5e8], ['SHIB', 0.00002431, 6.1, 3.5e8], ['LTC', 108.6, -0.4, 2.8e8], ['BCH', 462.3, 0.9, 2e8], ['NEAR', 5.74, 7.2, 3.2e8], ['UNI', 13.29, -3.1, 1.8e8], ['APT', 9.41, 3.8, 1.5e8], ['SUI', 4.37, 8.9, 9e8], ['ARB', 0.8124, -1.5, 1.4e8], ['OP', 2.103, 2.4, 1.2e8], ['PEPE', 0.00001983, 9.7, 8e8], ['WIF', 2.64, -4.2, 3.9e8], ['INJ', 23.7, 1.6, 1.1e8], ['ATOM', 6.82, -0.8, 1e8], ['FIL', 5.21, 2.7, 9e7], ['ETC', 27.4, 0.3, 1.6e8], ['XLM', 0.4382, 4.1, 3.4e8], ['AAVE', 331.5, 3.3, 2.6e8], ['HBAR', 0.3147, 5.9, 2.9e8]];
const PX = Object.fromEntries(COINS.map(c => [c[0] + 'USDT', c[1]]));
const rnd = seed => { let s = seed >>> 0 || 1; return () => (s = s * 16807 % 2147483647) / 2147483647; };
const ticker = () => COINS.map(([b, px, chg, qv]) => { const o = px / (1 + chg / 100); return { symbol: b + 'USDT', priceChange: String(px - o), priceChangePercent: String(chg), lastPrice: String(px), openPrice: String(o), highPrice: String(px * 1.03), lowPrice: String(px * .97), volume: String(qv / px), quoteVolume: String(qv), count: 500000 }; });
const IVS = { '1s': 1, '1m': 60, '3m': 180, '5m': 300, '15m': 900, '30m': 1800, '1h': 3600, '4h': 14400, '1d': 86400, '1w': 604800 };
function klines(sym, iv, n, end) {
  const step = (IVS[iv] || 60) * 1000, R = rnd(sym.length * 97 + step), base = PX[sym] || 100, vol = Math.min(.012, .0009 * Math.sqrt(step / 1000));
  const t1 = Math.floor((end || Date.now()) / step) * step, rows = []; let p = base;
  for (let i = 0; i < n; i++) { const c = p, o = c / (1 + (R() - .5) * vol * 2), h = Math.max(o, c) * (1 + R() * vol * .6), l = Math.min(o, c) * (1 - R() * vol * .6), t = t1 - i * step; rows.push([t, String(o), String(h), String(l), String(c), String(100 + R() * 900), t + step - 1, '1', 100, '1', '1', '0']); p = o; }
  return rows.reverse();
}
function mockApi(route) {
  const u = new URL(route.request().url()), P = u.pathname, q = u.searchParams, json = b => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(b) });
  if (/ticker\/24hr$/.test(P)) return json(ticker());
  if (/klines$/.test(P)) return json(klines(q.get('symbol'), q.get('interval'), Math.min(+q.get('limit') || 500, 1000), +q.get('endTime') || 0));
  if (/depth$/.test(P)) { const b = PX[q.get('symbol')] || 100, bids = [], asks = []; for (let i = 0; i < 20; i++) { bids.push([String(b * (1 - .0002 * (i + 1))), String(.2 + (i * 7 % 5) * .3)]); asks.push([String(b * (1 + .0002 * (i + 1))), String(.2 + (i * 3 % 5) * .3)]); } return json({ bids, asks }); }
  if (/ticker\/price$/.test(P)) return json({ symbol: q.get('symbol'), price: String(PX[q.get('symbol')] || 100) });
  if (/exchangeInfo$/.test(P)) return json({ symbols: [] });
  return route.abort();
}
const BQ = { XAUUSD: [3795.4, 'Forex', .62], XAGUSD: [46.34, 'Forex', 1.4], EURUSD: [1.0827, 'Forex', -.15], GBPUSD: [1.2989, 'Forex', -.21], USDJPY: [151.42, 'Forex', .33], AUDUSD: [.6542, 'Forex', .18], USDCAD: [1.3891, 'Forex', -.07], USDCHF: [.8812, 'Forex', .11], NZDUSD: [.5981, 'Forex', .24], EURJPY: [163.9, 'Forex', .12], GBPJPY: [196.7, 'Forex', .09], EURGBP: [.8335, 'Forex', .05], US500: [5921.4, 'Index', .41], USTEC: [20784.2, 'Index', .73], US30: [43120.5, 'Index', .22], DE30: [19540.1, 'Index', -.18], UK100: [8290.3, 'Index', .1], JP225: [38920.7, 'Index', .54], USOIL: [71.82, 'Forex', -.9], UKOIL: [75.4, 'Forex', -.8] };
function mockBq(route) {
  const u = new URL(route.request().url()), json = b => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(b) });
  if (/\/api\/symbols$/.test(u.pathname)) return json(Object.entries(BQ).map(([name, v]) => ({ name, type: v[1], isActive: true, hasData: true, description: name })));
  if (/\/api\/latest$/.test(u.pathname)) { const o = {}; u.searchParams.getAll('symbols').forEach(n => { const v = BQ[n]; if (v) o[n] = { symbol: n, mid: v[0], bid: v[0], ask: v[0], high: v[0] * 1.004, low: v[0] * .996, dayDiffPercent: v[2], marketState: 'Open' }; }); return json(o); }
  return route.abort();
}
/* Polymarket (Prediction page): fixed offline events so the page is populated */
const PM = [['Will Bitcoin reach $120,000 by December 31?', .34, 18.4e6], ['Fed decision in January: no change?', .71, 9.2e6], ['Will Ethereum hit $5,000 this year?', .22, 12.7e6], ['Who wins the 2026 World Cup: Brazil?', .16, 31.5e6], ['Will OpenAI release a new model this quarter?', .63, 4.8e6], ['US recession declared in 2026?', .27, 7.3e6], ['Will Solana flip BNB in market cap?', .41, 3.1e6], ['Champions League winner: Real Madrid?', .19, 14.6e6], ['Will gold close above $4,000 in 2026?', .58, 6.4e6], ['Next Fed chair is announced before March?', .46, 5.5e6], ['Tesla delivers over 2M cars in 2026?', .52, 2.9e6], ['Will a spot XRP ETF launch this year?', .77, 8.8e6]];
const pmMarket = (i, q, p, vol, end) => ({ id: String(9000 + i), question: q, conditionId: '0xc' + i, slug: 'm-' + i, clobTokenIds: JSON.stringify(['t' + i + 'y', 't' + i + 'n']), outcomes: '["Yes","No"]', outcomePrices: JSON.stringify([p, +(1 - p).toFixed(3)]), bestBid: p - .01, bestAsk: p + .01, lastTradePrice: p, volumeNum: vol, volume24hr: vol / 30, oneDayPriceChange: ((i % 5) - 2) / 100, endDate: end, orderPriceMinTickSize: .01, active: true, closed: false, acceptingOrders: true });
const pmEvent = (i, q, p, vol, slug) => { const end = new Date(Date.now() + (i + 3) * 864e5 * 9).toISOString(); return { id: String(500 + i), slug: slug || 'e-' + i, title: q, volume: vol, volume24hr: vol / 30, liquidity: vol / 8, endDate: end, description: 'Resolves according to the official source.', tags: [{ slug: 'crypto' }], commentCount: 40 + i * 7, markets: [pmMarket(i, q, p, vol, end)] }; };
function mockPm(route) {
  const u = new URL(route.request().url()), P = u.pathname, q = u.searchParams, h = { 'access-control-allow-origin': '*' }, json = b => route.fulfill({ status: 200, contentType: 'application/json', headers: h, body: JSON.stringify(b) });
  if (/\/events$/.test(P)) {
    const slug = q.get('slug'), m = slug && /^(btc|eth)-updown-(5|15)m-(\d+)$/.exec(slug);
    if (m) { const t0 = +m[3], e = pmEvent(+m[2] + (m[1] === 'eth' ? 20 : 30), (m[1] === 'btc' ? 'Bitcoin' : 'Ethereum') + ' Up or Down - ' + m[2] + ' minutes', m[1] === 'btc' ? .53 : .48, 2.4e5, slug); e.endDate = new Date((t0 + m[2] * 60) * 1000).toISOString(); e.markets[0].endDate = e.endDate; e.markets[0].outcomes = '["Up","Down"]'; return json([e]); }
    if (slug) return json([pmEvent(1, PM[0][0], PM[0][1], PM[0][2], slug)]);
    const off = +q.get('offset') || 0; return json(off ? [] : PM.map((x, i) => pmEvent(i, x[0], x[1], x[2])));
  }
  if (/\/books$/.test(P)) { let ids = []; try { ids = JSON.parse(route.request().postData() || '[]').map(x => x.token_id); } catch {} return json(ids.map(id => { const b = .3 + (parseInt(id.replace(/\D/g, ''), 10) % 5) * .08, p = id.endsWith('n') ? 1 - b : b; return { asset_id: id, bids: [[p - .01, 900], [p - .02, 1200]].map(x => ({ price: String(x[0].toFixed(2)), size: String(x[1]) })), asks: [[p + .01, 800], [p + .02, 1500]].map(x => ({ price: String(x[0].toFixed(2)), size: String(x[1]) })) }; })); }
  if (/prices-history$/.test(P)) { const rows = [], R = rnd(7); let v = .45; for (let i = 0; i < 60; i++) { v = Math.min(.9, Math.max(.1, v + (R() - .5) * .05)); rows.push({ t: 1700000000 + i * 3600, p: +v.toFixed(3) }); } return json({ history: rows }); }
  return json([]);
}
const FEEDS = new Set(['biquote.io', 'api.binance.com', 'data-api.binance.vision', 'fapi.binance.com', 'www.binance.com', 'fapi1.binance.com', 'fapi2.binance.com']);
const PMH = new Set(['gamma-api.polymarket.com', 'clob.polymarket.com', 'data-api.polymarket.com']);
const CLEAN = `(() => {
  document.querySelectorAll('.toast,#toasts,.tour,.tour-mask,.tr-pop,.tr-dim,[class*="coach"],[class*="install"],[class*="a2hs"],[id*="install"],.cookie,[class*="cookie"]').forEach(e => e.remove());
  window.TOUR && TOUR.close && TOUR.close();
})()`;
(async () => {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) throw new Error('dist/ missing: run npm run build first');
  const srv = await server(), base = `http://127.0.0.1:${srv.address().port}/index.html`;
  const browser = await chromium.launch(); let n = 0; const bad = [];
  for (const lang of LANGS) for (const theme of THEMES) {
    const ctx = await browser.newContext({ viewport: { width: 360, height: 760 }, deviceScaleFactor: 1.5, isMobile: true, hasTouch: true, serviceWorkers: 'block', reducedMotion: 'reduce' });
    await ctx.addInitScript(l => { try { localStorage.setItem('nt.lang', l); localStorage.setItem('nt_guest', '1'); } catch {} }, lang);
    await ctx.routeWebSocket(/.*/, ws => ws.close());   /* live sockets off: prices stay at the fixed mock numbers */
    await ctx.route(u => new URL(u).hostname === 'biquote.io', mockBq);
    await ctx.route(u => FEEDS.has(new URL(u).hostname) && new URL(u).hostname !== 'biquote.io', mockApi);
    await ctx.route(u => PMH.has(new URL(u).hostname), mockPm);
    await ctx.route(u => { const h = new URL(u).hostname; return h !== '127.0.0.1' && !FEEDS.has(h) && !PMH.has(h); }, r => r.abort());   /* nothing else leaves the machine */
    const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(String(e.message || e)));
    await page.goto(base + '#/home'); await page.waitForTimeout(1200);
    await page.evaluate(th => { const s = U.store.s; s.settings.tips = false; Object.keys(s.settings.confirm || {}).forEach(k => s.settings.confirm[k] = false); window.TOUR && TOUR.close && TOUR.close(); App.setTheme(th); }, theme);
    if (process.env.DBG) console.log(JSON.stringify(await page.evaluate(() => { const p = M.get('BTCUSDT'); return [p && p.price, p && p.chg, M.status && JSON.stringify(M.status)]; })));
    fs.mkdirSync(path.join(OUT, lang), { recursive: true });
    for (const name of WANT) {
      await page.setViewportSize({ width: 360, height: 760 });
      await page.evaluate(h => { location.hash = h; }, PAGES[name]); await page.waitForTimeout(2600);
      await page.evaluate(CLEAN);
      if (process.env.DBG) console.log(name, JSON.stringify(await page.evaluate(() => [M.get('BTCUSDT').price, (document.querySelector('#view').innerText || '').slice(0, 120).replace(/\n/g, ' | ')])));
      /* 1) viewport shot = what the real app shows at the top of the page: fixed header + bottom bars */
      const bars = await page.evaluate(MEASURE);
      if (process.env.DBG) console.log(name, JSON.stringify(bars), JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('#view *')].filter(e => /sticky/.test(getComputedStyle(e).position)).map(e => [e.className, getComputedStyle(e).position, Math.round(e.getBoundingClientRect().top), Math.round(e.getBoundingClientRect().bottom), scrollY]))));
      const vp = await page.screenshot({ type: 'png' });
      /* 2) tall shot of the content only: fixed bottom bars hidden, header stays in the flow at the top */
      const h = await page.evaluate(() => { const v = document.querySelector('#view'); return Math.max(document.documentElement.scrollHeight, v ? v.scrollHeight + 70 : 0); });
      const H = Math.min(MAXH, Math.max(760, h));
      await page.addStyleTag({ content: '.__nofix{visibility:hidden!important}' });
      await page.evaluate(() => document.querySelectorAll('[data-lp-fix]').forEach(e => e.classList.add('__nofix')));
      await page.setViewportSize({ width: 360, height: H }); await page.waitForTimeout(900); await page.evaluate(CLEAN);
      const bars2 = await page.evaluate(MEASURE);   /* the header can change height with the taller window (rare): trust the viewport one */
      const tall = await page.screenshot({ type: 'png' });
      await page.evaluate(() => document.querySelectorAll('.__nofix').forEach(e => e.classList.remove('__nofix')));
      const S = 1.5, hp = Math.round(bars.h * S), np = Math.round(bars.n * S), W = 360 * S, Hp = Math.round(H * S), Vp = 760 * S;
      const parts = [];
      if (hp) parts.push({ input: await sharp(vp).extract({ left: 0, top: 0, width: W, height: hp }).toBuffer(), top: 0, left: 0 });
      const body = await sharp(tall).extract({ left: 0, top: hp, width: W, height: Hp - hp }).toBuffer();
      parts.push({ input: body, top: hp, left: 0 });
      if (np) parts.push({ input: await sharp(vp).extract({ left: 0, top: Vp - np, width: W, height: np }).toBuffer(), top: Hp, left: 0 });
      const out = path.join(OUT, lang, `${theme}-${name}.webp`);
      await sharp({ create: { width: W, height: Hp + np, channels: 3, background: '#000' } }).composite(parts).webp({ quality: 68, effort: 5 }).toFile(out); n++;
      ((META[lang] = META[lang] || {})[theme] = META[lang][theme] || {})[name] = { h: bars.h, n: bars.n, H: H + bars.n };
      console.log(`${lang} ${theme} ${name} h=${bars.h} n=${bars.n} H=${H} ${(fs.statSync(out).size / 1024).toFixed(0)}KB`);
    }
    if (errs.length) bad.push(`${lang}/${theme}: ${errs[0]}`);
    await ctx.close();
  }
  let cur = {}; try { cur = JSON.parse(fs.readFileSync(META_F, 'utf8')); } catch {}   /* merge: several runs can go in parallel */
  for (const l of Object.keys(META)) for (const t of Object.keys(META[l])) { ((cur[l] = cur[l] || {})[t] = cur[l][t] || {}); Object.assign(cur[l][t], META[l][t]); }
  fs.writeFileSync(META_F, JSON.stringify(cur)); await browser.close(); srv.close();
  console.log(`done: ${n} shots`); if (bad.length) console.log('page errors:\n' + bad.join('\n'));
})().catch(e => { console.error(e); process.exit(1); });
