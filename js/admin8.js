/* ===== v8.9.3 admin part 8 (admin-only bundle): API Trade core
   Shared helpers for the API Trade pages (X.at), the top tab strip (also shown on the admin Overview), the "API Trade" overview page
   (on/off, commission, minimum, server IP, executor / vault / Telegram status) and the "Profit share" page (commission review).
   The other pages (My Accounts, User API accounts, Signal channels, Telegram bot, Sign-ins, App errors) are in js/admin9.js.
   Server: backend/eng_apitrade.js, backend/eng_atbot.js. Registers through onAdmin (js/admload.js). */
(function(){
const reg = fn => { if (typeof window.onAdmin === "function") window.onAdmin(fn); else if (window.Admin2) fn(window.Admin2); };
reg(X => {
if (!X || !X.V || !window.U || !(window.Cloud && Cloud.on)) return;
const {V, I, esc, card, secH, field, tog, empty, pill, TIPS, dtable, bindSort} = X;
const {toast} = U;
const call = (r, b) => Cloud.call(r, b || {});
const f2 = v => (Math.round((+v || 0) * 100) / 100).toLocaleString("en-US", {minimumFractionDigits: 2, maximumFractionDigits: 2});
const tfmt = t => { try { return t ? new Date(t).toLocaleString("en-US", {month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false}) : ""; } catch { return ""; } };
const EXN = {binance: "Binance", bingx: "BingX", bybit: "Bybit", okx: "OKX", bitget: "Bitget", gate: "Gate", kucoin: "KuCoin", kraken: "Kraken", htx: "HTX", phemex: "Phemex"};
const ST = {ok: ["Connected", "ok"], bad: ["Not working", "bad"], pending: ["Checking", "warn"]};
const stPill = s => { const [t, c] = ST[s] || [s || "Unknown", "mute"]; return pill(t, c); };
const okPill = (on, a, b) => pill(on ? "✅ " + a : "❌ " + b, on ? "ok" : "bad");
const ask = async (t, m, ok, danger) => { try { return await U.confirmBox(t, m, ok, danger); } catch { return false; } };
const exLogo = (ex, sz = 36) => { const n = esc(EXN[ex] || ex || "?"); return `<span class="a8-lg" style="width:${sz}px;height:${sz}px" aria-hidden="true"><b>${esc(String(EXN[ex] || ex || "?").slice(0, 1).toUpperCase())}</b><img src="assets/logos/ex/${esc(ex)}.png" alt="" width="${sz}" height="${sz}" loading="lazy" data-oe="rm"></span>`; };
const copyTxt = async t => { try { await navigator.clipboard.writeText(String(t)); toast("Copied", "ok"); } catch { toast("Copy failed", "bad"); } };
/* uid -> email (users already known to the panel), else a short id */
const userOf = uid => { try { const l = (X.A && X.A.accounts && X.A.accounts()) || []; return l.find(u => u.id === uid) || null; } catch { return null; } };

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
.a8-lg{position:relative;flex:none;display:inline-grid;place-items:center;border-radius:50%;background:var(--input);border:1px solid var(--line);overflow:hidden;font-size:15px;color:var(--text-2)}
.a8-lg img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;background:#fff}
.a9-strip{min-width:0;order:-2}.a9-strip .tabs{gap:18px;padding:0 2px;-webkit-overflow-scrolling:touch}.a9-strip .tab{flex:none}
.a9-cap{font-size:11.5px;color:var(--muted);margin:0 2px 2px;font-weight:600;letter-spacing:.2px}
.a8-tiles{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.a8-tile{display:block;padding:12px;border-radius:10px;background:var(--input);border:1px solid var(--line);min-width:0;color:inherit;text-decoration:none}
.a8-tile b{display:block;font-size:20px}.a8-tile span{font-size:12px;color:var(--muted)}
@media(max-width:560px){.a8-wl{grid-template-columns:1fr auto}.a8-wl input:nth-child(2){grid-column:1/2}}`;
    document.head.appendChild(st);
  }
} catch {}

/* ---- top tab strip (admin Overview + every API Trade page) ---- */
const PAGES = [["apitrade", "API Trade"], ["myaccounts", "My Accounts"], ["userapi", "User API accounts"], ["channels", "Signal channels"], ["tgbot", "Telegram bot"], ["signins", "Sign-ins"], ["apperrors", "App errors"], ["profit", "Profit share"]];
const strip = (on, cap) => `<nav class="a9-strip s3" aria-label="API Trade pages">${cap ? `<p class="a9-cap">API Trade tools</p>` : ""}<div class="tabs pd-strip">${PAGES.map(([k, t]) => `<a class="tab${k === on ? " on" : ""}" href="#/admin/${k}"${k === on ? ' aria-current="page"' : ""}>${esc(t)}</a>`).join("")}</div></nav>`;
const stripMount = r => { try { const t = r.querySelector(".a9-strip .tab.on"); if (t && t.scrollIntoView) t.scrollIntoView({inline: "center", block: "nearest"}); } catch {} };
const page = (key, title, layout, build) => { V[key] = (...a) => { const o = build(...a); const mt = o.mount; return Object.assign({title, noMode: true, layout}, o, {html: strip(key) + o.html, mount(r){ stripMount(r); mt && mt(r); }}); }; X.ROUTES[key] = key; };

/* the strip on top of the Overview (patch, admin2 is not rewritten) */
if (!V.dash.__at){
  const d0 = V.dash;
  V.dash = (...a) => { const o = d0(...a); const mt = o.mount; return Object.assign({}, o, {html: strip(null, true) + o.html, mount(r){ stripMount(r); mt && mt(r); }}); };
  V.dash.__at = 1;
}

X.at = {call, f2, tfmt, EXN, stPill, okPill, ask, exLogo, copyTxt, userOf, page, strip, PAGES, toast};

X.addSec({k: "apitrade", t: "API Trade", i: "bolt", d: "Exchange accounts, signal channels, Telegram bot, profit share", tip: "apitrade"});
TIPS.apitrade = ["API Trade", "<p>Users connect their own exchange account with a trade-only API key; the server trades for them. Their funds stay on their exchange.</p><p>The tab strip at the top opens each part: <b>My Accounts</b>, <b>User API accounts</b>, <b>Signal channels</b>, <b>Telegram bot</b>, <b>Sign-ins</b>, <b>App errors</b> and <b>Profit share</b>.</p><p><b>Executor</b> and <b>Key vault</b> are Worker secrets (PROXY_URL, PROXY_SECRET, API_VAULT_KEY). Without them nothing can connect.</p><p><b>Withdraw</b> works only from your own accounts and only to an address saved in the allowlist.</p><p><b>Profit share</b> is taken from the user's app wallet every 24 hours; use Carry forward or Waive for a due amount.</p>"];

/* ================= API Trade overview ================= */
page("apitrade", "API Trade", "c2", () => ({
  html: card(secH(I("cog", 18), "Settings", "apitrade"), `<div id="a8s"><p class="a2-hint a2-ld">Loading…</p></div>`, "s2")
    + card(secH(I("list", 18), "At a glance"), `<div id="a8g"><p class="a2-hint a2-ld">Loading…</p></div>`, "s2")
    + card(secH(I("trade", 18), "Copy stats"), `<div id="a8st"><p class="a2-hint a2-ld">Loading…</p></div>`, "s2"),
  mount(r){
    const q = s => r.querySelector(s);
    const err = (id, e) => { const b = q(id); if (b) b.innerHTML = empty(esc((e && e.message) || "Could not load")); };
    function drawCfg(j){
      const c = j.cfg || {};
      q("#a8s").innerHTML = `<div class="a8-chips">${okPill(j.proxy, "Executor: connected", "Executor: not set")}${okPill(j.vault, "Key vault: ready", "Key vault: not set")}${okPill(j.tg, "Telegram: secrets set", "Telegram: not set")}</div>
        ${!j.proxy || !j.vault ? `<p class="a2-hint">Set the Worker secrets ${!j.proxy ? "PROXY_URL, PROXY_SECRET" : ""}${!j.proxy && !j.vault ? " and " : ""}${!j.vault ? "API_VAULT_KEY" : ""} and redeploy.</p>` : ""}
        ${tog("a8on", +c.on === 1 || c.on === true, "API Trade", "Lets users connect an exchange account and trade through the server")}
        <div class="a2-g2">${field("Commission % (0 to 90)", "a8cm", c.comm ?? 0, {step: "any", min: 0})}${field("Minimum due (USD)", "a8mn", c.min ?? 0, {step: "any", min: 0})}</div>
        ${field("Egress IP users must whitelist", "a8ip", c.ip || "", {type: "text", ph: "e.g. 203.0.113.10"})}
        ${field("Blocked coins (never copied, comma separated)", "a8bk", (c.blk || []).join(", "), {type: "text", ph: "e.g. PEPE, LUNA"})}
        <div class="a2-btns"><button class="a2-b pri" id="a8sv" type="button">Save settings</button></div>`;
      q("#a8sv").onclick = async e => {
        const b = e.currentTarget, comm = +q("#a8cm").value, min = +q("#a8mn").value;
        if (!(comm >= 0 && comm <= 90)) return toast("Commission must be 0 to 90", "bad");
        if (!(min >= 0)) return toast("Minimum due must be 0 or more", "bad");
        b.disabled = true;
        try { await call("admin/apitrade/cfg", {set: {on: q("#a8on").checked ? 1 : 0, comm, min, ip: q("#a8ip").value.trim(), blk: q("#a8bk").value}}); toast("Settings saved", "ok"); }
        catch (x) { toast(x.message, "bad"); }
        b.disabled = false;
      };
    }
    function drawGlance(j, ac, bot, cl){
      const own = (ac && ac.owner) || [], us = (ac && ac.users) || [], due = (cl || []).filter(x => x.status === "due");
      const dueSum = due.reduce((a, x) => a + (+x.share || 0), 0);
      q("#a8g").innerHTML = `<div class="a8-tiles">
        <a class="a8-tile" href="#/admin/myaccounts"><b>${own.length}</b><span>My accounts · ${own.filter(a => a.st === "ok" && !a.paused).length} copying</span></a>
        <a class="a8-tile" href="#/admin/userapi"><b>${us.length}</b><span>User API accounts · ${us.filter(a => a.st === "ok").length} working</span></a>
        <a class="a8-tile" href="#/admin/channels"><b>${((j.cfg && j.cfg.chans) || []).length}</b><span>Signal channels</span></a>
        <a class="a8-tile" href="#/admin/tgbot"><b>${bot ? bot.chats.length : "–"}</b><span>Linked Telegram chats</span></a>
        <a class="a8-tile" href="#/admin/profit"><b>${f2(dueSum)}</b><span>Profit share due (USD)${due.length ? " · " + due.length : ""}</span></a>
        <a class="a8-tile" href="#/admin/signins"><b>${I("pulse", 20)}</b><span>Sign-ins (IP / country)</span></a></div>
        <p class="a2-hint">Server IP for users to whitelist: <span class="a8-mono">${esc((j.cfg && j.cfg.ip) || "not set")}</span></p>`;
    }
    call("admin/apitrade/stats").then(k => {
      const t = k.totals || {}, pcl = v => `<span class="${(+v || 0) >= 0 ? "up" : "down"}">${(+v || 0) >= 0 ? "+" : "-"}${f2(Math.abs(+v || 0))}</span>`;
      const rows = (l, nm) => (l || []).length ? l.map(x => `<div class="a8-row"><div class="a8-m"><b>${nm(x)}</b><small>${+x.trades || 0} trades · ${+x.wins || 0} wins</small></div><b>${pcl(x.pnl)}</b></div>`).join("") : `<p class="a2-hint">No data yet.</p>`;
      q("#a8st").innerHTML = `<div class="a8-tiles"><div class="a8-tile"><b>${+t.open || 0}</b><span>Open copies</span></div><div class="a8-tile"><b>${+t.closed || 0}</b><span>Closed copies</span></div><div class="a8-tile"><b>${pcl(t.pnl)}</b><span>Total PnL (USD)</span></div><div class="a8-tile"><b>${f2(t.commPaid)} / ${f2(t.commDue)}</b><span>Profit share paid / due</span></div></div>
        <p class="a2-hint"><b>Top users, 30 days</b></p>${rows(k.top, x => esc(x.email || String(x.uid || "").slice(0, 10)))}
        <p class="a2-hint"><b>Channels</b></p>${rows(k.channels, x => esc(x.name || x.id))}
        ${(k.parseFails || []).length ? `<p class="a2-hint"><b>Recent posts that could not be copied</b></p>${k.parseFails.slice(0, 8).map(x => `<div class="a8-row"><div class="a8-m"><b>${esc(x.ch)}</b><small>${esc((x.bad || []).join(", "))} · ${esc(tfmt(x.t))}</small></div></div>`).join("")}` : ""}`;
    }).catch(e => { const b = q("#a8st"); if (b) b.innerHTML = empty(esc((e && e.message) || "Could not load")); });
    (async () => {
      let j = null;
      try { j = await call("admin/apitrade/cfg"); drawCfg(j); } catch (e) { err("#a8s", e); err("#a8g", e); return; }
      const [ac, bot, cl] = await Promise.all([call("admin/apitrade/accounts").catch(() => null), call("admin/atbot/state").catch(() => null), call("admin/apitrade/comm").then(x => x.list || []).catch(() => [])]);
      drawGlance(j, ac, bot, cl);
    })();
  }
}));

/* ================= Profit share (commission review) ================= */
page("profit", "Profit share", "c1", () => ({
  html: card(secH(I("fin", 18), "Profit share"), `<div id="a8c"><p class="a2-hint a2-ld">Loading…</p></div>`),
  mount(r){
    const q = s => r.querySelector(s);
    const csort = {k: "t", d: -1};
    let CL = [];
    const link = a => { const u = userOf(a.uid); return a.uid ? `<a class="a8-mono" href="#/admin/user/${esc(a.uid)}">${esc(a.email || (u && u.email) || String(a.uid).slice(0, 10))}</a>` : esc(a.email || ""); };
    function draw(){
      const note = `<p class="a2-hint">Profit share is taken automatically from the user's app wallet every 24h; this list is for review.</p>`;
      if (!CL.length) { q("#a8c").innerHTML = empty("No profit share entries yet.") + note; return; }
      const due = CL.filter(x => x.status === "due"), sum = due.reduce((a, x) => a + (+x.share || 0), 0);
      q("#a8c").innerHTML = `<div class="a8-chips">${pill("Due: " + f2(sum) + " USD", sum ? "warn" : "mute")}${pill(due.length + " waiting", "mute")}${pill(CL.length + " entries", "mute")}</div>` + dtable([
        {k: "email", l: "Email", v: a => String(a.email || a.uid || ""), f: a => link(a)},
        {k: "cycle", l: "Cycle", v: a => String(a.cycle || ""), f: a => esc(a.cycle || "")},
        {k: "net", l: "Net $", c: "r", v: a => +a.net || 0, f: a => f2(a.net)},
        {k: "share", l: "Share $", c: "r", v: a => +a.share || 0, f: a => f2(a.share)},
        {k: "status", l: "Status", v: a => String(a.status || ""), f: a => pill(a.status === "due" ? "Due" : a.status === "pending" ? "Pending" : (a.status || ""), a.status === "due" ? "warn" : "mute")},
        {k: "t", l: "Date", v: a => +a.t || 0, f: a => esc(tfmt(a.t))},
        {k: "x", l: "", f: a => a.status === "due" ? `<div class="a8-act"><button class="a2-b sm" data-ca="carry" data-id="${esc(a.id)}" type="button">Carry forward</button><button class="a2-b sm dng" data-ca="waive" data-id="${esc(a.id)}" type="button">Waive</button></div>` : ""}
      ], CL, csort) + note;
      bindSort(q("#a8c"), csort, draw);
      q("#a8c").querySelectorAll("[data-ca]").forEach(b => b.onclick = async () => {
        const action = b.dataset.ca;
        if (!await ask(action === "waive" ? "Waive profit share?" : "Carry forward?", action === "waive" ? "This amount will not be charged." : "This amount moves to the next cycle.", action === "waive" ? "Waive" : "Carry forward", action === "waive")) return;
        b.disabled = true;
        try { await call("admin/apitrade/commaction", {id: b.dataset.id, action}); toast(action === "waive" ? "Waived" : "Carried forward", "ok"); load(); } catch (x) { toast(x.message, "bad"); b.disabled = false; }
      });
    }
    async function load(){ try { const j = await call("admin/apitrade/comm"); CL = j.list || []; draw(); } catch (e) { q("#a8c").innerHTML = empty(esc((e && e.message) || "Could not load")); } }
    load();
  }
}));
});
})();
