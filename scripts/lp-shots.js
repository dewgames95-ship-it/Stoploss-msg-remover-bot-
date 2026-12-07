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
const PAGES = { home: '#/home', markets: '#/markets', updown: '#/trade/BTCUSDT', futures: '#/futures/BTCUSDT', assets: '#/assets' };
const WANT = arg('page', Object.keys(PAGES));
const MAXH = 2400;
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
const FEEDS = new Set(['biquote.io', 'api.binance.com', 'data-api.binance.vision', 'fapi.binance.com', 'www.binance.com', 'fapi1.binance.com', 'fapi2.binance.com']);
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
    await ctx.route(u => { const h = new URL(u).hostname; return h !== '127.0.0.1' && !FEEDS.has(h); }, r => r.abort());   /* nothing else leaves the machine */
    const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(String(e.message || e)));
    await page.goto(base + '#/home'); await page.waitForTimeout(1200);
    await page.evaluate(th => { const s = U.store.s; s.settings.tips = false; Object.keys(s.settings.confirm || {}).forEach(k => s.settings.confirm[k] = false); window.TOUR && TOUR.close && TOUR.close(); App.setTheme(th); }, theme);
    if (process.env.DBG) console.log(JSON.stringify(await page.evaluate(() => { const p = M.get('BTCUSDT'); return [p && p.price, p && p.chg, M.status && JSON.stringify(M.status)]; })));
    await page.addStyleTag({ content: '#bnav{display:none!important}' });
    fs.mkdirSync(path.join(OUT, lang), { recursive: true });
    for (const name of WANT) {
      await page.setViewportSize({ width: 360, height: 760 });
      await page.evaluate(h => { location.hash = h; }, PAGES[name]); await page.waitForTimeout(2600);
      await page.evaluate(CLEAN);
      if (process.env.DBG) console.log(name, JSON.stringify(await page.evaluate(() => [M.get('BTCUSDT').price, M.get('BTCUSDT').chg, (document.querySelector('#view').innerText || '').slice(0, 120).replace(/\n/g, ' | ')])));
      const h = await page.evaluate(() => { const v = document.querySelector('#view'); return Math.max(document.documentElement.scrollHeight, v ? v.scrollHeight + 70 : 0); });
      const H = Math.min(MAXH, Math.max(760, h)); await page.setViewportSize({ width: 360, height: H }); await page.waitForTimeout(900); await page.evaluate(CLEAN);
      const buf = await page.screenshot({ type: 'png' });
      const out = path.join(OUT, lang, `${theme}-${name}.webp`);
      await sharp(buf).webp({ quality: 70, effort: 5 }).toFile(out); n++;
      console.log(`${lang} ${theme} ${name} h=${H} ${(fs.statSync(out).size / 1024).toFixed(0)}KB`);
    }
    if (errs.length) bad.push(`${lang}/${theme}: ${errs[0]}`);
    await ctx.close();
  }
  await browser.close(); srv.close();
  console.log(`done: ${n} shots`); if (bad.length) console.log('page errors:\n' + bad.join('\n'));
})().catch(e => { console.error(e); process.exit(1); });
