/* Optional Telegram relay: run the signal bot from this VPS instead of the Worker webhook.
   Long-polls getUpdates and forwards every update to the Worker (WORKER_URL/api/apitrade/tg) with the same secret header Telegram's webhook would send.
   Use EITHER this relay OR the Worker webhook, never both (starting the relay removes the webhook).
   Env: BOT_TOKEN (same bot as the Worker's AT_BOT_TOKEN), TG_SECRET (same as AT_TG_SECRET), WORKER_URL (e.g. https://api.example.com). No npm deps, Node 18+. */
'use strict';
try { require('fs').readFileSync(require('path').join(__dirname, '.env'), 'utf8').split(/\r?\n/).forEach(l => { const m = l.match(/^\s*([A-Za-z_]\w*)\s*=\s*(.*?)\s*$/); if (m && !l.trim().startsWith('#') && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2'); }); } catch {}   // tiny .env loader (no dotenv)

const TOKEN = process.env.BOT_TOKEN || '', SECRET = process.env.TG_SECRET || '', WORKER = (process.env.WORKER_URL || '').replace(/\/+$/, '');
if (!TOKEN || !SECRET || !WORKER) { console.error('BOT_TOKEN, TG_SECRET and WORKER_URL must be set.'); process.exit(1); }
const API = 'https://api.telegram.org/bot' + TOKEN, HOOK = WORKER + '/api/apitrade/tg';
const ALLOWED = ['channel_post', 'message', 'callback_query', 'my_chat_member', 'edited_channel_post'];
const sleep = ms => new Promise(r => setTimeout(r, ms));
let stop = false, ctl = null;
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { console.log('relay: ' + s + ', stopping'); stop = true; if (ctl) ctl.abort(); setTimeout(() => process.exit(0), 3000).unref(); });

async function tg(method, body, ms) {
  ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), ms || 15000);
  try { const r = await fetch(API + '/' + method, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}), signal: ctl.signal }); const j = await r.json().catch(() => ({})); if (!j.ok) throw new Error(method + ' ' + r.status + ' ' + (j.description || '')); return j.result; }
  finally { clearTimeout(t); ctl = null; }
}
async function forward(u) {
  for (let i = 1; i <= 3; i++) {
    try { const r = await fetch(HOOK, { method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-bot-api-secret-token': SECRET }, body: JSON.stringify(u), signal: AbortSignal.timeout(20000) }); if (r.ok) return true; console.error('relay: worker ' + r.status + ' for update ' + u.update_id + ' (try ' + i + ')'); }
    catch (e) { console.error('relay: worker error for update ' + u.update_id + ' (try ' + i + '): ' + e.message); }
    await sleep(1000 * i);
  }
  console.error('relay: giving up on update ' + u.update_id + ', skipping'); return false;
}

(async () => {
  let offset = 0, fail = 0;
  while (!stop) { try { await tg('deleteWebhook', { drop_pending_updates: false }); console.log('relay: webhook removed, polling -> ' + HOOK); break; } catch (e) { console.error('relay: ' + e.message); await sleep(3000); } }
  while (!stop) {
    try {
      const ups = await tg('getUpdates', { offset, timeout: 50, allowed_updates: ALLOWED }, 65000); fail = 0;
      for (const u of ups) { if (stop) break; await forward(u); offset = u.update_id + 1; }   // advance after a 2xx or 3 failed tries
    } catch (e) {
      if (stop) break;
      fail++; const w = Math.min(30000, 1000 * 2 ** Math.min(fail, 5)); console.error('relay: ' + e.message + ' (retry in ' + w / 1000 + 's)'); await sleep(w);
    }
  }
  console.log('relay: stopped'); process.exit(0);
})();
