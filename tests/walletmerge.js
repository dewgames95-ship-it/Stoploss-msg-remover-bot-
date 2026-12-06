'use strict';
/* v8.7 wallet merge (Demo side) + CFD tabs + guest gate. Run: npm run test:wallet */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const ROOT = path.resolve(__dirname, '..', process.env.TEST_ROOT || '');
const MIME = {'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png'};
const srv = http.createServer((req, rs) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { rs.writeHead(404); return rs.end('nf'); }
  rs.writeHead(200, {'content-type': MIME[path.extname(f)] || 'application/octet-stream'}); fs.createReadStream(f).pipe(rs);
});
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
(async () => {
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}/index.html`;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 412, height: 860 } });
  await ctx.addInitScript(() => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1');
    localStorage.setItem('novatrade_v1', JSON.stringify({settings: {tips: false}, walletsV1: true, w1000: true, balance: 245, wallets: {spot: 100, futures: 10, binary: 20, options: 30, earn: 0, funding: 5, games: 0, predict: 0, cfd: 80}})); } });
  const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(String(e.message || e)));
  await page.goto(base + '#/home'); await page.waitForTimeout(1500);
  const st = () => page.evaluate(() => ({w: U.store.s.wallets, bal: U.store.s.balance, fut: U.store.wb('futures'), cfd: U.store.wb('cfd'), opt: U.store.wb('options'), bin: U.store.wb('binary')}));
  let s = await st();
  ok(Math.abs(s.fut - 140) < 1e-9 && s.cfd === s.fut && s.opt === s.fut && s.bin === s.fut, 'Futures = 10 + 20 + 30 + 80 and the old names read Futures: ' + JSON.stringify(s));
  ok(!('binary' in s.w) && !('options' in s.w) && !('cfd' in s.w), 'old wallets removed: ' + Object.keys(s.w));
  ok(Math.abs(s.bal - 245) < 1e-9, 'total unchanged: ' + s.bal);
  await page.reload(); await page.waitForTimeout(1500);
  s = await st(); ok(Math.abs(s.fut - 140) < 1e-9 && Math.abs(s.bal - 245) < 1e-9, 'second load adds nothing: ' + JSON.stringify(s));
  /* writes through the old names land on Futures; transfer lists have no merged wallets */
  const r = await page.evaluate(() => { U.store.addWallet('cfd', -10, 'cfd'); U.store.addWallet('options', 5, 'option'); return {f: U.store.wb('futures'), same: U.store.transfer('binary', 'cfd', 1), t: U.store.transfer('cfd', 'spot', 15), sp: U.store.wb('spot'), f2: U.store.wb('futures')}; });
  ok(r.f === 135 && /different/.test(r.same) && r.t === null && r.sp === 115 && r.f2 === 120, 'old names map to Futures: ' + JSON.stringify(r));
  await page.evaluate(() => UI.transferSheet({})); await page.waitForTimeout(300); await page.click('#wtb'); await page.waitForTimeout(300);
  const names = await page.$$eval('.wl-pi b', e => e.map(x => x.textContent));
  ok(!names.some(n => /CFD|Options|Up \/ Down/i.test(n)) && names.includes('Futures'), 'transfer list: ' + names.join(','));
  await page.evaluate(() => U.closeLayer());
  /* CFD sub-tabs */
  await page.evaluate(() => { location.hash = '#/cfd'; }); await page.waitForTimeout(1200);
  const tabs = await page.$$eval('.cf-vt [data-v]', e => e.map(x => x.textContent));
  ok(tabs.join() === 'Markets,Positions,History', 'CFD tabs: ' + tabs);
  await page.click('[data-v="pos"]'); await page.waitForTimeout(300);
  ok(await page.evaluate(() => !document.querySelector('#cfvPos').hidden && document.querySelector('#cfList').hidden), 'Positions tab shows its own view');
  await page.click('[data-v="his"]'); await page.waitForTimeout(300);
  ok(await page.evaluate(() => /No closed trades/.test(document.querySelector('#cfvPos').innerText)), 'History tab empty state');
  /* guest: Deposit and Withdraw open sign up */
  for (const h of ['#/withdraw', '#/deposit', '#/withdraw/USDT']) {
    await page.evaluate(() => { localStorage.setItem('nt_guest', '1'); location.hash = '#/home'; }); await page.waitForTimeout(400);
    await page.evaluate(h => { location.hash = h; }, h); await page.waitForTimeout(800);
    const hh = await page.evaluate(() => location.hash);
    ok(/#\/register/.test(hh), 'guest ' + h + ' -> sign up, got ' + hh);
  }
  ok(!errs.length, 'no page errors: ' + errs.join(' | '));
  console.log(`wallet: ${pass}/${pass + fail} passed`);
  await browser.close(); srv.close(); process.exit(fail ? 1 : 0);
})();
