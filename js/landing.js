/* v8.4 Landing page (#/welcome): first screen for visitors who are not logged in and not browsing as guest (web + APK).
   Same theme tokens as the app (light / dark), its own language list (15 languages, text in landing-i18n.json),
   live prices from the market feed, real app screenshots in assets/landing/, and guest buttons that open any market in Demo.
   SAMPLE data you should replace with your own before launch: STATS (traders, 24h volume, rating) and REVIEWS below.
   Company, registration and licence come from Admin -> Branding -> Legal details (empty fields show as [placeholder]). */
(function(){
const {esc, ic} = U;

/* ---------- SAMPLE numbers: replace with your real numbers (or load them from your API) ---------- */
const STATS = {traders: 1284500, volume: 2470000000, rating: 4.8, reviews: 2318};
/* ---------- SAMPLE reviews: replace with real customer reviews ---------- */
const REVIEWS = [
  ["Arjun M.", "🇮🇳", "India", 5, "The Demo account helped me learn futures without risking real money. Charts are smooth and fast."],
  ["Sofia R.", "🇧🇷", "Brazil", 5, "Money Game is fun. Manual Drive against other players is my favourite."],
  ["Daniel K.", "🇬🇧", "United Kingdom", 4, "Gold CFD spreads are tight and the lot buttons make it quick. Would love more indices."],
  ["Mei L.", "🇸🇬", "Singapore", 5, "AI Copy is simple: pick an AI trader, set the amount, done. I like the live PnL."],
  ["Ahmed S.", "🇦🇪", "UAE", 5, "The AI assistant answered my questions in Arabic. Very helpful for a beginner."],
  ["Rahul P.", "🇮🇳", "India", 5, "Prediction markets are a fresh idea. Yes / No prices make it easy to understand."],
  ["Lucas B.", "🇩🇪", "Germany", 4, "Clean app, fast charts and Google Authenticator 2FA. Feels professional."],
  ["Ana G.", "🇲🇽", "Mexico", 5, "Up / Down with 30 second trades is perfect for quick practice sessions."]
];

/* ---------- languages (variants of the app language list map to these) ---------- */
const LL = [["en", "🇺🇸", "English"], ["hi-en", "🇮🇳", "Hinglish"], ["hi", "🇮🇳", "हिंदी"], ["bn", "🇧🇩", "বাংলা"], ["zh-CN", "🇨🇳", "简体中文"], ["zh-TW", "🇹🇼", "繁體中文"],
  ["es", "🇪🇸", "Español"], ["pt", "🇧🇷", "Português"], ["fr", "🇫🇷", "Français"], ["ru", "🇷🇺", "Русский"], ["uk", "🇺🇦", "Українська"], ["ar", "🇸🇦", "العربية"],
  ["vi", "🇻🇳", "Tiếng Việt"], ["id", "🇮🇩", "Bahasa Indonesia"], ["ja", "🇯🇵", "日本語"]];
const LOC = {en: "en-US", "hi-en": "en-IN", hi: "hi-IN", bn: "bn-BD", "zh-CN": "zh-CN", "zh-TW": "zh-TW", es: "es-ES", pt: "pt-BR", fr: "fr-FR", ru: "ru-RU", uk: "uk-UA", ar: "ar", vi: "vi-VN", id: "id-ID", ja: "ja-JP"};
const baseLang = c => { c = String(c || "en"); if (LL.some(l => l[0] === c)) return c; const b = c.split("-")[0]; return LL.some(l => l[0] === b) ? b : "en"; };
const getLang = () => { try { return baseLang(localStorage.getItem("nt.lang")); } catch { return "en"; } };

/* ---------- English text (other languages: landing-i18n.json, same keys) ---------- */
const EN = {
  why: "Why us", feat: "Features", sec: "Security", rev: "Reviews", faq: "FAQ", about: "About",
  su: "Sign up", li: "Log in", guest: "Continue as guest", lang: "Language", menu: "Menu", theme: "Theme",
  badge: "Free 10,000 USDT demo account", h1: "Trade crypto, forex & gold", h1b: "all in one app",
  sub: "Live prices, pro charts and fast trades. Practice free, go Real when you are ready.",
  cta: "Create free account", note: "No card needed · Demo in 1 tap",
  t1: "Server-checked trades", t2: "2FA security", t3: "24/7 AI help",
  live: "Live", traders: "Traders", vol: "24h volume", mk: "Markets", lev: "Max leverage",
  jumpL: "Start now", jumpH: "Jump in as a guest", jumpS: "Tap a market. It opens in your Demo account.", markets: "Markets",
  hlL: "Highlights", tryd: "Try it in Demo",
  copyH: "Let AI traders trade for you", copyS: "Pick an AI trader, set your amount and stop any time.", copy1: "Copy in one tap", copy2: "Stop-loss & take-profit", copy3: "Live PnL",
  udH: "Call the next move", udS: "Choose Up or Down and a time from 30 seconds.", ud1: "92% payout", ud2: "Trades from 30s", ud3: "Live charts",
  pdH: "Trade on real outcomes", pdS: "Buy Yes or No on price questions. Prices move with the crowd.", pd1: "Yes / No shares", pd2: "Cash out early", pd3: "Leaderboard",
  rcH: "Race. Bet. Win.", rcS: "Pick a car or drive it yourself. Payout up to 2.5x.", rc1: "Car Bet or Manual Drive", rc2: "Race real players", rc3: "Instant payout",
  cfdH: "Forex, gold & indices", cfdS: "Tight spreads and leverage up to 1:1000.", cfd1: "EUR/USD, gold, US500", cfd2: "Lots from 0.01", cfd3: "TP / SL on the chart",
  earnH: "Grow your idle coins", earnS: "Flexible and locked savings with daily rewards.", earn1: "Flexible or locked", earn2: "Daily rewards", earn3: "Flexible redeems any time",
  allL: "All in one", allH: "Everything built in",
  a1: "Rewards Hub", a1d: "Daily check-in and tasks", a2: "Referral", a2d: "Invite friends, earn commission", a3: "AI assistant", a3d: "Answers in your language",
  a4: "Price alerts", a4d: "Get notified at your price", a5: "API Trade", a5d: "Signal-based auto trading", a6: "Push notifications", a6d: "Fills, results and alerts",
  a7: "Android app", a7d: "Install in one tap", a8: "Demo + Real", a8d: "Switch any time",
  secL: "Security", secH: "Your account stays protected",
  s1: "Server-checked trades", s1d: "Every Real trade and balance is checked on our server.", s2: "2FA login", s2d: "Google Authenticator for login and withdrawals.",
  s3: "Withdrawal pause", s3d: "24 h hold after any security change.", s4: "Encrypted wallet keys", s4d: "Deposit wallet keys are encrypted on the server.",
  revL: "Reviews", revH: "What traders say", revN: "{n} reviews", prev: "Previous", next: "Next",
  faqL: "FAQ", faqH: "Questions & answers",
  q1: "Is it free to start?", a1q: "Yes. Every account gets a Demo account with 10,000 USDT to practice. No card needed.",
  q2: "What is the difference between Demo and Real?", a2q: "Demo uses virtual money. Real uses the USDT you deposit. You can switch any time.",
  q3: "How do I deposit?", a3q: "Open Assets, then Deposit, and send USDT to your own address. Supported networks are listed there.",
  q4: "How do withdrawals work?", a4q: "Request a withdrawal in Assets. Our team processes it. A 24 h pause applies after any security change.",
  q5: "How does Money Game work?", a5q: "Pick a car and bet. If your car wins, you get the payout. In Manual Drive you can race other players.",
  q6: "What is AI Copy Trading?", a6q: "Choose an AI trader and an amount. Your copy follows that trader's results until you stop it.",
  q7: "Is my account secure?", a7q: "Turn on Google Authenticator 2FA in Security. Trades and balances are checked on our server.",
  q8: "Is there an Android app?", a8q: "Yes. Download the APK from this site. It updates itself.",
  aboutL: "About", aboutH: "About {app}", aboutS: "{app} is a multi-market trading platform for crypto, forex and gold. Practice in Demo, trade in Real.",
  co: "Company", reg: "Registration no.", lic: "Licence", addr: "Address", contact: "Contact",
  endH: "Ready to trade?", endS: "Create your account in under a minute.",
  risk: "Trading involves risk. Only trade money you can afford to lose.", terms: "Terms", privacy: "Privacy", riskL: "Risk disclosure", apk: "Android app", rights: "All rights reserved.",
  up: "Up", down: "Down"
};
let TR = {}, LOADED = {};
const app = () => (window.CONFIG && CONFIG.APP_NAME) || "NovaTrade";
const t = k => String((TR[k] != null ? TR[k] : EN[k]) || k).replace(/\{app\}/g, app());
function loadLang(code){
  if (code === "en") return Promise.resolve({});
  if (LOADED[code]) return Promise.resolve(LOADED[code]);
  const v = (window.CONFIG && CONFIG.APP_VERSION) || "1";
  return fetch("landing-i18n.json?v=" + encodeURIComponent(v)).then(r => r.ok ? r.json() : {}).then(j => { Object.keys(j || {}).forEach(k => { LOADED[k] = j[k]; }); return LOADED[code] || {}; }).catch(() => ({}));
}

/* ---------- helpers ---------- */
const nf = (v, o) => { try { return new Intl.NumberFormat(LOC[getLang()] || "en-US", o).format(v); } catch { return String(v); } };
const compact = v => nf(v, {notation: "compact", maximumFractionDigits: v >= 1e9 ? 2 : 1});
const pair = s => (window.M && M.get && M.get(s)) || null;
const pxOf = s => { const p = pair(s); return p && p.price != null ? (M.fmtPx ? M.fmtPx(p) : U.fmt(p.price, 2)) : "--"; };
const chgOf = s => { const p = pair(s); return p && p.chg != null ? +p.chg : null; };
const chgTxt = c => c == null ? "" : (c >= 0 ? "+" : "") + c.toFixed(2) + "%";
const icoOf = (s, n) => { try { const p = pair(s); return p && window.UI && UI.pairIcon ? UI.pairIcon(p, n) : ""; } catch { return ""; } };
const isDark = () => document.documentElement.dataset.theme === "dark";
const TICK = ["BTCUSDT", "ETHUSDT", "SOLUSDT", "BNBUSDT", "XRPUSDT", "XAUUSD", "EURUSD", "DOGEUSDT", "GBPUSD", "XAGUSD"];
const NAME = {BTCUSDT: "BTC", ETHUSDT: "ETH", SOLUSDT: "SOL", BNBUSDT: "BNB", XRPUSDT: "XRP", XAUUSD: "Gold", EURUSD: "EUR/USD", DOGEUSDT: "DOGE", GBPUSD: "GBP/USD", XAGUSD: "Silver"};
/* products: route, label (English product names stay English), icon */
const GO = [["markets", null, "nmkt"], ["spot", "Spot", "swap"], ["futures", "Perpetual", "nfut"], ["trade", "Up / Down", "ntrade"], ["options", "Options", "target"],
  ["cfd", "CFD", "candle"], ["predict", "Prediction", "predict"], ["racer", "Money Game", "car"], ["copy", "AI Copy", "bot"], ["earn", "Earn", "earn"], ["rewards", "Rewards", "gift"], ["apitrade", "API Trade", "auto"]];
const HL = [["copy", "AI Copy Trading", "bot", "copy"], ["trade", "Up / Down", "ntrade", "ud"], ["predict", "Prediction", "predict", "pd"], ["racer", "Money Game", "car", "rc"], ["cfd", "CFD Trade", "candle", "cfd"], ["earn", "Earn", "earn", "earn"]];
const ALL = [["gift", "a1"], ["users", "a2"], ["chat", "a3"], ["ring", "a4"], ["auto", "a5"], ["volume", "a6"], ["phone", "a7"], ["swap", "a8"]];
const SEC = [["shield", "s1"], ["lock", "s2"], ["clock", "s3"], ["vault", "s4"]];
const legal = () => { try { return window.LEGAL ? LEGAL.get() : {}; } catch { return {}; } };
const ph = (v, label) => String(v || "").trim() ? esc(v) : `<span class="lp-ph">[${esc(label)}]</span>`;
const logo = n => `<img src="favicon.svg" alt="" width="${n}" height="${n}" class="lp-logo">`;
const shot = (k, alt) => `<div class="lp-phone"><img class="l" src="assets/landing/${k}-light.webp" alt="${esc(alt)}" loading="lazy" decoding="async" width="360" height="760"><img class="d" src="assets/landing/${k}-dark.webp" alt="${esc(alt)}" loading="lazy" decoding="async" width="360" height="760"></div>`;
const head = (lbl, h, s) => `<div class="lp-head lp-in"><span class="lp-lbl">${esc(lbl)}</span><h2>${esc(h)}</h2>${s ? `<p>${esc(s)}</p>` : ""}</div>`;

/* hero chart: candles that grow in, a price line that draws itself, live BTC price on top */
function heroChart(){
  const N = 18, W = 300, H = 140; let y = 92, out = "", pts = [];
  const seed = [6, -4, 8, -7, 5, -3, -6, 4, 9, -5, 10, -4, 6, -8, 4, 9, -3, 7];
  for (let i = 0; i < N; i++){
    const o = y, c = Math.max(18, Math.min(H - 14, y - seed[i] * 1.4)), hi = Math.min(o, c) - 4 - (i % 3) * 2, lo = Math.max(o, c) + 4 + (i % 2) * 3, x = 10 + i * 16, up = c < o;
    out += `<g class="lp-cd ${up ? "u" : "d"}" style="--i:${i}"><line x1="${x + 5}" x2="${x + 5}" y1="${hi}" y2="${lo}"/><rect x="${x}" y="${Math.min(o, c)}" width="10" height="${Math.max(2, Math.abs(c - o))}" rx="2"/></g>`;
    pts.push(`${x + 5},${c}`); y = c;
  }
  return `<svg class="lp-chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="lpG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--brand)" stop-opacity=".28"/><stop offset="1" stop-color="var(--brand)" stop-opacity="0"/></linearGradient></defs>
    <path class="lp-area" d="M${pts[0]} L${pts.join(" L")} L${pts[pts.length - 1].split(",")[0]},${H} L${pts[0].split(",")[0]},${H} Z" fill="url(#lpG)"/>${out}<polyline class="lp-line" points="${pts.join(" ")}" pathLength="1"/><circle class="lp-dot" cx="${pts[pts.length - 1].split(",")[0]}" cy="${pts[pts.length - 1].split(",")[1]}" r="4"/></svg>`;
}

function html(){
  const L = legal(), y = new Date().getFullYear(), dir = getLang() === "ar" ? ' dir="rtl"' : "";
  const tick = TICK.map(s => `<span class="lp-tk" data-tk="${s}">${icoOf(s, 18)}<b>${NAME[s]}</b><i class="num" data-px>${pxOf(s)}</i><em class="num" data-ch></em></span>`).join("");
  const ln = LL.find(l => l[0] === getLang()) || LL[0];
  return `<div class="lp"${dir}>
  <header class="lp-top"><div class="lp-brand">${logo(30)}<b>${esc(app())}</b></div>
    <div class="lp-tr"><a class="lp-btn lp-tb" href="#/login">${esc(t("li"))}</a><a class="lp-btn pri lp-tb" href="#/register">${esc(t("su"))}</a><button type="button" class="lp-lng" data-lang aria-label="${esc(t("lang"))}"><span>${ln[1]}</span><b>${esc(ln[0].split("-")[0].toUpperCase())}</b></button>
    <button type="button" class="lp-ib" data-lpt aria-label="${esc(t("theme"))}">${ic(isDark() ? "sun" : "moon", 19)}</button>
    <button type="button" class="lp-ib" data-menu aria-label="${esc(t("menu"))}">${ic("menu", 20)}</button></div></header>

  <section class="lp-hero"><div class="lp-glow g1"></div><div class="lp-glow g2"></div><div class="lp-grid"></div>
    <div class="lp-hc">
      <span class="lp-badge lp-up" style="--d:0">${ic("gift", 14)}${esc(t("badge"))}</span>
      <h1 class="lp-up" style="--d:1">${esc(t("h1"))}<span>${esc(t("h1b"))}</span></h1>
      <p class="lp-sub lp-up" style="--d:2">${esc(t("sub"))}</p>
      <div class="lp-cta lp-up" style="--d:3"><a class="lp-btn pri" href="#/register">${esc(t("cta"))}</a><a class="lp-btn" href="#/login">${esc(t("li"))}</a></div>
      <button type="button" class="lp-guest lp-up" style="--d:4" data-go="home">${esc(t("guest"))} ${ic("chev", 15)}</button>
      <p class="lp-note lp-up" style="--d:4">${esc(t("note"))}</p>
    </div>
    <div class="lp-hv lp-up" style="--d:2">
      <div class="lp-card lp-hcard"><div class="lp-hh">${icoOf("BTCUSDT", 28)}<div><b>BTC/USDT</b><small><i class="lp-live"></i>${esc(t("live"))}</small></div><div class="lp-hp"><b class="num" data-hpx>${pxOf("BTCUSDT")}</b><em class="num" data-hch></em></div></div>
        ${heroChart()}
        <div class="lp-hb"><button type="button" class="u" data-go="trade">${ic("up", 16)}${esc(t("up"))} <small>92%</small></button><button type="button" class="d" data-go="trade">${ic("down", 16)}${esc(t("down"))} <small>92%</small></button></div></div>
      <div class="lp-chip c1" data-tk="ETHUSDT">${icoOf("ETHUSDT", 22)}<b>ETH</b><em class="num" data-ch></em></div>
      <div class="lp-chip c2" data-tk="XAUUSD">${icoOf("XAUUSD", 22)}<b>Gold</b><em class="num" data-ch></em></div>
      <div class="lp-chip c3" data-tk="EURUSD">${icoOf("EURUSD", 22)}<b>EUR/USD</b><em class="num" data-ch></em></div>
    </div>
    <div class="lp-trust lp-up" style="--d:5"><span>${ic("shield", 15)}${esc(t("t1"))}</span><span>${ic("lock", 15)}${esc(t("t2"))}</span><span>${ic("chat", 15)}${esc(t("t3"))}</span></div>
  </section>

  <div class="lp-tape" aria-hidden="true"><div class="lp-tape-in">${tick}${tick}</div></div>

  <section class="lp-sec lp-stats" id="lp-why">
    ${[["traders", STATS.traders, "+"], ["vol", STATS.volume, "$"], ["mk", 0, "+"], ["lev", 125, "x"]].map(([k, v, a], i) => `<div class="lp-stat lp-in" style="--d:${i}"><b class="num" data-cnt="${k}" data-v="${v}" data-a="${a}">0</b><span>${esc(t(k))}</span></div>`).join("")}
  </section>

  <section class="lp-sec">${head(t("jumpL"), t("jumpH"), t("jumpS"))}
    <div class="lp-go">${GO.map(([r, n, i], k) => `<button type="button" class="lp-gb lp-in" style="--d:${k % 5}" data-go="${r}"><span class="lp-gi">${ic(i, 22)}</span><b>${esc(n || t("markets"))}</b></button>`).join("")}</div>
  </section>

  <div id="lp-feat">${HL.map(([r, name, i, k], n) => `<section class="lp-sec lp-hl ${n % 2 ? "rev" : ""}">
    <div class="lp-hlt lp-in"><span class="lp-lbl">${ic(i, 14)}${esc(name)}</span><h2>${esc(t(k + "H"))}</h2><p>${esc(t(k + "S"))}</p>
      <ul>${[1, 2, 3].map(j => `<li>${ic("check", 15)}${esc(t(k + j))}</li>`).join("")}</ul>
      <button type="button" class="lp-btn sm" data-go="${r}">${esc(t("tryd"))} ${ic("chev", 15)}</button></div>
    <div class="lp-hlv lp-in">${shot(r, name)}</div></section>`).join("")}</div>

  <section class="lp-sec">${head(t("allL"), t("allH"))}
    <div class="lp-cards">${ALL.map(([i, k], n) => `<div class="lp-card lp-fc lp-in" style="--d:${n % 4}"><span class="lp-fi">${ic(i, 20)}</span><b>${esc(t(k))}</b><p>${esc(t(k + "d"))}</p></div>`).join("")}</div>
  </section>

  <section class="lp-sec" id="lp-sec">${head(t("secL"), t("secH"))}
    <div class="lp-cards two">${SEC.map(([i, k], n) => `<div class="lp-card lp-sc lp-in" style="--d:${n}"><span class="lp-fi s">${ic(i, 20)}</span><div><b>${esc(t(k))}</b><p>${esc(t(k + "d"))}</p></div></div>`).join("")}</div>
  </section>

  <section class="lp-sec" id="lp-rev">${head(t("revL"), t("revH"))}
    <div class="lp-rate lp-in"><b class="num">${nf(STATS.rating, {minimumFractionDigits: 1})}</b><span class="lp-stars">${"★".repeat(5)}</span><small>${esc(t("revN").replace("{n}", nf(STATS.reviews)))}</small></div>
    <div class="lp-revs" data-revs>${REVIEWS.map(([n, f, c, s, txt]) => `<figure class="lp-card lp-rv"><div class="lp-rvh"><span class="lp-av" style="--h:${(n.charCodeAt(0) * 37) % 360}">${esc(n[0])}</span><div><b>${esc(n)}</b><small>${f} ${esc(c)}</small></div><span class="lp-stars sm">${"★".repeat(s)}${"☆".repeat(5 - s)}</span></div><blockquote>${esc(txt)}</blockquote></figure>`).join("")}</div>
    <div class="lp-rnav"><button type="button" class="lp-ib" data-rv="-1" aria-label="${esc(t("prev"))}">${ic("back", 18)}</button><span class="num" data-rvn>1 / ${REVIEWS.length}</span><button type="button" class="lp-ib" data-rv="1" aria-label="${esc(t("next"))}">${ic("chev", 18)}</button></div>
  </section>

  <section class="lp-sec" id="lp-faq">${head(t("faqL"), t("faqH"))}
    <div class="lp-faq">${[1, 2, 3, 4, 5, 6, 7, 8].map(i => `<details class="lp-card lp-q lp-in"><summary><span class="lp-qn">${i}</span><b>${esc(t("q" + i))}</b>${ic("chevd", 16)}</summary><p>${esc(t("a" + i + "q"))}</p></details>`).join("")}</div>
  </section>

  <section class="lp-sec" id="lp-about">${head(t("aboutL"), t("aboutH"), t("aboutS"))}
    <div class="lp-card lp-co lp-in">
      <div><span>${esc(t("co"))}</span><b>${ph(L.business, "Business name")}</b></div>
      <div><span>${esc(t("reg"))}</span><b>${ph(L.regno, "Registration no.")}</b></div>
      <div><span>${esc(t("lic"))}</span><b>${ph(L.licence, "Licence / regulator")}</b></div>
      <div><span>${esc(t("addr"))}</span><b>${ph([L.address, L.city, L.country].filter(x => String(x || "").trim()).join(", "), "Address")}</b></div>
      <div><span>${esc(t("contact"))}</span><b>${ph(L.email, "Support email")}</b></div>
    </div>
  </section>

  <section class="lp-sec"><div class="lp-end lp-in">${logo(44)}<h2>${esc(t("endH"))}</h2><p>${esc(t("endS"))}</p>
    <div class="lp-cta"><a class="lp-btn pri" href="#/register">${esc(t("cta"))}</a><a class="lp-btn" href="#/login">${esc(t("li"))}</a></div>
    <button type="button" class="lp-guest" data-go="home">${esc(t("guest"))} ${ic("chev", 15)}</button></div></section>

  <footer class="lp-foot">
    <div class="lp-brand">${logo(26)}<b>${esc(app())}</b></div>
    <nav class="lp-fl">${[["lp-why", "why"], ["lp-feat", "feat"], ["lp-sec", "sec"], ["lp-rev", "rev"], ["lp-faq", "faq"], ["lp-about", "about"]].map(([id, k]) => `<button type="button" data-to="${id}">${esc(t(k))}</button>`).join("")}</nav>
    <nav class="lp-fl"><a href="#/terms">${esc(t("terms"))}</a><a href="#/privacy">${esc(t("privacy"))}</a><a href="#/risk">${esc(t("riskL"))}</a>${window.IS_APP ? "" : `<a href="apk/novatrade.apk" target="_blank" rel="noopener">${esc(t("apk"))}</a>`}</nav>
    <p class="lp-risk">${ic("info", 14)}${esc(t("risk"))}</p>
    <p class="lp-copy">© ${y} ${esc(String(L.business || app()).replace(/\.+$/, ""))}. ${esc(t("rights"))}</p>
  </footer></div>`;
}

Pages.welcome = () => ({title: "Welcome", html: html(), mount(r){
  document.body.classList.add("lp-mode", "no-nav");
  const q = s => r.querySelector(s), all = s => r.querySelectorAll(s), off = [];
  /* reveal on scroll */
  const io = "IntersectionObserver" in window ? new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting){ e.target.classList.add("on"); io.unobserve(e.target); if (e.target.dataset.cnt) count(e.target); } }), {rootMargin: "0px 0px -8% 0px", threshold: .12}) : null;
  all(".lp-in,[data-cnt]").forEach(el => io ? io.observe(el) : el.classList.add("on"));
  requestAnimationFrame(() => r.querySelector(".lp") && r.querySelector(".lp").classList.add("go"));
  /* count-up numbers */
  function count(el){
    let v = +el.dataset.v; const a = el.dataset.a;
    if (el.dataset.cnt === "mk"){ let n = 0; try { n = M.pairs ? M.pairs.size : 0; } catch {} v = n >= 50 ? Math.floor(n / 10) * 10 : 350; }
    const fmt = x => el.dataset.cnt === "lev" ? Math.round(x) + "x" : a === "$" ? "$" + compact(x) : compact(x) + a;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches){ el.textContent = fmt(v); return; }
    const t0 = performance.now(), d = 1400;
    const step = now => { const k = Math.min(1, (now - t0) / d), e = 1 - Math.pow(1 - k, 3); el.textContent = fmt(v * e); if (k < 1 && el.isConnected) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }
  /* live prices */
  const paint = () => {
    if (!r.isConnected) return;
    const h = q("[data-hpx]"); if (h) h.textContent = pxOf("BTCUSDT");
    const hc = q("[data-hch]"), c0 = chgOf("BTCUSDT"); if (hc){ hc.textContent = chgTxt(c0); hc.className = "num " + (c0 == null ? "" : c0 >= 0 ? "up" : "down"); }
    all("[data-tk]").forEach(el => { const s = el.dataset.tk, p = el.querySelector("[data-px]"), c = el.querySelector("[data-ch]"), v = chgOf(s);
      if (p) p.textContent = pxOf(s); if (c){ c.textContent = chgTxt(v); c.className = "num " + (v == null ? "" : v >= 0 ? "up" : "down"); } });
  };
  paint(); const pt = setInterval(paint, 1500); off.push(() => clearInterval(pt));
  /* guest buttons: Demo account, then the market */
  const go = route => { U.buzz && U.buzz(10); const h = "#/" + (route || "home"); if (window.Auth && Auth.startGuest) Auth.startGuest(h); else location.hash = h; };
  r.addEventListener("click", e => {
    const g = e.target.closest("[data-go]"); if (g){ e.preventDefault(); return go(g.dataset.go); }
    const to = e.target.closest("[data-to]"); if (to){ const s = r.querySelector("#" + to.dataset.to); if (s) s.scrollIntoView({behavior: "smooth", block: "start"}); return; }
    if (e.target.closest("[data-lpt]")){ const d = !isDark(); if (window.App && App.setTheme) App.setTheme(d ? "dark" : "light"); else document.documentElement.dataset.theme = d ? "dark" : "light";
      try { (U.store.s.settings || {}).theme = d ? "dark" : "light"; U.store.save(); } catch {}
      e.target.closest("[data-lpt]").innerHTML = ic(d ? "sun" : "moon", 19); return; }
    if (e.target.closest("[data-lang]")) return langSheet();
    if (e.target.closest("[data-menu]")) return menu();
    const rv = e.target.closest("[data-rv]"); if (rv){ const box = q("[data-revs]"), w = box.firstElementChild ? box.firstElementChild.getBoundingClientRect().width + 12 : box.clientWidth; box.scrollBy({left: (getLang() === "ar" ? -1 : 1) * +rv.dataset.rv * w, behavior: "smooth"}); }
  });
  const box = q("[data-revs]"); if (box){ const n = q("[data-rvn]"); box.addEventListener("scroll", () => { const c = box.firstElementChild; if (!c) return; const i = Math.round(Math.abs(box.scrollLeft) / (c.getBoundingClientRect().width + 12)); n.textContent = `${Math.min(REVIEWS.length, i + 1)} / ${REVIEWS.length}`; }, {passive: true}); }
  function rerender(){ const y = window.scrollY; if (window.App && App.route){ App.route(); window.scrollTo(0, y); } }
  function langSheet(){
    const cur = getLang();
    U.sheet(t("lang"), `<div class="lp-ll">${LL.map(([c, f, n]) => `<button type="button" class="lp-lr${c === cur ? " on" : ""}" data-l="${c}"><span>${f}</span><b>${esc(n)}</b>${c === cur ? ic("check", 16) : ""}</button>`).join("")}</div>`, el => {
      el.querySelectorAll("[data-l]").forEach(b => b.onclick = () => { const c = b.dataset.l; try { localStorage.setItem("nt.lang", c); } catch {} U.closeLayer();
        loadLang(c).then(d => { TR = d || {}; rerender(); }); });
    });
  }
  function menu(){
    U.sheet(t("menu"), `<div class="lp-mn">${[["lp-why", "why"], ["lp-feat", "feat"], ["lp-sec", "sec"], ["lp-rev", "rev"], ["lp-faq", "faq"], ["lp-about", "about"]].map(([id, k]) => `<button type="button" data-mto="${id}">${esc(t(k))}${ic("chev", 15)}</button>`).join("")}
      <div class="lp-cta"><a class="lp-btn pri" href="#/register">${esc(t("su"))}</a><a class="lp-btn" href="#/login">${esc(t("li"))}</a></div></div>`, el => {
      el.querySelectorAll("[data-mto]").forEach(b => b.onclick = () => { U.closeLayer(); setTimeout(() => { const s = r.querySelector("#" + b.dataset.mto); if (s) s.scrollIntoView({behavior: "smooth", block: "start"}); }, 220); });
      el.querySelectorAll("a").forEach(a => a.addEventListener("click", () => U.closeLayer()));
    });
  }
  /* first paint in the saved language */
  const lc = getLang(); if (lc !== "en" && !Object.keys(TR).length) loadLang(lc).then(d => { if (d && Object.keys(d).length && r.isConnected){ TR = d; rerender(); } });
  this._off = off; this._io = io;
}, unmount(){ document.body.classList.remove("lp-mode"); (this._off || []).forEach(f => f()); try { this._io && this._io.disconnect(); } catch {} }});
Pages.landing = Pages.welcome;
})();
