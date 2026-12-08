/* js/srv-more.js: Real-mode client bridge for Prediction, Money Game, VIP Plans and Rewards / Referral (server: backend/eng_more.js).
   Only active when window.RW.RC() is true (Real account + cloud). Demo is untouched.
   - API.call("predict.*" / "racer.*") is answered by the server; the server state is mirrored into U.store.s / PRED data in the shapes the UI already reads.
   - VIP Plans: window.VIP_SRV (js/vip.js). Rewards use window.RWD_SRV (js/rewards.js). */
(function(){
if (!window.U || !window.RW || !window.API || !window.Cloud) return;
const {store, bus, toast} = U;
const RC = () => { try { return RW.RC(); } catch { return false; } };
const call = (p, b) => Cloud.call(p, b || {});
const setW = o => { try { RW.applyReal(Object.assign({}, store.s.wallets, o)); } catch {} };
const hash = () => String(location.hash || "");

/* ---------------- Prediction ---------------- */
let CP = null;   /* copy-trading tag of the call in flight */
function applyPm(st){
  if (!st || !window.PRED || !PRED._data) return;
  const d = PRED._data();
  d.positions = st.positions || []; d.orders = st.orders || []; d.history = st.history || []; d.pnl = st.pnl || [];
  d.realized = +st.realized || 0; d.vol = +st.vol || 0; d.seeded = true;
  if (st.balance != null) setW({predict: st.balance});
  bus.emit("predict");
}
const pmSync = () => call("predict/state").then(applyPm).catch(() => {});
const posOf = (st, tk) => (st.positions || []).find(p => p.token === tk) || null;
async function pmOrder(r, extra){
  const st = await call("predict/order", Object.assign({token: r.token, side: r.side, type: r.type, amount: r.amount, shares: r.shares, price: r.price, cp: CP}, extra || {}));
  applyPm(st);
  return {fill: st.fill, order: st.order, position: posOf(st, r.token), balance: st.balance};
}
const PM = {
  "predict.order": r => pmOrder(r),
  "predict.copybuy": r => pmOrder(Object.assign({}, r, {side: "buy", type: "market"}), {copy: true}),
  "predict.sell": r => pmOrder({token: r.token, side: "sell", type: "market", shares: r.shares}),
  "predict.fill": async r => { const st = await call("predict/fill", {id: r.id}); applyPm(st); return {fill: {shares: 0, price: r.price, side: ""}, balance: st.balance}; },
  "predict.cancel": async r => { const st = await call("predict/cancel", {id: r.id}); applyPm(st); return {ok: true, refund: st.refund, balance: st.balance}; },
  "predict.settle": async () => ({payout: 0, settled: 0, balance: store.wb("predict")}),   /* the server settles resolved markets itself */
  "predict.portfolio": async () => { const st = await call("predict/state"); applyPm(st); return {positions: st.positions, orders: st.orders, history: st.history, perps: [], balance: st.balance}; }
};
/* copy trading: tag the copied trade with the trader (the server stores it with the position) */
if (window.PDB){
  ["buy", "sell"].forEach(k => { const f = PDB[k]; if (typeof f !== "function") return;
    PDB[k] = async function(o){ CP = o && o.cp ? {name: o.cp.name, w: o.cp.w} : null; try { return await f.apply(this, arguments); } finally { CP = null; } }; });
}

/* ---------------- Money Game ---------------- */
const RCM = {
  "racer.config": () => call("racer/config"),
  "racer.state": async q => { const j = await call("racer/state", q); setW({games: j.balance}); return j; },
  "racer.bet": async q => { const j = await call("racer/bet", q); setW({games: j.balance}); return j; },
  "racer.settle": async q => { const j = await call("racer/settle", {betId: q.betId, rank: q.rank, fin: q.fin}); setW({games: j.balance}); bus.emit("rewards"); return j; },
  "racer.history": async q => { const j = await call("racer/history", q); setW({games: j.balance}); return j; }
};

/* ---------------- API.call switch ---------------- */
const ALL = Object.assign({}, PM, RCM), oc = API.call;
/* v8.3 Money Game matchmaking (Play mode, Demo and Real): rooms live on the server; no cloud login = solo race */
const RMM = {
  "racer.join": q => call("racer/join", q).then(j => j.room).catch(() => null),
  "racer.room": q => call("racer/room", q).then(j => j.room).catch(() => null)
};
API.call = function(name, data){
  if (RMM[name]) return Cloud.on ? RMM[name](data || {}) : Promise.resolve(null);
  if (ALL[name] && RC()) return ALL[name](data || {});
  return oc.call(API, name, data);
};

/* ---------------- VIP Investment Plans (v9.4, replaces Earn; server: backend/eng_vip.js) ---------------- */
let VPL = null;   /* plans from the server: {enabled, plans} */
function applyVip(st){
  if (!st) return;
  const v = store.s.vip && typeof store.s.vip === "object" ? store.s.vip : (store.s.vip = {});
  v.pos = Array.isArray(st.active) ? st.active : []; v.hist = Array.isArray(st.history) ? st.history : []; v.credits = Array.isArray(st.credits) ? st.credits : []; v.totals = st.totals || null; v.srvAt = Date.now();
  if (st.plans) VPL = {enabled: st.enabled !== false, plans: st.plans};
  if (st.balances) setW(st.balances);
  const e = store.s.earn; if (e && typeof e === "object"){ e.locked = []; e.flexInt = 0; e.lockedInt = 0; }   /* the server refunded old Earn to Funding */
  bus.emit("vip"); bus.emit("vault");
}
const vipSync = () => call("vip/state").then(applyVip).catch(() => {});
window.VIP_SRV = {
  on: RC, sync: vipSync, plans: () => VPL,
  plansLoad: () => call("vip/plans").then(j => { if (j && Array.isArray(j.plans)) VPL = {enabled: j.enabled !== false, plans: j.plans}; bus.emit("vip"); return VPL; }).catch(() => VPL),
  invest: async (pid, amount, from, auto) => { const st = await call("vip/invest", {pid, amount, from, auto: !!auto}); applyVip(st); try { bus.emit("rewards"); } catch {} return st; },
  auto: async (id, on) => { const st = await call("vip/auto", {id, auto: !!on}); if (st && Array.isArray(st.active)) applyVip(st); else await vipSync(); return st; },
  seen: async t => { const v = store.s.vip; if (v && Array.isArray(v.credits)) v.credits = v.credits.filter(c => c.t > t); try { await call("vip/seen", {t}); } catch {} }
};
window.EARN_SRV = {on: RC};   /* old Earn hooks: Real Earn is closed (the server refunded it) */

/* ---------------- Rewards + referral ---------------- */
let REFS = [];
const localDay = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
function applyRw(st){
  if (!st || !window.RWD) return;
  const A = RWD.act(); A.tot = st.tot || {}; A.by = st.by || {}; A.comm = st.comm || {};
  const rx = st.rx || {}; A.rx = {claimed: rx.claimed || {}, day: {d: localDay(), amt: (rx.day && rx.day.amt) || {}}, log: rx.log || [], sum: rx.sum || {cash: 0, bonus: 0}};
  REFS = st.refs || [];
  if (st.ci && window.CI_SRV) CI_SRV.set(st.ci);   /* v8.0 Real daily check-in state (backend/eng_acct.js) */
  const old = store.s.bonus && typeof store.s.bonus === "object" ? store.s.bonus : {};
  store.s.bonus = {w: st.bonus || {}, log: old.log || []};
  if (st.balances) setW(st.balances);
  bus.emit("bonus"); bus.emit("rewards"); bus.emit("activity");
}
const rwSync = () => call("rewards/state").then(applyRw).catch(() => {});
let claiming = false;
window.RWD_SRV = {
  on: RC, refs: () => REFS,
  claim(id){
    if (claiming) return null; claiming = true;
    call("rewards/claim", {id}).then(st => {
      applyRw(st); toast(`+${(+st.amt || 0).toFixed(2)} USDT ${st.kind === "bonus" ? "Trading bonus · " + (st.name || "") : "added to " + (st.name || "Spot")}`, "ok");
      try { U.fx("claim"); U.buzz && U.buzz(12); } catch {}
    }).catch(e => { toast(e.message || "Could not claim", "bad"); rwSync(); }).finally(() => { claiming = false; });
    return null;
  }
};

/* ---------------- sync loop ---------------- */
function loop(){
  if (!RC() || document.hidden) return;
  const h = hash(), pd = PRED && PRED._data ? PRED._data() : null;
  if (/^#\/(predict|assets|home)/.test(h) || (pd && (pd.positions.length || pd.orders.length))) pmSync();
  if (/^#\/(earn|vip|assets|home|rewards)/.test(h) || ((store.s.vip || {}).pos || []).length) vipSync();
  if (/^#\/(rewards|referral|invite|refer)/.test(h)) rwSync();
}
function boot(){ if (!RC()) return; pmSync(); vipSync(); rwSync(); }
setTimeout(boot, 1800);
setInterval(loop, 30000);
addEventListener("hashchange", () => { if (/^#\/(rewards|referral|invite|refer)/.test(hash())) rwSync(); if (/^#\/predict/.test(hash())) pmSync(); if (/^#\/(earn|vip)/.test(hash())) vipSync(); });

/* ---------------- products open in Real ---------------- */
if (window.RW_LIVE){ ["predict", "racer", "earn", "vip", "rewards"].forEach(n => RW_LIVE.add(n)); }

/* ---------------- admin: per-user Money Game win % ---------------- */
/* v7.9: admin code is loaded only for admins (js/admload.js); this part runs when it arrives */
onAdmin(X => {
  const {V, I, secH, field, kv, esc} = X;
  X.TIPS.racerpct = ["Money Game win chance (Real)", `<p>In the <b>Real</b> account the <b>server</b> decides who wins each race <b>when the bet is placed</b>, before the race starts. The game page only plays the result.</p>
    <p><b>How the chance is chosen</b></p><p>1. <b>This user's win %</b> (set here). If it is filled, it is used for every race of this user.</p><p>2. Otherwise the <b>global win %</b> (Trading &rarr; Money Game &rarr; Player win chance).</p><p>3. If both are empty the race is <b>fair</b>: every car has the same chance (1 in 2 or 1 in 3).</p>
    <p>100% = this user always wins, 0% = always loses. The result is drawn with a secure random number on the server and can not be changed from the phone. Leave empty to follow the global setting.</p>`];
  const vu = V.user;
  if (vu) V.user = (...a) => {
    const p = vu(...a); if (!(window.Cloud && Cloud.on) || !p || !p.html) return p;
    const id = String(a[0] || "");
    p.html += `<section class="a2-card s2"><div id="rcu"><p class="a2-hint">Loading Money Game...</p></div></section>`;
    const m = p.mount;
    p.mount = function(r){ const out = m && m.apply(this, arguments); const box = r.querySelector("#rcu"); if (!box) return out;
      const load = async () => { try { const j = await call("admin/racer", {uid: id});
        /* v9.3 separate 2P / 3P win % per user */
        const g = j.global || {}, gv = n => g[n] == null ? "Fair" : g[n] + "%", uv = n => j["pct" + n] == null ? "Follows global" : j["pct" + n] + "%";
        box.innerHTML = `${secH(I("cog", 18), "Money Game win chance (Real)", "racerpct")}${kv("Global win % 2P / 3P", gv(2) + " / " + gv(3))}${kv("This user 2P", uv(2))}${kv("This user 3P", uv(3))}${kv("Races played", String(j.bets))}${kv("Wins", String(j.wins))}${kv("Wagered / paid", j.wagered + " / " + j.paid + " USDT")}
          <div class="a2-g2">${field("2P win % (0-100, empty = global)", "rcpct2", j.pct2 == null ? "" : j.pct2, {step: "any", min: 0, ph: "Global"})}${field("3P win % (0-100, empty = global)", "rcpct3", j.pct3 == null ? "" : j.pct3, {step: "any", min: 0, ph: "Global"})}</div><button class="a2-b pri" id="rcsv">Save</button>`;
        box.querySelector("#rcsv").onclick = async () => { const v2 = box.querySelector("#rcpct2").value.trim(), v3 = box.querySelector("#rcpct3").value.trim();
          for (const v of [v2, v3]) if (v !== "" && !(+v >= 0 && +v <= 100)) return toast("Win % must be 0-100", "bad");
          try { await call("admin/racer", {uid: id, set: true, pct2: v2 === "" ? null : +v2, pct3: v3 === "" ? null : +v3}); toast("Saved", "ok"); load(); } catch (e) { toast(e.message, "bad"); } };
      } catch (e) { box.innerHTML = `<p class="a2-hint">${esc(e.message || "Could not load")}</p>`; } };
      load(); return out; };
    return p;
  };
});
})();
