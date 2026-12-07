/* ===== API Trade LIVE layer: real exchange connection (Read + Futures only), dashboard, copy settings, history =====
   Wraps the global Pages.apitrade (js/apitrade.js stays untouched). While the server feature is OFF/unknown the original page renders.
   When Cloud.call("apitrade/state") says {on:1}, the "Exchange" tab (#/apitrade/connect, alias #/apitrade/live) becomes the live dashboard;
   every other route (Channels, My API trades, channel pages) still goes to the original page. */
(function(){
if (!window.Pages || !window.U || !Pages.apitrade || window.__apitradeLive) return;
window.__apitradeLive = true;
const orig = Pages.apitrade;
const {esc, ic, fmt, toast} = U;
const hap = (p = 8) => U.buzz && U.buzz(p);
const call = (r, b) => window.Cloud && Cloud.call ? Cloud.call(r, b || {}) : Promise.reject(new Error("Offline"));

/* ---------- feature state (loaded once, refreshed after changes) ---------- */
let ST = null, loading = null, lastTry = 0;
function load(force){
  if (loading) return loading;
  if (!force && ST) return Promise.resolve(ST);
  lastTry = Date.now();
  loading = call("apitrade/state", {}).then(s => { const was = ST && ST.on; ST = s && typeof s === "object" ? s : null; if (ST && ST.on && !was) rerouteIfOpen(); return ST; })
    .catch(() => ST).finally(() => { loading = null; });
  return loading;
}
const isOn = () => !!(ST && +ST.on);
function rerouteIfOpen(){ try { if (/^#\/apitrade\/(connect|live)/.test(location.hash)) dispatchEvent(new HashChangeEvent("hashchange")); } catch {} }
const boot = () => { try { if (window.Cloud && Cloud.on !== false) load(); } catch {} };
if (document.readyState === "loading") addEventListener("DOMContentLoaded", () => setTimeout(boot, 800)); else setTimeout(boot, 800);

/* ---------- small helpers ---------- */
const num = (v, d = 0) => { v = parseFloat(v); return isFinite(v) ? v : d; };
const usd = (v, d = 2) => (num(v) < 0 ? "-" : "") + fmt(Math.abs(num(v)), d);
const sgn = v => (num(v) > 0.004 ? "+" : num(v) < -0.004 ? "-" : "") + fmt(Math.abs(num(v)), 2);
const cls = v => num(v) > 0.004 ? "up" : num(v) < -0.004 ? "down" : "";
const when = t => { const n = num(t); return n ? new Date(n < 1e12 ? n * 1000 : n).toLocaleString("en-US", {month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false}) : ""; };
const errMsg = e => (e && e.message) || "Something went wrong. Try again.";
const EX = {binance: {name: "Binance", site: "binance.com", file: "binance.com.png"}, bingx: {name: "BingX", site: "bingx.com", file: "bingx.svg"}};
const exOf = id => EX[id] || {name: String(id || "Exchange"), file: ""};
const exLogo = (id, size = 40) => { const x = exOf(id); return `<span class="at-lg" style="width:${size}px;height:${size}px;font-size:${Math.round(size * .44)}px;border-radius:24%"><b>${esc(x.name[0])}</b>${x.file ? `<img src="assets/logos/${x.file}" alt="" loading="lazy" decoding="async" data-oe="rm">` : ""}</span>`; };
const copyTxt = (t, m) => U.copyText ? U.copyText(t, m) : toast("Copied", "ok");

/* ---------- extra styles (prefix al-) ---------- */
(function css(){
  if (document.getElementById("al-css")) return;
  const s = document.createElement("style"); s.id = "al-css";
  s.textContent = `
.al-live{display:flex;align-items:center;gap:8px;margin:12px 0 4px;padding:10px 12px;border-radius:var(--r-ctl,8px);background:var(--up-bg);color:var(--up);font-size:13px;font-weight:600}
.al-live i{width:8px;height:8px;border-radius:50%;background:var(--up);flex:none;animation:alp 1.6s infinite}
@keyframes alp{50%{opacity:.35}}
.al-stack{display:flex;flex-direction:column;gap:12px}
.al-acct{display:flex;flex-direction:column;gap:12px}
.al-ah{display:flex;align-items:center;gap:12px;min-width:0}
.al-ah>div{flex:1;min-width:0}.al-ah b{display:block;font-size:15px}.al-ah small{color:var(--muted);font-size:12px}
.al-chip{display:inline-flex;align-items:center;gap:5px;height:24px;padding:0 10px;border-radius:12px;font-size:12px;font-weight:700;background:var(--input);color:var(--muted);white-space:nowrap}
.al-chip.ok{background:var(--up-bg);color:var(--up)}.al-chip.bad{background:var(--down-bg);color:var(--down)}.al-chip.warn{background:color-mix(in srgb,var(--warn) 18%,transparent);color:var(--warn)}
.al-kv{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
.al-kv div{min-width:0}.al-kv span{display:block;font-size:11.5px;color:var(--muted)}.al-kv b{font-size:14px}
.al-row{display:flex;gap:8px;flex-wrap:wrap}.al-row .at-btn{flex:1;min-width:110px}
.al-pause{padding:10px 12px;border-radius:var(--r-ctl,8px);background:color-mix(in srgb,var(--warn) 14%,transparent);font-size:12.5px;line-height:1.45;display:flex;flex-direction:column;gap:8px}
.al-pos{display:flex;flex-direction:column;gap:8px}
.al-p{padding:10px 12px;border-radius:var(--r-ctl,8px);background:var(--input);display:grid;grid-template-columns:1fr auto;gap:4px 10px;font-size:12.5px}
.al-p b{font-size:14px}.al-p .r{text-align:right}.al-p .m{color:var(--muted);grid-column:1/-1;display:flex;gap:12px;flex-wrap:wrap}
.al-comm{display:flex;align-items:center;gap:10px;font-size:13.5px}.al-comm b{margin-left:auto}
.al-empty{display:flex;flex-direction:column;align-items:center;gap:10px;text-align:center;padding:22px 14px}
.al-empty p{color:var(--muted);font-size:13.5px;line-height:1.5;max-width:300px}
.al-wz{display:flex;flex-direction:column;gap:12px;max-height:82vh;overflow:auto;padding:2px}
.al-wh{display:flex;align-items:center;gap:10px}.al-wh h3{flex:1;font-size:17px}
.al-x{width:32px;height:32px;border-radius:50%;background:var(--input);display:inline-flex;align-items:center;justify-content:center;color:var(--text)}
.al-bar{display:flex;gap:6px}.al-bar i{flex:1;height:4px;border-radius:2px;background:var(--line-2)}.al-bar i.on{background:var(--brand)}
.al-step{font-size:12px;color:var(--muted);font-weight:600}
.al-exs{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.al-ex{display:flex;flex-direction:column;align-items:center;gap:8px;padding:16px 8px;border-radius:12px;border:1.5px solid var(--line);background:var(--card);font-weight:700;color:var(--text)}
.al-ex.on{border-color:var(--brand);background:var(--brand-soft)}
.al-g{display:flex;flex-direction:column;gap:6px}.al-g h4{display:flex;align-items:center;gap:8px;font-size:14px}
.al-g h4 em{font-style:normal;width:22px;height:22px;border-radius:50%;background:var(--brand);color:#fff;font-size:12px;display:inline-flex;align-items:center;justify-content:center;flex:none}
.al-g p{font-size:12.5px;color:var(--text-2);line-height:1.5}
.al-ip{display:flex;align-items:center;gap:8px;padding:8px 8px 8px 12px;border-radius:var(--r-ctl,8px);background:var(--input);font-weight:700;word-break:break-all}
.al-ip span{flex:1;min-width:0}.al-ip button{height:32px;padding:0 14px;border-radius:16px;background:var(--brand);color:#fff;font-weight:700;font-size:13px}
.al-fld{display:flex;flex-direction:column;gap:6px}.al-fld>span{font-size:12.5px;font-weight:600;color:var(--text-2)}
.al-fld input,.al-set input{width:100%;height:44px;padding:0 12px;border-radius:var(--r-ctl,8px);border:1px solid transparent;background:var(--input);color:var(--text);font-size:15px;outline:0;min-width:0}
.al-fld input:focus,.al-set input:focus{border-color:color-mix(in srgb,var(--brand) 60%,var(--line))}
.al-hint{font-size:11.5px;color:var(--muted)}.al-hint.bad{color:var(--down)}.al-hint.ok{color:var(--up)}
.al-cons{font-size:12px;line-height:1.5;color:var(--text-2);padding:10px 12px;border-radius:var(--r-ctl,8px);background:var(--input)}
.al-chk{display:flex;flex-direction:column;gap:8px}
.al-ci{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:var(--r-ctl,8px);background:var(--input);font-size:14px;font-weight:600}
.al-ci b{margin-left:auto;font-size:12.5px}.al-ci.ok b{color:var(--up)}.al-ci.no b{color:var(--down)}
.al-big{display:flex;flex-direction:column;align-items:center;gap:10px;text-align:center;padding:8px 0}
.al-big .c{width:64px;height:64px;border-radius:50%;background:var(--up-bg);color:var(--up);display:flex;align-items:center;justify-content:center;font-size:32px}
.al-set{display:flex;flex-direction:column;gap:16px}
.al-set .at-seg{margin:0}.al-set .at-seg button{height:34px;font-size:13px;padding:0 4px}
.al-set .lbl{font-size:12.5px;font-weight:600;color:var(--text-2);display:flex;justify-content:space-between;gap:8px}
.al-set .lbl em{font-style:normal;color:var(--muted);font-weight:500}
.al-hr{display:flex;flex-direction:column;gap:2px;padding:10px 12px;border-radius:var(--r-ctl,8px);background:var(--input);font-size:12.5px}
.al-hr .t{display:flex;justify-content:space-between;gap:8px;font-size:14px}.al-hr .m{color:var(--muted);word-break:break-all}
@media (min-width:700px){.al-stack.two{display:grid;grid-template-columns:1fr 1fr;align-items:start}}`;
  document.head.appendChild(s);
})();

/* ---------- SVG illustrations (inline, no external images) ---------- */
const sv = (vb, label, b) => `<svg viewBox="${vb}" class="at-sv" role="img" aria-label="${esc(label)}">${b}</svg>`;
const SV_OPEN = sv("0 0 300 100", "Open the exchange app, then API Management, then Create API",
  `<rect class="bx" x="12" y="8" width="52" height="84" rx="9"/><rect class="bx on" x="18" y="18" width="40" height="10" rx="3"/><rect class="bx" x="18" y="34" width="40" height="10" rx="3"/><rect class="bx" x="18" y="50" width="40" height="10" rx="3"/><circle class="fb" cx="38" cy="78" r="6"/>
   <path class="ln" d="M70 50h30"/><path class="fb" d="M104 50l-8-5v10z"/>
   <rect class="bx" x="110" y="22" width="84" height="56" rx="9"/><text x="152" y="46" text-anchor="middle" class="tb">API</text><text x="152" y="60" text-anchor="middle" class="tb">Management</text>
   <path class="ln" d="M198 50h22"/><path class="fb" d="M224 50l-8-5v10z"/>
   <rect class="fb" x="228" y="34" width="62" height="32" rx="16"/><text x="259" y="54" text-anchor="middle" class="tw">Create API</text>`);
const tog = (y, n, on, hint) => `<text x="14" y="${y + 14}" class="tb">${n}</text><rect x="92" y="${y}" width="46" height="22" rx="11" class="tg ${on ? "on" : "off"}"/><circle cx="${on ? 127 : 103}" cy="${y + 11}" r="8.5" fill="#fff"/><text x="148" y="${y + 15}" class="${on ? "tu" : "td"}">${hint}</text>`;
const SV_PERM = sv("0 0 300 100", "Turn on Read and Futures only. Withdraw stays off",
  `${tog(6, "Read", 1, "ON")}${tog(38, "Futures", 1, "ON")}${tog(70, "Withdraw", 0, "OFF - never enable")}<path class="wh" style="stroke:var(--down);stroke-width:2.4" d="M268 74l12 12M280 74l-12 12"/>`);
const SV_IP = ip => sv("0 0 300 100", "Turn on the IP whitelist and add the IP address",
  `<rect class="bx" x="12" y="10" width="276" height="34" rx="9"/><text x="24" y="31" class="tb">Restrict access to trusted IPs only</text><rect x="236" y="19" width="40" height="18" rx="9" class="tg on"/><circle cx="267" cy="28" r="7" fill="#fff"/>
   <rect class="bx on" x="12" y="56" width="214" height="32" rx="8"/><text x="24" y="76" class="tb">${esc(ip || "server IP")}</text><rect class="fb" x="234" y="56" width="54" height="32" rx="8"/><text x="261" y="76" text-anchor="middle" class="tw">Add</text>`);
const SV_FUNDS = sv("0 0 300 70", "Your funds stay on your own exchange",
  `<rect class="bx" x="10" y="12" width="110" height="46" rx="10"/><text x="65" y="32" text-anchor="middle" class="tb">Your exchange</text><text x="65" y="46" text-anchor="middle" class="ts">funds stay here</text>
   <path class="ln" d="M126 35h46"/><path class="fb" d="M176 35l-8-5v10z"/><text x="150" y="26" text-anchor="middle" class="ts">Read + Futures</text>
   <rect class="bx on" x="180" y="12" width="110" height="46" rx="10"/><text x="235" y="32" text-anchor="middle" class="tb">This app</text><text x="235" y="46" text-anchor="middle" class="ts">no withdraw access</text>`);

/* ---------- connect wizard (popup) ---------- */
function wizard(opts = {}){
  const W = {step: opts.recheck ? 4 : opts.ex ? 2 : 1, ex: opts.ex || "binance", key: "", secret: "", busy: false, err: "", res: opts.recheck ? {ok: false, miss: []} : null, id: opts.acct || null};
  const ip = () => (ST && ST.ip) || "";
  const bar = () => `<div class="al-bar" aria-hidden="true">${[1, 2, 3, 4].map(i => `<i class="${i <= W.step ? "on" : ""}"></i>`).join("")}</div>`;
  const TTL = ["", "Choose exchange", "Create your API key", "Enter your keys", W.res && W.res.ok ? "Connected" : "Check permissions"];
  const hdr = () => `<div class="al-wh"><h3>${esc(TTL[W.step])}</h3><button type="button" class="al-x" data-x aria-label="Close">${ic("close", 16)}</button></div>${bar()}<div class="al-step">Step ${W.step} of 4</div>`;
  const keyOk = k => /^[A-Za-z0-9]{16,128}$/.test(k);
  const secOk = (s, k) => s.length >= 16 && s.length <= 256 && !/\s/.test(s) && s !== k;
  function body(){
    if (W.step === 1) return `<div class="al-exs" role="radiogroup" aria-label="Exchange">${Object.keys(EX).map(id => `<button type="button" role="radio" aria-checked="${id === W.ex}" class="al-ex ${id === W.ex ? "on" : ""}" data-ex="${id}">${exLogo(id, 46)}<span>${esc(EX[id].name)}</span></button>`).join("")}</div>
      ${SV_FUNDS}<div class="al-cons">Your funds stay on your own exchange. This connects Read + Futures only, never withdraw. Commission (if any) is taken only from your in-app wallet.</div>
      <button type="button" class="at-btn primary" data-next>Continue</button>`;
    if (W.step === 2) return `<div class="al-g"><h4><em>1</em>Open your exchange app</h4><p>Go to your account, then <b>API Management</b>, then <b>Create API</b>. Choose a system generated key and give it any label.</p>${SV_OPEN}</div>
      <div class="al-g"><h4><em>2</em>Enable ONLY Read and Futures</h4><p>Switch on <b>Read</b> and <b>Futures</b>. Do <b>NOT</b> enable Withdraw. Leave every other permission off.</p>${SV_PERM}</div>
      <div class="al-g"><h4><em>3</em>Turn on the IP whitelist</h4><p>Choose restricted access and add this IP address, then save.</p>${SV_IP(ip())}
        <div class="al-ip"><span class="num" data-ipv>${esc(ip() || "IP not available yet")}</span><button type="button" data-cpip ${ip() ? "" : "disabled"}>Copy</button></div></div>
      <div class="at-btns"><button type="button" class="at-btn ghost" data-back>Back</button><button type="button" class="at-btn primary" data-next>I created the key</button></div>`;
    if (W.step === 3) return `<form class="al-stack" data-form autocomplete="off" novalidate>
      <label class="al-fld"><span>API Key</span><input type="text" data-k="key" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Paste your API key" value="${esc(W.key)}"><small class="al-hint" data-hk>16 to 128 letters and numbers.</small></label>
      <label class="al-fld"><span>API Secret</span><input type="password" data-k="secret" autocomplete="new-password" autocapitalize="off" spellcheck="false" placeholder="Paste your API secret" value="${esc(W.secret)}"><small class="al-hint" data-hs>Must be different from the key.</small></label>
      <div class="al-cons">Your funds stay on your own exchange. This connects Read + Futures only, never withdraw. Commission (if any) is taken only from your in-app wallet.</div>
      <div class="at-err" data-err role="alert">${esc(W.err)}</div>
      <div class="at-btns"><button type="button" class="at-btn ghost" data-back ${W.busy ? "disabled" : ""}>Back</button><button type="submit" class="at-btn primary" data-go ${W.busy ? "disabled" : ""}>${W.busy ? "Checking..." : "Connect " + esc(exOf(W.ex).name)}</button></div></form>`;
    const r = W.res || {}, miss = r.miss || [], has = k => !miss.some(m => m.k === k);
    if (r.ok) return `<div class="al-big"><span class="c">${ic("check", 30, 3)}</span><b style="font-size:17px">${esc(exOf(W.ex).name)} is connected</b><p class="al-hint">Read, Futures and IP whitelist confirmed.${r.bal && r.bal.futures != null ? " Futures balance: " + usd(r.bal.futures) + " USDT." : ""}</p></div><button type="button" class="at-btn primary" data-done>Done</button>`;
    const rows = [["read", "Read permission"], ["futures", "Futures permission"], ["ip", "IP whitelist"]];
    const extra = miss.filter(m => !["read", "futures", "ip"].includes(m.k));
    return `<div class="al-chk">${rows.map(([k, l]) => `<div class="al-ci ${has(k) ? "ok" : "no"}"><span>${has(k) ? "✅" : "❌"}</span>${l}<b>${has(k) ? "Confirmed" : "Missing"}</b></div>`).join("")}${extra.map(m => `<div class="al-ci no"><span>❌</span>${esc(m.label || m.k)}<b>${m.k === "nowd" ? "Turn OFF" : "Missing"}</b></div>`).join("")}</div>
      <div class="al-cons"><b>How to fix:</b> open your exchange API Management, edit this key, enable the missing items (Read and Futures only, never Withdraw), add the IP <b class="num">${esc(ip())}</b> to the whitelist, save, then tap Re-check.</div>
      <div class="at-err" data-err role="alert">${esc(W.err)}</div>
      <div class="at-btns"><button type="button" class="at-btn ghost" data-done>Close</button><button type="button" class="at-btn primary" data-re ${W.busy ? "disabled" : ""}>${W.busy ? "Checking..." : "Re-check"}</button></div>`;
  }
  let box;
  const paint = () => { if (!box) return; box.innerHTML = hdr() + body(); bind(); };
  const done = () => { hap(6); U.closeLayer && U.closeLayer(); refreshView(); };
  function bind(){
    const q = s => box.querySelector(s), qa = s => box.querySelectorAll(s);
    const x = q("[data-x]"); if (x) x.onclick = () => { hap(4); U.closeLayer && U.closeLayer(); if (W.id) refreshView(); };
    qa("[data-ex]").forEach(b => b.onclick = () => { hap(5); W.ex = b.dataset.ex; paint(); });
    qa("[data-next]").forEach(b => b.onclick = () => { hap(6); W.step++; paint(); });
    qa("[data-back]").forEach(b => b.onclick = () => { hap(4); W.step--; W.err = ""; paint(); });
    const cp = q("[data-cpip]"); if (cp) cp.onclick = () => { hap(6); copyTxt(ip(), "IP address copied"); };
    qa("[data-done]").forEach(b => b.onclick = done);
    const form = q("[data-form]");
    if (form){
      const k = form.querySelector('[data-k="key"]'), s = form.querySelector('[data-k="secret"]'), hk = q("[data-hk]"), hs = q("[data-hs]");
      const chk = () => { W.key = k.value.trim(); W.secret = s.value.trim();
        const a = !W.key || keyOk(W.key), b = !W.secret || secOk(W.secret, W.key);
        hk.className = "al-hint " + (W.key ? (a ? "ok" : "bad") : ""); hk.textContent = !W.key ? "16 to 128 letters and numbers." : a ? "Looks good." : "Use 16 to 128 letters and numbers only.";
        hs.className = "al-hint " + (W.secret ? (b ? "ok" : "bad") : ""); hs.textContent = !W.secret ? "Must be different from the key." : b ? "Looks good." : W.secret === W.key ? "The secret must not be the same as the key." : "Check the secret: no spaces, at least 16 characters."; return keyOk(W.key) && secOk(W.secret, W.key); };
      k.oninput = s.oninput = chk; chk();
      form.onsubmit = async e => { e.preventDefault(); if (W.busy) return; if (!chk()){ W.err = "Check the key and secret format."; box.querySelector("[data-err]").textContent = W.err; return; }
        W.busy = true; W.err = ""; paint();
        try { const r = await call("apitrade/connect", {ex: W.ex, key: W.key, secret: W.secret}); W.res = r || {}; W.id = r && r.id; W.secret = ""; W.key = ""; W.step = 4; hap(12); if (r && r.ok){ U.fx && U.fx("ok"); } load(true); }
        catch (er){ W.err = errMsg(er); W.step = 3; }
        W.busy = false; paint(); };
    }
    const re = q("[data-re]");
    if (re) re.onclick = async () => { if (W.busy) return; W.busy = true; W.err = ""; paint();
      try { const r = await call("apitrade/recheck", {acct: W.id}); W.res = Object.assign({}, W.res, r); if (r && r.ok){ hap(12); U.fx && U.fx("ok"); } load(true); } catch (er){ W.err = errMsg(er); }
      W.busy = false; paint(); };
  }
  U.modal(`<div class="al-wz" role="dialog" aria-label="Connect exchange"></div>`, el => { box = el.querySelector(".al-wz"); paint(); if (opts.recheck){ const b = box.querySelector("[data-re]"); if (b) b.click(); } });
}

/* ---------- copy settings sheet ---------- */
const SDEF = {lev: 20, margin: "isolated", sizeMode: "fixed", size: 20, capMax: 0, entry: "limit", tp: "smart", sl: "signal", slPct: 5, beTp: true, grace: 0.1, maxTrades: 0, alerts: {tp: true, daily: true, warn: true}};
const PRESETS = [
  ["Safe", {lev: 5, margin: "isolated", sizeMode: "risk", size: 1, entry: "limit", tp: "smart", sl: "signal", beTp: true, maxTrades: 3}],
  ["Balanced", {lev: 10, margin: "isolated", sizeMode: "pct", size: 5, entry: "limit", tp: "smart", sl: "signal", beTp: true, maxTrades: 5}],
  ["Bold", {lev: 20, margin: "isolated", sizeMode: "pct", size: 10, entry: "even", tp: "even", sl: "signal", beTp: false, maxTrades: 8}],
];
function settingsSheet(){
  const d = Object.assign({}, SDEF, (ST && ST.settings) || {}); d.alerts = Object.assign({}, SDEF.alerts, d.alerts || {});
  const seg = (f, o) => `<div class="at-seg" role="radiogroup">${o.map(([v, l]) => `<button type="button" role="radio" aria-checked="${d[f] === v}" class="${d[f] === v ? "on" : ""}" data-s="${f}" data-v="${v}">${l}</button>`).join("")}</div>`;
  const sw = (f, l, a) => `<div class="at-fld row"><label>${l}</label><button type="button" class="at-sw ${(a ? d.alerts[f] : d[f]) ? "on" : ""}" role="switch" aria-checked="${!!(a ? d.alerts[f] : d[f])}" data-sw="${f}" ${a ? 'data-al="1"' : ""} aria-label="${esc(l)}"><i></i></button></div>`;
  const unit = {fixed: "USDT per trade", pct: "% of balance", risk: "% risk per trade"}[d.sizeMode];
  const html = () => `<div class="al-set">
    <div><div class="lbl">Presets</div><div class="at-chips" style="margin-top:6px">${PRESETS.map((p, i) => `<button type="button" data-pre="${i}">${p[0]}</button>`).join("")}<button type="button" data-pre="def">Reset</button></div></div>
    ${(ST && ST.chans && ST.chans.length) ? `<div><div class="lbl">Channels to copy <em>none selected = all</em></div><div class="at-chips" style="margin-top:6px">${ST.chans.map(c => `<button type="button" data-ch="${esc(c.id)}" class="${(d.chans || []).includes(c.id) ? "on" : ""}" aria-pressed="${(d.chans || []).includes(c.id)}">${esc(c.name || c.id)}</button>`).join("")}</div></div>` : ""}
    <div><div class="lbl">Leverage <em>1 to 125x</em></div><input data-n="lev" inputmode="numeric" value="${d.lev}" style="margin:6px 0"><div class="at-chips">${[3, 5, 10, 20, 50].map(v => `<button type="button" data-lev="${v}" class="${+d.lev === v ? "on" : ""}">${v}x</button>`).join("")}</div></div>
    <div><div class="lbl">Margin mode</div>${seg("margin", [["isolated", "Isolated"], ["cross", "Cross"]])}</div>
    <div><div class="lbl">Position size</div>${seg("sizeMode", [["fixed", "Fixed"], ["pct", "% balance"], ["risk", "Risk %"]])}<input data-n="size" inputmode="decimal" value="${d.size}" style="margin-top:8px" aria-label="Size"><small class="al-hint">${unit}</small></div>
    <div><div class="lbl">Max margin per trade <em>0 = no cap</em></div><input data-n="capMax" inputmode="decimal" value="${d.capMax}" style="margin-top:6px"></div>
    <div><div class="lbl">Entry</div>${seg("entry", [["limit", "Limit"], ["market", "Market"], ["even", "Split"]])}</div>
    <div><div class="lbl">Take profit</div>${seg("tp", [["smart", "Smart"], ["even", "Even"], ["tp1_30", "TP1 30%"], ["tp1_all", "TP1 all"], ["custom", "Custom"]])}</div>
    <div><div class="lbl">Stop loss</div>${seg("sl", [["signal", "From signal"], ["fixed", "Fixed %"], ["off", "Off"]])}${d.sl === "fixed" ? `<input data-n="slPct" inputmode="decimal" value="${d.slPct}" style="margin-top:8px" aria-label="Stop loss percent"><small class="al-hint">% from entry</small>` : ""}${d.sl === "off" ? `<small class="al-hint bad">Without a stop loss a trade can lose your whole margin.</small>` : ""}</div>
    ${sw("beTp", "Move stop to entry after TP1")}
    <div><div class="lbl">Entry tolerance <em>0.05 to 0.2</em></div><input data-n="grace" inputmode="decimal" value="${d.grace}" style="margin-top:6px"></div>
    <div><div class="lbl">Max open trades <em>0 = no limit</em></div><input data-n="maxTrades" inputmode="numeric" value="${d.maxTrades}" style="margin-top:6px"></div>
    <div><div class="lbl">Alerts</div>${sw("tp", "Take profit hit", 1)}${sw("daily", "Daily summary", 1)}${sw("warn", "Risk warnings", 1)}</div>
    <div class="at-err" data-err role="alert"></div><button type="button" class="at-btn primary" data-save>Save settings</button></div>`;
  U.sheet("Copy settings", `<div data-sbox></div>`, el => {
    const box = el.querySelector("[data-sbox]");
    const grab = () => box.querySelectorAll("[data-n]").forEach(i => d[i.dataset.n] = i.value.trim());
    const paint = () => { box.innerHTML = html(); bind(); };
    function bind(){
      box.querySelectorAll("[data-s]").forEach(b => b.onclick = () => { grab(); hap(4); d[b.dataset.s] = b.dataset.v; paint(); });
      box.querySelectorAll("[data-lev]").forEach(b => b.onclick = () => { grab(); hap(4); d.lev = +b.dataset.lev; paint(); });
      box.querySelectorAll("[data-ch]").forEach(b => b.onclick = () => { grab(); hap(4); const id = b.dataset.ch, L = (d.chans || []).filter(x => x !== id); if (L.length === (d.chans || []).length) L.push(id); d.chans = L; paint(); });
      box.querySelectorAll("[data-sw]").forEach(b => b.onclick = () => { grab(); hap(5); const f = b.dataset.sw; if (b.dataset.al) d.alerts[f] = !d.alerts[f]; else d[f] = !d[f]; paint(); });
      box.querySelectorAll("[data-pre]").forEach(b => b.onclick = () => { hap(6); const p = b.dataset.pre; Object.assign(d, p === "def" ? SDEF : PRESETS[+p][1]); if (p === "def") d.alerts = Object.assign({}, SDEF.alerts); paint(); });
      box.querySelector("[data-save]").onclick = async e => {
        grab(); const er = box.querySelector("[data-err]");
        const lev = Math.round(num(d.lev)), size = num(d.size), cap = num(d.capMax), slp = num(d.slPct), gr = num(d.grace), mt = Math.round(num(d.maxTrades));
        if (lev < 1 || lev > 125) return er.textContent = "Leverage must be 1 to 125.";
        if (!(size > 0)) return er.textContent = "Enter a position size above 0.";
        if (d.sizeMode !== "fixed" && size > 100) return er.textContent = "Percent size cannot be above 100.";
        if (cap < 0 || mt < 0) return er.textContent = "Values cannot be negative.";
        if (d.sl === "fixed" && !(slp > 0 && slp < 100)) return er.textContent = "Stop loss percent must be between 0 and 100.";
        if (gr < 0.05 || gr > 0.2) return er.textContent = "Entry tolerance must be 0.05 to 0.2.";
        const patch = {lev, margin: d.margin, sizeMode: d.sizeMode, size, capMax: cap, entry: d.entry, tp: d.tp, sl: d.sl, slPct: slp, beTp: !!d.beTp, grace: gr, maxTrades: mt, alerts: d.alerts, chans: d.chans || []};
        e.currentTarget.disabled = true;
        try { const r = await call("apitrade/settings", {patch}); if (ST) ST.settings = (r && r.settings) || patch; hap(10); toast("Settings saved", "ok"); U.closeLayer && U.closeLayer(); }
        catch (x){ er.textContent = errMsg(x); box.querySelector("[data-save]").disabled = false; }
      };
    }
    paint();
  });
}

/* ---------- history sheet ---------- */
function historySheet(){
  U.sheet("History", `<div class="al-stack" data-hbox><p class="al-hint">Loading...</p></div>`, el => {
    const box = el.querySelector("[data-hbox]");
    call("apitrade/history", {}).then(r => {
      const h = (r && r.history) || [], c = (r && r.commissions) || [];
      const trades = h.length ? h.map(t => { const p = num(t.pnl != null ? t.pnl : t.profit);
        return `<div class="al-hr"><div class="t"><b>${esc(t.symbol || t.sym || "")} ${esc(String(t.side || ""))}</b><b class="num ${cls(p)}">${sgn(p)} USDT</b></div><div class="m">${t.entry != null ? "Entry " + esc(String(t.entry)) : ""}${t.exit != null ? " / Exit " + esc(String(t.exit)) : ""} ${esc(when(t.closed || t.t))}</div></div>`; }).join("") : `<p class="al-hint">No closed trades yet.</p>`;
      const coms = c.length ? c.map(m => `<div class="al-hr"><div class="t"><b>${esc(String(m.cycle || ""))}</b><b class="num">${usd(m.share)} USDT</b></div><div class="m">Net ${sgn(m.net)} USDT / Status: ${esc(String(m.status || "pending"))}${m.txid ? " / Tx " + esc(String(m.txid)) : ""}</div></div>`).join("") : `<p class="al-hint">No commission cycles yet.</p>`;
      box.innerHTML = `<div class="at-h3" style="margin-top:0">Closed trades</div>${trades}<div class="at-h3">Commission</div>${coms}`;
    }).catch(e => { box.innerHTML = `<div class="at-err" role="alert">${esc(errMsg(e))}</div>`; });
  });
}

/* ---------- dashboard (Exchange tab) ---------- */
const head = () => `<div class="tabs pd-strip at-strip"><a class="tab" href="#/futures/BTCUSDT">USDⓈ-M</a><a class="tab" href="#/spot/BTCUSDT">Spot</a><a class="tab" href="#/trade/BTCUSDT">Up / Down</a><a class="tab tab-hot" href="#/predict">Prediction</a><a class="tab tab-hot" href="#/racer">Money Game</a><a class="tab" href="#/options">Options</a><a class="tab" href="#/copy">AI Copy Trading</a><button type="button" class="tab on">API Trade</button></div>`;
const tabs = () => `<nav class="at-sub" aria-label="API Trade sections">${[["", "Channels"], ["trades", "My API trades"], ["connect", "Exchange"]].map(([k, l]) => `<a href="#/apitrade${k ? "/" + k : ""}" class="${k === "connect" ? "on" : ""}" ${k === "connect" ? 'aria-current="page"' : ""}>${l}</a>`).join("")}</nav>`;
let viewRoot = null;
function refreshView(){ load(true).then(() => { if (viewRoot && viewRoot.isConnected) paint(viewRoot); }); }
const chip = a => a.paused ? `<span class="al-chip warn">Paused</span>` : a.st === "ok" ? `<span class="al-chip ok"><i class="at-dot" style="margin:0"></i>Connected</span>` : a.st === "bad" ? `<span class="al-chip bad">Needs attention</span>` : `<span class="al-chip">Pending</span>`;
function acctCard(a){
  const bal = a.bal && typeof a.bal === "object" ? a.bal.futures : a.bal;
  return `<div class="at-card al-acct" data-acct="${esc(a.id)}">
    <div class="al-ah">${exLogo(a.ex, 42)}<div><b>${esc(a.exName || exOf(a.ex).name)}</b><small>${esc(a.label || "")}</small></div>${chip(a)}</div>
    <div class="al-kv"><div><span>Futures balance</span><b class="num">${bal != null ? usd(bal) : "--"} <small>USDT</small></b></div><div><span>Open copies</span><b class="num">${((ST && ST.open) || []).filter(t => t && t.acct === a.id).length}</b></div><div><span>Profit share due</span><b class="num">$${usd(a.pending)}</b></div></div>
    ${a.hold ? `<div class="al-pause"><span>New copies are paused: the profit share is unpaid. Add USDT to your Funding wallet. It is settled automatically and copying resumes.</span><button type="button" class="at-btn primary sm" data-dep>Deposit</button></div>`
      : a.paused || a.st === "bad" ? `<div class="al-pause"><span>${esc(a.reason || (a.paused ? "Copying is paused for this account. Check your key permissions and IP whitelist." : "This key needs attention."))}</span><button type="button" class="at-btn primary sm" data-rc="${esc(a.id)}">Re-check</button></div>` : ""}
    <div class="al-row"><button type="button" class="at-btn ghost sm" data-pos="${esc(a.id)}">Positions</button><button type="button" class="at-btn ghost sm" data-rm="${esc(a.id)}" style="color:var(--down)">Remove</button></div>
    <div class="al-pos" data-pl="${esc(a.id)}" hidden></div></div>`;
}
function posHtml(list){
  if (!list.length) return `<p class="al-hint">No open positions on this account.</p>`;
  return list.map(p => { const L = String(p.side).toLowerCase().startsWith("l") || String(p.side).toLowerCase() === "buy";
    return `<div class="al-p"><div><b>${esc(p.symbol)}</b> <span class="${L ? "up" : "down"}" style="font-weight:700">${L ? "Long" : "Short"}</span> <span class="al-hint">${num(p.lev)}x</span></div><div class="r"><b class="num ${cls(p.pnl)}">${sgn(p.pnl)}</b></div>
    <div class="m"><span>Size ${fmt(num(p.contracts), 4)}</span><span>Entry ${fmt(num(p.entry), 4)}</span><span>Mark ${fmt(num(p.mark), 4)}</span><span>Margin ${usd(p.margin)}</span>${p.liq ? `<span>Liq. ${fmt(num(p.liq), 4)}</span>` : ""}</div></div>`; }).join("");
}
function paint(root){
  const s = ST || {}, accts = s.accounts || [];
  const pend = accts.reduce((x, a) => x + num(a.pending), 0);
  const gh = s.graceUntil ? Math.max(0, Math.ceil((s.graceUntil - Date.now()) / 3600e3)) : 0;
  const comm = `<div class="at-card al-comm"><span>${ic("info", 16)}</span><span>Profit share ${num(s.comm)}%</span><b class="num">$${usd(s.pendingUsd != null ? s.pendingUsd : s.pending != null && typeof s.pending !== "object" ? s.pending : 0)} pending</b></div>`
    + (gh && !s.onHold ? `<div class="al-pause" style="margin-top:8px"><span>Your Funding wallet is too low for the profit share. Add USDT within ${gh}h or new copies pause.</span><button type="button" class="at-btn primary sm" data-dep>Deposit</button></div>` : "");
  const list = accts.length ? `<div class="al-stack ${accts.length > 1 ? "two" : ""}">${accts.map(acctCard).join("")}</div>${comm}
    <div class="al-row" style="margin-top:12px"><button type="button" class="at-btn ghost" data-set>Settings</button><button type="button" class="at-btn ghost" data-hist>History</button><button type="button" class="at-btn primary" data-add>Add exchange</button></div>`
    : `<div class="at-card al-empty"><svg width="56" height="56" viewBox="0 0 24 24" fill="none" stroke="var(--brand)" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg><b style="font-size:16px">Connect your exchange</b><p>Link a Read + Futures API key so signals can trade on your own exchange account. Funds never leave it.</p><button type="button" class="at-btn primary" data-add>Connect exchange</button></div>`;
  root.innerHTML = `${head()}${tabs()}<div class="al-live"><i></i><span>Live — trades run on your own connected exchange account.</span></div>${list}
    <p class="at-fine">Risk tip: start small, keep leverage low, and keep a stop loss. You can lose the money you put in a trade.</p>`;
  bind(root);
}
function bind(root){
  root.onclick = async e => {
    const t = e.target, b = sel => t.closest(sel);
    if (b("[data-add]")){ hap(8); return wizard(); }
    if (b("[data-set]")){ hap(6); return settingsSheet(); }
    if (b("[data-hist]")){ hap(6); return historySheet(); }
    if (b("[data-dep]")){ hap(6); location.hash = "#/deposit"; return; }
    const rc = b("[data-rc]"); if (rc){ hap(8); const a = (ST.accounts || []).find(x => x.id === rc.dataset.rc); return wizard({ex: a && a.ex, acct: rc.dataset.rc, recheck: 1}); }
    const rm = b("[data-rm]"); if (rm){ hap(8); const id = rm.dataset.rm;
      return U.modal(`<div class="al-wz"><h3>Remove this exchange?</h3><p class="al-hint" style="font-size:13px">Copying stops for this account. Your funds stay on your exchange. You can delete the API key there too.</p><div class="at-btns"><button type="button" class="at-btn ghost" data-no>Cancel</button><button type="button" class="at-btn sell" data-yes>Remove</button></div><div class="at-err" data-err role="alert"></div></div>`, el => {
        el.querySelector("[data-no]").onclick = () => U.closeLayer && U.closeLayer();
        el.querySelector("[data-yes]").onclick = async ev => { ev.currentTarget.disabled = true; try { await call("apitrade/remove", {acct: id}); hap(10); toast("Exchange removed", "ok"); U.closeLayer && U.closeLayer(); refreshView(); } catch (x){ el.querySelector("[data-err]").textContent = errMsg(x); ev.currentTarget.disabled = false; } };
      }); }
    const ps = b("[data-pos]"); if (ps){ hap(5); const id = ps.dataset.pos, box = root.querySelector(`[data-pl="${CSS.escape(id)}"]`); if (!box) return;
      if (!box.hidden && !ps.dataset.again){ box.hidden = true; ps.textContent = "Positions"; return; }
      box.hidden = false; box.innerHTML = `<p class="al-hint">Loading...</p>`; ps.textContent = "Hide positions";
      try { const r = await call("apitrade/positions", {acct: id}); box.innerHTML = `<div class="al-row"><button type="button" class="at-btn ghost sm" data-pr="${esc(id)}">Refresh</button></div>${posHtml((r && r.positions) || [])}`; }
      catch (x){ box.innerHTML = `<div class="at-err" role="alert">${esc(errMsg(x))}</div>`; } return; }
    const pr = b("[data-pr]"); if (pr){ hap(5); const id = pr.dataset.pr, btn = root.querySelector(`[data-pos="${CSS.escape(id)}"]`); if (btn){ btn.dataset.again = "1"; btn.click(); delete btn.dataset.again; } }
  };
}
function liveScreen(){
  return {html: `<div class="at-root al-root"><p class="al-hint" style="padding:20px 0">Loading...</p></div>`, title: "API Trade",
    mount(view){ const r = view.querySelector(".al-root") || view; viewRoot = r; paint(r); load(true).then(() => { if (r.isConnected) paint(r); }); },
    unmount(){ viewRoot = null; }};
}

/* ---------- wrap the original page ---------- */
Pages.apitrade = (params = []) => {
  if (!ST && !loading && Date.now() - lastTry > 20000) load();
  if (isOn() && (params[0] === "connect" || params[0] === "live")) return liveScreen();
  return orig(params);
};
window.APITRADE_LIVE = {state: () => ST, load, wizard, settings: settingsSheet, history: historySheet};
})();
