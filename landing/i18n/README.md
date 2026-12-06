# Landing page languages

`en.js` is the master list of every text on the landing page (one key per text). Other languages are separate files with the same keys.

## How keys work
- HTML: `data-t="key"` sets the text, `data-t-html="key"` sets HTML (only when the text has `<b>`), `data-t-aria` / `data-t-alt` / `data-t-title` / `data-t-ph` set `aria-label` / `alt` / `title` / `placeholder`.
- JS: `NTT("key", {n: 3})` gives the text, `NTT.h(...)` the same HTML-escaped (for `innerHTML`). `{n}` style placeholders are filled from the second argument and must stay in every translation.
- Missing keys fall back to English. Brand names (NovaTrade), tickers, numbers and prices are not keys.
- The legal page bodies (`legal-data.js`) stay English; only their titles are keys (`legal.terms`, `legal.privacy`, `legal.risk`).
- Arabic and Urdu (`ar`, `ur`) switch the page to right-to-left (`landing/rtl.css`). Phones, charts and numbers stay left-to-right.

## Add a language
1. Copy `en.js` to `<code>.js` (codes: en, hi-en, zh-CN, zh-TW, es, pt-BR, ru, uk, tr, vi, id, th, ko, ja, fr, de, ar, ur, bn, fil, same as the app).
2. First line: `window.NTL=window.NTL||{};NTL["<code>"]={` (same format as `en.js`), then translate every value. Keep `{placeholders}` and HTML tags exactly as in English.
3. `node scripts/lp-i18n.js check` must say ok (it lists missing / extra keys and changed placeholders or tags).
4. The file is loaded on demand when a visitor picks the language (no change to `index.html`). It is copied to `dist/landing/i18n/` by `npm run build`.

New text on the landing page: add the key to `en.js` only, use it in the HTML or JS, then translate it in the other files.
