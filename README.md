# NovaTrade

**Version 9.2.1.** NovaTrade is a crypto, forex and gold trading app with a **Demo** account (paper money kept on the device) and a **Real** account (a USDT wallet kept on the server, with deposits and withdrawals). It comes with an admin panel, a landing page and an Android APK (a WebView wrapper). The whole thing runs on the **Cloudflare free plan**: one Worker plus one D1 database and a free KV store. A domain is optional.

New owner or new domain? Start with [SETUP.md](SETUP.md). To change the domain later, read [DOMAIN_SWITCH.md](DOMAIN_SWITCH.md).

## Documentation index

| Doc | What it is |
|---|---|
| [SETUP.md](SETUP.md) | Step by step setup for a new owner (one command), admin guide, project map |
| [DOMAIN_SWITCH.md](DOMAIN_SWITCH.md) | Move the site to another domain (one file: `domain.json`) |
| [docs/ARCHITECTURE_BACKEND.md](docs/ARCHITECTURE_BACKEND.md) | Worker, auth, every module and route, tables, crons, secrets, money safety, API Trade, media, tests, how to add an engine |
| [docs/ARCHITECTURE_FRONTEND.md](docs/ARCHITECTURE_FRONTEND.md) | File map, router, state and sync, Demo vs Real, admin loading, i18n, CSS, build, service worker, how to add a page |
| [i18n/README.md](i18n/README.md) | How to translate new text into the 20 languages |
| [vps-executor/README.md](vps-executor/README.md) | The VPS service for API Trade exchange calls |
| [tests/README.md](tests/README.md) | The smoke test suite |

## Features

### Trading
- **Up / Down** (binary) with 30 s to 5 min expiries and per-pair payouts
- **Futures** (USDT-margined, up to 125x), **Spot**, **Options** (calls and puts, Black-Scholes pricing, zero fee), **CFD** (forex, gold, indices, crypto, pips TP/SL)
- Charts with indicators, drawing tools, support / resistance and liquidation overlays, landscape mode
- PnL analysis, trade history export (CSV / PDF), shareable PnL cards, price alerts (also when the app is closed)
- Real mode: every trade is decided and settled by the server (`backend/eng_trade.js`)

### Copy trading and AI copy
- Copy leaders and AI traders from the Futures wallet, with a profit share; a mock 10K wallet to try AI copy in Demo and Real
- Server copy engine (`backend/eng_copy.js`)

### API Trade
- Copy signal channels onto the user's **own** exchange account (Binance, BingX, Bybit, OKX, Bitget, Gate, KuCoin, Kraken, HTX, Phemex)
- Channels with profile and stats, a Copy sheet per channel (amount + advanced settings), positions and history with PnL in $ and %
- Real mode only (Demo locked). Details below.

### Money Game (Racer)
- A 3D race game (`racer/`) in an iframe; the server decides the result with a per-user win % set by the admin

### Prediction
- Polymarket-style markets with order book, leaderboard, copy and trader profiles; trades against the Prediction wallet

### Earn
- Flexible and Locked Earn, interest per full 24 hours; cancelling a Locked product early asks the Fund Password

### Rewards and Referral
- Rewards hub (trading bonus, XP, daily check-in, starter tasks), referral commission from real trading fees (Futures / Spot / CFD), paid daily to Funding

### Wallet and HD wallet deposits / withdrawals
- Real ledger on the server (USDT), wallets Spot, Funding, Futures, Earn, Money Game, Prediction, instant transfers
- Own deposit address per user from the admin seed or xpub: EVM chains (Ethereum, BNB Chain, Polygon, Arbitrum, Optimism, Base, AVAX), TRON, and Solana (deposit only); any ERC20 / BEP20 / TRC20 token can be added
- Deposits scanned by a cron every minute, swept to your destination address
- Withdrawals are held first, then paid by the admin or auto-paid from a hot wallet (off by default); the Fund Password is needed

### Security
- 6-digit Fund Password (withdraw, Locked Earn early cancel, delete account, admin money actions), recovery code for a forgotten password, signed-in devices with sign out, login history with place, 24 hour withdraw pause after a security change
- Per-user withdraw stop, message and limits; delete account (30 day wait, admin can recover)
- Strict CSP, HSTS, no framing, rate limits, duplicate-request guard, admin audit log, app error log

### Support
- Tickets with images, Telegram link and regional agents set by the admin (`backend/eng_support.js`), optional KYC

### Notifications
- In-app notifications with deep links, Web Push, and Android background polling; the admin can broadcast or schedule messages to user groups

### Languages
- 20 languages translated at runtime (`i18n/`), including full right-to-left for Arabic and Urdu. Admin panel and landing stay English.

### Admin panel (`admin.<domain>`)
- Overview, users, user page (wallets, positions, "view as user"), requests (KYC, deposits, withdrawals), trading control, finance, Real money / HD wallet, promo and referral, banners, support, notifications and broadcast, reports with PDF, team members with permissions, logs and audit, deleted accounts, branding and legal details, AI assistant, API Trade, Media, search over the whole panel
- Admin code is sent only to signed-in admins, never in the public bundle

### Media
- Admin -> Media: a Withdraw screen video and API Trade images per language, stored in Workers KV (free) or optional R2

### Not built yet
- Server engines for bots and auto trading, BTC / LTC / DOGE deposits, withdraw address whitelist, VIP plans, IP pool for API Trade (one VPS IP), automatic database backups (use `wrangler d1 export`)

## Tech stack and project map

Plain HTML, CSS and JavaScript on the front (no framework), Cloudflare Worker (JavaScript) and D1 (SQLite) on the back, Node scripts for build and setup, Playwright and Miniflare for tests.

| Folder / file | What it holds |
|---|---|
| `index.html`, `boot.js`, `sw.js`, `js/`, `css/` | The app (single page app) and its service worker |
| `landing/` | Landing page for the root domain |
| `backend/` | `worker.js` (entry), `api.js` (router, auth, sync), `modules.js` (list of engines `eng_*.js`), `wallet.js` (ledger), `hdw.js` + `hdw_crypto.js` (HD wallet), `prices.js`, `pushn.js`, `schema*.sql`, `defaults.json` |
| `racer/` | Money Game 3D page (own music and assets) |
| `android/`, `apk/`, `.github/workflows/` | APK source (WebView wrapper), the built APK, the GitHub Action that builds it |
| `i18n/` | 20 language files and the translation guide |
| `vps-executor/` | Small Node + ccxt service for API Trade (runs on your VPS) |
| `assets/` | Images, icons, fonts, flags, sounds, vendor libraries |
| `scripts/` | `build.js`, `cf.js` (setup, deploy, admin, export), `make-zip.sh`, `apk-key.sh`, `i18n.js` |
| `tests/` | Smoke tests and engine tests |
| `docs/` | Architecture docs |
| `dist/` | Build output (made by `npm run build`) |
| `domain.json`, `wrangler.toml` | Domain settings and Worker config |

How a request flows: the browser calls `app.<domain>` (the app) or `api.<domain>` (the API); the Worker adds security headers, serves static files from `dist/` and sends `/api/*` to `backend/api.js`, which runs the module routes on D1. See [docs/ARCHITECTURE_BACKEND.md](docs/ARCHITECTURE_BACKEND.md).

## Quick start (new owner)

Full steps are in [SETUP.md](SETUP.md). In short:

```bash
npm install
npx wrangler login                    # or set CLOUDFLARE_API_TOKEN
node scripts/cf.js setup novatrade    # creates D1 + media store, applies the schema, loads default settings, builds, deploys, makes SEED_KEY and VAPID_PRIVATE
```

Then sign up on the site and run `node scripts/cf.js admin YOUR-EMAIL` to become admin.

## Deploy (this repo)

1. Bump `?v=` on every tag in `index.html`, the cache names in `sw.js`, and `VER` in `js/i18n.js` if dictionaries changed.
2. `npm run build`, `npm test`, `npm run test:dist` (all must pass), plus the engine test for the part you changed.
3. Commit to the dev branch and push, then push the same tree to `main`.
4. Pushes to `main` auto-deploy through GitHub Actions (`.github/workflows/deploy.yml`: `npm ci`, `npm run build`, `npx wrangler deploy --keep-vars`, using the repo secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`). Watch it under the repo's Actions tab. Manual fallback: the Cloudflare Workers build (build `npm run build`, deploy `npx wrangler deploy`, branch `main`) or `node scripts/cf.js deploy`.
5. Open the live site and check the new version.

Without GitHub: `node scripts/cf.js deploy`.

## Build and test

```bash
npm run build                 # builds dist/ and the admin bundle (backend/admin.gen.js)
npm test                      # Playwright smoke tests on the source
npm run test:dist             # smoke tests on dist/
node tests/apitrade.test.mjs  # API Trade engine tests
node tests/security.test.mjs  # every admin route refuses a normal user
node tests/media.test.mjs     # media storage tests
```

More engine tests: `npm run test:hdw`, `test:money`, `test:race`, `test:notify`, `test:push`, `test:copy`, `test:staff`, `test:report`, `test:bcast`, `test:wallet`. The table of what each test covers is in [docs/ARCHITECTURE_BACKEND.md](docs/ARCHITECTURE_BACKEND.md) section 10.

## Versioning

The version is the `?v=` on the script and link tags of `index.html` (for example `9.2.1`), the cache names in `sw.js`, and `VER` in `js/i18n.js`. `js/update.js` compares the running `?v=` with the live site and shows "Update available". Use `major.minor.patch`: a new feature raises the minor number, a fix raises the patch.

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
- **Commission:** every 24 hour cycle, the commission % (default 10%) of the cycle's net closed profit goes to pending. A losing cycle gives 0. When pending reaches the minimum (default $5), it is deducted from the user's in-app Funding wallet (never from the exchange). If the wallet is low, the user is notified and gets a 12 hour grace; after that new copies pause until paid (it retries automatically). Every deduction is in the user's history.
- **Other signal feed:** `POST /api/apitrade/ingest`, signed with `PROXY_SECRET`, for a custom listener.

Setup steps are in [SETUP.md](SETUP.md) ("API Trade (copy trading) setup") and [vps-executor/README.md](vps-executor/README.md).

## Release zip and APK

Clean zip for the next owner (no owner rules, no database id, no signing key):

```bash
node scripts/cf.js export     # admin settings -> backend/defaults.json (the AI key is never exported)
bash scripts/make-zip.sh      # makes novatrade-source.zip
```

Android APK: the GitHub Action "Android APK" builds `apk/novatrade.apk` and `apk/version.txt` when files under `android/` change on `main` (or when started by hand). It needs the repository secret `KEYSTORE_PASS` (made by `bash scripts/apk-key.sh`). Deploy again afterwards so the site serves the new APK. The app opens the URL in `android/app.properties` (`siteUrl`). Details: SETUP.md step 8.

## Security notes

- No API keys or secrets in the code or the repo. Keys are Worker secrets; AI keys stay on the owner's device or on the server.
- Exchange API keys are encrypted with `API_VAULT_KEY`; the HD wallet seed is encrypted with `SEED_KEY`.
- Strict Content Security Policy (no inline scripts), HSTS, no framing, nosniff, referrer and permissions policy. They are generated into `dist/_headers` by `scripts/build.js`.
- The admin panel code is not in the public bundle; it is sent only to signed-in admins.
- Users never need a withdraw permission on their exchange key.
