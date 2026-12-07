# API-Trade VPS executor

The app backend is a Cloudflare Worker. A Worker has no fixed outbound IP and some exchanges block its egress, so **all real exchange calls go through this tiny service on your VPS**, which has one fixed IP that users whitelist on their API keys.

It stores nothing. The Worker sends a signed command (with the account's key for that one call); the service runs it with `ccxt` and returns the result.

## Install (on the VPS behind your fixed IP)

```bash
cd vps-executor
npm install
EXEC_SECRET="<long random secret>" PORT=8787 BIND=127.0.0.1 node executor.js
```

Config can also live in a `.env` file next to `executor.js` (see `.env.example`; loaded by a tiny built-in loader, no dotenv). Real environment variables win over `.env`.

Run it as a systemd service (or `pm2 start executor.js --name executor`) and put HTTPS in front of it (nginx/caddy) at a URL like `https://exec.yourdomain.com`. The POST path is `/exec`, and `/health` returns `{ok:true}`.

## Supported exchanges

Registry `REG` in `executor.js` (ccxt class in brackets). Unknown `ex` returns `{code:'ex', reason:'Exchange not supported'}`.

| ex | ccxt class | API passphrase (`pass`) | withdraw |
|---|---|---|---|
| binance | binance (future) | no | yes |
| bingx | bingx (swap) | no | yes |
| bybit | bybit (swap) | no | yes |
| okx | okx (swap) | **required** | yes |
| bitget | bitget (swap) | **required** | yes |
| gate | gate (swap) | no | yes |
| kucoin | kucoinfutures (+ kucoin for key info / transfer) | **required** | yes |
| kraken | krakenfutures | no | no (futures only) |
| htx | htx (swap) | no | yes |
| phemex | phemex (swap) | no | yes |

`validate` reads each key's permissions where the exchange exposes them: `perms = {read, futures, transfer, withdraw, ip, ipList[], wl}` (+ `ipOk` when `p.ip` is sent and the list is known). `null` = the exchange does not tell us. Detection: binance (withdraw, transfer, ip flag only), bingx (withdraw, transfer), bybit (withdraw, transfer, ip list), okx (withdraw, ip list), bitget (withdraw, transfer, ip list), kucoin (withdraw, transfer, ip list); gate, htx, phemex give no withdraw/transfer info; kraken futures is always `withdraw:false`.

## Wire it to the Worker

Set two Worker secrets (never in code):

```bash
npx wrangler secret put PROXY_URL      # e.g. https://exec.yourdomain.com   (the Worker appends /exec)
npx wrangler secret put PROXY_SECRET   # the SAME value as EXEC_SECRET
npx wrangler secret put API_VAULT_KEY  # a separate long random secret; encrypts stored API keys
```

Then in the app: **Admin → API Trade → turn it ON**, set the commission % and the IP you want users to whitelist (this VPS's fixed IP).

## Security

- Every request must carry `x-sig = HMAC_SHA256(EXEC_SECRET, rawBody)`. Unsigned or wrong-signature requests are rejected, and requests older than 2 minutes are refused.
- Bind to `127.0.0.1` and let the reverse proxy terminate TLS. Never expose the raw port.
- This service never decides a withdraw amount or address. The Worker enforces that a withdraw is only ever for one of **your own** (owner) accounts and only to an address on **your own** allowlist; the executor just carries out the signed command.
- Regular users connect **Read + Futures only**; nothing here uses a withdraw permission on a regular user's key.

## Copy trading (v8.9.1)

Signals reach the Worker from a Telegram bot that is an admin of each signal channel (webhook `/api/apitrade/tg`, Worker secrets `AT_BOT_TOKEN` + `AT_TG_SECRET`; Admin → API Trade → Signal channels → Connect Telegram). The Worker parses the post and sends **one** signed batch call here:

- `open_batch` — for every following account: margin mode + leverage, size (fixed / % balance / risk %, capped by "max margin per trade" and the free balance), market or limit entry (limit nudged by the entry tolerance, split over entry + 2nd entry), then the exchange SL + one TP order per target after the fill.
- `sync_batch` (every 2 min) — places SL/TP once a limit entry fills, re-sizes them when the 2nd entry fills, moves the SL to entry after TP1, cancels entries not filled in 48 h or when price reached TP1 first, and returns the realised PnL (income history) when a position is closed.
- `close_batch` — a channel "cancel" / "close" post: cancels the symbol's orders and closes the position.

Set the futures account to **One-way** position mode. One open copy per symbol per account.

Symbols: if the Worker's `symbol` is not a market on the exchange, `open_batch` resolves the base coin to a linear USDT perpetual (`PEPE` -> `1000PEPE`, then `kPEPE`; kraken falls back to the USD perpetual) and returns the symbol it used as `sym` in the result. `sync_batch` adds `ev:[{k:'partial'|'close', qty, px, t}]` when a position shrank (partial close) or ended.

## Actions

`validate`, `balances`, `positions`, `wl_list`, `detail`, `order`, `close`, `transfer`, `withdraw`, `open_batch`, `sync_batch`, `close_batch` — each returns JSON, or `{error, code, reason}` with a code from the app's error catalog (`ip`, `sig`, `badkey`, `pass`, `perm`, `geo`, `funds`, `rate`, `net`, `ex`).

- `wl_list` -> `{supported, addrs:[{addr, coin, network, tag, note}]}` — the exchange withdraw-address allowlist. Only binance and htx expose it; others return `supported:false`. `validate` with `wantWl:true` also returns it as `wlAddrs`.
- `detail` -> `{equity, bal:{futures,spot,funding}, assets[], positions[], openOrders, trades[], errors[]}` — one account view; every part is best effort and failures are listed in `errors`. `trades` = last 30 (realised PnL income on binance/bingx, otherwise recent fills).
- `transfer` `{from, to, coin='USDT', amount}` with `from`/`to` = `spot` | `futures` | `funding`, mapped per exchange:

| ex | spot | futures | funding |
|---|---|---|---|
| binance | spot (MAIN) | swap (UMFUTURE) | funding |
| bingx | spot | swap (USDTMPerp) | funding (fund) |
| bybit | spot / unified | contract / unified | funding |
| okx | spot (trading) | swap (trading) | funding |
| bitget | spot | swap (usdt_futures) | spot (same account) |
| gate | spot | swap (futures) | spot (same account) |
| kucoin | spot (trade) | swap (contract) | funding (main) |
| kraken | not supported | futures (cash) | funding (cash) |
| htx | spot | swap (linear) | spot (same account) |
| phemex | spot | swap | spot (same account) |

  Two wallets that are one account on that exchange (okx spot/futures, bitget/gate/htx/phemex funding/spot) return `{ok:true, noop:true}`. bybit tries classic accounts first, then the unified account.

## Telegram relay (optional)

If you prefer the signal bot to run from the VPS instead of the Worker webhook: set `BOT_TOKEN` (same bot as the Worker's `AT_BOT_TOKEN`), `TG_SECRET` (= `AT_TG_SECRET`) and `WORKER_URL` (e.g. `https://api.example.com`) in `.env`, then:

```bash
pm2 start tg-relay.js --name tg-relay
```

It deletes the bot's webhook, long-polls `getUpdates` and POSTs each update to `WORKER_URL/api/apitrade/tg` with the `x-telegram-bot-api-secret-token` header. Use **either** the relay **or** the Worker webhook, never both (the relay removes the webhook; "Connect Telegram" in the admin sets it again). Needs Node 18+, no npm packages.
