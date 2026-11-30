# NovaTrade: instructions for Claude Code

This folder is the NovaTrade app (website + Cloudflare Worker backend + Android WebView app).

When the owner asks to set it up, deploy it, or move it to a domain, follow `SETUP.md` step by step:

1. Run `npm install`.
2. Make sure Cloudflare login works. Use `npx wrangler whoami`; if that fails, ask the owner to run `npx wrangler login` or to give an API token through a secure method (never in chat or in files).
3. Run `node scripts/cf.js setup <worker-name>` (ask the owner for the name; default `novatrade`).
4. Ask the owner to sign up on the printed URL, then run `node scripts/cf.js admin <their email>`.
5. Optional steps, only when asked:
   - custom domain (SETUP.md step 6)
   - GitHub auto-deploy (step 7)
   - APK (step 8)
   - AI key (step 5, entered by the owner in the admin panel)

Rules:
- Never put API keys, tokens or passwords in code, in commits or in chat. The Gemini key goes only in Admin → AI Assistant. The APK key password goes only in the GitHub secret `KEYSTORE_PASS`.
- Keep `npm test` passing (122 smoke tests, Playwright) after code changes. `npm run build` must succeed.
- After changing files under `js/` or `css/`, bump `?v=` in `index.html` and the cache names in `sw.js`.
- Deploy with `node scripts/cf.js deploy`, or push to `main` if GitHub auto-deploy is connected.
