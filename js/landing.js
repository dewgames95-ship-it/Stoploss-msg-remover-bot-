/* v8.4 Landing page (#/welcome). Not linked from the app yet: the owner reviews it first.
   Look: the app's own tokens (60 % background, 30 % surfaces / text, 10 % brand blue; green / red only for market moves), no emoji.
   Data: live prices from the app's market feed (window.M); a standalone preview passes window.LP_SEED instead and prices are simulated.
   SAMPLE content to replace before launch: STATS and REVIEWS below (SAMPLE_NOTE shows a small "sample" line while true).
   Company details come from Admin -> Branding -> Legal details; empty fields are hidden. */
(function(){
const {esc, ic} = U;
const SAMPLE_NOTE = true;
const STATS = {traders: 1284500, volume: 2470000000, rating: 4.8, reviews: 2318};
const REVIEWS = [
  ["Arjun M.", "India", 5, "The Demo account helped me learn futures without risking real money. Charts are smooth and fast."],
  ["Sofia R.", "Brazil", 5, "Money Game is fun. Manual Drive against other players is my favourite part."],
  ["Daniel K.", "United Kingdom", 4, "Gold CFD spreads are tight and the lot buttons make orders quick. I would like more indices."],
  ["Mei L.", "Singapore", 5, "AI Copy is simple: pick an AI trader, set the amount, done. I like the live profit and loss."],
  ["Ahmed S.", "UAE", 5, "The AI assistant answered my questions in Arabic. Very helpful for a beginner."],
  ["Rahul P.", "India", 5, "Prediction markets are a fresh idea. Yes and No prices make it easy to understand."],
  ["Lucas B.", "Germany", 4, "Clean app, fast charts and a Fund Password on every withdrawal. It feels professional."],
  ["Ana G.", "Mexico", 5, "Up / Down with 30 second trades is perfect for quick practice sessions."]
];
/* language list comes from js/i18n.js (20 languages). Picking one sets the APP language; this page itself stays English for now. */
const LANGS = (window.I18N && I18N.LANGS) || window.LP_LANGS || [["en", "us", "English", "English"]];
const langNow = () => { try { return (window.I18N && I18N.lang) || localStorage.getItem("nt.lang") || "en"; } catch (e) { return "en"; } };
const lcode = c => c === "zh-TW" ? "TW" : c.split("-")[0].toUpperCase();
const flag = (cc, n) => `<img class="lp-flag" src="assets/flags/l/${cc}.svg" alt="" width="${n}" height="${Math.round(n * .75)}" loading="lazy" decoding="async">`;
const langRow = (l, cur) => `<button type="button" role="menuitemradio" aria-checked="${l[0] === cur}" class="${l[0] === cur ? "on" : ""}" data-pick="${l[0]}">${flag(l[1], 22)}<span><b${l[4] ? ' dir="rtl"' : ""}>${esc(l[2])}</b><small>${esc(l[3])}</small></span>${ic("check", 15)}</button>`;

const app = () => (window.CONFIG && CONFIG.APP_NAME) || "NovaTrade";
const nf = (v, o) => { try { return new Intl.NumberFormat("en-US", o).format(v); } catch { return String(v); } };
const compact = v => nf(v, {notation: "compact", maximumFractionDigits: v >= 1e9 ? 2 : 1});
const isDark = () => document.documentElement.dataset.theme === "dark";
const legal = () => { try { return window.LEGAL ? LEGAL.get() : (window.LP_LEGAL || {}); } catch { return {}; } };
const has = v => String(v || "").trim() !== "";

/* ---------- markets: live feed in the app, simulated in a standalone preview ---------- */
const BOARD = {crypto: ["BTCUSDT", "ETHUSDT", "SOLUSDT", "BNBUSDT", "XRPUSDT", "DOGEUSDT"], forex: ["EURUSD", "GBPUSD", "USDJPY", "AUDUSD", "USDCAD", "USDCHF"], more: ["XAUUSD", "XAGUSD", "US500", "US30", "USOIL", "UKOIL"]};
const NAMES = {BTCUSDT: ["BTC/USDT", "Bitcoin"], ETHUSDT: ["ETH/USDT", "Ethereum"], SOLUSDT: ["SOL/USDT", "Solana"], BNBUSDT: ["BNB/USDT", "BNB"], XRPUSDT: ["XRP/USDT", "XRP"], DOGEUSDT: ["DOGE/USDT", "Dogecoin"],
  EURUSD: ["EUR/USD", "Euro / US Dollar"], GBPUSD: ["GBP/USD", "Pound / US Dollar"], USDJPY: ["USD/JPY", "US Dollar / Yen"], AUDUSD: ["AUD/USD", "Aussie / US Dollar"], USDCAD: ["USD/CAD", "US Dollar / Loonie"], USDCHF: ["USD/CHF", "US Dollar / Franc"],
  XAUUSD: ["XAU/USD", "Gold"], XAGUSD: ["XAG/USD", "Silver"], US500: ["US500", "S&P 500 index"], US30: ["US30", "Dow Jones index"], USOIL: ["USOIL", "WTI crude oil"], UKOIL: ["UKOIL", "Brent crude oil"]};
const SIM = {};
function quote(s){
  if (window.M && M.get){ const p = M.get(s); if (p && p.price != null) return {px: M.fmtPx ? M.fmtPx(p) : nf(p.price), v: +p.price, chg: p.chg != null ? +p.chg : null}; }
  const q = SIM[s]; return q ? {px: nf(q.v, {minimumFractionDigits: q.dp, maximumFractionDigits: q.dp}), v: q.v, chg: q.chg} : {px: "--", v: null, chg: null};
}
const COIN = {BTCUSDT: "btc", ETHUSDT: "eth", SOLUSDT: "sol", BNBUSDT: "bnb", XRPUSDT: "xrp", DOGEUSDT: "doge"};   /* bundled logos, no network needed */
function icon(s, n){
  if (COIN[s]) return `<img class="lp-coin" src="assets/coins/${COIN[s]}.svg" alt="" width="${n}" height="${n}" loading="lazy" decoding="async">`;
  try { if (window.UI && UI.pairIcon && window.M){ const p = M.get(s); if (p) return UI.pairIcon(p, n); } } catch {}
  const h = (window.LP_ICONS || {})[s]; if (h) return h.replace(/\{n\}/g, n);
  return `<span class="lp-mono" style="width:${n}px;height:${n}px">${esc((NAMES[s] || [s])[0][0])}</span>`;
}
const routeOf = s => BOARD.crypto.includes(s) ? "futures" : "cfd";
const chgTxt = c => c == null ? "" : (c >= 0 ? "+" : "") + c.toFixed(2) + "%";

/* ---------- static content ---------- */
const GO = [["markets", "Markets", "nmkt"], ["spot", "Spot", "swap"], ["futures", "Perpetual", "nfut"], ["trade", "Up / Down", "ntrade"], ["options", "Options", "target"], ["cfd", "CFD", "candle"],
  ["predict", "Prediction", "predict"], ["racer", "Money Game", "car"], ["copy", "AI Copy", "bot"], ["earn", "Earn", "earn"], ["rewards", "Rewards", "gift"], ["apitrade", "API Trade", "auto"]];
const GOD = {markets: "380+ live pairs", spot: "Buy and sell coins", futures: "Up to 125x", trade: "From 30 seconds", options: "Calls and puts", cfd: "Forex, gold, indices", predict: "Yes or No shares", racer: "Race and win", copy: "AI traders", earn: "Daily rewards", rewards: "Check-in and tasks", apitrade: "Signal trading"};
/* product showcase: one big phone, tabs auto-advance */
const SHOW = [
  ["trade", "Up / Down", "ntrade", "Call the next move in 30 seconds", "Pick Up or Down, choose an expiry and watch the live chart count down to your result.", [["92%", "Payout on a win"], ["30s", "Shortest expiry"], ["0", "Hidden fees"]], "Place a practice trade"],
  ["copy", "AI Copy", "bot", "Let AI traders work for you", "Choose an AI trader by its track record, set your amount and keep full control. Stop any time.", [["1 tap", "To start copying"], ["Live", "Profit and loss"], ["Yours", "Stop-loss and take-profit"]], "Browse AI traders"],
  ["predict", "Prediction", "predict", "Trade on real-world outcomes", "Buy Yes or No on prices, economy and sport. Prices move with the crowd and you can sell before the result.", [["Yes / No", "Simple shares"], ["Early", "Sell to lock in profit"], ["Weekly", "Leaderboard"]], "Explore predictions"],
  ["racer", "Money Game", "car", "Race, bet and win in seconds", "Bet on a car or take the wheel in Manual Drive and race other real players live.", [["2.5x", "Top payout"], ["Live", "Real players"], ["Server", "Decides every result"]], "Start a race"],
  ["cfd", "CFD", "candle", "Forex, gold and indices", "Trade the world's biggest markets with tight spreads, leverage up to 1:1000 and stop-loss right on the chart.", [["1:1000", "Max leverage"], ["0.01", "Smallest lot"], ["TP / SL", "On the chart"]], "Open the CFD desk"],
  ["earn", "Earn", "earn", "Put idle coins to work", "Flexible and locked savings that pay rewards every day, right inside your account.", [["Daily", "Rewards paid"], ["Flexible", "Or locked terms"], ["Any time", "Redeem flexible"]], "See savings plans"]];
const FAQ = [["Is it free to start?", "Yes. Every account comes with a Demo account holding 10,000 USDT for practice. No card is needed."],
  ["What is the difference between Demo and Real?", "Demo uses virtual money. Real uses the USDT you deposit. You can switch between them at any time."],
  ["How do I deposit?", "Open Assets, tap Deposit and send USDT to your own deposit address. The supported networks are listed there."],
  ["How do withdrawals work?", "Request a withdrawal in Assets and our team processes it. A 24 hour pause applies after any security change."],
  ["How does Money Game work?", "Pick a car and place a bet. If your car wins, you receive the payout. In Manual Drive you race other players."],
  ["What is AI Copy Trading?", "Choose an AI trader and an amount. Your copy follows that trader's results until you stop it."],
  ["Is my account secure?", "Set a 6-digit Fund Password and save your backup keys in Security. Real trades and balances are checked on our server."],
  ["Is there an Android app?", "Yes. Download the app from this page. It updates itself."]];
const NAV = [["lp-markets", "Markets", "nmkt", "Live prices"], ["lp-products", "Products", "grid", "12 ways to trade"], ["lp-security", "Security", "shield", "How we protect you"], ["lp-faq", "FAQ", "chat", "Quick answers"], ["lp-about", "About", "info", "Company and contact"]];

const logo = n => `<img src="favicon.svg" alt="" width="${n}" height="${n}" class="lp-logo">`;
const STAR = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.8l2.85 5.78 6.38.93-4.62 4.5 1.09 6.35L12 17.36l-5.7 3 1.09-6.35-4.62-4.5 6.38-.93z"/></svg>`;
const stars = n => `<span class="lp-stars" role="img" aria-label="${n} out of 5">${[1, 2, 3, 4, 5].map(i => `<i class="${i <= n ? "on" : ""}">${STAR}</i>`).join("")}</span>`;
const shot = (k, alt, cls) => `<div class="lp-phone${cls ? " " + cls : ""}"><img class="l" src="assets/landing/${k}-light.webp" alt="${esc(alt)}" loading="lazy" decoding="async" width="360" height="760"><img class="d" src="assets/landing/${k}-dark.webp" alt="${esc(alt)}" loading="lazy" decoding="async" width="360" height="760"></div>`;
const head = (h, p) => `<div class="lp-head"><h2>${esc(h)}</h2>${p ? `<p>${esc(p)}</p>` : ""}</div>`;
const note = t => SAMPLE_NOTE ? `<p class="lp-sample">${ic("info", 13)}${esc(t)}</p>` : "";
const btn = (cls, attrs, label, i) => { const a = attrs.startsWith("href"); return `<${a ? "a" : 'button type="button"'} class="lp-btn ${cls}" ${attrs}><span>${label}</span>${i ? ic(i, 16) : ""}</${a ? "a" : "button"}>`; };

function boardRows(tab){
  return BOARD[tab].map(s => { const q = quote(s), n = NAMES[s] || [s, ""], c = q.chg;
    return `<div class="lp-row" role="row" data-q="${s}" data-go="${routeOf(s)}"><span class="lp-mk" role="cell">${icon(s, 30)}<span><b>${esc(n[0])}</b><small>${esc(n[1])}</small></span></span>
      <span class="lp-px num" role="cell" data-px>${esc(q.px)}</span><span class="lp-ch num ${c == null ? "" : c >= 0 ? "up" : "down"}" role="cell" data-ch>${chgTxt(c)}</span>
      <span class="lp-ra" role="cell"><button type="button" class="lp-btn glass xs" data-go="${routeOf(s)}"><span>Trade</span></button></span></div>`; }).join("");
}

function html(){
  const L = legal(), y = new Date().getFullYear(), biz = String(L.business || app()).replace(/\.+$/, "");
  const tel = String(L.phone || "").replace(/[^\d+]/g, "");
  const co = [["Company", L.business], ["Registration no.", L.regno], ["Licence", L.licence], ["Address", [L.address, L.city, L.country].filter(has).join(", ")],
    ["Email", has(L.email) ? `<a href="mailto:${esc(L.email)}">${esc(L.email)}</a>` : "", 1], ["Phone", has(L.phone) ? `<a href="tel:${esc(tel)}">${esc(L.phone)}</a>` : "", 1]].filter(r => has(r[1]));
  const q0 = quote("BTCUSDT");
  return `<div class="lp">
  <header class="lp-top"><div class="lp-bar">
    <button type="button" class="lp-brand" data-top aria-label="${esc(app())}, back to top">${logo(30)}<b>${esc(app())}</b></button>
    <nav class="lp-nav" aria-label="Sections">${NAV.map(([id, n]) => `<button type="button" data-to="${id}">${esc(n)}</button>`).join("")}</nav>
    <div class="lp-tr">${btn("ghost sm lp-dk", 'href="#/login"', "Log in")}${btn("pri sm lp-dk", 'href="#/register"', "Sign up")}
      <div class="lp-lw"><button type="button" class="lp-ib lp-lng" data-lang aria-haspopup="true" aria-expanded="false" aria-label="App language"><span data-lflag>${flag((LANGS.find(l => l[0] === langNow()) || LANGS[0])[1], 20)}</span><b data-lcode>${esc(lcode(langNow()))}</b>${ic("chev", 14)}</button>
        <div class="lp-pop" data-langpop role="menu" aria-label="App language" hidden><div class="lp-poph"><b>App language</b><small>The app opens in the language you pick</small></div><div class="lp-pl">${LANGS.map(l => langRow(l, langNow())).join("")}</div></div></div>
      <button type="button" class="lp-ib" data-lpt aria-label="Switch theme">${ic(isDark() ? "sun" : "moon", 18)}</button>
      <button type="button" class="lp-ib lp-mb" data-menu aria-label="Open menu" aria-expanded="false">${ic("menu", 20)}</button></div></div></header>

  <div class="lp-drawer" data-drawer hidden><div class="lp-dsc" data-dclose></div><aside class="lp-dp" role="dialog" aria-modal="true" aria-label="Menu">
    <div class="lp-dh"><span class="lp-brand">${logo(26)}<b>${esc(app())}</b></span><button type="button" class="lp-ib" data-dclose aria-label="Close menu">${ic("close", 18)}</button></div>
    <div class="lp-dn">${NAV.map(([id, n, i, d]) => `<button type="button" class="lp-dl" data-to="${id}"><span class="lp-di">${ic(i, 19)}</span><span class="lp-dt"><b>${esc(n)}</b><small>${esc(d)}</small></span>${ic("chev", 16)}</button>`).join("")}</div>
    <div class="lp-dc">${btn("pri lg", 'href="#/register"', "Create free account")}${btn("glass lg", 'href="#/login"', "Log in")}
      <button type="button" class="lp-demo" data-go="home"><span class="lp-di">${ic("play", 18)}</span><span class="lp-dt"><b>Try Demo first</b><small>10,000 USDT practice funds, no sign-up</small></span>${ic("chev", 16)}</button></div>
    <p class="lp-dfoot">${ic("shield", 14)}Server-verified trades and 2FA security</p></aside></div>

  <section class="lp-hero"><div class="lp-hc">
      <h1 class="lp-up" style="--d:0">Trade crypto, forex and gold in one app</h1>
      <p class="lp-sub lp-up" style="--d:1">Live prices, pro charts and orders in one tap. Practise risk-free with 10,000 USDT in Demo, then switch to Real when you feel ready.</p>
      <div class="lp-cta lp-up" style="--d:2">${btn("pri lg", 'href="#/register"', "Sign up")}${btn("glass lg", 'href="#/login"', "Log in")}</div>
      <button type="button" class="lp-link lp-up" style="--d:3" data-go="home">Try Demo without an account${ic("chev", 15)}</button>
      <ul class="lp-trust lp-up" style="--d:4"><li>${ic("shield", 16)}Server-verified trades</li><li>${ic("lock", 16)}2FA on login and withdrawals</li><li>${ic("chat", 16)}24/7 AI support</li></ul>
    </div>
    <div class="lp-hv lp-up" style="--d:2"><div class="lp-cl">${shot("trade", "Up / Down screen", "s l")}${shot("racer", "Money Game screen", "s r")}${shot("home", app() + " home screen", "c")}</div>
      <div class="lp-glass lp-tick" data-q="BTCUSDT"><div class="lp-th">${icon("BTCUSDT", 26)}<span><b>BTC/USDT</b><small><i class="lp-live"></i>Live price</small></span></div>
        <b class="lp-tp num" data-px>${esc(q0.px)}</b><span class="lp-ch num ${q0.chg == null ? "" : q0.chg >= 0 ? "up" : "down"}" data-ch>${chgTxt(q0.chg)}</span><svg class="lp-spark" viewBox="0 0 120 34" preserveAspectRatio="none" aria-hidden="true"><path data-area d="M0,34 L120,34 Z"/><polyline data-line points="0,17 120,17"/></svg></div>
    </div></section>

  <div class="lp-tape" aria-label="Live prices"><div class="lp-tt">${[0, 1].map(k => `<div class="lp-tg"${k ? ' aria-hidden="true"' : ""}>${[...BOARD.crypto, ...BOARD.forex, ...BOARD.more].map(s => `<button type="button" class="lp-ti" data-q="${s}" data-go="${routeOf(s)}"${k ? ' tabindex="-1"' : ""}>${icon(s, 18)}<b>${esc((NAMES[s] || [s])[0])}</b><span class="num" data-px></span><span class="num lp-ch" data-ch></span></button>`).join("")}</div>`).join("")}</div></div>

  <section class="lp-sec lp-stats" aria-label="Key figures"><div class="lp-sg">
    ${[["traders", STATS.traders, "Registered traders"], ["vol", STATS.volume, "24h trading volume"], ["mk", 0, "Markets"], ["lev", 125, "Max leverage on Perp"]].map(([k, v, l], i) => `<div class="lp-stat lp-in" style="--d:${i}"><b class="num" data-cnt="${k}" data-v="${v}">0</b><span>${esc(l)}</span></div>`).join("")}</div>${note("Sample figures. Replace them with your real numbers before launch.")}</section>

  <section class="lp-sec" id="lp-markets">${head("Live markets", "Real prices from global markets, updated every second. Tap any market to trade it in Demo.")}
    <div class="lp-board lp-in"><div class="lp-tabs" role="tablist" aria-label="Market type">${[["crypto", "Crypto"], ["forex", "Forex"], ["more", "Metals and indices"]].map(([k, n], i) => `<button type="button" role="tab" aria-selected="${i ? "false" : "true"}" data-tab="${k}">${esc(n)}</button>`).join("")}</div>
      <div class="lp-tbl" role="table" aria-label="Live prices"><div class="lp-row lp-rh" role="row"><span role="columnheader">Market</span><span role="columnheader">Last price</span><span role="columnheader">24h change</span><span role="columnheader"><span class="lp-vh">Action</span></span></div><div data-rows>${boardRows("crypto")}</div></div>
      <button type="button" class="lp-link" data-go="markets">See all markets${ic("chev", 15)}</button></div></section>

  <section class="lp-sec" id="lp-products">${head("Twelve ways to trade, one account", "Every product works in Demo, so you can learn each one before you put real money in.")}
    <div class="lp-go">${GO.map(([r, n, i], k) => `<button type="button" class="lp-gb lp-in" style="--d:${k % 6}" data-go="${r}"><span class="lp-gi">${ic(i, 21)}</span><b>${esc(n)}</b><small>${esc(GOD[r] || "")}</small><span class="lp-ga">${ic("chev", 15)}</span></button>`).join("")}</div></section>

  <section class="lp-sec lp-show" id="lp-tour"><div class="lp-head"><span class="lp-eye">Inside the app</span><h2>See it before you sign up</h2><p>Real screens from the app. Pick a product, or let the tour play.</p></div>
    <div class="lp-sw lp-in" data-show>
      <div class="lp-sl" role="tablist" aria-label="Products">${SHOW.map(([r, n, i, h], k) => `<button type="button" role="tab" class="lp-st" id="lp-st${k}" aria-controls="lp-sp${k}" aria-selected="${k ? "false" : "true"}" data-st="${k}"><span class="lp-sti">${ic(i, 18)}</span><span class="lp-stt"><b>${esc(n)}</b><small>${esc(h)}</small></span><i class="lp-sbar" aria-hidden="true"><i></i></i></button>`).join("")}</div>
      <div class="lp-stg" data-stage>${SHOW.map(([r, n], k) => shot(r, n + " screen", k ? "" : "on")).join("")}</div>
      <div class="lp-sps">${SHOW.map(([r, n, i, h, s, f, cta], k) => `<div class="lp-sp" role="tabpanel" id="lp-sp${k}" aria-labelledby="lp-st${k}"${k ? " hidden" : ""}><span class="lp-tag">${ic(i, 15)}${esc(n)}</span><h3>${esc(h)}</h3><p>${esc(s)}</p>
        <dl class="lp-facts">${f.map(([v, l]) => `<div><dt class="num">${esc(v)}</dt><dd>${esc(l)}</dd></div>`).join("")}</dl>${btn("pri", `data-go="${r}"`, cta, "chev")}</div>`).join("")}</div>
    </div></section>

  <section class="lp-sec" id="lp-security"><div class="lp-head"><span class="lp-eye">Safety and tools</span><h2>Built for real money</h2><p>Every safeguard runs on our server, so nobody can get around it from a phone or a browser.</p></div>
    <div class="lp-bento">
      <article class="lp-bc w2 lp-in" style="--d:0"><div class="lp-bt"><span class="lp-bi">${ic("shield", 17)}</span><h3>Every Real trade is checked on our server</h3><p>Balances, results and payouts are decided by the server, never by your device.</p></div>
        <div class="lp-log" aria-hidden="true">${[["BTC/USDT", "Up", "25.00"], ["XAU/USD", "Buy", "0.10 lot"], ["ETH/USDT", "Long 20x", "150.00"]].map(([m, d, a], k) => `<div style="--k:${k}"><b>${m}</b><span>${d}</span><span class="num">${a}</span><em>${ic("check", 13)}Verified</em></div>`).join("")}</div></article>
      <article class="lp-bc lp-in" style="--d:1"><div class="lp-bt"><span class="lp-bi">${ic("lock", 17)}</span><h3>Fund Password</h3><p>A separate 6-digit password protects every withdrawal.</p></div>
        <div class="lp-otp" aria-hidden="true">${"482913".split("").map((d, k) => `<span${k === 3 ? ' class="gap"' : ""}>${d}</span>`).join("")}</div></article>
      <article class="lp-bc lp-in" style="--d:2"><div class="lp-bt"><span class="lp-bi">${ic("clock", 17)}</span><h3>24 hour withdrawal pause</h3><p>After any security change, withdrawals wait a day.</p></div>
        <div class="lp-ringw" aria-hidden="true"><svg viewBox="0 0 80 80"><circle cx="40" cy="40" r="34"/><circle class="v" cx="40" cy="40" r="34" pathLength="100"/></svg><b class="num">24h</b></div></article>
      <article class="lp-bc lp-in" style="--d:0"><div class="lp-bt"><span class="lp-bi">${ic("vault", 17)}</span><h3>Encrypted wallet keys</h3><p>Deposit keys are stored encrypted on the server.</p></div>
        <div class="lp-key num" aria-hidden="true"><span>0x7f3a</span><i></i><i></i><i></i><i></i><span>9c21</span></div></article>
      <article class="lp-bc w2 lp-in" style="--d:1"><div class="lp-bt"><span class="lp-bi">${ic("chat", 17)}</span><h3>An AI assistant that speaks your language</h3><p>Ask anything about the app, any time of day.</p></div>
        <div class="lp-chat" aria-hidden="true"><p class="me">How do I set a stop-loss?</p><p class="ai">Open your position, tap TP / SL and drag the red line on the chart to your price.</p><div class="lp-langs"><span>English</span><span>Hindi</span><span>Español</span><span>العربية</span><span>+11</span></div></div></article>
      <article class="lp-bc lp-in" style="--d:2"><div class="lp-bt"><span class="lp-bi">${ic("ring", 17)}</span><h3>Price alerts</h3><p>A ping the moment your price hits.</p></div>
        <div class="lp-ntf" aria-hidden="true">${icon("BTCUSDT", 28)}<span><b>BTC/USDT crossed your price</b><small>Price alert</small></span><em>now</em></div></article>
      <article class="lp-bc lp-in" style="--d:0"><div class="lp-bt"><span class="lp-bi">${ic("gift", 17)}</span><h3>Daily check-in</h3><p>Rewards for showing up, every day.</p></div>
        <div class="lp-days" aria-hidden="true">${[1, 2, 3, 4, 5, 6, 7].map(d => `<span class="${d < 5 ? "ok" : d === 5 ? "now" : ""}">${d < 5 ? ic("check", 12) : ""}<small>D${d}</small></span>`).join("")}</div></article>
      <article class="lp-bc lp-in" style="--d:1"><div class="lp-bt"><span class="lp-bi">${ic("users", 17)}</span><h3>Invite and earn</h3><p>Commission when friends trade.</p></div>
        <div class="lp-avs" aria-hidden="true">${["A", "R", "M", "S"].map((c, k) => `<span style="--k:${k}">${c}</span>`).join("")}<em>+ commission</em></div></article>
      <article class="lp-bc w2 lp-in" style="--d:2"><div class="lp-bt"><span class="lp-bi">${ic("swap", 17)}</span><h3>Demo and Real, one tap apart</h3><p>Learn with 10,000 USDT of practice money, then switch to Real when you are ready.</p></div>
        <div class="lp-dr" aria-hidden="true"><div class="on"><small>Demo</small><b class="num">10,000.00</b><span>USDT</span></div><div><small>Real</small><b class="num">Your funds</b><span>USDT</span></div></div></article>
    </div></section>

  <section class="lp-sec" id="lp-reviews">${head("What traders say")}
    <div class="lp-rate"><b class="num">${STATS.rating.toFixed(1)}</b>${stars(5)}<span>${nf(STATS.reviews)} reviews</span></div>
    <div class="lp-revs" data-revs tabindex="0" aria-label="Reviews, use the arrow keys to move">${REVIEWS.map(([n, c, s, t]) => `<figure class="lp-rv"><div class="lp-rvh"><span class="lp-av" aria-hidden="true">${esc(n[0])}</span><span><b>${esc(n)}</b><small>${esc(c)}</small></span>${stars(s)}</div><blockquote>${esc(t)}</blockquote></figure>`).join("")}</div>
    <div class="lp-rnav"><button type="button" class="lp-ib" data-rv="-1" aria-label="Previous review">${ic("back", 18)}</button><span class="num" data-rvn>1 / ${REVIEWS.length}</span><button type="button" class="lp-ib" data-rv="1" aria-label="Next review">${ic("chev", 18)}</button></div>
    ${note("Sample reviews. Replace them with real customer reviews before launch.")}</section>

  <section class="lp-sec lp-faqw" id="lp-faq"><div>${head("Questions and answers")}<p class="lp-help">Still need help?${has(L.email) ? ` Write to <a href="mailto:${esc(L.email)}">${esc(L.email)}</a>` : ""}</p></div>
    <div class="lp-faq">${FAQ.map(([q, a]) => `<details class="lp-q"><summary><b>${esc(q)}</b><span class="lp-pm" aria-hidden="true"></span></summary><p>${esc(a)}</p></details>`).join("")}</div></section>

  <section class="lp-sec lp-about" id="lp-about">${head("About " + app(), app() + " is a multi-market trading platform for crypto, forex, gold and indices. Practise in Demo, trade in Real, and get help from the AI assistant in your language.")}
    ${co.length ? `<dl class="lp-co">${co.map(([k, v, raw]) => `<div><dt>${esc(k)}</dt><dd>${raw ? v : esc(v)}</dd></div>`).join("")}</dl>` : ""}</section>

  <section class="lp-sec"><div class="lp-end lp-in"><div><h2>Start trading in under a minute</h2><p>Free account, no card needed. Or try Demo first and decide later.</p></div>
    <div class="lp-cta">${btn("pri lg", 'href="#/register"', "Sign up")}${btn("glass lg", 'data-go="home"', "Try Demo")}${window.IS_APP ? "" : btn("ghost lg", 'href="apk/novatrade.apk" download', "Android app", "deposit")}</div></div></section>

  <footer class="lp-foot"><div class="lp-fg">
    <div class="lp-fb"><button type="button" class="lp-brand" data-top aria-label="Back to top">${logo(26)}<b>${esc(app())}</b></button><p>Crypto, forex, gold and indices in one app. Practise in Demo, trade in Real.</p>${window.IS_APP ? "" : `<a class="lp-get" href="apk/novatrade.apk" download>${ic("phone", 20)}<span><small>Get it for</small><b>Android</b></span></a>`}</div>
    <nav aria-label="Products"><b>Products</b>${GO.slice(0, 6).map(([r, n]) => `<button type="button" data-go="${r}">${esc(n)}</button>`).join("")}</nav>
    <nav aria-label="Company"><b>Company</b>${NAV.slice(1).map(([id, n]) => `<button type="button" data-to="${id}">${esc(n)}</button>`).join("")}</nav>
    <nav aria-label="Legal"><b>Legal</b><a href="#/terms">Terms of Use</a><a href="#/privacy">Privacy Notice</a><a href="#/risk">Risk Disclosure</a></nav>
    <nav aria-label="Support"><b>Support</b>${has(L.email) ? `<a href="mailto:${esc(L.email)}">${ic("mail", 15)}${esc(L.email)}</a>` : ""}${has(L.phone) ? `<a href="tel:${esc(tel)}">${ic("phone", 15)}${esc(L.phone)}</a>` : ""}<button type="button" data-go="home">${ic("play", 15)}Open the app</button></nav></div>
    <p class="lp-risk">${ic("info", 14)}<span>Trading involves risk. Prices can move fast and you can lose money in the Real account. Only trade money you can afford to lose.</span></p>
    <div class="lp-fbot"><p class="lp-copy">© ${y} ${esc(biz)}. All rights reserved.</p><button type="button" class="lp-btn glass xs" data-top><span>Back to top</span>${ic("up", 15)}</button></div></footer></div>`;
}

Pages.welcome = () => ({title: "Trade crypto, forex and gold", html: html(), mount(r){
  document.body.classList.add("lp-mode", "no-nav"); document.documentElement.dir = "ltr";
  const md = document.querySelector('meta[name="description"]'); if (md) md.content = "Trade crypto, forex, gold and indices in one app. Live prices, pro charts, AI Copy Trading and a free 10,000 USDT Demo account.";
  const q = s => r.querySelector(s), all = s => r.querySelectorAll(s), off = [];
  const lp = q(".lp"); requestAnimationFrame(() => lp && lp.classList.add("go"));
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  /* reveal + count-up when a block scrolls into view */
  function count(el){
    let v = +el.dataset.v; const k = el.dataset.cnt;
    if (k === "mk"){ let n = 0; try { n = window.M && M.pairs ? M.pairs.size : (window.LP_SEED ? LP_SEED.markets : 0); } catch {} v = n >= 50 ? Math.floor(n / 10) * 10 : 380; }
    const fmt = x => k === "lev" ? Math.round(x) + "x" : k === "vol" ? "$" + compact(x) : compact(x) + "+";
    if (reduce){ el.textContent = fmt(v); return; }
    const t0 = performance.now(); const step = now => { const t = Math.min(1, (now - t0) / 1300), e = 1 - Math.pow(1 - t, 3); el.textContent = fmt(v * e); if (t < 1 && el.isConnected) requestAnimationFrame(step); }; requestAnimationFrame(step);
  }
  const io = "IntersectionObserver" in window && !reduce ? new IntersectionObserver(es => es.forEach(e => { if (!e.isIntersecting) return; e.target.classList.add("on"); io.unobserve(e.target); e.target.querySelectorAll("[data-cnt]").forEach(count); }), {rootMargin: "0px 0px -6% 0px", threshold: .1}) : null;
  all(".lp-in").forEach(el => { if (io) io.observe(el); else { el.classList.add("on"); el.querySelectorAll("[data-cnt]").forEach(count); } });
  /* prices: live feed (app) or a gentle random walk (preview) */
  const seed = window.LP_SEED && LP_SEED.q; if (seed && !window.M) Object.keys(seed).forEach(s => { SIM[s] = Object.assign({}, seed[s]); });
  const hist = []; let last = {};
  const spark = () => { const el = q(".lp-spark"); if (!el || hist.length < 2) return; const lo = Math.min(...hist), hi = Math.max(...hist), d = hi - lo || 1;
    const pts = hist.map((v, i) => `${(i / (hist.length - 1) * 120).toFixed(1)},${(31 - (v - lo) / d * 27).toFixed(1)}`); el.querySelector("[data-line]").setAttribute("points", pts.join(" ")); el.querySelector("[data-area]").setAttribute("d", `M0,34 L${pts.join(" L")} L120,34 Z`); };
  const walk = () => Object.keys(SIM).forEach(s => { const x = SIM[s]; if (Math.random() < .6){ const m = x.v * (Math.random() - .5) * x.vol; x.v = Math.max(x.v * .5, x.v + m); x.chg += m / x.v * 100; } });
  const paint = () => {
    if (!window.M) walk();
    all("[data-q]").forEach((el, n) => { const s = el.dataset.q, d = quote(s), p = el.querySelector("[data-px]"), c = el.querySelector("[data-ch]"), k = s + n;
      if (p && p.textContent !== d.px){ const was = last[k]; p.textContent = d.px; if (was != null && d.v != null && d.v !== was){ p.classList.remove("fu", "fd"); void p.offsetWidth; p.classList.add(d.v > was ? "fu" : "fd"); } }
      last[k] = d.v;
      if (c){ c.textContent = chgTxt(d.chg); c.classList.toggle("up", d.chg != null && d.chg >= 0); c.classList.toggle("down", d.chg != null && d.chg < 0); } });
    const b = quote("BTCUSDT").v; if (b != null){ hist.push(b); if (hist.length > 40) hist.shift(); spark(); }
  };
  if (seed && !window.M && SIM.BTCUSDT){ const x = SIM.BTCUSDT, v0 = x.v; for (let i = 0; i < 30; i++){ x.v += x.v * (Math.random() - .48) * x.vol; hist.push(x.v); } x.v = v0; hist.push(v0); }
  paint(); const pt = setInterval(paint, 1200); off.push(() => clearInterval(pt));
  /* market tabs */
  const rows = q("[data-rows]");
  all("[data-tab]").forEach(t => t.addEventListener("click", () => { all("[data-tab]").forEach(x => x.setAttribute("aria-selected", x === t ? "true" : "false")); rows.innerHTML = boardRows(t.dataset.tab); last = {}; paint(); }));
  /* guest: Demo account, then the product */
  const go = route => { U.buzz && U.buzz(10); const h = "#/" + (route || "home"); if (window.Auth && Auth.startGuest) Auth.startGuest(h); else if (window.LP_GO) LP_GO(h); else location.hash = h; };
  const drawer = q("[data-drawer]"), pop = q("[data-langpop]"), lng = q("[data-lang]"), mb = q("[data-menu]");
  const setDrawer = on => { if (drawer.hidden === !on) return; drawer.hidden = !on; mb.setAttribute("aria-expanded", on); document.body.style.overflow = on ? "hidden" : ""; if (on){ const f = drawer.querySelector(".lp-dl"); f && f.focus(); } else mb.focus({preventScroll: true}); };
  const setPop = on => { if (on === !pop.hidden) return; lng.setAttribute("aria-expanded", on);
    if (on){ pop.hidden = false; pop.classList.remove("out"); const c = pop.querySelector(".on"); if (c) c.scrollIntoView({block: "nearest"}); }
    else { pop.classList.add("out"); setTimeout(() => { if (pop.classList.contains("out")) pop.hidden = true; }, 150); } };
  /* pick an app language: haptic, tick moves, small confirmation; the landing text stays English */
  const pick = code => { const l = LANGS.find(x => x[0] === code); if (!l) return; buzz();
    pop.querySelectorAll("[data-pick]").forEach(b => { const y = b.dataset.pick === code; b.classList.toggle("on", y); b.setAttribute("aria-checked", y); });
    if (window.I18N) I18N.set(code); else { try { localStorage.setItem("nt.lang", code); } catch (e) {} }
    q("[data-lflag]").innerHTML = flag(l[1], 20); q("[data-lcode]").textContent = lcode(code);
    setTimeout(() => setPop(false), 160);
    try { if (window.U && U.toast) U.toast("App language: " + l[2], "ok"); else if (window.LP_TOAST) LP_TOAST("App language: " + l[2] + ". The app opens in this language."); } catch (e) {} };
  const scrollTo = id => { const s = r.querySelector("#" + id); if (s) s.scrollIntoView({behavior: reduce ? "auto" : "smooth", block: "start"}); };
  const setTheme = d => { if (window.App && App.setTheme){ App.setTheme(d ? "dark" : "light"); try { (U.store.s.settings || {}).theme = d ? "dark" : "light"; U.store.save(); } catch {} } else document.documentElement.dataset.theme = d ? "dark" : "light"; };
  r.addEventListener("click", e => {
    const t = e.target;
    if (!t.closest("[data-langpop]") && !t.closest("[data-lang]") && !pop.hidden) setPop(false);
    const g = t.closest("[data-go]"); if (g){ e.preventDefault(); setDrawer(false); return go(g.dataset.go); }
    const to = t.closest("[data-to]"); if (to){ const was = !drawer.hidden; setDrawer(false); return setTimeout(() => scrollTo(to.dataset.to), was ? 60 : 0); }
    if (t.closest("[data-top]")){ setDrawer(false); return window.scrollTo({top: 0, behavior: reduce ? "auto" : "smooth"}); }
    if (t.closest("[data-dclose]")) return setDrawer(false);
    if (t.closest("[data-menu]")) return setDrawer(drawer.hidden);
    const pk = t.closest("[data-pick]"); if (pk) return pick(pk.dataset.pick);
    if (t.closest("[data-lang]")){ buzz(); return setPop(pop.hidden); }
    const th = t.closest("[data-lpt]"); if (th){ const d = !isDark(); setTheme(d); th.innerHTML = ic(d ? "sun" : "moon", 18); return; }
    const rv = t.closest("[data-rv]"); if (rv){ const box = q("[data-revs]"), c = box.firstElementChild; box.scrollBy({left: +rv.dataset.rv * (c ? c.getBoundingClientRect().width + 14 : box.clientWidth), behavior: reduce ? "auto" : "smooth"}); return; }
    if (t.closest(".lp-drawer a")) setDrawer(false);
  });
  const key = e => { if (e.key === "Escape"){ setDrawer(false); setPop(false); } }; document.addEventListener("keydown", key); off.push(() => document.removeEventListener("keydown", key));
  /* button press: soft glow from the touch point */
  const buzz = () => { try { if (U.buzz) U.buzz(8); else if (navigator.vibrate) navigator.vibrate(8); } catch {} };
  r.addEventListener("pointerdown", e => { const c = e.target.closest(".lp-gb,.lp-bc,.lp-st,.lp-rv,.lp-row:not(.lp-rh),.lp-q summary,.lp-dl,.lp-demo,.lp-stat,.lp-co,.lp-tabs button");
    if (c){ const g = c.closest(".lp-q") || c; g.classList.remove("tap"); void g.offsetWidth; g.classList.add("tap"); setTimeout(() => g.classList.remove("tap"), 700); }
    if (c || e.target.closest(".lp-btn,.lp-ib,.lp-link,.lp-get")) buzz(); });
  const top = q(".lp-top"), onSc = () => top && top.classList.toggle("sc", window.scrollY > 8); addEventListener("scroll", onSc, {passive: true}); onSc(); off.push(() => removeEventListener("scroll", onSc));
  r.addEventListener("pointerdown", e => { const b = e.target.closest(".lp-btn,.lp-gb"); if (!b) return; const k = b.getBoundingClientRect(); b.style.setProperty("--rx", (e.clientX - k.left) + "px"); b.style.setProperty("--ry", (e.clientY - k.top) + "px"); b.classList.remove("rip"); void b.offsetWidth; b.classList.add("rip"); });
  /* product showcase: tabs, auto-play while visible, swipe on the phone */
  const sw = q("[data-show]");
  if (sw){
    const tabs = [...sw.querySelectorAll("[data-st]")], ph = [...sw.querySelectorAll("[data-stage] .lp-phone")], pn = [...sw.querySelectorAll(".lp-sp")];
    let cur = 0, timer = 0, seen = false, hold = false; const DUR = 6000;
    const set = (k, user) => { cur = (k + SHOW.length) % SHOW.length;
      tabs.forEach((t, i) => { t.setAttribute("aria-selected", i === cur ? "true" : "false"); t.tabIndex = i === cur ? 0 : -1; });
      ph.forEach((x, i) => x.classList.toggle("on", i === cur)); pn.forEach((x, i) => { x.hidden = i !== cur; });
      const t = tabs[cur], bar = t.parentElement; if (bar.scrollWidth > bar.clientWidth) bar.scrollTo({left: t.offsetLeft - (bar.clientWidth - t.offsetWidth) / 2, behavior: reduce ? "auto" : "smooth"});
      if (user) hold = true; run(); };
    const run = () => { clearTimeout(timer); sw.classList.remove("play"); if (reduce || hold || !seen) return; void sw.offsetWidth; sw.classList.add("play"); timer = setTimeout(() => set(cur + 1), DUR); };
    sw.style.setProperty("--dur", DUR + "ms");
    tabs.forEach((t, i) => t.addEventListener("click", () => set(i, true)));
    sw.querySelector("[role=tablist]").addEventListener("keydown", e => { const d = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0; if (!d) return; e.preventDefault(); set(cur + d, true); tabs[cur].focus(); });
    sw.addEventListener("mouseenter", () => { if (!hold){ clearTimeout(timer); sw.classList.remove("play"); } }); sw.addEventListener("mouseleave", () => { if (!hold) run(); });
    let x0 = null; const stg = sw.querySelector("[data-stage]");
    stg.addEventListener("pointerdown", e => { x0 = e.clientX; }); stg.addEventListener("pointerup", e => { if (x0 == null) return; const dx = e.clientX - x0; x0 = null; if (Math.abs(dx) > 40){ buzz(); set(cur + (dx < 0 ? 1 : -1), true); } });
    if ("IntersectionObserver" in window){ const so = new IntersectionObserver(es => es.forEach(e => { seen = e.isIntersecting; run(); }), {threshold: .35}); so.observe(sw); off.push(() => so.disconnect()); } else { seen = true; run(); }
    off.push(() => clearTimeout(timer));
  }
  /* reviews counter + arrow keys */
  const box = q("[data-revs]"), cn = q("[data-rvn]");
  if (box){
    box.addEventListener("scroll", () => { const c = box.firstElementChild; if (!c) return; const i = Math.round(box.scrollLeft / (c.getBoundingClientRect().width + 14)); cn.textContent = `${Math.min(REVIEWS.length, i + 1)} / ${REVIEWS.length}`; }, {passive: true});
    box.addEventListener("keydown", e => { if (e.key === "ArrowRight" || e.key === "ArrowLeft"){ e.preventDefault(); q(`[data-rv="${e.key === "ArrowRight" ? 1 : -1}"]`).click(); } });
  }
  this._off = off; this._io = io;
}, unmount(){ document.body.classList.remove("lp-mode"); try { document.documentElement.dir = window.I18N ? I18N.dir() : "ltr"; } catch (e) {} document.body.style.overflow = ""; (this._off || []).forEach(f => f()); try { this._io && this._io.disconnect(); } catch {} }});
Pages.landing = Pages.welcome;
})();
