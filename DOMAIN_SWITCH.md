# Moving the site to a new domain

One file decides the address: `domain.json` in the repo root (on `main`).

```json
{"domain":"example.com","hosts":{"app":"app","api":"api","admin":"admin"},"fallback":"https://novatrade.domainpersonal.workers.dev/"}
```

What the hosts do:
- `example.com` = landing page (logged-in visitors are sent on to the app)
- `app.example.com` = the web app and `/api/*`
- `api.example.com` = `/api/*` only (CORS allows only these hosts)
- `admin.example.com` = same app, never indexed. Rename `hosts.admin` to something non-obvious and do not link it anywhere public.
- `www.` redirects to the main domain, the old `*.workers.dev` address redirects to the app host (its `/api` keeps working for old Android apps).

## Steps
1. Add the new domain to Cloudflare in the SAME account (Websites -> Add a domain, change the name servers at the registrar). Wait until it is Active.
2. Edit `domain.json` on `main` (domain, and host names if wanted). Commit and push.
3. Start the Cloudflare build (CLAUDE.md deploy step 4). The build copies `domain.json` into the site and rewrites the generated block in `wrangler.toml` (routes + variables); `wrangler deploy` then creates the custom domains and DNS records by itself. Do not edit the block between `# >>> domains` and `# <<< domains` by hand.
4. In the Cloudflare dashboard for the new domain, once:
   - SSL/TLS -> Overview: **Full (strict)**
   - SSL/TLS -> Edge Certificates: **Always Use HTTPS** on, **Minimum TLS Version 1.2**
5. Check: `https://example.com` (landing), `https://app.example.com` (app), `https://example.com/domain.json`.

## Android app
The APK reads `domain.json` from GitHub (`main`, raw file, HTTPS only) at every start. A changed address is saved and used from the next start (immediately if the page failed to load). If the saved address does not load, the app goes back to its built-in address (`siteUrl` in `android/app.properties`), then to the old workers.dev address. So no new APK is needed for a domain move. Change `siteUrl` in `android/app.properties` at some point so new installs start on the new domain.

## Fallback and old domain
- `fallback` in `domain.json` is the workers.dev address; it stays on and redirects to the app host.
- The old custom domain (if any) can stay attached for a while; add a Cloudflare redirect rule from it to the new app host if you want users moved.
- After the move, update Terms/Privacy business details and any links you shared.
