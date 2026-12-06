/* v7.8 Real account on the server (Cloud on + Real mode). The server holds the Real balances (ledger in D1); this device only shows them.
   - Wallet balances come from the server on every sync (Cloud.real); local balance changes in Real are ignored.
   - Transfer between wallets goes to the server; Deposit / Withdraw (all networks) are in js/srv-hdw.js.
   - Products that do not run on the server yet are closed in Real ("Coming soon") and stay fully usable in Demo.
   - Admin: a Real wallet card on the user page (#/admin/realfin is in js/srv-hdw.js). */
(function(){
const {esc, ic, store, toast, bus} = U;
window.RW_LIVE = window.RW_LIVE || new Set();   /* server modules add the product names they run (js/srv-*.js) */
const RC = () => !!(window.Cloud && Cloud.on && window.ACCT && ACCT.isReal() && Cloud.token && Cloud.token());
const f2 = v => (Math.round((+v || 0) * 100) / 100).toLocaleString("en-US", {minimumFractionDigits: 2, maximumFractionDigits: 2});
const W = ["spot", "funding", "futures", "earn", "games", "predict"];   /* v8.7: Up / Down, Options and CFD use the Futures wallet */
const tstr = t => new Date(t).toLocaleString("en-US", {month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false});

/* ---------- apply server balances ---------- */
let applying = false;
function applyReal(w){
  if (!RC() || !w) return;
  const S = store.s; S.wallets = S.wallets || {};
  let ch = false; W.forEach(k => { const v = +w[k] || 0; if (S.wallets[k] !== v){ S.wallets[k] = v; ch = true; } });
  if (!ch) return;
  S.balance = Math.round(store.WALLETS.reduce((a, k) => a + (+S.wallets[k] || 0), 0) * 100) / 100;
  applying = true; try { store.save(); bus.emit("balance", S.balance, "server"); } finally { applying = false; }
}
if (window.Cloud){ Cloud.onReal = applyReal; }
window.RW = {RC, applyReal, GATED: null};

/* Real: balances only change on the server */
const addW = store.addWallet.bind(store), trW = store.transfer.bind(store);
store.addWallet = function(w, amt, reason){ if (RC() && !applying) return; return addW(w, amt, reason); };
store.transfer = function(from, to, amt){
  if (!RC()) return trW(from, to, amt);
  amt = Math.round((+amt || 0) * 100) / 100;
  if (!(amt > 0)) return "Enter an amount";
  if ((store.wb(from) || 0) + 1e-9 < amt) return "Insufficient balance";
  Cloud.call("wallet/transfer", {from, to, amount: amt}).then(j => applyReal(j.wallets)).catch(e => { toast(e.message || "Transfer failed", "bad"); Cloud.sync(); });
  return null;
};

/* ---------- products closed in Real until they run on the server ---------- */
const GATED = {trade: "Up / Down", futures: "Futures", spot: "Spot trading", options: "Options", predict: "Prediction", racer: "Money Game", earn: "Earn", copy: "Copy Trading",
  apitrade: "API Trade", cfd: "CFD Trade", rewards: "Rewards"};
function soon(name){
  const t = GATED[name];
  return {title: t, html: `<div class="rw-soon"><span class="rw-si">${ic("shield", 30, 1.7)}</span><h2>${esc(t)} is coming to your Real account</h2>
    <p>We are moving ${esc(t)} to our secure server, so every Real trade is checked by the server. It opens here soon.</p>
    <p class="rw-mut">You can use ${esc(t)} in your Demo account right now.</p>
    <button class="btn btn-primary btn-block" data-demo>Switch to Demo</button><a class="btn btn-block rw-back" href="#/home">Back to Home</a></div>`,
    mount(r){ r.querySelector("[data-demo]").onclick = () => ACCT.setMode("demo", false); }};
}
function gate(){
  Object.keys(GATED).forEach(n => { const f = Pages[n]; if (!f || f.__rw) return; const g = function(...a){ return RC() && !(window.RW_LIVE && RW_LIVE.has(n)) ? soon(n) : f.apply(this, a); }; g.__rw = true; Pages[n] = g; });
}

/* Deposit / Withdraw in Real: js/srv-hdw.js (server HD wallet, all networks) wraps Pages.deposit / Pages.withdraw. */

function wire(){ gate(); }
wire();
addEventListener("load", wire);

/* ---------- admin: Real money screen + Real wallet on the user page ---------- */
/* v7.9: admin code is loaded only for admins (js/admload.js); this part runs when it arrives */
onAdmin(X => {
  const {V, I, secH, kv, field} = X;
  /* the Real money screen (V.realfin) lives in js/srv-hdw.js */
  /* user page: Real wallet (server) card */
  const vu = V.user;
  if (vu) V.user = (...a) => {
    const p = vu(...a); if (!(window.Cloud && Cloud.on) || !p || !p.html) return p;
    const id = String(a[0] || "");
    p.html += `<section class="a2-card s2"><div id="rwu"><p class="a2-hint">Loading Real wallet...</p></div></section>`;
    const m = p.mount;
    p.mount = function(r){ const out = m && m.apply(this, arguments); const box = r.querySelector("#rwu"); if (!box) return out;
      const load = async () => { try { const j = await Cloud.call("admin/userwallet", {uid: id}); const tot = Object.values(j.wallets).reduce((x, y) => x + y, 0);
        box.innerHTML = `${secH(I("wallet", 18), "Real wallet (server)", "realfin")}${kv("Total", f2(tot) + " USDT")}${Object.entries(j.wallets).filter(([, v]) => v).map(([k, v]) => kv(X.wname ? X.wname(k) : k, f2(v))).join("")}${kv("Deposit address", j.addr ? `<span class="mono">${esc(j.addr)}</span>` : "Not created yet")}
          <div class="a2-g2">${field("Amount (+ credit / - debit)", "rwca", "", {step: "any"})}${field("Note", "rwcn", "", {type: "text", ph: "Reason"})}</div><button class="a2-b pri" id="rwcg">Apply to Spot</button>
          <div class="a2-lbl" style="margin-top:10px">Ledger (last 100)</div>${j.ledger.length ? j.ledger.map(x => X.actRow("wallet", `${x.amt > 0 ? "+" : ""}${f2(x.amt)} · ${esc(x.w)}`, `${esc(x.kind)}${x.note ? " · " + esc(x.note) : ""}`, tstr(x.t))).join("") : `<p class="a2-hint">No entries yet.</p>`}`;
        /* v8.6.1 one request id per form: a double tap or a retry of the same credit is applied only once (server checks it) */
        const rid = "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 10); let busy = false;
        box.querySelector("#rwcg").onclick = async ev => { if (busy) return; const v = +box.querySelector("#rwca").value; if (!v) return toast("Enter an amount", "bad");
          if (!await U.confirmBox("Change Real balance?", `${v > 0 ? "+" : ""}${f2(v)} USDT to Spot. This is real money and is saved in the ledger.`, "Apply", v < 0)) return;
          busy = true; ev.target.disabled = true;
          try { await Cloud.call("admin/credit", {uid: id, w: "spot", amount: v, note: box.querySelector("#rwcn").value.trim() || "Admin adjustment", rid}); toast("Applied", "ok"); load(); } catch (e) { if (!e.cancel) toast(e.message, "bad"); busy = false; ev.target.disabled = false; } };
      } catch (e) { box.innerHTML = `<p class="a2-hint">${esc(e.message || "Could not load Real wallet")}</p>`; } };
      load(); return out; };
    return p;
  };
});
})();
