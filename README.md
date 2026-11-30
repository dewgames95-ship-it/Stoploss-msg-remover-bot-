# NovaTrade (demo crypto exchange)

**New owner / new domain? Read `SETUP.md` (one-command Cloudflare setup, admin guide, APK).**

A demo (paper-trading) exchange web app plus an Android app. No real money is involved.
It is a plain static website: HTML, CSS and JavaScript. There is no server or database, and all data is saved in the user's browser.

## 1. Host it anywhere (same as live)

1. Upload **all files** in this folder to any static host:
   - GitHub Pages
   - Cloudflare Pages
   - Netlify
   - Vercel
   - Firebase Hosting
   - any cPanel `public_html`
2. Open `index.html`. That's it. All paths are relative, so it works in any sub-folder too.
3. To test on your PC: `npx serve .` and then open `http://localhost:3000`.

Optional: upload only the `dist/` folder plus the files at the root. It is a faster minified build, made by `npm run build`.

## 2. What is where

| Folder / file | What it is |
|---|---|
| `index.html` | Main app page. It loads every CSS and JS file in order. |
| `js/` | All app logic. Each page is one file (for example `page-trade.js`, `predict.js`, `page-more.js`). |
| `css/` | All styles (one file per page or feature). |
| `racer/` | Money Game (the 3D racer game), with its own `index.html`, music and 3D assets. |
| `assets/` | Images, icons, avatars and sounds. |
| `dist/` | Minified build of the app. |
| `sw.js` + `manifest.webmanifest` | Offline cache and "Install app" (PWA). |
| `404.html` | Keeps page links working on GitHub Pages. |
| `android/` | Android APK source (a WebView app that opens the live website). |
| `scripts/` | `build.js` (makes `dist/`) and `deploy.sh` (publishes to GitHub Pages). |
| `tests/` | Automatic smoke tests (Playwright). |

## 3. Main features

- ✅ Spot, Futures (perp), Options, Up/Down (binary)
- ✅ Prediction markets (with Polymarket live data), leaderboard, copy trading, profile
- ✅ AI Copy Trading, API Trade, Earn (flexible and locked), Rewards, Referral
- ✅ Money Game (3D racer), PnL analysis, share cards
- ✅ AI support chat (Gemini), notifications, KYC, onboarding
- ✅ Admin panel (users, KYC, promos, banners, messages, AI settings)
- ✅ Light and dark theme, multiple languages

## 4. APIs used (all free and public, no key needed)

| API | Used for |
|---|---|
| Binance REST and WebSocket | Crypto prices, candles, order book |
| biquote.io | Stocks, forex, metals |
| CoinGecko | Coin info and logos |
| Polymarket (gamma, CLOB, data-api) | Prediction markets, odds, holders, leaderboard |
| Polygon RPC (publicnode) | Trader cash balance |
| Google Gemini | AI chat. The key is **not** in the code. Add it on your own device in Admin → AI settings. |

## 5. Change and publish

1. Edit files in `js/` or `css/`.
2. Bump `?v=` in `index.html` and the cache name in `sw.js`, so users get the new version.
3. Run `npm install`, then `npm run build`, then `npm test`.
4. Upload again, or run `npm run deploy` for GitHub Pages.

## 6. Android app

- The app opens the URL in `android/app.properties` (`siteUrl`). Change it for a new domain and build a new APK.
- Updates: the app checks `<site>/apk/version.txt` and downloads `<site>/apk/novatrade.apk` (built by the GitHub Action, see SETUP.md step 8).
- Build: `cd android && ./gradlew assembleRelease` (needs Android SDK 34), or push to `main` and the GitHub Action builds it.

## 7. Backend (Cloudflare, free)

- `backend/api.js` is the server (login, sessions, cloud sync, admin) and `backend/worker.js` serves the site plus `/api/...` on a Cloudflare Worker.
- `backend/schema.sql` is the database (Cloudflare D1, `novatrade-db`). Create the tables with `npm run cf:schema`.
- `js/cloud.js` connects the app to the server. It is on only when the site runs on `*.workers.dev` / `*.pages.dev` (or a domain in `CONFIG.CLOUD_HOSTS`); elsewhere the app stays device-only.
- Cloudflare Worker (connected to GitHub): build command `npm run build`, deploy command `npx wrangler deploy`. Every push to `main` deploys.
- Setup / deploy / admin / export defaults: `node scripts/cf.js setup|deploy|admin <email>|export` (see SETUP.md).
