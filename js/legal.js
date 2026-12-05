/* ===== v8.0 Legal pages: #/terms, #/privacy, #/risk =====
   Business details come from Admin -> Branding -> Legal details (Brand.get().legal, synced to every user).
   Until the owner fills a field, a clear placeholder in [brackets] is shown. Links: About page, Sign up "Terms" links. */
(function(){
if (!window.Pages || !window.UI || !window.U) return;
const {esc} = U;
const F = [["business", "Business name"], ["entity", "Business type"], ["owner", "Owner / responsible person"], ["title", "Owner title"], ["address", "Street address"], ["city", "City"],
  ["state", "State / region"], ["zip", "ZIP / postal code"], ["country", "Country"], ["email", "Support email"], ["phone", "Phone"], ["law", "Governing law (country / state)"],
  ["regno", "Company registration no."], ["licence", "Licence / regulator"]];   /* v8.4: shown on the landing page About card */
/* v8.3: sample details until the owner saves real ones in Admin -> Branding -> Legal details */
const SAMPLE = {business: "NovaTrade Technologies Ltd.", entity: "Private limited company", owner: "Operations Manager", title: "Director", address: "Suite 4, 21 Market Street", city: "Victoria", state: "Mahe",
  zip: "00000", country: "Seychelles", email: "support@novatrade.app", phone: "+248 400 0000", law: "Seychelles"};
const L = () => { let o = {}; try { o = (window.Brand && Brand.get().legal) || {}; } catch {} const r = Object.assign({}, SAMPLE); Object.keys(o).forEach(k => { if (String(o[k] || "").trim()) r[k] = o[k]; }); return r; };
window.LEGAL = {get: () => L(), F};
const v = k => { const x = String(L()[k] || "").trim(); return x ? (k === "email" ? `<a href="mailto:${esc(x)}"><b>${esc(x)}</b></a>` : k === "phone" ? `<a href="tel:${esc(x.replace(/[^\d+]/g, ""))}"><b>${esc(x)}</b></a>` : `<b>${esc(x)}</b>`) : `<span class="lg-ph">[${esc((F.find(f => f[0] === k) || [k, k])[1])}]</span>`; };
const app = () => esc((window.CONFIG && CONFIG.APP_NAME) || "NovaTrade");
const upd = () => { const t = L().updated; return t ? new Date(t).toLocaleDateString(undefined, {day: "numeric", month: "long", year: "numeric"}) : new Date().toLocaleDateString(undefined, {month: "long", year: "numeric"}); };
const addr = () => `${v("address")}, ${v("city")}, ${v("state")} ${v("zip")}, ${v("country")}`;
const sec = (t, body) => `<section class="pm-sec lg-sec"><h3 class="pm-st">${t}</h3><div class="lg-b">${body}</div></section>`;
const nav = cur => `<div class="chips lg-nav" role="tablist">${[["terms", "Terms of Use"], ["privacy", "Privacy Notice"], ["risk", "Risk Disclosure"]].map(([k, n]) => `<a href="#/${k}" role="tab" class="${k === cur ? "on" : ""}" aria-selected="${k === cur}">${n}</a>`).join("")}</div>`;
const head = () => `<p class="lg-meta">Last updated: ${esc(upd())}</p><p class="lg-meta">${app()} is operated by ${v("business")} (${v("entity")}), ${addr()}. Contact: ${v("email")} · ${v("phone")}.</p>`;
const page = (k, title, body) => () => ({title, html: UI.pageHead(title) + `<div class="pm-page lg">${nav(k)}${head()}${body}</div>`});

Pages.terms = page("terms", "Terms of Use", [
  sec("1. Agreement", `<p>By creating an account or using ${app()} (the app and website) you agree to these Terms of Use, the Privacy Notice and the Risk Disclosure. If you do not agree, do not use the service.</p>`),
  sec("2. Eligibility", `<p>You must be at least 18 years old (or the age of majority where you live) and allowed by the laws of your country to use online trading and digital asset services. You are responsible for checking that your use is legal where you are.</p>`),
  sec("3. Your accounts", `<p>Each user has two accounts:</p><ul><li><b>Demo account</b>: virtual USDT for practice. Demo balances have no cash value, cannot be deposited to or withdrawn, and Demo results do not show what you would earn with real funds.</li><li><b>Real account</b>: real funds. You deposit USDT on the supported networks shown on the Deposit page, trade with it, and withdraw to your own wallet address. Gains and losses in the Real account are real.</li></ul><p>Switch between Demo and Real from the account switcher. Always check which account is active before you trade.</p>`),
  sec("4. Account security", `<p>Keep your password, Fund Password and backup keys private. You are responsible for all activity on your account. Tell us at ${v("email")} at once if you think your account was used without your permission. We may pause withdrawals or sign out devices to protect an account.</p>`),
  sec("5. Deposits and withdrawals", `<ul><li>Send only the coin and network shown for your deposit address. Funds sent on the wrong network or as the wrong coin may be lost.</li><li>Withdrawals are sent to the address you enter. Blockchain transfers cannot be reversed, so check the address and network.</li><li>Network fees and the withdrawal fee shown before you confirm apply. Minimum amounts apply.</li><li>Withdrawals may be reviewed before they are sent, and can be delayed or refused where required by law, for security, or if these Terms are broken.</li></ul>`),
  sec("6. Products", `<p>The service includes Up / Down trades, futures (with leverage), spot, options, CFDs, prediction markets, Earn, AI copy trading and the Money Game. Each product page explains how prices, payouts, fees and settlement work. Prices come from third-party market data providers and may differ from other venues.</p><ul><li>Leveraged positions can be liquidated, losing the whole margin.</li><li>Up / Down trades and the Money Game can lose 100% of the stake.</li><li>AI copy trading follows strategies whose past results do not promise future results.</li><li>The Money Game is a game of chance. Results are decided by our server when the bet is placed.</li></ul>`),
  sec("7. Fees", `<p>Fees (trading, withdrawal, funding) are shown in the app before you confirm an action. We may change fees with notice in the app.</p>`),
  sec("8. Prohibited use", `<p>You may not use the service for money laundering, fraud, market manipulation, using another person's account, creating multiple accounts to abuse rewards, attacking or overloading our systems, or anything illegal. We may suspend or close accounts that break these rules.</p>`),
  sec("9. Rewards and referrals", `<p>Rewards, bonuses and referral commissions follow the rules shown in the Rewards Hub and may change or end. Trading bonuses can be used as margin and may not be withdrawable. Abuse cancels rewards.</p>`),
  sec("10. No advice", `<p>Nothing in the service (including the AI assistant, signals, forecasts and copy trading) is financial, investment, tax or legal advice. You make your own decisions.</p>`),
  sec("11. Availability and changes", `<p>The service may be unavailable at times for maintenance, network problems or events outside our control. We may change, suspend or stop any feature. We may update these Terms; the date above shows the latest version, and using the service after a change means you accept it.</p>`),
  sec("12. Liability", `<p>To the extent allowed by law, ${v("business")} is not liable for indirect or consequential losses, lost profits, losses from market movements, blockchain network problems, or your own mistakes (such as a wrong address or network). Nothing here limits liability that cannot be limited by law.</p>`),
  sec("13. Closing your account", `<p>You can ask to close your account at ${v("email")}. Withdraw your funds first. We may keep records as required by law.</p>`),
  sec("14. Governing law", `<p>These Terms are governed by the laws of ${v("law")}. Disputes go to the courts there unless the law where you live says otherwise.</p>`),
  sec("15. Contact", `<p>${v("business")}<br>${v("owner")}, ${v("title")}<br>${addr()}<br>${v("email")} · ${v("phone")}</p>`)
].join(""));

Pages.privacy = page("privacy", "Privacy Notice", [
  sec("1. Who we are", `<p>${v("business")} (${v("entity")}) runs ${app()} and is responsible for your personal data. Contact: ${v("email")}.</p>`),
  sec("2. Data we collect", `<ul><li><b>Account</b>: nickname, email address, password (stored only as a one-way hash, never readable by anyone).</li><li><b>Security</b>: Fund Password (stored only as a one-way hash), backup keys (stored only as a hash, plus an encrypted copy you can view again), signed-in devices, login times, IP address, country, region and city (from our hosting provider).</li><li><b>Wallet and trading</b>: deposit addresses, deposits, withdrawals, balances, orders, positions and trade history, in both Demo and Real accounts.</li><li><b>App data</b>: your settings, watchlists and alerts, synced so they work on all your devices.</li><li><b>Diagnostics</b>: app error reports (error text, page, app version, device type) to fix bugs.</li></ul>`),
  sec("3. Why we use it", `<ul><li>To run your account and carry out your trades, deposits and withdrawals.</li><li>To keep accounts safe: preventing fraud, multiple-account abuse and unauthorised access.</li><li>To send notifications you turned on (trade results, deposits, withdrawals).</li><li>To meet legal duties and answer support requests.</li></ul>`),
  sec("4. AI assistant", `<p>Messages you send to the AI assistant, with the page you are on, are sent through our server to an AI provider to create the answer. Do not share passwords, recovery codes or private keys in chat.</p>`),
  sec("5. Sharing", `<p>We do not sell your personal data. We share it only with service providers that run the service for us (cloud hosting, market data, AI, push notifications), with blockchain networks when you deposit or withdraw (transactions are public by nature), and with authorities when the law requires.</p>`),
  sec("6. Storage and security", `<p>Data is stored with our cloud hosting provider, which may be outside your country. We use encryption in transit (HTTPS), hashed passwords, encrypted security secrets, strict access to the admin panel and an audit log of admin actions.</p>`),
  sec("7. How long we keep it", `<p>Account and transaction records are kept while your account is open and afterwards as long as the law requires. App error reports are kept 30 days, login history 180 days.</p>`),
  sec("8. Your rights", `<p>Depending on where you live you can ask to see, correct, export or delete your data, or object to some uses. Write to ${v("email")}. We may need to keep some records by law.</p>`),
  sec("9. Children", `<p>The service is not for anyone under 18. We do not knowingly collect data from children.</p>`),
  sec("10. Changes", `<p>We may update this notice; the date above shows the latest version.</p>`)
].join(""));

Pages.risk = page("risk", "Risk Disclosure", [
  sec("Real funds can be lost", `<p>Trading in the <b>Real account</b> uses real funds. Prices of crypto, forex, stocks, metals and other markets can move quickly and without warning. You can lose part or all of the money you trade. Only trade money you can afford to lose.</p>`),
  sec("Demo is not Real", `<p>The <b>Demo account</b> uses virtual funds. Demo results do not include the emotions, timing and conditions of trading real money and do not predict Real results.</p>`),
  sec("Leverage", `<p>Futures and CFDs use leverage. A small price move against you can close (liquidate) your position and lose the whole margin.</p>`),
  sec("Fixed-payout products and games", `<p>Up / Down trades, options and the Money Game can lose 100% of the stake on each trade or bet. The Money Game is a game of chance.</p>`),
  sec("Copy trading and AI", `<p>AI copy trading, signals, forecasts and the AI assistant can be wrong. Past performance does not guarantee future results. No return is promised.</p>`),
  sec("Prediction markets", `<p>Prediction market prices reflect other traders' views and can go to zero if the outcome does not happen.</p>`),
  sec("Blockchain and technical risks", `<p>Blockchain transfers cannot be undone. Network congestion, wrong addresses or networks, outages, data provider errors and connection problems can cause delays or losses.</p>`),
  sec("Legal and tax", `<p>Rules for trading and digital assets differ by country and can change. You are responsible for following the law where you live and for any taxes on your results.</p>`)
].join(""));

/* About page: links to the three pages */
const ab = Pages.about;
if (ab) Pages.about = function(...a){
  const p = ab.apply(this, a); if (!p || !p.html) return p;
  const row = (k, n, d) => `<a class="pm-row tap" href="#/${k}"><div class="pm-main"><div class="pm-t">${n}</div><div class="pm-s">${d}</div></div>${U.ic ? U.ic("chev", 16) : "›"}</a>`;
  p.html = p.html.replace('<p class="pm-risk">', `<section class="pm-sec"><h3 class="pm-st">Legal</h3>${row("terms", "Terms of Use", "Rules for using the app, Demo and Real accounts")}${row("privacy", "Privacy Notice", "What data we keep and why")}${row("risk", "Risk Disclosure", "What can go wrong when trading")}</section><p class="pm-risk">`);
  return p;
};

/* Admin -> Branding: Legal details card (admin code arrives later, js/admload.js) */
window.onAdmin && onAdmin(X => {
  const {V, I, esc: e, card, secH, field} = X;
  const vb = V.brand; if (!vb) return;
  V.brand = (...a) => {
    const p = vb(...a); if (!p || !p.html) return p;
    const lg = L();
    p.html += card(secH(I("brand", 18), "Legal details"), `<p class="a2-hint" style="margin:0 0 8px">Shown on Terms of Use, Privacy Notice and Risk Disclosure. Empty fields show as [placeholder].</p>${F.map(([k, n]) => field(n, "lg_" + k, lg[k] || "", {type: "text", max: 120})).join("")}<div class="a2-btns"><button class="a2-b pri" id="lgSv">${I("check", 16)} Save legal details</button><a class="a2-b" href="#/terms">Preview</a></div>`, "s2");
    const m = p.mount;
    p.mount = function(r){ const out = m && m.apply(this, arguments);
      const b = r.querySelector("#lgSv"); if (b) b.onclick = () => { const o = {updated: Date.now()}; F.forEach(([k]) => { const i = r.querySelector("#lg_" + k); if (i) o[k] = i.value.trim().slice(0, 120); }); Brand.set({legal: o}); U.toast("Legal details saved", "ok"); };
      return out; };
    return p;
  };
});
})();
