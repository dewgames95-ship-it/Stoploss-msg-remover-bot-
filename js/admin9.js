/* ===== v8.9.3 admin part 9 (admin-only bundle): API Trade pages
   My Accounts (your own exchange accounts: switch, details, transfer, withdraw, whitelist, allowlist), User API accounts, Signal channels,
   Telegram bot (link, alerts), Sign-ins (IP / country), App errors. Uses the helpers + tab strip from js/admin8.js (X.at).
   Server: backend/eng_apitrade.js, backend/eng_atbot.js, admin/logs. Registers through onAdmin (js/admload.js). */
(function(){
const reg = fn => { if (typeof window.onAdmin === "function") window.onAdmin(fn); else if (window.Admin2) fn(window.Admin2); };
reg(X => {
if (!X || !X.V || !X.at || !window.U || !(window.Cloud && Cloud.on)) return;
const {I, esc, card, secH, field, tog, empty, pill, dtable, bindSort, ago} = X;
const {call, f2, tfmt, EXN, stPill, okPill, ask, exLogo, copyTxt, userOf, page, toast} = X.at;
const NETS = ["BEP20", "TRC20", "ERC20", "ARBITRUM", "OPTIMISM", "MATIC", "SOL"];
const WALLETS = [["futures", "Futures"], ["spot", "Spot"], ["funding", "Funding"]];
const num = v => (+v || 0);
const sgn = v => (num(v) >= 0 ? "+" : "-") + f2(Math.abs(num(v)));
const pc = v => `<span class="${num(v) >= 0 ? "up" : "down"}">${sgn(v)}</span>`;
const short = a => { a = String(a || ""); return a.length > 20 ? a.slice(0, 9) + "…" + a.slice(-7) : a; };
const emailOf = (uid, em) => esc(em || (userOf(uid) || {}).email || String(uid || "").slice(0, 10));
const userLink = (uid, em) => uid ? `<a class="a8-mono" href="#/admin/user/${esc(uid)}">${emailOf(uid, em)}</a>` : esc(em || "");

try {
  if (!document.getElementById("a9-css")){
    const st = document.createElement("style"); st.id = "a9-css";
    st.textContent = `.a9-ac{padding:12px 0;border-bottom:1px solid var(--line)}.a9-ac:last-child{border-bottom:0}
.a9-top{display:flex;gap:10px;align-items:flex-start}.a9-top .a8-m{flex:1 1 auto}
.a9-sw .a2-sw i{display:block;width:44px;height:26px}.a9-sw{padding:0!important;gap:0!important;flex:none;align-items:center;flex-direction:column;font-size:10.5px;color:var(--muted)}.a9-sw>span{display:block;margin-top:4px;font-weight:600}
.a9-ac .a8-act{margin-top:10px}.a9-ac .a8-act .a2-b{height:34px;padding:0 10px;font-size:12px}
.a9-ex{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-bottom:6px}
.a9-exo{display:flex;align-items:center;gap:8px;padding:8px;border-radius:10px;background:var(--input);border:1px solid transparent;min-width:0;text-align:left;color:var(--text);font-size:13px;font-weight:600;position:relative}
.a9-exo.on{border-color:var(--a2);box-shadow:0 0 0 1px var(--a2) inset}.a9-exo span.n{min-width:0;display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.a9-exo em{font-style:normal;font-size:9.5px;font-weight:700;padding:2px 5px;border-radius:5px;background:var(--a2-soft);color:var(--a2);position:absolute;top:-7px;right:8px;white-space:nowrap;background:var(--card-g2,var(--input))}
.a9-h{font-size:11.5px;font-weight:700;color:var(--muted);margin:12px 0 6px;letter-spacing:.3px;text-transform:uppercase}
.a9-more{background:none;color:var(--a2);font-weight:600;font-size:13px;padding:6px 0}
.a9-eq{display:flex;flex-wrap:wrap;gap:8px}.a9-eq>div{flex:1 1 90px;padding:10px;border-radius:10px;background:var(--input);min-width:0}.a9-eq small{display:block;font-size:11px;color:var(--muted)}.a9-eq b{font-size:15px}
.a9-sc{max-width:100%;overflow-x:auto;-webkit-overflow-scrolling:touch}.a9-t{width:100%;border-collapse:collapse;font-size:12.5px}.a9-t th{text-align:left;color:var(--muted);font-weight:600;font-size:11px;padding:4px 8px 4px 0;white-space:nowrap}.a9-t td{padding:6px 8px 6px 0;border-top:1px solid var(--line);white-space:nowrap}.a9-t td.r,.a9-t th.r{text-align:right}
.a9-cp{display:flex;justify-content:space-between;gap:8px;padding:8px 0;border-top:1px solid var(--line);font-size:12.5px}.a9-cp small{display:block;color:var(--muted);font-size:11px}.a9-cp>div{min-width:0}.a9-cp>div:last-child{text-align:right;flex:none}
.a9-ch{display:flex;gap:10px;align-items:center;padding:10px 0;border-bottom:1px solid var(--line);flex-wrap:wrap}.a9-ch:last-child{border-bottom:0}
.a9-av{position:relative;flex:none;width:44px;height:44px;border-radius:50%;background:var(--input);border:1px solid var(--line);display:grid;place-items:center;overflow:hidden;font-weight:700;color:var(--text-2)}.a9-av img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.a9-chm{flex:1 1 150px;min-width:0}.a9-chm input{width:100%;height:36px;padding:0 10px;background:var(--input);border:1px solid transparent;border-radius:8px;color:var(--text);font:inherit;font-size:13px;font-weight:600}.a9-chm small{display:block;margin-top:3px;font-size:11px;color:var(--muted);overflow-wrap:anywhere}
.a9-st{flex:1 1 100%;display:flex;flex-wrap:wrap;gap:4px 8px;align-items:center;font-size:12px;color:var(--text-2)}.a9-st b{font-weight:600}.a9-hd{display:flex;gap:10px;align-items:center;margin-bottom:8px}.a9-hd .a9-chm{flex:1}.a9-ta{width:100%;min-height:64px;padding:8px 10px;background:var(--input);border:1px solid transparent;border-radius:8px;color:var(--text);font:inherit;font-size:13px;resize:vertical;box-sizing:border-box}
.a9-ep .a2-sw i{display:block;width:44px;height:26px}
.a9-add{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:10px}.a9-add input{min-width:0;height:40px;padding:0 10px;background:var(--input);border:1px solid transparent;border-radius:8px;color:var(--text);font:inherit;font-size:13px}.a9-add .a2-btns{grid-column:1/-1;margin-top:0}
.a9-code{font-size:26px;font-weight:800;letter-spacing:4px;text-align:center;padding:12px;border-radius:12px;background:var(--input);margin:8px 0;font-family:ui-monospace,Menlo,monospace}
.a9-big{display:flex;align-items:center;justify-content:center;gap:8px;height:50px;border-radius:12px;background:var(--a2);color:#fff;font-weight:700;font-size:15px;text-decoration:none;width:100%}
.a9-sum{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-bottom:10px}.a9-sum>div{padding:10px;border-radius:10px;background:var(--input);min-width:0}.a9-sum b{display:block;font-size:18px}.a9-sum small{font-size:11px;color:var(--muted)}
.a9-fl{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px}.a9-fl .a2-chip{min-height:36px;padding:0 14px;flex-direction:row}.a9-fl .a2-chip.on{background:var(--a2-soft);color:var(--a2)}
.a9-fl input{flex:1 1 160px;min-width:0;height:38px;padding:0 12px;background:var(--input);border:1px solid transparent;border-radius:8px;color:var(--text);font:inherit;font-size:13px}
.a9-si{display:flex;gap:10px;padding:10px 0;border-bottom:1px solid var(--line);align-items:flex-start}.a9-si:last-child{border-bottom:0}
.a9-fg{flex:none;width:42px;text-align:center;font-size:24px;line-height:1.1}.a9-fg small{display:block;font-size:10.5px;font-weight:700;color:var(--muted)}
.a9-sm{flex:1;min-width:0}.a9-sm b{display:block;font-size:13px;overflow-wrap:anywhere}.a9-sm small{display:block;font-size:11.5px;color:var(--muted);margin-top:2px;overflow-wrap:anywhere}
.a9-ip{display:inline-flex;align-items:center;gap:4px;background:none;color:var(--text-2);font-family:ui-monospace,Menlo,monospace;font-size:11.5px;padding:2px 0;max-width:100%;overflow-wrap:anywhere;text-align:left}
.a9-er{padding:10px 0;border-bottom:1px solid var(--line)}.a9-er:last-child{border-bottom:0}.a9-er b{display:block;font-size:13px;overflow-wrap:anywhere}.a9-er small{display:block;font-size:11.5px;color:var(--muted);margin-top:3px;overflow-wrap:anywhere;line-height:1.5}
.a9-fine{font-size:12px;color:var(--text-2);line-height:1.6;margin:0;padding-left:18px}.a9-fine li{margin-bottom:4px}.a9-cmd{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}.a9-cmd code{padding:3px 8px;border-radius:6px;background:var(--input);font-size:12px}
.a9-wh{display:flex;gap:10px;align-items:center;padding:8px 0;border-top:1px solid var(--line);font-size:12.5px;min-width:0}.a9-wh>div{min-width:0;flex:1}.a9-wh small{display:block;color:var(--muted);font-size:11px}
@media(min-width:900px){.a9-ex{grid-template-columns:repeat(3,minmax(0,1fr))}.a9-ac .a8-act .a2-b{height:36px}}`;
    document.head.appendChild(st);
  }
} catch {}

/* ================= My Accounts ================= */
page("myaccounts", "My Accounts", "c1", () => ({
  html: card(secH(I("key", 18), "My accounts", null, `<button class="a2-b sm pri" id="a9cn" type="button">+ Connect account</button>`), `<div id="a9o"><p class="a2-hint a2-ld">Loading…</p></div>`)
    + card(secH(I("shield", 18), "Withdraw allowlist"), `<div id="a9w"><p class="a2-hint a2-ld">Loading…</p></div>`),
  mount(r){
    const q = s => r.querySelector(s);
    let accts = null, wl = [], exs = [];
    const L = () => (accts && accts.owner) || [];
    const err = (id, e) => { const b = q(id); if (b) b.innerHTML = empty(esc((e && e.message) || "Could not load")); };
    const wlOk = () => wl.filter(w => w.addr);

    /* ---- list ---- */
    const balChips = b => b ? `<div class="a8-bal"><i>Futures ${f2(b.futures)}</i><i>Spot ${f2(b.spot)}</i><i>Funding ${f2(b.funding)}</i></div>` : `<div class="a8-bal"><i>Balances not loaded</i></div>`;
    function drawList(){
      const l = L();
      q("#a9o").innerHTML = l.length ? l.map(a => `<div class="a9-ac" data-acct="${esc(a.id)}"><div class="a9-top">${exLogo(a.ex)}<div class="a8-m"><b>${esc(a.label || "Account")} · ${esc(a.exName || EXN[a.ex] || a.ex)}</b><small>${stPill(a.st)}${a.hold ? pill("On hold", "warn") : ""}${a.reason ? " " + esc(a.reason) : ""}</small>${balChips(a.bal)}</div>
        <div class="a2-tg a9-sw"><label class="a2-sw"><input type="checkbox" data-tg="${esc(a.id)}" ${a.paused ? "" : "checked"} aria-label="Copy trading on or off for ${esc(a.label || a.exName || "account")}"><i></i></label><span>${a.paused ? "OFF" : "ON"}</span></div></div>
        <div class="a8-act"><button class="a2-b" data-do="det" data-id="${esc(a.id)}" type="button">Details</button><button class="a2-b" data-do="rc" data-id="${esc(a.id)}" type="button">Recheck</button><button class="a2-b" data-do="tr" data-id="${esc(a.id)}" type="button">Transfer</button><button class="a2-b" data-do="wd" data-id="${esc(a.id)}" type="button">Withdraw</button><button class="a2-b" data-do="wl" data-id="${esc(a.id)}" type="button">Whitelist</button><button class="a2-b dng" data-do="rm" data-id="${esc(a.id)}" type="button">Remove</button></div></div>`).join("")
        : empty("No accounts connected yet.", "+ Connect account", 'data-a9cn');
      q("#a9o").querySelectorAll("[data-a9cn]").forEach(b => b.onclick = connect);
      q("#a9o").querySelectorAll("[data-tg]").forEach(c => c.onchange = async () => {
        c.disabled = true;
        try { await call("admin/apitrade/toggle", {acct: c.dataset.tg, on: c.checked ? 1 : 0}); const a = l.find(x => x.id === c.dataset.tg); if (a) a.paused = !c.checked; toast(c.checked ? "Copy trading ON" : "Copy trading OFF", "ok"); drawList(); }
        catch (x) { c.checked = !c.checked; toast(x.message, "bad"); c.disabled = false; }
      });
      q("#a9o").querySelectorAll("[data-do]").forEach(b => b.onclick = () => act(b, l.find(x => x.id === b.dataset.id)));
    }
    async function act(b, a){
      if (!a) return;
      const k = b.dataset.do;
      if (k === "det") return details(a);
      if (k === "tr") return transfer(a);
      if (k === "wd") return withdraw(a);
      if (k === "wl") return wlSheet(a);
      if (k === "rc"){
        b.disabled = true; const t0 = b.textContent; b.textContent = "Checking…";
        try { const j = await call("admin/apitrade/recheck", {acct: a.id}); toast(j.ok ? "Account is working" : "Missing: " + ((j.miss || []).map(m => m.label || m.k).join(", ") || "permissions"), j.ok ? "ok" : "bad"); load(); }
        catch (x) { toast(x.message, "bad"); b.disabled = false; b.textContent = t0; }
        return;
      }
      if (k === "rm"){
        if (!await ask("Remove account?", "The saved API key is deleted from the server. Open positions on the exchange are not closed.", "Remove", true)) return;
        try { await call("admin/apitrade/remove", {acct: a.id}); toast("Account removed", "ok"); load(); } catch (x) { toast(x.message, "bad"); }
      }
    }

    /* ---- details ---- */
    const COPY_GROUPS = [["open", "Open"], ["partial", "Partly closed"], ["closed", "Closed"], ["cancelled", "Cancelled"], ["detached", "Detached"]];
    const copyKind = c => c.st === 0 ? ((c.events || []).some(e => e && e.k === "partial") ? "partial" : "open") : c.st === 1 ? "closed" : c.st === 2 ? "cancelled" : "detached";
    function details(a){
      U.sheet(`${a.label || "Account"} · ${a.exName || a.ex}`, `<div class="a2-sh" id="a9d"><p class="a2-hint a2-ld">Loading from the exchange…</p></div>`, async el => {
        const box = el.querySelector("#a9d");
        try {
          const j = await call("admin/apitrade/detail", {acct: a.id}), d = j.detail || {}, bal = d.bal || (j.acct && j.acct.bal) || a.bal || {};
          const pos = d.positions || [], assets = d.assets || [], tr = d.trades || [], cps = j.copies || [], errs = d.errors || [];
          const side = s => /long|buy/i.test(s || "") ? "up" : "down";
          box.innerHTML = `<div class="a8-chips">${stPill((j.acct || a).st)}${pill((j.acct || a).paused ? "Copy OFF" : "Copy ON", (j.acct || a).paused ? "mute" : "ok")}</div>
            <div class="a9-eq"><div><small>Equity</small><b>${f2(d.equity)}</b></div><div><small>Futures</small><b>${f2(bal.futures)}</b></div><div><small>Spot</small><b>${f2(bal.spot)}</b></div><div><small>Funding</small><b>${f2(bal.funding)}</b></div></div>
            ${errs.length ? `<p class="a2-hint" style="color:var(--down)">${errs.map(e => esc(e)).join("<br>")}</p>` : ""}
            <p class="a9-h">Assets</p>${assets.length ? `<div class="a9-sc"><table class="a9-t"><thead><tr><th>Coin</th><th class="r">Total</th><th class="r">Free</th><th>Wallet</th></tr></thead><tbody>${assets.map(x => `<tr><td><b>${esc(x.coin)}</b></td><td class="r">${f2(x.total)}</td><td class="r">${f2(x.free)}</td><td>${esc(x.wallet || "")}</td></tr>`).join("")}</tbody></table></div>` : `<p class="a2-hint">No assets.</p>`}
            <p class="a9-h">Open positions (${pos.length})</p>${pos.length ? `<div class="a9-sc"><table class="a9-t"><thead><tr><th>Symbol</th><th>Side</th><th class="r">Size</th><th class="r">Entry</th><th class="r">Mark</th><th class="r">PnL</th><th class="r">Lev</th><th class="r">Liq</th></tr></thead><tbody>${pos.map(p => `<tr><td><b>${esc(p.symbol)}</b></td><td class="${side(p.side)}">${esc(String(p.side || "").toUpperCase())}</td><td class="r">${esc(p.contracts)}</td><td class="r">${esc(p.entry)}</td><td class="r">${esc(p.mark)}</td><td class="r">${pc(p.pnl)}</td><td class="r">${esc(p.lev || "")}x</td><td class="r">${esc(p.liq || "–")}</td></tr>`).join("")}</tbody></table></div>` : `<p class="a2-hint">No open positions.</p>`}
            <p class="a9-h">Recent exchange trades / income</p>${tr.length ? tr.slice(0, 30).map(t => `<div class="a9-cp"><div><b class="${side(t.side)}">${esc(t.symbol)} ${esc(String(t.side || "").toUpperCase())}</b><small>${esc(t.qty)} @ ${esc(t.price)}${t.fee ? " · fee " + esc(t.fee) : ""} · ${esc(tfmt(t.t))}</small></div><div>${t.pnl != null ? pc(t.pnl) : ""}</div></div>`).join("") : `<p class="a2-hint">Nothing yet.</p>`}
            <p class="a9-h">Copied signals (${cps.length})</p>${cps.length ? COPY_GROUPS.map(([g, lb]) => { const l = cps.filter(c => copyKind(c) === g); return l.length ? `<p class="a2-hint"><b>${lb} (${l.length})</b></p>` + l.map(c => `<div class="a9-cp"><div><b class="${side(c.side)}">${esc(c.symbol || c.sym || "")} ${esc(String(c.side || "").toUpperCase())}${c.lev ? " " + esc(c.lev) + "x" : ""}</b><small>Entry ${esc(c.entry ?? "–")}${c.exit != null ? " · Exit " + esc(c.exit) : ""}${c.t ? " · " + esc(tfmt(c.t)) : ""}</small></div><div>${c.pnl != null && g !== "open" ? pc(c.pnl) : (c.pnl != null ? pc(c.pnl) : "")}</div></div>`).join("") : ""; }).join("") : `<p class="a2-hint">No copied signals yet. This list is kept whether copy trading is ON or OFF.</p>`}`;
        } catch (x) { box.innerHTML = `<p class="a2-hint" style="color:var(--down)">${esc(x.message || "Could not load")}</p>`; }
      });
    }

    /* ---- transfer / withdraw / whitelist ---- */
    function transfer(a){
      const opt = (id, v) => `<select id="${id}" class="a8-sel">${WALLETS.map(([k, n]) => `<option value="${k}"${k === v ? " selected" : ""}>${n}</option>`).join("")}</select>`;
      U.sheet("Transfer", `<div class="a2-sh"><p class="a2-hint">Between wallets of ${esc(a.label || "Account")} (${esc(a.exName || a.ex)}). Asks your Fund Password.</p>
        <div class="a2-g2"><label class="a2-f"><span>From</span>${opt("a9f", "funding")}</label><label class="a2-f"><span>To</span>${opt("a9t", "futures")}</label></div>
        <div class="a2-g2"><label class="a2-f"><span>Coin</span><input id="a9c" type="text" value="USDT" autocomplete="off"></label>${field("Amount", "a9m", "", {step: "any", min: 0})}</div>
        <div class="a2-btns"><button class="a2-b pri" id="a9go" type="button">Transfer</button></div></div>`, el => {
        const e$ = s => el.querySelector(s);
        e$("#a9go").onclick = async () => {
          const from = e$("#a9f").value, to = e$("#a9t").value, coin = e$("#a9c").value.trim().toUpperCase(), amount = +e$("#a9m").value;
          if (from === to) return toast("Choose two different wallets", "bad");
          if (!coin) return toast("Enter the coin", "bad");
          if (!(amount > 0)) return toast("Enter an amount", "bad");
          const b = e$("#a9go"); b.disabled = true;
          try { await call("admin/apitrade/transfer", {acct: a.id, from, to, coin, amount}); toast("Transferred", "ok"); U.closeLayer(); load(); }
          catch (x) { toast(x.message, "bad"); b.disabled = false; }
        };
      });
    }
    function withdraw(a){
      if (!wlOk().length) return toast("Add and save an address in the allowlist first", "bad");
      const w0 = wlOk();
      U.sheet("Withdraw", `<div class="a2-sh"><p class="a2-hint">From ${esc(a.label || "Account")} (${esc(a.exName || a.ex)}). Only saved allowlist addresses can be chosen. Asks your Fund Password.</p>
        <label class="a2-f"><span>Address</span><select id="a9wa" class="a8-sel">${w0.map((w, i) => `<option value="${i}">${esc(w.note ? w.note + " · " : "")}${esc(w.network ? w.network + " · " : "")}${esc(short(w.addr))}</option>`).join("")}</select></label>
        <div class="a2-g2"><label class="a2-f"><span>Coin</span><input id="a9wc" type="text" autocomplete="off"></label><label class="a2-f"><span>Network</span><select id="a9wn" class="a8-sel">${NETS.map(n => `<option>${n}</option>`).join("")}</select></label></div>
        ${field("Amount", "a9wm", "", {step: "any", min: 0})}<div id="a9wr"></div>
        <div class="a2-btns"><button class="a2-b pri" id="a9wg" type="button">Withdraw</button></div></div>`, el => {
        const e$ = s => el.querySelector(s);
        const pick = () => { const w = w0[+e$("#a9wa").value] || {}; e$("#a9wc").value = w.coin || "USDT"; if (w.network && NETS.includes(w.network)) e$("#a9wn").value = w.network; };
        e$("#a9wa").onchange = pick; pick();
        e$("#a9wg").onclick = async () => {
          const w = w0[+e$("#a9wa").value], amount = +e$("#a9wm").value, network = e$("#a9wn").value, coin = e$("#a9wc").value.trim().toUpperCase() || "USDT";
          if (!w) return;
          if (!(amount > 0)) return toast("Enter an amount", "bad");
          if (!await ask("Confirm withdraw", `Send ${f2(amount)} ${coin} on ${network} to ${short(w.addr)}?`, "Withdraw", true)) return;
          const b = e$("#a9wg"); b.disabled = true;
          try { const j = await call("admin/apitrade/withdraw", {acct: a.id, coin, network, address: w.addr, amount}); toast("Withdraw sent", "ok");
            e$("#a9wr").innerHTML = `<p class="a2-hint">${pill("✅ Sent", "ok")} ${j.txid ? `Tx id: <span class="a8-mono">${esc(j.txid)}</span>` : ""}</p>`; b.textContent = "Done"; b.onclick = () => U.closeLayer(); b.disabled = false; }
          catch (x) { toast(x.message, "bad"); b.disabled = false; }
        };
      });
    }
    const wlList = l => l.map(x => `<div class="a9-wh"><div><b class="a8-mono">${esc(short(x.addr))}</b><small>${esc([x.coin, x.network, x.note].filter(Boolean).join(" · ") || "No details")}</small></div><button class="a2-b sm" data-cp="${esc(x.addr)}" type="button">${I("copy", 14)}</button></div>`).join("");
    function wlSheet(a){
      U.sheet("Exchange whitelist", `<div class="a2-sh" id="a9ws"><p class="a2-hint a2-ld">Reading the exchange…</p></div>`, async el => {
        const box = el.querySelector("#a9ws");
        const bind = () => box.querySelectorAll("[data-cp]").forEach(b => b.onclick = () => copyTxt(b.dataset.cp));
        try {
          const j = await call("admin/apitrade/wl", {acct: a.id}), l = j.addrs || [];
          if (j.supported === false){ box.innerHTML = `<p class="a2-hint">This exchange doesn't share its whitelist. Add addresses to your allowlist by hand.</p>`; return; }
          box.innerHTML = l.length ? `<p class="a2-hint">${l.length} address${l.length > 1 ? "es" : ""} on ${esc(a.exName || a.ex)}'s own withdraw whitelist.</p>${wlList(l)}<div class="a2-btns"><button class="a2-b pri" id="a9wi" type="button">Add these to my allowlist</button></div>` : `<p class="a2-hint">No whitelisted addresses found on this exchange.</p>`;
          bind();
          const bi = box.querySelector("#a9wi"); if (bi) bi.onclick = async () => { bi.disabled = true; try { await call("admin/apitrade/wl", {acct: a.id, import: true}); toast("Added to your allowlist", "ok"); await loadCfg(); bi.textContent = "Added"; } catch (x) { toast(x.message, "bad"); bi.disabled = false; } };
        } catch (x) { box.innerHTML = `<p class="a2-hint" style="color:var(--down)">${esc(x.message || "Could not read")}</p>`; }
      });
    }

    /* ---- connect ---- */
    function connect(){
      const list = exs.length ? exs : Object.keys(EXN).map((id, i) => ({id, name: EXN[id], tier: i < 2 ? "rec" : i < 5 ? "sup" : "other", pass: ["okx", "bitget", "kucoin"].includes(id)}));
      const opt = e => `<button type="button" class="a9-exo" data-ex="${esc(e.id)}" aria-pressed="false">${exLogo(e.id, 28)}<span class="n">${esc(e.name)}</span>${e.tier === "rec" ? "<em>Recommended</em>" : ""}</button>`;
      U.sheet("Connect account", `<div class="a2-sh"><p class="a2-hint">Your own account: full control, including withdraw. Use a key with an IP whitelist.</p>
        <p class="a9-h" style="margin-top:4px">Recommended</p><div class="a9-ex">${list.filter(e => e.tier === "rec").map(opt).join("")}</div>
        <p class="a9-h">Supported</p><div class="a9-ex">${list.filter(e => e.tier === "sup").map(opt).join("")}</div>
        <button class="a9-more" id="a9mo" type="button" aria-expanded="false">Others ▾</button><div class="a9-ex" id="a9ot" hidden>${list.filter(e => e.tier === "other").map(opt).join("")}</div>
        ${field("Label", "a9lb", "", {type: "text", ph: "e.g. Main"})}
        <label class="a2-f"><span>API key</span><input id="a9ky" type="text" autocomplete="off" spellcheck="false"></label>
        <label class="a2-f"><span>Secret</span><input id="a9sc" type="password" autocomplete="new-password" spellcheck="false"></label>
        <label class="a2-f" id="a9pf" hidden><span>Passphrase</span><input id="a9pp" type="password" autocomplete="new-password"></label>
        <div id="a9cr"></div><div class="a2-btns"><button class="a2-b pri" id="a9cg" type="button">Connect</button></div></div>`, el => {
        const e$ = s => el.querySelector(s);
        let ex = "binance";
        const sel = id => { ex = id; el.querySelectorAll("[data-ex]").forEach(b => { const on = b.dataset.ex === id; b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); }); const e = list.find(x => x.id === id) || {}; e$("#a9pf").hidden = !e.pass; };
        el.querySelectorAll("[data-ex]").forEach(b => b.onclick = () => sel(b.dataset.ex)); sel("binance");
        e$("#a9mo").onclick = () => { const o = e$("#a9ot"); o.hidden = !o.hidden; e$("#a9mo").setAttribute("aria-expanded", !o.hidden); e$("#a9mo").textContent = o.hidden ? "Others ▾" : "Others ▴"; };
        e$("#a9cg").onclick = async () => {
          const body = {ex, key: e$("#a9ky").value.trim(), secret: e$("#a9sc").value.trim(), label: e$("#a9lb").value.trim() || "Main", owner: 1};
          const pass = e$("#a9pp").value.trim(); if (pass) body.pass = pass;
          if (!body.key || !body.secret) return toast("Enter the API key and secret", "bad");
          if (!e$("#a9pf").hidden && !pass) return toast("This exchange needs the passphrase", "bad");
          const b = e$("#a9cg"); b.disabled = true; b.textContent = "Connecting…";
          try {
            const j = await call("admin/apitrade/connect", body);
            e$("#a9sc").value = ""; e$("#a9ky").value = ""; e$("#a9pp").value = "";
            const wf = j.wlFound || [];
            e$("#a9cr").innerHTML = j.ok ? `<p class="a2-hint">${pill("✅ Connected", "ok")}${j.ip ? " Egress IP: <span class='a8-mono'>" + esc(j.ip) + "</span>" : ""}</p>${wf.length ? `<p class="a9-h">Whitelist addresses found on the exchange</p>${wlList(wf)}<div class="a2-btns"><button class="a2-b pri" id="a9wi2" type="button">Add these to my allowlist</button></div>` : ""}`
              : `<p class="a2-hint">${pill("❌ Missing permissions", "bad")}</p><ul class="a2-hint">${(j.miss || []).map(m => `<li>${esc(m.label || m.k)}</li>`).join("") || "<li>Check the key and try again.</li>"}</ul>${j.ip ? `<p class="a2-hint">Whitelist this IP on the exchange: <span class="a8-mono">${esc(j.ip)}</span></p>` : ""}`;
            el.querySelectorAll("[data-cp]").forEach(x => x.onclick = () => copyTxt(x.dataset.cp));
            const wi = e$("#a9wi2");
            if (wi) wi.onclick = async () => { wi.disabled = true; try { await call("admin/apitrade/wl", {acct: j.id, import: true}); toast("Added to your allowlist", "ok"); wi.textContent = "Added"; loadCfg(); } catch (x) { toast(x.message, "bad"); wi.disabled = false; } };
            b.textContent = j.ok ? "Done" : "Try again"; b.disabled = false;
            if (j.ok) b.onclick = () => U.closeLayer();
            load();
          } catch (x) { toast(x.message, "bad"); b.disabled = false; b.textContent = "Connect"; }
        };
      });
    }

    /* ---- allowlist manager ---- */
    const wlRows = () => [...q("#a9w").querySelectorAll("[data-wr]")].map(d => ({addr: d.querySelector("[data-a]").value.trim(), coin: d.querySelector("[data-c]").value.trim().toUpperCase(), network: d.querySelector("[data-nw]").value.trim().toUpperCase(), note: d.querySelector("[data-n]").value.trim()}));
    function drawWl(){
      q("#a9w").innerHTML = `<div id="a9wr0">${wl.map(w => `<div class="a9-ch" data-wr style="display:grid;grid-template-columns:1fr 70px 90px;gap:6px;align-items:center"><input class="a8-sel" data-a type="text" value="${esc(w.addr)}" placeholder="Address" autocomplete="off" spellcheck="false" aria-label="Address" style="grid-column:1/-1"><input class="a8-sel" data-c type="text" value="${esc(w.coin || "")}" placeholder="Coin" aria-label="Coin" autocomplete="off"><input class="a8-sel" data-nw type="text" value="${esc(w.network || "")}" placeholder="Network" aria-label="Network" autocomplete="off"><button class="a2-b sm dng" data-rm type="button" aria-label="Remove address" style="justify-self:end">${I("close", 14)}</button><input class="a8-sel" data-n type="text" value="${esc(w.note || "")}" placeholder="Note (optional)" aria-label="Note" autocomplete="off" style="grid-column:1/-1"></div>`).join("") || `<p class="a2-hint">No addresses yet.</p>`}</div>
        <div class="a2-btns"><button class="a2-b" id="a9wa0" type="button">+ Add address</button><button class="a2-b pri" id="a9ws0" type="button">Save allowlist</button></div>
        <p class="a2-hint">Withdraw is only ever to an address on this list, and only from your own accounts. You can also pull the exchange's own whitelist with the Whitelist button on an account.</p>`;
      q("#a9w").querySelectorAll("[data-rm]").forEach((b, i) => b.onclick = () => { wl = wlRows(); wl.splice(i, 1); drawWl(); });
      q("#a9wa0").onclick = () => { wl = wlRows(); wl.push({addr: "", coin: "USDT", network: "BEP20", note: ""}); drawWl(); const a = q("#a9w").querySelectorAll("[data-a]"); a[a.length - 1] && a[a.length - 1].focus(); };
      q("#a9ws0").onclick = async e => {
        const b = e.currentTarget, rs = wlRows().filter(x => x.addr);
        if (new Set(rs.map(x => x.addr)).size !== rs.length) return toast("Duplicate address in the list", "bad");
        if (rs.some(x => x.addr.length < 20 || /\s/.test(x.addr))) return toast("Check the addresses: one looks wrong", "bad");
        b.disabled = true;
        try { await call("admin/apitrade/cfg", {wl: rs}); toast("Allowlist saved", "ok"); await loadCfg(); }
        catch (x) { toast(x.message, "bad"); b.disabled = false; }
      };
    }

    async function load(){ try { accts = await call("admin/apitrade/accounts"); drawList(); } catch (e) { err("#a9o", e); } }
    async function loadCfg(){ try { const j = await call("admin/apitrade/cfg"); exs = j.exs || exs; wl = (j.wlFull && j.wlFull.length ? j.wlFull : (j.wl || []).map(a => ({addr: a}))).map(w => Object.assign({}, w)); drawWl(); } catch (e) { err("#a9w", e); } }
    q("#a9cn").onclick = connect;
    loadCfg(); load();
  }
}));

/* ================= User API accounts ================= */
page("userapi", "User API accounts", "c1", () => ({
  html: card(secH(I("users", 18), "Users' connected accounts"), `<div id="a9u"><p class="a2-hint a2-ld">Loading…</p></div>`),
  mount(r){
    const q = s => r.querySelector(s);
    const usort = {k: "t", d: -1};
    let L = [];
    function draw(){
      if (!L.length){ q("#a9u").innerHTML = empty("No user accounts connected yet."); return; }
      const tot = L.reduce((a, x) => a + num(x.pending), 0);
      q("#a9u").innerHTML = `<div class="a8-chips">${pill(L.length + " accounts", "mute")}${pill(L.filter(a => a.st === "ok").length + " working", "ok")}${pill("Pending share: " + f2(tot) + " USD", tot ? "warn" : "mute")}</div>` + dtable([
        {k: "email", l: "Email", v: a => String((userOf(a.uid) || {}).email || a.uid || ""), f: a => userLink(a.uid, a.email)},
        {k: "ex", l: "Exchange", v: a => String(a.exName || a.ex || ""), f: a => `<span style="display:inline-flex;align-items:center;gap:6px">${exLogo(a.ex, 22)}${esc(a.exName || EXN[a.ex] || a.ex || "")}</span>`},
        {k: "st", l: "Status", v: a => String(a.st || ""), f: a => stPill(a.st) + (a.hold ? " " + pill("On hold", "warn") : "")},
        {k: "pend", l: "Pending $", c: "r", v: a => num(a.pending), f: a => f2(a.pending)},
        {k: "onoff", l: "Copy", v: a => a.paused ? 0 : 1, f: a => `<div class="a2-tg a9-sw"><label class="a2-sw"><input type="checkbox" data-tg="${esc(a.id)}" ${a.paused ? "" : "checked"} aria-label="Copy trading on or off"><i></i></label></div>`},
        {k: "t", l: "Added", v: a => num(a.t), f: a => esc(tfmt(a.t))},
        {k: "x", l: "", f: a => `<div class="a8-act"><button class="a2-b sm" data-mg="${esc(a.uid)}" type="button">Manage</button><button class="a2-b sm dng" data-ru="${esc(a.id)}" type="button">Remove</button></div>`}
      ], L, usort);
      bindSort(q("#a9u"), usort, draw);
      q("#a9u").querySelectorAll("[data-tg]").forEach(c => c.onchange = async () => {
        c.disabled = true;
        try { await call("admin/apitrade/toggle", {acct: c.dataset.tg, on: c.checked ? 1 : 0}); const a = L.find(x => x.id === c.dataset.tg); if (a) a.paused = !c.checked; toast(c.checked ? "Copy trading ON" : "Copy trading OFF", "ok"); draw(); }
        catch (x) { c.checked = !c.checked; toast(x.message, "bad"); c.disabled = false; }
      });
      q("#a9u").querySelectorAll("[data-mg]").forEach(b => b.onclick = () => manage(b.dataset.mg, (L.find(x => x.uid === b.dataset.mg) || {}).email));
      q("#a9u").querySelectorAll("[data-ru]").forEach(b => b.onclick = async () => {
        if (!await ask("Remove this account?", "The user's saved API key is deleted and trading for them stops.", "Remove", true)) return;
        try { await call("admin/apitrade/remove", {acct: b.dataset.ru}); toast("Account removed", "ok"); load(); } catch (x) { toast(x.message, "bad"); }
      });
    }

    const SEL = (id, v, opts) => `<select id="${id}" class="a8-sel">${opts.map(([k, n]) => `<option value="${k}"${String(k) === String(v) ? " selected" : ""}>${n}</option>`).join("")}</select>`;
    function manage(uid, em){
      U.sheet("Manage " + (em || (userOf(uid) || {}).email || String(uid).slice(0, 10)), `<div class="a2-sh" id="a9mg"><p class="a2-hint a2-ld">Loading…</p></div>`, async el => {
        const box = el.querySelector("#a9mg");
        let j; try { j = await call("admin/apitrade/ustate", {uid}); } catch (x) { box.innerHTML = `<p class="a2-hint" style="color:var(--down)">${esc(x.message || "Could not load")}</p>`; return; }
        const s = j.settings || {}, e$ = i => box.querySelector(i);
        const tr = j.trades || [], cm = j.commissions || [];
        box.innerHTML = `<p class="a9-h" style="margin-top:0">Profit share</p>
          <div class="a2-g2">${field("Commission % (empty = default " + esc(j.commDefault ?? 0) + "%)", "a9up", j.comm ?? "", {step: "any", min: 0})}<div class="a2-btns" style="align-items:flex-end;margin:0 0 10px"><button class="a2-b pri" id="a9us" type="button">Save %</button></div></div>
          <p class="a9-h">Accounts</p>${(j.accounts || []).map(a => `<div class="a9-wh">${exLogo(a.ex, 26)}<div><b>${esc(a.exName || a.ex)}${a.deleted ? " (removed)" : ""}</b><small>${esc(a.st || "")}${a.reason ? " · " + esc(a.reason) : ""}</small></div>${a.deleted ? "" : `<div class="a2-tg a9-sw"><label class="a2-sw"><input type="checkbox" data-pa="${esc(a.id)}" ${a.paused ? "" : "checked"} aria-label="Copy on or off"><i></i></label></div>`}</div>`).join("") || `<p class="a2-hint">No accounts.</p>`}
          <p class="a9-h">Copy settings</p>
          <div class="a2-g2"><label class="a2-f"><span>Leverage mode</span>${SEL("a9s_levMode", s.levMode, [["signal", "From signal"], ["fixed", "Fixed"]])}</label>${field("Leverage (1-125)", "a9s_lev", s.lev ?? "", {min: 1, step: 1})}</div>
          <div class="a2-g2"><label class="a2-f"><span>Margin</span>${SEL("a9s_margin", s.margin, [["isolated", "Isolated"], ["cross", "Cross"]])}</label><label class="a2-f"><span>Size mode</span>${SEL("a9s_sizeMode", s.sizeMode, [["fixed", "Fixed USD"], ["pct", "% of balance"], ["risk", "Risk %"]])}</label></div>
          <div class="a2-g2">${field("Size", "a9s_size", s.size ?? "", {step: "any", min: 0})}${field("Max per trade", "a9s_capMax", s.capMax ?? "", {step: "any", min: 0})}</div>
          <div class="a2-g2"><label class="a2-f"><span>Entry</span>${SEL("a9s_entry", s.entry, [["limit", "Limit"], ["market", "Market"], ["even", "Even split"]])}</label><label class="a2-f"><span>Take profit</span>${SEL("a9s_tp", s.tp, [["smart", "Smart"], ["even", "Even"], ["tp1_30", "TP1 30%"], ["tp1_all", "All at TP1"]])}</label></div>
          <div class="a2-g2"><label class="a2-f"><span>Stop loss</span>${SEL("a9s_sl", s.sl, [["signal", "From signal"], ["fixed", "Fixed %"], ["off", "Off"]])}</label>${field("SL % (fixed)", "a9s_slPct", s.slPct ?? "", {step: "any", min: 0})}</div>
          <div class="a2-g2">${field("Grace (0.05-0.2)", "a9s_grace", s.grace ?? "", {step: "any", min: 0.05})}${field("Max trades (0-50)", "a9s_maxTrades", s.maxTrades ?? "", {min: 0, step: 1})}</div>
          ${tog("a9s_beTp", !!s.beTp, "Move SL to entry after TP1", "")}
          <div class="a2-btns"><button class="a2-b pri" id="a9ss" type="button">Save copy settings</button></div>
          <p class="a9-h">Trades (${tr.length})</p>${tr.length ? tr.slice(0, 40).map(t => `<div class="a9-cp"><div><b class="${/long|buy/i.test(t.side || "") ? "up" : "down"}">${esc(t.symbol || t.sym || "")} ${esc(String(t.side || "").toUpperCase())}</b><small>${t.st === 0 ? "Open" : t.st === 1 ? "Closed" : t.st === 2 ? "Cancelled" : "Detached"}${t.why ? " · " + esc(t.why) : ""}${t.t ? " · " + esc(tfmt(t.t)) : ""}</small></div><div>${t.pnl != null ? pc(t.pnl) : ""}</div></div>`).join("") : `<p class="a2-hint">No trades.</p>`}
          <p class="a9-h">Profit share history</p>${cm.length ? cm.map(c => `<div class="a9-cp"><div><b>${esc(c.cycle)}</b><small>Net ${f2(c.net)} · ${esc(c.status)}</small></div><div>${f2(c.share)}<small>taken ${f2(c.taken)}</small></div></div>`).join("") : `<p class="a2-hint">None yet.</p>`}`;
        e$("#a9us").onclick = async b => { const v = e$("#a9up").value.trim(), pct = v === "" ? null : +v; if (pct != null && !(pct >= 0 && pct <= 90)) return toast("Commission must be 0 to 90", "bad"); try { await call("admin/apitrade/ucomm", {uid, pct}); toast("Saved", "ok"); } catch (x) { toast(x.message, "bad"); } };
        box.querySelectorAll("[data-pa]").forEach(c => c.onchange = async () => { c.disabled = true; try { await call("admin/apitrade/toggle", {acct: c.dataset.pa, on: c.checked ? 1 : 0}); toast(c.checked ? "Resumed" : "Paused", "ok"); load(); } catch (x) { c.checked = !c.checked; toast(x.message, "bad"); } c.disabled = false; });
        e$("#a9ss").onclick = async () => {
          const g = k => e$("#a9s_" + k).value.trim(), patch = {levMode: g("levMode"), margin: g("margin"), sizeMode: g("sizeMode"), entry: g("entry"), tp: g("tp"), sl: g("sl"), beTp: e$("#a9s_beTp").checked};
          for (const k of ["lev", "size", "capMax", "slPct", "grace", "maxTrades"]) { const v = g(k); if (v !== "") patch[k] = +v; }
          if (patch.lev != null && !(patch.lev >= 1 && patch.lev <= 125)) return toast("Leverage must be 1 to 125", "bad");
          if (patch.grace != null && !(patch.grace >= 0.05 && patch.grace <= 0.2)) return toast("Grace must be 0.05 to 0.2", "bad");
          if (patch.maxTrades != null && !(patch.maxTrades >= 0 && patch.maxTrades <= 50)) return toast("Max trades must be 0 to 50", "bad");
          try { await call("admin/apitrade/uset", {uid, patch}); toast("Copy settings saved", "ok"); } catch (x) { toast(x.message, "bad"); }
        };
      });
    }
    async function load(){ try { L = (await call("admin/apitrade/accounts")).users || []; draw(); } catch (e) { q("#a9u").innerHTML = empty(esc((e && e.message) || "Could not load")); } }
    load();
  }
}));

/* ================= Signal channels ================= */
const KIND = {signal: "Signal", invalid: "Invalid", blocked: "Blocked coin", cancel: "Cancel", close: "Close", other: "Other", post: "Post", sl: "SL hit"};
const resizePic = file => new Promise((res, rej) => {
  const fr = new FileReader();
  fr.onerror = () => rej(new Error("Could not read the file"));
  fr.onload = () => { const im = new Image(); im.onerror = () => rej(new Error("Not a picture")); im.onload = () => {
    const c = document.createElement("canvas"), s = Math.min(im.width, im.height), n = 160; c.width = c.height = n;
    const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, n, n); g.drawImage(im, (im.width - s) / 2, (im.height - s) / 2, s, s, 0, 0, n, n);
    let q = 0.85, u = c.toDataURL("image/jpeg", q); while (u.length > 110000 && q > 0.3){ q -= 0.15; u = c.toDataURL("image/jpeg", q); }
    res(u); }; im.src = fr.result; };
  fr.readAsDataURL(file);
});
page("channels", "Signal channels", "c2", () => ({
  html: card(secH(I("bell", 18), "Signal channels"), `<div id="a9c"><p class="a2-hint a2-ld">Loading…</p></div>`, "s2")
    + card(secH(I("list", 18), "Recent posts"), `<div id="a9s"><p class="a2-hint a2-ld">Loading…</p></div>`)
    + card(secH(I("check", 18), "Post tester"), `<label class="a2-f"><span>Test a post (nothing is traded)</span><textarea id="a9pt" rows="4" placeholder="Paste a signal post here"></textarea></label><div class="a2-btns"><button class="a2-b" id="a9pg" type="button">Check post</button></div><div id="a9pr"></div>`),
  mount(r){
    const q = s => r.querySelector(s);
    let C = {chans: [], pics: {}, tg: false}, sig = [], MT = {meta: {}, stats: {}};
    const save = async (chans, msg) => { const k = await call("admin/apitrade/cfg", {set: {chans}}); C.chans = (k.cfg && k.cfg.chans) || chans; if (msg) toast(msg, "ok"); };
    const av = c => { const p = C.pics[c.id]; return `<span class="a9-av"><b>${esc(String(c.name || "#").trim().slice(0, 1).toUpperCase() || "#")}</b>${p ? `<img src="${esc(p)}" alt="" data-oe="rm">` : ""}</span>`; };
    const num2 = v => (Math.round(num(v) * 100) / 100);
    const sp = v => `<span class="${num(v) >= 0 ? "up" : "down"}">${num(v) >= 0 ? "+" : ""}${num2(v)}%</span>`;
    function statLine(id){
      const st = MT.stats[id]; if (!st) return "";
      return `<div class="a9-st"><span>Win <b>${num2(st.wr)}%</b></span><span>1D ${sp(st.roi1)}</span><span>7D ${sp(st.roi7)}</span><span>30D ${sp(st.roi30)}</span>${pill(st.real ? "Real data" : "Admin numbers", st.real ? "ok" : "blue")}</div>`;
    }
    async function loadMeta(){ try { const k = await call("admin/apitrade/chmeta", {}); MT = {meta: k.meta || {}, stats: k.stats || {}}; } catch (e) { MT = {meta: {}, stats: {}}; } }
    async function fetchPic(id, b){ if (b){ b.disabled = true; b.textContent = "Fetching…"; } try { const k = await call("admin/apitrade/chfetch", {id}); if (k.cfg) C.chans = k.cfg.chans || C.chans; if (k.pics) C.pics = k.pics; toast("Name and picture updated", "ok"); if (b && b.closest(".a2-sh")) U.closeLayer(); drawCh(); } catch (x) { toast(x.message + " (the bot must be admin of the channel)", "bad"); if (b){ b.disabled = false; b.textContent = "Fetch name + picture"; } } }
    async function upPic(id, f){ if (!f) return false; try { const pic = await resizePic(f); const k = await call("admin/apitrade/chpic", {id, pic}); C.pics = k.pics || Object.assign(C.pics, {[id]: pic}); toast("Picture saved", "ok"); drawCh(); return true; } catch (x) { toast(x.message, "bad"); return false; } }
    async function clrPic(id){ try { const k = await call("admin/apitrade/chpic", {id, pic: ""}); C.pics = k.pics || {}; drawCh(); return true; } catch (x) { toast(x.message, "bad"); return false; } }
    function editProfile(id){
      const c = C.chans.find(x => x.id === id); if (!c) return;
      const m = Object.assign({bio: "", verified: true, wr: 65, roi1: 0.8, roi7: 6.5, roi30: 21, lo: -1.5, hi: 2.5, realMin: 20}, MT.meta[id] || {});
      const st = MT.stats[id];
      U.sheet("Edit profile", `<div class="a2-sh a9-ep" style="--a2:var(--brand,#3D8BFF)">
        <div class="a9-hd">${av(c)}<div class="a9-chm"><small class="a8-mono" style="margin:0">${esc(c.id)}</small>${st ? `<div class="a9-st" style="margin-top:4px"><span>Shown now: win <b>${num2(st.wr)}%</b></span>${pill(st.real ? "Real data" : "Admin numbers", st.real ? "ok" : "blue")}</div>` : ""}</div></div>
        <label class="a2-f"><span>Name shown to users</span><input id="a9en" type="text" maxlength="40" autocomplete="off" value="${esc(c.name || "")}"></label>
        <label class="a2-f"><span>Bio (up to 300 characters)</span><textarea id="a9eb" class="a9-ta" maxlength="300" rows="3">${esc(m.bio || "")}</textarea></label>
        <div class="a8-act" style="margin-bottom:8px"><button class="a2-b sm" data-f type="button">Fetch name + picture</button><label class="a2-b sm" style="cursor:pointer">Upload picture<input data-up type="file" accept="image/png,image/jpeg,image/webp" hidden></label>${C.pics[id] ? `<button class="a2-b sm" data-cp type="button">Clear picture</button>` : ""}</div>
        ${tog("a9ev", m.verified !== false && m.verified !== 0, "Verified", "Shows a blue tick next to the name")}
        <div class="a2-g2">${field("Win rate %", "a9ew", m.wr, {step: "0.1", min: 0})}${field("ROI 1D %", "a9e1", m.roi1, {step: "0.01"})}</div>
        <div class="a2-g2">${field("ROI 7D %", "a9e7", m.roi7, {step: "0.01"})}${field("ROI 30D %", "a9e30", m.roi30, {step: "0.01"})}</div>
        <div class="a2-g2">${field("Daily range low %", "a9el", m.lo, {step: "0.1"})}${field("Daily range high %", "a9eh", m.hi, {step: "0.1"})}</div>
        <p class="a2-hint">Numbers move up/down within this range every day.</p>
        ${field("Switch to real stats after N closed copies", "a9er", m.realMin, {step: "1", min: 1})}
        <div class="a2-btns"><button class="a2-b pri" id="a9es" type="button">Save profile</button></div></div>`, el => {
        const e$ = s => el.querySelector(s);
        e$("[data-f]").onclick = ev => fetchPic(id, ev.currentTarget);
        e$("[data-up]").onchange = async ev => { if (await upPic(id, ev.target.files && ev.target.files[0])){ U.closeLayer(); editProfile(id); } };
        const cb = e$("[data-cp]"); if (cb) cb.onclick = async () => { if (await clrPic(id)){ U.closeLayer(); editProfile(id); } };
        e$("#a9es").onclick = async () => {
          const v = i => e$(i).value.trim(), n = i => (v(i) === "" ? NaN : +v(i));
          const bad = t => { toast(t, "bad"); };
          const name = v("#a9en"), bio = e$("#a9eb").value.trim();
          if (!name) return bad("Enter a name");
          if (bio.length > 300) return bad("Bio can be 300 characters at most");
          const wr = n("#a9ew"), r1 = n("#a9e1"), r7 = n("#a9e7"), r30 = n("#a9e30"), lo = n("#a9el"), hi = n("#a9eh"), rm = n("#a9er");
          if (!(wr >= 0 && wr <= 100)) return bad("Win rate must be between 0 and 100");
          for (const [x, l] of [[r1, "ROI 1D"], [r7, "ROI 7D"], [r30, "ROI 30D"]]) if (!(x >= -100 && x <= 10000)) return bad(l + " must be between -100 and 10000");
          if (!(lo >= -50 && lo <= 50) || !(hi >= -50 && hi <= 50)) return bad("Daily range must be between -50 and 50");
          if (lo > hi) return bad("Daily range low must not be above high");
          if (!(rm >= 1 && rm <= 1000) || Math.floor(rm) !== rm) return bad("Closed copies must be a whole number from 1 to 1000");
          const b = e$("#a9es"); b.disabled = true;
          try {
            const k = await call("admin/apitrade/chmeta", {id, set: {name, bio, verified: e$("#a9ev").checked, wr, roi1: r1, roi7: r7, roi30: r30, lo, hi, realMin: rm}});
            if (k.meta) MT = {meta: k.meta, stats: k.stats || MT.stats};
            c.name = name; toast("Profile saved", "ok"); U.closeLayer(); drawCh();
          } catch (x) { toast(x.message, "bad"); b.disabled = false; }
        };
      });
    }
    function drawCh(){
      q("#a9c").innerHTML = `<div class="a8-chips">${okPill(C.tg, "Telegram bot: secrets set", "Telegram bot: not set")}<a class="a2-pill blue" href="#/admin/tgbot" style="text-decoration:none">Bot setup</a></div>
        <p class="a2-hint">Add the bot as <b>admin</b> of each signal channel. Only posts from channels on this list are copied.</p>
        <div>${C.chans.map(c => `<div class="a9-ch" data-id="${esc(c.id)}">${av(c)}<div class="a9-chm"><input data-nm type="text" value="${esc(c.name || "")}" placeholder="Name shown to users" autocomplete="off" aria-label="Channel name"><small class="a8-mono">${esc(c.id)}</small></div>
          ${statLine(c.id)}<div class="a2-tg a9-sw" title="Copy this channel"><label class="a2-sw"><input type="checkbox" data-on ${c.on === 0 || c.on === false ? "" : "checked"} aria-label="Channel on or off"><i></i></label></div><div class="a8-act"><button class="a2-b sm" data-f type="button">Fetch name + picture</button><label class="a2-b sm" style="cursor:pointer">Upload picture<input data-up type="file" accept="image/png,image/jpeg,image/webp" hidden></label>${C.pics[c.id] ? `<button class="a2-b sm" data-cp type="button">Clear picture</button>` : ""}<button class="a2-b sm pri" data-ep type="button">Edit profile</button><button class="a2-b sm dng" data-rm type="button">Remove</button></div></div>`).join("") || `<p class="a2-hint">No channels yet.</p>`}</div>
        <div class="a9-add"><input id="a9ai" type="text" placeholder="Channel id (-100…)" inputmode="numeric" autocomplete="off" aria-label="Channel id"><input id="a9an" type="text" placeholder="Name (optional)" autocomplete="off" aria-label="Channel name"><div class="a2-btns"><button class="a2-b" id="a9ad" type="button">+ Add</button><button class="a2-b pri" id="a9af" type="button">Add + fetch from Telegram</button></div></div>`;
      q("#a9c").querySelectorAll("[data-id]").forEach(row => {
        const id = row.dataset.id, ch = () => C.chans.find(x => x.id === id);
        row.querySelector("[data-nm]").onchange = async e => { const c = ch(); if (!c) return; c.name = e.target.value.trim().slice(0, 60); try { await save(C.chans.map(x => ({id: x.id, name: x.name, on: x.on === 0 ? 0 : 1})), "Name saved"); } catch (x) { toast(x.message, "bad"); } };
        row.querySelector("[data-on]").onchange = async e => { const c = ch(); if (!c) return; c.on = e.target.checked ? 1 : 0; try { await save(C.chans.map(x => ({id: x.id, name: x.name, on: x.on === 0 ? 0 : 1})), c.on ? "Channel ON" : "Channel OFF"); } catch (x) { c.on = c.on ? 0 : 1; e.target.checked = !!c.on; toast(x.message, "bad"); } };
        row.querySelector("[data-f]").onclick = e => fetchPic(id, e.currentTarget);
        row.querySelector("[data-up]").onchange = e => upPic(id, e.target.files && e.target.files[0]);
        const cp = row.querySelector("[data-cp]"); if (cp) cp.onclick = () => clrPic(id);
        row.querySelector("[data-ep]").onclick = () => editProfile(id);
        row.querySelector("[data-rm]").onclick = async () => { if (!await ask("Remove channel?", "Posts from it will no longer be copied.", "Remove", true)) return; try { await save(C.chans.filter(x => x.id !== id).map(x => ({id: x.id, name: x.name, on: x.on === 0 ? 0 : 1})), "Channel removed"); drawCh(); } catch (x) { toast(x.message, "bad"); } };
      });
      const idv = () => { const v = q("#a9ai").value.trim(); if (!/^-?\d{5,20}$/.test(v)){ toast("A channel id must be a number like -1001234567890", "bad"); return null; } if (C.chans.some(c => c.id === v)){ toast("This channel is already on the list", "bad"); return null; } return v; };
      q("#a9ad").onclick = async e => { const id = idv(); if (!id) return; e.currentTarget.disabled = true; try { await save(C.chans.concat([{id, name: q("#a9an").value.trim().slice(0, 60)}]).map(x => ({id: x.id, name: x.name, on: x.on === 0 ? 0 : 1})), "Channel added"); drawCh(); } catch (x) { toast(x.message, "bad"); e.currentTarget.disabled = false; } };
      q("#a9af").onclick = async e => { const id = idv(); if (!id) return; const b = e.currentTarget; b.disabled = true; b.textContent = "Fetching…"; try { const k = await call("admin/apitrade/chfetch", {id, add: true}); if (k.cfg) C.chans = k.cfg.chans || C.chans; if (k.pics) C.pics = k.pics; toast("Channel added", "ok"); drawCh(); } catch (x) { toast(x.message + " (the bot must be admin of the channel)", "bad"); b.disabled = false; b.textContent = "Add + fetch from Telegram"; } };
    }
    function drawSig(){
      q("#a9s").innerHTML = sig.length ? sig.map(s => `<div class="a8-row"><div class="a8-m"><b>${esc(KIND[s.kind] || s.kind)} ${esc(s.sym || "")} ${esc((s.side || "").toUpperCase())}</b><small>${esc((C.chans.find(c => c.id === s.ch) || {}).name || s.ch)} · ${esc(tfmt(s.t))}</small></div></div>`).join("") : empty("No posts received yet.");
    }
    q("#a9pg").onclick = async () => {
      const text = q("#a9pt").value.trim(); if (!text) return;
      try {
        const k = await call("admin/apitrade/parse", {text}), s = k.sig;
        q("#a9pr").innerHTML = s ? `<div class="a8-row"><div class="a8-m"><b>${esc(s.base)}/${esc(s.quote)} ${esc(String(s.side).toUpperCase())}</b><small>Entry ${esc(s.entry ?? "market")}${s.second_entry ? " / " + esc(s.second_entry) : ""} · Targets ${esc((s.targets || []).join(", ") || "none")} · SL ${esc(s.stop_loss ?? "none")}${s.leverage ? " · " + esc(s.leverage) + "x" : ""}</small>${(k.problems || []).length ? `<small style="color:var(--down)">Not copied: ${esc(k.problems.join(", "))}</small>` : `<small>Would be copied ✅</small>`}</div></div>`
          : `<p class="a2-hint">${k.update ? `Update post: <b>${esc(k.update.act)}</b> ${esc(k.update.symbol)}${["cancel", "close"].includes(k.update.act) ? " (closes the open copies)" : " (no action)"}` : "Not a signal: nothing would happen."}</p>`;
      } catch (x) { toast(x.message, "bad"); }
    };
    (async () => {
      try { const [j] = await Promise.all([call("admin/apitrade/cfg"), loadMeta()]); C = {chans: ((j.cfg && j.cfg.chans) || []).map(c => ({id: String(c.id), name: c.name || "", on: c.on === 0 || c.on === false ? 0 : 1})), pics: j.pics || {}, tg: !!j.tg}; sig = j.signals || []; drawCh(); drawSig(); }
      catch (e) { q("#a9c").innerHTML = empty(esc((e && e.message) || "Could not load")); q("#a9s").innerHTML = ""; }
    })();
  }
}));

/* ================= Telegram bot ================= */
const PREF_LB = {signup: ["New sign-up", "A user registers"], login: ["Login", "A user signs in"], lock: ["Account locked", "Too many wrong passwords"], connect: ["Exchange connected", "A user connects an API account"], errors: ["App errors", "New error in the app"], daily: ["Daily summary", "One message every morning"], trade: ["Copy failures", "A copy trade could not be placed"], key: ["API key problems", "A user or owner key stops working"], comm: ["Profit share", "Profit share due or a user paused"], exec: ["Executor status", "VPS executor down or back"]};
const CMDS = [["/menu", "Admin menu (one message with buttons)"], ["/stats", "Today at a glance"], ["/users", "Users, top balances. /users name@mail.com opens a user card"], ["/signups", "New sign-ups with IP and place"], ["/logins", "Latest logins"], ["/deposits", "Latest deposits and today's total"], ["/withdrawals", "Pending withdrawals (paying is done here in Finance, with the Fund Password)"], ["/wallets", "Money held in user wallets"], ["/trades", "API Trade copies, open and closed, PnL"], ["/accounts", "Your exchange accounts and the users' API status"], ["/channels", "Signal channels, pause or resume"], ["/due", "Profit share due, Waive or Carry"], ["/errors", "App errors"], ["/tickets", "Open support tickets"], ["/report", "Last 7 days"], ["/onoff", "API Trade on / off"], ["/help", "Explains every command"]];
page("tgbot", "Telegram bot", "c2", () => {
  let stop = null;
  return {
    html: card(secH(I("bell", 18), "Bot status"), `<div id="a9b"><p class="a2-hint a2-ld">Loading…</p></div>`)
      + card(secH(I("shield", 18), "Admin Telegram IDs"), `<div id="a9id"></div>`)
      + card(secH(I("users", 18), "Link my Telegram"), `<div id="a9l"></div><div id="a9cs"></div>`)
      + card(secH(I("cog", 18), "Alerts"), `<div id="a9p"></div>`)
      + card(secH(I("help", 18), "How to use"), `<ol class="a9-fine"><li>Create a bot with @BotFather and set the Worker secrets AT_BOT_TOKEN and AT_TG_SECRET, then redeploy.</li><li>Press <b>Connect webhook</b> above.</li><li>Press <b>Open bot</b> under Link my Telegram and send the code.</li><li>Add the bot as <b>ADMIN</b> in each signal channel (Channel info, Administrators, Add admin).</li></ol><p class="a9-h">Bot commands</p><ul class="a9-fine">${CMDS.map(c => `<li><code>${c[0]}</code> ${esc(c[1])}</li>`).join("")}</ul><p class="a2-hint">Buttons edit the same message, long lists have ◀️ ▶️ pages, times are India time (IST). The keyboard under the chat box has Stats, Menu and Help. Press <b>Connect webhook</b> again to refresh the command list in Telegram.</p>`),
    mount(r){
      const q = s => r.querySelector(s);
      let S = null, poll = null, pollEnd = 0;
      const halt = () => { if (poll){ clearInterval(poll); poll = null; } };
      stop = halt;
      const tgShow = (k, tgOk) => { q("#a9b").innerHTML = `<div class="a8-chips">${okPill(S.token, "Token set", "Token not set")}${okPill(!!k.url, "Webhook connected", "Webhook not connected")}</div>
        <p class="a2-hint">${k.bot || S.bot ? `Bot <b>@${esc(k.bot || S.bot)}</b>` : ""}${k.pending ? " · " + k.pending + " waiting" : ""}${k.lastError ? `<br><span style="color:var(--down)">Last error: ${esc(k.lastError)}</span>` : ""}</p>
        <div class="a2-btns"><button class="a2-b pri" id="a9wh" type="button">${k.url ? "Reconnect webhook" : "Connect webhook"}</button><button class="a2-b" id="a9ts" type="button">Send test</button></div>`; bindStatus(); };
      function bindStatus(){
        q("#a9wh").onclick = async e => { const b = e.currentTarget; b.disabled = true; try { tgShow(await call("admin/apitrade/tgsetup", {})); toast("Telegram connected", "ok"); } catch (x) { toast(x.message, "bad"); b.disabled = false; } };
        q("#a9ts").onclick = async e => { const b = e.currentTarget; b.disabled = true; try { const k = await call("admin/atbot/test", {}); toast("Test sent to " + k.sent + " chat" + (k.sent > 1 ? "s" : ""), "ok"); } catch (x) { toast(x.message, "bad"); } b.disabled = false; };
      }
      function drawStatus(){
        if (!S.token){ q("#a9b").innerHTML = `<div class="a8-chips">${okPill(false, "", "Token not set")}</div><p class="a2-hint">Set the Worker secrets AT_BOT_TOKEN (from @BotFather) and AT_TG_SECRET (random), then redeploy.</p>`; return; }
        tgShow({}); call("admin/apitrade/tgsetup", {check: 1}).then(k => tgShow(k)).catch(x => { const h = q("#a9b .a2-hint"); if (h) h.insertAdjacentHTML("beforeend", `<br><span style="color:var(--down)">${esc(x.message)}</span>`); });
      }
      function drawChats(){
        const l = S.chats || [];
        q("#a9cs").innerHTML = `<p class="a9-h">Linked chats</p>` + (l.length ? l.map(c => `<div class="a9-wh"><div><b>${esc(c.name || "Chat")}</b><small>${esc(c.id)} · linked ${esc(tfmt(c.t))}</small></div><button class="a2-b sm dng" data-ul="${esc(c.id)}" type="button">Unlink</button></div>`).join("") : `<p class="a2-hint">No chat linked yet.</p>`);
        q("#a9cs").querySelectorAll("[data-ul]").forEach(b => b.onclick = async () => { if (!await ask("Unlink this chat?", "It will stop getting alerts and commands.", "Unlink", true)) return; try { await call("admin/atbot/unlink", {id: b.dataset.ul}); toast("Unlinked", "ok"); refresh(); } catch (x) { toast(x.message, "bad"); } });
      }
      function drawLink(k){
        if (!k){ q("#a9l").innerHTML = S.token ? `<p class="a2-hint">Link your own Telegram to get alerts and use commands. One tap, no typing.</p><div class="a2-btns"><button class="a2-b pri" id="a9lk" type="button">Link my Telegram</button></div>` : `<p class="a2-hint">Set the bot token first.</p>`; const b = q("#a9lk"); if (b) b.onclick = startLink; return; }
        q("#a9l").innerHTML = `<p class="a2-hint">1. Tap <b>Open bot</b>. 2. Press <b>Start</b> (or send <code>/start ${esc(k.code)}</code>). This code works for 15 minutes.</p><div class="a9-code" aria-label="Link code">${esc(k.code)}</div>
          ${k.url && /^https:\/\/t\.me\//.test(k.url) ? `<a class="a9-big" href="${esc(k.url)}" target="_blank" rel="noopener noreferrer">Open bot</a>` : `<p class="a2-hint">Open the bot @${esc(k.bot || "")} in Telegram and send /start ${esc(k.code)}</p>`}
          <p class="a2-hint" id="a9wt">Waiting for you to link…</p>`;
      }
      async function startLink(){
        try { const k = await call("admin/atbot/link", {}); drawLink(k); const had = new Set((S.chats || []).map(c => c.id)); halt(); pollEnd = Date.now() + 15 * 60e3;
          poll = setInterval(async () => { if (Date.now() > pollEnd){ halt(); drawLink(null); return; } try { const s = await call("admin/atbot/state"); const n = (s.chats || []).find(c => !had.has(c.id)); if (n){ halt(); S = Object.assign(S, s); toast("Linked: " + (n.name || "chat"), "ok"); drawLink(null); drawChats(); } } catch {} }, 5000); }
        catch (x) { toast(x.message, "bad"); }
      }
      /* v9.1 Telegram user ids that may use the bot without a link code (backend/eng_atbot.js admin/atbot/ids) */
      function drawIds(){
        q("#a9id").innerHTML = `<p class="a2-hint">These Telegram accounts can use the bot right away: send <b>/start</b> to the bot. No code needed. Up to 5. Your ID is shown when you message the bot, or ask @userinfobot.</p>
          <label class="a2-f"><span>Telegram user IDs (comma separated)</span><input id="a9ids" type="text" inputmode="numeric" value="${esc((S.ids || []).join(", "))}" placeholder="123456789" autocomplete="off" spellcheck="false"></label>
          <div class="a2-btns"><button class="a2-b pri" id="a9ids_s" type="button">Save IDs</button></div>`;
        q("#a9ids_s").onclick = async e => { const b = e.currentTarget; b.disabled = true;
          try { const k = await call("admin/atbot/ids", {ids: q("#a9ids").value}); S.ids = k.ids; q("#a9ids").value = k.ids.join(", "); toast("Saved. Send /start to the bot.", "ok"); refresh(); } catch (x) { toast(x.message, "bad"); } b.disabled = false; };
      }
      function drawPrefs(){
        q("#a9p").innerHTML = Object.keys(PREF_LB).map(k => tog("a9pf_" + k, !!(S.prefs && S.prefs[k]), PREF_LB[k][0], PREF_LB[k][1])).join("")
          + `<label class="a2-f"><span>Watch-list countries (flag sign-ins from these, like US, CN)</span><input id="a9wc" type="text" value="${esc(S.watch || "")}" placeholder="US, CN" autocomplete="off" spellcheck="false"></label><div class="a2-btns"><button class="a2-b pri" id="a9ps" type="button">Save alerts</button></div>`;
        q("#a9ps").onclick = async e => { const b = e.currentTarget, prefs = {}; Object.keys(PREF_LB).forEach(k => { prefs[k] = q("#a9pf_" + k).checked ? 1 : 0; }); b.disabled = true;
          try { const k = await call("admin/atbot/prefs", {prefs, watch: q("#a9wc").value.trim()}); S.prefs = k.prefs; S.watch = k.watch; q("#a9wc").value = k.watch || ""; toast("Alerts saved", "ok"); } catch (x) { toast(x.message, "bad"); } b.disabled = false; };
      }
      async function refresh(){ try { S = Object.assign(S || {}, await call("admin/atbot/state")); drawChats(); } catch (e) { toast(e.message, "bad"); } }
      (async () => {
        try { S = await call("admin/atbot/state"); } catch (e) { q("#a9b").innerHTML = empty(esc((e && e.message) || "Could not load")); return; }
        drawStatus(); drawIds(); drawLink(null); drawChats(); drawPrefs();
      })();
    },
    unmount(){ stop && stop(); }
  };
});

/* ================= Sign-ins ================= */
page("signins", "Sign-ins", "c1", () => ({
  html: card(secH(I("pulse", 18), "Sign-ins by IP and country"), `<div id="a9s0"><p class="a2-hint a2-ld">Loading…</p></div>`),
  mount(r){
    const q = s => r.querySelector(s);
    let kind = "", text = "", L = [];
    const FL = [["", "All"], ["signup", "Sign-ups"], ["login", "Logins"]];
    function shell(){
      q("#a9s0").innerHTML = `<div id="a9sm"></div><div class="a9-fl">${FL.map(([k, n]) => `<button type="button" class="a2-chip${k === kind ? " on" : ""}" data-k="${k}" aria-pressed="${k === kind}">${n}</button>`).join("")}<input id="a9q" type="search" placeholder="Search email, IP, city, country, device" value="${esc(text)}" autocomplete="off" aria-label="Search sign-ins"></div><div id="a9sl"></div>`;
      q("#a9s0").querySelectorAll("[data-k]").forEach(b => b.onclick = () => { kind = b.dataset.k; load(); });
      q("#a9q").oninput = e => { text = e.target.value; list(); };
    }
    function summary(){
      const day = Date.now() - 864e5, ips = new Set(L.map(x => x.ip).filter(Boolean));
      q("#a9sm").innerHTML = `<div class="a9-sum"><div><b>${L.filter(x => x.kind === "signup" && x.t > day).length}</b><small>Sign-ups 24h</small></div><div><b>${ips.size}</b><small>Unique IPs</small></div><div><b class="${L.some(x => x.sameIp > 0) ? "down" : ""}">${L.filter(x => x.sameIp > 0).length}</b><small>Rows with shared IPs</small></div></div>`;
    }
    function list(){
      const t = text.trim().toLowerCase(), l = L.filter(x => !t || [x.email, x.name, x.ip, x.cc, x.city, x.region, x.dev].some(v => String(v || "").toLowerCase().includes(t)));
      q("#a9sl").innerHTML = l.length ? l.map(x => `<div class="a9-si"><div class="a9-fg">${esc(x.flag || "🌐")}<small>${esc(x.cc || "??")}</small></div><div class="a9-sm"><b>${esc([x.city, x.region].filter(Boolean).join(", ") || "Unknown place")}${pill(x.kind === "signup" ? "Sign-up" : "Login", x.kind === "signup" ? "blue" : "mute")}${x.sameIp > 0 ? `<i class="a2-pill bad">Same IP as ${+x.sameIp}</i>` : ""}${x.watch ? `<i class="a2-pill warn">🚩 Watch</i>` : ""}</b>
        <small>${x.uid ? userLink(x.uid, x.email) : esc(x.email || "")}${x.name ? " · " + esc(x.name) : ""}</small><small><button class="a9-ip" data-cp="${esc(x.ip || "")}" type="button" aria-label="Copy IP ${esc(x.ip || "")}">${esc(x.ip || "no IP")} ${I("copy", 12)}</button></small><small>${esc(x.dev || "Unknown device")} · ${esc(tfmt(x.t))} (${esc(ago(x.t))})</small></div></div>`).join("") : empty(L.length ? "Nothing matches your search." : "No sign-ins recorded yet.");
      q("#a9sl").querySelectorAll("[data-cp]").forEach(b => b.onclick = () => b.dataset.cp && copyTxt(b.dataset.cp));
    }
    async function load(){
      shell(); q("#a9sl").innerHTML = `<p class="a2-hint a2-ld">Loading…</p>`;
      try { L = (await call("admin/atbot/signins", {kind})).list || []; summary(); list(); }
      catch (e) { q("#a9sl").innerHTML = empty(esc((e && e.message) || "Could not load")); }
    }
    load();
  }
}));

/* ================= App errors ================= */
const devOf = ua => { ua = String(ua || ""); const os = /iPhone|iPad/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac OS/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : ""; const br = /Edg\//.test(ua) ? "Edge" : /OPR\/|Opera/.test(ua) ? "Opera" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : ""; return [os, br].filter(Boolean).join(" · ") || ua.slice(0, 40); };
page("apperrors", "App errors", "c1", () => ({
  html: card(secH(I("inbox", 18), "App errors", null, `<button class="a2-b sm" id="a9ec" type="button">Clear</button>`), `<div id="a9e"><p class="a2-hint a2-ld">Loading…</p></div>`),
  mount(r){
    const q = s => r.querySelector(s);
    let L = [];
    function draw(){
      q("#a9ec").disabled = !L.length;
      q("#a9e").innerHTML = L.length ? `<div class="a8-chips">${pill(L.length + " different errors", "mute")}${pill(L.reduce((a, x) => a + (+x.n || 1), 0) + " times in total", "warn")}</div>` + L.map(x => `<div class="a9-er"><b>${esc(x.msg)}</b><small>${pill((+x.n || 1) + "×", (+x.n || 1) > 5 ? "bad" : "mute")} Page ${esc(x.page || "-")} · v${esc(x.ver || "?")} · ${esc(devOf(x.ua))}</small><small>${x.src ? esc(x.src) + " · " : ""}Last seen ${esc(ago(x.t))}${x.t0 ? " · first " + esc(tfmt(x.t0)) : ""}</small></div>`).join("") : empty("No app errors. 🎉");
    }
    async function load(){ try { L = (await call("admin/logs", {kind: "err"})).list || []; draw(); } catch (e) { q("#a9e").innerHTML = empty(esc((e && e.message) || "Could not load")); } }
    q("#a9ec").onclick = async () => { if (!await ask("Clear app errors?", "The list is emptied. New errors will show again.", "Clear", true)) return; try { await call("admin/errclear", {}); toast("App errors cleared", "ok"); load(); } catch (x) { toast(x.message, "bad"); } };
    load();
  }
}));
});
})();
