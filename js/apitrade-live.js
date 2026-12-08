/* ===== API Trade v9: channels, per-channel copy, positions, history, exchange (all data from the server; Real mode only) =====
   Routes: #/apitrade (channels) · /positions (alias /trades) · /history · /connect (alias /live) · /ch/<id> */
(function(){
if (!window.Pages || !window.U || !Pages.apitrade || window.__apitradeLive) return;
window.__apitradeLive = true;
const {esc, ic, fmt, toast} = U;
const hap = (p = 8) => U.buzz && U.buzz(p);
const call = (r, b) => window.Cloud && Cloud.call ? Cloud.call(r, b || {}) : Promise.reject(new Error("Offline"));

/* ---------- feature state (loaded once, refreshed after changes) ---------- */
let ST = null, loading = null, lastTry = 0;
function load(force){
  if (loading) return loading;
  if (!force && ST) return Promise.resolve(ST);
  lastTry = Date.now();
  loading = call("apitrade/state", {}).then(s => { ST = s && typeof s === "object" ? s : null; return ST; })
    .catch(() => ST).finally(() => { loading = null; });
  return loading;
}
const isOn = () => !!(ST && +ST.on);
const boot = () => { try { if (window.Cloud && Cloud.on !== false && window.Auth && Auth.me && Auth.me()) load(); } catch {} };
if (document.readyState === "loading") addEventListener("DOMContentLoaded", () => setTimeout(boot, 800)); else setTimeout(boot, 800);

/* ---------- small helpers ---------- */
const num = (v, d = 0) => { v = parseFloat(v); return isFinite(v) ? v : d; };
const usd = (v, d = 2) => (num(v) < 0 ? "-" : "") + fmt(Math.abs(num(v)), d);
const sgn = v => (num(v) > 0.004 ? "+" : num(v) < -0.004 ? "-" : "") + fmt(Math.abs(num(v)), 2);
const cls = v => num(v) > 0.004 ? "up" : num(v) < -0.004 ? "down" : "";
const when = t => { const n = num(t); return n ? new Date(n < 1e12 ? n * 1000 : n).toLocaleString("en-US", {month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false}) : ""; };
const errMsg = e => (e && e.message) || "Something went wrong. Try again.";
const FB_EXS = [["binance", "Binance", "rec"], ["bingx", "BingX", "rec"], ["bybit", "Bybit", "sup"], ["okx", "OKX", "sup", 1], ["bitget", "Bitget", "sup", 1],
  ["gate", "Gate", "other"], ["kucoin", "KuCoin", "other", 1], ["kraken", "Kraken", "other"], ["htx", "HTX", "other"], ["phemex", "Phemex", "other"]].map(x => ({id: x[0], name: x[1], tier: x[2], pass: !!x[3]}));
const exList = () => (ST && Array.isArray(ST.exs) && ST.exs.length ? ST.exs : FB_EXS);
const exOf = id => exList().find(x => x.id === id) || FB_EXS.find(x => x.id === id) || {id, name: String(id || "Exchange"), tier: "other", pass: false};
const exLogo = (id, size = 40) => { const x = exOf(id); return `<span class="at-lg" style="width:${size}px;height:${size}px;font-size:${Math.round(size * .44)}px;border-radius:24%"><b>${esc(String(x.name || "?")[0])}</b><img src="assets/logos/ex/${esc(x.id)}.png" alt="" loading="lazy" decoding="async" data-oe="rm"></span>`; };
const ago = t => { let n = num(t); if (!n) return ""; if (n < 1e12) n *= 1000; const d = Math.max(0, Date.now() - n); return d < 60e3 ? "Just now" : d < 3600e3 ? Math.floor(d / 60e3) + "m ago" : d < 86400e3 ? Math.floor(d / 3600e3) + "h ago" : Math.floor(d / 86400e3) + "d ago"; };
const isLong = sd => { sd = String(sd || "").toLowerCase(); return sd.startsWith("l") || sd === "buy"; };
const px = v => { v = num(v); return v ? String(+v.toPrecision(7)) : "--"; };
const tpv = t => px(t && typeof t === "object" ? (t.price != null ? t.price : t.px) : t);
const chPic = (c, size = 40) => `<span class="at-lg" style="width:${size}px;height:${size}px;font-size:${Math.round(size * .44)}px;border-radius:50%"><b>${esc(String((c && c.name) || "?")[0] || "?")}</b>${c && c.pic ? `<img src="${esc(c.pic)}" alt="" loading="lazy" decoding="async" data-oe="rm">` : ""}</span>`;
const copyTxt = (t, m) => U.copyText ? U.copyText(t, m) : toast("Copied", "ok");

/* ---------- extra styles (prefix al-) ---------- */
(function css(){
  if (document.getElementById("al-css")) return;
  const s = document.createElement("style"); s.id = "al-css";
  s.textContent = `
.al-off{display:flex;flex-direction:column;gap:2px;margin:10px 0 4px;padding:10px 12px;border-radius:var(--r-ctl,8px);background:var(--warn-bg,rgba(240,185,11,.12));color:var(--text-2,inherit);font-size:13px;line-height:1.4}.al-off b{color:var(--warn,#F0B90B);font-weight:700}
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
.al-sec{font-size:12px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.04em;margin:4px 0 -2px;display:flex;align-items:center;gap:6px}
.al-ex{position:relative;min-width:0}.al-ex span{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.al-rb{font-style:normal;position:absolute;top:6px;right:6px;font-size:9.5px;font-weight:700;padding:2px 6px;border-radius:8px;background:var(--brand-soft);color:var(--brand);letter-spacing:0}
[dir=rtl] .al-rb{right:auto;left:6px}
.al-more{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:12px 14px;border-radius:12px;border:1.5px dashed var(--line);background:var(--card);color:var(--text);font-weight:700;font-size:14px;width:100%}
.al-more.open .cv{transform:rotate(180deg)}
.al-others{display:flex;flex-direction:column;gap:8px}
.al-exr{display:flex;align-items:center;gap:12px;padding:10px 12px;border-radius:12px;border:1.5px solid var(--line);background:var(--card);font-weight:700;color:var(--text);text-align:start;width:100%}
.al-exr.on{border-color:var(--brand);background:var(--brand-soft)}
.al-ipbig{font-size:19px;padding:12px 10px 12px 14px;letter-spacing:.02em}
.al-note{font-size:12.5px;line-height:1.5;padding:10px 12px;border-radius:var(--r-ctl,8px);background:color-mix(in srgb,var(--warn) 14%,transparent);color:var(--text)}
.al-path{display:inline-block;font-weight:700;color:var(--text)}
.al-ch{display:flex;flex-direction:column;gap:10px}
.al-chh{display:flex;align-items:center;gap:10px;min-width:0}.al-chh b{flex:1;min-width:0;font-size:15px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.al-chh small{color:var(--muted);font-size:12px;flex:none}
.al-sig{padding:10px 12px;border-radius:var(--r-ctl,8px);background:var(--input);display:flex;flex-direction:column;gap:6px;font-size:12.5px;min-width:0}
.al-sig .t{display:flex;align-items:center;gap:8px;min-width:0}.al-sig .t b{font-size:14.5px;min-width:0;overflow:hidden;text-overflow:ellipsis}.al-sig .t small{margin-left:auto;color:var(--muted);font-size:11.5px;white-space:nowrap}
[dir=rtl] .al-sig .t small{margin-left:0;margin-right:auto}
.al-pill{display:inline-flex;align-items:center;height:20px;padding:0 8px;border-radius:10px;font-size:11px;font-weight:800;flex:none}
.al-pill.l{background:var(--up-bg);color:var(--up)}.al-pill.s{background:var(--down-bg);color:var(--down)}
.al-lv{font-size:11.5px;color:var(--muted);flex:none}
.al-kvs{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px 10px}.al-kvs span{color:var(--muted)}.al-kvs b{color:var(--text);font-variant-numeric:tabular-nums}
.al-kvs div{min-width:0;display:flex;justify-content:space-between;gap:6px}.al-kvs .w{grid-column:1/-1}.al-kvs .w b{text-align:end;word-break:break-word}
.al-upd{display:flex;align-items:center;gap:8px;padding:4px 2px;font-size:12.5px;color:var(--text-2)}.al-upd small{margin-left:auto;color:var(--muted)}
[dir=rtl] .al-upd small{margin-left:0;margin-right:auto}
.al-upd .k{font-weight:700}.al-upd .k.up{color:var(--up)}.al-upd .k.down{color:var(--down)}
.al-sum{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}
.al-sum div{padding:10px 8px;border-radius:var(--r-ctl,8px);background:var(--input);min-width:0;text-align:center}.al-sum span{display:block;font-size:11px;color:var(--muted)}.al-sum b{display:block;font-size:13.5px;margin-top:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.al-badge{display:inline-flex;align-items:center;height:20px;padding:0 8px;border-radius:10px;font-size:11px;font-weight:700;background:var(--brand-soft);color:var(--brand)}
.al-badge.w{background:color-mix(in srgb,var(--warn) 18%,transparent);color:var(--warn)}
.al-tbar{display:flex;align-items:center;gap:8px}.al-tbar .at-h3{margin:0;flex:1}
.al-rf{height:34px;padding:0 14px;border-radius:17px;background:var(--input);color:var(--text);font-weight:700;font-size:13px;display:inline-flex;align-items:center;gap:6px}
.al-rf:disabled{opacity:.6}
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

/* per-exchange guide: where the API key is created and what to tick */
const GUIDE = {
  binance: ["Profile → API Management → Create API", "Choose System generated. Tick Enable Reading and Enable Futures. Leave Enable Withdrawals unticked.", "Under IP access restrictions choose Restrict access to trusted IPs only, paste the IP, then confirm."],
  bingx: ["Profile → API Management → Create API", "Tick Read and Perpetual Futures trading. Leave Withdraw off.", "In the IP whitelist box choose Only trusted IPs, paste the IP, then save."],
  bybit: ["Profile → API → Create New Key → System-generated API Keys", "Choose API Transaction. Under Permissions tick Read-Write only for Contract Orders and Positions. Leave Withdraw off.", "Choose Only Link to IPs with IP restriction, paste the IP, then submit."],
  okx: ["Profile → API → Create V5 API key", "Choose the Read only and Trade permissions. Leave Withdraw off. OKX asks you to set a Passphrase.", "Paste the IP into the IP whitelist field, then confirm."],
  bitget: ["Profile → API Keys → Create API Key", "Choose System-generated API Key. Set the Read-only and Futures trade permissions. Leave Withdraw off. Bitget asks you to set a Passphrase.", "Add the IP to the IP whitelist field, then confirm."],
  gate: ["Profile → API Management → Create API Key", "Choose API v4. Give Read and Write only to Perpetual Futures. Leave Withdrawal off.", "Add the IP to the IP whitelist, then confirm."],
  kucoin: ["Profile → API Management → Create API", "Tick General and Futures. Leave Withdraw off. KuCoin asks you to set a Passphrase.", "Choose IP Restriction: Yes, paste the IP, then confirm."],
  kraken: ["Security → API → Create API key", "Tick Query funds and Create and modify orders. Leave Withdraw funds unticked.", "Add the IP to the IP whitelist field, then save."],
  htx: ["Profile → API Management → Create", "Tick Read-only and Trade. Leave Withdraw off.", "Paste the IP into the IP address field, then confirm."],
  phemex: ["Profile → API Management → Create API", "Tick Read and Contract trade. Leave Withdraw off.", "Add the IP to the whitelist field, then confirm."],
};
const SV_PASS = sv("0 0 300 56", "Create a passphrase and keep it",
  `<rect class="bx" x="12" y="8" width="190" height="40" rx="9"/><text x="24" y="32" class="tb">Passphrase</text><text x="108" y="32" class="ts">••••••••</text><rect class="bx on" x="214" y="8" width="74" height="40" rx="9"/><text x="251" y="32" text-anchor="middle" class="tb">Save it</text>`);

/* ---------- permission checks (shared by the wizard result screen and the exchange card) ---------- */
function checkRows(a, miss, bal, ipNow){
  const p = (a && a.perms) || {}, m = miss || [], has = k => !m.some(x => x.k === k);
  const known = Object.keys(p).length > 0;
  const read = known ? !!p.read : has("read"), fut = known ? !!p.futures : has("futures");
  const wdBad = p.withdraw === true || !has("nowd");
  const wdUnk = !wdBad && p.withdraw == null;
  const ipBad = p.ipOk === false || !has("ipwrong");
  const ipOk = !ipBad && (p.ipOk === true || (p.ip === true && known));
  const list = Array.isArray(p.ipList) ? p.ipList.slice(0, 6) : null;
  const fb = bal && bal.futures != null ? num(bal.futures) : (a && a.bal && a.bal.futures != null ? num(a.bal.futures) : null);
  const rows = [
    {k: "read", l: "Read permission", st: read ? "ok" : "bad", t: read ? "ON" : "Missing", fix: "Turn Read ON for this key.", step: 2},
    {k: "futures", l: "Futures trading", st: fut ? "ok" : "bad", t: fut ? "ON" : "Missing", fix: "Turn Futures trading ON for this key.", step: 2},
    {k: "withdraw", l: "Withdraw OFF", st: wdBad ? "bad" : wdUnk ? "warn" : "ok", t: wdBad ? "Turn OFF" : wdUnk ? "Check it" : "OFF", fix: wdBad ? "Turn Withdraw off for your safety." : wdUnk ? "This exchange does not let us check it. Make sure Withdraw is OFF." : "", step: 2},
    {k: "ip", l: "IP whitelist has the server IP", st: ipBad ? "bad" : ipOk ? "ok" : "warn", t: ipBad ? "Missing" : ipOk ? "Confirmed" : "Not confirmed",
      fix: ipBad ? "Add " + (ipNow || "the server IP") + " to the key's IP whitelist." + (list && list.length ? " The key has: " + list.join(", ") + "." : "") : ipOk ? "" : "Add " + (ipNow || "the server IP") + " to the key's IP whitelist.", step: 2},
    {k: "bal", l: "Futures balance found", st: fb != null ? "ok" : (known || m.length ? "warn" : "ok"), t: fb != null ? usd(fb) + " USDT" : "Not found", fix: fb != null ? "" : "Move USDT to your Futures wallet on the exchange.", step: 2}
  ];
  if (fb == null && !known && !m.length) rows[4].st = "warn";
  return rows;
}
const failedRow = rows => rows.find(r => r.st === "bad");
const rowHtml = r => `<div class="al-ci ${r.st}"><span>${r.st === "ok" ? "✅" : r.st === "bad" ? "❌" : "⚠️"}</span><div class="al-cx"><i>${esc(r.l)}</i>${r.st !== "ok" && r.fix ? `<small>${esc(r.fix)}</small>` : ""}</div><b>${esc(r.t)}</b></div>`;
const agoTxt = t => { const n = num(t); if (!n) return ""; const d = Math.max(0, Date.now() - (n < 1e12 ? n * 1000 : n)), m = Math.floor(d / 60000);
  return m < 1 ? "just now" : m < 60 ? m + " min ago" : m < 1440 ? Math.floor(m / 60) + " h ago" : when(n); };

/* ---------- connect wizard (popup) ---------- */
function wizard(opts = {}){
  if (!isOn()) return toast("API Trade is turned off right now.", "bad");
  if (window.ACCT && ACCT.isDemo()){ hap(6); return toast("API Trade works only in Real mode", "bad"); }
  const acc0 = opts.acct && accts().find(x => x.id === opts.acct) || null;
  const W = {step: opts.fix ? 2 : opts.recheck ? 4 : opts.ex ? 2 : 1, ex: opts.ex || "binance", key: "", secret: "", pass: "", busy: false, err: "", fix: !!opts.fix, res: opts.recheck || opts.fix ? {ok: false, miss: [], perms: acc0 && acc0.perms || {}, bal: acc0 && acc0.bal || null} : null, id: opts.acct || null};
  const ip = () => (ST && ST.ip) || "";
  const bar = () => `<div class="al-bar" aria-hidden="true">${[1, 2, 3, 4].map(i => `<i class="${i <= W.step ? "on" : ""}"></i>`).join("")}</div>`;
  const TTL = ["", "Choose exchange", W.fix ? "Fix your API key" : "Create your API key", "Enter your keys", W.res && W.res.ok ? "Connected" : "Permission check"];
  const needPass = () => !!exOf(W.ex).pass;
  const hdr = () => `<div class="al-wh"><h3>${esc(TTL[W.step])}</h3><button type="button" class="al-x" data-x aria-label="Close">${ic("close", 16)}</button></div>${bar()}<div class="al-step">Step ${W.step} of 4</div>`;
  const keyOk = k => /^[A-Za-z0-9_\-+/=]{8,256}$/.test(k);
  const secOk = (s, k) => s.length >= 8 && s.length <= 512 && !/\s/.test(s) && s !== k;
  function body(){
    if (W.step === 1){
      const L = exList(), tile = x => `<button type="button" role="radio" aria-checked="${x.id === W.ex}" class="al-ex ${x.id === W.ex ? "on" : ""}" data-ex="${esc(x.id)}">${x.tier === "rec" ? `<em class="al-rb">Recommended</em>` : ""}${exLogo(x.id, 46)}<span>${esc(x.name)}</span></button>`;
      const rec = L.filter(x => x.tier === "rec"), sup = L.filter(x => x.tier === "sup"), oth = L.filter(x => x.tier !== "rec" && x.tier !== "sup");
      const othOn = oth.some(x => x.id === W.ex), openO = W.more || othOn;
      return `<div class="al-sec">Recommended</div><div class="al-exs" role="radiogroup" aria-label="Recommended exchanges">${rec.map(tile).join("")}</div>
      <div class="al-sec">Supported</div><div class="al-exs" role="radiogroup" aria-label="Supported exchanges">${sup.map(tile).join("")}</div>
      ${oth.length ? `<button type="button" class="al-more ${openO ? "open" : ""}" data-more aria-expanded="${openO}"><span>Others (${oth.length})</span><span class="cv">${ic("chevd", 16, 2.4)}</span></button>
      ${openO ? `<div class="al-others" role="radiogroup" aria-label="Other exchanges">${oth.map(x => `<button type="button" role="radio" aria-checked="${x.id === W.ex}" class="al-exr ${x.id === W.ex ? "on" : ""}" data-ex="${esc(x.id)}">${exLogo(x.id, 36)}<span>${esc(x.name)}</span></button>`).join("")}</div>` : ""}` : ""}
      ${SV_FUNDS}<div class="al-cons">Your funds stay on your own exchange. This connects Read + Futures only, never withdraw. Commission (if any) is taken only from your in-app wallet.</div>
      <button type="button" class="at-btn primary" data-next>Continue with ${esc(exOf(W.ex).name)}</button>`;
    }
    if (W.step === 2){
      const x = exOf(W.ex), g = GUIDE[W.ex] || ["Profile → API Management → Create API", "Turn on Read and Futures trading only. Leave Withdraw off.", "Add the IP to the IP whitelist, then save."];
      return `<div class="al-g"><h4><em>1</em>Create the API key on ${esc(x.name)}</h4><p>Open the ${esc(x.name)} app or website and go to <span class="al-path">${esc(g[0])}</span>. Give it any label.</p>${SV_OPEN}</div>
      <div class="al-g"><h4><em>2</em>Turn on ONLY Read and Futures</h4><p>${esc(g[1])} Do <b>NOT</b> enable Withdraw.</p>${SV_PERM}</div>
      <div class="al-g"><h4><em>3</em>Add this IP to the IP whitelist</h4><p>${esc(g[2])}</p>
        <ol class="al-ol"><li>Open the key's IP whitelist box on ${esc(x.name)}.</li><li>Tap Copy below and paste the IP.</li><li>Save, then confirm with your 2FA or email code if asked.</li></ol>
        <div class="al-ip al-ipbig"><span class="num" data-ipv>${esc(ip() || "IP not available yet")}</span><button type="button" data-cpip ${ip() ? "" : "disabled"}>Copy</button></div>
        ${ip() ? "" : `<p class="al-hint">The IP will appear here once the admin sets it. Come back to this step then.</p>`}${SV_IP(ip())}</div>
      ${x.pass ? `<div class="al-g"><h4><em>4</em>Keep your Passphrase</h4><p>${esc(x.name)} asks you to choose a Passphrase while creating the key. Write it down: you enter it on the next screen together with the key and secret.</p>${SV_PASS}</div>` : ""}
      ${W.fix ? `<div class="at-btns"><button type="button" class="at-btn ghost" data-back4>Back</button><button type="button" class="at-btn primary" data-fixed>I fixed it, re-check</button></div>` : `<div class="at-btns"><button type="button" class="at-btn ghost" data-back>Back</button><button type="button" class="at-btn primary" data-next>I created the key</button></div>`}`;
    }
    if (W.step === 3) return `<form class="al-stack" data-form autocomplete="off" novalidate>
      <label class="al-fld"><span>API Key</span><input type="text" data-k="key" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Paste your API key" value="${esc(W.key)}"><small class="al-hint" data-hk>Letters and numbers, no spaces.</small></label>
      <label class="al-fld"><span>API Secret</span><input type="password" data-k="secret" autocomplete="new-password" autocapitalize="off" spellcheck="false" placeholder="Paste your API secret" value="${esc(W.secret)}"><small class="al-hint" data-hs>Must be different from the key.</small></label>
      ${exOf(W.ex).pass ? `<label class="al-fld"><span>Passphrase</span><input type="password" data-k="pass" autocomplete="new-password" autocapitalize="off" spellcheck="false" maxlength="64" placeholder="The Passphrase you set for this key" value="${esc(W.pass)}"></label>` : ""}
      <div class="al-cons">Your funds stay on your own exchange. This connects Read + Futures only, never withdraw. Commission (if any) is taken only from your in-app wallet.</div>
      <div class="al-cons">Your API key is encrypted and stored on our server. We never ask for Withdraw permission.</div>
      <div class="at-err" data-err role="alert">${esc(W.err)}</div>
      <div class="at-btns"><button type="button" class="at-btn ghost" data-back ${W.busy ? "disabled" : ""}>Back</button><button type="submit" class="at-btn primary" data-go ${W.busy ? "disabled" : ""}>${W.busy ? "Checking..." : "Connect " + esc(exOf(W.ex).name)}</button></div></form>`;
    const r = W.res || {}, rows = checkRows({perms: r.perms, bal: r.bal}, r.miss, r.bal, ip()), bad = failedRow(rows), nm = esc(exOf(W.ex).name);
    const when4 = r.checked ? `<small class="al-hint">Last checked ${esc(agoTxt(r.checked))}</small>` : "";
    if (r.ok) return `<div class="al-big"><span class="c">${ic("check", 30, 3)}</span><b style="font-size:17px">${nm} is connected</b><p class="al-hint">All required checks passed.</p></div><div class="al-chk">${rows.map(rowHtml).join("")}</div>${when4}<button type="button" class="at-btn primary" data-done>Done</button>`;
    return `<div class="al-chk">${rows.map(rowHtml).join("")}</div>${when4}
      ${bad ? `<div class="al-cons"><b>How to fix:</b> ${esc(bad.fix)} Open ${nm} API Management, edit this key, save, then tap Re-check.</div>` : ""}
      <div class="at-err" data-err role="alert">${esc(W.err)}</div>
      <div class="at-btns"><button type="button" class="at-btn ghost" data-guide>Show steps</button><button type="button" class="at-btn primary" data-re ${W.busy ? "disabled" : ""}>${W.busy ? "Checking..." : "Re-check"}</button></div>`;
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
    qa("[data-guide]").forEach(b => b.onclick = () => { hap(4); W.fix = true; W.step = 2; paint(); });
    qa("[data-back4]").forEach(b => b.onclick = () => { hap(4); W.step = 4; paint(); });
    qa("[data-fixed]").forEach(b => b.onclick = () => { hap(6); W.step = 4; paint(); const rb = box.querySelector("[data-re]"); if (rb) rb.click(); });
    const mo = q("[data-more]"); if (mo) mo.onclick = () => { hap(4); W.more = !W.more; paint(); };
    const form = q("[data-form]");
    if (form){
      const k = form.querySelector('[data-k="key"]'), s = form.querySelector('[data-k="secret"]'), hk = q("[data-hk]"), hs = q("[data-hs]");
      const chk = () => { W.key = k.value.trim(); W.secret = s.value.trim();
        const a = !W.key || keyOk(W.key), b = !W.secret || secOk(W.secret, W.key);
        hk.className = "al-hint " + (W.key ? (a ? "ok" : "bad") : ""); hk.textContent = !W.key ? "Letters and numbers, no spaces." : a ? "Looks good." : "Use letters and numbers only, no spaces.";
        hs.className = "al-hint " + (W.secret ? (b ? "ok" : "bad") : ""); hs.textContent = !W.secret ? "Must be different from the key." : b ? "Looks good." : W.secret === W.key ? "The secret must not be the same as the key." : "Check the secret: no spaces, at least 8 characters."; return keyOk(W.key) && secOk(W.secret, W.key); };
      const pf = form.querySelector('[data-k="pass"]'); if (pf) pf.oninput = () => { W.pass = pf.value.trim(); };
      k.oninput = s.oninput = chk; chk();
      form.onsubmit = async e => { e.preventDefault(); if (W.busy) return; if (!chk()){ W.err = "Check the key and secret format."; box.querySelector("[data-err]").textContent = W.err; return; }
        if (pf) W.pass = pf.value.trim();
        if (needPass() && !W.pass){ W.err = "Enter the Passphrase you set for this key."; box.querySelector("[data-err]").textContent = W.err; return; }
        W.busy = true; W.err = ""; paint();
        try { const r = await call("apitrade/connect", {ex: W.ex, key: W.key, secret: W.secret, pass: needPass() ? W.pass : undefined}); W.res = r || {}; W.id = r && r.id; W.secret = ""; W.key = ""; W.pass = ""; W.step = 4; W.res.checked = Date.now(); hap(12); if (r && r.ok){ U.fx && U.fx("ok"); } await load(true); const na = accts().find(x => x.id === W.id); if (na) W.res.perms = na.perms || {}; }
        catch (er){ W.err = errMsg(er); W.step = 3; }
        W.busy = false; paint(); };
    }
    const re = q("[data-re]");
    if (re) re.onclick = async () => { if (W.busy) return; W.busy = true; W.err = ""; paint();
      try { const r = await call("apitrade/recheck", {acct: W.id}); W.res = Object.assign({}, W.res, r, {checked: Date.now()}); if (r && r.ok){ hap(12); U.fx && U.fx("ok"); } load(true); } catch (er){ W.err = errMsg(er); }
      W.busy = false; paint(); };
  }
  U.modal(`<div class="al-wz" role="dialog" aria-label="Connect exchange"></div>`, el => { box = el.querySelector(".al-wz"); paint(); if (opts.recheck){ const b = box.querySelector("[data-re]"); if (b) b.click(); } });
}


/* ---------- v9 extra styles (prefix al-) ---------- */
(function css2(){
  if (document.getElementById("al2-css")) return;
  const s = document.createElement("style"); s.id = "al2-css";
  s.textContent = `
.al-lockb{display:flex;align-items:center;gap:10px;margin:10px 0 4px;padding:10px 12px;border-radius:12px;background:color-mix(in srgb,var(--warn,#F0B90B) 14%,transparent);min-width:0}
.al-lockb>svg{flex:none;color:var(--warn,#F0B90B)}.al-lockb>div{flex:1;min-width:0;font-size:12.5px;line-height:1.4;color:var(--text-2)}.al-lockb b{display:block;font-size:13.5px;color:var(--text)}
.al-lockb button{flex:none;height:32px;padding:0 12px;border-radius:16px;background:var(--brand);color:#fff;font-weight:700;font-size:12.5px;white-space:nowrap}
.al-sumc{margin:10px 0 2px;padding:12px 14px;border-radius:16px;background:var(--card-2);display:flex;flex-direction:column;gap:10px;min-width:0}
.al-logos{display:flex;align-items:center;gap:8px;font-size:12px;color:var(--muted);min-width:0}.al-logos .st{display:flex;flex:none}.al-logos .st .at-lg{margin-inline-start:-8px;box-shadow:0 0 0 2px var(--card-2)}.al-logos .st .at-lg:first-child{margin-inline-start:0}
.al-logos span.t{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.al-3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}.al-3>div{min-width:0}.al-3 span{display:block;font-size:11.5px;color:var(--muted)}.al-3 b{display:block;font-size:15px;font-weight:700;margin-top:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.al-cc{cursor:pointer}.al-cc .h{align-items:center}.al-cc .nm{gap:5px}
.al-vb{flex:none;display:inline-flex}
.al-bio{margin-top:8px;font-size:12.5px;line-height:1.45;color:var(--text-2);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}
.al-cc .cpy,.al-cpb{display:inline-flex;align-items:center;gap:5px;height:32px;padding:0 16px;border-radius:999px;background:var(--brand);color:#fff;font-size:13px;font-weight:700;flex:none;white-space:nowrap}
.al-cc .cpy.on,.al-cpb.on{background:var(--brand-soft);color:var(--brand)}
.al-spw{direction:ltr;margin:10px 0 2px;height:38px}.al-spw.big{height:96px}.al-sp{width:100%;height:100%;display:block}
.al-cc .b span{white-space:nowrap}
.al-dh{display:flex;flex-direction:column;align-items:center;gap:8px;text-align:center;padding:6px 0 2px}.al-dh b.n{display:flex;align-items:center;gap:6px;font-size:19px}
.al-dh .at-lg{flex:none}
.al-pc .h{align-items:flex-start;gap:10px}.al-pc .nm{flex-wrap:wrap;row-gap:2px}.al-pc .r{margin-inline-start:auto;text-align:end;flex:none;display:flex;flex-direction:column;gap:2px}
.al-pc .r b{font-size:20px;font-weight:800;line-height:1.1}.al-pc .r span{font-size:12.5px;font-weight:700}
.al-pc .b div:nth-child(n){text-align:start}
.al-pc .b{margin-top:12px}.al-pc .b+.b{margin-top:10px;border-top:0;padding-top:0}
.al-pc .b div,.al-hc .b div{min-width:0}.al-pc .b b,.al-hc .b b{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.al-pc .ft{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:10px;padding-top:10px;border-top:1px solid var(--line);font-size:12px;color:var(--muted)}
.al-pc .ft>span{display:inline-flex;align-items:center;gap:6px;min-width:0}.al-pc .ft>span>em{font-style:normal;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.al-hc .h{align-items:flex-start;gap:10px}.al-hc .r{margin-inline-start:auto;text-align:end;flex:none;display:flex;flex-direction:column;gap:2px}.al-hc .r b{font-size:17px;font-weight:800}.al-hc .r span{font-size:12px;font-weight:700}
.al-hc .ft{display:flex;justify-content:space-between;gap:8px;margin-top:8px;font-size:12px;color:var(--muted)}.al-hc .ft span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.al-tp{display:inline-flex;align-items:center;height:18px;padding:0 6px;border-radius:9px;font-size:10px;font-weight:800;background:var(--up-bg);color:var(--up)}
.al-sum small{display:block;font-size:10.5px;font-weight:700;margin-top:1px}
.al-bal{font-size:26px;font-weight:800;letter-spacing:-.02em;line-height:1.1}.al-bal small{font-size:13px;font-weight:600;color:var(--muted);letter-spacing:0}
.al-balw{display:flex;flex-direction:column;gap:2px}.al-balw span{font-size:12px;color:var(--muted)}
.al-acct .al-kv{grid-template-columns:repeat(2,minmax(0,1fr))}
.al-adv{display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;padding:12px 14px;border-radius:12px;background:var(--input);color:var(--text);font-weight:700;font-size:14px}
.al-adv .cv{display:inline-flex;transition:transform .2s}.al-adv.open .cv{transform:rotate(180deg)}
.al-advb{display:flex;flex-direction:column;gap:16px}
.al-chp{display:flex;gap:8px;flex-wrap:wrap}.al-chp button{height:34px;padding:0 14px;border-radius:17px;background:var(--input);color:var(--text);font-weight:700;font-size:13px}.al-chp button.on{background:var(--brand-soft);color:var(--brand)}
.al-amt{position:relative}.al-amt input{padding-inline-end:56px;font-size:18px;font-weight:700}.al-amt em{position:absolute;inset-inline-end:12px;top:50%;transform:translateY(-50%);font-style:normal;color:var(--muted);font-size:13px;font-weight:600;pointer-events:none}
.al-chs{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:12px;background:var(--input);min-width:0}.al-chs b{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.al-hd{display:flex;align-items:center;gap:6px;margin:8px 0 0;min-height:44px}.al-hd h1{flex:1;min-width:0;font-size:17px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:center}
.al-more2{margin-top:12px}
[dir=rtl] .al-hd .icon-btn svg{transform:scaleX(-1)}
.at-sub{margin-top:10px;gap:16px}.at-sub a{font-size:14.5px}`;
  document.head.appendChild(s);
})();

/* ---------- v9.1 polish: icons + clean cards (prefix al-) ---------- */
(function css3(){
  if (document.getElementById("al3-css")) return;
  const s = document.createElement("style"); s.id = "al3-css";
  s.textContent = `
.al-i{display:inline-flex;flex:none;width:18px;height:18px;color:var(--muted)}.al-i svg{width:100%;height:100%}
.al-i.up{color:var(--up)}.al-i.dn{color:var(--down)}.al-i.wn{color:var(--warn,#F0B90B)}
.al-ahd{display:flex;align-items:flex-end;justify-content:space-between;gap:8px;min-width:0}.al-ahd>span:first-child{font-size:12.5px;font-weight:600;color:var(--text-2)}
.al-bl{display:inline-flex;align-items:center;gap:5px;font-size:12px;color:var(--muted);min-width:0;white-space:nowrap}.al-bl b{color:var(--text);font-weight:700}
.al-chp button{height:32px;padding:0 14px}.al-chp button.mx{margin-inline-start:auto;color:var(--brand)}
.al-amt.over input{box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--down) 55%,transparent)}
.al-over{display:none;align-items:center;gap:6px;font-size:12px;color:var(--down)}.al-over.on{display:flex}
.al-advb{gap:0}
.al-ar{display:flex;flex-direction:column;gap:8px;padding:12px 0;border-top:1px solid var(--line);min-width:0}
.al-ar:first-child{border-top:0;padding-top:4px}
.al-arh{display:flex;align-items:center;gap:10px;min-width:0;min-height:30px}
.al-arh>label,.al-arh>span.t{flex:1;min-width:0;font-size:14px;font-weight:600;color:var(--text);display:flex;align-items:center;gap:6px}
.al-arh .at-seg{margin:0;flex:none;width:auto;min-width:150px}
.al-set .al-arh .at-seg button{padding:0 10px;height:30px;font-size:12.5px}
.al-set input.al-mn{width:84px;height:34px;padding:0 10px;text-align:end;font-size:14px;font-weight:700;flex:none}
.al-arh .at-sw{margin-inline-start:auto}
.al-ar .at-chips button{height:28px;min-width:40px;padding:0 10px;font-size:12.5px}
.al-ar .al-hint{display:flex;align-items:center;gap:6px}
.al-adv{background:transparent;padding:10px 0;border-top:1px solid var(--line);border-radius:0}
.al-adv>span:first-child{display:inline-flex;align-items:center;gap:8px}
.al-pc,.al-hc{padding-bottom:12px}
.al-pc .al-px{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:4px;color:var(--muted);font-size:12px}
.al-g3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px 8px;margin-top:12px}
.al-g3>div{min-width:0}.al-g3 span{display:flex;align-items:center;gap:4px;font-size:11.5px;color:var(--muted);white-space:nowrap}.al-g3 .al-i{width:13px;height:13px}
.al-g3 b{display:block;margin-top:3px;font-size:13.5px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.al-ft{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:12px;font-size:12px;color:var(--muted);min-width:0}
.al-ft>span{display:inline-flex;align-items:center;gap:6px;min-width:0}.al-ft>span>em{font-style:normal;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.al-ft .at-lg{flex:none}
.al-pc .r b{font-size:22px}.al-pc .r span{font-size:13px}
.al-hc .r b{font-size:20px}.al-hc .r span{font-size:13px}
.al-ex2{display:flex;align-items:center;gap:8px;margin-top:10px;font-size:13px;font-weight:600;font-variant-numeric:tabular-nums}.al-ex2 .al-i{width:15px;height:15px}
.al-em{display:flex;flex-direction:column;align-items:center;gap:10px;text-align:center;padding:36px 14px;color:var(--muted);font-size:14px}
.al-em svg{width:44px;height:44px;opacity:.7}
.al-wi{width:48px;height:48px;border-radius:50%;margin:0 auto 12px;display:flex;align-items:center;justify-content:center;background:var(--down-bg);color:var(--down)}
.al-wi~.title,.al-wi~.sub{text-align:center}
.al-sum small{display:block}`;
  document.head.appendChild(s);
})();
const IP = {
  wallet: '<path d="M3 7a2 2 0 0 1 2-2h12v3"/><path d="M3 7v11a2 2 0 0 0 2 2h14a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1H5a2 2 0 0 1-2-2z"/><circle cx="16.5" cy="14" r="1"/>',
  lev: '<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
  margin: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M4 12h16"/>',
  entry: '<path d="M3 5v14"/><path d="M8 12h12"/><path d="M15 7l5 5-5 5"/>',
  tp: '<path d="M5 21V4"/><path d="M5 4h12l-2 4 2 4H5"/>',
  sl: '<path d="M3 7l6 6 4-4 8 8"/><path d="M21 11v6h-6"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
  ban: '<circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/>',
  mark: '<circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="8"/>',
  liq: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
  warn: '<path d="M12 3l10 18H2z"/><path d="M12 10v5"/><path d="M12 18h.01"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  arrow: '<path d="M5 12h14"/><path d="M13 6l6 6-6 6"/>',
  stack: '<path d="M4 20V10"/><path d="M10 20V4"/><path d="M16 20v-7"/><path d="M22 20H2"/>',
  chev: '<path d="M6 9l6 6 6-6"/>',
  sliders: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>'
};
const gi = (n, cl = "", sz) => `<span class="al-i ${cl}"${sz ? ` style="width:${sz}px;height:${sz}px"` : ""}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IP[n] || ""}</svg></span>`;
async function warnBox(title, text, ok){
  const p = U.confirmBox(title, text, ok, true);
  try { const t = document.querySelector("#modal .title"); if (t) t.insertAdjacentHTML("beforebegin", `<div class="al-wi">${gi("warn", "", 26)}</div>`); } catch {}
  return p;
}

/* ---------- mode, login, shared data ---------- */
const loggedIn = () => { try { return !!(window.Auth && Auth.me && Auth.me()); } catch { return false; } };
const isDemo = () => !window.ACCT || ACCT.isDemo();
const LOCK_MSG = "API Trade works only in Real mode";
const locked = () => { if (!isDemo()) return false; hap(6); toast(LOCK_MSG, "bad"); return true; };
const accts = () => (ST && Array.isArray(ST.accounts) ? ST.accounts : []);
const follows = () => (ST && ST.follows && typeof ST.follows === "object" ? ST.follows : {});
const isFol = id => { const f = follows()[id]; return !!(f && +f.on); };
const pc = (v, sign = true) => (sign ? (num(v) > 0.004 ? "+" : num(v) < -0.004 ? "-" : "") : "") + fmt(Math.abs(num(v)), 2) + "%";
const futBal = a => { const b = a && a.bal && typeof a.bal === "object" ? a.bal.futures : a && a.bal; return b == null || b === "" ? null : num(b); };
const totalFut = () => accts().filter(a => a.st === "ok").reduce((x, a) => x + (futBal(a) || 0), 0);

const D = {ch: null, chErr: "", pos: null, perr: [], hist: null, herr: ""};
let cur = null, failed = false;
const redraw = () => { try { cur && cur.draw(); } catch {} };
async function fetchCh(){ try { const r = await call("apitrade/channels", {}); D.ch = (r && Array.isArray(r.chans)) ? r.chans : []; D.chErr = ""; } catch (e){ D.chErr = errMsg(e); } redraw(); }
async function fetchPos(){
  if (!accts().length){ D.pos = []; D.perr = []; return redraw(); }
  try { const r = await call("apitrade/positions", {}); const n = JSON.stringify(r || {}); D.pos = (r && r.positions) || []; D.perr = (r && r.errors) || []; if (D.sig !== n){ D.sig = n; redraw(); } } catch (e){ if (!D.pos) D.pos = []; D.perr = [{error: errMsg(e)}]; redraw(); }
}
async function fetchHist(){ try { D.hist = await call("apitrade/history", {}); D.herr = ""; } catch (e){ D.herr = errMsg(e); } redraw(); }
const chanOf = id => (D.ch || []).find(c => c.id === id) || (ST && (ST.chans || []).find(c => c.id === id)) || null;

/* ---------- small renderers ---------- */
const tick = (s = 15) => `<span class="al-vb" role="img" aria-label="Verified"><svg viewBox="0 0 24 24" width="${s}" height="${s}"><path fill="#2F8BFF" d="M12 1.8l2.4 1.8 3-.2.9 2.9 2.5 1.7-.9 2.9.9 2.9-2.5 1.7-.9 2.9-3-.2L12 20.2l-2.4-1.8-3 .2-.9-2.9-2.5-1.7.9-2.9-.9-2.9 2.5-1.7.9-2.9 3 .2z"/><path d="M8 12.2l2.8 2.8L16.2 9.4" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></span>`;
function spark(pts, big){
  pts = (Array.isArray(pts) ? pts : []).map(Number).filter(isFinite); if (pts.length < 2) return "";
  const h = big ? 96 : 38, mn = Math.min(...pts), mx = Math.max(...pts), rg = mx - mn || 1, col = pts[pts.length - 1] >= pts[0] ? "var(--up)" : "var(--down)";
  const d = pts.map((v, i) => (i ? "L" : "M") + (i / (pts.length - 1) * 100).toFixed(2) + " " + (h - 4 - (v - mn) / rg * (h - 8)).toFixed(2)).join("");
  return `<div class="al-spw${big ? " big" : ""}"><svg class="al-sp" viewBox="0 0 100 ${h}" preserveAspectRatio="none" aria-hidden="true"><path d="${d}L100 ${h}L0 ${h}Z" fill="${col}" opacity=".12"/><path d="${d}" fill="none" stroke="${col}" stroke-width="1.8" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round"/></svg></div>`;
}
const statsRow = s => { s = s || {}; return `<div class="b four"><div><span>Win rate</span><b class="num">${fmt(num(s.wr), 1)}%</b></div><div><span>1D ROI</span><b class="num ${cls(s.roi1)}">${pc(s.roi1)}</b></div><div><span>7D ROI</span><b class="num ${cls(s.roi7)}">${pc(s.roi7)}</b></div><div><span>30D ROI</span><b class="num ${cls(s.roi30)}">${pc(s.roi30)}</b></div></div>`; };
const emptyCard = (t, p, extra = "") => `<div class="at-card al-empty"><b style="font-size:16px">${esc(t)}</b><p>${esc(p)}</p>${extra}</div>`;
const emptyIc = (ico, t) => `<div class="al-em"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IP[ico] || ""}</svg><span>${esc(t)}</span></div>`;
const LINK_SVG = `<svg width="56" height="56" viewBox="0 0 24 24" fill="none" stroke="var(--brand)" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg>`;
const connectCard = () => `<div class="at-card al-empty">${LINK_SVG}<b style="font-size:16px">Connect your exchange</b><p>Link a Read + Futures API key so channel signals can trade on your own exchange account. Funds never leave it.</p><button type="button" class="at-btn primary" data-add>Connect exchange</button></div>`;
const loginCard = () => `<div class="at-card al-empty"><svg width="56" height="56" viewBox="0 0 24 24" fill="none" stroke="var(--brand)" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg><b style="font-size:16px">Log in to use API Trade</b><p>Copy signal channels on your own exchange account. Log in to see channels, positions and history.</p><a class="at-btn primary" href="#/login" style="text-decoration:none">Log in</a></div>`;

function lockBanner(){
  return isDemo() ? `<div class="al-lockb" role="status">${ic("lock", 20)}<div><b>${LOCK_MSG}</b><span>Demo shows how it looks. Switch to Real to connect an exchange and copy channels.</span></div><button type="button" data-real>Switch to Real</button></div>` : "";
}
const offNote2 = () => isOn() ? "" : `<div class="al-off" role="status"><b>API Trade is turned off right now.</b><span>You can see channels and your trades. Connecting a new exchange opens when the admin turns it on.</span></div>`;
function summary(){
  const a = accts(); if (!a.length) return "";
  const seen = [...new Set(a.map(x => x.ex))], pnlU = (D.pos || []).reduce((x, p) => x + num(p.pnl), 0), st = (D.hist && D.hist.stats) || {}, h = !!D.hist;
  const rz = (l, v) => `<div><span>${l}</span><b class="num ${h ? cls(v) : ""}">${h ? sgn(v) : "--"}</b></div>`;
  return `<div class="al-sumc"><div class="al-logos"><span class="st">${seen.slice(0, 5).map(x => exLogo(x, 24)).join("")}</span><span class="t">${esc(seen.map(x => exOf(x).name).join(" · "))}</span></div>
    <div class="al-s2"><div><span>Futures (USDT)</span><b class="num">${usd(totalFut())}</b></div><div><span>Unrealized PnL</span><b class="num ${D.pos ? cls(pnlU) : ""}">${D.pos ? sgn(pnlU) : "--"}</b></div></div>
    <div class="al-rzh">Realized PnL</div><div class="al-3 al-rz">${rz("Today", st.pnl24)}${rz("7 days", st.pnl7)}${rz("All time", st.pnlAll)}</div></div>`;
}
const PROD_TABS = `<div class="tabs pd-strip at-strip"><a class="tab" href="#/futures/BTCUSDT">USDⓈ-M</a><a class="tab" href="#/spot/BTCUSDT">Spot</a><a class="tab" href="#/trade/BTCUSDT">Up / Down</a><a class="tab tab-hot" href="#/predict">Prediction</a><a class="tab tab-hot" href="#/racer">Money Game</a><a class="tab" href="#/options">Options</a><a class="tab" href="#/copy">AI Copy Trading</a><button type="button" class="tab on">API Trade</button></div>`;
const subTabs = on => { const n = D.pos ? D.pos.length : ((ST && ST.open) || []).length;
  return `<nav class="at-sub" aria-label="API Trade sections">${[["", "Channels"], ["positions", "Positions"], ["history", "History"], ["connect", "Exchange"]].map(([k, l]) => `<a href="#/apitrade${k ? "/" + k : ""}" class="${on === k ? "on" : ""}" ${on === k ? 'aria-current="page"' : ""}>${l}${k === "positions" && n ? `<i>${n}</i>` : ""}</a>`).join("")}</nav>`; };

/* ---------- channel cards ---------- */
function chanCard(c){
  const f = isFol(c.id) || (!ST && c.following);
  return `<div class="px-lc ax-lc al-cc" data-go="#/apitrade/ch/${esc(c.id)}" role="link" tabindex="0"><div class="h">${chPic(c, 44)}<div class="grow"><div class="nm"><span class="ellipsis">${esc(c.name || c.id)}</span>${c.verified ? tick(15) : ""}</div></div><button type="button" class="cpy${f ? " on" : ""}" data-cp="${esc(c.id)}">${f ? `Copying ${ic("pen", 12, 2.2)}` : "Copy"}</button></div>
    ${c.bio ? `<div class="al-bio">${esc(c.bio)}</div>` : ""}${spark((c.stats || {}).spark)}${statsRow(c.stats)}</div>`;
}
const KIND = {close: ["Closed", ""], cancel: ["Cancelled", "down"], sl: ["Stop loss hit", "down"], tp1: ["TP1 hit", "up"], tp2: ["TP2 hit", "up"], tp3: ["TP3 hit", "up"], tp4: ["TP4 hit", "up"]};
function postHtml(p){
  if (p.kind === "signal"){
    const L = isLong(p.side), tps = (p.tps || []).map(tpv);
    return `<div class="al-sig"><div class="t"><b>${esc(String(p.sym || ""))}</b><span class="al-pill ${L ? "l" : "s"}">${L ? "LONG" : "SHORT"}</span>${num(p.lev) ? `<span class="al-lv">${num(p.lev)}x</span>` : ""}<small>${esc(ago(p.t))}</small></div>
      <div class="al-kvs"><div><span>Entry</span><b>${esc(px(p.entry))}</b></div><div><span>SL</span><b>${esc(px(p.sl))}</b></div>${tps.length ? `<div class="w"><span>TPs</span><b>${tps.map(esc).join(" · ")}</b></div>` : ""}</div></div>`;
  }
  const k = KIND[p.kind] || [String(p.kind || "Update"), ""];
  return `<div class="al-upd"><span class="k ${k[1]}">${esc(k[0])}</span><span>${esc(String(p.sym || ""))}${p.side ? " " + (isLong(p.side) ? "LONG" : "SHORT") : ""}</span><small>${esc(ago(p.t))}</small></div>`;
}
function chansBody(){
  if (!D.ch && !D.chErr) return `<p class="al-hint" style="padding:16px 0">Loading channels...</p>`;
  if (!D.ch) return `<div class="at-err" role="alert">${esc(D.chErr)}</div>`;
  if (!D.ch.length) return emptyCard("No channels yet", "Signal channels will show up here once the admin adds them.");
  return `<div class="al-tbar" style="margin:12px 0 8px"><div class="at-h3">Signal channels</div></div><div class="al-stack ${D.ch.length > 1 ? "two" : ""}">${D.ch.map(chanCard).join("")}</div>
    <p class="at-fine">Tap Copy on a channel and choose an amount per trade. Trades open on your own exchange account. You can lose the money you put in a trade.</p>`;
}
function detailBody(id){
  const c = chanOf(id);
  if (!D.ch && !D.chErr) return `<p class="al-hint" style="padding:16px 0">Loading...</p>`;
  if (!c) return emptyCard("Channel not found", "This channel is not available.", `<a class="at-btn ghost" href="#/apitrade" style="text-decoration:none;max-width:240px">All channels</a>`);
  const f = isFol(c.id), s = c.stats || {}, posts = c.posts || [];
  return `<div class="px-lc ax-lc"><div class="al-dh">${chPic(c, 72)}<b class="n"><span>${esc(c.name || c.id)}</span>${c.verified ? tick(18) : ""}</b>${c.bio ? `<div class="al-bio" style="-webkit-line-clamp:unset;margin:0">${esc(c.bio)}</div>` : ""}</div>${spark(s.spark, true)}${statsRow(s)}
    ${s.real ? `<div class="al-hint" style="margin-top:8px">Based on ${num(s.n)} closed copies in the last 30 days.</div>` : ""}
    <button type="button" class="at-btn ${f ? "ghost" : "primary"}" data-cp="${esc(c.id)}" style="margin-top:14px">${f ? "Copying · Edit" : "Copy"}</button></div>
    <div class="al-tbar" style="margin:16px 0 8px"><div class="at-h3">Recent posts</div></div>
    ${posts.length ? `<div class="al-stack al-ch at-card">${posts.map(postHtml).join("")}</div>` : `<p class="al-hint">No posts yet.</p>`}
    <p class="at-fine">Past results do not guarantee future results. You can lose the money you put in a trade.</p>`;
}

/* ---------- positions ---------- */
const tpTxt = p => { const t = p.tps || []; return t.length ? tpv(t[0]) + (t.length > 1 ? " +" + (t.length - 1) : "") : "--"; };
function posCard(p){
  const L = isLong(p.side), name = String(p.symbol || "").replace(/([\/:]?USDT?)+$/, "").replace(/[\/:]+$/, "") || "?", pnl = num(p.pnl), pp = p.pnlPct != null ? p.pnlPct : p.pnl;
  const sym = String(p.symbol || "").replace(":USDT", "").replace("/", ""), size = num(p.qty) * (num(p.mark) || num(p.entry));
  const cell = (l, v, c = "") => `<div><span>${l}</span><b class="num ${c}">${v}</b></div>`;
  const tps = (p.tps || []).map(tpv), hasTs = tps.length || num(p.sl);
  return `<div class="fxr al-fxr"><div class="pc al-fp"><div class="pc-h">${exLogo(p.ex, 20)}<span class="side-b ${L ? "l" : "s"}">${L ? "L" : "S"}</span><span class="sym">${esc(sym)}</span><span class="perp">Perp</span>${num(p.lev) ? `<span class="perp">${num(p.lev)}x</span>` : ""}${p.tpHit ? `<span class="al-tp">TP hit</span>` : ""}</div>
    <div class="pc-big"><div><span>Unrealized PNL (USDT)</span><b class="num ${cls(pnl)}">${sgn(pnl)}</b></div><div style="text-align:right"><span style="justify-content:flex-end">ROI</span><b class="num ${cls(pp)}">${pc(pp)}</b></div></div>
    <div class="pc-g">${cell("Size (USDT)", usd(size))}${cell("Margin (USDT)", usd(p.margin))}${cell("Qty <i style=\"font-style:normal\">(" + esc(name) + ")</i>", esc(px(p.qty)))}${cell("Entry Price", esc(px(p.entry)))}${cell("Mark Price", esc(px(p.mark)))}${cell("Liq. Price", esc(px(p.liq)), "liq")}</div>
    ${hasTs ? `<div class="pc-tp"><span>TP/SL</span><b class="num"><em class="up">${esc(tpTxt(p))}</em><i>/</i><em class="down">${esc(px(p.sl))}</em></b></div>` : ""}
    <div class="al-ft"><span>${p.copy ? `${chPic(chanOf(p.chId) || {name: p.chName, pic: (chanOf(p.chId) || {}).pic}, 18)}<em>${esc(p.chName || "Channel")}</em>` : `<em>Manual</em>`}</span><span>${esc(ago(p.t0))}</span></div></div></div>`;
}
function posBody(){
  if (!accts().length) return connectCard();
  const errs = (D.perr || []).map(e => `<div class="al-note" role="status">${e.exName ? `<b>${esc(e.exName)}:</b> ` : ""}${esc(e.error || "Could not read positions.")}</div>`).join("");
  if (!D.pos) return `<p class="al-hint" style="padding:16px 0">Loading positions...</p>${errs}`;
  return `${errs ? `<div class="al-stack" style="margin-bottom:10px">${errs}</div>` : ""}${D.pos.length ? `<div class="al-stack ${D.pos.length > 1 ? "two" : ""}">${D.pos.map(posCard).join("")}</div>` : emptyIc("stack", "No open positions")}`;
}

/* ---------- history ---------- */
function histCard(t){
  const p = num(t.pnl != null ? t.pnl : t.profit), L = isLong(t.side), ch = t.chId ? chanOf(t.chId) : null;
  const sym = String(t.symbol || t.sym || "").replace(":USDT", "").replace("/", ""), roi = t.pnlPct != null ? t.pnlPct : (num(t.margin) ? p / num(t.margin) * 100 : null);
  const cell = (l, v, c = "") => `<div><span>${l}</span><b class="num ${c}">${v}</b></div>`;
  return `<div class="fxr al-fxr"><div class="pc al-fp al-hc"><div class="pc-h">${t.ex ? exLogo(t.ex, 20) : ""}<span class="side-b ${L ? "l" : "s"}">${L ? "L" : "S"}</span><span class="sym">${esc(sym)}</span><span class="perp">Perp</span>${num(t.lev) ? `<span class="perp">${num(t.lev)}x</span>` : ""}<span class="grow"></span><span class="label" style="font-size:12.5px">${t.why ? esc(String(t.why)) : "Closed"}</span></div>
    <div class="ph-g fx-hg">${cell("Realized PNL (USDT)", sgn(p), cls(p))}${cell("ROI", roi != null ? pc(roi) : "--", roi != null ? cls(roi) : "")}${cell("Margin (USDT)", t.margin != null ? usd(t.margin) : "--")}${cell("Avg. Entry Price", esc(px(t.entry)))}${cell("Avg. Close Price", esc(px(t.exit)))}</div>
    <div class="al-ft"><span>${t.chName ? `${chPic(ch || {name: t.chName}, 18)}<em>${esc(t.chName)}</em>` : `<em>Manual</em>`}</span><span>${esc(when(t.closed || t.t))}</span></div></div></div>`;
}
function histBody(){
  if (!accts().length) return connectCard();
  if (!D.hist && !D.herr) return `<p class="al-hint" style="padding:16px 0">Loading history...</p>`;
  if (!D.hist) return `<div class="at-err" role="alert">${esc(D.herr)}</div>`;
  const st = D.hist.stats || {}, h = D.hist.history || [];
  const sum = `<div class="al-sum"><div><span>24h</span><b class="num ${cls(st.pnl24)}">${sgn(st.pnl24)}</b></div><div><span>7d</span><b class="num ${cls(st.pnl7)}">${sgn(st.pnl7)}</b>${st.pnlPct7 != null ? `<small class="num ${cls(st.pnlPct7)}">${pc(st.pnlPct7)}</small>` : ""}</div><div><span>All time</span><b class="num ${cls(st.pnlAll)}">${sgn(st.pnlAll)}</b>${st.pnlPctAll != null ? `<small class="num ${cls(st.pnlPctAll)}">${pc(st.pnlPctAll)}</small>` : ""}</div><div><span>Win / Loss</span><b class="num">${num(st.wins)} / ${num(st.losses)}</b></div></div>`;
  return `${sum}<div style="margin-top:12px">${h.length ? `<div class="al-stack ${h.length > 1 ? "two" : ""}">${h.map(histCard).join("")}</div>` : emptyIc("clock", "No closed trades yet")}</div>`;
}

/* ---------- Exchange tab ---------- */
const chip = a => a.paused ? `<span class="al-chip warn">Paused</span>` : a.st === "ok" ? `<span class="al-chip ok"><i class="at-dot" style="margin:0"></i>Connected</span>` : a.st === "bad" ? `<span class="al-chip bad">Needs attention</span>` : `<span class="al-chip">Pending</span>`;
const permChips = a => { const R = checkRows(a, [], a.bal, ""); const f = k => R.find(r => r.k === k);
  const c = (r, n) => `<span class="al-pc ${r.st}">${r.st === "ok" ? "✓" : r.st === "bad" ? "✕" : "?"} ${n}</span>`;
  return `<div class="al-pcs" aria-label="Key checks">${c(f("read"), "Read")}${c(f("futures"), "Futures")}${c(f("ip"), "IP")}${c(f("withdraw"), "Withdraw off")}</div>`; };
function acctCard(a){
  const bal = futBal(a), rows = checkRows(a, [], a.bal, (ST && ST.ip) || ""), bad = failedRow(rows);
  return `<div class="at-card al-acct" data-acct="${esc(a.id)}">
    <div class="al-ah">${exLogo(a.ex, 42)}<div><b>${esc(a.exName || exOf(a.ex).name)}</b><small>${esc(a.label || "")}</small></div>${chip(a)}</div>
    ${permChips(a)}<div class="al-lc">Last checked ${esc(agoTxt(a.t) || "never")}</div>
    <div class="al-balw"><span>Futures balance</span><div class="al-bal num">${bal != null ? usd(bal) : "--"} <small>USDT</small></div></div>
    <div class="al-kv"><div><span>Open copies</span><b class="num">${(D.pos || []).filter(p => p.acct === a.id && p.copy).length || ((ST && ST.open) || []).filter(t => t && t.acct === a.id).length}</b></div><div><span>Profit share due</span><b class="num">$${usd(a.pending)}</b></div></div>
    ${a.hold ? `<div class="al-pause"><span>New copies are paused: the profit share is unpaid. Add USDT to your Funding wallet. It is settled automatically and copying resumes.</span><button type="button" class="at-btn primary sm" data-dep>Deposit</button></div>`
      : a.paused || a.st === "bad" ? `<div class="al-pause"><span>${bad ? "<b>" + esc(bad.l) + " failed.</b> " + esc(bad.fix) : esc(a.reason || (a.paused ? "Copying is paused for this account. Check your key permissions and IP whitelist." : "This key needs attention."))}</span><button type="button" class="at-btn primary sm" data-fix="${esc(a.id)}">Fix</button></div>` : ""}
    <div class="at-fld row"><label>${a.hold ? "Copying paused (profit share unpaid)" : a.paused ? "Copying is paused" : "Copying is on"}</label><button type="button" class="at-sw ${a.paused ? "" : "on"}" role="switch" aria-checked="${!a.paused}" data-pz="${esc(a.id)}" ${a.hold ? "disabled" : ""} aria-label="Pause or resume copying"><i></i></button></div>
    <div class="al-row"><button type="button" class="at-btn ghost sm" data-rc="${esc(a.id)}">Re-check</button><button type="button" class="at-btn ghost sm" data-rm="${esc(a.id)}" style="color:var(--down)">Remove</button></div></div>`;
}
function connBody(){
  const s = ST || {}, list = accts();
  const gh = s.graceUntil ? Math.max(0, Math.ceil((s.graceUntil - Date.now()) / 3600e3)) : 0;
  const comm = `<div class="at-card al-comm"><span>${ic("info", 16)}</span><span>Profit share ${num(s.comm)}% of net profit, taken from your Funding wallet</span><b class="num">$${usd(s.pendingUsd != null ? s.pendingUsd : s.pending != null && typeof s.pending !== "object" ? s.pending : 0)} pending</b></div>`
    + (gh && !s.onHold ? `<div class="al-pause" style="margin-top:8px"><span>Your Funding wallet is too low for the profit share. Add USDT within ${gh}h or new copies pause.</span><button type="button" class="at-btn primary sm" data-dep>Deposit</button></div>` : "");
  const NM = window.NTMedia, top = NM && NM.imgsHtml ? (NM.imgsHtml(NM.pick("atImgs")) || "") : "", bot = NM && NM.imgHtml ? (NM.imgHtml(NM.pick("atConn")) || "") : "";
  return `${top ? `<div class="al-media">${top}</div>` : ""}<div class="al-live"><i></i><span>Live: trades run on your own connected exchange account.</span></div>${list.length ? `<div class="al-stack ${list.length > 1 ? "two" : ""}">${list.map(acctCard).join("")}</div>${comm}<div class="al-row" style="margin-top:12px"><button type="button" class="at-btn primary" data-add>Add exchange</button></div>` : connectCard()}
    <p class="at-fine">Your API key is encrypted and stored on our server. We never ask for Withdraw permission.</p>${bot ? `<div class="al-media">${bot}</div>` : ""}`;
}

/* ---------- copy sheet (per channel) ---------- */
const SDEF2 = {levMode: "fixed", lev: 10, margin: "isolated", entry: "limit", tp: "smart", sl: "signal", slPct: 5, beTp: true, grace: 0.1, maxTrades: 0, alerts: {tp: true, daily: true, warn: true}};
function copySheet(chId){
  if (!loggedIn()){ location.hash = "#/login"; return; }
  if (locked()) return;
  if (!isOn()) return toast("API Trade is turned off right now.", "bad");
  if (!accts().length){ toast("Connect your exchange first", "info"); return wizard(); }
  const c = chanOf(chId) || {id: chId, name: chId}, f = follows()[chId], fol = !!(f && +f.on);
  const d = Object.assign({}, SDEF2, f || {}); d.alerts = Object.assign({}, SDEF2.alerts, (f && f.alerts) || {});
  d.amt = f && num(f.amt || f.size) ? String(num(f.amt || f.size)) : "";
  let adv = false;
  const seg = (k, o) => `<div class="at-seg" role="radiogroup">${o.map(([v, l]) => `<button type="button" role="radio" aria-checked="${d[k] === v}" class="${d[k] === v ? "on" : ""}" data-s="${k}" data-v="${v}">${l}</button>`).join("")}</div>`;
  const row = (ico, label, ctl, extra = "") => `<div class="al-ar"><div class="al-arh"><span class="t">${gi(ico)}${label}</span>${ctl}</div>${extra}</div>`;
  const html = () => { const bal = totalFut(), over = num(d.amt) > bal; return `<div class="al-set">
    <div class="al-chs">${chPic(c, 36)}<b>${esc(c.name || c.id)}</b>${c.verified ? tick(15) : ""}</div>
    <div class="al-fld"><div class="al-ahd"><span>Amount per trade</span><span class="al-bl">${gi("wallet", "", 16)}Balance <b class="num">${usd(bal)}</b> USDT</span></div><div class="al-amt ${over ? "over" : ""}"><input data-amt inputmode="decimal" autocomplete="off" placeholder="0.00" value="${esc(d.amt)}" aria-label="Amount per trade in USDT"><em>USDT</em></div>
      <div class="al-chp">${[10, 25, 50, 100].map(v => `<button type="button" data-q="${v}" class="${+d.amt === v ? "on" : ""}">${v}</button>`).join("")}<button type="button" class="mx" data-max>Max</button></div>
      <div class="al-over ${over ? "on" : ""}" data-over>${gi("warn", "dn", 14)}<span>Above your balance</span></div></div>
    <button type="button" class="al-adv ${adv ? "open" : ""}" data-advt aria-expanded="${adv}"><span>${gi("sliders")}Advanced</span><span class="cv">${ic("chevd", 16, 2.4)}</span></button>
    ${adv ? `<div class="al-advb">
      ${row("lev", "Leverage", seg("levMode", [["fixed", "Fixed"], ["signal", "Signal"]]), `<div class="al-arh"><input class="al-mn" data-n="lev" inputmode="numeric" value="${esc(d.lev)}" aria-label="Leverage" style="width:72px"><div class="at-chips" style="flex:1;justify-content:flex-end">${[3, 5, 10, 20, 50].map(v => `<button type="button" data-lev="${v}" class="${+d.lev === v ? "on" : ""}">${v}x</button>`).join("")}</div></div>`)}
      ${row("margin", "Margin", seg("margin", [["isolated", "Isolated"], ["cross", "Cross"]]))}
      ${row("entry", "Entry", seg("entry", [["limit", "Limit"], ["market", "Market"], ["even", "Split"]]))}
      ${row("tp", "Take profit", "", seg("tp", [["smart", "Smart"], ["even", "Even"], ["tp1_30", "TP1 30%"], ["tp1_all", "TP1 all"], ["custom", "Custom"]]))}
      ${row("sl", "Stop loss", "", seg("sl", [["signal", "Signal"], ["fixed", "Fixed %"], ["off", "Off"]]) + (d.sl === "fixed" ? `<div class="al-arh"><span class="al-hint">% from entry</span><input class="al-mn" data-n="slPct" inputmode="decimal" value="${esc(d.slPct)}" aria-label="Stop loss percent" style="margin-inline-start:auto"></div>` : "") + (d.sl === "off" ? `<div class="al-hint bad al-over on" style="display:flex">${gi("warn", "dn", 14)}<span>No stop loss: you can lose the whole margin</span></div>` : ""))}
      ${row("shield", "Move stop to entry after TP1", `<button type="button" class="at-sw ${d.beTp ? "on" : ""}" role="switch" aria-checked="${!!d.beTp}" data-sw="beTp" aria-label="Move stop to entry after TP1"><i></i></button>`)}
      ${row("layers", "Max trades", `<input class="al-mn" data-n="maxTrades" inputmode="numeric" value="${esc(d.maxTrades)}" aria-label="Max open trades (0 = no limit)" placeholder="0">`)}
      ${row("ban", "Blocked coins", "", `<input data-n="blk" autocapitalize="characters" placeholder="PEPE, DOGE" value="${esc(Array.isArray(d.blk) ? d.blk.join(", ") : String(d.blk || ""))}" aria-label="Blocked coins">`)}</div>` : ""}
    <div class="at-err" data-err role="alert"></div>
    <div class="at-btns">${fol ? `<button type="button" class="at-btn sell" data-stop>Stop copying</button>` : ""}<button type="button" class="at-btn primary" data-save>${fol ? "Save" : "Copy"}</button></div></div>`; };
  U.sheet("Copy · " + (c.name || c.id), `<div data-sbox></div>`, el => {
    const box = el.querySelector("[data-sbox]");
    const grab = () => { const a = box.querySelector("[data-amt]"); if (a) d.amt = a.value.trim().replace(",", "."); box.querySelectorAll("[data-n]").forEach(i => d[i.dataset.n] = i.value.trim()); };
    const paint = () => { box.innerHTML = html(); bind(); };
    function bind(){
      const er = () => box.querySelector("[data-err]");
      box.querySelectorAll("[data-q]").forEach(b => b.onclick = () => { grab(); hap(4); d.amt = b.dataset.q; paint(); });
      const mx = box.querySelector("[data-max]"); if (mx) mx.onclick = () => { grab(); hap(4); const v = Math.floor(totalFut() * 100) / 100; d.amt = v > 0 ? String(v) : ""; paint(); };
      const ai = box.querySelector("[data-amt]"); if (ai) ai.oninput = () => { const o = num(ai.value.replace(",", ".")) > totalFut(); const w = box.querySelector("[data-over]"), p = ai.closest(".al-amt"); if (w) w.classList.toggle("on", o); if (p) p.classList.toggle("over", o); };
      box.querySelector("[data-advt]").onclick = () => { grab(); hap(4); adv = !adv; paint(); };
      box.querySelectorAll("[data-s]").forEach(b => b.onclick = () => { grab(); hap(4); d[b.dataset.s] = b.dataset.v; paint(); });
      box.querySelectorAll("[data-lev]").forEach(b => b.onclick = () => { grab(); hap(4); d.lev = +b.dataset.lev; paint(); });
      box.querySelectorAll("[data-sw]").forEach(b => b.onclick = () => { grab(); hap(5); d[b.dataset.sw] = !d[b.dataset.sw]; paint(); });
      const stop = box.querySelector("[data-stop]");
      if (stop) stop.onclick = async () => { grab(); if (!(await warnBox("Stop copying?", "New signals from " + (c.name || "this channel") + " will not be copied. Open trades stay.", "Stop copying"))) return copySheet(chId); stop.disabled = true;
        try { const r = await call("apitrade/follow", {ch: chId, on: false, settings: f || {}}); if (ST && r && r.follows) ST.follows = r.follows; else if (ST) { ST.follows = Object.assign({}, follows(), {[chId]: Object.assign({}, f, {on: 0})}); } hap(8); toast("Copying stopped", "ok"); U.closeLayer && U.closeLayer(); redraw(); }
        catch (x){ er().textContent = errMsg(x); stop.disabled = false; } };
      box.querySelector("[data-save]").onclick = async e => {
        grab(); const btn = e.currentTarget, amt = num(d.amt);
        const lev = Math.round(num(d.lev)), slp = num(d.slPct), mt = Math.round(num(d.maxTrades));
        if (!(amt >= 1 && amt <= 100000)) return er().textContent = "Enter an amount between 1 and 100000 USDT.";
        if (lev < 1 || lev > 125) { adv = true; paint(); return er().textContent = "Leverage must be 1 to 125."; }
        if (mt < 0) return er().textContent = "Values cannot be negative.";
        if (d.sl === "fixed" && !(slp > 0 && slp < 100)) return er().textContent = "Stop loss percent must be between 0 and 100.";
        const settings = {amt, levMode: d.levMode === "signal" ? "signal" : "fixed", lev, margin: d.margin, entry: d.entry, tp: d.tp, sl: d.sl, slPct: slp || 5, beTp: !!d.beTp, grace: num(d.grace, 0.1), maxTrades: mt, alerts: d.alerts, blk: Array.isArray(d.blk) ? d.blk : String(d.blk || "").split(/[\s,;]+/).filter(Boolean).slice(0, 30)};
        btn.disabled = true;
        try { const r = await call("apitrade/follow", {ch: chId, on: true, settings}); if (ST) ST.follows = (r && r.follows) || Object.assign({}, follows(), {[chId]: Object.assign({}, settings, {on: 1})}); hap(10); U.fx && U.fx("ok"); toast(fol ? "Copy settings saved" : "Copying " + (c.name || "channel"), "ok"); U.closeLayer && U.closeLayer(); redraw(); }
        catch (x){ er().textContent = errMsg(x); btn.disabled = false; }
      };
    }
    paint();
  });
}

/* ---------- screens ---------- */
function refreshView(){ load(true).then(() => { fetchPos(); redraw(); }); }
function screen(tab, arg){
  let root = null, timers = [], offMedia = null;
  const frame = () => {
    if (!loggedIn()) return PROD_TABS + loginCard();
    if (!ST) return PROD_TABS + (failed ? `<div class="at-card al-empty"><b style="font-size:16px">Could not load API Trade</b><p>Check your connection and try again.</p><button type="button" class="at-btn primary" data-retry>Retry</button></div>` : `<p class="al-hint" style="padding:20px 0">Loading...</p>`);
    if (tab === "ch") return `<header class="al-hd"><button class="icon-btn" data-back aria-label="Back">${ic("back", 20)}</button><h1>${esc((chanOf(arg) || {}).name || "Channel")}</h1><span style="width:40px"></span></header>${lockBanner()}${detailBody(arg)}`;
    const body = tab === "positions" ? posBody() : tab === "history" ? histBody() : tab === "connect" ? connBody() : chansBody();
    return PROD_TABS + lockBanner() + offNote2() + summary() + subTabs(tab) + `<div style="margin-top:12px">${body}</div>`;
  };
  const draw = () => { if (!root) return; const sc = window.scrollY; root.innerHTML = frame(); if (window.scrollY !== sc) window.scrollTo(0, sc); };
  const onClick = async e => {
    const t = e.target, b = s => t.closest(s);
    if (b("[data-real]")){ hap(6); return window.ACCT && ACCT.setMode("real"); }
    if (b("[data-retry]")){ failed = false; draw(); load(true).then(draw); return; }
    const cp = b("[data-cp]"); if (cp){ e.stopPropagation(); hap(6); return copySheet(cp.dataset.cp); }
    const go = b("[data-go]"); if (go){ hap(3); location.hash = go.dataset.go; return; }
    if (b("[data-add]")){ if (!loggedIn()){ location.hash = "#/login"; return; } if (locked()) return; hap(8); return wizard(); }
    if (b("[data-dep]")){ hap(6); location.hash = "#/deposit"; return; }
    const pz = b("[data-pz]"); if (pz){ if (pz.disabled || locked()) return; hap(6); const id = pz.dataset.pz, a = accts().find(x => x.id === id); if (!a) return; if (!a.paused && !(await warnBox("Turn copying off?", "No new trades will be opened on this account.", "Turn off"))) return; pz.disabled = true;
      try { const r = await call("apitrade/pause", {acct: id, on: !a.paused}); a.paused = r && r.paused != null ? !!r.paused : !a.paused; toast(a.paused ? "Copying paused" : "Copying resumed", "ok"); } catch (x){ toast(errMsg(x), "bad"); }
      return refreshView(); }
    const rc = b("[data-rc]"); if (rc){ if (locked()) return; hap(8); const a = accts().find(x => x.id === rc.dataset.rc); return wizard({ex: a && a.ex, acct: rc.dataset.rc, recheck: 1}); }
    const fx = b("[data-fix]"); if (fx){ if (locked()) return; hap(8); const a = accts().find(x => x.id === fx.dataset.fix); return wizard({ex: a && a.ex, acct: fx.dataset.fix, fix: 1}); }
    const rm = b("[data-rm]"); if (rm){ if (locked()) return; hap(8); const id = rm.dataset.rm;
      if (!(await warnBox("Remove exchange?", "Copying stops for this account. Your funds stay on your exchange.", "Remove"))) return;
      try { await call("apitrade/remove", {acct: id}); hap(10); toast("Exchange removed", "ok"); refreshView(); } catch (x){ toast(errMsg(x), "bad"); } }
  };
  return {html: `<div class="at-root al-root"></div>`, title: "API Trade",
    mount(view){
      root = view.querySelector(".al-root") || view; cur = {draw}; root.onclick = onClick;
      root.onkeydown = e => { if (e.key === "Enter" && e.target.matches && e.target.matches("[data-go]")) location.hash = e.target.dataset.go; };
      if (!loggedIn()){ ST = null; D.ch = D.pos = D.hist = null; draw(); return; }
      draw(); if (window.NTMedia && NTMedia.onChange) try { offMedia = NTMedia.onChange(() => { if (root && root.isConnected && tab === "connect") draw(); }); } catch {}
      load(true).then(s => { failed = !s; draw(); if (s){ if (tab === "" || tab === "ch") fetchCh(); if (accts().length){ if (tab !== "ch"){ fetchPos(); fetchHist(); } } } });
      if (tab === "" || tab === "ch") fetchCh();
      timers.push(setInterval(() => { if (document.hidden || !root || !root.isConnected) return; if (tab === "positions" && ST && accts().length) fetchPos(); }, 10000));
      timers.push(setInterval(() => { if (document.hidden || !root || !root.isConnected) return; if ((tab === "" || tab === "ch") && ST) fetchCh(); }, 30000));
    },
    unmount(){ if (offMedia){ try { offMedia(); } catch {} offMedia = null; } timers.forEach(clearInterval); timers = []; if (cur && cur.draw === draw) cur = null; root = null; }};
}

/* ---------- route wrapper ---------- */
Pages.apitrade = (params = []) => {
  if (!ST && !loading && loggedIn() && Date.now() - lastTry > 20000) load();
  const a = params[0];
  return screen(a === "ch" ? "ch" : a === "positions" || a === "trades" ? "positions" : a === "history" ? "history" : a === "connect" || a === "live" ? "connect" : "", params[1]);
};
window.APITRADE_LIVE = {state: () => ST, load, wizard, copy: copySheet};
})();
