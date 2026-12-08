/* ===== v9.5 admin part 14 (admin-only bundle): IP block (owner only)
   1) Admin -> Logs gets a "Blocked IPs" card: block an exact IP with a note, search, list (time / note / by) with Unblock;
      tab "Blocked users": block a user by email, list of blocked users with Unblock. The user page gets "Block user" / "Unblock user"
      (account blocked + signed out + sign-up / recent login IPs blocked; the confirm sheet lists those IPs).
   2) Every IP the admin sees on a page (Logs -> Logins, user page login history, Sign-ins, Support user card, Team activity,
      Deleted accounts) gets a small "Block IP" / "Unblock" button next to it (found in the page, so the other admin files stay unchanged).
   Each add / del asks in a confirm sheet first; the server then asks the owner's Fund Password (428 flow in js/cloud.js).
   Server: backend/eng_ipblock.js (admin/ipblock/list | add | del); enforced in backend/worker.js for every host and path. */
(function(){
const reg = fn => { if (typeof window.onAdmin === "function") window.onAdmin(fn); else if (window.Admin2) fn(window.Admin2); };
reg(X => {
if (!X || !window.U || X.__ipb) return;
X.__ipb = true;
const {V, A, I, esc, card, secH, empty, TIPS, confirmSheet} = X;
const {toast} = U;
const CLD = () => !!(window.Cloud && Cloud.on && Cloud.call);
const who = () => (A && A.me && A.me()) || {};
const isOwner = () => { const m = who(); return m.role === "admin" && !Array.isArray(m.staff) && m.owner !== false; };
const fdt = t => { try { return new Date(t).toLocaleString(undefined, {day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit"}); } catch { return ""; } };
/* light check only (the server validates and normalises): IPv4 dotted, or IPv6 with at least two colons */
const looksIp = s => /^\d{1,3}(\.\d{1,3}){3}$/.test(s) || (/^[0-9a-f:.]+$/i.test(s) && (s.match(/:/g) || []).length >= 2 && s.length <= 45);

const css = document.getElementById("a14-css") || Object.assign(document.createElement("style"), {id: "a14-css"});
css.textContent = `.a14-ipb{display:inline-flex;align-items:center;gap:4px;margin-left:6px;padding:2px 8px;height:22px;border-radius:999px;border:1px solid var(--line);background:transparent;color:var(--down);font-size:11px;font-weight:600;line-height:1;cursor:pointer;vertical-align:middle;white-space:nowrap}
.a14-ipb.on{color:var(--up);border-color:currentColor}.a14-ipb[disabled]{opacity:.5;pointer-events:none}
.a14-add{display:grid;grid-template-columns:1fr 1fr auto;gap:8px;align-items:end}.a14-add .a2-f{margin:0}.a14-add .a2-b.sm{height:44px}
@media (max-width:560px){.a14-add{grid-template-columns:1fr}.a14-add .a2-b.sm{width:100%}}
.a14-row{display:flex;align-items:center;gap:10px;padding:10px 0;border-top:1px solid var(--line)}.a14-row:first-child{border-top:0}
.a14-row .a14-m{flex:1;min-width:0}.a14-row b{display:block;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px;word-break:break-all;user-select:all}
.a14-row small{display:block;font-size:11.5px;opacity:.7;margin-top:2px;word-break:break-word}
.a14-sum{display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;font-size:12px;opacity:.75;margin:8px 0 4px}`;
if (!css.parentNode) document.head.appendChild(css);

TIPS.ipblock = ["Blocked IPs", "<p>Block one exact IP address (IPv4 or IPv6), for example a spam bot. Every visit from it is refused: the app, the landing page, the admin panel and the API all answer <b>Access blocked</b>.</p><p>Unblock makes it work again. Changes reach every server within about a minute.</p><p><b>Block user</b> (user page, or the Blocked users tab): the account is blocked and signed out, log in and sign-up with its email answer Access blocked, and its sign-up IP and login IPs of the last 30 days (max 20) are blocked. Unblock user removes only those IPs; IPs you added by hand stay.</p><p>Your own IP, private and local addresses can't be blocked. Each change asks your Fund Password. Up to 5000 IPs.</p>"];

/* ---------- shared state: which IPs are blocked (only the ones seen on pages are asked) ---------- */
const BL = new Map();   /* ip (as shown) -> true / false */
let MY = "";
async function act(ip, block, note){
  try {
    const j = await Cloud.call(block ? "admin/ipblock/add" : "admin/ipblock/del", block ? {ip, note: note || ""} : {ip});
    BL.set(ip, block); if (j && j.ip) BL.set(j.ip, block);
    paint(); window.dispatchEvent(new Event("a14:ipb"));
    toast(block ? (j && j.already ? "This IP was already blocked" : "IP blocked") : "IP unblocked", "ok");
    return true;
  } catch (e){ if (!e.cancel) toast(e.message || "Could not save", "bad"); return false; }
}
function ask(ip, block, note, done){
  confirmSheet(block ? `Block ${ip}?` : `Unblock ${ip}?`, "",
    block ? "Every visit from this IP will be refused (app, landing page, admin and API)." : "Visits from this IP will work again.",
    block ? "Block" : "Unblock", block ? "dng" : "pri",
    async () => { const ok = await act(ip, block, note); if (done) done(ok); });
}

/* ---------- block / unblock a USER (account + their sign-up and recent login IPs) ---------- */
const ipList = l => l.length ? `<ul style="margin:6px 0 0;padding-left:18px">${l.map(x => `<li style="font-family:ui-monospace,monospace;word-break:break-all">${esc(x.ip || x)}${x.why ? ` <span style="opacity:.7;font-family:inherit">(skipped: ${esc(x.why)})</span>` : ""}</li>`).join("")}</ul>` : "";
async function userAsk(t, block, done){
  let j; try { j = await Cloud.call("admin/ipblock/users/list", t); } catch (e){ toast(e.message || "Could not load", "bad"); return; }
  if (j.owner) return toast("This is the owner account", "bad");
  const em = esc(j.email || "");
  const hint = block
    ? `<b>${em}</b> is blocked and signed out on every device. Log in and sign-up with this email answer "Access blocked".<br>${j.preview.length ? `Every visit from these IPs (sign-up + logins of the last 30 days) will be refused:${ipList(j.preview)}` : "No IP to block was found for this user."}${j.skipped.length ? `<br>Not blocked:${ipList(j.skipped)}` : ""}`
    : `<b>${em}</b> can use the account again.${j.ips.length ? `<br>These IPs added for this user are unblocked (IPs you added by hand stay):${ipList(j.ips)}` : ""}`;
  confirmSheet(block ? "Block this user?" : "Unblock this user?", "", hint, block ? "Block user" : "Unblock user", block ? "dng" : "pri", async () => {
    try {
      const r = await Cloud.call("admin/ipblock/user", {uid: j.uid, block});
      (r.added || []).concat(r.already || []).forEach(ip => BL.set(ip, true)); if (!block) j.ips.forEach(ip => BL.set(ip, false));
      paint(); window.dispatchEvent(new Event("a14:ipb"));
      toast(block ? `User blocked · ${(r.added || []).length} IP${(r.added || []).length === 1 ? "" : "s"} blocked${(r.skipped || []).length ? ` · ${r.skipped.length} skipped (${r.skipped.map(x => x.ip + ": " + x.why).join(", ")})` : ""}` : `User unblocked · ${r.removed || 0} IP${r.removed === 1 ? "" : "s"} removed`, "ok");
      if (done) done(r);
    } catch (e){ if (!e.cancel) toast(e.message || "Could not save", "bad"); }
  });
}

/* ---------- 1) Blocked IPs card on Admin -> Logs ---------- */
const vl = V.logs;
if (vl) V.logs = (...a) => {
  const p = vl(...a); if (!p || !p.html || !isOwner() || !CLD()) return p;
  p.html += card(secH(I("shield", 18), "Blocked IPs", "ipblock"), `
    <p class="a2-hint" style="margin:0 0 10px">Every visit from a blocked IP is refused (app, landing page, admin and API). Use it against spam bots.</p>
    <div class="chips" id="ipbT" role="tablist"><button type="button" role="tab" data-k="ip" class="on">Blocked IPs</button><button type="button" role="tab" data-k="user">Blocked users</button></div>
    <div id="ipbPu" hidden style="margin-top:10px"><div class="a14-add" style="grid-template-columns:1fr auto">
      <label class="a2-f"><span>Block a user by email</span><input id="ipbU" type="email" maxlength="120" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="user@example.com"></label>
      <button type="button" class="a2-b sm dng" id="ipbUA">Block user</button></div>
      <p class="a2-hint" style="margin:6px 0 0">Blocks the account, signs it out and blocks its sign-up IP and login IPs of the last 30 days (max 20).</p></div>
    <div id="ipbPi" style="margin-top:10px"><div class="a14-add">
      <label class="a2-f"><span>IP address</span><input id="ipbI" type="text" maxlength="45" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="e.g. 203.0.113.7 or 2001:db8::1" data-noipb></label>
      <label class="a2-f"><span>Note (optional)</span><input id="ipbN" type="text" maxlength="200" autocomplete="off" placeholder="Spam bot sign-ups"></label>
      <button type="button" class="a2-b sm dng" id="ipbA">Block IP</button>
    </div></div>
    <p class="a2-hint" id="ipbE" role="alert" style="color:var(--down);margin:6px 0 0"></p>
    <label class="a2-f" style="margin-top:10px"><span>Search</span><input id="ipbQ" type="search" maxlength="64" autocomplete="off" placeholder="IP, note or admin" aria-label="Search"></label>
    <div class="a14-sum"><span id="ipbC"></span><span id="ipbMe"></span></div>
    <div id="ipbL" data-noipb><p class="a2-hint a2-ld">Loading…</p></div>`, "s2");
  const m = p.mount;
  p.mount = function(r){
    const out = m && m.apply(this, arguments);
    const q = s => r.querySelector(s), L = q("#ipbL"); if (!L) return out;
    let T = 0, seq = 0, mode = "ip";
    const loadUsers = async my => {
      try {
        const j = await Cloud.call("admin/ipblock/users/list", {q: q("#ipbQ").value.trim()}); if (my !== seq || !r.isConnected) return;
        q("#ipbC").textContent = `${j.count} blocked user${j.count === 1 ? "" : "s"}`;
        L.innerHTML = j.users.length ? j.users.map(x => `<div class="a14-row"><div class="a14-m"><b>${esc(x.email)}</b><small>${x.ips} IP${x.ips === 1 ? "" : "s"} blocked · ${esc(fdt(x.t))}${x.by ? " · by " + esc(x.by) : ""}${x.note ? " · " + esc(x.note) : ""}</small></div><a class="a2-b sm" href="#/admin/user/${esc(x.uid)}">Open</a><button type="button" class="a2-b sm" data-udel="${esc(x.uid)}">Unblock</button></div>`).join("")
          : empty(q("#ipbQ").value.trim() ? "Nothing matches your search." : "No blocked users.");
      } catch (e){ if (my === seq) L.innerHTML = empty(esc((e && e.message) || "Could not load")); }
    };
    const load = async () => {
      const my = ++seq;
      if (mode === "user") return loadUsers(my);
      try {
        const j = await Cloud.call("admin/ipblock/list", {q: q("#ipbQ").value.trim()}); if (my !== seq || !r.isConnected) return;
        MY = j.myIp || MY;
        q("#ipbC").textContent = `${j.count} blocked (max ${j.max})${j.count > j.shown ? ` · newest ${j.shown} shown, search to find others` : ""}`;
        q("#ipbMe").textContent = MY ? "Your IP: " + MY : "";
        (j.rows || []).forEach(x => BL.set(x.ip, true));
        L.innerHTML = (j.rows || []).length ? j.rows.map(x => `<div class="a14-row"><div class="a14-m"><b>${esc(x.ip)}</b><small>${x.note ? esc(x.note) + " · " : ""}${esc(fdt(x.t))}${x.by ? " · by " + esc(x.by) : ""}</small></div><button type="button" class="a2-b sm" data-ipdel="${esc(x.ip)}">Unblock</button></div>`).join("")
          : empty(q("#ipbQ").value.trim() ? "Nothing matches your search." : "No blocked IPs.");
      } catch (e){ if (my === seq) L.innerHTML = empty(esc((e && e.message) || "Could not load")); }
    };
    q("#ipbQ").oninput = () => { clearTimeout(T); T = setTimeout(load, 300); };
    q("#ipbA").onclick = () => {
      const ip = q("#ipbI").value.trim(), er = q("#ipbE"); er.textContent = "";
      if (!ip) return er.textContent = "Enter an IP address.";
      if (ip.includes("/")) return er.textContent = "Enter one exact IP address (ranges are not supported).";
      if (!looksIp(ip)) return er.textContent = "This is not a valid IPv4 or IPv6 address.";
      if (MY && ip.toLowerCase() === MY) return er.textContent = "You can't block your own IP.";
      ask(ip, true, q("#ipbN").value.trim(), ok => { if (ok){ q("#ipbI").value = ""; q("#ipbN").value = ""; } });
    };
    q("#ipbI").onkeydown = e => { if (e.key === "Enter") q("#ipbA").click(); };
    L.onclick = e => { const b = e.target.closest("[data-ipdel]"); if (b) return ask(b.dataset.ipdel, false, ""); const u = e.target.closest("[data-udel]"); if (u) userAsk({uid: u.dataset.udel}, false); };
    q("#ipbT").onclick = e => { const b = e.target.closest("[data-k]"); if (!b) return; mode = b.dataset.k; r.querySelectorAll("#ipbT button").forEach(x => x.classList.toggle("on", x === b));
      q("#ipbPi").hidden = mode !== "ip"; q("#ipbPu").hidden = mode !== "user"; q("#ipbQ").placeholder = mode === "ip" ? "IP, note or admin" : "Email"; q("#ipbE").textContent = ""; L.innerHTML = `<p class="a2-hint a2-ld">Loading…</p>`; load(); };
    q("#ipbUA").onclick = () => { const em = q("#ipbU").value.trim(), er = q("#ipbE"); er.textContent = "";
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) return er.textContent = "Enter the user's email.";
      userAsk({email: em}, true, () => { q("#ipbU").value = ""; }); };
    q("#ipbU").onkeydown = e => { if (e.key === "Enter") q("#ipbUA").click(); };
    const h = () => { if (!r.isConnected) return window.removeEventListener("a14:ipb", h); load(); };   /* a Block / Unblock anywhere refreshes the list */
    window.addEventListener("a14:ipb", h);
    load();
    return out;
  };
  return p;
};

/* ---------- 1b) user detail page: Block user / Unblock user ---------- */
const vu = V.user;
if (vu) V.user = (...a) => {
  const p = vu(...a); if (!p || !p.html || !isOwner() || !CLD()) return p;
  const id = String(a[0] || ""); if (!id) return p;
  p.html += card(secH(I("shield", 18), "Block user", "ipblock"), `<div id="ipbUser" data-noipb><p class="a2-hint a2-ld">Loading…</p></div>`, "s2");
  const m = p.mount;
  p.mount = function(r){
    const out = m && m.apply(this, arguments), box = r.querySelector("#ipbUser"); if (!box) return out;
    const load = async () => {
      try {
        const j = await Cloud.call("admin/ipblock/users/list", {uid: id}); if (!r.isConnected) return;
        if (j.owner){ box.closest(".a2-card").remove(); return; }
        box.innerHTML = j.blocked
          ? `<p class="a2-hint" style="margin:0 0 8px">Blocked since ${esc(fdt(j.since))}. Log in and sign-up with this email answer "Access blocked"${j.ips.length ? ` and ${j.ips.length} IP${j.ips.length === 1 ? " is" : "s are"} refused` : ""}.</p><div class="a2-btns"><button type="button" class="a2-b pri" id="ipbUb">Unblock user</button></div>`
          : `<p class="a2-hint" style="margin:0 0 8px">Blocks the account, signs it out everywhere and refuses every visit from its sign-up IP and login IPs of the last 30 days (${j.preview.length} found).</p><div class="a2-btns"><button type="button" class="a2-b dng" id="ipbUb">Block user</button></div>`;
        box.querySelector("#ipbUb").onclick = () => userAsk({uid: id}, !j.blocked, () => load());
      } catch (e){ box.innerHTML = `<p class="a2-hint">${esc((e && e.message) || "Could not load")}</p>`; }
    };
    load();
    return out;
  };
  return p;
};

/* ---------- 2) Block / Unblock button next to every IP shown on an admin page ---------- */
const SEL = 'span[style*="user-select:all"], .sp-ue, .a9-ip[data-cp]';
function btnHtml(ip){ const on = BL.get(ip) === true; return `<button type="button" class="a14-ipb${on ? " on" : ""}" data-ipb="${esc(ip)}" aria-label="${on ? "Unblock" : "Block"} IP ${esc(ip)}">${on ? "Unblock" : "Block IP"}</button>`; }
function paint(){
  document.querySelectorAll("button.a14-ipb[data-ipb]").forEach(b => {
    const ip = b.dataset.ipb, on = BL.get(ip) === true;
    b.classList.toggle("on", on); b.textContent = on ? "Unblock" : "Block IP"; b.setAttribute("aria-label", (on ? "Unblock" : "Block") + " IP " + ip); b.disabled = false;
  });
}
let ASK = new Set(), AT = 0;
function check(){
  clearTimeout(AT);
  AT = setTimeout(async () => {
    const ips = [...ASK].slice(0, 300); ASK = new Set(); if (!ips.length || !CLD()) return;
    try { const j = await Cloud.call("admin/ipblock/list", {check: ips}); const s = new Set(j.blocked || []); MY = j.myIp || MY;
      ips.forEach(ip => BL.set(ip, s.has(ip) || s.has(ip.toLowerCase()))); paint(); } catch {}
  }, 250);
}
function scan(){
  if (!document.body.classList.contains("adm-mode") || !isOwner() || !CLD()) return;
  const root = document.getElementById("view") || document.body;
  root.querySelectorAll(SEL).forEach(el => {
    if (el.dataset.ipbDone || el.closest("[data-noipb]")) return;
    el.dataset.ipbDone = "1";
    const ip = String(el.dataset.cp || el.textContent || "").trim();
    if (!looksIp(ip)) return;
    if (MY && ip.toLowerCase() === MY) return;   /* your own IP can't be blocked */
    el.insertAdjacentHTML("afterend", btnHtml(ip));
    if (!BL.has(ip)) ASK.add(ip);
  });
  if (ASK.size) check();
}
let RAF = 0;
const later = () => { if (!RAF) RAF = requestAnimationFrame(() => { RAF = 0; scan(); }); };
new MutationObserver(later).observe(document.body, {childList: true, subtree: true});
document.addEventListener("click", e => {
  const b = e.target.closest && e.target.closest("button.a14-ipb[data-ipb]"); if (!b) return;
  e.preventDefault(); e.stopPropagation();
  const ip = b.dataset.ipb, on = BL.get(ip) === true;
  ask(ip, !on, "");
}, true);
later();
});
})();
