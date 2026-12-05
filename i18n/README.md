# App translations (user side only)

The code is written in English only. `js/i18n.js` swaps visible English text for the chosen language at runtime.
The admin panel and the landing page are never translated. Live data (news, coin and company names, chat) stays as it is.

Files:
- `<lang>.json`: `{ "English text": "translation" }`. Keys are the English text with spaces collapsed.
  Numbers and trading pairs become `{0}`, `{1}` ... (`"Open {0}"` matches "Open BTC/USDT").
- `_keys.json`: every English string the app shows (made by `node scripts/i18n.js extract`).

## When the owner asks to update all languages
1. `npm run build`
2. `node scripts/i18n.js extract` (code scan + crawl of every page)
3. `node scripts/i18n.js missing` (writes `i18n/_missing/<lang>.json`, prints counts)
4. Translate each missing list with the style rules below, then `node scripts/i18n.js merge <lang> <file.json>`
5. `node scripts/i18n.js check` must print `ok`
6. Bump `VER` in `js/i18n.js` so phones load the new dictionaries.

## Style rules (Binance-style exchange wording)
- Use the exact words Binance's own app uses in that language (Spot, Futures, Funding wallet, Transfer, Deposit, Withdraw, Take profit / Stop loss, Liquidation price, Margin, Leverage, Order, Position, PnL...).
- Short UI text: buttons and tabs as short as Binance's.
- Keep unchanged: NovaTrade, tickers (BTC, USDT, BTC/USDT), {0}-style placeholders, numbers, emoji, `%`, `x`, `lot`, `pips`.
- Hinglish: Roman script, Hindi grammar with English trading words, polite "aap" form.
