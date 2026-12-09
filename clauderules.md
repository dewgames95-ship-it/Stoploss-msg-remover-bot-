# Claude rules (owner's standing instructions)

These apply to every session, after /clear or /compact, and in every repo.

## Talking
- Reply in Hinglish or English, short and to the point.
- Use ✅ ❌ 🔴 style points, never "•" or "°". Use tables only for comparisons.
- End every reply with **what changed** and **what I can do next**.
- Implement every item asked. Do not change existing things that were not asked for.
- After each deploy, give a numbered checklist of what was done.

## Testing modes
- **"light testing"**: test only what the owner named. Run the test suite, take no screenshots unless asked.
- **"hard testing"**: full test. Run the suite, sweep every route (dark and light, 412 and 360 width), and take screenshots of every new or changed screen.
- **No mode said**: take screenshots only of new or changed screens, never the whole app. For small changes, run only the test suite and skip screenshots.
- Use the owner's screenshots to find the problem directly instead of guessing.
- **Test report**: one line per point (1-2 lines max) saying ✅ tested / ❌ not tested and why. No long details.

## Follow-ups and blockers
- Ask important questions before starting. Do not guess anything important.
- If one item needs the owner's answer, ask only about that item and keep working on everything else.
- If a step fails 3 times, stop that step and say clearly where it is stuck.
- Do not leave processes running after the work is done.

## Current goal (backend and final release)
- The UI is mostly done. Next: backend on Cloudflare only (Worker + D1, free plan; login = email + password only), aiming to be final in 2-3 days.
- Keep giving the owner a roadmap: what is done, what is next, and alternatives.

## Portable final release (owner's requirement)
- Current live URL: https://app.signal-follow-bot.site (landing on https://signal-follow-bot.site, API on api., admin on admin.). The domain lives only in `domain.json` (see DOMAIN_SWITCH.md); the old https://novatrade.domainpersonal.workers.dev redirects to app. (its /api still works for old APKs).
- Never use preview builds or preview URLs. Deploy only from `main`.
- At the end, the zip must deploy to any Cloudflare account or domain with one simple setup (create D1, apply schema, deploy).
- Old user data is not needed, but every admin setting/default the owner changes must be saved into the zip as the new defaults.
- API keys go in as Worker secrets during setup, never in public code.
- Final zip: run `node scripts/cf.js export` (admin settings -> backend/defaults.json), then `bash scripts/make-zip.sh`. New owners follow SETUP.md.
- APK: GitHub Action needs secret KEYSTORE_PASS (owner has it). After the APK action commits apk/ to main, start the Cloudflare build so the site serves the new APK.

## Step 6 progress (server engines, owner chose option C = all engines, Real mode only)
- Done v7.8.0: Real wallet ledger on server (backend/wallet.js), own USDT address per user from admin xpub, deposit scan cron every minute (BEP20/ERC20), held withdrawals (admin pays + marks paid / rejects = refund), server transfers. Real products not on server show "Coming soon" (js/realwallet.js GATED list); Demo unchanged.
- Done v7.8.1: server engines live for Real: trade (Up/Down), futures, spot, options, cfd, apitrade (backend/eng_trade.js + prices.js, js/srv-trade.js), predict, racer (server decides result, per-user win %), earn, rewards/referral (backend/eng_more.js, js/srv-more.js), background notifications (backend/pushn.js Web Push + APK WorkManager polling, js/srv-notify.js, VAPID_PRIVATE secret set).
- Still gated in Real: copy / AI copy (needs server copy-pot engine), bots, auto. Rewards starter tasks + daily check-in not on server yet.
- Done v7.8.2: HD wallet on server (backend/hdw.js + hdw_crypto.js, js/srv-hdw.js): seed encrypted with Worker secret SEED_KEY, EVM (ETH, BSC, Polygon, Arbitrum, Optimism, Base, AVAX) + TRON addresses, deposit cron, sweeps to destination, hot-wallet auto-pay (off by default), fees/toggles, key view. BTC/LTC/DOGE/SOL not built. Owner must: enter seed, fund hot wallets, set destinations, then enable auto-pay.

- Done v7.9.0: security pass (CSP without inline scripts, HSTS, no framing except /racer/ by the app, nosniff, referrer and permissions policy, generated into dist/_headers by scripts/build.js from backend/worker.js; body size/JSON checks; login timing; ledger amount guard; transfer rate limit). Admin panel code (admin2/3/4.js) is not in the public bundle: build writes backend/admin.gen.js (gitignored) and POST /api/admin/code serves it to admins only (js/admload.js, onAdmin(fn) for admin patches). URL ids are SHA-256 tokens (js/app.js). Options fee 0 (client + server). Mock 10K wallet for AI copy (Demo and Real). Owner keeps the OLD theme (Royal Sapphire was tested and rejected). Only kumar1@gmail.com is admin.
- Done v8.0.0: account security on the server (backend/eng_acct.js + schema_acct.sql, js/srv-acct.js): Google Authenticator 2FA (login, password change, withdraw; server answers 428 and js/cloud.js asks for the code), password change, recovery code = forgot password without email, signed-in devices + sign out, real login history, 24 h withdraw pause after a security change, Real daily check-in paid by the server (Admin -> Rewards, default small Trading bonus), Real starter tasks = XP only, admin audit log + app error log (Admin -> Logs), admin can turn off a user's 2FA, trade history CSV export. Email OTP skipped by owner. Still not built: copy / AI copy, bots, auto engines (need owner decisions), server price alerts, SOL, withdraw address whitelist.
- Done v8.1.0: chart live-price line runs across the whole chart when the live candle is scrolled off (price + countdown stay in the right box), legal pages #/terms #/privacy #/risk (js/legal.js, business details from Admin -> Branding -> Legal details, [placeholders] until filled; Demo + Real accounts described), AI assistant app guide + current page + any language + default model gemini-3.5-flash-lite with fallbacks, removed the duplicate v8.0 history CSV button (the existing Export sheet already does CSV / PDF).
- v8.5 languages (user side only, admin + landing stay English): js/i18n.js translates the UI at runtime from i18n/<lang>.json (20 languages, flags assets/flags/l, Arabic/Urdu full RTL via css/rtl.css, charts/numbers stay LTR). New text is written in ENGLISH ONLY. When the owner says to translate everything: follow i18n/README.md (build, `node scripts/i18n.js extract`, `missing`, translate the missing lists with Sonnet agents per language in Binance-style wording, `merge`, `check`, bump VER in js/i18n.js).
- Never put inline <script> or on*="" handlers in the app: use files and data-oe/data-ol on images (js/ui.js).
- Done v8.6 (live as 8.5.5): GA removed, 6-digit Fund Password (withdraw, Locked Earn early cancel, admin money routes), per-user withdraw stop/message/limits, delete account, login history with place, support tickets on the server (backend/eng_support.js, js/support.js, Admin -> Support: Telegram link + regional agents), referral only Futures/Spot/CFD paid daily to Funding, CFD pips TP/SL, Gate liquidations, tutorial phone frame, notifications clear per tab.

## Safety (never break)
- Never commit API keys (Gemini or any other). Before a commit, run `git grep -n "AQ\.Ab8"` and it must find nothing.
- AI keys go only to the owner's device (Admin → AI settings or the `#aikey=` link).
- Keep security-weakness documents out of the public repo.
- Never share the owner's email or personal details with outside services.

## This repo (NovaTrade) deploy steps
1. Bump `?v=` in `index.html` and the cache names in `sw.js`.
2. Run `npm run build`, `npm test` and `npm run test:dist` (all must pass).
3. Commit to the dev branch and push.
4. Push the same tree to `main`: since v9.5.2 pushes to `main` auto-deploy through GitHub Actions (`.github/workflows/deploy.yml`: `npm ci`, `npm run build`, `npx wrangler deploy --keep-vars`; repo secrets `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID`). Check the run in the Actions tab. Fallback only if Actions fails: start the Cloudflare build via API `POST https://api.cloudflare.com/client/v4/accounts/fc975dcfb623268e930fe866f6014e0e/builds/triggers/652d5500-a532-4bdb-b926-1c75f2c2bbb2/builds` with `{"branch":"main"}`, or `node scripts/cf.js deploy`. Build = `npm run build`, deploy = `npx wrangler deploy`. Do not run `scripts/deploy.sh` (old GitHub Pages site stays frozen until the APK moves to the new URL).
5. Check that the live site (https://app.signal-follow-bot.site) shows the new version.
- Done v9.1: API Trade v9 (channels with admin profile + stats that move daily within a range and switch to real data after N closed copies, per-channel Copy sheet with amount + Advanced, Positions/History with PnL $ and %, Real mode only with Demo lock, keys encrypted on the server, portfolio positions), whole admin panel search (js/admin10.js, generated index), admin Telegram IDs for the bot (no link code), Fund Password for removing an exchange and deleting the account, account delete waits 30 days and admin can Recover (Logs -> Deleted accounts), admin look less dark Binance-like + green/grey switches, tests/security.test.mjs (every admin route refuses a normal user).
