/* ===== v6.8 fixmisc: VIP/account level, Share PnL hook, keyboard-close commit ===== */
(function(){
const {esc, ic, store, toast} = U;
const S = () => store.s;
const num = (v, d = 2) => Number(v).toLocaleString("en-US", {minimumFractionDigits: d, maximumFractionDigits: d});
const money = v => num(v, 2);
const compact = v => v >= 1e9 ? num(v / 1e9, 1) + "B" : v >= 1e6 ? num(v / 1e6, v % 1e6 ? 1 : 0) + "M" : v >= 1e3 ? num(v / 1e3, 0) + "K" : String(Math.round(v));
const DAY = 864e5;

/* ================= VIP / account level ================= */
const BASE = {spot: .020, fm: .010, ft: .010, opt: .030};          // matches the engine's real fee rates (%)
const TIERS = [
  {n: "VIP0", vol: 0, dep: 0, off: 0},
  {n: "VIP1", vol: 1e5, dep: 1e4, off: 10},
  {n: "VIP2", vol: 5e5, dep: 5e4, off: 20},
  {n: "VIP3", vol: 2e6, dep: 2e5, off: 30},
  {n: "VIP4", vol: 1e7, dep: 1e6, off: 40},
  {n: "VIP5", vol: 5e7, dep: 5e6, off: 50}
];
const fee = (b, off) => (b * (1 - off / 100)).toFixed(4).replace(/0+$/, "").replace(/\.$/, ".0") + "%";
const feeP = (b, off) => { const v = b * (1 - off / 100); return v.toFixed(v < .01 ? 4 : 3) + "%"; };
function stats(){
  const s = S(), now = Date.now(), from = now - 30 * DAY; let vol = 0, dep = 0;
  try { (s.history || []).forEach(x => { if ((x.closed || 0) >= from) vol += Number(x.amount) || 0; }); } catch {}
  try { ((s.fut && s.fut.history) || []).forEach(x => { if ((x.closed || 0) >= from) vol += (Number(x.closedVol) || 0) * (Number(x.exit) || Number(x.entry) || 0) + (Number(x.closedVol) || 0) * (Number(x.entry) || 0); }); } catch {}
  try { ((s.spot && s.spot.history) || []).forEach(x => { if ((x.ts || 0) >= from) vol += (Number(x.qty) || 0) * (Number(x.price) || 0); }); } catch {}
  try { ((s.options && s.options.history) || []).forEach(x => { if ((x.closed || 0) >= from) vol += Number(x.cost || x.premium || 0); }); } catch {}
  try { (s.tx || []).forEach(x => { if (x.kind === "deposit" && !/^Earn/i.test(x.method || "")) dep += Number(x.amount) || 0; }); } catch {}
  return {vol, dep};
}
function tier(){
  const st = stats(); let i = 0;
  TIERS.forEach((t, k) => { if (k && (st.vol >= t.vol || st.dep >= t.dep)) i = k; });
  return Object.assign({i, t: TIERS[i], name: TIERS[i].n, next: TIERS[i + 1] || null}, st);
}
const bar = (v, t) => `<div class="fm-bar"><i style="width:${Math.max(2, Math.min(100, v / t * 100))}%"></i></div>`;
function openVip(){
  const c = tier(), lv = (window.E && E.level) ? E.level() : null, n = c.next;
  const hero = `<div class="vp-hero"><div class="vp-cur"><span class="vp-badge vip-l${c.i}">${esc(c.name)}</span><div><b>${"VIP " + c.i}</b><small>${n ? "Next: " + n.n : "Highest level reached"}</small></div></div>
    <div class="vp-stats"><div><span>30-day volume</span><b class="num">${money(c.vol)} USDT</b></div><div><span>Total deposits</span><b class="num">${money(c.dep)} USDT</b></div></div>
    ${n ? `<div class="vp-prog"><div class="vp-pl"><span>30-day volume</span><b class="num">${compact(c.vol)} / ${compact(n.vol)}</b></div>${bar(c.vol, n.vol)}
      <div class="vp-pl"><span>Total deposits</span><b class="num">${compact(c.dep)} / ${compact(n.dep)}</b></div>${bar(c.dep, n.dep)}
      <p class="vp-note">Reach <b>either</b> requirement to unlock ${n.n} and lower fees.</p></div>` : `<p class="vp-note">You have the best fee rates available.</p>`}</div>`;
  const now = `<h4 class="vp-h">Your fees today</h4><div class="vp-fees">
    <div><span>Spot</span><b class="num">${feeP(BASE.spot, c.t.off)}</b></div>
    <div><span>Futures maker / taker</span><b class="num">${feeP(BASE.fm, c.t.off)} / ${feeP(BASE.ft, c.t.off)}</b></div>
    <div><span>Options</span><b class="num">${feeP(BASE.opt, c.t.off)}</b></div>
    <div><span>Up / Down</span><b class="up">No fee</b></div></div>`;
  const list = TIERS.map((t, k) => `<div class="vp-t ${k === c.i ? "on" : ""}"><div class="vp-th"><b><span class="vip-dot vip-l${k}"></span>${t.n}</b>${k === c.i ? '<span class="pm-pill g">Current</span>' : ""}</div>
    <p class="vp-rq">${k ? `30-day volume ≥ <b>${compact(t.vol)}</b> USDT <u>or</u> total deposits ≥ <b>${compact(t.dep)}</b> USDT` : "Starting level for every new account"}</p>
    <div class="vp-g"><div><span>Spot</span><b class="num">${feeP(BASE.spot, t.off)}</b></div><div><span>Futures M/T</span><b class="num">${feeP(BASE.fm, t.off)}/${feeP(BASE.ft, t.off)}</b></div><div><span>Options</span><b class="num">${feeP(BASE.opt, t.off)}</b></div><div><span>Up / Down</span><b class="up">No fee</b></div></div></div>`).join("");
  U.sheet("Account level", hero + now + `<h4 class="vp-h">All levels</h4><div class="vp-list">${list}</div>` +
    (lv ? `<div class="pm-kv" style="margin-top:6px"><span>Activity level</span><b>Lv.${lv.lvl} · ${Math.max(0, lv.need - lv.cur)} XP to next</b></div>` : "") +
    `<p class="pm-s" style="margin:10px 0 0">Volume counts closed binary, futures and spot trades of the last 30 days. Fee rates shown per level; binary trades never carry a fee.</p>`);
}
window.VIPX = {open: openVip, tier, stats, TIERS};

/* ================= Pair popup (same rows as the app's pair picker, but a small window on top of any sheet; used instead of native <select> lists) ================= */
function pairRows(list, cur, q, opt){
  const qq = (q || "").trim().toUpperCase(), vol = p => p.qv && window.CH ? CH.fmtVol(p.qv) : "";
  const rows = list.filter(p => !qq || p.sym.includes(qq) || (UI.fullName(p) || "").toUpperCase().includes(qq) || M.label(p).toUpperCase().includes(qq));
  return rows.map(p => `<button type="button" class="pk-row pp-row${p.sym === cur ? " on" : ""}" data-s="${esc(p.sym)}">${UI.pairIcon(p, 30)}<div class="pk-n"><b>${esc(M.label(p))}</b><small><span class="pk-fn">${esc(UI.fullName(p))}</span> ${vol(p) ? `<span class="num">${vol(p)}</span>` : ""}${opt.payout ? `<span class="pk-pp">${Math.round(E.payoutOf(p.sym) * 100)}%</span>` : ""}</small></div>
    <div class="pk-p"><b class="num">${M.fmtPx(p)}</b></div><span class="pk-c ${p.closed ? "cl" : (p.chg || 0) < 0 ? "dn" : ""}">${p.closed ? "Closed" : p.chg == null ? "--" : U.pct(p.chg)}</span></button>`).join("") || `<div class="pp-empty">No pairs found</div>`;
}
function pairPopup(opt){
  const old = document.getElementById("ppWin"); if (old) old.remove();
  const list = opt.list || [...M.pairs.values()].filter(p => p.type === "crypto" && p.tradable && /USDT$/.test(p.sym)).sort((a, b) => (a.rank || 999) - (b.rank || 999)).slice(0, 80);
  const box = document.createElement("div"); box.id = "ppWin"; box.className = "pp-back";
  box.innerHTML = `<div class="pp-win" role="dialog" aria-modal="true" aria-label="${esc(opt.title || "Select pair")}"><div class="pp-h"><b>${esc(opt.title || "Select pair")}</b><button type="button" class="icon-btn" data-ppx aria-label="Close">${ic("close", 18)}</button></div>
    <label class="search pp-s">${ic("search", 16)}<input placeholder="Search" autocomplete="off" aria-label="Search pairs"></label><div class="pp-hd"><span>Name / Vol</span><span>Last Price</span><span>24h Chg%</span></div><div class="pp-l">${pairRows(list, opt.cur, "", opt)}</div></div>`;
  document.body.appendChild(box); requestAnimationFrame(() => box.classList.add("show"));
  const close = () => { box.classList.remove("show"); document.removeEventListener("keydown", esc2); setTimeout(() => box.remove(), 180); };
  const esc2 = e => { if (e.key === "Escape") close(); };
  document.addEventListener("keydown", esc2);
  box.addEventListener("click", e => {
    if (e.target === box || e.target.closest("[data-ppx]")) return close();
    const b = e.target.closest("[data-s]"); if (b){ close(); if (b.dataset.s !== opt.cur) opt.onPick && opt.onPick(b.dataset.s); }
  });
  const inp = box.querySelector("input"); inp.addEventListener("input", () => { box.querySelector(".pp-l").innerHTML = pairRows(list, opt.cur, inp.value, opt); });
  const cur = box.querySelector(".pp-row.on"); if (cur) setTimeout(() => cur.scrollIntoView({block: "center"}), 30);
  return close;
}
/* field button that opens the popup: <button id=...>icon NAME chevron</button> */
function pairField(id, sym, label){
  const p = M.get(sym);
  return `<button type="button" class="pm-pair" id="${id}" data-sym="${esc(sym)}" aria-label="${esc(label || "Select pair")}">${p ? UI.pairIcon(p, 24) : ""}<b>${esc(p ? M.label(p) : sym)}</b><span class="grow"></span>${ic("chevd", 16)}</button>`;
}
function pairFieldSet(btn, sym){ const p = M.get(sym); btn.dataset.sym = sym; btn.innerHTML = `${p ? UI.pairIcon(p, 24) : ""}<b>${esc(p ? M.label(p) : sym)}</b><span class="grow"></span>${ic("chevd", 16)}`; }
Object.assign(window.UI, {pairPopup, pairField, pairFieldSet});

/* ================= Share PnL (PnL analysis page) -> real image card ================= */
(function(){
  const orig = U.sheet;
  U.sheet = function(title, html, mount, close){
    if (title === "Share PnL" && typeof html === "string" && html.includes("pn-card") && UI.sharePnl){
      try {
        const d = document.createElement("div"); d.innerHTML = html;
        const q = s => (d.querySelector(s) || {}).textContent || "";
        const roi = parseFloat(q(".pn-croi").replace(/[+,%\s]/g, "")), pnlTxt = (d.querySelector(".pn-croi").nextElementSibling || {}).textContent || "0";
        const pnl = parseFloat(pnlTxt.replace(/[+,\sA-Za-z]/g, "")) || 0, cg = [...d.querySelectorAll(".pn-cg b")].map(x => x.textContent);
        const meta = q(".pn-ch-h span");
        return UI.sharePnl({summary: true, label: "Trading summary", mode: meta, roi: isFinite(roi) ? roi : 0, pnl, stats: [["Trades", cg[0] || "--"], ["Win rate", cg[1] || "--"], ["Profit factor", cg[2] || "--"]], product: "Demo trading", time: Date.now()});
      } catch (e) { /* fall through to the original sheet */ }
    }
    return orig.apply(this, arguments);
  };
})();

/* ================= keyboard closed -> commit the typed value ================= */
(function(){
  const isTxt = el => el && (el.tagName === "TEXTAREA" || (el.tagName === "INPUT" && !/^(checkbox|radio|range|button|submit|file|color)$/i.test(el.type)));
  const commit = el => { try { el.dispatchEvent(new Event("input", {bubbles: true})); el.dispatchEvent(new Event("change", {bubbles: true})); } catch {} };
  let vals = new WeakMap();
  document.addEventListener("focusin", e => { if (isTxt(e.target)) vals.set(e.target, e.target.value); }, true);
  document.addEventListener("focusout", e => { const t = e.target; if (isTxt(t) && vals.get(t) !== t.value){ vals.set(t, t.value); /* native change fires too; dispatch only if the browser did not */ } }, true);
  const vv = window.visualViewport; let h = vv ? vv.height : innerHeight, ih = innerHeight, kb = false;
  const closed = () => { const a = document.activeElement; if (isTxt(a)){ commit(a); a.blur(); } };
  const onRs = () => { const nh = vv ? vv.height : innerHeight, nih = innerHeight;
    if (nh < h - 120 || nih < ih - 120) kb = true;
    else if (kb && (nh > h + 80 || nih > ih + 80 || (vv && nh >= nih - 40 && h < nih - 120))){ kb = false; closed(); }
    h = nh; ih = nih; };
  if (vv) vv.addEventListener("resize", onRs); addEventListener("resize", onRs);
  document.addEventListener("keydown", e => { if (e.key === "Enter" && e.target && e.target.tagName === "INPUT" && isTxt(e.target) && !e.isComposing){ commit(e.target); e.target.blur(); } }, true);
})();
})();
