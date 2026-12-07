# NovaTrade

NovaTrade is a crypto and forex trading app with a **Demo** account (paper money) and a **Real** account (USDT wallet kept on the server). It comes with an admin panel, a landing page and an Android APK (a WebView wrapper). The whole thing runs on the **Cloudflare free plan**: one Worker plus one D1 database. A domain is optional.

New owner or new domain? Start with [SETUP.md](SETUP.md). To change the domain later, read [DOMAIN_SWITCH.md](DOMAIN_SWITCH.md).

## Features

**Trading**
- Up/Down (binary), Futures, Spot, Options, CFD
- Predict (prediction markets) and Racer (3D money game)
- Charts, indicators, PnL analysis, share cards

**Wallet**
- Real ledger on the server (USDT), Funding and Trading wallets, transfers
- Deposits on BEP20 and ERC20, scanned by a cron job every minute
- HD wallet: EVM chains (Ethereum, BNB Chain, Polygon, Arbitrum, Optimism, Base, AVAX) and TRON
- Withdrawals are held first, then paid by the admin (or auto-paid from a hot wallet)

**Earn, Rewards, Referral**
- Flexible and locked Earn, daily check-in, starter tasks, XP
- Referral commission paid daily

**Account security**
- Two-factor login (Authenticator app) and a 6-digit Fund Password
- Recovery code (forgot password without email)
- Signed-in devices with sign out, login history with place
- 24 hour withdraw pause after a security change

**More**
- Support tickets with admin replies and regional agents
- 20 languages, including full right-to-left (Arabic, Urdu)
- Web Push and APK background notifications
- API Trade: copy trading on the user's own exchange account (see below)
- Admin panel: users, requests, finance, HD wallet, promos, banners, support, logs, API Trade

## Tech stack and folders

Plain HTML, CSS and JavaScript on the front, Cloudflare Worker (JavaScript) and D1 (SQLite) on the back, Node scripts for build and setup, Playwright for tests.

| Folder / file | What it holds |
|---|---|
| `index.html`, `js/`, `css/` | The app (single page app) |
| `landing/` | Landing page for the root domain |
| `backend/` | Worker (`worker.js`), API (`api.js`), engines (`eng_*.js`, `wallet.js`, `hdw.js`, `pushn.js`), SQL schemas, `defaults.json` |
| `vps-executor/` | Small Node + ccxt service for API Trade (runs on your VPS) |
| `android/` | Android APK source (WebView app) |
| `.github/workflows/` | GitHub Action that builds the APK |
| `racer/` | Racer game (own page, music, 3D assets) |
| `assets/`, `i18n/` | Images, icons, sounds, language files |
| `scripts/` | `build.js`, `cf.js` (setup, deploy, admin, export), `make-zip.sh`, `apk-key.sh` |
| `tests/` | Smoke tests and engine tests |
| `dist/` | Build output (made by `npm run build`) |
| `domain.json`, `wrangler.toml` | Domain settings and Worker config |

## Quick start (new owner)

Full steps are in [SETUP.md](SETUP.md). In short:

```bash
npm install
npx wrangler login                    # or set CLOUDFLARE_API_TOKEN
node scripts/cf.js setup novatrade    # 1 create D1, 2 apply schema, 3 build + deploy
```

Then sign up on the site and run `node scripts/cf.js admin YOUR-EMAIL` to become admin.

## Build and test

```bash
npm run build                 # builds dist/ and the admin bundle
npm test                      # smoke tests on the source
npm run test:dist             # smoke tests on dist/
node tests/apitrade.test.mjs  # API Trade engine tests
```

More engine tests: `npm run test:hdw`, `test:money`, `test:notify`, `test:race`, `test:copy`, `test:wallet`.

## Worker secrets

Set each with `npx wrangler secret put NAME`. Never put them in code. For local dev, use `.dev.vars` (ignored by git).

| Name | Required? | What it does |
|---|---|---|
| `SEED_KEY` | Yes (for Real wallet) | Encrypts the HD wallet seed. Made by `cf.js setup`. Do not change or delete it. |
| `VAPID_PRIVATE` | Yes (for Web Push) | Web Push key pair. Made by `cf.js setup`. |
| `VAPID_SUBJECT` | Optional | Contact (`mailto:`) some push services ask for. |
| `GEMINI_KEY` | Optional | Gemini key for the AI assistant (can also be set in Admin). |
| `TRONGRID_KEY` | Optional | TronGrid key, makes TRON deposit scans more reliable. |
| `PASS_PEPPER` | Optional | Extra secret mixed into password hashing. Set once, before users sign up. Never change it. |
| `API_VAULT_KEY` | API Trade | Encrypts users' exchange API keys (AES-GCM). |
| `PROXY_URL` | API Trade | HTTPS address of the VPS executor. |
| `PROXY_SECRET` | API Trade | HMAC secret shared with the executor (same as its `EXEC_SECRET`). Also signs `/api/apitrade/ingest`. |
| `AT_BOT_TOKEN` | API Trade | Telegram bot token that reads the signal channels. |
| `AT_TG_SECRET` | API Trade | Secret header Telegram sends to the webhook, so only Telegram is accepted. |

Plain variables (not secrets) are set in `wrangler.toml`: `DOMAIN`, `APP_HOST`, `API_HOST`, `ADMIN_HOST` (written from `domain.json`). `BCAST_CHUNK` (broadcast speed) is optional. `TEST_PRICES`, `HDW_TEST_NETS` and `AT_MOCK` are for local tests only and must stay unset in production.

## API Trade (copy trading)

Users copy trading signals onto their **own** exchange account (Binance or BingX USDT-M futures).

- **Keys:** the user makes an API key with **Read + Futures only**. **Withdraw must stay OFF**; the app refuses keys that have it on. The user also whitelists the server IP.
- **Executor:** all exchange calls go through a small VPS service (`vps-executor/`, Node + ccxt) with one fixed IP. The Worker signs every command with HMAC (`PROXY_SECRET`). Keys are stored AES-GCM encrypted with `API_VAULT_KEY` and are decrypted only to send one command.
- **Signals:** a Telegram bot (token = `AT_BOT_TOKEN`) is added as admin to the signal channels. Telegram sends each channel post to the Worker webhook `/api/apitrade/tg` (checked with the secret header `AT_TG_SECRET`). The Worker reads the post (pair, side, entry, 2nd entry, targets, stop loss, leverage) and opens the trade on every following account through the executor:
  - entry as limit, market or split
  - take profit split modes
  - stop loss from the signal or a fixed %
  - move stop loss to entry after TP1
  - a follow-up "cancel" or "close" post closes the trade
  - a sync job every 2 minutes checks positions and records the realised PnL when a trade closes
- **Admin -> API Trade:** ON/OFF, commission %, minimum due, VPS IP, Telegram channels (id + name), a **Connect Telegram** button (sets the webhook), **My Accounts** (the owner's own and testing accounts on one dashboard; only these can withdraw, and only to addresses on the owner allowlist), a users table and a commission table.
- **Commission:** every 24 hour cycle, the commission % (default 20%) of the cycle's net closed profit goes to pending. A losing cycle gives 0. When pending reaches the minimum (default $5), it is deducted from the user's in-app Funding wallet (never from the exchange). If the wallet is low, the user is notified and gets a 12 hour grace; after that new copies pause until paid (it retries automatically). Every deduction is in the user's history.
- **Other signal feed:** `POST /api/apitrade/ingest`, signed with `PROXY_SECRET`, for a custom listener.

Setup steps are in [SETUP.md](SETUP.md) ("API Trade (copy trading) setup") and [vps-executor/README.md](vps-executor/README.md).

## Release zip and APK

Clean zip for the next owner (no owner rules, no database id, no signing key):

```bash
node scripts/cf.js export     # admin settings -> backend/defaults.json (the AI key is never exported)
bash scripts/make-zip.sh      # makes novatrade-source.zip
```

Android APK: the GitHub Action "Android APK" builds `apk/novatrade.apk` and `apk/version.txt` on every push to `main`. It needs the repository secret `KEYSTORE_PASS` (made by `bash scripts/apk-key.sh`). Deploy again afterwards so the site serves the new APK. The app opens the URL in `android/app.properties` (`siteUrl`). Details: SETUP.md step 8.

## Security notes

- No API keys or secrets in the code or the repo. Keys are Worker secrets; AI keys stay on the owner's device or on the server.
- Exchange API keys are encrypted with `API_VAULT_KEY`; the HD wallet seed is encrypted with `SEED_KEY`.
- Strict Content Security Policy (no inline scripts), HSTS, no framing, nosniff, referrer and permissions policy. They are generated into `dist/_headers` by `scripts/build.js`.
- The admin panel code is not in the public bundle; it is sent only to signed-in admins.
- Users never need a withdraw permission on their exchange key.
