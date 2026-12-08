/* ===== Home + Markets (BingX style) ===== */
(function(){
const C = window.CONFIG, {esc, ic, t, store, bus, money, signed, pct} = U;
window.Pages = window.Pages || {};
const S = () => store.s;
/* make sure the stylesheet is present even if index.html was not updated */
if (!document.querySelector('link[href*="css/home.css"]')){ const l = document.createElement("link"); l.rel = "stylesheet"; l.href = "css/home.css?v=5.3"; document.head.appendChild(l); }

/* v6.9 shared icon gradient (CSS: stroke:url(#ntIg)); userSpaceOnUse so straight lines keep their stroke */
if (!document.getElementById("ntIgDefs") && document.body) document.body.insertAdjacentHTML("afterbegin", '<svg id="ntIgDefs" width="0" height="0" aria-hidden="true" focusable="false" style="position:absolute;width:0;height:0;overflow:hidden;pointer-events:none"><defs><linearGradient id="ntIg" gradientUnits="userSpaceOnUse" x1="3" y1="2" x2="21" y2="22"><stop offset="0" class="ig-a"/><stop offset=".58" class="ig-a"/><stop offset="1" class="ig-b"/></linearGradient></defs></svg>');

/* ---------- Inline art (prefix-local, no dependencies) ---------- */
let gid = 0;
function hash(s){ let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; }
function avatar(name, size = 34){
  const h = hash(name), hue = h % 360, hue2 = (hue + 40 + (h >> 8) % 60) % 360, id = "hav" + (++gid), kind = (h >> 4) % 3;
  const hair = kind === 0 ? `<path d="M30 40c0-12 8-18 20-18s20 6 20 18c-6-6-12-8-20-8s-14 2-20 8z" fill="hsl(${hue2} 30% 22%)"/>` : kind === 1 ? `<circle cx="50" cy="26" r="9" fill="hsl(${hue2} 30% 22%)"/>` : `<path d="M30 44c0-14 8-22 20-22 14 0 20 8 20 22-4-8-8-12-20-12s-16 4-20 12z" fill="hsl(${hue2} 30% 22%)"/>`;
  return `<svg viewBox="0 0 100 100" width="${size}" height="${size}" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue} 70% 62%)"/><stop offset="1" stop-color="hsl(${hue2} 70% 48%)"/></linearGradient></defs><rect width="100" height="100" fill="url(#${id})"/><path d="M14 100c2-22 16-30 36-30s34 8 36 30z" fill="rgba(255,255,255,.88)"/><circle cx="50" cy="46" r="17" fill="#FBD9B8"/>${hair}</svg>`;
}
function art(kind, size = 104){
  const i = ++gid, g = n => `${n}${i}`;
  const defs = {
    gold:`<linearGradient id="${g("a")}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FFE08A"/><stop offset="1" stop-color="#E49B13"/></linearGradient>`,
    blue:`<linearGradient id="${g("b")}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7FA8FF"/><stop offset="1" stop-color="#2E55D8"/></linearGradient>`,
    silver:`<linearGradient id="${g("s")}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#F4F6FA"/><stop offset="1" stop-color="#A9B3C6"/></linearGradient>`
  };
  const A = `url(#${g("a")})`, B = `url(#${g("b")})`, Sv = `url(#${g("s")})`;
  const body = {
    trophy:`<ellipse cx="60" cy="108" rx="30" ry="6" fill="rgba(0,0,0,.12)"/><rect x="40" y="92" width="40" height="12" rx="3" fill="${B}"/><rect x="54" y="74" width="12" height="20" fill="${A}"/><path d="M34 22h52v26c0 16-12 28-26 28S34 64 34 48z" fill="${A}"/><path d="M34 30H20c0 14 6 22 18 24M86 30h14c0 14-6 22-18 24" fill="none" stroke="#E49B13" stroke-width="5" stroke-linecap="round"/><path d="M46 28v22c0 8 4 14 10 18" stroke="rgba(255,255,255,.55)" stroke-width="5" fill="none" stroke-linecap="round"/><path d="M60 34l4 8 9 1-6.500 6 2 9-8.500-4.500L51.500 58l2-9-6.500-6 9-1z" fill="#fff" opacity=".85"/>`,
    coins:`<ellipse cx="60" cy="108" rx="40" ry="6" fill="rgba(0,0,0,.12)"/><rect x="22" y="70" width="76" height="30" rx="8" fill="${B}"/><rect x="22" y="70" width="76" height="8" rx="4" fill="rgba(255,255,255,.3)"/><circle cx="60" cy="42" r="26" fill="${A}"/><circle cx="60" cy="42" r="19" fill="none" stroke="rgba(255,255,255,.6)" stroke-width="3"/><text x="60" y="51" text-anchor="middle" font-size="26" font-weight="800" fill="#fff" font-family="Manrope,sans-serif">$</text><circle cx="94" cy="28" r="9" fill="${Sv}"/><circle cx="26" cy="36" r="7" fill="${Sv}"/><rect x="34" y="84" width="52" height="6" rx="3" fill="rgba(255,255,255,.35)"/>`,
    shield:`<ellipse cx="60" cy="110" rx="28" ry="5" fill="rgba(0,0,0,.12)"/><path d="M60 8l38 14v32c0 26-16 44-38 54C38 98 22 80 22 54V22z" fill="${B}"/><path d="M60 8l38 14v32c0 26-16 44-38 54z" fill="rgba(255,255,255,.14)"/><path d="M42 58l13 13 24-26" fill="none" stroke="#fff" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>`,
    rocket:`<ellipse cx="60" cy="110" rx="26" ry="5" fill="rgba(0,0,0,.1)"/><path d="M60 8c16 10 24 30 22 54H38C36 38 44 18 60 8z" fill="${Sv}"/><path d="M60 8c16 10 24 30 22 54H60z" fill="rgba(0,0,0,.08)"/><circle cx="60" cy="40" r="9" fill="${B}"/><path d="M38 52L22 72l18-4zM82 52l16 20-18-4z" fill="${B}"/><path d="M48 66h24l-6 24h-12z" fill="${A}"/><path d="M54 70h12l-3 30h-6z" fill="#FFD36B"/>`,
    gift:`<ellipse cx="60" cy="108" rx="34" ry="6" fill="rgba(0,0,0,.12)"/><rect x="24" y="52" width="72" height="52" rx="6" fill="${B}"/><rect x="18" y="36" width="84" height="20" rx="6" fill="${B}"/><rect x="18" y="36" width="84" height="8" rx="4" fill="rgba(255,255,255,.25)"/><rect x="53" y="36" width="14" height="68" fill="${A}"/><path d="M60 36c-8-18-26-18-26-8s16 8 26 8c10 0 26 2 26-8s-18-10-26 8z" fill="none" stroke="#E49B13" stroke-width="5" stroke-linejoin="round"/>`,
    podium:`<ellipse cx="60" cy="108" rx="44" ry="6" fill="rgba(0,0,0,.12)"/><rect x="12" y="70" width="32" height="34" rx="4" fill="${Sv}"/><rect x="44" y="52" width="32" height="52" rx="4" fill="${A}"/><rect x="76" y="80" width="32" height="24" rx="4" fill="${B}"/><g font-family="Manrope,sans-serif" font-weight="800" font-size="18" fill="#fff" text-anchor="middle"><text x="28" y="94">2</text><text x="60" y="84">1</text><text x="92" y="98">3</text></g><path d="M60 14l5 11 12 1.500-9 8 2.500 12L60 40l-10.500 6.500L52 34.500l-9-8 12-1.500z" fill="${A}"/>`
  }[kind];
  const used = kind === "trophy" || kind === "podium" || kind === "coins" || kind === "rocket" || kind === "gift" ? defs.gold + defs.blue + defs.silver : defs.blue + defs.gold + defs.silver;
  return `<svg class="art" viewBox="0 0 120 120" aria-hidden="true"><defs>${used}</defs>${body}</svg>`;
}
window.HM = {avatar, art, hash, search: () => openGlobalSearch()};

/* ---------- Reusable live market list ---------- */
const CHIPS = [["all","All"],["fav","Favorites"],["hot","Hot"],["gainers","Gainers"],["losers","Losers"],["new","New"],["stocks","Stocks"],["indices","Indices"],["forex","Forex"],["metals","Metals"],["commod","Commodities"]];
function marketList(box, o = {}){
  let chip = o.tab || sessionStorage.getItem("mktChip") || "hot", sub = sessionStorage.getItem("mktSub") || "perp", q = "", limit = o.limit || 0;
  const rows = new Map(), dirty = new Set(), offs = [];
  let sort = (() => { try { const [k,d] = (sessionStorage.getItem("mktSort") || "").split(":"); return k && d ? {k, d} : null; } catch(e){ return null; } })();
  const sortFn = {
    name: (a,b) => String(a.type === "crypto" ? a.base : a.sym).localeCompare(String(b.type === "crypto" ? b.base : b.sym)),
    vol: (a,b) => (b.qv||0) - (a.qv||0), px: (a,b) => (b.price||0) - (a.price||0), chg: (a,b) => (b.chg ?? -1e9) - (a.chg ?? -1e9)
  };
  function applySort(l){
    if (!sort) return l;
    const f = sortFn[sort.k], m = sort.d === "desc" ? 1 : -1;
    if (sort.k === "name") return [...l].sort((a,b) => -m * f(a,b));
    if (sort.k === "vol"){ const has = l.filter(p => p.qv), no = l.filter(p => !p.qv); return [...has.sort((a,b) => m * f(a,b)), ...no]; }
    return [...l].sort((a,b) => m * f(a,b));
  }
  function cycle(k){
    sort = !sort || sort.k !== k ? {k, d:"desc"} : sort.d === "desc" ? {k, d:"asc"} : null;
    try { sort ? sessionStorage.setItem("mktSort", sort.k + ":" + sort.d) : sessionStorage.removeItem("mktSort"); } catch(e){}
    render();
  }
  const hb = (k, n) => `<button type="button" data-sort="${k}" class="${sort?.k === k ? "on" : ""}" aria-label="Sort by ${n}">${n}<i>${sort?.k === k ? (sort.d === "desc" ? "▼" : "▲") : "⇅"}</i></button>`;
  const crypto = () => M.cryptoOrder.map(s => M.get(s)).filter(Boolean);
  const TORD = {crypto:0, stock:1, index:2, forex:3, metal:4, commodity:5};
  const list = (c0, s0) => listBy(c0 || chip, s0 || sub, c0 ? "" : q.trim().toUpperCase().replace("/",""));
  function listBy(chip, sub, qq){
    const all = [...M.pairs.values()];
    const moving = () => [...crypto(), ...all.filter(p => p.type !== "crypto" && !p.closed)];
    if (qq) return all.filter(p => p.sym.includes(qq) || p.name.toUpperCase().includes(qq) || M.label(p).replace("/","").includes(qq)).sort((a,b) => (b.tradable - a.tradable) || ((a.rank||999) - (b.rank||999)));
    let l;
    if (chip === "fav") l = S().favs.map(s => M.get(s)).filter(Boolean);
    else if (chip === "all") l = [...crypto(), ...all.filter(p => p.type !== "crypto").sort((a,b) => (TORD[a.type] - TORD[b.type]) || ((b.qv||0) - (a.qv||0)) || String(a.sym).localeCompare(b.sym))];
    else if (chip === "gainers") l = moving().filter(p => p.chg > 0).sort((a,b) => b.chg - a.chg);
    else if (chip === "losers") l = moving().filter(p => p.chg < 0).sort((a,b) => a.chg - b.chg);
    else if (chip === "new") l = all.filter(p => p.listed).sort((a,b) => b.listed - a.listed || (a.rank||999) - (b.rank||999)).slice(0, 40);
    else if (chip === "forex") l = all.filter(p => p.type === "forex");
    else if (chip === "metals") l = all.filter(p => p.type === "metal");
    else if (chip === "stocks") l = all.filter(p => p.type === "stock").sort((a,b) => (a.closed - b.closed) || ((b.qv||0) - (a.qv||0)) || Math.abs(b.chg||0) - Math.abs(a.chg||0));
    else if (chip === "indices") l = all.filter(p => p.type === "index");
    else if (chip === "commod") l = all.filter(p => p.type === "commodity");
    else { const top = crypto(); l = [...top.slice(0,5), M.get("XAUUSD"), M.get("EURUSD"), ...top.slice(5), M.get("GBPUSD"), M.get("XAGUSD")].filter(Boolean); }
    /* v6.9: one entry per instrument - perp tab prefers the Binance 24/7 contract, spot tab hides perp-only twins */
    return chip === "fav" ? l : l.filter(p => sub === "perp" ? !p.fdup : !p.perpOnly);
  }
  /* v7.4: how many pairs each category has for this tab (empty categories are hidden by bindChips) */
  const counts = () => { const o = {}; CHIPS.forEach(([k]) => { try { o[k] = k === "fav" ? 1 : listBy(k, sub, "").length; } catch(e){ o[k] = 1; } }); return o; };
  const vol = p => p.qv ? CH.fmtVol(p.qv) : ({forex:"Forex", metal:"Spot metal", stock:"Stock", index:"Index", commodity:"Commodity"})[p.type] || "";
  const tag = p => UI.mktTag(p, sub);
  const chgHtml = p => p.closed ? `<span class="hm-chg cl">Closed</span>` : p.chg == null ? `<span class="hm-chg cl">--</span>` : `<span class="hm-chg ${p.chg < 0 ? "neg" : ""}">${p.chg >= 0 ? "+" : ""}${p.chg.toFixed(2)}%</span>`;
  const usd = p => "$" + M.fmtPx(p, p.quote === "JPY" ? p.price / (M.get("USDJPY")?.price || 1) : p.quote === "USDT" ? p.price * M.usdtUsd() : p.price);
  let lazyIO = null;
  let api;
  function render(){
    if (lazyIO){ lazyIO.disconnect(); lazyIO = null; }
    try { api && api.onRender && api.onRender(); } catch(e){}
    let l = applySort(list()); rows.clear();
    const more = limit && l.length > limit; if (limit) l = l.slice(0, limit);
    if (!M.cryptoOrder.length && !q && !["forex","metals","fav","stocks","indices","commod"].includes(chip)){ box.innerHTML = U.skel ? U.skel(6) : Array(6).fill('<div class="skel"></div>').join(""); return; }
    if (!l.length){ box.innerHTML = UI.emptyState(chip === "fav" ? "star" : "search", q ? `No results for “${q}”` : chip === "fav" ? "No favorites yet. Tap the star on a trading screen to add one." : "No markets here right now."); return; }
    const rowHtml = p => `<div class="hm-row" data-sym="${p.sym}" role="button" tabindex="0" aria-label="Open ${esc(M.label(p))}">
      <div class="hm-nm">${UI.pairIcon(p, 32)}<div class="hm-tx"><div class="hm-sym"><span class="hm-sy">${esc(p.type === "crypto" ? p.base + "USDT" : p.sym)}</span>${tag(p)}</div><div class="hm-s2"><span class="hm-fn">${esc(UI.fullName(p))}</span><span class="hm-vl">${vol(p)}</span></div></div></div>
      <div class="hm-px"><b class="num" data-px>${M.fmtPx(p)}</b><span class="num" data-usd>${usd(p)}</span></div><div data-chg>${chgHtml(p)}</div></div>`;
    const reg = from => box.querySelectorAll(".hm-row").forEach((r, i) => { if (i >= from) rows.set(r.dataset.sym, {px:r.querySelector("[data-px]"), usd:r.querySelector("[data-usd]"), chg:r.querySelector("[data-chg]")}); });
    /* lazy rendering: first PAGE rows now, the rest as the user scrolls (keeps long lists fast) */
    const PAGE = 40; let shown = Math.min(l.length, PAGE);
    box.innerHTML = `<div class="hm-hd"><span class="hm-hn">${hb("name","Name")}<u>/</u>${hb("vol","Vol")}</span><span>${hb("px","Last Price")}</span><span>${hb("chg","24h Chg%")}</span></div><div class="hm-rows">${l.slice(0, shown).map(rowHtml).join("")}</div>`
      + (shown < l.length ? '<div class="hm-sentinel" aria-hidden="true"></div>' : "")
      + (more ? `<a class="hm-more" href="#/markets">See all</a>` : "");
    reg(0);
    const sen = box.querySelector(".hm-sentinel");
    if (sen && window.IntersectionObserver){
      const rb = box.querySelector(".hm-rows");
      lazyIO = new IntersectionObserver(es => { if (!es.some(x => x.isIntersecting)) return;
        const from = shown; shown = Math.min(l.length, shown + PAGE);
        rb.insertAdjacentHTML("beforeend", l.slice(from, shown).map(rowHtml).join("")); reg(from);
        if (shown >= l.length){ lazyIO.disconnect(); lazyIO = null; sen.remove(); } }, {rootMargin:"600px 0px"});
      lazyIO.observe(sen);
    }
  }
  function flush(){
    dirty.forEach(sym => { const r = rows.get(sym), p = M.get(sym); if (!r || !p) return;
      const txt = M.fmtPx(p);
      if (r.px.textContent !== txt){ r.px.textContent = txt; r.usd.textContent = usd(p); r.px.classList.remove("fu","fd"); void r.px.offsetWidth; r.px.classList.add(p.dir >= 0 ? "fu" : "fd"); setTimeout(() => r.px.classList.remove("fu","fd"), 300); }
      r.chg.innerHTML = chgHtml(p); });
    dirty.clear();
  }
  box.addEventListener("click", e => { const sb = e.target.closest("[data-sort]"); if (sb){ cycle(sb.dataset.sort); return; } const r = e.target.closest(".hm-row"); if (!r) return;
    location.hash = (sub === "spot" ? "#/spot/" : "#/futures/") + r.dataset.sym; });
  box.addEventListener("keydown", e => { const r = e.target.closest(".hm-row"); if (r && e.key === "Enter") r.click(); });
  offs.push(bus.on("tick", s => dirty.add(s)), bus.on("meta", s => dirty.add(s)), bus.on("list", render));
  const iv = setInterval(flush, 500);
  render();
  return api = {render, counts, setTab(k, quiet){ chip = k; sessionStorage.setItem("mktChip", k); if (!quiet) render(); }, setSub(k){ sub = k; sessionStorage.setItem("mktSub", k); render(); }, setQ(v){ q = v; render(); }, get tab(){ return chip; }, get sub(){ return sub; }, destroy(){ offs.forEach(f => f()); clearInterval(iv); lazyIO?.disconnect(); }};
}
window.UI.marketList = marketList;
const curChip = () => sessionStorage.getItem("mktChip") || "hot", curSub = () => sessionStorage.getItem("mktSub") || "perp";
const chipsHtml = () => `<div class="hm-chips" role="tablist">${CHIPS.map(([k,n]) => `<button data-chip="${k}" role="tab" class="${curChip()===k?"on":""}">${esc(n)}</button>`).join("")}</div>
  <div class="hm-sub"><button data-sub="perp" class="${curSub()==="perp"?"on":""}">Perp Futures</button><button data-sub="spot" class="${curSub()==="spot"?"on":""}">Spot</button></div>`;
function bindChips(root, ml){
  /* v7.4: hide categories that have no pairs for the selected tab; fall back to "All" if the open one disappears */
  const sync = () => {
    const n = ml.counts(); let cur = ml.tab;
    root.querySelectorAll("[data-chip]").forEach(b => { const k = b.dataset.chip; b.hidden = !(k === "fav" || n[k] > 0 || n[k] == null); });
    const bt = root.querySelector(`[data-chip="${cur}"]`);
    if (bt && bt.hidden && ml.tab !== "all"){ cur = "all"; root.querySelectorAll("[data-chip]").forEach(x => x.classList.toggle("on", x.dataset.chip === "all")); ml.setTab("all", true); }
  };
  ml.onRender = sync; sync();
  root.querySelectorAll("[data-chip]").forEach(b => b.onclick = () => { root.querySelectorAll("[data-chip]").forEach(x => x.classList.toggle("on", x === b)); ml.setTab(b.dataset.chip); });
  root.querySelectorAll("[data-sub]").forEach(b => b.onclick = () => { root.querySelectorAll("[data-sub]").forEach(x => x.classList.toggle("on", x === b)); ml.setSub(b.dataset.sub); });
}

/* ---------- Home ---------- */
const VTICK = '<svg class="hm-vt" viewBox="0 0 24 24" width="12" height="12" aria-label="Verified"><path fill="#2F8BFF" d="M12 1.8l2.4 1.8 3-.2.9 2.9 2.5 1.7-.9 2.9.9 2.9-2.5 1.7-.9 2.9-3-.2L12 20.2l-2.4-1.8-3 .2-.9-2.9-2.5-1.7.9-2.9-.9-2.9 2.5-1.7.9-2.9 3 .2z"/><path d="M8 12.2l2.7 2.6L16.2 9" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const SHORT = [
  ["AI Copy Trading","users","#/copy"],["Rewards Hub","gift","#/rewards"],["Futures","layers","#/futures"],["Tutorial","book","#/academy"],["Options","target","#/options"],
  ["VIP Plans","earn","#/earn"],["Money Game","car","#/racer"],["Prediction","predict","#/predict"],["Up / Down","clock","#/trade"]
];
/* "More" sheet: every shortcut, grouped (Binance style) */
const ALLSC = [
  ["Trade", [["Markets","chart","#/markets"],["Futures","layers","#/futures"],["Spot","swap","#/spot"],["Up / Down","clock","#/trade"],["Prediction","predict","#/predict"],["Money Game","car","#/racer"],["Options","target","#/options"],["AI Copy Trading","users","#/copy"]]],
  ["Funds", [["Assets","wallet","#/assets"],["Deposit","down","#/deposit"],["Withdraw","up","#/withdraw"],["VIP Plans","earn","#/earn"],["PnL Analysis","pie","#/pnl"],["Trade History","history","#/history"]]],
  ["Rewards & Tools", [["Rewards Hub","trophy","#/rewards"],["Referral","share","#/referral"],["Price Alerts","ring","#/alerts"],["Tutorial","book","#/academy"],["Daily Rewards","gift","#/rewards"]]],
  ["Account", [["Profile","users","#/profile"],["Security","shield","#/security"],["Settings","gear","#/settings"],["Support","headset","#/support"],["Community","chat","#/community"],["About","info","#/about"]]]
];
function moreSheet(){
  const ico = (n, i, h) => `<a class="hm-mi${/racer|predict/.test(h) ? " hm-hot" : ""}" href="${h}" data-x><span>${ic(i,22,1.7)}</span><b>${esc(n)}</b></a>`;
  U.sheet("All shortcuts", ALLSC.map(([g, l]) => `<h4 class="hm-mh">${g}</h4><div class="hm-mg">${l.map(x => ico(...x)).join("")}</div>`).join(""), el => {
    el.querySelectorAll("[data-x]").forEach(a => a.addEventListener("click", () => U.closeLayer()));
  });
}
const SLIDES = [
  ["Join the Rewards Hub and claim up to 500 USDT","Daily check-in, tasks and badges","#/rewards","trophy"],
  ["VIP Investment Plans","Earn daily profit on your USDT","#/earn","coins"],
  ["Futures Trading Competition: share 100,000 USDT","Trade perpetuals and climb the board","#/futures","podium"],
  ["Copy top traders with a single tap","Follow verified strategies","#/copy","rocket"],
  ["Options are live: calls and puts on BTC, ETH and more","Max loss is limited to the premium","#/options","shield"],
  ["Invite friends and earn up to 40% commission","Both of you receive a bonus","#/referral","gift"]
];
const DEF_FAVS = ["BTCUSDT","ETHUSDT","SOLUSDT","BNBUSDT","XRPUSDT","DOGEUSDT","XAUUSD","XAGUSD","NVDAUSDT","AAPLUSDT","TSLAUSDT","US30"];
function seedFavs(){
  const s = S(); if (s.favSeeded || !M.cryptoOrder.length) return;
  s.favs = s.favs || [];
  if (s.favs.length < 10){ DEF_FAVS.forEach(x => { if (!s.favs.includes(x) && M.get(x)) s.favs.push(x); }); }
  if (s.favs.length >= 10){ s.favSeeded = true; }
  store.save();
}
function areaSpark(vals, w = 120, h = 40){
  const mn = Math.min(...vals), mx = Math.max(...vals), rg = (mx - mn) || 1, id = "hs" + (++gid);
  const pts = vals.map((v, i) => [i / (vals.length - 1) * w, 3 + (1 - (v - mn) / rg) * (h - 8)]);
  const line = pts.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join("");
  return `<svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--up)" stop-opacity=".28"/><stop offset="1" stop-color="var(--up)" stop-opacity="0"/></linearGradient></defs><path d="${line}L${w} ${h}L0 ${h}Z" fill="url(#${id})"/><path d="${line}" fill="none" stroke="var(--up)" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg>`;
}
const cmp = v => { const a = Math.abs(v); return "$" + (a >= 1e6 ? (v/1e6).toFixed(2) + "M" : a >= 1e3 ? (v/1e3).toFixed(1) + "K" : v.toFixed(0)); };
/* risk badge from max drawdown / leverage of the leader (Low / Medium / High) */
function riskTag(id){
  const l = (window.SIMLEADS || []).find(x => x.id === id); if (!l) return "";
  /* v7.5: same labels as Copy Trading (Conservative / Balanced / Aggressive) */
  const RK = {conservative:["lo", "Conservative"], balanced:["md", "Balanced"], aggressive:["hi", "Aggressive"]};
  let r = l.risk; if (!RK[r]){ const id0 = String(id).toLowerCase(); r = /claude/.test(id0) ? "conservative" : /grok|deepseek/.test(id0) ? "aggressive" : /gpt|gemini/.test(id0) ? "balanced" : ""; }
  if (!RK[r]){ const mdd = +l.mdd || 0, lev = Math.max(...(l.levs || [1])); r = mdd >= 20 || lev >= 20 ? "aggressive" : mdd < 10 && lev <= 5 ? "conservative" : "balanced"; }
  const k = RK[r];
  return `<em class="hm-rk ${k[0]}">${k[1]}</em>`;
}
function drawCopy(root){
  const box = root.querySelector("#cpsec"); if (!box) return;
  const L = (window.COPY_LEADERS || []).slice().sort((a,b) => b.roi - a.roi).slice(0, 8);
  if (!L.length){ box.hidden = true; return; }
  if (window.SIM && SIM.whenReady && !SIM.ready && !drawCopy._w){ drawCopy._w = 1; SIM.whenReady(() => { if (box.isConnected) drawCopy(root); }, 6000); }   /* redraw with the live simulation numbers (same as the Copy Trading page) */
  if (window.AISO && !AISO.ready && !drawCopy._a){ drawCopy._a = 1; AISO.when(() => { if (box.isConnected) drawCopy(root); }); }   /* redraw once the admin-set trader stats arrive */
  const sgU = v => (v >= 0 ? "+$" : "-$") + (Math.abs(v) >= 1e6 ? (Math.abs(v) / 1e6).toFixed(2) + "M" : Math.abs(v) >= 1e3 ? (Math.abs(v) / 1e3).toFixed(1) + "K" : Math.abs(v).toFixed(0));
  const sgP = v => (v >= 0 ? "+" : "-") + Math.abs(v).toFixed(2) + "%";
  const live = !!(window.SIM && SIM.ready), st = new Map(L.map(l => { const x = l.stats ? l.stats(1) : null; if (x && !live) x.pnl = 100 * x.roi; return [l.id, x]; }));
  if (live) L.sort((a, b) => ((st.get(b.id) || {}).roi || 0) - ((st.get(a.id) || {}).roi || 0));
  box.innerHTML = `<a class="hm-sh" href="#/copy"><h2>AI Copy Trading${VTICK.replace('width="12" height="12"','width="15" height="15"')}</h2>${ic("chev",16,2)}</a><div class="hm-cps">${L.map(l => { const s = st.get(l.id) || {roi: l.roi, pnl: 0, mdd: 0, cpnl: 0, aum: l.aum}, ch = window.AIM && AIM.ageOf ? AIM.ageOf(l.id) : window.AIM && AIM.joinAge ? AIM.joinAge() : "";
    return `<div class="hm-cp" data-ld="${l.id}" role="button" tabindex="0">
    <div class="hd">${window.ART && ART.avatar ? ART.avatar(l.id, 40) : avatar(l.name, 40)}<div class="nm"><b class="ellipsis">${esc(l.name)}</b><span>${esc(l.tag)} <i></i> <button type="button" class="hm-chip" data-jn="${l.id}">${ic("users",11,1.7)}<span class="num">${Number(l.f || 0).toLocaleString("en-US")}</span></button><button type="button" class="hm-chip" data-jn="${l.id}">${ic("clock",11,1.7)}<span class="num">${ch}</span></button></span></div></div>
    <div class="lb">30D ROI${riskTag(l.id)}</div><div class="rw"><span class="roi num ${s.roi < 0 ? "dn" : ""}">${sgP(s.roi)}</span><span class="rp num ${s.pnl < 0 ? "dn" : ""}">${sgU(s.pnl)}</span></div><div class="mdd">30D MDD <b class="num">${(+s.mdd || 0).toFixed(1)}%</b></div><div class="sp" data-sp="${l.id}"></div>
    <div class="ft2"><span>AUM <b class="num">${cmp(s.aum != null ? s.aum : l.aum)}</b></span><span class="cpn">Copiers PnL <b class="num ${s.cpnl < 0 ? "dn" : "upc"}">${sgU(s.cpnl)}</b></span></div>
    <div class="ft"><button type="button" class="mk" data-mk="${l.id}">Mock</button><button type="button" class="cp" data-cpg="${l.id}">Copy</button></div></div>`; }).join("")}</div>`;
  box.querySelectorAll("[data-sp]").forEach(el => { const l = L.find(x => x.id === el.dataset.sp); if (!l) return;
    if (window.SPARK && l.getPts){ const pts = l.getPts(40, 1), up = (pts[pts.length - 1].roi || 0) >= 0; SPARK.attach(el, pts, {h: 40, color: up ? "var(--up)" : "var(--down)", static: true}); } else el.innerHTML = areaSpark(l.getSpark(28)); });
  box.onclick = e => { if (e.target.closest(".sp")) return; const j = e.target.closest("[data-jn]"); if (j){ e.stopPropagation(); if (window.AIM && AIM.joinPopup) AIM.joinPopup(j.dataset.jn); return; }
    const m = e.target.closest("[data-mk]"); if (m){ e.stopPropagation(); if (window.AIM && AIM.mockGo) AIM.mockGo(m.dataset.mk); else location.hash = "#/copy/" + m.dataset.mk; return; }
    const g = e.target.closest("[data-cpg]"); if (g){ e.stopPropagation(); if (window.AIM && AIM.copyGo) AIM.copyGo(g.dataset.cpg); else location.hash = "#/copy/" + g.dataset.cpg; return; }
    const c = e.target.closest("[data-ld]"); if (c) location.hash = "#/copy/" + c.dataset.ld; };
  box.onkeydown = e => { const c = e.target.closest("[data-ld]"); if (c && e.key === "Enter") c.click(); };
}
const HOT = ["BTC","SOL","ETH","XRP","DOGE","BNB"];
const EVENTS = [["Futures Trading Competition","Share a 100,000 USDT prize pool","#/futures","Live","podium"],["Rewards Hub","Daily check-in, tasks and badges","#/rewards","Daily","trophy"],["AI Copy Trading Carnival","Follow top traders and share profit bonuses","#/copy","Hot","rocket"],["Invite Friends","Earn up to 40% commission","#/referral","Ongoing","gift"],["Earn Boost","Up to 86% APR on idle USDT","#/earn","New","coins"],["Options Launch","Calls and puts with capped risk","#/options","New","shield"]];
const LG = {up:"#12B886", dn:"#F0435A", b:"#2E6BFF", l:"#5AA9FF"};
const candles = (n = 5) => [[8,22,14,LG.up],[22,18,12,LG.dn],[36,14,16,LG.up],[50,20,10,LG.dn],[64,8,20,LG.up]].slice(0, n).map(([x,y,h,c]) => `<line x1="${x+3}" x2="${x+3}" y1="${y-5}" y2="${y+h+5}" stroke="${c}" stroke-width="1.5"/><rect x="${x}" y="${y}" width="6" height="${h}" rx="1.5" fill="${c}"/>`).join("");
const LGX = {
  candle: candles(),
  lever: `<path d="M8 40h64" stroke="${LG.l}" stroke-width="2"/><path d="M14 40l8-12 8 12" stroke="${LG.b}" stroke-width="2" fill="none"/><path d="M18 24l44-10" stroke="${LG.b}" stroke-width="3" stroke-linecap="round"/><circle cx="62" cy="14" r="5" fill="${LG.up}"/><circle cx="18" cy="24" r="5" fill="${LG.dn}"/>`,
  risk: `<path d="M40 6l26 8v14c0 12-10 20-26 24C24 48 14 40 14 28V14z" fill="rgba(46,107,255,.18)" stroke="${LG.b}" stroke-width="2"/><path d="M29 28l8 8 14-16" stroke="${LG.up}" stroke-width="3" fill="none" stroke-linecap="round"/>`,
  book: `${[[8,34],[8,28],[8,22],[8,16]].map(([x,y],i) => `<rect x="${x}" y="${y}" width="${14 + i * 5}" height="5" rx="2" fill="${LG.up}" opacity="${.9 - i * .15}"/>`).join("")}${[[0,34],[0,28],[0,22],[0,16]].map(([x,y],i) => `<rect x="${72 - (14 + i * 5)}" y="${y}" width="${14 + i * 5}" height="5" rx="2" fill="${LG.dn}" opacity="${.9 - i * .15}"/>`).join("")}<path d="M40 10v32" stroke="${LG.l}" stroke-dasharray="3 3"/>`,
  sl: `<path d="M6 36l14-8 12 4 14-14 12 6 16-14" stroke="${LG.b}" stroke-width="2.2" fill="none" stroke-linecap="round"/><path d="M6 12h68" stroke="${LG.up}" stroke-dasharray="4 3"/><path d="M6 44h68" stroke="${LG.dn}" stroke-dasharray="4 3"/><text x="70" y="9" font-size="7" fill="${LG.up}" text-anchor="end">TP</text><text x="70" y="42" font-size="7" fill="${LG.dn}" text-anchor="end">SL</text>`,
  fund: `<circle cx="40" cy="26" r="16" fill="none" stroke="${LG.l}" stroke-width="2"/><path d="M40 16v10l7 4" stroke="${LG.b}" stroke-width="2.4" fill="none" stroke-linecap="round"/><path d="M8 26h10M62 26h10" stroke="${LG.up}" stroke-width="2" stroke-linecap="round"/>`,
  spot: `<rect x="6" y="14" width="30" height="24" rx="5" fill="rgba(18,184,134,.2)" stroke="${LG.up}" stroke-width="1.8"/><rect x="44" y="14" width="30" height="24" rx="5" fill="rgba(46,107,255,.2)" stroke="${LG.b}" stroke-width="1.8"/><path d="M36 26h8" stroke="${LG.l}" stroke-width="2"/><text x="21" y="30" font-size="8" fill="${LG.up}" text-anchor="middle" font-weight="700">1x</text><text x="59" y="30" font-size="8" fill="${LG.l}" text-anchor="middle" font-weight="700">10x</text>`,
  sr: `<path d="M6 12h68" stroke="${LG.dn}" stroke-dasharray="4 3"/><path d="M6 42h68" stroke="${LG.up}" stroke-dasharray="4 3"/><path d="M6 36l12-8 10 8 12-18 10 14 12-16 10 6" stroke="${LG.b}" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`,
  opt: `<path d="M6 40h30l36-28" stroke="${LG.b}" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M6 40h30" stroke="${LG.dn}" stroke-width="2.4" stroke-linecap="round"/><path d="M36 10v34" stroke="${LG.l}" stroke-dasharray="3 3"/><text x="36" y="8" font-size="7" fill="${LG.l}" text-anchor="middle">strike</text>`,
  plan: `<rect x="16" y="6" width="48" height="42" rx="6" fill="rgba(46,107,255,.12)" stroke="${LG.b}" stroke-width="1.8"/>${[16, 26, 36].map(y => `<path d="M24 ${y}l3 3 6-6" stroke="${LG.up}" stroke-width="2" fill="none" stroke-linecap="round"/><path d="M38 ${y}h18" stroke="${LG.l}" stroke-width="2" stroke-linecap="round"/>`).join("")}`
};
const lgx = k => `<svg class="hm-lg" viewBox="0 0 80 52" aria-hidden="true">${LGX[k]}</svg>`;
const LESSONS = [
  ["Candlestick patterns for beginners","5 min","candle","Each candle sums up one period of price action.",["A candle shows four prices for a period: open, high, low and close. A green body means price closed above its open, a red body means it closed below.","Long wicks show price was pushed back from an extreme. A very small body (a doji) shows indecision between buyers and sellers.","Patterns are context, not guarantees. Read them together with the trend and volume."],"Example: a candle opens at 100, rises to 110, falls to 98 and closes at 106. The body is green from 100 to 106, the upper wick reaches 110 and the lower wick reaches 98."],
  ["How leverage and liquidation work","7 min","lever","Leverage enlarges both gains and losses.",["With leverage you control a larger position with a smaller margin. 10x means a 1% price move changes your position value by about 10%.","If the market moves against you far enough, your margin can no longer cover the loss and the position is closed. That price is the liquidation price.","Lower leverage keeps the liquidation price further away from your entry."],"Example: 100 USDT margin at 10x opens a 1,000 USDT position. A move of about 10% against you can use up the margin."],
  ["Risk management: sizing a position","6 min","risk","Decide how much you can lose before you enter.",["Choose the amount you accept to lose on one trade, often 1-2% of your balance, then size the position around your stop loss.","Smaller positions let you stay in the market after a few losing trades.","Avoid adding to a losing trade just to recover."],"Example: with a 1,000 USDT balance and a 1% risk rule, you accept to lose 10 USDT. If your stop loss is 2% away, the position size is 500 USDT."],
  ["Reading order books and depth","6 min","book","The order book lists bids and asks waiting at each price.",["Bids (green) are buy orders and asks (red) are sell orders. The gap between the best bid and best ask is the spread.","A thick wall of orders at one price can slow the move there, but orders can be cancelled at any time.","Depth charts show the same data as a cumulative shape."],"Example: if 50 BTC of bids sit at 60,000 and only 5 BTC of asks sit above it, buyers currently outweigh sellers near that price."],
  ["Stop loss and take profit explained","5 min","sl","Two orders that close a position at prices you choose.",["A stop loss closes the position if price moves against you to a level you set, which caps the loss.","A take profit closes it when price reaches your target, which locks in the gain.","Set both before you enter so the decision is made calmly."],"Example: you buy at 100, set a stop loss at 95 and a take profit at 110. You risk 5 to gain 10, a 1:2 ratio."],
  ["Funding rates in perpetual futures","8 min","fund","A periodic payment between longs and shorts.",["Perpetual futures have no expiry. A funding payment, usually every 8 hours, keeps the contract price close to the spot price.","When the rate is positive, longs pay shorts. When it is negative, shorts pay longs.","Funding is charged on your position value, so it matters most on large or long-held positions."],"Example: a 10,000 USDT long with a 0.01% rate pays 1 USDT at each funding time."],
  ["Spot vs futures: which to choose","4 min","spot","Spot is ownership, futures is a contract.",["On Spot you buy the coin itself with your balance. You cannot lose more than you paid.","Futures let you go long or short and use leverage, but add liquidation risk and funding.","Start with Spot if you are new, and move to Futures once you are comfortable with margin."],"Example: buying 1 ETH on Spot costs the full price. A 10x futures long needs about a tenth of the price as margin."],
  ["Support, resistance and trend lines","7 min","sr","Price often reacts around levels it has reacted at before.",["Support is a level where price has repeatedly stopped falling. Resistance is where it has stopped rising.","A trend line joins several highs or lows. A clean break of a level can turn it from support into resistance, or the reverse.","The more times a level is tested, the more attention it gets, but no level is certain."],"Example: price bounces from 90 three times, then closes below it. Traders often treat 90 as new resistance."],
  ["What are options and how do they work","9 min","opt","The right to trade at a set price by a set date.",["A call gains when price rises above the strike, a put gains when price falls below it. You pay a premium upfront.","As a buyer, the most you can lose is the premium you paid.","Time passing reduces an option's value, so timing matters as well as direction."],"Example: you pay 50 USDT for a call with a strike of 3,000. If ETH ends at 3,200 the option is in the money."],
  ["Building a simple trading plan","6 min","plan","Write the rules before the market moves.",["A plan states which markets you trade, your entry reason, your stop loss, your target and your risk per trade.","Follow it on every trade and review your history weekly to see what works.","Keep it short enough to check in a few seconds."],"Example: trade BTC and ETH only, enter on a trend line retest, risk 1% per trade, stop 2% away, target 4%."]
];
const FAV = {Cointelegraph:"cointelegraph.com", CoinDesk:"coindesk.com", Decrypt:"decrypt.co", "The Block":"theblock.co"};
const ANN_CATS = [[48,"New Listings"],[49,"Latest News"],[161,"Delisting"],[93,"Activities"]];
const FEEDS = [["Cointelegraph","https://cointelegraph.com/rss"],["CoinDesk","https://www.coindesk.com/arc/outboundfeeds/rss/"],["Decrypt","https://decrypt.co/feed"],["The Block","https://www.theblock.co/rss.xml"]];
const feedCache = {items:[], loaded:0, busy:false};
const annCache = {};
const rel = ts => { const d = (Date.now() - ts) / 1000; if (!isFinite(d)) return ""; if (d < 60) return "just now"; if (d < 3600) return Math.floor(d/60) + "m ago"; if (d < 86400) return Math.floor(d/3600) + "h ago"; if (d < 2592000) return Math.floor(d/86400) + "d ago"; return new Date(ts).toLocaleDateString(); };
const plain = h => { const d = document.createElement("div"); d.innerHTML = String(h || ""); return (d.textContent || "").replace(/\s+/g, " ").trim(); };
const skel = n => Array(n).fill('<div class="hm-sk"><i></i><b></b></div>').join("");
const emptyRetry = msg => `<div class="empty"><p>${esc(msg)}</p><button type="button" class="btn btn-primary btn-sm empty-act" data-retry>Retry</button></div>`;
const errBox = msg => `<div class="hm-err"><p>${esc(msg)}</p><button data-retry>Retry</button></div>`;
async function jget(url){ const r = await fetch(url); if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }
async function loadFeed(i){
  const [name, url] = FEEDS[i];
  const j = await jget("https://api.rss2json.com/v1/api.json?rss_url=" + encodeURIComponent(url));
  if (j.status && j.status !== "ok") throw new Error(j.message || "Feed error");
  return (j.items || []).map(it => ({src:name, title:plain(it.title), desc:plain(it.description || it.content).slice(0, 220), img:it.thumbnail || (it.enclosure && it.enclosure.link) || (/<img[^>]+src="([^"]+)"/.exec(it.content || "") || [])[1] || "", link:it.link, ts:Date.parse((it.pubDate || "").replace(" ", "T") + "Z") || Date.parse(it.pubDate) || 0}));
}

/* ---------- v7.4 announcements: category art + short details sheet ---------- */
window.loadTutorial = window.loadTutorial || (cb => { if (window.TUT) return cb(); const sc = document.createElement("script"); sc.src = "js/tutorial.js?v=7.4"; sc.onload = cb; document.head.appendChild(sc); });
const extIc = n => `<svg width="${n}" height="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5"/></svg>`;
const annUrl = code => "https://www.binance.com/en/support/announcement/detail/" + encodeURIComponent(code || "");
function annKind(t, cat){
  t = String(t || "");
  if (/delist|remove|cease|terminate|discontinu|monitoring tag/i.test(t) || cat === 161) return ["alert", 355, "Delisting"];
  if (/airdrop|reward|campaign|promotion|giveaway|competition|launchpool|megadrop|hodler|bonus|voucher|carnival|activity/i.test(t) || cat === 93) return ["gift", 32, "Activity"];
  if (/futures|perpetual|margin|contract|leverage|options/i.test(t)) return ["layers", 262, "Derivatives"];
  if (/stock|tokenized|bstock/i.test(t)) return ["trend", 168, "Markets"];
  if (/maintenance|upgrade|suspend|wallet|network|notice|system/i.test(t)) return ["ring", 200, "Notice"];
  if (/list|add|launch|will add|new/i.test(t) || cat === 48) return ["rocket", 218, "New listing"];
  return ["globe", 218, "News"];
}
function annText(b){
  let j = b; if (typeof b === "string"){ try { j = JSON.parse(b); } catch { return plain(b); } }
  const out = []; let img = "";
  (function w(n){ if (!n || out.join(" ").length > 420) return; if (Array.isArray(n)) return n.forEach(w);
    if (n.node === "text" && n.text) out.push(n.text); else if (n.node === "element" && n.tag === "img" && n.attr && n.attr.src && !img) img = n.attr.src;
    if (n.child) w(n.child); })(j);
  return {text: out.join(" ").replace(/\s+/g, " ").trim(), img};
}
function annSheet(x, cat){
  const k = annKind(x.title, cat), when = x.releaseDate ? U.dateStr ? U.dateStr(x.releaseDate) : new Date(x.releaseDate).toLocaleString() : "";
  U.sheet("Announcement", `<div class="hm-an"><div class="hm-ah"><span class="hm-at lg" style="--h:${k[1]}">${ic(k[0], 26, 1.8)}</span><div><em>${esc(k[2])}</em><small>${esc(when)}</small></div></div><h3>${esc(x.title)}</h3><div class="hm-aimg" id="anim" hidden></div><p class="hm-asum" id="ansum"><span class="hm-shim"></span><span class="hm-shim w2"></span></p><a class="hm-bx hm-bxl" href="${annUrl(x.code)}" target="_blank" rel="noopener noreferrer" aria-label="View on Binance">${extIc(15)}<span>View on Binance</span></a></div>`, el => {
    const sum = el.querySelector("#ansum"), fb = () => { if (el.isConnected) sum.textContent = "Tap View on Binance for the full announcement."; };
    jget("https://www.binance.com/bapi/composite/v1/public/cms/article/detail/query?articleCode=" + encodeURIComponent(x.code)).then(j => {
      if (!el.isConnected) return; const d = annText(j && j.data && j.data.body);
      if (d && d.text){ sum.textContent = d.text.length > 340 ? d.text.slice(0, 337).replace(/\s+\S*$/, "") + "..." : d.text; if (d.img){ const m = el.querySelector("#anim"); m.hidden = false; m.innerHTML = `<img src="${esc(d.img)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-oe="hp">`; } } else fb();
    }).catch(fb);
  });
}

/* v8.5 Language picker: 20 languages (js/i18n.js does the translating). Also used from Profile / Settings / Log in via window.LangPicker.
   LANGS rows: [code, flag code, native name, English name]. Language names stay in their own language (data-noi18n). */
const LANGS = (window.I18N && I18N.LANGS) || [["en", "us", "English", "English"]];
const langCur = () => (window.I18N ? I18N.lang : "en");
const flagImg = (cc, n = 26) => `<img class="i18n-flag" src="assets/flags/l/${cc}.svg" alt="" width="${n}" height="${Math.round(n * .75)}" loading="lazy" decoding="async">`;
window.LangPicker = {
  LANGS, flag: flagImg, current: () => (LANGS.find(l => l[0] === langCur()) || LANGS[0]),
  open(onPick){
    const cur = langCur(); document.getElementById("lgPop")?.remove();
    const o = document.createElement("div"); o.id = "lgPop"; o.className = "lg-ov"; o.setAttribute("role", "dialog"); o.setAttribute("aria-modal", "true"); o.setAttribute("aria-label", "Select language");
    o.innerHTML = `<div class="lg-card"><header class="lg-h"><h3>Select language</h3><button type="button" class="lg-x" aria-label="Close">${ic("close", 20)}</button></header><div class="lg-l" data-noi18n dir="ltr">${LANGS.map(l => `<button type="button" class="lg-r${l[0] === cur ? " on" : ""}" data-l="${l[0]}"><span class="lg-f">${flagImg(l[1])}</span><span class="lg-n"><b${l[4] ? ' dir="rtl"' : ""}>${esc(l[2])}</b><small>${esc(l[3])}</small></span><i class="lg-c">${l[0] === cur ? ic("check", 18, 2.2) : ""}</i></button>`).join("")}</div></div>`;
    const close = () => { o.classList.add("out"); setTimeout(() => o.remove(), 160); document.removeEventListener("keydown", key); };
    const key = e => { if (e.key === "Escape") close(); };
    o.addEventListener("click", e => {
      if (e.target === o || e.target.closest(".lg-x")) return close();
      const b = e.target.closest("[data-l]"); if (!b) return;
      const l = LANGS.find(x => x[0] === b.dataset.l); if (!l) return;
      try { U.buzz && U.buzz(10); } catch (er) {}
      o.querySelectorAll(".lg-r").forEach(x => { x.classList.toggle("on", x === b); x.querySelector(".lg-c").innerHTML = x === b ? ic("check", 18, 2.2) : ""; });
      setTimeout(close, 120);
      if (l[0] !== cur && window.I18N) I18N.set(l[0]);
      if (onPick) onPick(l);
    });
    document.addEventListener("keydown", key); document.body.appendChild(o);
    const on = o.querySelector(".on"); if (on) on.scrollIntoView({block: "center"});
  }
};

/* ---------- Global search (v7.9): tap the Home search bar -> full-width bar with back arrow, live results for everything in the app ---------- */
const GS_KEY = "nt.srch";
const gsHist = () => { try { const a = JSON.parse(localStorage.getItem(GS_KEY) || "[]"); return Array.isArray(a) ? a.filter(x => typeof x === "string").slice(0, 5) : []; } catch (e) { return []; } };
const gsSave = q => { q = String(q || "").trim(); if (q.length < 2) return; try { const a = [q, ...gsHist().filter(x => x.toLowerCase() !== q.toLowerCase())].slice(0, 5); localStorage.setItem(GS_KEY, JSON.stringify(a)); } catch (e) {} };
const gsClear = () => { try { localStorage.removeItem(GS_KEY); } catch (e) {} };
/* name, icon, route, extra keywords */
const GS_PAGES = [
  ["Markets","chart","#/markets","coins crypto stocks forex"],["Spot","swap","#/spot","trade buy sell"],["Futures","layers","#/futures","perpetual leverage contract"],["Up / Down","clock","#/trade","binary trade"],["Options","target","#/options","call put"],
  ["Prediction","predict","#/predict","events polymarket odds"],["Money Game","car","#/racer","racer game"],["AI Copy Trading","users","#/copy","copy traders ai"],["VIP Plans","earn","#/earn","vip investment plans staking savings earn interest profit"],
  ["Rewards Hub","trophy","#/rewards","tasks daily check-in badges bonus"],["Referral","share","#/referral","invite refer friends"],["Price Alerts","ring","#/alerts","alert notification"],["Learn","book","#/academy","tutorial academy lessons guide"],
  ["Assets","wallet","#/assets","balance wallet funding"],["Deposit","down","#/deposit","add funds refill"],["Withdraw","up","#/withdraw","send funds"],["PnL Analysis","pie","#/pnl","profit loss"],["Trade History","history","#/history","orders transactions"],
  ["AI Assistant","chat","#/ai","chat help"],["Community","chat","#/community","social posts"],["Support","headset","#/support","help contact"],["About Us","info","#/about","company"],["VIP","crown","#/vip","level fees"],["VIP Signals","crown","#/apitrade","api trading signals"],["CFD","layers","#/cfd","contracts for difference"]
];
const GS_SET = [
  ["Settings","gear","#/settings","preferences"],["Security Center","lock","#/security","password 2fa login devices"],["Profile","user","#/profile","account uid"],["Edit profile","user","#/profileedit","name avatar"],
  ["Language","grid","#/settings","language translate"],["Theme","gear","#/settings","dark light appearance"],["Sounds","gear","#/settings","sound volume"],["Vibration","gear","#/settings","haptics"],
  ["Price colour","gear","#/settings","green red candle colour"],["Hide balances","gear","#/settings","privacy"],["Margin mode","gear","#/settings","cross isolated trading defaults"],["Default leverage","gear","#/settings","trading defaults"],
  ["Order confirmation","gear","#/settings","confirm orders"]
];
function openGlobalSearch(){
  if (document.getElementById("gsov")) return;
  const ov = document.createElement("div"); ov.id = "gsov"; ov.className = "gs-ov"; ov.setAttribute("role", "dialog"); ov.setAttribute("aria-label", "Search");
  ov.innerHTML = `<div class="gs-top"><button type="button" class="gs-back" data-gb aria-label="Back">${ic("back", 24, 2)}</button><label class="gs-bar"><input id="gsq" type="search" placeholder="Search coins, pages, events, traders" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" aria-label="Search"><button type="button" class="gs-x" data-gx aria-label="Clear" hidden>${ic("close", 16, 2.2)}</button><span class="gs-si">${ic("search", 20, 1.8)}</span></label></div><div class="gs-body" id="gsb"></div>`;
  document.body.appendChild(ov); document.body.classList.add("gs-open");
  const inp = ov.querySelector("#gsq"), body = ov.querySelector("#gsb"), xb = ov.querySelector("[data-gx]");
  let gen = 0, ptimer = 0, pabort = null, pcache = {};
  const close = () => { gen++; clearTimeout(ptimer); try { pabort && pabort.abort(); } catch (e) {} document.removeEventListener("keydown", onKey); removeEventListener("hashchange", close); ov.remove(); document.body.classList.remove("gs-open"); };
  const onKey = e => { if (e.key === "Escape") close(); };
  document.addEventListener("keydown", onKey); addEventListener("hashchange", close);
  const grp = (title, rows) => rows.length ? `<h3 class="gs-h">${esc(title)}</h3><div class="gs-card">${rows.join("")}</div>` : "";
  const row = (go, iconHtml, name, sub, right) => `<button type="button" class="gs-r" data-go="${esc(go)}">${iconHtml}<span class="gs-t"><b>${esc(name)}</b>${sub ? `<small>${esc(sub)}</small>` : ""}</span>${right || ""}</button>`;
  const icb = n => `<span class="gs-i">${ic(n, 18, 1.8)}</span>`;
  const match = (q, hay) => q.split(/\s+/).every(w => hay.includes(w));
  const hist = () => {
    const h = gsHist();
    const top = [...M.pairs.values()].filter(p => p.type === "crypto" && p.tradable).sort((a, b) => (a.rank || 999) - (b.rank || 999)).slice(0, 5);
    const sug = [GS_PAGES[1], GS_PAGES[2], GS_PAGES[3], GS_PAGES[5], GS_PAGES[6], GS_PAGES[7]];
    body.innerHTML = (h.length ? `<div class="gs-hh"><h3 class="gs-h">Search History</h3><button type="button" class="gs-tr" data-clr aria-label="Clear search history">${ic("trash", 20, 1.7)}</button></div><div class="gs-chips">${h.map(x => `<button type="button" class="gs-chip" data-q="${esc(x)}">${esc(x)}</button>`).join("")}</div>` : "")
      + (top.length ? grp("Popular coins", top.map(p => row((curSub() === "spot" ? "#/spot/" : "#/futures/") + p.sym, `<span class="gs-i gs-c">${UI.pairIcon(p, 30)}</span>`, p.base + "/USDT", UI.fullName(p), `<span class="gs-px"><b class="num">${M.fmtPx(p)}</b>${p.chg == null ? "" : `<em class="${p.chg < 0 ? "dn" : "up"}">${p.chg >= 0 ? "+" : ""}${p.chg.toFixed(2)}%</em>`}</span>`))) : "")
      + `<h3 class="gs-h">Quick links</h3><div class="gs-chips">${sug.map(x => `<button type="button" class="gs-chip" data-go="${esc(x[2])}">${esc(x[0])}</button>`).join("")}</div>`;
  };
  const coinRows = q => {
    const qq = q.toUpperCase().replace("/", "").replace(/\s+/g, ""), all = [...M.pairs.values()];
    const l = all.filter(p => p.sym.includes(qq) || String(p.name || "").toUpperCase().includes(q.toUpperCase()) || M.label(p).replace("/", "").includes(qq)).sort((a, b) => (b.tradable - a.tradable) || ((a.rank || 999) - (b.rank || 999))).slice(0, 8);
    return l.map(p => row((curSub() === "spot" ? "#/spot/" : "#/futures/") + p.sym, `<span class="gs-i gs-c">${UI.pairIcon(p, 30)}</span>`, p.type === "crypto" ? p.base + "/USDT" : M.label(p), UI.fullName(p), `<span class="gs-px"><b class="num">${M.fmtPx(p)}</b>${p.closed ? `<em>Closed</em>` : p.chg == null ? "" : `<em class="${p.chg < 0 ? "dn" : "up"}">${p.chg >= 0 ? "+" : ""}${p.chg.toFixed(2)}%</em>`}</span>`));
  };
  const lines = (list, q, n) => list.filter(x => match(q, (x[0] + " " + x[3]).toLowerCase())).slice(0, n).map(x => row(x[2], icb(x[1]), x[0], ""));
  const traderRows = q => (window.COPY_LEADERS || []).filter(l => match(q, (l.name + " " + (l.tag || "") + " " + (l.model || "")).toLowerCase())).slice(0, 4).map(l => row("#/copy/" + l.id, `<span class="gs-i gs-c">${window.ART && ART.avatar ? ART.avatar(l.id, 30) : avatar(l.name, 30)}</span>`, l.name, l.tag || "AI trader", `<span class="gs-px"><b class="num up">+${(+l.roi || 0).toFixed(2)}%</b><em>30D</em></span>`));
  const evRows = list => list.map(e => row("#/predict/m/" + encodeURIComponent(e.slug), icb("predict"), e.title, "Prediction event"));
  let evHtml = "";
  function draw(q, ev){
    const sec = [grp("Coins & Markets", coinRows(q)), grp("Services & Pages", lines(GS_PAGES, q, 6)), grp("Prediction events", ev ? evRows(ev) : []), grp("AI Traders", traderRows(q)), grp("Settings", lines(GS_SET, q, 5))].join("");
    body.innerHTML = sec || `<div class="gs-emp">${ic("search", 30, 1.5)}<p>No results for “${esc(q)}”</p></div>`;
  }
  function run(){
    const q = inp.value.trim().toLowerCase(); xb.hidden = !inp.value; gen++; const my = gen;
    if (!q){ clearTimeout(ptimer); hist(); return; }
    draw(q, pcache[q]);
    clearTimeout(ptimer); try { pabort && pabort.abort(); } catch (e) {}
    if (pcache[q] || q.length < 2) return;
    ptimer = setTimeout(async () => {
      try {
        pabort = window.AbortController ? new AbortController() : null;
        const r = await fetch(`https://gamma-api.polymarket.com/public-search?q=${encodeURIComponent(q)}&limit_per_type=4&events_status=active`, pabort ? {signal: pabort.signal} : {});
        const d = await r.json(); pcache[q] = (d.events || []).filter(e => e && e.slug && e.title).slice(0, 4);
        if (my === gen && inp.value.trim().toLowerCase() === q) draw(q, pcache[q]);
      } catch (e) {}
    }, 350);
  }
  inp.addEventListener("input", run);
  inp.addEventListener("keydown", e => { if (e.key === "Enter"){ gsSave(inp.value); inp.blur(); } });
  ov.addEventListener("click", e => {
    if (e.target.closest("[data-gb]")){ close(); return; }
    if (e.target.closest("[data-gx]")){ inp.value = ""; run(); inp.focus(); return; }
    if (e.target.closest("[data-clr]")){ gsClear(); hist(); return; }
    const c = e.target.closest("[data-q]"); if (c){ inp.value = c.dataset.q; run(); inp.focus(); return; }
    const g = e.target.closest("[data-go]"); if (g){ gsSave(inp.value); const h = g.dataset.go; close(); location.hash = h; }
  });
  hist(); inp.focus();
}

Pages.home = () => {
  let offs = [], timers = [], ml;
  const s = S();
  const html = `
  <header class="hm-top">
    <a class="hm-av" href="#/profile" aria-label="Profile">${window.UserAvatar ? window.UserAvatar(34) : avatar(s.profile.name, 34)}</a>
    <label class="hm-search" id="hs">${ic("flame",16)}<span class="hm-rot"><span class="hm-rot-in" id="rot">${[...HOT, HOT[0]].map(x => `<span>${x} Hot Searched</span>`).join("")}</span></span><input id="q" type="search" aria-label="Search markets" autocomplete="off" enterkeyhint="search"></label>
    <a class="hm-ib hm-ai hm-lb" href="#/ai" aria-label="AI assistant"><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 3l1.9 5.1L18 10l-5.1 1.9L11 17l-1.9-5.1L4 10l5.1-1.9z"/><path d="M19 14l.8 2.2L22 17l-2.2.8L19 20l-.8-2.2L16 17l2.2-.8z"/></svg><em>AI</em></a>
    <a class="hm-ib hm-lb" href="#/support" aria-label="Support">${ic("headset",21)}<i></i><em>Support</em></a>
    <button class="hm-ib hm-lb" data-lang aria-label="Language"><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.6 2.6 3.8 5.6 3.8 9S14.6 18.4 12 21c-2.6-2.6-3.8-5.6-3.8-9S9.4 5.6 12 3z"/></svg><em>Language</em></button>
    <button class="hm-ib" data-bell aria-label="Notifications">${ic("bell",21)}<b class="hide" id="nb"></b></button>
  </header>
  <section class="hm-assets" aria-label="Total assets">
    <div style="min-width:0">
      <button class="hm-al" data-eye>Total Assets (USDT) <span id="ey">${ic("chevd",14)}</span></button>
      <div class="hm-bal num" id="bal"></div>
      <div class="hm-pnl"><u>Today's PnL</u><b class="num" id="tp"></b></div>
    </div>
    <a class="hm-dep" href="#/deposit">Deposit</a>
  </section>
  <nav class="hm-sc" aria-label="Shortcuts">${SHORT.map(([n,i,h]) => `<a href="${h}"${/racer|predict/.test(h) ? ' class="hm-hot"' : ""}>${ic(i,22,1.7)}<span>${n === "AI Copy Trading" ? `AI Copy <em class="hm-nw">Trading${VTICK}</em>` : esc(n)}</span></a>`).join("")}<button type="button" class="hm-scm" data-scmore aria-label="More shortcuts">${ic("grid",22,1.7)}<span>More</span></button></nav>
  <section class="hm-ban" aria-label="Featured"><div class="hm-bs" id="bs">${SLIDES.map(([h,p,l,a]) => `<a class="hm-sl" href="${l}"><div class="g"><h3>${esc(h)}</h3><p>${esc(p)}</p></div>${art(a)}</a>`).join("")}</div><span class="hm-cnt" id="cnt">1/${SLIDES.length}</span></section>
  <section aria-label="Markets">${chipsHtml()}<div id="mlist"></div></section>
  <section class="hm-sec" id="cpsec" aria-label="AI Copy Trading"></section>
  <div class="hm-strip-sp"></div><div class="hm-strip" id="strip"><div class="hm-st-t" role="tablist"><button data-st="feed" role="tab">Feed</button><button data-st="announce" role="tab">Announcements</button><button data-st="academy" role="tab">Tutorial</button><span class="x" data-sx role="button" tabindex="0" aria-label="Expand">${ic("chevd",16)}</span></div><div class="hm-st-b" id="stb"></div></div>`;

  function renderBal(){
    const b = document.getElementById("bal"); if (!b) return;
    const hide = s.settings.hideBal, total = s.balance + E.earnValue() + s.fut.positions.reduce((a,p) => a + p.margin + E.futPnl(p).pnl, 0) + s.positions.reduce((a,p) => a + p.amount, 0);
    b.textContent = hide ? "******" : money(total);
    const st = E.stats(), fToday = s.fut.history.filter(x => x.closed >= new Date().setHours(0,0,0,0)).reduce((a,x) => a + x.profit, 0), tp = st.todayPnl + fToday;
    const el = document.getElementById("tp"); el.textContent = hide ? "****" : `${signed(tp)} USDT (${signed(tp / (s.balance || 1) * 100 || 0)}%)`; el.className = "num " + (tp > 0 ? "up" : tp < 0 ? "down" : "");
  }
  function renderNotif(){ const n = document.getElementById("nb"); if (!n) return; n.textContent = s.unread > 9 ? "9+" : s.unread; n.classList.toggle("hide", !s.unread); }
  return {html, title:"Home", mount(root){
    renderBal(); renderNotif();
    seedFavs(); offs.push(bus.on("list", () => { seedFavs(); }));
    ml = marketList(root.querySelector("#mlist"), {limit:15});
    bindChips(root, ml);
    drawCopy(root);
    const qi = root.querySelector("#q"), hs = root.querySelector("#hs");
    /* v7.9: tapping the bar opens the global search (full-width bar + live results) */
    const openGs = () => { qi.blur(); openGlobalSearch(); };
    qi.addEventListener("focus", openGs); hs.addEventListener("click", openGs);
    /* rotating placeholder */
    const rot = root.querySelector("#rot"); let ri = 0;
    const rv = setInterval(() => { ri++; rot.classList.add("anim"); rot.style.transform = `translateY(-${ri * 36}px)`;
      if (ri === HOT.length) setTimeout(() => { rot.classList.remove("anim"); rot.style.transform = "translateY(0)"; ri = 0; }, 480); }, 3000);
    timers.push(() => clearInterval(rv));
    root.querySelector("[data-bell]").onclick = UI.openNotifs;
    root.querySelector("[data-lang]").onclick = () => window.LangPicker.open();
    root.querySelector("[data-scmore]").onclick = moreSheet;
    root.querySelector("[data-eye]").onclick = () => { s.settings.hideBal = !s.settings.hideBal; store.save(); root.querySelector("#ey").style.transform = s.settings.hideBal ? "rotate(180deg)" : ""; renderBal(); };
    root.querySelector("#ey").style.display = "inline-flex";
    /* banner */
    const bs = root.querySelector("#bs"), cnt = root.querySelector("#cnt"); let bi = 0, bt;
    const upd = () => { bi = Math.round(bs.scrollLeft / bs.clientWidth); cnt.textContent = `${bi + 1}/${SLIDES.length}`; };
    bs.addEventListener("scroll", upd, {passive:true});
    const auto = () => { clearInterval(bt); bt = setInterval(() => bs.scrollTo({left:((bi + 1) % SLIDES.length) * bs.clientWidth, behavior:"smooth"}), 6500); };
    auto(); timers.push(() => clearInterval(bt));
    ["touchstart","pointerdown"].forEach(ev => bs.addEventListener(ev, () => clearInterval(bt), {passive:true}));
    ["touchend","pointerup","touchcancel","pointercancel"].forEach(ev => bs.addEventListener(ev, auto, {passive:true}));
    /* strip: Feed / Announcements / Events / Tutorial */
    const strip = root.querySelector("#strip"), stb = root.querySelector("#stb"); let stTab = "feed", io = null, gen = 0, annCat = 48;
    const stop = () => { if (io){ io.disconnect(); io = null; } gen++; };
    const watch = (el, fn) => { if (io) io.disconnect(); io = new IntersectionObserver(es => { if (es.some(x => x.isIntersecting)) fn(); }, {root:stb, rootMargin:"200px"}); io.observe(el); };
    timers.push(stop);
    function drawFeed(){
      const my = gen; let shown = 0;
      stb.innerHTML = `<p class="hm-cap">Binance Square posts aren't available via a public API — showing live crypto news.</p><div id="fl"></div><div id="fs" class="hm-sent"></div>`;
      const fl = stb.querySelector("#fl"), fs = stb.querySelector("#fs"); SOCIAL.bind(stb);
      const card = x => `<div class="hm-fw"><a class="hm-fc" href="${esc(x.link)}" target="_blank" rel="noopener noreferrer"><div class="b"><div class="m"><i class="hm-src">${FAV[x.src] ? `<img src="https://www.google.com/s2/favicons?domain=${FAV[x.src]}&sz=64" alt="" width="20" height="20" referrerpolicy="no-referrer" data-oe="rm">` : ""}<u>${esc(x.src[0])}</u></i><span>${esc(x.src)}</span><span>· ${rel(x.ts)}</span></div><h4>${esc(x.title)}</h4>${x.desc ? `<p>${esc(x.desc)}</p>` : ""}</div>${x.img ? `<img src="${esc(x.img)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-oe="rm">` : ""}</a>${SOCIAL.bar("nw:" + SOCIAL.hash(x.link), 8 + SOCIAL.hash(x.link) % 190, 1 + SOCIAL.hash(x.title) % 22, {who:x.src, text:x.title, url:x.link, ts:x.ts})}</div>`;
      const err = m => { fs.innerHTML = errBox(m); fs.querySelector("[data-retry]").onclick = () => { feedCache.busy = false; fs.innerHTML = skel(3); step(); }; };
      async function step(){
        if (my !== gen || feedCache.busy) return;
        if (shown >= feedCache.items.length){
          if (feedCache.loaded >= FEEDS.length){ fs.innerHTML = shown ? '<small class="hm-end">You are all caught up</small>' : emptyRetry("No news available right now."); if (!shown) fs.querySelector("[data-retry]").onclick = () => { feedCache.loaded = 0; feedCache.items = []; fs.innerHTML = skel(3); step(); }; return; }
          feedCache.busy = true; fs.innerHTML = skel(3);
          const idx = feedCache.loaded === 0 ? [0, 1] : [feedCache.loaded], res = await Promise.allSettled(idx.map(loadFeed));
          feedCache.busy = false; if (my !== gen) return;
          res.forEach(r => { if (r.status === "fulfilled") feedCache.items.push(...r.value); });
          feedCache.items.sort((a,b) => b.ts - a.ts);
          if (!feedCache.items.length && res.every(r => r.status === "rejected")){ return err("Couldn't load the news feed."); }
          feedCache.loaded = idx[idx.length - 1] + 1; shown = 0; fl.innerHTML = "";
        }
        const n = feedCache.items.slice(shown, shown + 10); shown += n.length;
        fl.insertAdjacentHTML("beforeend", n.map(card).join(""));
        fs.innerHTML = skel(1); watch(fs, step);
      }
      if (feedCache.items.length){ const n = feedCache.items.slice(0, 10); shown = n.length; fl.innerHTML = n.map(card).join(""); fs.innerHTML = skel(1); watch(fs, step); }
      else { fs.innerHTML = skel(4); step(); }
    }
    function drawAnn(){
      const my = gen, c = annCache[annCat] = annCache[annCat] || {items:[], page:0, done:false, busy:false};
      stb.innerHTML = `<div class="hm-sc2">${ANN_CATS.map(([id,n]) => `<button data-ac="${id}" class="${id === annCat ? "on" : ""}">${n}</button>`).join("")}</div><div id="al"></div><div id="as" class="hm-sent"></div>`;
      stb.querySelectorAll("[data-ac]").forEach(b => b.onclick = () => { annCat = +b.dataset.ac; stop(); drawAnn(); });
      const al = stb.querySelector("#al"), as = stb.querySelector("#as");
      const row = x => { const k = annKind(x.title, annCat); return `<div class="hm-ar" role="button" tabindex="0" data-ai="${esc(x.code)}"><span class="hm-at" style="--h:${k[1]}">${ic(k[0], 20, 1.8)}</span><div class="hm-ab"><span>${esc(x.title)}</span><small>${rel(x.releaseDate)}</small></div><a class="hm-bx" href="${annUrl(x.code)}" target="_blank" rel="noopener noreferrer" aria-label="View on Binance" data-bx>${extIc(15)}</a></div>`; };
      const byCode = code => c.items.find(x => x.code === code);
      const openAnn = code => { const x = byCode(code); if (x) annSheet(x, annCat); };
      if (!al._b){ al._b = 1;
        al.addEventListener("click", e => { if (e.target.closest("[data-bx]")){ e.stopPropagation(); return; } const r = e.target.closest("[data-ai]"); if (r) openAnn(r.dataset.ai); });
        al.addEventListener("keydown", e => { if (e.key === "Enter" && !e.target.closest("[data-bx]")){ const r = e.target.closest("[data-ai]"); if (r) openAnn(r.dataset.ai); } }); }
      const err = () => { as.innerHTML = errBox("Couldn't load announcements."); as.querySelector("[data-retry]").onclick = () => { as.innerHTML = skel(4); step(); }; };
      async function step(){
        if (my !== gen || c.busy || c.done) return;
        c.busy = true;
        try {
          const j = await jget(`https://www.binance.com/bapi/composite/v1/public/cms/article/list/query?type=1&catalogId=${annCat}&pageNo=${c.page + 1}&pageSize=20`);
          const arts = (j.data && j.data.catalogs && j.data.catalogs[0] && j.data.catalogs[0].articles) || [];
          c.busy = false; c.page++; if (arts.length < 20) c.done = true; c.items.push(...arts);
          if (my !== gen) return;
          al.insertAdjacentHTML("beforeend", arts.map(row).join(""));
          if (c.done){ as.innerHTML = c.items.length ? '<small class="hm-end">No more announcements</small>' : emptyRetry("No announcements found."); if (!c.items.length) as.querySelector("[data-retry]").onclick = () => { c.done = false; c.page = 0; as.innerHTML = skel(4); step(); }; }
          else { as.innerHTML = skel(1); watch(as, step); }
        } catch (e){ c.busy = false; if (my === gen) err(); }
      }
      if (c.items.length){ al.innerHTML = c.items.map(row).join(""); if (c.done) as.innerHTML = '<small class="hm-end">No more announcements</small>'; else { as.innerHTML = skel(1); watch(as, step); } }
      else { as.innerHTML = skel(5); step(); }
    }
    const drawStrip = () => {
      stop(); stb.scrollTop = 0;
      if (stTab === "feed") drawFeed();
      else if (stTab === "announce") drawAnn();
      else if (stTab === "events") stb.innerHTML = EVENTS.map(([n,d,h,tg,a]) => `<a class="hm-ev" href="${h}">${art(a, 52).replace('class="art"','class="art" width="52" height="52"')}<div><b>${esc(n)}</b><span>${esc(d)}</span></div><em>${esc(tg)}</em></a>`).join("");
      else {
        stb.innerHTML = `<div id="ttf" class="hm-ttf"></div><h3 class="hm-gk">General knowledge</h3>` + LESSONS.map(([n,m,g,sum], i) => `<button type="button" class="hm-ac" data-ls="${i}">${lgx(g)}<div><b>${esc(n)}</b><span>${esc(sum)}</span><small>${esc(m)} read</small></div>${ic("chev",16,2)}</button>`).join("");
        const my = gen; window.loadTutorial(() => { const b = stb.querySelector("#ttf"); if (b && my === gen){ b.innerHTML = TUT.cardsHtml(); TUT.bind(b); } });
        stb.querySelectorAll("[data-ls]").forEach(b => b.onclick = () => { const [n,m,g,sum,body,ex] = LESSONS[+b.dataset.ls]; U.sheet(n, `<div class="hm-ad"><div class="hm-ag">${lgx(g)}</div><p class="hm-as">${esc(sum)}</p>${body.map(p => `<p>${esc(p)}</p>`).join("")}<div class="hm-ax"><b>Example</b><p>${esc(ex.replace(/^Example: /, "").replace(/^./, c => c.toUpperCase()))}</p></div><small>${esc(m)} read</small></div>`); });
      }
    };
    const setOn = () => strip.querySelectorAll("[data-st]").forEach(x => { x.classList.toggle("on", x.dataset.st === stTab && strip.classList.contains("open")); x.setAttribute("aria-selected", x.dataset.st === stTab); });
    strip.querySelectorAll("[data-st]").forEach(b => b.onclick = () => { stTab = b.dataset.st; const was = strip.classList.contains("open"); strip.classList.add("open"); setOn(); drawStrip(); });
    const tog = () => { const o = strip.classList.toggle("open"); setOn(); if (o) drawStrip(); else stop(); };
    strip.querySelector("[data-sx]").onclick = tog;
    strip.querySelector("[data-sx]").onkeydown = e => { if (e.key === "Enter") tog(); };
    setOn();
    if (window.__hmOpenStrip){ strip.classList.add("open"); setOn(); drawStrip(); }
    offs.push(bus.on("balance", renderBal), bus.on("history", renderBal), bus.on("notifs", renderNotif));
    const bv = setInterval(renderBal, 3000); timers.push(() => clearInterval(bv));
  }, unmount(){ offs.forEach(f => f()); timers.forEach(f => f()); ml?.destroy(); }};
};

/* ---------- Markets ---------- */
Pages.markets = () => {
  let ml;
  const html = `<header class="hm-pg"><h1>Markets</h1><a class="hm-ib" href="#/alerts" aria-label="Price alerts">${ic("bell",21)}</a></header>
    <label class="hm-search" id="hs"><span class="hm-sr" style="display:contents">${ic("search",16)}</span><input id="mq" type="search" placeholder="Search crypto, stocks, indices, forex" aria-label="Search markets" autocomplete="off"></label>
    <div class="hm-kp mk-sc" id="ov" style="margin-top:12px"></div>
    <section>${chipsHtml()}<div id="ml"></div></section>`;
  return {html, title:"Markets", mount(r){
    ml = marketList(r.querySelector("#ml"));
    bindChips(r, ml);
    r.querySelector("#mq").addEventListener("input", e => ml.setQ(e.target.value));
    /* tap the bar = same live suggestions as Home (coins, pages, traders, recent searches) */
    { const mq = r.querySelector("#mq"), openGs = () => { mq.blur(); openGlobalSearch(); }; mq.addEventListener("focus", openGs); r.querySelector("#hs").addEventListener("click", openGs); }
    /* v7.4: one scrolling row of stat cards (Binance data). Numbers are never cut off: font shrinks to fit the card. */
    const ovBox = r.querySelector("#ov"); let st = null, stBusy = false, alive = true;
    const CARDS = ["vol","spot","fut","ud","btc","eth","gold","liql","liqs"], LBL = {vol:"24h Volume", spot:"Spot Vol.", fut:"Futures Vol.", ud:"Up / Down", btc:"BTC", eth:"ETH", gold:"Gold", liql:"24h Liq. Long", liqs:"24h Liq. Short"};
    const cv = v => v == null ? "--" : "$" + CH.fmtVol(v), pc = p => p && p.chg != null ? (p.chg >= 0 ? "+" : "") + p.chg.toFixed(2) + "%" : "";
    const fit = b => { b.style.fontSize = ""; let fs = parseFloat(getComputedStyle(b).fontSize) || 15; while (b.scrollWidth > b.clientWidth + 0.5 && fs > 9){ fs -= 0.5; b.style.fontSize = fs + "px"; } };
    const val = k => {
      const btc = M.get("BTCUSDT"), eth = M.get("ETHUSDT"), g = M.get("XAUUSD") || M.get("XAUUSDT"), ss = (st && st.spotVol) ? st : null, sp = M.spotStats;
      const dir = p => p ? (p.chg >= 0 ? "up" : "down") : "";
      switch (k){
        case "vol": { const v = (st && st.spotVol ? st.spotVol : sp ? sp.vol : 0) + (st && st.futVol ? st.futVol : 0); return v ? [cv(v), "", "Spot + Futures"] : ["--", "", ""]; }
        case "spot": { const v = st && st.spotVol || sp && sp.vol; return [cv(v || null), "", "Binance"]; }
        case "fut": return [cv(st && st.futVol), "", "Binance"];
        case "ud": { const u = sp ? sp.up : st && st.up, d = sp ? sp.dn : st && st.dn; return u == null ? ["--", "", ""] : [`<span class="up">${u}</span> / <span class="down">${d}</span>`, "", "Spot pairs"]; }
        case "btc": return [btc ? M.fmtPx(btc) : "--", dir(btc), pc(btc)];
        case "eth": return [eth ? M.fmtPx(eth) : "--", dir(eth), pc(eth)];
        case "gold": return [g ? M.fmtPx(g) : "--", dir(g), pc(g)];
        case "liql": case "liqs": { const q = window.LIQ ? LIQ.market() : {st:"fail"};   // v7.4 (J): real OKX liquidation orders, last 24h
          return q.st === "ok" ? [cv(k === "liql" ? q.l : q.s), k === "liql" ? "up" : "down", q.label] : ["--", "", q.st === "load" ? "Loading…" : "Unavailable"]; }
      }
      return ["--", "", ""];
    };
    const ov = () => {
      if (!alive) return;
      if (!ovBox.firstChild) ovBox.innerHTML = CARDS.map(k => `<div class="mk-c" data-k="${k}"><span>${LBL[k]}</span><b class="num"></b><small class="num"></small></div>`).join("");
      CARDS.forEach(k => {
        const c = ovBox.querySelector(`[data-k="${k}"]`), b = c.querySelector("b"), sm = c.querySelector("small"), [t, cls, sub] = val(k);
        const sig = t + "|" + cls; if (b.dataset.sig !== sig){ b.dataset.sig = sig; b.innerHTML = t; b.className = "num " + (k === "ud" ? "" : cls); fit(b); }
        if (sm.textContent !== sub){ sm.textContent = sub; }
        sm.className = "num " + ((k === "btc" || k === "eth" || k === "gold") ? cls : "");
      });
    };
    const loadSt = () => { if (stBusy) return; stBusy = true; M.stats().then(x => { st = x; stBusy = false; ov(); }).catch(() => { stBusy = false; }); };
    ov(); loadSt(); const iv = setInterval(ov, 3000), iv2 = setInterval(loadSt, 60000); const off = bus.on("list", ov);
    const lqStop = window.LIQ ? LIQ.watch(LIQ.TOP, {live:false}) : null, lqOff = window.LIQ ? LIQ.on(ov) : null;
    ovBox.addEventListener("click", e => { const c = e.target.closest('[data-k="liql"],[data-k="liqs"]'); if (c && window.LIQ){ U.buzz && U.buzz(); LIQ.openMarket(); } });
    ovBox.querySelectorAll('[data-k="liql"],[data-k="liqs"]').forEach(c => { c.setAttribute("role", "button"); c.tabIndex = 0; c.setAttribute("aria-label", "Open liquidations"); });
    const offFit = () => { alive = false; clearInterval(iv2); };
    this.unmount = () => { ml.destroy(); clearInterval(iv); off(); offFit(); lqStop && lqStop(); lqOff && lqOff(); };
  }};
};
})();
