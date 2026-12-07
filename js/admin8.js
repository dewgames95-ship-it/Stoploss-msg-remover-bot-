/* ===== v8.8 admin part 8 (admin-only bundle): API Trade
   Admin > API Trade: master switch, commission, executor/vault status, your own exchange accounts (balances, connect, withdraw to allowlist only),
   withdraw allowlist, users' connected accounts, commission review. Server: backend/eng_apitrade.js. Registers through onAdmin (js/admload.js). */
(function(){
const reg = fn => { if (typeof window.onAdmin === "function") window.onAdmin(fn); else if (window.Admin2) fn(window.Admin2); };
reg(X => {
if (!X || !X.V || !window.U || !(window.Cloud && Cloud.on)) return;
const {V, I, esc, card, secH, field, tog, empty, pill, kv, TIPS, dtable, bindSort, ago} = X;
const {toast} = U;
const call = (r, b) => Cloud.call(r, b || {});
const f2 = v => (Math.round((+v || 0) * 100) / 100).toLocaleString("en-US", {minimumFractionDigits: 2, maximumFractionDigits: 2});
const tfmt = t => { try { return t ? new Date(t).toLocaleString("en-US", {month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false}) : ""; } catch { return ""; } };
const EXN = {binance: "Binance", bingx: "BingX"};
const NETS = ["BEP20", "TRC20", "ERC20", "ARBITRUM", "OPTIMISM", "MATIC", "SOL"];
const ST = {ok: ["Connected", "ok"], bad: ["Not working", "bad"], pending: ["Checking", "warn"]};
const stPill = s => { const [t, c] = ST[s] || [s || "Unknown", "mute"]; return pill(t, c); };
const okPill = (on, a, b) => pill(on ? "✅ " + a : "❌ " + b, on ? "ok" : "bad");
const ask = async (t, m, ok, danger) => { try { return await U.confirmBox(t, m, ok, danger); } catch { return false; } };

try {
  if (!document.getElementById("a8-css")){
    const st = document.createElement("style"); st.id = "a8-css";
    st.textContent = `.a8-row{display:flex;gap:10px;align-items:flex-start;justify-content:space-between;padding:10px 0;border-bottom:1px solid var(--line);flex-wrap:wrap}.a8-row:last-child{border-bottom:0}
.a8-m{flex:1 1 220px;min-width:0}.a8-m b{display:block;font-size:13.5px;overflow-wrap:anywhere}.a8-m small{display:block;font-size:11.5px;color:var(--muted);margin-top:2px;line-height:1.45;overflow-wrap:anywhere}
.a8-bal{display:flex;gap:6px;flex-wrap:wrap;margin-top:6px}.a8-bal i{font-style:normal;font-size:12px;padding:3px 8px;border-radius:8px;background:var(--input);border:1px solid var(--line)}
.a8-act{display:flex;gap:6px;flex-wrap:wrap}.a8-act .a2-b{height:36px;padding:0 12px}
.a8-chips{display:flex;gap:6px;flex-wrap:wrap;margin:4px 0 8px}.a8-wl{display:grid;grid-template-columns:1fr 1fr auto;gap:6px;margin-bottom:6px;align-items:center}
.a8-wl input,.a8-sel{min-width:0;height:40px;padding:0 10px;background:var(--input);border:1px solid transparent;border-radius:var(--r-ctl,8px);color:var(--text);font:inherit;font-size:13px}
.a8-sel{width:100%}.a8-mono{font-family:ui-monospace,Menlo,monospace;overflow-wrap:anywhere;word-break:break-all}
@media(max-width:560px){.a8-wl{grid-template-columns:1fr auto}.a8-wl input:nth-child(2){grid-column:1/2}}`;
    document.head.appendChild(st);
  }
} catch {}

X.addSec({k: "apitrade", t: "API Trade", i: "zap", d: "Exchange accounts, withdraw allowlist, commission", tip: "apitrade"});
TIPS.apitrade = ["API Trade", "<p>Users connect their own exchange account with a trade-only API key; the server trades for them. Their funds stay on their exchange.</p><p><b>Executor</b> and <b>Key vault</b> are Worker secrets (PROXY_URL, PROXY_SECRET, API_VAULT_KEY). Without them nothing can connect.</p><p><b>Withdraw</b> works only from your own accounts and only to an address saved in the allowlist.</p><p><b>Commission</b> is taken from the user's app wallet every 24 hours; use Carry forward or Waive for a due amount.</p>"];

V.apitrade = () => {
  const html = card(secH(I("cog", 18), "Settings", "apitrade"), `<div id="a8s"><p class="a2-hint a2-ld">Loading…</p></div>`, "s2")
    + card(secH(I("bell", 18), "Signal channels"), `<div id="a8ch"><p class="a2-hint a2-ld">Loading…</p></div>`)
    + card(secH(I("key", 18), "My accounts", null, `<button class="a2-b sm pri" id="a8cn" type="button">+ Connect account</button>`), `<div id="a8o"><p class="a2-hint a2-ld">Loading…</p></div>`)
    + card(secH(I("shield", 18), "Withdraw allowlist"), `<div id="a8w"><p class="a2-hint a2-ld">Loading…</p></div>`)
    + card(secH(I("users", 18), "Users"), `<div id="a8u"><p class="a2-hint a2-ld">Loading…</p></div>`)
    + card(secH(I("fin", 18), "Commission"), `<div id="a8c"><p class="a2-hint a2-ld">Loading…</p></div>`);
  return {title: "API Trade", noMode: true, layout: "c2", html, mount(r){
    const q = s => r.querySelector(s);
    let cfg = null, wl = [], accts = null;
    const err = (id, e) => { const b = q(id); if (b) b.innerHTML = empty(esc((e && e.message) || "Could not load")); };

    /* ---- settings ---- */
    function drawCfg(j){
      const c = j.cfg || {};
      q("#a8s").innerHTML = `<div class="a8-chips">${okPill(j.proxy, "Executor: connected", "Executor: not set")}${okPill(j.vault, "Key vault: ready", "Key vault: not set")}</div>
        ${!j.proxy || !j.vault ? `<p class="a2-hint">Set the Worker secrets ${!j.proxy ? "PROXY_URL, PROXY_SECRET" : ""}${!j.proxy && !j.vault ? " and " : ""}${!j.vault ? "API_VAULT_KEY" : ""} and redeploy.</p>` : ""}
        ${tog("a8on", +c.on === 1 || c.on === true, "API Trade", "Lets users connect an exchange account and trade through the server")}
        <div class="a2-g2">${field("Commission % (0 to 90)", "a8cm", c.comm ?? 0, {step: "any", min: 0})}${field("Minimum due (USD)", "a8mn", c.min ?? 0, {step: "any", min: 0})}</div>
        ${field("Egress IP users must whitelist", "a8ip", c.ip || "", {type: "text", ph: "e.g. 203.0.113.10"})}
        <div class="a2-btns"><button class="a2-b pri" id="a8sv" type="button">Save settings</button></div>`;
      q("#a8sv").onclick = async e => {
        const b = e.currentTarget, comm = +q("#a8cm").value, min = +q("#a8mn").value;
        if (!(comm >= 0 && comm <= 90)) return toast("Commission must be 0 to 90", "bad");
        if (!(min >= 0)) return toast("Minimum due must be 0 or more", "bad");
        b.disabled = true;
        try { const k = await call("admin/apitrade/cfg", {set: {on: q("#a8on").checked ? 1 : 0, comm, min, ip: q("#a8ip").value.trim()}}); cfg = Object.assign({}, j, {cfg: k.cfg || c}); toast("Settings saved", "ok"); }
        catch (x) { toast(x.message, "bad"); }
        b.disabled = false;
      };
    }

    /* ---- v8.9.1 signal channels: Telegram bot webhook, channel list, parser test, recent posts ---- */
    let chans = [];
    const KIND = {signal: "Signal", invalid: "Invalid", cancel: "Cancel", close: "Close", other: "Other", post: "Post", sl: "SL hit"};
    const chRows = () => [...q("#a8chr").querySelectorAll("[data-cr]")].map(d => ({id: d.querySelector("[data-i]").value.trim(), name: d.querySelector("[data-n]").value.trim()}));
    function drawCh(j){
      chans = chans.length ? chans : ((j.cfg && j.cfg.chans) || []).slice();
      const sig = j.signals || [];
      q("#a8ch").innerHTML = `<div class="a8-chips">${okPill(j.tg, "Telegram bot: secrets set", "Telegram bot: not set")}</div>
        ${j.tg ? "" : `<p class="a2-hint">Set the Worker secrets AT_BOT_TOKEN (from @BotFather) and AT_TG_SECRET (random), redeploy, then add the bot as an admin of each signal channel.</p>`}
        <div id="a8chr">${chans.map(c => `<div class="a8-wl" data-cr><input data-i type="text" value="${esc(c.id)}" placeholder="Channel id (-100…)" inputmode="numeric" autocomplete="off" aria-label="Channel id"><input data-n type="text" value="${esc(c.name || "")}" placeholder="Name shown to users" autocomplete="off" aria-label="Channel name"><button class="a2-b sm dng" data-crm type="button" aria-label="Remove">${I("close", 14)}</button></div>`).join("") || `<p class="a2-hint">No channels yet. Only posts from channels on this list are copied.</p>`}</div>
        <div class="a2-btns"><button class="a2-b" id="a8cha" type="button">+ Add channel</button><button class="a2-b pri" id="a8chs" type="button">Save channels</button><button class="a2-b" id="a8tg" type="button">Connect Telegram</button></div>
        <div id="a8tgr"></div>
        <label class="a2-f"><span>Test a post (nothing is traded)</span><textarea id="a8pt" rows="4" placeholder="Paste a signal post here" style="width:100%"></textarea></label>
        <div class="a2-btns"><button class="a2-b sm" id="a8pg" type="button">Check post</button></div><div id="a8pr"></div>
        ${sig.length ? `<p class="a2-hint" style="margin-top:10px"><b>Recent posts</b></p>${sig.map(s => `<div class="a8-row"><div class="a8-m"><b>${esc(KIND[s.kind] || s.kind)} ${esc(s.sym || "")} ${esc((s.side || "").toUpperCase())}</b><small>${esc((chans.find(c => c.id === s.ch) || {}).name || s.ch)} · ${new Date(s.t).toLocaleString()}</small></div></div>`).join("")}` : ""}`;
      q("#a8chr").querySelectorAll("[data-crm]").forEach((b, i) => b.onclick = () => { chans = chRows(); chans.splice(i, 1); drawCh(j); });
      q("#a8cha").onclick = () => { chans = chRows(); chans.push({id: "", name: ""}); drawCh(j); const a = q("#a8chr").querySelectorAll("[data-i]"); a[a.length - 1] && a[a.length - 1].focus(); };
      q("#a8chs").onclick = async e => {
        const b = e.currentTarget, rs = chRows().filter(x => x.id);
        if (rs.some(x => !/^-?\d{5,20}$/.test(x.id))) return toast("A channel id must be a number like -1001234567890", "bad");
        if (new Set(rs.map(x => x.id)).size !== rs.length) return toast("Duplicate channel in the list", "bad");
        b.disabled = true;
        try { const k = await call("admin/apitrade/cfg", {set: {chans: rs}}); chans = (k.cfg && k.cfg.chans) || rs; toast("Channels saved", "ok"); drawCh(j); }
        catch (x) { toast(x.message, "bad"); b.disabled = false; }
      };
      const tgShow = k => { q("#a8tgr").innerHTML = `<p class="a2-hint">Bot <b>@${esc(k.bot || "?")}</b> · webhook ${k.url ? "connected" : "not connected"}${k.pending ? " · " + k.pending + " waiting" : ""}${k.lastError ? `<br><span style="color:var(--dn,#e5484d)">Last error: ${esc(k.lastError)}</span>` : ""}</p>`; };
      q("#a8tg").onclick = async e => { const b = e.currentTarget; b.disabled = true; try { tgShow(await call("admin/apitrade/tgsetup", {})); toast("Telegram connected", "ok"); } catch (x) { toast(x.message, "bad"); } b.disabled = false; };
      if (j.tg) call("admin/apitrade/tgsetup", {check: 1}).then(tgShow).catch(() => {});
      q("#a8pg").onclick = async () => {
        const text = q("#a8pt").value.trim(); if (!text) return;
        try {
          const k = await call("admin/apitrade/parse", {text}), s = k.sig;
          q("#a8pr").innerHTML = s ? `<div class="a8-row"><div class="a8-m"><b>${esc(s.base)}/${esc(s.quote)} ${esc(s.side.toUpperCase())}</b><small>Entry ${esc(s.entry ?? "market")}${s.second_entry ? " / " + esc(s.second_entry) : ""} · Targets ${esc((s.targets || []).join(", ") || "none")} · SL ${esc(s.stop_loss ?? "none")}${s.leverage ? " · " + esc(s.leverage) + "x" : ""}</small>${k.problems.length ? `<small style="color:var(--dn,#e5484d)">Not copied: ${esc(k.problems.join(", "))}</small>` : `<small>Would be copied ✅</small>`}</div></div>`
            : `<p class="a2-hint">${k.update ? `Update post: <b>${esc(k.update.act)}</b> ${esc(k.update.symbol)}${["cancel", "close"].includes(k.update.act) ? " (closes the open copies)" : " (no action)"}` : "Not a signal: nothing would happen."}</p>`;
        } catch (x) { toast(x.message, "bad"); }
      };
    }

    /* ---- allowlist ---- */
    const wlRows = () => [...q("#a8w").querySelectorAll("[data-wr]")].map(d => ({addr: d.querySelector("[data-a]").value.trim(), note: d.querySelector("[data-n]").value.trim()}));
    function drawWl(){
      const rows = wl.length ? wl : [];
      q("#a8w").innerHTML = `<div id="a8wr">${rows.map(w => `<div class="a8-wl" data-wr><input data-a type="text" value="${esc(w.addr)}" placeholder="Address" autocomplete="off" spellcheck="false" aria-label="Address"><input data-n type="text" value="${esc(w.note || "")}" placeholder="Note (optional)" autocomplete="off" aria-label="Note"><button class="a2-b sm dng" data-rm type="button" aria-label="Remove">${I("close", 14)}</button></div>`).join("") || `<p class="a2-hint">No addresses yet.</p>`}</div>
        <div class="a2-btns"><button class="a2-b" id="a8wa" type="button">+ Add address</button><button class="a2-b pri" id="a8ws" type="button">Save allowlist</button></div>
        <p class="a2-hint">Withdraw is only ever to an address on this list, and only from your own accounts.</p>`;
      const bindRm = () => q("#a8w").querySelectorAll("[data-rm]").forEach(b => b.onclick = () => { wl = wlRows(); wl.splice([...q("#a8w").querySelectorAll("[data-rm]")].indexOf(b), 1); drawWl(); });
      bindRm();
      q("#a8wa").onclick = () => { wl = wlRows(); wl.push({addr: "", note: ""}); drawWl(); const a = q("#a8w").querySelectorAll("[data-a]"); a[a.length - 1] && a[a.length - 1].focus(); };
      q("#a8ws").onclick = async e => {
        const b = e.currentTarget, rs = wlRows().filter(x => x.addr);
        if (new Set(rs.map(x => x.addr)).size !== rs.length) return toast("Duplicate address in the list", "bad");
        if (rs.some(x => x.addr.length < 20 || /\s/.test(x.addr))) return toast("Check the addresses: one looks wrong", "bad");
        b.disabled = true;
        try { const k = await call("admin/apitrade/cfg", {wl: rs}); const keep = new Map(rs.map(x => [x.addr, x.note])); wl = (k.wl || []).map(a => ({addr: a, note: keep.get(a) || ""})); toast("Allowlist saved", "ok"); drawWl(); }
        catch (x) { toast(x.message, "bad"); b.disabled = false; }
      };
    }

    /* ---- owner accounts ---- */
    const balChips = b => b ? `<div class="a8-bal"><i>Futures ${f2(b.futures)}</i><i>Spot ${f2(b.spot)}</i><i>Funding ${f2(b.funding)}</i></div>` : `<div class="a8-bal"><i>Balances not loaded</i></div>`;
    function drawOwner(){
      const L = (accts && accts.owner) || [];
      q("#a8o").innerHTML = L.length ? L.map(a => `<div class="a8-row" data-acct="${esc(a.id)}"><div class="a8-m"><b>${esc(a.label || "Account")} · ${esc(a.exName || EXN[a.ex] || a.ex)}</b><small>${stPill(a.st)}${a.reason ? " " + esc(a.reason) : ""}</small>${balChips(a.bal)}</div>
        <div class="a8-act"><button class="a2-b sm" data-rf="${esc(a.id)}" type="button">Refresh</button><button class="a2-b sm pri" data-wd="${esc(a.id)}" type="button">Withdraw</button><button class="a2-b sm dng" data-rmo="${esc(a.id)}" type="button">Remove</button></div></div>`).join("")
        : empty("No accounts connected yet.", "+ Connect account", 'data-a8cn');
      q("#a8o").querySelectorAll("[data-a8cn]").forEach(b => b.onclick = connect);
      q("#a8o").querySelectorAll("[data-rf]").forEach(b => b.onclick = async () => {
        b.disabled = true; try { const k = await call("admin/apitrade/balances", {acct: b.dataset.rf}); const a = L.find(x => x.id === b.dataset.rf); if (a) a.bal = k.bal; toast("Balances updated", "ok"); drawOwner(); } catch (x) { toast(x.message, "bad"); b.disabled = false; }
      });
      q("#a8o").querySelectorAll("[data-rmo]").forEach(b => b.onclick = async () => {
        if (!await ask("Remove account?", "The saved API key is deleted from the server. Open positions on the exchange are not closed.", "Remove", true)) return;
        try { await call("admin/apitrade/remove", {acct: b.dataset.rmo}); toast("Account removed", "ok"); loadAccts(); } catch (x) { toast(x.message, "bad"); }
      });
      q("#a8o").querySelectorAll("[data-wd]").forEach(b => b.onclick = () => withdraw(L.find(x => x.id === b.dataset.wd)));
    }

    function connect(){
      U.sheet("Connect account", `<div class="a2-sh"><p class="a2-hint">Your own account: full control, including withdraw. Use a key with an IP whitelist.</p>
        <label class="a2-f"><span>Exchange</span><select id="a8ex" class="a8-sel"><option value="binance">Binance</option><option value="bingx">BingX</option></select></label>
        ${field("Label", "a8lb", "", {type: "text", ph: "e.g. Main"})}
        <label class="a2-f"><span>API key</span><input id="a8ky" type="text" autocomplete="off" spellcheck="false"></label>
        <label class="a2-f"><span>Secret</span><input id="a8sc" type="password" autocomplete="new-password" spellcheck="false"></label>
        <label class="a2-f"><span>Passphrase (only if the exchange gives one)</span><input id="a8pp" type="password" autocomplete="new-password"></label>
        <div id="a8cr"></div><div class="a2-btns"><button class="a2-b pri" id="a8go" type="button">Connect</button></div></div>`, el => {
        const e$ = s => el.querySelector(s);
        e$("#a8go").onclick = async () => {
          const body = {ex: e$("#a8ex").value, key: e$("#a8ky").value.trim(), secret: e$("#a8sc").value.trim(), label: e$("#a8lb").value.trim() || "Main", owner: 1};
          const pass = e$("#a8pp").value.trim(); if (pass) body.pass = pass;
          if (!body.key || !body.secret) return toast("Enter the API key and secret", "bad");
          const b = e$("#a8go"); b.disabled = true; b.textContent = "Connecting…";
          try {
            const j = await call("admin/apitrade/connect", body);
            e$("#a8sc").value = ""; e$("#a8ky").value = "";
            e$("#a8cr").innerHTML = j.ok ? `<p class="a2-hint">${pill("✅ Connected", "ok")}${j.ip ? " Egress IP: <span class='a8-mono'>" + esc(j.ip) + "</span>" : ""}</p>`
              : `<p class="a2-hint">${pill("❌ Missing permissions", "bad")}</p><ul class="a2-hint">${(j.miss || []).map(m => `<li>${esc(m.label || m.k)}</li>`).join("") || "<li>Check the key and try again.</li>"}</ul>${j.ip ? `<p class="a2-hint">Whitelist this IP on the exchange: <span class="a8-mono">${esc(j.ip)}</span></p>` : ""}`;
            b.textContent = j.ok ? "Done" : "Try again"; b.disabled = false;
            if (j.ok){ b.onclick = () => U.closeLayer(); }
            loadAccts();
          } catch (x) { toast(x.message, "bad"); b.disabled = false; b.textContent = "Connect"; }
        };
      });
    }

    function withdraw(a){
      if (!a) return;
      if (!wl.filter(w => w.addr).length) return toast("Add and save an address in the allowlist first", "bad");
      U.sheet("Withdraw", `<div class="a2-sh"><p class="a2-hint">From ${esc(a.label || "Account")} (${esc(a.exName || EXN[a.ex] || a.ex)}). Only saved allowlist addresses can be chosen.</p>
        <label class="a2-f"><span>Address</span><select id="a8wa2" class="a8-sel">${wl.filter(w => w.addr).map(w => `<option value="${esc(w.addr)}">${esc(w.note ? w.note + " · " : "")}${esc(w.addr.slice(0, 8))}…${esc(w.addr.slice(-6))}</option>`).join("")}</select></label>
        <div class="a2-g2"><label class="a2-f"><span>Coin</span><input type="text" value="USDT" readonly aria-readonly="true"></label>
        <label class="a2-f"><span>Network</span><select id="a8wn" class="a8-sel">${NETS.map(n => `<option>${n}</option>`).join("")}</select></label></div>
        ${field("Amount", "a8wam", "", {step: "any", min: 0})}<div id="a8wr2"></div>
        <div class="a2-btns"><button class="a2-b pri" id="a8wgo" type="button">Withdraw</button></div></div>`, el => {
        const e$ = s => el.querySelector(s);
        e$("#a8wgo").onclick = async () => {
          const amount = +e$("#a8wam").value, address = e$("#a8wa2").value, network = e$("#a8wn").value;
          if (!(amount > 0)) return toast("Enter an amount", "bad");
          if (!await ask("Confirm withdraw", `Send ${f2(amount)} USDT on ${network} to ${address.slice(0, 10)}…${address.slice(-6)}?`, "Withdraw", true)) return;
          const b = e$("#a8wgo"); b.disabled = true;
          try { const j = await call("admin/apitrade/withdraw", {acct: a.id, coin: "USDT", network, address, amount}); toast("Withdraw sent", "ok");
            e$("#a8wr2").innerHTML = `<p class="a2-hint">${pill("✅ Sent", "ok")} ${j.txid ? `Tx id: <span class="a8-mono">${esc(j.txid)}</span>` : ""}</p>`; b.textContent = "Done"; b.onclick = () => U.closeLayer(); b.disabled = false; }
          catch (x) { toast(x.message, "bad"); b.disabled = false; }
        };
      });
    }

    /* ---- users ---- */
    function drawUsers(){
      const L = (accts && accts.users) || [];
      if (!L.length) { q("#a8u").innerHTML = empty("No user accounts connected yet."); return; }
      q("#a8u").innerHTML = dtable([
        {k: "email", l: "Email", v: a => String(a.email || a.uid || ""), f: a => `<span class="a8-mono">${esc(a.email || a.uid || "")}</span>`},
        {k: "ex", l: "Exchange", v: a => String(a.exName || a.ex || ""), f: a => esc(a.exName || EXN[a.ex] || a.ex || "")},
        {k: "st", l: "Status", v: a => String(a.st || ""), f: a => stPill(a.st) + (a.paused ? " " + pill("Paused", "warn") : "")},
        {k: "pend", l: "Pending $", c: "r", v: a => +a.pending || 0, f: a => f2(a.pending)},
        {k: "t", l: "Added", v: a => +a.t || 0, f: a => esc(tfmt(a.t))},
        {k: "x", l: "", f: a => `<button class="a2-b sm dng" data-ru="${esc(a.id)}" type="button">Remove</button>`}
      ], L, usort);
      bindSort(q("#a8u"), usort, drawUsers);
      q("#a8u").querySelectorAll("[data-ru]").forEach(b => b.onclick = async () => {
        if (!await ask("Remove this account?", "The user's saved API key is deleted and trading for them stops.", "Remove", true)) return;
        try { await call("admin/apitrade/remove", {acct: b.dataset.ru}); toast("Account removed", "ok"); loadAccts(); } catch (x) { toast(x.message, "bad"); }
      });
    }
    const usort = {k: "t", d: -1}, csort = {k: "t", d: -1};

    /* ---- commission ---- */
    let CL = [];
    function drawComm(){
      const note = `<p class="a2-hint">Commission is taken automatically from the user's app wallet every 24h; this list is for review.</p>`;
      if (!CL.length) { q("#a8c").innerHTML = empty("No commission entries yet.") + note; return; }
      q("#a8c").innerHTML = dtable([
        {k: "email", l: "Email", v: a => String(a.email || a.uid || ""), f: a => `<span class="a8-mono">${esc(a.email || a.uid || "")}</span>`},
        {k: "cycle", l: "Cycle", v: a => String(a.cycle || ""), f: a => esc(a.cycle || "")},
        {k: "net", l: "Net $", c: "r", v: a => +a.net || 0, f: a => f2(a.net)},
        {k: "share", l: "Share $", c: "r", v: a => +a.share || 0, f: a => f2(a.share)},
        {k: "status", l: "Status", v: a => String(a.status || ""), f: a => pill(a.status === "due" ? "Due" : a.status === "pending" ? "Pending" : (a.status || ""), a.status === "due" ? "warn" : "mute")},
        {k: "t", l: "Date", v: a => +a.t || 0, f: a => esc(tfmt(a.t))},
        {k: "x", l: "", f: a => a.status === "due" ? `<div class="a8-act"><button class="a2-b sm" data-ca="carry" data-id="${esc(a.id)}" type="button">Carry forward</button><button class="a2-b sm dng" data-ca="waive" data-id="${esc(a.id)}" type="button">Waive</button></div>` : ""}
      ], CL, csort) + note;
      bindSort(q("#a8c"), csort, drawComm);
      q("#a8c").querySelectorAll("[data-ca]").forEach(b => b.onclick = async () => {
        const action = b.dataset.ca;
        if (!await ask(action === "waive" ? "Waive commission?" : "Carry forward?", action === "waive" ? "This amount will not be charged." : "This amount moves to the next cycle.", action === "waive" ? "Waive" : "Carry forward", action === "waive")) return;
        b.disabled = true;
        try { await call("admin/apitrade/commaction", {id: b.dataset.id, action}); toast(action === "waive" ? "Waived" : "Carried forward", "ok"); loadComm(); } catch (x) { toast(x.message, "bad"); b.disabled = false; }
      });
    }

    async function loadAccts(){ try { accts = await call("admin/apitrade/accounts"); drawOwner(); drawUsers(); } catch (e) { err("#a8o", e); err("#a8u", e); } }
    async function loadComm(){ try { const j = await call("admin/apitrade/comm"); CL = j.list || []; drawComm(); } catch (e) { err("#a8c", e); } }

    q("#a8cn").onclick = connect;
    (async () => {
      try { const j = await call("admin/apitrade/cfg"); cfg = j; wl = (j.wl || []).map(a => ({addr: a, note: ""})); drawCfg(j); drawWl(); drawCh(j); } catch (e) { err("#a8s", e); err("#a8w", e); err("#a8ch", e); }
      loadAccts(); loadComm();
    })();
  }};
};
});
})();
