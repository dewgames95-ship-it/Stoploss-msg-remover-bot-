# NovaTrade setup guide (new owner)

This zip is the full app: website, server (Cloudflare Worker + D1 database), Money Game and the Android app.
Everything runs on Cloudflare's **free plan**. A domain is optional (~$10/year).

> Using Claude Code? Open this folder and say: **"Set up this app on my Cloudflare account"**. It follows this file.

## What you need

- A Cloudflare account (free): https://dash.cloudflare.com/sign-up
- Node.js 18 or newer on your computer (or Claude Code, which has it)
- Optional: a domain, and a GitHub account (only for automatic deploys and building the APK)

## 1. Install

```
npm install
```

## 2. Log in to Cloudflare

Pick one:

- `npx wrangler login`. This opens the browser.
- Or create an API token (Cloudflare → My Profile → API Tokens → Create Token → "Edit Cloudflare Workers" template, plus **Account → D1 → Edit**). Then set it:
  - `export CLOUDFLARE_API_TOKEN=...`
  - `export CLOUDFLARE_ACCOUNT_ID=...` (the Account ID is on the Workers & Pages page).

## 3. Set up and deploy (one command)

```
node scripts/cf.js setup novatrade
```

This one command:

- creates the database (`novatrade-db`) and writes its id into `wrangler.toml`
- creates the tables (`backend/schema.sql`)
- creates the media storage (Workers KV `novatrade-media`, free, 1 GB, no card) and writes its id into `wrangler.toml`
- loads the default admin settings (`backend/defaults.json`)
- builds the site and deploys it
- creates the Worker secrets `SEED_KEY` and `VAPID_PRIVATE` (random, never shown; `node scripts/cf.js seedkey` and `node scripts/cf.js vapid` do each one alone)

The site URL is printed at the end, for example `https://novatrade.<your-name>.workers.dev`.

## 4. Become admin

1. Open the site and **Sign up** with your email.
2. Run `node scripts/cf.js admin you@example.com`.
3. Log out and log in again. The admin panel opens.

## 5. AI assistant (optional)

Admin panel → **AI Assistant** → paste your Gemini API key (free at https://aistudio.google.com).
- The key is saved on the server only. Users chat through the server and never see the key.

## 5b. Real money deposits and withdrawals

The setup command (step 3) also creates the Worker secret **SEED_KEY** (a random key, never shown). It encrypts the seed phrase stored on the server.
- Keep it. If SEED_KEY is ever deleted or changed, the server can no longer read the seed: enter the seed phrase again in **HD Wallet**.
- To set it by hand: `npx wrangler secret put SEED_KEY` and paste 64 random hex characters.
- Optional: a free TronGrid API key makes TRON deposits more reliable: `npx wrangler secret put TRONGRID_KEY`.
- Optional, stronger password storage: `npx wrangler secret put PASS_PEPPER` and paste 64 random hex characters. Passwords and Fund Passwords are then mixed with this secret before hashing, so a copy of the database alone can't be used to guess them. Set it once, before users sign up, and never change or delete it (every password made after it would stop working). Older passwords are upgraded at the next sign in.
- The admin signs in with email + password + the admin's 6-digit Fund Password (once one is set in Security). Seed, private keys, sweeps, withdrawals, credits and password resets also ask it.

1. Admin panel → **HD Wallet** → connect your wallet:
   - **Seed phrase** (12 or 24 words): stored encrypted on the server. The server can then pay withdrawals automatically and move deposits to your own address. Use a new wallet only for this site.
   - or **xpub (watch-only)**: EVM xpub at m/44'/60'/0' (+ TRON xpub at m/44'/195'/0' for TRON). No private key on the server; you pay withdrawals yourself.
   - Users who already have an address keep it: the server refuses a seed / xpub that gives different addresses.
2. Admin panel → **Real money (server)**:
   - **Destination addresses** (EVM + TRON): where deposits are moved (swept) after they are credited. Empty = coins stay on the deposit addresses.
   - **Hot wallets**: send some native coin (ETH, BNB, POL, AVAX, TRX) to the hot wallet on each network you use. It pays withdrawals and the gas for sweeps. Also keep the stablecoins you want to pay out automatically.
   - **Networks** and **Coins and fees**: switch deposits / withdrawals on or off, set fees, minimums and the sweep minimum. You can add any ERC20 / BEP20 / TRC20 token (contract + decimals).
   - **Auto-pay**: on/off, min and max per withdrawal (default max 100 USDT). Advanced: cooldown per address (default 60 min), daily limit, TRON fee limit, your own RPC URLs.
3. Each user gets one EVM address (Ethereum, BNB Chain, Polygon, Arbitrum, Optimism, Base, AVAX C-Chain) and one TRON address under Real → Deposit.
   - The server checks the chains every minute and credits deposits in USDT (stablecoins 1:1, other coins at the Binance price).
4. Withdrawals are held from the user at once. Auto-pay sends small ones; the rest wait in **Withdrawals**: **Pay now** (hot wallet), **Mark paid** (you paid yourself) or **Cancel** with a reason (refund; the user sees the reason).
5. BTC, LTC and DOGE are not supported for Real deposits. SOL is deposit only (no SOL withdrawals).
6. In the Real account, a product that has no server engine shows "Coming soon" (all current products have one; bots and auto trading are not built). The Demo account has everything.

## 5c. Background notifications (app closed too)

Users and admins get a system notification for deposits, withdrawals and other account events. Tapping it opens the exact page.

1. `node scripts/cf.js setup` creates the Worker secret `VAPID_PRIVATE` for you (a Web Push key pair). To do it by hand: `node scripts/cf.js vapid`. The public key is derived from it by the Worker; nothing goes into the code.
   - Optional: `npx wrangler secret put VAPID_SUBJECT` with `mailto:you@example.com` (some push services want a contact address).
2. Browsers / PWA: Web Push. Admins are asked right away in the admin panel, users once after login.
3. Android APK: the app checks the server every ~15 minutes and each time it opens (Android does not allow Web Push inside a WebView). Needs the APK built from this version.
4. Admin panel → **Notifications** → **Phone alerts**: see every admin device, remove one, or send a test. An admin device keeps getting admin alerts after logout; a normal user's device is removed on logout.
5. Local dev: put `VAPID_PRIVATE=<JWK json>` in `.dev.vars` (this file is ignored by git).

## API Trade (copy trading) setup

Users copy Telegram signal trades onto their **own** exchange futures account (API key). Supported: **Binance, BingX** (Recommended),
**Bybit, OKX, Bitget** (Supported), **Gate, KuCoin, Kraken, HTX, Phemex** (Others). OKX, Bitget and KuCoin keys also have a Passphrase.
Every exchange call goes through a small VPS (one fixed IP that users whitelist). Skip this section if you do not use API Trade.

1. **VPS executor** (folder `vps-executor/`, see its README).
   - Ubuntu VPS, Node 20. Copy `vps-executor/` there, `npm install`, copy `.env.example` to `.env` and fill it:
     `EXEC_SECRET` (`openssl rand -hex 32`), `PORT=8787`, `BIND=127.0.0.1`.
   - Run with pm2 or systemd: `pm2 start executor.js --name executor` (restart always).
   - HTTPS with Caddy (`exec.YOUR-DOMAIN { reverse_proxy 127.0.0.1:8787 }`), DNS `exec.YOUR-DOMAIN` -> VPS IP (DNS only, grey cloud).
   - Check `https://exec.YOUR-DOMAIN/health`. Write down the VPS public IP (users whitelist it).
   - Optional **Telegram relay** (`tg-relay.js`): runs the bot from the VPS instead of the Worker webhook. Fill `BOT_TOKEN`, `TG_SECRET`,
     `WORKER_URL` in `.env`, `pm2 start tg-relay.js --name tg-relay`. Use the relay **or** the webhook, not both (the relay removes the webhook).
2. **Worker secrets** (random values: `openssl rand -hex 32`):
   ```
   npx wrangler secret put API_VAULT_KEY    # encrypts stored exchange keys. Never change it later.
   npx wrangler secret put PROXY_URL        # https://exec.YOUR-DOMAIN (must start with https://)
   npx wrangler secret put PROXY_SECRET     # the SAME value as EXEC_SECRET on the VPS
   npx wrangler secret put INGEST_SECRET    # optional: HMAC secret for a custom signal listener (apitrade/ingest); not set = PROXY_SECRET is used
   npx wrangler secret put AT_BOT_TOKEN     # Telegram bot token from @BotFather
   npx wrangler secret put AT_TG_SECRET     # random; Telegram sends it back with every update
   ```
3. **Telegram bot** (one bot does both jobs: reads signal channels + is your admin bot).
   - Create it with @BotFather. Add it as an **admin** of each signal channel. The bot tells you in your admin chat
     "The bot is now an admin of X" with a button **Add as signal channel** (name + picture are fetched).
   - Admin -> API Trade -> **Telegram bot** -> **Connect webhook**. Then either type your Telegram user ID in **Admin Telegram IDs** and send `/start` to the bot (no code), or use **Link my Telegram** (one-time code, send `/start CODE`).
   - Linked chats get alerts: new sign-up (IP, country flag, city, device, "same IP as N other accounts"), login, login locked,
     API connected, app errors, daily report. Each alert can be switched off; add "watch-list countries" to get a red flag.
   - Bot commands: `/menu /stats /signups /logins /errors /trades /accounts /channels /due /on /off /panel`.
4. **Admin -> API Trade.** Set the VPS IP, commission % (default 10 % of 24 h net profit) and the minimum due ($5). Turn API Trade **ON**.
   - OFF = users stop copying; your own accounts (My Accounts) keep copying.
5. **My Accounts** (your own exchange accounts, never charged): connect, ON/OFF per account, Details (equity, assets, positions,
   exchange trades, copies), Recheck, Transfer (spot / futures / funding), Withdraw (only to your allowlist; Binance + HTX
   whitelists can be imported), Remove. Withdraw and Transfer ask your Fund Password.
6. **Users** connect in the app: API Trade -> Exchange. Rules: Read + Futures ON, **Withdraw OFF** (a key with Withdraw ON is refused),
   the VPS IP in the key's IP whitelist, futures account in **One-way** mode. Profit share is taken from their app Funding wallet
   every 24 h (12 h grace when the wallet is low, then new copies pause until it is paid).

## 5d. Media storage (Withdraw video, API Trade images)

Admin -> **Media** uploads the Withdraw screen video (1-10 min) and the API Trade images, one per language.
Files are stored in Workers KV (free plan, no card, about 1 GB total), created by `node scripts/cf.js setup`.
Upload videos at 720p (a 10-minute 720p MP4 is about 60-120 MB) so many languages fit.
Optional, for more space: turn on R2 in the Cloudflare dashboard (needs a billing address; 10 GB free), create a bucket and add to `wrangler.toml`:

```
[[r2_buckets]]
binding = "MEDIA"
bucket_name = "<your-bucket>"
```

When `MEDIA` is set, new uploads go to R2 instead of KV.

## 6. Your own domain (optional)

1. Add the domain to Cloudflare (Websites → Add a site) and follow the nameserver steps.
2. Workers & Pages → your worker → **Settings → Domains & Routes → Add → Custom domain** → for example `app.yourdomain.com`.
3. Login and sync work automatically on any domain. No code change is needed.

## 7. Automatic deploys from GitHub (optional)

Put the code in a private GitHub repo. Then go to Workers & Pages → your worker → Settings → Build → **Connect** the repo, with these settings:

| Setting | Value |
|---|---|
| Build command | `npm run build` |
| Deploy command | `npx wrangler deploy` |
| Branch | `main` |
| Preview builds | off |

After that, every push to `main` goes live. Without GitHub, run `node scripts/cf.js deploy` after each change.

## 8. Android app (APK)

1. Put your site URL in `android/app.properties` (`siteUrl=https://.../`, ending with `/`).
2. Make your own signing key: `bash scripts/apk-key.sh`. It creates `android/release.jks.enc` and prints a password.
3. In GitHub: Settings → Secrets and variables → Actions → New secret.
   - Name: `KEYSTORE_PASS`
   - Value: the printed password.
4. Push to `main`. The "Android APK" action (it runs when files under `android/` change, or when started by hand from the Actions tab) builds the APK into `apk/novatrade.apk` and `apk/version.txt`.
   - Deploy again so the site serves it. Settings → "Android app" downloads it.
   - Installed apps update themselves from `<site>/apk/`.
5. Keep the password and `~/novatrade-keys/release.jks` safe. Without them you can never update the installed apps.

## 9. Save your admin settings as the new defaults

```
node scripts/cf.js export      # writes backend/defaults.json
bash scripts/make-zip.sh       # clean zip for the next owner
```

---

## Admin panel guide

| Section | What you can do |
|---|---|
| Overview | Users, balances, deposits, withdrawals and open positions at a glance |
| Users | Search and filter users, see balance and last active, freeze or block, send a notification |
| User page | KYC status, notes, login history, **Reset password** (gives a temporary password), **View this user's data** (open their wallets/positions and adjust them; tap Exit at the top when done) |
| Requests | Approve or reject KYC, deposits and withdrawals |
| Trading | Open positions and orders per product, close or modify them |
| Finance | Auto-credit deposits, auto-pay withdrawals |
| Promo | Rewards tasks, referral % and rules, per-user overrides |
| Banners | Home and section banners |
| Real money (server) | Hot wallets, destinations, coins / networks / fees, auto-pay, withdrawals (Pay now / Mark paid / Cancel), deposits, sweeps |
| AI Assistant | Gemini key (server only), model, instructions, rules, daily limit |
| Settings | Maintenance banner, payouts, game and prediction settings |
| Team | Give team members admin access with chosen permissions (owner only) |
| Reports, Broadcast | Revenue and user reports with PDF; send or schedule notifications |
| Support, Logs | Tickets and agents; audit log, app errors, deleted accounts (recover) |
| API Trade | Channels, Telegram bot, My Accounts, profit share |
| Media | Withdraw video and API Trade images per language |

Every admin setting is saved on the server and applies to all users right away.

## How it works (for developers)

- `index.html` with `js/` and `css/` is the app. It is a plain SPA, and `npm run build` bundles it into `dist/`.
- `backend/worker.js` serves `dist/` plus `/api/*`. The API is in `backend/api.js` and the tables are in `backend/schema.sql`.
- `js/cloud.js` handles login, sessions and syncing each user's data to D1. Admin settings and records are shared.
  - On `localhost` and GitHub Pages the app runs device-only.
- A cron runs every minute: it scans the chains for deposits to users' addresses (`backend/hdw.js`), settles trades and games, copies and API Trade, and sends scheduled messages; once an hour it also removes expired sessions. The full list is in [docs/ARCHITECTURE_BACKEND.md](docs/ARCHITECTURE_BACKEND.md).
- Real balances live only on the server (`backend/wallet.js`, tables `wallets` and `ledger` in micro-USDT).
- Limits on the free plan: 100,000 requests per day, 5 GB database, 10 ms CPU per request.

---

## Project map (for developers and AI assistants)

> An AI that opens this repo: read this section, [docs/ARCHITECTURE_BACKEND.md](docs/ARCHITECTURE_BACKEND.md), [docs/ARCHITECTURE_FRONTEND.md](docs/ARCHITECTURE_FRONTEND.md), `clauderules.md` (owner's standing rules, not in the new owner zip) and `DOMAIN_SWITCH.md` first.
> Never commit secrets. Ask the owner for anything marked **owner**.

| Path | What it is |
|---|---|
| `index.html`, `js/*.js`, `css/*.css` | The app (plain-JS SPA). `npm run build` bundles it into `dist/app.min.js` / `app.min.css` |
| `js/admin2.js` … `js/admin10.js` (admin10 = whole-panel search index) | Admin panel. NOT in the public bundle: the build writes `backend/admin.gen.js` and `POST /api/admin/code` serves it to admins only |
| `js/apitrade-live.js` | API Trade for users (connect wizard, Channels, My API trades, Exchange) |
| `js/i18n.js`, `i18n/*.json` | 20 languages (user side). New text is English; translate with `i18n/README.md` |
| `landing/` | Landing page (root domain) |
| `backend/worker.js` | Cloudflare Worker entry: hosts, security headers, `/api/*`, `/media/*`, cron |
| `backend/api.js` | Auth (email + password, cookie session), sync, rate limits, route table; `backend/modules.js` lists the feature modules |
| `backend/wallet.js` | Real money ledger (micro-USDT) |
| `backend/hdw.js`, `hdw_crypto.js` | HD wallet: deposit addresses, sweeps, auto-pay |
| `backend/eng_trade.js`, `eng_more.js`, `eng_copy.js` | Trading engines, games, earn, rewards, copy trading |
| `backend/eng_apitrade.js`, `at_parser.js` | API Trade: exchanges, copy engine, commission, owner tools, key health |
| `backend/eng_atbot.js` | Telegram admin bot + sign-up / login / error / trade alerts |
| `backend/eng_acct.js` | Fund Password, backup code, sessions, login history, audit + error log |
| `backend/eng_staff.js` | Team members (roles, masking) |
| `backend/eng_media.js` | Admin media storage (KV or R2) |
| `docs/` | Architecture docs for the backend and the frontend |
| `backend/schema*.sql` | D1 tables (applied by `node scripts/cf.js setup`) |
| `backend/defaults.json` | Admin settings shipped as defaults (`node scripts/cf.js export`) |
| `vps-executor/` | VPS service for exchange calls (+ optional Telegram relay). Not published with the site |
| `android/` | APK shell (WebView). Built by the GitHub Action "Android APK" |
| `scripts/` | `build.js`, `cf.js` (setup / deploy / export / admin), `make-zip.sh`, `i18n.js` |
| `tests/` | `npm test` (UI, Playwright), `npm run test:dist`, `node tests/<name>.test.mjs` (server engines on local D1) |

### Cloudflare settings used

| Item | Value |
|---|---|
| Worker | `novatrade` (`wrangler.toml`), static assets from `dist/`, `run_worker_first = true` |
| D1 | `novatrade-db`, binding `DB` |
| Cron | every minute (deposits, trades, games, copy sync, commission, health checks, broadcasts; reports and cleanups at fixed minutes) |
| KV | `MEDIA_KV` (admin media), created by setup |
| Domains | from `domain.json` (root = landing, `app.` = app, `api.` = API, `admin.` = admin) |
| Build (Workers Builds) | build `npm run build`, deploy `npx wrangler deploy`, branch `main`, no preview builds |
| Plan | Free (about 50 outgoing requests per run; heavy work is batched through the VPS) |

### Worker secrets

| Secret | Needed for | How |
|---|---|---|
| `SEED_KEY` | HD wallet seed encryption | auto by `cf.js setup` |
| `VAPID_PRIVATE` | Web Push | auto by `cf.js setup` |
| `PASS_PEPPER` | optional stronger password hashing | random hex, set once before users sign up |
| `GEMINI_KEY` | AI assistant (optional) | **owner**, or Admin -> AI settings |
| `TRONGRID_KEY` | optional TRON deposits | **owner** |
| `API_VAULT_KEY` | API Trade key encryption | random hex, never change |
| `PROXY_URL`, `PROXY_SECRET` | VPS executor address + shared secret | **owner** (VPS domain); secret = VPS `EXEC_SECRET` |
| `INGEST_SECRET` | optional signal-listener secret (`apitrade/ingest`) | random hex; not set = `PROXY_SECRET` |
| `AT_BOT_TOKEN`, `AT_TG_SECRET` | Telegram bot | **owner** (BotFather token); random secret |

### Deploy an update

1. Bump `?v=` in `index.html`, the cache names in `sw.js`, `VER` in `js/i18n.js`.
2. `npm run build && npm test && npm run test:dist` and `node tests/apitrade.test.mjs` (all must pass).
3. Push to `main` (Workers Builds deploys it; or `node scripts/cf.js deploy`).
4. Open the app and check the version.

### Follow-ups an AI should check with the owner

- VPS: is `vps-executor` running, and is `PROXY_URL` set? (Admin -> API Trade shows "Executor" status.)
- The VPS IP is entered in Admin -> API Trade (users whitelist it).
- Telegram: webhook connected, owner chat linked, bot is admin in every signal channel.
- HD wallet: seed entered, hot wallets funded, destinations set, auto-pay decided.
- Legal details (Admin -> Branding -> Legal) filled.
- APK: `KEYSTORE_PASS` secret set in GitHub; after the APK action, deploy again.
- Built in v8.9.2 (signal-bot parity): symbol blacklist (Admin -> API Trade -> Blocked coins, and each user's Copy settings), weekly report to the admin bot (Mondays 03:15 UTC, `/weekly`), close-to-liquidation warning (mark within 3% of liq, once per 6 h), one reminder to new users who have not connected an exchange (10:21 UTC).
- Not built yet: VIP plans, IP pool (one VPS IP), automatic DB backups (use `wrangler d1 export`), BTC / LTC / DOGE deposits, withdraw address whitelist, bots and auto trading engines.
- Per-channel copy settings exist since v9 (each channel has its own amount and advanced settings; a default set applies to the rest).
