/* v7.6.3 prediction leaderboard, copy trading and full trader profile (window.PDX)
   PDX.mountLeaderboard(root) / PDX.mountCopy(root) build the #/predict/leaderboard and #/predict/copy screens (each returns a cleanup fn);
   PDX.openProfile(wallet, {name, img}) opens a full-screen trader profile; PDX.openCopy(wallet, {name, img}) opens the copy set-up.
   Data (public, CORS *, no key):
     Data API v2  https://data-api.polymarket.com/v2/
       leaderboard?category=<overall|politics|sports|crypto|culture|mentions|weather|economics|tech|finance>&time_period=<day|week|month|all>&sort_by=<PNL|VOLUME>&limit=25[&cursor=]
       leaderboard?user=<w>&category=<c>&time_period=all      per-category PnL / volume of one wallet (profile categories)
       user-stats?user=<w>                                    markets traded, biggest win, join date, all-time PnL + volume
       user-pnl?user=<w>&interval=<1d|1w|1m|all>&fidelity=<1h|3h|12h|1d>   PnL history (economic_pnl) for the chart
       value?user=<w> · positions?user=<w>[&status=closed&sort_by=TIMESTAMP] · activity?user=<w>&limit=
     Gamma        https://gamma-api.polymarket.com/public-profile?address=<w>   name, pseudonym, bio, profile image, created date
   Copy trading: state in U.store.s.pdCopy (per account mode, saved with store.save()). One app-wide engine polls every followed
   wallet's activity every 15 s while the app is open and mirrors only trades newer than the copy's start time:
   BUY -> market buy at the live CLOB book through PDB.buy (same balance / positions / history / PnL as manual trades, tagged
   "Copied from <name>"); SELL of a market held through the copy -> sells the same proportion of the copied shares.
   v7.6.4 sizing (FIXED RATIO, default):  my order = their trade USD x (my copy amount / their portfolio value)
     their portfolio value = Data API v2 value?user= (open positions) + their cash (pUSD + USDC.e balanceOf on Polygon through the
     public RPC below, when it answers; otherwise positions value only), refreshed every 5 min.
     Advanced: "fixed" = a fixed $ per order · "mult" = ratio x multiplier (0.1-5) · optional max per order · copy sells on/off ·
     take profit % / stop loss % per copied position (checked against the live book on every price tick and engine tick).
     The copy amount is the cap: a buy that would go over it is scaled down to what is left (never skipped for that); copied orders
     may be fractional (down to $0.01, API "predict.copybuy"); smaller ones are skipped.
   Notifications (U.store.s.pdCopyNotif !== false): "Copied BUY $0.85 · Yes · <question> @ 51¢" / "Closed +$1.20 · Yes · <question> @ 98¢"
     through U.pushNotif("predict", ...) (app bell + Android) + an in-app toast. PDX.openNotif() / PDX.unread() for the Prediction bell. */
(function(){
"use strict";
const B = window.PDB; if (!B || !window.U) return;
const {esc, ic, fmt, toast, store, usd, usdS, cents, shr, ago, nm, wShort, isW, avPic, sgn, pctS, hap, getJ, DAPI, GAMMA} = B;
const bus = U.bus, now = () => Date.now(), r2 = v => Math.round(v * 100) / 100;
const CATS = [["overall", "Overall"], ["politics", "Politics"], ["sports", "Sports"], ["crypto", "Crypto"], ["culture", "Culture"], ["mentions", "Mentions"], ["weather", "Weather"], ["economics", "Economics"], ["tech", "Tech"], ["finance", "Finance"]];
const TPS = [["day", "Today"], ["week", "Week"], ["month", "Month"], ["all", "All"]];
const spin = (h = 120) => `<div class="pd-ch-empty" style="height:${h}px"><span class="pd-spin" role="status" aria-label="Loading"></span></div>`;
const errBox = (t, s, retry = "data-xretry") => `<div class="pd-err">${ic("info", 30, 1.4)}<b>${esc(t)}</b><span>${esc(s)}</span><button type="button" class="btn btn-primary" ${retry}>Retry</button></div>`;
const emptyBox = (icon, t, s = "") => `<div class="pd-err">${ic(icon, 30, 1.4)}<b>${esc(t)}</b>${s ? `<span>${esc(s)}</span>` : ""}</div>`;
/* compact money: $950.25 · $12.4K · $3.21M (sign optional) */
const kUsd = (v, sign) => { v = +v || 0; const a = Math.abs(v), s = v < -0.004 ? "-" : sign && v > 0.004 ? "+" : ""; return s + "$" + (a >= 1e9 ? fmt(a / 1e9, 2) + "B" : a >= 1e6 ? fmt(a / 1e6, 2) + "M" : a >= 1e4 ? fmt(a / 1e3, 1) + "K" : fmt(a, 2)); };
const pimg = o => (o && (o.profile_image_optimized || o.profile_image || o.profileImage)) || "";
const ss = {get(k, d){ try { const v = sessionStorage.getItem("pdx_" + k); return v == null ? d : v; } catch { return d; } }, set(k, v){ try { sessionStorage.setItem("pdx_" + k, v); } catch {} }};
/* copy-trading icon (person + mirror arrows), distinct from the clipboard "copy text" icon */
const cpIc = (s = 16, w = 2) => `<svg class="pdx-cpi" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="3.3"/><path d="M2 20a6 6 0 0 1 12 0"/><path d="M15.5 8.5h6M19 6l2.5 2.5L19 11"/><path d="M21.5 15.5h-6M18 13l-2.5 2.5L18 18"/></svg>`;
const walletOf = s => { const x = /0x[0-9a-fA-F]{40}/.exec(String(s || "")); return x ? x[0].toLowerCase() : ""; };

/* =====================================================================================================
   Data
   ===================================================================================================== */
const LBC = {};
function leaderboard(cat, tp, sort, cursor){
  const k = [cat, tp, sort, cursor || ""].join("|"), c = LBC[k];
  if (c && now() - c.t < 60e3) return c.p;
  const p = getJ(`${DAPI}/leaderboard?category=${cat}&time_period=${tp}&sort_by=${sort}&limit=25` + (cursor ? "&cursor=" + encodeURIComponent(cursor) : ""), {}, 12000)
    .then(d => ({rows: (d.data || []).map(r => ({rank: +r.rank || 0, w: String(r.user_id || "").toLowerCase(), name: nm(r.user_name || r.user_id), img: pimg(r), pnl: +r.pnl || 0, vol: +r.volume || 0, x: r.x_username || "", ok: !!r.verified})).filter(r => isW(r.w)),
      next: d.pagination && d.pagination.has_more ? d.pagination.next_cursor : ""}));
  LBC[k] = {t: now(), p}; p.catch(() => { if (LBC[k] && LBC[k].p === p) delete LBC[k]; });
  return p;
}
/* profile summary of one wallet (cached 60 s): name, photo, bio, joined, PnL, volume, value, open positions, win rate */
const AC = {};
function analyse(w, force){
  const c = AC[w]; if (c && !force && now() - c.t < 60e3) return c.p;
  const p = (async () => {
    const pp = getJ(`${GAMMA}/public-profile?address=${w}`, {}, 9000).catch(() => null);
    const us = getJ(`${DAPI}/user-stats?user=${w}`, {}, 10000).then(d => d.data || null).catch(() => null);
    const val = getJ(`${DAPI}/value?user=${w}`, {}, 9000).then(d => +((d.data || {}).value) || 0).catch(() => null);
    const op = getJ(`${DAPI}/positions?user=${w}&limit=100`, {}, 12000).then(d => ({rows: d.data || [], more: !!(d.pagination || {}).has_more})).catch(() => null);
    const cl = getJ(`${DAPI}/positions?user=${w}&status=closed&sort_by=TIMESTAMP&limit=500`, {}, 12000).then(d => d.data || []).catch(() => null);
    const lb = getJ(`${DAPI}/leaderboard?user=${w}&time_period=all`, {}, 9000).then(d => d.data || null).catch(() => null);
    const [P, S, V, O, C, L] = await Promise.all([pp, us, val, op, cl, lb]);
    if (!P && !S && V == null && !O && !L) throw new Error("load");
    const at = (S && S.all_time_pnl) || {}, wins = C ? C.filter(x => +x.realized_pnl > 0.005).length : 0, cn = C ? C.filter(x => Math.abs(+x.realized_pnl) > 0.005).length : 0;
    const name = P ? (P.displayUsernamePublic === false ? P.pseudonym : P.name || P.pseudonym) : (L && L.user_name) || (O && O.rows[0] && O.rows[0].name) || "";
    const open = O ? O.rows.filter(x => +x.current_size > 0.01).sort((a, b) => (+b.current_value || 0) - (+a.current_value || 0)) : null;
    return {w, name: name ? nm(name) : "", img: (P && P.profileImage) || (L && pimg(L)) || "", bio: (P && P.bio) || "", x: (P && P.xUsername) || (L && L.x_username) || "",
      joined: P && P.createdAt ? Date.parse(P.createdAt) : S && S.join_date ? S.join_date * 1000 : null,
      pnl: at.economic_pnl != null ? +at.economic_pnl : L ? +L.pnl || 0 : null, vol: at.volume != null ? +at.volume : L ? +L.volume || 0 : null,
      markets: S && S.trades != null ? +S.trades : null, big: S && S.biggest_win != null ? +S.biggest_win : null, views: S ? +S.views || 0 : 0,
      value: V, open, openMore: !!(O && O.more), closedN: C ? C.length : null, winRate: cn ? wins / cn * 100 : null, winN: cn};
  })();
  AC[w] = {t: now(), p}; p.catch(() => { if (AC[w] && AC[w].p === p) delete AC[w]; });
  return p;
}
/* volume share per category (9 small leaderboard lookups, cached) */
const CC = {};
function categories(w){
  if (CC[w]) return CC[w];
  const p = (async () => {
    const out = []; let i = 0; const list = CATS.slice(1);
    await Promise.all([0, 1, 2].map(async () => { while (i < list.length){ const [k, l] = list[i++]; try { const d = await getJ(`${DAPI}/leaderboard?user=${w}&category=${k}&time_period=all`, {}, 9000); if (d && d.data && +d.data.volume > 0) out.push({k, l, vol: +d.data.volume, pnl: +d.data.pnl || 0}); } catch {} } }));
    const tot = out.reduce((a, x) => a + x.vol, 0) || 1; return out.sort((a, b) => b.vol - a.vol).map(x => Object.assign(x, {pct: x.vol / tot * 100}));
  })();
  CC[w] = p; p.catch(() => { delete CC[w]; }); return p;
}
const PNLR = {"1d": ["1d", "1h", "Past day"], "1w": ["1w", "3h", "Past week"], "1m": ["1m", "12h", "Past month"], all: ["all", "1d", "All time"]};
const PC = {};
function pnlHist(w, r){
  const k = w + r, c = PC[k]; if (c && now() - c.t < 60e3) return c.p;
  const [iv, fd] = PNLR[r] || PNLR.all;
  const p = getJ(`${DAPI}/user-pnl?user=${w}&interval=${iv}&fidelity=${fd}`, {}, 15000).then(d => ((d.data || {}).points || []).map(x => [(+x.timestamp || 0) * 1000, +x.economic_pnl || 0]).filter(x => x[0] > 0));
  PC[k] = {t: now(), p}; p.catch(() => { if (PC[k] && PC[k].p === p) delete PC[k]; }); return p;
}
/* one activity row in Polymarket wording: "Bought 85.00 Up worth $21.25 at 25¢" */
function actText(x){
  const ty = String(x.type || "TRADE").toUpperCase();
  if (ty === "TRADE"){ const sell = String(x.side).toUpperCase() === "SELL", o = +x.outcome_index === 1 ? 1 : 0;
    return `${sell ? "Sold" : "Bought"} <em class="num ${o ? "down" : "up"}">${shr(+x.size || 0)} ${esc(String(x.outcome || (o ? "No" : "Yes")))}</em> worth <span class="num">${usd(+x.usdc_size || (+x.size || 0) * (+x.price || 0))}</span> at <span class="num">${cents(+x.price || 0)}</span>`; }
  const lab = {REDEEM: "Redeemed", SPLIT: "Split", MERGE: "Merged", REWARD: "Reward", CONVERSION: "Converted", YIELD: "Yield", MAKER_REBATE: "Maker rebate"}[ty] || ty.charAt(0) + ty.slice(1).toLowerCase().replace(/_/g, " ");
  return `${esc(lab)} <span class="num">${usd(+x.usdc_size || 0)}</span>`;
}

/* =====================================================================================================
   Full-screen layers (profile, copy set-up): back arrow + browser back close the top one
   ===================================================================================================== */
const LAY = [];
let layN = 0, popOn = false;
function onPop(){ const L = LAY[LAY.length - 1]; if (L && !(history.state && history.state.pdx === L.id)) L.close(true); }
function onHash(){ while (LAY.length) LAY[LAY.length - 1].close(true); }
function onKey(e){ if (e.key === "Escape" && LAY.length) LAY[LAY.length - 1].back(); }
function layer(title, cls = ""){
  const id = "x" + (++layN) + now(), el = document.createElement("div");
  el.className = "pdx-fp " + cls; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", title);
  el.style.zIndex = String(461 + LAY.length * 2);
  el.innerHTML = `<div class="pdx-fp-in"><header class="pd-head pdx-head"><button type="button" class="pd-ib" data-xback aria-label="Back">${ic("back", 22)}</button><h1>${esc(title)}</h1><span class="pd-ib" data-xr></span></header><div class="pdx-fp-b" data-xb></div></div>`;
  document.body.appendChild(el); requestAnimationFrame(() => el.classList.add("show"));
  document.documentElement.classList.add("pdx-lock");
  if (!popOn){ popOn = true; addEventListener("popstate", onPop); addEventListener("hashchange", onHash); document.addEventListener("keydown", onKey); }
  let pushed = false; try { history.pushState(Object.assign({}, history.state, {pdx: id}), "", location.href); pushed = true; } catch {}
  const offs = [];
  const L = {id, el, body: el.querySelector("[data-xb]"), offs, closed: false,
    back(){ if (L.closed) return; hap(6); if (pushed && history.state && history.state.pdx === id) history.back(); else L.close(true); },
    close(){ if (L.closed) return; L.closed = true; offs.forEach(f => { try { f(); } catch {} }); const i = LAY.indexOf(L); if (i >= 0) LAY.splice(i, 1);
      el.classList.remove("show"); setTimeout(() => el.remove(), 200);
      if (!LAY.length){ document.documentElement.classList.remove("pdx-lock"); if (popOn){ popOn = false; removeEventListener("popstate", onPop); removeEventListener("hashchange", onHash); document.removeEventListener("keydown", onKey); } } }};
  el.querySelector("[data-xback]").onclick = () => L.back();
  LAY.push(L); return L;
}

/* =====================================================================================================
   Shared pieces
   ===================================================================================================== */
const cell = (k, v, cls = "") => `<div><span>${esc(k)}</span><b class="num ${cls}">${v}</b></div>`;
function statsGrid(a){
  return `<div class="pd-stats pdx-stats">${cell("Positions value", a.value != null ? kUsd(a.value) : "--")}${cell("Profit/Loss", a.pnl != null ? kUsd(a.pnl, true) : "--", sgn(a.pnl))}${cell("Volume traded", a.vol != null ? kUsd(a.vol) : "--")}
    ${cell("Markets traded", a.markets != null ? fmt(a.markets, 0) : "--")}${cell("Biggest win", a.big > 0 ? kUsd(a.big, true) : "--", a.big > 0 ? "up" : "")}${cell("Win rate", a.winRate != null ? fmt(a.winRate, 1) + "%" : "--")}</div>`;
}
const catChips = list => list && list.length ? `<div class="pdx-cats">${list.slice(0, 5).map(c => `<span class="pdx-cat"><b>${esc(c.l)}</b><small class="num">${c.pct < 1 ? "<1" : fmt(c.pct, 0)}%</small></span>`).join("")}</div>` : `<div class="pd-fine">No category data yet.</div>`;
const copyBtnHtml = (w, on) => `<button type="button" class="pdx-cpb${on ? " on" : ""}" data-copy="${esc(w)}" aria-label="${on ? "Copying this trader. Open copy settings" : "Copy this trader"}">${on ? ic("check", 14, 2.6) + "<span>Copying</span>" : cpIc(14, 2.2) + "<span>Copy</span>"}</button>`;

/* =====================================================================================================
   Item 3: full trader profile  PDX.openProfile(wallet, {name, img})
   ===================================================================================================== */
function openProfile(wallet, meta = {}){
  const w = walletOf(wallet); if (!isW(w)) return toast("This trader has no public wallet address", "info");
  const L = layer("Trader profile", "pdx-prof"), q = s => L.el.querySelector(s);
  let A = null, range = ss.get("pr", "all"), tab = "pos", act = null, actCur = "", actBusy = false, actErr = false, alive = true;
  const nm0 = meta.name || wShort(w), pmUrl = "https://polymarket.com/profile/" + w;
  L.body.innerHTML = `<section class="pd-sec pdx-ph" data-ph></section>
    <section class="pd-sec pdx-st" data-st>${spin(110)}</section>
    <section class="pd-sec pd-pnl pdx-pnl"><div class="pd-pnl-h"><div><span>Profit/Loss</span><b class="num" data-pv>--</b><small data-pt>${esc(PNLR[range][2])}</small></div><div class="pd-tfs sm" role="tablist" aria-label="Range">${[["1d", "1D"], ["1w", "1W"], ["1m", "1M"], ["all", "ALL"]].map(([k, l]) => `<button type="button" role="tab" data-pr="${k}" class="${k === range ? "on" : ""}" aria-selected="${k === range}">${l}</button>`).join("")}</div></div><div class="pd-chart pdx-chart" data-pc>${spin(160)}</div></section>
    <section class="pd-sec"><div class="pd-tabs" role="tablist"><button type="button" role="tab" data-ptab="pos" class="on" aria-selected="true">Positions</button><button type="button" role="tab" data-ptab="hist" aria-selected="false">History</button></div><div data-pl>${spin(120)}</div></section>`;
  L.offs.push(() => { alive = false; });
  function head(){
    const a = A || {}, name = a.name || nm0, im = a.img || meta.img || "", copying = !!findCopy(w, true);
    q("[data-ph]").innerHTML = `<div class="pdx-ph-t">${avPic(name, im, 68)}<div class="pdx-ph-m"><h2>${esc(name)}</h2>
        <button type="button" class="pdx-addr" data-caddr aria-label="Copy wallet address"><span class="num">${esc(wShort(w))}</span>${ic("copy", 13, 2)}</button>
        <small>${a.joined ? "Joined " + new Date(a.joined).toLocaleDateString("en-US", {month: "short", year: "numeric"}) : ""}${a.joined && a.views ? " · " : ""}${a.views ? fmt(a.views, 0) + " views" : ""}</small></div></div>
      ${a.bio ? `<p class="pdx-bio">${esc(a.bio)}</p>` : ""}
      <div class="pdx-ph-b"><button type="button" class="btn btn-primary" data-pcopy>${copying ? ic("check", 16, 2.2) : cpIc(16, 2.2)}${copying ? "Copying · Settings" : "Copy trader"}</button><a class="btn btn-ghost" href="${esc(pmUrl)}" target="_blank" rel="noopener noreferrer">View on Polymarket ${ic("share", 15)}</a></div>`;
  }
  function stats(){
    const box = q("[data-st]"); if (!box) return;
    if (A === false){ box.innerHTML = errBox("Couldn't load this profile", "Check your connection and try again."); return; }
    if (!A){ box.innerHTML = spin(110); return; }
    box.innerHTML = statsGrid(A) + `<h4 class="pdx-sub">Categories</h4><div data-cats>${spin(40)}</div>`;
    categories(w).then(c => { const b = q("[data-cats]"); if (b) b.innerHTML = catChips(c); }).catch(() => { const b = q("[data-cats]"); if (b) b.innerHTML = `<div class="pd-fine">No category data yet.</div>`; });
  }
  async function chart(){
    const box = q("[data-pc]"), v = q("[data-pv]"), t = q("[data-pt]"), r = range; if (!box) return;
    t.textContent = PNLR[r][2]; box.innerHTML = spin(160);
    try {
      const pts = await pnlHist(w, r); if (!alive || r !== range) return;
      if (pts.length < 2){ v.textContent = "--"; v.className = "num"; box.innerHTML = `<div class="pd-ch-empty" style="height:160px">No profit/loss history for this range</div>`; return; }
      const base = r === "all" ? 0 : pts[0][1], s = pts.map(p => [p[0], p[1] - base]), cur = s[s.length - 1][1];
      v.textContent = kUsd(cur, true); v.className = "num " + (cur >= 0 ? "up" : "down");
      B.drawChart(box, [{pts: s, color: cur >= 0 ? "var(--up)" : "var(--down)", name: "PnL"}], {h: 170, fmt: x => kUsd(x, true), zero: true, label: "Profit and loss chart, " + PNLR[r][2], padR: 62});
    } catch { if (alive && r === range){ v.textContent = "--"; box.innerHTML = `<div class="pd-ch-empty" style="height:160px">Couldn't load the chart <button type="button" data-prre>Retry</button></div>`; } }
  }
  function list(){
    const box = q("[data-pl]"); if (!box) return;
    if (tab === "pos"){
      if (A === false){ box.innerHTML = errBox("Couldn't load positions", "Check your connection and try again."); return; }
      if (!A){ box.innerHTML = spin(120); return; }
      const P = A.open || [];
      box.innerHTML = P.length ? `<div class="pdx-pl">${P.slice(0, 60).map(x => { const o = +x.outcome_index === 1 ? 1 : 0, cost = (+x.current_size || 0) * (+x.avg_price || 0), pnl = x.unrealized_pnl != null ? +x.unrealized_pnl || 0 : (+x.current_value || 0) - cost, pct = cost > 0 ? pnl / cost * 100 : 0, slug = x.event_slug || x.slug;
        return `<a class="pdx-pr" ${slug ? `href="#/predict/m/${encodeURIComponent(slug)}"` : ""}>${x.icon ? `<img class="pd-img sm" src="${esc(x.icon)}" alt="" loading="lazy" decoding="async" onerror="this.style.visibility='hidden'">` : `<span class="pd-img sm pd-img-ph">${ic("target", 16)}</span>`}
          <div class="pdx-pr-m"><b>${esc(x.title || x.event_title || "Market")}</b><span><span class="pd-pill ${o ? "no" : "yes"}">${esc(String(x.outcome || (o ? "No" : "Yes")))}</span><span class="num">${shr(+x.current_size || 0)} sh · ${cents(+x.avg_price || 0)} → ${cents(+x.current_price || 0)}</span></span></div>
          <div class="pdx-pr-r"><b class="num">${kUsd(+x.current_value || 0)}</b><small class="num ${sgn(pnl)}">${kUsd(pnl, true)} (${pctS(pct)})</small></div></a>`; }).join("")}</div>${A.openMore || P.length > 60 ? `<div class="pd-fine">Showing the ${fmt(Math.min(60, P.length), 0)} largest positions.</div>` : ""}`
        : emptyBox("pie", "No open positions", "This trader has no open positions right now.");
      return;
    }
    if (act === null){ box.innerHTML = actErr ? errBox("Couldn't load history", "Check your connection and try again.", "data-actre") : spin(120); if (!actErr) moreAct(); return; }
    box.innerHTML = act.length ? `<div class="pd-pf-r pdx-hl">${act.map(x => `<a ${x.event_slug || x.slug ? `href="#/predict/m/${encodeURIComponent(x.event_slug || x.slug)}"` : ""}><span><b class="pdx-hl-t">${esc(x.title || "Market")}</b><span>${actText(x)}</span></span><small>${ago((+x.timestamp || 0) * 1000)}</small></a>`).join("")}</div>
      ${actCur ? `<div class="pd-foot"><button type="button" class="pd-more-b" data-actmore ${actBusy ? "disabled" : ""}>${actBusy ? '<span class="pd-spin" style="width:16px;height:16px;vertical-align:-3px"></span>' : "Load more"}</button></div>` : ""}`
      : emptyBox("history", "No history yet", "Trades and redemptions of this trader show up here.");
  }
  async function moreAct(){
    if (actBusy) return; actBusy = true; actErr = false;
    try { const d = await getJ(`${DAPI}/activity?user=${w}&limit=40` + (actCur ? "&cursor=" + encodeURIComponent(actCur) : ""), {}, 12000); if (!alive) return;
      act = (act || []).concat(d.data || []); actCur = d.pagination && d.pagination.has_more ? d.pagination.next_cursor : "";
    } catch { if (act === null) actErr = true; else toast("Couldn't load more", "bad"); }
    finally { actBusy = false; if (alive && tab === "hist") list(); }
  }
  function load(force){
    A = null; stats(); list();
    analyse(w, force).then(a => { if (!alive) return; A = a; head(); stats(); list(); }).catch(() => { if (!alive) return; A = false; stats(); list(); });
  }
  L.el.addEventListener("click", e => {
    const t = e.target;
    if (t.closest("[data-caddr]")){ hap(6); U.copyText(w, "Wallet address copied"); return; }
    if (t.closest("[data-pcopy]")){ hap(8); openCopy(w, {name: (A && A.name) || nm0, img: (A && A.img) || meta.img || ""}); return; }
    const pr = t.closest("[data-pr]"); if (pr){ range = pr.dataset.pr; ss.set("pr", range); L.el.querySelectorAll("[data-pr]").forEach(b => { b.classList.toggle("on", b === pr); b.setAttribute("aria-selected", b === pr); }); hap(6); chart(); return; }
    if (t.closest("[data-prre]")){ delete PC[w + range]; chart(); return; }
    const tb = t.closest("[data-ptab]"); if (tb){ tab = tb.dataset.ptab; L.el.querySelectorAll("[data-ptab]").forEach(b => { b.classList.toggle("on", b === tb); b.setAttribute("aria-selected", b === tb); }); hap(6); list(); return; }
    if (t.closest("[data-xretry]")){ load(true); return; }
    if (t.closest("[data-actre]")){ actErr = false; act = null; list(); return; }
    if (t.closest("[data-actmore]")){ moreAct(); list(); return; }
  });
  L.offs.push(bus.on("pdxcopy", () => { if (alive) head(); }));
  head(); load(); chart();
  return L;
}

/* =====================================================================================================
   Item 2: copy trading — state, engine, set-up layer, screen
   ===================================================================================================== */
function ST(){
  const s = store.s; let c = s.pdCopy;
  if (!c || typeof c !== "object") c = s.pdCopy = {copies: [], log: []};
  if (!Array.isArray(c.copies)) c.copies = []; if (!Array.isArray(c.log)) c.log = [];
  return c;
}
const persist = () => { try { store.save(); } catch {} };
const changed = () => { persist(); bus.emit("pdxcopy"); };
function findCopy(w, activeOnly){ w = String(w || "").toLowerCase(); return ST().copies.find(c => c.w === w && (!activeOnly || c.active)) || null; }
const holdsOf = c => Object.entries(c.hold || {}).filter(([, h]) => h && h.sh > 0.0001);
/* live value of copied shares: the position's current price (order-book midpoint) or the last fill price */
function holdPx(tk, h){ const p = B.findPos(tk); if (p && p.shares > 0){ const v = B.posValue(p) / p.shares; if (v > 0){ h.px = v; return v; } } return h.px || h.avg || 0; }
function copyStats(c){
  let cost = 0, val = 0; holdsOf(c).forEach(([tk, h]) => { cost += h.cost; val += h.sh * holdPx(tk, h); });
  const pnl = (c.realized || 0) + val - cost; return {alloc: cost, val, pnl, roi: (c.spent || 0) > 0 ? pnl / c.spent * 100 : 0};
}
/* positions closed outside the copy (manual sell, cash-out, market resolved): move that part of the hold to realized */
function reconcile(c){
  if (ENG.ordering) return false;   /* the engine's own order is in flight: it books the change itself */
  let ch = false; const d = B.data();
  holdsOf(c).forEach(([tk, h]) => {
    const p = B.findPos(tk), have = p ? p.shares : 0; if (h.sh <= have + 1e-4) return;
    const gone = h.sh - Math.max(0, have), last = d.history.find(x => x.token === tk && /^(sell|won|lost|fill)$/.test(x.kind) && x.t >= (h.t || 0));
    const px = last ? +last.price || 0 : holdPx(tk, h), basis = h.cost * gone / h.sh;
    c.realized = r2((c.realized || 0) + gone * px - basis); h.cost = Math.max(0, h.cost - basis); h.sh = Math.max(0, h.sh - gone); ch = true;
    if (h.sh < 1e-4) delete c.hold[tk];
  });
  return ch;
}
function logIt(e){ const S = ST(); S.log.unshift(Object.assign({id: U.uid(), t: now()}, e)); if (S.log.length > 200) S.log.length = 200; }
const tKey = x => [x.transaction_hash || "", x.token_id || "", x.side || "", x.size || "", x.price || "", x.timestamp || ""].join("|");
async function mirrorBuy(c, g){
  const x = g.rows[g.rows.length - 1], cp = {name: c.name, w: c.w}, title = x.title || "Market", out = x.outcome || "";
  let amt = c.mode === "pct" ? g.usd * (c.pct || 0) / 100 : +c.amt || 0;
  const room = (+c.max || 0) - copyStats(c).alloc, cap = B.cfg().maxBet;
  /* skipped trade: line in the copy log + (except tiny trades) a "Skipped" note in the prediction history; repeated reasons are noted once per 10 min */
  const skip = (why, k) => { const sk = c.sk || (c.sk = {}); if (k !== "err" && now() - (sk[k] || 0) < 600e3) return; sk[k] = now();
    if (k !== "min") B.note({q: title, note: why, cp: cp.name, cpw: cp.w, amount: 0, slug: x.event_slug || x.slug});
    logIt({w: c.w, name: c.name, kind: "skip", q: title, outcome: out, note: why, tt: +x.timestamp || 0, slug: x.event_slug || x.slug}); };
  amt = r2(Math.min(amt, room, cap));
  if (room < 1) return skip(`Not copied: max allocation of ${usd(c.max)} reached`, "max");
  if (!(amt >= 1)) return skip(`Not copied: ${usd(Math.max(0, amt))} is below the $1 minimum`, "min");
  if (B.bal() + 1e-9 < amt) return skip(`Not copied: insufficient balance for ${usd(amt)}`, "bal");
  try {
    ENG.ordering = true; let r; try { r = await B.buy({eslug: x.event_slug || x.slug, cid: x.condition_id, token: String(x.token_id), oi: x.outcome_index, amount: amt, cp}); } finally { ENG.ordering = false; }
    const f = r.fill || {};
    const h = (c.hold[r.token] ||= {sh: 0, cost: 0, tsz: 0, t: now(), q: r.q, outcome: r.outcome});
    h.sh += +f.shares || 0; h.cost = r2(h.cost + (+f.amount || amt)); h.tsz += g.size; h.avg = h.sh ? h.cost / h.sh : 0; h.px = +f.avg || h.px;
    c.n = (c.n || 0) + 1; c.spent = r2((c.spent || 0) + (+f.amount || amt));
    logIt({w: c.w, name: c.name, kind: "buy", q: r.q || title, outcome: r.outcome || out, shares: +f.shares || 0, price: +f.avg || 0, amount: +f.amount || amt, tsh: g.size, tpx: g.size ? g.usd / g.size : 0, tt: +x.timestamp || 0, slug: r.slug});
    U.fx && U.fx("open"); toast(`Copied ${c.name}: Bought ${shr(+f.shares || 0)} ${r.outcome} at ${cents(+f.avg || 0)} · ${usd(+f.amount || amt)}`, "ok", 3600);
    B.notif("Trade copied", `${c.name}: Bought ${shr(+f.shares || 0)} ${r.outcome} at ${cents(+f.avg || 0)} · ${r.q}`, "ok");
  } catch (e){ skip("Not copied: " + (e && e.message || "order failed"), "err"); }
}
async function mirrorSell(c, g){
  const x = g.rows[g.rows.length - 1], tk = String(x.token_id), h = c.hold[tk]; if (!h || !(h.sh > 0)) return;
  let frac = 1;
  try { const d = await getJ(`${DAPI}/positions?user=${c.w}&condition=${x.condition_id}&limit=20`, {}, 9000), p = (d.data || []).find(r => String(r.token_id) === tk);
    const rest = p ? Math.max(0, +p.current_size || 0) : 0; frac = g.size / (g.size + rest); } catch { frac = h.tsz > 0 ? Math.min(1, g.size / h.tsz) : 1; }
  if (!(frac > 0)) return; if (frac > .98) frac = 1;
  const want = h.sh * frac, cp = {name: c.name, w: c.w};
  try {
    const before = h.sh; ENG.ordering = true; let r; try { r = await B.sell({token: tk, shares: want, cp}); } finally { ENG.ordering = false; }
    const f = r.fill || {}, sold = Math.min(before, +f.shares || 0), basis = before ? h.cost * sold / before : 0;
    h.sh = Math.max(0, before - sold); h.cost = Math.max(0, h.cost - basis); h.tsz = Math.max(0, h.tsz - g.size); c.realized = r2((c.realized || 0) + (+f.amount || 0) - basis);
    if (h.sh < 1e-4) delete c.hold[tk]; c.n = (c.n || 0) + 1;
    logIt({w: c.w, name: c.name, kind: "sell", q: r.q || x.title, outcome: r.outcome || x.outcome, shares: sold, price: +f.avg || 0, amount: +f.amount || 0, pnl: (+f.amount || 0) - basis, tsh: g.size, tpx: g.size ? g.usd / g.size : 0, tt: +x.timestamp || 0, slug: x.event_slug || x.slug});
    U.fx && U.fx((+f.amount || 0) - basis >= 0 ? "claim" : "close"); toast(`Copied ${c.name}: Sold ${shr(sold)} ${r.outcome} at ${cents(+f.avg || 0)} · ${usd(+f.amount || 0)}`, "ok", 3600);
    B.notif("Trade copied", `${c.name}: Sold ${shr(sold)} ${r.outcome} at ${cents(+f.avg || 0)} · ${r.q}`, "ok");
  } catch (e){ B.note({q: x.title || "Market", note: "Sell not copied: " + (e && e.message || "order failed"), cp: c.name, cpw: c.w, slug: x.event_slug || x.slug}); }
}
async function pollCopy(c){
  const d = await getJ(`${DAPI}/activity?user=${c.w}&limit=50`, {}, 12000);
  const seen = new Set(c.seen || []), rows = (d.data || []).filter(x => String(x.type || "TRADE").toUpperCase() === "TRADE" && (+x.timestamp || 0) * 1000 > c.start && !seen.has(tKey(x)) && x.token_id);
  if (!rows.length) return;
  rows.forEach(x => seen.add(tKey(x))); c.seen = [...seen].slice(-300); c.last = Math.max(c.last || 0, ...rows.map(x => +x.timestamp || 0)); persist();
  /* fills of the same token and side in one poll become one mirrored order (oldest first) */
  const groups = []; rows.sort((a, b) => (+a.timestamp || 0) - (+b.timestamp || 0)).forEach(x => {
    const side = String(x.side).toUpperCase() === "SELL" ? "SELL" : "BUY", k = x.token_id + side; let g = groups.find(y => y.k === k);
    if (!g) groups.push(g = {k, side, rows: [], size: 0, usd: 0}); g.rows.push(x); g.size += +x.size || 0; g.usd += +x.usdc_size || (+x.size || 0) * (+x.price || 0); });
  for (const g of groups){ if (!c.active) break; if (g.side === "BUY") await mirrorBuy(c, g); else await mirrorSell(c, g); changed(); }
}
/* one app-wide engine (guarded against a second start) */
const ENG = window.__pdxEngine || (window.__pdxEngine = {iv: 0, busy: false});
async function engineTick(){
  if (ENG.busy || document.hidden) return; const list = ST().copies.filter(c => c.active); if (!list.length){ engine(); return; }
  ENG.busy = true;
  try { for (const c of list){ try { await pollCopy(c); } catch {} } let ch = false; ST().copies.forEach(c => { if (reconcile(c)) ch = true; }); if (ch) changed(); }
  finally { ENG.busy = false; }
}
function engine(){
  const any = ST().copies.some(c => c.active);
  if (any && !ENG.iv){ ENG.iv = setInterval(() => { engineTick().catch(() => {}); }, 15000); setTimeout(() => { engineTick().catch(() => {}); }, 1200); }
  else if (!any && ENG.iv){ clearInterval(ENG.iv); ENG.iv = 0; }
}
if (!ENG.started){ ENG.started = true;
  document.addEventListener("visibilitychange", () => { if (!document.hidden && ENG.iv) setTimeout(() => engineTick().catch(() => {}), 600); });
  B.onChange(() => { let ch = false; ST().copies.forEach(c => { if (reconcile(c)) ch = true; }); if (ch){ persist(); bus.emit("pdxcopy"); } });
  setTimeout(engine, 2500);
}
function startCopy(w, meta, set){
  const S = ST(); let c = findCopy(w);
  if (c && c.active){ Object.assign(c, set); changed(); toast("Copy settings updated", "ok"); return c; }
  if (c){ S.copies = S.copies.filter(x => x !== c); Object.assign(c, set, {active: true, start: now(), stopped: null}); }   /* copy again: keeps its copied positions and PnL */
  else c = Object.assign({id: U.uid(), w, name: meta.name || wShort(w), img: meta.img || "", start: now(), active: true, n: 0, spent: 0, realized: 0, hold: {}, seen: [], last: 0}, set);
  S.copies.unshift(c); changed(); engine(); U.fx && U.fx("notify");
  toast(`Copying ${c.name}. New trades from now on are mirrored`, "ok", 3400); return c;
}
function stopCopy(c){ c.active = false; c.stopped = now(); changed(); engine(); toast(`Stopped copying ${c.name}. Your positions stay open`, "info", 3200); }

/* copy set-up: analysed profile card + settings + Start copying */
function openCopy(wallet, meta = {}){
  const w = walletOf(wallet); if (!isW(w)) return toast("Enter a valid Polymarket wallet address", "bad");
  const ex = findCopy(w, true), L = layer(ex ? "Copy settings" : "Copy trader", "pdx-cpl"), q = s => L.el.querySelector(s);
  const st = {mode: ex ? ex.mode : "fixed", amt: ex ? String(ex.amt) : "10", pct: ex ? String(ex.pct) : "10", max: ex ? String(ex.max) : "100"};
  let A = null, alive = true; L.offs.push(() => { alive = false; });
  L.body.innerHTML = `<section class="pd-sec pdx-card" data-ca>${spin(150)}</section>
    <section class="pd-sec pdx-set"><h3 class="pd-h3">Copy settings</h3>
      <div class="pdx-seg" role="radiogroup" aria-label="Amount per trade"><button type="button" role="radio" data-mode="fixed">Fixed amount</button><button type="button" role="radio" data-mode="pct">% of their trade</button></div>
      <label class="pdx-fl" for="pdxAmt" data-al></label><div class="pdx-in"><input id="pdxAmt" data-amt inputmode="decimal" autocomplete="off"><span data-au></span></div><small class="pdx-hint" data-ah></small>
      <label class="pdx-fl" for="pdxMax">Max total allocation</label><div class="pdx-in"><input id="pdxMax" data-max inputmode="decimal" autocomplete="off" value="${esc(st.max)}"><span>USDT</span></div><small class="pdx-hint">Copying pauses buying when the open copied positions reach this amount.</small>
      <div class="pdx-balr"><span>Prediction balance <b class="num" data-cbal>${usd(B.bal())}</b></span><button type="button" data-cadd>${ic("plus", 14, 2.4)}Add funds</button></div>
      <p class="pdx-err" data-cerr role="alert" hidden></p>
      <button type="button" class="btn btn-primary pdx-go" data-cgo>${ex ? "Save settings" : "Start copying"}</button>
      ${ex ? `<button type="button" class="btn btn-ghost pdx-go" data-cstop>Stop copying</button>` : ""}
      <p class="pd-fine">Only new trades are copied, starting now. Buys are placed at the live order-book price; when the trader sells, the same share of your copied position is sold. Copied trades show in your Portfolio and History. You can lose the amount you copy.</p></section>`;
  const num = v => parseFloat(String(v).replace(/,/g, ""));
  function modeUi(){
    L.el.querySelectorAll("[data-mode]").forEach(b => { const on = b.dataset.mode === st.mode; b.classList.toggle("on", on); b.setAttribute("aria-checked", on); });
    q("[data-al]").textContent = st.mode === "pct" ? "Percent of each of their trades" : "Amount per trade";
    const i = q("[data-amt]"); i.value = st.mode === "pct" ? st.pct : st.amt; q("[data-au]").textContent = st.mode === "pct" ? "%" : "USDT";
    q("[data-ah]").textContent = st.mode === "pct" ? "Example: they buy $500 and you copy 10% = $50 (minimum $1 per trade)." : "Each new buy of this trader is copied with this amount.";
  }
  function card(){
    const box = q("[data-ca]"); if (!box) return;
    if (A === false){ box.innerHTML = errBox("Couldn't load this trader", "Check your connection and try again."); return; }
    if (!A){ box.innerHTML = spin(150); return; }
    const name = A.name || meta.name || wShort(w);
    box.innerHTML = `<div class="pdx-ph-t">${avPic(name, A.img || meta.img, 52)}<div class="pdx-ph-m"><h2>${esc(name)}</h2><span class="num pdx-w">${esc(wShort(w))}</span></div><button type="button" class="pdx-lnk" data-cprof>Profile ${ic("chev", 14)}</button></div>
      <div class="pd-stats pdx-stats">${cell("Profit/Loss", A.pnl != null ? kUsd(A.pnl, true) : "--", sgn(A.pnl))}${cell("Volume", A.vol != null ? kUsd(A.vol) : "--")}${cell("Win rate", A.winRate != null ? fmt(A.winRate, 1) + "%" : "--")}
        ${cell("Open positions", A.open ? fmt(A.open.length, 0) + (A.openMore ? "+" : "") : "--")}${cell("Markets traded", A.markets != null ? fmt(A.markets, 0) : "--")}${cell("Positions value", A.value != null ? kUsd(A.value) : "--")}</div>
      <h4 class="pdx-sub">Categories</h4><div data-ccat>${spin(40)}</div>${A.winRate != null ? `<div class="pd-fine">Win rate from the last ${fmt(A.winN, 0)} closed positions.</div>` : ""}`;
    categories(w).then(c => { const b = q("[data-ccat]"); if (b) b.innerHTML = catChips(c); }).catch(() => { const b = q("[data-ccat]"); if (b) b.innerHTML = `<div class="pd-fine">No category data yet.</div>`; });
  }
  const err = t => { const e = q("[data-cerr]"); e.textContent = t || ""; e.hidden = !t; };
  q("[data-amt]").addEventListener("input", e => { const v = e.target.value.replace(/[^\d.]/g, ""); e.target.value = v; if (st.mode === "pct") st.pct = v; else st.amt = v; err(""); });
  q("[data-max]").addEventListener("input", e => { e.target.value = e.target.value.replace(/[^\d.]/g, ""); st.max = e.target.value; err(""); });
  L.el.addEventListener("click", e => {
    const t = e.target, m = t.closest("[data-mode]");
    if (m){ st.mode = m.dataset.mode; hap(6); modeUi(); return; }
    if (t.closest("[data-cadd]")){ B.transfer(); return; }
    if (t.closest("[data-cprof]")){ openProfile(w, {name: (A && A.name) || meta.name, img: (A && A.img) || meta.img}); return; }
    if (t.closest("[data-xretry]")){ load(true); return; }
    if (t.closest("[data-cstop]")){ const c = findCopy(w, true); if (c){ stopCopy(c); L.back(); } return; }
    if (t.closest("[data-cgo]")){
      const amt = num(st.amt), pct = num(st.pct), max = num(st.max);
      if (st.mode === "fixed" && !(amt >= 1)) return err("Amount per trade must be at least 1 USDT.");
      if (st.mode === "pct" && !(pct > 0 && pct <= 100)) return err("Percent must be between 0.1 and 100.");
      if (!(max >= 1)) return err("Max total allocation must be at least 1 USDT.");
      if (st.mode === "fixed" && max < amt) return err("Max total allocation must be at least the amount per trade.");
      if (st.mode === "fixed" && amt > B.cfg().maxBet) return err(`Max per order is ${usd(B.cfg().maxBet)}.`);
      hap(12); const name = (A && A.name) || meta.name || wShort(w), img = (A && A.img) || meta.img || "";
      startCopy(w, {name, img}, {mode: st.mode, amt: st.mode === "fixed" ? r2(amt) : +(findCopy(w) || {}).amt || 10, pct: st.mode === "pct" ? pct : +(findCopy(w) || {}).pct || 10, max: r2(max), name, img});
      if (B.bal() < 1) setTimeout(() => toast("Add funds to your Prediction wallet so trades can be copied", "info", 3600), 600);
      L.back();
    }
  });
  const ob = bus.on("balance", () => { const b = q("[data-cbal]"); if (b) b.textContent = usd(B.bal()); }); L.offs.push(ob);
  function load(force){ A = null; card(); analyse(w, force).then(a => { if (alive){ A = a; card(); } }).catch(() => { if (alive){ A = false; card(); } }); }
  modeUi(); load();
  return L;
}

/* =====================================================================================================
   Item 1: leaderboard screen
   ===================================================================================================== */
function lbRow(r, sort){
  const main = sort === "VOLUME" ? kUsd(r.vol) : kUsd(r.pnl, true), sub = sort === "VOLUME" ? `PnL <span class="num ${sgn(r.pnl)}">${kUsd(r.pnl, true)}</span>` : `Vol <span class="num">${kUsd(r.vol)}</span>`;
  return `<div class="pdx-lr" data-prof="${esc(r.w)}" data-n="${esc(r.name)}" data-i="${esc(r.img)}" role="button" tabindex="0" aria-label="${esc(r.name)}, rank ${r.rank}">
    <span class="pdx-rk${r.rank <= 3 ? " t" + r.rank : ""}">${r.rank}</span>${avPic(r.name, r.img, 36)}
    <div class="pdx-lm"><b>${esc(r.name)}</b><small>${sub}</small></div>
    <div class="pdx-lv"><b class="num ${sort === "VOLUME" ? "" : sgn(r.pnl)}">${main}</b></div>${copyBtnHtml(r.w, !!findCopy(r.w, true))}</div>`;
}
function mountLeaderboard(root){
  let cat = ss.get("lc", "overall"), tp = ss.get("lt", "week"), sort = ss.get("ls", "PNL"), rows = null, next = "", err = false, busy = false, seq = 0, alive = true;
  if (!CATS.some(c => c[0] === cat)) cat = "overall"; if (!TPS.some(t => t[0] === tp)) tp = "week"; if (sort !== "VOLUME") sort = "PNL";
  root.innerHTML = `<div class="pdx pdx-lb">
    <section class="pd-sec pdx-lbh"><div class="pdx-lbt"><h3 class="pd-h3">${ic("trophy", 18, 2)}Leaderboard</h3><div class="pd-tfs sm" role="tablist" aria-label="Time">${TPS.map(([k, l]) => `<button type="button" role="tab" data-tp="${k}">${l}</button>`).join("")}</div></div>
      <div class="pd-chips-row pdx-chips" role="tablist" aria-label="Category">${CATS.map(([k, l]) => `<button type="button" role="tab" data-cat="${k}">${l}</button>`).join("")}</div>
      <div class="pdx-sortr"><span>Rank by</span><div class="pdx-seg sm" role="radiogroup" aria-label="Rank by"><button type="button" role="radio" data-sort="PNL">Profit/Loss</button><button type="button" role="radio" data-sort="VOLUME">Volume</button></div></div></section>
    <section class="pd-sec pdx-lbl"><div data-lb>${spin(240)}</div></section>
    <p class="pd-fine">Live Polymarket leaderboard. Tap a trader to see the full profile, or Copy to mirror their new trades.</p></div>`;
  const q = s => root.querySelector(s);
  const ui = () => {
    root.querySelectorAll("[data-tp]").forEach(b => { const on = b.dataset.tp === tp; b.classList.toggle("on", on); b.setAttribute("aria-selected", on); });
    root.querySelectorAll("[data-cat]").forEach(b => { const on = b.dataset.cat === cat; b.classList.toggle("on", on); b.setAttribute("aria-selected", on); });
    root.querySelectorAll("[data-sort]").forEach(b => { const on = b.dataset.sort === sort; b.classList.toggle("on", on); b.setAttribute("aria-checked", on); });
  };
  function draw(){
    const box = q("[data-lb]"); if (!box) return;
    if (err && !rows){ box.innerHTML = errBox("Couldn't load the leaderboard", "Check your connection and try again."); return; }
    if (!rows){ box.innerHTML = spin(240); return; }
    box.innerHTML = rows.length ? `<div class="pdx-lh"><span>#</span><span>Trader</span><span>${sort === "VOLUME" ? "Volume" : "Profit/Loss"}</span></div><div class="pdx-ll">${rows.map(r => lbRow(r, sort)).join("")}</div>
      ${next ? `<div class="pd-foot"><button type="button" class="pd-more-b" data-lmore ${busy ? "disabled" : ""}>${busy ? '<span class="pd-spin" style="width:16px;height:16px;vertical-align:-3px"></span>' : "Load more"}</button></div>` : `<div class="pd-end">End of the list</div>`}`
      : emptyBox("trophy", "No traders yet", "Nobody is ranked in this category for this period.");
  }
  async function load(more){
    const my = ++seq; if (!more){ rows = null; next = ""; err = false; draw(); }
    busy = true; if (more) draw();
    try { const r = await leaderboard(cat, tp, sort, more ? next : ""); if (!alive || my !== seq) return; const have = new Set((rows || []).map(x => x.w)); rows = (more ? rows : []).concat(r.rows.filter(x => !have.has(x.w))); next = r.next || ""; err = false; }
    catch { if (!alive || my !== seq) return; if (more) toast("Couldn't load more", "bad"); else err = true; }
    finally { if (my === seq){ busy = false; draw(); } }
  }
  const onClick = e => {
    const t = e.target;
    const cb = t.closest("[data-copy]"); if (cb){ e.stopPropagation(); hap(8); const r = t.closest("[data-prof]"); openCopy(cb.dataset.copy, {name: r ? r.dataset.n : "", img: r ? r.dataset.i : ""}); return; }
    const b = t.closest("[data-tp],[data-cat],[data-sort]");
    if (b){ if (b.dataset.tp){ if (tp === b.dataset.tp) return; tp = b.dataset.tp; ss.set("lt", tp); } else if (b.dataset.cat){ if (cat === b.dataset.cat) return; cat = b.dataset.cat; ss.set("lc", cat); b.scrollIntoView({block: "nearest", inline: "nearest", behavior: "smooth"}); } else { if (sort === b.dataset.sort) return; sort = b.dataset.sort; ss.set("ls", sort); }
      hap(6); ui(); load(false); return; }
    if (t.closest("[data-lmore]")){ if (!busy) load(true); return; }
    if (t.closest("[data-xretry]")){ load(false); return; }
    const r = t.closest("[data-prof]"); if (r){ hap(6); openProfile(r.dataset.prof, {name: r.dataset.n, img: r.dataset.i}); }
  };
  const onKeyR = e => { if ((e.key === "Enter" || e.key === " ") && e.target.matches && e.target.matches("[data-prof]")){ e.preventDefault(); e.target.click(); } };
  root.addEventListener("click", onClick); root.addEventListener("keydown", onKeyR);
  const off = bus.on("pdxcopy", () => { if (rows) draw(); });
  ui(); load(false);
  return () => { alive = false; off(); root.removeEventListener("click", onClick); root.removeEventListener("keydown", onKeyR); };
}

/* =====================================================================================================
   Item 2 screen: #/predict/copy
   ===================================================================================================== */
function mountCopy(root){
  let alive = true, top = null, topErr = false, logN = 30;
  const offs = [], q = s => root.querySelector(s);
  root.innerHTML = `<div class="pdx pdx-cp">
    <section class="pd-sec"><h3 class="pd-h3">${ic("copy", 18, 2)}Copy a trader</h3>
      <p class="pdx-lead">Mirror the new trades of any Polymarket trader into your Prediction portfolio, at the live price.</p>
      <form class="pdx-addf" data-addf novalidate><div class="pdx-in pdx-addr-in"><input data-addr placeholder="Paste wallet address 0x…" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Polymarket wallet address"></div><button type="submit" class="btn btn-primary">Analyse</button></form>
      <p class="pdx-err" data-aerr role="alert" hidden></p></section>
    <section class="pd-sec"><h3 class="pd-h3">Active copies <small data-acn></small></h3><div data-act></div></section>
    <section class="pd-sec"><div class="pdx-sech"><h3 class="pd-h3">Top traders <small>This week</small></h3><a class="pdx-lnk" href="#/predict/leaderboard">Leaderboard ${ic("chev", 14)}</a></div><div data-top>${spin(160)}</div></section>
    <section class="pd-sec"><h3 class="pd-h3">Copied trades</h3><div data-log></div></section></div>`;
  function actives(){
    const S = ST(), box = q("[data-act]"); if (!box) return;
    S.copies.forEach(reconcile);
    const list = S.copies.filter(c => c.active || holdsOf(c).length || c.n);
    q("[data-acn]").textContent = list.filter(c => c.active).length ? `${list.filter(c => c.active).length} running` : "";
    box.innerHTML = list.length ? `<div class="pdx-cl">${list.map(c => { const s = copyStats(c);
      return `<div class="pdx-cc${c.active ? "" : " off"}" data-cw="${esc(c.w)}"><div class="pdx-cc-h">${avPic(c.name, c.img, 40)}<div class="pdx-cc-m"><b>${esc(c.name)}</b><small>${c.active ? `<i class="pdx-dot"></i>Copying since ${esc(ago(c.start))}` : "Stopped"} · ${c.mode === "pct" ? fmt(c.pct, c.pct % 1 ? 1 : 0) + "% of their trade" : usd(c.amt) + " per trade"} · max ${usd(c.max)}</small></div></div>
        <div class="pdx-cg">${cell("Allocated", usd(s.alloc))}${cell("PnL", usdS(s.pnl), sgn(s.pnl))}${cell("Copied trades", fmt(c.n || 0, 0))}</div>
        <div class="pdx-cc-b"><button type="button" class="pdx-sb" data-cprofw="${esc(c.w)}">Profile</button>${c.active ? `<button type="button" class="pdx-sb" data-cset="${esc(c.w)}">Settings</button><button type="button" class="pdx-sb stop" data-cstopw="${esc(c.w)}">Stop</button>` : `<button type="button" class="pdx-sb" data-cset="${esc(c.w)}">Copy again</button>`}</div></div>`; }).join("")}</div>`
      : emptyBox("users", "No active copies", "Pick a top trader below or paste a wallet address to start.");
  }
  function topList(){
    const box = q("[data-top]"); if (!box) return;
    if (topErr && !top){ box.innerHTML = errBox("Couldn't load top traders", "Check your connection and try again."); return; }
    if (!top){ box.innerHTML = spin(160); return; }
    box.innerHTML = top.length ? `<div class="pdx-ll">${top.slice(0, 10).map(r => lbRow(r, "PNL")).join("")}</div>` : emptyBox("trophy", "No traders yet");
  }
  function logList(){
    const box = q("[data-log]"); if (!box) return; const L = ST().log;
    box.innerHTML = L.length ? `<div class="pd-pf-r pdx-hl">${L.slice(0, logN).map(x => `<a ${x.slug ? `href="#/predict/m/${encodeURIComponent(x.slug)}"` : ""}><span><b class="pdx-hl-t">${esc(x.q || "Market")}</b><span>${x.kind === "skip" ? `<em class="pdx-skip">${esc(x.note || "Not copied")}</em>` : `${x.kind === "sell" ? "Sold" : "Bought"} <em class="num ${x.kind === "sell" ? "down" : "up"}">${shr(x.shares || 0)} ${esc(x.outcome || "")}</em> worth <span class="num">${usd(x.amount || 0)}</span> at <span class="num">${cents(x.price || 0)}</span>${x.kind === "sell" && x.pnl != null ? ` · <span class="num ${sgn(x.pnl)}">${usdS(x.pnl)}</span>` : ""}`}</span><small class="pdx-from">Copied from ${esc(x.name || "")}</small></span><small>${ago(x.t)}</small></a>`).join("")}</div>
      ${L.length > logN ? `<div class="pd-foot"><button type="button" class="pd-more-b" data-logmore>Show more</button></div>` : ""}`
      : emptyBox("history", "No copied trades yet", "When a trader you copy buys or sells, the copied trade shows up here and in your Portfolio.");
  }
  async function loadTop(){ topErr = false; top = null; topList(); try { const r = await leaderboard("overall", "week", "PNL", ""); if (alive){ top = r.rows; topList(); } } catch { if (alive){ topErr = true; topList(); } } }
  const tick = B.raf(() => { if (alive) actives(); });
  function books(){ const toks = []; ST().copies.forEach(c => holdsOf(c).forEach(([tk]) => { const p = B.findPos(tk); if (p) toks.push(...(p.tokens || [p.token])); })); if (toks.length) B.loadBooks(toks).then(tick).catch(() => {}); }
  const onClick = e => {
    const t = e.target;
    const cb = t.closest("[data-copy]"); if (cb){ e.stopPropagation(); hap(8); const r = t.closest("[data-prof]"); openCopy(cb.dataset.copy, {name: r ? r.dataset.n : "", img: r ? r.dataset.i : ""}); return; }
    const pw = t.closest("[data-cprofw]"); if (pw){ const c = findCopy(pw.dataset.cprofw); hap(6); openProfile(pw.dataset.cprofw, {name: c && c.name, img: c && c.img}); return; }
    const sw = t.closest("[data-cset]"); if (sw){ const c = findCopy(sw.dataset.cset); hap(6); openCopy(sw.dataset.cset, {name: c && c.name, img: c && c.img}); return; }
    const sp = t.closest("[data-cstopw]"); if (sp){ const c = findCopy(sp.dataset.cstopw, true); if (!c) return; hap(8);
      U.confirmBox(`Stop copying ${c.name}?`, "New trades of this trader will no longer be copied. Your copied positions stay open in your Portfolio.", "Stop").then(ok => { if (ok) stopCopy(c); }); return; }
    if (t.closest("[data-logmore]")){ logN += 40; logList(); return; }
    if (t.closest("[data-xretry]")){ loadTop(); return; }
    const r = t.closest("[data-prof]"); if (r){ hap(6); openProfile(r.dataset.prof, {name: r.dataset.n, img: r.dataset.i}); }
  };
  const onSubmit = e => {
    e.preventDefault(); const inp = q("[data-addr]"), w = walletOf(inp.value), er = q("[data-aerr]");
    if (!isW(w) || inp.value.replace(/^\s+|\s+$/g, "").length > 120){ er.textContent = "Enter a valid Polymarket wallet address: 0x followed by 40 letters or numbers."; er.hidden = false; hap(20); return; }
    er.hidden = true; hap(8); inp.blur(); openCopy(w, {});
  };
  root.addEventListener("click", onClick); q("[data-addf]").addEventListener("submit", onSubmit);
  q("[data-addr]").addEventListener("input", () => { q("[data-aerr]").hidden = true; });
  offs.push(bus.on("pdxcopy", () => { if (!alive) return; actives(); logList(); if (top) topList(); const i = q("[data-addr]"); if (i && i.value && findCopy(walletOf(i.value), true)) i.value = ""; }));
  offs.push(B.onChange(() => tick())); offs.push(B.onPx(() => tick()));
  const iv = setInterval(() => { if (!document.hidden){ books(); tick(); } }, 20000); offs.push(() => clearInterval(iv));
  actives(); logList(); loadTop(); books(); engine();
  return () => { alive = false; offs.forEach(f => { try { f(); } catch {} }); root.removeEventListener("click", onClick); };
}

window.PDX = {mountLeaderboard, mountCopy, openProfile, openCopy};
})();
