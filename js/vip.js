/* js/vip.js: VIP Investment Plans (v9.4). Replaces Earn. Page #/earn (old links) and #/vip.
   Plans come from the admin (nt_admin.vip, defaults built in: E.vip.plans). Real runs on the server (window.VIP_SRV in js/srv-more.js: vip/plans, vip/state, vip/invest, vip/auto, vip/seen);
   Demo runs on the device (E.vip in js/engine.js) with the Demo wallets. Both read store.s.vip = {pos: running, hist: finished, credits}.
   DATA-DRIVEN: in Real this file shows only what the server sends (plans, positions, activity rows, activation steps); nothing is invented.
   Day 1's profit is credited when the plan starts, the next days at the same clock time; principal back at the end; no early exit. */
(function(){
if (!window.U || !window.Pages || !window.E || !E.vip) return;
const {esc, ic, store, bus, toast, fmt} = U;
const DAY = 864e5;
const real = () => { try { return !!(window.VIP_SRV && VIP_SRV.on()); } catch { return false; } };
const modeReal = () => { try { return !!(window.ACCT && ACCT.isReal()); } catch { return false; } };
const vs = () => { const s = store.s; if (!s.vip || typeof s.vip !== "object") s.vip = {}; const v = s.vip; if (!Array.isArray(v.pos)) v.pos = []; if (!Array.isArray(v.hist)) v.hist = []; if (!Array.isArray(v.credits)) v.credits = []; return v; };
const src = () => { let p = null; if (real()){ try { p = VIP_SRV.plans(); } catch {} } return p && Array.isArray(p.plans) ? p : E.vip.plans(); };
const planOf = pid => (src().plans || []).find(p => p.id === pid) || (E.vip.DEFAULT.find(p => p.id === pid)) || null;
const f2 = v => fmt(v, 2), f4 = v => fmt(v, v !== 0 && Math.abs(v) < 1 ? 4 : 2);
const pc = v => (+(+v).toFixed(3)).toString() + "%";
const colOf = p => (p && /^#[0-9a-f]{6}$/i.test(p.color || "")) ? p.color : "#1F5CFF";
const lab = p => (p && p.feeLabel) || "Profit share";
const gross = p => p.rate * p.days, netPct = p => gross(p) * (1 - p.fee / 100);
const left = ms => { const t = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60; return String(h).padStart(2, "0") + "h " + String(m).padStart(2, "0") + "m " + String(s).padStart(2, "0") + "s"; };
const dts = t => new Date(t).toLocaleDateString("en-US", {month: "short", day: "numeric", year: "numeric"});
const net = p => Math.round(p.amount * p.rate / 100 * (1 - p.fee / 100) * 1e6) / 1e6;
const daily = x => x.daily != null && isFinite(+x.daily) ? +x.daily : net(x);
const endOf = x => x.endAt || x.start + x.days * DAY;
const nextOf = x => x.nextPayAt || x.start + (x.last || 0) * DAY;
const doneOf = x => x.doneT || x.done_t || endOf(x);
const empty = (t, s) => `<div class="pm-empty"><b>${esc(t)}</b>${esc(s || "")}</div>`;
const CK = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.500 4.500L19 7.500"/></svg>';
const XX = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
const wait = ms => new Promise(r => setTimeout(r, ms));

/* ---------- pieces ---------- */
const logoH = (p, sz) => `<span class="vp-lg" style="--c:${colOf(p)};width:${sz}px;height:${sz}px"><svg width="${Math.round(sz * .5)}" height="${Math.round(sz * .5)}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3 7l4.5 4L12 4l4.5 7L21 7l-2 11H5z"/></svg>${p && p.logo ? `<img src="${esc(p.logo)}" alt="" loading="lazy" decoding="async" data-oe="rm">` : ""}</span>`;
const banH = p => p && p.banner ? `<div class="vp-ban"><img src="${esc(p.banner)}" alt="" loading="lazy" decoding="async" data-oe="hp"></div>` : "";
const head = p => `<div class="vp-hd">${logoH(p, 40)}<div class="vp-nm"><small>${esc(p.tier || "")}</small><b>${esc(p.name)}</b></div></div>`;
const posLook = x => { const p = planOf(x.pid) || {}; return {tier: x.tier, name: x.name, logo: x.logo || p.logo, color: x.color || p.color}; };
function totals(){
  const v = vs(), L = E.vip.totals(), T = real() && v.totals ? v.totals : null, run = v.pos.filter(x => !x.st);
  const num = (a, b) => a != null && isFinite(+a) ? +a : b;
  return {invested: num(T && T.invested, L.invested), paidToday: num(T && T.paidToday, L.paidToday), paidTotal: num(T && T.paidTotal, L.paidTotal),
    next: (T && +T.nextPayAt > 0) ? +T.nextPayAt : (run.length ? Math.min(...run.map(nextOf)) : 0), n: run.length};
}
function sumH(){
  const t = totals();
  return `<div><span>Invested</span><b class="num">${f2(t.invested)}</b></div><div><span>Today's profit</span><b class="num up">${f4(t.paidToday)}</b></div><div><span>Total profit</span><b class="num up">${f4(t.paidTotal)}</b></div><div><span>Next profit</span><b class="num" data-sumnp>${t.next ? left(t.next - Date.now()) : "--"}</b></div>`;
}
function planCard(p, paused){
  const tag = p.tag || (p.popular ? "Popular" : ""), hi = p.popular || !!p.tag;
  return `<article class="vp-card${hi ? " hi" : ""}" style="--c:${colOf(p)}">${tag ? `<span class="vp-tag">${esc(tag)}</span>` : ""}${banH(p)}
    <div class="vp-bd">${head(p)}${p.bio ? `<p class="vp-bio">${esc(p.bio)}</p>` : ""}
      <div class="vp-st"><div class="vp-rate"><b>${pc(p.rate)}</b><span>Daily</span></div><div><span>Duration</span><b>${p.days} days</b></div><div><span>Total est.</span><b>${pc(gross(p))}</b></div><div><span>${esc(lab(p))}</span><b>${pc(p.fee)}</b></div></div>
      <div class="vp-rg"><span>Amount</span><b class="num">${fmt(p.min, p.min % 1 ? 2 : 0)} - ${fmt(p.max, p.max % 1 ? 2 : 0)} USDT</b></div>
      ${paused ? `<button class="btn btn-primary vp-go" type="button" disabled>Paused</button>` : `<button class="btn btn-primary vp-go" type="button" data-invest="${esc(p.id)}">Invest now</button>`}</div></article>`;
}
/* strategy activity (only what the server sends: pos.activity [{pair, side, entry, exit, pnl, t}]) */
const px = v => v == null || !isFinite(+v) ? "--" : fmt(+v, Math.abs(+v) < 1 ? 5 : Math.abs(+v) < 100 ? 3 : 2);
const actRow = a => { const long = /long|buy/i.test(String(a.side || "")), pn = +a.pnl || 0;
  return `<div class="vp-ar"><div class="vp-ar1"><b>${esc(a.pair || "")}</b><span class="vp-sd ${long ? "l" : "s"}">${long ? "Long" : "Short"}</span><em>${a.t ? U.dateStr(a.t) : ""}</em></div><div class="vp-ar2"><span class="num">${px(a.entry)} &rarr; ${px(a.exit)}</span><b class="num ${pn >= 0 ? "up" : "down"}">${pn >= 0 ? "+" : ""}${f4(pn)}</b></div></div>`; };
const openAct = new Set();
const actH = x => { const a = Array.isArray(x.activity) ? x.activity.filter(r => r && typeof r === "object") : []; if (!a.length) return "";
  return `<details class="vp-act" data-act="${esc(x.id)}"${openAct.has(x.id) ? " open" : ""}><summary>Activity (${a.length})</summary>${a.slice(0, 10).map(actRow).join("")}${a.length > 10 ? `<button type="button" class="vp-all" data-actall="${esc(x.id)}">View all</button>` : ""}</details>`; };
function posCard(x){
  const lk = posLook(x), p = planOf(x.pid) || {}, d = Math.min(x.days, x.last || 0), c = colOf(lk);
  return `<article class="vp-pos" style="--c:${c}"><div class="vp-ph">${head(lk)}<span class="pm-pill g">Running</span></div>
    <div class="pm-pos-g"><div><span>${x.auto && x.amount0 != null && +x.amount > +x.amount0 + 1e-9 ? "Plan value" : "Invested"}</span><b class="num">${f2(x.amount)}</b></div><div><span>Per day (after ${esc(lab(p).toLowerCase())})</span><b class="num up">+${f4(daily(x))}</b></div><div><span>Paid so far</span><b class="num up">${f4(+x.paid || 0)}</b></div><div><span>PnL $</span><b class="num up">+$${f2(+x.paid || 0)}</b></div><div><span>ROI %</span><b class="num up">+${(+(x.amount0 ?? x.amount) > 0 ? (+x.paid || 0) / +(x.amount0 ?? x.amount) * 100 : 0).toFixed(2)}%</b></div></div>
    <div class="pm-bar"><i style="width:${(d / x.days * 100).toFixed(2)}%;background:${c}"></i></div>
    <div class="pm-pos-f"><span>Day ${d} / ${x.days}</span><span>Ends ${dts(endOf(x))}</span></div>
    <div class="vp-np"><span>${x.nextIsPrincipal ? "Principal returns in" : "Next profit in"}</span><b class="num" data-np="${esc(x.id)}">${left(nextOf(x) - Date.now())}</b></div>
    <div class="vp-au"><div><b>Auto-reinvest</b><span>${x.auto ? "Daily profit is added to this plan" + (+x.reinvested > 0 ? " (" + f4(+x.reinvested) + " USDT so far)" : "") : "Daily profit is paid to your Funding wallet"}</span></div><button type="button" class="switch${x.auto ? " on" : ""}" role="switch" aria-checked="${!!x.auto}" aria-label="Auto-reinvest" data-auto="${esc(x.id)}"></button></div>
    ${actH(x)}</article>`;
}
function histCard(x){
  const lk = posLook(x);
  return `<article class="vp-pos vp-h" style="--c:${colOf(lk)}"><div class="vp-ph">${head(lk)}<span class="pm-pill">Completed</span></div>
    <div class="pm-pos-g"><div><span>Invested</span><b class="num">${f2(x.amount0 != null ? x.amount0 : x.amount)}</b></div><div><span>Term</span><b>${x.days} days</b></div><div><span>Total profit</span><b class="num up">+${f4(+x.paid || 0)}</b></div></div>
    <div class="pm-pos-f"><span>Started ${dts(x.start)}</span><span>Ended ${dts(doneOf(x))}</span></div></article>`;
}
const mineH = () => { const a = vs().pos.filter(x => !x.st); return a.length ? a.map(posCard).join("") : empty("No running plans yet", "Pick a plan below to start earning every day."); };
const histH = () => { const h = vs().hist; return h.length ? h.map(histCard).join("") : empty("No finished plans yet", "Plans that reach the end of their term appear here."); };
function plansH(){
  const s = src(), paused = s.enabled === false;
  const note = paused ? `<div class="vp-pause">VIP Plans are paused right now. You can still see the plans; new investments are closed. Your running plans keep paying.</div>` : "";
  return note + (s.plans.length ? s.plans.map(p => planCard(p, paused)).join("") : empty("No plans available", "Please check back later."));
}
const secH = (t, id) => `<h2 class="vp-h2"${id ? ` id="${id}"` : ""}>${esc(t)}</h2>`;

/* ---------- invest sheet ---------- */
let cur = null;   /* the mounted page: {draw, toMine} */
const wName = w => w === "funding" ? "Funding" : "Spot";
function openInvest(pid, st){
  const p = (src().plans || []).find(x => x.id === pid);
  if (!p) return toast("This plan is not available.", "bad");
  if (src().enabled === false) return toast("VIP Plans are paused right now. Please try again later.", "bad");
  st = Object.assign({from: "spot", amt: "", err: "", auto: false, sync: true}, st);
  if (real() && st.sync){ try { VIP_SRV.sync(); } catch {} }
  const html = `<div class="vp-sh" style="--c:${colOf(p)}">${banH(p)}<div class="vp-shh">${head(p)}</div>${p.bio ? `<p class="vp-bio full">${esc(p.bio)}</p>` : ""}
    <div class="vp-grid"><div><span>Amount range</span><b class="num">${fmt(p.min, p.min % 1 ? 2 : 0)} - ${fmt(p.max, p.max % 1 ? 2 : 0)}</b></div><div><span>Duration</span><b>${p.days} days</b></div><div><span>Daily rate</span><b>${pc(p.rate)}</b></div>
      <div><span>Est. total</span><b>${pc(gross(p))}</b></div><div><span>${esc(lab(p))}</span><b>${pc(p.fee)}</b></div><div><span>Est. net</span><b>${pc(netPct(p))}</b></div></div>
    <span class="pm-lbl">Pay from</span>
    <div class="pm-seg w" id="vpFrom"><button type="button" data-f="spot" class="${st.from === "spot" ? "on" : ""}">Spot</button><button type="button" data-f="funding" class="${st.from === "funding" ? "on" : ""}">Funding</button></div>
    <div class="vp-av"><span>Available</span><b class="num" id="vpAv"></b></div>
    <span class="pm-lbl">Amount</span><div class="pm-fld" id="vpFld"><input id="vpAmt" type="text" inputmode="decimal" autocomplete="off" placeholder="${p.min} - ${p.max}" aria-label="Amount in USDT" value="${esc(st.amt)}"><span class="u">USDT</span><button type="button" class="mx" id="vpMax">Max</button></div>
    <div class="vp-au in"><div><b>Auto-reinvest daily profit</b><span>Each day's profit is added to your plan instead of paid out, so it earns more.</span></div><button type="button" class="switch${st.auto ? " on" : ""}" id="vpAuto" role="switch" aria-checked="${!!st.auto}" aria-label="Auto-reinvest daily profit"></button></div>
    <div class="vp-calc" id="vpCalc"></div>
    <p class="vp-note">Today's profit is credited right after activation. Next days are paid at the same time of day.</p>
    <ul class="vp-rules"><li>Principal comes back after ${p.days} days.</li><li>${esc(lab(p))} is taken only from profit, never from principal.</li><li>No early exit.</li></ul>
    <div class="pm-err" id="vpErr" role="alert">${esc(st.err)}</div><button class="btn btn-primary pm-cta" type="button" id="vpGo"></button></div>`;
  U.sheet("Invest in " + p.name, html, el => {
    const $ = q => el.querySelector(q), inp = $("#vpAmt");
    const avail = () => Math.floor((+store.wb(st.from) || 0) * 100 + 1e-7) / 100;
    const val = () => { const n = parseFloat(String(inp.value).replace(/,/g, "")); return isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0; };
    const calc = () => {
      const a = val(), r = p.rate / 100 * (1 - p.fee / 100), d = a * r, shareD = a * p.rate / 100 * p.fee / 100, tot = d * p.days, comp = a * Math.pow(1 + r, p.days);
      const end = st.auto ? comp : a + tot, other = st.auto ? a + tot : comp;
      $("#vpAv").textContent = f2(avail()) + " USDT";
      $("#vpCalc").innerHTML = `<div><span>${esc(lab(p))} (${pc(p.fee)})</span><b class="num">${a ? "-" + f4(shareD) + " / day" : "--"}</b></div><div><span>You get per day (after ${esc(lab(p).toLowerCase())})</span><b class="num">${a ? f4(d) : "--"}</b></div><div><span>Profit in ${p.days} days</span><b class="num">${a ? f4(st.auto ? comp - a : tot) : "--"}</b></div><div class="vp-tot"><span>You get at the end${st.auto ? " (auto-reinvest)" : ""}</span><b class="num">${a ? f2(end) : "--"} USDT</b></div><div class="vp-alt"><span>${st.auto ? "Without auto-reinvest" : "With auto-reinvest"}</span><b class="num">${a ? f2(other) : "--"} USDT</b></div>`;
      $("#vpGo").textContent = a ? `Invest ${f2(a)} USDT` : "Invest";
    };
    const err = m => { $("#vpErr").textContent = m || ""; $("#vpFld").classList.toggle("err", !!m); };
    const check = a => !a ? "Enter a valid amount." : a < p.min - 1e-9 ? `Minimum for this plan is ${p.min} USDT.` : a > p.max + 1e-9 ? `Maximum for this plan is ${p.max} USDT.` : a > avail() + 1e-9 ? "Insufficient balance" : "";
    el.querySelectorAll("#vpFrom [data-f]").forEach(b => b.onclick = () => { st.from = b.dataset.f; el.querySelectorAll("#vpFrom [data-f]").forEach(x => x.classList.toggle("on", x === b)); err(""); calc(); });
    inp.oninput = () => { inp.value = inp.value.replace(/[^\d.,]/g, ""); err(""); calc(); };
    $("#vpMax").onclick = () => { const m = Math.min(p.max, avail()); inp.value = m > 0 ? String(m) : ""; err(""); calc(); };
    $("#vpAuto").onclick = e => { st.auto = !st.auto; e.currentTarget.classList.toggle("on", st.auto); e.currentTarget.setAttribute("aria-checked", st.auto); calc(); };
    $("#vpGo").onclick = async () => {
      const a = val(), e = check(a); if (e){ err(e); return; }
      st.amt = String(a);
      const ok = await U.confirmBox("Confirm investment", `${f2(a)} USDT from ${wName(st.from)} into ${p.name} for ${p.days} days${st.auto ? " with auto-reinvest" : ""}. Principal returns after ${p.days} days. No early exit.`, "Invest");
      if (!ok) return openInvest(pid, Object.assign({}, st, {sync: false}));
      activate(p, a, st);
    };
    calc();
  });
}

/* ---------- activation panel: lines appear one by one (spinner -> check); the request runs during the first lines ---------- */
async function activate(p, a, st){
  const from = st.from, auto = st.auto;
  const dflt = [`Checking your ${wName(from)} balance`, `Reserving ${f2(a)} USDT for ${p.name}`, `Starting your ${p.days}-day plan`, auto ? "Adding today's profit to your plan" : "Crediting today's profit to your Funding wallet", "Plan active"];
  const back = err => openInvest(p.id, Object.assign({}, st, {err, sync: false}));
  let box, ul;
  U.sheet("Activating " + p.name, `<div class="vp-act-p"><ul class="vp-steps" id="vpSteps" aria-live="polite"></ul><div id="vpRes"></div></div>`, el => { box = el; ul = el.querySelector("#vpSteps"); });
  const alive = () => box && box.isConnected && ul && ul.isConnected;
  const add = t => { const li = document.createElement("li"); li.innerHTML = `<span class="vp-ic"><i class="vp-spin"></i></span><span class="vp-tx"></span>`; li.querySelector(".vp-tx").textContent = t; ul.appendChild(li); return li; };
  const mark = (li, ok, msg) => { li.querySelector(".vp-ic").innerHTML = ok ? CK : XX; li.classList.add(ok ? "ok" : "bad"); if (!ok && msg){ const m = document.createElement("small"); m.textContent = msg; li.querySelector(".vp-tx").appendChild(m); } };
  let result = null;
  const req = (async () => { try { return result = {r: real() ? await VIP_SRV.invest(p.id, a, from, auto) : E.vip.invest(p.id, a, from, auto)}; } catch (x) { return result = {e: (x && x.message) || "Could not invest"}; } })();
  const failMsg = () => result && (result.e || (result.r && result.r.err));
  const fail = (li, msg) => { if (!alive()) return; mark(li, false, msg); document.getElementById("vpRes").innerHTML = `<button class="btn btn-primary pm-cta" type="button" id="vpBack">Back</button>`; document.getElementById("vpBack").onclick = () => back(msg); };
  for (let i = 0; i < 3; i++){
    const li = alive() ? add(dflt[i]) : null; await wait(500);
    if (i === 2) await req;
    if (failMsg()){ if (li) fail(li, failMsg()); return; }
    if (li && alive()) mark(li, true);
  }
  const r = result.r || {};
  /* the server may send its own lines (steps: [string]); otherwise the default ones */
  let lines = Array.isArray(r.steps) && r.steps.length ? r.steps.map(String).slice(0, 12) : null;
  if (lines && alive()) ul.innerHTML = ""; else lines = dflt.slice(3);
  for (const t of lines){ if (!alive()) break; const li = add(t); await wait(500); mark(li, true); }
  if (!alive()) return;
  /* success */
  let pos = r.pos, credited = r.credited;
  if (real()){
    pos = (r.active || []).find(x => x.id === r.id) || (r.active || []).slice().sort((x, y) => y.start - x.start)[0];
    const cr = (r.credits || []).filter(c => pos && c.name === pos.name).sort((x, y) => y.t - x.t)[0];
    credited = cr ? cr.amount : pos ? daily(pos) : 0;
    try { const t = Math.max(0, ...(r.credits || []).map(c => c.t)); if (t) VIP_SRV.seen(t); } catch {}
  }
  const nx = pos ? nextOf(pos) : 0;
  document.getElementById("vpRes").innerHTML = `<div class="vp-ok"><span class="vp-okic">${CK}</span><b>${auto ? `+${f4(credited || 0)} USDT added to your plan.` : `+${f4(credited || 0)} USDT credited to your Funding wallet.`}</b>${auto ? "" : "<p>You can withdraw it now.</p>"}${nx ? `<p class="vp-nx">Next profit: ${esc(U.dateStr(nx))}</p>` : ""}
    <div class="vp-btns">${auto ? "" : `<button class="btn btn-ghost" type="button" id="vpWd">Withdraw</button>`}<button class="btn btn-primary" type="button" id="vpView">View my plan</button></div></div>`;
  const wd = document.getElementById("vpWd"); if (wd) wd.onclick = () => { U.closeLayer(); location.hash = "#/withdraw"; };
  document.getElementById("vpView").onclick = () => { U.closeLayer(); if (cur) cur.toMine(); else location.hash = "#/earn"; };
  try { U.fx("claim"); } catch {}
  if (cur) cur.draw();
}

/* ---------- activity sheet ---------- */
function openActAll(id){
  const x = vs().pos.find(q => q.id === id); const a = x && Array.isArray(x.activity) ? x.activity : []; if (!a.length) return;
  U.sheet("Activity · " + x.name, `<div class="vp-actl">${a.map(actRow).join("")}</div>`);
}

/* ---------- page ---------- */
Pages.earn = Pages.vip = () => {
  const html = `${UI.pageHead("VIP Investment Plans")}<div class="pm-page vp-page"><p class="vp-sub">Stake USDT, earn daily, profit paid to your Funding wallet every day. ${esc(lab(null))} is taken only from profit.</p>
    <div class="vp-sum" id="vSum">${sumH()}</div>
    ${secH("My VIP Investments", "vMineH")}<div id="vMine" class="vp-body">${mineH()}</div>
    ${secH("VIP Investment Plans", "vPlansH")}<div id="vPlans" class="vp-body">${plansH()}</div>
    ${secH("History")}<div id="vHist" class="vp-body">${histH()}</div></div>`;
  return {html, title: "VIP Investment Plans", mount(r){
    const $ = q => r.querySelector(q);
    let lastSync = 0;
    const draw = () => { $("#vSum").innerHTML = sumH(); $("#vMine").innerHTML = mineH(); $("#vPlans").innerHTML = plansH(); $("#vHist").innerHTML = histH(); };
    const toMine = () => { draw(); try { $("#vMineH").scrollIntoView({block: "start"}); } catch {} };
    cur = {draw, toMine};
    const sync = () => { if (!real()) return; lastSync = Date.now(); try { VIP_SRV.plansLoad(); VIP_SRV.sync(); } catch {} };
    if (real()) sync(); else E.vip.settle();
    r.addEventListener("click", e => {
      const b = e.target.closest("[data-invest]"); if (b) return openInvest(b.dataset.invest);
      const al = e.target.closest("[data-actall]"); if (al) return openActAll(al.dataset.actall);
      const sw = e.target.closest("[data-auto]");
      if (sw){
        const id = sw.dataset.auto, on = !sw.classList.contains("on");
        sw.classList.toggle("on", on); sw.setAttribute("aria-checked", on);
        const x = vs().pos.find(q => q.id === id);
        if (real()){ VIP_SRV.auto(id, on).catch(er => { sw.classList.toggle("on", !on); toast((er && er.message) || "Could not change auto-reinvest", "bad"); }); }
        else { const res = E.vip.auto(id, on); if (res && res.err){ sw.classList.toggle("on", !on); toast(res.err, "bad"); } }
        if (x) x.auto = on;
      }
    });
    r.addEventListener("toggle", e => { const d = e.target; if (d && d.dataset && d.dataset.act){ if (d.open) openAct.add(d.dataset.act); else openAct.delete(d.dataset.act); } }, true);
    const tick = () => {
      const t = totals(), n = $("[data-sumnp]"); if (n) n.textContent = t.next ? left(t.next - Date.now()) : "--";
      let due = false;
      r.querySelectorAll("[data-np]").forEach(el => { const x = vs().pos.find(q => q.id === el.dataset.np); if (!x) return; const ms = nextOf(x) - Date.now(); el.textContent = ms > 0 ? left(ms) : "Processing"; if (ms <= 0) due = true; });
      if (due){ if (real()){ if (Date.now() - lastSync > 15000) sync(); } else E.vip.settle(); }
    };
    const iv = setInterval(tick, 1000), off = bus.on("vip", draw);
    const iv2 = setInterval(() => { if (real()) sync(); else E.vip.settle(); }, 60000);
    this.unmount = () => { clearInterval(iv); clearInterval(iv2); try { off && off(); } catch {} cur = null; };
  }};
};

/* ---------- "Profit credited" popup: on app open and when the app comes back to the foreground, once per credit ---------- */
const shown = new Set(); let popping = false;
const layerOpen = () => !!document.querySelector("#sheet.show,#modal.show,#drawer.show");
async function checkCredits(){
  if (popping) return;
  try {
    let list;
    if (real()){ await VIP_SRV.sync(); list = vs().credits.slice(); }
    else if (modeReal()) return;
    else { E.vip.settle(); list = E.vip.unseen(); }
    list = list.filter(c => c && c.id != null && !shown.has(String(c.id)) && +c.amount > 0).sort((x, y) => x.t - y.t);
    if (!list.length || layerOpen()) return;
    popping = true; list.forEach(c => shown.add(String(c.id)));
    const newest = Math.max(...list.map(c => c.t)), total = list.reduce((s, c) => s + c.amount, 0), anyPaid = list.some(c => !c.auto);
    const mark = () => { try { if (real()) VIP_SRV.seen(newest); else E.vip.seen(newest); } catch {} };
    const rows = list.slice(-8).reverse().map(c => `<div class="vp-cr"><span>+${f4(c.amount)} USDT &middot; ${esc(c.name || "")}${c.auto ? " (reinvested)" : ""}</span><em>${esc(U.dateStr(c.t))}</em></div>`).join("") + (list.length > 8 ? `<div class="vp-cr"><em>and ${list.length - 8} more</em></div>` : "");
    U.sheet("Profit credited", `<div class="vp-pop">${rows}<div class="vp-ctot"><span>Total</span><b class="num">+${f4(total)} USDT</b></div><p class="vp-note">${anyPaid ? "Credited to your Funding wallet. You can withdraw it now." : "Added to your plans (auto-reinvest)."}</p>
      <div class="vp-btns">${anyPaid ? `<button class="btn btn-ghost" type="button" id="vpPw">Withdraw</button>` : ""}<button class="btn btn-primary" type="button" id="vpPo">OK</button></div></div>`, el => {
      const pw = el.querySelector("#vpPw"); if (pw) pw.onclick = () => { mark(); U.closeLayer(); location.hash = "#/withdraw"; };
      el.querySelector("#vpPo").onclick = () => { mark(); U.closeLayer(); };
    }, () => { popping = false; mark(); });
  } catch { popping = false; }
}
document.addEventListener("visibilitychange", () => { if (!document.hidden) setTimeout(checkCredits, 600); });
setTimeout(checkCredits, 2800);

/* ---------- Demo: refund the old Earn once, pay VIP profit while the app is open ---------- */
const demoTick = () => { try { if (real() || modeReal()) return; E.earnRefund94(); E.vip.settle(); } catch {} };
setTimeout(demoTick, 400); setInterval(demoTick, 30000);
})();
