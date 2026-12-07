/* ===== v8.7 admin part 6: Reports (read-only analytics + PDF export). Backend: backend/eng_report.js.
   #/admin/reports  (tabs Overview | Payments | Users, one range picker for all of them)
   - Overview: KPI cards, users block (tap = open the Users tab filtered), deposits vs withdrawals, new users, volume and fees charts
   - Payments: every deposit and withdrawal with a clear status (Successful / Failed / Refunded / Pending), filters, search
   - Users: Active, Dead (2+ days), Depositors, New; tap a user to open the user page
   - Export PDF: one button, exports what is shown for the chosen range (vendored jsPDF in js/vendor, loaded only when exporting)
   Nothing here approves or pays anything: that stays in Requests / Real money. */
(function(){
const X = window.Admin2; if (!X || !window.U) return;
if (!(window.Cloud && Cloud.on)) return;   /* the Real account lives on the server */
const {V, I, P, esc, n2, n0, card, secH, kpi, empty, pill, TIPS, chips, bindChips, kfmt, ago, dstr, tstr} = X;
const {toast} = U;
P.chart = P.chart || '<path d="M5 20V10M11 20V4M17 20v-8M2 20h20"/>';
P.dl = P.dl || '<path d="M12 4v11M7 11l5 5 5-5M4 20h16"/>';
P.fin = P.fin || '<rect x="2.5" y="5" width="19" height="14" rx="2.5"/><path d="M2.5 10h19M6.5 15h4"/>';
TIPS.reports = ["Reports", "<p>Read-only numbers for any period: deposits, withdrawals, fees, trading volume and users. Pick a range once and it applies to all three tabs.</p>"
  + "<p><b>Active</b> = seen, logged in or had wallet activity in the last 2 days. <b>Dead</b> = signed up more than 2 days ago with no activity in the last 2 days. <b>Depositor</b> = at least one credited deposit.</p>"
  + "<p><b>Export PDF</b> saves what you see for the chosen range. Approving or paying withdrawals stays in Requests.</p>"];
X.addSec({k: "reports", t: "Reports", i: "chart", d: "Payments, users, revenue, PDF export", tip: "reports"});

const DAY = 864e5;
const APP = () => String((window.CONFIG && CONFIG.APP_NAME) || "NovaTrade");
const pad = v => String(v).padStart(2, "0");
const fdt = t => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const fday = t => fdt(t).slice(0, 10);
const sgn = v => (v >= 0 ? "+" : "-") + n2(Math.abs(v));
const NET = {bsc: "BEP20", eth: "ERC20", ethereum: "ERC20", tron: "TRC20", polygon: "Polygon", arbitrum: "Arbitrum", optimism: "Optimism", base: "Base", avax: "AVAX", sol: "Solana", solana: "Solana"};
const netName = n => NET[String(n || "").toLowerCase()] || String(n || "").toUpperCase();
const SHORT = s => { s = String(s || ""); return s.length > 14 ? s.slice(0, 8) + "…" + s.slice(-4) : s; };

/* ---------- state shared by the tabs (survives opening a user and coming back) ---------- */
const RS = {tab: "overview", range: "7d", cf: "", ct: "", st: "all", ty: "all", q: "", seg: "all", qu: ""};
const RANGES = [["today", "Today"], ["7d", "7 days"], ["30d", "30 days"], ["month", "This month"], ["all", "All time"], ["custom", "Custom"]];
function resolve(r = RS.range){
  const n = Date.now(), d0 = new Date(); d0.setHours(0, 0, 0, 0);
  if (r === "today") return {from: d0.getTime(), to: n};
  if (r === "7d") return {from: n - 7 * DAY, to: n};
  if (r === "30d") return {from: n - 30 * DAY, to: n};
  if (r === "month") return {from: new Date(d0.getFullYear(), d0.getMonth(), 1).getTime(), to: n};
  if (r === "custom"){ const f = Date.parse(RS.cf), t = Date.parse(RS.ct); return {from: f > 0 ? f : 0, to: t > 0 ? Math.max(t, f || 0) : n}; }
  return {from: 0, to: n};
}
const rangeText = g => (g.from ? fdt(g.from) : "All time") + (g.from ? " to " : " until ") + fdt(g.to);
const inputVal = t => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
/* the "/list" copies of the routes are read-only for the duplicate-request guard; a 409 means the same call ran a moment ago, so wait and send again */
async function call(path, body){
  body = Object.assign({tz: -new Date().getTimezoneOffset()}, body);
  for (let i = 0; ; i++){ try { return await Cloud.call(path + "/list", body); } catch (e){ if (e && e.status === 409 && i < 2){ await sleep(1700); continue; } throw e; } }
}
const reqOf = (kind, g, f) => kind === "overview" ? ["admin/report/stats", {from: g.from, to: g.to}]
  : kind === "payments" ? ["admin/report/payments", {from: g.from, to: g.to, status: f.st, type: f.ty, q: f.q}]
  : ["admin/report/segments", {seg: f.seg, from: g.from, to: g.to, q: f.qu}];

/* ---------- small CSS (theme variables of the admin panel) ---------- */
if (!document.getElementById("a6css")){
  const st = document.createElement("style"); st.id = "a6css";
  st.textContent = `.a6-body{display:grid;gap:12px;min-width:0}.a6-body>*{min-width:0}
.a6-ts{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:8px}
@media (max-width:560px){.a6-ts{grid-template-columns:repeat(3,minmax(0,1fr))}}
.a6-t{display:flex;flex-direction:column;gap:2px;min-width:0;padding:10px;border:0;border-radius:var(--r-ctl,8px);background:var(--input);color:var(--text);text-align:left;font:inherit;cursor:pointer}
.a6-t b{font-size:18px;font-weight:700;line-height:1.2}.a6-t small{font-size:11px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.a6-t:active{opacity:.8}.a6-t.on{outline:2px solid var(--a2)}
.a6-cu{display:grid;grid-template-columns:minmax(0,1fr);gap:8px;margin-top:10px}@media (min-width:560px){.a6-cu{grid-template-columns:repeat(2,minmax(0,1fr))}}.a6-cu .a2-f input{min-width:0;width:100%}
.a6-r{display:flex;align-items:center;gap:10px;padding:10px 0;border-bottom:1px solid var(--line);color:var(--text);text-decoration:none;min-width:0}
.a6-r:last-child{border-bottom:0}
.a6-ic{flex:none;width:34px;height:34px;border-radius:50%;display:grid;place-items:center;background:var(--input);color:var(--text-2)}
.a6-ic.up{background:var(--up-bg);color:var(--up)}.a6-ic.down{background:var(--down-bg);color:var(--down)}
.a6-m{flex:1;min-width:0}.a6-m b,.a6-m small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.a6-m b{font-size:13.5px;font-weight:600}.a6-m small{font-size:11.5px;color:var(--muted);margin-top:2px}
.a6-a{flex:none;text-align:right;max-width:44%;min-width:0}.a6-a b{display:block;font-size:13.5px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.a6-a small{display:block;font-size:11px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.a6-a .a2-pill{margin:3px 0 0}
.a6-a b.up{color:var(--up)}.a6-a b.down{color:var(--down)}
.a6-ch{width:100%;min-width:0}.a6-ch svg{display:block;max-width:100%}
.a6-ch line{stroke:var(--line)}.a6-ch text{fill:var(--muted);font-size:10px}.a6-ch text.em{fill:var(--text-2);font-size:12px}
.a6-s0{fill:var(--up)}.a6-s1{fill:var(--down)}.a6-s2{fill:var(--a2)}.a6-s3{fill:#6FA8FF}
.a6-lg{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:12px;color:var(--text-2);margin-bottom:8px}.a6-lg span{display:inline-flex;align-items:center;gap:6px}.a6-lg i{width:10px;height:10px;border-radius:3px;flex:none}
.a6-sum{font-size:12px;color:var(--text-2);margin:2px 0 6px}
.a6-ex{display:flex;gap:8px;align-items:center}`;
  document.head.appendChild(st);
}

/* ---------- charts (inline SVG, drawn at the width of the card) ---------- */
const cshort = v => Math.abs(v) >= 1e6 ? (v / 1e6).toFixed(1).replace(/\.0$/, "") + "M" : Math.abs(v) >= 1e3 ? (v / 1e3).toFixed(1).replace(/\.0$/, "") + "k" : String(Math.round(v * 100) / 100);
const dlabel = d => { const t = Date.parse(d + "T00:00:00Z"); return isNaN(t) ? d : new Date(t).toLocaleDateString("en-US", {month: "short", day: "numeric", timeZone: "UTC"}); };
function chartSvg(S, W, defs, label){
  W = Math.max(240, Math.floor(W || 300)); const H = 170, pl = 38, pr = 6, pt = 8, pb = 22, iw = W - pl - pr, ih = H - pt - pb;
  const mx0 = Math.max(0, ...S.flatMap(s => defs.map(d => +s[d.k] || 0)));
  if (!S.length || !mx0) return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}"><text class="em" x="${W / 2}" y="${H / 2}" text-anchor="middle">No data in this period</text></svg>`;
  const mag = Math.pow(10, Math.floor(Math.log10(mx0))), mx = ([1, 2, 4, 8, 10].find(m => m * mag >= mx0 - 1e-9) || 10) * mag || 1;
  let g = "";
  for (let i = 0; i <= 4; i++){ const y = pt + ih - ih * i / 4; g += `<line x1="${pl}" x2="${W - pr}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}"/><text x="${pl - 5}" y="${(y + 3.5).toFixed(1)}" text-anchor="end">${cshort(mx * i / 4)}</text>`; }
  const n = S.length, gw = iw / n, bw = Math.max(1, Math.min(22, gw * 0.78 / defs.length)), every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(iw / 62))));
  S.forEach((s, i) => {
    const cx = pl + gw * (i + .5), x0 = cx - bw * defs.length / 2;
    defs.forEach((d, j) => { const v = +s[d.k] || 0, h = v / mx * ih; if (h > 0) g += `<rect class="${d.c}" x="${(x0 + bw * j).toFixed(1)}" y="${(pt + ih - h).toFixed(1)}" width="${Math.max(1, bw - (bw > 4 ? 1 : 0)).toFixed(1)}" height="${h.toFixed(1)}" rx="${bw > 5 ? 2 : 0}"><title>${esc(dlabel(s.d) + ": " + d.n + " " + n2(v))}</title></rect>`; });
    if (i % every === 0) g += `<text x="${cx.toFixed(1)}" y="${H - 6}" text-anchor="middle">${esc(dlabel(s.d))}</text>`;
  });
  return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">${g}</svg>`;
}
const lgd = defs => `<div class="a6-lg">${defs.map(d => `<span><i class="${d.c}" style="background:${d.bg}"></i>${esc(d.n)}</span>`).join("")}</div>`;
const CH = {
  dw: {t: "Deposits vs withdrawals", ic: "swap", defs: [{k: "deposits", n: "Deposits", c: "a6-s0", bg: "var(--up)"}, {k: "withdrawals", n: "Withdrawals", c: "a6-s1", bg: "var(--down)"}]},
  nu: {t: "New users", ic: "users", defs: [{k: "newUsers", n: "New users", c: "a6-s2", bg: "var(--a2)"}]},
  vol: {t: "Trading volume", ic: "trade", defs: [{k: "volume", n: "Volume", c: "a6-s2", bg: "var(--a2)"}]},
  fee: {t: "Fees (trading + withdrawal)", ic: "fin", defs: [{k: "fees", n: "Fees", c: "a6-s3", bg: "#6FA8FF"}]}
};

/* ---------- views ---------- */
const badge = st => st === "success" ? pill("Successful", "ok") : st === "failed" ? pill("Failed", "bad") : st === "refunded" ? pill("Refunded", "blue") : pill("Pending", "warn");
function overviewHtml(d){
  const w = d.withdrawals, u = d.users, paid = w.paid;
  const kp = [kpi("Deposits", kfmt(d.deposits.usd), "fin", "up"), kpi("Withdrawn", kfmt(paid.usd), "out", "down"), kpi("Net flow", sgn(d.netFlow), "swap", d.netFlow >= 0 ? "up" : "down"),
    kpi("Fees", kfmt(d.fees.total), "bolt"), kpi("Volume", kfmt(d.volume), "trade"), kpi("Balances", kfmt(d.balances), "wallet"),
    kpi("Pending", kfmt(w.pending.usd), "clock", w.pending.n ? "warn" : ""), kpi("Failed", n0(w.failed.n), "info", w.failed.n ? "down" : ""), kpi("Refunded", n0(w.refunded.n), "swap")].join("");
  const tiles = [["all", u.total, "Total users"], ["new", u.today, "Joined today"], ["active", u.active, "Active"], ["dead", u.dead, "Dead (2d+)"], ["depositors", u.depositors, "Depositors"]]
    .map(([k, v, l]) => `<button type="button" class="a6-t" data-seg="${k}"><b class="num">${n0(v)}</b><small>${l}</small></button>`).join("");
  const kv = (a, b) => `<div class="a2-kv"><span>${a}</span><b>${b}</b></div>`;
  const money = kv("Deposits credited", `${n0(d.deposits.n)} · ${n2(d.deposits.usd)}`) + kv("Deposits below minimum", `${n0(d.deposits.belowMin.n)} · ${n2(d.deposits.belowMin.usd)}`)
    + kv("Withdrawals paid, auto", `${n0(paid.auto.n)} · ${n2(paid.auto.usd)}`) + kv("Withdrawals paid, manual", `${n0(paid.manual.n)} · ${n2(paid.manual.usd)}`)
    + kv("Withdrawals pending now", `${n0(w.pending.n)} · ${n2(w.pending.usd)}`) + kv("Withdrawals failed", `${n0(w.failed.n)} · ${n2(w.failed.usd)}`)
    + kv("Cancelled or rejected (refunded)", `${n0(w.refunded.n)} · ${n2(w.refunded.usd)}`) + kv("Trading fees", n2(d.fees.trading)) + kv("Withdrawal fees", n2(d.fees.withdrawal));
  const note = !d.trackSince ? "Volume and fee charts fill in from now on (tracking started with this version)." : d.range.from && d.trackSince > fday(d.range.from) ? `Volume charts start on ${d.trackSince}, the day tracking began.` : "";
  const chart = k => `<div class="a6-lg">${CH[k].defs.map(x => `<span><i style="background:${x.bg}"></i>${esc(x.n)}</span>`).join("")}</div><div class="a6-ch" data-ch="${k}"></div>`;
  return card(secH(I("dash", 18), "Key numbers", "reports"), `<div class="a2-kpis">${kp}</div><p class="a2-hint">Amounts in USDT. Net flow = deposits minus paid withdrawals.</p>`)
    + card(secH(I("users", 18), "Users", "reports"), `<div class="a6-ts">${tiles}</div><p class="a2-hint">Tap a number to see those users. Active = seen or active in the last 2 days. Dead = joined more than 2 days ago and not seen since.</p>`)
    + card(secH(I("swap", 18), CH.dw.t), chart("dw")) + card(secH(I("users", 18), CH.nu.t), chart("nu"))
    + card(secH(I("trade", 18), CH.vol.t), chart("vol") + (note ? `<p class="a2-hint">${esc(note)}</p>` : "")) + card(secH(I("fin", 18), CH.fee.t), chart("fee"))
    + card(secH(I("list", 18), "Money details"), money);
}
function payRow(x){
  const dep = x.type === "deposit", amt = dep ? "+" + n2(x.usd) : "-" + n2(x.usd);
  const l2 = [tstr(x.time), netName(x.net), x.mode === "auto" ? "Auto" : x.mode === "manual" ? "Manual" : "", x.tx ? "tx " + SHORT(x.tx) : ""].filter(Boolean).join(" · ");
  return `<a class="a6-r" href="#/admin/user/${esc(x.uid)}"><span class="a6-ic ${dep ? "up" : "down"}">${I(dep ? "down" : "up", 16)}</span><div class="a6-m"><b>${dep ? "Deposit" : "Withdrawal"} ${esc(x.coin)}</b><small>${esc(x.email || x.name || x.uid)}</small><small>${esc(l2)}</small></div>
    <div class="a6-a"><b class="num ${dep ? "up" : "down"}">${amt}</b>${badge(x.status)}${x.fee > 0 ? `<small>fee ${n2(x.fee)}</small>` : ""}</div></a>`;
}
function userRow(u){
  return `<a class="a6-r" href="#/admin/user/${esc(u.id)}"><span class="a6-ic">${esc((u.name || u.email || "?").trim().charAt(0).toUpperCase())}</span><div class="a6-m"><b>${esc(u.name || "User")}${u.blocked ? pill("Blocked", "bad") : ""}${u.kyc === "verified" ? pill("KYC", "ok") : ""}</b><small>${esc(u.email)}</small><small>Joined ${esc(fday(u.joined))} · seen ${esc(u.lastSeen ? ago(u.lastSeen) : "never")}</small></div>
    <div class="a6-a"><b class="num">${n2(u.balance)}</b><small>Dep ${n2(u.totalDeposit)}</small><small>Wd ${n2(u.totalWithdraw)}</small></div></a>`;
}

V.reports = sub => {
  RS.tab = sub === "payments" || sub === "users" ? sub : "overview";
  const tabs = [{v: "overview", l: "Overview"}, {v: "payments", l: "Payments"}, {v: "users", l: "Users"}];
  const g = resolve();
  const html = card(secH(I("chart", 18), "Reports", "reports", `<button type="button" class="a2-b sm pri" id="rpEx">${I("dl", 14)} Export PDF</button>`),
      chips("rpTab", tabs, RS.tab, "seg") + chips("rpRg", RANGES.map(([v, l]) => ({v, l})), RS.range, "row")
      + `<div class="a6-cu" id="rpCu" ${RS.range === "custom" ? "" : "hidden"}><label class="a2-f"><span>From</span><input id="rpCf" type="datetime-local" value="${esc(RS.cf || inputVal(g.from || Date.now() - 7 * DAY))}"></label><label class="a2-f"><span>To</span><input id="rpCt" type="datetime-local" value="${esc(RS.ct || inputVal(g.to))}"></label></div>`
      + `<p class="a2-hint" id="rpRt"></p>`, "s2 first")
    + `<div class="a6-body" id="rpBody"></div>`;
  let seq = 0; const ROs = []; let dt = null, gone = false;
  return {title: "Reports", noMode: true, layout: "c1", html, unmount(){ gone = true; clearTimeout(dt); ROs.splice(0).forEach(o => { try { o.disconnect(); } catch {} }); }, mount(r){
    const body = r.querySelector("#rpBody"), rt = r.querySelector("#rpRt");
    const syncChips = (id, v) => r.querySelectorAll("#" + id + " .a2-chip").forEach(b => { const on = b.dataset.v === v; b.classList.toggle("on", on); b.setAttribute("aria-checked", on); });
    const err = (el, e) => { el.innerHTML = empty(esc((e && e.message) || "Could not load")); };
    const drawCharts = d => {
      body.querySelectorAll("[data-ch]").forEach(el => {
        const k = el.dataset.ch, def = CH[k], draw = () => { el.innerHTML = chartSvg(d.series, el.clientWidth, def.defs, def.t + ", " + (d.bucket === "week" ? "weekly" : "daily")); };
        draw();
        if (window.ResizeObserver){ let w0 = el.clientWidth; const ro = new ResizeObserver(() => { if (Math.abs(el.clientWidth - w0) > 3){ w0 = el.clientWidth; draw(); } }); ro.observe(el); ROs.push(ro); }
      });
    };
    const goUsers = (seg) => {
      RS.tab = "users"; RS.seg = seg === "new" ? "new" : seg; RS.qu = "";
      if (seg === "new"){ RS.range = "today"; syncChips("rpRg", "today"); r.querySelector("#rpCu").hidden = true; }
      syncChips("rpTab", "users"); show();
    };
    async function loadOverview(){
      const my = ++seq, g = resolve(); rt.textContent = rangeText(g);
      body.innerHTML = `<p class="a2-hint a2-ld">Loading…</p>`;
      try { const d = await call(...reqOf("overview", g, RS)); if (my !== seq || gone) return; body.innerHTML = overviewHtml(d); drawCharts(d);
        body.querySelectorAll("[data-seg]").forEach(b => b.onclick = () => goUsers(b.dataset.seg)); }
      catch (e){ if (my === seq && !gone) err(body, e); }
    }
    async function loadPay(){
      const my = ++seq, g = resolve(), L = r.querySelector("#rpList"), S = r.querySelector("#rpSum"); rt.textContent = rangeText(g);
      L.innerHTML = `<p class="a2-hint a2-ld">Loading…</p>`;
      try { const d = await call(...reqOf("payments", g, RS)); if (my !== seq || gone) return;
        S.textContent = `${n0(d.total.n)} payment${d.total.n === 1 ? "" : "s"} · ${n2(d.total.usd)} USDT${d.truncated ? " · showing the latest 500" : ""}`;
        L.innerHTML = d.rows.length ? d.rows.map(payRow).join("") : empty("No payments for these filters."); }
      catch (e){ if (my === seq && !gone) err(L, e); }
    }
    async function loadUsers(){
      const my = ++seq, g = resolve(), L = r.querySelector("#rpList"), S = r.querySelector("#rpSum"); rt.textContent = rangeText(g);
      L.innerHTML = `<p class="a2-hint a2-ld">Loading…</p>`;
      try { const d = await call(...reqOf("users", g, RS)); if (my !== seq || gone) return;
        const c = d.counts, lbl = {all: "All", active: "Active", dead: "Dead (2+ days)", depositors: "Depositors", new: "New"};
        r.querySelectorAll("#rpSeg .a2-chip span").forEach(s => { const b = s.closest(".a2-chip"), k = b.dataset.v; s.textContent = `${lbl[k]} ${n0(c[k] || 0)}`; });
        S.textContent = `${n0(d.users.length)} user${d.users.length === 1 ? "" : "s"} shown${d.users.length >= 1000 ? " (first 1000)" : ""}`;
        L.innerHTML = d.users.length ? d.users.map(userRow).join("") : empty("No users in this group."); }
      catch (e){ if (my === seq && !gone) err(L, e); }
    }
    function show(){
      clearTimeout(dt);
      if (RS.tab === "overview") return loadOverview();
      if (RS.tab === "payments"){
        body.innerHTML = card(secH(I("fin", 18), "Payments", "reports"),
          chips("rpSt", [{v: "all", l: "All"}, {v: "success", l: "Successful"}, {v: "failed", l: "Failed"}, {v: "refunded", l: "Refunded"}, {v: "pending", l: "Pending"}], RS.st, "row")
          + chips("rpTy", [{v: "all", l: "All"}, {v: "deposit", l: "Deposits"}, {v: "withdrawal", l: "Withdrawals"}], RS.ty, "row")
          + `<label class="a2-f"><span>Search</span><input id="rpQ" type="text" maxlength="80" autocomplete="off" placeholder="Email, name, user ID or tx hash" value="${esc(RS.q)}"></label>`
          + `<p class="a6-sum" id="rpSum"></p><div id="rpList"></div>`, "s2");
        bindChips(r, "rpSt", v => { RS.st = v; loadPay(); }); bindChips(r, "rpTy", v => { RS.ty = v; loadPay(); });
        r.querySelector("#rpQ").oninput = e => { RS.q = e.target.value.trim(); clearTimeout(dt); dt = setTimeout(loadPay, 350); };
        return loadPay();
      }
      body.innerHTML = card(secH(I("users", 18), "Users", "reports"),
        chips("rpSeg", [["all", "All"], ["active", "Active"], ["dead", "Dead (2+ days)"], ["depositors", "Depositors"], ["new", "New"]].map(([v, l]) => ({v, l})), RS.seg, "row")
        + `<label class="a2-f"><span>Search</span><input id="rpQ" type="text" maxlength="80" autocomplete="off" placeholder="Email, name or user ID" value="${esc(RS.qu)}"></label>`
        + `<p class="a6-sum" id="rpSum"></p><div id="rpList"></div>`
        + `<p class="a2-hint">Passwords are never stored in readable form. Use Set new password on the user page.</p><p class="a2-hint">Joined range applies to <b>New</b>; other groups show the situation now.</p>`, "s2");
      bindChips(r, "rpSeg", v => { RS.seg = v; loadUsers(); });
      r.querySelector("#rpQ").oninput = e => { RS.qu = e.target.value.trim(); clearTimeout(dt); dt = setTimeout(loadUsers, 350); };
      loadUsers();
    }
    const reload = () => { if (RS.tab === "payments") loadPay(); else if (RS.tab === "users") loadUsers(); else loadOverview(); };
    bindChips(r, "rpTab", v => { RS.tab = v; show(); });
    bindChips(r, "rpRg", v => {
      RS.range = v; const cu = r.querySelector("#rpCu"); cu.hidden = v !== "custom";
      if (v === "custom"){ RS.cf = r.querySelector("#rpCf").value; RS.ct = r.querySelector("#rpCt").value; }
      reload();
    });
    const cust = () => { RS.cf = r.querySelector("#rpCf").value; RS.ct = r.querySelector("#rpCt").value; clearTimeout(dt); dt = setTimeout(reload, 500); };
    r.querySelector("#rpCf").onchange = cust; r.querySelector("#rpCt").onchange = cust;
    r.querySelector("#rpEx").onclick = () => exportSheet();
    show();
  }};
};

/* ======================= PDF export ======================= */
let JSPDF = null;
function loadPdf(){
  if (window.jspdf && window.jspdf.jsPDF) return Promise.resolve(window.jspdf.jsPDF);
  if (JSPDF) return JSPDF;
  const v = (/[?&]v=([\w.\-]+)/.exec(((document.querySelector('script[src*="?v="]') || {}).src) || "") || [])[1];
  return JSPDF = new Promise((ok, no) => {
    const s = document.createElement("script"); s.src = "js/vendor/jspdf.umd.min.js" + (v ? "?v=" + v : ""); s.async = true;
    s.onload = () => window.jspdf && window.jspdf.jsPDF ? ok(window.jspdf.jsPDF) : (JSPDF = null, no(new Error("PDF tool did not load")));
    s.onerror = () => { JSPDF = null; no(new Error("Could not load the PDF tool. Check your connection and try again.")); };
    document.head.appendChild(s);
  });
}
/* the standard PDF fonts only know Latin text: other characters become ? */
/* PDF text is English only: accents are dropped and any other script is removed (a name with no English letters shows "-") */
const pt = s => String(s == null ? "" : s).replace(/[\u2013\u2014\u2212]/g, "-").replace(/[\u00b7\u2022]/g, "|").replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\u2026/g, "...").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^\x20-\x7e]/g, "").replace(/ {2,}/g, " ").trim();
/* same small logic as the trade-history export (js/misc3.js): the Android app saves through NativeApp.saveFile, the browser downloads */
function saveFile(blob, name){
  const nat = window.NativeApp;
  if (nat && typeof nat.saveFile === "function"){
    const rd = new FileReader();
    rd.onload = () => { try { const r = nat.saveFile(String(rd.result).split(",")[1] || "", name, blob.type || "application/pdf"); if (r === false) throw 0; toast("Saved to Downloads", "ok"); } catch (e){ toast("Could not save the file", "bad"); } };
    rd.onerror = () => toast("Could not save the file", "bad");
    rd.readAsDataURL(blob); return;
  }
  const a = document.createElement("a"), url = URL.createObjectURL(blob);
  a.href = url; a.download = name; a.rel = "noopener"; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, t) => { const x = hex(a), y = hex(b); return x.map((v, i) => Math.round(v + (y[i] - v) * t)); };
const C = {a: "#1E5EFF", b: "#6FA8FF", ink: "#0B2A66", txt: "#1B2740", mut: "#5B6B86", tile: "#EEF4FF", line: "#D6E4FF", head: "#DCE9FF", zebra: "#F4F8FF", up: "#16A34A", dn: "#DC2626", wn: "#D97706", deep: "#0B3FB8"};

async function buildPdf(kind, g, f, title){
  const JP = await loadPdf(), [path, body] = reqOf(kind, g, f), d = await call(path, body);
  const doc = new JP({unit: "pt", format: "a4", compress: true}), W = 595.28, H = 841.89, M = 36, CW = W - 2 * M, app = pt(APP()) || "Admin report";
  const fill = c => doc.setFillColor(...(Array.isArray(c) ? c : hex(c))), stroke = c => doc.setDrawColor(...(Array.isArray(c) ? c : hex(c))), ink = c => doc.setTextColor(...(Array.isArray(c) ? c : hex(c)));
  const grad = (x, y, w, h, n = 48) => { for (let i = 0; i < n; i++){ fill(mix(C.a, C.b, i / (n - 1))); doc.rect(x + w * i / n, y, w / n + 0.8, h, "F"); } };
  const fit = (s, w) => { s = pt(s); if (doc.getTextWidth(s) <= w) return s; while (s.length > 1 && doc.getTextWidth(s + "...") > w) s = s.slice(0, -1); return s + "..."; };
  let y = 0;
  const logo = (cx, cy) => { fill("#FFFFFF"); doc.circle(cx, cy, 12, "F"); fill(C.a); doc.rect(cx - 6, cy - 1, 3, 7, "F"); doc.rect(cx - 1.5, cy - 6, 3, 12, "F"); doc.rect(cx + 3, cy - 3.5, 3, 9.5, "F"); };
  function first(){
    grad(0, 0, W, 88); fill("#DCE9FF"); doc.rect(0, 88, W, 4, "F"); logo(W - M - 12, 30);
    ink("#FFFFFF"); doc.setFont("helvetica", "bold"); doc.setFontSize(18); doc.text(app, M, 32);
    doc.setFontSize(12); doc.text(pt(title), M, 52); doc.setFont("helvetica", "normal"); doc.setFontSize(8.5);
    doc.text(pt("Period: " + rangeText(g)), M, 69); doc.text(pt("Generated: " + fdt(Date.now())), M, 80); y = 108;
  }
  function pageTop(){ grad(0, 0, W, 18); ink("#FFFFFF"); doc.setFont("helvetica", "bold"); doc.setFontSize(8); doc.text(app + "  |  " + pt(title), M, 12); y = 34; }
  const need = h => { if (y + h > H - 40){ doc.addPage(); pageTop(); return true; } return false; };
  function h2(t){ need(34); y += 6; fill(C.a); doc.rect(M, y - 8, 3, 11, "F"); ink(C.ink); doc.setFont("helvetica", "bold"); doc.setFontSize(10.5); doc.text(pt(t), M + 8, y + 1); y += 14; }
  function note(t, sz = 7.5){ doc.setFont("helvetica", "normal"); doc.setFontSize(sz); ink(C.mut); for (const ln of doc.splitTextToSize(pt(t), CW)){ need(11); doc.text(ln, M, y); y += 10; } y += 2; }
  /* small vector icons (white on a coloured circle) */
  function glyph(k, cx, cy){
    doc.setLineWidth(1.1); stroke("#FFFFFF"); fill("#FFFFFF"); doc.setLineCap && doc.setLineCap("round");
    if (k === "in"){ doc.line(cx, cy - 5, cx, cy + 3); doc.line(cx - 3.5, cy - 0.5, cx, cy + 3.2); doc.line(cx + 3.5, cy - 0.5, cx, cy + 3.2); doc.line(cx - 5, cy + 6, cx + 5, cy + 6); }
    else if (k === "out"){ doc.line(cx, cy + 4, cx, cy - 4); doc.line(cx - 3.5, cy - 0.8, cx, cy - 4.2); doc.line(cx + 3.5, cy - 0.8, cx, cy - 4.2); doc.line(cx - 5, cy + 6.5, cx + 5, cy + 6.5); }
    else if (k === "swap"){ doc.line(cx - 5, cy - 2.5, cx + 5, cy - 2.5); doc.line(cx + 2.5, cy - 5, cx + 5, cy - 2.5); doc.line(cx + 2.5, cy, cx + 5, cy - 2.5); doc.line(cx + 5, cy + 3, cx - 5, cy + 3); doc.line(cx - 2.5, cy + 0.5, cx - 5, cy + 3); doc.line(cx - 2.5, cy + 5.5, cx - 5, cy + 3); }
    else if (k === "users"){ doc.circle(cx, cy - 2.6, 2.4, "S"); doc.roundedRect(cx - 4.6, cy + 1.2, 9.2, 5, 2.2, 2.2, "S"); }
    else if (k === "bars"){ doc.rect(cx - 5.5, cy, 3, 5.5, "F"); doc.rect(cx - 1.5, cy - 3.5, 3, 9, "F"); doc.rect(cx + 2.5, cy - 6, 3, 11.5, "F"); }
    else if (k === "coin"){ doc.circle(cx, cy, 5.2, "S"); doc.line(cx, cy - 2.6, cx, cy + 2.6); doc.line(cx - 2, cy - 1, cx + 2, cy - 1); doc.line(cx - 2, cy + 1, cx + 2, cy + 1); }
    else if (k === "wallet"){ doc.roundedRect(cx - 6, cy - 4, 12, 9, 1.6, 1.6, "S"); doc.circle(cx + 3, cy + 0.5, 1, "F"); doc.line(cx - 6, cy - 1.5, cx + 6, cy - 1.5); }
    else if (k === "clock"){ doc.circle(cx, cy, 5.4, "S"); doc.line(cx, cy, cx, cy - 3.2); doc.line(cx, cy, cx + 2.6, cy + 1.6); }
    else if (k === "alert"){ doc.triangle(cx, cy - 5.8, cx - 6, cy + 4.6, cx + 6, cy + 4.6, "S"); doc.line(cx, cy - 1.8, cx, cy + 1.4); doc.circle(cx, cy + 3, 0.5, "F"); }
    else if (k === "pct"){ doc.circle(cx - 2.8, cy - 2.8, 1.6, "S"); doc.circle(cx + 2.8, cy + 2.8, 1.6, "S"); doc.line(cx + 4, cy - 4.5, cx - 4, cy + 4.5); }
    else { doc.line(cx - 4, cy, cx - 1, cy + 3.5); doc.line(cx - 1, cy + 3.5, cx + 4.5, cy - 3.5); }
    doc.setLineWidth(0.5);
  }
  const TONE = {up: C.up, down: C.dn, warn: C.wn, "": C.a};
  function tiles(list, cols){
    const gap = 8, w = (CW - gap * (cols - 1)) / cols, h = 44, big = cols <= 4, r = big ? 11 : 9;
    for (let i = 0; i < list.length; i += cols){
      need(h + 8);
      list.slice(i, i + cols).forEach((t, j) => {
        const x = M + j * (w + gap); fill(C.tile); stroke(C.line); doc.setLineWidth(0.6); doc.roundedRect(x, y, w, h, 5, 5, "FD");
        fill(TONE[t.tone || ""]); doc.circle(x + 6 + r, y + h / 2, r, "F"); glyph(t.ic, x + 6 + r, y + h / 2);
        const tx = x + 12 + r * 2, tw = w - (tx - x) - 4;
        doc.setFont("helvetica", "normal"); doc.setFontSize(7); ink(C.mut); doc.text(fit(t.l, tw), tx, y + 17);
        doc.setFont("helvetica", "bold"); doc.setFontSize(big ? 11.5 : 10.5); ink(C.ink); doc.text(fit(t.v, tw), tx, y + 33);
      });
      y += h + 8;
    }
    y += 5;
  }
  function table(cols, rows, o = {}){
    const tw = cols.reduce((a, c) => a + c.w, 0), sc = CW / tw, rh = 14.5, ws = cols.map(c => c.w * sc);
    const head = () => { need(rh * 2); fill(C.head); doc.rect(M, y, CW, 16, "F"); doc.setFont("helvetica", "bold"); doc.setFontSize(7.5); ink(C.ink);
      let x = M; cols.forEach((c, i) => { doc.text(fit(c.h, ws[i] - 6), c.a === "r" ? x + ws[i] - 3 : x + 3, y + 11, c.a === "r" ? {align: "right"} : undefined); x += ws[i]; }); y += 16; };
    head();
    if (!rows.length){ doc.setFont("helvetica", "italic"); doc.setFontSize(8); ink(C.mut); doc.text("No data for this period.", M + 3, y + 11); y += rh + 4; return; }
    rows.forEach((row, n) => {
      if (y + rh > H - 40){ doc.addPage(); pageTop(); head(); }
      if (n % 2){ fill(C.zebra); doc.rect(M, y, CW, rh, "F"); }
      doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); let x = M;
      cols.forEach((c, i) => { const v = c.f(row); ink(c.col ? c.col(row) || C.txt : C.txt); doc.text(fit(v, ws[i] - 6), c.a === "r" ? x + ws[i] - 3 : x + 3, y + 10, c.a === "r" ? {align: "right"} : undefined); x += ws[i]; });
      y += rh;
    });
    stroke(C.line); doc.setLineWidth(0.5); doc.line(M, y, M + CW, y); y += 10;
    if (o.after) note(o.after);
  }
  function chart(t, S, defs, bucket){
    const h = 118; need(h + 34); h2(t);
    let lx = M; doc.setFont("helvetica", "normal"); doc.setFontSize(7.5);
    defs.forEach(dd => { fill(dd.col); doc.rect(lx, y - 6, 7, 7, "F"); ink(C.txt); doc.text(dd.n, lx + 10, y); lx += 22 + doc.getTextWidth(dd.n); });
    y += 6; const x0 = M + 34, x1 = M + CW - 4, y0 = y + 4, y1 = y + h - 18, iw = x1 - x0, ih = y1 - y0;
    fill("#FAFCFF"); stroke(C.line); doc.setLineWidth(0.5); doc.roundedRect(M, y - 2, CW, h, 4, 4, "FD");
    const mx0 = Math.max(0, ...S.flatMap(s => defs.map(dd => +s[dd.k] || 0)));
    if (!S.length || !mx0){ doc.setFontSize(8); ink(C.mut); doc.text("No data in this period", M + CW / 2, y + h / 2, {align: "center"}); y += h + 10; return; }
    const mag = Math.pow(10, Math.floor(Math.log10(mx0))), mx = ([1, 2, 4, 8, 10].find(m => m * mag >= mx0 - 1e-9) || 10) * mag || 1;
    stroke("#E3ECFA"); doc.setFontSize(6.5); ink(C.mut);
    for (let i = 0; i <= 4; i++){ const yy = y1 - ih * i / 4; doc.line(x0, yy, x1, yy); doc.text(cshort(mx * i / 4), x0 - 4, yy + 2, {align: "right"}); }
    const n = S.length, gw = iw / n, bw = Math.max(0.6, Math.min(14, gw * 0.78 / defs.length)), every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(iw / 48))));
    S.forEach((s, i) => {
      const cx = x0 + gw * (i + .5), bx = cx - bw * defs.length / 2;
      defs.forEach((dd, j) => { const v = +s[dd.k] || 0, hh = v / mx * ih; if (hh > 0){ fill(dd.col); doc.rect(bx + bw * j, y1 - hh, Math.max(0.5, bw - (bw > 4 ? 0.8 : 0)), hh, "F"); } });
      if (i % every === 0){ ink(C.mut); doc.setFontSize(6.5); doc.text(dlabel(s.d), cx, y1 + 10, {align: "center"}); }
    });
    y += h + 10; if (bucket === "week") note("Each bar is one week (starting Monday).");
  }

  /* ----- content ----- */
  first();
  if (kind === "overview"){
    const w = d.withdrawals, u = d.users, paid = w.paid;
    h2("Summary");
    tiles([{l: "Deposits", v: n2(d.deposits.usd) + " USDT", ic: "in", tone: "up"}, {l: "Withdrawals paid", v: n2(paid.usd) + " USDT", ic: "out", tone: "down"},
      {l: "Net flow", v: sgn(d.netFlow) + " USDT", ic: "swap", tone: d.netFlow >= 0 ? "up" : "down"}, {l: "Fees revenue", v: n2(d.fees.total) + " USDT", ic: "pct"},
      {l: "Trading volume", v: n2(d.volume) + " USDT", ic: "bars"}, {l: "User balances now", v: n2(d.balances) + " USDT", ic: "wallet"},
      {l: "Pending withdrawals", v: n0(w.pending.n) + " / " + n2(w.pending.usd), ic: "clock", tone: w.pending.n ? "warn" : ""}, {l: "Failed / refunded", v: n0(w.failed.n) + " / " + n0(w.refunded.n), ic: "alert", tone: w.failed.n ? "down" : ""}], 4);
    h2("Users");
    tiles([{l: "Total users", v: n0(u.total), ic: "users"}, {l: "New in period", v: n0(u.newInRange), ic: "users", tone: "up"}, {l: "Active (2 days)", v: n0(u.active), ic: "bars", tone: "up"}, {l: "Dead (2+ days)", v: n0(u.dead), ic: "clock", tone: "warn"}, {l: "Depositors", v: n0(u.depositors), ic: "coin"}], 5);
    h2("Payments breakdown");
    table([{h: "Item", w: 3, f: r => r[0]}, {h: "Count", w: 1, a: "r", f: r => r[1]}, {h: "USDT", w: 1.4, a: "r", f: r => r[2]}],
      [["Deposits credited", n0(d.deposits.n), n2(d.deposits.usd)], ["Deposits below minimum (not credited)", n0(d.deposits.belowMin.n), n2(d.deposits.belowMin.usd)],
        ["Withdrawals paid, automatic", n0(paid.auto.n), n2(paid.auto.usd)], ["Withdrawals paid, manual", n0(paid.manual.n), n2(paid.manual.usd)], ["Withdrawals pending now", n0(w.pending.n), n2(w.pending.usd)],
        ["Withdrawals failed", n0(w.failed.n), n2(w.failed.usd)], ["Withdrawals cancelled or rejected (refunded)", n0(w.refunded.n), n2(w.refunded.usd)], ["Trading fees", "", n2(d.fees.trading)], ["Withdrawal fees", "", n2(d.fees.withdrawal)]]);
    chart("Deposits vs withdrawals (USDT)", d.series, [{k: "deposits", n: "Deposits", col: C.a}, {k: "withdrawals", n: "Withdrawals", col: C.b}], d.bucket);
    chart("New users", d.series, [{k: "newUsers", n: "New users", col: C.deep}], d.bucket);
    chart("Trading volume (USDT)", d.series, [{k: "volume", n: "Volume", col: C.a}], d.bucket);
    chart("Fees (USDT)", d.series, [{k: "fees", n: "Fees", col: C.b}], d.bucket);
    if (!d.trackSince || (g.from && d.trackSince > fday(g.from))) note("Daily volume and fee charts start on the day tracking began" + (d.trackSince ? " (" + d.trackSince + ")" : "") + ". All-time totals are complete.");
    h2(d.bucket === "week" ? "Weekly summary" : "Daily summary");
    table([{h: d.bucket === "week" ? "Week of" : "Date", w: 1.4, f: r => r.d}, {h: "Deposits", w: 1.3, a: "r", f: r => n2(r.deposits)}, {h: "Withdrawals", w: 1.3, a: "r", f: r => n2(r.withdrawals)},
      {h: "New users", w: 1, a: "r", f: r => n0(r.newUsers)}, {h: "Volume", w: 1.4, a: "r", f: r => n2(r.volume)}, {h: "Fees", w: 1.2, a: "r", f: r => n2(r.fees)}], d.series.slice().reverse());
    note("Active user = seen, logged in or had wallet activity in the last 2 days. Dead user = signed up more than 2 days ago and no activity in the last 2 days. Depositor = at least one credited deposit. Dates use this device's time zone.", 7);
  } else if (kind === "payments"){
    const rs = d.rows, sum = st => rs.filter(x => x.status === st), tot = a => a.reduce((s, x) => s + x.usd, 0);
    h2("Summary");
    tiles([{l: "Payments", v: n0(d.total.n) + " / " + n2(d.total.usd), ic: "coin"}, {l: "Successful", v: n0(sum("success").length) + " / " + n2(tot(sum("success"))), ic: "check", tone: "up"},
      {l: "Failed", v: n0(sum("failed").length) + " / " + n2(tot(sum("failed"))), ic: "alert", tone: sum("failed").length ? "down" : ""}, {l: "Refunded", v: n0(sum("refunded").length) + " / " + n2(tot(sum("refunded"))), ic: "swap"},
      {l: "Pending", v: n0(sum("pending").length) + " / " + n2(tot(sum("pending"))), ic: "clock", tone: sum("pending").length ? "warn" : ""}, {l: "Fees on these", v: n2(rs.reduce((s, x) => s + x.fee, 0)), ic: "pct"}], 3);
    note(`Filters: status ${f.st}, type ${f.ty}${f.q ? ", search \"" + f.q + "\"" : ""}. Counts and amounts in the tiles are for the rows listed (USDT value).${d.truncated ? " Only the latest 500 of " + n0(d.total.n) + " payments are listed." : ""}`);
    h2("Payments");
    table([{h: "Time", w: 1.75, f: x => fdt(x.time)}, {h: "User", w: 2.2, f: x => x.email || pt(x.name) || x.uid}, {h: "Type", w: 1, f: x => x.type === "deposit" ? "Deposit" : "Withdrawal"}, {h: "Coin / net", w: 1.3, f: x => x.coin + " " + netName(x.net)},
      {h: "USDT", w: 1.2, a: "r", f: x => (x.type === "deposit" ? "+" : "-") + n2(x.usd)}, {h: "Fee", w: .8, a: "r", f: x => x.fee ? n2(x.fee) : "-"},
      {h: "Status", w: 1.1, f: x => ({success: "Successful", failed: "Failed", refunded: "Refunded", pending: "Pending"})[x.status], col: x => ({success: C.up, failed: C.dn, refunded: C.a, pending: C.wn})[x.status]},
      {h: "Mode", w: .9, f: x => x.mode === "auto" ? "Auto" : x.mode === "manual" ? "Manual" : "-"}, {h: "Tx", w: 1.5, f: x => x.tx ? SHORT(x.tx) : "-"}], rs);
  } else {
    const c = d.counts, lbl = {all: "All users", active: "Active", dead: "Dead (2+ days)", depositors: "Depositors", new: "New in period"};
    h2("Summary");
    tiles([{l: "All users", v: n0(c.all), ic: "users"}, {l: "Active", v: n0(c.active), ic: "bars", tone: "up"}, {l: "Dead (2+ days)", v: n0(c.dead), ic: "clock", tone: "warn"}, {l: "Depositors", v: n0(c.depositors), ic: "coin"}, {l: "New in period", v: n0(c.new), ic: "users", tone: "up"}], 5);
    note(`Group listed: ${lbl[f.seg]}${f.qu ? ", search \"" + f.qu + "\"" : ""}. ${n0(d.users.length)} user${d.users.length === 1 ? "" : "s"}. The period applies to the New group; other groups show the situation at the time of the report. Passwords are never stored in readable form and are not part of this report.`);
    h2(lbl[f.seg]);
    table([{h: "Name", w: 1.5, f: u => pt(u.name) || "-"}, {h: "Email", w: 2.5, f: u => u.email}, {h: "Joined", w: 1.1, f: u => fday(u.joined)}, {h: "Last seen", w: 1.1, f: u => u.lastSeen ? fday(u.lastSeen) : "never"},
      {h: "Deposited", w: 1.1, a: "r", f: u => n2(u.totalDeposit)}, {h: "Withdrawn", w: 1.1, a: "r", f: u => n2(u.totalWithdraw)}, {h: "Balance", w: 1.1, a: "r", f: u => n2(u.balance)},
      {h: "Status", w: .9, f: u => u.blocked ? "Blocked" : "OK", col: u => u.blocked ? C.dn : C.txt}], d.users);
  }
  /* footer on every page */
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++){ doc.setPage(i); stroke(C.line); doc.setLineWidth(0.5); doc.line(M, H - 30, W - M, H - 30); doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); ink(C.mut);
    doc.text(app + "  |  " + pt(title), M, H - 19); doc.text(`Page ${i} of ${n}`, W - M, H - 19, {align: "right"}); }
  return doc.output("blob");
}

const KINDS = {overview: "Overview report", payments: "Payments report", users: "Users report"};
const TYPES = [["screen", "As shown", null], ["daily", "Daily", "today"], ["weekly", "Weekly", "7d"], ["monthly", "Monthly", "30d"], ["lifetime", "Lifetime", "all"]];
function exportSheet(){
  const kind = RS.tab, cur = {t: "screen"};
  const rg = () => { const row = TYPES.find(x => x[0] === cur.t); return resolve(row && row[2] ? row[2] : RS.range); };
  U.sheet("Export PDF", `<div class="a2-sh"><p class="a2-hint" style="margin-top:0">${esc(KINDS[kind])}: exactly what is shown now${kind === "payments" ? " (same status, type and search)" : kind === "users" ? " (same group and search)" : ""}, for the period below.</p>
    <div class="a2-lbl">Report type</div>${chips("rpXt", TYPES.map(([v, l]) => ({v, l})), "screen", "row")}
    <p class="a2-hint" id="rpXr"></p><div class="a2-err" id="rpXe"></div>
    <button type="button" class="a2-b pri" id="rpXg">${I("dl", 16)} Create PDF</button></div>`, el => {
    const show = () => { el.querySelector("#rpXr").textContent = "Period: " + rangeText(rg()); };
    bindChips(el, "rpXt", v => { cur.t = v; show(); }); show();
    const btn = el.querySelector("#rpXg"), er = el.querySelector("#rpXe");
    btn.onclick = async () => {
      if (btn.disabled) return; btn.disabled = true; er.textContent = ""; const was = btn.innerHTML; btn.textContent = "Creating PDF…";
      try {
        const g = rg(), row = TYPES.find(x => x[0] === cur.t), title = KINDS[kind] + (row && row[2] ? " - " + row[1] : "");
        const blob = await buildPdf(kind, g, RS, title), d = new Date();
        const slug = pt(APP()).toLowerCase().replace(/[^a-z0-9]+/g, "") || "report";
        saveFile(blob, `${slug}-report-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.pdf`);
        U.closeLayer();
      } catch (e){ er.textContent = (e && e.message) || "Could not create the PDF."; btn.disabled = false; btn.innerHTML = was; }
    };
  });
}
window.AdminReports = {buildPdf, resolve, RS};   /* for tests / other admin files */
})();
