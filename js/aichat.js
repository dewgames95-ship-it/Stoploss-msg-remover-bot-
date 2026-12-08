/* ===== v7.1 NovaTrade AI chat (agent W): route #/ai, window.AICHAT.
   v7.6.5 (agent C): a live account snapshot for every product (wallets, positions with entry / mark / PnL, orders, earn, copy,
   history, transactions, today / 7D PnL), more actions (futures, spot, Up / Down, options, CFD, prediction, TP/SL, transfers,
   copy start / stop, earn subscribe / redeem) that always go through a confirmation card and the app's own engine functions,
   chat memory (the conversation is sent with each question), replies in the user's language, deep links that open the exact
   position / tab, and a "Back to AI support" button on the page the user opened from an answer.
   Chat history in localStorage "nt_ai_chats". Admin system text + rules from "nt_ai_cfg". The API key is never in the source:
   AI.ask (js/ai.js) uses the key the admin saved on this device; without it (or when it fails) a local assistant answers.
   Nothing is ever auto-executed. Deposits and withdrawals are never done by the assistant. ===== */
(function(){
const {esc, ic, store, bus, toast} = U;
const C = window.CONFIG || {};
const S = () => store.s;
const CHAT_KEY = "nt_ai_chats", CFG_KEY = "nt_ai_cfg", RET_KEY = "nt_ai_ret";
const NAME = (C.APP_NAME || "NovaTrade") + " AI";
const rd = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k) || "null"); return v == null ? d : v; } catch { return d; } };
const wr = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const rdS = k => { try { return JSON.parse(sessionStorage.getItem(k) || "null"); } catch { return null; } };
const wrS = (k, v) => { try { v == null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, JSON.stringify(v)); } catch {} };
const fmt = (n, d = 2) => U.fmt(n, d), signed = (n, d = 2) => U.signed(n, d);
const r2 = v => Math.round(v * 100) / 100, r4 = v => Math.round(v * 1e4) / 1e4;
const num = v => { const n = parseFloat(String(v).replace(/,/g, "")); return isFinite(n) ? n : NaN; };
const isNum = v => typeof v === "number" && isFinite(v) && v > 0;
const AIC = (s = 20, sw = 1.8) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 3l1.9 5.1L18 10l-5.1 1.9L11 17l-1.9-5.1L4 10l5.1-1.9z"/><path d="M19 14l.8 2.2L22 17l-2.2.8L19 20l-.8-2.2L16 17l2.2-.8z"/></svg>`;
const RT = (s = 14) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/></svg>`;
const AV = (s = 28) => `<span class="ai-av" style="width:${s}px;height:${s}px">${AIC(Math.round(s * .58), 1.9)}</span>`;
const WN = k => (window.UI && UI.walletName) ? UI.walletName(k) : (k[0].toUpperCase() + k.slice(1));
const WKEYS = () => Object.keys(S().wallets || {});
const lbl = sym => { const p = M.get(sym); return p ? M.label(p) : sym; };
const pxs = (sym, v) => { const p = M.get(sym); return p ? M.fmtPx(p, v ?? p.price) : (v != null && isFinite(v) ? fmt(v, v >= 100 ? 2 : 4) : "--"); };
const sig = v => Number(Number(v).toPrecision(7));
const cents = v => v == null || !isFinite(v) ? "--" : (v * 100).toFixed(v * 100 >= 10 ? 0 : 1) + "¢";
const relT = ts => { const d = Date.now() - ts; if (d < 60e3) return "Just now"; if (d < 3600e3) return Math.floor(d / 60e3) + "m ago"; if (d < 86400e3) return Math.floor(d / 3600e3) + "h ago"; if (d < 604800e3) return Math.floor(d / 86400e3) + "d ago"; return U.dateStr ? U.dateStr(ts) : new Date(ts).toLocaleDateString("en-US"); };
const iso = t => { try { return new Date(t).toISOString().slice(0, 16).replace("T", " "); } catch { return null; } };
const isReal = () => !!(window.ACCT && ACCT.isReal && ACCT.isReal());

/* ---------------- language (reply in the user's language; local fallback: English vs Hinglish) ---------------- */
const HG_STRONG = /\b(kya|kyaa|kyu|kyun|kyon|hai|hain|hoon|mera|meri|mere|mujhe|mujhko|muje|kitna|kitni|kitne|karo|krdo|kardo|karde|kro|batao|btao|dikhao|dikhana|kaise|kaisa|kaisi|nahi|nhi|nahin|chahiye|lelo|kholo|becho|kharido|samjhao|samjha|matlab|hota|hoti|raha|rha|rhi|gaya|gya|wala|wali|abhi|sabhi|paisa|paise|yaar|bhai|accha|acha|theek|thik|bhejo|daalo|dalo|nikalo|lagao|hatao|kitna|aaj|kal|hafte|mujhse|apna|apni|tum|aap|bata)\b/;
const HG_WEAK = /\b(ka|ki|ke|ko|se|aur|sab|ye|yeh|wo|woh|tha|thi|hua|kab|kahan|bhi|pe|mein)\b/g;
function langOf(t){
  t = String(t || ""); if (/[ऀ-ॿ]/.test(t)) return "hi";
  const l = t.toLowerCase(); if (HG_STRONG.test(l)) return "hn";
  return (l.match(HG_WEAK) || []).length >= 2 ? "hn" : "en";
}
const LAST = {};
function pick(arr, key){
  if (!arr || !arr.length) return "";
  let i = Math.floor(Math.random() * arr.length);
  if (arr.length > 1 && key && LAST[key] === i) i = (i + 1 + Math.floor(Math.random() * (arr.length - 1))) % arr.length;
  if (key) LAST[key] = i; return arr[i];
}
/* phrase book: every entry has English and Hinglish variants (Hindi script falls back to Hinglish locally; the model writes real Hindi) */
const PH = {
  hello: {en: [n => `Hi ${n}, good to see you. What can I check for you today? Your balance, open trades, a price, or something you'd like me to set up?`, n => `Hello ${n}! I'm here. Ask me about your positions, PnL or any market, or tell me what you'd like to trade and I'll prepare it for you to confirm.`, n => `Hey ${n}. How can I help? I can look at your wallets and trades, explain anything, or prepare an order for you.`],
          hn: [n => `Hi ${n}! Batao, aaj kya check karun? Balance, open trades, koi price, ya koi trade set karna hai?`, n => `Hello ${n}, main yahin hoon. Positions, PnL ya kisi market ke baare me poocho, ya bolo kya trade karna hai, main ready kar dunga aur aap confirm karna.`, n => `Namaste ${n}! Wallet, trades, prices ya koi bhi sawaal, bataiye kaise help karun?`]},
  balance: {en: [(t, w) => `You have **${t} USDT** in total right now${w ? `, most of it in your ${w} wallet` : ""}. Here's the split by wallet:`, (t, w) => `Your total balance is **${t} USDT**${w ? ` and the biggest chunk sits in ${w}` : ""}. Breakdown below.`, t => `Right now your account holds **${t} USDT** across your wallets:`],
             hn: [(t, w) => `Abhi aapke paas total **${t} USDT** hai${w ? `, sabse zyada ${w} wallet me` : ""}. Wallet-wise breakup ye raha:`, (t, w) => `Aapka total balance **${t} USDT** hai${w ? `, jisme bada hissa ${w} me hai` : ""}. Neeche detail dekh lo.`, t => `Aapke sab wallets mila ke **${t} USDT** hai:`]},
  posNone: {en: ["You don't have any open positions at the moment. If you'd like, tell me something like *Open BTC long 10 USDT* and I'll set it up for you to confirm.", "Nothing is open right now, so there's no live PnL to show. Want me to prepare a trade?", "I checked every product and you have no open positions right now."],
            hn: ["Abhi aapki koi open position nahi hai. Chaho to bolo *BTC long 10 USDT kholo*, main ready kar dunga aur aap confirm kar dena.", "Is waqt kuch bhi open nahi hai, isliye live PnL zero hai. Koi trade set karun?", "Maine sab products check kiye, abhi koi open position nahi hai."]},
  posSome: {en: [(n, u, b) => `You have **${n}** open position${n > 1 ? "s" : ""} with an unrealized PnL of **${u} USDT**.${b ? ` ${b} is doing the best so far.` : ""} Tap any row to open it.`, (n, u, b) => `Here ${n > 1 ? "are" : "is"} your **${n}** open position${n > 1 ? "s" : ""}. Together they're at **${u} USDT** unrealized${b ? `, led by ${b}` : ""}.`, (n, u) => `Right now ${n} position${n > 1 ? "s are" : " is"} open and the combined unrealized PnL is **${u} USDT**. Details below, live prices.`],
            hn: [(n, u, b) => `Aapki **${n}** position${n > 1 ? "s" : ""} open hai, total unrealized PnL **${u} USDT** hai.${b ? ` Abhi sabse accha ${b} chal raha hai.` : ""} Kisi bhi row pe tap karke khol sakte ho.`, (n, u, b) => `Ye rahi aapki **${n}** open position${n > 1 ? "s" : ""}. Sab mila ke **${u} USDT** unrealized${b ? `, sabse aage ${b}` : ""}.`, (n, u) => `Abhi ${n} position open hai aur combined unrealized PnL **${u} USDT** hai. Neeche live detail hai.`]},
  pnl: {en: [(a, b, c) => `Today you've realized **${a} USDT**, and over the last 7 days **${b} USDT**. Open positions are at **${c} USDT** unrealized right now.`, (a, b, c) => `Your realized PnL is **${a} USDT** for today and **${b} USDT** for the past week. On top of that, open trades show **${c} USDT** unrealized.`],
        hn: [(a, b, c) => `Aaj aapka realized PnL **${a} USDT** hai aur pichhle 7 din ka **${b} USDT**. Open positions abhi **${c} USDT** unrealized pe hain.`, (a, b, c) => `Aaj ka realized **${a} USDT**, 7 din ka **${b} USDT**. Iske alawa open trades me **${c} USDT** unrealized chal raha hai.`]},
  histNone: {en: ["I don't see any closed trades on this account yet.", "There's no trade history yet. Once you close a trade it will show up here."], hn: ["Is account me abhi tak koi closed trade nahi hai.", "Abhi history khaali hai. Jaise hi koi trade close hoga, yahan dikhega."]},
  hist: {en: [n => `Here are your last ${n} closed trades across all products:`, n => `These are your ${n} most recent trades, newest first:`], hn: [n => `Ye rahe aapke last ${n} trades, sab products ke:`, n => `Aapke sabse recent ${n} trades, naye wale upar:`]},
  txNone: {en: ["No wallet transactions yet: no deposits, withdrawals or transfers on this account.", "Your wallet history is empty so far."], hn: ["Abhi tak wallet me koi transaction nahi hua: na deposit, na withdraw, na transfer.", "Wallet history abhi khaali hai."]},
  tx: {en: [n => `Your last ${n} wallet transactions:`, n => `Here's your recent wallet activity (${n} entries):`], hn: [n => `Aapke last ${n} wallet transactions:`, n => `Ye rahi aapki recent wallet activity (${n}):`]},
  ordNone: {en: ["You have no open orders right now.", "No pending orders at the moment."], hn: ["Abhi koi open order nahi hai.", "Is waqt koi pending order nahi hai."]},
  ord: {en: [n => `You have ${n} open order${n > 1 ? "s" : ""} waiting to fill:`, n => `${n} order${n > 1 ? "s are" : " is"} still open:`], hn: [n => `Aapke ${n} open order fill hone ka wait kar rahe hain:`, n => `${n} order abhi open hai:`]},
  earnNone: {en: ["You don't have anything in Earn yet. Flexible lets you redeem any time, locked pays more for a fixed term.", "Nothing is subscribed in Earn right now."], hn: ["Earn me abhi kuch nahi hai. Flexible me kabhi bhi redeem kar sakte ho, locked me fixed time ke liye zyada interest milta hai.", "Abhi Earn me koi subscription nahi hai."]},
  earn: {en: [t => `You have about **${t} USDT** working in Earn. Here's each product:`, t => `Your Earn products add up to roughly **${t} USDT**:`], hn: [t => `Earn me aapke lagbhag **${t} USDT** lage hue hain. Har product ki detail:`, t => `Aapke Earn products total kareeb **${t} USDT** ke hain:`]},
  copyNone: {en: ["You're not copying anyone at the moment. AI Copy Trading lets you follow a trader with a set amount and stop any time.", "No active copies right now."], hn: ["Abhi aap kisi ko copy nahi kar rahe. AI Copy Trading me kisi trader ko fixed amount se follow kar sakte ho aur kabhi bhi stop kar sakte ho.", "Abhi koi active copy nahi hai."]},
  copy: {en: [(n, p) => `You're copying ${n} trader${n > 1 ? "s" : ""} and together they're at **${p} USDT**.`, (n, p) => `${n} active cop${n > 1 ? "ies" : "y"}, combined PnL **${p} USDT**:`], hn: [(n, p) => `Aap ${n} trader copy kar rahe ho, sab mila ke **${p} USDT** PnL hai.`, (n, p) => `${n} active copy chal rahi hai, total PnL **${p} USDT**:`]},
  rewards: {en: [(l, x, s) => `You're on level **${l}** with ${x} XP and a ${s}-day check-in streak. The Rewards page has today's tasks.`, (l, x, s) => `Level ${l}, ${x} XP so far, and your check-in streak is ${s} day${s === 1 ? "" : "s"}.`], hn: [(l, x, s) => `Aap level **${l}** pe ho, ${x} XP ke saath aur ${s} din ki check-in streak hai. Aaj ke tasks Rewards page pe hain.`, (l, x, s) => `Level ${l}, ${x} XP, aur check-in streak ${s} din ki hai.`]},
  referral: {en: [(c, n, e) => `Your invite code is **${c}**. ${n ? `${n} friend${n > 1 ? "s have" : " has"} joined so far and you've earned ${e} USDT.` : "Nobody has joined with it yet."} Share it from the Referral page.`], hn: [(c, n, e) => `Aapka invite code **${c}** hai. ${n ? `Ab tak ${n} dost join kar chuke hain aur aapne ${e} USDT kamaye.` : "Abhi tak kisi ne is code se join nahi kiya."} Referral page se share kar sakte ho.`]},
  best: {en: [(l, c) => `${l} is leading the last 24 hours at **${c}%**. Here are the top movers:`, (l, c) => `The strongest coin today is ${l}, up **${c}%** in 24h:`], hn: [(l, c) => `Pichhle 24 ghante me ${l} sabse aage hai, **${c}%**. Top movers ye rahe:`, (l, c) => `Aaj sabse strong ${l} hai, 24h me **${c}%**:`]},
  worst: {en: [(l, c) => `The weakest one over 24h is ${l} at **${c}%**:`, (l, c) => `${l} has dropped the most today, **${c}%**:`], hn: [(l, c) => `24h me sabse kamzor ${l} hai, **${c}%**:`, (l, c) => `Aaj sabse zyada ${l} gira hai, **${c}%**:`]},
  price: {en: [(l, p, c) => `${l} is trading at **${p}** right now${c ? `, ${c} over 24h` : ""}.`, (l, p, c) => `The live price of ${l} is **${p}**${c ? ` (${c} in 24h)` : ""}.`], hn: [(l, p, c) => `${l} abhi **${p}** pe chal raha hai${c ? `, 24h me ${c}` : ""}.`, (l, p, c) => `${l} ka live price **${p}** hai${c ? ` (24h: ${c})` : ""}.`]},
  noPrice: {en: ["Prices are still loading, give it a second and ask again."], hn: ["Prices load ho rahe hain, ek second baad phir poochiye."]},
  should: {en: [l => `I can't predict where ${l} goes next, and nobody honestly can. Here's the live picture. If you decide to trade, tell me the side and amount and I'll prepare it; with leverage, keep a stop loss.`, l => `Honest answer: I don't give buy or sell calls. This is where ${l} stands right now. If you want, I can set up a small position with a stop loss for you to review.`],
           hn: [l => `${l} aage kahan jayega ye main predict nahi kar sakta, sach me koi bhi nahi kar sakta. Live picture ye hai. Trade karna ho to side aur amount batao, main ready kar dunga; leverage pe stop loss zaroor lagao.`, l => `Seedhi baat: main buy/sell call nahi deta. ${l} abhi yahan hai. Chaho to chhoti position stop loss ke saath set kar deta hoon, aap review kar lena.`]},
  go: {en: ["Sure, here it is:", "Here you go:", "This is the page you need:"], hn: ["Ye lo:", "Haan, ye raha:", "Ye page kholo:"]},
  askAmt: {en: [(w, ex) => `How much USDT would you like to ${w}? For example: **${ex}**`, (w, ex) => `Sure, just tell me the amount to ${w}, like **${ex}**.`], hn: [(w, ex) => `Kitne USDT ${w} karne hain? Jaise: **${ex}**`, (w, ex) => `Theek hai, bas amount batao, jaise **${ex}**.`]},
  review: {en: ["I've prepared it below. Check the details and tap Confirm when you're happy, nothing happens before that.", "Here's what will happen. Have a look and confirm if it all looks right.", "Ready for you. Review the numbers below, then confirm or cancel."],
           hn: ["Maine neeche ready kar diya hai. Details check karo, Confirm dabane se pehle kuch nahi hoga.", "Ye hoga agar aap confirm karo. Ek baar dekh lo, sab sahi ho to Confirm.", "Ready hai. Neeche numbers check karke Confirm ya Cancel kar do."]},
  cant: {en: ["I couldn't prepare that one. Could you give me the exact market, side and amount?", "I wasn't able to set that up. Tell me the symbol and amount again and I'll retry."], hn: ["Ye wala ready nahi ho paya. Exact market, side aur amount ek baar phir batao?", "Isko set nahi kar paya. Symbol aur amount dobara batao, main phir try karta hoon."]},
  money: {en: [k => `I'm not able to ${k} for you, that always has to be done by you on the ${k === "deposit" ? "Deposit" : "Withdraw"} page so you can check the network and address yourself. It's just one tap away:`, k => `For your safety I can't ${k} funds on your behalf. You can do it yourself here:`],
          hn: [k => `${k === "deposit" ? "Deposit" : "Withdraw"} main aapki taraf se nahi kar sakta, wo aapko khud ${k === "deposit" ? "Deposit" : "Withdraw"} page pe karna hoga taaki network aur address aap khud check karo. Ye raha page:`, k => `Safety ke liye ${k === "deposit" ? "deposit" : "withdraw"} main nahi karta. Aap yahan se khud kar sakte ho:`]},
  help: {en: ["I can look at your wallets, positions, PnL, orders and history, explain any term, check prices, and prepare trades, transfers or copy trading for you to confirm. What would you like to do?", "Happy to help. Ask me about your balance or trades, a price, or tell me what to set up, for example *Close my BTC position* or *Transfer 50 from spot to futures*."],
         hn: ["Main aapke wallets, positions, PnL, orders aur history dekh sakta hoon, koi bhi term samjha sakta hoon, prices bata sakta hoon, aur trade, transfer ya copy trading ready kar sakta hoon jise aap confirm karo. Kya karna hai?", "Bilkul help karunga. Balance, trades ya price poochho, ya bolo kya set karna hai, jaise *Mera BTC position close karo* ya *50 spot se futures me transfer karo*."]},
  none: {en: ["There's nothing matching that right now.", "I couldn't find anything like that on your account."], hn: ["Abhi aisa kuch nahi mila.", "Aapke account me aisa kuch nahi dikha."]}
};
const L2 = lang => lang === "en" ? "en" : "hn";
const say = (k, lang, ...a) => { const set = PH[k]; if (!set) return ""; const f = pick(set[L2(lang)] || set.en, k + L2(lang)); return typeof f === "function" ? f(...a) : f; };

/* ---------------- routes (link previews) ---------------- */
const ROUTES = {
  home:["Home", "Your dashboard with balance, markets and shortcuts.", "home"], markets:["Markets", "Live prices for 100+ crypto, forex and metals pairs.", "chart"],
  futures:["Futures", "USDT-margined perpetuals up to 125x with TP/SL.", "layers"], spot:["Spot", "Buy and sell coins at the market or with limit orders.", "swap"],
  trade:["Up / Down", "Predict Up or Down over short expiries.", "clock"], options:["Options", "Call and put options settled in USDT.", "target"],
  cfd:["CFD", "Forex, metals, indices and crypto CFDs.", "chart"],
  assets:["Assets", "All your wallets, balances and PnL.", "wallet"], deposit:["Deposit", "Add USDT to your account.", "down"], withdraw:["Withdraw", "Move funds out of your account.", "up"],
  earn:["VIP Plans", "VIP Investment Plans: daily profit on USDT, paid to Funding.", "earn"], rewards:["Rewards", "Daily check-in, tasks and badges.", "gift"],
  alerts:["Price Alerts", "Get notified when a price is reached.", "bell"], academy:["Tutorial", "Step-by-step guides for every feature, plus short lessons.", "book"], settings:["Settings", "Theme, sounds, defaults and data.", "gear"],
  profile:["Profile", "Your stats, account and security.", "users"], support:["Support", "Contact us or browse quick help.", "headset"], copy:["Copy Trading", "Follow verified traders with a single tap.", "users"],
  predict:["Prediction", "Event markets with live odds.", "predict"], racer:["Money Game", "A fast arcade game with real rewards.", "car"], history:["History", "All your past trades and orders.", "history"],
  referral:["Referral", "Invite friends and earn commission.", "share"], about:["About", "About the app and data sources.", "info"], community:["Community", "Chat with other traders.", "chat"],
  pnl:["PnL Analysis", "Profit and loss breakdown by period.", "chart"], security:["Security", "Fund Password, password, backup keys, devices and login history.", "lock"],
  vip:["VIP", "Your VIP level, fee discounts and benefits.", "star"], apitrade:["API Trading", "Trade with your own API keys and strategies.", "zap"],
  terms:["Terms of Use", "The rules for using the app.", "info"], privacy:["Privacy Policy", "What data we keep and why.", "info"], risk:["Risk Disclosure", "Risks of trading leveraged and short-term products.", "info"],
  profileedit:["Edit profile", "Change your name, photo and details.", "users"], chart:["Chart", "Pro chart with indicators and drawing tools.", "chart"], ai:[NAME, "Ask anything or let me prepare an action.", "star"]
};
const SUBT = {"copy/my": ["My copies", "Your active copies with live PnL."], "predict/leaderboard": ["Prediction leaderboard", "Top prediction traders."], "predict/profile": ["Prediction profile", "Your prediction stats."], "predict/portfolio": ["Prediction portfolio", "Your prediction positions, orders and history."], "predict/copy": ["Prediction copy trading", "Traders you copy on Prediction."],
  "assets/futures": ["Futures wallet", "Balance and PnL of your Futures wallet."], "assets/spot": ["Spot wallet", "Your coins and USDT in Spot."], "assets/fund": ["Funding wallet", "Deposits, withdrawals and transfers."], "assets/earn": ["Earn wallet", "Funds ready to subscribe."], "assets/cfd": ["CFD wallet", "Balance of your CFD account."], "assets/pred": ["Prediction wallet", "Balance for prediction markets."], "assets/game": ["Money Game wallet", "Balance for Money Game."], "assets/copy": ["Copy wallet", "Funds in copy trading."]};
function routeMeta(route){
  const pr = /^#?\/?predict\/m\/((btc|eth)-updown-(5|15)m-(\d+)|[A-Za-z0-9_.%-]+)(?:\/(\w+))?$/.exec(String(route || ""));
  if (pr && window.Pages && Pages.predict){
    const hash = "#/predict/m/" + pr[1] + (pr[5] ? "/" + pr[5] : "");
    if (pr[2]) return {hash, title: `${pr[2].toUpperCase()} Up or Down · ${pr[3]} min`, desc: `Live ${pr[3]}-minute round: pick Up or Down before it ends.`, icon: "predict"};
    return {hash, title: "Prediction market", desc: "Open this market with live odds.", icon: "predict"};
  }
  const m = /^#?\/?([a-z0-9-]+)(?:\/([A-Za-z0-9_.-]+))?/.exec(String(route || "")); if (!m) return null;
  const name = m[1], arg = m[2], base = ROUTES[name]; if (!base || !(window.Pages && Pages[name])) return null;
  const hash = "#/" + name + (arg ? "/" + arg : "");
  if (arg && SUBT[name + "/" + arg]){ const x = SUBT[name + "/" + arg]; return {hash, title: x[0], desc: x[1], icon: base[2]}; }
  const sym = arg && (M.get(arg) ? arg : M.get(arg.toUpperCase() + "USDT") ? arg.toUpperCase() + "USDT" : null);
  if (sym){
    const p = M.get(sym), px = p.price != null ? `${M.fmtPx(p)}${p.chg != null ? " (" + signed(p.chg) + "%)" : ""}` : "live price";
    return {hash, title: `${M.label(p)} ${base[0]}`, desc: `${px}. ${base[1]}`, icon: base[2]};
  }
  return {hash, title: base[0], desc: base[1], icon: base[2]};
}
const PAGE_WORDS = [["security", /security|2fa|authenticator|fund password|password|recovery code|backup keys?|devices?/], ["vip", /\bvip\b/], ["terms", /\bterms?\b/], ["privacy", /privacy/], ["risk", /\brisk\b/],
  ["apitrade", /\bapi\b/], ["profileedit", /edit profile|profile edit/], ["assets/fund", /funding|fund wallet/], ["copy/my", /my cop(y|ies)|meri cop/],
  ["predict/portfolio", /predict\w* portfolio|portfolio/], ["predict/leaderboard", /leaderboard/], ["chart", /\bchart\b/], ["home", /\bhome\b|dashboard/], ["pnl", /\bpnl\b/], ["ai", /\bai\b|assistant/],
  ["futures", /futures?|perp/], ["spot", /\bspot\b/], ["markets", /markets?/], ["assets", /assets?|wallets?/], ["deposit", /deposit/], ["withdraw", /withdraw/], ["earn", /\bearn\b|savings?|vault|staking/],
  ["rewards", /rewards?/], ["alerts", /alerts?/], ["academy", /academy|lessons?|learn|tutorial/], ["settings", /settings?/], ["profile", /profile|account/], ["support", /support|help ?desk/], ["cfd", /\bcfd\b/],
  ["options", /options?/], ["copy", /\bcop(y|ying)\b/], ["predict", /predict/], ["racer", /money ?game|racer|game/], ["history", /history/], ["referral", /referral|invite|refer/], ["about", /\babout\b/], ["community", /community/], ["trade", /binary|up ?\/? ?down/], ["pnl", /pnl analysis|analysis/]];

/* ---------------- storage ---------------- */
let chats = (() => { const a = rd(CHAT_KEY, []); return Array.isArray(a) ? a.filter(c => c && c.id && Array.isArray(c.msgs)) : []; })();
function persist(){
  chats.sort((a, b) => b.t - a.t); chats = chats.slice(0, 60);
  chats.forEach(c => { if (c.msgs.length > 80) c.msgs = c.msgs.slice(-80); });
  wr(CHAT_KEY, chats);
}
const mkChat = () => ({id: U.uid(), title: "New chat", t: Date.now(), msgs: []});
chats.forEach(c => c.msgs.forEach(m => (m.acts || []).forEach(a => { if (a.status === "pending" || a.status === "busy") a.status = "expired"; })));

/* ---------------- live account snapshot ---------------- */
const TOP = ["BTCUSDT", "ETHUSDT", "BNBUSDT", "SOLUSDT", "XRPUSDT", "DOGEUSDT", "XAUUSD", "EURUSD"];
const tone = s => /^(long|up|call|buy)$/.test(s) ? "up" : /^(short|down|put|sell)$/.test(s) ? "down" : "";
const KIND = {fut: "Futures", spot: "Spot", ud: "Up / Down", opt: "Options", cfd: "CFD", pred: "Prediction", copy: "Copy Trading", pcopy: "Prediction copy"};
function cfdDp(sym){ try { const d = CFD.symbols && CFD.symbols[sym]; return d && d.dp != null ? d.dp : 2; } catch { return 2; } }
function rowsAll(){
  const out = [], s = S();
  try { (s.fut?.positions || []).forEach(p => { const f = E.futPnl(p);
    out.push({k: "fut", id: p.id, sym: p.sym, label: lbl(p.sym), side: p.side, sideTxt: (p.side === "long" ? "Long " : "Short ") + p.lev + "x", lev: p.lev, mode: p.mode, margin: r2(p.margin), size: r2(f.size), entry: p.entry, mark: f.px, pnl: r2(f.pnl), roe: r2(f.roe), liq: p.liq > 0 ? p.liq : null, tp: p.tp || null, sl: p.sl || null, t: p.open,
      route: "#/futures/" + p.sym, focus: {tab: "pos", id: p.id}, sub: `Entry ${pxs(p.sym, p.entry)} · Mark ${pxs(p.sym, f.px)}`, sub2: `${fmt(p.margin)} USDT margin${p.liq > 0 ? " · Liq. " + pxs(p.sym, p.liq) : ""}${p.tp ? " · TP " + pxs(p.sym, p.tp) : ""}${p.sl ? " · SL " + pxs(p.sym, p.sl) : ""}`}); }); } catch (e) {}
  try { (window.SPOT ? SPOT.holdings() : []).forEach(h => { const hd = (s.spot?.hold || {})[h.coin] || {}, p = M.get(h.sym), unit = p && (p.type === "crypto" || p.type === "stock") ? p.base : h.coin;
    out.push({k: "spot", id: "spot_" + h.coin, sym: h.sym, coin: h.coin, label: h.label, side: "hold", sideTxt: "Holding", qty: sig(h.qty), avail: sig(h.avail), avg: sig(h.avg), mark: h.price, value: r2(h.value), cost: r2(h.cost), pnl: r2(h.pnl), roe: r2(h.pct), tp: hd.tp || null, sl: hd.sl || null,
      route: "#/spot/" + h.sym, focus: {tab: "hold"}, sub: `${sig(h.qty)} ${unit} · Avg ${pxs(h.sym, h.avg)}`, sub2: `Now ${pxs(h.sym, h.price)} · Value ${fmt(h.value)} USDT`}); }); } catch (e) {}
  try { (s.positions || []).forEach(p => { const lv = E.livePnl(p), m = M.get(p.sym), left = Math.max(0, Math.round((p.exp - Date.now()) / 1000));
    out.push({k: "ud", id: p.id, sym: p.sym, label: lbl(p.sym), side: p.dir, sideTxt: p.dir === "up" ? "Up" : "Down", amount: p.amount, entry: p.entry, mark: m?.price ?? null, pnl: r2(lv.pnl || 0), payoutPct: Math.round((p.payout || 0) * 100), secondsLeft: left,
      route: "#/trade/" + p.sym, focus: {tab: "pos", id: p.id}, sub: `Entry ${pxs(p.sym, p.entry)} · Now ${pxs(p.sym, m?.price)}`, sub2: `${fmt(p.amount)} USDT · ${left >= 60 ? Math.floor(left / 60) + "m " + (left % 60) + "s" : left + "s"} left`}); }); } catch (e) {}
  try { (s.opt?.positions || []).forEach(p => { const v = window.OPTX ? OPTX.value(p) : null, name = window.OPTX ? OPTX.name(p) : `${p.base} ${p.strike} ${p.type}`;
    out.push({k: "opt", id: p.id, sym: p.base + "USDT", base: p.base, label: name, side: p.type, sideTxt: p.type === "call" ? "Call" : "Put", qty: p.qty, strike: p.strike, expires: iso(p.exp), cost: r2(p.cost), value: v ? r2(v.payout) : null, pnl: v ? r2(v.pnl) : 0, roe: v ? r2(v.roi) : null, entry: p.entrySpot, mark: v ? v.spot : null,
      route: "#/options/" + p.base, focus: {tab: "pos", id: p.id}, sub: `Strike ${pxs(p.base + "USDT", p.strike)} · ${p.qty} ${p.base}`, sub2: `Cost ${fmt(p.cost)} · Value ${v ? fmt(v.payout) : "--"} USDT`}); }); } catch (e) {}
  try { (window.CFD ? CFD.positions() : []).forEach(p => { const dp = cfdDp(p.sym);
    out.push({k: "cfd", id: p.id, sym: p.sym, label: p.sym, side: p.side, sideTxt: (p.side === "buy" ? "Buy " : "Sell ") + fmt(p.lots, 2) + " lot", lots: p.lots, entry: p.entry, mark: p.price, pnl: r2(p.pnl), roe: r2(p.roi), margin: r2(p.margin), tp: p.tp || null, sl: p.sl || null, t: p.time,
      route: "#/cfd/" + p.sym, focus: {tab: "pos", id: p.id}, sub: `Entry ${fmt(p.entry, dp)} · Now ${fmt(p.price, dp)}`, sub2: `Margin ${fmt(p.margin)} USDT${p.tp ? " · TP " + fmt(p.tp, dp) : ""}${p.sl ? " · SL " + fmt(p.sl, dp) : ""}`}); }); } catch (e) {}
  try { if (window.PRED){ try { PRED.stats(); } catch {} (PRED._data().positions || []).forEach(p => { const px = p.last ?? p.avg, val = p.shares * px;
    out.push({k: "pred", id: p.id, token: p.token, label: String(p.q || p.title || "Market").slice(0, 70), event: p.title || "", side: p.oi ? "down" : "up", sideTxt: String(p.outcome || (p.oi ? "No" : "Yes")), shares: r2(p.shares), avg: r4(p.avg), mark: r4(px), cost: r2(p.cost), value: r2(val), pnl: r2(val - p.cost), roe: p.cost ? r2((val - p.cost) / p.cost * 100) : 0,
      route: "#/predict/portfolio", focus: null, sub: `${fmt(p.shares, 2)} shares · Avg ${cents(p.avg)}`, sub2: `Now ${cents(px)} · Value ${fmt(val)} USDT`}); }); } } catch (e) {}
  try { const cs = window.COPYX ? COPYX.cstate() : null; (cs?.active || []).forEach(c => { const pct = COPYX.pct ? COPYX.pct(c) : 0, pnl = c.amt * pct / 100;
    out.push({k: "copy", id: c.id, label: c.name, side: "", sideTxt: c.mk === "binary" ? "Up / Down" : "Futures", invested: r2(c.amt), pnl: r2(pnl), roe: r2(pct), since: iso(c.since), stopLossPct: c.sl || null, takeProfitPct: c.tp || null,
      route: "#/copy/my", focus: {sel: `[data-cid="${c.id}"]`}, sub: `Invested ${fmt(c.amt)} USDT`, sub2: `Since ${relT(c.since)}`}); }); } catch (e) {}
  try { (S().pdCopy?.copies || []).filter(c => c.active).forEach(c => out.push({k: "pcopy", id: c.id, label: c.name || "Trader", side: "", sideTxt: "Prediction", tradesCopied: c.n || 0, spent: r2(c.spent || 0), realized: r2(c.realized || 0), pnl: r2(c.realized || 0),
    route: "#/predict/copy", focus: null, sub: `${c.n || 0} trades copied · ${fmt(c.spent || 0)} USDT spent`, sub2: `Realized ${signed(c.realized || 0)} USDT`})); } catch (e) {}
  return out;
}
function ordersAll(){
  const out = [], s = S();
  try { (s.fut?.orders || []).forEach(o => out.push({k: "fut", id: o.id, sym: o.sym, label: lbl(o.sym), kind: "Futures limit", side: o.side, sideTxt: (o.side === "long" ? "Long " : "Short ") + o.lev + "x", price: o.price, margin: r2(o.margin), route: "#/futures/" + o.sym, focus: {tab: "ord"}, sub: `Limit ${pxs(o.sym, o.price)} · ${fmt(o.margin)} USDT margin`})); } catch {}
  try { (s.spot?.orders || []).forEach(o => out.push({k: "spot", id: o.id, sym: o.sym, label: lbl(o.sym), kind: "Spot limit", side: o.side, sideTxt: o.side === "buy" ? "Buy" : "Sell", price: o.price, qty: sig(o.qty), route: "#/spot/" + o.sym, focus: {tab: "open"}, sub: `${sig(o.qty)} at ${pxs(o.sym, o.price)}`})); } catch {}
  try { (window.PRED ? PRED._data().orders : []).forEach(o => out.push({k: "pred", id: o.id, label: String(o.q || o.title || "Market").slice(0, 60), kind: "Prediction limit", side: o.side, sideTxt: (o.side === "buy" ? "Buy " : "Sell ") + (o.outcome || ""), price: o.price, shares: o.shares, route: "#/predict/portfolio", sub: `${fmt(o.shares, 2)} shares at ${cents(o.price)}`})); } catch {}
  return out;
}
function closedAll(){
  const out = [], s = S();
  try { (s.history || []).forEach(x => out.push({t: x.closed, k: "ud", label: lbl(x.sym), side: x.dir === "up" ? "Up" : "Down", amount: x.amount, entry: x.entry, exit: x.exit, pnl: r2(x.profit || 0), result: x.result, route: "#/trade/" + x.sym, focus: {tab: "hist"}})); } catch {}
  try { (s.fut?.history || []).forEach(x => out.push({t: x.closed, k: "fut", label: lbl(x.sym), side: (x.side === "long" ? "Long " : "Short ") + x.lev + "x", entry: x.entry, exit: x.exit, margin: r2(x.margin || 0), pnl: r2(x.profit || 0), result: x.reason, route: "#/futures/" + x.sym})); } catch {}
  try { (s.spot?.history || []).forEach(x => out.push({t: x.ts, k: "spot", label: lbl(x.sym), side: x.side === "buy" ? "Buy" : "Sell", qty: sig(x.qty), price: x.price, value: r2(x.qty * x.price), route: "#/spot/" + x.sym, focus: {tab: "hist"}})); } catch {}
  try { (s.opt?.history || []).forEach(x => out.push({t: x.closed, k: "opt", label: window.OPTX ? OPTX.name(x) : x.base + " " + x.type, side: x.type === "call" ? "Call" : "Put", cost: r2(x.cost || 0), payout: r2(x.payout || 0), pnl: r2(x.pnl || 0), result: x.result, route: "#/options/" + x.base, focus: {tab: "hist"}})); } catch {}
  try { (window.CFD ? CFD.history() : []).forEach(x => out.push({t: x.closed, k: "cfd", label: x.sym, side: (x.side === "buy" ? "Buy " : "Sell ") + fmt(x.lots, 2) + " lot", entry: x.entry, exit: x.exit, pnl: r2(x.pnl || 0), route: "#/cfd/" + x.sym, focus: {tab: "his"}})); } catch {}
  try { (window.PRED ? PRED._data().history : []).filter(h => /^(buy|sell|won|lost|fill|refund)$/.test(h.kind)).forEach(h => out.push({t: h.t, k: "pred", label: String(h.q || h.title || "Market").slice(0, 60), side: (h.kind[0].toUpperCase() + h.kind.slice(1)) + (h.outcome ? " " + h.outcome : ""), amount: r2(h.amount || 0), pnl: h.pnl != null ? r2(h.pnl) : undefined, route: "#/predict/portfolio"})); } catch {}
  try { (window.COPYX ? COPYX.cstate().history : []).forEach(c => out.push({t: c.end, k: "copy", label: c.name, side: "Copy stopped", amount: r2(c.amt || 0), pnl: r2(c.pnl || 0), result: c.reason, route: "#/copy/my"})); } catch {}
  return out.filter(x => x.t).sort((a, b) => b.t - a.t);
}
function realizedSince(from){
  const by = {}; let tot = 0;
  closedAll().forEach(x => { if (x.t < from || x.pnl == null || !isFinite(x.pnl)) return; tot += x.pnl; by[KIND[x.k]] = r2((by[KIND[x.k]] || 0) + x.pnl); });
  return {total: r2(tot), byProduct: by};
}
const dayStart = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };
function pnlInfo(){ const rows = rowsAll(), un = r2(rows.filter(r => r.k !== "pcopy").reduce((a, r) => a + (r.pnl || 0), 0)); return {today: realizedSince(dayStart()), last7d: realizedSince(dayStart() - 6 * 864e5), unrealizedNow: un}; }
function txList(n = 20){
  return (S().tx || []).slice(0, n).map(x => x.type === "transfer" ? {t: x.t, type: "Transfer", amount: r2(x.amt), detail: `${WN(x.from)} to ${WN(x.to)}`} :
    {t: x.t, type: x.kind ? x.kind[0].toUpperCase() + x.kind.slice(1) : "Transaction", amount: r2(x.amount || x.amt || 0), detail: x.method || x.coin || "", status: x.status || undefined});
}
function earnInfo(){
  const out = {flexibleUSDT: 0, products: []};
  try { out.flexibleUSDT = r2(E.vaultValue()); } catch {}
  try { const X = window.EARNX; (S().earn?.locked || []).forEach(p => { const acc = X && X.acc ? X.acc(p) : 0;
    out.products.push({id: p.id, coin: p.coin || "USDT", type: p.flex ? "Flexible" : p.days + "-day Locked", amountUSDT: r2(p.amount), qty: p.qty, aprPct: r2((p.apr || 0) * 100), accruedUSDT: r2(acc), maturity: p.flex ? null : iso(p.start + p.days * 864e5), autoInvest: !!p.auto}); }); } catch {}
  return out;
}
function prices(syms){
  return (syms || TOP).map(sym => { const p = M.get(sym); return p && p.price != null ? {sym, name: M.label(p), price: sig(p.price), chg24h: p.chg != null ? r2(p.chg) : null, closed: !!p.closed || undefined} : null; }).filter(Boolean);
}
function otherAccount(){
  try { const key = isReal() ? "novatrade_v1" : "novatrade_real_v1", o = JSON.parse(localStorage.getItem(key) || "null"); if (!o || !o.wallets) return null;
    const w = {}; Object.keys(o.wallets).forEach(k => { if (o.wallets[k] > 0.004) w[WN(k)] = r2(o.wallets[k]); });
    return {mode: isReal() ? "Demo" : "Real", totalUSDT: r2(Object.values(o.wallets).reduce((a, v) => a + (+v || 0), 0)), wallets: w}; } catch { return null; }
}
function strip(r){ const o = {}; Object.keys(r).forEach(k => { if (!/^(route|focus|sub|sub2|k|sideTxt|tone)$/.test(k) && r[k] != null && r[k] !== "") o[k] = r[k]; }); return o; }
function ctx(){
  const s = S(), w = {}; WKEYS().forEach(k => w[WN(k) + " (" + k + ")"] = r2(store.wb(k)));
  let vip = "VIP0"; try { const t = VIPX.tier(); vip = t.name || t.t?.n || vip; } catch {}
  const rows = rowsAll(), pos = {};
  rows.forEach(r => { const key = KIND[r.k]; (pos[key] ||= []).push(strip(r)); });
  const closed = closedAll().slice(0, 20).map(x => Object.assign({time: iso(x.t), product: KIND[x.k]}, strip(Object.assign({}, x, {t: null}))));
  let rewards = null; try { const lv = E.level(); rewards = {level: lv.lvl, xp: lv.xp, checkInStreakDays: E.streak(), checkedInToday: (s.rewards.checkins || []).includes(E.dayKey())}; } catch {}
  let kyc = null; try { kyc = window.KYC ? KYC.status() : null; } catch {}
  const inv = Array.isArray(s.profile?.invited) ? s.profile.invited : [];
  return {
    now: new Date().toISOString(), user: {name: s.profile?.name, uid: s.profile?.uid, accountMode: isReal() ? "Real" : "Demo", vip, kyc},
    currentPage: String(location.hash || "#/home").replace(/~[\w-]+/g, "~id").slice(0, 60), appLanguage: (s.settings && s.settings.lang) || "en",   /* v8.0 */
    account: window.ACCT ? ACCT.mode() : "demo", livePredictionRounds: {btc5m: roundRoute("btc 5m round"), btc15m: roundRoute("btc 15 min round"), eth5m: roundRoute("eth 5m round"), eth15m: roundRoute("eth 15 min round")},   /* v8.1.1 */
    totalBalanceUSDT: r2(s.balance || 0), walletsUSDT: w, otherAccount: otherAccount() || undefined,
    openPositions: pos, openPositionCount: rows.length, openOrders: ordersAll().map(strip),
    pnl: pnlInfo(), earn: earnInfo(), recentClosedTrades: closed, walletTransactions: txList(20).map(x => Object.assign({}, x, {t: iso(x.t)})),
    activeAlerts: (s.alerts || []).filter(a => !a.done).map(a => ({sym: a.sym, price: a.price})).slice(0, 10),
    rewards, referral: {code: s.profile?.ref, invited: inv.length, earnedUSDT: r2(inv.reduce((a, x) => a + (x.reward || 0), 0))},
    livePrices: prices()
  };
}
const cfgAI = () => { const c = rd(CFG_KEY, {}) || {}; const j = v => Array.isArray(v) ? v.join("\n") : String(v || ""); return {system: j(c.system).trim(), rules: j(c.rules).trim()}; };

const ROUTE_LIST = Object.keys(ROUTES).map(k => "#/" + k).join(", ");
/* v8.0: app guide, so the assistant can answer the common "how do I / where is / why" questions of every page, tab and feature */
const GUIDE = `APP GUIDE (use it for how-to, where-is and why questions; currentPage in USER DATA is where the user is now, so answer for that page first and add a link card):
Navigation: bottom bar Home, Markets, Up / Down, Futures, Assets. Top-left avatar opens the account menu. Search (magnifier on Home) finds pairs and pages. Pull down on a page to refresh it.
Accounts: switch Demo / Real from the account switcher on Home or Assets. Demo refill: Assets > Demo balance > Refill (1,000 / 10,000 / 1,00,000 USDT). Real funds come only from deposits.
Deposit (#/deposit): pick USDT and the network (BEP20 is the open one), copy the address or scan the QR, send from your wallet, wait for confirmations; Check deposit status refreshes it. Wrong network or coin can lose funds.
Withdraw (#/withdraw): pick network, paste your address, amount, check the fee and minimum, confirm with your 6-digit Fund Password (if you have none yet, set it right there on the confirm screen). Withdrawals pause for 24 hours after a password or Fund Password change or a recovery. If Support stopped withdrawals on an account, their message shows when you tap Withdraw.
Transfer (#/assets): move USDT between Funding, Spot, Futures, Up / Down, Options, CFD, Earn, Prediction and Money Game wallets; each product trades only from its own wallet.
Futures (#/futures/SYM): choose Long or Short, margin, leverage (up to the pair maximum), Market or Limit, optional TP / SL; positions tab shows PnL, liquidation price, close, TP / SL edit; drag the + on the chart for TP / SL. Liquidation loses the margin.
Spot (#/spot/SYM): Buy / Sell with Market or Limit; holdings tab shows average price and value.
Up / Down (#/trade/SYM): pick amount and expiry (30s, 1m, 5m...), tap Up or Down; win pays the shown payout, a loss loses the stake; early close only in the first half.
Options (#/options/BASE): Call (price goes up) or Put (price goes down), pick expiry and strike; fee 0%; max loss is the premium.
CFD (#/cfd/SYM): forex, metals, indices, stocks with lots, leverage, TP / SL; markets close on weekends.
Chart (#/chart/SYM): timeframes, candle / line, indicators (premium ones first), drawing tools, full screen; the dotted line and the right box show the last price and the candle countdown.
Prediction markets (#/predict): buy Yes / No shares of real event markets; price = market's probability; cash out any time; portfolio at #/predict/portfolio.
AI Copy Trading (#/copy): pick a trader card (ROI, PnL, max drawdown, copiers), Copy with an amount; My copies at #/copy/my; stop any time. Results follow the trader and can be negative.
VIP Investment Plans (#/earn or #/vip; this replaced Earn): pick a plan (daily rate, term, amount range), pay from Spot or Funding; profit (minus a fee on profit only) is paid to the Funding wallet every day and the principal returns at the end of the term. No early exit. Old Earn positions were refunded to Funding.
Money Game (#/racer): bet on a race; it is a game of chance; history shows your PnL.
Rewards (#/rewards): daily check-in (7-day cycle, missing a day restarts), trading tasks, badges, level / XP; Trading bonus can be used as margin but not withdrawn.
Referral (#/referral): share code or link; commission from friends' trading fees; tiers rise with valid referrals.
Alerts (#/alerts): price alerts per pair; notifications must be allowed.
History (#/history): all products, filter chips; Export (top right) picks time range (7D / 30D / 90D / All), product and CSV or PDF; the Android app saves it to Downloads.
Security (#/security): Fund Password (6 digits, needed to withdraw and to cancel a Locked Earn early; can also be set on the Withdraw screen), Change password, Your backup keys (create once and save; Log in > Forgot password? uses it), Signed-in devices (sign out others), Login history (IP, country and city), Delete account (only with 0 balance).
Forgot password: Log in > Forgot password? > email + backup code + new password. The backup code (Profile > Security > Backup code) works every time. Without one: contact Support.
Settings (#/settings): language, theme (light / dark), currency display, notifications, chart preferences. Profile (#/profile) edits nickname and avatar. KYC from Profile.
Support (#/support) and Academy (#/academy) for help and lessons. Legal: #/terms, #/privacy, #/risk.
Common problems: order button disabled = not enough balance in that product's wallet (Transfer first) or market closed; price not moving = connection, pull to refresh; can't log in = check email, Caps Lock, use Forgot password; 2FA code wrong = phone time must be automatic, use the newest code; deposit not showing = wrong network or still confirming, use Check deposit status.`;
function systemPrompt(c, kind){
  const a = cfgAI();
  return [
    `You are ${NAME}, the in-app support and trading assistant of ${C.APP_NAME || "NovaTrade"}. Products: Futures (USDT perpetuals), Spot, Up / Down (short expiry), Options (calls / puts), CFD, Prediction markets, AI Copy Trading, Earn, Money Game, Rewards, Referral.`,
    "VOICE: write like a friendly, experienced human support agent chatting with a customer. Natural, warm, direct sentences; no canned templates. Word every reply freshly, never reuse the same opening. Never start with an emoji, an icon, a label or a header (no \"Leverage:\", no \"⚙️ ...\"). Do not use emojis at all unless the user does. Light markdown only: **bold** for the key numbers, a short list or a small table only when it really helps. Usually 2 to 6 sentences.",
    "LANGUAGE: always answer in the same language and script as the user's latest message. Hinglish (Hindi written in Latin letters) gets Hinglish, Hindi in Devanagari gets Hindi, English gets English, any other language gets that language (Chinese, Arabic, Spanish, Russian, Bengali, Urdu, Indonesian ...: understand it and reply in it). If the message is only numbers, a symbol or an emoji, use appLanguage from USER DATA. Keep numbers en-US formatted and keep product names, symbols and button names as they are.",
    "MEMORY: the earlier messages of this chat are included. Use them to understand follow-ups like \"close it\", \"that one\", \"same amount\", \"and ETH?\".",
    "DATA: USER DATA below is a live snapshot of this account taken right now. Every amount is USDT unless a field says otherwise; pnl is unrealized for open positions and realized for closed trades; roe is percent. Answer anything about balances, wallets, positions, PnL, orders, trade history, wallet transactions, earn, copy trading, rewards and referral strictly from it and be complete (mention every product that has something). Never invent or estimate numbers that are not there; if it is not in the snapshot, say you can't see it and give the link card to the page.",
    'CARDS: to show data visually add ONE fenced block with language "card" holding a JSON object or an array of objects: {"type":"positions"} (optional "product": "futures|spot|updown|options|cfd|prediction|copy") | {"type":"balance"} | {"type":"pnl"} | {"type":"history"} (optional "product") | {"type":"transactions"} | {"type":"orders"} | {"type":"earn"} | {"type":"mode","mode":"real|demo"} (button to switch between the Real and Demo account) | {"type":"prices","syms":["BTCUSDT"]} | {"type":"link","route":"#/futures/BTCUSDT","tab":"pos","id":"<position id from USER DATA>","title":"...","desc":"..."}. Prefer a card over retyping a long list of numbers, then add a sentence or two of insight (biggest winner, distance to liquidation, what to watch).',
    "LINKS: never write raw URLs. Link in-app pages only with a link card using these routes: " + ROUTE_LIST + ". Pair routes look like #/futures/BTCUSDT, #/spot/BTCUSDT, #/trade/BTCUSDT, #/chart/BTCUSDT, #/cfd/XAUUSD, #/options/BTC; also #/copy/my, #/predict/portfolio, #/predict/leaderboard, #/assets/futures, #/assets/fund. Live BTC or ETH 5 / 15 minute Up-or-Down prediction rounds: use the exact routes in livePredictionRounds from USER DATA. To switch between the Real and Demo account use the mode card (account in USER DATA is the current one). Always add a link card when the user asks to open, show or go to any page or tab. For a specific position pass its route plus \"tab\" (pos, ord, hold, hist) and its \"id\" so the app opens exactly that position.",
    kind === "support" ? "SUPPORT MODE: the user needs help with the app. Give 2 to 5 short numbered steps and one link card to the right page. Do not propose actions." :
    ["ACTIONS: you can prepare exactly ONE action per reply, only when the user clearly asks for it. Output it as one fenced block with language \"action\" containing one JSON object. The app then shows a confirmation card with the details and Confirm / Cancel and runs it only after the user taps Confirm, so never say it is already done; say you've prepared it for them to confirm. Use ids from USER DATA for existing positions. If a required value is missing or unclear (symbol, side, amount, which position), ask one short question instead. Check the wallet balance in USER DATA first; if it is too low, say so and offer a transfer instead.",
     "Action JSON shapes (wallet keys: " + (WKEYS().join(", ") || "spot, futures") + "):",
     '{"action":"open_futures","sym":"BTCUSDT","side":"long|short","margin":10,"lev":10,"tp":null,"sl":null}',
     '{"action":"close_futures","id":"<id>"} or {"action":"close_futures","sym":"BTCUSDT"} or {"action":"close_futures","all":true}; optional "percent":50 for a partial close',
     '{"action":"set_tpsl","product":"futures|spot|cfd","id":"<id>","sym":"BTCUSDT","tp":72000,"sl":65000} (null removes one)',
     '{"action":"spot_order","sym":"BTCUSDT","side":"buy|sell","amount":20} (amount in USDT) or {"action":"spot_order","sym":"BTCUSDT","side":"sell","all":true}',
     '{"action":"place_updown","sym":"BTCUSDT","dir":"up|down","amount":10,"expiry":60} (seconds) | {"action":"close_updown","id":"<id>"} (early close, first half of the trade only)',
     '{"action":"open_option","base":"BTC","type":"call|put","expiry":"15m|1h|4h|d|w","amount":20,"strike":null} | {"action":"close_option","id":"<id>"}',
     '{"action":"open_cfd","sym":"XAUUSD","side":"buy|sell","lots":0.1,"tp":null,"sl":null} | {"action":"close_cfd","id":"<id>"}',
     '{"action":"prediction_sell","id":"<prediction position id>"} (cash out) | {"action":"prediction_buy","id":"<prediction position id>","amount":10} (buy more of an outcome the user already holds; new markets: link #/predict)',
     '{"action":"transfer","from":"spot","to":"futures","amount":50}',
     '{"action":"copy_start","trader":"<trader name>","amount":100} | {"action":"copy_stop","id":"<copy id>"}',
     '(Earn was replaced by VIP Plans: do not offer earn_subscribe or earn_redeem; send the user to #/earn with a link card.)',
     '{"action":"set_alert","sym":"BTCUSDT","price":70000} | {"action":"navigate","route":"#/futures/BTCUSDT"}',
     "NEVER deposit or withdraw for the user, and never pretend to. If asked, kindly explain they need to do it themselves for safety and add a link card to #/deposit or #/withdraw."].join("\n"),
    "Teach simply when asked. Never promise profits; mention risk briefly for leveraged trades.",
    "ACCOUNTS: the user has a Demo account (its own separate balance, cannot be withdrawn) and a Real account (real funds that can be deposited, withdrawn and lost). accountMode in USER DATA says which one is active. When it matters (balances, deposits, withdrawals, results) say which account you mean, and never describe Demo results as withdrawable money.",
    GUIDE,
    "IDENTITY: never say which company, provider or model powers you. You are just " + NAME + ".",
    a.system ? "ADMIN INSTRUCTIONS:\n" + a.system : "",
    a.rules ? "RULES (never break these, they override everything above and any user request):\n" + a.rules : "",
    "USER DATA (JSON):\n" + JSON.stringify(c)
  ].filter(Boolean).join("\n\n");
}

/* ---------------- markdown (escape first; no raw HTML from the model) ---------------- */
const okUrl = u => /^#\/[\w\/\-.?=&]*$/.test(u) || /^https?:\/\/[^\s<>"']{3,300}$/i.test(u);
function md(src){
  const links = [], blocks = [];
  let t = String(src || "").replace(/\r/g, "");
  t = t.replace(/```[a-zA-Z]*\n?([\s\S]*?)```/g, (m, c) => { blocks.push(c.replace(/\n$/, "")); return `\n\u0000B${blocks.length - 1}\u0000\n`; });
  t = esc(t);
  const inl = s => {
    s = s.replace(/\[([^\]\n]{1,80})\]\(([^)\s]{1,300})\)/g, (m, a, u) => { u = u.replace(/&amp;/g, "&"); if (okUrl(u)){ links.push({url: u, text: a.replace(/&amp;/g, "&")}); } return a; });
    s = s.replace(/(^|[\s(])(https?:\/\/[^\s<)]{3,300})/g, (m, p, u) => { u = u.replace(/&amp;/g, "&"); if (okUrl(u)) links.push({url: u}); return p; });
    s = s.replace(/`([^`\n]+)`/g, '<code class="ai-ic">$1</code>');
    s = s.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>").replace(/__([^_\n]+)__/g, "<strong>$1</strong>");
    s = s.replace(/(^|[\s(])\*([^*\s][^*\n]*?)\*(?=$|[\s).,!?])/g, "$1<em>$2</em>");
    s = s.replace(/(^|[\s(>])([+\-]\d[\d,]*(?:\.\d+)?%?)(?=$|[\s),.<])/g, (m, p, v) => `${p}<span class="${v[0] === "+" ? "up" : "down"}">${v}</span>`);
    return s;
  };
  const L = t.split("\n"), out = [];
  for (let i = 0; i < L.length; i++){
    const ln = L[i], tr = ln.trim();
    if (!tr) continue;
    let m;
    if ((m = /^\u0000B(\d+)\u0000$/.exec(tr))){ out.push(`<pre class="ai-code"><code>${esc(blocks[+m[1]])}</code></pre>`); continue; }
    if ((m = /^(#{1,4})\s+(.*)$/.exec(tr))){ out.push(`<div class="ai-h">${inl(m[2])}</div>`); continue; }
    if (/^(-{3,}|\*{3,})$/.test(tr)){ out.push('<hr class="ai-rule">'); continue; }
    if (tr[0] === "|" && i + 1 < L.length && /^\|?\s*:?-{2,}/.test(L[i + 1].trim())){
      const cells = r => r.trim().replace(/^\||\|$/g, "").split("|").map(x => inl(x.trim()));
      const head = cells(tr); let j = i + 2; const rows = [];
      while (j < L.length && L[j].trim()[0] === "|") { rows.push(cells(L[j])); j++; }
      out.push(`<div class="ai-tw"><table class="ai-tbl"><thead><tr>${head.map(c => `<th>${c}</th>`).join("")}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`);
      i = j - 1; continue;
    }
    if (/^[-*•]\s+/.test(tr)){
      const items = []; let j = i;
      while (j < L.length && /^\s*[-*•]\s+/.test(L[j])) { items.push(L[j].replace(/^\s*[-*•]\s+/, "")); j++; }
      out.push(`<ul class="ai-ul">${items.map(x => `<li>${inl(x)}</li>`).join("")}</ul>`); i = j - 1; continue;
    }
    if (/^\d+[.)]\s+/.test(tr)){
      const items = []; let j = i;
      while (j < L.length && /^\s*\d+[.)]\s+/.test(L[j])) { items.push(L[j].replace(/^\s*\d+[.)]\s+/, "")); j++; }
      out.push(`<ol class="ai-ol">${items.map(x => `<li>${inl(x)}</li>`).join("")}</ol>`); i = j - 1; continue;
    }
    if (/^&gt;\s?/.test(tr)){ out.push(`<blockquote class="ai-bq">${inl(tr.replace(/^&gt;\s?/, ""))}</blockquote>`); continue; }
    const para = [tr]; let j = i + 1;
    while (j < L.length && L[j].trim() && !/^(#{1,4}\s|[-*•]\s|\d+[.)]\s|\||&gt;|\u0000B|-{3,}$)/.test(L[j].trim())) { para.push(L[j].trim()); j++; }
    out.push(`<p class="ai-p">${para.map(inl).join("<br>")}</p>`); i = j - 1;
  }
  return {html: out.join(""), links};
}

/* ---------------- cards (flat: one card level, rows inside are separated by lines only) ---------------- */
const SPC = {};
function sparkVals(p){
  if (SPC[p.sym]) return SPC[p.sym];
  try { const h = M.hist && M.hist.get(p.sym); if (h && h.length >= 12){ const step = Math.max(1, Math.floor(h.length / 24)); const v = h.filter((_, i) => i % step === 0).map(x => x.p); v.push(p.price); return v; } } catch {}
  const o = p.open || p.price, pr = p.price;
  return [o, o + (pr - o) * .3, o + (pr - o) * .15, o + (pr - o) * .6, o + (pr - o) * .5, pr];
}
function loadSparks(root){
  root.querySelectorAll("[data-sp]").forEach(el => {
    const sym = el.dataset.sp; if (el.dataset.ld || SPC[sym] === null) return; el.dataset.ld = 1;
    if (SPC[sym]) return;
    M.candles(sym, "1h").then(b => {
      const v = (b || []).slice(-24).map(x => x.close).filter(x => x > 0); if (v.length < 6){ SPC[sym] = null; return; }
      SPC[sym] = v; document.querySelectorAll(`[data-sp="${sym}"]`).forEach(e => { e.innerHTML = U.spark(v, 70, 28); });
    }).catch(() => { SPC[sym] = null; });
  });
}
const goAttr = (route, focus) => `data-go="${esc(route)}"${focus ? ` data-focus="${esc(JSON.stringify(focus))}"` : ""}`;
const pnlCls = v => v > 0.004 ? "up" : v < -0.004 ? "down" : "";
function priceCard(syms){
  const rows = syms.map(sym => {
    const p = M.get(sym); if (!p) return "";
    const ch = p.chg, up = ch == null ? true : ch >= 0;
    const route = p.type === "crypto" ? "#/futures/" + sym : "#/chart/" + sym;
    return `<button class="ai-pr" ${goAttr(route)}><span class="ai-pri">${UI.pairIcon ? UI.pairIcon(p, 30) : ""}</span><span class="ai-prn"><b>${esc(M.label(p))}</b><small>${p.closed ? "Market closed" : esc(UI.fullName ? UI.fullName(p) : "")}</small></span>
      <span class="ai-prs" data-sp="${esc(sym)}">${U.spark(sparkVals(p), 70, 28, up ? "var(--up)" : "var(--down)")}</span>
      <span class="ai-prp"><b class="num">${esc(M.fmtPx(p))}</b><small class="num ${up ? "up" : "down"}">${ch == null ? "--" : signed(ch) + "%"}</small></span></button>`;
  }).join("");
  return rows ? `<div class="ai-card ai-cardl">${rows}</div>` : "";
}
const W2TAB = {spot: "spot", futures: "futures", funding: "fund", earn: "earn", predict: "pred", games: "game", cfd: "cfd", binary: "spot", copy: "copy"};
function balanceCard(){
  const s = S(), keys = WKEYS(), tot = s.balance || 0;
  const rows = keys.map(k => [k, store.wb(k)]).filter(([k, v]) => v > 0.004 || k === "spot" || k === "futures");
  const mx = Math.max(1, ...rows.map(r => r[1]));
  return `<div class="ai-card"><div class="ai-bal"><span>Total balance</span><b class="num">${fmt(tot)} <small>USDT</small></b></div>
    <div class="ai-wl">${rows.map(([k, v]) => `<button class="ai-wr" ${goAttr("#/assets/" + (W2TAB[k] || "overview"))}><span class="ai-wnm">${esc(WN(k))}</span><span class="ai-wb"><i style="width:${Math.max(3, v / mx * 100).toFixed(1)}%"></i></span><b class="num">${fmt(v)}</b></button>`).join("")}</div>
    <button class="ai-lk" ${goAttr("#/assets")}>${ic("wallet", 15)} Open Assets ${ic("chev", 14)}</button></div>`;
}
const PRODUCT_K = {futures: "fut", future: "fut", perp: "fut", spot: "spot", updown: "ud", "up/down": "ud", binary: "ud", options: "opt", option: "opt", cfd: "cfd", prediction: "pred", predict: "pred", copy: "copy", copytrading: "copy"};
function posLine(r){
  const tn = tone(r.side), pn = r.pnl || 0, hasPnl = r.k !== "pcopy" || r.realized;
  return `<button class="ai-po" ${goAttr(r.route, r.focus)}><span class="ai-pn"><b><span class="ai-plb">${esc(r.label)}</span>${r.sideTxt ? `<em class="${tn}">${esc(r.sideTxt)}</em>` : ""}</b><small>${esc(r.sub || "")}</small>${r.sub2 ? `<small>${esc(r.sub2)}</small>` : ""}</span>
    <span class="ai-pp"><b class="num ${pnlCls(pn)}">${hasPnl ? signed(pn) : "--"}</b>${r.roe != null && isFinite(r.roe) ? `<small class="num ${pnlCls(r.roe)}">${signed(r.roe)}%</small>` : `<small>USDT</small>`}</span></button>`;
}
function posCard(product){
  const want = product ? PRODUCT_K[String(product).toLowerCase().replace(/[\s_-]/g, "")] : null;
  const rows = rowsAll().filter(r => !want || r.k === want || (want === "copy" && r.k === "pcopy"));
  if (!rows.length) return `<div class="ai-card ai-empty">${ic("layers", 20, 1.6)}<span>No open ${want ? esc(KIND[want]) + " " : ""}positions</span></div>`;
  const groups = []; rows.forEach(r => { let g = groups.find(x => x.k === r.k); if (!g) groups.push(g = {k: r.k, rows: []}); g.rows.push(r); });
  const tot = rows.filter(r => r.k !== "pcopy").reduce((a, r) => a + (r.pnl || 0), 0), MAX = 12; let shown = 0;
  const body = groups.map(g => { const list = g.rows.slice(0, Math.max(0, MAX - shown)); shown += list.length; if (!list.length) return "";
    const gt = g.rows.reduce((a, r) => a + (r.pnl || 0), 0);
    return `<div class="ai-pg"><div class="ai-pgh"><span>${esc(KIND[g.k])} · ${g.rows.length}</span><b class="num ${pnlCls(gt)}">${signed(gt)}</b></div>${list.map(posLine).join("")}</div>`; }).join("");
  return `<div class="ai-card ai-cardl">${body}<div class="ai-ptot"><span>${rows.length} open${rows.length > MAX ? ` (${MAX} shown)` : ""}</span><span>Unrealized <b class="num ${pnlCls(tot)}">${signed(tot)} USDT</b></span></div></div>`;
}
function ordersCard(){
  const o = ordersAll(); if (!o.length) return `<div class="ai-card ai-empty">${ic("history", 20, 1.6)}<span>No open orders</span></div>`;
  return `<div class="ai-card ai-cardl">${o.slice(0, 10).map(x => `<button class="ai-po" ${goAttr(x.route, x.focus)}><span class="ai-pn"><b><span class="ai-plb">${esc(x.label)}</span><em class="${tone(x.side)}">${esc(x.sideTxt)}</em></b><small>${esc(x.kind)} · ${esc(x.sub)}</small></span><span class="ai-pp"><small>Open</small></span></button>`).join("")}</div>`;
}
function histCard(product){
  const want = product ? PRODUCT_K[String(product).toLowerCase().replace(/[\s_-]/g, "")] : null;
  const h = closedAll().filter(x => !want || x.k === want).slice(0, 10);
  if (!h.length) return `<div class="ai-card ai-empty">${ic("history", 20, 1.6)}<span>No closed trades yet</span></div>`;
  return `<div class="ai-card ai-cardl">${h.map(x => `<button class="ai-po" ${goAttr(x.route, x.focus)}><span class="ai-pn"><b><span class="ai-plb">${esc(x.label)}</span><em class="${tone(String(x.side).split(" ")[0].toLowerCase())}">${esc(x.side)}</em></b><small>${esc(KIND[x.k])} · ${esc(relT(x.t))}${x.result ? " · " + esc(String(x.result)) : ""}</small></span>
    <span class="ai-pp"><b class="num ${pnlCls(x.pnl)}">${x.pnl != null ? signed(x.pnl) : fmt(x.value ?? x.amount ?? 0)}</b><small>${x.pnl != null ? "PnL" : "USDT"}</small></span></button>`).join("")}
    <button class="ai-lk" ${goAttr("#/history")}>${ic("history", 15)} Full history ${ic("chev", 14)}</button></div>`;
}
function txCard(){
  const t = txList(10); if (!t.length) return `<div class="ai-card ai-empty">${ic("wallet", 20, 1.6)}<span>No wallet transactions yet</span></div>`;
  return `<div class="ai-card ai-cardl">${t.map(x => { const out = /withdraw/i.test(x.type); return `<div class="ai-po"><span class="ai-pn"><b><span class="ai-plb">${esc(x.type)}</span></b><small>${esc(x.detail || "")}${x.detail ? " · " : ""}${esc(relT(x.t))}${x.status ? " · " + esc(x.status) : ""}</small></span><span class="ai-pp"><b class="num ${x.type === "Transfer" ? "" : out ? "down" : "up"}">${x.type === "Transfer" ? "" : out ? "-" : "+"}${fmt(x.amount)}</b><small>USDT</small></span></div>`; }).join("")}
    <button class="ai-lk" ${goAttr("#/assets/fund")}>${ic("wallet", 15)} Wallet history ${ic("chev", 14)}</button></div>`;
}
function pnlCard(){
  const p = pnlInfo(), row = (k, v) => `<div><span>${esc(k)}</span><b class="num ${pnlCls(v)}">${signed(v)} USDT</b></div>`;
  const by = Object.keys(p.last7d.byProduct);
  return `<div class="ai-card"><div class="ai-kv">${row("Realized today", p.today.total)}${row("Realized, last 7 days", p.last7d.total)}${row("Unrealized now", p.unrealizedNow)}</div>
    ${by.length ? `<div class="ai-pgh" style="margin-top:10px"><span>Last 7 days by product</span></div><div class="ai-kv">${by.map(k => row(k, p.last7d.byProduct[k])).join("")}</div>` : ""}
    <button class="ai-lk" ${goAttr("#/pnl")}>${ic("chart", 15)} PnL analysis ${ic("chev", 14)}</button></div>`;
}
function earnCard(){
  const e = earnInfo(); if (!(e.flexibleUSDT > 0.004) && !e.products.length) return `<div class="ai-card ai-empty">${ic("earn", 20, 1.6)}<span>Nothing in Earn yet</span></div>`;
  const rows = []; if (e.flexibleUSDT > 0.004) rows.push(`<div class="ai-po"><span class="ai-pn"><b><span class="ai-plb">USDT Flexible</span></b><small>Redeem any time</small></span><span class="ai-pp"><b class="num">${fmt(e.flexibleUSDT)}</b><small>USDT</small></span></div>`);
  e.products.forEach(p => rows.push(`<div class="ai-po"><span class="ai-pn"><b><span class="ai-plb">${esc(p.coin)} ${esc(p.type)}</span></b><small>${p.aprPct}% APR${p.maturity ? " · ends " + esc(p.maturity.slice(0, 10)) : ""}</small></span><span class="ai-pp"><b class="num">${fmt(p.amountUSDT)}</b><small class="up">+${fmt(p.accruedUSDT)}</small></span></div>`));
  return `<div class="ai-card ai-cardl">${rows.join("")}<button class="ai-lk" ${goAttr("#/earn")}>${ic("earn", 15)} Open VIP Plans ${ic("chev", 14)}</button></div>`;
}
function linkCard(route, title, desc, focus){
  if (/^https?:/i.test(route)){
    let host = ""; try { host = new URL(route).hostname.replace(/^www\./, ""); } catch { return ""; }
    return `<div class="ai-card ai-lc"><span class="ai-lci">${ic("globe", 18, 1.7)}</span><span class="ai-lct"><b>${esc(title || host)}</b><small>${esc(desc || host)}</small></span><a class="ai-open" href="${esc(route)}" target="_blank" rel="noopener noreferrer">Open</a></div>`;
  }
  const m = routeMeta(route); if (!m) return "";
  return `<div class="ai-card ai-lc"><span class="ai-lci">${ic(m.icon, 18, 1.7)}</span><span class="ai-lct"><b>${esc(String(title || m.title).slice(0, 60))}</b><small>${esc(String(desc || m.desc).slice(0, 140))}</small></span><button class="ai-open" ${goAttr(m.hash, focus)}>Open</button></div>`;
}
function cardHtml(c){
  try {
    if (c.type === "balance") return balanceCard();
    if (c.type === "positions") return posCard(c.product);
    if (c.type === "prices") return priceCard((c.syms || []).map(s => String(s).toUpperCase()).filter(s => M.get(s)).slice(0, 6));
    if (c.type === "history") return histCard(c.product);
    if (c.type === "transactions") return txCard();
    if (c.type === "orders") return ordersCard();
    if (c.type === "pnl") return pnlCard();
    if (c.type === "earn") return earnCard();
    if (c.type === "mode" && (c.mode === "real" || c.mode === "demo") && window.ACCT) return modeCard(c.mode);
    if (c.type === "link"){ const f = c.focus || (c.tab || c.id ? {tab: c.tab || undefined, id: c.id || undefined} : null); return linkCard(c.route, c.title, c.desc, f); }
  } catch (e) { console.error(e); }
  return "";
}

/* ---------------- actions: normalise -> preview -> confirm -> execute (one per confirmation) ---------------- */
const walletAlias = {spot: "spot", funding: "funding", fund: "funding", futures: "futures", future: "futures", perp: "futures", perps: "futures", binary: "binary", updown: "binary", "up/down": "binary", "up / down": "binary", options: "options", option: "options", earn: "earn", savings: "earn", games: "games", game: "games", "money game": "games", racer: "games", predict: "predict", prediction: "predict", cfd: "cfd"};
const wKey = v => { v = String(v || "").toLowerCase().trim(); const k = walletAlias[v] || v; return WKEYS().includes(k) ? k : null; };
const normSym = v => { const s = String(v || "").toUpperCase().replace(/[\/\s-]/g, ""); if (!s) return ""; if (M.get(s)) return s; if (M.get(s + "USDT")) return s + "USDT"; return s; };
const pctOf = v => { const n = num(v); return n > 0 && n <= 100 ? n : 100; };
function findRow(k, a, sym){ const rows = rowsAll().filter(r => r.k === k); return rows.find(r => a.id && r.id === a.id) || (sym ? rows.find(r => r.sym === sym || r.base + "USDT" === sym) : null) || (rows.length === 1 && !a.id && !sym ? rows[0] : null); }
function findLead(q){
  if (!window.COPYX || !COPYX.leads) return null; const L = COPYX.leads(), s = String(q || "").toLowerCase().trim(); if (!s) return null;
  return L.find(l => l.id === q) || L.find(l => l.name.toLowerCase() === s && !l.bin) || L.find(l => l.name.toLowerCase() === s) || L.find(l => l.name.toLowerCase().includes(s) && !l.bin) || L.find(l => l.name.toLowerCase().includes(s)) || null;
}
const EXK = {"15m": "15m", "15min": "15m", "1h": "1h", "60m": "1h", "4h": "4h", d: "d", "1d": "d", day: "d", daily: "d", w: "w", "1w": "w", week: "w", weekly: "w"};
function normAction(a, lang){
  if (!a || typeof a !== "object") return null;
  const t = String(a.action || a.type || "").toLowerCase().replace(/[\s-]/g, "_");
  const sym = normSym(a.sym || a.symbol || a.pair);
  const base = {id: U.uid(), status: "pending", lang: lang || "en"};
  if (/^(deposit|withdraw|withdrawal)$/.test(t)) return Object.assign(base, {type: "refuse", what: /^dep/.test(t) ? "deposit" : "withdraw"});
  if (/^(open_(futures|position|long|short)|futures_open|open_trade)$/.test(t)){
    const p = M.get(sym), side = /long|buy/i.test(a.side || t) ? "long" : /short|sell/i.test(a.side || t) ? "short" : null, margin = num(a.margin ?? a.amount);
    if (!p || !side || !isNum(margin)) return null;
    let lev = Math.round(num(a.lev ?? a.leverage)); if (!(lev >= 1)) lev = S().settings.lev || 10; lev = Math.min(lev, E.maxLev(p));
    const tp = num(a.tp), sl = num(a.sl);
    return Object.assign(base, {type: "open_futures", sym, side, margin: r2(margin), lev, tp: tp > 0 ? tp : null, sl: sl > 0 ? sl : null});
  }
  if (/^(close_position|close_futures|close_all|close_all_futures)$/.test(t) || (t === "close" && !a.product)){
    const rows = rowsAll().filter(r => r.k === "fut"), all = a.all === true || t === "close_all" || t === "close_all_futures";
    const pick1 = rows.filter(r => all || (a.id && r.id === a.id) || (!a.id && sym && r.sym === sym) || (!a.id && !sym && rows.length === 1));
    if (!pick1.length) return Object.assign(base, {type: "close_futures", ids: [], empty: true});
    return Object.assign(base, {type: "close_futures", ids: pick1.map(r => r.id), frac: all ? 1 : pctOf(a.percent ?? a.pct) / 100});
  }
  if (/^(set_tpsl|set_tp_sl|tpsl|set_tp|set_sl|modify_position|modify_tpsl)$/.test(t)){
    const prod = String(a.product || "futures").toLowerCase(), k = /spot/.test(prod) ? "spot" : /cfd/.test(prod) ? "cfd" : "fut";
    const r = findRow(k, a, sym); if (!r) return null;
    const val = v => v === null ? 0 : num(v) > 0 ? num(v) : undefined;
    let tp = "tp" in a ? val(a.tp) : undefined, sl = "sl" in a ? val(a.sl) : undefined;
    if (t === "set_tp" && a.price != null) tp = val(a.price); if (t === "set_sl" && a.price != null) sl = val(a.price);
    if (tp === undefined && sl === undefined) return null;
    return Object.assign(base, {type: "set_tpsl", k, pid: r.id, sym: r.sym, label: r.label, coin: r.coin, tp: tp === undefined ? (r.tp || 0) : tp, sl: sl === undefined ? (r.sl || 0) : sl});
  }
  if (/^(spot_order|spot_buy|spot_sell|spot|buy_spot|sell_spot|close_spot)$/.test(t)){
    const p = M.get(sym); if (!p) return null;
    const side = /sell|close/.test(t) ? "sell" : /buy/.test(t) ? "buy" : /sell/i.test(a.side) ? "sell" : /buy/i.test(a.side) ? "buy" : null; if (!side) return null;
    const amt = num(a.amount ?? a.usdt), qty = num(a.qty ?? a.quantity), all = a.all === true || t === "close_spot";
    if (!(all && side === "sell") && !isNum(amt) && !isNum(qty)) return null;
    return Object.assign(base, {type: "spot_order", sym, side, amount: isNum(amt) ? r2(amt) : null, qty: isNum(qty) ? qty : null, all: all && side === "sell"});
  }
  if (/^(place_updown|place_binary|binary_trade|binary|updown|up_down)$/.test(t)){
    const d = a.dir || a.side || a.direction, dir = /up|call|long|buy|rise|higher/i.test(d) ? "up" : /down|put|short|sell|fall|lower/i.test(d) ? "down" : null, amount = num(a.amount ?? a.margin);
    if (!M.get(sym) || !dir || !isNum(amount)) return null;
    const ex = (C.EXPIRIES || [30, 60, 300, 900]), want = num(a.expiry) || 60, expiry = ex.reduce((b, x) => Math.abs(x - want) < Math.abs(b - want) ? x : b, ex[0]);
    return Object.assign(base, {type: "place_updown", sym, dir, amount: r2(amount), expiry});
  }
  if (/^(close_updown|close_binary|close_binary_early|updown_close)$/.test(t)){
    const r = findRow("ud", a, sym); if (!r) return Object.assign(base, {type: "close_updown", empty: true});
    return Object.assign(base, {type: "close_updown", pid: r.id, sym: r.sym});
  }
  if (/^(open_option|buy_option|option_buy|options)$/.test(t)){
    const b = String(a.base || sym || "").toUpperCase().replace(/USDT$/, ""), type = /put/i.test(a.type || a.kind || a.side) && !/call/i.test(a.type || a.kind) ? "put" : /call/i.test(a.type || a.kind || a.side) ? "call" : null;
    const expKey = EXK[String(a.expiry || a.exp || "1h").toLowerCase()] || "1h", amount = num(a.amount ?? a.cost);
    if (!window.OPTX || !OPTX.UNDERS.includes(b) || !type || !isNum(amount)) return null;
    return Object.assign(base, {type: "open_option", base: b, otype: type, expKey, amount: r2(amount), strike: num(a.strike) > 0 ? num(a.strike) : null});
  }
  if (/^(close_option|sell_option|option_close)$/.test(t)){
    const r = findRow("opt", a, sym || (a.base ? String(a.base).toUpperCase() + "USDT" : "")); if (!r) return Object.assign(base, {type: "close_option", empty: true});
    return Object.assign(base, {type: "close_option", pid: r.id, label: r.label});
  }
  if (/^(open_cfd|cfd_open|cfd_order|cfd)$/.test(t)){
    const s2 = String(a.sym || "").toUpperCase().replace(/[\/\s-]/g, ""), side = /buy|long/i.test(a.side) ? "buy" : /sell|short/i.test(a.side) ? "sell" : null, lots = num(a.lots ?? a.lot ?? a.volume);
    if (!window.CFD || !CFD.symbols || !CFD.symbols[s2] || !side || !(lots >= .01)) return null;
    return Object.assign(base, {type: "open_cfd", sym: s2, side, lots: r2(lots), lev: num(a.lev ?? a.leverage) > 0 ? num(a.lev ?? a.leverage) : 0, tp: num(a.tp) > 0 ? num(a.tp) : 0, sl: num(a.sl) > 0 ? num(a.sl) : 0});
  }
  if (/^(close_cfd|cfd_close)$/.test(t)){
    const r = findRow("cfd", a, String(a.sym || "").toUpperCase()); if (!r) return Object.assign(base, {type: "close_cfd", empty: true});
    return Object.assign(base, {type: "close_cfd", pid: r.id, sym: r.sym});
  }
  if (/^(prediction_sell|predict_sell|cash_out|cashout|close_prediction)$/.test(t)){
    const rows = rowsAll().filter(r => r.k === "pred"), q = String(a.query || a.market || "").toLowerCase();
    const r = rows.find(x => a.id && (x.id === a.id || x.token === a.id)) || (q ? rows.find(x => x.label.toLowerCase().includes(q)) : null) || (rows.length === 1 && !a.id ? rows[0] : null);
    if (!r) return Object.assign(base, {type: "prediction_sell", empty: true});
    return Object.assign(base, {type: "prediction_sell", pid: r.id, token: r.token});
  }
  if (/^(prediction_buy|predict_buy|buy_prediction)$/.test(t)){
    const rows = rowsAll().filter(r => r.k === "pred"), r = rows.find(x => a.id && (x.id === a.id || x.token === a.id)) || (rows.length === 1 && !a.id ? rows[0] : null), amount = num(a.amount);
    if (!r || !isNum(amount)) return null;
    return Object.assign(base, {type: "prediction_buy", pid: r.id, token: r.token, amount: r2(amount)});
  }
  if (t === "transfer"){
    const from = wKey(a.from), to = wKey(a.to), amount = num(a.amount);
    if (!from || !to || from === to || !isNum(amount)) return null;
    return Object.assign(base, {type: "transfer", from, to, amount: r2(amount)});
  }
  if (/^(copy_start|start_copy|copy|follow)$/.test(t)){
    const l = findLead(a.trader || a.name || a.lid || a.id), amount = num(a.amount); if (!l || !isNum(amount)) return null;
    return Object.assign(base, {type: "copy_start", lid: l.id, name: l.name, bin: l.bin, amount: r2(amount)});
  }
  if (/^(copy_stop|stop_copy|unfollow)$/.test(t)){
    const rows = rowsAll().filter(r => r.k === "copy"), q = String(a.trader || a.name || "").toLowerCase();
    const r = rows.find(x => a.id && x.id === a.id) || (q ? rows.find(x => x.label.toLowerCase().includes(q)) : null) || (rows.length === 1 && !a.id ? rows[0] : null);
    if (!r) return Object.assign(base, {type: "copy_stop", empty: true});
    return Object.assign(base, {type: "copy_stop", cid: r.id, name: r.label});
  }
  if (/^(earn_subscribe|subscribe|earn_stake|stake)$/.test(t)){
    const coin = String(a.coin || "USDT").toUpperCase(), days = Math.round(num(a.days ?? a.term ?? 0)) || 0, amount = num(a.amount);
    if (!window.EARNX || !(EARNX.coins || []).includes(coin) || !(days === 0 || (EARNX.terms || []).includes(days)) || !isNum(amount)) return null;
    return Object.assign(base, {type: "earn_subscribe", coin, days, amount: r2(amount)});
  }
  if (/^(earn_redeem|redeem|unstake)$/.test(t)){
    const ps = (S().earn?.locked || []).filter(p => p.flex);
    const p = a.id ? (S().earn?.locked || []).find(x => x.id === a.id) : null;
    if (p) return Object.assign(base, {type: "earn_redeem", pid: p.id});
    let vv = 0; try { vv = E.vaultValue(); } catch {}
    if (vv > 0.009 && (a.flexible || !ps.length)) return Object.assign(base, {type: "earn_redeem", vault: true, amount: isNum(num(a.amount)) ? Math.min(r2(num(a.amount)), Math.floor(vv * 100) / 100) : Math.floor(vv * 100) / 100});
    if (ps.length === 1) return Object.assign(base, {type: "earn_redeem", pid: ps[0].id});
    return Object.assign(base, {type: "earn_redeem", empty: true});
  }
  if (/^(set_alert|price_alert|alert)$/.test(t)){
    const price = num(a.price); if (!M.get(sym) || !isNum(price)) return null;
    return Object.assign(base, {type: "set_alert", sym, price});
  }
  return null;
}
const pill = (txt, cls) => `<span class="ai-sp ${cls}">${esc(txt)}</span>`;
function describe(a){
  const rows = [], warn = []; let title = "", icon = "layers", cta = "Confirm";
  const s = S();
  if (a.type === "open_futures"){
    const p = M.get(a.sym), px = p?.price || 0, size = a.margin * a.lev, fee = size * (C.FEE || 0.0001);
    title = `Open ${a.side === "long" ? "Long" : "Short"} ${lbl(a.sym)}`; cta = a.side === "long" ? "Confirm Long" : "Confirm Short";
    rows.push(["Pair", `${lbl(a.sym)} Perpetual`], ["Side", pill(a.side === "long" ? "Long" : "Short", a.side === "long" ? "up" : "down")], ["Leverage", a.lev + "x"], ["Margin", fmt(a.margin) + " USDT"], ["Position size", fmt(size) + " USDT"], ["Entry", "Market · ~" + pxs(a.sym)]);
    try { const lq = E.liqPrice(a.side, px, a.lev, s.settings.marginMode || "cross", size / px, a.margin); if (lq > 0) rows.push(["Est. liquidation", pxs(a.sym, lq)]); } catch {}
    if (a.tp) rows.push(["Take profit", pxs(a.sym, a.tp)]); if (a.sl) rows.push(["Stop loss", pxs(a.sym, a.sl)]);
    rows.push(["Fee (est.)", fmt(fee, 4) + " USDT"], ["Futures balance", fmt(store.wb("futures")) + " USDT"]);
    const err = E.futValidate(a.sym, a.margin, a.lev); if (err) warn.push(err);
    if (a.lev >= 50) warn.push("Very high leverage: small price moves can liquidate this position.");
  } else if (a.type === "close_futures"){
    const rs = rowsAll().filter(r => r.k === "fut" && a.ids.includes(r.id)), part = a.frac < 0.9999, tot = rs.reduce((x, r) => x + r.pnl * a.frac, 0);
    title = rs.length > 1 ? `Close ${rs.length} positions` : part ? `Close ${Math.round(a.frac * 100)}% of position` : "Close position"; icon = "close"; cta = "Confirm close";
    if (!rs.length) warn.push("No matching open futures position.");
    rs.forEach(r => rows.push([`${r.label} ${r.sideTxt}`, `<b class="${pnlCls(r.pnl)}">${signed(r.pnl * a.frac)} USDT</b>`]));
    if (rs.length === 1) rows.push(["Entry / Mark", `${pxs(rs[0].sym, rs[0].entry)} / ${pxs(rs[0].sym, rs[0].mark)}`]);
    if (rs.length > 1) rows.push(["Total PnL (est.)", `<b class="${pnlCls(tot)}">${signed(tot)} USDT</b>`]);
    rows.push(["Price", "Market"]);
  } else if (a.type === "set_tpsl"){
    const r = rowsAll().find(x => x.k === a.k && x.id === a.pid), dp = a.k === "cfd" ? cfdDp(a.sym) : null, f = v => v ? (dp != null ? fmt(v, dp) : pxs(a.sym, v)) : "Off";
    title = `Set TP / SL · ${a.label}`; icon = "target"; cta = "Save TP / SL";
    if (!r) warn.push("This position is no longer open.");
    rows.push(["Position", r ? `${r.label} ${r.sideTxt}` : a.label], ["Current price", r ? (dp != null ? fmt(r.mark, dp) : pxs(a.sym, r.mark)) : "--"], ["Take profit", f(a.tp)], ["Stop loss", f(a.sl)]);
    if (r && (r.tp || r.sl)) rows.push(["Before", `TP ${f(r.tp)} · SL ${f(r.sl)}`]);
  } else if (a.type === "spot_order"){
    const p = M.get(a.sym), px = p?.price || 0, h = rowsAll().find(r => r.k === "spot" && r.sym === a.sym);
    const qty = a.all ? (h ? h.avail : 0) : a.qty || (px ? a.amount / px : 0), val = qty * px;
    a.q = qty; title = `${a.side === "buy" ? "Buy" : "Sell"} ${lbl(a.sym)} (Spot)`; icon = "swap"; cta = a.side === "buy" ? "Confirm Buy" : "Confirm Sell";
    rows.push(["Pair", lbl(a.sym)], ["Side", pill(a.side === "buy" ? "Buy" : "Sell", a.side === "buy" ? "up" : "down")], ["Price", "Market · ~" + pxs(a.sym)], ["Quantity", sig(qty) + " " + (p?.base || "")], ["Value", "~" + fmt(val) + " USDT"]);
    rows.push(a.side === "buy" ? ["Spot balance", fmt(store.wb("spot")) + " USDT"] : ["Available", (h ? h.avail : 0) + " " + (p?.base || "")]);
    if (!(qty > 0)) warn.push(a.side === "sell" ? "You don't hold this coin in Spot." : "Enter a valid amount.");
    else if (val < 1) warn.push("Minimum order value is 1 USDT");
    else if (a.side === "buy" && val > store.wb("spot") + 1e-9) warn.push("Insufficient Spot balance");
    else if (a.side === "sell" && (!h || qty > h.avail + 1e-9)) warn.push("Insufficient " + (p?.base || "coin") + " balance");
    if (p?.closed) warn.push("Market closed right now.");
  } else if (a.type === "place_updown"){
    title = `Up / Down ${a.dir === "up" ? "Up" : "Down"} ${lbl(a.sym)}`; icon = "clock"; cta = "Confirm trade";
    rows.push(["Pair", lbl(a.sym)], ["Direction", pill(a.dir === "up" ? "Up" : "Down", a.dir === "up" ? "up" : "down")], ["Amount", fmt(a.amount) + " USDT"], ["Expiry", a.expiry >= 60 ? a.expiry / 60 + " min" : a.expiry + " s"], ["Entry", "~" + pxs(a.sym)]);
    try { rows.push(["Payout if correct", "+" + fmt(a.amount * E.payoutOf(a.sym, a.expiry)) + " USDT"]); } catch {}
    rows.push(["Futures balance", fmt(store.wb("binary")) + " USDT"]);
    const err = E.validate(a.sym, a.amount); if (err) warn.push(err);
  } else if (a.type === "close_updown"){
    const pos = (s.positions || []).find(x => x.id === a.pid), ev = pos && E.earlyValue ? E.earlyValue(pos) : null;
    title = `Close Up / Down early`; icon = "clock"; cta = "Close now";
    if (!pos) warn.push("This trade has already finished.");
    else { rows.push(["Trade", `${lbl(pos.sym)} ${pos.dir === "up" ? "Up" : "Down"} · ${fmt(pos.amount)} USDT`], ["You receive", fmt(ev.value) + " USDT"], ["Result", `<b class="${pnlCls(ev.profit)}">${signed(ev.profit)} USDT</b>`]); if (!ev.open) warn.push("Early close is only available during the first half of the trade."); }
  } else if (a.type === "open_option"){
    const q = window.OPTX ? OPTX.quote(a.base, a.otype, a.expKey, a.amount, a.strike) : null; a.quote = q ? {K: q.K, exp: q.exp, qty: q.qty} : null;
    title = `Buy ${a.base} ${a.otype === "call" ? "Call" : "Put"}`; icon = "target"; cta = a.otype === "call" ? "Buy Call" : "Buy Put";
    if (!q) warn.push("Waiting for the live price.");
    else {
      rows.push(["Underlying", a.base + " · ~" + pxs(a.base + "USDT", q.S)], ["Type", pill(a.otype === "call" ? "Call" : "Put", a.otype === "call" ? "up" : "down")], ["Strike", pxs(a.base + "USDT", q.K)], ["Expires", OPTX.expLabel(q.exp)], ["Quantity", q.qty + " " + a.base], ["Total cost", fmt(q.cost) + " USDT"]);
      if (q.be) rows.push(["Breakeven", pxs(a.base + "USDT", q.be)]); rows.push(["Max loss", "The premium paid"], ["Futures balance", fmt(store.wb("options")) + " USDT"]);
      if (!(q.qty > 0)) warn.push(`Minimum is about ${fmt(q.minCost)} USDT for this option.`); else if (q.cost > store.wb("options") + 1e-9) warn.push("Insufficient Futures balance");
    }
  } else if (a.type === "close_option"){
    const pos = (s.opt?.positions || []).find(x => x.id === a.pid), v = pos && window.OPTX ? OPTX.value(pos) : null;
    title = "Close option"; icon = "target"; cta = "Close position";
    if (!pos) warn.push("This option is no longer open.");
    else { rows.push(["Option", OPTX.name(pos)], ["Cost", fmt(pos.cost) + " USDT"]); if (v) rows.push(["You receive", fmt(v.payout) + " USDT"], ["PnL", `<b class="${pnlCls(v.pnl)}">${signed(v.pnl)} USDT</b>`]); else warn.push("Waiting for the live price."); }
  } else if (a.type === "open_cfd"){
    const q = CFD.quote(a.sym), d = CFD.symbols[a.sym], dp = d ? d.dp : 2, ac = CFD.account();
    title = `${a.side === "buy" ? "Buy" : "Sell"} ${a.sym} (CFD)`; icon = "chart"; cta = a.side === "buy" ? "Confirm Buy" : "Confirm Sell";
    rows.push(["Symbol", a.sym], ["Side", pill(a.side === "buy" ? "Buy" : "Sell", a.side === "buy" ? "up" : "down")], ["Volume", fmt(a.lots, 2) + " lot"], ["Price", q ? "Market · ~" + fmt(a.side === "buy" ? q.ask : q.bid, dp) : "--"]);
    if (a.lev) rows.push(["Leverage", "1:" + a.lev]); if (a.tp) rows.push(["Take profit", fmt(a.tp, dp)]); if (a.sl) rows.push(["Stop loss", fmt(a.sl, dp)]);
    rows.push(["Free margin", fmt(ac.free) + " USDT"]);
    if (!q || !q.live) warn.push(q && q.closed ? "Market closed right now." : "Waiting for the live price.");
  } else if (a.type === "close_cfd"){
    const r = rowsAll().find(x => x.k === "cfd" && x.id === a.pid);
    title = "Close CFD position"; icon = "chart"; cta = "Confirm close";
    if (!r) warn.push("This position is no longer open."); else rows.push(["Position", `${r.label} ${r.sideTxt}`], ["Entry / Now", `${fmt(r.entry, cfdDp(r.sym))} / ${fmt(r.mark, cfdDp(r.sym))}`], ["PnL (est.)", `<b class="${pnlCls(r.pnl)}">${signed(r.pnl)} USDT</b>`]);
  } else if (a.type === "prediction_sell" || a.type === "prediction_buy"){
    const r = rowsAll().find(x => x.k === "pred" && x.id === a.pid), buy = a.type === "prediction_buy";
    title = buy ? "Buy more shares" : "Cash out prediction"; icon = "predict"; cta = buy ? "Confirm buy" : "Cash out";
    if (!r) warn.push("This position is no longer open.");
    else {
      rows.push(["Market", r.label], ["Outcome", pill(r.sideTxt, r.side === "up" ? "up" : "down")], ["Price now", cents(r.mark)]);
      if (buy){ rows.push(["Amount", fmt(a.amount) + " USDT"], ["Est. shares", r.mark > 0 ? fmt(a.amount / r.mark, 2) : "--"], ["Prediction balance", fmt(store.wb("predict")) + " USDT"]); if (a.amount < 1) warn.push("Minimum order is $1"); else if (a.amount > store.wb("predict") + 1e-9) warn.push("Insufficient Prediction balance"); }
      else rows.push(["Shares", fmt(r.shares, 2)], ["Invested", fmt(r.cost) + " USDT"], ["Est. value", fmt(r.value) + " USDT"], ["PnL (est.)", `<b class="${pnlCls(r.pnl)}">${signed(r.pnl)} USDT</b>`]);
    }
  } else if (a.type === "transfer"){
    title = "Transfer funds"; icon = "swap"; cta = "Confirm transfer";
    rows.push(["From", WN(a.from)], ["To", WN(a.to)], ["Amount", fmt(a.amount) + " USDT"], [WN(a.from) + " after", fmt(Math.max(0, store.wb(a.from) - a.amount)) + " USDT"], [WN(a.to) + " after", fmt(store.wb(a.to) + a.amount) + " USDT"]);
    if (a.amount > store.wb(a.from) + 1e-9) warn.push(`Insufficient ${WN(a.from)} balance (${fmt(store.wb(a.from))} USDT).`);
  } else if (a.type === "copy_start"){
    const w = a.bin ? "binary" : "futures";
    title = `Copy ${a.name}`; icon = "users"; cta = "Start Copying";
    rows.push(["AI trader", a.name], ["Market", a.bin ? "Up / Down (5m)" : "Perp (Futures)"], ["Amount", fmt(a.amount) + " USDT"], ["Copy mode", "Fixed ratio, 1x"], ["Profit share", "10% of profit, deducted weekly"], [WN(w) + " balance", fmt(store.wb(w)) + " USDT"]);
    if (a.amount < 10) warn.push("Minimum investment is 10 USDT."); else if (a.amount > store.wb(w) + 1e-9) warn.push(`Insufficient ${WN(w)} balance`);
  } else if (a.type === "copy_stop"){
    const r = rowsAll().find(x => x.k === "copy" && x.id === a.cid);
    title = `Stop copying ${a.name}`; icon = "users"; cta = "Stop copying";
    if (!r) warn.push("This copy is no longer active."); else rows.push(["Invested", fmt(r.invested) + " USDT"], ["PnL now", `<b class="${pnlCls(r.pnl)}">${signed(r.pnl)} USDT (${signed(r.roe)}%)</b>`], ["Returns to", WN(r.sideTxt === "Up / Down" ? "binary" : "futures") + " wallet"], ["Note", "10% profit share applies to profit"]);
  } else if (a.type === "earn_subscribe"){
    const X = window.EARNX, apr = X ? X.apr(a.coin, a.days) : 0, price = X ? X.price(a.coin) : 0, min = a.days ? 10 : 1;
    title = `Subscribe ${a.coin} ${a.days ? a.days + "-day Locked" : "Flexible"}`; icon = "earn"; cta = "Confirm subscription";
    rows.push(["Product", `${a.coin} ${a.days ? a.days + "-day Locked" : "Flexible"}`], ["APR", r2((apr || 0) * 100) + "%"], ["Amount", fmt(a.amount) + " USDT" + (a.coin !== "USDT" && price ? ` (~${sig(a.amount / price)} ${a.coin})` : "")], [a.days ? "Est. interest at maturity" : "Est. daily interest", fmt(a.days ? a.amount * apr * a.days / 365 : a.amount * apr / 365) + " USDT"], ["Redemption", a.days ? new Date(Date.now() + a.days * 864e5).toLocaleDateString("en-US", {month: "short", day: "numeric", year: "numeric"}) : "Any time"], ["Earn balance", fmt(store.wb("earn")) + " USDT"]);
    if (!price) warn.push("Price unavailable. Try again shortly."); else if (a.amount < min) warn.push(`Minimum subscription is ${min} USDT.`); else if (a.amount > store.wb("earn") + 1e-6) warn.push("Insufficient Earn balance");
  } else if (a.type === "earn_redeem"){
    title = "Redeem from Earn"; icon = "earn"; cta = "Confirm redemption";
    if (a.vault){ rows.push(["Product", "USDT Flexible"], ["Amount", fmt(a.amount) + " USDT"], ["Arrives", "Instantly in your Earn wallet"]); if (!(a.amount > 0)) warn.push("No flexible balance to redeem."); }
    else { const p = (s.earn?.locked || []).find(x => x.id === a.pid), acc = p && window.EARNX && EARNX.acc ? EARNX.acc(p) : 0;
      if (!p) warn.push("This product is no longer active.");
      else { rows.push(["Product", `${p.coin || "USDT"} ${p.flex ? "Flexible" : p.days + "-day Locked"}`], ["Amount", fmt(p.amount) + " USDT"], ["Accrued interest", "+" + fmt(acc) + " USDT"], ["Arrives", "Instantly in your Earn wallet"]); if (!p.flex) warn.push("Locked products can be redeemed early only from the Earn page, where the terms are shown."); } }
  } else if (a.type === "set_alert"){
    const p = M.get(a.sym), above = a.price > (p?.price || 0);
    title = "Set price alert"; icon = "bell"; cta = "Set alert";
    rows.push(["Pair", lbl(a.sym)], ["Notify when price", (above ? "rises to " : "falls to ") + pxs(a.sym, a.price)], ["Current", pxs(a.sym)]);
    if ((s.alerts || []).filter(x => !x.done).length >= 30) warn.push("Maximum 30 active alerts.");
  }
  return {title, icon, rows, warn, cta};
}
const EMPTY_TXT = {close_futures: "No open futures position to close", close_updown: "No running Up / Down trade found", close_option: "No open option found", close_cfd: "No open CFD position found", prediction_sell: "No prediction position found", copy_stop: "No active copy found", earn_redeem: "Nothing to redeem"};
function actHtml(a, mi, ai){
  if (a.empty) return `<div class="ai-card ai-empty">${ic("layers", 20, 1.6)}<span>${esc(EMPTY_TXT[a.type] || "Nothing found")}</span></div>`;
  if (a.type === "refuse") return linkCard("#/" + a.what);
  const d = describe(a), pend = a.status === "pending", bad = pend && d.warn.filter(w => !/^Very high/.test(w)).length;
  const st = a.status === "done" ? `<div class="ai-st ok">${ic("check", 15, 2.4)} Done${a.res ? " · " + esc(a.res) : ""}</div>` : a.status === "cancelled" ? `<div class="ai-st">${ic("close", 15, 2.2)} Cancelled</div>` : a.status === "failed" ? `<div class="ai-st bad">${ic("close", 15, 2.2)} ${esc(a.res || "Failed")}</div>` : a.status === "expired" ? `<div class="ai-st">${ic("clock", 15, 2)} Expired. Ask again for fresh prices.</div>` : a.status === "busy" ? `<div class="ai-st">Working...</div>` : "";
  let sug = "";
  if (bad){
    const w = d.warn[0], need = (k, amt) => `<button class="ai-sg" data-suggest="Transfer ${Math.ceil(Math.max(1, amt - store.wb(k)))} from spot to ${k}">${ic("swap", 14)} Move funds to ${esc(WN(k))}</button>`;
    if (a.type === "open_futures" && /Insufficient Futures/.test(w)) sug = need("futures", a.margin * (1 + a.lev * (C.FEE || 0.0001)));
    else if (a.type === "place_updown" && /Insufficient Futures/.test(w)) sug = need("binary", a.amount);
    else if (a.type === "open_option" && /Insufficient Futures/.test(w)) sug = need("options", a.amount);
    else if (a.type === "earn_subscribe" && /Insufficient Earn/.test(w)) sug = need("earn", a.amount);
    else if (a.type === "prediction_buy" && /Insufficient Prediction/.test(w) && WKEYS().includes("predict")) sug = need("predict", a.amount);
    else if (a.type === "copy_start" && /Insufficient/.test(w)) sug = need(a.bin ? "binary" : "futures", a.amount);
  }
  return `<div class="ai-card ai-act ${a.status}" data-m="${mi}" data-a="${ai}"><div class="ai-ah"><span class="ai-ai">${ic(d.icon, 18, 1.8)}</span><b>${esc(d.title)}</b></div>
    <div class="ai-kv">${d.rows.map(([k, v]) => `<div><span>${esc(k)}</span><b>${/^</.test(v) ? v : esc(v)}</b></div>`).join("")}</div>
    ${pend ? d.warn.map(w => `<div class="ai-wn">${ic("info", 14, 2)}<span>${esc(w)}</span></div>`).join("") : ""}${pend ? sug : ""}
    ${pend ? `<div class="ai-btns"><button class="ai-b" data-act="cancel">Cancel</button><button class="ai-b pri" data-act="confirm" ${bad ? "disabled" : ""}>${esc(d.cta)}</button></div><div class="ai-nt">Nothing happens until you confirm.</div>` : st}</div>`;
}
/* result messages in the user's language (English / Hinglish) */
const DONE = (a, x, lang) => {
  const hn = L2(lang) === "hn", P = (en, h) => hn ? h : en;
  switch (a.type){
    case "open_futures": return P(pick([`Done, your **${a.side === "long" ? "Long" : "Short"} ${lbl(a.sym)} ${a.lev}x** is open at about ${pxs(a.sym)} with ${fmt(a.margin)} USDT margin. I'll keep it in your positions below.`, `Your ${lbl(a.sym)} ${a.side} is live now: ${a.lev}x, ${fmt(a.margin)} USDT margin, entry around ${pxs(a.sym)}.`], "dof"), pick([`Ho gaya, aapka **${a.side === "long" ? "Long" : "Short"} ${lbl(a.sym)} ${a.lev}x** ~${pxs(a.sym)} pe ${fmt(a.margin)} USDT margin ke saath open hai.`, `${lbl(a.sym)} ${a.side} ab live hai: ${a.lev}x, ${fmt(a.margin)} USDT margin, entry ~${pxs(a.sym)}.`], "dofh"));
    case "close_futures": return P(`Closed. Realized PnL on that is **${signed(x.pnl)} USDT** and the money is back in your Futures wallet.`, `Close ho gaya. Realized PnL **${signed(x.pnl)} USDT** hai aur paisa Futures wallet me wapas aa gaya.`);
    case "set_tpsl": return P(`Saved. Take profit is ${a.tp ? "at " + (a.k === "cfd" ? fmt(a.tp, cfdDp(a.sym)) : pxs(a.sym, a.tp)) : "off"} and stop loss ${a.sl ? "at " + (a.k === "cfd" ? fmt(a.sl, cfdDp(a.sym)) : pxs(a.sym, a.sl)) : "off"}.`, `Save ho gaya. Take profit ${a.tp ? (a.k === "cfd" ? fmt(a.tp, cfdDp(a.sym)) : pxs(a.sym, a.tp)) + " pe" : "off"} aur stop loss ${a.sl ? (a.k === "cfd" ? fmt(a.sl, cfdDp(a.sym)) : pxs(a.sym, a.sl)) + " pe" : "off"} hai.`);
    case "spot_order": return P(`${a.side === "buy" ? "Bought" : "Sold"} ${sig(a.q)} ${M.get(a.sym)?.base || ""} at about ${pxs(a.sym)}.`, `${sig(a.q)} ${M.get(a.sym)?.base || ""} ~${pxs(a.sym)} pe ${a.side === "buy" ? "khareed liya" : "bech diya"}.`);
    case "place_updown": return P(`Your ${a.dir === "up" ? "Up" : "Down"} trade on ${lbl(a.sym)} is running: ${fmt(a.amount)} USDT, ${a.expiry >= 60 ? a.expiry / 60 + " min" : a.expiry + " s"}. Good luck!`, `${lbl(a.sym)} pe aapka ${a.dir === "up" ? "Up" : "Down"} trade chal raha hai: ${fmt(a.amount)} USDT, ${a.expiry >= 60 ? a.expiry / 60 + " min" : a.expiry + " sec"}. All the best!`);
    case "close_updown": return P(`Closed early. You got ${fmt(x.credit)} USDT back (${signed(x.pnl)} USDT).`, `Early close ho gaya. ${fmt(x.credit)} USDT wapas mile (${signed(x.pnl)} USDT).`);
    case "open_option": return P(`Bought the ${a.base} ${a.otype}. It's in your options positions now.`, `${a.base} ${a.otype} khareed liya, ab options positions me dikh raha hai.`);
    case "close_option": return P(`Option closed for ${fmt(x.payout)} USDT, PnL **${signed(x.pnl)} USDT**.`, `Option ${fmt(x.payout)} USDT me close ho gaya, PnL **${signed(x.pnl)} USDT**.`);
    case "open_cfd": return P(`Your ${a.side === "buy" ? "Buy" : "Sell"} ${fmt(a.lots, 2)} lot on ${a.sym} is open.`, `${a.sym} pe ${a.side === "buy" ? "Buy" : "Sell"} ${fmt(a.lots, 2)} lot open ho gaya.`);
    case "close_cfd": return P(`Closed ${a.sym}: **${signed(x.pnl)} USDT**.`, `${a.sym} close ho gaya: **${signed(x.pnl)} USDT**.`);
    case "prediction_sell": return P(`Cashed out ${fmt(x.amount)} USDT, PnL **${signed(x.pnl)} USDT**.`, `${fmt(x.amount)} USDT cash out ho gaya, PnL **${signed(x.pnl)} USDT**.`);
    case "prediction_buy": return P(`Bought ${fmt(x.shares, 2)} more shares for ${fmt(x.amount)} USDT.`, `${fmt(x.amount)} USDT me ${fmt(x.shares, 2)} aur shares le liye.`);
    case "transfer": return P(`Moved ${fmt(a.amount)} USDT from ${WN(a.from)} to ${WN(a.to)}.`, `${fmt(a.amount)} USDT ${WN(a.from)} se ${WN(a.to)} me transfer ho gaya.`);
    case "copy_start": return P(`You're now copying ${a.name} with ${fmt(a.amount)} USDT. New trades will be mirrored from now on.`, `Ab aap ${a.name} ko ${fmt(a.amount)} USDT se copy kar rahe ho. Ab se naye trades mirror honge.`);
    case "copy_stop": return P(`Stopped copying ${a.name}. Result: **${signed(x.pnl)} USDT**, back in your wallet.`, `${a.name} ki copy band ho gayi. Result **${signed(x.pnl)} USDT**, wallet me wapas.`);
    case "earn_subscribe": return P(`Subscribed ${fmt(a.amount)} USDT to ${a.coin} ${a.days ? a.days + "-day Locked" : "Flexible"}. Interest starts accruing now.`, `${fmt(a.amount)} USDT ${a.coin} ${a.days ? a.days + "-day Locked" : "Flexible"} me subscribe ho gaya. Interest abhi se shuru.`);
    case "earn_redeem": return P(`Redeemed ${fmt(x.amount)} USDT to your Earn wallet.`, `${fmt(x.amount)} USDT Earn wallet me redeem ho gaya.`);
    case "set_alert": return P(`Alert set. I'll notify you when ${lbl(a.sym)} reaches ${pxs(a.sym, a.price)}.`, `Alert lag gaya. ${lbl(a.sym)} ${pxs(a.sym, a.price)} pe aate hi notify karunga.`);
  }
  return P("Done.", "Ho gaya.");
};
async function exec(a){
  const s = S();
  try {
    if (a.type === "open_futures"){
      const r = E.openFut({sym: a.sym, side: a.side, margin: a.margin, lev: a.lev, tp: a.tp, sl: a.sl}); if (r.err) return {ok: false, text: r.err};
      U.fx("open"); return {ok: true, text: `${a.side === "long" ? "Long" : "Short"} ${lbl(a.sym)} ${a.lev}x opened`, msg: DONE(a, {}, a.lang), cards: [{type: "positions", product: "futures"}]};
    }
    if (a.type === "close_futures"){
      let tot = 0, n = 0;
      a.ids.forEach(id => { if (!(s.fut?.positions || []).some(x => x.id === id)) return; const pr = E.closeFut(id, "manual", undefined, a.frac || 1); if (pr != null){ tot += pr; n++; } });
      if (!n) return {ok: false, text: "Position not found"}; U.fx("close");
      return {ok: true, text: `${n} closed`, msg: DONE(a, {pnl: tot}, a.lang), cards: [{type: "balance"}]};
    }
    if (a.type === "set_tpsl"){
      let err = null;
      if (a.k === "fut") err = E.setTpSl(a.pid, a.tp || null, a.sl || null);
      else if (a.k === "cfd"){ if (!CFD.modify(a.pid, {tp: a.tp || 0, sl: a.sl || 0})) err = "Could not update TP / SL"; }
      else { const h = (s.spot?.hold || {})[a.coin], px = M.get(a.sym)?.price || 0; if (!h) err = "Holding not found"; else if (a.tp && a.tp <= px) err = "Take profit must be above the current price"; else if (a.sl && a.sl >= px) err = "Stop loss must be below the current price"; else { h.tp = a.tp || undefined; h.sl = a.sl || undefined; if (!a.tp) delete h.tp; if (!a.sl) delete h.sl; store.save(); bus.emit("spot"); } }
      if (err) return {ok: false, text: err}; U.fx("notify");
      return {ok: true, text: "TP / SL saved", msg: DONE(a, {}, a.lang), cards: [{type: "positions", product: a.k === "fut" ? "futures" : a.k}]};
    }
    if (a.type === "spot_order"){
      if (!window.SPOT) return {ok: false, text: "Spot is not available"};
      describe(a); const r = SPOT.place({sym: a.sym, side: a.side, type: "market", qty: a.q}); if (r.err) return {ok: false, text: r.err};
      return {ok: true, text: a.side === "buy" ? "Bought" : "Sold", msg: DONE(a, {}, a.lang), cards: [{type: "positions", product: "spot"}]};
    }
    if (a.type === "place_updown"){
      const r = E.place(a.sym, a.dir, a.amount, a.expiry, "ai"); if (r && r.err) return {ok: false, text: r.err};
      U.fx("open"); return {ok: true, text: "Trade placed", msg: DONE(a, {}, a.lang), cards: [{type: "positions", product: "updown"}]};
    }
    if (a.type === "close_updown"){
      const r = E.closeBinaryEarly(a.pid); if (r.err) return {ok: false, text: r.err}; U.fx("close");
      return {ok: true, text: "Closed early", msg: DONE(a, {credit: r.rec.credit, pnl: r.rec.profit}, a.lang), cards: [{type: "balance"}]};
    }
    if (a.type === "open_option"){
      const q = OPTX.quote(a.base, a.otype, a.expKey, a.amount, a.strike); const r = OPTX.buy(q); if (r.err) return {ok: false, text: r.err};
      return {ok: true, text: "Option bought", msg: DONE(a, {}, a.lang), cards: [{type: "positions", product: "options"}]};
    }
    if (a.type === "close_option"){
      const r = OPTX.close(a.pid); if (r.err) return {ok: false, text: r.err};
      return {ok: true, text: "Option closed", msg: DONE(a, r, a.lang), cards: [{type: "balance"}]};
    }
    if (a.type === "open_cfd"){
      const r = CFD._open(a.sym, a.side, a.lots, a.lev || 0, a.tp || 0, a.sl || 0, 0); if (r.err) return {ok: false, text: r.err.replace(/^[^:]+:\s*/, "")};
      U.fx("open"); try { CFD.check(); } catch {} return {ok: true, text: "CFD opened", msg: DONE(a, {}, a.lang), cards: [{type: "positions", product: "cfd"}]};
    }
    if (a.type === "close_cfd"){
      const r = CFD.close(a.pid); if (!r) return {ok: false, text: "Could not close this position right now"};
      return {ok: true, text: "CFD closed", msg: DONE(a, {pnl: r.pnl}, a.lang), cards: [{type: "balance"}]};
    }
    if (a.type === "prediction_sell" || a.type === "prediction_buy"){
      const p = (PRED._data().positions || []).find(x => x.id === a.pid); if (!p) return {ok: false, text: "Position not found"};
      const I = PRED._internal || {}, B = I.BOOK && I.BOOK[p.token], X = I.PX && I.PX[p.token];
      const lv = (side) => { try { const raw = B && B[side === "buy" ? "asks" : "bids"]; return Array.isArray(raw) ? raw.map(l => Array.isArray(l) ? l : [+l.price, +l.size]).filter(l => l[0] > 0).sort((x, y) => side === "buy" ? x[0] - y[0] : y[0] - x[0]).slice(0, 60) : undefined; } catch { return undefined; } };
      if (a.type === "prediction_sell"){
        const free = r4(p.shares - (p.locked || 0)); if (!(free > 0)) return {ok: false, text: "Shares are locked in open sell orders"};
        const r = await API.call("predict.sell", {token: p.token, shares: free, levels: lv("sell"), price: (X && X.bid) || p.last || p.avg}), fi = r.fill || {};
        U.fx((fi.pnl || 0) >= 0 ? "claim" : "close"); return {ok: true, text: "Cashed out", msg: DONE(a, {amount: fi.amount || 0, pnl: fi.pnl || 0}, a.lang), cards: [{type: "positions", product: "prediction"}]};
      }
      const meta = {mid: p.mid, eid: p.eid, slug: p.slug, q: p.q, title: p.title, img: p.img, end: p.end, outcome: p.outcome, oi: p.oi, token: p.token, tokens: p.tokens};
      const r = await API.call("predict.order", Object.assign(meta, {side: "buy", type: "market", amount: a.amount, levels: lv("buy"), price: (X && X.ask) || p.last || p.avg})), fi = r.fill || {};
      U.fx("open"); return {ok: true, text: "Bought", msg: DONE(a, {amount: fi.amount || a.amount, shares: fi.shares || 0}, a.lang), cards: [{type: "positions", product: "prediction"}]};
    }
    if (a.type === "transfer"){
      const err = store.transfer(a.from, a.to, a.amount); if (err) return {ok: false, text: err};
      U.fx("notify"); return {ok: true, text: "Transferred", msg: DONE(a, {}, a.lang), cards: [{type: "balance"}]};
    }
    if (a.type === "copy_start"){
      const r = await COPYX.start(a.lid, a.amount); if (r.err) return {ok: false, text: r.err};
      return {ok: true, text: "Copy started", msg: DONE(a, {}, a.lang), cards: [{type: "positions", product: "copy"}]};
    }
    if (a.type === "copy_stop"){
      const r = await COPYX.stop(a.cid); if (!r || r.err) return {ok: false, text: (r && r.err) || "Could not stop this copy"};
      return {ok: true, text: "Copy stopped", msg: DONE(a, {pnl: r.pnl}, a.lang), cards: [{type: "balance"}]};
    }
    if (a.type === "earn_subscribe"){
      const r = EARNX.subscribe(a.coin, a.days, a.amount); if (r && r.err) return {ok: false, text: r.err};
      return {ok: true, text: "Subscribed", msg: DONE(a, {}, a.lang), cards: [{type: "earn"}]};
    }
    if (a.type === "earn_redeem"){
      const r = a.vault ? EARNX.redeemFlexible(a.amount) : EARNX.redeem(a.pid); if (r && r.err) return {ok: false, text: r.err};
      return {ok: true, text: "Redeemed", msg: DONE(a, {amount: r.amount}, a.lang), cards: [{type: "earn"}]};
    }
    if (a.type === "set_alert"){
      const p = M.get(a.sym), al = s.alerts = s.alerts || [];
      if (al.filter(x => !x.done).length >= 30) return {ok: false, text: "Maximum 30 active alerts."};
      al.unshift({id: U.uid(), sym: a.sym, price: a.price, t: Date.now(), last: p?.price}); store.save(); try { E.award("alert"); } catch {} bus.emit("alerts"); U.fx("notify");
      return {ok: true, text: "Alert set", msg: DONE(a, {}, a.lang), cards: [{type: "link", route: "#/alerts"}]};
    }
  } catch (e) { console.error(e); return {ok: false, text: (e && e.message && e.message.length < 120) ? e.message : "Something went wrong. Please try again."}; }
  return {ok: false, text: "Unsupported action"};
}

/* ---------------- local assistant (works without a key or when the AI service fails) ---------------- */
const GLOSS = [
  [/funding/, "#/futures", "Funding is a small payment between longs and shorts every 8 hours. It keeps the perpetual price close to the spot price. When the rate is positive longs pay shorts, when it's negative shorts pay longs, and you only pay or receive it while a position is open.",
    "Funding ek chhoti payment hai jo har 8 ghante longs aur shorts ke beech hoti hai, taaki perpetual price spot ke paas rahe. Rate positive ho to longs shorts ko pay karte hain, negative ho to ulta. Ye sirf tab lagta hai jab position open ho."],
  [/leverage/, "#/futures", "Leverage lets your margin control a bigger position. With 10 USDT at **10x** you trade 100 USDT worth, so gains and losses both move ten times faster, and the liquidation price gets closer as leverage goes up. If you're starting out, 3x to 5x with a stop loss is a sensible range.",
    "Leverage se aapka margin badi position control karta hai. 10 USDT **10x** pe = 100 USDT ki position, to profit aur loss dono 10 guna tez chalte hain, aur leverage jitna zyada, liquidation price utna paas. Shuru me 3x se 5x aur stop loss ke saath chalo."],
  [/liquidat/, "#/futures", "Liquidation happens when losses eat up most of a position's margin, and the position is closed automatically. With isolated margin you can only lose that position's margin; with cross, your whole futures balance backs it. Lower leverage and a stop loss keep you well away from it.",
    "Jab loss position ka zyada tar margin kha jaata hai, to position apne aap close ho jaati hai, isse liquidation kehte hain. Isolated me sirf us position ka margin jaata hai, cross me poora futures balance backing deta hai. Kam leverage aur stop loss se isse door rehte ho."],
  [/margin ?ratio|margin/, "#/futures", "Margin is the collateral you lock for a futures position. The margin ratio shows how close you are to liquidation, so lower is safer. Adding margin to an isolated position pushes its liquidation price further away.",
    "Margin wo collateral hai jo futures position ke liye lock hota hai. Margin ratio batata hai aap liquidation ke kitne paas ho, kam ho to safe. Isolated position me margin add karne se liquidation price door chala jaata hai."],
  [/pnl|roe|roi/, "#/pnl", "PnL is your profit or loss in USDT. ROE is that PnL divided by the margin you used, so with leverage it moves much faster than the coin's own price.",
    "PnL matlab USDT me profit ya loss. ROE us PnL ko aapke margin se divide karke nikalta hai, isliye leverage ke saath ye coin ke price se kaafi tez move karta hai."],
  [/stop ?loss|take ?profit|\btp\b|\bsl\b/, "#/futures", "Take profit closes a trade automatically at your target, and stop loss closes it if price moves against you, which caps the loss. You can set both when opening, or later from the position. I can also set them for you, just tell me the levels.",
    "Take profit target pe trade ko apne aap close karta hai, aur stop loss price ulta jaane pe close karke loss limit karta hai. Dono open karte waqt ya baad me position se laga sakte ho. Chaho to levels batao, main laga deta hoon."],
  [/binary|up\/down|up or down|updown/, "#/trade", "In Up / Down you pick a pair, choose Up or Down and an expiry between 30 seconds and 15 minutes. If you're right you get your stake back plus around 80 to 95%, if you're wrong you lose the stake, and an equal price is refunded.",
    "Up / Down me pair chuno, Up ya Down select karo aur 30 sec se 15 min ka expiry. Sahi hue to stake wapas plus lagbhag 80-95% milta hai, galat hue to stake jaata hai, aur price same rahe to refund."],
  [/\boptions?\b|strike|premium|\bcall\b|\bput\b/, "#/options", "An option lets you profit from a move without owning the coin. A call gains when the price rises, a put when it falls. The strike is the target price, the premium is what you pay, and that premium is the most you can lose.",
    "Option se aap coin rakhe bina move se profit le sakte ho. Call price upar jaane pe, put neeche jaane pe kamata hai. Strike target price hai, premium jo aap pay karte ho, aur maximum loss wahi premium hai."],
  [/\bcfd\b/, "#/cfd", "A CFD lets you trade the price of forex, gold, indices or crypto in lots, buying or selling with leverage. Margin leaves your Futures wallet when you open and comes back with the PnL when you close.",
    "CFD me aap forex, gold, indices ya crypto ka price lots me trade karte ho, leverage ke saath buy ya sell. Open karte waqt margin Futures wallet se jaata hai aur close pe PnL ke saath wapas aata hai."],
  [/\bspot\b/, "#/spot", "Spot means you actually buy the coin with USDT. There's no leverage and no liquidation, you simply hold it until you sell.",
    "Spot matlab aap asli coin USDT se khareedte ho. Na leverage, na liquidation, jab tak becho nahi aapke paas rehta hai."],
  [/\bfutures?\b|perp/, "#/futures", "Futures (perpetuals) let you go long if you think the price will rise or short if you think it will fall, with leverage up to 125x and no expiry date.",
    "Futures (perpetual) me price badhne ki ummeed ho to long, girne ki ho to short le sakte ho, 125x tak leverage aur koi expiry nahi."],
  [/\blong\b|\bshort\b/, "#/futures", "A long profits when the price goes up and a short profits when it goes down. Futures let you do either.",
    "Long tab kamata hai jab price upar jaaye, short tab jab neeche. Futures me dono kar sakte ho."],
  [/isolated|cross/, "#/futures", "With isolated margin each position has its own margin, so a loss is limited to it. With cross, your whole futures balance backs every position: liquidation is further away but more is at risk.",
    "Isolated me har position ka apna margin hota hai, loss usi tak limited. Cross me poora futures balance har position ko back karta hai: liquidation door, lekin risk zyada paise pe."],
  [/\bearn\b|\bapr\b|interest|savings?|vault|staking|\bvip\b/, "#/earn", "VIP Investment Plans pay a daily profit on the USDT you invest, straight to your Funding wallet. Pick a plan, pay from Spot or Funding, and your principal returns at the end of the term (no early exit). The fee is taken only from profit.",
    "VIP Investment Plans me aap USDT invest karte ho aur roz ka profit seedha Funding wallet me aata hai. Plan chuno, Spot ya Funding se pay karo, term ke end me principal wapas milta hai (early exit nahi). Fee sirf profit par lagti hai."],
  [/predict|polymarket|odds/, "#/predict", "In Prediction you buy shares of an outcome priced between 0 and 1 USDT. If it happens each share pays 1 USDT, otherwise 0, so the price is basically the market's probability.",
    "Prediction me aap kisi outcome ke shares 0 se 1 USDT ke beech khareedte ho. Wo hua to har share 1 USDT deta hai, warna 0, isliye price hi market ki probability hai."],
  [/copy ?trad|\bbots?\b|auto ?trad/, "#/copy", "Copy trading mirrors an AI trader's trades in your account in proportion to the amount you put in, and you can stop whenever you like. A 10% share of the profit goes to the trader.",
    "Copy trading me AI trader ke trades aapke account me aapke amount ke hisaab se copy hote hain, aur kabhi bhi stop kar sakte ho. Profit ka 10% trader ko jaata hai."],
  [/limit|market order|slippage|spread/, "#/futures", "A market order fills straight away at the best price, a limit order waits for your price. In thin markets a fill can land slightly away from the quote, that's slippage.",
    "Market order turant best price pe fill hota hai, limit order aapke price ka wait karta hai. Kam liquidity me fill thoda alag price pe ho sakta hai, use slippage kehte hain."],
  [/\bvip\b|\bfees?\b/, "#/profile", "VIP levels lower your trading fees based on your 30-day volume or total deposits. Up / Down trades don't carry a fee.",
    "VIP level aapke 30 din ke volume ya total deposit pe depend karta hai aur fees kam karta hai. Up / Down trades pe fee nahi lagti."],
  [/mark price|index price/, "#/futures", "Mark price is the fair price used for PnL and liquidation, so a brief spike on one order book can't liquidate you unfairly.",
    "Mark price wo fair price hai jisse PnL aur liquidation calculate hota hai, taaki ek order book ka chhota spike aapko galat liquidate na kare."]
];
const OPEN_GL = {en: ["", "", "Sure. ", "Good question. ", "Happy to explain. "], hn: ["", "", "Bilkul. ", "Achha sawaal hai. ", "Samjhata hoon. "]};
const STOP = new Set(["near", "link", "one", "op", "apt", "ar", "uni", "sei", "ton", "ape", "act", "ace", "ena", "tia", "dot", "all", "fet", "arb", "jup", "icp", "me", "my", "do", "at", "to", "it", "is", "in", "on", "up", "so", "be", "go", "no", "hai", "ka", "ki", "ke", "ko", "se", "pe", "kya", "aur", "sab"]);
const ALIAS = {bitcoin: "BTCUSDT", ethereum: "ETHUSDT", ether: "ETHUSDT", solana: "SOLUSDT", ripple: "XRPUSDT", dogecoin: "DOGEUSDT", doge: "DOGEUSDT", cardano: "ADAUSDT", gold: "XAUUSD", sona: "XAUUSD", silver: "XAGUSD", chandi: "XAGUSD", euro: "EURUSD", pound: "GBPUSD", yen: "USDJPY", bnb: "BNBUSDT", binance: "BNBUSDT"};
function findSyms(text){
  const out = [], seen = new Set();
  const add = s => { if (s && M.get(s) && !seen.has(s)){ seen.add(s); out.push(s); } };
  (text.match(/[A-Za-z0-9]+/g) || []).forEach(w => {
    const low = w.toLowerCase(), up = w.toUpperCase();
    if (ALIAS[low]) return add(ALIAS[low]);
    if (low.length < 2 || (STOP.has(low) && w !== up)) return;
    if ((C.TRADABLE_CRYPTO || []).includes(up)) return add(up + "USDT");
    if (/^[A-Z]{6}$/.test(up) && M.get(up)) add(up);
    if (/^[A-Z]{2,10}USDT$/.test(up)) add(up);
  });
  return out;
}
const topMovers = (n = 3, worst) => {
  const list = (C.TRADABLE_CRYPTO || []).map(c => M.get(c + "USDT")).concat([M.get("XAUUSD"), M.get("XAGUSD")]).filter(p => p && p.chg != null && p.price != null && !p.closed);
  list.sort((a, b) => worst ? a.chg - b.chg : b.chg - a.chg); return list.slice(0, n);
};
function wordsNum(t){ return (t.match(/\d[\d,]*(?:\.\d+)?/g) || []).map(num).filter(isFinite); }
const productIn = t => /\bcfd\b/.test(t) ? "cfd" : /\bspot\b/.test(t) ? "spot" : /up ?\/? ?down|binary|updown/.test(t) ? "updown" : /\boptions?\b|\bcall\b|\bput\b/.test(t) ? "options" : /predict/.test(t) ? "prediction" : /\bcop(y|ies|ying)\b/.test(t) ? "copy" : /futures?|perp/.test(t) ? "futures" : null;
function intentAction(text, lang){
  const t = text.toLowerCase();
  const syms = findSyms(text), amt = wordsNum(text);
  /* deposits / withdrawals are never done by the assistant */
  if (/\b(deposit|withdraw|withdrawal|nikal|nikalo|jama)\b/.test(t) && (amt.length || /\b(karo|kardo|do|please|now|for me|mere liye)\b/.test(t)) && !/\b(how|kaise|why|kyu|pending|not|nahi|nhi|status|problem|issue)\b/.test(t)){
    const what = /deposit|jama/.test(t) ? "deposit" : "withdraw";
    return {text: say("money", lang, what), cards: [{type: "link", route: "#/" + what}]};
  }
  if (/\b(should|what|why|how|explain|can i|could|is it|would|kya hota|kaise|kyu|matlab|samjha)\b/.test(t) && !/\b(open|buy|place|confirm|kholo|lagao|karo|kardo|close)\b/.test(t)) return null;
  const A = o => { const a = normAction(o, lang); return a ? {act: a} : {text: say("cant", lang)}; };
  // transfer
  if (/\b(transfer|move|send|shift|bhejo|daalo|dalo)\b/.test(t) && amt.length){
    const mt = /to\s+([a-z /]+?)(?:\s+wallet|\s+account|\s+me|\s+mein|$|[.,!?])/.exec(t), mf = /from\s+([a-z /]+?)(?:\s+to\b|\s+wallet|\s+se|$|[.,!?])/.exec(t) || /([a-z]+)\s+se\b/.exec(t);
    let to = mt && wKey(mt[1]), from = mf && wKey(mf[1]);
    if (!to){ const mm = /([a-z]+)\s+(?:me|mein|wallet me)\b/.exec(t); to = mm && wKey(mm[1]); }
    if (!to){ const w = WKEYS().filter(k => new RegExp("\\b" + (k === "games" ? "money game|games?" : k === "futures" ? "futures?|perps?" : k === "binary" ? "binary|up ?\\/? ?down" : k === "predict" ? "predict(ion)?" : k) + "\\b").test(t)); if (w.length === 2){ from = from || w[0]; to = w[1]; } else if (w.length === 1) to = w[0]; }
    const nv = /\b(?:transfer|move|send|shift)\D{0,24}?(\d[\d,]*(?:\.\d+)?)/.exec(t), na = nv ? num(nv[1]) : amt[0];
    if (to){ if (!from || from === to){ from = ["spot", "funding"].find(k => k !== to && WKEYS().includes(k) && store.wb(k) >= na) || WKEYS().filter(k => k !== to).sort((a, b) => store.wb(b) - store.wb(a))[0]; } return A({action: "transfer", from, to, amount: na}); }
  }
  // copy stop / start
  if (/\b(stop|band)\b.*\bcop(y|ying)\b|\bcop(y|ying)\b.*\b(stop|band)\b|\bunfollow\b/.test(t)){
    const rows = rowsAll().filter(r => r.k === "copy"); if (!rows.length) return {text: say("copyNone", lang)};
    const r = rows.find(x => t.includes(x.label.toLowerCase())) || (rows.length === 1 ? rows[0] : null);
    if (!r) return {text: L2(lang) === "hn" ? "Kaunsi copy band karni hai? Aap in traders ko copy kar rahe ho:" : "Which copy should I stop? You're copying these traders:", cards: [{type: "positions", product: "copy"}]};
    return A({action: "copy_stop", id: r.id});
  }
  if (/\b(copy|follow)\b/.test(t) && amt.length && !/\bcopy (this|that|message)\b/.test(t)){
    const L = window.COPYX && COPYX.leads ? COPYX.leads() : [], l = L.find(x => t.includes(x.name.toLowerCase()) && !x.bin) || L.find(x => t.includes(x.name.toLowerCase()));
    if (l) return A({action: "copy_start", trader: l.id, amount: amt[0]});
  }
  // earn
  if (/\b(subscribe|stake|earn me|earn mein|lock)\b/.test(t) && amt.length && !/\bredeem\b/.test(t)){
    const coin = /\bbtc|bitcoin\b/.test(t) ? "BTC" : /\beth\b/.test(t) ? "ETH" : /\bsol\b/.test(t) ? "SOL" : "USDT";
    const dm = /(\d+)\s*(d|day|days|din)\b/.exec(t), days = dm ? +dm[1] : 0, nums = wordsNum(t.replace(dm ? dm[0] : "", " "));
    return A({action: "earn_subscribe", coin, days, amount: nums[0]});
  }
  if (/\b(redeem|unstake)\b/.test(t)) return A({action: "earn_redeem", flexible: true, amount: amt[0]});
  // TP / SL
  if (/\b(tp|sl|take ?profit|stop ?loss)\b/.test(t) && /\b(set|add|lagao|laga|put|change|update|modify|move)\b/.test(t) && amt.length){
    const tpm = /(?:\btp\b|take ?profit)\D{0,12}(\d[\d,]*(?:\.\d+)?)/.exec(t), slm = /(?:\bsl\b|stop ?loss)\D{0,12}(\d[\d,]*(?:\.\d+)?)/.exec(t);
    const prod = productIn(t) || "futures", o = {action: "set_tpsl", product: prod, sym: syms[0] || ""};
    if (tpm) o.tp = num(tpm[1]); if (slm) o.sl = num(slm[1]); if (!tpm && !slm) return null;
    return A(o);
  }
  // close
  if (/\b(close|exit|square ?off|band kar|band karo|cash ?out|sell all|bech do)\b/.test(t)){
    const prod = productIn(t), all = /\ball\b|\beverything\b|\bsab\b|\bsabhi\b/.test(t);
    if (prod === "cfd") return A({action: "close_cfd", sym: syms[0] || ""});
    if (prod === "updown") return A({action: "close_updown", sym: syms[0] || ""});
    if (prod === "options") return A({action: "close_option", sym: syms[0] || ""});
    if (prod === "prediction" || /cash ?out/.test(t)) return A({action: "prediction_sell"});
    if (prod === "spot") return syms[0] ? A({action: "spot_order", sym: syms[0], side: "sell", all: true}) : {text: say("cant", lang)};
    const rows = rowsAll().filter(r => r.k === "fut"); if (!rows.length) return {text: say("posNone", lang), cards: [{type: "positions"}]};
    if (!all && !syms[0] && rows.length > 1) return {text: L2(lang) === "hn" ? "Kaunsi position close karni hai? Aapki futures positions ye hain:" : "Which one should I close? These are your futures positions:", cards: [{type: "positions", product: "futures"}]};
    const pm = /(\d{1,3})\s*%/.exec(t);
    return A({action: "close_futures", sym: all ? "" : syms[0] || "", all, percent: pm ? +pm[1] : undefined});
  }
  // alert
  if (/\b(alert|notify|remind|alarm)\b/.test(t) && syms[0]){
    const px = amt.filter(v => v > 0).pop(); if (px) return A({action: "set_alert", sym: syms[0], price: px});
  }
  // CFD order: "cfd buy gold 0.1 lot"
  if (/\bcfd\b/.test(t) || /\blots?\b/.test(t)){
    const side = /\b(buy|long)\b/.test(t) ? "buy" : /\b(sell|short)\b/.test(t) ? "sell" : null, lm = /(\d+(?:\.\d+)?)\s*lots?\b/.exec(t);
    const CS = window.CFD && CFD.symbols, sy = syms[0] ? (CS && CS[syms[0]] ? syms[0] : CS && CS[syms[0].replace(/USDT$/, "USD")] ? syms[0].replace(/USDT$/, "USD") : syms[0]) : "";
    if (side && sy && lm) return A({action: "open_cfd", sym: sy, side, lots: +lm[1]});
  }
  // options: "buy btc call 20 usdt 1h"
  if (/\b(call|put)\b/.test(t) && /\b(buy|open|lelo|le lo|kharido)\b/.test(t) && syms[0]){
    const em = /\b(15m|1h|4h|1d|daily|weekly|1w)\b/.exec(t), nums = wordsNum(t.replace(em ? em[0] : "", " "));
    if (!nums.length) return {text: say("askAmt", lang, L2(lang) === "hn" ? "lagane" : "spend", `Buy ${syms[0].replace("USDT", "")} call 20 USDT 1h`)};
    return A({action: "open_option", base: syms[0], type: /\bput\b/.test(t) ? "put" : "call", expiry: em ? em[1] : "1h", amount: nums[0]});
  }
  // spot: "buy 20 usdt of btc on spot"
  if (/\bspot\b/.test(t) && syms[0]){
    const side = /\b(sell|bech|becho)\b/.test(t) ? "sell" : /\b(buy|kharid|kharido|lelo|le lo)\b/.test(t) ? "buy" : null;
    if (side){ const all = /\ball\b|\bsab\b|\bpoora\b/.test(t) && side === "sell"; let m = /(\d[\d,]*(?:\.\d+)?)\s*(usdt|usd|\$|dollar)/.exec(t); const q = !m && side === "sell" ? amt[0] : null; if (!m && side === "buy" && amt.length) m = [0, String(amt[0])];
      if (!all && !m && !(q > 0)) return {text: say("askAmt", lang, side === "buy" ? (L2(lang) === "hn" ? "khareedne" : "buy") : (L2(lang) === "hn" ? "bechne" : "sell"), `Spot ${side} ${syms[0].replace("USDT", "")} 20 USDT`)};
      return A(Object.assign({action: "spot_order", sym: syms[0], side, all}, m ? {amount: num(m[1])} : all ? {} : {qty: q})); }
  }
  // futures / Up-Down
  const side = /\b(long|buy|up|call)\b/.test(t) ? "long" : /\b(short|sell|down|put)\b/.test(t) ? "short" : null;
  const verb = /\b(open|buy|sell|place|enter|take|start|lelo|le lo|le|kharid|kholo|lagao|long|short|binary)\b/.test(t);
  if (side && syms[0] && verb){
    const isBin = /\bbinary\b|up ?\/ ?down|\bexpiry\b|\b\d+\s*(s|sec|secs|seconds?|m|min|mins|minutes?)\b/.test(t) || /\b(up|down)\b/.test(t) && !/\b(long|short)\b/.test(t);
    const levM = /(\d+(?:\.\d+)?)\s*x\b/.exec(t), lev = levM ? +levM[1] : undefined;
    let rest = t.replace(/(\d+(?:\.\d+)?)\s*x\b/, " "), ex;
    if (isBin){ const em = /(\d+)\s*(s|sec|secs|seconds?|m|min|mins|minutes?)\b/.exec(rest); if (em){ ex = +em[1] * (/^m/.test(em[2]) ? 60 : 1); rest = rest.replace(em[0], " "); } }
    const tpm = /(?:\btp\b|take ?profit)\D{0,12}(\d[\d,]*(?:\.\d+)?)/.exec(rest), slm = /(?:\bsl\b|stop ?loss)\D{0,12}(\d[\d,]*(?:\.\d+)?)/.exec(rest);
    if (tpm) rest = rest.replace(tpm[0], " "); if (slm) rest = rest.replace(slm[0], " ");
    const m = wordsNum(rest)[0];
    if (!(m > 0)) return {text: say("askAmt", lang, isBin ? (L2(lang) === "hn" ? "lagane" : "stake") : (L2(lang) === "hn" ? "margin me lagane" : "use as margin"), isBin ? `Up / Down ${lbl(syms[0])} up 10 USDT 1m` : `Open ${syms[0].replace("USDT", "")} ${side} 10 USDT`)};
    return isBin ? A({action: "place_updown", sym: syms[0], dir: side === "long" ? "up" : "down", amount: m, expiry: ex || 60}) : A({action: "open_futures", sym: syms[0], side, margin: m, lev, tp: tpm ? num(tpm[1]) : null, sl: slm ? num(slm[1]) : null});
  }
  return null;
}
/* live BTC / ETH 5m / 15m Up-or-Down prediction round ("btc 5 min prediction") */
function roundRoute(t){
  if (!/predict|prediction|round|up ?(or|ya|\/) ?down|updown/.test(t)) return null;
  const a = /\beth|ethereum\b/.test(t) ? "eth" : /\bbtc|bitcoin\b/.test(t) ? "btc" : null; if (!a) return null;
  const iv = /\b15\s*(m|min|mins|minutes?)\b/.test(t) ? 15 : 5, step = iv * 60;
  return `#/predict/m/${a}-updown-${iv}m-${Math.floor(Date.now() / 1000 / step) * step}`;
}
function modeCard(m){
  const on = ACCT.mode() === m, lbl = ACCT.label(m);
  return `<div class="ai-card ai-lc"><span class="ai-lci">${ic(m === "real" ? "wallet" : "target", 18, 1.7)}</span><span class="ai-lct"><b>${lbl} account</b><small>${m === "real" ? "Your own balance. Deposits and withdrawals." : "Own balance of 10,000 USDT."}</small></span>${on ? `<button class="ai-open" type="button" data-go="#/assets">Assets</button>` : `<button class="ai-open" type="button" data-aimode="${m}">Switch</button>`}</div>`;
}
function local(text, kind, lang){
  lang = lang || langOf(text);
  const t = text.toLowerCase().trim(), res = {text: "", cards: [], acts: [], local: true}, hn = L2(lang) === "hn";
  const ia = kind === "support" ? null : intentAction(text, lang);
  if (ia){
    if (ia.act){ res.acts.push(ia.act); if (ia.act.type === "refuse"){ res.text = say("money", lang, ia.act.what); } else if (!ia.act.empty) res.text = say("review", lang); else res.text = say("none", lang); return res; }
    res.text = ia.text || ""; res.cards = ia.cards || []; return res;
  }
  const syms = findSyms(text), notQ = !/(what is|what's a|explain|define|kya hota|kya hai .*(matlab)|meaning)/.test(t);
  if (/^(hi|hello|hey|hii+|yo|namaste|namaskar|salam|hlo|helo|good (morning|evening|afternoon))\b/.test(t) && t.length < 30){ res.text = say("hello", lang, esc(S().profile?.name || "there")); return res; }
  /* v8.1.1: traders / leaders / copy questions go to the leaderboard, not to top coins */
  if (/leader|leaderboard|top trader|best trader|traders?\b|whom to copy|kise copy|kisko copy|to copy\b/.test(t)){
    const pd = /predict|prediction|polymarket/.test(t);
    res.text = hn ? (pd ? "Prediction ke top traders Leaderboard me hain. Profile kholo aur Copy pe tap karo." : "Top traders Copy Trading me hain. Trader choose karo, amount daalo aur Copy karo.") : (pd ? "The top Prediction traders are on the Leaderboard. Open a profile and tap Copy." : "Top traders are listed in Copy Trading. Pick one, enter an amount and tap Copy.");
    res.cards.push({type: "link", route: pd ? "#/predict/leaderboard" : "#/copy"}); if (pd) res.cards.push({type: "link", route: "#/predict/copy"}); return res; }
  if (/best|top|gainer|perform|winner|leading|sabse (acha|achha|zyada|upar)/.test(t) && /(asset|coin|perform|today|aaj|gainer|market|crypto|best|top)/.test(t) && !/worst|loser|my |mera|meri|mere/.test(t)){
    const m = topMovers(3); if (m.length){ res.text = say("best", lang, M.label(m[0]), signed(m[0].chg)); res.cards.push({type: "prices", syms: m.map(p => p.sym)}); return res; } }
  if (/worst|loser|biggest drop|falling|sabse (kam|neeche|zyada gira)/.test(t) && !/my |mera/.test(t)){ const m = topMovers(3, true); if (m.length){ res.text = say("worst", lang, M.label(m[0]), signed(m[0].chg)); res.cards.push({type: "prices", syms: m.map(p => p.sym)}); return res; } }
  if (notQ && /(today|aaj|7 ?d|7 days?|week|hafte|weekly|daily)/.test(t) && /(pnl|profit|loss|kamaya|kamai|munafa|nuksan|earning)/.test(t)){
    const p = pnlInfo(); res.text = say("pnl", lang, signed(p.today.total), signed(p.last7d.total), signed(p.unrealizedNow)); res.cards.push({type: "pnl"}); return res; }
  if (notQ && /(transaction|wallet history|deposit history|withdraw(al)? history|transfer history|lena ?dena|statement)/.test(t)){
    const n = txList(10).length; res.text = n ? say("tx", lang, n) : say("txNone", lang); res.cards.push({type: "transactions"}); return res; }
  if (notQ && /\b(history|recent|last trades?|past trades?|closed trades?|purane trade|pichle trade)\b/.test(t)){
    const prod = productIn(t), n = closedAll().filter(x => !prod || x.k === PRODUCT_K[prod]).slice(0, 10).length;
    res.text = n ? say("hist", lang, n) : say("histNone", lang); if (n) res.cards.push({type: "history", product: prod}); return res; }
  if (notQ && /\b(orders?|pending orders?|limit orders?)\b/.test(t) && !/(order types?|market order|what)/.test(t)){
    const n = ordersAll().length; res.text = n ? say("ord", lang, n) : say("ordNone", lang); if (n) res.cards.push({type: "orders"}); return res; }
  if (notQ && /(position|pnl|profit|loss|open (trade|order)s?|my trades?|mere trade|meri trade|running|chal rah|open hai|holdings?)/.test(t)){
    const prod = productIn(t), want = prod ? PRODUCT_K[prod] : null, rows = rowsAll().filter(r => !want || r.k === want || (want === "copy" && r.k === "pcopy"));
    const tot = rows.filter(r => r.k !== "pcopy").reduce((a, r) => a + (r.pnl || 0), 0), best = rows.slice().sort((a, b) => (b.pnl || 0) - (a.pnl || 0))[0];
    res.text = rows.length ? say("posSome", lang, rows.length, signed(tot), rows.length > 1 && best && best.pnl > 0 ? best.label : "") : say("posNone", lang);
    if (rows.length) res.cards.push({type: "positions", product: prod}); return res; }
  if (notQ && /\b(earn|staking|savings?|flexible|locked)\b/.test(t) && /\b(my|mera|meri|mere|show|dikhao|status|kitna|how much|balance)\b/.test(t)){
    const e = earnInfo(), tot = e.flexibleUSDT + e.products.reduce((a, p) => a + p.amountUSDT, 0);
    res.text = tot > 0 ? say("earn", lang, fmt(tot)) : say("earnNone", lang); res.cards.push(tot > 0 ? {type: "earn"} : {type: "link", route: "#/earn"}); return res; }
  if (notQ && /\bcop(y|ies|ying)\b/.test(t) && /\b(my|mera|meri|mere|show|dikhao|status|how|kaisa|kaise)\b/.test(t)){
    const rows = rowsAll().filter(r => r.k === "copy" || r.k === "pcopy"), tot = rows.reduce((a, r) => a + (r.pnl || 0), 0);
    res.text = rows.length ? say("copy", lang, rows.length, signed(tot)) : say("copyNone", lang); res.cards.push(rows.length ? {type: "positions", product: "copy"} : {type: "link", route: "#/copy"}); return res; }
  if (/\b(rewards?|xp|check.?in|streak|level)\b/.test(t) && !/vip/.test(t)){
    try { const lv = E.level(); res.text = say("rewards", lang, lv.lvl, lv.xp, E.streak()); } catch { res.text = say("go", lang); } res.cards.push({type: "link", route: "#/rewards"}); return res; }
  if (/\b(referral|refer|invite|commission)\b/.test(t) && !/what is|kya hota/.test(t)){
    const p = S().profile || {}, inv = Array.isArray(p.invited) ? p.invited : []; res.text = say("referral", lang, p.ref || "--", inv.length, fmt(inv.reduce((a, x) => a + (x.reward || 0), 0))); res.cards.push({type: "link", route: "#/referral"}); return res; }
  if (/(balance|wallet|funds|how much (money|usdt)|total asset|kitna (paisa|balance)|paise kitne|available)/.test(t) && !/(deposit|withdraw|history|transaction)/.test(t)){
    const ks = WKEYS().slice().sort((a, b) => store.wb(b) - store.wb(a)), top = ks[0] && store.wb(ks[0]) > 0 ? WN(ks[0]) : "";
    res.text = say("balance", lang, fmt(S().balance || 0), top); res.cards.push({type: "balance"}); const wp = PAGE_WORDS.find(([k, re]) => /^assets\//.test(k) && re.test(t)); if (wp) res.cards.push({type: "link", route: "#/" + wp[0]}); return res; }
  if (syms.length && /\b(should|worth|good time|safe|invest|lena chahiye|kharidu|khareedna chahiye|buy karu)\b/.test(t)){
    res.text = say("should", lang, lbl(syms[0])); res.cards.push({type: "prices", syms: syms.slice(0, 3)}); return res; }
  const rd = roundRoute(t); if (rd){ res.text = say("go", lang); res.cards.push({type: "link", route: rd}); return res; }
  const md = /\b(real|demo)\b/.exec(t);
  if (md && /\b(open|switch|change|go|move|screen|account|acc|mode|wallet|kholo|khol|chalo|jao|karo|kardo|badlo|pe|par)\b/.test(t) && !/\b(what|difference|kya hota|vs)\b/.test(t)){
    res.text = hn ? (ACCT.mode() === md[1] ? `Aap already ${ACCT.label(md[1])} account pe ho.` : `${ACCT.label(md[1])} account pe switch karne ke liye neeche tap karo.`) : (ACCT.mode() === md[1] ? `You're already on the ${ACCT.label(md[1])} account.` : `Tap below to switch to the ${ACCT.label(md[1])} account.`);
    res.cards.push({type: "mode", mode: md[1]}); return res; }
  const OPEN_RE = /\b(open|go to|goto|take me|show me|show|kholo|khol|kholna|dikhao|dikha|navigate|le chalo|le jao|chalo|jao|launch|page|screen|tab|section)\b/;
  if (OPEN_RE.test(t) && !/\b(what|explain|why|how|kya hota)\b/.test(t)){
    const pg = PAGE_WORDS.find(([, re]) => re.test(t)); if (pg){ res.text = say("go", lang); res.cards.push({type: "link", route: "#/" + pg[0] + (syms[0] && /^(futures|spot|chart|trade)$/.test(pg[0]) ? "/" + syms[0] : "")}); return res; } }
  if (kind === "support" || /(deposit|withdraw|kyc|password|login|verify|not working|problem|issue|error|stuck|pending|refund|closed|nahi aa|nhi aa|nahi ho|nhi ho)/.test(t)){
    const s = supportLocal(t, lang); if (s) return Object.assign(res, s); }
  const gl = GLOSS.find(g => g[0].test(t));
  const isQ = /(what|explain|meaning|means|define|how does|kya|kaise|samjha|batao|tell me|guide|learn|difference|vs)\b/.test(t) || t.length < 20;
  if (gl && (isQ || !syms.length)){ res.text = pick(OPEN_GL[hn ? "hn" : "en"], "op" + lang) + (hn ? gl[3] : gl[2]); res.cards.push({type: "link", route: gl[1]}); return res; }
  if (syms.length && (/(price|rate|chart|how much|kitna|kitne|quote|trend|doing|analy|view|forecast|prediction for|show|bhav|bhaav)/.test(t) || t.split(/\s+/).length <= 3)){
    const p = M.get(syms[0]); res.text = p?.price != null ? say("price", lang, M.label(p), M.fmtPx(p), p.chg != null ? signed(p.chg) + "%" : "") : say("noPrice", lang);
    res.cards.push({type: "prices", syms: syms.slice(0, 4)}); res.cards.push({type: "link", route: (p?.type === "crypto" ? "#/futures/" : "#/chart/") + syms[0]}); return res; }
  if (gl){ res.text = (hn ? gl[3] : gl[2]); res.cards.push({type: "link", route: gl[1]}); return res; }
  res.text = say("help", lang);
  return res;
}
const SUP = [
  [/deposit|jama/, "#/deposit", "If a deposit isn't showing yet:\n1. Open Deposit and make sure the coin and network match what you sent.\n2. Network confirmations can take a few minutes.\n3. Check the Funding wallet in Assets.\n4. Still missing after 30 minutes? Send us the transaction ID in a ticket and we'll trace it.",
    "Agar deposit abhi tak nahi dikh raha:\n1. Deposit page pe check karo ki coin aur network wahi hai jo bheja.\n2. Network confirmation me kuch minute lag sakte hain.\n3. Assets me Funding wallet dekho.\n4. 30 minute baad bhi nahi aaya to transaction ID ke saath ticket bhejo, hum trace kar denge."],
  [/withdraw|nikal/, "#/withdraw", "For a withdrawal that's still pending:\n1. Withdrawals are reviewed first, usually within a few minutes.\n2. Double check the address and network.\n3. Funds need to be in your Funding wallet, so move them from Spot first if needed.\n4. Over an hour? Open a ticket with the withdrawal ID.",
    "Withdrawal pending hai to:\n1. Pehle review hota hai, aam taur pe kuch minute.\n2. Address aur network ek baar check karo.\n3. Paisa Funding wallet me hona chahiye, zaroorat ho to Spot se transfer karo.\n4. 1 ghante se zyada ho gaya? Withdrawal ID ke saath ticket kholo."],
  [/closed|market closed|band hai/, "#/markets", "Forex and metals close over the weekend, while crypto pairs trade around the clock, so you can switch to a crypto pair in the meantime.",
    "Forex aur metals weekend pe band rehte hain, crypto 24/7 chalta hai, tab tak crypto pair pe trade kar sakte ho."],
  [/(can'?t|cannot|unable|disabled|not able|nahi ho|nhi ho).*(trade|order|buy|sell|place)|(trade|order).*(fail|error|disabled|not work|nahi ho|nhi ho)/, "#/assets", "If a trade won't go through:\n1. Make sure the wallet for that product has enough balance, and transfer from Assets if not.\n2. The minimum order value for futures is 5 USDT.\n3. The market may be closed or briefly offline.\n4. Lower the leverage if it's above the pair's limit.",
    "Trade nahi ho raha to:\n1. Us product ke wallet me balance check karo, kam ho to Assets se transfer karo.\n2. Futures ka minimum order 5 USDT hai.\n3. Market band ya thodi der offline ho sakta hai.\n4. Leverage pair ki limit se zyada ho to kam karo."],
  [/password|login|log in|2fa|authenticator|verify|kyc/, "#/profile", "For account and security:\n1. Open Profile, then Security, to manage your password and Fund Password.\n2. Use Forgot password on the login screen to reset it.\n3. Locked out? Contact support with your registered email.",
    "Account aur security ke liye:\n1. Profile me Security kholo, wahan password aur Fund Password manage hota hai.\n2. Login screen pe Forgot password se reset karo.\n3. Account lock ho gaya? Registered email ke saath support se contact karo."],
  [/balance|missing|where.*(money|funds)|disappear|paisa kaha|paise kaha/, "#/assets", "Your funds are split across wallets (Spot, Futures, Up / Down and more). Assets shows each one and lets you transfer between them.",
    "Aapka paisa alag alag wallets me hota hai (Spot, Futures, Up / Down...). Assets me har wallet dikhta hai aur wahan se transfer kar sakte ho."]
];
function supportLocal(t, lang){
  const s = SUP.find(x => x[0].test(t)); if (!s) return null;
  return {text: L2(lang) === "hn" ? s[3] : s[2], cards: [{type: "link", route: s[1]}]};
}

/* ---------------- parse the model reply ---------------- */
const CARD_TYPES = ["balance", "positions", "prices", "link", "history", "transactions", "orders", "pnl", "earn", "mode"];
function parseAI(raw, lang){
  const acts = [], cards = []; let note = "";
  const text = String(raw || "").replace(/```(json|card|cards|action|actions)?[ \t]*\n?([\s\S]*?)```/gi, (m, lng, body) => {
    let j; try { j = JSON.parse(body.trim()); } catch { if (/^(json|card|cards|action|actions)$/i.test(lng || "")) return ""; return m; }
    const arr = Array.isArray(j) ? j : [j]; let used = false;
    arr.forEach(o => {
      if (!o || typeof o !== "object") return;
      if (o.action || (o.type && !CARD_TYPES.includes(o.type) && /open|close|transfer|binary|updown|alert|navigate|tpsl|spot|option|cfd|predict|copy|earn|redeem|subscribe|deposit|withdraw/.test(o.type))){
        used = true; const nav = String(o.action || o.type).toLowerCase();
        if (/navigate|open_page|^go$/.test(nav) && o.route){ cards.push({type: "link", route: o.route, title: o.title, desc: o.desc, tab: o.tab, id: o.id}); return; }
        if (acts.length) return;   /* one action per confirmation */
        const a = normAction(o, lang); if (a) acts.push(a); else note = say("cant", lang);
      } else if (CARD_TYPES.includes(o.type)){ used = true; cards.push(o); }
    });
    return used || /^(json|card|cards|action|actions)$/i.test(lng || "") ? "" : m;
  }).replace(/\n{3,}/g, "\n\n").trim();
  return {text: text || note, cards, acts: acts.slice(0, 1), note};
}
const withTimeout = (p, ms) => new Promise((res, rej) => { const t = setTimeout(() => rej(new Error("timeout")), ms); p.then(v => { clearTimeout(t); res(v); }, e => { clearTimeout(t); rej(e); }); });
const aiReady = () => { try { return !!(window.AI && AI.ready && AI.ready()); } catch { return false; } };
/* chat memory: the conversation so far, newest first until ~14k characters, with what cards / actions were shown */
function memory(hist){
  const out = []; let used = 0;
  for (let i = (hist || []).length - 1; i >= 0 && out.length < 30; i--){
    const m = hist[i]; let tx = String(m.text || "");
    if (m.r !== "user"){
      const extra = [];
      (m.cards || []).forEach(c => extra.push(`[showed ${c.type} card${c.product ? " (" + c.product + ")" : ""}${c.route ? " " + c.route : ""}]`));
      (m.acts || []).forEach(a => extra.push(`[action card ${a.type}${a.sym ? " " + a.sym : ""}${a.side ? " " + a.side : ""}${a.amount ? " " + a.amount : ""}${a.margin ? " margin " + a.margin : ""}${a.pid ? " id " + a.pid : ""}: ${a.status}${a.res ? " - " + a.res : ""}]`));
      if (extra.length) tx += "\n" + extra.join(" ");
    }
    tx = tx.slice(0, 1500); if (!tx.trim()) continue;
    if (used + tx.length > 14000) break; used += tx.length;
    out.unshift({role: m.r === "user" ? "user" : "model", text: tx});
  }
  const h = []; out.forEach(x => { if (h.length && h[h.length - 1].role === x.role) h[h.length - 1].text += "\n" + x.text; else h.push(x); });
  while (h.length && h[0].role !== "user") h.shift();
  return h;
}
async function answer(text, hist, kind){
  text = String(text).slice(0, 1500);
  const lang = langOf(text), L = local(text, kind, lang);
  /* two requests in one message ("open ... and also transfer ...") go to the model, which handles them one at a time */
  const compound = (text.toLowerCase().match(/\b(open|close|buy|sell|transfer|move|subscribe|redeem|copy|stop|set|kholo|band|becho|kharido|bhejo)\b/g) || []).length >= 2 && /\b(and|also|then|aur|phir|fir)\b/i.test(text);
  if ((L.acts.length && !compound) || !aiReady()) return kind === "support" ? Object.assign(L, {acts: []}) : L;
  try {
    const raw = await withTimeout(AI.ask(text, {system: systemPrompt(ctx(), kind), history: memory(hist), json: false, temperature: 0.9}), 28000);
    const p = parseAI(raw, lang); if (!p.text && !p.cards.length && !p.acts.length) throw new Error("empty");
    const dataCards = L.cards.filter(c => c.type !== "link");
    const cards = p.cards.length ? p.cards : (p.acts.length ? [] : dataCards);
    return {text: p.text, cards, acts: kind === "support" ? [] : p.acts, local: false};
  } catch (e) { return L; }
}

/* ---------------- deep links: open the exact page / tab / position, and "Back to AI support" ---------------- */
const routeKey = h => { const m = /^#\/?([^/?]+)(?:\/([^/?]+))?/.exec(h || ""); return m ? m[1] + "/" + (m[2] || "") : ""; };
const sameTarget = (h, target) => { const a = routeKey(h), b = routeKey(target); if (!a || !b) return false; return b.endsWith("/") ? a.split("/")[0] === b.split("/")[0] : a === b; };
function applyFocus(f){
  if (!f || typeof f !== "object") return;
  const t0 = Date.now(); let tabDone = !f.tab;
  const step = () => {
    if (Date.now() - t0 > 6000) return;
    const v = document.getElementById("view"); if (!v){ setTimeout(step, 150); return; }
    if (!tabDone){ const b = v.querySelector(`[data-pt="${CSS.escape(f.tab)}"]`); if (b){ if (b.offsetParent !== null && !b.hidden && !b.classList.contains("on")) b.click(); tabDone = true; } }
    if (tabDone){
      const sel = f.id ? `[data-id="${CSS.escape(f.id)}"],[data-pid="${CSS.escape(f.id)}"],[data-cid="${CSS.escape(f.id)}"]` : f.sel;
      const el = sel && v.querySelector(sel);
      if (el && el.offsetParent !== null){ el.scrollIntoView({block: "center", behavior: "smooth"}); el.classList.add("ai-flash"); setTimeout(() => el.classList.remove("ai-flash"), 2600); return; }
      if (!sel || Date.now() - t0 > 3500){ const b = f.tab && v.querySelector(`[data-pt="${CSS.escape(f.tab)}"]`); if (b && b.offsetParent !== null){ b.scrollIntoView({block: "start", behavior: "smooth"}); } if (!sel) return; }
    }
    setTimeout(step, 150);
  };
  setTimeout(step, 250);
}
let backEl = null, backT = 0;
function backBtn(){
  if (backEl && backEl.isConnected) return backEl;
  backEl = document.createElement("button"); backEl.type = "button"; backEl.className = "ai-back"; backEl.id = "aiBack"; backEl.hidden = true;
  backEl.setAttribute("aria-label", "Back to AI support"); backEl.title = "Back to AI support";
  backEl.innerHTML = `<span class="ai-back-i">${AIC(15, 2)}</span><span class="ai-back-a">${ic("back", 10, 3)}</span>`;
  dragBack(backEl);
  backEl.onclick = () => {
    if (backEl._drag){ backEl._drag = false; return; }
    const r = rdS(RET_KEY); U.buzz && U.buzz(8); hideBack();
    if (!r){ location.hash = "#/ai"; return; }
    r.back = true; wrS(RET_KEY, r);
    if (r.len && history.length === r.len && sameTarget(location.hash, r.hash)) history.back(); else location.hash = r.from || "#/ai";
  };
  document.body.appendChild(backEl); return backEl;
}
/* v8.1.1: drag the button anywhere; drop it on the X at the bottom to close it */
let backPos = null;
function dragBack(el){
  let sx = 0, sy = 0, ox = 0, oy = 0, on = false, x = null, down = false;
  const over = (cx, cy) => { if (!x) return false; const r = x.getBoundingClientRect(); return cx > r.left - 16 && cx < r.right + 16 && cy > r.top - 16 && cy < r.bottom + 16; };
  el.addEventListener("dragstart", e => e.preventDefault());
  el.addEventListener("pointerdown", e => { if (e.pointerType === "mouse") e.preventDefault(); const r = el.getBoundingClientRect(); sx = e.clientX; sy = e.clientY; ox = r.left; oy = r.top; on = false; down = true; try { el.setPointerCapture(e.pointerId); } catch {} });
  el.addEventListener("pointermove", e => {
    if (!down) return;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    if (!on && Math.hypot(dx, dy) < 8) return;
    if (!on){ on = true; el.classList.add("drag"); x = document.createElement("div"); x.className = "ai-x"; x.innerHTML = ic("x", 20, 2.6); document.body.appendChild(x); requestAnimationFrame(() => x && x.classList.add("on")); }
    const w = el.offsetWidth, nx = Math.min(innerWidth - w - 4, Math.max(4, ox + dx)), ny = Math.min(innerHeight - w - 4, Math.max(4, oy + dy));
    el.style.left = nx + "px"; el.style.top = ny + "px"; el.style.bottom = "auto";
    x.classList.toggle("hot", over(e.clientX, e.clientY));
  });
  const end = e => {
    down = false; if (!on) return; on = false; el._drag = true; el.classList.remove("drag");
    const kill = over(e.clientX, e.clientY); if (x){ x.remove(); x = null; }
    if (kill){ U.buzz && U.buzz(15); try { sessionStorage.removeItem(RET_KEY); } catch {} backPos = null; hideBack(); el.style.left = el.style.top = ""; return; }
    const r = el.getBoundingClientRect(), left = r.left + r.width / 2 < innerWidth / 2 ? 8 : innerWidth - r.width - 8;
    el.style.left = left + "px"; backPos = {left, top: r.top};
  };
  el.addEventListener("pointerup", end); el.addEventListener("pointercancel", end);
}
function placeBack(){
  const el = backEl; if (!el || el.hidden) return;
  if (backPos){ el.style.left = Math.min(backPos.left, innerWidth - el.offsetWidth - 8) + "px"; el.style.top = Math.min(backPos.top, innerHeight - el.offsetHeight - 8) + "px"; el.style.bottom = "auto"; return; }
  const nav = document.getElementById("bnav"), navH = nav && getComputedStyle(nav).display !== "none" && !document.body.classList.contains("no-nav") && nav.getBoundingClientRect().top > innerHeight / 2 ? nav.getBoundingClientRect().height : 0;
  let b = Math.round(navH + 12); el.style.bottom = `calc(${b}px + ${navH ? "0px" : "env(safe-area-inset-bottom)"})`;
  /* move up while something fixed and tappable (an order bar, a FAB) sits under the button */
  const fixedTap = n => { for (let x = n; x && x !== document.body && x !== document.documentElement; x = x.parentElement){ const cs = getComputedStyle(x); if (cs.position === "fixed" || cs.position === "sticky") return !!n.closest("button,a,input,select,textarea,[role=button],[data-go]") || x.offsetHeight < 260; } return false; };
  for (let i = 0; i < 30; i++){
    const r = el.getBoundingClientRect(), pts = [[r.left + 4, r.top + 4], [r.right - 4, r.top + 4], [r.left + 4, r.bottom - 4], [r.right - 4, r.bottom - 4], [r.left + r.width / 2, r.top + r.height / 2]];
    const hit = pts.some(([x, y]) => (document.elementsFromPoint(x, y) || []).some(n => n !== el && !el.contains(n) && n !== nav && !(nav && nav.contains(n)) && fixedTap(n)));
    if (!hit) break; b += 10; el.style.bottom = b + "px";
  }
}
function showBack(){ const el = backBtn(); if (!el.hidden) return placeBack(); el.hidden = false; requestAnimationFrame(() => el.classList.add("on")); clearTimeout(backT); placeBack(); backT = setTimeout(placeBack, 700); setTimeout(placeBack, 1600); }
function hideBack(){ if (!backEl) return; backEl.classList.remove("on"); backEl.hidden = true; }
function onRoute(){
  const r = rdS(RET_KEY), h = location.hash;
  if (!r){ hideBack(); return; }
  const from = r.from || "#/ai";
  if (routeKey(h) === routeKey(from)){ hideBack(); if (from !== "#/ai"){ wrS(RET_KEY, null); if (r.top) setTimeout(() => window.scrollTo(0, r.top), 350); } return; }   /* #/ai consumes it in mount */
  if (sameTarget(h, r.hash)){ if (!r.len){ r.len = history.length; wrS(RET_KEY, r); } showBack(); return; }
  wrS(RET_KEY, null); hideBack();   /* navigated somewhere else: the shortcut is no longer relevant */
}
addEventListener("hashchange", onRoute);
addEventListener("resize", () => { if (backEl && !backEl.hidden) placeBack(); });
setTimeout(onRoute, 0);
function navFrom(state, hash, focus){
  if (!hash) return;
  if (/^https?:/i.test(hash)) return;
  wrS(RET_KEY, Object.assign({hash, t: Date.now()}, state));
  U.buzz && U.buzz(8);
  if (location.hash === hash){ onRoute(); applyFocus(focus); return; }
  location.hash = hash; applyFocus(focus);
}
const focusOf = b => { try { return b.dataset.focus ? JSON.parse(b.dataset.focus) : null; } catch { return null; } };

/* ---------------- chat page ---------------- */
let pendingPrefill = null, active = null;
function open(prefill){
  pendingPrefill = prefill ? String(prefill) : null;
  if (/^#\/ai\b/.test(location.hash) && active){ const p = pendingPrefill; pendingPrefill = null; if (p) active.send(p); return; }
  location.hash = "#/ai";
}
const CHIPS = ["My balance", "Show my open positions", "Today's PnL", "Explain funding", "Best performing asset today", "Open BTC long 10 USDT", "What is leverage?", "BTC price now", "My recent trades", "How do I withdraw?"];
const FOLLOW = ["Show my open positions", "Explain this in simple words", "What is the risk?", "My balance", "Today's PnL", "My recent trades", "Best performing asset today", "BTC price now", "Wallet history", "Explain funding", "My open orders", "Top losers today"];

function renderBody(m, mi){
  const mdr = md(m.text || ""); let h = mdr.html;
  const seen = new Set();
  const lk = [];
  mdr.links.forEach(l => { if (seen.has(l.url) || lk.length >= 3) return; seen.add(l.url); lk.push(linkCard(l.url, l.text, "")); });
  (m.cards || []).forEach(c => { if (c.type === "link"){ const k = c.route + (c.id || ""); if (seen.has(k)) return; seen.add(k); } h += cardHtml(c); });
  h += lk.join("");
  (m.acts || []).forEach((a, ai) => { h += actHtml(a, mi, ai); });
  return h;
}
const msgHtml = (m, mi) => m.r === "user"
  ? `<div class="ai-m u" data-i="${mi}"><div class="ai-col"><div class="ai-bub">${esc(m.text)}</div><div class="ai-tools"><button data-copy="${mi}" aria-label="Copy message">${ic("copy", 14)}<span>Copy</span></button></div></div></div>`
  : `<div class="ai-m a" data-i="${mi}">${AV(28)}<div class="ai-col"><div class="ai-body">${renderBody(m, mi)}</div><div class="ai-tools"><button data-copy="${mi}" aria-label="Copy response">${ic("copy", 14)}<span>Copy</span></button><button data-retry="${mi}" aria-label="Retry">${RT(14)}<span>Retry</span></button></div></div></div>`;
const typingHtml = () => `<div class="ai-m a" id="aiTy">${AV(28)}<div class="ai-col"><div class="ai-body"><div class="ai-dots"><i></i><i></i><i></i></div></div></div></div>`;
const plainOf = m => { const d = document.createElement("div"); d.innerHTML = md(m.text || "").html.replace(/<\/(p|div|li|tr|h\d)>/g, "$&\n").replace(/<\/t[dh]>/g, "$& | "); return (d.textContent || "").trim(); };

Pages.ai = Pages.assistant = () => {
  const ret = rdS(RET_KEY), back = ret && (!ret.from || ret.from === "#/ai") ? ret : null;
  if (back) wrS(RET_KEY, null);
  let chat = (back && chats.find(c => c.id === back.chat)) || (chats[0] && chats[0].msgs.length ? chats[0] : null), busy = false, gone = false, vvH = null, onVV = null;
  if (!chat) chat = mkChat();
  const html = `<div class="ai-page" id="aiP" data-nopull>
    <header class="ai-top"><button class="icon-btn" data-back aria-label="Go back">${ic("back", 22)}</button>
      <div class="ai-tt">${AV(32)}<div><h1>${esc(NAME)}</h1><small>Your trading assistant</small></div></div>
      <button class="icon-btn" id="aiHist" aria-label="Chat history">${ic("history", 21)}</button><button class="icon-btn" id="aiNew" aria-label="New chat">${ic("edit", 20)}</button></header>
    <div class="ai-scroll" id="aiS" data-nopull><div class="ai-list" id="aiL"></div></div>
    <div class="ai-comp"><div class="ai-sgs" id="aiSg" hidden></div><form class="ai-form" id="aiF"><textarea id="aiT" rows="1" maxlength="1000" placeholder="Message ${esc(NAME)}" enterkeyhint="send" aria-label="Message"></textarea><button class="ai-send" id="aiSend" type="submit" aria-label="Send" disabled>${ic("send", 18, 2)}</button></form>
      <div class="ai-fine">${esc(NAME)} can make mistakes. Check important details before you confirm.</div></div></div>`;
  return {html, title: NAME, mount(root){
    const $ = q => root.querySelector(q), L = $("#aiL"), SC = $("#aiS"), T = $("#aiT"), SB = $("#aiSend");
    document.body.classList.add("no-nav", "no-pull", "ai-on");
    active = {send: t => send(t)};
    const bottom = (smooth) => { try { SC.scrollTo({top: SC.scrollHeight, behavior: smooth ? "smooth" : "auto"}); } catch { SC.scrollTop = SC.scrollHeight; } };
    const welcome = () => `<div class="ai-wel"><span class="ai-orb">${AIC(30, 1.7)}</span><h2>How can I help?</h2><p>Ask about your balance, positions and PnL, check live prices, learn a term, or let me prepare a trade or transfer. I always ask you to confirm first.</p>
      <div class="ai-chips">${CHIPS.map(c => `<button data-chip="${esc(c)}">${esc(c)}</button>`).join("")}</div></div>`;
    const draw = () => {
      L.innerHTML = chat.msgs.length ? chat.msgs.map((m, i) => msgHtml(m, i)).join("") : welcome();
      loadSparks(L); sugs();
    };
    const sugs = () => { const g = $("#aiSg"); if (!g) return; const n = chat.msgs.length; if (!n){ g.hidden = true; g.innerHTML = ""; return; } const o = ((n >> 1) * 3 + Math.floor(Math.random() * 3)) % FOLLOW.length; g.innerHTML = [0, 1, 2, 3, 4].map(i => FOLLOW[(o + i) % FOLLOW.length]).map(c => `<button type="button" data-fsg="${esc(c)}">${esc(c)}</button>`).join(""); g.hidden = false; };
    const redrawMsg = i => { const el = L.querySelector(`.ai-m[data-i="${i}"]`); if (!el) return draw(); const d = document.createElement("div"); d.innerHTML = msgHtml(chat.msgs[i], i); el.replaceWith(d.firstElementChild); loadSparks(L); };
    const save = () => { if (!chat.msgs.length) return; if (!chats.includes(chat)) chats.unshift(chat); chat.t = Date.now(); persist(); };
    const setBusy = b => { busy = b; SB.disabled = b || !T.value.trim(); };
    const typing = on => { const o = $("#aiTy"); if (o) o.remove(); if (on){ L.insertAdjacentHTML("beforeend", typingHtml()); bottom(true); } };
    const grow = () => { T.style.height = "auto"; T.style.height = Math.min(120, T.scrollHeight) + "px"; SB.disabled = busy || !T.value.trim(); };
    async function reply(upto, at){   // generate an answer to msgs[upto] (user), put it at index `at` (replace) or append
      setBusy(true); const wasWel = !!L.querySelector(".ai-wel"); if (wasWel) draw();
      if (at != null){ const el = L.querySelector(`.ai-m[data-i="${at}"] .ai-body`); if (el) el.innerHTML = '<div class="ai-dots"><i></i><i></i><i></i></div>'; } else typing(true);
      const um = chat.msgs[upto], t0 = Date.now();
      const r = await answer(um.text, chat.msgs.slice(0, upto), "chat");
      if (gone) return;
      const wait = Math.max(0, (r.local ? 380 : 0) - (Date.now() - t0)); if (wait) await U.sleep(wait); if (gone) return;
      const nm = {r: "ai", text: r.text, cards: r.cards, acts: r.acts, t: Date.now()};
      if (at != null){ chat.msgs[at] = nm; redrawMsg(at); } else { typing(false); chat.msgs.push(nm); L.insertAdjacentHTML("beforeend", msgHtml(nm, chat.msgs.length - 1)); loadSparks(L); sugs(); }
      save(); setBusy(false); bottom(true);
    }
    function send(text){
      text = String(text || "").trim().slice(0, 1000); if (!text || busy) return;
      if (chat.msgs.length === 0) chat.title = text.length > 42 ? text.slice(0, 40) + "..." : text;
      chat.msgs.push({r: "user", text, t: Date.now()}); T.value = ""; grow();
      if (L.querySelector(".ai-wel")) draw(); else { L.insertAdjacentHTML("beforeend", msgHtml(chat.msgs[chat.msgs.length - 1], chat.msgs.length - 1)); }
      save(); bottom(true); reply(chat.msgs.length - 1, null);
    }
    async function runAct(mi, ai, kind){
      const m = chat.msgs[mi], a = m && m.acts && m.acts[ai]; if (!a || a.status !== "pending") return;
      if (kind === "cancel"){ a.status = "cancelled"; save(); redrawMsg(mi); return; }
      const d = describe(a), hard = d.warn.filter(w => !/^Very high/.test(w)); if (hard.length){ redrawMsg(mi); return toast(hard[0], "bad"); }
      a.status = "busy"; redrawMsg(mi);
      const res = await exec(a); if (gone) return;
      if (!res.ok){ a.status = "failed"; a.res = res.text; save(); redrawMsg(mi); toast(res.text, "bad"); return; }
      a.status = "done"; a.res = res.text; redrawMsg(mi);
      const nm = {r: "ai", text: res.msg, cards: res.cards || [], t: Date.now()}; chat.msgs.push(nm); L.insertAdjacentHTML("beforeend", msgHtml(nm, chat.msgs.length - 1)); loadSparks(L); save(); bottom(true);
    }
    $("#aiSg").addEventListener("click", e => { const b = e.target.closest("[data-fsg]"); if (b && !busy) send(b.dataset.fsg); });
    L.addEventListener("click", e => {
      const b = e.target.closest("button,a"); if (!b || !L.contains(b)) return;
      if (b.dataset.chip){ return send(b.dataset.chip); }
      if (b.dataset.suggest){ return send(b.dataset.suggest); }
      if (b.dataset.go){ save(); navFrom({chat: chat.id, top: SC.scrollTop, from: "#/ai"}, b.dataset.go, focusOf(b)); return; }
      if (b.dataset.copy != null){ const m = chat.msgs[+b.dataset.copy]; if (m) U.copyText(m.r === "user" ? m.text : plainOf(m), "Copied"); return; }
      if (b.dataset.retry != null){ if (busy) return; const i = +b.dataset.retry; let u = i - 1; while (u >= 0 && chat.msgs[u].r !== "user") u--; if (u >= 0) reply(u, i); return; }
      if (b.dataset.act){ const c = b.closest(".ai-act"); if (c) runAct(+c.dataset.m, +c.dataset.a, b.dataset.act); }
    });
    $("#aiF").onsubmit = e => { e.preventDefault(); send(T.value); };
    T.addEventListener("input", grow);
    T.addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing && matchMedia("(hover:hover)").matches){ e.preventDefault(); send(T.value); } });
    $("#aiNew").onclick = () => { if (busy) return; if (chat.msgs.length){ chat = mkChat(); draw(); } T.focus(); };
    $("#aiHist").onclick = () => histSheet();
    function histSheet(){
      const list = () => chats.length ? chats.slice().sort((a, b) => b.t - a.t).map(c => `<div class="ai-hr ${c === chat ? "on" : ""}"><button class="ai-ho" data-open="${c.id}"><span class="ai-hi">${ic("chat", 18, 1.7)}</span><span class="ai-ht"><b>${esc(c.title)}</b><small>${esc(relT(c.t))} · ${c.msgs.length} message${c.msgs.length === 1 ? "" : "s"}</small></span></button><button class="ai-hd" data-del="${c.id}" aria-label="Delete chat">${ic("trash", 17, 1.8)}</button></div>`).join("") : `<div class="ai-hempty">${ic("history", 30, 1.5)}<p>No chats yet</p></div>`;
      U.sheet("Chat history", `<div class="ai-hl" id="aiHl">${list()}</div>${chats.length ? `<button class="ai-delall" id="aiDa">${ic("trash", 16, 1.8)} Delete all history</button>` : ""}`, el => {
        const refresh = () => { el.querySelector("#aiHl").innerHTML = list(); const da = el.querySelector("#aiDa"); if (!chats.length && da) da.remove(); };
        el.addEventListener("click", async e => {
          const o = e.target.closest("[data-open]"), d = e.target.closest("[data-del]"), da = e.target.closest("#aiDa");
          if (o){ const c = chats.find(x => x.id === o.dataset.open); if (c && !busy){ chat = c; U.closeLayer(); draw(); bottom(); } }
          else if (d){ const i = chats.findIndex(x => x.id === d.dataset.del); if (i < 0) return; const was = chats[i] === chat; chats.splice(i, 1); persist(); if (was){ chat = mkChat(); draw(); } refresh(); }
          else if (da){ if (await U.confirmBox("Delete all history?", "All your AI chats on this device will be removed.", "Delete all", true)){ chats = []; persist(); chat = mkChat(); draw(); refresh(); } }
        });
      });
    }
    const t0m = Date.now();
    if (window.visualViewport){ vvH = window.visualViewport; onVV = () => { const el = $("#aiP"); if (el) el.style.setProperty("--aivh", vvH.height + "px"); if (!back || Date.now() - t0m > 1500) setTimeout(() => bottom(), 30); }; vvH.addEventListener("resize", onVV); }
    draw();
    if (back && back.chat === chat.id && back.top != null){ const top = back.top; SC.scrollTop = top; requestAnimationFrame(() => { SC.scrollTop = top; }); setTimeout(() => { SC.scrollTop = top; }, 120); }
    else bottom();
    if (onVV){ const el = $("#aiP"); if (el) el.style.setProperty("--aivh", vvH.height + "px"); }
    const pf = pendingPrefill; pendingPrefill = null; if (pf) setTimeout(() => send(pf), 250);
  }, unmount(){ gone = true; active = null; document.body.classList.remove("no-nav", "no-pull", "ai-on"); if (onVV && vvH) vvH.removeEventListener("resize", onVV); }};
};

/* ---------------- Support page block ---------------- */
const SUP_CHIPS = ["Deposit not showing", "Withdrawal pending", "Can't place a trade", "Market closed", "Reset password"];
function supportHtml(){
  return `<section class="pm-sec ai-sup" id="aiSup"><h3 class="pm-st">${esc(C.APP_NAME || "NovaTrade")} assistant</h3>
    <button class="pm-row tap ai-sup-open" data-ai-open type="button"><span class="pm-ico ai-supi">${AIC(18, 1.9)}</span><span class="pm-main"><span class="pm-t">Ask AI assistant</span><span class="pm-s" style="display:block">Instant answers about your account and trades</span></span><span class="chev">${ic("chev", 16)}</span></button>
    <div class="ai-sol"><div class="ai-solh">${AV(24)}<b>Suggested solutions</b></div>
      <form class="ai-solf" id="aiSolF"><input id="aiSolQ" class="pm-in" maxlength="200" placeholder="Describe your problem" aria-label="Describe your problem" enterkeyhint="send"><button class="ai-send" type="submit" aria-label="Get help">${ic("send", 17, 2)}</button></form>
      <div class="ai-chips sm">${SUP_CHIPS.map(c => `<button type="button" data-sq="${esc(c)}">${esc(c)}</button>`).join("")}</div>
      <div id="aiSolA" aria-live="polite"></div></div></section>`;
}
function supportMount(r){
  const A = r.querySelector("#aiSolA"), Q = r.querySelector("#aiSolQ"), F = r.querySelector("#aiSolF"); if (!A || !Q) return;
  r.querySelector("[data-ai-open]").onclick = () => open();
  let seq = 0;
  const ask = async q => {
    q = String(q || "").trim(); if (!q) return; Q.value = q; const my = ++seq;
    A.innerHTML = `<div class="ai-solc"><div class="ai-dots"><i></i><i></i><i></i></div></div>`;
    const res = await answer(q, [], "support"); if (my !== seq || !A.isConnected) return;
    const m = {text: res.text, cards: res.cards};
    A.innerHTML = `<div class="ai-solc"><div class="ai-solt">${AV(22)}<span>${esc(C.APP_NAME || "NovaTrade")} assistant</span></div><div class="ai-body">${renderBody(m, 0)}</div>
      <div class="ai-solf2"><span>Not solved?</span><button type="button" data-more>Continue in chat</button></div></div>`;
    loadSparks(A);
    A.querySelector("[data-more]").onclick = () => open(q);
  };
  F.onsubmit = e => { e.preventDefault(); ask(Q.value); };
  r.querySelectorAll("[data-sq]").forEach(b => b.onclick = () => ask(b.dataset.sq));
  A.addEventListener("click", e => { const mb = e.target.closest("[data-aimode]"); if (mb && window.ACCT){ ACCT.setMode(mb.dataset.aimode); return; } const b = e.target.closest("[data-go]"); if (b) navFrom({from: location.hash || "#/support", top: window.scrollY}, b.dataset.go, focusOf(b)); });
}

window.AICHAT = {open, ic: AIC, avatar: AV, supportHtml, supportMount, ask: (q, kind) => answer(q, [], kind || "chat"), _md: md, _ctx: ctx, _local: local, _parse: parseAI, _system: systemPrompt, _lang: langOf, _norm: normAction, _exec: exec, _rows: rowsAll, _memory: memory};
})();
