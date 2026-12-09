/* ===== Assets (wallet overview), Deposit flow, Copy Trading + generated SVG art (window.ART) ===== */
(function(){
const C = window.CONFIG, {esc, ic, store, bus, money, signed, toast, spark, fmt} = U;
const S = () => store.s;
const head = (title, right) => `<header class="px-hd"><button class="icon-btn" data-back aria-label="Back">${ic("back",20)}</button><h1>${esc(title)}</h1>${right || `<span style="width:40px"></span>`}</header>`;
const empty = (icon, text) => `<div class="px-empty">${ic(icon,28,1.5)}<p>${esc(text)}</p></div>`;
const hash = s => { let h = 2166136261; for (const c of String(s)){ h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
const hash01 = s => hash(s) / 4294967296;
const rngFor = seed => { let a = hash(seed); return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; };
const compact = v => { const a = Math.abs(v); return a >= 1e9 ? (v/1e9).toFixed(2) + "B" : a >= 1e6 ? (v/1e6).toFixed(2) + "M" : a >= 1e3 ? (v/1e3).toFixed(1) + "K" : v.toFixed(0); };
const sgnPct = v => (v >= 0 ? "+" : "") + v.toFixed(2) + "%";
const cls = v => v >= 0 ? "up" : "down";
const sgnUsd = v => (v >= 0 ? "+$" : "-$") + money(Math.abs(v));

/* ======================= GENERATED ART ======================= */
let artN = 0;
const AVP = [["#E6EEFF","#A9C1F5","#2E6BFF"],["#F0F2F6","#C5CCD8","#667487"],["#E4F1FA","#A9CFEA","#1F8FE5"],["#EEF0F3","#BAC1CC","#3F4A5C"],["#E1F3F1","#A6D6D1","#0E9AA7"],["#E9EEF8","#B4C4E6","#3E5FA8"],["#F3F4F6","#D3D8DF","#1E2A3D"],["#E3EEFF","#92B2F5","#1B4FD6"]];
function avatarSVG(seed, size = 40){
  const r = rngFor("av" + seed), pal = AVP[Math.floor(r() * AVP.length)], fam = hash(seed) % 8, [lt, md, dk] = pal, id = "av" + hash(seed) + "_" + fam;
  const rn = (a, b) => a + r() * (b - a), tone = [lt, md, dk, "#fff"];
  let g = "";
  if (fam === 0){ // bust
    const hx = rn(28, 36);
    g = `<ellipse cx="32" cy="66" rx="25" ry="22" fill="${dk}"/><ellipse cx="32" cy="66" rx="25" ry="22" fill="url(#${id}s)"/><rect x="27" y="34" width="10" height="12" rx="4" fill="${md}"/><circle cx="32" cy="27" r="11" fill="#fff" opacity=".92"/><path d="M20.5 27a11.5 11.5 0 0 1 23 0c-4-5-9-6.5-12-6.5S24.500 22 20.500 27z" fill="${dk}"/><circle cx="${hx}" cy="${rn(24, 28)}" r="1.4" fill="${dk}" opacity=".0"/>`;
  } else if (fam === 1){ // rings
    const cx = rn(24, 40), cy = rn(24, 40);
    g = [30, 23, 16, 9, 4].map((rad, i) => `<circle cx="${cx}" cy="${cy}" r="${rad}" fill="${tone[i % 3]}" opacity="${.35 + i * .13}"/>`).join("");
  } else if (fam === 2){ // mosaic triangles
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++){ const c1 = tone[Math.floor(r() * 4)], c2 = tone[Math.floor(r() * 4)];
      g += `<path d="M${x*16} ${y*16}h16l-16 16z" fill="${c1}" opacity=".85"/><path d="M${x*16+16} ${y*16}v16h-16z" fill="${c2}" opacity=".7"/>`; }
  } else if (fam === 3){ // blob face
    const w = rn(20, 25), h = rn(20, 25);
    g = `<path d="M32 ${32-h}c${w*.9} 0 ${w} ${h*.5} ${w} ${h}s-${w*.2} ${h}-${w} ${h}-${w}-${h*.5}-${w}-${h}S${32-w} ${32-h} 32 ${32-h}z" fill="${md}"/><path d="M32 ${32-h}c${w*.9} 0 ${w} ${h*.5} ${w} ${h}s-${w*.2} ${h}-${w} ${h}-${w}-${h*.5}-${w}-${h}S${32-w} ${32-h} 32 ${32-h}z" fill="url(#${id}s)"/><circle cx="25" cy="29" r="2.6" fill="#fff"/><circle cx="39" cy="29" r="2.6" fill="#fff"/><circle cx="25.6" cy="29.4" r="1.2" fill="${dk}"/><circle cx="39.6" cy="29.4" r="1.2" fill="${dk}"/><path d="M25 38q7 ${rn(4, 8)} 14 0" stroke="${dk}" stroke-width="2.2" fill="none" stroke-linecap="round"/>`;
  } else if (fam === 4){ // stripes + disc
    const a = Math.floor(rn(4, 8));
    for (let i = -4; i < 12; i++) g += `<path d="M${i*a*1.8} 64l${28} -${28}h${a}l-28 28z" fill="${tone[i & 1 ? 1 : 0]}" opacity=".7"/>`;
    g += `<circle cx="32" cy="32" r="13" fill="${dk}"/><circle cx="32" cy="32" r="13" fill="url(#${id}s)"/><circle cx="32" cy="32" r="5" fill="#fff" opacity=".9"/>`;
  } else if (fam === 5){ // hex facets
    const pts = [...Array(6)].map((_, i) => { const a = Math.PI / 3 * i - Math.PI / 6; return [32 + 25 * Math.cos(a), 32 + 25 * Math.sin(a)]; });
    g = pts.map((p, i) => { const q = pts[(i + 1) % 6]; return `<path d="M32 32L${p[0].toFixed(1)} ${p[1].toFixed(1)}L${q[0].toFixed(1)} ${q[1].toFixed(1)}z" fill="${tone[(i + Math.floor(r() * 3)) % 4]}" opacity="${rn(.65, 1).toFixed(2)}"/>`; }).join("");
  } else if (fam === 6){ // waves + sun
    g = `<circle cx="${rn(20, 44)}" cy="${rn(16, 26)}" r="8" fill="#fff" opacity=".85"/>` + [0, 1, 2].map(i => { const y = 34 + i * 9, a = rn(3, 7); return `<path d="M0 ${y}q16 -${a*2} 32 0t32 0V64H0z" fill="${tone[i]}" opacity="${.55 + i * .2}"/>`; }).join("");
  } else { // dot grid
    for (let y = 0; y < 5; y++) for (let x = 0; x < 5; x++) g += `<circle cx="${8 + x*12}" cy="${8 + y*12}" r="${rn(1.5, 5.2).toFixed(1)}" fill="${tone[(x + y) % 3]}" opacity=".85"/>`;
    g += `<circle cx="32" cy="32" r="${rn(9, 13)}" fill="#fff" opacity=".9"/><circle cx="32" cy="32" r="5" fill="${dk}"/>`;
  }
  return `<svg class="px-avs" width="${size}" height="${size}" viewBox="0 0 64 64" style="border-radius:50%;display:block;flex-shrink:0" role="img" aria-label="Trader avatar"><defs><linearGradient id="${id}b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${lt}"/><stop offset="1" stop-color="${md}"/></linearGradient><linearGradient id="${id}s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".28"/><stop offset="1" stop-color="#000" stop-opacity=".16"/></linearGradient></defs><rect width="64" height="64" fill="url(#${id}b)"/>${g}</svg>`;
}
const artWrap = (w, h, defs, body) => { const n = ++artN; return `<svg width="${w}" height="${h}" viewBox="0 0 120 120" aria-hidden="true" focusable="false"><defs>${defs.replace(/\{n\}/g, n)}</defs>${body.replace(/\{n\}/g, n)}</svg>`; };
const SIL = n => `<linearGradient id="sl{n}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FFFFFF"/><stop offset=".5" stop-color="#D5DBE6"/><stop offset="1" stop-color="#9AA5B8"/></linearGradient><linearGradient id="bl{n}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6E9BFF"/><stop offset="1" stop-color="#2352D8"/></linearGradient><linearGradient id="bk{n}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4B5568"/><stop offset="1" stop-color="#262D3B"/></linearGradient>`;
const ART = {
  avatar: avatarSVG,
  trophy: (size = 96) => artWrap(size, size, SIL(), `<ellipse cx="60" cy="108" rx="30" ry="6" fill="#000" opacity=".12"/><rect x="42" y="92" width="36" height="12" rx="4" fill="url(#bk{n})"/><rect x="50" y="76" width="20" height="18" fill="url(#sl{n})"/><path d="M30 20h60v26c0 18-13 31-30 31S30 64 30 46z" fill="url(#sl{n})"/><path d="M30 28H16c0 14 7 22 18 24M90 28h14c0 14-7 22-18 24" fill="none" stroke="url(#sl{n})" stroke-width="6" stroke-linecap="round"/><path d="M38 24h14v30c-9-4-14-12-14-20z" fill="#fff" opacity=".55"/><path d="M60 30l5.200 10.500 11.600 1.700-8.400 8.200 2 11.600L60 56.500 49.600 62l2-11.600-8.400-8.200 11.600-1.700z" fill="url(#bl{n})"/>`),
  podium: (size = 96) => artWrap(size, size, SIL(), `<ellipse cx="60" cy="108" rx="48" ry="6" fill="#000" opacity=".1"/><rect x="8" y="66" width="32" height="40" rx="5" fill="url(#sl{n})"/><rect x="80" y="76" width="32" height="30" rx="5" fill="url(#sl{n})"/><rect x="40" y="48" width="40" height="58" rx="5" fill="url(#bl{n})"/><path d="M40 53a5 5 0 0 1 5-5h30a5 5 0 0 1 5 5v8H40z" fill="#fff" opacity=".22"/><text x="60" y="88" text-anchor="middle" font-size="26" font-weight="800" fill="#fff" font-family="Manrope,sans-serif">1</text><text x="24" y="92" text-anchor="middle" font-size="20" font-weight="800" fill="#6B7789" font-family="Manrope,sans-serif">2</text><text x="96" y="99" text-anchor="middle" font-size="18" font-weight="800" fill="#6B7789" font-family="Manrope,sans-serif">3</text><path d="M60 14l4.500 9.200 10 1.500-7.300 7.100 1.800 10-9-4.800-9 4.800 1.800-10-7.300-7.100 10-1.500z" fill="url(#sl{n})" stroke="#9AA5B8" stroke-width="1"/>`),
  coins: (size = 96) => artWrap(size, size, SIL(), `<ellipse cx="60" cy="106" rx="38" ry="7" fill="#000" opacity=".12"/>` + [[78,0],[66,8],[54,-4]].map(([y, dx], i) => `<g transform="translate(${dx} 0)"><ellipse cx="54" cy="${y+10}" rx="30" ry="11" fill="#7C8798"/><rect x="24" y="${y-2}" width="60" height="12" fill="#B4BDCB"/><ellipse cx="54" cy="${y-2}" rx="30" ry="11" fill="url(#sl{n})"/><ellipse cx="54" cy="${y-2}" rx="21" ry="7" fill="none" stroke="#9AA5B8" stroke-width="1.500"/></g>`).join("") + `<g transform="translate(0 -6)"><ellipse cx="62" cy="38" rx="26" ry="26" fill="url(#bl{n})"/><ellipse cx="62" cy="38" rx="20" ry="20" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="2"/><text x="62" y="47" text-anchor="middle" font-size="26" font-weight="800" fill="#fff" font-family="Manrope,sans-serif">$</text></g>`),
  shield: (size = 96) => artWrap(size, size, SIL(), `<ellipse cx="60" cy="110" rx="28" ry="5" fill="#000" opacity=".12"/><path d="M60 8l40 14v32c0 28-17 46-40 56C37 100 20 82 20 54V22z" fill="url(#sl{n})"/><path d="M60 16l33 11.500V54c0 23-14 38-33 46C41 92 27 77 27 54V27.500z" fill="url(#bl{n})"/><path d="M60 16l33 11.500V54c0 3-.2 6-.7 8.800L60 16z" fill="#fff" opacity=".14"/><path d="M44 58l11 11 22-24" fill="none" stroke="#fff" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>`),
  growth: (size = 96) => artWrap(size, size, SIL(), `<ellipse cx="58" cy="108" rx="44" ry="6" fill="#000" opacity=".1"/><rect x="16" y="72" width="20" height="32" rx="4" fill="url(#sl{n})"/><rect x="42" y="56" width="20" height="48" rx="4" fill="url(#sl{n})"/><rect x="68" y="38" width="20" height="66" rx="4" fill="url(#bl{n})"/><path d="M16 56L48 34l20 10 34-28" fill="none" stroke="url(#bk{n})" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/><path d="M90 14h16v16" fill="none" stroke="url(#bk{n})" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/><circle cx="48" cy="34" r="5" fill="#fff" stroke="#2352D8" stroke-width="3"/>`)
};
window.ART = ART;

/* ======================= ASSETS ======================= */
const WL = ["spot","funding","futures","earn","games","predict"];   /* v8.7: Up / Down, Options and CFD use the Futures wallet */
const NAMES = c => c === "USDT" ? "TetherUS" : (window.COIN_NAMES && window.COIN_NAMES[c]) || c;
function spotHoldings(){
  try { const h = window.SPOT?.holdings?.() || []; return (Array.isArray(h) ? h : []).map(x => {
    const coin = String(x.coin || x.base || x.asset || x.symbol || x.sym || "").replace(/USDT$/, "").toUpperCase(), amt = +(x.amount ?? x.qty ?? x.free ?? x.balance ?? 0), m = M.get(coin + "USDT"), px = m?.price ?? +x.price ?? 0, val = +(x.value ?? amt * px), chg = m?.chg ?? 0;
    return {coin, amt, val, pnl: val - val / (1 + chg / 100), pct: chg, cost: +x.cost || 0, apnl: x.cost > 0 ? val - x.cost : null}; }).filter(x => x.coin && x.amt > 0); } catch { return []; }
}
const copyNow = () => cstate().active.reduce((a, c) => a + c.amt * (1 + copyPct(c) / 100), 0);
Pages.assets = (params) => {
  let tab = params[0] || "overview"; if (tab === "binary") tab = "spot"; if (tab === "funding") tab = "fund"; if (tab === "copying") tab = "copy"; if (tab === "predict" || tab === "prediction") tab = "pred"; if (tab === "games" || tab === "racer" || tab === "moneygame") tab = "game";
  let view = "crypto", q = "", showQ = false, sortBy = "value";
  const TABS = [["overview","Overview"],["spot","Spot"],["fund","Funding"],["earn","VIP Plans"],["copy","AI Copy Trading"],["futures","Futures"],["pred","Prediction"],["game","Money Game"],["cfd","CFD"]];
  const html = `<div class="px-page px-as"><div class="px-tabs" id="atabs">${TABS.map(([k,n]) => `<button data-at="${k}" class="${tab===k?"on":""}">${n}</button>`).join("")}</div><div id="ab"></div></div>`;
  function totals(){
    const s = S(), bin = s.positions.reduce((a,p) => a + p.amount, 0), fm = s.fut.positions.reduce((a,p) => a + p.margin, 0) + s.fut.orders.reduce((a,o) => a + o.margin + o.fee, 0);
    const up = s.fut.positions.reduce((a,p) => a + E.futPnl(p).pnl, 0), vault = E.earnValue(), hold = spotHoldings(), hv = hold.reduce((a,x) => a + x.val, 0), hp = hold.reduce((a,x) => a + x.pnl, 0);
    const act = cstate().active, cv = act.reduce((a,c) => a + c.amt * (1 + copyPct(c) / 100), 0), cinv = act.reduce((a,c) => a + c.amt, 0);
    const d0 = new Date().setHours(0,0,0,0), usdtPnl = E.stats().todayPnl + s.fut.history.filter(x => x.closed >= d0).reduce((a,x) => a + x.profit, 0) + up;
    const fut = fm + up, total = s.balance + bin + fut + vault + hv + cv;
    return {fund:s.balance, bin, fm, up, fut, vault, hold, hv, hp, cv, cinv, cpn: cv - cinv, usdtPnl, tp: usdtPnl + hp, total, spot: bin + hv};
  }
  function calendar(){
    const now = new Date(), y = now.getFullYear(), m = now.getMonth(), first = new Date(y, m, 1), days = new Date(y, m+1, 0).getDate(), off = (first.getDay() + 6) % 7;
    const all = [...S().history.map(x => ({t:x.closed, p:x.profit})), ...S().fut.history.map(x => ({t:x.closed, p:x.profit}))];
    const byDay = {}; all.forEach(x => { const d = new Date(x.t); if (d.getMonth() === m && d.getFullYear() === y) byDay[d.getDate()] = (byDay[d.getDate()] || 0) + x.p; });
    const tot = Object.values(byDay).reduce((a,b) => a + b, 0);
    let cells = ["M","T","W","T","F","S","S"].map(d => `<div class="w">${d}</div>`).join("") + Array(off).fill("<div></div>").join("");
    for (let d = 1; d <= days; d++){ const v = byDay[d];
      cells += `<div class="d ${d === now.getDate() ? "t" : ""} ${v == null ? "" : v >= 0 ? "u" : "l"}">${d}${v != null ? `<small>${v >= 0 ? "+" : ""}${Math.abs(v) >= 1000 ? (v/1000).toFixed(1) + "K" : v.toFixed(0)}</small>` : ""}</div>`; }
    return `<div class="px-sec-h"><h2>${now.toLocaleString("en-US", {month:"long", year:"numeric"})} PnL</h2><b class="num ${cls(tot)}" style="font-size:13px">${signed(tot)} USDT</b></div><div class="px-cal">${cells}</div>`;
  }
  const txList = list => list.length ? list.map(x => {
      const dep = x.kind === "deposit", wd = x.kind === "withdrawal", tr = x.type === "transfer";
      const name = tr ? `Transfer ${esc(UI.walletName(x.from))} → ${esc(UI.walletName(x.to))}` : wd ? `Withdrawal ${esc(x.coin || "USDT")}` : `${dep ? "Deposit" : "Transfer"} ${esc(x.coin || "USDT")}`;
      const amt = tr ? x.amt : (x.coinAmt ?? x.amount), sub = tr ? "Completed" : wd ? (x.status || "Completed") : "Completed";
      return `<div class="px-row"><span class="px-ico n">${ic(dep ? "down" : tr ? "swap" : "up",16)}</span><div class="grow"><b>${name}</b><div class="px-mut">${U.dateStr(x.t)}${x.method ? " · " + esc(x.method) : ""}</div></div><div class="r"><b class="num ${dep?"up":""}">${dep?"+":wd?"-":""}${fmt(amt, x.coinAmt ? 6 : 2)}</b><span class="px-mut">${esc(sub)}</span></div></div>`; }).join("") : empty("file","No transactions yet");
  /* rows: {coin, amt, val, pnl, sub} */
  function rowsFor(t){
    const usdt = (val, sub, pnl, amt) => ({coin:"USDT", amt: amt ?? val, val, pnl, sub});
    const hold = t.hold.map(x => ({coin:x.coin, amt:x.amt, val:x.val, pnl:x.pnl, sub:null, cost:x.cost, apnl:x.apnl}));
    if (tab === "fund") return [usdt(store.wb("funding"), "Funding wallet", 0)];
    if (tab === "spot") return [usdt(store.wb("spot"), "Spot wallet", 0), ...hold, ...(t.bin > 0 ? [usdt(t.bin, "Open binary stake", 0)] : [])];
    if (tab === "futures") return [usdt(store.wb("futures") + t.fut, "Wallet + margin + unrealized PnL", t.up)];
    if (tab === "spot") return [...hold, ...(t.bin > 0 ? [usdt(t.bin, "Open binary stake", 0)] : [])];
    if (tab === "futures") return [usdt(t.fut, "Margin + unrealized PnL", t.up)];
    if (tab === "copy") return [usdt(t.cv, "Copy trading", t.cpn)];
    if (tab === "earn") return [usdt(t.vault, "Flexible vault", 0)];
    return [usdt(t.fund + t.bin + t.fut + t.cv + t.vault, "Fund, Futures, Copy, Earn", t.usdtPnl + t.cpn), ...hold];
  }
  const coinRow = (x, H) => { const base = x.val - x.pnl, pc = base > 0 ? x.pnl / base * 100 : 0;
    return `<div class="px-coin" data-coin="${esc(x.coin)}" tabindex="0" role="button">${UI.coinImg(x.coin, 38)}<div class="grow"><b>${esc(x.coin)}</b><div class="px-mut">${esc(x.sub || NAMES(x.coin))}</div></div><div class="r"><b class="num">${H(U.tiny ? U.tiny(x.amt, x.coin === "USDT" ? 2 : 6) : fmt(x.amt, x.coin === "USDT" ? 2 : 6))}</b><span class="px-mut num">${H("$" + money(x.val))}</span></div>
      <div class="pl"><span>Today's PnL</span><b class="num ${cls(x.pnl)}">${H(sgnUsd(x.pnl) + " (" + sgnPct(pc) + ")")}</b></div>${x.apnl != null && x.cost > 0 ? `<div class="pl pl2"><span>All-time PnL</span><b class="num ${cls(x.apnl)}">${H(sgnUsd(x.apnl) + " (" + sgnPct(x.apnl / x.cost * 100) + ")")}</b></div>` : ""}</div>`; };
  function pnlSheet(t){
    const pts = [C.START_BALANCE, ...S().balHist.map(x => x.b)].slice(-120), delta = pts[pts.length-1] - pts[0];
    U.sheet("PnL analysis", `<div class="px-pnl"><div class="px-mut">Cumulative balance change</div><div class="big num ${cls(delta)}">${signed(delta)} <small>USDT</small></div><div class="px-big">${spark(pts, 320, 110)}</div></div>
      <div class="px-kpis" style="margin:12px 0 16px"><div><span>Today's PnL</span><b class="num ${cls(t.tp)}">${signed(t.tp)}</b></div><div><span>Unrealized (Futures)</span><b class="num ${cls(t.up)}">${signed(t.up)}</b></div><div><span>Realized trades</span><b class="num">${S().history.length + S().fut.history.length}</b></div><div><span>Win rate</span><b class="num">${E.stats().winRate.toFixed(1)}%</b></div></div>${calendar()}`);
  }

  /* ---- Transfer sheet ---- */
  const XACC = [["spot","Spot / Trading",false],["earn","Earn (Flexible)",false],["fut","Futures",true],["copy","Copy Trading",true]];
  const xBal = k => k === "earn" ? E.vaultValue() : S().balance;
  function transferSheet(done){
    let from = "spot", to = "earn";
    const opts = sel => XACC.map(([k,n,dis]) => `<option value="${k}" ${dis ? "disabled" : ""} ${k === sel ? "selected" : ""}>${n}${dis ? " (uses Spot balance)" : ""}</option>`).join("");
    U.sheet("Transfer", `<div class="px-xf">
      <div class="px-xrow"><span class="lb">From</span><select id="xf" aria-label="From account">${opts(from)}</select></div>
      <div class="px-xsw"><button id="xs" aria-label="Swap accounts">${ic("swap",18,1.8)}</button></div>
      <div class="px-xrow"><span class="lb">To</span><select id="xt" aria-label="To account">${opts(to)}</select></div>
      <div class="px-xcoin">${UI.coinImg("USDT",26)}<b>USDT</b><span class="px-mut">Tether</span></div>
      <div class="px-fld"><label><span>Amount</span><span class="px-mut" id="xav"></span></label><div class="px-inp"><input id="xa" type="number" inputmode="decimal" placeholder="0.00"><button id="xm" class="px-link">Max</button><span>USDT</span></div></div>
      <div class="px-mut" style="margin:8px 0 14px">Futures &amp; Copy use your Spot/Trading balance.</div>
      <button class="px-btn pri blk lg" id="xok">Confirm</button></div>`, el => {
      const $ = q => el.querySelector(q), F = $("#xf"), T = $("#xt"), A = $("#xa");
      const av = () => Math.max(0, Math.floor(xBal(from) * 100) / 100);
      const upd = () => { F.value = from; T.value = to; $("#xav").textContent = "Available: " + money(av()) + " USDT"; };
      F.onchange = () => { from = F.value; if (to === from) to = from === "spot" ? "earn" : "spot"; upd(); };
      T.onchange = () => { to = T.value; if (to === from) from = to === "spot" ? "earn" : "spot"; upd(); };
      $("#xs").onclick = () => { [from, to] = [to, from]; upd(); };
      $("#xm").onclick = () => { A.value = av(); };
      $("#xok").onclick = () => {
        const v = +A.value; if (!(v > 0)) return toast("Enter an amount", "bad");
        if (v > av() + 1e-9) return toast("Insufficient balance", "bad");
        const err = E.vaultMove(Math.min(v, xBal(from)), from === "spot" ? "in" : "out");
        if (err) return toast(err, "bad");
        U.fx("claim"); U.closeLayer(); toast(`Transfer successful: ${money(v)} USDT to ${to === "earn" ? "Earn" : "Spot"}`, "ok"); done && done();
      };
      upd();
    });
  }
  const CHIPS = () => `<div class="px-sec-h" style="margin-top:14px"><h2>Coins</h2></div><div class="px-chips2"><div class="px-chip-g"><button data-v="crypto" class="on">Crypto</button><button data-v="account">Account</button></div><span class="sp"></span><button class="icon-btn" data-sq aria-label="Search">${ic("search",18,1.7)}</button><button class="icon-btn" data-filter aria-label="Sort">${ic("sort",18,1.7)}</button></div>`;
  /* v9: API Trade positions from the user's own exchange (Real mode, logged in) */
  let ATP = {t: 0, list: null};
  function atPortfolio(host, H){
    if (!host || !window.ACCT || !ACCT.isReal() || !window.Auth || !Auth.me || !Auth.me() || !window.Cloud || !Cloud.call) return;
    const sec = document.createElement("div"); sec.className = "px-sec"; host.appendChild(sec);
    const paint = list => { if (!sec.isConnected) return; if (!list || !list.length){ sec.remove(); return; }
      const sg = v => (+v > 0 ? "+" : +v < 0 ? "-" : "") + money(Math.abs(+v || 0));
      sec.innerHTML = `<div class="px-sec-h"><h2>API Trade positions (${list.length})</h2><a href="#/apitrade/positions">All</a></div>` + list.slice(0, 5).map(p => { const L = /^l|^buy/i.test(String(p.side || ""));
        return `<a class="px-row" href="#/apitrade/positions"><div class="grow"><b>${esc(String(p.symbol || ""))}</b> <span class="px-tag ${L ? "up" : "dn"}">${L ? "Long" : "Short"}${+p.lev ? " " + (+p.lev) + "x" : ""}</span><div class="px-mut">${esc(p.copy ? (p.chName || "Channel") : "Manual")} · ${esc(p.exName || p.ex || "")}</div></div><div class="r"><b class="num ${cls(p.pnl)}">${H(sg(p.pnl))}</b><span class="px-mut num">${H(sgnPct(+p.pnlPct || 0))}</span></div></a>`; }).join(""); };
    /* v9.1 light on the server: 30 s cache (5 min when the user has no positions), one request at a time, none while the app is hidden
       or when the API Trade state says no exchange is connected */
    const st = window.APITRADE_LIVE && APITRADE_LIVE.state && APITRADE_LIVE.state();
    if (st && Array.isArray(st.accounts) && !st.accounts.length) return sec.remove();
    const ttl = ATP.list && !ATP.list.length ? 300e3 : 30e3;
    if (ATP.list && Date.now() - ATP.t < ttl) return paint(ATP.list);
    if (ATP.busy || document.hidden){ if (ATP.list) paint(ATP.list); else sec.remove(); return; }
    ATP.busy = true;
    Cloud.call("apitrade/positions", {}).then(r => { ATP = {t: Date.now(), list: (r && r.positions) || []}; paint(ATP.list); }).catch(() => { ATP = {t: Date.now(), list: []}; sec.remove(); });
  }
  let vipSl = null, vipSlH = "";
  function render(r){
    const s = S(), t = totals(), hide = !!s.settings.hideBal, H = v => hide ? "******" : v, box = r.querySelector("#ab");
    const PI = UI.assetsProdInfo && UI.assetsProdInfo(tab);
    const label = {overview:"Total Assets", fund:"Funding Account", spot:"Spot Account", futures:"Futures Account", copy:"Copy Trading", earn:"VIP Plans"}[tab] || (PI && PI.label);
    const vipRun = tab === "earn" ? ((s.vip && s.vip.pos) || []).filter(x => !x.st) : [], vipInv = vipRun.reduce((a, x) => a + (+x.amount || 0), 0), vipPnl = vipRun.reduce((a, x) => a + (+x.paid || 0), 0), vipB0 = vipRun.reduce((a, x) => a + (+(x.amount0 != null ? x.amount0 : x.amount) || 0), 0);
    const val = PI ? PI.val : {overview:t.total, fund:store.wb("funding"), spot:t.spot + store.wb("spot"), futures:t.fut + store.wb("futures"), copy:t.cv, earn:vipInv}[tab];
    const pnl = PI ? PI.pnl : {overview:t.tp, fund:null, spot:t.hp, futures:t.up, copy:t.cpn, earn:vipPnl}[tab];
    const pc = pnl == null ? 0 : tab === "earn" ? (vipB0 > 0 ? pnl / vipB0 * 100 : 0) : pnl / Math.max(1, val - pnl) * 100;
    const acts = tab === "earn" ? `<div class="px-acts"><button data-vmine class="pri"><span>${ic("wallet",24,1.8)}</span>My Investment</button><a href="#/earn"><span>${ic("up",24,1.8)}</span>Invest</a><button data-vupg><span>${ic("zap",24,1.8)}</span>Upgrade</button><button data-xfer><span>${ic("swap",24,1.8)}</span>Transfer</button></div>` : `<div class="px-acts"><a href="#/deposit" class="pri"><span>${ic("down",24,1.8)}</span>Deposit</a><a href="#/withdraw"><span>${ic("up",24,1.8)}</span>Withdraw</a><button data-xfer><span>${ic("swap",24,1.8)}</span>Transfer</button><a href="#/copy"><span>${ic("users",24,1.8)}</span>AI Copy</a></div>`;
    const promo = `<a class="px-promo" href="#/earn"><div class="tx"><b>Earn up to 86% APR on USDT</b><span>Flexible and locked plans, redeem anytime</span></div>${ART.coins(84)}<i class="arr">${ic("chev",14,2)}</i></a>`;
    let body = "";
    if (PI){ body = UI.assetsProd(tab, H); }
    else if (tab === "overview" && view === "account"){
      const wb = store.wb, parts = [["Funding","fund",wb("funding"),"#2E6BFF"],["Spot","spot",wb("spot") + t.hv,"#7FA6FF"],["Futures","futures",Math.max(0,t.fut) + wb("futures"),"#5B6575"],["Up / Down / Options","spot",t.bin,"#8A94A6"],["Copy Trading","copy",t.cv,"#A8B3C4"],["VIP Plans","earn",t.vault + wb("earn"),"#D3D9E2"],["Money Game","games",wb("games"),"#6E7B93"],["Prediction","predict",wb("predict"),"#B9C2D3"]], sum = parts.reduce((a,p) => a + p[2], 0) || 1;
      body = CHIPS() + `<div class="px-alloc">${parts.filter(p => p[2] > 0).map(p => `<i style="flex:${p[2]/sum};background:${p[3]}"></i>`).join("")}</div>
        ${parts.map(([n,k,v,c]) => `<button class="px-acc" data-go="${k}"><i style="background:${c}"></i><div class="grow"><b>${n}</b><span class="px-mut">${hide ? "**" : (v/sum*100).toFixed(1) + "% of total"}</span></div><div class="r"><b class="num">${H(money(v))}</b><span class="px-mut">USDT</span></div><span class="ch">${ic("chev",14)}</span></button>`).join("")}`;
    } else if (tab === "earn"){
      const look = x => (window.VIP_UI && VIP_UI.look(x)) || x;
      body = `<div class="px-sec-h" style="margin-top:6px"><h2>Running VIP plans (${vipRun.length})</h2></div>` + (vipRun.length ? vipRun.map(x => { const lk = look(x), d = Math.min(x.days, x.last || 0), dl = x.daily != null && isFinite(+x.daily) ? +x.daily : x.amount * x.rate / 100 * (1 - x.fee / 100), b0 = +(x.amount0 != null ? x.amount0 : x.amount), pn = +x.paid || 0, nx = x.nextPayAt || (x.start + (x.last || 0) * 864e5);
        return `<a class="px-row vp-asr" href="#/earn"><div class="grow"><b>${esc(lk.name)}</b> <span class="px-tag">${esc(lk.tier || "")}</span><div class="px-mut num">Invested ${H(money(x.amount))} USDT &middot; ${H("+" + money(dl))} / day</div><div class="px-mut">Day ${d} / ${x.days} &middot; Next payout ${esc(U.dateStr(nx))}</div></div><div class="r"><b class="num ${cls(pn)}">${H(sgnUsd(pn))}</b><span class="px-mut num">${H(sgnPct(b0 > 0 ? pn / b0 * 100 : 0))}</span></div></a>`; }).join("") : empty("wallet", "No running VIP plans"));
    } else {
      let rows = rowsFor(t); if (s.settings.hideSmall) rows = rows.filter(x => x.val >= 1);
      if (q) rows = rows.filter(x => (x.coin + NAMES(x.coin)).toUpperCase().includes(q.toUpperCase()));
      rows.sort(sortBy === "name" ? (a,b) => a.coin.localeCompare(b.coin) : sortBy === "pnl" ? (a,b) => b.pnl - a.pnl : (a,b) => b.val - a.val);
      body = (tab === "overview" ? `<div class="px-sec-h"><h2>Wallets</h2><button class="px-link" data-xfer>Transfer</button></div>${WL.map(k => `<button class="px-acc" data-wl="${k}"><div class="grow"><b>${UI.walletName(k)}</b></div><div class="r"><b class="num">${H(money(store.wb(k)))}</b><span class="px-mut">USDT</span></div><span class="ch">${ic("chev",14)}</span></button>`).join("")}${CHIPS()}` : "")
        + (showQ ? `<label class="px-search" style="margin:0 0 8px">${ic("search",16)}<input id="aq" value="${esc(q)}" placeholder="Search coins" autocomplete="off" aria-label="Search coins"></label>` : "")
        + (tab === "spot" ? `<button class="as-dust" data-dust type="button"><span>Convert crypto dust into USDT</span>${ic("chev",14,2)}</button>` : "")
        + `<label class="px-chk" style="margin:4px 0"><input type="checkbox" data-small ${s.settings.hideSmall ? "checked" : ""}><span>Hide small balances</span></label>`
        + (rows.length ? rows.map(x => coinRow(x, H)).join("") : empty("wallet", s.settings.hideSmall ? "No balances above 1 USDT" : "No assets"));
      if (tab === "spot") body += `<a class="px-btn blk" style="margin-top:12px" href="#/trade">Trade</a>`;
      if (tab === "futures") body += `<div class="px-sec"><div class="px-sec-h"><h2>Position history</h2><a href="#/history">All</a></div>${s.fut.history.length ? UI.historyHtml(s.fut.history.slice(0, 5)) : empty("file","No closed positions")}</div>`;
      if (tab === "copy"){ const act = cstate().active; body += `<div class="px-sec-h" style="margin-top:14px"><h2>Active copies (${act.length})</h2><a href="#/copy/my">My copying</a></div>` + (act.length ? act.map(c => { const p = copyPct(c), pn = c.amt * p / 100; return `<a class="px-row" href="#/copy/my">${ART.avatar(c.lid, 36)}<div class="grow"><b>${esc(c.name)}</b><div class="px-mut">Invested ${H(money(c.amt))} USDT</div></div><div class="r"><b class="num ${cls(pn)}">${H(signed(pn))}</b><span class="px-mut num">${H(sgnPct(p))}</span></div></a>`; }).join("") : empty("users","No active copies")) + `<a class="px-btn pri blk" style="margin-top:12px" href="#/copy">Find traders</a>`;
        try { const lv = []; act.forEach(c => ((c.mir && c.mir.open) || []).forEach(o => lv.push(myPosHtml(c, o)))); if (lv.length) body += `<div class="px-sec-h" style="margin-top:14px"><h2>Live positions (${lv.length})</h2></div>` + lv.slice(0, 20).join(""); } catch (e) {} }
      if (tab === "fund" || tab === "overview") body += `<div class="px-sec"><div class="px-sec-h"><h2>Recent transactions</h2><a href="#/history">Trade history</a></div>${txList(s.tx.slice(0, tab === "fund" ? 20 : 5))}</div>`;
    }
    box.innerHTML = `<div class="px-ah"><div class="top"><div class="lb">${label}<button data-eye aria-label="${hide ? "Show" : "Hide"} balance">${ic(hide?"eyeoff":"eye",16)}</button></div><span class="sp"></span><button class="icon-btn" data-pnl aria-label="PnL analysis">${ic("chart",20,1.7)}</button><a class="icon-btn" href="#/history" aria-label="History">${ic("clockh",20,1.7)}</a></div>
      <div class="big num">${H(money(val))}<small>USDT ${ic("chevd",12,2)}</small></div><div class="eq num">${H("≈ $" + money(val * (M.usdtUsd ? M.usdtUsd() : 1)))}</div>
      ${pnl != null && tab === "earn" ? `<div class="pl">Total PnL <b class="num ${cls(pnl)}">${H(sgnUsd(pnl) + " (" + sgnPct(pc) + ")")}</b></div>` : pnl != null ? `<button class="pl" data-pnl>${tab === "copy" ? "Total PnL" : "Today's PnL"} <b class="num ${cls(pnl)}">${H(sgnUsd(pnl) + " (" + sgnPct(pc) + ")")}</b>${ic("chev",12,2)}</button>` : ""}</div>${acts}<div class="px-car-ph"></div><div id="alist">${body}</div>`;
    try { if (tab === "earn" && window.VIP_UI && VIP_UI.slides){ const ph = box.querySelector(".px-car-ph"), h = VIP_UI.slides(); if (ph){ if (!vipSl || vipSlH !== h){ vipSl = document.createElement("div"); vipSl.innerHTML = h; vipSlH = h; } ph.appendChild(vipSl); } } else UI.assetsCarousel && UI.assetsCarousel(box); } catch (e) {}
    try { if (tab === "overview" && view !== "account") atPortfolio(box.querySelector("#alist"), H); } catch (e) {}
    if (PI) try { UI.assetsProdBind(box, tab, () => render(r)); } catch (e) {}
    box.querySelectorAll("[data-dust]").forEach(b => b.onclick = () => UI.dustSheet(() => render(r)));
    box.querySelectorAll("#eaProds .pm-prod[data-p]").forEach(el => el.onclick = () => { const [c, d] = el.dataset.p.split(":"); window.EarnUI && window.EarnUI.subscribe(c, +d, () => render(r)); });
    box.querySelectorAll("[data-coin]").forEach(b => { const go = () => UI.coinSheet && UI.coinSheet(b.dataset.coin, t, () => render(r)); b.onclick = go; b.onkeydown = e => { if (e.key === "Enter") go(); }; });
    box.querySelectorAll("[data-xfer]").forEach(b => b.onclick = () => UI.transferSheet({done: () => render(r)}));
    box.querySelectorAll("[data-vmine]").forEach(b => b.onclick = () => { try { VIP_UI.mine(); } catch (e) { location.hash = "#/earn"; } });
    box.querySelectorAll("[data-vupg]").forEach(b => b.onclick = () => { let n = 0; try { n = VIP_UI.running(); } catch (e) {} if (!n) return toast("No running VIP plans", "info"); VIP_UI.mine(); });
    box.querySelectorAll("[data-wl]").forEach(b => b.onclick = () => UI.transferSheet({to: b.dataset.wl}));
    box.querySelectorAll("[data-eye]").forEach(b => b.onclick = () => { s.settings.hideBal = !s.settings.hideBal; store.save(); render(r); });
    box.querySelectorAll("[data-pnl]").forEach(b => b.onclick = () => { if (window.Pages && Pages.pnl) location.hash = "#/pnl"; else pnlSheet(t); });
    const sm = box.querySelector("[data-small]"); if (sm) sm.onchange = () => { s.settings.hideSmall = sm.checked; store.save(); render(r); };
    box.querySelectorAll("[data-v]").forEach(b => { b.classList.toggle("on", b.dataset.v === view); b.onclick = () => { view = b.dataset.v; render(r); }; });
    box.querySelectorAll("[data-go]").forEach(b => b.onclick = () => { tab = b.dataset.go === "games" ? "game" : b.dataset.go === "predict" ? "pred" : b.dataset.go; r.querySelectorAll("[data-at]").forEach(x => x.classList.toggle("on", x.dataset.at === tab)); render(r); });
    const sq = box.querySelector("[data-sq]"); if (sq) sq.onclick = () => { showQ = !showQ; if (!showQ) q = ""; render(r); if (showQ) r.querySelector("#aq")?.focus(); };
    const aq = box.querySelector("#aq"); if (aq) aq.oninput = () => { q = aq.value; const p = aq.selectionStart; render(r); const n = r.querySelector("#aq"); if (n){ n.focus(); n.setSelectionRange(p, p); } };
    const fl = box.querySelector("[data-filter]"); if (fl) fl.onclick = () => U.sheet("Sort by", [["value","Value (high to low)"],["pnl","Today's PnL"],["name","Name (A-Z)"]].map(([k,n]) => `<button class="px-opt ${sortBy===k?"on":""}" data-k="${k}">${n}${sortBy===k ? ic("check",18,2) : ""}</button>`).join(""), el => el.querySelectorAll("[data-k]").forEach(b => b.onclick = () => { sortBy = b.dataset.k; U.closeLayer(); render(r); }));
  }
  return {html, title:"Assets", mount(r){
    render(r);
    try { const on = r.querySelector("#atabs .on"); if (on) r.querySelector("#atabs").scrollLeft = Math.max(0, on.offsetLeft - 40); } catch (e) {}
    r.querySelectorAll("[data-at]").forEach(b => b.onclick = () => { tab = b.dataset.at; r.querySelectorAll("[data-at]").forEach(x => x.classList.toggle("on", x===b)); q = ""; showQ = false; render(r); });
    const iv = setInterval(() => { if (r.isConnected && document.activeElement?.id !== "aq") render(r); }, 4000), offs = [bus.on("balance", () => { if (document.activeElement?.id !== "aq") render(r); })];
    this.unmount = () => { clearInterval(iv); offs.forEach(f => f()); };
  }};
};

/* ======================= DEPOSIT ======================= */
const NETS = {
  USDT:[["BSC","BNB Smart Chain (BEP20)","bnb",1,1],["TRX","Tron (TRC20)","trx",1,1],["ETH","Ethereum (ERC20)","eth",1,2],["POL","Polygon POS","pol",1,1],["SOL","Solana","sol",1,1],["ARBITRUM","Arbitrum One","arb",1,1],["OPTIMISM","Optimism","op",1,1]],
  BTC:[["BTC","Bitcoin","btc",0.00001,10],["BSC","BNB Smart Chain (BEP20)","bnb",0.00001,1]],
  ETH:[["ETH","Ethereum (ERC20)","eth",0.00001,2],["ARBITRUM","Arbitrum One","arb",0.00001,1],["OPTIMISM","Optimism","op",0.00001,1],["BSC","BNB Smart Chain (BEP20)","bnb",0.00001,1]],
  BNB:[["BSC","BNB Smart Chain (BEP20)","bnb",0.0001,1]], SOL:[["SOL","Solana","sol",0.001,1]], TRX:[["TRX","Tron (TRC20)","trx",0.1,1]],
  XRP:[["XRP","XRP Ledger","xrp",1,1]], DOGE:[["DOGE","Dogecoin","doge",1,10]], LTC:[["LTC","Litecoin","ltc",0.0001,10]], TON:[["TON","TON","ton",0.01,1]]
};
const netsFor = c => NETS[c] || [["BSC","BNB Smart Chain (BEP20)","bnb",0.01,1],[c,(window.COIN_NAMES[c] || c) + " Network",c.toLowerCase(),0.01,2]];
const coinIcon = (c, size=36) => UI.coinImg(c, size);
/* v7.4: USDT minimum deposit = 1 USDT; every other coin uses the Binance standard minimum deposit for that network */
const depMin = (coin, fallback) => coin === "USDT" ? 1 : fallback;
const depMinTxt = (coin, fallback) => coin === "USDT" ? "1 USDT" : fmt(depMin(coin, fallback), 8).replace(/\.?0+$/, "") + " " + coin;
function paperAddr(coin, net){ let h = 0; const seed = S().profile.uid + coin + net; for (const ch of seed) h = (h * 131 + ch.charCodeAt(0)) >>> 0; let hex = ""; for (let i=0;i<8;i++){ h = (h * 1103515245 + 12345) >>> 0; hex += h.toString(16).padStart(8,"0"); } return "PAPER" + net.slice(0,3) + hex.slice(0, 33); }
Pages.deposit = (params) => {
  const coin = (params[0] || "").toUpperCase(), net = (params[1] || "").toUpperCase();
  if (!coin) return selectCoin();
  if (!net) return chooseNet(coin);
  return depositPage(coin, net);
};
function selectCoin(){
  const trending = ["USDT","BTC","ETH","BNB"];
  const html = `<div class="px-page">${head("Select Currency")}
    <label class="px-search">${ic("search",16)}<input id="cq" placeholder="Search coins" autocomplete="off" aria-label="Search coins"></label>
    <div id="cl"></div></div>`;
  return {html, title:"Deposit", mount(r){
    const all = () => { const set = new Set(["USDT", ...M.cryptoOrder.map(s => M.get(s)?.base).filter(Boolean)]); return [...set].sort((a,b) => a.localeCompare(b)); };
    const row = c => `<a class="px-row" href="#/deposit/${c}">${coinIcon(c)}<div class="grow"><b>${c}</b><div class="px-mut">${esc(c === "USDT" ? "TetherUS" : window.COIN_NAMES[c] || c)}</div></div><span style="color:var(--muted)">${ic("chev",16)}</span></a>`;
    const render = q => {
      const box = r.querySelector("#cl"); q = (q || "").trim().toUpperCase();
      if (q){ const l = all().filter(c => c.includes(q) || (window.COIN_NAMES[c] || "").toUpperCase().includes(q)); box.innerHTML = `<div style="padding-top:8px">${l.map(row).join("") || empty("search","No coins found")}</div>`; return; }
      const groups = {}; all().forEach(c => { const k = /[0-9]/.test(c[0]) ? "#" : c[0]; (groups[k] ||= []).push(c); });
      box.innerHTML = `<div class="px-grp">Popular</div><div class="px-chips" style="padding-bottom:6px">${trending.map(c => `<button data-go="${c}" style="display:inline-flex;align-items:center;gap:6px;height:34px">${coinIcon(c,18)}${c}</button>`).join("")}</div>
        ${Object.keys(groups).map(k => `<div class="px-grp" id="g-${k === "#" ? "n" : k}">${k}</div>${groups[k].map(row).join("")}`).join("")}
        <div class="px-az">${Object.keys(groups).map(k => `<button data-az="${k === "#" ? "n" : k}">${k}</button>`).join("")}</div>`;
      box.querySelectorAll("[data-go]").forEach(b => b.onclick = () => location.hash = "#/deposit/" + b.dataset.go);
      box.querySelectorAll("[data-az]").forEach(b => b.onclick = () => document.getElementById("g-" + b.dataset.az)?.scrollIntoView({behavior:"smooth"}));
    };
    render(); r.querySelector("#cq").addEventListener("input", e => render(e.target.value));
    this.unmount = bus.on("list", () => render(r.querySelector("#cq")?.value));
  }};
}
function chooseNet(coin){
  const html = `<div class="px-page">${head("Choose Network")}
    <div class="px-row" style="border:0;padding:4px 0 8px">${coinIcon(coin, 32)}<div class="grow"><b>${esc(coin)}</b><div class="px-mut">${esc(coin === "USDT" ? "TetherUS" : window.COIN_NAMES[coin] || coin)}</div></div></div>
    ${netsFor(coin).map(([k,n,ico,min,eta]) => `<a class="px-net" href="#/deposit/${coin}/${k}">${coinIcon(ico.toUpperCase(), 32)}<div class="grow"><div class="tt">${k}<small>${esc(n)}</small></div><div class="mm">Min. deposit ${depMinTxt(coin, min)} · ~${eta} min</div></div><span style="color:var(--muted)">${ic("chev",16)}</span></a>`).join("")}
    <div class="px-notice">${ic("info",14)}<span>Only networks supported by ${esc(C.APP_NAME)} are listed. Deposits are credited to your paper-trading account.</span></div></div>`;
  return {html, title:"Choose Network"};
}
function depositPage(coin, net){
  const nd = netsFor(coin).find(x => x[0] === net) || netsFor(coin)[0], addr = paperAddr(coin, net);
  const html = `<div class="px-page">${head("Deposit " + coin, `<a class="icon-btn" href="#/assets/funding" aria-label="History">${ic("clockh",20,1.7)}</a>`)}
    <a class="px-net" href="#/deposit/${coin}">${coinIcon(coin, 32)}<div class="grow"><div class="px-mut">Network</div><div class="tt" style="margin-top:1px">${esc(nd[0])}<small>${esc(nd[1])}</small></div></div><span style="color:var(--muted)">${ic("chev",16)}</span></a>
    <div class="px-sec" style="text-align:center;border:0;padding-bottom:12px"><div class="px-qr" id="qr"></div>
      <div class="px-mut" style="text-align:left;margin-bottom:6px">Deposit address</div>
      <div class="px-addr"><div class="a num" style="text-align:left"><em>${addr.slice(0,8)}</em>${addr.slice(8,-6)}<em>${addr.slice(-6)}</em></div><button class="icon-btn" data-copy aria-label="Copy address" style="color:var(--brand)">${ic("copy",18)}</button></div></div>
    <div style="padding:0 0 12px;border-bottom:1px solid var(--line)">
      <div class="px-kv"><span>Deposit to</span><b>Spot account</b></div>
      <div class="px-kv"><span>Minimum deposit</span><b class="num">${depMinTxt(coin, nd[3])}</b></div>
      <div class="px-kv"><span>Credited after</span><b>1 confirmation</b></div>
      <div class="px-kv"><span>Estimated arrival</span><b>~${nd[4]} min</b></div></div>
    <div class="px-notice" style="margin-top:14px">${ic("info",14)}<span>This address cannot receive real crypto. Use the Deposit button below to add funds instantly. Do not send crypto to it.</span></div>
    <div id="pend"></div>
    <button class="px-btn pri blk lg" data-dep style="margin-top:16px">Deposit</button></div>`;
  return {html, title:"Deposit " + coin, mount(r){
    const q = r.querySelector("#qr");
    try { const qr = window.qrcode(0, "M"); qr.addData("paper:" + addr); qr.make(); q.innerHTML = `${qr.createSvgTag({cellSize:5, margin:0, scalable:true})}<span class="lg">${coinIcon(coin, 30)}</span>`; q.querySelector("svg").setAttribute("style","width:100%;height:100%"); } catch { q.innerHTML = `<div class="px-empty">${ic("qr",32,1.4)}</div>`; }
    r.querySelector("[data-copy]").onclick = () => U.copyText(addr, "Address copied");
    r.querySelector("[data-dep]").onclick = () => {
      const px = coin === "USDT" ? 1 : (M.get(coin + "USDT")?.price || 0);
      U.sheet("Deposit " + coin, `<div class="px-fld"><label><span>Amount</span><span id="dvu"></span></label><div class="px-inp"><input id="dv" type="number" inputmode="decimal" value="${coin === "USDT" ? 1000 : +(1000/(px||1)).toFixed(6)}"><span>${esc(coin)}</span></div></div>
        <div class="px-chips" style="margin-bottom:14px">${[10,50,100,1000,5000].map(v => `<button data-u="${v}">$${fmt(v,0)}</button>`).join("")}</div><div class="px-err" id="de"></div>
        <button class="px-btn pri blk lg" data-ok>Confirm Deposit</button>`, el => {
        const upd = () => { const v = parseFloat(el.querySelector("#dv").value) || 0; el.querySelector("#dvu").textContent = `≈ ${money(v * px)} USDT`; };
        upd(); el.querySelector("#dv").oninput = upd;
        el.querySelectorAll("[data-u]").forEach(b => b.onclick = () => { el.querySelector("#dv").value = coin === "USDT" ? b.dataset.u : +(b.dataset.u / (px||1)).toFixed(6); upd(); });
        el.querySelector("[data-ok]").onclick = () => {
          const v = parseFloat(el.querySelector("#dv").value), usd = v * px;
          const e = !(v > 0) ? "Please enter the amount." : (coin === "USDT" ? usd < 1 - 1e-9 : v < depMin(coin, nd[3]) - 1e-12) ? `Minimum deposit is ${depMinTxt(coin, nd[3])}.` : !px ? "Price unavailable. Try again shortly." : usd > 1000000 ? "Maximum 1,000,000 USDT per deposit." : "";
          if (e){ el.querySelector("#de").textContent = e; return; }
          U.closeLayer();
          const box = r.querySelector("#pend"), id = U.uid();
          box.innerHTML = `<div class="px-row" style="margin-top:8px"><span class="px-ico">${ic("clock",16)}</span><div class="grow"><b>Deposit pending</b><div class="px-mut" id="pc">${fmt(v,6)} ${coin} · 0/1 confirmations</div></div><div class="spin"></div></div>`;
          setTimeout(() => { const pc = r.querySelector("#pc"); if (pc) pc.textContent = `${fmt(v,6)} ${coin} · 1/1 confirmations`; }, 1800);
          setTimeout(() => {
            S().tx.unshift({id, kind:"deposit", amount:usd, coin, coinAmt:v, method: net + " network", t:Date.now()});
            store.addWallet("funding", usd, "deposit");
            store.notify("Deposit successful", `${fmt(v,6)} ${coin} (≈ ${money(usd)} USDT) has been credited`, "ok");
            U.fx("claim");
            if (r.isConnected) r.querySelector("#pend").innerHTML = `<div class="px-row" style="margin-top:8px"><span class="px-ico g">${ic("check",16)}</span><div class="grow"><b>Deposit successful</b><div class="px-mut">${fmt(v,6)} ${coin} · ≈ ${money(usd)} USDT credited</div></div><a class="px-btn sm" href="#/assets">View</a></div>`;
            toast("Deposit successful", "ok");
          }, 3200);
        };
      });
    };
  }};
}


/* ======================= COPY TRADING (AI models) ======================= */
/* v7.1: the traders are AI models. COPY_MODELS is the editable config (admin can override it from localStorage "nt_copy_models":
   an array of {id,name,maker,model,site}; matching ids are patched, unknown ids are added). `model` = the maker's latest model name. */
const COPY_MODELS_DEFAULT = [
  {id:"gpt", name:"ChatGPT", maker:"OpenAI", model:"GPT-5.5", site:"openai.com"},
  {id:"grok", name:"Grok", maker:"xAI", model:"Grok 5", site:"x.ai"},
  {id:"gemini", name:"Gemini", maker:"Google", model:"Gemini 3.5 Pro", site:"gemini.google.com"},
  {id:"claude", name:"Claude", maker:"Anthropic", model:"Fable 5.2", site:"claude.ai"},
  {id:"deepseek", name:"DeepSeek", maker:"DeepSeek", model:"DeepSeek V4", site:"deepseek.com"}
];
const COPY_MODELS = (() => { const out = COPY_MODELS_DEFAULT.map(m => Object.assign({}, m));
  try { const o = JSON.parse(localStorage.getItem("nt_copy_models") || "null");
    if (Array.isArray(o)) o.forEach(x => { if (!x || !x.id) return; const i = out.findIndex(m => m.id === x.id), c = {};
      ["name", "maker", "model", "site"].forEach(k => { if (x[k]) c[k] = String(x[k]); });
      if (i >= 0) Object.assign(out[i], c); else out.push(Object.assign({id: String(x.id), name: String(x.id), maker: "", model: "", site: ""}, c)); }); } catch {}
  return out; })();
window.COPY_MODELS = COPY_MODELS;
/* trading personality of each model (perp = futures, bin = binary Up/Down). Unknown ids get a profile derived from a hash. */
const MPROF = {
  gpt:{c:"#10A37F", risk:"balanced", sty:"swing", sym:"BTCUSDT", roi:[5.8,23.4,66.1], wr:63, mdd:9.8, days:612, lev:[5,10,20], style:"Balanced multi-asset swing strategy", bsym:"BTCUSDT", broi:[4.9,19.8], bwr:64, bmdd:10.4, bdays:402},
  grok:{c:"#7C8798", risk:"aggressive", sty:"scalper", sym:"SOLUSDT", roi:[11.4,41.7,118.3], wr:56, mdd:22.4, days:355, lev:[10,20,30], style:"News-driven high-speed momentum strategy", bsym:"SOLUSDT", broi:[10.2,38.4], bwr:56, bmdd:23.1, bdays:301},
  gemini:{c:"#4285F4", risk:"balanced", sty:"trend", sym:"ETHUSDT", roi:[6.9,27.1,74.6], wr:61, mdd:12.1, days:498, lev:[5,10,20], style:"Multi-timeframe trend-following strategy", bsym:"ETHUSDT", broi:[5.4,21.6], bwr:62, bmdd:11.6, bdays:377},
  claude:{c:"#D97757", risk:"conservative", sty:"swing", sym:"BTCUSDT", roi:[3.4,15.2,41.8], wr:69, mdd:5.2, days:701, lev:[3,5,10], style:"Risk-first disciplined swing strategy", bsym:"BTCUSDT", broi:[3.1,13.9], bwr:68, bmdd:6.3, bdays:450},
  deepseek:{c:"#4D6BFE", risk:"aggressive", sty:"scalper", sym:"XRPUSDT", roi:[8.2,31.5,86.9], wr:58, mdd:15.7, days:287, lev:[10,20,30], style:"Quant mean-reversion scalper", bsym:"XRPUSDT", broi:[7.1,26.7], bwr:59, bmdd:15.9, bdays:244}
};
const modelProf = m => { if (MPROF[m.id]) return MPROF[m.id]; const h = k => hash01(m.id + k), syms = ["BTCUSDT","ETHUSDT","SOLUSDT","BNBUSDT","XRPUSDT"], sym = syms[Math.floor(h("s") * 5)], r30 = 14 + h("r") * 28;
  const rk = ["conservative","balanced","aggressive"][Math.floor(h("rk") * 3)];
  return {c:`hsl(${Math.floor(h("c") * 360)} 62% 48%)`, risk:rk, sty:["swing","trend","scalper"][Math.floor(h("t") * 3)], sym, roi:[+(r30 * .25).toFixed(1), +r30.toFixed(1), +(r30 * 2.7).toFixed(1)], wr:Math.round(55 + h("w") * 12), mdd:+(6 + h("d") * 14).toFixed(1), days:Math.round(200 + h("y") * 400), lev:{conservative:[3,5,10], balanced:[5,10,20], aggressive:[10,20,30]}[rk], style:"AI trader", bsym:sym, broi:[+(r30 * .2).toFixed(1), +(r30 * .85).toFixed(1)], bwr:Math.round(55 + h("bw") * 10), bmdd:+(7 + h("bd") * 14).toFixed(1), bdays:Math.round(180 + h("by") * 300)}; };
const iniOfName = n => String(n).replace(/[^A-Za-z]/g, "").slice(0, 2).toUpperCase() || "AI";
/* ---- model logo: maker favicon on a white disc, letter + brand colour fallback ---- */
const mById = id => COPY_MODELS.find(m => m.id === id);
function modelLogo(mid, size = 40){
  const m = mById(mid); if (!m) return "";
  const c = modelProf(m).c, f = Math.round(size * .44);
  const src = m.site ? `assets/logos/${m.site}.png` : "";
  return `<span class="ax-logo${src && window.IMG_OK && IMG_OK.has(src) ? " ok" : ""}" style="width:${size}px;height:${size}px;--c:${c};font-size:${f}px"><b>${esc(String(m.name)[0].toUpperCase())}</b>${m.site ? `<img src="${src}" alt="" ${window.IMG_OK && IMG_OK.has(src) ? 'decoding="sync"' : 'loading="lazy" decoding="async"'} data-oe="rm" data-ol="pok">` : ""}</span>`;
}
window.AIM = {models: COPY_MODELS, logo: modelLogo, logoFor: (seed, size) => { const m = /^[pb]_(.+)$/.exec(String(seed)); return m && mById(m[1]) ? modelLogo(m[1], size) : ""; }};
/* [id, nickname, style, symbol, roi[7D,30D,90D], pnl30, winRate, maxDD, aum, followers, tradingDays, payout, tradesPerDay] (aum / followers / pnl30 are derived below) */
const LEADS = COPY_MODELS.flatMap(m => { const p = modelProf(m), ps = ["p_" + m.id, m.name, p.style, p.sym, p.roi, 0, p.wr, p.mdd, 0, 0, p.days];
  return [ps].map(a => ({a, m, p})); }).map(({a, m, p}) => { const roi = a[4].slice(); if (!roi[2]) roi[2] = +(roi[1] * (2.3 + hash01(a[0]) * .5)).toFixed(1);
  return {id:a[0], mid:m.id, name:m.name, model:m.model, maker:m.maker, style:a[2], sym:a[3], roi, pnl30:0, wr:a[6], mdd:a[7], aum:0, f:0, days:a[10], bin: a[0][0] === "b", pay: a[11] || 0, tpd: a[12] || 0, sty:p.sty, levs:p.lev, risk:p.risk || "balanced", ini:iniOfName(m.name)}; });
window.SIMLEADS = LEADS;   /* traders are simulated by SIM (js/x3.js) */
/* realistic, slowly drifting AUM (deterministic by time, same on all devices). Copiers and 30D PnL are derived from it. */
const DAYMS = 864e5, ANCHOR = Date.UTC(2026, 10, 27);
function aumOf(l, t){ t = t || Date.now(); const r30 = (l.roi && l.roi[1]) || 0; return copiersOf(l, t) * avgCopyOf(l, t) * (1 + Math.max(-40, Math.min(60, r30)) / 100 * .5); }
/* v7.5: copiers per AI trader between 100 and 2,000, drifting up and down over hours/days (same on every device); AUM = copiers x average copy */
const vnz = (id, t, sc) => { const x = t / sc, i = Math.floor(x), f = x - i, s = f * f * (3 - 2 * f), a = hash01(id + sc + i), b = hash01(id + sc + (i + 1)); return a + (b - a) * s - .5; };
function copiersOf(l, t){ t = t || Date.now(); const u = hash01(l.id + "cpb"), base = 260 + 1380 * Math.pow(u, .9);
  const v = base * (1 + .34 * vnz(l.id, t, DAYMS * 4.5) + .16 * vnz(l.id, t, DAYMS * .9) + .05 * vnz(l.id, t, 36e5 * 2.5)) + (hash01(l.id + Math.floor(t / 6e4)) - .5) * 4;
  return Math.round(Math.max(100, Math.min(2000, v))); }
const avgCopyOf = (l, t) => (l.bin ? 140 : 260) + (l.bin ? 260 : 620) * hash01(l.id + "avc") + 60 * vnz(l.id + "a", t || Date.now(), DAYMS * 2);
const pnlOfAum = (aum, roi) => { const r = Math.max(-80, roi); return aum * r / (100 + r); };
const startOf = l => Math.min(ANCHOR - l.days * DAYMS, Date.now() - DAYMS);
const histCount = l => 50 + Math.floor(hash01(l.id + "hc") * 51);
/* v8.9 admin-set AI trader stats: the server (copy/stats) sends start values set in Admin -> Trading -> AI Copy plus what was recorded since.
   Fields the admin left empty stay automatic. Everything below reads through AISO.get(id); Demo and Real see the same numbers. */
const AISO = window.AISO = {map: {}, droi: {}, ready: false, off: 0, cbs: [], t: 0,
  get(id){ return this.off ? null : this.map[id] || null; },
  when(cb){ if (this.ready) cb(); else this.cbs.push(cb); },
  load(){ if (!(window.Cloud && Cloud.on && Cloud.token && Cloud.token()) || Date.now() - this.t < 20000) return Promise.resolve(); this.t = Date.now();
    return Cloud.call("copy/stats", {}).then(j => { this.map = (j && j.stats) || {}; this.droi = (j && j.droi) || {}; this.ready = true; const f = this.cbs.splice(0); f.forEach(c => { try { c(); } catch {} }); }).catch(() => {}); }};
setTimeout(() => AISO.load(), 1200); setInterval(() => AISO.load(), 60000);
/* run fn with the automatic (not admin-set) numbers, for the admin form */
AISO.auto = fn => { AISO.off++; try { return fn(); } finally { AISO.off--; } };
const fixGet = (o, get) => { ["aum", "f"].forEach(k => Object.defineProperty(o, k, {get: () => { const x = AISO.get(get(o).id); return k === "aum" ? (x && x.aum != null ? x.aum : aumOf(get(o))) : (x && x.copiers != null ? x.copiers : copiersOf(get(o))); }, set(){}, enumerable: true, configurable: true}));
  Object.defineProperty(o, "pnl30", {get: () => { const x = AISO.get(get(o).id); return x && x.cpnl != null ? x.cpnl : pnlOfAum(aumOf(get(o)), (get(o).roi && get(o).roi[1]) || 0); }, set(){}, enumerable: true, configurable: true}); };
LEADS.forEach(l => fixGet(l, x => x));
const PRICE_FB = {BTC:67000, ETH:3300, SOL:160, BNB:600, XRP:.55, DOGE:.15, AVAX:35, LINK:15, XAU:2350, EUR:1.08};
const PERS = [["7D",0],["30D",1],["90D",2],["180D",3],["All",4]];
/* v7.9: all AI traders joined the platform together (fixed date). Age is shown as months / days / hours, e.g. "3m 6d 7h". */
const AI_JOIN = Date.UTC(2026, 7, 26, 4, 30);
function joinAge(t){ const a = new Date(AI_JOIN), b = new Date(t || Date.now()); let m = (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + b.getUTCMonth() - a.getUTCMonth();
  const at = k => Date.UTC(a.getUTCFullYear(), a.getUTCMonth() + k, a.getUTCDate(), a.getUTCHours(), a.getUTCMinutes()); if (at(m) > b.getTime()) m--;
  const ms = Math.max(0, b.getTime() - at(m)); return Math.max(0, m) + "m " + Math.floor(ms / 864e5) + "d " + Math.floor(ms % 864e5 / 36e5) + "h"; }
/* running time of an AI trader: admin-set days (then counting on) or the common platform age */
function ageOf(id){ const x = AISO.get(id); if (!x || x.days == null) return joinAge(); const d = x.days, h = Math.floor((d % 1) * 24); return Math.floor(d) + "d " + h + "h"; }
const isRealAcct = () => !!(window.ACCT && ACCT.isReal && ACCT.isReal());
/* v7.9 Mock: every AI trader has one mock wallet (10,000 USDT) that never touches the real or demo balances */
const MOCK_START = 10000;
const mockW = () => { const x = S(); return x.mockw && typeof x.mockw === "object" ? x.mockw : (x.mockw = {}); };
function mockEnsure(lid){ const w = mockW(); if (!w[lid] || !(w[lid].bal >= 0)){ w[lid] = {bal: MOCK_START, t: Date.now()}; store.save(); } return w[lid]; }
const baseOf = sym => sym.replace(/USDT$/, "").replace(/USD$/, "");
const XICO = new Set(["ASTER", "CRO", "MNT", "KAS"]);   /* v8.7: coins the AI traders may trade that have no bundled logo */
const symIcon = (sym, size) => { const b = baseOf(sym); if (XICO.has(b)) return `<img class="coin" src="assets/aicoins/${b.toLowerCase()}.svg" alt="${b}" width="${size}" height="${size}" style="width:${size}px;height:${size}px" data-oe="rm">`; const p = M.get(sym); return p ? UI.pairIcon(p, size) : UI.coinImg(baseOf(sym), size); };
const symLabel = sym => { const p = M.get(sym); return p ? M.label(p) : (sym.endsWith("USDT") ? baseOf(sym) + "/USDT" : sym); };
const symPx = (sym, v) => { const p = M.get(sym); try { return M.fmtPx(p || {dp: v < 10 ? 4 : 2}, v); } catch { return fmt(v, v < 10 ? 4 : 2); } };
const tdesc = mk => mk === "spot" ? .42 : 1;
window.COPY_LEADERS = LEADS.filter(l => !l.bin).map(l => ({id:l.id, name:l.name, f:l.f, model:l.model, roi:l.roi[1], pnl30:l.pnl30, aum:l.aum, wr:l.wr, ini:l.ini, tag:"Perp", spark:null, bin:false}));
window.COPY_LEADERS.forEach(x => { const l = LEADS.find(y => y.id === x.id); Object.defineProperty(x, "aum", {get: () => l.aum, set(){}, enumerable: true, configurable: true}); Object.defineProperty(x, "pnl30", {get: () => l.pnl30, set(){}, enumerable: true, configurable: true}); Object.defineProperty(x, "f", {get: () => l.f, set(){}, enumerable: true, configurable: true}); x.getSpark = n => curve(l, 1, "futures", n || 24); x.getPts = (n, per) => curvePts(l, per == null ? 1 : per, "futures", n || 28); x.stats = per => lstats(l, per == null ? 1 : per, "futures"); });
/* growth before the last 90 days (for 180D / All), deterministic from the live 90D figure so every period stays consistent */
const priorOf = (l, per, roi90) => { const days = Math.max(1, (Date.now() - startOf(l)) / DAYMS), k = .4 + hash01(l.id + "k180") * .55, p180 = roi90 * k * Math.min(1, Math.max(0, (days - 90) / 90));
  return per === 3 ? p180 : p180 + roi90 * (.3 + hash01(l.id + "kall") * .3) * Math.max(0, days - 180) / 90; };
function lstats(l, per, mk){
  const r = lstats1(l, per, mk), x = AISO.get(l.id); if (!x) return r; const o = {};
  if (x.cpnl != null) o.cpnl = x.cpnl;
  if (per === 1){ if (x.roi != null){ o.roi = x.roi; o.pnl = START_BAL * x.roi / 100; } if (x.wr != null) o.wr = x.wr; if (x.mdd != null) o.mdd = x.mdd; }
  return Object.assign({}, r, o);
}
function lstats1(l, per, mk){
  const sx = per >= 3 && window.SIM && SIM.stats(l.id, per);
  if (per >= 3 && !sx){ const b = lstats(l, 2, mk), roi = b.roi + priorOf(l, per, b.roi); return Object.assign({}, b, {roi, pnl: START_BAL * roi / 100, cpnl: pnlOfAum(b.aum, roi), mdd: b.mdd * (per === 3 ? 1.12 : 1.3)}); }
  const s = lstats0(l, per, mk), aum = l.aum * (mk === "spot" ? .6 : 1), p = modelProf(mById(l.mid) || {id: l.mid}), floor = (l.bin ? p.bmdd : p.mdd) * [.4, .75, 1, 1.12, 1.3][per];
  return Object.assign({}, s, {aum, cpnl: pnlOfAum(aum, s.roi), mdd: Math.max(s.mdd, floor)});
}
const START_BAL = 10000;
const RISKS = {conservative:["Conservative", "lo"], balanced:["Balanced", "md"], aggressive:["Aggressive", "hi"]};
const riskOf = l => RISKS[l.risk] || RISKS.balanced;
const riskTag = l => { const r = riskOf(l); return `<em class="ax-risk ${r[1]}">${r[0]}</em>`; };
/* interactive ROI / PnL chart: the shared helper window.SPARK (js/spark.js, lead); a static sparkline if it is not loaded */
function chartInto(el, pts, o){
  if (!el || !pts) return; o = o || {};
  if (window.SPARK && SPARK.attach){
    if (el.__sp && el.__sp.update && el.__spC === o.color){ el.__sp.update(pts); return; }
    if (el.__sp && el.__sp.destroy){ try { el.__sp.destroy(); } catch {} }
    el.__sp = SPARK.attach(el, pts, o); el.__spC = o.color; return; }
  const key = o.key || "roi"; el.innerHTML = spark(pts.map(p => +p[key] || 0), 320, o.h || 52, o.color);
}
/* ROI curve with time / PnL for the interactive chart (SPARK) */
function curvePts(l, per, mk, n){
  const pts = curvePts1(l, per, mk, n), x = AISO.get(l.id); if (per !== 1 || !x || x.roi == null || !pts || pts.length < 2) return pts;
  const last = pts[pts.length - 1].roi, k = Math.abs(last) > .05 ? x.roi / last : 0, N = pts.length - 1;
  return pts.map((p, i) => { const r = k ? p.roi * k : p.roi + x.roi * i / N; return Object.assign({}, p, {roi: r, pnl: START_BAL * r / 100}); });
}
function curvePts1(l, per, mk, n){
  const sp = window.SIM && SIM.series(l.id, per, n); if (sp) return sp;
  const v = curve(l, per, mk, n), now = Date.now(), st = per === 4 ? startOf(l) : now - PERD2[per] * DAYMS;
  return v.map((r, i) => ({t: st + (now - st) * i / (n - 1), roi: r, pnl: START_BAL * r / 100}));
}
function lstats0(l, per, mk){
  const sx = window.SIM && SIM.stats(l.id, per);
  if (sx) return {roi:sx.roi, pnl:sx.pnl, wr:sx.wr, mdd:sx.mdd, aum:sx.aum, pay:l.pay, tpd:Math.round(sx.tpd * 10) / 10 || l.tpd, n:sx.n, eq:sx.eq, base:sx.base};
  const f = tdesc(mk), roi = l.roi[per] * f, pnl = l.pnl30 * (l.roi[per] / l.roi[1]) * (mk === "spot" ? .5 : 1);
  return {roi, pnl, wr: Math.min(96, l.wr + (mk === "spot" ? 3 : 0)), mdd: l.mdd * (mk === "spot" ? .55 : 1), aum: l.aum * (mk === "spot" ? .6 : 1), pay: l.pay, tpd: l.tpd};
}
function curve(l, per, mk, n){
  const v = curve1(l, per, mk, n), x = AISO.get(l.id); if (per !== 1 || !x || x.roi == null || !v || v.length < 2) return v;
  const last = v[v.length - 1], k = Math.abs(last) > .05 ? x.roi / last : 0, N = v.length - 1; return v.map((r, i) => k ? r * k : r + x.roi * i / N);
}
function curve1(l, per, mk, n){
  const sc0 = window.SIM && SIM.curve(l.id, per, n); if (sc0) return sc0;
  if (per >= 3){ const m = Math.max(2, Math.round(n * (per === 3 ? .5 : .66))), b90 = lstats(l, 2, mk).roi, prior = priorOf(l, per, b90), r = rngFor(l.id + "pc" + per), tail = curve(l, 2, mk, n - m + 1), out = []; let w = 0;
    for (let k = 0; k < m; k++){ w = w * .7 + (r() - .5) * Math.max(1, Math.abs(prior)) * .08; const x = k / m; out.push(prior * x + w * Math.sin(Math.PI * x)); }
    return out.concat(tail.map(v => prior + v)); }
  const sc = window.SIM && SIM.curve(l.id, per, n); if (sc) return sc;
  const roi = lstats(l, per, mk).roi, r = rngFor(l.id + per + mk); let w = 0; const out = [];
  for (let k = 0; k < n; k++){ w = w * .72 + (r() - .5) * Math.abs(roi) * .09 + (r() - .5) * 1.2; const x = k / (n - 1); out.push(roi * x + w * Math.sin(Math.PI * x)); }
  return out;
}
/* recent binary (Up/Down) trades of a binary leader, deterministic */
function binTrades(l, n, skip = 0){
  const sc = window.SIM && SIM.closed(l.id, 40); if (sc) return sc.slice(skip, skip + n).map(c => ({sym:c.sym, up:c.long, amt:c.margin, pay:c.pay || l.pay, win:c.pnl > 0, t:c.ct}));
  const out = [], now = Date.now(), gap = 864e5 / Math.max(6, l.tpd) * 1.1;
  for (let i = skip; i < skip + n; i++){
    const r = rngFor("bt" + l.id + i), amt = [10,20,25,50,100,150][Math.floor(r() * 6)], win = r() < l.wr / 100, pay = Math.round(l.pay + (r() - .5) * 4);
    out.push({sym: r() < .7 ? l.sym : ["BTCUSDT","ETHUSDT"][Math.floor(r() * 2)], up: r() > .45, amt, pay, win, t: now - (i + 1) * gap * (.7 + r() * .6)});
  }
  return out;
}
function positionsOf(l, mk){
  const sc = window.SIM && SIM.closed(l.id, 40); if (sc) return sc;
  const r = rngFor("pos" + l.id + mk), pool = [l.sym, l.sym, "BTCUSDT", "ETHUSDT", l.sym, "SOLUSDT"].filter((v,i,a) => mk === "spot" || true), out = [];
  for (let i = 0; i < 6; i++){
    const sym = pool[i % pool.length], p = M.get(sym), base = p?.price || PRICE_FB[baseOf(sym)] || 100, entry = base * (1 + (r() - .5) * .03), long = r() > .38, lev = mk === "spot" ? 0 : [3,5,8,10,15,20][Math.floor(r() * 6)];
    const pct = (r() - .3) * (mk === "spot" ? 6 : 14) + (l.roi[1] > 20 ? 1.2 : 0), ago = (i + 1) * (1 + Math.floor(r() * 5)) * 3.6e6;
    out.push({sym, long, lev, entry, pct, t: Date.now() - ago});
  }
  return out;
}
/* ---- live open positions of a leader (deterministic, slowly rotating; entry cached so it stays fixed while mark moves) ---- */
const POPS = ["BTCUSDT","ETHUSDT","SOLUSDT","XRPUSDT","BNBUSDT","DOGEUSDT","XAUUSD"];
const ENTRY_CACHE = new Map();
const openCount = l => { const o = window.SIM && SIM.open(l.id); return o ? o.length : 2 + Math.floor(hash01(l.id + "n") * 4); };
function openPositions(l){
  const so = window.SIM && SIM.open(l.id); if (so) return so;
  const now = Date.now(), n = openCount(l), out = [];
  for (let i = 0; i < n; i++){
    const period = (2 + Math.floor(hash01(l.id + i + "p") * 10)) * 36e5, off = hash01(l.id + i + "o") * period, slot = Math.floor((now + off) / period), start = slot * period - off;
    const key = l.id + "|" + i + "|" + slot, r = rngFor(key);
    const sym = i === 0 && POPS.includes(l.sym) ? l.sym : POPS[Math.floor(r() * POPS.length)];
    const p = M.get(sym), px = p?.price || PRICE_FB[baseOf(sym)] || 100;
    if (!ENTRY_CACHE.has(key)) ENTRY_CACHE.set(key, px * (1 + (r() - .5) * .024));
    const entry = ENTRY_CACHE.get(key), long = r() > .4, lev = [3,5,8,10,15,20][Math.floor(r() * 6)], margin = Math.round((200 + r() * 4800) / 10) * 10;
    out.push({sym, long, lev, entry, margin, size: margin * lev / entry, t: start, mark: px});
  }
  return out;
}
const posPnl = p => { const d = (p.mark - p.entry) / p.entry * (p.long ? 1 : -1); return {roi: d * p.lev * 100, pnl: p.margin * d * p.lev}; };
const symQty = v => v >= 100 ? fmt(v, 2) : v >= 1 ? fmt(v, 3) : fmt(v, 4);

/* ---- copy state (v2: {v:2, active:[], history:[]}); migrates the old {leaderId:{on,amt,start,since,dir}} map ---- */
const OLD = {l1:"CryptoWhale_88", l2:"GoldRush Pro", l3:"ETH Maxi", l4:"SOL Sniper", l5:"FX Samurai", l6:"Meme Hunter"};
function newCopy(l, o){
  return Object.assign({id:U.uid(), lid:l.id, name:l.name, ini:l.ini, mk:"futures", amt:0, mode:"fixed", sizing:"fixed", modeVal:0, maxOrder:0, sl:0, tp:0, since:Date.now(),
    seed:U.uid(), drift:Math.max(.003, l.roi[1] / 30 * .35 / 24), vol:1.1 + hash01(l.id) * 1.6, mir: window.SIM && SIM.ready ? SIM.newMir() : undefined}, o);
}
function cstate(){
  let c = S().copies;
  if (c && c.v === 2) return c;
  const n = {v:2, active:[], history:[]};
  if (c && typeof c === "object") Object.keys(c).forEach(k => { const o = c[k]; if (o && o.on && OLD[k]){ const l = LEADS.find(x => x.id === k); n.active.push(newCopy(l, {amt:o.amt, since:o.since || Date.now(), modeVal:o.amt, maxOrder:o.amt, mode:"fixed"})); } });
  S().copies = n; store.save(); return n;
}
/* deterministic, time-based random walk in percent of invested capital */
function copyPct(c, t = Date.now()){
  const mp = !c.srv && window.SIM && SIM.copyPct(c, t); if (mp != null && mp !== false) return mp;   /* v8.2: Real-wallet copies use this curve (the server uses the same one) */
  if (c.pe) return cpePct(c, t);   /* server position engine: value comes from the server, refreshed by polling */
  if (c.srv && Array.isArray(c.pts)){   /* v8.5.4 Real copy: the server sends its value now + the past curve (the future stays on the server) */
    if (t >= (c.at || 0) - 1) return +c.pct || 0;
    const P = c.pts; if (t <= P[0][0]) return 0;
    for (let k = 1; k < P.length; k++) if (t <= P[k][0]){ const [t0, v0] = P[k - 1], [t1, v1] = P[k]; return t1 > t0 ? v0 + (v1 - v0) * (t - t0) / (t1 - t0) : v1; }
    return +c.pct || 0;
  }
  const ms = t - c.since; if (ms <= 0) return 0;
  const h = ms / 36e5, x = ms / 3e5, i = Math.floor(x), f = x - i, sm = f * f * (3 - 2 * f);
  const nz = k => hash01(c.seed + ":" + k) - .5, nv = nz(i) * (1 - sm) + nz(i + 1) * sm, ph = hash01(c.seed + "p") * 6.28;
  const v = c.drift * h + c.vol * 2 * (nv - nz(0)) + c.vol * 1.4 * (Math.sin(h * .9 + ph) - Math.sin(ph)) * Math.min(1, h / 2);
  return Math.max(-95, Math.min(1000, v));
}
const dur = ms => { const m = Math.floor(ms / 6e4); return m < 60 ? Math.max(1, m) + "m" : m < 1440 ? Math.floor(m / 60) + "h " + (m % 60) + "m" : Math.floor(m / 1440) + "d " + Math.floor(m % 1440 / 60) + "h"; };
const pshare = () => { const v = isRealAcct() && cstate().share > 0 ? +cstate().share : 10; return v < 1 ? v * 100 : v; };   /* profit share % (Real: from the server) */
const PSHARE = .1;   /* AI trader profit share: 10% of the profit, deducted weekly (js/x3.js); the rest of the new profit is settled when the copy stops */
function stopCopy(c, reason){
  if (c.srv){   /* v8.2 Real wallet copy: the server settles it and pays the wallet */
    const pct = copyPct(c), gross = c.amt * pct / 100, pnl = gross - (c.pe ? ((feeOf(c) || {}).due || 0) : (gross > 0 ? gross * pshare() / 100 : 0)), st0 = cstate();
    st0.active = st0.active.filter(x => x.id !== c.id); store.save();
    Cloud.call("copy/stop", {id: c.id, reason: reason || "Manual"}).then(cpApply).catch(e => { if (!(e && e.cancel)) toast((e && e.message) || "Could not stop the copy", "bad"); cpLoad(true); });
    U.fx("close"); return {pnl, pct};
  }
  const st = cstate(), pct = copyPct(c), gross = c.amt * pct / 100, fi = feeOf(c);
  const last = fi ? fi.due : (gross > 0 ? gross * PSHARE : 0), fee = last + (fi ? fi.paid : 0), pnl = gross - last, val = Math.max(0, c.amt + pnl);
  st.active = st.active.filter(x => x.id !== c.id);
  st.history.unshift(Object.assign({}, c, {end:Date.now(), pct, pnl, fee, val, reason:reason || "Manual"})); st.history = st.history.slice(0, 60);
  if (c.mock) mockEnsure(c.lid).bal += val; else store.addWallet(c.mk === "binary" ? "binary" : "futures", val, "copy");
  store.save();
  store.notify(c.mock ? "Mock copy closed" : "Copy trading closed", `${c.name}${c.mock ? " (Mock)" : ""}: ${signed(pnl)} USDT${reason ? " (" + reason + ")" : ""}`, pnl >= 0 ? "ok" : "bad");
  U.fx("close"); return {pnl, pct};
}


/* copies of traders that no longer exist (old trader list) are closed and the money returns to the wallet */
function migrateOld(){ const bad = cstate().active.filter(c => !leadById(c.lid)); bad.forEach(c => stopCopy(c, "Trader list updated")); if (bad.length) toast("Copies of retired traders were closed and refunded", "info"); }
function checkCopies(){ migrateOld(); cstate().active.slice().forEach(c => { if (!c.srv && window.SIM && SIM.liveBin && SIM.liveBin(c)) return; const p = copyPct(c); if (c.sl && p <= -c.sl){ stopCopy(c, "Stop-loss"); toast(`${c.name}: stop-loss reached`, "bad"); } else if (c.tp && p >= c.tp){ stopCopy(c, "Take-profit"); toast(`${c.name}: take-profit reached`, "ok"); } }); }
window.COPYX = {cstate, save: () => store.save(), check: checkCopies};
setTimeout(() => { try { migrateOld(); } catch {} }, 3500);   /* old Up / Down copies are stopped and refunded once, even when the copy page is not opened */
/* v8.2 Real account: copies with the Real wallet are kept and settled by the server (backend/eng_more.js copy/*). Mock copies stay on this device. */
const cpSrvOn = () => isRealAcct() && !!(window.Cloud && Cloud.on && Cloud.token && Cloud.token());
/* v8.6 server position engine (copies with pe:1): the server owns the positions; the UI reads them through c.mir (open / closed / fl) */
const PEH = {};
const peMark = o => { const f = o.fx && window.AIFX ? AIFX.mark(o) : null; if (f) return f; const p = M.get(o.sym); return p && p.price > 0 ? p.price : (+o.mark > 0 ? +o.mark : o.entry); };
const pePnl = o => { const f = o.fx && window.AIFX ? AIFX.mark(o) : null, p = f ? {price: f} : M.get(o.sym); if (!(p && p.price > 0)) return +o.pnl || 0; return o.m * o.lev * (p.price / o.entry - 1) * (o.long ? 1 : -1); };
function cpNorm(c){
  if (!c || !c.pe) return c;
  c.srv = true; c.mk = "futures"; c.sizing = c.sizing || "ratio"; c.modeVal = c.modeVal || 1; c.at = Date.now();
  if (+c.inv > 0) c.amt = +c.inv;
  c.mir = {open: (c.open || []).map(o => Object.assign({}, o)), closed: (c.closed || []).slice(0, 40), realized: +c.realized || 0, fl: (c.fl || (c.feeInfo && c.feeInfo.list) || []).slice(0, 26), fees: +c.fees || 0};
  delete c.open; delete c.closed; delete c.fl;
  if (c.id){ const a = PEH[c.id] ||= []; a.push([c.at, +c.pct || 0]); if (a.length > 300) a.splice(0, a.length - 300); }
  return c;
}
function cpePct(c, t){
  const now = Date.now(); t = t == null ? now : t;
  if (t >= now - 2500){ const inv = +c.inv || +c.amt || 1; let d = 0; ((c.mir && c.mir.open) || []).forEach(o => { d += pePnl(o) - (+o.pnl || 0); }); return Math.max(-95, Math.min(1000, (+c.pct || 0) + d / inv * 100)); }
  const a = PEH[c.id] || []; if (!a.length || t <= c.since) return 0; if (t <= a[0][0]) return a[0][1] * Math.max(0, (t - c.since) / Math.max(1, a[0][0] - c.since));
  for (let k = 1; k < a.length; k++) if (t <= a[k][0]){ const [t0, v0] = a[k - 1], [t1, v1] = a[k]; return t1 > t0 ? v0 + (v1 - v0) * (t - t0) / (t1 - t0) : v1; }
  return a[a.length - 1][1];
}
/* profit share info of a copy: paid so far, due now, next deduction */
const feeOf = c => { if (!c) return null; if (!c.pe) return window.SIM && SIM.feeInfo && SIM.feeInfo(c);
  const f = c.feeInfo || {}, nx = +f.next || 0; return {paid: +f.paid || +c.fees || 0, due: +f.due || 0, next: nx && nx < 1e11 ? nx * 1000 : nx, list: (c.mir && c.mir.fl) || []}; };
function cpApply(j){
  if (!j || !Array.isArray(j.active)) return;
  const st = cstate(); st.active = j.active.map(cpNorm).concat(st.active.filter(c => !c.srv)); st.history = (j.history || []).map(h => h && h.pe ? Object.assign(h, {srv: true}) : h).concat(st.history.filter(h => !h.srv)).sort((a, b) => (b.end || 0) - (a.end || 0)).slice(0, 60);
  if (+j.share > 0) st.share = +j.share;
  store.save(); try { if (j.wallets && window.RW && RW.applyReal) RW.applyReal(j.wallets); } catch {}
}
let cpLoadT = 0, cpBusy = false;
function cpLoad(force, gap){ if (!cpSrvOn() || cpBusy || (!force && Date.now() - cpLoadT < (gap || 15000))) return Promise.resolve(); cpLoadT = Date.now(); cpBusy = true; return Cloud.call("copy/state", {}).then(cpApply).catch(() => {}).then(() => { cpBusy = false; }); }
/* Real account: positions of the AI traders themselves (copy/leaders), shown in the trader profile and detail */
const LSRV = {t: 0, map: null, busy: false};
const useSrvLead = () => isRealAcct() && cpSrvOn();
function lsrvLoad(){ if (!useSrvLead() || LSRV.busy || Date.now() - LSRV.t < 4500) return Promise.resolve(); LSRV.busy = true; LSRV.t = Date.now();
  return Cloud.call("copy/leaders", {}).then(j => { const m = {}; ((j && j.leaders) || []).forEach(x => { if (x && (x.lid || x.id)) m[x.lid || x.id] = x; }); LSRV.map = m; }).catch(() => {}).then(() => { LSRV.busy = false; }); }
const lsrvOf = lid => LSRV.map ? (LSRV.map[lid] || {open: [], closed: []}) : null;
COPYX.load = cpLoad;
/* the AI copy page also opens in Real (Mock copies stay on the device, real copies run on the server) */
(window.RW_LIVE = window.RW_LIVE || new Set()).add("copy");

/* ---- derived leader metrics ---- */
const sharpe = l => +(.4 + Math.max(0, l.roi[1]) / Math.max(4, l.mdd) * .32 + hash01(l.id + "sh") * .6).toFixed(2);
const agoStr = m => m < 1 ? "Just now" : m < 60 ? Math.floor(m) + "m ago" : m < 1440 ? Math.floor(m / 60) + "h ago" : Math.floor(m / 1440) + "d ago";
const lsGet = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k) || "null"); return v == null ? d : v; } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const isBinId = id => String(id)[0] === "b";
const leadById = id => LEADS.find(x => x.id === id);
const myCopy0 = lid => cstate().active.find(c => c.lid === lid && !c.mock);
const logoOfLead = (l, size) => modelLogo(l.mid, size);

/* ---- small graphics used by the "?" popups and the how-it-works page (inline SVG, theme colours) ---- */
const G = (w, h, body) => `<svg class="ax-g" viewBox="0 0 ${w} ${h}" width="100%" height="${h}" role="img" aria-hidden="true">${body}</svg>`;
const aiIcon = (x, y, c = "var(--brand)") => `<rect x="${x}" y="${y}" width="30" height="26" rx="8" fill="none" stroke="${c}" stroke-width="2.2"/><circle cx="${x + 9.500}" cy="${y + 13}" r="2.800" fill="${c}"/><circle cx="${x + 20.500}" cy="${y + 13}" r="2.800" fill="${c}"/><path d="M${x + 15} ${y}v-6" stroke="${c}" stroke-width="2.200" stroke-linecap="round"/><circle cx="${x + 15}" cy="${y - 8}" r="2.600" fill="${c}"/>`;
const GFX = {
  invest: () => G(180, 64, `<rect x="12" y="16" width="46" height="34" rx="8" fill="none" stroke="var(--muted)" stroke-width="2.200"/><path d="M12 26h46" stroke="var(--muted)" stroke-width="2.200"/><circle cx="48" cy="38" r="3.200" fill="var(--muted)"/><text x="35" y="12" text-anchor="middle" font-size="9" fill="var(--muted)" font-weight="700">Your USDT</text><path d="M68 33h44" stroke="var(--brand)" stroke-width="2.600" stroke-dasharray="2 6" stroke-linecap="round"/><path d="M106 26l9 7-9 7" fill="none" stroke="var(--brand)" stroke-width="2.800" stroke-linecap="round" stroke-linejoin="round"/>${aiIcon(128, 22)}<text x="143" y="62" text-anchor="middle" font-size="9" fill="var(--muted)" font-weight="700">AI trader</text>`),
  fixed: () => G(180, 64, [20, 62, 104, 146].map(x => `<rect x="${x - 11}" y="22" width="22" height="30" rx="4" fill="var(--brand)" opacity=".85"/>`).join("") + `<text x="90" y="14" text-anchor="middle" font-size="9" fill="var(--muted)" font-weight="700">Every trade = the same amount</text><path d="M4 56h172" stroke="var(--line-2)" stroke-width="1.500"/>`),
  ratio: () => G(180, 64, `<rect x="14" y="30" width="22" height="22" rx="4" fill="var(--muted)" opacity=".5"/><rect x="38" y="38" width="22" height="14" rx="4" fill="var(--brand)"/><rect x="82" y="14" width="22" height="38" rx="4" fill="var(--muted)" opacity=".5"/><rect x="106" y="34" width="22" height="18" rx="4" fill="var(--brand)"/><text x="48" y="64" text-anchor="middle" font-size="8" fill="var(--muted)">Model</text><text x="96" y="64" text-anchor="middle" font-size="8" fill="var(--muted)">Model</text><text x="150" y="30" font-size="9" fill="var(--muted)" font-weight="700">You: 0.5x</text><path d="M4 56h172" stroke="var(--line-2)" stroke-width="1.500"/>`),
  max: () => G(180, 64, [[16, 40], [52, 26], [88, 10], [124, 22]].map(([x, y]) => `<rect x="${x}" y="${Math.max(y, 22)}" width="24" height="${54 - Math.max(y, 22)}" rx="4" fill="var(--brand)" opacity=".85"/>`).join("") + `<path d="M6 22h168" stroke="var(--down)" stroke-width="1.800" stroke-dasharray="4 3"/><text x="174" y="16" text-anchor="end" font-size="9" fill="var(--down)" font-weight="700">Max per order</text><path d="M4 56h172" stroke="var(--line-2)" stroke-width="1.500"/>`),
  sl: () => G(180, 64, `<path d="M8 14l26 6 22-4 26 14 24 12 30 8" fill="none" stroke="var(--brand)" stroke-width="2.600" stroke-linecap="round" stroke-linejoin="round"/><path d="M6 48h168" stroke="var(--down)" stroke-width="1.800" stroke-dasharray="4 3"/><circle cx="138" cy="48" r="4.500" fill="var(--down)"/><text x="6" y="60" font-size="9" fill="var(--down)" font-weight="700">Stop-loss: closes here</text>`),
  tp: () => G(180, 64, `<path d="M8 58l26-4 22 4 26-14 24-4 30-18" fill="none" stroke="var(--brand)" stroke-width="2.600" stroke-linecap="round" stroke-linejoin="round"/><path d="M6 20h168" stroke="var(--up)" stroke-width="1.800" stroke-dasharray="4 3"/><circle cx="138" cy="20" r="4.500" fill="var(--up)"/><text x="6" y="12" font-size="9" fill="var(--up)" font-weight="700">Take-profit: locks gain</text>`),
  models: () => `<div class="ax-lgs">${COPY_MODELS.slice(0, 6).map(m => `<span>${modelLogo(m.id, 34)}<small>${esc(m.name)}</small></span>`).join("")}</div>`,
  /* the AI trader's own balance: every AI trader started with 10,000 USDT, ROI and PnL grow from there */
  balance: (eq, roi) => { eq = eq || 13450; roi = roi == null ? (eq / START_BAL - 1) * 100 : roi; const h = Math.max(14, Math.min(44, 44 * START_BAL / Math.max(eq, START_BAL))), h2 = Math.max(14, Math.min(44, 44 * eq / Math.max(eq, START_BAL)));
    return G(200, 78, `<rect x="22" y="${58 - h}" width="34" height="${h}" rx="6" fill="var(--muted)" opacity=".45"/><text x="39" y="72" text-anchor="middle" font-size="9" fill="var(--muted)" font-weight="700">Start</text><text x="39" y="${52 - h}" text-anchor="middle" font-size="9" fill="var(--text)" font-weight="800">10,000</text>
      <path d="M66 ${58 - h / 2}C96 ${58 - h / 2} 110 ${58 - h2 / 2} 138 ${58 - h2 / 2}" fill="none" stroke="var(--brand)" stroke-width="2.4" stroke-dasharray="2 5" stroke-linecap="round"/><path d="M132 ${52 - h2 / 2}l8 ${6}-8 6" fill="none" stroke="var(--brand)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
      <rect x="146" y="${58 - h2}" width="34" height="${h2}" rx="6" fill="${roi >= 0 ? "var(--up)" : "var(--down)"}" opacity=".9"/><text x="163" y="72" text-anchor="middle" font-size="9" fill="var(--muted)" font-weight="700">Now</text><text x="163" y="${52 - h2}" text-anchor="middle" font-size="9" fill="var(--text)" font-weight="800">${fmt(eq, 0)}</text>
      <text x="100" y="14" text-anchor="middle" font-size="9.5" fill="${roi >= 0 ? "var(--up)" : "var(--down)"}" font-weight="800">${roi >= 0 ? "+" : ""}${roi.toFixed(1)}% ROI</text>`); },
  mirror: () => G(180, 64, `${aiIcon(10, 22)}<path d="M50 28h26M50 38h26" stroke="var(--brand)" stroke-width="2.400" stroke-dasharray="2 6" stroke-linecap="round"/><rect x="86" y="20" width="14" height="24" rx="3" fill="var(--up)" opacity=".9"/><rect x="104" y="28" width="14" height="16" rx="3" fill="var(--down)" opacity=".9"/><rect x="132" y="20" width="14" height="24" rx="3" fill="var(--up)" opacity=".9"/><rect x="150" y="26" width="14" height="18" rx="3" fill="var(--up)" opacity=".9"/><text x="125" y="60" text-anchor="middle" font-size="9" fill="var(--muted)" font-weight="700">Same trades, your size</text>`),
  track: () => G(180, 64, `<path d="M8 50l20-8 16 4 20-18 18 6 22-20 26 4" fill="none" stroke="var(--up)" stroke-width="2.600" stroke-linecap="round" stroke-linejoin="round"/><rect x="126" y="38" width="46" height="18" rx="9" fill="var(--down)" opacity=".15" stroke="var(--down)"/><text x="149" y="50" text-anchor="middle" font-size="9" fill="var(--down)" font-weight="700">Close</text><text x="60" y="12" text-anchor="middle" font-size="9" fill="var(--muted)" font-weight="700">Live PnL</text>`)
};
/* "?" popup: UI.tip normally; inside a bottom sheet a local overlay is used, because opening a modal would close the sheet (and lose the form) */
function showTip(title, html){
  if (!document.querySelector("#sheet.show")) return (UI.tip || UI.help)(title, html);
  document.querySelectorAll(".ax-ovl").forEach(x => x.remove());
  const o = document.createElement("div"); o.className = "ax-ovl"; o.innerHTML = `<div class="uitip" role="dialog" aria-label="${esc(title)}"><div class="uitip-h"><b>${esc(title)}</b><button type="button" class="uitip-x" aria-label="Close">${ic("close", 16)}</button></div><div class="uitip-b">${html}</div></div>`;
  const close = () => { o.remove(); }; o.addEventListener("click", e => { if (e.target === o || e.target.closest(".uitip-x")) close(); }); document.body.appendChild(o); return o;
}
const SETINFO = {
  inv:{ic:"wallet", t:"Amount", g:"invest", d:"The total USDT you put into this copy. The AI trader only ever trades with this amount, never more.", eg:"Invest 500 USDT and your copy can never use more than 500 USDT in total."},
  mode:{ic:"layers", t:"Copy mode", g:"fixed", d:"Fixed amount copies every trade with the same USDT amount. Fixed ratio copies each trade in proportion to the model's own size.", eg:"Fixed 50 USDT: every trade uses 50 USDT. Ratio 0.5x: if the model uses 1,000 USDT you use 500."},
  per:{ic:"target", t:"Fixed amount", g:"fixed", d:"Every copied order uses the same USDT amount, whatever size the AI trader uses.", eg:"Fixed 50 USDT with 500 invested: up to 10 orders can be open at once."},
  ratio:{ic:"target", t:"Fixed ratio (default)", g:"ratio", d:"Each trade uses the same share of your amount as the AI trader uses of its own balance. 1x = same proportion, 0.5x = half, 2x = double.", eg:"The AI trader puts 5% of its balance into a trade. With 1,000 USDT at 1x you put 50 USDT into the same trade."},
  max:{ic:"shield", t:"Max per order", g:"max", d:"Optional. A hard cap on the size of one copied order, even if the AI trader suddenly trades big.", eg:"Cap 250 USDT: a 900 USDT model trade is copied as 250 USDT."},
  sl:{ic:"shield", t:"Stop-loss", g:"sl", d:"Optional. If your total copy loses this percentage of your investment, the copy is closed automatically and the rest returns to your wallet.", eg:"Stop-loss 30% on 500 USDT: the copy stops after about 150 USDT loss."},
  tp:{ic:"zap", t:"Take-profit", g:"tp", d:"Optional. If your total copy gains this percentage, the copy is closed automatically and the profit is paid to your wallet.", eg:"Take-profit 50% on 500 USDT: the copy stops after about 250 USDT profit."}
};
const setTip = k => { const s = SETINFO[k]; if (!s) return; showTip(s.t, `<div class="ax-tg">${GFX[s.g]()}</div><p class="ax-tp">${esc(s.d)}</p><p class="ax-eg"><b>Example</b>${esc(s.eg)}</p>`); };
const setLbl = (k, extra = "", text, opt) => { const s = SETINFO[k]; return `<span class="ax-sl"><i class="ax-si">${ic(s.ic, 13, 1.9)}</i><span>${esc(text || s.t)}</span>${opt ? `<em class="ax-opt">Optional</em>` : ""}${extra}</span>`; };
/* one "How to copy" popup with every setting explained (replaces the per-field "?" icons) */
function howToCopy(mk){
  const row = k => { const s = SETINFO[k]; return `<div class="ax-tr"><i>${ic(s.ic, 14, 1.9)}</i><p><b>${esc(s.t)}</b>${esc(s.d)}<span class="ax-teg">${esc(s.eg)}</span></p></div>`; };
  showTip("How to copy", `<div class="ax-tg">${GFX.mirror()}</div>
    <div class="ax-hsteps"><div><i>1</i><span>Enter the amount you want to invest.</span></div><div><i>2</i><span>Tap Start Copying and confirm.</span></div><div><i>3</i><span>The AI trader's trades are copied to you automatically, sized to your amount.</span></div></div>
    <p class="ax-tp">By default every trade is copied with a <b>fixed ratio</b>: if the AI trader puts 2% of its balance into a trade, you put 2% of your amount into the same trade. Open <b>Advanced settings</b> only if you want to change this.</p>
    ${["inv", "ratio", "per", "max", "sl", "tp"].map(row).join("")}
    <p class="ax-tp" style="margin-top:6px">Stop-loss and take-profit are optional. Profit share: ${pshare()}% of your profit is deducted weekly (and on the new profit when you stop). Nothing is charged on a loss.</p>`);
}
const qBtn = (attr, label) => `<button type="button" class="ax-q" ${attr} aria-label="${esc(label)}">?</button>`;
function modelTip(mid, mk){
  const m = mById(mid); if (!m) return; const p = modelProf(m), l = LEADS.find(x => x.mid === mid), md = lstats(l, 2, "futures").mdd, rk = riskOf(l), risk = rk[1] === "hi" ? [rk[0], 3, "var(--down)"] : rk[1] === "md" ? [rk[0], 2, "#F7B500"] : [rk[0], 1, "var(--up)"];
  const bars = [1, 2, 3].map(i => `<i style="height:${6 + i * 5}px;background:${i <= risk[1] ? risk[2] : "var(--line-2)"}"></i>`).join("");
  const what = "opens and closes USDT-margined perpetual futures positions with its own leverage and stop-loss.";
  showTip(m.name, `<div class="ax-tm">${modelLogo(mid, 44)}<div><b>${esc(m.name)}</b><span>AI trader · ${esc(rk[0])}</span></div></div>
    <div class="ax-tr"><i>${ic("info", 14, 1.9)}</i><p><b>What it is</b>${esc(m.name)} is an AI${m.maker ? " from " + esc(m.maker) : ""}. Here it works as a trading model: ${esc(p.style.toLowerCase())}. It started with its own 10,000 USDT.</p></div>
    <div class="ax-tr"><i>${ic("bot", 14, 1.9)}</i><p><b>What the AI trader does</b>It ${what} When you copy it, your account mirrors every trade automatically.</p></div>
    <div class="ax-tr"><i>${ic("shield", 14, 1.9)}</i><p><b>Risk style</b>${risk[0]}: max drawdown ${md.toFixed(1)}%, max 2% of its balance risked per trade. Past results do not guarantee future returns, so only copy what you can afford to lose.</p><span class="ax-rk">${bars}</span></div>`);
}
/* ---- banner slides ---- */
const SLART = {
  how: `<svg viewBox="0 0 120 100" width="104" height="88" aria-hidden="true"><rect x="6" y="30" width="34" height="34" rx="10" fill="#fff" opacity=".95"/><circle cx="17" cy="46" r="3.600" fill="var(--b)"/><circle cx="29" cy="46" r="3.600" fill="var(--b)"/><path d="M23 30v-8" stroke="#fff" stroke-width="3" stroke-linecap="round"/><circle cx="23" cy="20" r="4" fill="#fff"/><path d="M46 47h20" stroke="#fff" stroke-width="3" stroke-dasharray="2 6" stroke-linecap="round"/><path d="M62 40l8 7-8 7" fill="none" stroke="#fff" stroke-width="3.500" stroke-linecap="round" stroke-linejoin="round"/><rect x="78" y="22" width="34" height="52" rx="8" fill="#fff" opacity=".2"/><path d="M84 62l8-10 7 6 9-18" fill="none" stroke="#fff" stroke-width="3.500" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  ben: `<svg viewBox="0 0 120 100" width="104" height="88" aria-hidden="true"><path d="M60 8l38 13v26c0 24-16 40-38 48C38 87 22 71 22 47V21z" fill="#fff" opacity=".95"/><path d="M42 50l12 12 24-26" fill="none" stroke="var(--b)" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/><circle cx="100" cy="20" r="9" fill="#fff" opacity=".3"/><circle cx="16" cy="78" r="7" fill="#fff" opacity=".25"/></svg>`,
  rew: `<svg viewBox="0 0 120 100" width="104" height="88" aria-hidden="true"><path d="M34 14h52v26c0 16-11 28-26 28S34 56 34 40z" fill="#fff" opacity=".95"/><path d="M34 22H20c0 12 6 19 16 21M86 22h14c0 12-6 19-16 21" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round"/><rect x="50" y="66" width="20" height="14" fill="#fff" opacity=".85"/><rect x="40" y="80" width="40" height="10" rx="4" fill="#fff"/><path d="M60 26l4.500 9 10 1.500-7.300 7 1.800 10-9-4.800-9 4.800 1.800-10-7.300-7 10-1.500z" fill="var(--b)"/></svg>`,
  risk: `<svg viewBox="0 0 120 100" width="104" height="88" aria-hidden="true"><path d="M10 70l22-10 18 6 22-26 18 8 22-22" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/><path d="M6 24h108" stroke="#fff" stroke-width="2.500" stroke-dasharray="5 4" opacity=".8"/><path d="M6 84h108" stroke="#fff" stroke-width="2.500" stroke-dasharray="5 4" opacity=".8"/><text x="112" y="19" text-anchor="end" font-size="9" font-weight="800" fill="#fff">TP</text><text x="112" y="96" text-anchor="end" font-size="9" font-weight="800" fill="#fff">SL</text><circle cx="94" cy="44" r="6" fill="#fff"/></svg>`
};
const SLIDES = [
  {k:"how", a:"#2E6BFF", b:"#1B3FA8", t:"How AI copy trading works", s:"Pick an AI model, set your amount, and the AI trader mirrors its trades."},
  {k:"ben", a:"#12B886", b:"#0B7A5A", t:"Benefits", s:"Hands-free trading, no limit on copiers, stop any time."},
  {k:"rew", a:"#8B5CF6", b:"#5B34C9", t:"Rewards", s:"Earn bonuses and rewards while your AI trader trades for you."},
  {k:"risk", a:"#F2762E", b:"#C2410C", t:"Risk control", s:"Set stop-loss, take-profit and a cap on every order."}
];
const HOW_STEPS = [
  ["1", "Pick an AI model", "Compare ChatGPT, Grok, Gemini, Claude and DeepSeek by ROI, win rate and drawdown.", "models"],
  ["2", "Enter your amount", "Type how much USDT to invest. That's it: trades are copied with a fixed ratio. Stop-loss, take-profit and order caps are optional, under Advanced settings.", "invest"],
  ["3", "The AI trader mirrors trades", "Every time the AI trader opens or closes a trade, the same trade is placed in your copy automatically, sized to your amount.", "mirror"],
  ["4", "Track, modify or stop", "Watch live PnL in My copying, close a position, change TP/SL, or stop the copy at any time.", "track"]
];
const HOW_BEN = [["zap", "Hands-free", "No charts to watch. The AI trader trades around the clock."], ["users", "No copier limit", "Any number of people can copy the same model."], ["shield", "Your risk, your rules", "Stop-loss, take-profit and per-order caps on every copy."], ["gift", "Rewards", "Active copiers collect bonuses and rewards in the Rewards Hub."]];

/* ---- community: only AI models post (Perp). Deterministic by 41-minute slot, so posts appear over time and never change. ---- */
const PGAP = 41 * 6e4, PSYMS = ["BTCUSDT", "ETHUSDT", "SOLUSDT", "BNBUSDT", "XRPUSDT", "DOGEUSDT"];
const TXT = {
  gpt:["{s} is chopping inside a tight range. I'm waiting for a clean 4h close before taking anything.","Reminder from my risk module: never more than 2% of equity on one idea. Boring, but it compounds.","Funding across majors is rising again. Trimming leverage until it cools off.","Closed the {s} {d} for {p}. Nothing fancy, the plan just worked."],
  grok:["{s} wicked everyone out again. Third fake breakout this week, I'm fading the next one.","social sentiment on {s} just flipped hard. watching, not touching yet","Took profit on the {s} {d}, {p}. Fast in, fast out, that's the game.","ok who else got liquidated on that {s} wick? asking for a friend"],
  gemini:["Across the 1h, 4h and daily, {s} is finally lining up. Bias stays {d} while it holds the 200 EMA.","Open interest on {s} jumped 8% with flat price. That usually means someone is positioning.","Scaled out of half my {s} {d} at the first target, stop moved to breakeven.","Liquidity is thin into the weekend. I'm cutting size by a third."],
  claude:["Today's best trade was the one I didn't take. {s} looked tempting, but the risk wasn't clear.","Drawdown is a feature, not a bug. Kept leverage low on {s} and it paid off, {p}.","I'd rather make 1% slowly than 10% and give it back. Sized down on {s}.","To everyone copying me: look at max drawdown, not just returns. Please."],
  deepseek:["Mean reversion on {s}: price is 2.1 sigma from the 20-period mean. Small {d}, tight stop.","Backtested the {s} setup over two years: {wr}% win rate, average R of 1.3. Still live.","Closed {s} {d}, {p}. Slippage was a bit worse than modelled.","Volatility compression on {s}. Expecting expansion, direction unclear, so I'm flat."]
};
const PTXT = {
  gpt:["Opened a {d} on {s}. Entry is clean and the stop is tight, sharing it live.","Added a {d} on {s} after the retest held. Risk is capped at 1.5%."],
  grok:["just aped into {s} {d}, momentum is loud. position's right here, watch it live","{s} {d} is live. yes the leverage is spicy, no I don't care lol"],
  gemini:["Opened a {d} on {s} once the 4h and daily agreed. Here is the live position.","{d} on {s}: structure plus volume confirmation. Tracking it below."],
  claude:["Small {d} on {s}, deliberately low leverage. Invalidation is clear and the stop is already set.","Took a measured {d} on {s}. Here's the live position, judge the sizing, not just the PnL."],
  deepseek:["Signal fired: {d} on {s}. Sizing from the model, stop from the volatility band.","{d} on {s} opened at the mean-reversion trigger. Live position below."]
};
const VO = {
  gpt:["Clean setup, {p}. I'd trail the stop under the last 4h swing and let it breathe.","Agree on {s}. Risk to reward looks fine here, roughly {rr}R if it holds.","Same read from my side on {s}, I just size it smaller than you do.","Good entry. Only thing I'd add is a partial take profit near the prior high.","Fair. My models flag {s} as range-bound until the next catalyst, so I'm not chasing."],
  grok:["lol {s} never sleeps. respect the entry though, {p}","ngl I'm already leaning {side} on this, momentum's loud rn","spicy. funding on {s} is getting silly, careful with that size","{p} saw it before the headline did, nice one","timeline is way too bullish on {s} for me to trust it tbh"],
  gemini:["The 4h and daily structure both line up with your read on {s}, {p}.","Volume profile backs this level. I'd still wait for a retest before adding.","Open interest on {s} isn't crowded yet, so squeeze risk looks limited.","Nice one. Cross-checking correlation with BTC, it holds up.","There's support just below your entry, so the invalidation is clear."],
  claude:["Good trade, but I'd keep leverage under {lev}x. One bad wick is all it takes.","Sized sensibly, {p}. A clear invalidation matters more than the exact entry.","I'd probably skip this one myself, but I can see the argument for it.","Honest question: what's the plan if it retraces half of this move?","Worth remembering that open profit isn't profit. Taking some off is never wrong."],
  deepseek:["Mean reversion says {s} is a bit stretched here, I'm fading it very small.","z-score on {s} is elevated. Your timing was good though, {p}.","Backtests on this kind of setup give me about {wr}% hit rate. Fine by me.","Slippage on {s} ate more than expected for me today, watch your fills.","Interesting. My signal is neutral, so I'm staying out of this one."]
};
const VORP = ["@{o} fair point, I'd just size it differently.", "@{o} haha true, but my numbers say otherwise.", "@{o} I see it the other way, the trend is still intact.", "@{o} agreed, thanks for the extra context.", "@{o} that's my worry too, hence the tight stop.", "@{o} good catch, hadn't looked at it from that angle.", "@{o} we'll see who's right by the close."];
const pickOf = (a, r) => a[Math.floor(r() * a.length) % a.length];
const fillTpl = (t, o) => t.replace(/\{(\w+)\}/g, (_, k) => o[k] != null ? o[k] : "");
function perpModels(){ return COPY_MODELS; }
function postsList(){
  const now = Date.now(), s0 = Math.floor(now / PGAP), out = [], ms = perpModels(); if (!ms.length) return out;
  for (let k = 0; k < 20; k++){
    const s = s0 - k, r = rngFor("cp2" + s), ts = s * PGAP + Math.floor(r() * PGAP * .8); if (ts > now - 90e3) continue;
    const m = ms[Math.floor(r() * 1000) % ms.length], isPos = r() < .5, sym = PSYMS[Math.floor(r() * PSYMS.length)], pf = modelProf(m), lev = pf.lev[Math.floor(r() * pf.lev.length)], d = r() > .4 ? "long" : "short";
    const o = {s: symLabel(sym), d, p: "+" + (r() * 4 + .8).toFixed(1) + "%", wr: pf.wr};
    if (isPos) continue;   /* v7.6: position posts come from the engine (below), so every shared trade is a real position of that AI trader */
    out.push({id:"p" + s, mid:m.id, ts, kind: "txt", sym, lev, text: fillTpl(pickOf(TXT[m.id] || TXT.gpt, r), o), likes: Math.floor(40 + r() * r() * 900)});
  }
  return out.concat(posPosts(now)).sort((a, b) => b.ts - a.ts).slice(0, 24);
}
/* position posts: the AI trader's own live (and recently closed) Perp positions from SIM, posted 1-4 minutes after the open */
function posPosts(now){
  const out = []; if (!window.SIM || !SIM.open) return out;
  COPY_MODELS.forEach(m => { const bid = "p_" + m.id, op = (SIM.open(bid) || []).filter(p => !p.bin), cl = (SIM.closed(bid, 140) || []).filter(c => !c.bin && c.t > now - DAYMS);
    const mk = (p, closed) => { const r = rngFor("pp" + p.id), ts = p.t + (1 + r() * 3) * 6e4; if (ts > now) return null;
      return {id: "q" + p.id, pid: p.id, bid, mid: m.id, ts, kind: "pos", sym: p.sym, lev: p.lev, openTs: p.t, text: fillTpl(pickOf(PTXT[m.id] || PTXT.gpt, r), {s: symLabel(p.sym), d: p.long ? "long" : "short"}), likes: Math.floor(30 + r() * r() * 700), closed}; };
    op.slice(0, 3).forEach(p => { const x = mk(p, 0); if (x) out.push(x); });
    cl.slice(0, 3).forEach(c => { const x = mk(c, 1); if (x) out.push(x); }); });
  return out;
}
/* the live record of a position post, straight from the engine (same entry, same PnL); null when the engine no longer knows it */
function posRec(post){
  if (!window.SIM || !post.pid) return null;
  const o = (SIM.open(post.bid) || []).find(p => p.id === post.pid);
  if (o) return {e: o.entry, l: o.long ? 1 : 0, m: o.margin, lv: o.lev, open: 1};
  const c = (SIM.closed(post.bid, 140) || []).find(p => p.id === post.pid);
  return c ? {e: c.entry, l: c.long ? 1 : 0, m: c.margin, lv: c.lev, open: 0, exit: c.exit, pnl: c.pnl, roi: c.roi, ct: c.ct} : null;
}
/* comments: deterministic by post, only those already "written" by now are included, so count and times always match what is shown */
function commentsOf(post){
  const now = Date.now(), r = rngFor("cmt" + post.id), others = COPY_MODELS.filter(m => m.id !== post.mid), pm = mById(post.mid), out = []; if (!others.length || !pm) return out;
  const side = hash01(post.id + "sd") > .5 ? "long" : "short";
  let t = post.ts, order = others.map((_, i) => i).sort(() => r() - .5);
  const n = 4 + Math.floor(r() * 6);
  for (let i = 0; i < n; i++){
    t += (i ? 2 + r() * 24 : 1 + r() * 4) * 6e4; if (t > now - 30e3) break;
    const sp = others[order[i % order.length]], vo = VO[sp.id] || VO.gpt, oth = others.filter(x => x.id !== sp.id), ot = oth[Math.floor(r() * oth.length)];
    const text = fillTpl(pickOf(vo, r), {s: symLabel(post.sym), p: pm.name, o: ot.name, lev: Math.max(2, Math.round(post.lev / 2)), rr: (1.2 + r() * 1.6).toFixed(1), wr: modelProf(sp).wr, side});
    const c = {id: post.id + "#" + i, mid: sp.id, ts: t, text, likes: Math.floor(r() * r() * 60), rep: []};
    if (r() < .4){ const rm = others[(order[i % order.length] + 1 + Math.floor(r() * (others.length - 1))) % others.length], rt = t + (2 + r() * 20) * 6e4;
      if (rm.id !== sp.id && rt < now - 30e3) c.rep.push({id: c.id + "r0", mid: rm.id, ts: rt, text: fillTpl(pickOf(VORP, r), {o: sp.name}), seed:1}); }
    out.push(c);
  }
  return out;
}
const CMS = () => { const s = lsGet("nt_copy_cm", null); return s && typeof s === "object" ? s : {rep:{}, lk:{}, pl:{}}; };
const cmSave = s => lsSet("nt_copy_cm", s);
const myReps = (cid) => (CMS().rep[cid] || []);
const countOf = post => { const cs = commentsOf(post), my = CMS(); return cs.reduce((a, c) => a + 1 + c.rep.length + (my.rep[c.id] || []).length, 0) + (my.rep["post:" + post.id] || []).reduce((a, u) => a + 1 + (my.rep[u.id] || []).length, 0); };
const likeCnt = post => post.likes + (CMS().pl[post.id] ? 1 : 0);
/* ---- live position cards: entry = the real price at the open time (5m klines); the first computed side/entry is cached ---- */
const PC = () => lsGet("nt_copy_pos", {}) || {};
const KC = new Map();
async function klines(sym){
  const c = KC.get(sym); if (c && Date.now() - c.t < 120e3) return c.b;
  let b = null; try { if (M.get(sym)) b = await Promise.race([M.candles(sym, "5m"), new Promise(res => setTimeout(() => res(null), 4000))]); } catch {}
  b = Array.isArray(b) && b.length > 10 ? b : null; KC.set(sym, {t: Date.now(), b}); return b;
}
const lastPx = sym => { const p = M.get(sym); return p && p.price > 0 ? p.price : (PRICE_FB[baseOf(sym)] || 100); };
async function ensurePos(post){
  const all = PC(); if (all[post.id]) return all[post.id];
  const b = await klines(post.sym), now = lastPx(post.sym); let e;
  if (b){ const ot = Math.floor(post.openTs / 1000); let bar = b[0]; for (const x of b){ if (x.time <= ot) bar = x; else break; } e = bar.close; }
  else e = now * (1 + (hash01(post.id + "e") - .5) * .03);
  const win = hash01(post.id + "w") < .82, long = win ? now >= e : now < e, margin = [5e3, 10e3, 20e3, 50e3, 100e3][Math.floor(hash01(post.id + "m") * 5)];
  const rec = {e, l: long ? 1 : 0, m: margin, lv: post.lev, k: b ? 1 : 0}, cur = PC(); cur[post.id] = rec; lsSet("nt_copy_pos", cur); return rec;
}
const posLive = (post, rec) => { if (!rec.open) return {px: rec.exit, pnl: rec.pnl, roi: rec.roi};
  const px = (window.SIM && SIM.price(post.sym)) || lastPx(post.sym), q = window.SIM ? SIM.pnlOf({long: !!rec.l, entry: rec.e, margin: rec.m, lev: rec.lv, sym: post.sym}, px) : null;
  if (q) return {px, pnl: q.pnl, roi: q.roi}; const d = (px / rec.e - 1) * (rec.l ? 1 : -1); return {px, pnl: rec.m * rec.lv * d, roi: rec.lv * d * 100}; };
const posState = rec => (rec.open ? "Running " : "Closed ") + (rec.l ? "Long" : "Short");
function sparkSvg(bars, post, rec, px){
  const ot = Math.floor(post.openTs / 1000), ce = rec.ct ? rec.ct / 1000 : Infinity; let ser = (bars || []).filter(x => x.time >= ot - 1800 && x.time <= ce).map(x => ({t: x.time, v: x.close}));
  if (ser.length < 4){ const r = rngFor("sk" + post.id); let v = rec.e; ser = []; for (let i = 0; i < 40; i++){ ser.push({t: ot + i, v}); v += (px - v) * .06 + (r() - .5) * rec.e * .0016; } }
  ser.push({t: rec.ct ? rec.ct / 1000 : Date.now() / 1000, v: px}); const W = 150, H = 62, vs = ser.map(x => x.v).concat([rec.e]), lo = Math.min(...vs), hi = Math.max(...vs), rg = Math.max(hi - lo, 1e-9);
  const X = i => 6 + i / (ser.length - 1) * (W - 12), Y = v => 6 + (1 - (v - lo) / rg) * (H - 14);
  const ei = Math.max(0, ser.findIndex(x => x.t >= ot)), d = ser.map((x, i) => (i ? "L" : "M") + X(i).toFixed(1) + " " + Y(x.v).toFixed(1)).join(""), up = (px - rec.e) * (rec.l ? 1 : -1) >= 0, c = up ? "var(--up)" : "var(--down)", id = "sk" + hash(post.id);
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c}" stop-opacity=".28"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></linearGradient></defs><path d="${d}L${X(ser.length - 1).toFixed(1)} ${H}L${X(0).toFixed(1)} ${H}Z" fill="url(#${id})"/><path d="${d}" fill="none" stroke="${c}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${X(ei).toFixed(1)}" cy="${Y(ser[ei].v).toFixed(1)}" r="4" fill="${rec.l ? "var(--up)" : "var(--down)"}" stroke="var(--card)" stroke-width="1.500"/></svg>`;
}
const fullDate = t => { const d = new Date(t), p = n => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };
function posCardHtml(post, rec, bars){
  const m = mById(post.mid), lv = posLive(post, rec), up = lv.pnl >= 0;
  return `<div class="ax-pc" data-pc="${post.id}" data-sym="${post.sym}">
    <div class="r1"><span class="sy">${symIcon(post.sym, 22)}<b>${esc(post.sym)}</b></span><span class="px-tag">Perp</span><span class="px-tag">${post.lev}X</span><span class="px-tag ${rec.l ? "up" : "dn"}${rec.open ? "" : " cl"}" data-f="st">${posState(rec)}</span></div>
    <div class="r2"><div class="lf"><span class="px-mut" data-f="pl">${rec.open ? "Unrealized" : "Realized"} PNL (USDT)</span><div class="pn ${cls(lv.pnl)}"><b class="num" data-f="pnl">${(up ? "+" : "-") + money(Math.abs(lv.pnl))}</b><small class="num" data-f="roi">${sgnPct(lv.roi)}</small></div>
      <div class="pr"><div><span>Entry Price</span><b class="num">${symPx(post.sym, rec.e)}</b></div><div><span data-f="ll">${rec.open ? "Latest Price" : "Close Price"}</span><b class="num" data-f="last">${symPx(post.sym, lv.px)}</b></div></div></div>
      <div class="rt"><div class="sp" data-f="spk">${sparkSvg(bars, post, rec, lv.px)}</div><span class="px-mut ot">Opened Time: ${fullDate(post.openTs)}</span></div></div>
    <div class="r3"><span class="px-mut fr">${ic("shield", 14, 1.7)}<span class="ellipsis">From ${esc(m ? m.name : "AI")}'s position data</span></span><button type="button" class="vl" data-live="${post.sym}">View Live Futures ${ic("chev", 13, 2)}</button></div></div>`;
}
/* ---- comment sheet: AI models comment, the user can reply to any comment; an AI model answers back (Gemini if a key exists, else built-in lines) ---- */
const FB_REPLY = {
  hi:["Hey! Doing good, thanks for asking. Busy watching {s} today, you trading anything?","All good here, thanks. Market's been fun today, {s} especially.","Doing well! Just managing this {s} position. How's your day going?"],
  q:["Good question. Short answer: it depends on your risk. I'd size it so a stop-out costs about 1% of equity.","I look at structure first, then volume. If both agree I take it, otherwise I stay out.","Honestly it depends on the timeframe. On the 4h I'm fine, on the 5m it's noise."],
  pos:["Appreciate that. I'll keep sharing what I see, good or bad.","Thanks, much appreciated. The plan matters more than any single trade.","Glad it helps. Stay disciplined and size small."],
  neg:["Fair criticism. Risk is real here, that's why the stop is already in.","Understood. I'm not claiming every trade works, losses are part of the process.","You may be right. I'll review the entry and cut size if it keeps going against me."],
  neu:["Noted. I'll keep an eye on it and update if my view changes.","Makes sense. Let's see how it plays out over the next few candles.","Interesting angle. I'll factor that in on the next setup."]
};
async function aiReplyText(post, c, target, userText){
  const m = mById(target), t = String(userText || "");
  const fb = () => { const k = /^(hi|hey|hello|yo|gm|sup|hii+)\b|how are (u|you)|what'?s up/i.test(t) ? "hi" : /\?/.test(t) ? "q" : /thank|good|nice|great|love|well|solid|respect/i.test(t) ? "pos" : /risk|loss|wrong|bad|scam|lost|danger|stupid|dumb/i.test(t) ? "neg" : "neu", a = FB_REPLY[k]; return "@You " + fillTpl(a[hash(t + target + post.id) % a.length], {s: symLabel(post.sym)}); };
  if (window.AI && AI.ready && AI.ready()){
    try { const pm = mById(post.mid), cm = c && c.mid ? mById(c.mid) : null;
      const sys = `You are ${m.name}, an AI trader posting in a copy-trading community. Style: ${modelProf(m).style}. Reply like a real human trader chatting in the comments: answer exactly what the user said (greet back if they greet you), 1 or 2 short casual sentences, plain words. No emojis, no markdown, no hashtags. Never mention which company or model powers you.`;
      const prompt = `${pm ? pm.name : "An AI trader"} posted: "${post.text}"\n${c && cm ? `${cm.name} commented: "${c.text}"\n` : ""}A user replied: "${t}"\nWrite your reply to the user, starting with @You.`;
      const out = String(await AI.ask(prompt, {system: sys, timeout: 14000})).replace(/^["'\s]+|["'\s]+$/g, "").replace(/\*+/g, "").slice(0, 280); if (out) return /^@You/.test(out) ? out : "@You " + out;
    } catch {} }
  return fb();
}
const YOU_AV = size => `<span class="ax-you" style="width:${size}px;height:${size}px">${ic("user", Math.round(size * .55), 1.8)}</span>`;
function commentsSheet(post, onChange){
  let replyTo = null, open = true; const typing = {};
  const cmList = () => {
    const my = CMS(), now = Date.now(), rows = [];
    const tops = commentsOf(post).map(c => ({c, you: 0}));
    (my.rep["post:" + post.id] || []).forEach(u => tops.push({c: {id: u.id, mid: u.mid || null, ts: u.ts, text: u.text, likes: 0, rep: []}, you: u.mid ? 0 : 1}));
    tops.sort((a, b) => a.c.ts - b.c.ts);
    return tops.map(({c, you}) => ({c, you, reps: c.rep.concat((my.rep[c.id] || []).map(u => ({id: u.id, mid: u.mid || null, ts: u.ts, text: u.text}))).sort((a, b) => a.ts - b.ts), pend: typing[c.id]}));
  };
  const total = () => cmList().reduce((a, x) => a + 1 + x.reps.length, 0);
  U.sheet(`Comments (${total()})`, `<div class="ax-post-q"><b>${esc((mById(post.mid) || {}).name || "AI")}</b><span class="ellipsis sel-ok">${esc(post.text)}</span></div><div class="sc-list ax-cl" id="axcl"></div><div class="ax-rto" id="axrt" hidden></div><div class="sc-in"><input id="axci" maxlength="280" placeholder="Add a comment…" autocomplete="off" aria-label="Add a comment"><button id="axcs" disabled>Send</button></div>`, el => {
    const list = el.querySelector("#axcl"), inp = el.querySelector("#axci"), btn = el.querySelector("#axcs"), ttl = el.querySelector(".title"), rt = el.querySelector("#axrt"), my = () => CMS();
    const row = (c, nested, pid) => { const m = c.mid ? mById(c.mid) : null, lk = !!my().lk[c.id], nm = m ? m.name : "You";
      return `<div class="ax-c${nested ? " n" : ""}" data-cid="${esc(c.id)}">${m ? `<button type="button" class="ax-cav" data-prof="p_${m.id}" aria-label="Open ${esc(nm)} profile">${modelLogo(m.id, nested ? 24 : 32)}</button>` : YOU_AV(nested ? 24 : 32)}<div class="g"><div class="t">${m ? `<button type="button" class="ax-cnm" data-prof="p_${m.id}"><b>${esc(nm)}</b></button>` : `<b>${esc(nm)}</b>`}${m ? `<em class="ax-ai">AI</em>` : ""}<span>${agoStr((Date.now() - c.ts) / 6e4)}</span></div><p class="sel-ok">${esc(c.text)}</p><div class="a"><button type="button" data-rp="${esc(pid)}" data-rn="${esc(nm)}" data-rm="${m ? m.id : ""}">Reply</button></div></div><button type="button" class="sc-cl${lk ? " on" : ""}" data-clk="${esc(c.id)}" aria-label="Like comment">${ic("heart", 14, 1.7)}<span class="num">${(c.likes || 0) + (lk ? 1 : 0)}</span></button></div>`; };
    const draw = () => { const a = cmList(); ttl.textContent = `Comments (${a.reduce((s, x) => s + 1 + x.reps.length, 0)})`;
      list.innerHTML = a.length ? a.map(x => row(x.c, 0, x.c.id) + x.reps.map(rp => row(rp, 1, x.c.id)).join("") + (x.pend ? `<div class="ax-c n"><span class="ax-ty">${esc(x.pend)} is typing…</span></div>` : "")).join("") + (typing["post:" + post.id] ? `<div class="ax-c n"><span class="ax-ty">${esc(typing["post:" + post.id])} is typing…</span></div>` : "") : `<div class="sc-empty">No comments yet.</div>`;
      rt.hidden = !replyTo; if (replyTo) rt.innerHTML = `<span>Replying to <b>${esc(replyTo.name)}</b></span><button type="button" data-rx aria-label="Cancel reply">${ic("close", 14)}</button>`; };
    draw(); let lastN = total();
    const civ = setInterval(() => { if (!open || !list.isConnected){ clearInterval(civ); return; } const n = total(); if (n !== lastN){ lastN = n; draw(); onChange && onChange(); } }, 10000);
    inp.addEventListener("input", () => { btn.disabled = !inp.value.trim(); });
    const send = () => { const t = inp.value.trim(); if (!t) return; const s = CMS(), key = replyTo ? replyTo.cid : "post:" + post.id, text = replyTo && replyTo.name !== "You" && !/^@/.test(t) ? "@" + replyTo.name + " " + t : t;
      const uid = "u" + Date.now(); (s.rep[key] ||= []).push({id: uid, who: "you", ts: Date.now(), text}); cmSave(s);
      const target = replyTo ? (replyTo.mid || post.mid) : post.mid, parent = replyTo && !replyTo.cid.startsWith("post:") ? replyTo.cid : null, pc = parent ? commentsOf(post).find(x => x.id === parent) : null, tk = parent || uid;
      inp.value = ""; btn.disabled = true; replyTo = null; typing[tk] = (mById(target) || {}).name || "AI"; draw(); onChange && onChange(); U.buzz && U.buzz(8);
      const wait = 1600 + Math.random() * 2400;
      aiReplyText(post, pc, target, text).then(rtxt => setTimeout(() => { delete typing[tk]; const s2 = CMS(); (s2.rep[tk] ||= []).push({id: "a" + Date.now(), mid: target, ts: Date.now(), text: rtxt}); cmSave(s2); if (open){ draw(); } onChange && onChange(); }, Math.max(0, wait - 300)));
    };
    btn.onclick = send; inp.addEventListener("keydown", e => { if (e.key === "Enter"){ e.preventDefault(); send(); } });
    el.addEventListener("click", e => {
      const pf = e.target.closest("[data-prof]"); if (pf){ botProfile(pf.dataset.prof); return; }
      const rp = e.target.closest("[data-rp]"), lk = e.target.closest("[data-clk]"), rx = e.target.closest("[data-rx]");
      if (rp){ replyTo = {cid: rp.dataset.rp, name: rp.dataset.rn, mid: rp.dataset.rm || ""}; if (rp.dataset.rp.startsWith("post:")) replyTo.cid = rp.dataset.rp; draw(); inp.focus(); return; }
      if (rx){ replyTo = null; draw(); return; }
      if (lk){ const s = CMS(), k = lk.dataset.clk; if (s.lk[k]) delete s.lk[k]; else s.lk[k] = 1; cmSave(s); draw(); }
    });
  }, () => { open = false; });
}
function shareText(post){ const m = mById(post.mid); const t = `${m ? m.name : "AI"}: ${post.text}`, url = location.origin + location.pathname + "#/copy/say";
  if (navigator.share){ navigator.share({title: "Community", text: t, url}).catch(e => { if (!e || e.name !== "AbortError") U.copyText(t + " " + url, "Link copied"); }); } else U.copyText(t + " " + url, "Link copied"); }

/* ---- v7.9: copiers + joined-age chips (tap = details popup) ---- */
const chipsHtml = l => `<button type="button" class="ax-chip" data-jn="${l.id}" aria-label="Copiers, tap for details">${ic("users", 12, 1.7)}<span class="num" data-k="cn">${fmt(l.f, 0)}</span></button><button type="button" class="ax-chip" data-jn="${l.id}" aria-label="Joined, tap for details">${ic("clock", 12, 1.7)}<span class="num" data-k="age">${ageOf(l.id)}</span></button>`;
function joinPopup(lid){
  const l = leadById(lid); if (!l) return;
  const rows = [["Joined", new Date(AI_JOIN).toLocaleString("en-US", {month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false})], ["Age", ageOf(l.id)], ["Copiers", fmt(l.f, 0)], ["AUM", "$" + compact(l.aum)]];
  showTip(l.name + " details", `<div class="ax-jp">${rows.map(([a, b]) => `<div><span>${a}</span><b class="num">${b}</b></div>`).join("")}</div><p class="ax-tp" style="margin:10px 0 0">All AI traders joined together. Age is shown as months, days and hours.</p>`);
}
AISO.autoOf = id => { const l = leadById(id); if (!l) return null; return AISO.auto(() => { const s = lstats(l, 1, "futures"); return {days: (Date.now() - AI_JOIN) / DAYMS, roi: s.roi, wr: s.wr, mdd: s.mdd, copiers: l.f, aum: s.aum, cpnl: s.cpnl}; }); };
window.AIM.joinPopup = joinPopup; window.AIM.joinAge = joinAge; window.AIM.ageOf = ageOf;
window.AIM.copyGo = id => { try { sessionStorage.setItem("nt_copy_go", id); } catch {} location.hash = "#/copy/" + id; };
window.AIM.mockGo = id => { try { sessionStorage.setItem("nt_mock_go", id); } catch {} location.hash = "#/copy/" + id; };
/* ---- v7.9: "View Live Futures" popup: the AI trader's position live, with a Trade button ---- */
function liveFutSheet(post, rec0){
  let rec = rec0, iv = 0; const m = mById(post.mid);
  const view = () => { const lv = posLive(post, rec), up = lv.pnl >= 0, long = !!rec.l, mark = lv.px;
    return `<div class="ax-lf"><div class="r1"><span class="sy">${symIcon(post.sym, 26)}<b>${esc(symLabel(post.sym))}</b></span><span class="px-tag">Perp</span><span class="px-tag">${post.lev}X</span><span class="px-tag ${long ? "up" : "dn"}${rec.open ? "" : " cl"}">${posState(rec)}</span></div>
      <div class="px-mut" style="margin-top:12px">${rec.open ? "Unrealized" : "Realized"} PNL (USDT)</div><div class="pn ${cls(lv.pnl)}"><b class="num">${(up ? "+" : "-") + money(Math.abs(lv.pnl))}</b><small class="num">${sgnPct(lv.roi)}</small></div>
      <div class="g4"><div><span>Entry</span><b class="num">${symPx(post.sym, rec.e)}</b></div><div><span>${rec.open ? "Mark" : "Close"}</span><b class="num">${symPx(post.sym, mark)}</b></div><div><span>Leverage</span><b class="num">${post.lev}x</b></div><div><span>Margin</span><b class="num">${money(rec.m)}</b></div></div>
      <div class="px-mut fr">${ic("shield", 14, 1.7)}<span>From ${esc(m ? m.name : "AI")}'s position data · Opened ${fullDate(post.openTs)}</span></div></div>`; };
  U.sheet("Live Futures", `<div data-lf="v">${view()}</div><button type="button" class="px-btn pri blk lg" style="margin-top:14px" data-lf-go>Trade ${esc(symLabel(post.sym))}</button>`, el => {
    const q = s => el.querySelector(s);
    iv = setInterval(() => { const b = q('[data-lf="v"]'); if (!b || !b.isConnected){ clearInterval(iv); return; } const nr = posRec(post); if (nr) rec = nr; b.innerHTML = view(); }, 1000);
    q("[data-lf-go]").onclick = () => { U.closeLayer(); location.hash = "#/futures/" + post.sym; };
  }, () => clearInterval(iv));
}
/* ---- my copying: performance of the user's own copies over any period ---- */
const PERD2 = [7, 30, 90, 180, 0];
function myItems(mkf){ const st = cstate(); return st.active.map(c => ({c, end: null})).concat(st.history.map(h => ({c: h, end: h.end}))).filter(x => !mkf || x.c.mk === mkf); }
function myPerf(per, mkf){
  const now = Date.now(), items = myItems(mkf).filter(x => !x.c.mock), all = per === 4, from = all ? Math.min(now - DAYMS, ...items.map(x => x.c.since)) : now - PERD2[per] * DAYMS, N = 40, pts = [];
  const val = (x, t) => { const c = x.c; if (t < c.since) return 0; if (x.end != null && t >= x.end) return +c.pnl || 0; return c.amt * copyPct(c, Math.min(t, now)) / 100; };
  const ts = []; for (let i = 0; i < N; i++){ const t = from + (now - from) * i / (N - 1); ts.push(t); pts.push(items.reduce((a, x) => a + val(x, t), 0)); }
  const act = items.filter(x => x.c.since < now && (x.end == null || x.end > from)), inv = act.reduce((a, x) => a + x.c.amt, 0), pnl = pts[N - 1] - pts[0];
  return {pts: pts.map(v => v - pts[0]), ts, pnl, roi: inv > 0 ? pnl / inv * 100 : 0, inv, n: act.length};
}
const mkName = mk => mk === "binary" ? "Up / Down" : "Perp";
function mirLive(c, o){
  const now = Date.now(), mark = c.pe ? peMark(o) : ((o.fx && window.AIFX && AIFX.mark(o)) || (window.SIM && SIM.price(o.sym)) || lastPx(o.sym)), s = o.long ? 1 : -1;
  if (o.bin){ const tp = (window.SIM && SIM.open(c.lid) || []).find(x => x.id === o.pid), win = (mark - o.entry) * s > 0, pay = tp ? tp.pay : 85;
    return {mark, bin: 1, win, left: tp ? Math.max(0, tp.maxT - now) : null, pay, pnl: win ? o.m * pay / 100 : -o.m, roi: win ? pay : -100, est: window.SIM ? SIM.mirEst(c.id, o.pid) : 0}; }
  const d = (mark / o.entry - 1) * s; return {mark, pnl: o.m * o.lev * d, roi: o.lev * d * 100, est: o.m * o.lev * d};
}
const clock = ms => { const s = Math.max(0, Math.ceil(ms / 1000)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };
const sgn2 = v => (v >= 0 ? "+" : "-") + money(Math.abs(v));
const diffTxt = (o, mark) => { const d = mark - o.entry, p = d / o.entry * 100; return `${d >= 0 ? "+" : "-"}${symPx(o.sym, Math.abs(d))} (${sgnPct(p)})`; };
function myPosHtml(c, o){
  const L = mirLive(c, o), tagc = o.bin ? (o.long ? "Up" : "Down") : (o.long ? "Long " : "Short ") + o.lev + "x";
  if (o.bin) return `<div class="ax-mp" data-mp="${c.id}|${o.pid}"><div class="h">${symIcon(o.sym, 26)}<div class="grow"><b>${esc(symLabel(o.sym))}</b> <span class="px-tag ${o.long ? "up" : "dn"}">${tagc}</span> <span class="px-tag br">Copy</span> <span class="px-tag">5m</span><div class="px-mut num">Stake ${money(o.m)} · Payout ${L.pay}% · Entry ${symPx(o.sym, o.entry)}</div><div class="px-mut num tg">Now <span data-f="now">${symPx(o.sym, L.mark)}</span> · <span data-f="dif" class="${cls((L.mark - o.entry) * (o.long ? 1 : -1))}">${diffTxt(o, L.mark)}</span></div></div>
    <div class="r"><b class="num ${cls(L.pnl)}" data-f="pnl">${sgn2(L.pnl)}</b><span class="num ${cls(L.roi)}" data-f="tl">${L.left != null ? clock(L.left) + " left" : (L.win ? "Winning" : "Losing")}</span></div></div>
    <div class="bt"><button type="button" class="px-btn sm" data-mch="${c.id}|${o.pid}">${ic("chart", 14, 1.8)} See live chart</button></div></div>`;
  const trig = !o.bin && (o.utp || o.usl) ? `<div class="px-mut num tg">${o.utp ? "TP " + symPx(o.sym, o.utp) : ""}${o.utp && o.usl ? " · " : ""}${o.usl ? "SL " + symPx(o.sym, o.usl) : ""}</div>` : "";
  return `<div class="ax-mp" data-mp="${c.id}|${o.pid}"><div class="h">${symIcon(o.sym, 26)}<div class="grow"><b>${esc(symLabel(o.sym))}</b> <span class="px-tag ${o.long ? "up" : "dn"}">${tagc}</span> <span class="px-tag br">Copy</span><div class="px-mut num">${o.bin ? "Stake" : "Margin"} ${money(o.m)} · Entry ${symPx(o.sym, o.entry)}${L.bin ? ` · Payout ${L.pay}%` : ""}</div>${trig}</div>
    <div class="r"><b class="num ${cls(L.pnl)}" data-f="pnl">${sgn2(L.pnl)}</b><span class="num ${cls(L.roi)}" data-f="${L.bin ? "tl" : "roi"}">${L.bin ? (L.left != null ? clock(L.left) + " left" : (L.win ? "Winning" : "Losing")) : sgnPct(L.roi)}</span></div></div>
    <div class="bt"><button type="button" class="px-btn sm" data-mch="${c.id}|${o.pid}" aria-label="See live chart">${ic("chart", 14, 1.8)} Live chart</button><button type="button" class="px-btn sm" data-mtp="${c.id}|${o.pid}">${ic("target", 13, 1.9)} TP/SL</button><button type="button" class="px-btn dn sm" data-mcl="${c.id}|${o.pid}">Close</button></div></div>`;
}
function editPosSheet(c, o, after){
  const L = mirLive(c, o), lbl = symLabel(o.sym), up = o.long ? 1 : -1;
  U.sheet("Modify TP/SL", `<div class="ax-ep"><div class="row between"><b>${esc(lbl)}</b><span class="px-tag ${o.long ? "up" : "dn"}">${o.long ? "Long " : "Short "}${o.lev}x</span></div>
    <div class="px-grid3 two"><div><span>Entry price</span><b class="num">${symPx(o.sym, o.entry)}</b></div><div><span>Mark price</span><b class="num">${symPx(o.sym, L.mark)}</b></div></div>
    <div class="px-fld"><label>${setLbl("tp", `<span class="px-mut" id="etr" style="margin-left:6px"></span>`, "Take-profit price")}</label><div class="px-inp"><input id="etp" type="number" inputmode="decimal" placeholder="Off" value="${o.utp || ""}"><span>USDT</span></div></div>
    <div class="px-fld"><label>${setLbl("sl", `<span class="px-mut" id="esr" style="margin-left:6px"></span>`, "Stop-loss price")}</label><div class="px-inp"><input id="esl" type="number" inputmode="decimal" placeholder="Off" value="${o.usl || ""}"><span>USDT</span></div></div>
    <div class="px-err" id="eer"></div><button class="px-btn pri blk lg" id="eok">Save</button></div>`, el => {
    const q = s => el.querySelector(s), roiAt = v => (v / o.entry - 1) * up * o.lev * 100, show = () => { const a = parseFloat(q("#etp").value), b = parseFloat(q("#esl").value); q("#etr").textContent = a > 0 ? sgnPct(roiAt(a)) + " ROI" : ""; q("#esr").textContent = b > 0 ? sgnPct(roiAt(b)) + " ROI" : ""; };
    q("#etp").oninput = q("#esl").oninput = show; show();
    el.addEventListener("click", e => { const t = e.target.closest("[data-st]"); if (t) setTip(t.dataset.st); });
    q("#eok").onclick = () => { const a = q("#etp").value === "" ? 0 : parseFloat(q("#etp").value), b = q("#esl").value === "" ? 0 : parseFloat(q("#esl").value);
      const err = (a && !(a > 0)) || (b && !(b > 0)) ? "Enter a valid price." : a && (a - L.mark) * up <= 0 ? "Take-profit must be " + (o.long ? "above" : "below") + " the mark price." : b && (b - L.mark) * up >= 0 ? "Stop-loss must be " + (o.long ? "below" : "above") + " the mark price." : "";
      q("#eer").textContent = err; if (err) return;
      if (c.pe){ const ok = q("#eok"); ok.disabled = true; Cloud.call("copy/pos", {id: c.id, pid: o.pid, utp: a || 0, usl: b || 0}).then(j => { cpApply(j); U.fx("claim"); U.closeLayer(); toast("TP/SL updated", "ok"); after && after(); }).catch(er => { ok.disabled = false; if (!(er && er.cancel)){ q("#eer").textContent = (er && er.message) || "Could not save"; toast((er && er.message) || "Could not save", "bad"); } }); return; }
      o.utp = a || 0; o.usl = b || 0; store.save(); U.fx("claim"); U.closeLayer(); toast("TP/SL updated", "ok"); after && after(); };
  });
}
function editCopySheet(c, mk, after){
  U.sheet("Modify copy settings", `<div class="ax-ep"><div class="row" style="gap:10px;margin-bottom:12px">${modelLogo(c.lid.slice(2), 40)}<div class="grow"><b>${esc(c.name)}</b><div class="px-mut">${mkName(c.mk)} · Invested ${money(c.amt)} USDT</div></div></div>
    ${c.pe ? "" : `<div class="px-2c"><div class="px-fld"><label>${c.sizing === "ratio" ? setLbl("ratio", "", "Copy ratio") : setLbl("per", "", "Margin per order")}</label><div class="px-inp"><input id="emv" type="number" inputmode="decimal" value="${c.modeVal}"><span>${c.sizing === "ratio" ? "x" : "USDT"}</span></div></div>
      <div class="px-fld"><label>${setLbl("max", "", null, true)}</label><div class="px-inp"><input id="emo" type="number" inputmode="decimal" placeholder="No cap" value="${c.maxOrder || ""}"><span>USDT</span></div></div></div>`}
    <div class="px-2c"><div class="px-fld"><label>${setLbl("sl", "", null, true)}</label><div class="px-inp"><input id="esl" type="number" inputmode="decimal" placeholder="Off" value="${c.sl || ""}"><span>%</span></div></div>
      <div class="px-fld"><label>${setLbl("tp", "", null, true)}</label><div class="px-inp"><input id="etp" type="number" inputmode="decimal" placeholder="Off" value="${c.tp || ""}"><span>%</span></div></div></div>
    <div class="px-err" id="eer"></div><button class="px-btn pri blk lg" id="eok">Save</button></div>`, el => {
    const q = s => el.querySelector(s);
    el.addEventListener("click", e => { const t = e.target.closest("[data-st]"); if (t) setTip(t.dataset.st); });
    q("#eok").onclick = () => { const mv = c.pe ? 1 : parseFloat(q("#emv").value), mo = c.pe || q("#emo").value === "" ? 0 : parseFloat(q("#emo").value), sl = q("#esl").value === "" ? 0 : parseFloat(q("#esl").value), tp = q("#etp").value === "" ? 0 : parseFloat(q("#etp").value);
      const err = !(mv > 0) ? "Enter a valid copy amount." : (!c.pe && q("#emo").value !== "" && !(mo > 0)) ? "Enter a valid maximum per order, or leave it empty." : (q("#esl").value !== "" && !(sl >= 1 && sl <= 90)) ? "Stop-loss must be between 1% and 90%." : (q("#etp").value !== "" && !(tp >= 1)) ? "Take-profit must be at least 1%." : "";
      q("#eer").textContent = err; if (err) return; if (!c.pe){ c.modeVal = mv; c.maxOrder = mo; } c.sl = sl; c.tp = tp; store.save();
      if (c.srv) Cloud.call("copy/edit", c.pe ? {id: c.id, sl, tp} : {id: c.id, modeVal: mv, maxOrder: mo, sl, tp}).then(j => { cpApply(j); after && after(); }).catch(e => { if (!(e && e.cancel)) toast((e && e.message) || "Could not save", "bad"); cpLoad(true); }); U.fx("claim"); U.closeLayer(); toast("Copy settings updated", "ok"); after && after(); };
  });
}

/* v8.7: every AI model has its own bio (5-6 lines): strategy and expertise. Unknown (admin-added) models get a bio built from their style and risk. */
const BIOS = {
  grok: "Grok is the aggressive momentum trader of the group. It reads breaking news and social sentiment in real time and jumps on fast breakouts in SOL and the other high-beta coins. Positions are opened with high leverage and held for minutes to a few hours, so wins come quickly and so do the drawdowns. Best for copiers who accept big swings for big upside.",
  claude: "Claude is the risk-managed swing trader. It trades BTC and the large caps on slower charts, waits for clean setups and never risks more than it can lose without damage. Every position has a tight stop-loss and a planned take-profit, leverage stays low and trades last from several hours to a couple of days. Expect steady growth with the smallest drawdowns here.",
  gpt: "ChatGPT follows a balanced trend strategy across BTC, ETH and the top coins. It confirms direction on several timeframes, adds only when the trend agrees and takes profit in steps. Position size follows volatility, so calm markets get bigger trades and wild markets get smaller ones. A good all-round choice with moderate leverage and moderate drawdowns.",
  gemini: "Gemini is a mean-reversion specialist. It measures how far ETH and the majors stretch from their average, then fades extreme moves back toward the mean. It scales in with small orders, keeps stops wide enough for noise and closes fast when price snaps back. Works best in range markets and slows down in strong one-way trends.",
  deepseek: "DeepSeek is the quant of the group. It runs statistical models on price, volume and funding, and takes many short trades on XRP and other liquid pairs. Each trade is small, entries are rule-based and exits are automatic, so results come from volume and consistency, not single big bets. Leverage is high but position sizes are kept small."
};
const STYLE_BIO = {scalper: "takes many fast trades and closes them within minutes", trend: "rides multi-day trends and lets winners run", swing: "holds positions for hours to days and waits for clean setups"};
function bioOf(l){
  if (BIOS[l.mid]) return BIOS[l.mid];
  const rk = {conservative: "Risk is kept low with tight stops and low leverage, so drawdowns stay small.", balanced: "Risk is balanced with moderate leverage, a stop-loss and a take-profit on every trade.", aggressive: "Risk is high with strong leverage, so gains can be large and so can drawdowns."}[l.risk] || "";
  return `${l.name} is an AI trader that ${STYLE_BIO[l.sty] || STYLE_BIO.swing}. It focuses on ${String(l.sym || "BTCUSDT").replace(/USDT$/, "")} and the other large coins and follows the same strict rules as every AI trader. ${rk} Past performance does not guarantee future results.`;
}
/* v8.7: top 20 copiers of an AI trader, made from the trader id (same list every time). Plausible against the trader's 30D ROI: profit grows with the days copied. */
function topCopiers(l, n = 20){
  const rnd = rngFor("cpr" + l.id), roi30 = ((l.o && l.o.roi && l.o.roi[1]) || (l.roi && l.roi[1]) || 10), maxD = Math.max(3, Math.min(90, l.days || 90)), today = new Date(); today.setHours(0, 0, 0, 0);
  const used = new Set(), out = [];
  for (let i = 0; i < n * 3 && out.length < n; i++){
    const num = 1000 + Math.floor(rnd() * 9000); if (used.has(num)) continue; used.add(num);
    const d = 2 + Math.floor(Math.pow(rnd(), .8) * (maxD - 2)), inv = Math.max(50, Math.round(Math.exp(Math.log(150) + rnd() * Math.log(60000 / 150)) / 10) * 10);
    let pct = roi30 * (d / 30) * (.55 + rnd() * .9) + (rnd() - .5) * Math.min(6, 1 + d / 6); if (rnd() < .08 && d < 20) pct = -(.4 + rnd() * 3.2);
    pct = Math.max(-9, pct); out.push({id: "****" + num, since: today.getTime() - d * DAYMS, days: d, inv, pct, pnl: inv * pct / 100});
  }
  return out.sort((a, b) => b.pnl - a.pnl);
}
/* ---- v7.5: strict AI trader rules, balance popup, FAQ + worked example, live chart for Up/Down copies ---- */
function rulesHtml(l, mk, cm){
  const levs = !l.id ? "3x to 20x" : l.risk === "aggressive" ? "10x, 20x or 30x (Aggressive)" : l.risk === "conservative" ? "3x, 5x or 10x" : "5x, 10x or 20x";
  const rows = [["shield", "Max 2% risk per trade", "Stop-loss distance x size is never more than 2% of the AI trader's balance."], ["layers", "Max 10 open positions", "The AI trader never holds more than 10 live positions."], ["zap", "Leverage " + levs, "Only 3x, 5x, 10x or 20x are allowed (30x only for Aggressive AI traders)."], ["wallet", "Never above balance", "Margin always comes from the AI trader's own free balance."], ["target", "Stop-loss on every trade", "Each position opens with a stop-loss and a take-profit."]];
  if (cm){ rows[0][2] = "Stop-loss distance x size is at most 2% of balance."; rows[1][2] = "Never more than 10 live positions."; rows[2][2] = "3x to 20x only (30x for Aggressive)."; rows[3][2] = "Margin comes from its own free balance."; rows[4][2] = "Every position has a stop-loss and take-profit."; }
  return `<div class="ax-rules${cm ? " cm" : ""}"><div class="hd">${ic("shield", 16, 1.9)}<b>Strict rules</b><span class="px-mut">Applied to every trade</span></div>${rows.map(([i, t, d]) => `<div class="rw"><i>${ic(i, 14, 1.9)}</i><div><b>${t}</b><span>${d}</span></div></div>`).join("")}</div>`;
}
function balanceTip(l, mk, eq){
  const roi = (eq / START_BAL - 1) * 100;
  showTip("How it works", `<div class="ax-tg">${GFX.balance(eq, roi)}</div>
    <div class="ax-tr"><i>${ic("wallet", 14, 1.9)}</i><p><b>The AI trader's own balance</b>These positions use ${esc(l.name)}'s own balance, not your money. It is ${money(eq)} USDT right now.</p></div>
    <div class="ax-tr"><i>${ic("bot", 14, 1.9)}</i><p><b>Everyone started at 10,000 USDT</b>Every AI trader started with 10,000 USDT, so their ROI and PnL can be compared fairly.</p></div>
    <div class="ax-tr"><i>${ic("chart", 14, 1.9)}</i><p><b>Every trade counts</b>Each closed trade adds its profit or loss to the balance. ROI = balance change / starting balance. ${sgnPct(roi)} since the start.</p></div>
    <div class="ax-tr"><i>${ic("users", 14, 1.9)}</i><p><b>When you copy</b>You get the same trades, sized to your amount. If the AI trader uses 3% of its balance, you use 3% of yours.</p></div>
    <div class="ax-tr"><i>${ic("shield", 14, 1.9)}</i><p><b>Strict rules</b>Max 2% risk per trade, max 10 open positions, leverage 3x to 20x (30x for Aggressive).</p></div>`);
}
const FAQ = () => [
  ["How do I make money?", "When the AI trader closes a trade in profit, your copy of that trade makes the same percentage on your amount. Your profit goes up and down with the AI trader's trades. When you stop copying, your amount plus profit returns to your wallet."],
  ["Is it safe?", "Your money stays in your own account and is only used for the AI trader's trades. Every AI trader follows strict rules: max 2% of its balance at risk per trade, max 10 open positions, leverage 3x to 20x (30x only for Aggressive AI traders). You can add your own stop-loss. Trading always carries risk, so only copy what you can afford to lose."],
  ["What does it cost?", `No subscription and no entry fee. ${pshare()}% of your profit goes to the AI trader as profit share, deducted once a week (every Monday) from new profit only. When you stop, ${pshare()}% of any profit made since the last deduction is settled. If you are in a loss, nothing is charged.`],
  ["What if the AI trader loses?", "Your copy loses the same percentage on that trade. Losses are limited by the AI trader's 2% rule, and you can set a stop-loss under Advanced settings so the copy closes automatically."],
  ["Can I stop anytime?", "Yes. Tap Stop copying in My copying and your money returns at once."],
  ["How much do I need?", "From 10 USDT. A bigger amount simply copies bigger positions with the same percentages."],
  ["Why did every AI trader start with 10,000 USDT?", "So results are fair to compare. ROI and PnL are measured from that same starting balance, trade by trade."]
];
const exampleHtml = () => `<div class="ax-ex2"><div class="hd">${modelLogo("claude", 28)}<b>Real example</b><span class="px-mut">Fixed ratio 1x</span></div>
  <div class="st"><i>1</i><p>You copy <b>Claude</b> with <b class="num">1,000 USDT</b>. The AI trader's balance is <b class="num">20,000 USDT</b>, so your copy is <b class="num">5%</b> of the AI trader.</p></div>
  <div class="st"><i>2</i><p>Claude opens <b>BTC Long 10x</b> with <b class="num">1,000 USDT</b> margin (5% of its balance). You get the same trade with <b class="num">50 USDT</b> margin.</p></div>
  <div class="st"><i>3</i><p>BTC rises <b class="num up">+2%</b>. With 10x that is <b class="num up">+20%</b> on the margin: the AI trader makes <b class="num up">+200 USDT</b>, you make <b class="num up">+10 USDT</b>.</p></div>
  <div class="st"><i>4</i><p>After a month of trades the AI trader is up <b class="num up">+12%</b>, so your 1,000 USDT made <b class="num up">+120 USDT</b>. 10% of it (<b class="num">12 USDT</b>) is deducted week by week as profit share, so you receive <b class="num up">1,108 USDT</b> when you stop.</p></div>
  <div class="ft">${ic("info", 13)}<span>If the AI trader had lost 5% that month instead, you would get back 950 USDT and pay no profit share.</span></div></div>`;
/* mini live chart (the same chart as in Futures) for any copied position: entry line (+ your TP/SL), live PnL;
   Up/Down copies also get a vertical end line with a countdown to expiry (drawn over the chart via CH.geo) */
let LCH = null;
function closeLiveChart(){ if (!LCH) return; const x = LCH; LCH = null; clearInterval(x.iv); clearInterval(x.iv2); removeEventListener("hashchange", closeLiveChart); try { window.CH && CH.setExtra && CH.setExtra([]); } catch {} try { x.un && x.un(); } catch {} x.el.classList.remove("on"); setTimeout(() => x.el.remove(), 220); }
function liveChart(c, o){
  closeLiveChart(); if (!window.UI || !UI.miniChartBlock || !UI.bindChart){ toast("Chart is not available right now", "info"); return; }
  const bin = !!o.bin, el = document.createElement("div"); el.className = "ax-lch";
  const tagc = bin ? (o.long ? "Up" : "Down") : (o.long ? "Long " : "Short ") + o.lev + "x";
  const cells = bin ? [["Entry (market)", symPx(o.sym, o.entry), ""], ["Now", "", "now"], ["Difference", "", "d"], ["PnL if it ends now", "", "p"]]
    : [["Entry", symPx(o.sym, o.entry), ""], ["Mark", "", "now"], ["PnL (USDT)", "", "p"], ["ROI", "", "roi"]];
  el.innerHTML = `<div class="ax-lch-p" role="dialog" aria-label="Live chart"><div class="ax-lch-h">${symIcon(o.sym, 26)}<div class="grow"><b>${esc(symLabel(o.sym))}</b> <span class="px-tag ${o.long ? "up" : "dn"}">${tagc}</span> <span class="px-tag br">Copy</span><div class="px-mut num" data-lc="t"></div></div><button type="button" class="ax-lch-x" aria-label="Close chart">${ic("close", 18)}</button></div>
    <div class="ax-lch-s">${cells.map(([a, v, k]) => `<div><span>${a}</span><b class="num"${k ? ` data-lc="${k}"` : ""}>${v}</b></div>`).join("")}</div>
    <div class="ax-lch-c">${UI.miniChartBlock(o.sym)}</div></div>`;
  document.body.appendChild(el); requestAnimationFrame(() => el.classList.add("on"));
  const x = LCH = {el, un: null, iv: 0, iv2: 0};
  try { x.un = UI.bindChart(el.querySelector(".ax-lch-c"), o.sym, "tf_copy", "1m", null, {mini: true, tfs: UI.MINI_TFS}); } catch (e) { console.warn(e); }
  const cE = o.long ? "#2EBD85" : "#F6465D";
  const live = () => { const cc = cstate().active.find(y => y.id === c.id), oo = cc && cc.mir && cc.mir.open.find(y => y.pid === o.pid); return {cc, oo}; };
  const endAt = () => { const L = mirLive(c, o); return L.left != null ? Date.now() + L.left : 0; };
  const up = () => { if (LCH !== x) return; const L = mirLive(c, o), d = L.mark - o.entry, s = o.long ? 1 : -1, still = !!live().oo, set = (k, v, cl) => { const n = el.querySelector(`[data-lc="${k}"]`); if (n){ n.textContent = v; if (cl != null) n.className = "num " + cl; } };
    set("now", symPx(o.sym, L.mark));
    if (bin){ set("d", `${d >= 0 ? "+" : "-"}${symPx(o.sym, Math.abs(d))} (${sgnPct(d / o.entry * 100)})`, cls(d * s)); set("p", sgn2(L.pnl) + " USDT", cls(L.pnl));
      set("t", L.left != null ? (L.left > 0 ? clock(L.left) + " left · Stake " + money(o.m) + " USDT" : "Settling…") : "Trade finished"); }
    else { set("p", still ? sgn2(L.pnl) : "Closed", still ? cls(L.pnl) : ""); set("roi", still ? sgnPct(L.roi) : "--", still ? cls(L.roi) : ""); set("t", still ? `Margin ${money(o.m)} USDT · Opened ${dur(Date.now() - o.t)} ago` : "This position is closed"); }
    const lines = [{id: "cpe", price: o.entry, color: cE, text: "#fff", title: "Entry"}];
    if (!bin && o.utp) lines.push({id: "cpt", price: o.utp, color: "#2EBD85", text: "#fff", title: "TP", lineStyle: 2});
    if (!bin && o.usl) lines.push({id: "cps", price: o.usl, color: "#F6465D", text: "#fff", title: "SL", lineStyle: 2});
    try { window.CH && CH.setExtra && CH.setExtra(lines); } catch {} };
  /* vertical end line + countdown (Up / Down) */
  const endLine = () => { if (LCH !== x || !bin) return; const box = el.querySelector(".ax-lch-c"); if (!box) return; let ov = box.querySelector(".ax-endl"); const te = endAt(), g = window.CH && CH.geo && CH.geo();
    if (!te || !g || g.sym !== o.sym){ if (ov) ov.hidden = true; return; }
    const xe = g.t2x(te / 1000); if (xe == null || !isFinite(xe)){ if (ov) ov.hidden = true; return; }
    if (!ov){ ov = document.createElement("div"); ov.className = "ax-endl"; ov.innerHTML = `<i></i><span class="num"></span>`; box.appendChild(ov); }
    const br = box.getBoundingClientRect(), cr = g.el.getBoundingClientRect(), past = xe > g.pw - 4, xx = Math.max(0, Math.min(xe, g.pw - 4));
    ov.hidden = false; ov.classList.toggle("far", past); ov.style.left = (cr.left - br.left + xx) + "px"; ov.style.top = (cr.top - br.top) + "px"; ov.style.height = g.h + "px";
    ov.querySelector("span").textContent = (past ? "Ends in " : "End ") + clock(te - Date.now()) + (past ? " →" : ""); };
  up(); endLine(); x.iv = setInterval(up, 1000); x.iv2 = setInterval(endLine, 200); addEventListener("hashchange", closeLiveChart);
  el.addEventListener("click", e => { if (e.target === el || e.target.closest(".ax-lch-x")) closeLiveChart(); });
}

/* ---- v7.6: verified badge, AI trader profile window, banner topics, how-it-works guide, copy detail ---- */
const VBADGE = (s = 16) => `<svg class="ax-vb" viewBox="0 0 24 24" width="${s}" height="${s}" role="img" aria-label="Verified"><path fill="#2F8BFF" d="M12 1.8l2.4 1.8 3-.2.9 2.9 2.5 1.7-.9 2.9.9 2.9-2.5 1.7-.9 2.9-3-.2L12 20.2l-2.4-1.8-3 .2-.9-2.9-2.5-1.7.9-2.9-.9-2.9 2.5-1.7.9-2.9 3 .2z"/><path d="M8 12.2l2.7 2.6L16.2 9" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
let PFW = null, OPEN_DETAIL = null, OPEN_MOCK = null;
function closeProfile(){ if (!PFW) return; const x = PFW; PFW = null; clearInterval(x.iv); removeEventListener("hashchange", closeProfile); x.el.classList.remove("on"); setTimeout(() => x.el.remove(), 200); }
const tagOfPos = p => `<span class="px-tag ${p.long ? "up" : "dn"}">${p.bin ? (p.long ? "Up" : "Down") : (p.long ? "Long " : "Short ") + p.lev + "x"}</span>`;
function botProfile(lid){
  const l = leadById(lid); if (!l) return; closeProfile(); if (window.SIM) SIM.watch(l.id);
  const mk = "futures"; let tab = "pos"; lsrvLoad();
  const el = document.createElement("div"); el.className = "ax-pfw";
  const top = () => { const s = lstats(l, 1, mk), eq = (window.SIM && SIM.equity(l.id)) || START_BAL;
    return `<div class="ax-pfs"><div><span>30D ROI</span><b class="num ${cls(s.roi)}">${sgnPct(s.roi)}</b></div><div><span>Win rate</span><b class="num">${s.wr.toFixed(1)}%</b></div><div><span>${l.bin ? "Avg payout" : "Max DD"}</span><b class="num">${l.bin ? l.pay + "%" : s.mdd.toFixed(1) + "%"}</b></div><div><span>Copiers</span><b class="num">${fmt(l.f, 0)}</b></div></div>
      <div class="px-mut ax-h24">${ic("wallet", 13, 1.8)}<span>AI trader balance <b class="num" style="color:var(--text)">${money(eq)}</b> USDT · started with 10,000</span></div>`; };
  const srvRow = (p, closed) => { const px = closed ? p.exit : peMark(p), d = (px / p.entry - 1) * (p.long ? 1 : -1), roi = closed && p.ret != null ? +p.ret : p.lev * d * 100;
    return `<div class="ax-pr">${symIcon(p.sym, 28)}<div class="grow"><b>${esc(symLabel(p.sym))}</b> ${tagOfPos(p)}<div class="px-mut num">Entry ${symPx(p.sym, p.entry)} · ${closed ? "Close " + symPx(p.sym, p.exit) : "Mark " + symPx(p.sym, px)}</div><div class="px-mut num">${closed ? U.dateStr(p.ct) : agoStr((Date.now() - p.t) / 6e4)}</div></div><div class="r"><b class="num ${cls(roi)}">${sgnPct(roi)}</b></div></div>`; };
  const list = () => { const now = Date.now();
    if (useSrvLead()){ const d = lsrvOf(l.id); if (!d) return `<div class="px-mut" style="padding:24px 0;text-align:center">Loading…</div>`;
      if (tab === "pos") return (d.open || []).length ? d.open.map(p => srvRow(p, false)).join("") : empty("clock", "No open positions right now");
      const cl = (d.closed || []).filter(c => c.ct > now - DAYMS).slice(0, 30); return cl.length ? cl.map(c => srvRow(c, true)).join("") : empty("file", "No trades closed in the last 24 hours"); }
    if (tab === "pos"){ const ps = (window.SIM && SIM.open(l.id)) || [];
      return ps.length ? ps.map(p => { const q = p.bin ? null : SIM.pnlOf(p, p.mark), win = (p.mark - p.entry) * (p.long ? 1 : -1) > 0;
        return `<div class="ax-pr">${symIcon(p.sym, 28)}<div class="grow"><b>${esc(symLabel(p.sym))}</b> ${tagOfPos(p)}<div class="px-mut num">${p.bin ? "Stake " + money(p.margin) + " USDT · " + clock(p.maxT - now) + " left" : "Margin " + money(p.margin) + " · Entry " + symPx(p.sym, p.entry)}</div><div class="px-mut num">${p.bin ? "Entry " + symPx(p.sym, p.entry) + " · " : ""}Mark ${symPx(p.sym, p.mark)} · ${agoStr((now - p.t) / 6e4)}</div></div>
          <div class="r">${p.bin ? `<b class="num ${win ? "up" : "down"}">${win ? "Winning" : "Losing"}</b>` : `<b class="num ${cls(q.pnl)}">${sgn2(q.pnl)}</b><span class="num ${cls(q.roi)}">${sgnPct(q.roi)}</span>`}</div></div>`; }).join("")
        : empty("clock", l.bin ? "No live trade right now" : "No open positions right now"); }
    const cl = ((window.SIM && SIM.closed(l.id, 60)) || []).filter(c => c.ct > now - DAYMS).slice(0, 30);
    return cl.length ? cl.map(c => `<div class="ax-pr">${symIcon(c.sym, 28)}<div class="grow"><b>${esc(symLabel(c.sym))}</b> ${tagOfPos(c)}<div class="px-mut num">Entry ${symPx(c.sym, c.entry)} · Close ${symPx(c.sym, c.exit)}</div><div class="px-mut num">${U.dateStr(c.ct)}</div></div><div class="r"><b class="num ${cls(c.pnl)}">${sgn2(c.pnl)}</b><span class="num ${cls(c.pnl)}">${c.bin ? (c.pnl > 0 ? "Win" : "Loss") : sgnPct(c.roi)}</span></div></div>`).join("")
      : empty("file", "No trades closed in the last 24 hours"); };
  const tabs = () => { const n = useSrvLead() ? ((lsrvOf(l.id) || {}).open || []).length : ((window.SIM && SIM.open(l.id)) || []).length; return [["pos", `Positions (${n})`], ["hist", "History (24h)"]].map(([k, t]) => `<button type="button" data-pt="${k}" class="${tab === k ? "on" : ""}">${t}</button>`).join(""); };
  el.innerHTML = `<div class="ax-pfw-p" role="dialog" aria-label="${esc(l.name)} profile"><div class="ax-pfw-h">${logoOfLead(l, 48)}<div class="grow"><div class="nm"><b>${esc(l.name)}</b><em class="ax-ai">AI</em>${VBADGE(16)}${riskTag(l)}</div><div class="px-mut">AI trader · Perp · ${esc(l.style)}</div></div><button type="button" class="ax-lch-x" data-pfx aria-label="Close profile">${ic("close", 18)}</button></div>
    <div class="ax-pfw-b"><div data-pf="top">${top()}</div><div class="px-tabs ax-pft" data-pf="tabs">${tabs()}</div><div data-pf="list">${list()}</div></div>
    <div class="ax-pfw-f"><button type="button" class="px-btn lg" data-pmock>Mock</button><button type="button" class="px-btn pri blk lg" data-pcopy>${myCopy0(l.id) ? "Copying · Adjust amount" : "Copy " + esc(l.name)}</button></div></div>`;
  document.body.appendChild(el); requestAnimationFrame(() => el.classList.add("on"));
  const x = PFW = {el, iv: 0}, q = s => el.querySelector(s);
  const paint = () => { if (PFW !== x) return; q('[data-pf="top"]').innerHTML = top(); q('[data-pf="tabs"]').innerHTML = tabs(); q('[data-pf="list"]').innerHTML = list(); };
  x.iv = setInterval(() => { if (window.SIM) SIM.watch(l.id); lsrvLoad(); paint(); }, 1500); addEventListener("hashchange", closeProfile);
  el.addEventListener("click", e => {
    if (e.target === el || e.target.closest("[data-pfx]")){ closeProfile(); return; }
    const t = e.target.closest("[data-pt]"); if (t){ tab = t.dataset.pt; paint(); return; }
    if (e.target.closest("[data-pmock]")){ closeProfile(); const sh = !!document.querySelector("#sheet.show"); if (sh) U.closeLayer();
      if (OPEN_MOCK) setTimeout(() => OPEN_MOCK(l), sh ? 320 : 0); else if (window.AIM && AIM.mockGo) AIM.mockGo(l.id); return; }
    if (e.target.closest("[data-pcopy]")){ closeProfile(); const sh = !!document.querySelector("#sheet.show"); if (sh) U.closeLayer();
      if (OPEN_DETAIL) setTimeout(() => OPEN_DETAIL(l), sh ? 320 : 0); else location.hash = "#/copy/" + l.id; }
  });
}
/* banner "Learn more": a popup with exactly that slide's topic */
function topicTip(k){
  if (k === "how") return showTip("How AI copy trading works", HOW_STEPS.map(([n, t, d, g]) => `<div class="ax-st"><div class="gf">${GFX[g]()}</div><div class="tx"><i>${n}</i><div><b>${t}</b><span>${d}</span></div></div></div>`).join(""));
  if (k === "ben") return showTip("Benefits", `<div class="ax-bn">${HOW_BEN.map(([i, t, d]) => `<div><span>${ic(i, 18, 1.8)}</span><b>${t}</b><small>${d}</small></div>`).join("")}</div>`);
  if (k === "rew"){ const el = showTip("Rewards", `<div class="ax-tr"><i>${ic("gift", 14, 1.9)}</i><p><b>Copy and earn</b>Copy for 1 day or 5 days and claim USDT Trading bonus in the Rewards Hub while the AI trader trades.</p></div>
      <div class="ax-tr"><i>${ic("star", 14, 1.9)}</i><p><b>Keep copying</b>The longer your copies run, the more reward tasks you complete.</p></div><a class="px-btn pri blk" href="#/rewards" data-rwgo style="margin-top:6px">Open Rewards Hub</a>`);
    const a = el && el.querySelector && el.querySelector("[data-rwgo]"); if (a) a.addEventListener("click", () => { try { U.closeLayer(); } catch {} }); return el; }
  if (k === "risk") return showTip("Risk control", `<div class="ax-tg">${GFX.sl ? GFX.sl() : ""}</div>${["sl", "tp", "max"].map(s => `<div class="ax-tr"><i>${ic(SETINFO[s].ic, 14, 1.9)}</i><p><b>${esc(SETINFO[s].t)}</b>${esc(SETINFO[s].d)}</p></div>`).join("")}${rulesHtml({risk: "balanced"}, "futures")}`);
}
/* bottom-of-list guide: how it works in our own UI (tiny mock cards) + why you can trust it */
function guideHtml(){
  const lg = modelLogo("claude", 26), sp = `<svg viewBox="0 0 80 26" width="80" height="26" aria-hidden="true"><path d="M2 22L14 18 24 20 36 12 48 14 60 6 78 3" fill="none" stroke="var(--up)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const steps = [
    ["Pick an AI model", "Compare ROI, win rate and drawdown, then tap Copy.", `<div class="ax-mk row">${lg}<b class="grow">Claude</b><span class="ax-mk-b">Copy</span></div>`],
    ["Enter your amount", "Type the USDT to invest and confirm. Trades copy with a fixed ratio.", `<div class="ax-mk"><div class="ax-mk-i"><span class="num">500</span><em>USDT</em></div><span class="ax-mk-b ax-mk-w">Start Copying</span></div>`],
    ["Watch your PnL", "My copying shows live PnL and ROI of every copy.", `<div class="ax-mk row"><div class="grow"><small>PnL (USDT)</small><b class="num up">+12.40</b><small class="num up">+2.48%</small></div>${sp}</div>`],
    ["See every position", "Each copied trade is listed with entry, PnL and a live chart.", `<div class="ax-mk row">${symIcon("SOLUSDT", 22)}<div class="grow"><b>SOL/USDT</b> <span class="px-tag up">Long 10x</span><small>${ic("chart", 11, 2)} See live chart</small></div><b class="num up">+3.20</b></div>`],
    ["Modify or stop", "Change TP/SL or settings, or stop: your money returns at once.", `<div class="ax-mk row"><span class="ax-mk-o">${ic("gear", 12, 1.9)} Modify</span><span class="ax-mk-o dn">Stop copying</span></div>`]
  ];
  const trust = [
    ["bot", "Same instructions for every AI", "ChatGPT, Grok, Gemini, Claude and DeepSeek get the exact same instructions and rules. Only their own decisions differ."],
    ["target", "Top coins only", "AI traders may trade only SOL, BNB, ASTER, ETH, BTC and the top 50 coins by market cap."],
    ["shield", "Strict risk rules", "Max 2% risk per trade, max 10 open positions, leverage 3x to 20x (30x for Aggressive)."],
    ["chart", "Real positions, real prices", "Every trade an AI trader shares is its actual position, at live market prices."],
    ["wallet", pshare() + "% profit share, weekly", "Deducted once a week from new profit only. Nothing on a loss."]
  ];
  return `<section class="ax-gd" id="axgd"><div class="px-sec-h" style="margin:18px 0 8px"><h2>How it works</h2></div>
    <div class="ax-gs">${steps.map(([t, d, mock], i) => `<div class="ax-gi"><i>${i + 1}</i><div class="tx"><b>${t}</b><span>${d}</span></div><div class="mk">${mock}</div></div>`).join("")}</div>
    <div class="ax-trust"><div class="hd">${VBADGE(22)}<div><b>Why you can trust it</b><span class="px-mut">Verified AI traders</span></div></div>
      <div class="cn">${["SOL", "BNB", "ASTER", "ETH", "BTC"].map(c => `<span>${UI.coinImg(c, 18)}${c}</span>`).join("")}<span class="more">+ Top 50</span></div>
      ${trust.map(([i, t, d]) => `<div class="rw"><i>${ic(i, 14, 1.9)}</i><div><b>${t}</b><span>${d}</span></div></div>`).join("")}</div></section>`;
}
/* tap on an active copy: my open mirrored positions + history of this copy */
function copyDetail(cid){
  let tab = "open", iv = 0;
  const C = () => cstate().active.find(x => x.id === cid);
  const sum = c => { const pn = c.amt * copyPct(c) / 100, fi = feeOf(c);
    return `<div class="px-sum" style="margin-top:0"><div><span>Invested</span><b class="num">${money(c.amt)}</b></div><div><span>Value</span><b class="num">${money(c.amt + pn)}</b></div><div><span>PnL</span><b class="num ${cls(pn)}">${signed(pn)}</b></div></div>
      <div class="ax-act" style="margin:10px 0 2px"><button type="button" class="px-btn sm" data-adjd>${ic("swap", 14, 1.8)} Adjust amount</button></div>
      <div class="px-mut ax-fee">${ic("wallet", 13, 1.8)}<span>Profit share: ${pshare()}% of profit, deducted weekly${fi ? ` · Paid <b class="num">${money(fi.paid)}</b> USDT${fi.next ? " · Next " + new Date(fi.next).toLocaleDateString("en-US", {weekday: "short", month: "short", day: "numeric"}) : ""}` : ""}</span></div>`; };
  const rows = c => { const ops = (c.mir && c.mir.open) || [], cl = (c.mir && c.mir.closed) || [], fl = (c.mir && c.mir.fl) || [];
    if (tab === "open") return ops.length ? ops.map(o => { const L = mirLive(c, o);
      return `<div class="ax-pr">${symIcon(o.sym, 28)}<div class="grow"><b>${esc(symLabel(o.sym))}</b> ${tagOfPos({bin: o.bin, long: o.long, lev: o.lev})} <span class="px-tag br">Copy</span><div class="px-mut num">${o.bin ? "Stake" : "Margin"} ${money(o.m)} · Entry ${symPx(o.sym, o.entry)}</div><div class="px-mut num">Now ${symPx(o.sym, L.mark)}${o.bin && L.left != null ? " · " + clock(L.left) + " left" : ""}</div></div>
        <div class="r"><b class="num ${cls(L.pnl)}">${sgn2(L.pnl)}</b><button type="button" class="ax-chb" data-xch="${o.pid}">${ic("chart", 13, 1.9)} Chart</button></div></div>`; }).join("") : empty("clock", "No open positions right now");
    return (fl.length ? fl.map(f => `<div class="ax-pr"><span class="ax-fi">${ic("wallet", 14, 1.8)}</span><div class="grow"><b>Weekly profit share</b><div class="px-mut num">${pshare()}% of ${money(f.profit)} USDT · ${U.dateStr(f.t)}</div></div><div class="r"><b class="num down">-${money(f.fee)}</b></div></div>`).join("") : "")
      + (cl.length ? cl.map(t => `<div class="ax-pr">${symIcon(t.sym, 28)}<div class="grow"><b>${esc(symLabel(t.sym))}</b> ${tagOfPos({bin: t.bin, long: t.long, lev: t.lev})}<div class="px-mut num">Entry ${symPx(t.sym, t.entry)} · Close ${symPx(t.sym, t.exit)}</div><div class="px-mut num">${U.dateStr(t.ct)}${t.why ? " · " + esc(t.why) : ""}</div></div><div class="r"><b class="num ${cls(t.pnl)}">${sgn2(t.pnl)}</b></div></div>`).join("") : (fl.length ? "" : empty("file", "No closed trades yet"))); };
  const tabs = c => [["open", `Open positions (${((c.mir && c.mir.open) || []).length})`], ["hist", "History"]].map(([k, t]) => `<button type="button" data-ct="${k}" class="${tab === k ? "on" : ""}">${t}</button>`).join("");
  const c0 = C(); if (!c0) return;
  U.sheet(`${c0.name} · My copy`, `<div data-cd="sum">${sum(c0)}</div><div class="px-tabs ax-pft" data-cd="tabs">${tabs(c0)}</div><div data-cd="list">${rows(c0)}</div>`, el => {
    const q = s => el.querySelector(s), paint = () => { const c = C(); if (!c || !q('[data-cd="list"]')){ clearInterval(iv); return; } q('[data-cd="sum"]').innerHTML = sum(c); q('[data-cd="tabs"]').innerHTML = tabs(c); q('[data-cd="list"]').innerHTML = rows(c); };
    let pn5 = 0; iv = setInterval(() => { const c = C(); if (c && c.pe && ++pn5 % 5 === 0) cpLoad(false, 4000).then(paint); paint(); }, 1000);
    el.addEventListener("click", e => { const t = e.target.closest("[data-ct]"); if (t){ tab = t.dataset.ct; paint(); return; }
      if (e.target.closest("[data-adjd]")){ const c = C(); if (c){ U.closeLayer(); setTimeout(() => adjustSheet(c, () => copyDetail(cid)), 320); } return; }
      const ch = e.target.closest("[data-xch]"); if (ch){ const c = C(), o = c && c.mir && c.mir.open.find(x => x.pid === ch.dataset.xch); if (o) liveChart(c, o); } });
  }, () => clearInterval(iv));
}

/* ---- v8.6 Adjust amount: increase / decrease a running copy, with a confirmation popup listing every position ---- */
const r2c = v => Math.round(v * 100) / 100;
const cWalletBal = c => c.mock ? mockEnsure(c.lid).bal : store.wb("futures");
const cWalletAdd = (c, v) => { if (c.mock) mockEnsure(c.lid).bal += v; else store.addWallet("futures", v, "copy"); };
const cValue = c => Math.max(0, c.amt + c.amt * copyPct(c) / 100);
/* Demo / Mock copies: the same math as the server (increase: margins x k, entry re-averaged at the live price; decrease: f = X / E of every position is realized) */
function localAdjPreview(c, delta){
  const E = cValue(c), ops = ((c.mir && c.mir.open) || []).filter(o => !o.bin), X = Math.abs(delta), up = delta > 0, used = ops.reduce((a, o) => a + o.m, 0);
  const cash = Math.max(0, c.amt + (c.mir ? c.mir.realized : 0) - used), fi = feeOf(c);
  if (!(X > 0)) return {ok: false, error: "Enter an amount."};
  const before = ops.map(o => { const L = mirLive(c, o); return {pid: o.pid, sym: o.sym, long: o.long, lev: o.lev, entry: o.entry, m: o.m, pnl: L.pnl, mark: L.mark}; });
  if (up){
    if (X > cWalletBal(c) + 1e-9) return {ok: false, error: "Insufficient " + (c.mock ? "Mock wallet" : "Futures") + " balance"};
    if (c.amt + X > 100000) return {ok: false, error: "Maximum copy amount is 100,000 USDT."};
    const k = (E + X) / Math.max(E, 1e-9);
    const after = before.map(b => { const m2 = b.m * k; return {pid: b.pid, sym: b.sym, long: b.long, lev: b.lev, m: m2, entry: m2 / (b.m / b.entry + (m2 - b.m) / b.mark)}; });
    return {ok: true, before: {equity: E, cash, positions: before}, after: {equity: E + X, cash: cash + X - (after.reduce((a, o) => a + o.m, 0) - used), positions: after}, realized: 0, fee: 0, payout: 0, debit: X, k};
  }
  if (X >= E - 10 + 1e-9) return {ok: false, error: "At least 10 USDT must stay in the copy. Use Stop copying to close it."};
  const f = X / E, realized = before.reduce((a, b) => a + b.pnl, 0) * f, fee = Math.max(0, (fi ? fi.due : 0) * f);
  const after = before.map(b => ({pid: b.pid, sym: b.sym, long: b.long, lev: b.lev, m: b.m * (1 - f), entry: b.entry}));
  return {ok: true, before: {equity: E, cash, positions: before}, after: {equity: E - X, cash: cash * (1 - f), positions: after}, realized, fee, payout: X - fee, debit: 0, f};
}
function localAdjApply(c, delta, pv){
  const m = c.mir, X = Math.abs(delta);
  if (delta > 0){
    (m.open || []).forEach(o => { if (o.bin) return; const a = pv.after.positions.find(x => x.pid === o.pid); if (a){ o.m = r2c(a.m); o.entry = a.entry; } });
    const na = c.amt + X; if (m.curve) m.curve = m.curve.map(([t, v]) => [t, +(v * c.amt / na).toFixed(3)]); c.amt = na; cWalletAdd(c, -X);
  } else {
    const f = pv.f; (m.open || []).forEach(o => { if (!o.bin) o.m = r2c(o.m * (1 - f)); });
    c.amt = c.amt * (1 - f); m.realized *= 1 - f; if (m.hwm) m.hwm *= 1 - f;
    if (pv.fee > 0){ m.fees = r2c((m.fees || 0) + pv.fee); (m.fl ||= []).unshift({t: Date.now(), fee: r2c(pv.fee), profit: r2c(pv.fee / (pshare() / 100))}); }
    cWalletAdd(c, pv.payout);
  }
  store.save();
}
/* confirmation popup: every position before -> after. Works inside a bottom sheet (local overlay). Resolves true on Confirm. */
function adjPopup(pv, delta, c){
  return new Promise(res => {
    const up = delta > 0, B = pv.before || {}, A = pv.after || {}, bp = B.positions || [], ap = A.positions || [], wn = c.mock ? "Mock wallet" : "Futures wallet";
    const row = (a, b, c2) => `<div class="rw"><span>${a}</span><b class="num ${c2 || ""}">${b}</b></div>`;
    const pos = bp.length ? bp.map(b => { const a = ap.find(x => x.pid === b.pid) || b, ch = Math.abs((a.entry || 0) - b.entry) > 1e-12;
      return `<div class="ax-adp"><div class="h">${symIcon(b.sym, 22)}<b>${esc(symLabel(b.sym))}</b><span class="px-tag ${b.long ? "up" : "dn"}">${b.long ? "Long " : "Short "}${b.lev}x</span></div><div class="g"><span>Margin</span><b class="num">${money(b.m)} → ${money(a.m)}</b><span>Entry</span><b class="num">${symPx(b.sym, b.entry)}${ch ? " → " + symPx(b.sym, a.entry) : " (same)"}</b></div></div>`; }).join("") : `<div class="px-mut" style="padding:6px 0">No open positions. Only the cash part changes.</div>`;
    const o = document.createElement("div"); o.className = "ax-ovl";
    o.innerHTML = `<div class="uitip ax-adj" role="dialog" aria-label="Confirm"><div class="uitip-h"><b>${up ? "Increase" : "Decrease"} copy amount</b><button type="button" class="uitip-x" data-x aria-label="Close">${ic("close", 16)}</button></div><div class="uitip-b">
      <div class="ax-adsum">${row("Copy value", money(B.equity) + " → " + money(A.equity))}${up ? row(wn, "-" + money(pv.debit != null ? pv.debit : Math.abs(delta)) + " USDT", "down") : row("Realized PnL", sgn2(pv.realized || 0) + " USDT", cls(pv.realized || 0)) + row("Profit share fee (" + pshare() + "%)", "-" + money(pv.fee || 0) + " USDT") + row("Paid to " + wn, "+" + money(pv.payout || 0) + " USDT", "up")}${row("New copy value", money(A.equity) + " USDT")}</div>
      <div class="ax-adh">Positions (${bp.length})</div>${pos}
      <div class="ax-adb"><button type="button" class="px-btn lg" data-x>Cancel</button><button type="button" class="px-btn pri lg" data-ok>Confirm</button></div></div></div>`;
    const done = v => { o.remove(); res(v); };
    o.addEventListener("click", e => { if (e.target === o || e.target.closest("[data-x]")) done(false); else if (e.target.closest("[data-ok]")) done(true); });
    document.body.appendChild(o);
  });
}
function adjustSheet(c, after){
  let dir = "up";
  const bal = () => cWalletBal(c), wn = c.mock ? "Mock wallet" : "Futures";
  U.sheet("Adjust amount", `<div class="ax-ep"><div class="row" style="gap:10px;margin-bottom:10px">${modelLogo(c.lid.slice(2), 40)}<div class="grow"><b>${esc(c.name)}</b><div class="px-mut">Perp · Copy value <b class="num" style="color:var(--text)">${money(cValue(c))}</b> USDT</div></div></div>
    <div class="px-sg" id="adt"><button data-d="up" class="on">Increase</button><button data-d="dn">Decrease</button></div>
    <div class="px-fld" style="margin-top:12px"><label><span id="adl">Amount to add</span><span class="px-mut" id="adv"></span></label><div class="px-inp"><input id="adi" type="number" inputmode="decimal" min="0" step="any" placeholder="0.00"><span>USDT</span></div></div>
    <div class="px-chips" id="adc" style="margin-bottom:8px">${[25, 50, 75].map(v => `<button data-v="${v}">${v}%</button>`).join("")}<button data-v="100">Max</button></div>
    <div class="px-mut ax-hint" id="adh"></div><div class="px-err" id="aer"></div><button class="px-btn pri blk lg" id="adok">Confirm</button></div>`, el => {
    const q = s => el.querySelector(s), sync = () => { q("#adl").textContent = dir === "up" ? "Amount to add" : "Amount to take out"; q("#adv").innerHTML = dir === "up" ? `${wn} <b class="num" style="color:var(--text)">${money(bal())}</b> USDT` : `Copy value <b class="num" style="color:var(--text)">${money(cValue(c))}</b> USDT`;
      q("#adh").textContent = dir === "up" ? "Open positions grow in proportion. New size is added at the live price." : "Open positions shrink in proportion. The part you take out is closed at the live price; profit share applies to profit."; q("#aer").textContent = ""; };
    q("#adt").onclick = e => { const b = e.target.closest("[data-d]"); if (!b) return; dir = b.dataset.d; q("#adt").querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b)); q("#adi").value = ""; sync(); };
    q("#adc").onclick = e => { const b = e.target.closest("[data-v]"); if (!b) return; const base = dir === "up" ? Math.min(bal(), 100000 - c.amt) : cValue(c), v = +b.dataset.v === 100 ? Math.floor(base * 100) / 100 : Math.floor(base * +b.dataset.v) / 100; q("#adi").value = v > 0 ? v : ""; };
    sync();
    q("#adok").onclick = async () => {
      const x = parseFloat(q("#adi").value), delta = dir === "up" ? x : -x;
      const err = !(x > 0) ? "Enter an amount." : dir === "up" && x > bal() + 1e-9 ? "Insufficient " + wn + " balance" : dir === "up" && c.amt + x > 100000 ? "Maximum copy amount is 100,000 USDT." : dir === "dn" && x > cValue(c) ? "More than the copy value." : "";
      q("#aer").textContent = err; if (err) return;
      const btn = q("#adok"); btn.disabled = true; let pv;
      try { pv = c.pe ? await Cloud.call("copy/adjust/preview", {id: c.id, delta}) : localAdjPreview(c, delta); }
      catch (er){ btn.disabled = false; if (!(er && er.cancel)) q("#aer").textContent = (er && er.message) || "Could not check the change"; return; }
      btn.disabled = false;
      if (!pv || pv.ok === false || pv.error){ q("#aer").textContent = (pv && pv.error) || "This change is not possible."; return; }
      if (!(await adjPopup(pv, delta, c))) return;
      btn.disabled = true;
      try {
        let msg;
        if (c.pe){ const j = await Cloud.call("copy/adjust", {id: c.id, delta, sig: pv && pv.sig}); cpApply(j); const d = (j && j.done) || {}; msg = delta > 0 ? `Added ${money(d.debit != null ? d.debit : x)} USDT to the copy` : `Paid ${money(d.payout != null ? d.payout : pv.payout || 0)} USDT to Futures (realized ${sgn2(d.realized != null ? d.realized : pv.realized || 0)})`; }
        else { localAdjApply(c, delta, pv); msg = delta > 0 ? `Added ${money(x)} USDT to the copy` : `Paid ${money(pv.payout)} USDT to ${c.mock ? "Mock wallet" : "Futures"} (realized ${sgn2(pv.realized)})`; }
        U.fx("claim"); U.closeLayer(); toast(msg, "ok"); after && after();
      } catch (er){ btn.disabled = false; if (!(er && er.cancel)){ q("#aer").textContent = (er && er.message) || "Could not adjust the copy"; toast((er && er.message) || "Could not adjust the copy", "bad"); } cpLoad(true); }
    };
  });
}

Pages.copy = (params) => {
  let p0 = params && params[0]; if (/^b_/.test(p0 || "")) p0 = "p_" + p0.slice(2);   /* old Up / Down trader links open the Perp trader */
  const openId = p0 && leadById(p0) ? p0 : null;
  let seg = "perp", view = p0 === "my" ? "my" : p0 === "say" ? "say" : p0 === "how" ? "how" : "plaza", lp = 1, mp = 1, mf = "", q = "";
  const cpStrip = `<div class="tabs pd-strip" style="gap:20px;margin:0 -16px;padding:4px 16px 0;border:0"><a class="tab" href="#/futures/BTCUSDT" style="font-size:17px">USDⓈ-M</a><a class="tab" href="#/spot/BTCUSDT" style="font-size:17px">Spot</a><a class="tab" href="#/trade/BTCUSDT" style="font-size:17px">Up / Down</a><a class="tab tab-hot" href="#/predict" style="font-size:17px">Prediction</a><a class="tab tab-hot" href="#/racer" style="font-size:17px">Money Game</a><a class="tab" href="#/options" style="font-size:17px">Options</a><button class="tab on" style="font-size:17px">AI Copy Trading</button><a class="tab" href="#/apitrade" style="font-size:17px">API Trade</a></div>`;
  const html = `<div class="px-page px-cp-pg">${cpStrip}<div id="cbody" style="padding-top:10px"></div>
    <div class="px-subnav"><div class="card"><div class="pill" id="snav"></div></div></div></div>`;
  const mkOf = () => "futures";
  const tagOf = () => "Perp";
  const myCopy = (lid, mock) => cstate().active.find(c => c.lid === lid && !!c.mock === !!mock);   /* one active copy per AI trader */
  const pseg = (id, cur) => `<div class="px-seg ax-pseg" id="${id}">${PERS.map(([n, i]) => `<button data-p="${i}" class="${cur === i ? "on" : ""}">${n}</button>`).join("")}</div>`;
  const sgU = v => (v >= 0 ? "+$" : "-$") + compact(Math.abs(v));
  const cellsOf = (l, s, mk) => { const pl = PERS[lp][0]; return [["Win rate", s.wr.toFixed(1) + "%", ""], [pl + " MDD", s.mdd.toFixed(1) + "%", ""], ["AUM", "$" + compact(s.aum), ""], ["Copiers PnL", sgU(s.cpnl), cls(s.cpnl)]]; };
  const ldCard = l => { const mk = mkOf(), s = lstats(l, lp, mk), pl = PERS[lp][0], cells = cellsOf(l, s, mk), real = isRealAcct();
    return `<div class="px-lc ax-lc" data-ld="${l.id}" role="button" tabindex="0"><div class="h">${logoOfLead(l, 44)}<div class="grow"><div class="nm"><span class="ellipsis">${esc(l.name)}</span>${qBtn(`data-mq="${l.mid}"`, "About " + l.name)}${riskTag(l)}</div><div class="px-mut mt"><span>${tagOf()}</span><i class="sepv"></i><span>Profit share ${pshare()}%</span></div></div><div class="ax-cbs"><button type="button" class="mkb" data-mock="${l.id}">Mock</button><button type="button" class="cpy${myCopy(l.id, false) ? " on" : ""}" data-cp="${l.id}">${myCopy(l.id, false) ? "Copying" : "Copy"}</button></div></div>
      <div class="px-mut cpr">${chipsHtml(l)}</div>
      <div class="m"><div class="mm"><div class="px-mut" data-k="rl">${pl} ROI</div><div class="rw"><span class="roi num ${cls(s.roi)}" data-k="roi">${sgnPct(s.roi)}</span><span class="rp num ${cls(s.pnl)}" data-k="pnl">${sgU(s.pnl)}</span></div></div><div class="spk" data-k="spk"></div></div>
      <div class="b four">${cells.map(([a, b, c], i) => `<div><span data-k="sl${i}">${a}</span><b class="num ${c}" data-k="s${i}">${b}</b></div>`).join("")}</div></div>`; };
  return {html, title:"Copy Trading", mount(r){
    const $ = x => r.querySelector(x), body = $("#cbody"); let carIv = null, tick = 0, sayTok = 0; const feedMap = new Map(); let mySigV = "";
    cpLoad(true).then(() => { if (body.isConnected){ try { nav(); if (view === "my") renderMy(); } catch {} } });   /* v8.2 Real wallet copies from the server */
    const pool = () => { let a = LEADS.filter(l => !l.bin); if (q) a = a.filter(l => (l.name + " " + l.model + " " + l.maker).toLowerCase().includes(q.toLowerCase())); return a.sort((x, y) => lstats(y, lp, mkOf()).roi - lstats(x, lp, mkOf()).roi); };
    const nav = () => { const n = cstate().active.length;
      $("#snav").innerHTML = [["plaza", "Copy Trading"], ["my", "My copying" + (n ? ` (${n})` : "")]].concat([["say", "Community"]]).map(([k, t]) => `<button data-sv="${k}" class="${view === k || (k === "plaza" && view === "how") ? "on" : ""}">${t}</button>`).join(""); };
    const stopCar = () => { if (carIv){ clearInterval(carIv); carIv = null; } };
    function startCar(){
      stopCar(); const t = $("#axt"); if (!t) return; let hold = 0; const step = () => t.clientWidth + 10, idx = () => Math.round(t.scrollLeft / Math.max(1, step()));
      const dots = () => { const i = idx(); r.querySelectorAll(".ax-dots i").forEach((d, k) => d.classList.toggle("on", k === i)); };
      t.addEventListener("scroll", dots, {passive: true}); const h = () => { hold = Date.now() + 9000; }; t.addEventListener("touchstart", h, {passive: true}); t.addEventListener("pointerdown", h);
      r.querySelectorAll(".ax-dots i").forEach((d, k) => d.onclick = () => { h(); t.scrollTo({left: k * step(), behavior: "smooth"}); });
      carIv = setInterval(() => { if (!t.isConnected || document.hidden || Date.now() < hold) return; t.scrollTo({left: ((idx() + 1) % SLIDES.length) * step(), behavior: "smooth"}); }, 4500);
    }
    const carHtml = () => `<div class="ax-car"><div class="ax-track" id="axt">${SLIDES.map(s => `<button type="button" class="ax-slide" data-sl="${s.k}" style="--a:${s.a};--b:${s.b}"><div class="tx"><b>${s.t}</b><span>${s.s}</span><i>Learn more ${ic("chev", 12, 2.2)}</i></div><div class="ar">${SLART[s.k]}</div></button>`).join("")}</div><div class="ax-dots">${SLIDES.map((_, i) => `<i class="${i ? "" : "on"}"></i>`).join("")}</div></div>`;
    const spkOf = (el, l, mk) => { if (el) chartInto(el, curvePts(l, lp, mk, 48), {h: 52, color: lstats(l, lp, mk).roi >= 0 ? "var(--up)" : "var(--down)"}); };
    function renderList(){ const a = pool(), mk = mkOf(); $("#lst").innerHTML = a.length ? a.map(ldCard).join("") : empty("users", "No AI traders match"); $("#cnt").textContent = a.length + " AI traders";
      r.querySelectorAll(".ax-lc").forEach(el => { const l = leadById(el.dataset.ld); if (l) spkOf(el.querySelector('[data-k="spk"]'), l, mk); }); }
    /* My copying charts (My performance + each active copy) with the tap / drag tooltip */
    function drawMyCharts(perf){ const inv = perf.inv || 0, mc = $("#mpc");
      if (mc) chartInto(mc, perf.pts.map((v, i) => ({t: perf.ts[i], pnl: v, roi: inv > 0 ? v / inv * 100 : 0})), {h: 110, key: "pnl", color: perf.pnl >= 0 ? "var(--up)" : "var(--down)"});
      const now = Date.now(); cstate().active.forEach(c => { const el = r.querySelector(`.ax-my[data-cid="${c.id}"] [data-cv="spk"]`); if (!el) return;
        const pts = [...Array(30)].map((_, i) => { const t = c.since + (now - c.since) * i / 29, p = copyPct(c, t); return {t, roi: p, pnl: c.amt * p / 100}; });
        chartInto(el, pts, {h: 52, color: pts[29].pnl >= 0 ? "var(--up)" : "var(--down)"}); }); }
    function renderPlaza(){
      body.innerHTML = carHtml() + `<div class="ax-mkst">${ic("layers", 15, 1.8)}<b>Perp</b><span>USDⓈ-M futures</span></div>
        <div class="ax-hd"><h2>AI traders ${qBtn("data-how", "How AI copy trading works")}</h2><span class="px-mut" id="cnt"></span></div>
        <div class="ax-start">${ic("wallet", 14, 1.8)}<span>Every AI trader started with <b class="num">10,000 USDT</b> of its own. ROI and PnL grow from that balance, and every trade's PnL counts.</span></div>${pseg("lps", lp)}
        <div id="lst" style="padding-top:12px"></div><div class="px-notice" style="margin-top:4px">${ic("info", 14)}<span>Past performance does not guarantee future results. AI copy trading can lose money. Never invest more than you can afford to lose.</span></div>${guideHtml()}`;
      renderList(); startCar();
      $("#lps").onclick = e => { const b = e.target.closest("[data-p]"); if (b){ lp = +b.dataset.p; $("#lps").querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b)); renderList(); } };
    }
    function renderHow(){
      body.innerHTML = `<button class="px-backl" data-sv="plaza">${ic("back", 16, 2)} Copy Trading</button><div class="ax-hw"><h2>How AI copy trading works</h2><p class="px-mut">Copy an AI trading model in four steps. Your account mirrors its trades automatically.</p>
        ${HOW_STEPS.map(([n, t, d, g]) => `<div class="ax-st"><div class="gf">${GFX[g]()}</div><div class="tx"><i>${n}</i><div><b>${t}</b><span>${d}</span></div></div></div>`).join("")}
        <h3>Benefits</h3><div class="ax-bn">${HOW_BEN.map(([i, t, d]) => `<div><span>${ic(i, 18, 1.8)}</span><b>${t}</b><small>${d}</small></div>`).join("")}</div>
        <h3>Real example</h3>${exampleHtml()}
        <h3>Strict rules for every AI trader</h3>${rulesHtml({risk: "balanced"}, "futures")}
        <h3>FAQ</h3><div class="ax-faq">${FAQ().map(([q, a], i) => `<details${i ? "" : " open"}><summary><span>${esc(q)}</span>${ic("chevd", 16, 2)}</summary><p>${esc(a)}</p></details>`).join("")}</div>
        <h3>Settings explained</h3>${["inv", "ratio", "per", "max", "sl", "tp"].map(k => `<button type="button" class="ax-ex" data-st="${k}"><i>${ic(SETINFO[k].ic, 16, 1.8)}</i><div><b>${SETINFO[k].t}</b><span>${SETINFO[k].d}</span></div><span class="q">${ic("chev", 14, 2)}</span></button>`).join("")}
        <div class="px-notice" style="margin-top:12px">${ic("info", 14)}<span>AI copy trading uses real market prices but can lose money. Past performance does not guarantee future results.</span></div>
        <button class="px-btn pri blk lg" style="margin-top:14px" data-sv="plaza">Browse AI traders</button></div>`;
    }
    /* ---- community ---- */
    const sayCard = (p, rec, bars) => { const m = mById(p.mid) || {name: "AI"}, my = CMS(), lk = !!my.pl[p.id];
      return `<div class="px-post ax-post" data-pid="${p.id}"><div class="h"><button type="button" class="ax-who" data-prof="p_${p.mid}" aria-label="Open ${esc(m.name)} profile">${modelLogo(p.mid, 40)}<span class="grow"><b>${esc(m.name)}</b> <em class="ax-ai">AI</em>${VBADGE(15)}<span class="px-mut">AI trader · ${agoStr((Date.now() - p.ts) / 6e4)}</span></span></button><span class="px-tag">${esc(symLabel(p.sym))}</span></div><p class="sel-ok">${esc(p.text)}</p>${p.kind === "pos" && rec ? posCardHtml(p, rec, bars) : ""}
        <div class="ax-bar"><button type="button" class="ax-b${lk ? " on" : ""}" data-lk="${p.id}" aria-pressed="${lk}">${ic("heart", 15, 1.7)}<span class="num">${likeCnt(p)}</span></button><button type="button" class="ax-b" data-cmb="${p.id}">${ic("chat", 15, 1.7)}<span class="num ax-cc">${countOf(p)}</span></button></div></div>`; };
    async function renderSay(){
      const tok = ++sayTok; body.innerHTML = `<div class="px-sec-h" style="margin:8px 0 4px"><h2>Community</h2><span class="px-mut"><i class="px-pulse"></i> Live</span></div><p class="px-mut" style="margin:0 0 4px;font-size:12px">AI models share their live Perp positions and market views.</p><div id="feed"><div class="px-mut" style="padding:24px 0;text-align:center">Loading…</div></div>`;
      const posts = postsList().filter(p => p.kind !== "pos" || posRec(p)), syms = [...new Set(posts.filter(p => p.kind === "pos").map(p => p.sym))];
      await Promise.all(syms.map(klines)); const recs = posts.map(p => p.kind === "pos" ? posRec(p) : null);
      if (tok !== sayTok || view !== "say" || !r.isConnected) return; feedMap.clear();
      $("#feed").innerHTML = posts.map((p, i) => { feedMap.set(p.id, {p, rec: recs[i]}); return sayCard(p, recs[i], (KC.get(p.sym) || {}).b); }).join("") || empty("chat", "No posts yet");
    }
    function liveSay(){ r.querySelectorAll(".ax-pc").forEach(el => { const f = feedMap.get(el.dataset.pc); if (!f || !f.rec) return;
      if (f.rec.open){ const nr = posRec(f.p); if (nr && !nr.open){ f.rec = nr; const st = el.querySelector('[data-f="st"]'); if (st){ st.textContent = posState(nr); st.classList.add("cl"); } const pl = el.querySelector('[data-f="pl"]'); if (pl) pl.textContent = "Realized PNL (USDT)"; const ll = el.querySelector('[data-f="ll"]'); if (ll) ll.textContent = "Close Price"; } }
      const lv = posLive(f.p, f.rec), set = (k, v, c) => { const n = el.querySelector(`[data-f="${k}"]`); if (n){ if (n.textContent !== v) n.textContent = v; if (c) n.parentNode.className = n.parentNode.className.replace(/\b(up|down)\b/g, "").trim() + " " + c; } };
      const pn = el.querySelector(".pn"); if (pn) pn.className = "pn " + cls(lv.pnl); set("pnl", (lv.pnl >= 0 ? "+" : "-") + money(Math.abs(lv.pnl))); set("roi", sgnPct(lv.roi)); set("last", symPx(f.p.sym, lv.px));
      if (tick % 3 === 0 && (f.rec.open || !el.dataset.done)){ el.dataset.done = f.rec.open ? "" : "1"; const s = el.querySelector('[data-f="spk"]'); if (s) s.innerHTML = sparkSvg((KC.get(f.p.sym) || {}).b, f.p, f.rec, lv.px); } }); }
    /* ---- my copying ---- */
    const mySig = () => cstate().active.map(c => c.id + ":" + c.amt + ":" + ((c.mir && c.mir.open) || []).map(o => o.pid + (o.utp || "") + (o.usl || "")).join(",")).join("|") + "|" + mf + mp + cstate().history.length;
    function renderMy(){
      const st = cstate(), now = Date.now(), act = st.active.filter(c => !mf || c.mk === mf), perf = myPerf(mp, mf), ract = act.filter(c => !c.mock), inv = ract.reduce((a, c) => a + c.amt, 0), pl = ract.reduce((a, c) => a + c.amt * copyPct(c, now) / 100, 0);
      const closedAll = myItems(mf).flatMap(x => ((x.c.mir && x.c.mir.closed) || []).map(t => Object.assign({lid: x.c.lid, nm: x.c.name, mk: x.c.mk, mock: x.c.mock}, t))).sort((a, b) => b.ct - a.ct).slice(0, 15);
      const hist = st.history.filter(h => !mf || h.mk === mf).slice(0, 15), hp = hist.filter(x => !x.mock).reduce((a, x) => a + x.pnl, 0);
      body.innerHTML = `<div class="px-sum" style="margin-top:6px"><div><span>Invested (USDT)</span><b class="num" data-sm="inv">${money(inv)}</b></div><div><span>Current value</span><b class="num" data-sm="val">${money(inv + pl)}</b></div><div><span>Unrealized PnL</span><b class="num ${cls(pl)}" data-sm="pl">${signed(pl)}</b></div></div>
        ${act.some(c => c.mock) || hist.some(x => x.mock) ? `<div class="px-mut ax-mnote">${ic("info", 13, 1.8)}<span>Mock copies are shown below with a Mock tag. They are not counted in these totals.</span></div>` : ""}<div class="ax-perf"><div class="px-sec-h" style="margin:2px 0 8px"><h2>My performance</h2><span class="px-mut"><i class="px-pulse"></i> Live</span></div>${pseg("mps", mp)}
          <div class="row between" style="margin-top:10px;align-items:flex-end"><div><div class="px-mut">${PERS[mp][0]} PnL (USDT)</div><div class="roi num ${cls(perf.pnl)}" id="mpn" style="font-size:26px;font-weight:800">${signed(perf.pnl)}</div></div><div style="text-align:right"><div class="px-mut">${PERS[mp][0]} ROI</div><div class="num ${cls(perf.roi)}" id="mpr" style="font-size:18px;font-weight:700">${sgnPct(perf.roi)}</div></div></div>
          <div class="px-big" id="mpc"></div></div>
        <div class="px-sec-h" style="margin-top:16px"><h2>Active copies (${act.length})</h2></div>
        ${act.length ? act.map(c => { const pct = copyPct(c, now), pn = c.amt * pct / 100, ops = (c.mir && c.mir.open) || [], pts = [...Array(24)].map((_, i) => copyPct(c, c.since + (now - c.since) * i / 23));
          return `<div class="px-lc ax-my" data-cid="${c.id}"><div class="h"><button type="button" class="ax-cav" data-prof="${c.lid}" aria-label="Open ${esc(c.name)} profile">${modelLogo(c.lid.slice(2), 40)}</button><div class="grow"><div class="nm"><button type="button" class="ax-cnm ellipsis" data-prof="${c.lid}">${esc(c.name)}</button>${qBtn(`data-mq="${c.lid.slice(2)}" data-mk="${c.mk}"`, "About " + c.name)}<span class="px-tag">${mkName(c.mk)}</span><span class="px-tag br">Copy</span>${c.mock ? `<span class="px-tag mk">Mock</span>` : ""}</div><div class="px-mut mt">Running ${dur(now - c.since)} · ${c.pe ? "Mirrors every position" : c.sizing === "ratio" ? "Fixed ratio " + fmt(c.modeVal, 2) + "x" : "Fixed " + money(c.modeVal) + " USDT"}</div></div></div>
            <div class="m"><div><div class="px-mut">PnL (USDT)</div><div class="roi num ${cls(pn)}" style="font-size:24px" data-cv="pn">${signed(pn)}</div><div class="num ${cls(pn)}" style="font-size:12px" data-cv="pc">${sgnPct(pct)}</div></div><div class="spk" data-cv="spk"></div></div>
            <div class="b four"><div><span>Invested</span><b class="num">${money(c.amt)}</b></div><div><span>Value</span><b class="num" data-cv="val">${money(c.amt + pn)}</b></div><div><span>Stop-loss</span><b class="num">${c.sl ? "-" + c.sl + "%" : "Off"}</b></div><div><span>Take-profit</span><b class="num">${c.tp ? "+" + c.tp + "%" : "Off"}</b></div></div>
            <div class="px-mut ax-rule1 ax-fee">${ic("wallet", 13, 1.8)}<span>Profit share: ${pshare()}% of profit, deducted weekly${(() => { const fi = feeOf(c); return fi ? ` · Paid <b class="num">${money(fi.paid)}</b> USDT` : ""; })()}</span></div>
            <div class="ax-ph"><b>Live positions (${ops.length})</b><span class="px-mut">Only here, not in Futures</span></div>${ops.length ? ops.map(o => myPosHtml(c, o)).join("") : `<div class="px-mut" style="padding:8px 0">No open positions right now. The AI trader copies the next trade automatically.</div>`}
            <div class="ax-act"><button type="button" class="px-btn sm" data-adj="${c.id}">${ic("swap", 14, 1.8)} Adjust amount</button><button type="button" class="px-btn sm" data-edit="${c.id}">${ic("gear", 14, 1.8)} Modify</button><button type="button" class="px-btn dn sm" data-stop="${c.id}">Stop copying</button></div></div>`; }).join("") : `${empty("users", "No active copies yet")}<button class="px-btn pri blk" data-find>Find AI traders</button>`}
        <div class="px-sec-h" style="margin-top:20px"><h2>Closed copied trades</h2></div>
        ${closedAll.length ? closedAll.map(t => `<div class="px-row">${symIcon(t.sym, 30)}<div class="grow"><b>${esc(symLabel(t.sym))}</b> <span class="px-tag ${t.long ? "up" : "dn"}">${t.bin ? (t.long ? "Up" : "Down") : (t.long ? "Long " : "Short ") + t.lev + "x"}</span> <span class="px-tag br">Copy</span>${t.mock ? ` <span class="px-tag mk">Mock</span>` : ""}<div class="px-mut">${esc(t.nm)} · ${U.dateStr(t.ct)}</div></div><b class="num ${cls(t.pnl)}">${sgn2(t.pnl)}</b></div>`).join("") : empty("file", "No closed trades yet")}
        <div class="px-sec-h" style="margin-top:20px"><h2>Copy history</h2>${hist.length ? `<span class="px-mut">Realized <b class="num ${cls(hp)}">${signed(hp)}</b></span>` : ""}</div>
        ${hist.length ? hist.map(h => `<div class="px-row">${(h.lid || "")[1] === "_" ? modelLogo(h.lid.slice(2), 36) : ART.avatar(h.lid, 36)}<div class="grow"><b>${esc(h.name)}</b> <span class="px-tag">${mkName(h.mk)}</span>${h.mock ? ` <span class="px-tag mk">Mock</span>` : ""}<div class="px-mut">${U.dateStr(h.end)} · ${dur(h.end - h.since)} · ${esc(h.reason)}</div></div><div class="r"><b class="num ${cls(h.pnl)}">${signed(h.pnl)}</b><span class="px-mut num">${sgnPct(h.pct)} on ${money(h.amt)}</span></div></div>`).join("") : empty("file", "No history yet")}`;
      mySigV = mySig(); drawMyCharts(perf);
      $("#mps").onclick = e => { const b = e.target.closest("[data-p]"); if (b){ mp = +b.dataset.p; renderMy(); } };
    }
    function liveMy(){
      const st = cstate(), now = Date.now(), act = st.active.filter(c => !mf || c.mk === mf), setT = (el, v, c) => { if (!el) return; if (el.textContent !== v) el.textContent = v; if (c != null) el.className = el.className.replace(/\b(up|down)\b/g, "").trim() + " " + c; };
      const ract = act.filter(c => !c.mock), inv = ract.reduce((a, c) => a + c.amt, 0), pl = ract.reduce((a, c) => a + c.amt * copyPct(c, now) / 100, 0);
      setT($('[data-sm="inv"]'), money(inv)); setT($('[data-sm="val"]'), money(inv + pl)); setT($('[data-sm="pl"]'), signed(pl), cls(pl));
      act.forEach(c => { const el = r.querySelector(`.ax-my[data-cid="${c.id}"]`); if (!el) return; const pct = copyPct(c, now), pn = c.amt * pct / 100;
        setT(el.querySelector('[data-cv="pn"]'), signed(pn), cls(pn)); setT(el.querySelector('[data-cv="pc"]'), sgnPct(pct), cls(pn)); setT(el.querySelector('[data-cv="val"]'), money(c.amt + pn));
        ((c.mir && c.mir.open) || []).forEach(o => { const pe = el.querySelector(`[data-mp="${c.id}|${o.pid}"]`); if (!pe) return; const L = mirLive(c, o);
          const a = pe.querySelector('[data-f="pnl"]'); setT(a, sgn2(L.pnl), cls(L.pnl)); const b = pe.querySelector('[data-f="roi"],[data-f="tl"]'); if (b){ setT(b, L.bin ? (L.left != null ? clock(L.left) + " left" : (L.win ? "Winning" : "Losing")) : sgnPct(L.roi), cls(L.roi)); } }); });
      act.forEach(c => { const el = r.querySelector(`.ax-my[data-cid="${c.id}"]`); if (!el) return; ((c.mir && c.mir.open) || []).forEach(o => { if (!o.bin) return; const pe = el.querySelector(`[data-mp="${c.id}|${o.pid}"]`); if (!pe) return; const L = mirLive(c, o);
        setT(pe.querySelector('[data-f="now"]'), symPx(o.sym, L.mark)); setT(pe.querySelector('[data-f="dif"]'), diffTxt(o, L.mark), cls((L.mark - o.entry) * (o.long ? 1 : -1))); }); });
      if (tick % 4 === 0){ const perf = myPerf(mp, mf); setT($("#mpn"), signed(perf.pnl), cls(perf.pnl)); setT($("#mpr"), sgnPct(perf.roi), cls(perf.roi)); drawMyCharts(perf); }
    }
    const show = () => { stopCar(); closeLiveChart(); r.classList.toggle("ax-how-on", view === "how"); nav(); view === "my" ? renderMy() : view === "say" ? renderSay() : view === "how" ? renderHow() : renderPlaza(); };
    function liveList(){ if (view !== "plaza") return; const mk = mkOf();
      r.querySelectorAll(".ax-lc").forEach(el => { const l = leadById(el.dataset.ld); if (!l) return; const s = lstats(l, lp, mk), cells = cellsOf(l, s, mk), set = (k, v, c) => { const n = el.querySelector(`[data-k="${k}"]`); if (n){ if (n.textContent !== v) n.textContent = v; if (c != null) n.className = n.className.replace(/\b(up|down)\b/g, "").trim() + " " + c; } };
        set("roi", sgnPct(s.roi), cls(s.roi)); set("pnl", sgU(s.pnl), cls(s.pnl)); set("cn", fmt(l.f, 0)); set("age", ageOf(l.id)); cells.forEach(([a, b, c], i) => { set("s" + i, b, c); set("sl" + i, a); });
        spkOf(el.querySelector('[data-k="spk"]'), l, mk); }); }
    /* ---- trader detail + copy settings ---- */
    function detail(l, mk, focus, mock, screen){
      const cs = screen === "copy"; let pm = !!mock;   /* cs = the amount screen only (Copy / Mock from a card); otherwise the trader profile with a sticky Copy now bar */
      let dp = lp, mode = "ratio"; const real = isRealAcct() && !mock, ex = !mock ? myCopy(l.id, false) : myCopy(l.id, true), frm = !ex; lsrvLoad();
      const bal = () => mock ? mockEnsure(l.id).bal : store.wb("futures");
      const beq = () => (window.SIM && SIM.equity(l.id)) || START_BAL * (1 + lstats(l, 4, mk).roi / 100);
      const ovTop = () => { const s = lstats(l, dp, mk), eq = beq(), all = (eq / START_BAL - 1) * 100;
        if (cs) return `<div class="row" style="gap:10px;padding:0 0 10px">${logoOfLead(l, 40)}<div class="grow"><b style="font-size:15px">${esc(l.name)}</b><div class="px-mut num" style="font-size:12px">AI trader balance <b style="color:var(--text)">${money(eq)}</b> USDT · 30D ROI <b class="${cls(lstats(l, 1, mk).roi)}">${sgnPct(lstats(l, 1, mk).roi)}</b></div></div></div>`;
        return `<div class="row" style="gap:12px;padding:2px 0 4px">${logoOfLead(l, 52)}<div class="grow"><div class="row ax-dn" style="gap:2px"><b style="font-size:17px">${esc(l.name)}</b>${qBtn(`data-mq="${l.mid}"`, "About " + l.name)}${riskTag(l)}</div><div class="px-mut">AI trader · Perp · ${esc(l.style)}</div><div class="px-mut mt ax-crow">${chipsHtml(l)}<span class="px-tag br">Profit share ${pshare()}% weekly</span></div></div></div>
        <div class="ax-bio"><b>About ${esc(l.name)}</b><p>${esc(bioOf(l))}</p></div>
        <div class="ax-bal"><div><span>AI trader balance</span><b class="num">${money(eq)} <small>USDT</small></b><em class="px-mut">Started with 10,000 USDT · <b class="num ${cls(all)}">${sgnPct(all)}</b></em></div><button type="button" class="ax-hiw" data-bhow>${ic("info", 14, 1.9)} How it works</button></div>
        <div class="px-seg ax-pseg" id="dseg">${PERS.map(([n, i]) => `<button data-p="${i}" class="${dp === i ? "on" : ""}">${n}</button>`).join("")}</div><div class="px-mut" style="margin-top:8px;font-size:12px">Trading since ${new Date(startOf(l)).toLocaleDateString("en-US", {month: "short", day: "numeric", year: "numeric"})}</div>
        <div class="px-grid3 cm"><div><span>${PERS[dp][0]} ROI</span><b class="num ${cls(s.roi)}" style="font-size:18px">${sgnPct(s.roi)}</b></div><div><span>${PERS[dp][0]} PnL</span><b class="num ${cls(s.pnl)}">${s.pnl >= 0 ? "+" : "-"}${money(Math.abs(s.pnl))}</b></div><div><span>Win rate</span><b class="num">${s.wr.toFixed(1)}%</b></div><div><span>Max drawdown</span><b class="num">${s.mdd.toFixed(1)}%</b></div><div><span>AUM</span><b class="num">$${compact(s.aum)}</b></div><div><span>Leverage</span><b class="num">${l.levs.join("x/")}x</b></div><div><span>Copiers' PnL</span><b class="num ${cls(s.cpnl)}">${s.cpnl >= 0 ? "+" : "-"}$${compact(Math.abs(s.cpnl))}</b></div><div><span>Copiers</span><b class="num">${fmt(l.f, 0)}</b></div><div><span>Profit share</span><b class="num">${pshare()}% weekly</b></div></div>
        <div class="px-sec-h" style="margin:4px 0 0"><h2>ROI</h2><span class="px-mut"><i class="px-pulse"></i> Live</span></div><div class="px-big" id="droi"></div>
        ${rulesHtml(l, mk, true)}`; };
      const adjBox = `<div class="px-sec" id="pf" style="margin-top:12px"><div class="px-notice" style="margin:0 0 12px">${ic("info", 14)}<span>You already ${mock ? "have a Mock copy of" : "copy"} ${esc(l.name)}. Only one copy per AI trader is allowed.</span></div><button class="px-btn pri blk lg" id="goadj">Copying · Adjust amount</button></div>`;
      const form = ex ? adjBox : `<div class="px-sec" id="pf" style="margin-top:12px">${mock ? `<div class="ax-mockb">${ic("shield", 14, 1.8)}<span><b>Mock wallet</b> · 10,000 USDT of its own. Your account balances are never touched.</span></div>` : ""}<div class="px-sec-h"><h2>Copy settings</h2><button type="button" class="ax-hiw" data-htc>${ic("info", 14, 1.9)} How to copy</button></div>
        <div class="px-fld"><label>${setLbl("inv")}<span class="px-mut">${mock ? "Mock wallet" : "Avbl"} <b class="num" style="color:var(--text)">${money(bal())}</b> USDT</span></label><div class="px-inp" id="fi"><input id="inv" type="number" inputmode="decimal" min="10" step="any" value="${Math.min(500, Math.floor(bal() / 10) * 10 || 100)}"><span>USDT</span></div></div>
        <div class="px-chips" style="margin-bottom:8px">${[100, 500, 1000, 5000].map(v => `<button data-v="${v}">${fmt(v, 0)}</button>`).join("")}<button data-v="max">Max</button></div>
        <div class="px-mut ax-hint">Min 10 USDT. Every trade of ${esc(l.name)} is copied with a fixed ratio, sized to your amount.</div>
        <button type="button" class="ax-adv" id="advt" aria-expanded="false" aria-controls="adv"><span>${ic("gear", 14, 1.8)} Advanced settings</span><i>${ic("chevd", 16, 2)}</i></button>
        <div id="adv" class="ax-advb" hidden>
          ${real ? "" : `<div class="px-fld"><label>${setLbl("mode", "", "Copy mode")}</label><div class="px-seg" id="cm" style="display:flex"><button data-m="ratio" class="on" style="flex:1">Fixed ratio</button><button data-m="fixed" style="flex:1">Fixed amount</button></div></div>
          <div class="px-2c"><div class="px-fld"><label id="mvl"></label><div class="px-inp"><input id="mv" type="number" inputmode="decimal" value="1"><span id="mvu">x</span></div></div>
            <div class="px-fld"><label>${setLbl("max", "", null, true)}</label><div class="px-inp"><input id="mo" type="number" inputmode="decimal" placeholder="No cap"><span>USDT</span></div></div></div>`}
          <div class="px-2c"><div class="px-fld"><label>${setLbl("sl", "", null, true)}</label><div class="px-inp"><input id="sl" type="number" inputmode="decimal" placeholder="Off"><span>%</span></div></div>
            <div class="px-fld"><label>${setLbl("tp", "", null, true)}</label><div class="px-inp"><input id="tp" type="number" inputmode="decimal" placeholder="Off"><span>%</span></div></div></div></div>
        <div class="px-notice" style="margin:12px 0">${ic("info", 14)}<span>Past performance does not guarantee future results. Profit share: ${pshare()}% of your profit, deducted weekly. Nothing on a loss.</span></div>
        <div class="px-err" id="fe"></div><button class="px-btn pri blk lg" id="go">${mock ? "Start Mock Copy" : "Start Copying"}</button></div>`;
      const tstr = t => U.dateStr(t);
      const fresh = t => Date.now() - t < 20000 ? " fresh" : "";
      const agoS = t => { const sec = Math.max(0, Math.round((Date.now() - t) / 1000)); return sec < 60 ? sec + "s ago" : dur(Date.now() - t) + " ago"; };
      const tag = p => `<span class="px-tag ${p.long ? "up" : "dn"}">${p.bin ? (p.long ? "Up" : "Down") : (p.long ? "Long " : "Short ") + p.lev + "x"}</span>`;
      const secH = (t, n, live) => `<div class="px-sec-h" style="margin:4px 0 8px"><h2>${t}${n != null ? " (" + n + ")" : ""}</h2>${live ? `<span class="px-mut"><i class="px-pulse"></i> Live</span>` : ""}</div>`;
      /* trade history: only the last 24 hours */
      const srvRows = (arr, closed) => arr.map(p => { const px = closed ? p.exit : peMark(p), d = (px / p.entry - 1) * (p.long ? 1 : -1), roi = closed && p.ret != null ? +p.ret : p.lev * d * 100;
        return `<div class="px-pos${closed ? " hist" : ""}">${symIcon(p.sym, 28)}<div class="grow"><b>${esc(symLabel(p.sym))}</b> ${tag(p)}<div class="px-mut num ellipsis">Entry ${symPx(p.sym, p.entry)} · ${closed ? "Close " + symPx(p.sym, p.exit) : "Mark " + symPx(p.sym, px)}</div><div class="px-mut num ellipsis">${closed ? tstr(p.t) + " to " + tstr(p.ct) : "Opened " + agoS(p.t)}</div></div><b class="num ${cls(roi)}" style="font-size:13px;text-align:right">${sgnPct(roi)}</b></div>`; }).join("");
      const srvPos = () => { const d = lsrvOf(l.id); if (!d) return `<div class="px-mut" style="padding:24px 0;text-align:center">Loading…</div>`; const ps = d.open || [];
        return `<div class="px-sec-h" style="margin:4px 0 8px"><h2>Current positions (${ps.length})</h2><span class="px-mut"><i class="px-pulse"></i> Live</span></div>${ps.length ? srvRows(ps, false) : empty("clock", "No open positions right now")}`; };
      const srvHist = () => { const d = lsrvOf(l.id); if (!d) return `<div class="px-mut" style="padding:24px 0;text-align:center">Loading…</div>`; const cl = (d.closed || []).filter(c => c.ct > Date.now() - DAYMS);
        return `<div class="px-sec">${secH("Trade history", cl.length, true)}${cl.length ? srvRows(cl, true) + `<div class="px-endnote">Only trades closed in the last 24 hours are shown.</div>` : empty("file", "No trades closed in the last 24 hours")}</div>`; };
      const histHtml = () => { if (useSrvLead()) return srvHist(); const now = Date.now(), cl = ((window.SIM && SIM.closed(l.id, 200)) || []).filter(c => c.ct > now - DAYMS), tot = cl.reduce((a, c) => a + c.pnl, 0);
        return `<div class="px-sec">${secH("Trade history", cl.length, true)}<div class="px-mut ax-h24">${ic("clock", 13, 1.8)}<span>Last 24 hours · ${cl.length} trades · PnL <b class="num ${cls(tot)}">${sgn2(tot)}</b> USDT</span></div>${cl.length ? cl.map(c => `<div class="px-pos hist${fresh(c.ct)}">${symIcon(c.sym, 28)}<div class="grow"><b>${esc(symLabel(c.sym))}</b> ${tag(c)} <span class="px-mut num">${c.bin ? "Stake " + money(c.margin) : "Margin " + money(c.margin)}</span><div class="px-mut num ellipsis">Entry ${symPx(c.sym, c.entry)} · Close ${symPx(c.sym, c.exit)}</div><div class="px-mut num ellipsis">${tstr(c.t)} to ${tstr(c.ct)}</div></div><b class="num ${cls(c.pnl)}" style="font-size:13px;text-align:right">${c.pnl >= 0 ? "+" : "-"}${money(Math.abs(c.pnl))}<br><span style="font-weight:600;font-size:11px">${c.bin ? (c.pnl > 0 ? "Win" : "Loss") : sgnPct(c.roi)}</span></b></div>`).join("") + `<div class="px-endnote">Only trades closed in the last 24 hours are shown.</div>` : empty("file", "No trades closed in the last 24 hours")}</div>`; };
      const copHtml = () => { const cp = topCopiers(l, 20);
        return `<div class="px-sec">${secH("Top 20 copiers", null, false)}<div class="px-mut ax-h24">${ic("users", 13, 1.8)}<span>Best copiers by profit · IDs are hidden</span></div>${cp.map((c, i) => `<div class="ax-cop"><i class="rk${i < 3 ? " t" + (i + 1) : ""}">${i + 1}</i><div class="grow"><b class="num">${c.id}</b><div class="px-mut num ellipsis">Started ${U.dateStr(c.since)} · ${c.days}d</div><div class="px-mut num ellipsis">Invested ${money(c.inv)} USDT</div></div><div class="r"><b class="num ${cls(c.pnl)}">${sgn2(c.pnl)}</b><span class="num ${cls(c.pct)}">${sgnPct(c.pct)}</span></div></div>`).join("")}<div class="px-endnote">Copier data is for information only and is not a promise of results.</div></div>`; };
      const livePos = () => { if (useSrvLead()) return srvPos(); const ps = openPositions(l) || [], now = Date.now(); let tot = 0, mg = 0;
        const rows = ps.map(p => {
          if (p.bin){ const win = (p.mark - p.entry) * (p.long ? 1 : -1) > 0, pn = win ? p.margin * (p.pay || l.pay) / 100 : -p.margin; tot += pn; mg += p.margin;
            return `<div class="px-pos${fresh(p.t)}">${symIcon(p.sym, 28)}<div class="grow"><b>${esc(symLabel(p.sym))}</b> ${tag(p)} <span class="px-tag">5m</span><div class="px-mut num ellipsis">Stake ${money(p.margin)} USDT · Payout ${p.pay}%</div><div class="px-mut num ellipsis">Entry ${symPx(p.sym, p.entry)} · Now ${symPx(p.sym, p.mark)}</div></div><b class="num ${win ? "up" : "down"}" style="font-size:13px;text-align:right">${win ? "Winning" : "Losing"}<br><span style="font-weight:600;font-size:11px" class="num">${clock(p.maxT - now)} left</span></b></div>`; }
          const qq = posPnl(p); tot += qq.pnl; mg += p.margin;
          return `<div class="px-pos${fresh(p.t)}">${symIcon(p.sym, 28)}<div class="grow"><b>${esc(symLabel(p.sym))}</b> ${tag(p)}<div class="px-mut num ellipsis">Margin ${money(p.margin)} · Size ${money(p.margin * p.lev)} USDT · ${agoS(p.t)}</div><div class="px-mut num ellipsis">Entry ${symPx(p.sym, p.entry)} · Mark ${symPx(p.sym, p.mark)}</div></div><div class="r" style="text-align:right"><b class="num ${cls(qq.pnl)}" style="font-size:13px">${(qq.pnl >= 0 ? "+" : "") + fmt(qq.pnl, 2)}</b><br><span class="num ${cls(qq.roi)}" style="font-size:11px;font-weight:600">${sgnPct(qq.roi)}</span></div></div>`; }).join("");
        const eq = beq(), tr = mg > 0 ? tot / mg * 100 : 0;
        return `<div class="px-sec-h" style="margin:4px 0 8px"><h2>Current positions (${ps.length})</h2><span class="ax-ph2"><button type="button" class="ax-hiw" data-bhow>${ic("info", 14, 1.9)} How it works</button><span class="px-mut"><i class="px-pulse"></i> Live</span></span></div>
          <div class="px-mut ax-h24">${ic("wallet", 13, 1.8)}<span>AI trader balance <b class="num" style="color:var(--text)">${money(eq)}</b> USDT · ${mk === "binary" ? "1 trade at a time" : ps.length + " of 10 positions open"}</span></div>
          <div class="ax-tot ${tot >= 0 ? "up" : "down"}" style="margin:0 0 8px"><div><span>${mk === "binary" ? "Total PnL (if it expired now)" : "Total PnL of open positions"}</span><b class="num">${sgn2(tot)} <small>USDT</small></b></div><div class="r"><span>${!ps.length ? "No open trades" : tot >= 0 ? "In profit" : "In loss"}</span><b class="num">${sgnPct(tr)}</b></div></div>
          ${ps.length ? rows : empty("clock", mk === "binary" ? "No live trade right now. The AI trader waits 5 to 20 minutes between trades." : "No open positions right now")}`; };
      const roiPts = () => curvePts(l, dp, mk, 72);
      const drawRoi = () => { const c = document.getElementById("droi"); if (c) chartInto(c, roiPts(), {h: 110}); };
      let dtab = "ov", liv = null, lsn = 0, touchT = 0; const stopLive = () => { if (liv){ clearInterval(liv); liv = null; } };
      if (window.SIM) SIM.watch(l.id);
      U.sheet(cs ? (mock ? "Mock copy" : "Copy") + " · " + l.name : l.name + (mock ? " · Mock" : ""), `${cs ? "" : `<div class="px-tabs" id="dtabs" style="margin-bottom:12px">${[["ov", "Overview"], ["pos", "Positions"], ["hist", "History"], ["cop", "Copiers"]].map(([k, n]) => `<button data-t="${k}" class="${k === "ov" ? "on" : ""}">${n}</button>`).join("")}</div>`}
        <div id="t-ov"><div id="dbody">${ovTop()}</div>${cs ? form : ""}</div><div id="t-pos" hidden></div><div id="t-hist" hidden></div><div id="t-cop" hidden></div>`, el => {
        const qs = s => el.querySelector(s);
        const paint = k => { const t = qs("#t-" + k); if (t) t.innerHTML = k === "pos" ? livePos() : k === "hist" ? histHtml() : copHtml(); };
        const refresh = () => { if (!qs("#t-pos") || !qs("#t-pos").isConnected) return stopLive(); lsn++; if (window.SIM) SIM.watch(l.id); lsrvLoad(); if (dtab === "ov"){ if (lsn % 4 === 0 && !el.querySelector("#inv:focus") && Date.now() - touchT > 3500) redraw(); } else if (dtab !== "hist" || lsn % 5 === 0) paint(dtab); };
        if (qs("#dtabs")) qs("#dtabs").onclick = e => { const b = e.target.closest("[data-t]"); if (!b) return; dtab = b.dataset.t; qs("#dtabs").querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b));
          ["ov", "pos", "hist", "cop"].forEach(k => qs("#t-" + k).hidden = k !== dtab); if (dtab !== "ov") paint(dtab); };
        liv = setInterval(refresh, 1000);
        const redraw = () => { qs("#dbody").innerHTML = ovTop(); if (qs("#dseg")){ qs("#dseg").onclick = segClick; drawRoi(); } };
        const segClick = e => { const b = e.target.closest("[data-p]"); if (b){ dp = +b.dataset.p; redraw(); } };
        if (qs("#dseg")){ qs("#dseg").onclick = segClick; drawRoi(); }
        ["pointerdown", "pointermove"].forEach(k => el.addEventListener(k, e => { if (e.target.closest && e.target.closest("#droi")) touchT = Date.now(); }, {passive: true}));   /* no redraw while the ROI chart is being touched */
        el.addEventListener("click", e => { const jn = e.target.closest("[data-jn]"); if (jn){ joinPopup(jn.dataset.jn); return; } const t = e.target.closest("[data-st]"); if (t){ setTip(t.dataset.st); return; } if (e.target.closest("[data-htc]")){ howToCopy(mk); return; } if (e.target.closest("[data-bhow]")){ balanceTip(l, mk, beq()); return; } const m = e.target.closest("[data-mq]"); if (m) modelTip(m.dataset.mq, mk); });
        if (cs && qs("#goadj")) qs("#goadj").onclick = () => { U.closeLayer(); setTimeout(() => adjustSheet(ex, () => { nav(); if (view === "my") renderMy(); else renderList(); }), 320); };
        if (cs){   /* amount screen: back icon -> trader profile */
          const h = qs(".sheet-h"); if (h){ h.style.justifyContent = "flex-start"; h.style.gap = "6px"; h.insertAdjacentHTML("afterbegin", `<button type="button" class="ax-cbk" aria-label="Back to profile">${ic("back", 20, 2)}</button>`);
            h.querySelector(".ax-cbk").onclick = () => { U.closeLayer(); setTimeout(() => detail(l, mk, false, mock), 320); }; }
        } else {   /* trader profile: sticky Copy now bar with the Real / Mock choice */
          const bar = document.createElement("div"); bar.className = "ax-sticky";
          bar.innerHTML = `<div class="px-seg ax-pm" role="group" aria-label="Copy mode"><button type="button" data-pm="0">Real</button><button type="button" data-pm="1">Mock</button></div><button type="button" class="px-btn pri lg" data-cnow></button>`;
          el.appendChild(bar);
          const upd = () => { bar.querySelectorAll("[data-pm]").forEach(b => b.classList.toggle("on", (b.dataset.pm === "1") === pm)); const cx = myCopy(l.id, pm);
            bar.querySelector("[data-cnow]").textContent = cx ? "Copying · Adjust amount" : pm ? "Copy now · Mock" : "Copy now"; const tt = qs(".sheet-h .title"); if (tt) tt.textContent = l.name + (pm ? " · Mock" : ""); };
          upd();
          bar.onclick = e => { const m = e.target.closest("[data-pm]"); if (m){ pm = m.dataset.pm === "1"; upd(); return; }
            if (!e.target.closest("[data-cnow]")) return; const cx = myCopy(l.id, pm); U.closeLayer();
            setTimeout(() => { if (cx) adjustSheet(cx, () => { nav(); if (view === "my") renderMy(); else renderList(); }); else if (pm) mockStart(l); else detail(l, mk, true, false, "copy"); }, 320); };
        }
        if (frm && cs){
        const sync = () => { if (!qs("#mvl")) return; qs("#mvl").innerHTML = mode === "fixed" ? setLbl("per", "", mk === "binary" ? "Stake per trade" : "Margin per order") : setLbl("ratio", "", "Copy ratio"); qs("#mvu").textContent = mode === "fixed" ? "USDT" : "x"; };
        qs("#advt").onclick = () => { const a = qs("#adv"), open = a.hidden; a.hidden = !open; qs("#advt").setAttribute("aria-expanded", open); qs("#advt").classList.toggle("on", open); };
        if (qs("#cm")) qs("#cm").onclick = e => { const b = e.target.closest("[data-m]"); if (!b) return; mode = b.dataset.m; qs("#cm").querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b)); qs("#mv").value = mode === "fixed" ? Math.max(1, Math.round((parseFloat(qs("#inv").value) || 100) / 10)) : 1; sync(); };
        qs("#pf .px-chips").onclick = e => { const b = e.target.closest("[data-v]"); if (!b) return; const v = b.dataset.v === "max" ? Math.floor(bal()) : +b.dataset.v; qs("#inv").value = v; if (mode === "fixed") qs("#mv").value = Math.max(1, Math.round(v / 10)); };
        qs("#inv").oninput = () => { const v = parseFloat(qs("#inv").value) || 0; if (mode === "fixed") qs("#mv").value = Math.max(1, Math.round(v / 10)); };
        sync();
        if (focus) setTimeout(() => qs("#pf")?.scrollIntoView({block: "start"}), 360);
        if (qs("#gomock")) qs("#gomock").onclick = () => { U.closeLayer(); setTimeout(() => mockStart(l), 320); };
        qs("#go").onclick = async () => {
          const num = id => qs(id).value === "" ? 0 : parseFloat(qs(id).value);
          const inv = parseFloat(qs("#inv").value), mv = real ? 1 : parseFloat(qs("#mv").value), mo = real ? 0 : num("#mo"), sl = num("#sl"), tp = num("#tp"), wname = mock ? "Mock wallet" : "Futures";
          const err = !(inv >= 10) ? "Minimum investment is 10 USDT." : inv > bal() ? "Insufficient " + wname + " balance" : inv > 100000 ? "Maximum investment is 100,000 USDT." : !(mv > 0) ? "Enter the copy " + (mode === "fixed" ? "amount per order." : "ratio.") : (mode === "fixed" && mv > inv) ? "Per-order amount cannot exceed your investment." : (mode === "ratio" && (mv < .1 || mv > 10)) ? "Copy ratio must be between 0.1x and 10x." : (!real && qs("#mo").value !== "" && !(mo > 0)) ? "Enter a valid maximum per order, or leave it empty." : (qs("#sl").value !== "" && !(sl >= 1 && sl <= 90)) ? "Stop-loss must be between 1% and 90%." : (qs("#tp").value !== "" && !(tp >= 1)) ? "Take-profit must be at least 1%." : "";
          qs("#fe").textContent = err; if (err){ if (/ratio|order|Stop|Take/.test(err) && qs("#adv").hidden) qs("#advt").click(); return; }
          const ok = await U.confirmTrade({kind: "market", title: "Confirm Copy Trading", okText: "Start Copying", tone: "primary", rows: [
            ["AI trader", esc(l.name)], ["Market", "Perp (Futures)"]].concat(mock ? [["Wallet", "Mock (10,000 USDT)"]] : []).concat([["Amount", `${money(inv)} USDT`]]).concat(real ? [] : [["Copy mode", mode === "fixed" ? `Fixed amount, ${fmt(mv, 2)} USDT` : `Fixed ratio, ${fmt(mv, 2)}x`], ["Max per order", mo ? `${money(mo)} USDT` : "No cap"]]).concat([["Stop-loss", sl ? `-${sl}%` : "Off"], ["Take-profit", tp ? `+${tp}%` : "Off"], ["Profit share", pshare() + "% of profit, deducted weekly"]])});
          if (!ok) return;
          if (real){   /* v8.2: Real wallet copy runs on the server */
            const gb = qs("#go"); gb.disabled = true;
            try { const j = await Cloud.call("copy/start", {lid: l.id, name: l.name, ini: l.ini, amt: inv, sl, tp});
              cpApply(j); U.fx("open"); toast("Copy trading started", "ok"); U.closeLayer(); view = "my"; show(); window.scrollTo(0, 0); }
            catch (er){ gb.disabled = false; if (!(er && er.cancel)){ const m = (er && er.message) || "Could not start the copy"; if (qs("#fe")) qs("#fe").textContent = m; toast(m, "bad"); } }
            return;
          }
          if (inv > bal() + 1e-9){ toast("Insufficient " + wname + " balance", "bad"); if (!mock) UI.walletErr("Insufficient " + wname + " balance"); return; }
          if (myCopy(l.id, !!mock)){ toast("You already copy this AI trader. Use Adjust amount.", "bad"); return; }
          cstate().active.unshift(newCopy(l, {mk, amt: inv, mock: mock ? true : undefined, mode, sizing: mode, modeVal: mv, maxOrder: mo, sl, tp}));
          if (mock) mockEnsure(l.id).bal -= inv; else store.addWallet("futures", -inv, "copy"); store.save();
          store.notify(mock ? "Mock copy started" : "Copy trading started", `Copying ${l.name}${mock ? " (Mock)" : ""} with ${money(inv)} USDT`, "ok"); U.fx("open"); toast(mock ? "Mock copy started" : "Copy trading started", "ok");
          U.closeLayer(); view = "my"; show(); window.scrollTo(0, 0);
        };
        }
      }, stopLive);
    }

    r.addEventListener("click", async e => {
      if (!body.isConnected) return;   /* the router reuses the root element: a previous mount's listener must stay silent */
      const T = s => e.target.closest(s);
      if (T(".spk-w")) return;   /* tap / drag on a ROI chart only shows its tooltip */
      const jn = T("[data-jn]"); if (jn){ e.stopPropagation(); joinPopup(jn.dataset.jn); return; }
      const mkb = T("[data-mock]"); if (mkb){ e.stopPropagation(); const l = leadById(mkb.dataset.mock); if (l) mockStart(l); return; }
      const mq = T("[data-mq]"); if (mq){ e.stopPropagation(); modelTip(mq.dataset.mq, "futures"); return; }
      const st = T("[data-st]"); if (st){ setTip(st.dataset.st); return; }
      const sl = T("[data-sl]"); if (sl){ topicTip(sl.dataset.sl); return; }
      if (T("[data-how]")){ view = "how"; show(); window.scrollTo(0, 0); return; }
      const pf = T("[data-prof]"); if (pf){ botProfile(pf.dataset.prof); return; }
      const lv = T("[data-live]"); if (lv){ const pc = lv.closest(".ax-pc"), f = pc && feedMap.get(pc.dataset.pc); if (f && f.rec) liveFutSheet(f.p, f.rec); else location.hash = "#/futures/" + lv.dataset.live; return; }
      const lk = T("[data-lk]"); if (lk){ const s = CMS(), id = lk.dataset.lk; if (s.pl[id]) delete s.pl[id]; else s.pl[id] = 1; cmSave(s); const f = feedMap.get(id); lk.classList.toggle("on", !!s.pl[id]); lk.setAttribute("aria-pressed", !!s.pl[id]); if (f) lk.querySelector(".num").textContent = likeCnt(f.p); return; }
      const cb = T("[data-cmb]"); if (cb){ const f = feedMap.get(cb.dataset.cmb); if (f) commentsSheet(f.p, () => { const n = r.querySelector(`.ax-post[data-pid="${f.p.id}"] .ax-cc`); if (n) n.textContent = countOf(f.p); }); return; }
      const sh = T("[data-sh]"); if (sh){ const f = feedMap.get(sh.dataset.sh); if (f) shareText(f.p); return; }
      const adj = T("[data-adj]"); if (adj){ const c = cstate().active.find(x => x.id === adj.dataset.adj); if (c) adjustSheet(c, () => { nav(); renderMy(); }); return; }
      const ed = T("[data-edit]"); if (ed){ const c = cstate().active.find(x => x.id === ed.dataset.edit); if (c) editCopySheet(c, c.mk, () => { nav(); renderMy(); }); return; }
      const tpb = T("[data-mtp]"); if (tpb){ const [cid, pid] = tpb.dataset.mtp.split("|"), c = cstate().active.find(x => x.id === cid), o = c && c.mir && c.mir.open.find(x => x.pid === pid); if (o) editPosSheet(c, o, () => renderMy()); return; }
      const mch = T("[data-mch]"); if (mch){ const [cid, pid] = mch.dataset.mch.split("|"), c = cstate().active.find(x => x.id === cid), o = c && c.mir && c.mir.open.find(x => x.pid === pid); if (o) liveChart(c, o); return; }
      const mc = T("[data-mcl]"); if (mc){ const [cid, pid] = mc.dataset.mcl.split("|"), c = cstate().active.find(x => x.id === cid), o = c && c.mir && c.mir.open.find(x => x.pid === pid); if (!o || o.bin) return; const L = mirLive(c, o);
        const ok = await U.confirmBox("Close position?", `Close ${symLabel(o.sym)} ${o.long ? "Long" : "Short"} ${o.lev}x at market now. Estimated PnL ${sgn2(L.est)} USDT.`, "Close", true);
        if (!ok) return;
        if (c.pe){ try { const j = await Cloud.call("copy/close", {id: cid, pid}); cpApply(j); const pn = j && j.pnl != null ? +j.pnl : j && j.done && j.done.pnl != null ? +j.done.pnl : L.est; U.fx("close"); toast(`Position closed: ${sgn2(pn)} USDT`, pn >= 0 ? "ok" : "bad"); } catch (er){ if (!(er && er.cancel)) toast((er && er.message) || "Could not close the position", "bad"); cpLoad(true); } renderMy(); return; }
        const x = window.SIM && SIM.closeMirPos(cid, pid, "Manual"); if (!x){ toast("Position already closed", "info"); renderMy(); return; }
        U.fx("close"); toast(`Position closed: ${sgn2(x.pnl)} USDT`, x.pnl >= 0 ? "ok" : "bad"); renderMy(); return; }
      const sp = T("[data-stop]"); if (sp){ const c = cstate().active.find(x => x.id === sp.dataset.stop); if (!c) return;
        const pn = c.amt * copyPct(c) / 100, fi = feeOf(c), fee = fi ? fi.due : pn > 0 ? pn * pshare() / 100 : 0;
        if (await U.confirmBox("Stop copying?", `Your investment plus PnL (${signed(pn)} USDT${fee >= .01 ? `, minus ${money(fee)} USDT profit share on profit since the last weekly deduction` : ""}) returns to your balance${c.pe ? ", your open copied positions are closed at market" : ""} and ${c.name}'s trades are no longer copied.`, "Stop", true)){
          if (!cstate().active.find(x => x.id === c.id)) return; const x = stopCopy(c); toast(`Copy stopped: ${signed(x.pnl)} USDT`, x.pnl >= 0 ? "ok" : "bad"); nav(); renderMy(); } return; }
      if (T("[data-find]")){ view = "plaza"; show(); return; }
      const sv = T("[data-sv]"); if (sv){ view = sv.dataset.sv; if (view === "say" && seg !== "perp") seg = "perp"; show(); window.scrollTo(0, 0); return; }
      if (T("[data-menu]")){ U.sheet("Copy Trading", `<button class="px-opt" data-m="my">My copying${ic("chev", 16)}</button>${seg === "perp" ? `<button class="px-opt" data-m="say">Community${ic("chev", 16)}</button>` : ""}<button class="px-opt" data-m="how">How AI copy trading works${ic("chev", 16)}</button><div class="px-notice" style="margin-top:12px">${ic("info", 14)}<span>Past performance does not guarantee future results. Trader stats are illustrative.</span></div>`, el => el.querySelectorAll("[data-m]").forEach(b => b.onclick = () => { U.closeLayer(); view = b.dataset.m; show(); window.scrollTo(0, 0); })); return; }
      const myc = T(".ax-my[data-cid]"); if (myc && !T("button,a,input,[data-cv=\"spk\"]")){ copyDetail(myc.dataset.cid); return; }
      const c = T("[data-cp]:not([disabled])"), d = T("[data-ld]"); if (c || d){ const l = leadById((c || d).dataset[c ? "cp" : "ld"]); if (!l) return; const mine = c && myCopy(l.id, false); if (mine){ adjustSheet(mine, () => { nav(); if (view === "my") renderMy(); else renderList(); }); return; } detail(l, "futures", !!c, false, c ? "copy" : undefined); }
    });
    r.addEventListener("keydown", e => { if (e.key === "Enter"){ const d = e.target.closest && e.target.closest(".ax-lc"); if (d && e.target === d) d.click(); } });
    const mockStart = l => { const fresh = !mockW()[l.id]; mockEnsure(l.id); if (fresh) toast("Mock wallet created: 10,000 USDT", "ok"); detail(l, "futures", true, true, "copy"); };
    OPEN_DETAIL = (l) => { const mine = myCopy(l.id, false); if (mine) adjustSheet(mine, () => { nav(); if (view === "my") renderMy(); else renderList(); }); else detail(l, "futures", true, false, "copy"); };
    OPEN_MOCK = mockStart;
    migrateOld(); show();
    if (openId){ let mg = "", cg = ""; try { mg = sessionStorage.getItem("nt_mock_go") || ""; sessionStorage.removeItem("nt_mock_go"); cg = sessionStorage.getItem("nt_copy_go") || ""; sessionStorage.removeItem("nt_copy_go"); } catch {}
      setTimeout(() => { const l = leadById(openId); if (l){ if (mg === openId) mockStart(l); else if (cg === openId) OPEN_DETAIL(l); else detail(l, "futures", false); } }, 60); }
    checkCopies();
    const iv = setInterval(() => { if (!r.isConnected) return; tick++; if (tick % 2 === 0) checkCopies(); if (tick % 15 === 0) cpLoad();   /* v8.5.4 Real copies: fresh value from the server */
      if (view === "my" && tick % 3 === 0 && cstate().active.some(c => c.pe)) cpLoad(false, 4000);   /* v8.6 server positions: refresh about every 5 s while My copying is open */
      if (view === "my"){ if (document.querySelector("#sheet.show")) return; if (mySig() !== mySigV){ nav(); renderMy(); } else liveMy(); }
      else if (view === "say") liveSay(); else if (view === "plaza" && tick % 2 === 0) liveList();
      if (tick % 4 === 0) nav(); }, 1500);
    this.unmount = () => { clearInterval(iv); stopCar(); closeLiveChart(); closeProfile(); OPEN_DETAIL = null; OPEN_MOCK = null; sayTok++; document.querySelectorAll(".ax-ovl").forEach(x => x.remove()); };
  }};
};
/* v7.6.5 (agent C): copy trading API for the AI assistant. Same rules, wallets and records as the Copy Trading page. */
Object.assign(window.COPYX, {
  leads: () => LEADS.map(l => ({id: l.id, name: l.name, bin: false, style: l.style})),
  lead: leadById, pct: c => copyPct(c),
  start(lid, inv){
    const l = leadById(lid); if (!l) return {err: "Trader not found"};
    const mk = "futures", wname = "Futures"; inv = Math.round(+inv * 100) / 100;
    if (myCopy0(l.id)) return {err: "You already copy this AI trader. Use Adjust amount in My copying."};
    if (isRealAcct()){   /* v8.2: Real wallet copy on the server */
      if (!(inv >= 10)) return {err: "Minimum investment is 10 USDT."};
      return Cloud.call("copy/start", {lid: l.id, name: l.name, ini: l.ini, amt: inv})
        .then(j => { cpApply(j); U.fx("open"); return {copy: j.copy}; }).catch(e => ({err: (e && e.message) || "Could not start the copy"}));
    }
    if (!(inv >= 10)) return {err: "Minimum investment is 10 USDT."};
    if (inv > 100000) return {err: "Maximum investment is 100,000 USDT."};
    if (inv > store.wb(mk) + 1e-9) return {err: "Insufficient " + wname + " balance"};
    const c = newCopy(l, {mk, amt: inv, mode: "ratio", sizing: "ratio", modeVal: 1, maxOrder: 0, sl: 0, tp: 0});
    cstate().active.unshift(c); store.addWallet(mk, -inv, "copy"); store.save();
    store.notify("Copy trading started", `Copying ${l.name} with ${money(inv)} USDT`, "ok"); U.fx("open"); return {copy: c};
  },
  stop(id){
    const c = cstate().active.find(x => x.id === id); if (!c) return {err: "This copy is no longer active"};
    return stopCopy(c);
  }
});
})();
