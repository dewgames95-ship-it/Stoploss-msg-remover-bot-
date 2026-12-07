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
- loads the default admin settings (`backend/defaults.json`)
- builds the site and deploys it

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
   - The server checks the chains every few minutes and credits deposits in USDT (stablecoins 1:1, other coins at the Binance price).
4. Withdrawals are held from the user at once. Auto-pay sends small ones; the rest wait in **Withdrawals**: **Pay now** (hot wallet), **Mark paid** (you paid yourself) or **Cancel** with a reason (refund; the user sees the reason).
5. BTC, LTC, DOGE and SOL are not supported for Real deposits yet.
6. In the Real account, products that do not run on the server yet show "Coming soon". The Demo account has everything.

## 5c. Background notifications (app closed too)

Users and admins get a system notification for deposits, withdrawals and other account events. Tapping it opens the exact page.

1. `node scripts/cf.js setup` creates the Worker secret `VAPID_PRIVATE` for you (a Web Push key pair). To do it by hand: `node scripts/cf.js vapid`. The public key is derived from it by the Worker; nothing goes into the code.
   - Optional: `npx wrangler secret put VAPID_SUBJECT` with `mailto:you@example.com` (some push services want a contact address).
2. Browsers / PWA: Web Push. Admins are asked right away in the admin panel, users once after login.
3. Android APK: the app checks the server every ~15 minutes and each time it opens (Android does not allow Web Push inside a WebView). Needs the APK built from this version.
4. Admin panel → **Notifications** → **Phone alerts**: see every admin device, remove one, or send a test. An admin device keeps getting admin alerts after logout; a normal user's device is removed on logout.
5. Local dev: put `VAPID_PRIVATE=<JWK json>` in `.dev.vars` (this file is ignored by git).

## API Trade (copy trading) setup

Lets users copy Telegram signal trades onto their own Binance or BingX futures account. Needs a small VPS with a fixed IP. Skip this if you do not use API Trade.

1. **VPS executor.**
   - Use an Ubuntu VPS. Install Node 20 (for example from NodeSource).
   - Copy the `vps-executor/` folder to the VPS and run `npm install` inside it.
   - Make a secret: `openssl rand -hex 32`. Set it as `EXEC_SECRET`.
   - Run it as a systemd service: `EXEC_SECRET=... PORT=8787 BIND=127.0.0.1 node executor.js` (`Restart=always`).
   - Put HTTPS in front with Caddy. Caddyfile:
     ```
     exec.YOUR-DOMAIN {
       reverse_proxy 127.0.0.1:8787
     }
     ```
   - Point the DNS record `exec.YOUR-DOMAIN` to the VPS. Check `https://exec.YOUR-DOMAIN/health`.
   - Write down the VPS public IP. Users will whitelist it on their exchange key.
2. **Worker secrets.** Make a random value for each with `openssl rand -hex 32`, then:
   ```
   npx wrangler secret put API_VAULT_KEY    # encrypts stored exchange keys. Never change it later.
   npx wrangler secret put PROXY_URL        # https://exec.YOUR-DOMAIN
   npx wrangler secret put PROXY_SECRET     # the SAME value as EXEC_SECRET
   npx wrangler secret put AT_BOT_TOKEN     # token from step 3
   npx wrangler secret put AT_TG_SECRET     # random value, Telegram sends it back with every post
   ```
3. **Telegram.**
   - Create a bot with @BotFather and copy its token (this is `AT_BOT_TOKEN`).
   - Add the bot as an **admin** to each signal channel.
   - Get each channel id (it looks like `-100...`): forward a post from the channel to @userinfobot, or use the `-100...` id from the channel link.
4. **Admin -> API Trade.**
   - Add each channel (id + name).
   - Set the VPS IP, the commission % and the minimum due.
   - Tap **Connect Telegram** (sets the webhook), then turn API Trade **ON**.
5. **Test first.** In **My Accounts**, connect one of your own accounts and watch a few real signals before opening it to users.
6. **Users.** They connect in the app: **API Trade -> Exchange** tab. The key must have Read + Futures only, Withdraw OFF, and the VPS IP whitelisted. Their futures account must be in **One-way** position mode.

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
4. Push to `main`. The "Android APK" action builds the APK into `apk/novatrade.apk` and `apk/version.txt`.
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

Every admin setting is saved on the server and applies to all users right away.

## How it works (for developers)

- `index.html` with `js/` and `css/` is the app. It is a plain SPA, and `npm run build` bundles it into `dist/`.
- `backend/worker.js` serves `dist/` plus `/api/*`. The API is in `backend/api.js` and the tables are in `backend/schema.sql`.
- `js/cloud.js` handles login, sessions and syncing each user's data to D1. Admin settings and records are shared.
  - On `localhost` and GitHub Pages the app runs device-only.
- A cron runs every minute and scans BSC/Ethereum for USDT deposits to users' addresses; once an hour it also removes expired sessions.
- Real balances live only on the server (`backend/wallet.js`, tables `wallets` and `ledger` in micro-USDT).
- Limits on the free plan: 100,000 requests per day, 5 GB database, 10 ms CPU per request.
