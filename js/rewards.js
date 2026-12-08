/* ===== v7.6.5 Rewards Hub (USDT rewards per product + Trading bonus) and Referral (40% / 60% of fees) =====
   Load after page-extra.js / page-more.js (it replaces Pages.rewards and Pages.referral) and before app.js.
   window.RWD:
   - Activity ledger (localStorage ACCT.key("nt_act"), one per account mode): every new record in the stores is counted once:
     futures opening fills (notional = margin x leverage) and their fees, spot fills, Up / Down stakes, options premium, CFD notional,
     Prediction volume, Money Game bets, locked staking, deposits and AI copy profit share. Volume, fees and deposits are also kept
     per account (the signed-in account, or "guest"), which is what the referral program reads.
   - Trading bonus: credited INTO a trading wallet (Futures, Up / Down, Options, CFD, Prediction, Money Game). Margin / stake checks
     read the wallet balance, so the bonus is accepted as margin with no engine change. The bonus principal is locked: store.transfer()
     refuses to move it (withdrawals only use Spot / Funding). Losses use the bonus first (applied whenever that product has nothing
     open); profit above the bonus is free to transfer and withdraw.
   - Admin settings: localStorage nt_adm_rw (tasks) and nt_adm_ref (referral %, rules, per-user overrides). */
(function(){
if (!window.U || !window.Pages) return;
const {esc, ic, store, bus, money, fmt, toast} = U;
const S = () => store.s;
const rd = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch { return d; } };
const wr = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const r2 = v => Math.round((+v || 0) * 100) / 100;
const r6 = v => Math.round((+v || 0) * 1e6) / 1e6;
const fl2 = v => Math.floor((+v || 0) * 100 + 1e-6) / 100;
const KN = n => window.ACCT ? ACCT.key(n) : n;
const dayKey = (t = Date.now()) => { const d = new Date(t); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
const accounts = () => { try { return (window.Auth && Auth.accounts()) || []; } catch { return []; } };
const RCX = () => { try { return !!(window.RW && RW.RC && RW.RC()); } catch { return false; } };   /* v8.2: Real account */
const meAcc = () => { try { const m = window.Auth && Auth.me(); return m && m.role !== "admin" ? m : null; } catch { return null; } };
const meId = () => { const m = meAcc(); return m ? m.id : "guest"; };

/* ---------------- settings (admin) ---------------- */
const REF_DEF = {base:40, boost:60, need:5, minDep:20, minVol:100, over:{}};
function refCfg(){ const c = Object.assign({}, REF_DEF, rd("nt_adm_ref", {}) || {}); c.over = Object.assign({}, c.over || {}); ["base", "boost", "need", "minDep", "minVol"].forEach(k => { if (!(+c[k] >= 0)) c[k] = REF_DEF[k]; c[k] = +c[k]; }); return c; }
function saveRefCfg(c){ wr("nt_adm_ref", c); bus.emit("rewards"); }

/* task catalog: g = group, m = metric, per = volume / count per reward unit, amt = USDT per unit, cap = max USDT per day (0 = none),
   kind "cash" = withdrawable USDT, "bonus" = Trading bonus (margin only, profit withdrawable); w = wallet it is credited to;
   type "once" = one-time milestone at `per` */
const TASKS = [
  {id:"fut", g:"trade", m:"fut", ic:"layers", t:"Futures volume", d:"Every {per} USDT of futures volume, leverage counted", per:100, amt:1, cap:20, kind:"cash", w:"futures", go:"#/futures/BTCUSDT", u:"USDT"},
  {id:"spot", g:"trade", m:"spot", ic:"swap", t:"Spot volume", d:"Every {per} USDT bought or sold on Spot", per:500, amt:1, cap:10, kind:"cash", w:"spot", go:"#/spot/BTCUSDT", u:"USDT"},
  {id:"cfd", g:"trade", m:"cfd", ic:"candle", t:"CFD volume", d:"Every {per} USDT of CFD position size, leverage counted", per:1000, amt:1, cap:10, kind:"bonus", w:"cfd", go:"#/cfd", u:"USDT"},
  {id:"opt", g:"trade", m:"opt", ic:"target", t:"Options volume", d:"Every {per} USDT of option premium bought", per:100, amt:1, cap:10, kind:"bonus", w:"options", go:"#/options", u:"USDT"},
  {id:"bin", g:"trade", m:"bin", ic:"clock", t:"Up / Down volume", d:"Every {per} USDT traded on Up / Down", per:100, amt:1, cap:10, kind:"bonus", w:"binary", go:"#/trade/BTCUSDT", u:"USDT"},
  {id:"pred", g:"trade", m:"pred", ic:"predict", t:"Prediction volume", d:"Every {per} USDT of shares bought or sold", per:100, amt:1, cap:10, kind:"bonus", w:"predict", go:"#/predict", u:"USDT"},
  {id:"race", g:"game", m:"races", ic:"car", t:"Play races", d:"Every {per} races played in Money Game", per:5, amt:1, cap:5, kind:"bonus", w:"games", go:"#/racer", u:"races"},
  {id:"win", g:"game", m:"wins", ic:"trophy", t:"Win races", d:"Every {per} races won in Money Game", per:3, amt:2, cap:6, kind:"bonus", w:"games", go:"#/racer", u:"wins"},
  {id:"stake", g:"earn", type:"once", m:"stake1", ic:"earn", t:"Invest in a VIP Plan", d:"Invest at least {per} USDT in one VIP plan", per:50, amt:2, kind:"cash", w:"spot", go:"#/earn", u:"USDT"},
  {id:"stake5", g:"earn", type:"once", m:"stakeT", ic:"vault", t:"Invest 500 USDT in VIP Plans", d:"Invest {per} USDT in total in VIP plans", per:500, amt:5, kind:"cash", w:"spot", go:"#/earn", u:"USDT"},
  {id:"copy1", g:"copy", type:"once", m:"copyD", ic:"users", t:"Copy an AI trader for 1 day", d:"Keep one AI copy running for {per} day", per:1, amt:0.5, kind:"bonus", w:"futures", go:"#/copy", u:"days"},
  {id:"copy5", g:"copy", type:"once", m:"copyD", ic:"rocket", t:"Copy an AI trader for 5 days", d:"Keep one AI copy running for {per} days", per:5, amt:2, kind:"bonus", w:"futures", go:"#/copy", u:"days"},
  {id:"ref1", g:"ref", type:"once", m:"valid", ic:"share", t:"Invite 1 valid friend", d:"{per} friend who deposits and trades", per:1, amt:5, kind:"cash", w:"spot", go:"#/referral", u:"valid"},
  {id:"ref5", g:"ref", type:"once", m:"valid", ic:"crown", t:"Invite 5 valid friends", d:"{per} friends who deposit and trade", per:5, amt:30, kind:"cash", w:"spot", go:"#/referral", u:"valid"}
];
const GROUPS = [["trade", "Trading rewards", "Trade any product. Volume counts the full position size, leverage included."], ["game", "Money Game", "Race and win to collect Trading bonus."], ["earn", "VIP Plans", "Invest in a plan and earn every day."], ["copy", "AI Copy Trading", "Keep an AI copy running."], ["ref", "Invite friends", "A friend is valid after a 20 USDT deposit and 100 USDT of trading."]];
function rwCfg(){
  const c = rd("nt_adm_rw", {}) || {}, out = {on: c.on !== false, t: {}};
  TASKS.forEach(t => { const o = (c.t && c.t[t.id]) || {}; out.t[t.id] = {on: o.on !== false, amt: +o.amt > 0 ? +o.amt : t.amt, per: +o.per > 0 ? +o.per : t.per, cap: o.cap != null && +o.cap >= 0 ? +o.cap : (t.cap || 0), kind: o.kind === "cash" || o.kind === "bonus" ? o.kind : t.kind}; });
  return out;
}
function saveRwCfg(c){ wr("nt_adm_rw", c); bus.emit("rewards"); }

/* ---------------- activity ledger ---------------- */
const FEE_RATE = {bin:.01, opt:.01, cfd:.0003, pred:.01, game:0};   /* v8.3: Money Game pays no referral commission */
const PN = {fut:"Futures", spot:"Spot", bin:"Up / Down", opt:"Options", cfd:"CFD", pred:"Prediction", game:"Money Game", copy:"AI Copy Trading", earn:"VIP Plans"};
const AK = () => KN("nt_act");
let A = null, SETS = {}, svT = 0;
function act(){
  if (!A){ A = rd(AK(), {}) || {}; ["seen", "tot", "by", "comm", "rx"].forEach(k => { if (!A[k] || typeof A[k] !== "object") A[k] = {}; }); const x = A.rx; x.claimed ||= {}; x.day ||= {}; x.log ||= []; x.sum ||= {cash:0, bonus:0}; }
  return A;
}
const saveA = () => { clearTimeout(svT); svT = setTimeout(() => wr(AK(), A), 150); };
const T = p => (act().tot[p] ||= {v:0, f:0, n:0, w:0});
const BY = id => (act().by[id] ||= {vol:0, fee:0, dep:0, p:{}, t:Date.now()});
function fresh(g, key){
  const s = SETS[g] ||= new Set(act().seen[g] || []); if (s.has(key)) return false;
  s.add(key); const l = act().seen[g] ||= []; l.push(key);
  if (l.length > 2500) l.splice(0, l.length - 2500).forEach(k => s.delete(k));
  return true;
}
let ACCS = null;
function rateForCode(code){
  const c = refCfg(), R = (ACCS || accounts()).find(a => String(a.code || "").toUpperCase() === code);
  if (R && c.over[R.id] != null && +c.over[R.id] >= 0) return +c.over[R.id];
  return validCount(code) >= c.need ? c.boost : c.base;
}
function accrue(aid, fee){
  if (!(fee > 0) || aid === "guest") return;
  const a = (ACCS || accounts()).find(x => x.id === aid), code = a && String(a.ref || "").toUpperCase(); if (!code) return;
  const C = act().comm[code] ||= {earned:0, paid:0, by:{}}, v = fee * rateForCode(code) / 100;
  C.earned = r6(C.earned + v); C.by[aid] = r6((C.by[aid] || 0) + v);
}
const REF_P = new Set(["fut", "spot", "cfd"]);   /* v8.6 referral commission only from products that charge a fee (same as the server) */
function add(p, vol, fee, aid, n = 1){
  const t = T(p); t.v = r2(t.v + vol); t.f = r6(t.f + fee); t.n += n;
  const b = BY(aid); if (p !== "earn"){ b.vol = r2(b.vol + vol); b.p[p] = r2((b.p[p] || 0) + vol); } b.fee = r6(b.fee + fee);
  if (REF_P.has(p)) accrue(aid, fee);
}
const arr = v => Array.isArray(v) ? v : [];
function scan(){
  if (window.RWD_SRV && RWD_SRV.on()) return false;   /* Real: volume, fees and commission are counted by the server */
  const s = S(); if (!s) return false;
  const aid = meId(); let ch = 0; ACCS = accounts();
  try {
    arr(s.fut && s.fut.log).forEach(x => { if (!x || x.status !== "Filled") return; const k = x.t + ":" + x.sym + ":" + x.side + ":" + (+x.qty || 0).toFixed(8); if (!fresh("f", k)) return; ch++;
      add("fut", x.pnl == null ? r2((+x.qty || 0) * (+x.price || 0)) : 0, +x.fee || 0, aid, x.pnl == null ? 1 : 0); });
    arr(s.spot && s.spot.history).forEach(x => { if (!x || !x.id || !fresh("s", x.id)) return; ch++; add("spot", r2((+x.qty || 0) * (+x.price || 0)), +x.fee || 0, aid); });
    arr(s.positions).concat(arr(s.history)).forEach(x => { if (!x || !x.id || !fresh("b", x.id)) return; ch++; const v = +x.amount || 0; add("bin", v, v * FEE_RATE.bin, aid); });
    arr(s.opt && s.opt.positions).concat(arr(s.opt && s.opt.history)).forEach(x => { if (!x || !x.id || !fresh("o", x.id)) return; ch++; const v = +x.cost || 0; add("opt", v, v * FEE_RATE.opt, aid); });
    arr(s.cfd && s.cfd.positions).forEach(x => { if (!x || !x.id || !fresh("c", x.id)) return; ch++; const v = r2((+x.margin || 0) * (+x.lev || 1)); add("cfd", v, (+x.margin || 0) * .001, aid); });
    arr(s.cfd && s.cfd.history).forEach(x => { const k = x && (x.pid || x.id); if (!k || !fresh("c", k)) return; ch++; const v = r2((+x.margin || 0) * (+x.lev || 1)); add("cfd", v, (+x.margin || 0) * .001, aid); });
    try { const d = window.PRED && PRED._data ? PRED._data() : null; if (d){ const a = act(), v = +d.vol || 0; if (a.pv == null) a.pv = 0; else if (v < a.pv) a.pv = v;   /* first run counts the volume so far */
      const dv = r2(v - a.pv); if (dv > 0){ let fp = FEE_RATE.pred; try { fp = Math.max(fp, (+PRED.cfg().feePct || 0) / 100); } catch {} add("pred", dv, dv * fp, aid); a.pv = v; ch++; } } } catch {}
    try { const d = window.RACER ? RACER.data() : null; arr(d && d.bets).forEach(x => { if (!x || !x.id || x.refunded || !fresh("g", x.id + ":" + (x.t || ""))) return; ch++; const v = +x.amount || 0; add("game", v, v * FEE_RATE.game, aid); if (x.win) T("game").w++; }); } catch {}
    arr(s.earn && s.earn.locked).forEach(x => { if (!x || !x.id || x.flex || !fresh("e", x.id)) return; ch++; const v = +x.amount || 0; add("earn", v, 0, aid); const t = T("earn"); t.w = Math.max(t.w || 0, v); });
    arr(s.vip && s.vip.pos).concat(arr(s.vip && s.vip.hist)).forEach(x => { if (!x || !x.id || !fresh("e", x.id)) return; ch++; const v = +x.amount || 0; add("earn", v, 0, aid); const t = T("earn"); t.w = Math.max(t.w || 0, v); });   /* v9.4 VIP Plans count as the old staking tasks */
    arr(s.copies && s.copies.history).forEach(x => { if (!x || x.mock || !x.id || !fresh("cp", x.id + ":" + (x.end || ""))) return; ch++; add("copy", 0, Math.max(0, +x.fee || 0), aid, 0); });
    arr(s.tx).forEach(x => { if (!x || x.kind !== "deposit" || !x.id) return; if (/earn|vip|strategy|redemption|maturity|interest|refund|reward/i.test(String(x.method || ""))) return;
      if (/pending|reject|fail/i.test(String(x.status || ""))) return; if (!fresh("d", x.id)) return; ch++; const v = +x.amount || 0; T("dep").v = r2(T("dep").v + v); T("dep").n++; const b = BY(aid); b.dep = r2(b.dep + v); });
  } catch (e) { console.error(e); }
  payComm();
  ACCS = null;
  if (ch){ saveA(); bus.emit("activity"); }
  return !!ch;
}
let scT = 0; const later = () => { clearTimeout(scT); scT = setTimeout(scan, 500); };
["balance", "positions", "history", "spot", "cfd", "predict", "rewards", "vault"].forEach(ev => bus.on(ev, later));
setInterval(() => { if (!document.hidden) scan(); }, 8000);

/* ---------------- referral ---------------- */
const myCode = () => { let c = ""; try { const m = meAcc(); c = m && m.code; } catch {} return String(c || (S().profile || {}).ref || "").toUpperCase(); };   /* v8.2: the server owns the code of a signed-in account */
function claimCode(){   /* the signed-in account owns this store's invite code */
  const m = meAcc(); if (!m) return;
  /* v8.2: a server account's code comes from the server (unique, can't be changed): show that code everywhere */
  if (m.code){ try { const p = S().profile; if (p && String(m.code).toUpperCase() !== String(p.ref || "").toUpperCase()){ p.ref = String(m.code).toUpperCase(); store.save(); } } catch {} return; } const code = myCode(); if (!code) return;
  try { const l = accounts(), x = l.find(a => a.id === m.id); if (x && !x.code && !l.some(a => a.code === code)){ x.code = code; Auth.saveAccounts(l); } } catch {}
}
function refsOf(code){ if (window.RWD_SRV && RWD_SRV.on()) return RWD_SRV.refs(); code = String(code || "").toUpperCase(); if (!code) return []; const ownId = (ACCS || accounts()).find(a => String(a.code || "").toUpperCase() === code)?.id;
  return (ACCS || accounts()).filter(a => a.role !== "admin" && a.id !== ownId && String(a.ref || "").toUpperCase() === code); }
function refInfo(a){
  const c = refCfg(), st = act().by[a.id] || {vol:0, fee:0, dep:0, p:{}}, code = String(a.ref || "").toUpperCase(), C = act().comm[code];
  const depOk = st.dep >= c.minDep - 1e-9, volOk = st.vol >= c.minVol - 1e-9;
  return {a, dep: st.dep, vol: st.vol, fee: st.fee, p: st.p || {}, depOk, volOk, valid: depOk && volOk, comm: C && C.by ? +(C.by[a.id] || 0) : 0};
}
function validCount(code){ return refsOf(code).filter(a => refInfo(a).valid).length; }
function refSummary(code){
  code = String(code || myCode()).toUpperCase(); const c = refCfg(), list = refsOf(code).map(refInfo).sort((x, y) => (y.a.createdAt || 0) - (x.a.createdAt || 0));
  const valid = list.filter(x => x.valid).length, R = accounts().find(a => String(a.code || "").toUpperCase() === code), C = act().comm[code] || {earned:0, paid:0};
  const over = R && c.over[R.id] != null && c.over[R.id] !== "" ? +c.over[R.id] : null;
  return {code, list, valid, need: c.need, rate: over != null ? over : valid >= c.need ? c.boost : c.base, over, base: c.base, boost: c.boost, earned: +C.earned || 0, paid: +C.paid || 0, pays: C.pays || [], cfg: c, owner: R || null};
}
function payComm(){
  const code = myCode(); if (!code) return; const C = act().comm[code]; if (!C) return;
  const owner = (ACCS || accounts()).find(a => String(a.code || "").toUpperCase() === code), m = meAcc();
  if (owner ? !(m && m.id === owner.id) : !!m) return;   /* only the account that owns the code is paid */
  /* v8.6 paid once a day (first check after 00:00 UTC) to the Funding wallet, like the server */
  const day = new Date().toISOString().slice(0, 10); if (!C.lastDay){ C.lastDay = day; saveA(); return; } if (C.lastDay === day) return;
  const due = fl2((+C.earned || 0) - (+C.paid || 0)); C.lastDay = day; if (!(due >= .01)){ saveA(); return; }
  C.paid = r6((+C.paid || 0) + due); (C.pays ||= []).unshift({d: new Date(Date.now() - 864e5).toISOString().slice(0, 10), amt: due, t: Date.now()}); C.pays.length = Math.min(C.pays.length, 60); saveA();
  store.addWallet("funding", due, "referral");
  try { U.pushNotif ? U.pushNotif("system", "Referral commission", `+${money(due)} USDT from your friends' trading fees`, "ok") : store.notify("Referral commission", `+${money(due)} USDT`, "ok"); } catch {}
}

/* ---------------- Trading bonus ---------------- */
const BW = ["futures", "predict", "games"];   /* v8.7 Up / Down, Options and CFD use the Futures wallet */
const WN = {spot:"Spot", funding:"Funding", futures:"Futures", binary:"Up / Down", options:"Options", earn:"VIP Plans", games:"Money Game", predict:"Prediction", cfd:"CFD Trade"};
const EXT = /^(admin|reward|bonus|checkin|deposit|deposit-approved|withdraw|refund|bot|earn|vault|dust|convert|transfer|referral)$/;
function BS(){ const s = S(); if (!s.bonus || typeof s.bonus !== "object") s.bonus = {w:{}, log:[]}; if (!s.bonus.w || typeof s.bonus.w !== "object") s.bonus.w = {}; if (!Array.isArray(s.bonus.log)) s.bonus.log = []; return s.bonus; }
const bEntry = k => { k = store.canon(k); const s = S(), w = s && s.bonus && s.bonus.w; return w && w[k] ? w[k] : null; };
const bonusOf = k => { const e = bEntry(k); return e ? Math.max(0, +e.b || 0) : 0; };
const lockedOf = k => Math.min(bonusOf(k), store.wb(k));
const freeOf = k => Math.max(0, fl2(store.wb(k) - lockedOf(k)));
const bonusTotal = () => BW.reduce((a, k) => a + bonusOf(k), 0);
function copiesOpen(mk){ const c = S().copies; return arr(c && c.active).filter(x => !x.mock).some(x => mk === "bin" ? x.mk === "binary" : x.mk !== "binary"); }
function flat(k){
  const s = S();
  try {
    if (k === "futures") return !arr(s.fut && s.fut.positions).length && !arr(s.fut && s.fut.orders).length && !copiesOpen("fut") && !arr(s.positions).length && !copiesOpen("bin") && !arr(s.opt && s.opt.positions).length && !arr(s.cfd && s.cfd.positions).length;
    if (k === "binary") return !arr(s.positions).length && !copiesOpen("bin");
    if (k === "options") return !arr(s.opt && s.opt.positions).length;
    if (k === "cfd") return !arr(s.cfd && s.cfd.positions).length;
    if (k === "predict"){ const d = window.PRED && PRED._data ? PRED._data() : null; return !d || (!arr(d.positions).length && !arr(d.orders).length); }
    if (k === "games"){ const d = window.RACER ? RACER.data() : null; return !d || !d.pending; }
  } catch { return false; }
  return true;
}
let chkT = 0; const schedule = () => { clearTimeout(chkT); chkT = setTimeout(check, 80); };
/* at every moment the product has nothing open, the wallet = equity: trading result since the last such moment
   (minus transfers / rewards in between) is applied to the bonus first (a loss uses the bonus up first) */
function check(){
  if (window.RWD_SRV && RWD_SRV.on()) return;   /* Real: the server owns the Trading bonus */
  const s = S(); if (!s || !s.bonus || !s.bonus.w) return; let ch = false;
  Object.keys(s.bonus.w).forEach(k => {
    const e = s.bonus.w[k]; if (!e || !(e.b > .004)){ delete s.bonus.w[k]; ch = true; return; }
    if (!flat(k)) return;
    const w = store.wb(k);
    if (e.f0 == null){ e.f0 = w; e.x = 0; ch = true; }
    else { const pnl = r2(w - e.f0 - (+e.x || 0)); if (pnl < -.004){ e.b = r2(Math.max(0, e.b + pnl)); ch = true; } if (e.f0 !== w || e.x){ e.f0 = w; e.x = 0; ch = true; } }
    if (e.b > w + 1e-9){ e.b = r2(w); ch = true; }
    if (!(e.b > .004)){ delete s.bonus.w[k]; ch = true; }
  });
  if (ch){ store.save(); bus.emit("bonus"); }
}
function creditBonus(k, amt, note){
  k = store.canon(k); amt = r2(amt); if (!(amt > 0) || !BW.includes(k)) return false;
  const b = BS(), e = b.w[k] ||= {b:0, f0:null, x:0}; e.b = r2(e.b + amt);
  b.log.unshift({t:Date.now(), k, amt, note: note || ""}); b.log = b.log.slice(0, 60);
  store.addWallet(k, amt, "bonus"); schedule(); bus.emit("bonus"); return true;
}
/* store hooks: external money flows are remembered so the next check only sees trading results */
const sw0 = store.setWallet;
store.setWallet = function(k, v, reason){
  k = store.canon(k); const e = bEntry(k), before = e ? this.wb(k) : 0, out = sw0.apply(this, arguments);
  if (e){ if (e.f0 != null && EXT.test(String(reason || ""))) e.x = r2((+e.x || 0) + (this.wb(k) - before)); schedule(); }
  return out;
};
const tr0 = store.transfer;
store.transfer = function(from, to, amt){
  const v = r2(+amt);
  if (bonusOf(from) > 0 && v > 0 && v > freeOf(from) + 1e-9){ const f = freeOf(from); return `Trading bonus can't be transferred. Available: ${money(f)} USDT (${money(lockedOf(from))} USDT bonus stays for trading)`; }
  const ef = bEntry(from), et = bEntry(to), fb = this.wb(from), tb = this.wb(to);
  const err = tr0.apply(this, arguments); if (err) return err;
  if (ef && ef.f0 != null) ef.x = r2((+ef.x || 0) + (this.wb(from) - fb));
  if (et && et.f0 != null) et.x = r2((+et.x || 0) + (this.wb(to) - tb));
  if (ef || et) schedule();
  return null;
};
["positions", "history", "cfd", "predict", "balance"].forEach(ev => bus.on(ev, () => { const s = S(); if (s && s.bonus && Object.keys(s.bonus.w || {}).length) schedule(); }));
setInterval(() => { const s = S(); if (s && s.bonus && Object.keys(s.bonus.w || {}).length) check(); }, 5000);
window.UI = window.UI || {};
UI.freeBal = k => freeOf(k);   /* transferable part of a wallet (Trading bonus excluded) */

/* ---------------- tasks: progress + claim ---------------- */
function copyDays(){ const c = S().copies, now = Date.now(); let ms = 0; arr(c && c.active).forEach(x => { ms = Math.max(ms, now - (+x.since || now)); }); arr(c && c.history).forEach(x => { ms = Math.max(ms, (+x.end || 0) - (+x.since || x.end || 0)); }); return ms / 864e5; }
function metric(m){
  const t = act().tot;
  switch (m){
    case "races": return (t.game && t.game.n) || 0;
    case "wins": return (t.game && t.game.w) || 0;
    case "stake1": return (t.earn && t.earn.w) || 0;
    case "stakeT": return (t.earn && t.earn.v) || 0;
    case "copyD": return copyDays();
    case "valid": return validCount(myCode());
    default: return (t[m] && t[m].v) || 0;
  }
}
function taskState(t, cfg = rwCfg()){
  const c = cfg.t[t.id], x = act().rx, cur = metric(t.m), today = x.day.d === dayKey() ? +((x.day.amt || {})[t.id] || 0) : 0;
  const st = {t, c, cur, on: cfg.on && c.on, kind: c.kind, amt: c.amt, per: c.per, cap: c.cap};
  if (t.type === "once"){
    const got = !!x.claimed[t.id]; st.done = cur >= c.per - 1e-9; st.claimed = got; st.claim = !got && st.done ? c.amt : 0;
    st.p = Math.min(1, cur / c.per); st.lbl = `${t.u === "days" ? fmt(Math.min(cur, c.per), 1) : t.u === "valid" ? Math.min(cur, c.per) : money(Math.min(cur, c.per))} / ${t.u === "valid" ? c.per : t.u === "days" ? c.per + (c.per === 1 ? " day" : " days") : money(c.per) + " USDT"}`;
    return st;
  }
  const units = Math.floor(cur / c.per + 1e-9), claimedU = +x.claimed[t.id] || 0, availU = Math.max(0, units - claimedU);
  const room = c.cap > 0 ? Math.max(0, c.cap - today) : Infinity, canU = Math.min(availU, Math.floor(room / c.amt + 1e-9));
  st.units = units; st.availU = availU; st.claim = r2(canU * c.amt); st.capped = availU > 0 && canU < availU; st.today = today;
  const part = cur - units * c.per; st.p = availU > 0 ? 1 : Math.max(0, Math.min(1, part / c.per));
  const unit = t.u === "USDT" ? "" : " " + t.u;
  st.lbl = availU > 0 ? `${availU} reward${availU === 1 ? "" : "s"} ready` : `${t.u === "USDT" ? money(part) : Math.round(part)} / ${t.u === "USDT" ? money(c.per) + " USDT" : c.per + unit}`;
  return st;
}
function claim(id){
  if (window.RWD_SRV && RWD_SRV.on()) return RWD_SRV.claim(id);   /* Real: the server verifies and pays */
  const t = TASKS.find(x => x.id === id); if (!t) return null; const st = taskState(t); if (!st.on || !(st.claim > 0)) return null;
  const x = act().rx, amt = st.claim;
  if (t.type === "once") x.claimed[id] = Date.now(); else x.claimed[id] = (+x.claimed[id] || 0) + Math.round(amt / st.amt);
  if (x.day.d !== dayKey()) x.day = {d: dayKey(), amt: {}}; x.day.amt[id] = r2((+x.day.amt[id] || 0) + amt);
  const wal = st.kind === "bonus" ? (BW.includes(t.w) ? t.w : "futures") : t.w;
  if (st.kind === "bonus") creditBonus(wal, amt, t.t); else store.addWallet(wal, amt, "reward");
  x.sum[st.kind] = r2((+x.sum[st.kind] || 0) + amt); x.log.unshift({t:Date.now(), id, amt, kind: st.kind, w: wal}); x.log = x.log.slice(0, 80);
  wr(AK(), A);
  store.notify("Reward claimed", `+${money(amt)} USDT${st.kind === "bonus" ? " Trading bonus" : ""} · ${t.t}`, "ok");
  bus.emit("rewards"); return {amt, kind: st.kind, t, w: wal};
}

/* ---------------- small UI helpers ---------------- */
const hd = (title, right) => `<header class="px-hd"><button class="icon-btn" data-back aria-label="Back">${ic("back", 20)}</button><h1>${esc(title)}</h1>${right || `<span style="width:40px"></span>`}</header>`;
const qBtn = (attr, label) => `<button type="button" class="rx-q" ${attr} aria-label="${esc(label)}"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="M9.2 9.3a2.9 2.9 0 0 1 5.6 1c0 1.9-2.8 2.3-2.8 4"/><circle cx="12" cy="17.3" r=".6" fill="currentColor"/></svg></button>`;
const kindTag = k => k === "bonus" ? `<span class="rx-kt b">Trading bonus</span>` : `<span class="rx-kt c">USDT</span>`;

/* "How the Trading bonus works": flow graphic + example */
function bonusSheet(){
  const svg = `<svg class="rx-flow" viewBox="0 0 320 236" role="img" aria-label="Trading bonus is used as margin. Profit can be withdrawn. Losses use the bonus first.">
    <defs><linearGradient id="rxg1" x1="0" x2="1"><stop offset="0" stop-color="#2E6BFF"/><stop offset="1" stop-color="#1B3FA8"/></linearGradient><marker id="rxa" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0l10 5-10 5z" fill="var(--muted)"/></marker></defs>
    <rect x="8" y="8" width="124" height="58" rx="14" fill="url(#rxg1)"/><text x="70" y="32" text-anchor="middle" class="rx-fw">Reward</text><text x="70" y="52" text-anchor="middle" class="rx-fw2">+5 USDT bonus</text>
    <path d="M132 37h44" stroke="var(--muted)" stroke-width="2" marker-end="url(#rxa)" fill="none"/>
    <rect x="180" y="8" width="132" height="58" rx="14" class="rx-fbx"/><g transform="translate(196 22)" stroke="var(--brand)" stroke-width="2" fill="none" stroke-linecap="round"><rect x="0" y="6" width="22" height="16" rx="4"/><path d="M5 6V3a6 6 0 0 1 12 0v3"/></g><text x="230" y="33" class="rx-ft">Trading</text><text x="230" y="50" class="rx-ft">margin only</text>
    <path d="M246 66v26" stroke="var(--muted)" stroke-width="2" marker-end="url(#rxa)" fill="none"/>
    <rect x="96" y="96" width="216" height="40" rx="12" class="rx-fbx"/><text x="204" y="121" text-anchor="middle" class="rx-ft">Open trades with it</text>
    <path d="M150 136l-62 32" stroke="var(--up)" stroke-width="2" marker-end="url(#rxa)" fill="none"/><path d="M258 136l0 32" stroke="var(--down)" stroke-width="2" marker-end="url(#rxa)" fill="none"/>
    <rect x="8" y="172" width="148" height="56" rx="14" class="rx-fup"/><text x="82" y="196" text-anchor="middle" class="rx-ft up">Profit</text><text x="82" y="215" text-anchor="middle" class="rx-fs">Yours to withdraw</text>
    <rect x="174" y="172" width="138" height="56" rx="14" class="rx-fdn"/><text x="243" y="196" text-anchor="middle" class="rx-ft dn">Loss</text><text x="243" y="215" text-anchor="middle" class="rx-fs">Uses the bonus first</text></svg>`;
  const ex = `<div class="rx-ex"><div class="rx-exh">Example</div>
    <div class="rx-exr"><span>Futures bonus received</span><b class="num">5.00 USDT</b></div>
    <div class="rx-exr"><span>You trade and make a profit</span><b class="num up">+3.20 USDT</b></div>
    <div class="rx-exr"><span>Futures wallet</span><b class="num">8.20 USDT</b></div>
    <div class="rx-exr rx-hlr"><span>Free to transfer and withdraw</span><b class="num up">3.20 USDT</b></div>
    <div class="rx-exr"><span>Still locked for trading</span><b class="num">5.00 USDT</b></div>
    <p>If the trade had lost 2 USDT instead, the bonus would drop to 3 USDT and your own money stays untouched.</p></div>`;
  const list = [["lock", "Margin only", "Use it as margin or stake in its product. It can't be transferred or withdrawn."], ["trend", "Keep the profit", "Everything you win above the bonus is free to transfer and withdraw."], ["shield", "Losses hit the bonus first", "Your own balance is used only after the bonus is gone."]];
  U.sheet("How the Trading bonus works", `<div class="rx-sh">${svg}<div class="rx-pts">${list.map(([i, a, b]) => `<div class="rx-pt"><span>${ic(i, 18, 1.9)}</span><p><b>${a}</b>${b}</p></div>`).join("")}</div>${ex}
    ${RCX() ? `<div class="rx-sub"><b>Real account rules</b>: the Futures Trading bonus can be used only on <b>BTCUSDT</b> with up to <b>5x</b> leverage, and unused bonus <b>expires after 24 hours</b>. To withdraw, an account that got a bonus must have deposited at least <b>10 USDT</b>.</div>` : ""}
    <div class="rx-sub"><b>USDT rewards</b> (marked USDT) are normal balance: transfer or withdraw them any time.</div></div>`);
}

/* ---------------- Rewards Hub page ---------------- */
const BADGE_IC = {first:"rocket", win3:"trophy", futures:"zap", tpsl:"shield", ind:"chart", alert:"ring", streak:"flame"};
function oldTaskProg(k){
  const s = S(), lessons = Object.keys(s.rewards.used).filter(x => x.startsWith("lesson:")).length;
  if (k === "win3") return [Math.min(3, s.history.filter(x => x.result === "win").length), 3];
  if (k === "ind") return [Math.min(3, (s.settings.inds || []).length), 3];
  if (k === "learn") return [Math.min(2, lessons), 2];
  return [E.taskDone(k) ? 1 : 0, 1];
}
const taskRow = st => {
  const t = st.t, done = t.type === "once" && st.claimed;
  const btn = done ? `<span class="rx-done">${ic("check", 14, 2.6)}Claimed</span>` : st.claim > 0 ? `<button class="px-btn br sm rx-cl" data-rc="${t.id}">Claim ${money(st.claim)}</button>` : `<a class="px-btn sm rx-go" href="${t.go}">${t.g === "ref" ? "Invite" : t.g === "game" ? "Play" : t.g === "earn" ? "Stake" : t.g === "copy" ? "Copy" : "Trade"}</a>`;
  const d = t.d.replace("{per}", t.u === "USDT" ? fmt(st.per, 0) : st.per);
  return `<div class="rx-task${done ? " done" : ""}" data-task="${t.id}"><span class="rx-ti">${ic(t.ic, 20, 1.8)}</span><div class="rx-tm"><div class="rx-tt"><b>${esc(t.t)}</b></div><div class="rx-td">${esc(d)}</div>
    <div class="rx-rw"><b class="num">+${money(st.amt)} USDT</b>${kindTag(st.kind)}${t.type !== "once" && st.cap ? `<small>Up to ${money(st.cap)} USDT a day</small>` : ""}</div>
    ${done ? "" : `<div class="rx-pb"><div class="px-bar"><i style="width:${(st.p * 100).toFixed(1)}%"></i></div><small class="num">${st.capped ? "Daily limit reached, more tomorrow" : esc(st.lbl)}</small></div>`}</div>${btn}</div>`;
};
Pages.rewards = () => {
  const html = `<div class="px-page rx-page">${hd("Rewards Hub", `<button class="icon-btn" data-rxh aria-label="How rewards work">${ic("info", 20)}</button>`)}
    <section class="rx-hero"><div class="rx-hl"><small>Rewards earned</small><b class="num" id="rxTot">0.00</b><em>USDT</em></div>
      <div class="rx-hs"><div><small>USDT rewards</small><b class="num" id="rxCash">0.00</b></div><div><small>Trading bonus now ${qBtn("data-bh", "How the Trading bonus works")}</small><b class="num" id="rxBon">0.00</b></div></div>
      <div class="rx-bw" id="rxBw"></div></section>
    <div class="px-lv"><div class="a">Rewards level <span class="px-lvn">(XP from tasks, separate from VIP)</span></div><div class="b" id="lv"></div><div class="px-bar"><i id="xpb"></i></div><div class="c" id="xpl"></div></div>
    <div class="px-sec"><div class="px-sec-h"><h2>Daily check-in</h2><span class="px-mut" id="stk"></span></div><div class="px-strip" id="days"></div><button class="px-btn br blk" id="ci" style="margin-top:12px"></button></div>
    <div id="rxGroups"></div>
    <div class="px-sec"><div class="px-sec-h"><h2>Starter tasks</h2><span class="px-mut" id="tcnt"></span></div><div id="tasks"></div></div>
    <div class="px-sec"><div class="px-sec-h"><h2>Badges</h2></div><div class="px-badges" id="bdg"></div></div>
    <p class="rx-foot">Rewards are paid in USDT. Trading bonus can be used as margin only; profit made with it can be withdrawn.${RCX() ? " Real: Futures bonus is for BTCUSDT up to 5x, expires after 24 hours, and withdrawals need a 10 USDT deposit first." : ""}</p></div>`;
  return {html, title:"Rewards Hub", mount(r){
    const $ = q => r.querySelector(q);
    scan(); check();
    const render = () => {
      const s = S(), cfg = rwCfg(), x = act().rx;
      /* summary */
      const cash = (+x.sum.cash || 0) + Object.keys(s.rewards.claimed).reduce((a, k) => a + ((E.TASKS.find(t => t.k === k) || {}).reward || 0), 0), bon = +x.sum.bonus || 0;
      $("#rxTot").textContent = money(cash + bon); $("#rxCash").textContent = money(cash); $("#rxBon").textContent = money(bonusTotal());
      const bws = BW.filter(k => bonusOf(k) > 0);
      $("#rxBw").innerHTML = bws.length ? bws.map(k => `<span class="rx-bwc">${esc(WN[k])} <b class="num">${money(bonusOf(k))}</b></span>`).join("") : `<span class="rx-bwn">Claim a Trading bonus reward and it shows up here.</span>`;
      /* level + check-in (unchanged) */
      const lv = E.level(), CIS = window.CI_SRV && CI_SRV.on() ? CI_SRV.st() : null, RL = !!(window.RW && RW.RC && RW.RC()), st = CIS ? CIS.streak : E.streak(), done = CIS ? CIS.today : s.rewards.checkins.includes(E.dayKey()), CA = CIS ? CIS.amt : E.CHECKIN;   /* v8.0: Real check-in from the server */
      $("#lv").textContent = "Lv." + lv.lvl + " · " + (["Starter","Trader","Pro","Expert","Master"][Math.min(4, Math.max(0, lv.lvl - 1))]); $("#xpb").style.width = (lv.cur / lv.need * 100) + "%"; $("#xpl").textContent = `${lv.cur} / ${lv.need} XP to Lv.${lv.lvl + 1}`;
      $("#stk").textContent = `${st}-day streak`;
      const pos = done ? (st - 1) % 7 : st % 7;
      $("#days").innerHTML = CA.map((a, i) => { const d = i < pos || (done && i === pos); return `<div class="${d ? "done" : ""} ${i === pos && !done ? "now" : ""}"><span>${d ? ic("check", 14, 2.6) : "D" + (i + 1)}</span><b class="num">+${a}</b></div>`; }).join("");
      const ci = $("#ci"); ci.disabled = done; ci.textContent = done ? "Checked in today" : `Check in  +${CA[st % 7]} USDT`;
      /* product rewards */
      $("#rxGroups").innerHTML = cfg.on ? GROUPS.map(([g, n, sub]) => { const L = TASKS.filter(t => t.g === g).map(t => taskState(t, cfg)).filter(z => z.on); if (!L.length) return "";
        const ready = L.reduce((a, z) => a + (z.claim > 0 ? 1 : 0), 0);
        return `<div class="px-sec rx-grp" data-grp="${g}"><div class="px-sec-h"><h2>${esc(n)}</h2>${ready ? `<span class="rx-rd">${ready} ready</span>` : ""}</div><p class="rx-gs">${esc(sub)}</p>${L.map(taskRow).join("")}</div>`; }).join("") : "";
      /* starter tasks + badges (unchanged) */
      const cl = E.TASKS.filter(t => s.rewards.claimed[t.k]).length; $("#tcnt").textContent = `${cl}/${E.TASKS.length} claimed`;
      $("#bdg").innerHTML = E.BADGES.map(b => `<div class="${E.taskDone(b.k) ? "got" : ""}"><span>${ic(BADGE_IC[b.k] || "award", 18)}</span>${esc(b.n)}</div>`).join("");
      $("#tasks").innerHTML = E.TASKS.map(tk => { const ok = E.taskDone(tk.k), c = s.rewards.claimed[tk.k], [p, n] = oldTaskProg(tk.k);
        return `<div class="px-task"><span class="px-ico ${c ? "g" : ok ? "" : "n"}">${ic(c ? "check" : "target", 16)}</span><div class="grow"><b style="font-size:14px;font-weight:600">${esc(tk.n)}</b><div class="px-mut">${RL ? "" : `+${tk.reward} USDT, `}+${tk.xp} XP</div>${n > 1 && !c ? `<div class="px-bar"><i style="width:${p / n * 100}%"></i></div>` : ""}</div>
          ${c ? `<span class="px-tag up">Claimed</span>` : ok ? `<button class="px-btn br sm" data-cl="${tk.k}">Claim</button>` : `<span class="px-mut num">${p}/${n}</span>`}</div>`; }).join("");
    };
    render();
    $("#ci").onclick = () => { if (window.CI_SRV && CI_SRV.on()) return CI_SRV.go(render); const x = E.checkIn(); if (x){ toast(`Day ${x.day} check-in: +${x.amt} USDT`, "ok"); U.fx("claim"); render(); } };
    $("#tasks").addEventListener("click", e => { const b = e.target.closest("[data-cl]"); if (!b) return; const tk = E.claim(b.dataset.cl); if (tk){ toast(`Claimed ${tk.reward ? "+" + tk.reward + " USDT, " : ""}+${tk.xp} XP`, "ok"); U.fx("claim"); render(); } });
    $("#rxGroups").addEventListener("click", e => { const b = e.target.closest("[data-rc]"); if (!b) return; const out = claim(b.dataset.rc);
      if (out){ toast(`+${money(out.amt)} USDT ${out.kind === "bonus" ? "Trading bonus · " + (WN[out.w] || "") : "added to " + (WN[out.w] || "Spot")}`, "ok"); U.fx("claim"); U.buzz && U.buzz(12); render(); } else render(); });
    r.querySelector("[data-bh]").onclick = bonusSheet;
    r.querySelector("[data-rxh]").onclick = bonusSheet;
    const offs = [bus.on("rewards", render), bus.on("activity", render), bus.on("bonus", render)];
    const iv = setInterval(() => { if (!document.hidden) render(); }, 15000);
    this.unmount = () => { offs.forEach(f => f && f()); clearInterval(iv); };
  }};
};

/* ---------------- Referral page ---------------- */
const PREV_REF = Pages.referral;
let ART = "";
try { if (PREV_REF){ const h = PREV_REF().html; ART = (h.match(/<svg class="rf-art"[\s\S]*?<\/svg>/) || [""])[0]; } } catch {}
const maskName = a => ({n: String(a.name || "Friend"), m: ""});   /* v8.6 nickname only, never the email */
const SERVICES = [["layers", "Futures"], ["swap", "Spot"], ["candle", "CFD"]];   /* v8.6 only products that charge a fee pay commission */
function feeGraphic(base, boost, need){
  const L = SERVICES.map(([i, n], k) => { const y = 74 + k * 40; return `<g transform="translate(6 ${y})"><rect width="104" height="24" rx="8" class="rfx-sv"/><g transform="translate(7 4)" class="rfx-si">${ic(i, 16, 1.8).replace("<svg ", "<svg x=\"0\" y=\"0\" ")}</g><text x="30" y="16" class="rfx-st">${n}</text></g><path d="M110 ${y + 12} C150 ${y + 12} 150 132 178 132" class="rfx-ln"/>`; }).join("");
  return `<svg class="rfx-g" viewBox="0 0 340 264" role="img" aria-label="Futures, Spot and CFD trading fees. ${base}% goes to you, ${boost}% after ${need} valid referrals.">
    <defs><linearGradient id="rfxg" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stop-color="#4F8BFF"/><stop offset="1" stop-color="#1B3FA8"/></linearGradient></defs>${L}
    <circle cx="214" cy="132" r="38" fill="url(#rfxg)"/><text x="214" y="127" text-anchor="middle" class="rfx-ct">Trading</text><text x="214" y="143" text-anchor="middle" class="rfx-ct">fees</text>
    <path d="M252 132h22" class="rfx-ln2"/><g transform="translate(276 92)"><rect width="58" height="80" rx="12" class="rfx-you"/><text x="29" y="34" text-anchor="middle" class="rfx-yp">${base}%</text><text x="29" y="54" text-anchor="middle" class="rfx-ys">to you</text></g>
    <g transform="translate(184 194)"><rect width="150" height="56" rx="12" class="rfx-boost"/><text x="12" y="23" class="rfx-bt">${need} valid friends</text><text x="12" y="44" class="rfx-bp">${boost}% to you</text><path d="M120 34l10-12 10 12" class="rfx-up"/></g></svg>`;
}
const payRows = l => (l && l.length) ? l.slice(0, 30).map(x => `<div class="rfx-py"><span>${esc(new Date((x.d || "") + "T00:00:00Z").toLocaleDateString("en-US", {month: "short", day: "numeric", year: "numeric"}))}</span><small>To Funding</small><b class="num up">+${fmt(+x.amt || 0, 2)} USDT</b></div>`).join("")
  : `<p class="rfx-none">No payouts yet. Your commission is added to Funding once a day at 00:00 UTC.</p>`;
Pages.referral = () => {
  claimCode(); scan();
  const p = S().profile, link = location.origin + location.pathname + "#/referral?ref=" + p.ref;
  const short = u => { const x = u.replace(/^https?:\/\//, ""), h = x.split("/")[0]; return x.length > 30 ? h + "/…?ref=" + p.ref : x; };
  const sum = refSummary(myCode()), c = sum.cfg;
  const ico = {contacts: ic("users", 22, 1.7), more: ic("dots", 22, 1.7), qr: ic("qr", 22, 1.7),
    x: `<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M17.8 3h3.1l-6.8 7.7L22 21h-6.2l-4.9-6.3L5.3 21H2.2l7.3-8.3L2 3h6.3l4.4 5.8zm-1.1 16.2h1.7L7.4 4.7H5.6z"/></svg>`,
    tg: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M21 4 3 11l5.5 2L10 19l3-3.5 4.5 3.3z"/><path d="m8.5 13 8-6"/></svg>`};
  const sh = (k, label, i) => `<button class="rf-sb" data-sh="${k}"><span>${i}</span><em>${label}</em></button>`;
  const segs = Array.from({length: Math.max(1, sum.need)}, (_, i) => `<i class="${i < sum.valid ? "on" : ""}"></i>`).join("");
  const exFee = 50, exA = r2(exFee * sum.base / 100), exB = r2(exFee * sum.boost / 100);
  const row = x => { const nm = maskName(x.a), dPct = Math.min(1, x.dep / Math.max(1e-9, c.minDep)), vPct = Math.min(1, x.vol / Math.max(1e-9, c.minVol));
    const miss = []; if (!x.depOk) miss.push(`Deposit ${money(Math.max(0, c.minDep - x.dep))} USDT more`); if (!x.volOk) miss.push(`Trade ${money(Math.max(0, c.minVol - x.vol))} USDT more`);
    return `<div class="rfx-r"><span class="rfx-av">${esc((nm.n || "?")[0].toUpperCase())}</span><div class="rfx-rm"><div class="rfx-rn"><b>${esc(nm.n)}</b>${x.valid ? `<span class="rfx-pill ok">Valid</span>` : `<span class="rfx-pill pd">Pending</span>`}</div>
      <small>${esc(nm.m || "")}${nm.m ? " · " : ""}Joined ${new Date(x.a.createdAt || Date.now()).toLocaleDateString("en-US", {month:"short", day:"numeric", year:"numeric"})}</small>
      <div class="rfx-ck"><span class="${x.depOk ? "ok" : ""}">${ic(x.depOk ? "check" : "deposit", 13, 2.2)}Deposit <b class="num">${money(Math.min(x.dep, c.minDep))}/${money(c.minDep)}</b></span><span class="${x.volOk ? "ok" : ""}">${ic(x.volOk ? "check" : "trend", 13, 2.2)}Volume <b class="num">${money(Math.min(x.vol, c.minVol))}/${money(c.minVol)}</b></span></div>
      <div class="rfx-mb"><i style="width:${((dPct + vPct) / 2 * 100).toFixed(0)}%"></i></div>${miss.length ? `<small class="rfx-miss">${esc(miss.join(" · "))}</small>` : ""}
      <div class="rfx-pv"><span>Deposited <b class="num">${money(x.dep)}</b></span>${Object.entries(x.p || {}).filter(([, v]) => +v > 0).map(([k, v]) => `<span>${esc(PN[k] || k)} <b class="num">${money(v)}</b></span>`).join("")}</div></div>
      <div class="rfx-rc"><small>Commission</small><b class="num up">+${fmt(x.comm, 2)}</b></div></div>`; };
  const html = `${UI.pageHead ? UI.pageHead("Refer and Earn", {right:`<span class="icon-btn" aria-hidden="true"></span>`}) : hd("Refer and Earn")}<div class="pm-page rfx-page">
    <section class="rf-dark"><div class="rf-top"><div class="rf-tx"><h2>Earn <i>${sum.base}%</i> of Your Friends' Trading Fees</h2>
      <button class="rf-mng" data-up>${sum.need} valid friends unlock ${sum.boost}% ${ic("chev", 14)}</button></div>${ART}</div>
      <div class="rf-glass">
        <div class="rf-gr"><span>My Commission</span><b data-rate>${sum.rate}%</b><button class="rf-up" data-up>${sum.rate >= sum.boost ? "Boosted" : "Upgrade"}</button></div>
        <div class="rf-gr"><span>Referral Code</span><b class="rf-mono">${esc(p.ref)}</b><button class="rf-ci" data-cc aria-label="Copy referral code">${ic("copy", 16)}</button></div>
        <div class="rf-gr"><span>Referral Link</span><b class="rf-lk">${esc(short(link))}</b><button class="rf-ci" data-cl aria-label="Copy referral link">${ic("copy", 16)}</button></div>
        <div class="rf-shr">${sh("contacts", "Contacts", ico.contacts)}${sh("x", "X", ico.x)}${sh("tg", "Telegram", ico.tg)}${sh("qr", "QR Code", ico.qr)}${sh("more", "More", ico.more)}</div>
      </div></section>
    <section class="rfx-prog"><div class="rfx-ph"><div><small>Valid referrals</small><b class="num"><span>${Math.min(sum.valid, sum.need)}</span> / ${sum.need}</b></div><div class="rfx-rate"><small>Your rate</small><b>${sum.rate}%</b></div></div>
      <div class="rfx-seg">${segs}</div>
      <p>${sum.over != null ? `Your account has a special rate of <b>${sum.rate}%</b>.` : sum.valid >= sum.need ? `Unlocked: you now earn <b>${sum.boost}%</b> of every fee your friends pay.` : `${sum.need - sum.valid} more valid friend${sum.need - sum.valid === 1 ? "" : "s"} to earn <b>${sum.boost}%</b> instead of ${sum.base}%.`}</p></section>
    <div class="pm-stats rfx-stats"><div class="pm-stat"><span>Friends invited</span><b class="num">${sum.list.length}</b></div><div class="pm-stat"><span>Valid friends</span><b class="num">${sum.valid}</b></div><div class="pm-stat"><span>Total earned</span><b class="num">${fmt(sum.earned, 2)} USDT</b></div><div class="pm-stat"><span>Available (paid 00:00 UTC)</span><b class="num" data-pend>${fmt(Math.max(0, sum.earned - sum.paid), 2)} USDT</b></div><div class="pm-stat"><span>Paid to Funding</span><b class="num">${fmt(sum.paid, 2)} USDT</b></div></div>
    <section class="pm-sec rfx-sec"><div class="rfx-sh"><h3>My referrals</h3><button type="button" class="rfx-lnk" data-rules>What makes a friend valid?</button></div>
      ${sum.list.length ? `<div class="rfx-list">${sum.list.slice(0, 50).map(row).join("")}</div>` : `<div class="rfx-empty">${ic("users", 26, 1.5)}<b>No referrals yet</b><p>Friends who sign up with your code show up here with what they still need to become valid.</p><button class="px-btn br sm" data-share>Share invite link</button></div>`}</section>
    <section class="pm-sec rfx-sec"><div class="rfx-sh"><h3>Payout history</h3><small class="rfx-nx">Next payout 00:00 UTC</small></div><div class="rfx-pays" data-pays>${payRows(sum.pays)}</div></section>
    <section class="pm-sec rfx-sec"><div class="rfx-sh"><h3>A valid friend</h3></div>
      <div class="rfx-steps">${[["user", "New account", "Signs up with your code"], ["deposit", `Deposits ${fmt(c.minDep, 0)} USDT`, "Any network, at least once"], ["trend", `Trades ${fmt(c.minVol, 0)} USDT`, "Any product, leverage counted"]].map(([i, a, b], k) => `<div class="rfx-step"><span>${ic(i, 20, 1.8)}<em>${k + 1}</em></span><b>${a}</b><small>${b}</small></div>`).join("")}</div></section>
    <section class="pm-sec rfx-sec rfx-how"><div class="rfx-sh"><h3>How you earn</h3></div>
      <p class="rfx-lead"><b>${sum.base}%</b> of the trading fees your friends pay on <b>Futures, Spot and CFD</b> goes to you, paid once a day to your Funding wallet. With <b>${sum.need} valid friends</b> it becomes <b>${sum.boost}%</b>.</p>
      ${feeGraphic(sum.base, sum.boost, sum.need)}
      <div class="rfx-exw"><div class="rfx-exh">Example: your friends pay ${exFee} USDT in fees this month</div>
        <div class="rfx-bars"><div class="rfx-bar"><span>Default ${sum.base}%</span><div><i style="width:${sum.base}%"></i></div><b class="num">${money(exA)} USDT</b></div>
        <div class="rfx-bar hi"><span>${sum.need} valid ${sum.boost}%</span><div><i style="width:${sum.boost}%"></i></div><b class="num">${money(exB)} USDT</b></div></div>
        <p>That is <b class="num">+${money(exB - exA)} USDT</b> more for the same trading, just by having ${sum.need} valid friends.</p></div>
      <div class="rfx-fees"><div class="rfx-fh">Fees that count</div>${[["Futures", "0.01% of position size"], ["Spot", "0.02% of the trade"], ["CFD", "0.1% of the margin (spread share)"]].map(([a, b]) => `<div><span>${a}</span><b>${b}</b></div>`).join("")}</div></section>
    <section class="pm-sec rfx-sec"><div class="rfx-sh"><h3>FAQ</h3></div><div class="faq">${[["When is commission paid?", "Once a day at 00:00 UTC. Everything your friends' fees earned that day is added to your Funding wallet, and the payout shows in Payout history here and in your Funding history."], ["Which products pay commission?", "Futures, Spot and CFD, the products that charge a trading fee. Other products have no fee, so they pay no commission (their volume still counts towards a valid friend)."], ["Does the higher rate apply to everything?", `Yes. Once you have ${sum.need} valid friends, ${sum.boost}% applies to the Futures, Spot and CFD fees of all your friends.`], ["Who counts as valid?", `A new account that signed up with your code, deposited at least ${fmt(c.minDep, 0)} USDT and traded at least ${fmt(c.minVol, 0)} USDT on any product (leverage counted).`], ["Is there a limit?", "No limit on friends or on commission."]].map(([q, a]) => `<details><summary>${esc(q)} ${ic("chevd", 16)}</summary><p>${esc(a)}</p></details>`).join("")}</div></section>
  </div>`;
  return {html, title:"Referral", mount(r){
    const $ = q => r.querySelector(q);
    const nativeShare = () => navigator.share ? navigator.share({title:(window.CONFIG && CONFIG.APP_NAME) || "NovaTrade", text:"Trade on live markets. Use my code " + p.ref, url:link}).catch(() => {}) : U.copyText(link, "Invite link copied");
    const qrSvg = () => { try { if (typeof window.qrcode !== "function") return ""; const q = window.qrcode(0, "M"); q.addData(link); q.make(); const n = q.getModuleCount(); let d = "";
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x + 2} ${y + 2}h1v1h-1z`;
      return `<svg viewBox="0 0 ${n + 4} ${n + 4}" width="220" height="220" shape-rendering="crispEdges" role="img" aria-label="Referral QR code"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#111"/></svg>`; } catch { return ""; } };
    $("[data-cc]").onclick = () => U.copyText(p.ref, "Referral code copied");
    $("[data-cl]").onclick = () => U.copyText(link, "Referral link copied");
    /* v8.6 Real: daily payouts + pending from the server */
    if (window.RWD_SRV && RWD_SRV.on() && window.Cloud) Cloud.call("rewards/refstats", {}).then(j => { if (!r.isConnected) return; const pl = $("[data-pays]"), pe = $("[data-pend]"); if (pl) pl.innerHTML = payRows(j.pays); if (pe) pe.textContent = fmt(j.totals.pending, 2) + " USDT"; }).catch(() => {});
    const rules = () => U.sheet("Commission rate", `<div class="rfx-shx"><div class="rfx-tiers"><div class="${sum.rate === sum.base && sum.over == null ? "on" : ""}"><small>Default</small><b>${sum.base}%</b><span>of your friends' fees</span></div><div class="${sum.valid >= sum.need && sum.over == null ? "on" : ""}"><small>${sum.need} valid friends</small><b>${sum.boost}%</b><span>on all fees</span></div></div>
      <p>A friend is <b>valid</b> when the account is new (signed up with your code), has deposited at least <b>${fmt(c.minDep, 0)} USDT</b> and has traded at least <b>${fmt(c.minVol, 0)} USDT</b> on any product. Leverage counts: a 10 USDT futures trade at 10x is 100 USDT.</p>
      <p>You have <b>${sum.valid}</b> valid friend${sum.valid === 1 ? "" : "s"}.</p><button class="btn btn-primary pm-cta" data-c>Share invite link</button></div>`, el => el.querySelector("[data-c]").onclick = () => { U.closeLayer(); nativeShare(); });
    r.querySelectorAll("[data-up]").forEach(b => b.onclick = rules);
    $("[data-rules]").onclick = rules;
    const sb = $("[data-share]"); if (sb) sb.onclick = nativeShare;
    r.querySelectorAll("[data-sh]").forEach(b => b.onclick = () => { const k = b.dataset.sh;
      if (k === "contacts" || k === "more") return nativeShare();
      if (k === "x") return window.open("https://twitter.com/intent/tweet?text=" + encodeURIComponent("Trade on live markets. Use my code " + p.ref) + "&url=" + encodeURIComponent(link), "_blank", "noopener");
      if (k === "tg") return window.open("https://t.me/share/url?url=" + encodeURIComponent(link) + "&text=" + encodeURIComponent("Trade on live markets. Use my code " + p.ref), "_blank", "noopener");
      if (k === "qr"){ const q = qrSvg(); U.sheet("QR Code", `<div class="rf-qr">${q || '<p class="pm-s">QR code is not available.</p>'}</div><p class="pm-s" style="text-align:center">Scan to open your invite link</p><button class="btn btn-primary pm-cta" data-c style="margin-top:12px">Copy link</button>`, el => el.querySelector("[data-c]").onclick = () => U.copyText(link, "Referral link copied")); } });
  }};
};
Pages.invite = Pages.referral; Pages.refer = Pages.referral;

/* ---------------- boot ---------------- */
try { claimCode(); } catch {}
setTimeout(() => { try { scan(); check(); } catch (e) { console.error(e); } }, 1200);
addEventListener("hashchange", () => { try { claimCode(); } catch {} });

window.RWD = {TASKS, GROUPS, FEE_RATE, PN, BW, WN, rwCfg, saveRwCfg, refCfg, saveRefCfg, REF_DEF, scan, act, taskState, claim, metric,
  refsOf, refInfo, refSummary, validCount, myCode, bonusOf, lockedOf, freeOf, bonusTotal, creditBonus, check, flat, bonusSheet, byAccount: id => act().by[id] || null,
  commOf: code => act().comm[String(code || "").toUpperCase()] || null};
})();
