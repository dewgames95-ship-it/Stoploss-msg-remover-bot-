/* ===== v8.6 Contact Support: real people, tickets on the server (backend/eng_support.js) =====
   #/support          tips, support hours (UTC + local), agent profile by the user's country, new ticket (topic, message, up to 4 images),
                      Telegram button (link from Admin -> Support), the user's tickets, quick help (deposit / withdraw / KYC)
   #/support/<no>     chat with support: text is selectable, images open full size, replies arrive live
   window.SUPPORT     shared parts for the admin inbox (js/admin4.js): agent, avatar, bubbles, images, picker, Telegram link */
(function(){
if (!window.Pages || !window.U) return;
const {esc, toast, ic} = U;
const on = () => { try { return !!(window.Cloud && Cloud.on && Cloud.token && Cloud.token()); } catch { return false; } };
const call = (p, b) => Cloud.call(p, b || {});
const fdt = t => { try { return new Date(t).toLocaleString(undefined, {day: "numeric", month: "short", hour: "2-digit", minute: "2-digit"}); } catch { return ""; } };
const TOPICS = ["Deposit", "Withdraw", "KYC", "Trading", "Account", "Other"];
const HOURS = [90, 1170];   /* 01:30 - 19:30 UTC (07:00 - 01:00 India time) */

/* agent profile by the user's country (Admin -> Support can set a name + photo per region) */
const REG = {IN: "in", PK: "sa", BD: "sa", LK: "sa", NP: "sa", AE: "me", SA: "me", QA: "me", KW: "me", OM: "me", BH: "me", EG: "me", JO: "me", IQ: "me", TR: "me", IR: "me",
  NG: "af", KE: "af", ZA: "af", GH: "af", TZ: "af", UG: "af", ET: "af", MA: "af", US: "am", CA: "am", MX: "am", BR: "am", AR: "am", CO: "am", CL: "am", PE: "am",
  CN: "as", HK: "as", TW: "as", JP: "as", KR: "as", SG: "as", MY: "as", ID: "as", TH: "as", VN: "as", PH: "as", AU: "as", NZ: "as"};
const EU = "GB IE DE FR ES IT NL BE PT AT CH SE NO DK FI PL CZ RO GR HU UA RU".split(" "); EU.forEach(c => { REG[c] = "eu"; });
const AGENTS = {in: ["Ananya", "India"], sa: ["Ayesha", "South Asia"], me: ["Omar", "Middle East"], af: ["Amara", "Africa"], eu: ["Sophie", "Europe"], am: ["Emily", "Americas"], as: ["Mei", "Asia Pacific"], gl: ["Alex", "Other countries"]};
const HUE = {in: 18, sa: 160, me: 200, af: 30, eu: 260, am: 340, as: 120, gl: 220};
const cfg = () => { try { const s = window.Brand && Brand.get().support; return s && typeof s === "object" ? s : {}; } catch { return {}; } };
const tgLink = () => { const v = String(cfg().tg || "").trim(); return /^https:\/\/(t\.me|telegram\.me)\/[\w+\-/]{2,80}$/i.test(v) ? v : ""; };
/* v8.9: illustrated agents. Every ticket number maps to a different agent (rotating), so each new ticket is handled by someone else. */
const ROSTER = ["Priya", "Daniel", "Aisha", "Marcus", "Mei", "Lucas", "Sofia", "Omar", "Amara", "Ethan", "Yuki", "Ravi"];
const RDEF = {in: 0, sa: 2, me: 7, af: 8, eu: 1, am: 3, as: 4, gl: 5};   /* default face per region (new-ticket screen, before a ticket exists) */
function agentOf(cc, no){
  const r = REG[String(cc || "").toUpperCase()] || "gl", o = (cfg().agents || {})[r] || {};
  const photo = /^data:image\/(png|jpe?g|webp);base64,/.test(o.p || "") ? o.p : "";
  const i = no > 0 ? (no - 1) % ROSTER.length : RDEF[r], nm = String(o.n || "").trim().slice(0, 24);
  /* an admin-set name / photo for the region still wins; otherwise the rotating agent */
  return {reg: r, name: nm || ROSTER[i], photo: photo || `assets/support/a${i + 1}.svg`, hue: HUE[r]};
}
const avatar = (ag, s = 40) => ag.photo ? `<img class="sp-av" src="${ag.photo}" alt="" width="${s}" height="${s}">`
  : `<span class="sp-av sp-avi" style="width:${s}px;height:${s}px;font-size:${Math.round(s * .42)}px;--h:${ag.hue}" aria-hidden="true">${esc(ag.name[0])}</span>`;
const isOnline = () => { const d = new Date(), m = d.getUTCHours() * 60 + d.getUTCMinutes(); return m >= HOURS[0] && m < HOURS[1]; };
const localHours = () => { try { const d = new Date(), a = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 1, 30)), b = new Date(a.getTime() + (HOURS[1] - HOURS[0]) * 60e3);
  const f = x => x.toLocaleTimeString(undefined, {hour: "2-digit", minute: "2-digit"}); return `${f(a)} – ${f(b)}`; } catch { return ""; } };
const TG_SVG = `<svg class="sp-tgi" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><circle cx="12" cy="12" r="12" fill="#29a9eb"/><path fill="#fff" d="M5.4 11.8 16.9 7.3c.5-.2 1 .1.8.9l-2 9.3c-.1.6-.5.8-1 .5l-3-2.2-1.5 1.4c-.2.2-.3.3-.6.3l.2-3.1 5.6-5c.2-.2 0-.3-.4-.1l-6.9 4.3-3-.9c-.6-.2-.6-.6.3-.9z"/></svg>`;

/* images: pick from gallery, shrink to a phone-size JPEG */
const shrink = f => new Promise(res => {
  if (!f || !/^image\//.test(f.type)) return res("");
  const url = URL.createObjectURL(f), im = new Image();
  im.onload = () => { try { const k = Math.min(1, 1280 / Math.max(im.width, im.height, 1)), c = document.createElement("canvas"); c.width = Math.max(1, Math.round(im.width * k)); c.height = Math.max(1, Math.round(im.height * k));
    const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height);
    let q = .82, u = c.toDataURL("image/jpeg", q); while (u.length > 600000 && q > .3){ q -= .12; u = c.toDataURL("image/jpeg", q); } URL.revokeObjectURL(url); res(u.length <= 690000 ? u : ""); } catch { res(""); } };
  im.onerror = () => { URL.revokeObjectURL(url); res(""); }; im.src = url;
});
/* attach row: input[type=file] + thumbnails; returns {get, clear} */
function picker(box, onChange){
  let list = [];
  const draw = () => { box.querySelector("[data-th]").innerHTML = list.map((u, i) => `<span class="sp-th"><img src="${u}" alt=""><button type="button" data-rm="${i}" aria-label="Remove image">${ic("x", 12)}</button></span>`).join(""); onChange && onChange(list.length); };
  const inp = box.querySelector("input[type=file]");
  inp.onchange = async () => {
    const files = [...inp.files].slice(0, 20 - list.length); inp.value = "";
    if (!files.length){ toast("You can attach up to 20 images at a time.", "info"); return; }
    for (const f of files){ const u = await shrink(f); if (u) list.push(u); else toast("That file is not a photo or is too large.", "bad"); }
    if (list.length > 20) list = list.slice(0, 20); draw();
  };
  box.addEventListener("click", e => { const b = e.target.closest("[data-rm]"); if (b){ list.splice(+b.dataset.rm, 1); draw(); } });
  return {get: () => list.slice(), clear: () => { list = []; draw(); }};
}
const attachHtml = (id = "spF") => `<label class="sp-att" for="${id}">${ic("image", 18)}<span>Add images</span></label><input id="${id}" type="file" accept="image/*" multiple hidden><div class="sp-ths" data-th></div>`;

/* chat bubbles: side "u" = this viewer is the user, "a" = the viewer is the admin */
const link = s => esc(s).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>');
function bubbles(msgs, side, ag, uname){
  let last = "";
  return msgs.map(m => {
    const mine = side === "a" ? m.a : !m.a, d = new Date(m.t).toDateString(), day = d !== last ? `<div class="sp-day">${esc(new Date(m.t).toLocaleDateString(undefined, {day: "numeric", month: "short", year: "numeric"}))}</div>` : ""; last = d;
    const who = m.a ? (side === "a" ? "You (as " + esc(ag.name) + ")" : esc(ag.name) + " · Support") : (side === "a" ? esc(uname || "User") : "You");
    return `${day}<div class="sp-m ${mine ? "me" : ""}">${!mine && m.a ? avatar(ag, 28) : ""}<div class="sp-bw"><div class="sp-b">${m.text ? `<div class="sp-tx">${link(m.text)}</div>` : ""}${m.imgs.length ? `<div class="sp-im">${m.imgs.map(id => `<button type="button" class="sp-imb" data-img="${id}" aria-label="Open image"><span class="sp-ld"></span></button>`).join("")}</div>` : ""}</div><div class="sp-mt">${who} · ${new Date(m.t).toLocaleTimeString(undefined, {hour: "2-digit", minute: "2-digit"})}</div></div></div>`;
  }).join("");
}
const IMG = new Map();
async function loadImgs(root){
  for (const b of root.querySelectorAll("[data-img]:not([data-ok])")){
    const id = b.dataset.img; b.dataset.ok = 1;
    try { if (!IMG.has(id)) IMG.set(id, (await call("support/img", {id: +id})).data); b.innerHTML = `<img src="${IMG.get(id)}" alt="Attached image">`; } catch { b.innerHTML = `<span class="sp-ie">${ic("image", 18)}</span>`; }
  }
}
function bindImgs(root){
  root.addEventListener("click", e => { const b = e.target.closest("[data-img]"); if (!b || !IMG.has(b.dataset.img)) return; U.sheet("Image", `<img class="sp-full" src="${IMG.get(b.dataset.img)}" alt="Attached image"><a class="btn btn-ghost" style="width:100%;margin-top:10px" href="${IMG.get(b.dataset.img)}" download="support-${b.dataset.img}.jpg">Save image</a>`); });
}
/* more than 4 images go as several messages (4 per request): the text with the first 4, then the rest */
async function sendAll(path, base, text, imgs){
  const first = await call(path, Object.assign({}, base, {text, imgs: imgs.slice(0, 4)}));
  const no = base.no || first.no;
  for (let i = 4; i < imgs.length; i += 4) await call(path === "support/open" ? "support/send" : path, {no, text: "", imgs: imgs.slice(i, i + 4)});
  return first;
}
window.SUPPORT = {sendAll, agentOf, avatar, bubbles, loadImgs, bindImgs, picker, attachHtml, tgLink, TG_SVG, fdt};

/* ---------- pages ---------- */
const FAQ = [
  ["Deposit", [["My deposit has not arrived", "Crypto deposits arrive after the network confirms them, usually 1 to 15 minutes. Check that you used the right network (BEP20, ERC20 or TRC20) and the address shown in Assets → Deposit. If it is still missing after 1 hour, open a ticket with the TxID (transaction hash) and a screenshot."],
    ["Which network should I use?", "Use exactly the network shown next to your deposit address. Sending on another network can lose the funds."],
    ["Is there a minimum deposit?", "Yes. The minimum for each coin and network is shown on the deposit screen. Smaller amounts are not credited."]]],
  ["Withdraw", [["How long does a withdrawal take?", "Most withdrawals are reviewed and sent within a few hours during support hours. You get a notification when it is sent."],
    ["Why do I need a Fund Password?", "Your 6-digit Fund Password protects withdrawals. If you have not set one, the withdraw screen lets you set it and continue."],
    ["Withdrawals are paused on my account", "Withdrawals pause for 24 hours after a password or Fund Password change. If you see a message from support, open a ticket."]]],
  ["KYC", [["How do I verify my identity?", "Go to Profile → Identity verification, upload a clear photo of your ID and a selfie. Review usually takes less than 24 hours."],
    ["My KYC was rejected", "Use a clear, uncut photo in good light, with all four corners visible, and the same name as your account. Then submit again."]]]];
const tipsHtml = `<div class="sp-tips"><b>${ic("info", 16)} Tips for a fast answer</b><ul><li>✅ One problem per ticket, with the TxID for deposits and withdrawals</li><li>✅ Add screenshots of the screen or error</li><li>🔴 Never share your password, Fund Password or backup keys. Support will never ask for them.</li></ul></div>`;
const faqHtml = () => `<section class="pm-sec"><h3 class="pm-st">Quick help</h3>${FAQ.map(([g, L]) => `<div class="sp-fg">${esc(g)}</div><div class="faq">${L.map(([q, a]) => `<details><summary>${esc(q)} ${ic("chevd", 16)}</summary><p>${esc(a)}</p></details>`).join("")}</div>`).join("")}</section>`;
const tgHtml = () => { const t = tgLink(); return t ? `<a class="sp-tg" href="${esc(t)}" target="_blank" rel="noopener noreferrer">${TG_SVG}<span>Contact support on Telegram</span>${ic("chev", 16)}</a>` : ""; };
const pill = st => st === "open" ? `<span class="pm-pill g">Open</span>` : `<span class="pm-pill">Closed</span>`;
const wrap = (t, b, o) => UI.pageHead(t, o) + `<div class="pm-page sp">${b}</div>`;

function listPage(){
  const html = wrap("Contact Support", `
    <section class="pm-sec sp-hero"><div class="sp-ag" data-ag></div>
      <div class="sp-hr">${ic("clock", 16)}<div><b>Support hours: 01:30 – 19:30 UTC, every day</b><small data-lh></small></div></div></section>
    ${tipsHtml}
    ${tgHtml()}
    <section class="pm-sec"><h3 class="pm-st">New ticket</h3>
      <div data-need hidden><p class="pm-note" style="padding:6px 0 12px">Sign in to your account to open a ticket.</p><a class="btn btn-primary" style="width:100%" href="#/login">Sign in</a></div>
      <form id="spN" novalidate style="padding:4px 0 14px">
        <span class="pm-lbl" style="margin-top:4px">Topic</span><div class="chips sp-tp" role="radiogroup" aria-label="Topic">${TOPICS.map(t => `<button type="button" role="radio" aria-checked="false" data-tp="${t}">${t}</button>`).join("")}</div>
        <span class="pm-lbl">Message</span><textarea id="spM" class="pm-ta" rows="4" maxlength="3000" placeholder="Describe your issue. For deposits and withdrawals add the TxID."></textarea>
        <div class="sp-attw" id="spA">${attachHtml("spF")}</div>
        <div class="pm-err" id="spE"></div><button class="btn btn-primary pm-cta" type="submit">Submit ticket</button></form></section>
    <section class="pm-sec"><h3 class="pm-st">Your tickets</h3><div id="spL"><p class="pm-note" style="padding:6px 0 12px">Loading…</p></div></section>
    ${faqHtml()}`);
  return {html, title: "Contact Support", mount(r){
    const $ = q => r.querySelector(q); let topic = "", ag = agentOf("");
    const drawAg = () => { $("[data-ag]").innerHTML = `${avatar(ag, 52)}<div><b>${esc(ag.name)}</b><small>Support team · ${esc(AGENTS[ag.reg][1])}</small><span class="sp-on ${isOnline() ? "y" : ""}">${isOnline() ? "Online now" : "Away · we reply when we are back"}</span></div>`; };
    drawAg(); $("[data-lh]").textContent = localHours() ? `Your time: ${localHours()}` : "";
    if (!on()){ $("#spN").hidden = true; $("[data-need]").hidden = false; $("#spL").innerHTML = `<p class="pm-note" style="padding:6px 0 12px">Sign in to see your tickets.</p>`; return; }
    const pk = picker($("#spA"));
    r.querySelector(".sp-tp").onclick = e => { const b = e.target.closest("[data-tp]"); if (!b) return; topic = b.dataset.tp; r.querySelectorAll("[data-tp]").forEach(x => { x.classList.toggle("on", x === b); x.setAttribute("aria-checked", x === b); }); };
    const load = async () => {
      try { const j = await call("support/list"); ag = agentOf(j.cc); drawAg();
        $("#spL").innerHTML = j.list.length ? j.list.map(k => `<a class="pm-row tap sp-tk" href="#/support/${k.no}"><span class="pm-ico">${ic("chat", 18)}</span><span class="pm-main"><span class="pm-t">#${k.no} · ${esc(k.topic)} ${k.unread ? `<span class="sp-dot" aria-label="New reply"></span>` : ""}</span><span class="pm-s ellipsis" style="display:block">${k.lastA ? "Support: " : "You: "}${esc(k.last)}</span><span class="pm-s" style="display:block">${esc(fdt(k.t))}</span></span>${pill(k.st)}<span class="chev">${ic("chev", 16)}</span></a>`).join("")
          : `<p class="pm-note" style="padding:6px 0 12px">No tickets yet.</p>`;
      } catch (e){ $("#spL").innerHTML = `<p class="pm-note" style="padding:6px 0 12px">${esc(e.message || "Could not load your tickets.")}</p>`; }
    };
    $("#spN").onsubmit = async e => {
      e.preventDefault(); const msg = $("#spM").value.trim(), imgs = pk.get();
      const err = !topic ? "Please choose a topic." : msg.length < 10 ? "Please describe your issue (at least 10 characters)." : "";
      $("#spE").textContent = err; if (err) return;
      const b = e.submitter || $("[type=submit]"); b.disabled = true; b.classList.add("busy");
      try { const j = await sendAll("support/open", {topic}, msg, imgs); toast(`Ticket #${j.no} opened. We will reply here.`, "ok"); location.hash = "#/support/" + j.no; }
      catch (x){ $("#spE").textContent = x.message || "Could not send. Please try again."; }
      finally { b.disabled = false; b.classList.remove("busy"); }
    };
    load();
  }};
}

function chatPage(no){
  const html = wrap("Ticket #" + esc(no), `<div class="sp-chat"><div class="sp-ch" data-hd></div><div class="sp-ms" id="spMs"><p class="pm-note">Loading…</p></div>
    <form class="sp-cmp" id="spC" novalidate><div class="sp-attw sp-sm" id="spA2">${attachHtml("spF2")}</div><div class="sp-row"><textarea id="spT" rows="1" maxlength="3000" placeholder="Write a message"></textarea><button class="sp-send" type="submit" aria-label="Send">${ic("send", 18)}</button></div></form></div>`, {back: true});
  let T = 0;
  return {html, title: "Ticket #" + no, mount(r){
    const $ = q => r.querySelector(q), ms = $("#spMs"); let n = -1, ag = agentOf("", +no), st = "open", agOk = false;
    if (!on()){ ms.innerHTML = `<p class="pm-note">Sign in to see this ticket.</p>`; $("#spC").hidden = true; return; }
    bindImgs(ms);
    const pk = picker($("#spA2"));
    const head = k => `<div class="sp-ag sm">${avatar(ag, 36)}<div><b>${esc(ag.name)} · Support</b><small>#${k.no} · ${esc(k.topic)} · opened ${esc(fdt(k.t0))}</small></div></div><div class="sp-hb">${pill(k.st)}${k.st === "open" ? `<button type="button" class="sp-cl" data-close>Close ticket</button>` : ""}</div>`;
    const load = async (force) => {
      try { const [l, j] = await Promise.all([!agOk ? call("support/list").catch(() => null) : Promise.resolve(null), call("support/get", {no: +no})]);
        if (l){ ag = agentOf(l.cc, +no); agOk = true; } st = j.ticket.st;
        $("[data-hd]").innerHTML = head(j.ticket);
        if (j.msgs.length !== n || force){ const end = ms.scrollHeight - ms.scrollTop - ms.clientHeight < 60 || n < 0 || force; n = j.msgs.length;
          ms.innerHTML = bubbles(j.msgs, "u", ag) + (st === "closed" ? `<div class="sp-day">This ticket is closed. Send a message to open it again.</div>` : !isOnline() ? `<div class="sp-day">We are away now (support hours 01:30 – 19:30 UTC). We will reply when we are back.</div>` : "");
          loadImgs(ms); if (end) ms.scrollTop = ms.scrollHeight; }
      } catch (e){ if (n < 0) ms.innerHTML = `<p class="pm-note">${esc(e.message || "Could not load this ticket.")}</p>`; }
    };
    r.addEventListener("click", async e => { if (!e.target.closest("[data-close]")) return;
      if (!await U.confirmBox("Close this ticket?", "You can still send a message later to open it again.", "Close ticket")) return;
      try { await call("support/close", {no: +no}); load(true); } catch (x){ toast(x.message, "bad"); } });
    const ta = $("#spT"); ta.oninput = () => { ta.style.height = "auto"; ta.style.height = Math.min(120, ta.scrollHeight) + "px"; };
    $("#spC").onsubmit = async e => {
      e.preventDefault(); const text = ta.value.trim(), imgs = pk.get(); if (!text && !imgs.length) return;
      const b = $(".sp-send"); b.disabled = true;
      try { await sendAll("support/send", {no: +no}, text, imgs); ta.value = ""; ta.style.height = ""; pk.clear(); await load(true); ms.scrollTop = ms.scrollHeight; }
      catch (x){ toast(x.message || "Could not send", "bad"); } finally { b.disabled = false; }
    };
    load(); T = setInterval(() => { if (!document.hidden) load(); }, 7000);
  }, unmount(){ clearInterval(T); }};
}

Pages.support = (p = []) => /^\d{4}$/.test(p[0] || "") ? chatPage(p[0]) : listPage();
})();
