/* v7.8 Real account on the server (Cloud on + Real mode). The server holds the Real balances (ledger in D1); this device only shows them.
   - Wallet balances come from the server on every sync (Cloud.real); local balance changes in Real are ignored.
   - Transfer between wallets, Deposit (own USDT address, BEP20 / ERC20, credited automatically) and Withdraw (held, admin pays) go to the server.
   - Products that do not run on the server yet are closed in Real ("Coming soon") and stay fully usable in Demo.
   - Admin: #/admin/realfin (deposits, withdrawals to pay, xpub, manual credit) and a Real wallet card on the user page. */
(function(){
const {esc, ic, store, toast, bus} = U;
window.RW_LIVE = window.RW_LIVE || new Set();   /* server modules add the product names they run (js/srv-*.js) */
const RC = () => !!(window.Cloud && Cloud.on && window.ACCT && ACCT.isReal() && Cloud.token && Cloud.token());
const f2 = v => (Math.round((+v || 0) * 100) / 100).toLocaleString("en-US", {minimumFractionDigits: 2, maximumFractionDigits: 2});
const W = ["spot", "funding", "futures", "binary", "options", "earn", "games", "predict", "cfd"];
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
  apitrade: "API Trade", cfd: "CFD Trade", bots: "Trading bots", auto: "Auto trading", rewards: "Rewards"};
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

/* ---------- Deposit ---------- */
let ST = null;
async function state(){ ST = await Cloud.call("wallet/state", {}); applyReal(ST.wallets); return ST; }
const hd = t => `<header class="px-hd"><button class="icon-btn" data-back aria-label="Back">${ic("back", 20)}</button><h1>${esc(t)}</h1><span style="width:40px"></span></header>`;
const stat = s => ({credited: ["Credited", "up"], below_min: ["Below minimum", "down"], pending: ["Processing", ""], paid: ["Sent", "up"], rejected: ["Rejected · refunded", "down"]}[s] || [s, ""]);
function depPage(){
  const html = `<div class="px-page rw">${hd("Deposit USDT")}<div id="rwd"><p class="rw-mut">Loading...</p></div></div>`;
  return {title: "Deposit", html, async mount(r){
    const box = r.querySelector("#rwd");
    try {
      const s = await state(), ch = s.cfg.chains;
      if (!s.cfg.ready || !ch.length){ box.innerHTML = `<div class="rw-card"><p>Deposits are not open yet. Please check back soon.</p></div>`; return; }
      const a = await Cloud.call("wallet/address", {});
      let cur = ch[0].k;
      const draw = () => {
        const c = ch.find(x => x.k === cur);
        box.innerHTML = `<div class="rw-tabs">${ch.map(x => `<button class="${x.k === cur ? "on" : ""}" data-net="${x.k}">${esc(x.net)}</button>`).join("")}</div>
          <div class="rw-card rw-c"><div class="px-qr" id="rwqr"></div><div class="rw-lbl">Your USDT deposit address (${esc(c.net)})</div><div class="rw-addr mono" id="rwa">${esc(a.addr)}</div>
          <button class="btn btn-primary btn-block" data-copy>${ic("copy", 16)} Copy address</button></div>
          <div class="rw-card"><div class="px-kv"><span>Coin</span><b>USDT only</b></div><div class="px-kv"><span>Network</span><b>${esc(c.name)}</b></div>
          <div class="px-kv"><span>Minimum deposit</span><b>${f2(s.cfg.minDep)} USDT</b></div><div class="px-kv"><span>Credited after</span><b>${c.conf} confirmations (~${Math.max(1, Math.round(c.conf * (c.k === "eth" ? 12 : 3) / 60) + c.minutes)} min)</b></div><div class="px-kv"><span>Deposit to</span><b>Spot wallet</b></div></div>
          <div class="rw-warn">${ic("info", 16)}<span>Send only <b>USDT</b> on <b>${esc(c.net)}</b> to this address. Other coins or networks are lost and cannot be recovered. Below the minimum is not credited.</span></div>
          <div class="rw-h">Recent deposits</div>${s.deposits.length ? s.deposits.map(d => { const [l, k] = stat(d.status); return `<div class="rw-row"><div><b>+${f2(d.amt)} USDT</b><small>${esc((ch.find(x => x.k === d.chain) || {net: d.chain}).net)} · ${tstr(d.t)}</small></div><span class="${k}">${l}</span></div>`; }).join("") : `<p class="rw-mut">No deposits yet.</p>`}`;
        try { const qr = window.qrcode(0, "M"); qr.addData(a.addr); qr.make(); box.querySelector("#rwqr").innerHTML = qr.createSvgTag({cellSize: 5, margin: 0, scalable: true}); } catch {}
        box.querySelector("[data-copy]").onclick = () => U.copyText ? U.copyText(a.addr, "Address copied") : navigator.clipboard.writeText(a.addr);
        box.querySelectorAll("[data-net]").forEach(b => b.onclick = () => { cur = b.dataset.net; draw(); });
      };
      draw();
    } catch (e) { box.innerHTML = `<div class="rw-card"><p>${esc(e.message || "Could not load. Check your connection.")}</p></div>`; }
  }};
}

/* ---------- Withdraw ---------- */
function wdPage(){
  const html = `<div class="px-page rw">${hd("Withdraw USDT")}<div id="rww"><p class="rw-mut">Loading...</p></div></div>`;
  return {title: "Withdraw", html, async mount(r){
    const box = r.querySelector("#rww");
    const render = async () => {
      let s; try { s = await state(); } catch (e) { box.innerHTML = `<div class="rw-card"><p>${esc(e.message || "Could not load.")}</p></div>`; return; }
      const ch = s.cfg.chains; if (!ch.length){ box.innerHTML = `<div class="rw-card"><p>Withdrawals are not open yet.</p></div>`; return; }
      let cur = ch[0].k;
      const fee = () => (ch.find(x => x.k === cur) || {}).fee || 0;
      box.innerHTML = `<div class="rw-tabs">${ch.map(x => `<button class="${x.k === cur ? "on" : ""}" data-net="${x.k}">${esc(x.net)}</button>`).join("")}</div>
        <div class="rw-card"><label class="rw-f"><span>Address (${esc(ch[0].net)} / 0x...)</span><input id="rwad" class="mono" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="0x..."></label>
        <label class="rw-f"><span>Amount (USDT)</span><div class="rw-in"><input id="rwam" type="number" inputmode="decimal" placeholder="Min ${f2(s.cfg.minWd)}"><button type="button" data-max>Max</button></div></label>
        <div class="px-kv"><span>Available (Spot)</span><b>${f2(s.wallets.spot)} USDT</b></div><div class="px-kv"><span>Network fee</span><b id="rwfe">${f2(fee())} USDT</b></div><div class="px-kv"><span>You receive</span><b id="rwrc">0.00 USDT</b></div>
        <div class="rw-err" id="rwer" role="alert"></div><button class="btn btn-primary btn-block" data-go>Withdraw</button>
        <p class="rw-mut">Withdrawals are checked and sent by our team, usually within 24 hours. The amount plus fee is held from your Spot wallet; if a request is rejected it is returned.</p></div>
        <div class="rw-h">Recent withdrawals</div>${s.withdrawals.length ? s.withdrawals.map(w => { const [l, k] = stat(w.status); return `<div class="rw-row"><div><b>-${f2(w.amt)} USDT</b><small>${esc(w.addr.slice(0, 8))}…${esc(w.addr.slice(-4))} · ${tstr(w.t)}${w.tx ? " · Tx " + esc(w.tx.slice(0, 10)) + "…" : ""}</small></div><span class="${k}">${l}</span></div>`; }).join("") : `<p class="rw-mut">No withdrawals yet.</p>`}`;
      const q = x => box.querySelector(x), upd = () => { const a = +q("#rwam").value || 0; q("#rwfe").textContent = f2(fee()) + " USDT"; q("#rwrc").textContent = f2(Math.max(0, a)) + " USDT"; };
      box.querySelectorAll("[data-net]").forEach(b => b.onclick = () => { cur = b.dataset.net; box.querySelectorAll("[data-net]").forEach(x => x.classList.toggle("on", x === b)); upd(); });
      q("#rwam").oninput = upd; q("[data-max]").onclick = () => { q("#rwam").value = Math.max(0, Math.floor((s.wallets.spot - fee()) * 100) / 100); upd(); };
      q("[data-go]").onclick = async () => {
        const addr = q("#rwad").value.trim(), a = Math.floor((+q("#rwam").value || 0) * 100) / 100, er = q("#rwer"); er.textContent = "";
        if (!/^0x[0-9a-fA-F]{40}$/.test(addr)) return (er.textContent = "Enter a valid address (0x + 40 characters)");
        if (!(a >= s.cfg.minWd)) return (er.textContent = `Minimum withdrawal is ${f2(s.cfg.minWd)} USDT`);
        if (a + fee() > s.wallets.spot + 1e-9) return (er.textContent = "Not enough USDT in your Spot wallet (amount + fee)");
        if (!await U.confirmBox("Confirm withdrawal", `${f2(a)} USDT to ${addr.slice(0, 10)}…${addr.slice(-6)} on ${(ch.find(x => x.k === cur) || {}).net}. Fee ${f2(fee())} USDT. Double-check the address: crypto sent to a wrong address cannot be recovered.`, "Withdraw")) return;
        const b = q("[data-go]"); b.disabled = true;
        try { const j = await Cloud.call("wallet/withdraw", {chain: cur, addr, amount: a}); applyReal(j.wallets); toast("Withdrawal requested", "ok"); render(); }
        catch (e) { er.textContent = e.message || "Request failed"; b.disabled = false; }
      };
      upd();
    };
    render();
  }};
}

function wire(){
  gate();
  const dep = Pages.deposit, wd = Pages.withdraw;
  if (dep && !dep.__rw){ const g = function(...a){ return RC() ? depPage() : dep.apply(this, a); }; g.__rw = true; Pages.deposit = g; }
  if (wd && !wd.__rw){ const g = function(...a){ return RC() ? wdPage() : wd.apply(this, a); }; g.__rw = true; Pages.withdraw = g; }
}
wire();
addEventListener("load", wire);

/* ---------- admin: Real money screen + Real wallet on the user page ---------- */
const X = window.Admin2;
if (X && X.V){
  const {V, I, card, secH, kv, field, empty, n2} = X;
  X.TIPS.realfin = ["Real money (server)", "<p>Real balances live on the server. Deposits to each user's own address are found and credited automatically every minute. Withdrawals are held from the user's Spot wallet; send the USDT from your own wallet, then tap <b>Mark paid</b> (add the transaction hash). <b>Reject</b> returns the money to the user.</p><p>The server only needs your <b>xpub</b> (public key) to create addresses. Your seed phrase never leaves your HD Wallet screen.</p>"];
  V.realfin = () => {
    const html = `<div id="rwa1"><p class="a2-hint">Loading...</p></div>`;
    return {title: "Real money", noMode: true, layout: "c2", html, async mount(r){
      const box = r.querySelector("#rwa1");
      const load = async () => {
        let d, h; try { [d, h] = await Promise.all([Cloud.call("admin/realfin", {}), Cloud.call("admin/hdw", {})]); } catch (e) { box.innerHTML = empty(esc(e.message || "Could not load")); return; }
        const tot = Object.values(d.totals).reduce((a, b) => a + b, 0), pend = d.withdrawals.filter(w => w.status === "pending");
        const wrow = w => `<div class="rw-arow"><div><b>${esc(w.name || w.uid)}</b> · ${f2(w.amt)} USDT <small>(fee ${f2(w.fee)})</small><small class="mono">${esc(w.chain.toUpperCase())} → ${esc(w.addr)}</small><small>${tstr(w.t)} · ${esc(w.status)}${w.tx ? " · " + esc(w.tx.slice(0, 14)) + "…" : ""}</small></div>${w.status === "pending" ? `<div class="a2-btns col"><button class="a2-b pri sm" data-pay="${esc(w.id)}">Mark paid</button><button class="a2-b dng sm" data-rej="${esc(w.id)}">Reject</button></div>` : ""}</div>`;
        box.innerHTML = card(secH(I("wallet", 18), "Real money on the server", "realfin"), `${kv("Total user balances", f2(tot) + " USDT")}${kv("Withdrawals to pay", String(pend.length))}${kv("Deposit addresses", String(h.addresses))}${(h.scan || []).map(x => kv("Last block checked · " + x.chain.toUpperCase(), String(x.last) + " (" + tstr(x.t) + ")")).join("")}`) +
          card(secH(I("key", 18), "Deposit setup", null), `${kv("xpub", h.hasXpub ? `<span class="mono">${esc(h.cfg.xpub)}</span>` : "Not set")}${h.hasXpub ? "" : field("xpub (from HD Wallet, m/44'/60'/0')", "rwxp", "", {type: "text", ph: "xpub..."})}
            <div class="a2-g2">${field("Min deposit (USDT)", "rwmd", h.cfg.minDep, {step: "any", min: 1})}${field("Min withdrawal (USDT)", "rwmw", h.cfg.minWd, {step: "any", min: 1})}${field("BEP20 fee (USDT)", "rwfb", h.cfg.fee.bsc, {step: "any", min: 0})}${field("ERC20 fee (USDT)", "rwfe2", h.cfg.fee.eth, {step: "any", min: 0})}</div>
            <label class="a2-f"><span><input type="checkbox" id="rwcb" ${h.cfg.chains.bsc ? "checked" : ""}> BEP20 (BNB Smart Chain)</span></label><label class="a2-f"><span><input type="checkbox" id="rwce" ${h.cfg.chains.eth ? "checked" : ""}> ERC20 (Ethereum)</span></label>
            <button class="a2-b pri" id="rwsv">Save</button>`) +
          card(secH(I("out", 18), "Withdrawals", null), d.withdrawals.length ? d.withdrawals.map(wrow).join("") : empty("No withdrawals yet.")) +
          card(secH(I("fin", 18), "Deposits", null), d.deposits.length ? d.deposits.map(x => `<div class="rw-arow"><div><b>${esc(x.name || x.uid)}</b> · +${f2(x.amt)} USDT <small>${esc(x.chain.toUpperCase())} · ${esc(x.status)} · ${tstr(x.t)}</small><small class="mono">${esc(String(x.tx || "").slice(0, 22))}…</small></div></div>`).join("") : empty("No deposits yet."));
        const q = x => box.querySelector(x);
        q("#rwsv").onclick = async () => { const body = {set: true, minDep: +q("#rwmd").value, minWd: +q("#rwmw").value, fee: {bsc: +q("#rwfb").value, eth: +q("#rwfe2").value}, chains: {bsc: q("#rwcb").checked, eth: q("#rwce").checked}};
          const xp = q("#rwxp"); if (xp && xp.value.trim()) body.xpub = xp.value.trim();
          try { await Cloud.call("admin/hdw", body); toast("Saved", "ok"); load(); } catch (e) { toast(e.message || "Save failed", "bad"); } };
        box.querySelectorAll("[data-pay]").forEach(b => b.onclick = () => U.sheet("Mark withdrawal paid", `<div class="a2-sh"><p class="a2-hint">Send the USDT from your own wallet first, then paste the transaction hash (optional).</p>${field("Transaction hash", "rwtx", "", {type: "text", ph: "0x..."})}<button class="a2-b pri" id="rwok">Mark paid</button></div>`, el => {
          el.querySelector("#rwok").onclick = async () => { try { await Cloud.call("admin/withdraw", {id: b.dataset.pay, ok: true, tx: el.querySelector("#rwtx").value.trim()}); U.closeLayer(); toast("Marked paid", "ok"); load(); } catch (e) { toast(e.message, "bad"); } }; }));
        box.querySelectorAll("[data-rej]").forEach(b => b.onclick = () => U.sheet("Reject withdrawal", `<div class="a2-sh">${field("Reason (shown to the user)", "rwrs", "", {type: "text", ph: "e.g. Address check failed"})}<button class="a2-b dng" id="rwno">Reject and refund</button></div>`, el => {
          el.querySelector("#rwno").onclick = async () => { try { await Cloud.call("admin/withdraw", {id: b.dataset.rej, ok: false, reason: el.querySelector("#rwrs").value.trim()}); U.closeLayer(); toast("Rejected and refunded", "ok"); load(); } catch (e) { toast(e.message, "bad"); } }; }));
      };
      load();
    }};
  };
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
        box.querySelector("#rwcg").onclick = async () => { const v = +box.querySelector("#rwca").value; if (!v) return toast("Enter an amount", "bad");
          if (!await U.confirmBox("Change Real balance?", `${v > 0 ? "+" : ""}${f2(v)} USDT to Spot. This is real money and is saved in the ledger.`, "Apply", v < 0)) return;
          try { await Cloud.call("admin/credit", {uid: id, w: "spot", amount: v, note: box.querySelector("#rwcn").value.trim() || "Admin adjustment"}); toast("Applied", "ok"); load(); } catch (e) { toast(e.message, "bad"); } };
      } catch (e) { box.innerHTML = `<p class="a2-hint">${esc(e.message || "Could not load Real wallet")}</p>`; } };
      load(); return out; };
    return p;
  };
}
})();
