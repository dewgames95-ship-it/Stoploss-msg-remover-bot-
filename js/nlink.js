/* v7.6.5 notification hub (window.NLINK). Loads after js/admin3.js, before js/app.js.
   1. Deep links: every notification carries `link` = "#/<page>[/<sub>]?sec=<section>[&id=<x>]" (or "msg:<id>" for an admin message).
      U.pushNotif(cat, title, body, tone, link) / store.notify(title, body, kind, link) store it; calls without a link get one from
      derive(). Tapping an in-app toast, a row in the bell list (UI.openNotifs, PDX.openNotif) or, on Android, resuming the app from a
      system notification opens that page and section (NLINK.go). Sections: positions / orders / history (the page's own tab buttons),
      txs (Recent transactions), kyc (verification sheet), copy (+id: one prediction copy's positions), or any [data-sec="<name>"].
   2. Admin activity feed (window.ADMF, localStorage nt_adm_feed): Real-account activity with the user's name (sign-up, login,
      deposit / withdrawal requests, trades opened / closed per product, prediction and copy actions, Earn, KYC, referral sign-ups).
      Read by Admin2 events() (bell + unread count) and shown in #/admin/notifs; each row opens its admin section.
   3. Admin -> user messages (localStorage nt_adm_msgq): popup modal the next time the user is in the app + a row in their list.
   4. KYC review requests (window.ADMK, localStorage nt_kyc_req): shown in #/admin/requests with approve / reject. */
(function(){
"use strict";
if (!window.U || !U.store) return;
const {store, bus, esc, ic} = U;
const now = () => Date.now();
const rdL = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch { return d; } };
const wrL = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
const isReal = () => !!(window.ACCT && ACCT.isReal());
const inAdmin = () => /^#\/admin/.test(location.hash);
const f2 = v => (+v || 0).toLocaleString("en-US", {minimumFractionDigits: 2, maximumFractionDigits: 2});
const sg = v => ((+v || 0) >= 0 ? "+" : "-") + f2(Math.abs(+v || 0));
const uid = () => now().toString(36) + Math.random().toString(36).slice(2, 7);
const short = (s, n = 48) => { s = String(s || "").trim(); return s.length > n ? s.slice(0, n - 1).replace(/[\s,.;:-]+$/, "") + "…" : s; };

/* ---------- styles ---------- */
try {
  const st = document.createElement("style"); st.id = "nlink-css";
  st.textContent = ".toast.nl-tap{pointer-events:auto;cursor:pointer}.nt-row[data-nid],.pdx-nr[data-nid]{cursor:pointer}"
    + ".nl-msg{text-align:center;padding:4px 2px 0}.nl-msg-i{width:48px;height:48px;border-radius:50%;display:grid;place-items:center;margin:0 auto 12px;background:var(--brand-soft,rgba(46,107,255,.14));color:var(--brand,#2E6BFF)}"
    + ".nl-msg h3{font-size:17px;font-weight:700;margin:0 0 6px;line-height:1.3}.nl-msg p{font-size:14px;line-height:1.5;color:var(--text-2,var(--text));margin:0 0 18px;white-space:pre-wrap;word-break:break-word}.nl-msg small{display:block;font-size:11.5px;color:var(--muted);margin:-10px 0 16px}.nl-msg .btn{width:100%}"
    + "a.a2-ac.nlf{color:inherit;text-decoration:none}a.a2-ac.nlf:hover b{color:var(--a2,#3D8BFF)}.a2-ac.nlf .nlf-n{display:flex;gap:6px;align-items:baseline;min-width:0}.a2-ac.nlf .nlf-n b{flex:none;max-width:55%}.a2-ac.nlf .nlf-n i{font-style:normal;font-size:11px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.a2-ac.nlf small{white-space:normal;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}.a2-ac.nlf>svg{flex:none;color:var(--muted)}"
    + ".nlk-l{display:flex;flex-direction:column;gap:10px}.nlk{border:1px solid var(--line);border-radius:10px;padding:12px}.nlk-h{display:flex;align-items:center;gap:10px;margin-bottom:8px}.nlk-h>div{flex:1;min-width:0}.nlk-h b{display:block;font-size:14px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.nlk-h small{display:block;font-size:11.5px;color:var(--muted)}"
    + ".nlk-g{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px 12px;margin-bottom:10px}.nlk-g div{min-width:0}.nlk-g span{display:block;font-size:11px;color:var(--muted)}.nlk-g b{display:block;font-size:13px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}"
    + ".nlk-im{display:flex;gap:8px;margin-bottom:10px;flex-wrap:wrap}.nlk-im button{padding:0;border:1px solid var(--line);border-radius:8px;overflow:hidden;width:88px;height:64px;background:var(--input);position:relative;cursor:zoom-in}.nlk-im img{width:100%;height:100%;object-fit:cover;display:block}.nlk-im em{position:absolute;left:0;right:0;bottom:0;font-size:10px;font-style:normal;background:rgba(0,0,0,.55);color:#fff;padding:1px 4px;text-align:left}"
    + ".nlk-no{font-size:12px;color:var(--muted);margin:0 0 10px}.nlk .a2-btns{margin:0}.nlk-r{font-size:12px;color:var(--muted);margin:0}.nlk-big{display:block;max-width:100%;max-height:70vh;margin:0 auto;border-radius:8px}"
    + ".nlm-f textarea{width:100%;min-height:96px;resize:vertical;font:inherit;font-size:14px;padding:10px 12px;border-radius:var(--r-ctl,8px);border:1px solid var(--line);background:var(--input);color:var(--text);box-sizing:border-box}";
  document.head.appendChild(st);
} catch {}

/* =====================================================================================================
   1. Deep links
   ===================================================================================================== */
let LBL = null, lblT = 0;
function symOfLabel(tok){
  if (!tok || !window.M) return "";
  if (!LBL || (!LBL[tok] && now() - lblT > 10e3)){ LBL = {}; lblT = now(); try { M.pairs.forEach((p, s) => { try { LBL[M.label(p)] = s; } catch {} }); } catch {} }
  if (LBL[tok]) return LBL[tok];
  const m = /^([A-Z0-9]{2,12})\/USDT$/.exec(tok); return m ? m[1] + "USDT" : "";
}
const firstTok = b => String(b || "").trim().split(/\s/)[0];
/* link for a notification that was pushed without one (title / body patterns of every notify call in the app) */
function derive(cat, title, body){
  const t = String(title || ""), b = String(body || "");
  if (cat === "game" || /^Race /.test(t)) return "#/racer";
  if (cat === "predict"){
    if (/^(Copied BUY|Closed|Sold) /.test(t)) return "#/predict/copy";
    if (/won|lost|Cashed out|Position closed|Market resolved/i.test(t)) return "#/predict/portfolio?sec=history";
    if (/Limit order placed/i.test(t)) return "#/predict/portfolio?sec=orders";
    return "#/predict/portfolio?sec=positions";
  }
  if (/^(Take profit hit|Stop loss hit|Stop-out)/.test(t)) return "#/cfd?sec=history";
  if (/^(API trade|Daily loss limit)/.test(t)) return "#/apitrade";
  if (/^(Trade (won|lost|refunded)|Trade closed)/.test(t)){ const s = symOfLabel(firstTok(b)); return "#/trade" + (s ? "/" + s : "") + "?sec=history"; }
  if (/^(Position (closed|liquidated|partially closed)|Take profit triggered|Stop loss triggered)/.test(t)){ const s = symOfLabel(firstTok(b)); return "#/futures" + (s ? "/" + s : "") + "?sec=history"; }
  if (/^Limit order filled/.test(t)){ const s = symOfLabel(firstTok(b)); return "#/futures" + (s ? "/" + s : "") + "?sec=positions"; }
  if (/^Spot order/.test(t)){ const m = /^(?:Bought|Sold) [\d.,]+ ([A-Z0-9]+)/.exec(b), s = m && window.M && M.get(m[1] + "USDT") ? m[1] + "USDT" : ""; return "#/spot" + (s ? "/" + s : "") + "?sec=history"; }
  if (/^Option/.test(t)) return "#/options?sec=" + (/bought/i.test(t) ? "positions" : "history");
  if (/^(Copy trading|Copy position|Weekly profit share)/.test(t)) return "#/copy/my";
  if (/^(Deposit|Withdrawal)/.test(t) || /^Balance (added|deducted)/.test(t)) return "#/assets/funding?sec=txs";
  if (/^(Earn|VIP)|interest/i.test(t)) return "#/earn";
  if (/^(Reward|Daily check-in|Task complete)/.test(t)) return "#/rewards";
  if (/^Price alert/.test(t)) return "#/alerts";
  if (/^Identity|verification/i.test(t)) return "#/security?sec=kyc";
  if (/referr|invite/i.test(t + " " + b)) return "#/referral";
  return "";
}
const linkOf = n => n ? (n.link || derive(n.cat || (n.kind === "game" || n.kind === "predict" ? n.kind : ""), n.title, n.body)) : "";

/* navigation: open the page, then the section once the page has rendered */
let PEND = null, apT = 0;
const vis = el => !!(el && (el.offsetParent || el.getClientRects().length));
const SEC = {
  positions: ['[data-pt="pos"]', '[data-tab="pos"]', '[data-fpt="pos"]', '[data-t="open"]', '[data-pt="hold"]'],
  orders: ['[data-pt="ord"]', '[data-tab="ord"]', '[data-pt="open"]'],
  history: ['[data-pt="hist"]', '[data-pt="his"]', '[data-tab="his"]', '[data-t="hist"]', '[data-ht="pos"]']
};
function scrollTo(el){ try { el.scrollIntoView({block: "center", behavior: "smooth"}); } catch {} }
function applyOne(P){
  const view = document.getElementById("view"); if (!view || !view.querySelector(".view")) return false;
  const ds = view.querySelector(`[data-sec="${P.sec}"]`); if (ds){ scrollTo(ds); return true; }
  if (P.sec === "copy"){ if (!window.PDX || !view.querySelector(".pdx-cp")) return false; if (P.id) PDX.openCopyPos(P.id); return true; }
  if (P.sec === "kyc"){ if (!window.KYC || !view.querySelector("[data-kycrow],[data-ver]")) return false; KYC.open(); return true; }
  if (P.sec === "txs"){ const h = [...view.querySelectorAll("h2,h3")].find(x => /transactions/i.test(x.textContent || "")); if (!h) return false; scrollTo(h.closest(".px-sec") || h); return true; }
  const list = SEC[P.sec]; if (!list) return true;
  for (const s of list){ const el = [...view.querySelectorAll(s)].find(vis); if (el){ el.click(); setTimeout(() => scrollTo(el.closest(".ptabs,.cf-tabs,.pd-tabs,[role=tablist]") || el), 60); return true; } }
  return false;
}
function apply(){
  const P = PEND; if (!P) return; clearInterval(apT); let n = 0;
  apT = setInterval(() => {
    if (PEND !== P){ clearInterval(apT); return; }
    let ok = false; try { ok = applyOne(P); } catch { ok = true; }
    if (ok || ++n > 45){ clearInterval(apT); if (PEND === P) PEND = null; }
  }, 120);
}
function go(link){
  link = String(link || ""); if (!link) return false;
  if (/^msg:/.test(link)){ showMsg(link.slice(4)); return true; }
  if (!/^#\//.test(link)) return false;
  const i = link.indexOf("?"), path = i < 0 ? link : link.slice(0, i), p = new URLSearchParams(i < 0 ? "" : link.slice(i + 1));
  try { U.closeLayer(); } catch {}
  PEND = p.get("sec") ? {path, sec: p.get("sec"), id: p.get("id") || ""} : null;
  if (location.hash.split("?")[0] !== path) location.hash = path;
  else if (PEND) apply();
  return true;
}
addEventListener("hashchange", () => { if (PEND) setTimeout(apply, 80); });

/* ---- notify wrappers: keep the link, remember the newest one for the toast shown with it, Android resume, admin mirror ---- */
let LAST = null;
const NOMIRROR = {v: 0};
const pendSet = link => { if (link && window.NativeApp && (document.hidden || window.__appBg)) wrL("nt_nl_pend", {link, t: now()}); };
/* notifications copied into the admin feed (trades / deposits / KYC are logged from the data itself, see watch()) */
const MIRROR = /^(Reward claimed|Daily check-in|Earn position matured|Copy trading (started|closed)|Copy position closed|API trade opened|Daily loss limit)/;
function mirror(cat, title, body){
  if (NOMIRROR.v || inAdmin() || !isReal()) return;
  if (cat === "game" || MIRROR.test(String(title || ""))) ADMF.add(cat === "game" ? "game" : /^(Reward|Daily check-in)/.test(title) ? "other" : /^Earn/.test(title) ? "earn" : "trade", `${title}${body ? " · " + body : ""}`, {link: cat === "game" ? "#/admin/trading/game" : /^Earn/.test(title) ? "#/admin/trading/earn" : /^(API|Daily loss)/.test(title) ? "#/admin/trading/futures" : /^Copy|Weekly/.test(title) ? "#/admin/trading/copy" : ""});
}
const pn0 = U.pushNotif;
if (typeof pn0 === "function"){
  U.pushNotif = function(cat, title, body, tone, link, opt){
    link = link || derive(cat, title, body);
    const r = pn0.call(this, cat, title, body, tone, link, opt);
    const n = (store.s.notifs || [])[0]; if (n && n.title === title && link && !n.link){ n.link = link; store.save(); }
    if (link){ LAST = {link, t: now()}; pendSet(link); }
    try { mirror(cat, title, body); } catch {}
    return r || n;
  };
}
const sn0 = store.notify;
store.notify = function(title, body, kind, link){
  const r = sn0.call(this, title, body, kind);
  const n = (store.s.notifs || [])[0];
  if (n && !n.link){ const l = link || derive(n.cat, n.title, n.body); if (l){ n.link = l; LAST = {link: l, t: now()}; store.save(); } }
  try { mirror("", title, body); } catch {}
  return r;
};

/* in-app toasts: a toast shown right after a notification opens that notification's page */
function tagToast(el){
  if (!el || el.nodeType !== 1 || !el.classList.contains("toast") || el.dataset.nl) return;
  if (LAST && now() - LAST.t < 1500){ el.dataset.nl = LAST.link; el.classList.add("nl-tap"); }
}
function bindToasts(){
  const box = document.getElementById("toasts"); if (!box || box.__nl) return; box.__nl = 1;
  new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(tagToast))).observe(box, {childList: true});
  box.addEventListener("click", e => { const t = e.target.closest(".toast[data-nl]"); if (!t) return; const l = t.dataset.nl; t.remove(); U.buzz && U.buzz(8); go(l); });
}
bindToasts(); if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bindToasts);
/* the admin panel's own toasts: NLINK.next(link) tags the next toast */
const next = link => { if (link) LAST = {link, t: now()}; };

/* bell lists: rows carry data-nid */
document.addEventListener("click", e => {
  const row = e.target.closest && e.target.closest(".nt-row[data-nid],.pdx-nr[data-nid]"); if (!row) return;
  const n = (store.s.notifs || []).find(x => x.id === row.dataset.nid), l = linkOf(n); if (!l) return;
  U.buzz && U.buzz(8);
  const sh = row.closest(".pdx-shw");
  if (sh){ const x = sh.querySelector("[data-shx]"); if (x) x.click(); setTimeout(() => go(l), 120); }
  else go(l);
});

document.addEventListener("keydown", e => { if ((e.key === "Enter" || e.key === " ") && e.target && e.target.matches && e.target.matches(".nt-row[data-nid]")){ e.preventDefault(); e.target.click(); } });

/* Android: the system notification opens the app without extras (see MainActivity.showNotification). When a notification was posted
   while the app was in the background, resuming the app within 10 minutes opens that notification's page. */
function resumeLink(){
  if (!window.NativeApp) return;
  const p = rdL("nt_nl_pend", null); if (!p) return;
  try { localStorage.removeItem("nt_nl_pend"); } catch {}
  if (p.link && now() - (+p.t || 0) < 10 * 60e3) setTimeout(() => go(p.link), 350);
}
addEventListener("native-resume", resumeLink);
document.addEventListener("visibilitychange", () => { if (!document.hidden) setTimeout(resumeLink, 50); });
setTimeout(resumeLink, 1500);

/* =====================================================================================================
   2. Admin activity feed
   ===================================================================================================== */
const KF = "nt_adm_feed";
function who(){
  const A = window.Auth, me = A && A.me && A.me();
  if (me && me.role !== "admin") return {uid: me.id, name: me.name || "User"};
  let id = ""; try { id = (window.Admin2 && Admin2.ownerId && Admin2.ownerId()) || ""; } catch {}
  const u = id && A && A.accounts ? A.accounts().find(x => x.id === id) : null;
  return {uid: id, name: (u && u.name) || (store.s.profile || {}).name || "User"};
}
const FIC = {user: "users", ref: "users", dep: "fin", wd: "out", trade: "trade", pred: "chart", kyc: "shield", earn: "chip", game: "bolt", other: "pulse"};
const ADMF = {
  list: () => { const l = rdL(KF, []); return Array.isArray(l) ? l : []; },
  /* o: {link, ref, uid, name, force (log in Demo too)} */
  add(k, text, o = {}){
    if (!o.force && (!isReal() || inAdmin())) return null;
    const w = o.uid ? {uid: o.uid, name: o.name || "User"} : who();
    const e = {id: uid(), t: now(), k, uid: w.uid || "", name: w.name || "User", a: String(text || ""), link: o.link || (w.uid ? "#/admin/user/" + w.uid : "#/admin/users"), mode: isReal() ? "real" : "demo"};
    if (o.ref) e.ref = String(o.ref);
    const l = ADMF.list(); l.unshift(e); if (l.length > 300) l.length = 300;
    if (!wrL(KF, l)){ l.length = 120; wrL(KF, l); }
    return e;
  },
  /* rows for Admin2 events(): {k, id, t, ic, a, b, link, feed, ref, name, text} */
  events(){
    const tstr = t => new Date(t).toLocaleString("en-US", {month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false});
    return ADMF.list().map(e => ({k: e.k === "ref" ? "user" : e.k === "pred" || e.k === "earn" || e.k === "game" ? "trade" : e.k, fk: e.k, id: e.id, t: e.t, ic: FIC[e.k] || "pulse", a: esc(e.name), b: (e.srv ? '<i class="a2-pill up" title="Recorded by the server">✓ Server</i> ' : "") + esc(e.a), link: e.link, feed: 1, ref: e.ref || "", name: e.name, text: e.a, ts: tstr(e.t), mode: e.mode}));
  },
  clear(){ wrL(KF, []); }
};

/* sign-up / login (account-level: logged in Demo and Real) */
const KLM = "nt_adm_feedL";
(function(){ const A = window.Auth; if (!A || !A.logins) return; if (rdL(KLM, null) == null){ const l = A.logins()[0]; wrL(KLM, l ? l.t : 1); } })();
function chkLogin(){
  const A = window.Auth; if (!A || !A.logins) return;
  const l = A.logins()[0], last = +rdL(KLM, 0) || 0; if (!l || l.t <= last) return; wrL(KLM, l.t);
  const u = (A.accounts() || []).find(x => x.id === l.uid); if (!u || u.role === "admin") return;
  const su = l.how === "Sign up";
  ADMF.add(su && u.ref ? "ref" : "user", su ? (u.ref ? `Signed up with referral code ${u.ref}` : "Signed up") : `Logged in${l.dev ? " · " + l.dev : ""}`, {uid: u.id, name: u.name, force: true, link: "#/admin/user/" + u.id});
}

/* trades, deposits, withdrawals, Earn: new rows in the Real account data (baseline taken the first time a list is seen) */
const lab = s => { try { const p = window.M && M.get(s); return p ? M.label(p) : String(s || ""); } catch { return String(s || ""); } };
const S = () => store.s;
const PK = {buy: "bought", sell: "sold", fill: "limit order filled", won: "won", lost: "lost"};
const COL = [
  {k: "ud-o", get: () => S().positions, id: x => x.id, f: x => ["trade", `Opened Up / Down ${lab(x.sym)} ${x.dir === "up" ? "Up" : "Down"} · ${f2(x.amount)} USDT`, "#/admin/trading/binary"]},
  {k: "ud-c", get: () => S().history, id: x => x.id, f: x => ["trade", `Up / Down ${lab(x.sym)} ${x.dir === "up" ? "Up" : "Down"} ${x.result === "win" ? "won" : x.result === "loss" ? "lost" : "refunded"} · ${sg(x.profit)} USDT`, "#/admin/trading/binary", x.id]},
  {k: "fu-o", get: () => (S().fut || {}).positions, id: x => x.id, f: x => ["trade", `Opened Futures ${lab(x.sym)} ${x.side === "long" ? "Long" : "Short"} ${x.lev}x · ${f2(x.margin)} USDT margin`, "#/admin/trading/futures"]},
  {k: "fu-l", get: () => (S().fut || {}).orders, id: x => x.id, f: x => ["trade", `Placed Futures limit order ${lab(x.sym)} ${x.side === "long" ? "Long" : "Short"} · ${f2(x.margin)} USDT`, "#/admin/trading/futures"]},
  {k: "fu-c", get: () => (S().fut || {}).history, id: x => x.id + ":" + (x.closed || ""), f: x => ["trade", `Closed Futures ${lab(x.sym)} ${x.side === "long" ? "Long" : "Short"}${x.reason === "liquidated" ? " (liquidated)" : ""} · ${sg(x.profit)} USDT`, "#/admin/trading/futures", x.id]},
  {k: "sp", get: () => (S().spot || {}).history, id: x => x.id, f: x => ["trade", `Spot ${x.side === "buy" ? "bought" : "sold"} ${(+x.qty || 0).toLocaleString("en-US", {maximumFractionDigits: 6})} ${String(x.sym || "").replace(/USDT$/, "")} · ${f2((+x.qty || 0) * (+x.price || 0))} USDT`, "#/admin/trading/spot"]},
  {k: "op-o", get: () => (S().opt || {}).positions, id: x => x.id, f: x => ["trade", `Bought Option ${x.base || ""} ${x.strike || ""} ${String(x.type || "").toUpperCase()} · ${f2(x.cost)} USDT`, "#/admin/trading/options"]},
  {k: "op-c", get: () => (S().opt || {}).history, id: x => x.id + ":" + (x.closed || ""), f: x => ["trade", `Option ${x.base || ""} ${x.strike || ""} ${String(x.type || "").toUpperCase()} ${String(x.result || "closed").toLowerCase()} · ${sg(x.pnl)} USDT`, "#/admin/trading/options"]},
  {k: "cf-o", get: () => (S().cfd || {}).positions, id: x => x.id, f: x => ["trade", `Opened CFD ${x.sym || ""} ${x.side === "buy" ? "Buy" : "Sell"} ${x.lots != null ? (+x.lots).toLocaleString("en-US", {maximumFractionDigits: 2}) + " lots" : ""}`, "#/admin/trading/cfd"]},
  {k: "cf-c", get: () => (S().cfd || {}).history, id: x => x.id, f: x => ["trade", `Closed CFD ${x.sym || ""} ${x.side === "buy" ? "Buy" : "Sell"} · ${sg(x.pnl)} USDT`, "#/admin/trading/cfd"]},
  {k: "ea", get: () => (S().earn || {}).locked, id: x => x.id, f: x => ["earn", `Subscribed Earn ${x.coin || ""} ${x.flex ? "Flexible" : (x.days || "") + "D Locked"} · ${f2(x.amount)} USDT`, "#/admin/trading/earn"]},
  {k: "pd", get: () => { try { return window.PRED && PRED._data ? PRED._data().history : []; } catch { return []; } }, id: x => x.id, f: x => PK[x.kind] ? ["pred", `Prediction ${PK[x.kind]} ${x.outcome || ""} · ${short(x.q || x.title || "Market", 44)} · $${f2(x.amount)}${x.pnl != null && x.kind !== "buy" ? " (" + sg(x.pnl) + ")" : ""}${x.cp ? " · copied from " + x.cp : ""}`, "#/admin/trading/predict"] : null},
  {k: "tx", get: () => S().tx, id: x => x.id || (x.kind || x.type || "") + ":" + x.t, f: x => {
    if (x.kind === "withdrawal") return ["wd", `Withdrawal request ${f2(x.amount)} ${x.coin || "USDT"}${x.method ? " · " + x.method : ""}`, "#/admin/requests", x.id];
    if (x.kind === "deposit" && !/^(Earn|Strategy|VIP)/.test(x.method || "")) return ["dep", `${x.status === "Pending" ? "Deposit request" : "Deposited"} ${f2(x.amount)} USDT${x.method ? " · " + x.method : ""}`, "#/admin/requests", x.id];
    return null; }}
];
const SEEN = {};
function watch(){
  if (inAdmin()) return;
  const real = isReal();
  COL.forEach(c => {
    let arr; try { arr = c.get(); } catch { arr = null; } if (!Array.isArray(arr)) arr = [];
    const ids = arr.slice(0, 60).map(x => { try { return String(c.id(x)); } catch { return ""; } });
    if (!SEEN[c.k]){ SEEN[c.k] = new Set(ids); return; }
    const S0 = SEEN[c.k];
    arr.slice(0, 60).forEach((x, i) => {
      const id = ids[i]; if (!id || S0.has(id)) return; S0.add(id);
      if (!real) return;
      let r = null; try { r = c.f(x); } catch {} if (!r) return;
      ADMF.add(r[0], r[1], {link: r[2], ref: r[3]});
    });
    if (S0.size > 400) SEEN[c.k] = new Set(ids);
  });
}
let wT = 0; const wSoon = () => { clearTimeout(wT); wT = setTimeout(() => { try { watch(); chkLogin(); } catch {} }, 400); };
["positions", "history", "balance", "predict", "pdxcopy", "rewards"].forEach(ev => { try { bus.on(ev, wSoon); } catch {} });
addEventListener("hashchange", wSoon);
setInterval(() => { if (!document.hidden){ try { watch(); chkLogin(); } catch {} } }, 2500);
setTimeout(() => { try { watch(); chkLogin(); } catch {} }, 600);

/* =====================================================================================================
   3. Admin -> user messages (popup + notification list)
   ===================================================================================================== */
const KQ = "nt_adm_msgq";
const qList = () => { const l = rdL(KQ, []); return Array.isArray(l) ? l : []; };
function myUid(){ const A = window.Auth, me = A && A.me && A.me(); if (me && me.role !== "admin") return me.id; try { return (window.Admin2 && Admin2.ownerId && Admin2.ownerId()) || ""; } catch { return ""; } }
/* o: {uid, title, body, tone, link, popup} */
function queue(o){
  const l = qList(); const m = {id: uid(), t: now(), uid: o.uid, title: String(o.title || ""), body: String(o.body || ""), tone: o.tone || "info", link: o.link || "", popup: !!o.popup, pushed: false, seen: false};
  l.unshift(m); if (l.length > 200) l.length = 200; wrL(KQ, l); setTimeout(deliver, 300); return m;
}
function msgModal(m){
  U.modal(`<div class="nl-msg" role="dialog" aria-label="${esc(m.title)}"><span class="nl-msg-i">${ic("bell", 22, 2)}</span><h3>${esc(m.title)}</h3><small>${esc(new Date(m.t).toLocaleString("en-US", {month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false}))}</small><p>${esc(m.body)}</p><button type="button" class="btn btn-primary" data-nlok>OK</button></div>`,
    el => { const b = el.querySelector("[data-nlok]"); if (b) b.onclick = () => U.closeLayer(); });
}
function showMsg(id){ const m = qList().find(x => x.id === id); if (m) msgModal(m); }
let dBusy = false;
function deliver(){
  if (dBusy || inAdmin() || /^#\/(login|register)/.test(location.hash)) return;
  const me = myUid(); if (!me) return;
  const l = qList(); let ch = false, pop = null;
  /* v8.6 uid "*" = admin announcement to everyone: delivered once per account (ids kept in the synced user state), only to accounts older than it */
  const bc = Array.isArray(store.s.bcSeen) ? store.s.bcSeen : (store.s.bcSeen = []);
  const born = +(((window.Auth && Auth.me && Auth.me()) || {}).createdAt || 0);
  l.slice().reverse().forEach(m => {
    if (m.uid === "*"){
      if (bc.includes(m.id)) return;
      bc.push(m.id); if (bc.length > 100) bc.splice(0, bc.length - 100); store.save();
      if (born && m.t < born - 864e5) return;
      if (((store.s.settings || {}).notif || {}).news === false) return;   /* v8.7 Preferences > Notifications > Announcements off */
      NOMIRROR.v++; try { U.pushNotif("system", m.title, m.body, m.tone, m.link || (m.popup ? "msg:" + m.id : "")); } catch {} NOMIRROR.v--;
      if (m.popup && !pop) pop = Object.assign({}, m);
      return;
    }
    if (m.uid !== me) return;
    if (!m.pushed){ m.pushed = true; ch = true; if (store.notifOn && !store.notifOn(m.title)) return;   /* v8.9 Preferences > Notifications: server trade alerts follow the switches too */
      NOMIRROR.v++; try { U.pushNotif("system", m.title, m.body, m.tone, m.link || (m.popup ? "msg:" + m.id : "")); } catch {} NOMIRROR.v--; }
    if (m.popup && !m.seen && !pop) pop = m;
  });
  if (pop && !document.querySelector("#modal.show,#sheet.show,.kyc,.pdx-fp")){ pop.seen = true; ch = true; dBusy = true; setTimeout(() => { dBusy = false; }, 800); msgModal(pop); }
  if (ch) wrL(KQ, l);
}
addEventListener("hashchange", () => setTimeout(deliver, 700));
setInterval(() => { if (!document.hidden) deliver(); }, 5000);
setTimeout(deliver, 1800);

/* =====================================================================================================
   4. KYC review requests
   ===================================================================================================== */
const KR = "nt_kyc_req", KK = "nt_kyc";
const kList = () => { const l = rdL(KR, []); return Array.isArray(l) ? l : []; };
function setAcctKyc(id, v){ const A = window.Auth; if (!A || !A.accounts || !id) return; try { const l = A.accounts(), u = l.find(x => x.id === id); if (u){ u.kyc = v; A.saveAccounts(l); } } catch {} }
const ADMK = {
  list: kList,
  pending: () => kList().filter(x => x.status === "pending").length,
  /* d: {fullName, dob, country, doc, imgs: {front, back, selfie}} -> request record */
  submit(d){
    const w = who(), A = window.Auth, u = A && A.accounts ? A.accounts().find(x => x.id === w.uid) : null;
    const r = {id: uid(), t: now(), uid: w.uid, name: w.name, email: (u && u.email) || (store.s.profile || {}).email || "", fullName: d.fullName || "", dob: d.dob || "", country: d.country || "", doc: d.doc || "", imgs: d.imgs || {}, status: "pending"};
    let l = kList().filter(x => !(x.status === "pending" && x.uid === r.uid)); l.unshift(r); if (l.length > 60) l.length = 60;
    if (!wrL(KR, l)){ r.imgs = {}; r.noImg = true; l = l.map(x => x === r ? r : Object.assign({}, x, {imgs: {}})); if (!wrL(KR, l)){ l.length = 10; wrL(KR, l); } }
    setAcctKyc(r.uid, "pending");
    ADMF.add("kyc", `Submitted identity verification · ${r.doc || "ID document"}`, {uid: r.uid, name: r.name, force: true, link: "#/admin/requests?sec=kyc", ref: r.id});
    return r;
  },
  decide(id, ok, reason){
    const l = kList(), r = l.find(x => x.id === id); if (!r || r.status !== "pending") return false;
    r.status = ok ? "approved" : "rejected"; r.done = now(); if (reason) r.reason = String(reason);
    wrL(KR, l);
    setAcctKyc(r.uid, ok ? "verified" : "rejected");
    const k = rdL(KK, null);
    if (k && (!k.uid || k.uid === r.uid)) wrL(KK, Object.assign(k, {status: ok ? "verified" : "rejected", done: now(), reason: ok ? "" : String(reason || "")}));
    if (r.uid) queue({uid: r.uid, title: ok ? "Identity verified" : "Identity verification rejected", body: ok ? "Your identity verification was approved." : `Your identity verification was not approved${reason ? ": " + reason : "."} You can submit it again.`, tone: ok ? "ok" : "bad", link: "#/security?sec=kyc"});
    try { bus.emit("kyc"); } catch {}
    return true;
  }
};
/* a submission still "under review" from before v7.6.5 (no request yet): file it now */
setTimeout(() => { try { const k = rdL(KK, null); if (k && k.status === "review" && !kList().some(x => x.status === "pending" && (!k.uid || x.uid === k.uid))){ const r = ADMK.submit({fullName: k.name, country: k.country, doc: k.doc, imgs: {}}); if (r && !k.uid){ k.uid = r.uid; wrL(KK, k); } } } catch {} }, 2000);

/* =====================================================================================================
   5. Admin panel: activity list, KYC requests, "Send message" on the user page
   ===================================================================================================== */
/* v7.9: admin code is loaded only for admins (js/admload.js); this part runs when it arrives */
onAdmin(X => {
  const {V, I, card, secH, chips, bindChips, empty, kv, tstr, ago, pill, confirmSheet, field} = X;
  const toast = (m, k) => U.toast(m, k);
  /* #/admin/notifs: every activity, newest first; a row opens its admin section */
  const FL = [["all", "All"], ["user", "Users"], ["dep", "Deposits"], ["wd", "Withdrawals"], ["trade", "Trades"], ["kyc", "KYC"]];
  const KSEEN = "nt_adm_seen", seenT = () => +rdL(KSEEN, 0) || 0;
  V.notifs = () => {
    let flt = "all"; const ev = X.events ? X.events() : [], s0 = seenT(), c = k => ev.filter(e => e.k === k).length;
    const lnk = e => e.link || (e.k === "wd" || e.k === "dep" ? "#/admin/requests" : e.k === "trade" ? "#/admin/trading" : "#/admin");
    const row = e => e.feed
      ? `<a class="a2-ac nlf ${e.t > s0 ? "unr" : ""}" href="${esc(lnk(e))}"><span class="a2-ai ${e.k === "wd" ? "dn" : e.k === "dep" ? "upc" : ""}">${I(e.ic, 16)}</span><div title="${esc(tstr(e.t))}"><span class="nlf-n"><b>${e.a}</b><i>${esc(ago(e.t))} · ${esc(tstr(e.t))}</i></span><small>${e.b}</small></div>${I("chev", 14)}</a>`
      : `<a class="a2-ac nlf ${e.t > s0 && e.k !== "trade" ? "unr" : ""}" href="${esc(lnk(e))}"><span class="a2-ai ${e.k === "wd" ? "dn" : e.k === "dep" ? "upc" : ""}">${I(e.ic, 16)}</span><div><b>${e.a}</b><small>${e.b}</small></div><em class="${e.up === false ? "down" : e.up ? "up" : ""}">${e.r || tstr(e.t)}</em></a>`;
    const pc = (X.pendCount ? X.pendCount() : 0);
    const html = card(secH(I("bell", 18), "Activity", "notifs", `<button class="a2-b sm" data-readall>Mark all read</button>`),
      chips("a2f", FL.map(([v, l]) => ({v, h: 1, l: `${l} <em>${v === "all" ? ev.length : c(v)}</em>`})), "all", "row") + `<div id="a2nl"></div>`, "s2") +
      (pc ? card(secH(I("inbox", 18), "Needs action"), `<a class="a2-link" href="#/admin/requests">${I("inbox", 16)}<span>${pc} request${pc > 1 ? "s" : ""} waiting</span>${I("chev", 14)}</a>`) : "");
    return {title: "Notifications", noMode: true, layout: "c3", html, mount(r){
      const draw = () => { const l = ev.filter(e => flt === "all" || e.k === flt); r.querySelector("#a2nl").innerHTML = l.length ? l.map(row).join("") : empty("No activity yet. Sign-ups, logins, deposits, withdrawals, trades and KYC of Real-account users appear here.", "Open requests", 'href="#/admin/requests"'); };
      bindChips(r, "a2f", v => { flt = v; draw(); }); draw();
      r.querySelector("#a2nl").addEventListener("click", e => { const a = e.target.closest("a.nlf[href]"); if (!a) return; e.preventDefault(); U.buzz && U.buzz(6); go(a.getAttribute("href")); });
      r.querySelector("[data-readall]").onclick = () => { wrL(KSEEN, now()); toast("All marked as read", "ok"); App.route(); };
    }};
  };
  if (X.TIPS) X.TIPS.notifs = ["Notifications", "<p>Activity of Real-account users with their name and time: sign-ups, logins, deposit and withdrawal requests, trades opened and closed in every product, Prediction and copy trading, Earn and KYC. Tap a row to open that section. The red badge counts items you have not opened yet.</p>"];

  /* #/admin/requests: KYC card on top */
  const DOCL = {front: "Front", back: "Back", selfie: "Selfie"};
  const kycItem = x => {
    const st = x.status === "pending" ? pill("Pending", "warn") : x.status === "approved" ? pill("Approved", "ok") : pill("Rejected", "bad");
    const ims = Object.entries(x.imgs || {}).filter(([, v]) => v);
    return `<div class="nlk" data-kid="${esc(x.id)}"><div class="nlk-h"><span class="a2-av sm">${esc((x.name || "?")[0].toUpperCase())}</span><div><b>${esc(x.name || "User")}</b><small>${esc(x.email || "")}${x.email ? " · " : ""}${tstr(x.t)} (${esc(ago(x.t))})</small></div>${st}</div>
      <div class="nlk-g"><div><span>Full name</span><b>${esc(x.fullName || "-")}</b></div><div><span>Date of birth</span><b>${esc(x.dob || "-")}</b></div><div><span>Country / region</span><b>${esc(x.country || "-")}</b></div><div><span>Document</span><b>${esc(x.doc || "-")}</b></div></div>
      ${ims.length ? `<div class="nlk-im">${ims.map(([k, v]) => `<button type="button" data-kimg="${esc(x.id)}|${esc(k)}" aria-label="View ${esc(DOCL[k] || k)}"><img src="${esc(v)}" alt=""><em>${esc(DOCL[k] || k)}</em></button>`).join("")}</div>` : `<p class="nlk-no">${x.noImg ? "Images were too large to keep on this device." : "No document images attached."}</p>`}
      ${x.status === "pending" ? `<div class="a2-btns"><button class="a2-b pri sm" data-kok="${esc(x.id)}">Approve</button><button class="a2-b dng sm" data-krj="${esc(x.id)}">Reject</button></div>` : `<p class="nlk-r">${x.status === "approved" ? "Approved" : "Rejected"} ${x.done ? tstr(x.done) : ""}${x.reason ? " · " + esc(x.reason) : ""}</p>`}</div>`;
  };
  const kycCard = () => {
    const l = kList(), p = l.filter(x => x.status === "pending"), done = l.filter(x => x.status !== "pending").slice(0, 6);
    return `<section class="a2-card s3" data-sec="kyc" data-kycreq>${secH(I("shield", 18), "Identity verification (KYC)", null, p.length ? pill(p.length + " pending", "warn") : "")}
      ${l.length ? `<div class="nlk-l">${p.concat(done).map(kycItem).join("")}</div>` : empty("No verification requests yet. When a user submits KYC it shows here.")}</section>`;
  };
  function bindKyc(r){
    r.addEventListener("click", e => {
      const im = e.target.closest("[data-kimg]");
      if (im){ const [id, k] = im.dataset.kimg.split("|"), x = kList().find(z => z.id === id), src = x && x.imgs && x.imgs[k]; if (src) U.sheet(`${x.name || "User"} · ${DOCL[k] || k}`, `<img class="nlk-big" src="${esc(src)}" alt="${esc(DOCL[k] || k)}">`); return; }
      const ok = e.target.closest("[data-kok]");
      if (ok){ const x = kList().find(z => z.id === ok.dataset.kok); if (!x) return;
        confirmSheet("Approve verification?", kv("User", esc(x.name || "")) + kv("Document", esc(x.doc || "-")), "The user's identity is marked Verified and they are notified.", "Approve", "pri", () => { ADMK.decide(x.id, true); U.fx && U.fx("claim"); toast("Verification approved", "ok"); App.route(); }); return; }
      const rj = e.target.closest("[data-krj]");
      if (rj){ const x = kList().find(z => z.id === rj.dataset.krj); if (!x) return;
        U.sheet("Reject verification?", `<div class="a2-sh"><div class="a2-box">${kv("User", esc(x.name || ""))}${kv("Document", esc(x.doc || "-"))}</div>${field("Reason (shown to the user)", "nlkr", "", {type: "text", max: 120, ph: "e.g. The document photo is blurry"})}<div class="a2-btns"><button class="a2-b" data-cx>Cancel</button><button class="a2-b dng" id="nlkgo">Reject</button></div></div>`, el => {
          el.querySelector("[data-cx]").onclick = () => U.closeLayer();
          el.querySelector("#nlkgo").onclick = () => { const why = el.querySelector("#nlkr").value.trim(); U.closeLayer(); ADMK.decide(x.id, false, why); toast("Verification rejected", "ok"); setTimeout(() => App.route(), 320); };
        }); }
    });
  }
  const rq0 = V.requests;
  if (rq0) V.requests = function(){
    const sc = rq0.apply(this, arguments); sc.html = kycCard() + sc.html;
    const m0 = sc.mount; sc.mount = function(r){ const out = m0 && m0.apply(this, arguments); try { bindKyc(r); } catch (e){ console.error(e); } return out; };
    return sc;
  };
  if (X.TIPS) X.TIPS.requests = ["Requests", "<p>Identity verification (KYC) submissions with the user's details and documents: <b>Approve</b> or <b>Reject</b> updates the user's status and notifies them. Below: Real-account withdrawal requests and deposits waiting for approval. <b>Pay manually</b> after you send the funds and save the transaction hash. <b>Reject</b> refunds the user.</p>"];

  /* #/admin/user/<id>: Send message (popup the user sees next time they are in the app + a row in their notifications) */
  function msgSheet(u){
    U.sheet(`Message to ${u.name || "user"}`, `<div class="a2-sh nlm-f">${field("Title", "nlmt", "", {type: "text", max: 60, ph: "e.g. Account update"})}<label class="a2-f"><span>Message</span><textarea id="nlmb" maxlength="500" placeholder="What should they know?"></textarea></label>
      <p class="a2-hint">Shown as a popup the next time ${esc(u.name || "the user")} opens the app, and kept in their notifications.</p><div class="a2-err" id="nlme"></div><button class="a2-b pri" id="nlmgo">Send message</button></div>`, el => {
      el.querySelector("#nlmgo").onclick = () => {
        const t = el.querySelector("#nlmt").value.trim(), b = el.querySelector("#nlmb").value.trim(); if (!t || !b){ el.querySelector("#nlme").textContent = "Enter a title and a message"; return; }
        queue({uid: u.id, title: t, body: b, popup: true});
        try { const ib = rdL("nt_adm_inbox", {}) || {}; (ib[u.id] ||= []).unshift({t: now(), title: t, body: b, popup: 1}); ib[u.id] = ib[u.id].slice(0, 30); wrL("nt_adm_inbox", ib); } catch {}
        U.fx && U.fx("claim"); U.closeLayer(); toast(`Message sent to ${u.name || "user"}`, "ok");
      };
      setTimeout(() => { const i = el.querySelector("#nlmt"); if (i) i.focus({preventScroll: true}); }, 250);
    });
  }
  const us0 = V.user;
  if (us0) V.user = function(id){
    const sc = us0.apply(this, arguments), u = X.A && X.A.accounts().find(x => x.id === id); if (!u || u.role === "admin") return sc;
    const sent = () => qList().filter(m => m.uid === id && m.popup).slice(0, 3);
    const m0 = sc.mount; sc.mount = function(r){
      const out = m0 && m0.apply(this, arguments);
      try {
        const l = sent(), html = card(secH(I("bell", 18), "Send message"), `<p class="a2-hint">A popup the user sees the next time they open the app. It also stays in their notifications.</p><button class="a2-b pri" data-nlmsg>${I("edit", 16)} Send message</button>${l.length ? `<div style="margin-top:8px">${l.map(m => X.actRow("bell", esc(m.title), esc(short(m.body, 60)), m.seen ? "Seen" : "Sent " + esc(ago(m.t)))).join("")}</div>` : ""}`, "nlm-c");
        const at = r.querySelector(".a3-uh"); if (at) at.insertAdjacentHTML("afterend", html); else (r.querySelector(".a2-body") || r).insertAdjacentHTML("beforeend", html);
        r.querySelectorAll("[data-nlmsg]").forEach(b => b.onclick = () => msgSheet(u));
      } catch (e){ console.error(e); }
      return out;
    };
    return sc;
  };
});

window.ADMF = ADMF; window.ADMK = ADMK;
window.NLINK = {go, derive, linkOf, next, admin: (k, text, o) => ADMF.add(k, text, o), queue, deliver, showMsg};
})();
