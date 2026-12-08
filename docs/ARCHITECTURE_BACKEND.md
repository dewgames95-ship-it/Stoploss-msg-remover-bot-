# NovaTrade backend architecture (v9.2.1)

One Cloudflare Worker (`backend/worker.js`) serves the static site (`dist/`) and the JSON API (`/api/*`). The database is one D1 (SQLite) database. Free Workers KV holds admin media. A small VPS service (`vps-executor/`) makes the exchange calls for API Trade.

Related docs: [README](../README.md) | [SETUP](../SETUP.md) | [DOMAIN_SWITCH](../DOMAIN_SWITCH.md) | [Frontend architecture](ARCHITECTURE_FRONTEND.md)

Contents: 1 Request flow, 2 Auth, 3 Modules and routes, 4 D1 tables, 5 Crons, 6 Secrets and bindings, 7 Money safety, 8 API Trade, 9 Media, 10 Tests, 11 How to add an engine or route.

---

## 1. Request flow

```
browser / APK ──> Cloudflare ──> backend/worker.js  fetch()
                                   |-- hostRoute()  (only when env.DOMAIN is set)
                                   |-- serve()      (everything else: dev / workers.dev / app.<domain>)
                                         |-- /api/site        -> siteInfo()  (public brand, cached 60 s)
                                         |-- /media/<key>     -> eng_media.js mediaGet()
                                         |-- /api/<path>      -> api.js handleApi()
                                         |-- /robots.txt, /sitemap.xml (generated for any domain)
                                         '-- anything else    -> env.ASSETS.fetch()  (dist/)
```

`wrangler.toml` has `run_worker_first = true`, so the Worker sees every request (static files too).

### Hosts (from `domain.json`)

`scripts/build.js` copies `domain.json` into `dist/` and rewrites the block between `# >>> domains` and `# <<< domains` in `wrangler.toml` (routes + vars `DOMAIN`, `APP_HOST`, `API_HOST`, `ADMIN_HOST`). Never edit that block by hand.

| Host | What it serves |
|---|---|
| `<domain>` | Landing page from `dist/landing/` (a logged-in visitor with cookie `nt_li=1` is redirected to app). `/api/site`, `/robots.txt`, `/sitemap.xml`, `/domain.json`, `/apk/*` also here. Other `/api/*` is 404. |
| `app.<domain>` | The web app and `/api/*` (same origin). |
| `api.<domain>` | `/api/*` only, with CORS for the five known hosts (`access-control-allow-credentials`). |
| `admin.<domain>` | Same app as `app.`, with `x-robots-tag: noindex` and a `robots.txt` that disallows all. |
| `www.<domain>` | 301 to the main domain. |
| `*.workers.dev` | 301 to `app.<domain>`, except `/api/*` (old APKs keep working). |
| `http://` | 301 to https. |
| localhost / unknown host | `serve()` unchanged (one host does everything). |

### Security headers

`SEC` in `worker.js` is added to every response by `secure()`: CSP (no inline scripts, `script-src 'self' 'wasm-unsafe-eval' blob:` plus Cloudflare analytics), HSTS, `x-frame-options: DENY`, nosniff, referrer policy, permissions policy, COOP. `/racer/` gets its own CSP (inline scripts allowed, framed by the app only). `scripts/build.js` reads `SEC` and writes the same headers into `dist/_headers`, so static files match. Never add inline `<script>` or `on*=""` handlers (the CSP blocks them).

### Inside `handleApi` (`backend/api.js`)

1. Only `POST` (and `OPTIONS` -> 204). Unknown path -> 404.
2. If an `Origin` header is sent, its host must equal the request host (same origin only).
3. Body max 4 MB (header and real size), must be a JSON object. `admin/media/part` is the one raw binary route (up to 20 MB, owner only).
4. Routes in the `OPEN` set skip login: `auth/register`, `auth/login`, `auth/recover`, `log/err`, `pushn/inbox`, `apitrade/ingest`, `apitrade/tg`.
5. `auth()` loads the session, the user and the team permissions in one query.
6. A team member passes `staffGate()` first (see section 2).
7. `dupLock()` (table `rq_lock`) refuses an identical write call (same user + route + body) for 1.5 s and while it runs (409). Reads listed in `NO_DUP` are not locked. A failed call frees its lock at once.
8. The route runs: `fn({db, body, req, ip, me, env, wait})`. `wait(promise)` keeps work (Telegram alerts) alive after the answer.
9. Errors: class `E` / `WErr` give `{error, status}`; anything else becomes `500 "Server error"` (no details leak).

---

## 2. Auth, roles and security gates

| Item | How it works |
|---|---|
| Login | Email + password. PBKDF2-SHA256 (60000 iterations). With the secret `PASS_PEPPER` the password is HMAC-ed first (`pbkdf2p$`); old hashes upgrade on the next login. |
| Password rule | 8-128 chars with a letter, a number and a special character (`passErr`). |
| Session | Random 32-byte token. Only its SHA-256 is stored (`sessions.th`). Sent as the HttpOnly cookie `nt_s` (`Path=/api/`, `SameSite=Strict`, `Secure`), 30 days. An older app that sends it as `Authorization: Bearer` is moved to the cookie once. |
| Rate limits | `limit(db, key, max, windowMs)` is one atomic `INSERT ... ON CONFLICT ... RETURNING` on table `attempts`. Login: 5 wrong tries per email+IP then a 15 min lock, plus per-IP and per-email caps. Unknown email costs the same time as a wrong password. |
| Roles | `users.role` is `user` or `admin` (the owner; only the owner account is admin). A team member is a normal user with a row in `staff` (permissions JSON). `me.owner` is true only for the owner. |
| Team members | `eng_staff.js`. Permissions: `users_view, users_pii, users_edit, kyc, support, content, finance_view, withdraw_approve, trading, logs`. `staffGate(path, body, me)` decides per route whether the member runs as `admin` or as an ordinary user, and whether answers are masked (emails like `ab***@gmail.com`). Revoke = delete the row, effective on the next request. |
| Admin routes | Every `admin/*` handler starts with `if (me.role !== "admin") throw 403`. `tests/security.test.mjs` calls all of them as a normal user and expects a refusal. |
| Admin code | The admin UI bundle is stored in `backend/admin.gen.js` (generated by the build, not in git) and sent only by `admin/code` to an admin. |
| Fund Password (HTTP 428) | A 6-digit code (PBKDF2, 5 wrong tries = 30 min lock). `needFundPass(db, uid, fundpass, what)` in `eng_acct.js`. A route without it answers `428`; `js/cloud.js` asks the user and repeats the call with `body.fundpass`. Needed for: Real withdrawals, cancelling a Locked Earn early (old Earn, v9.4 gone), deleting the account, changing it, seeing or renewing the backup code, and owner admin writes (below). Message starting `FP_SET:` means none is set yet. |
| Owner admin writes (v9.3) | Deny by default (`eng_acct.js`): every `admin/*` route the owner calls, plus `trade/opt/admin`, `trade/bin/admin`, `admin/bcast/send` and `sync/push` when it changes a setting (`cfg`), needs the Fund Password, except the read routes listed in `FP_READ` and the body-dependent ones in `COND` (a read when the body only reads). A new admin route is a write until it is added to `FP_READ`. After one correct Fund Password the session gets a 15-minute window (table `sudo`, keyed by the session hash) in which owner writes are not asked again; `admin/media/part` (raw upload) is accepted only inside that window. `admin/hdw/key` and `admin/hdw/seed` ask every time. Team members are not asked here (their permissions decide; the money list `FP_LIST` still asks them). Server-internal calls (`req` null, e.g. Telegram bot buttons) are not asked. |
| Recovery code | `auth/recovery` makes backup keys; `auth/recover` (open, rate limited) resets a forgotten password with one. v9.3: the code works once (a new one is made after it is used and after every password change and returned once), only its hash is kept plus an AES copy when `SEED_KEY` is set (never plain text; without `SEED_KEY` it is shown only when created). Seeing it again or making a new one also needs the Fund Password when one is set. |
| Quotas (v9.3) | `sync/push` per user (not the owner): at most 300 documents, 3 MB in total and 2000 records (removing or shrinking always works; HTTP 413). `trade/state` 60 a minute per user. Support images 10 a day per user. |
| Login answer (v9.3) | A wrong email and a wrong password get the same message, status and tries count ("Incorrect email or password"). Team members can't open or change the owner's data (`admin/userdocs`, `admin/setdoc`). |
| 24 h withdraw pause | After a password / Fund Password change or recovery, withdrawals pause for 24 h (`eng_acct.js` wrapper). |
| Per-user withdraw control | `admin/wdctl`: stop withdrawals, message, limits. User popup text via `auth/wdstate` / `auth/wdimg`. |
| Delete account | `auth/delete` (only when balances are zero and no API Trade debt). Waits 30 days (`delUntil`); admin can `admin/undelete`. After 30 days the cron anonymises the user and keeps a copy for the admin 30 more days (`del_users`). |
| Audit | Every admin write is logged to table `audit` (wrapper in `eng_acct.js`); app errors go to `errlog` via `log/err`. Both shown in Admin -> Logs. |
| Google Authenticator 2FA | Removed in v8.6. The Fund Password replaced it. |

Guard order for wrapped routes: modules register their routes first, `eng_atbot.js` and finally `eng_acct.js` wrap them (so keep `acct` last in `modules.js`).

---

## 3. Modules and routes

`backend/modules.js` lists the engines. Each exports `routes(R, ctx)` and `cron(env, ctx, minute)`. `api.js` also defines core routes and `wallet.js` registers the wallet routes. `ctx` (`CTX` in `api.js`) gives helpers: `E, limit, move, moveStmts, atomicMove, balances, notify, feed, alert, WALLETS, now, pubUser, auth, checkPass, hashPass, passErr, canon`.

Module order: `trade, more, hdw, pushn, palert, support, kyc, staff, report, bcast, copy, apitrade, atbot, media, acct`.

Route list generated from the loaded router (199 routes in v9.2.1). To regenerate: import `ROUTES_TEST` from `backend/api.js` and print `Object.keys(ROUTES_TEST())`.

### Core (`api.js`)

| Group | Routes |
|---|---|
| Auth | `auth/register`, `auth/login`, `auth/logout`, `auth/me` |
| Sync | `sync/pull`, `sync/push` (docs, settings, records, accounts; see [frontend doc](ARCHITECTURE_FRONTEND.md) for the key classes) |
| Admin | `admin/code`, `admin/setpass`, `admin/userdocs`, `admin/setdoc`, `admin/aiconfig`, `admin/aiconfig/get` |
| AI | `ai/chat` (Gemini through the server, daily caps, key kept in `secrets` or `GEMINI_KEY`) |
| Public GET | `/api/site` (brand, social links, reviews; no login) |

### Wallet (`wallet.js`, `hdw.js`)

| Group | Routes |
|---|---|
| Wallet | `wallet/state`, `wallet/transfer`, `admin/realfin`, `admin/withdraw`, `admin/credit`, `admin/userwallet` |
| HD wallet (user) | `wallet/hdw/info`, `wallet/hdw/address`, `wallet/hdw/depwatch`, `wallet/hdw/withdraw` |
| HD wallet (admin) | `admin/hdw/status`, `seed`, `cfg`, `hot`, `lists`, `wd`, `sweep`, `key`, `user` |

### Trading (`eng_trade.js`, `prices.js`)

`trade/state`, `trade/bin/open|early|admin`, `trade/fut/open|close|closeall|cancel|tpsl|lev|margin`, `trade/spot/place|cancel`, `trade/opt/buy|close|admin`, `trade/cfd/open|close|modify`. Every call returns the fresh state plus events. `trade/testprice` exists only when `TEST_PRICES=1`. Prices come from `prices.js` (exchange REST, cached in `tkv`).

### Games, earn, rewards, community (`eng_more.js`)

`predict/state|order|cancel|fill`, `racer/join|room|config|state|bet|settle|history`, `earn/state|sub|redeem` (v9.4: `earn/sub` refused, `earn/state` empty, `earn/redeem` still works for a leftover row), `rewards/state|refstats|claim`, `community/state|join|list|post|del`, `admin/racer`, `admin/moreuser`. Rewards check-in `rewards/checkin` is in `eng_acct.js`.

### VIP Investment Plans (`eng_vip.js`, v9.4, replaces Earn)

Real account only (Demo runs the same rules on the device in `js/vip.js`). Plans are edited ONLY by the owner in `gcfg nt_admin.vip = {enabled, plans: [Plan]}` (Admin -> Trading -> VIP Plans, saved with `A.saveAdmin` + Fund Password). A team member's `sync/push` that changes `nt_admin.vip` is refused with 403 "Only the owner can change VIP plans", whatever the permissions (`ownerOnlyCfg` in `eng_staff.js`). Missing = the 5 default plans in `VIP_DEFAULTS` (Profit share 30 / 20 / 15 / 10 / 5 %, images `assets/vip/bannerN.svg` / `logoN.svg`). Every plan is cleaned by `cleanPlan` (id `[a-z0-9_-]{1,24}`, days 1-3650, rate 0-5 % a day, fee 0-100 % of profit = "Profit share", `feeLabel` <= 30 chars default "Profit share", min > 0, max >= min, images only `https://` or same-origin paths).

| Route | Body -> answer |
|---|---|
| `vip/plans` | `{}` -> `{enabled, plans}` (only plans with `on`, sorted by `order`) |
| `vip/state` | `{}` -> `{plans, enabled, active, history (last 50 done), totals: {invested, paidToday, paidTotal, reinvested, nextPayAt}, balances: {spot, funding}, credits, seenT, now}`. Pays the user's due days first (lazy). `credits` = up to 10 newest credits after the user's seen time: `{id, pos, name, amount, day, auto, t}`. |
| `vip/invest` | `{pid, amount, from: "spot" or "funding", auto}` -> `vip/state` + `id` + `steps` (lines of what the server did, `vipSteps()`). Frozen / suspended refused, `demo` refused, amount floored to 2 decimals and within min..max, 20 a minute, at most 20 running plans (checked inside the insert). Debit (`vip_invest`) + insert + day-1 profit in ONE batch. |
| `vip/auto` | `{id, auto}` -> `vip/state`. Turns auto-reinvest on / off on the caller's own running plan. Changes nothing else. |
| `vip/seen` | `{t}` -> `{ok, seenT}`. Credits up to `t` (never later than now, never backwards) are seen. |
| `admin/vip/list` | `{status: all/running/done, q}` -> `{enabled, totals: {active, invested, paidOut (cash), reinvested, principalBack, due24h, all}, positions (with uid, email, user)}`. Owner, or a team member with Finance (read) or Trading; emails masked for members without "See full emails". Read-only (`FP_READ`). |
| `admin/vip/act` | `{pos_id}` -> `{pos_id, activity}` (up to 200 rows, newest first). Same access, read-only (`FP_READ`). |

Position object: `id, pid, tier, name, amount (now, grows with auto), amount0 (invested), rate, fee, days, src, auto, reinvested, start, endAt, last, paid (all net profit), cashPaid, daily, st, doneT, nextPayAt, nextIsPrincipal, color, logo, activity` (activity only in `vip/state`).

Schedule (`vip_pos`): the plan terms (tier, name, amount, rate, fee, days, src) are copied at invest time, so an admin edit never changes a running plan. Profit day i (i = 0 .. days-1) is due at `start + i x 24h` (same clock time as the activation); day 1 (i = 0) is paid in the invest batch, so `last` = 1 right after invest. `last` = profit payments made; the next event is due at `start + last x 24h` (when `last = days` that is the principal at `start + days x 24h`). Net per day = `round6(amount x rate% x (1 - fee%))`: to Funding (one `vip_profit` ledger row per day), or with `auto` added to `amount` (no wallet move, `reinv` total; the next day uses the new amount). At the end the (grown) amount -> Funding (`vip_principal`), `st = 1`. Every credit: `ctx.alert` "Daily profit credited" (link `#/earn`) and a `vip_cr` row. Each batch (up to 10 days) has `UPDATE vip_pos ... WHERE id = ? AND last = ? AND auto = ? AND st = 0` + the `vip_cr` rows + the Funding credits, all or nothing (`atomicMove` with a statement list), so parallel crons / state calls can never pay a day twice. No early exit. The VIP profit share is not a trading fee (no referral commission).

Activity hook (`vip_act`: id, pos_id, uid, pair, side, entry, exit, pnl, t): empty today; nothing inserts made-up rows. A future staking / trading backend fills it with one row per real trade of the position: `INSERT INTO vip_act (pos_id, uid, pair, side, entry, exit, pnl, t) VALUES (...)` (pnl in USDT, t in ms). `vip/state` shows the last 10 per position, `admin/vip/act` up to 200. That backend can also change the activation lines in `vipSteps()` and, if profit should follow real results, replace `plan()` (the per-day credit calculation) in `eng_vip.js`; the exactly-once batch stays the same.

Old Earn refund (one time, `earnRefundAll` / `earnRefundUser` in `eng_more.js`): for each user, every `earn_pos` (principal `amount` + interest accrued since `last`, full 24 h periods) and any balance in the `earn` wallet -> Funding (ledger `earn_refund`), positions deleted, one batch per user. Runs from the VIP cron (50 users a minute) and on the user's first `vip/state` / `earn/state`; when nothing is left it writes `gcfg nt_mig_earn_v94` and never runs again.

### Copy trading (`eng_copy.js`)

`copy/state|start|stop|edit|close|pos|adjust|adjust/preview|leaders|stats`, `admin/copy/list`, `admin/aistats/get|save|reset`, `admin/airoi/save`. Server copy-pot engine (`cp_pos`, `cl_pos`). Mock 10K wallet for AI copy in Demo and Real.

### Account security (`eng_acct.js`)

`auth/sec`, `auth/wdstate`, `auth/wdimg`, `auth/password`, `auth/fundpass`, `auth/recovery`, `auth/recover`, `auth/sessions`, `auth/revoke`, `auth/activity`, `auth/delete`, `auth/undelete`, `auth/email`, `rewards/checkin`, `log/err`, `admin/logs`, `admin/errclear`, `admin/userlog`, `admin/wdctl`, `admin/deleted`, `admin/undelete`.

### Support, KYC, alerts, push

| Module | Routes |
|---|---|
| `eng_support.js` | `support/list|open|get|send|close|img`, `admin/support/list|unread|get|send|close` |
| `eng_kyc.js` | `kyc/state|submit`, `admin/kyc/list|get|decide` |
| `eng_alert.js` | `alerts/sync` (server price alerts) |
| `pushn.js` | `pushn/key|register|logout|unregister|test|devices|remove|inbox` (`inbox` is open: the Android app polls it with a device token) |

### Admin tools

| Module | Routes |
|---|---|
| `eng_staff.js` | `admin/staff/list|grant|update|revoke|activity` |
| `eng_report.js` | `admin/report/stats|payments|segments` (+ `/list` aliases) |
| `eng_bcast.js` | `admin/bcast/count|send|cancel|list` |
| `eng_media.js` | `admin/media/start|part|done|del|usage` |
| `eng_atbot.js` | `admin/atbot/state|ids|link|unlink|prefs|test|signins` |
| `eng_ipblock.js` | `admin/ipblock/list|add|del` (exact IPv4 / IPv6), `admin/ipblock/user` (block a user: account + sessions + sign-up / 30-day login IPs; login and sign-up with the email answer "Access blocked"), `admin/ipblock/users/list`. Owner only. Enforced first in `worker.js fetch()`: a blocked `CF-Connecting-IP` gets a 403 "Access blocked" page (JSON on `/api/*`) on every host. Cached per isolate, 60 s refresh (one 1-row version query). |

### API Trade (`eng_apitrade.js`)

| Who | Routes |
|---|---|
| User | `apitrade/state|connect|recheck|settings|pause|remove|positions|history|channels|follow` |
| Signals (no login, guarded inside) | `apitrade/tg` (Telegram webhook, header `AT_TG_SECRET`), `apitrade/ingest` (HMAC `INGEST_SECRET`, or `PROXY_SECRET` when it is not set) |
| Admin | `admin/apitrade/cfg|tgsetup|parse|accounts|connect|remove|balances|detail|wl|transfer|recheck|toggle|trades|ucomm|ustate|uset|stats|chmeta|chfetch|chpic|withdraw|comm|commaction` |

---

## 4. D1 tables

Schema files live in `backend/schema*.sql`. `node scripts/cf.js setup` applies every `schema*.sql` in name order. Several modules also run `CREATE TABLE IF NOT EXISTS` on first use (marked "lazy"), so an old database upgrades itself.

| File | Tables |
|---|---|
| `schema.sql` | `users, sessions, docs, gcfg, recs, attempts, rq_lock, secrets, wallets, ledger, addrs, deposits, withdrawals, chainstate` (plus `seen` lazy) |
| `schema_acct.sql` | `acct, acct_log, audit, errlog, rw_ci, wd_ctl` (plus `del_users` lazy) |
| `schema_trade.sql` | `tpos` (all open / closed positions and orders), `tkv` (small key-value: price cache, flags) |
| `schema_more.sql` | `pm_pos, pm_ord, pm_hist, pm_user, pm_mkt` (prediction), `rc_user, rc_bet` (Money Game; `rc_room` lazy), `earn_pos, earn_user`, `act_tot, ref_comm, ref_pay, rw_claim, rw_day, rw_log, rw_bonus` (rewards, referral) |
| `schema_hdw.sql` | `hd_tron, hd_seen, hd_dep, hd_wd, hd_sweep, hd_nbal, hd_op, hd_state, hd_lock` (`hd_sol` lazy) |
| `schema_pushn.sql` | `push_dev, pushn_inbox` |
| `schema_copy.sql` | `cp_pos, cl_pos, ai_stats` |
| `schema_apitrade.sql` | `at_acct, at_trade, at_set, at_comm, at_sig` |
| `schema_media.sql` | `media_file` (`media_part` lazy) |
| `schema_vip.sql` | `vip_pos, vip_cr, vip_seen, vip_act` (also created lazily by `eng_vip.js`) |
| `schema_ipblock.sql` | `ip_block, ip_block_ver, ip_block_user` (also created lazily) |
| Lazy only | `staff, seen` (`eng_staff`), `kyc`, `sp_ticket, sp_msg, sp_img` (support), `pa_alert` (price alerts), `bcast`, `rep_snap`, `cm_join, cm_msg` (community) |

Key tables:

| Table | Purpose |
|---|---|
| `users` | id, email, name, `pass`, role, `ref`, `extra` (JSON), `blocked`, created, updated |
| `docs` | Per-user synced data: (uid, k, v, t). Optimistic check by `t`. |
| `gcfg` | Global settings (admin writes): `nt_admin`, `nt_brand`, `nt_banners`, `nt_adm_fin`, `nt_adm_rw`, `nt_adm_ref`, `nt_media` (public), `nt_adm_notes`, `nt_adm_feedL`, `nt_adm_seen` (admin only), plus server-only keys like `nt_at`, `nt_at_chmeta`, `nt_at_wl`, `nt_at_tgadm` |
| `recs` | Shared records (k, id, uid, v): admin feed, KYC requests, messages to users |
| `secrets` | Server-side secrets that are not Worker secrets: `ai` (Gemini key + prompts), `hdw` (HD wallet settings, sealed seed) |
| `wallets` / `ledger` | Real balances (integer micro-USDT) and one ledger row per balance change |
| `tpos` | Real trading positions for all products (`k` = bin, opt, fut, ford, sord, hold, cfd) |

---

## 5. Crons

`wrangler.toml` has one trigger: `* * * * *` (every minute). `worker.js scheduled()` runs `scanDeposits` (legacy no-op), then `runCrons(env, minute)` which calls every module `cron(env, ctx, minute)` inside try/catch (one failing module never blocks the others), then `cleanup()` at minute 17.

| Module | Every minute | Other |
|---|---|---|
| `api.js` | Delete old `rq_lock` rows (every 5 min) | `cleanup` at :17: expired sessions, `attempts` older than 2 days |
| `eng_trade` | Up/Down + option expiries (6 per run), futures / spot triggers from 1-min candles (3 symbols rotating) | CFD checks every 2 min; :23 crypto rank cache + delete history older than 180 days |
| `eng_more` | Prediction markets, bonus expiry, copy, referral daily payout (v9.4: the old Earn payout is off) | |
| `eng_vip` | VIP daily profit + principal (100 due positions a run), old Earn refund until done | :29 delete `vip_cr` rows older than 60 days |
| `hdw` | Deposit scans (2 EVM networks tokens + 1 native per minute, TRON every 2 min, SOL every 2 min), sweeps (up to 4 steps), auto-pay of withdrawals. Guarded by a lock (`hd_lock`). | |
| `eng_copy` | Leader tick + copy tick | :41 delete closed `cl_pos` older than 14 days |
| `eng_apitrade` | Settle commissions | :00/:05... retry due every 5 min; :03/:08... executor health; every 15 min key health; every 2 min trade sync; 10:21 UTC reminder to users without an exchange |
| `eng_atbot` | | Daily report 03:05-03:14 UTC; weekly report Monday 03:15-03:24 UTC |
| `eng_alert` | Check price alerts (8 symbols rotating) | :41 delete old done alerts |
| `eng_bcast` | Send scheduled / sending broadcasts in chunks | :07 delete old finished ones |
| `eng_report` | | Every 30 min (:05, :35) daily snapshot `rep_snap` |
| `eng_acct` | | :23 anonymise accounts past 30 days, purge old `del_users` |
| `pushn` | | :23 delete old inbox rows and dead devices |
| `eng_support` | | :17 delete old images and tickets |
| `eng_media` | | :23 remove unfinished uploads older than a day |

Free plan limits to keep in mind: about 50 outgoing requests per run, 10 ms CPU per request (heavy work is batched, or sent to the VPS).

---

## 6. Secrets and bindings (names only)

### Bindings (`wrangler.toml`)

| Binding | Type | Use |
|---|---|---|
| `DB` | D1 | The database `novatrade-db` |
| `ASSETS` | Static assets | `dist/` |
| `MEDIA_KV` | Workers KV | Admin media, created by `cf.js setup` |
| `MEDIA` | R2 (optional) | If bound, media goes to R2 instead of KV |
| Vars | Plain text | `DOMAIN`, `APP_HOST`, `API_HOST`, `ADMIN_HOST` (generated from `domain.json`), `APP_NAME` (optional, AI assistant name) |

### Worker secrets

| Name | Needed for |
|---|---|
| `SEED_KEY` | Encrypts the HD wallet seed (and other server secrets at rest). Made by `cf.js setup`. Never change or delete it. |
| `VAPID_PRIVATE` | Web Push key (made by `cf.js setup`), `VAPID_SUBJECT` optional contact |
| `PASS_PEPPER` | Optional stronger password hashing. Set once before sign-ups. |
| `GEMINI_KEY` | Optional AI key (or set in Admin) |
| `TRONGRID_KEY` | Optional, steadier TRON scans |
| `API_VAULT_KEY` | API Trade: encrypts users' exchange keys (AES-GCM) |
| `PROXY_URL`, `PROXY_SECRET` | API Trade: VPS executor address (must be `https://`) and HMAC secret (same as its `EXEC_SECRET`). Every command carries a random `nonce`; the executor refuses a repeated one for 10 minutes. |
| `INGEST_SECRET` | Optional (v9.3): HMAC secret for `apitrade/ingest` (a custom signal listener). Not set = `PROXY_SECRET` is used. |
| `AT_BOT_TOKEN`, `AT_TG_SECRET` | Telegram bot token and webhook secret header |

Test-only variables that must stay unset in production: `TEST_PRICES`, `HDW_TEST_NETS`, `AT_MOCK*`, `AT_NOCACHE`. Optional tuning: `BCAST_CHUNK`. Local dev reads `.dev.vars` (git ignored).

---

## 7. Money safety rules (never weaken)

1. Real balances exist only on the server: `wallets` + `ledger`, integer micro-USDT (1 USDT = 1,000,000). The browser only shows them (`Cloud.real`). Local balance changes in Real mode are ignored.
2. Wallets: `spot, funding, futures, binary, options, earn, games, predict, cfd`. `binary`, `options`, `cfd` are merged into `futures` by `canon()`; engines still say the old names.
3. Every change goes through `wallet.js`:
   - `move()` / `moveStmts()`: one D1 batch of (ensure row, conditional `UPDATE ... WHERE bal >= amount RETURNING bal`, ledger row only if the update changed a row). No negative balance, no double credit. Amounts must be safe integers below 1e15.
   - `transfer()`: both sides in one batch.
   - `atomicMove(db, stmt, moves)`: a record change (close a position, mark a withdrawal) together with its payouts in ONE batch. One debit at most; each credit happens only if the step before it changed a row, so a payout can never run twice. Use it for anything that closes a record and pays.
4. Duplicate-request guard (`rq_lock`) is the outer layer; the atomic SQL is the real protection. Test both when adding a money route (`tests/race.test.mjs` sends the same call 20 times at once).
5. Real vs Demo: Demo lives only in the browser (`novatrade_v1`). Real is the server ledger (`novatrade_real_v1` is a display cache). Server engines run for Real only. A product without a server engine is gated in Real ("Coming soon", `GATED` / `RW_LIVE` in `js/realwallet.js`). All current products have one; bots and auto trading are not built.
6. Withdrawals: the amount is taken from the user at once and held. The admin pays (`Pay now` from the hot wallet, or `Mark paid`) or rejects (refund). Auto-pay is off by default, has min / max and cooldowns. Needs the Fund Password.
7. Admin money routes need the owner Fund Password (428 flow) and are audited. A team member needs `withdraw_approve` plus their own Fund Password.
8. Never log or return keys, seeds or hashes. Server answers never include secrets (`tests/report.test.mjs` checks reports).
9. Deposits: addresses derived from the admin seed / xpub, one EVM + one TRON (+ SOL deposit-only) address per user. A seed or xpub that would change existing users' addresses is refused. BTC, LTC and DOGE are not supported.

---

## 8. API Trade (copy a Telegram signal channel onto the user's own exchange)

```
Telegram channel post
   -> Telegram bot (AT_BOT_TOKEN, admin of the channel)
   -> POST /api/apitrade/tg (header AT_TG_SECRET)      [or POST /api/apitrade/ingest, HMAC]
   -> at_parser.js parseSignal / parseUpdate / validateSignal   (pair, side, entry, 2nd entry, targets, SL, leverage; cancel / close posts)
   -> takePost(): row in at_sig, then open a trade for every following account
   -> Worker signs a command (HMAC PROXY_SECRET) and POSTs it to PROXY_URL /exec
   -> vps-executor/executor.js (Node + ccxt, one fixed IP) calls the exchange
```

- **Exchanges**: Binance, BingX (recommended), Bybit, OKX, Bitget (supported), Gate, KuCoin, Kraken, HTX, Phemex (others). OKX, Bitget, KuCoin keys also have a passphrase. The list is `EXS` in `eng_apitrade.js` and `REG` in `vps-executor/executor.js`.
- **Keys**: users connect Read + Futures only; a key with Withdraw ON is refused. Keys are AES-GCM sealed with `API_VAULT_KEY` (`hdw_crypto.js seal`) in `at_acct.key_enc`, decrypted only to send one command to the executor.
- **Channels (v9)**: admin sets `nt_at.chans` (id + name), a profile per channel in `nt_at_chmeta` (bio, verified, win rate, ROI 1D/7D/30D, daily range `lo..hi`, `realMin`) and a picture (`nt_at_chpic`). Shown stats move a little every UTC day inside the range, and switch to real numbers (summed in SQL from `at_trade`) once the channel has at least `realMin` closed copies in 30 days. Users see `apitrade/channels`, and copy one channel with its own amount and advanced settings (`apitrade/follow`, rows in `at_set`, `ch` = channel id; `ch = 0` is the default set).
- **Copy engine**: entry limit / market / split, take profit split modes, stop loss from signal or fixed %, move SL to entry after TP1, a "cancel" or "close" post closes the trade, symbol blacklist (admin and per user). A sync job every 2 min follows positions, re-sizes the 2nd entry, and records realised PnL when a trade closes.
- **Commission**: every 24 h cycle, `comm`% (default 10) of the net closed profit becomes pending in `at_comm`; at `min` (default $5) it is taken from the user's Funding wallet (never the exchange). Low wallet: notification and a 12 h grace, then new copies pause until paid (auto-retry every 5 min). Owner accounts ("My Accounts", `at_acct.owner = 1`) are never charged and are the only ones allowed to withdraw, only to the allowlist `nt_at_wl`.
- **Telegram admin bot** (`eng_atbot.js`): the same bot sends alerts to linked admin chats (sign-up, login, lock, API connected, errors, daily and weekly report) and answers `/menu /stats /signups /logins /errors /trades /accounts /channels /due /on /off /panel`. Link by admin Telegram IDs (no code) or a one-time code.
- **Failure behaviour**: no executor or API Trade OFF shows a friendly message to users; the cron still follows open copies and settles owed shares when the feature is OFF.
- Setup steps: [SETUP.md](../SETUP.md) "API Trade setup" and [vps-executor/README.md](../vps-executor/README.md).

---

## 9. Media (Admin -> Media)

Withdraw screen video and API Trade images, one set per language, referenced by the public setting `nt_media`.

- Upload: `admin/media/start` (creates a `media_file` row), then `admin/media/part` (raw binary chunks up to 20 MB; the owner only), then `admin/media/done`; `admin/media/del` removes; `admin/media/usage` shows space used. Unfinished uploads are cleaned by the cron.
- Storage: Workers KV (`MEDIA_KV`, free, about 1 GB, file split into 10 MB chunks with etags kept in D1) or, if an R2 bucket is bound as `MEDIA`, R2 multipart (no 1 GB cap). No storage bound = routes answer 503.
- Download: `GET /media/<key>` (`mediaGet`), supports Range requests, cache `immutable`.
- Client: `js/admin11.js` (admin UI), `js/media.js` (`NTMedia` helpers; a missing language falls back to English; nothing set = screens unchanged).

---

## 10. Tests

All server tests run on a real local D1 through Miniflare (no network). Commands are in `package.json`.

| Part | Test | Command |
|---|---|---|
| UI routes, flows (Playwright) | `tests/smoke.js` | `npm test`, `npm run test:dist` (on `dist/`) |
| Wallet ledger, every Real money action, no double payout | `tests/money.test.mjs` | `npm run test:money` |
| Race conditions: same call 20 times at once, `rq_lock` guard | `tests/race.test.mjs` | `npm run test:race` |
| Wallet merge into Futures | `tests/walletmerge.js` | `npm run test:wallet` |
| HD wallet crypto vectors (EVM, TRON) | `tests/hdw.test.mjs` | `npm run test:hdw` |
| Trade notifications, TP / SL, liquidation, price alerts | `tests/notify.test.mjs` | `npm run test:notify` |
| Web Push / Android inbox | `tests/pushn.js`, `tests/pushn-api.js` | `npm run test:push` |
| Copy trading engine | `tests/copy.test.mjs` | `npm run test:copy` |
| API Trade (connect, owner withdraw gate, commission, key sealing, channels) | `tests/apitrade.test.mjs` | `node tests/apitrade.test.mjs` |
| Team members and permissions | `tests/staff.test.mjs` | `npm run test:staff` |
| Reports, payments, segments | `tests/report.test.mjs` | `npm run test:report` |
| Broadcast and schedules | `tests/bcast.test.mjs` | `npm run test:bcast` |
| Media KV / R2 | `tests/media.test.mjs` | `node tests/media.test.mjs` |
| Every admin route refuses a normal user | `tests/security.test.mjs` | `node tests/security.test.mjs` |

Run `npm run build` first (the tests import `backend/admin.gen.js`). Before a deploy: `npm run build`, `npm test`, `npm run test:dist`, and the engine test for the part you changed.

---

## 11. How to add a new engine or route safely

1. **New route in an existing module**: add `R["group/name"] = async ({db, body, me, env, wait}) => {...}` inside that module's `routes(R, ctx)`. Validate and clamp every input (types, lengths, ranges). Throw `new ctx.E("message", status)`.
2. **New module**: create `backend/eng_<name>.js` exporting `routes(R, ctx)` and `cron(env, ctx, minute)` (an empty cron is fine). Import it in `backend/modules.js` and add it to `MODULES` before `acct` (acct must stay last).
3. **Tables**: add `backend/schema_<name>.sql` (applied by setup in name order) and also `CREATE TABLE IF NOT EXISTS` on first use in the module, so an already deployed database upgrades without a manual step.
4. **Admin routes**: first line `if (me.role !== "admin") throw new E("Not allowed", 403)`. Names starting with `admin/` get the audit log and the Fund Password wrapper automatically (audit skips names ending in `/get`, `/list`, `/stats`, `/state`, `/report`, `/export`, `/segments` or `/activity`). v9.3: the owner is asked the Fund Password on every `admin/*` route that is not in `FP_READ` / `COND` in `eng_acct.js`, so add a read-only route there. Owner-only: also check `!me.staff`. For a team member, add the route to the right permission in `eng_staff.js` `gate()`.
5. **Money**: never `UPDATE wallets` by hand. Use `move`, `transfer` or `atomicMove` from `wallet.js`. Close-and-pay flows must be one `atomicMove` batch keyed on the record's state. Give each payout a stable `ref` so it can be traced in the ledger.
6. **Duplicate guard**: write routes are locked automatically. Add a read-only route that the app polls to the `NO_DUP` regex in `api.js`.
7. **Public routes**: add to `OPEN` only if truly needed, and rate limit with `limit()` or verify an HMAC / secret inside the route.
8. **Cron work**: keep it small (free plan), use `minute` to spread it, wrap in try/catch, and take a lock if two runs could overlap (see `hd_lock`).
9. **Secrets**: read from `env.NAME`, document the name in SETUP.md and this file. Never in code, defaults or responses.
10. **Tests**: copy the Miniflare setup of the closest `tests/*.test.mjs`; test success, bad input, a non-admin caller, and the same call sent many times at once. Add the script to `package.json`. `tests/security.test.mjs` already covers new `admin/*` routes automatically.
11. **Client side**: add the matching `js/srv-*.js` bridge or page (see the frontend doc). Run build + tests, bump the version (see README "Versioning").
