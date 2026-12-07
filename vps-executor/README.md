# API-Trade VPS executor

The app backend is a Cloudflare Worker. A Worker has no fixed outbound IP and some exchanges block its egress, so **all real exchange calls go through this tiny service on your VPS**, which has one fixed IP that users whitelist on their API keys.

It stores nothing. The Worker sends a signed command (with the account's key for that one call); the service runs it with `ccxt` and returns the result.

## Install (on the VPS behind your fixed IP)

```bash
cd vps-executor
npm install
EXEC_SECRET="<long random secret>" PORT=8787 BIND=127.0.0.1 node executor.js
```

Run it as a systemd service and put HTTPS in front of it (nginx/caddy) at a URL like `https://exec.yourdomain.com`. The POST path is `/exec`, and `/health` returns `{ok:true}`.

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

## Actions

`validate`, `balances`, `positions`, `order`, `close`, `transfer`, `withdraw` — each returns JSON, or `{error, code, reason}` with a code from the app's error catalog (`ip`, `sig`, `badkey`, `perm`, `geo`, `funds`, `rate`, `net`, `ex`).
