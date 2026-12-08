# NovaTrade frontend architecture (v9.2.1)

The app is a plain JavaScript single page app: `index.html` loads many classic `<script>` files in a fixed order, no framework, no module system. Everything shares the global `window` (`U`, `Pages`, `Cloud`, `ACCT`, `API`, `CONFIG` ...). `npm run build` concatenates the files into one bundle.

Related docs: [README](../README.md) | [SETUP](../SETUP.md) | [Backend architecture](ARCHITECTURE_BACKEND.md) | [i18n/README.md](../i18n/README.md)

---

## 1. Load order (index.html)

The order of `<script>` tags in `index.html` is the real dependency order. In short:

1. `boot.js` (head): sets the theme before first paint (CSP forbids inline scripts).
2. Vendor: `assets/vendor/lightweight-charts.js`, `signalr.min.js`, `qrcode.js`.
3. `config.js` (`window.CONFIG`), `i18n.js`, `cloud.js`, `admin0.js` (branding), icons / names / logos, `core.js` (`window.U`), `acct.js` (`ACCT`, `API`).
4. Data and engines: `market.js`, `engine.js`, `chart.js`, `ui.js`, `wallets.js`.
5. Pages (each registers `Pages.<name>`): page-home, page-trade, page-more, page-extra, page-x2, page-options, page-spot, page-pnl, predict, racer, cfd, apitrade, aichat, auth ...
6. `admload.js`, `admin2.js` ... `admin11.js` (admin; excluded from the public bundle, see section 6).
7. Server bridges: `realwallet.js`, `srv-trade.js`, `srv-more.js`, `srv-hdw.js`, `srv-notify.js`, `srv-acct.js`.
8. `legal.js`, `support.js`, `wdnotice.js`, `landing.js`, `update.js`, `liq.js`, and last `app.js` (router, starts the app).

A later file may wrap or replace a page of an earlier file (for example `srv-hdw.js` wraps `Pages.deposit`, `Pages.withdraw`; `auth.js` wraps `Pages.settings`/`profile`). So the load order matters: add new files at the right place, never at random.

---

## 2. File map of `js/`

### Core

| File | What it does |
|---|---|
| `config.js` | `window.CONFIG`: app name, support contact, start balance, payout, cloud host list |
| `core.js` | `window.U`: helpers (`$`, `esc`, `fmt`, `money`, `ic` icons, `t`), `store` (state in localStorage, key `novatrade_v1` Demo / `novatrade_real_v1` Real), `bus` (event emitter), UI primitives (`toast`, `sheet`, `modal`, `confirmBox`) |
| `acct.js` | `ACCT`: Demo / Real mode, `ACCT.key(name)` (per-mode storage key), `API` adapter (`API.call`, `API.register`) |
| `app.js` | Router (hash `#/page/sub?query`), bottom nav and desktop top bar, theme, navigation guard (`NAV_GUARD`), opaque ids in URLs (SHA-256 token `~xxxx` instead of user / trader ids) |
| `ui.js` | Shared pieces: coin logos, pair icons, image fallbacks (`data-oe`, `data-ol`), page head, footer |
| `cloud.js` | Login, sessions, sync with the Worker (section 4) |
| `update.js` | "Update available" notice by comparing its own `?v=` with the live `index.html` |
| `native.js` | Bridge to the Android shell (`window.NativeApp`, `IS_APP`) |
| `i18n.js` | Runtime translation (section 7) |

### Market data and charts

| File | What it does |
|---|---|
| `market.js` | `window.M`: Binance prices (REST + websocket), forex / metals feed, pair list |
| `indicators.js` | Pure indicator functions (EMA, RSI, MACD ...) |
| `chart.js`, `chart3.js` | Chart engine on lightweight-charts: crosshair, drawing tools, indicators, S/R and liquidation overlays, `CH.mount()` |
| `liq.js` | Real exchange liquidation data |
| `spark.js`, `share.js` | ROI / PnL area chart, shareable PnL card (canvas) |

### Pages

| File | Pages (hash routes) |
|---|---|
| `page-home.js` | `#/home`, `#/markets` |
| `page-trade.js` | `#/trade` (Up / Down), `#/futures`, price chart page |
| `page-spot.js`, `page-options.js`, `cfd.js` | `#/spot`, `#/options`, `#/cfd` |
| `page-x2.js` | `#/assets`, `#/deposit`, `#/copy` (Copy / AI copy), generated art (`window.ART`) |
| `assets3.js` | Assets banner, coin sheet, withdraw flow (`#/withdraw`), `#/pnl` extras |
| `page-pnl.js` | `#/pnl` PnL analysis |
| `page-more.js` | `#/earn`, `#/security`, `#/referral`, `#/profile`, `#/settings` and other secondary pages |
| `page-extra.js`, `rewards.js` | `#/rewards` hub, `#/referral`, `#/alerts` price alerts (`rewards.js` replaces the older versions) |
| `predict.js`, `predict-pro.js`, `psocial.js` | `#/predict` markets, leaderboard, copy, trader profile, comments |
| `racer.js` | `#/racer` Money Game: iframe of `/racer/` (created on mount, removed on unmount) |
| `apitrade.js`, `apitrade-live.js` | `#/apitrade` (channels, positions, history, connect, `ch/<id>`); `apitrade.js` is a placeholder, the live screens are in `apitrade-live.js` |
| `aichat.js`, `ai.js`, `aikey.js` | `#/ai` assistant (server `ai/chat`); `ai.js` is the old device-key helper; `#aikey=` link saves a key on this device |
| `auth.js` | `#/login`, `#/register`, local accounts, `Auth` (`isAdmin()` ...) |
| `support.js` | `#/support` tickets |
| `legal.js` | `#/terms`, `#/privacy`, `#/risk` |
| `landing.js` | `#/welcome` (in-app landing preview; the real landing is `landing/`) |
| `tutorial.js`, `tour.js`, `onboard.js` | Tutorials, coach-mark tours, first-launch slider |
| `nlink.js` | Notification hub: deep links `link = "#/page?sec=..."`, in-app notification list |
| `feed.js`, `banners.js`, `media.js`, `social.js`, `trade3.js`, `x3.js`, `misc3.js`, `fixmisc.js`, `wallets.js`, `wdnotice.js`, `engine.js` | Home feed card, admin-managed banners, admin media helper (`NTMedia`), likes / comments, win animation, copy trader simulation, misc features (KYC, export, desktop layout), VIP / share hooks, Transfer sheet, withdraw notice popup, Demo trading engine |

### Server bridges (`srv-*.js`, Real mode only)

Active only when `RW.RC()` is true (`Cloud.on` and Real account and a token). Demo is never touched. Each bridge keeps the app's own checks, then sends the action to the server and mirrors the server state into `U.store.s`.

| File | Server module | Covers |
|---|---|---|
| `realwallet.js` | `wallet.js` | Applies server balances, transfers, `GATED` list of products that need a server engine and `RW_LIVE` set of those that have one (a gated product not in `RW_LIVE` shows "Coming soon") |
| `srv-trade.js` | `eng_trade.js` | Up/Down, futures, spot, options, CFD, API trade |
| `srv-more.js` | `eng_more.js` | Prediction, Money Game, Earn, Rewards, Referral |
| `srv-hdw.js` | `hdw.js` | Real deposit / withdraw screens, admin HD wallet pages |
| `srv-acct.js` | `eng_acct.js` | Security page (Fund Password, password, backup keys, devices, login history) |
| `srv-notify.js` | `pushn.js` | Web Push registration; on the APK, hands the device token to the native poller |

### Admin (served only to admins)

| File | Part |
|---|---|
| `admin0.js` | Loads early. Branding (name, logo) applied to every screen |
| `admload.js` | Loads the admin code from the server (section 6) |
| `admin2.js` | Admin shell, data adapter, overview, users, finance, requests, notifications, branding, settings |
| `admin3.js` | User dashboard, trading control per product, HD wallet pages, AI assistant |
| `admin4.js` | Rewards and referral, banners |
| `admin5.js` | Team members and roles |
| `admin6.js` | Reports and PDF export |
| `admin7.js` | Broadcast |
| `admin8.js`, `admin9.js` | API Trade: overview, profit share, My Accounts, user accounts, channels, Telegram bot, sign-ins, app errors |
| `admin10.js` | Search over the whole admin panel (generated index of pages, sections, settings) |
| `admin11.js` | Media manager |

---

## 3. Router and Pages

- Route = `location.hash`: `#/<page>/<param>/...?query`. `app.js route()` finds `Pages[name]`, calls the factory with the remaining segments, and renders `{html, title, mount(), unmount()}` into `#view`. Unknown name -> `Pages.notfound`.
- Register a page: `Pages.mypage = (params) => ({title: "My page", html: "...", mount(){...}, unmount(){...}})`.
- `unmount()` of the old page and `U.closeLayer()` run on every route change; clean up timers and sockets there.
- `NAV_GUARD`: a page can set `window.NAV_GUARD = (toHash, fromHash) => bool | Promise<bool>` to confirm before leaving (Money Game, Prediction).
- Ids in URLs (`copy`, `admin/user/...`, `apitrade/ch/...`, `predict/m/...`) are replaced after load by a SHA-256 token (`~Xy3...`); the token to id map is kept in `localStorage.nt_idmap`. Always read ids from the route parameters, never from `location.hash` directly.
- Bottom nav: Home, Markets, Up / Down, Futures, Assets. Desktop (>= 1100 px) uses a top bar and the `desk*.css` layout.

---

## 4. State, storage and cloud sync

- `U.store.s` is the app state, saved to localStorage (`novatrade_v1` Demo, `novatrade_real_v1` Real). Mode is read at load (`ACCT.mode()`); switching mode reloads. Feature data uses `ACCT.key("nt_xxx")` so Demo and Real never mix.
- `API.call(name, args)`: in Demo it runs a local handler registered with `API.register`. In Real (cloud on) the `srv-*.js` bridges answer it from the server.
- **Cloud (`js/cloud.js`)** is on for every real host (off on localhost, `*.github.io`, LAN IPs, and in automated tests unless `nt_cloudtest=1`). It scans localStorage keys every few seconds, pushes changes (`sync/push`, gzip for big values) and pulls from the server every 20 s (`sync/pull`; other devices, admin settings, admin messages). Another device's data is applied through a reload (stash in sessionStorage).
- **Key classes** (must match `backend/api.js`):

| Class | Keys | Rule |
|---|---|---|
| `CFG` | `nt_admin`, `nt_brand`, `nt_banners`, `nt_adm_fin`, `nt_adm_rw`, `nt_adm_ref`, `nt_media` | Global public settings: everyone reads, only admin writes |
| `CFGA` | `nt_adm_notes`, `nt_adm_feedL`, `nt_adm_seen` | Admin-only settings |
| `REC` | `nt_adm_feed`, `nt_kyc_req`, `nt_adm_msgq`, `nt_adm_inbox` | Shared records, one row per item: users write their own, admin all |
| `ACC` | `nt_accounts` | Managed by the server (own account, or every account for the admin) |
| `DEVICE` | session, AI key, caches, UI flags, i18n scan (see the `DEVICE` regex) | Never leaves this device |
| user | Everything else starting `nt`, `novatrade_`, `tr_`, `draw_` | Private per user, synced to table `docs` |

  When you add a new localStorage key, decide its class. A key that matches `isUser` is synced automatically, so put device-only keys into the `DEVICE` regex. A new global setting must be added to `CFG` (cloud.js) AND `CFG_PUBLIC` (api.js) AND, if it belongs in the zip defaults, to `CFG_KEYS` in `scripts/cf.js`.
- Session: the token is an HttpOnly cookie; `Cloud.token()` only tells whether a session exists. `Cloud.call(path, body)` posts to `/api/<path>`. A `428` answer calls `window.ASK_FP`, asks the 6-digit Fund Password and repeats the call (`js/srv-acct.js` shows the set-up form when none exists).

---

## 5. Demo vs Real

| | Demo | Real |
|---|---|---|
| Balance | Virtual 10,000 USDT, on this device | USDT ledger on the server (`wallets` / `ledger`) |
| Trading engines | `engine.js`, `page-*.js` run locally | Same screens call `srv-*.js`; the server decides every result |
| Deposit / withdraw | Fake | Real addresses (HD wallet), held withdrawals |
| Products with no server engine | All work | "Coming soon": a page named in `GATED` (`realwallet.js`) that is not yet in `RW_LIVE`. Today every product in `GATED` is live on the server; bots and auto trading are not offered in the app |
| Storage | `novatrade_v1` | `novatrade_real_v1` (display cache of server data) |

Rules for new code: check `RW.RC()` before choosing the path; never write a Real balance locally; the server is the only source of truth for money.

---

## 6. Admin panel loading

- The admin code (`admin2.js` ... `admin11.js`) is NOT in the public bundle. `scripts/build.js` minifies it into `backend/admin.gen.js` (git ignored). `POST /api/admin/code` sends it only to an admin; `admload.js` runs it from a blob URL right after an admin signs in.
- Until it arrives, `Pages.admin` shows a loader for admins and sends everyone else home.
- Other files extend the admin with `onAdmin(fn)`: `fn(Admin2)` runs at once if the admin code is already loaded, or when it arrives. Never reference `Admin2` outside `onAdmin`.
- In development (unbundled `index.html`) the admin files are normal script tags.
- Add an admin section: in an `admin*.js` file call `Admin2.addSec({k: "key", t: "Title", i: "icon", d: "Description"})`, register the page in `Admin2.V` (`V.key = () => ({html, mount})`) and add the new file to the `ADMIN_JS` set in `scripts/build.js` and to `index.html`. Add its text to the search index (`admin10.js`) so the panel search finds it. Server routes for the section go in `backend/` with `admin/...` names.
- The admin UI is English only and always dark; it is skipped by the translator (`body.adm-mode`).

---

## 7. i18n (languages)

- All code text is written in **English only**. Never put a translation in code.
- `js/i18n.js` translates visible text at runtime from `i18n/<lang>.json` (20 languages: English, Hinglish, Chinese (2), Spanish, Portuguese (BR), Russian, Ukrainian, Turkish, Vietnamese, Indonesian, Thai, Korean, Japanese, French, German, Arabic, Urdu, Bengali, Filipino). Key = the English text with spaces collapsed; numbers and pairs become `{0}`, `{1}`.
- Not translated: the admin panel, the landing page (`.lp`), anything in `[data-noi18n]`, inputs, code. Missing keys stay English.
- Arabic and Urdu use full right-to-left (`css/rtl.css`); charts and numbers stay left-to-right.
- Flags: `assets/flags/l/<cc>.svg`. The language choice is saved on the device and synced to the server; the landing passes `?lang=<code>`.
- To translate after adding text: follow [i18n/README.md](../i18n/README.md) (`npm run build`, `node scripts/i18n.js extract`, `missing`, translate, `merge`, `check`) and bump `VER` in `js/i18n.js` so phones fetch new dictionaries.

---

## 8. CSS

All CSS is plain files in `css/`, linked in `index.html` (order = cascade order; later files override earlier ones). The build concatenates them into `dist/app.min.css`.

| Group | Files |
|---|---|
| Base | `fonts.css`, `app.css` (tokens, layout), `theme.css` (final dark theme), `flat.css` (flat Binance-style lists, loaded late), `polish.css`, `polish72.css` (last), `v79.css`, `ui2.css` |
| Pages | `home.css`, `more.css`, `x2.css`, `x3.css`, `pages2.css`, `assets3.css`, `wallets.css`, `pnl.css`, `share.css`, `rewards.css`, `support.css`, `media.css`, `apk1.css` (APK-only tweaks), `auth.css`, `brand.css`, `landing.css` |
| Trading | `trade2.css`, `trade3.css`, `fixtrade.css`, `futx.css`, `binx.css`, `spot.css`, `options.css`, `cfd.css`, `chart3.css`, `liq.css`, `pairinfo.css`, `fixmisc.css` |
| Products | `predict.css`, `predict-pro.css`, `psocial.css`, `racer.css`, `apitrade.css`, `aichat.css`, `feed.css`, `tutorial.css`, `tour.css`, `prefs.css`, `pro.css` |
| Layout and language | `desk.css`, `desk2.css`, `desk3.css` (desktop >= 1100 px), `i18n.css`, `rtl.css` |
| Admin (admin only look) | `admin2.css`, `admin3.css` |
| Other | `cloud.css`, `palette.css` (opt-in colour palettes, not linked) |

The owner keeps the OLD dark / light theme (a "Royal Sapphire" theme was tested and rejected). Test at 412 and 360 px width, dark and light.

---

## 9. Build output, service worker, version bump

- `npm run build` (`scripts/build.js`):
  1. reads `index.html`, takes the `css/` and `js/` lists;
  2. bundles the public JS into one classic script `app.min.js` and CSS into `app.min.css` (esbuild, minified); admin files go to `backend/admin.gen.js`;
  3. copies the site into `dist/` (skips `backend`, `tests`, `scripts`, `android`, `vps-executor`, docs, config files);
  4. writes `dist/index.html` pointing at the bundle, `dist/domain.json`, `dist/_headers` (from `backend/worker.js` `SEC`);
  5. rewrites the domain block in `wrangler.toml` from `domain.json`.
- `sw.js` (service worker): the app shell (`index.html`) is network first with a short timeout and a cached fallback; versioned static files (js, css, fonts, images, wasm) are cache first; market APIs and websockets are never cached; `/apk/*` always goes to the network. Cache names are `CACHE` and `SHELL` at the top of the file.
- **Version bump (every deploy):** change the `?v=` on every tag in `index.html`, the cache names in `sw.js`, and `VER` in `js/i18n.js` (only needed when the dictionaries changed). `js/update.js` reads the `?v=` of its own tag and shows "Update available" when the live site is newer.

---

## 10. Related folders

| Folder | Notes |
|---|---|
| `racer/` | Money Game 3D page (own `index.html`, music, 3D assets, `local-server.js` demo backend, `tools/` build scripts). Embedded by `js/racer.js` in a same-origin iframe; has its own CSP that allows inline scripts. Real results come from `racer/*` server routes. |
| `landing/` | Marketing site for the root domain (own CSS / JS, 22 language files in `landing/i18n`, screenshots). Served by `worker.js landing()`. Not part of the app bundle, not translated by `i18n.js`. |
| `android/` | WebView wrapper (Java: `MainActivity`, `PushWorker`, `ShareProvider`). `app.properties` has `siteUrl` and `configUrl` (reads `domain.json` so a domain move needs no new APK). `PushWorker` polls `/api/pushn/inbox` about every 15 min with the device token (WebView has no Web Push). GitHub Action "Android APK" (`.github/workflows/android.yml`) builds `apk/novatrade.apk` + `apk/version.txt` when `android/**` changes on `main` (needs secret `KEYSTORE_PASS`); the site serves `/apk/` and installed apps update from it. Deploy the site again after the action commits. |
| `i18n/` | Dictionaries and tooling notes. |
| `vps-executor/` | Backend helper, see [backend doc](ARCHITECTURE_BACKEND.md) section 8. |

---

## 11. Rules

- No inline `<script>` and no `on*=""` attributes (CSP). Use files and event listeners. For image fallbacks use `data-oe="..."` (on error) and `data-ol="..."` (on load) handled in `js/ui.js`.
- Escape every dynamic value in template strings with `U.esc()`.
- Text in code: English only (section 7).
- Do not add API keys or secrets to any file. AI keys live on the owner's device or the server.
- Do not change what the owner did not ask for; keep the look consistent with the existing theme.
- Real mode: all money through the server (section 5).
- Never expose admin code or admin-only data to normal users (use `onAdmin`).

## 12. How to add a page

1. Create `js/page-<name>.js` with `(function(){ ... Pages.<name> = (params) => ({title, html, mount(){}, unmount(){}}); })();`. Use `U.store`, `U.esc`, `U.ic`, `ACCT.key()` for per-mode data.
2. Add `<script src="js/page-<name>.js?v=X.Y.Z"></script>` in `index.html` before `app.js` (and after anything it uses). Add its CSS file the same way if needed.
3. Link to it with `href="#/<name>"`. If it needs a description for SEO or a nav entry, update `DESC` / `NAV` in `app.js`.
4. If it uses the server: add the route in `backend/` (see backend doc section 11) and, for Real mode, a bridge in an existing `srv-*.js` (or a new one loaded after `realwallet.js`). Add the product to `RW_LIVE` when the server engine is ready, and remove it from `GATED`.
5. If it stores data: choose the key class (section 4).
6. Write all text in English. Add the route to the smoke test if it has a sample parameter (`tests/smoke.js` finds routes by scanning `js/*.js`).
7. Run `npm run build`, `npm test`, `npm run test:dist`; take screenshots of the new screen at 412 px, dark and light. Bump the version (section 9).
