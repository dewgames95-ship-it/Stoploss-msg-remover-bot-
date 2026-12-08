/* js/srv-hdw.js: Real-mode client bridge for the HD wallet (backend/hdw.js). Only active when window.RW.RC() is true; Demo untouched.
   - Deposit (#/deposit -> coin -> network -> address + QR) and Withdraw (#/withdraw -> coin -> address/network/amount) use the same screens and
     markup as js/page-x2.js / js/assets3.js, fed with server data: real address per chain, enabled coins/networks, fees, minimums, history.
   - Admin (Cloud on): #/admin/realfin = Real money screen (seed status, hot wallets, destinations, coins/networks/fees, auto-pay, withdrawals queue,
     deposits, sweeps) and #/admin/hdw = server seed / xpub setup. The seed is sent once and never shown again. */
(function(){
const {esc, ic, store, bus, money, fmt, toast} = U;
const RC = () => !!(window.RW && RW.RC && RW.RC());
const applyReal = w => { try { window.RW && RW.applyReal && RW.applyReal(w); } catch {} };
const tstr = t => new Date(t).toLocaleString("en-US", {month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false});
const fnum = v => { const n = +v || 0; return n >= 1 ? fmt(n, 2).replace(/\.00$/, "") : String(+n.toFixed(8)); };
const trimN = v => String(+(+v).toFixed(8));

/* ---------- server data ---------- */
/* caches are tied to the logged-in session, so a second account on the same device never sees the first one's address */
let INFO = null, INFO_T = 0, INFO_K = "", LOADING = null;
const who = () => { try { return String(Cloud.token() || ""); } catch { return ""; } };
function info(force){
  if (!force && INFO && INFO_K === who() && Date.now() - INFO_T < 15e3) return Promise.resolve(INFO);
  if (LOADING) return LOADING;
  const k = who();
  LOADING = Cloud.call("wallet/hdw/info", {}).then(j => { INFO = j; INFO_T = Date.now(); INFO_K = k; applyReal(j.wallets); return j; }).finally(() => { LOADING = null; });
  return LOADING;
}
const ADDR = {};
async function addrOf(fam){ const k = who() + ":" + fam; if (ADDR[k]) return ADDR[k]; const j = await Cloud.call("wallet/hdw/address", {fam}); return (ADDR[k] = j.addr); }
const coinName = c => c === "USDT" ? "TetherUS" : c === "USDC" ? "USD Coin" : (window.COIN_NAMES && COIN_NAMES[c]) || c;
const netIcon = code => ({BSC: "BNB", ETH: "ETH", TRX: "TRX", POL: "POL", ARBITRUM: "ARB", OPTIMISM: "OP", BASE: "ETH", AVAXC: "AVAX", SOL: "SOL"}[code] || code);
const pxOf = (j, c) => c === "USDT" || c === "USDC" ? 1 : (+((j && j.px) || {})[c] || (window.M && M.get && M.get(c + "USDT") ? +M.get(c + "USDT").price : 0));
const RE = {evm: /^0x[0-9a-fA-F]{40}$/, tron: /^T[1-9A-HJ-NP-Za-km-z]{33}$/};
const depLabel = s => ({credited: ["Completed", "g"], crediting: ["Processing", ""], below_min: ["Below minimum", "r"], pending: ["Processing", ""]}[s] || [s, ""]);
/* v7.9: only USDT on BEP20 (network code BSC) is open for Real deposits / withdrawals; everything else is listed greyed as Unavailable */
/* v8.7: the server decides (HD wallet config, Admin -> Real money -> Networks): a coin / network is shown only when the server has it enabled for that use.
   Nothing is hard-coded here any more and unavailable ones are not listed at all. */
const isOpen = (x, k) => !!x && !!x[k];
const feeTxt = n => n ? fnum(n.fee) + " " + n.c : "--";
const UNAV = `<span class="hd-un">Unavailable</span>`;
const loadingHtml = `<div class="px-empty"><div class="spin"></div><p>Loading...</p></div>`;
const errHtml = m => `<div class="px-empty">${ic("info", 28, 1.5)}<p>${esc(m || "Could not load. Check your connection.")}</p></div>`;

/* ======================= DEPOSIT (same screens as js/page-x2.js) ======================= */
const dhead = (title, right) => `<header class="px-hd"><button class="icon-btn" data-back aria-label="Back">${ic("back", 20)}</button><h1>${esc(title)}</h1>${right || `<span style="width:40px"></span>`}</header>`;
function depHistory(coin){
  const l = ((INFO && INFO.deposits) || []).filter(d => !coin || d.coin === coin);
  U.sheet("Deposit history", l.length ? l.map(d => { const [t, k] = depLabel(d.status); return `<div class="wd-h"><div class="grow"><b>${esc(d.coin)} · ${esc(d.code || d.net)}</b><span>${tstr(d.t)}${d.tx ? " · " + esc(String(d.tx).slice(0, 10)) + "…" : ""}</span></div><div class="r"><b class="num">+${trimN(d.amt)}</b><em class="${k === "g" ? "ok" : "pr"}">${esc(t)}</em></div></div>`; }).join("") : `<div class="wd-emp">${ic("file", 28, 1.5)}<p>No deposits yet</p></div>`);
}
/* v7.9: pending / recent deposits from the server (wallet/hdw/info). The server gives status + tx, not a confirmation counter. */
function depStatusHtml(k, coin){
  const l = (k.deposits || []).filter(d => d.coin === coin).slice(0, 8);
  if (!l.length) return `<div class="px-empty">${ic("file", 28, 1.5)}<p>No ${esc(coin)} deposits found yet</p></div>`;
  return `<div class="px-grp">Deposits</div>` + l.map(d => {
    const [t, c] = depLabel(d.status), done = d.status === "credited", cn = (k.coins.find(x => x.net === d.net && x.c === d.coin) || {}).conf, tx = d.tx ? String(d.tx) : "";
    const cf = done ? (cn ? `${cn} / ${cn} confirmations` : "Confirmed") : d.status === "below_min" ? "Below minimum, not credited" : `Confirming${cn ? " (needs " + cn + ")" : ""}`;
    return `<div class="px-row hd-dr"><span class="px-ico ${c}">${ic(done ? "check" : "clock", 16)}</span><div class="grow"><b class="num">+${trimN(d.amt)} ${esc(d.coin)}</b><div class="px-mut">${esc(d.code || d.net)} · ${tstr(d.t)}</div><div class="px-mut">${esc(cf)}${tx ? " · Tx " + esc(tx.slice(0, 8)) + "…" + esc(tx.slice(-4)) : ""}</div></div><span class="px-mut">${esc(t)}</span></div>`;
  }).join("");
}
function rDeposit(params){
  const coin = (params[0] || "").toUpperCase(), net = (params[1] || "").toUpperCase();
  if (!coin) return rSelectCoin();
  if (!net) return rChooseNet(coin);
  return rDepositPage(coin, net);
}
function rSelectCoin(){
  const html = `<div class="px-page">${dhead("Select Currency")}
    <label class="px-search">${ic("search", 16)}<input id="cq" placeholder="Search coins" autocomplete="off" aria-label="Search coins"></label>
    <div id="cl">${loadingHtml}</div></div>`;
  return {html, title: "Deposit", async mount(r){
    let j; try { j = await info(); } catch (e) { r.querySelector("#cl").innerHTML = errHtml(e.message); return; }
    if (!j.ready){ r.querySelector("#cl").innerHTML = errHtml("Deposits are not open yet. Please check back soon."); return; }
    const okC = c => j.coins.some(x => x.c === c && isOpen(x, "dep"));
    const all = [...new Set(j.coins.map(c => c.c))].filter(okC).sort((a, b) => (a === "USDT" ? -1 : b === "USDT" ? 1 : a.localeCompare(b)));
    const netsOf = c => j.coins.filter(x => x.c === c && isOpen(x, "dep")).map(x => x.code).join(" · ");
    const row = c => `<a class="px-row" href="#/deposit/${c}">${UI.coinImg(c, 36)}<div class="grow"><b>${c}</b><div class="px-mut">${esc(coinName(c))} · ${esc(netsOf(c))} · No fee</div></div><span style="color:var(--muted)">${ic("chev", 16)}</span></a>`;
    const render = q => {
      const box = r.querySelector("#cl"); q = (q || "").trim().toUpperCase();
      if (q){ const l = all.filter(c => c.includes(q) || coinName(c).toUpperCase().includes(q)); box.innerHTML = `<div style="padding-top:8px">${l.map(row).join("") || `<div class="px-empty">${ic("search", 28, 1.5)}<p>No coins found</p></div>`}</div>`; return; }
      const pop = ["USDT", "USDC", "ETH", "BNB", "TRX", "SOL"].filter(c => all.includes(c));
      box.innerHTML = `${pop.length ? '<div class="px-grp">Popular</div>' : ""}<div class="px-chips" style="padding-bottom:6px">${pop.map(c => `<button data-go="${c}" style="display:inline-flex;align-items:center;gap:6px;height:34px">${UI.coinImg(c, 18)}${c}</button>`).join("")}</div>
        <div class="px-grp">All coins</div>${all.map(row).join("")}`;
      box.querySelectorAll("[data-go]").forEach(b => b.onclick = () => location.hash = "#/deposit/" + b.dataset.go);
    };
    render(); r.querySelector("#cq").addEventListener("input", e => render(e.target.value));
  }};
}
function rChooseNet(coin){
  const html = `<div class="px-page">${dhead("Choose Network")}
    <div class="px-row" style="border:0;padding:4px 0 8px">${UI.coinImg(coin, 32)}<div class="grow"><b>${esc(coin)}</b><div class="px-mut">${esc(coinName(coin))}</div></div></div>
    <div id="nl">${loadingHtml}</div></div>`;
  return {html, title: "Choose Network", async mount(r){
    let j; try { j = await info(); } catch (e) { r.querySelector("#nl").innerHTML = errHtml(e.message); return; }
    const nets = j.coins.filter(c => c.c === coin && isOpen(c, "dep"));
    const box = r.querySelector("#nl");
    if (!nets.length){ box.innerHTML = errHtml(`${coin} deposits are closed right now.`); return; }
    let sel = nets[0].code;   /* the first network is pre-selected */
    const draw = () => {
      box.innerHTML = nets.map(n => `<button type="button" class="px-net hd-nsel ${n.code === sel ? "on" : ""}" data-k="${n.code}" aria-pressed="${n.code === sel}">${UI.coinImg(netIcon(n.code), 32)}<div class="grow"><div class="tt">${esc(n.code)}<small>${esc(n.name)}</small></div><div class="mm">Min. deposit ${fnum(n.minDep)} ${esc(coin)} · Fee: none · ~${n.eta} min</div></div><span class="hd-rd">${n.code === sel ? ic("check", 18, 2.6) : ""}</span></button>`).join("") +
        `<button type="button" class="px-btn pri blk lg" data-go style="margin:14px 0 10px;width:100%;box-sizing:border-box">Continue</button><div class="px-notice">${ic("info", 14)}<span>Only networks enabled by ${esc(window.CONFIG.APP_NAME)} are listed. Deposits are credited to your Spot account in USDT at the current price.</span></div>`;
      box.querySelectorAll("[data-k]").forEach(b => b.onclick = () => { sel = b.dataset.k; draw(); });
      box.querySelector("[data-go]").onclick = () => { location.hash = `#/deposit/${coin}/${sel}`; };
    };
    draw();
  }};
}
function rDepositPage(coin, code){
  const html = `<div class="px-page">${dhead("Deposit " + coin, `<button class="icon-btn" data-hist aria-label="History">${ic("clockh", 20, 1.7)}</button>`)}<div id="dp">${loadingHtml}</div></div>`;
  return {html, title: "Deposit " + coin, async mount(r){
    r.querySelector("[data-hist]").onclick = () => depHistory(coin);
    const box = r.querySelector("#dp");
    let j, n, addr;
    try { j = await info(); n = j.coins.find(c => c.c === coin && c.code === code && isOpen(c, "dep")); if (!n) throw new Error(`${coin} on ${code} is not available for deposit right now.`); addr = await addrOf(n.fam); }
    catch (e) { box.innerHTML = errHtml(e.message); return; }
    box.innerHTML = `<a class="px-net" href="#/deposit/${coin}">${UI.coinImg(coin, 32)}<div class="grow"><div class="px-mut">Network</div><div class="tt" style="margin-top:1px">${esc(n.code)}<small>${esc(n.name)}</small></div></div><span style="color:var(--muted)">${ic("chev", 16)}</span></a>
      <div class="px-sec" style="text-align:center;border:0;padding-bottom:12px"><div class="px-qr" id="qr"></div>
        <div class="px-mut" style="text-align:left;margin-bottom:6px">Deposit address</div>
        <div class="px-addr"><div class="a num" style="text-align:left"><em>${esc(addr.slice(0, 8))}</em>${esc(addr.slice(8, -6))}<em>${esc(addr.slice(-6))}</em></div><button class="icon-btn" data-copy aria-label="Copy address" style="color:var(--brand)">${ic("copy", 18)}</button></div></div>
      <div style="padding:0 0 12px;border-bottom:1px solid var(--line)">
        <div class="px-kv"><span>Deposit to</span><b>Spot account</b></div>
        <div class="px-kv"><span>Minimum deposit</span><b class="num">${fnum(n.minDep)} ${esc(coin)}</b></div>
        <div class="px-kv"><span>Credited after</span><b>${n.fam === "tron" ? "Network confirmation" : n.fam === "sol" ? "Finalized (about 1 min)" : n.conf + " confirmations"}</b></div>
        <div class="px-kv"><span>Deposit fee</span><b>No deposit fee</b></div>
        <div class="px-kv"><span>Network</span><b>${esc(n.name)} (${esc(n.code)})</b></div>
        <div class="px-kv"><span>Estimated arrival</span><b>~${n.eta} min</b></div></div>
      <div class="px-notice" style="margin-top:14px">${ic("info", 14)}<span>Send only <b>${esc(coin)}</b> on <b>${esc(n.name)}</b> to this address. Other coins or networks can be lost. Deposits below the minimum are not credited.${coin === "USDT" ? "" : " Credited in USDT at the current price."}</span></div>
      <div id="dws" style="margin-top:14px"></div><button type="button" class="px-btn pri blk lg" data-chk style="margin-top:12px">Check deposit status</button><div id="dst"></div>`;
    const q = box.querySelector("#qr");
    try { const qr = window.qrcode(0, "M"); qr.addData(addr); qr.make(); q.innerHTML = `${qr.createSvgTag({cellSize: 5, margin: 0, scalable: true})}<span class="lg">${UI.coinImg(coin, 30)}</span>`; q.querySelector("svg").setAttribute("style", "width:100%;height:100%"); } catch { q.innerHTML = `<div class="px-empty">${ic("qr", 32, 1.4)}</div>`; }
    box.querySelector("[data-copy]").onclick = () => U.copyText(addr, "Address copied");
    const chk = box.querySelector("[data-chk]"), dst = box.querySelector("#dst");
    chk.onclick = async () => {
      chk.disabled = true; chk.textContent = "Checking..."; dst.innerHTML = loadingHtml;
      try { const k = await info(true); dst.innerHTML = depStatusHtml(k, coin); } catch (e) { dst.innerHTML = errHtml(e.message); }
      chk.disabled = false; chk.textContent = "Check deposit status";
    };
    /* v8.7 live watch: ask the server every 5 s for up to 10 minutes whether a deposit to this account showed up (wallet/hdw/depwatch) */
    const t0 = Date.now(), seen = new Set(((INFO && INFO.deposits) || []).map(d => d.id)), WATCH_MS = 10 * 60e3, EVERY = 5e3;
    let timer = 0, busy = false, stopped = false;
    const ws = box.querySelector("#dws");
    const fin = d => { if (d.status !== "credited" || stopped) return false; stopped = true; clearInterval(timer); INFO_T = 0;
      const t = `${trimN(d.amt)} ${d.coin}`, usd = d.coin === "USDT" ? "" : ` (≈ ${fmt(+d.usd || 0, 2)} USDT)`;
      ws.innerHTML = `<div class="px-notice hd-ok">${ic("check", 16, 2.4)}<span><b>Deposit confirmed.</b> +${esc(t)}${esc(usd)} credited to your Spot wallet.</span></div>`;
      U.fx && U.fx("claim");
      U.sheet("Deposit received", `<div class="hd-pop"><span class="hd-pi">${ic("check", 30, 2.4)}</span><h2>+${esc(t)}</h2><p>${esc(d.nname || d.code || "")} deposit is confirmed${esc(usd)} and credited to your Spot wallet.</p><a class="btn btn-primary btn-block" href="#/assets">View Assets</a></div>`, el => { el.querySelectorAll("a.btn").forEach(a => a.addEventListener("click", () => U.closeLayer())); });
      try { Cloud.sync && Cloud.sync(); } catch {}   /* brings the server notification ("Deposit received") into the notification list */
      return true; };
    const show = list => {
      const mine = list.filter(d => d.coin === coin && (!d.code || d.code === code));
      const fresh = mine.filter(d => !seen.has(d.id) || d.status !== "credited");
      if (!fresh.length) return;
      for (const d of fresh) if (fin(d)) return;
      const d = fresh[0], cn = n.conf;
      ws.innerHTML = `<div class="px-notice">${ic("clock", 16, 2)}<span><b>Deposit found:</b> +${esc(trimN(d.amt))} ${esc(d.coin)}. ${d.status === "below_min" ? "Below the minimum, it will not be credited." : "Confirming" + (cn ? " (needs " + cn + " confirmations)" : "") + ". It is credited to Spot automatically."}</span></div>`;
    };
    const poll = async () => {
      if (!r.isConnected || stopped) return clearInterval(timer);
      if (Date.now() - t0 > WATCH_MS){ stopped = true; clearInterval(timer); ws.innerHTML = `<div class="px-mut" style="padding:8px 0">Live check stopped after 10 minutes. Tap "Check deposit status" any time.</div>`; return; }
      if (busy || document.hidden) return; busy = true;
      try { const k = await Cloud.call("wallet/hdw/depwatch", {since: t0 - 60e3}); if (k.wallets) applyReal(k.wallets); show(k.deposits || []); } catch {} finally { busy = false; }
    };
    ws.innerHTML = `<div class="px-mut hd-wait"><i class="hd-dot"></i>Waiting for your deposit. Checking every 5 seconds for 10 minutes.</div>`;
    timer = setInterval(poll, EVERY); poll();
    this.unmount = () => { stopped = true; clearInterval(timer); };
  }};
}

/* ======================= WITHDRAW (same screens as js/assets3.js) ======================= */
const whead = (title, right) => `<header class="page-head"><button class="icon-btn" data-back aria-label="Go back">${ic("back", 22)}</button><h1 class="h1 ellipsis" style="text-align:center">${esc(title)}</h1>${right || `<span style="width:40px"></span>`}</header>`;
const histBtn = `<button class="icon-btn" data-wh aria-label="Withdrawal history">${ic("history", 22)}</button>`;
const dpOf = c => c === "USDT" || c === "USDC" ? 2 : c === "BTC" ? 6 : c === "ETH" ? 5 : c === "TRX" || c === "POL" ? 2 : 4;
async function wdHistory(){
  try { await info(true); } catch {}
  const l = (INFO && INFO.withdrawals) || [];
  U.sheet("Withdrawal history", l.length ? l.map(x => `<div class="wd-h"><div class="grow"><b>${esc(x.coin)} · ${esc(x.nname || x.net)}</b><span>${tstr(x.t)} · ${esc(String(x.addr || "").slice(0, 8))}…${esc(String(x.addr || "").slice(-6))}${x.tx ? " · Tx " + esc(String(x.tx).slice(0, 10)) + "…" : ""}</span></div><div class="r"><b class="num">-${trimN(x.amt)}</b><em class="${x.label === "Completed" ? "ok" : x.status === "cancelled" || x.status === "rejected" ? "" : "pr"}">${esc(x.label)}</em></div></div>`).join("") : `<div class="wd-emp">${ic("file", 28, 1.5)}<p>No withdrawals yet</p></div>`);
}
const usdt = w => (+store.wb(w) || 0);
/* v8.6 Admin per-user controls + Fund Password state (auth/wdstate): stop message shown when the user taps Withdraw, limits */
let WS = null;
const wdState = () => Cloud.call("auth/wdstate", {}).then(j => (WS = j)).catch(() => WS);
const stopBox = () => window.WD_NOTICE ? WD_NOTICE(WS && WS.stop ? WS : null) : U.confirmBox("Withdrawals unavailable", (WS && WS.msg) || "Withdrawals are not available on your account right now. Please contact support.", "OK");   /* v8.6 admin notice popup (js/wdnotice.js) */
const easyFp = v => /^(\d)\1{5}$/.test(v) || "01234567890".includes(v) || "09876543210".includes(v);
const fpField = (id, ph) => `<input class="pm-in wd-fp" id="${id}" type="password" inputmode="numeric" maxlength="6" pattern="[0-9]*" autocomplete="off" placeholder="${esc(ph)}" aria-label="${esc(ph)}">`;
function rWithdraw(params){
  const c = String((params && params[0]) || "").toUpperCase();
  const pg = c ? rChainPage(c) : rPickPage();
  return window.NTMedia ? NTMedia.wrapPage(pg) : pg;   /* v9.2 admin Withdraw video (nothing set = unchanged) */
}
function rPickPage(){
  let q = "", hide0 = false, j = null;
  const html = whead("Select Assets", histBtn) + `<div class="wd-pg"><label class="wd-search">${ic("search", 16)}<input id="wq" placeholder="Search" autocomplete="off" aria-label="Search coins"></label>
    <label class="wd-chk"><input type="checkbox" id="wz"><i></i><span>Hide 0 balances</span></label><div id="wl">${loadingHtml}</div></div>`;
  return {html, title: "Withdraw", async mount(r){
    r.querySelector("[data-wh]").onclick = wdHistory;
    const draw = () => {
      if (!j) return;
      const tot = usdt("funding") + usdt("spot");
      const okW = c => j.coins.some(x => x.c === c && isOpen(x, "wd"));
      const wnets = c => j.coins.filter(x => x.c === c && isOpen(x, "wd"));
      const rows = [...new Set(j.coins.map(c => c.c))].filter(okW).map(c => { const p = pxOf(j, c); return {c, n: coinName(c), a: p ? tot / p : 0, v: tot, ok: okW(c)}; })
        .filter(x => (!hide0 || !x.ok || x.a > 0) && (!q || (x.c + x.n).toUpperCase().includes(q.toUpperCase()))).sort((a, b) => (b.ok - a.ok) || a.c.localeCompare(b.c));
      r.querySelector("#wl").innerHTML = rows.map(x => `<button class="wd-coin" data-c="${esc(x.c)}">${UI.coinImg(x.c, 36)}<div class="grow"><b>${esc(x.c)}</b><span>${esc(x.n)}</span><span class="hd-nf">${wnets(x.c).map(n => esc(n.code) + " · Fee " + esc(feeTxt(n))).join("  |  ")}</span></div><div class="r"><b class="num">${fmt(x.a, x.c === "USDT" || x.c === "USDC" ? 2 : 6)}</b><span class="num">≈ $${money(x.v)}</span></div></button>`).join("") || `<div class="wd-emp">${ic("search", 28, 1.5)}<p>No assets found</p></div>`;
    };
    r.querySelector("#wq").oninput = e => { q = e.target.value.trim(); draw(); };
    r.querySelector("#wz").onchange = e => { hide0 = e.target.checked; draw(); };
    r.addEventListener("click", e => { const b = e.target.closest("[data-c]"); if (b) location.hash = "#/withdraw/" + b.dataset.c; });
    try { j = await info(); draw(); } catch (e) { r.querySelector("#wl").innerHTML = errHtml(e.message); }
    wdState().then(w => { if (w && w.stop) stopBox(); });
    this.unmount = bus.on("balance", draw);
  }};
}
function rChainPage(coin){
  const DP = dpOf(coin), K = Math.pow(10, DP), st = {net: null, from: {funding: true, spot: true}};
  let j = null, nets = [], allNets = [], px = 0;
  const html = whead(coin + " On-chain", histBtn) + `<div class="wd-pg wd-ch">
    <label class="wd-l" for="wad">${coin} address</label>
    <div class="wd-f"><input id="wad" placeholder="Enter Address" autocomplete="off" autocapitalize="off" spellcheck="false"><button type="button" data-paste aria-label="Paste">${ic("copy", 20, 1.7)}</button><button type="button" data-scan aria-label="Scan QR">${ic("qr", 20, 1.7)}</button></div>
    <div class="wd-er" id="e1"></div>
    <div class="wd-l">Network</div>
    <button class="wd-f wd-sel" id="wnet" type="button"><span id="wnn" class="ph">Select Network</span>${ic("chevd", 18, 2)}</button>
    <div class="wd-er" id="e2"></div>
    <div class="wd-l">Withdrawal amount</div>
    <div class="wd-f"><input id="wam" type="number" inputmode="decimal" placeholder="Min. --" autocomplete="off"><span class="u">${coin}</span><i class="v"></i><button type="button" class="all" data-all>All</button></div>
    <div class="wd-er" id="e3"></div>
    <div class="wd-av"><span>Available</span><b class="num" id="wav">0.00 ${coin}</b></div>
    <div class="wd-av" id="wlim" hidden><span>Limit</span><b class="num" id="wlv"></b></div>
    <label class="wd-ac"><input type="checkbox" data-a="funding" checked><i></i><span>Funding Account</span><b class="num" id="wfb">--</b></label>
    <label class="wd-ac"><input type="checkbox" data-a="spot" checked><i></i><span>Spot Account</span><b class="num" id="wsb">--</b></label>
    <button class="wd-rm" type="button" data-rm>Remarks ${ic("chevd", 16, 2)}</button><textarea id="wrm" class="wd-rt" hidden rows="2" maxlength="60" placeholder="Optional note"></textarea>
    <p class="wd-note">Always check the address and network before you confirm. Withdrawals to a wrong network cannot be recovered.</p></div>
    <div class="wd-bar"><div><b class="num" id="wrc">-- ${coin}</b><span id="wfe">Fee: --</span></div><button class="btn btn-primary wd-go" id="wgo">Withdraw</button></div>`;
  return {html, title: coin + " On-chain", async mount(r){
    document.body.classList.add("no-nav");
    const $ = q => r.querySelector(q), A = $("#wam"), AD = $("#wad");
    const inCoin = u => px ? u / px : 0;
    const avail = () => inCoin((st.from.funding ? usdt("funding") : 0) + (st.from.spot ? usdt("spot") : 0));
    const upd = () => {
      const n = st.net, v = +A.value || 0;
      $("#wfb").textContent = (coin === "USDT" ? "" : "≈ ") + fmt(inCoin(usdt("funding")), DP) + " " + coin; $("#wsb").textContent = (coin === "USDT" ? "" : "≈ ") + fmt(inCoin(usdt("spot")), DP) + " " + coin;
      $("#wav").textContent = fmt(avail(), DP) + " " + coin; A.placeholder = "Min. " + (n ? fnum(n.minWd) : "--");
      $("#wnn").textContent = n ? n.name : "Select Network"; $("#wnn").classList.toggle("ph", !n);
      $("#wrc").textContent = n && v > 0 ? fmt(Math.max(0, v - (+n.fee)), DP) + " " + coin : "-- " + coin;
      $("#wfe").textContent = "Fee: " + (n ? fnum(n.fee) : "--") + " " + coin;
    };
    const setErr = (id, m) => { $(id).textContent = m || ""; };
    const netSheet = () => U.sheet("Select withdrawal network", `<div class="wd-warn">${ic("info", 16, 2)}<span>Please ensure you select the same network on ${esc(window.CONFIG.APP_NAME)} and the receiving platform to avoid loss of assets.</span></div>${nets.map(n => `<button class="wd-net ${st.net && st.net.code === n.code ? "on" : ""}" data-k="${n.code}"><b>${esc(n.name)}</b><span>Fee: ${fnum(n.fee)} ${coin}</span><span>Minimum withdrawal: ${fnum(n.minWd)} ${coin}</span><span>Est. arrival time ≈ ${n.eta} min</span></button>`).join("")}`, el => {
      el.querySelectorAll("[data-k]").forEach(b => b.onclick = () => { st.net = nets.find(x => x.code === b.dataset.k); U.closeLayer(); setErr("#e2"); upd(); });
    });
    $("#wnet").onclick = () => allNets.length ? netSheet() : toast(`${coin} withdrawals are closed right now`, "info");
    $("[data-wh]").onclick = wdHistory;
    $("[data-rm]").onclick = () => { const t = $("#wrm"); t.hidden = !t.hidden; if (!t.hidden) t.focus(); };
    $("[data-all]").onclick = () => { A.value = Math.floor(avail() * K) / K || ""; setErr("#e3"); upd(); };
    $("[data-paste]").onclick = async () => { try { AD.value = (await navigator.clipboard.readText()).trim(); setErr("#e1"); } catch { toast("Clipboard unavailable. Paste into the field manually.", "info"); } };
    const applyScan = d => {
      const fam = d.fam === "trx" ? "tron" : d.fam, list = nets.filter(n => n.fam === fam);
      if (!list.length) return toast(`This address can not receive ${coin} here`, "bad");
      AD.value = d.addr; setErr("#e1"); toast("Address scanned", "ok");
      if (list.length === 1){ st.net = list[0]; setErr("#e2"); upd(); } else netSheet();
    };
    $("[data-scan]").onclick = () => window.WDSCAN ? WDSCAN.open(applyScan) : toast("Scanner unavailable", "info");
    r.querySelectorAll("[data-a]").forEach(c => c.onchange = () => { st.from[c.dataset.a] = c.checked; upd(); });
    A.oninput = () => { setErr("#e3"); upd(); }; AD.oninput = () => setErr("#e1");
    const limTxt = () => WS && WS.maxReq ? fnum(WS.maxReq) + " USDT per withdrawal" : "";
    const showLim = () => { const t = limTxt(); $("#wlim").hidden = !t; $("#wlv").textContent = t; };
    $("#wgo").onclick = () => {
      if (WS && WS.stop) return stopBox();
      const n = st.net, v = Math.round((+A.value) * K) / K, ad = AD.value.trim(); let bad = false;
      if (!ad){ setErr("#e1", "Enter a withdrawal address"); bad = true; }
      if (!n){ setErr("#e2", "Select a network"); bad = true; }
      else if (ad && !RE[n.fam].test(ad)){ setErr("#e1", `Invalid ${n.name} address format`); bad = true; }
      if (!(v > 0)){ setErr("#e3", "Enter an amount"); bad = true; }
      else if (n && v < n.minWd - 1e-9){ setErr("#e3", `Minimum withdrawal is ${fnum(n.minWd)} ${coin}`); bad = true; }
      else if (n && v <= n.fee){ setErr("#e3", "Amount must be greater than the fee"); bad = true; }
      else if (v > avail() + 1e-9){ setErr("#e3", "Insufficient balance in the selected accounts"); bad = true; }
      else if (WS && WS.maxReq && v * (px || 1) > WS.maxReq + 1e-9){ setErr("#e3", `The most you can withdraw at once is ${fnum(WS.maxReq)} USDT`); bad = true; }
      if (bad) return U.fx && U.fx("err");
      const rcv = Math.round((v - (+n.fee)) * K) / K;
      U.sheet("Confirm withdrawal", `<div class="wd-cf"><div><span>Network</span><b>${esc(n.name)}</b></div><div><span>Address</span><b class="mono">${esc(ad)}</b></div><div><span>Amount</span><b class="num">${fmt(v, DP)} ${coin}</b></div><div><span>Fee</span><b class="num">${fnum(n.fee)} ${coin}</b></div><div><span>Receive amount</span><b class="num">${fmt(rcv, DP)} ${coin}</b></div><div><span>Est. arrival</span><b>≈ ${n.eta} min</b></div></div>
        ${WS && WS.fp ? `<div class="wd-fpb"><div class="wd-l">Fund Password</div>${fpField("wfp", "6-digit Fund Password")}</div>` : `<div class="wd-fpb"><div class="wd-l">Set your Fund Password</div><p class="wd-note" style="margin:0 0 8px">You need a 6-digit Fund Password to withdraw. Set it here once, then the withdrawal continues.</p><input class="pm-in" id="wfl" type="password" autocomplete="current-password" placeholder="Login password" aria-label="Login password">${fpField("wfn", "New 6-digit Fund Password")}${fpField("wfc", "Confirm Fund Password")}</div>`}
        <div class="pm-err" id="wfe2"></div>
        <button class="btn btn-primary wd-cfm" data-ok>Confirm withdrawal</button>`, el => {
        const b = el.querySelector("[data-ok]");
        const fv = id => (el.querySelector(id) ? el.querySelector(id).value : "").trim(), er = el.querySelector("#wfe2");
        b.onclick = async () => {
          let fp = "";
          if (WS && WS.fp){ fp = fv("#wfp").replace(/\D/g, ""); if (fp.length !== 6) return er.textContent = "Enter your 6-digit Fund Password."; }
          else {
            fp = fv("#wfn").replace(/\D/g, "");
            if (!fv("#wfl")) return er.textContent = "Enter your login password.";
            if (fp.length !== 6) return er.textContent = "Fund Password must be exactly 6 digits.";
            if (easyFp(fp)) return er.textContent = "Too easy to guess. Choose another 6 digits.";
            if (fp !== fv("#wfc")) return er.textContent = "The two Fund Passwords do not match.";
          }
          er.textContent = ""; b.disabled = true;
          if (!(WS && WS.fp)){
            try { await Cloud.call("auth/fundpass", {pass: fv("#wfl"), fp}); WS = Object.assign(WS || {}, {fp: true}); toast("Fund Password set", "ok"); }
            catch (e){ b.disabled = false; er.textContent = e.message || "Could not set the Fund Password"; return; }
          }
          try {
            const res = await Cloud.call("wallet/hdw/withdraw", {coin, net: n.net, addr: ad, amount: v.toFixed(DP), from: st.from, note: $("#wrm").value.trim(), fundpass: fp});
            applyReal(res.wallets); INFO_T = 0; U.fx && U.fx("claim"); U.closeLayer();
            toast(`Withdrawal submitted: ${fmt(v, DP)} ${coin}`, "ok");
            location.hash = "#/assets/fund";
          } catch (e) { b.disabled = false; if (e.cancel) return; if (e.status === 403 && /^WD_STOP:|contact support|not available/i.test(e.message || "")) { U.closeLayer(); wdState(); return stopBox(); } U.closeLayer(); toast(e.message || "Withdrawal failed", "bad"); }
        };
      });
    };
    try {
      j = await info(); allNets = j.coins.filter(c => c.c === coin && isOpen(c, "wd")); nets = allNets.filter(c => isOpen(c, "wd")); px = pxOf(j, coin); if (nets.length) st.net = nets[0];   /* first network pre-selected */
      if (!nets.length) toast(`${coin} withdrawals are closed right now`, "info");
      try { const pd = JSON.parse(sessionStorage.getItem("wd_scan") || "null"); sessionStorage.removeItem("wd_scan"); if (pd && pd.coin === coin && Date.now() - pd.t < 15000) setTimeout(() => applyScan({addr: pd.addr, fam: pd.fam}), 60); } catch {}
    } catch (e) { toast(e.message || "Could not load", "bad"); }
    upd();
    wdState().then(w => { showLim(); if (w && w.stop) stopBox(); });
    const off = bus.on("balance", upd);
    this.unmount = () => { off(); document.body.classList.remove("no-nav"); };
  }};
}

/* wrap the existing pages: Real -> server versions, Demo -> untouched */
function wire(){
  const dep = Pages.deposit, wd = Pages.withdraw;
  if (dep && !dep.__hdw){ const g = function(...a){ return RC() ? rDeposit(a[0] || []) : dep.apply(this, a); }; g.__hdw = g.__rw = true; Pages.deposit = g; }
  if (wd && !wd.__hdw){ const g = function(...a){ return RC() ? rWithdraw(a[0] || []) : wd.apply(this, a); }; g.__hdw = g.__rw = true; Pages.withdraw = g; }
}
wire(); addEventListener("load", wire);

/* ======================= ADMIN ======================= */
/* v7.9: admin code is loaded only for admins (js/admload.js); this part runs when it arrives */
onAdmin(X => {
if (!X.V) return;
const {V, I, card, secH, kv, field, empty, tog, chips, bindChips, pill} = X;
const TIPS = X.TIPS;
try { const st = document.createElement("style"); st.textContent = `.hd-tw{overflow-x:auto;margin:0 -4px 10px}.hd-t{width:100%;border-collapse:collapse;font-size:12.5px}.hd-t th{text-align:left;font-weight:600;color:var(--muted);padding:6px 4px;white-space:nowrap}
.hd-t td{padding:5px 4px;border-top:1px solid var(--line);vertical-align:middle}.hd-t td small{display:block;color:var(--muted);font-size:11px}.hd-t input[type=number]{width:74px;min-height:32px;padding:4px 6px;border-radius:8px;border:1px solid var(--line);background:var(--card-2,transparent);color:inherit}
.a2-adv{margin:10px 0}.a2-adv summary{cursor:pointer;font-weight:600;padding:6px 0;display:flex;align-items:center;gap:6px}.hd-nets label{margin-left:8px;font-weight:500}.a2-kv b .mono{overflow-wrap:anywhere;word-break:break-all}`; document.head.appendChild(st); } catch {}
TIPS.realfin = ["Real money (server)", "<p>Real balances live on the server. Every user gets their own deposit address (one for all EVM networks, one for TRON). Deposits are found by the server every few minutes and credited to the user's Spot wallet in USDT.</p><p>Withdrawals are held from the user at once. Small ones can be paid automatically from the hot wallet; the rest wait here for you.</p>"];
TIPS.hdseed = ["Seed and keys", "<p><b>Seed on server</b>: the server can sign. It pays withdrawals from the hot wallet and moves (sweeps) deposits to your destination address. The seed is stored encrypted with the server secret SEED_KEY and is never shown again.</p><p><b>xpub (watch-only)</b>: the server only creates addresses and credits deposits. You pay withdrawals yourself and tap Mark paid.</p>"];
TIPS.hdhot = ["Hot wallets", "<p>The hot wallet pays withdrawals and sends a little gas to deposit addresses before a token sweep. Keep some of the native coin on each network (ETH, BNB, POL, AVAX, TRX) plus the stablecoins you want to pay out automatically.</p><p>EVM hot wallet: m/44'/60'/1'/0/0 (one address for all EVM networks). TRON: m/44'/195'/1'/0/0.</p>"];
TIPS.hddest = ["Destination addresses", "<p>After a deposit is credited, the server moves the coins from the user's deposit address to this address (a <b>sweep</b>). Use your cold wallet, or the hot wallet address if you want deposits to fund payouts.</p><p>Empty = no sweeps; coins stay on the deposit addresses.</p>"];
TIPS.hdauto = ["Auto-pay", "<p>When on, a withdrawal between the minimum and maximum is paid from the hot wallet within about a minute.</p><p>Larger ones, a second withdrawal to the same address inside the cooldown, or anything over the daily limit wait for you. If the hot wallet is short, the request also waits here.</p>"];
TIPS.hdcoins = ["Coins, networks and fees", "<p><b>Dep / Wd</b> switch deposits and withdrawals on or off. A network switch closes every coin on it.</p><p><b>Fee</b> and <b>Min wd</b> are in the coin (like Binance). <b>Min dep</b>: smaller deposits are not credited. <b>Sweep min</b> (USDT value): smaller balances wait on the deposit address until more arrives, so gas is not wasted.</p>"];
TIPS.hdwds = ["Withdrawals", "<p><b>Pay now</b>: the server signs and sends from the hot wallet. <b>Mark paid</b>: you sent it yourself (add the transaction hash). <b>Cancel</b>: the money goes back to the user and they see your reason.</p><p>A failed payout keeps the money held until you retry, mark paid or cancel.</p>"];
TIPS.hdsweeps = ["Sweeps", "<p>Moves from deposit addresses to your destination. <b>Waiting</b> = below the sweep minimum or no destination. <b>Retry</b> runs a failed one again; <b>Sweep now</b> ignores the minimum.</p>"];
TIPS.hdadv = ["Advanced", "<p><b>Cooldown</b>: after a withdrawal to an address, the next one to the same address inside this time waits for you. <b>Daily auto limit</b>: total auto-paid in 24 hours.</p><p><b>RPC</b>: your own node URL per network (for example from Alchemy or Infura). Empty = public nodes.</p>"];
const f2 = v => (Math.round((+v || 0) * 100) / 100).toLocaleString("en-US", {minimumFractionDigits: 2, maximumFractionDigits: 2});
const shortA = a => a ? String(a).slice(0, 10) + "…" + String(a).slice(-6) : "";
const WDS = {review: ["Waiting", "wn"], queued: ["Auto queue", ""], sending: ["Sending", ""], sent: ["Sent", ""], failed: ["Failed", "dn"], paid: ["Paid", "up"], cancelled: ["Cancelled", ""]};
const SWS = {new: ["Queued", ""], wait: ["Waiting", "wn"], gas_sent: ["Gas sent", ""], sent: ["Sent", ""], done: ["Done", "up"], failed: ["Failed", "dn"]};
const sp = (m, k) => { const [t, c] = m[k] || [k, ""]; return pill ? pill(t, c) : `<i>${esc(t)}</i>`; };

function keySheet(uid, fam, name){
  U.sheet("Private key", `<div class="a2-sh"><p class="a2-hint">This shows the private key of ${esc(name || "this user")}'s ${fam.toUpperCase()} deposit address. Anyone with it can move the coins on that address. It is shown once and the view is logged.</p><button class="a2-b dng" id="hkok">Show private key</button><div id="hkbox"></div></div>`, el => {
    el.querySelector("#hkok").onclick = async () => {
      if (!await U.confirmBox("Show private key?", "Only do this on your own device. Never share or paste it into websites.", "Show", true)) return;
      try { const j = await Cloud.call("admin/hdw/key", {uid, fam, confirm: "SHOW KEY"});
        el.querySelector("#hkok").remove();
        el.querySelector("#hkbox").innerHTML = `${kv("Address", `<span class="mono">${esc(j.addr)}</span>`)}<div class="a2-addr"><span class="mono" style="overflow-wrap:anywhere">${esc(j.key)}</span><button class="a2-ib sm" data-cp aria-label="Copy key">${I("copy", 14)}</button></div>`;
        el.querySelector("[data-cp]").onclick = () => U.copyText(j.key, "Key copied");
      } catch (e) { toast(e.message, "bad"); }
    };
  });
}

V.realfin = () => {
  const html = `<div id="hdx"><p class="a2-hint">Loading...</p></div>`;
  return {title: "Real money", noMode: true, layout: "c2", html, async mount(r){
    const box = r.querySelector("#hdx");
    const load = async () => {
      let s, L; try { [s, L] = await Promise.all([Cloud.call("admin/hdw/status", {}), Cloud.call("admin/hdw/lists", {})]); } catch (e) { box.innerHTML = empty(esc(e.message || "Could not load")); return; }
      const tot = Object.values(L.totals || {}).reduce((a, b) => a + b, 0), open = L.wds.filter(w => ["review", "failed"].includes(w.status)).length + L.legacy.length;
      const errs = (s.scan || []).filter(x => x.k.startsWith("err:"));
      const seedTxt = s.mode === "seed" ? (s.seed.keyOk ? "Seed on server (encrypted)" : "Seed stored, but SEED_KEY is missing or changed") : s.mode === "xpub" ? "xpub (watch-only)" : "Not set up";
      const NK = Object.keys(s.nets);
      const coinRows = s.coins.map(c => { const id = c.id; return `<tr data-id="${esc(id)}"><td><b>${esc(c.c)}</b><small>${esc(s.nets[c.net].code)}${c.custom ? " · custom" : ""}</small></td><td><input type="checkbox" data-f="dep" ${c.dep ? "checked" : ""} aria-label="Deposit"></td><td><input type="checkbox" data-f="wd" ${c.wd ? "checked" : ""} aria-label="Withdraw"></td>
        ${["fee", "minWd", "minDep", "sweepMin"].map(k => `<td><input type="number" step="any" min="0" data-f="${k}" value="${esc(c[k])}" aria-label="${k}"></td>`).join("")}<td>${c.custom ? `<button class="a2-b sm dng" data-del="${esc(id)}">Remove</button>` : ""}</td></tr>`; }).join("");
      const wrow = w => { const [t] = WDS[w.status] || [w.status]; const act = ["review", "failed", "queued"].includes(w.status);
        return `<div class="rw-arow"><div><b>${esc(w.name || w.uid)}</b> · ${esc(w.amt)} ${esc(w.coin)} <small>${esc(s.nets[w.net] ? s.nets[w.net].name : w.net)} · send ${esc(w.send)} · fee ${esc(w.fee)} · ≈ ${f2(w.usd)} USDT${w.auto ? " · auto" : ""}</small><small class="mono">→ ${esc(w.addr)}</small>
          <small>${tstr(w.t)} · ${sp(WDS, w.status)}${w.reason ? " · " + esc(w.reason) : ""}${w.tx ? " · Tx " + esc(String(w.tx).slice(0, 14)) + "…" : ""}${w.err ? ` · <span style="color:var(--down,#f6465d)">${esc(w.err)}</span>` : ""}</small></div>
          ${act ? `<div class="a2-btns col">${s.mode === "seed" ? `<button class="a2-b pri sm" data-pay="${esc(w.id)}">Pay now</button>` : ""}<button class="a2-b sm" data-mark="${esc(w.id)}">Mark paid</button><button class="a2-b dng sm" data-can="${esc(w.id)}">Cancel</button></div>` : ""}</div>`; };
      const lrow = w => `<div class="rw-arow"><div><b>${esc(w.name || w.uid)}</b> · ${f2(w.amt)} USDT <small>v7.8 request · ${esc(String(w.chain).toUpperCase())} · fee ${f2(w.fee)}</small><small class="mono">→ ${esc(w.addr)}</small><small>${tstr(w.t)}</small></div><div class="a2-btns col"><button class="a2-b sm" data-lpay="${esc(w.id)}">Mark paid</button><button class="a2-b dng sm" data-lrej="${esc(w.id)}">Reject</button></div></div>`;
      box.innerHTML =
        card(secH(I("wallet", 18), "Real money on the server", "realfin"), `${kv("Total user balances", f2(tot) + " USDT")}${kv("Withdrawals waiting", String(open))}${kv("Deposit addresses", `${s.addresses} EVM · ${s.tronAddresses} TRON`)}${kv("Wallet", esc(seedTxt))}
          ${errs.length ? `<div class="a2-lbl">Network problems</div>${errs.map(e => `<p class="a2-hint">${esc(e.k.slice(4).toUpperCase())}: ${esc(e.v.m)} (${tstr(e.t)})</p>`).join("")}` : ""}
          ${!s.trongridKey ? `<p class="a2-hint">Tip: add a free TronGrid API key as the Worker secret TRONGRID_KEY for reliable TRON deposits.</p>` : ""}<a class="a2-link" href="#/admin/hdw">${I("key", 16)}<span>Seed / xpub setup</span>${I("chev", 14)}</a>`) +
        card(secH(I("key", 18), "Hot wallets", "hdhot", `<button class="a2-b sm" id="hdhb">Check balances</button>`), s.mode === "seed" ? `${kv("EVM (all EVM networks)", `<span class="mono">${esc(s.hot.evm || "")}</span>`)}${kv("TRON", `<span class="mono">${esc(s.hot.tron || "")}</span>`)}<div id="hdhot"></div>` : `<p class="a2-hint">Hot wallets need the seed on the server (watch-only mode has none).</p>`) +
        card(secH(I("out", 18), "Destination addresses", "hddest"), `${field("EVM destination (ETH, BSC, Polygon, Arbitrum, Optimism, Base, AVAX)", "hdde", s.dest.evm || "", {type: "text", ph: "0x..."})}${field("TRON destination", "hddt", s.dest.tron || "", {type: "text", ph: "T..."})}${field("Solana destination (SOL deposits)", "hddsol", s.dest.sol || "", {type: "text", ph: "Solana address"})}
          <details class="a2-adv"${s.coins.some(c => (s.dest || {})[c.id]) ? " open" : ""}><summary>Destination per coin (optional)</summary><p class="a2-hint">Empty = the network address above is used.</p>
            ${s.coins.filter(c => c.dep).map(c => `<label class="a2-f"><span>${esc(c.c)} on ${esc(s.nets[c.net].name)}</span><input type="text" data-dc="${esc(c.id)}" value="${esc((s.dest || {})[c.id] || "")}" placeholder="${s.nets[c.net].fam === "evm" ? "0x..." : s.nets[c.net].fam === "sol" ? "Solana address" : "T..."}" autocomplete="off" spellcheck="false"></label>`).join("")}</details>
          <button class="a2-b pri" id="hdds">Save destinations</button>`) +
        card(secH(I("key", 18), "Private key of a deposit address", null), s.mode === "seed" ? `<p class="a2-hint">Paste a user's deposit address (EVM, TRON or SOL) that has received funds. Its private key is shown so you can import it into a wallet and move the funds yourself. Every view is logged.</p>${field("Deposit address", "hdka", "", {type: "text", ph: "0x..., T... or Solana address"})}<button class="a2-b dng" id="hdkb">Show private key</button><div id="hdkr"></div>` : `<p class="a2-hint">Needs the seed on the server.</p>`) +
        card(secH(I("shield", 18), "Auto-pay", "hdauto"), `${tog("hdao", s.auto.on, "Auto-pay withdrawals", s.mode === "seed" ? "Pays small withdrawals from the hot wallet" : "Needs the seed on the server")}
          <div class="a2-g2">${field("Min per withdrawal (USDT)", "hdamn", s.auto.min, {step: "any", min: 0})}${field("Max per withdrawal (USDT)", "hdamx", s.auto.max, {step: "any", min: 0})}</div>
          <details class="a2-adv"><summary>Advanced ${X.tipBtn("hdadv")}</summary><div class="a2-g2">${field("Cooldown per address (minutes)", "hdacd", s.auto.cooldownMin, {step: 1, min: 0})}${field("Daily auto limit (USDT)", "hdadl", s.auto.dayMax, {step: "any", min: 0})}${field("TRON fee limit (TRX)", "hdtfl", s.tronFeeLimit, {step: 1, min: 5})}</div>
            ${NK.filter(k => s.nets[k].fam === "evm").map(k => field(`RPC ${esc(s.nets[k].name)}`, "hdrpc_" + k, s.nets[k].rpc, {type: "text", ph: s.nets[k].rpcDefault})).join("")}</details>
          <button class="a2-b pri" id="hdas">Save auto-pay</button>`) +
        card(secH(I("layers", 18), "Networks", "hdcoins"), `<div class="hd-nets">${NK.map(k => `<div class="a2-kv"><span>${esc(s.nets[k].name)}${s.nets[k].fam === "tron" && !s.xpubTron ? " <small>(needs seed / TRON xpub)</small>" : ""}</span><b><label><input type="checkbox" data-nd="${k}" ${s.nets[k].dep ? "checked" : ""}> Dep</label> <label><input type="checkbox" data-nw="${k}" ${s.nets[k].wd ? "checked" : ""}> Wd</label></b></div>`).join("")}</div><button class="a2-b pri" id="hdns">Save networks</button>`) +
        card(secH(I("fin", 18), "Coins and fees", "hdcoins"), `<div class="hd-tw"><table class="hd-t"><thead><tr><th>Coin</th><th>Dep</th><th>Wd</th><th>Fee</th><th>Min wd</th><th>Min dep</th><th>Sweep min $</th><th></th></tr></thead><tbody>${coinRows}</tbody></table></div><button class="a2-b pri" id="hdcs">Save coins</button>
          <details class="a2-adv"><summary>Add a token (ERC20 / BEP20 / TRC20)</summary><label class="a2-f"><span>Network</span><select id="htn">${NK.map(k => `<option value="${k}">${esc(s.nets[k].name)}</option>`).join("")}</select></label>
            <div class="a2-g2">${field("Symbol", "hts", "", {type: "text", ph: "e.g. DAI"})}${field("Decimals", "htd", 18, {step: 1, min: 0})}</div>${field("Contract address", "htc", "", {type: "text", ph: "0x... or T..."})}
            <div class="a2-g2">${field("Withdrawal fee", "htf", 0, {step: "any", min: 0})}${field("Min withdrawal", "htmw", 0, {step: "any", min: 0})}${field("Min deposit", "htmd", 0, {step: "any", min: 0})}${field("Binance price pair (empty = SYMBOLUSDT)", "htp", "", {type: "text", ph: "DAIUSDT"})}</div>
            <label class="a2-f"><span><input type="checkbox" id="htst"> Stablecoin (1 coin = 1 USDT)</span></label><button class="a2-b" id="hta">Add token</button></details>`) +
        card(secH(I("out", 18), "Withdrawals", "hdwds"), (L.legacy.map(lrow).join("") + L.wds.map(wrow).join("")) || empty("No withdrawals yet.")) +
        card(secH(I("fin", 18), "Deposits", null), L.deps.length ? L.deps.map(d => `<div class="rw-arow"><div><b>${esc(d.name || d.uid)}</b> · +${trimN(d.amt)} ${esc(d.coin)} <small>${esc(s.nets[d.net] ? s.nets[d.net].name : d.net)} · ≈ ${f2(d.usd)} USDT · ${esc(d.status)} · ${tstr(d.t)}</small><small class="mono">${esc(d.addr)}${d.tx ? " · " + esc(String(d.tx).slice(0, 18)) + "…" : ""}</small></div>${s.mode === "seed" ? `<div class="a2-btns col"><button class="a2-b sm" data-key="${esc(d.uid)}" data-fam="${d.net === "tron" ? "tron" : "evm"}" data-nm="${esc(d.name || "")}">Key</button></div>` : ""}</div>`).join("") : empty("No deposits yet.")) +
        card(secH(I("swap", 18), "Sweeps", "hdsweeps"), L.sweeps.length ? L.sweeps.map(x => `<div class="rw-arow"><div><b>${esc(x.coin)}</b> · ${esc(s.nets[x.net] ? s.nets[x.net].name : x.net)} <small>${esc(x.name || x.uid)} · ${sp(SWS, x.status)} · ${tstr(x.upd || x.t)}${x.tries ? " · tries " + x.tries : ""}</small><small class="mono">${esc(x.addr)}${x.tx ? " · Tx " + esc(String(x.tx).slice(0, 14)) + "…" : ""}</small>${x.err ? `<small>${esc(x.err)}</small>` : ""}</div>
          ${["failed", "wait", "new", "done"].includes(x.status) && s.mode === "seed" ? `<div class="a2-btns col"><button class="a2-b sm" data-sw="${esc(x.id)}">${x.status === "failed" ? "Retry" : "Sweep now"}</button></div>` : ""}</div>`).join("") : empty("No sweeps yet."));
      const q = x => box.querySelector(x);
      const save = async (body, msg) => { try { await Cloud.call("admin/hdw/cfg", body); toast(msg || "Saved", "ok"); load(); } catch (e) { toast(e.message || "Save failed", "bad"); } };
      const hb = q("#hdhb"); if (hb) hb.onclick = async () => { const h = q("#hdhot"); if (!h) return; h.innerHTML = `<p class="a2-hint">Checking...</p>`;
        try { const j = await Cloud.call("admin/hdw/hot", {}); h.innerHTML = j.nets.map(n => kv(esc(n.name), n.err ? esc(n.err) : `${n.bal == null ? "?" : trimN(n.bal)} ${esc(n.native)}${n.tokens.map(t => ` · ${t.bal == null ? "?" : f2(t.bal)} ${esc(t.c)}`).join("")}`)).join(""); } catch (e) { h.innerHTML = `<p class="a2-hint">${esc(e.message)}</p>`; } };
      q("#hdds").onclick = () => { const dest = {evm: q("#hdde").value.trim(), tron: q("#hddt").value.trim(), sol: q("#hddsol").value.trim()}; box.querySelectorAll("[data-dc]").forEach(i => dest[i.dataset.dc] = i.value.trim()); save({dest}, "Destinations saved"); };
      const kb = q("#hdkb"); if (kb) kb.onclick = async () => { const addr = q("#hdka").value.trim(), out = q("#hdkr"); if (!addr) return toast("Paste a deposit address", "bad");
        if (!await U.confirmBox("Show private key?", "Anyone with this key can move the coins on that address. Only do this on your own device and never share it.", "Show", true)) return;
        try { const j = await Cloud.call("admin/hdw/key", {addr, confirm: "SHOW KEY"});
          out.innerHTML = `${kv("Address", `<span class="mono">${esc(j.addr)}</span>`)}${kv("Network", esc(j.fam === "sol" ? "Solana (Phantom / Solflare format)" : j.fam === "tron" ? "TRON" : "EVM (all EVM networks)"))}<div class="a2-addr"><span class="mono" style="overflow-wrap:anywhere">${esc(j.key)}</span><button class="a2-ib sm" data-kcp aria-label="Copy key">${I("copy", 14)}</button></div>`;
          out.querySelector("[data-kcp]").onclick = () => U.copyText(j.key, "Key copied");
        } catch (e) { toast(e.message || "Could not show the key", "bad"); } };
      q("#hdas").onclick = () => { const rpc = {}; NK.filter(k => s.nets[k].fam === "evm").forEach(k => rpc[k] = q("#hdrpc_" + k).value.trim());
        save({auto: {on: q("#hdao").checked, min: +q("#hdamn").value, max: +q("#hdamx").value, cooldownMin: +q("#hdacd").value, dayMax: +q("#hdadl").value}, tronFeeLimit: +q("#hdtfl").value, rpc}, "Auto-pay saved"); };
      q("#hdns").onclick = () => { const nets = {}; NK.forEach(k => nets[k] = {dep: q(`[data-nd="${k}"]`).checked, wd: q(`[data-nw="${k}"]`).checked}); save({nets}, "Networks saved"); };
      q("#hdcs").onclick = () => { const coins = {}; box.querySelectorAll("tr[data-id]").forEach(tr => { const o = {}; tr.querySelectorAll("[data-f]").forEach(i => o[i.dataset.f] = i.type === "checkbox" ? i.checked : +i.value); coins[tr.dataset.id] = o; }); save({coins}, "Coins saved"); };
      box.querySelectorAll("[data-del]").forEach(b => b.onclick = async () => { if (await U.confirmBox("Remove token?", b.dataset.del + " is removed from deposits and withdrawals.", "Remove", true)) save({delToken: b.dataset.del}, "Removed"); });
      q("#hta").onclick = () => save({addToken: {net: q("#htn").value, c: q("#hts").value.trim(), contract: q("#htc").value.trim(), dec: +q("#htd").value, fee: +q("#htf").value, minWd: +q("#htmw").value, minDep: +q("#htmd").value, sym: q("#htp").value.trim(), stable: q("#htst").checked}}, "Token added");
      const act = async (body, msg) => { try { const j = await Cloud.call("admin/hdw/wd", body); toast(j && j.tx ? msg + " · " + String(j.tx).slice(0, 12) + "…" : msg, "ok"); U.closeLayer && U.closeLayer(); load(); } catch (e) { toast(e.message, "bad"); } };
      box.querySelectorAll("[data-pay]").forEach(b => b.onclick = async () => { const w = L.wds.find(x => x.id === b.dataset.pay);
        if (!await U.confirmBox("Pay from the hot wallet?", `${w.send} ${w.coin} on ${s.nets[w.net].name} to ${w.addr}. This sends real money now.`, "Pay now")) return; b.disabled = true; await act({id: w.id, act: "pay"}, "Payment sent"); });
      box.querySelectorAll("[data-mark]").forEach(b => b.onclick = () => U.sheet("Mark withdrawal paid", `<div class="a2-sh"><p class="a2-hint">Send it from your own wallet first, then paste the transaction hash (optional).</p>${field("Transaction hash", "hdtx", "", {type: "text", ph: "0x... / TRON tx id"})}<button class="a2-b pri" id="hdok">Mark paid</button></div>`, el => {
        el.querySelector("#hdok").onclick = () => act({id: b.dataset.mark, act: "mark", tx: el.querySelector("#hdtx").value.trim()}, "Marked paid"); }));
      box.querySelectorAll("[data-can]").forEach(b => b.onclick = () => U.sheet("Cancel withdrawal", `<div class="a2-sh"><p class="a2-hint">The money goes back to the user's wallet. They see this reason.</p>${field("Reason (shown to the user)", "hdrs", "", {type: "text", ph: "e.g. Address check failed"})}<button class="a2-b dng" id="hdno">Cancel and refund</button></div>`, el => {
        el.querySelector("#hdno").onclick = () => act({id: b.dataset.can, act: "cancel", reason: el.querySelector("#hdrs").value.trim()}, "Cancelled and refunded"); }));
      box.querySelectorAll("[data-lpay]").forEach(b => b.onclick = () => U.sheet("Mark withdrawal paid", `<div class="a2-sh">${field("Transaction hash", "hdltx", "", {type: "text", ph: "0x..."})}<button class="a2-b pri" id="hdlok">Mark paid</button></div>`, el => {
        el.querySelector("#hdlok").onclick = async () => { try { await Cloud.call("admin/withdraw", {id: b.dataset.lpay, ok: true, tx: el.querySelector("#hdltx").value.trim()}); U.closeLayer(); toast("Marked paid", "ok"); load(); } catch (e) { toast(e.message, "bad"); } }; }));
      box.querySelectorAll("[data-lrej]").forEach(b => b.onclick = () => U.sheet("Reject withdrawal", `<div class="a2-sh">${field("Reason (shown to the user)", "hdlrs", "", {type: "text"})}<button class="a2-b dng" id="hdlno">Reject and refund</button></div>`, el => {
        el.querySelector("#hdlno").onclick = async () => { try { await Cloud.call("admin/withdraw", {id: b.dataset.lrej, ok: false, reason: el.querySelector("#hdlrs").value.trim()}); U.closeLayer(); toast("Rejected and refunded", "ok"); load(); } catch (e) { toast(e.message, "bad"); } }; }));
      box.querySelectorAll("[data-sw]").forEach(b => b.onclick = async () => { b.disabled = true; try { const j = await Cloud.call("admin/hdw/sweep", {id: b.dataset.sw}); toast(j.err ? j.err : "Sweep step done: " + (SWS[j.status] || [j.status])[0], j.status === "failed" ? "bad" : "ok"); } catch (e) { toast(e.message, "bad"); } load(); });
      box.querySelectorAll("[data-key]").forEach(b => b.onclick = () => keySheet(b.dataset.key, b.dataset.fam, b.dataset.nm));
    };
    load();
  }};
};

/* ----- HD Wallet screen in Cloud mode: the seed / xpub goes to the server ----- */
const oldHdw = V.hdw;
TIPS.hdw = TIPS.hdw || ["HD wallet", ""];
V.hdw = (...a) => {
  if (!(window.Cloud && Cloud.on)) return oldHdw ? oldHdw(...a) : {title: "HD Wallet", html: ""};
  const html = `<section class="a2-card a3-warn"><button type="button" class="a3-rt" data-rt aria-expanded="false" aria-controls="a3rw"><span class="a2-hi dn">${I("shield", 18)}</span><span class="a2-ht">Read this first</span><i class="a3-rc">${I("chev", 16)}</i></button>
    <ul id="a3rw" hidden><li>Anyone with the seed phrase controls <b>all</b> funds of that wallet. Use a new wallet only for this exchange, never your main one.</li><li>The seed is sent once over HTTPS and stored on the server encrypted with the secret SEED_KEY (AES-256-GCM). It is never shown again, so keep your paper backup.</li><li><b>xpub (watch-only)</b> is safer: the server only creates addresses. Then you pay withdrawals yourself.</li></ul></section>
    <section class="a2-card">${secH(I("key", 18), "Server wallet", "hdseed")}<div id="hds"><p class="a2-hint">Loading...</p></div></section>
    <section class="a2-card">${secH(I("info", 18), "How it works", null)}<p class="a2-hint">Each user gets one EVM address (Ethereum, BNB Chain, Polygon, Arbitrum, Optimism, Base, AVAX) and one TRON address. Deposits are credited automatically. Manage fees, auto-pay, withdrawals and sweeps in Real money.</p><a class="a2-link" href="#/admin/realfin">${I("wallet", 16)}<span>Open Real money</span>${I("chev", 14)}</a></section>`;
  return {title: "HD Wallet", noMode: true, layout: "c2", html, mount(r){
    const rt = r.querySelector("[data-rt]"); rt.onclick = () => { const o = rt.getAttribute("aria-expanded") !== "true"; rt.setAttribute("aria-expanded", o); r.querySelector("#a3rw").hidden = !o; };
    const box = r.querySelector("#hds");
    const draw = s => {
      const has = s.mode === "seed" || s.mode === "xpub";
      box.innerHTML = `${kv("Mode", s.mode === "seed" ? "Seed on server (encrypted)" : s.mode === "xpub" ? "xpub (watch-only)" : "Not set up")}${kv("Server secret SEED_KEY", s.seed.hasKey ? (s.mode !== "seed" || s.seed.keyOk ? "Set" : "Changed: enter the seed again") : "Missing (run setup)")}
        ${s.xpub ? kv("EVM xpub", `<span class="mono">${esc(s.xpub)}</span>`) : ""}${s.xpubTron ? kv("TRON xpub", `<span class="mono">${esc(s.xpubTron)}</span>`) : ""}${kv("Paths", "EVM m/44'/60'/0'/0/i · TRON m/44'/195'/0'/0/i")}${kv("Deposit addresses", `${s.addresses} EVM · ${s.tronAddresses} TRON`)}
        ${s.mode !== "seed" ? `<div class="a2-lbl">${has ? "Change setup" : "Choose how to connect your wallet"}</div>${chips("hdm", [{v: "seed", l: "Seed phrase", s: "Server pays and sweeps"}, {v: "xpub", l: "xpub (watch-only)", s: "You pay withdrawals"}], "seed", "c2")}
          <div id="hdms"><label class="a2-f"><span>Seed phrase (12 or 24 words)</span><textarea id="hdsd" class="a3-sec" spellcheck="false" autocomplete="off" autocapitalize="off" placeholder="word1 word2 ..."></textarea></label></div>
          <div id="hdmx" class="hide">${field("EVM xpub at m/44'/60'/0'", "hdxp", "", {type: "text", ph: "xpub..."})}${field("TRON xpub at m/44'/195'/0' (optional)", "hdxt", "", {type: "text", ph: "xpub..."})}</div>
          <div class="a2-err" id="hder"></div><button class="a2-b pri" id="hdsv">${I("lock", 16)} Save to server</button>` :
          `<div class="a2-err" id="hder"></div><div class="a2-btns"><button class="a2-b dng" id="hdrm">Remove seed from server</button></div>`}`;
      const q = x => box.querySelector(x), err = t => { const e = q("#hder"); if (e) e.textContent = t || ""; };
      if (s.mode !== "seed"){
        let mode = "seed"; bindChips(box, "hdm", v => { mode = v; q("#hdms").classList.toggle("hide", v !== "seed"); q("#hdmx").classList.toggle("hide", v !== "xpub"); });
        q("#hdsv").onclick = async () => {
          err(); const b = q("#hdsv");
          const body = mode === "seed" ? {mnemonic: q("#hdsd").value} : {xpub: q("#hdxp").value.trim(), xpubTron: q("#hdxt").value.trim()};
          if (mode === "seed" && !/^(\S+\s+){11,23}\S+$/.test(body.mnemonic.trim())) return err("Enter 12 or 24 words");
          if (mode === "seed" && !await U.confirmBox("Store the seed on the server?", "The server will be able to pay withdrawals and sweep deposits with it. It is stored encrypted and never shown again.", "Save")) return;
          b.disabled = true;
          try { const j = await Cloud.call("admin/hdw/seed", body); const t = q("#hdsd"); if (t) t.value = ""; toast("Saved on the server", "ok"); draw(j); } catch (e) { err(e.message || "Could not save"); b.disabled = false; }
        };
      } else q("#hdrm").onclick = async () => {
        if (!await U.confirmBox("Remove the seed from the server?", "Auto-pay and sweeps stop. Addresses and deposits keep working (watch-only). Make sure you have the seed backed up.", "Remove", true)) return;
        try { draw(await Cloud.call("admin/hdw/seed", {remove: true})); toast("Seed removed", "ok"); } catch (e) { err(e.message); }
      };
    };
    Cloud.call("admin/hdw/status", {}).then(draw).catch(e => { box.innerHTML = empty(esc(e.message || "Could not load")); });
  }};
};
});
})();
