/* ===== v8.7 admin part 7 (admin-only bundle, loads after admin6.js): Broadcast
   Admin > Broadcast: send or schedule a notification (in-app + background push, no email) to a group of users. Server: backend/eng_bcast.js.
   Compose (type, title, message, link inside the app, audience, now / schedule) with a live preview and audience count,
   Scheduled (edit / cancel) and Sent history. The old "Announcement" card of Settings moved here (Settings keeps a link). */
(function(){
const X = window.Admin2; if (!X || !window.U || !(window.Cloud && Cloud.on)) return;
const {V, I, P, esc, card, secH, chips, bindChips, empty, pill, TIPS, field} = X;
const {toast} = U;
P.send = P.send || '<path d="m22 2-7 20-4-9-9-4z"/><path d="M22 2 11 13"/>';
P.trash = P.trash || '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>';

TIPS.broadcast = ["Broadcast", "<p>Send a notification to your users: it shows in their in-app notifications and, if they allowed it, as a background push (browser and Android app). No email is sent.</p><p><b>Audience</b>: <b>All</b> = every user. <b>Active</b> = online or any activity in the last 2 days. <b>Dead</b> = signed up 2+ days ago with no activity in the last 2 days. <b>Depositors</b> = have a credited deposit. <b>No deposit</b> = never deposited. <b>One user</b> = one email or user id. Blocked and deleted accounts never get it.</p><p><b>Schedule</b>: pick a date and time in <i>your</i> local time. Big audiences are delivered in batches every minute, so a very large broadcast can take a few minutes to finish. You can edit or cancel a scheduled one until it starts, and cancel a running one to stop the rest.</p><p>Limit: 20 broadcasts per day.</p>"];

/* ---------- small helpers ---------- */
const TYPES = [{v: "offer", l: "Offer"}, {v: "update", l: "Update"}, {v: "alert", l: "Alert"}];
const TCOL = {offer: "ok", update: "blue", alert: "warn"};
const AUDS = [{v: "all", l: "All users"}, {v: "active", l: "Active"}, {v: "dead", l: "Dead"}, {v: "dep", l: "Depositors"}, {v: "nodep", l: "No deposit"}, {v: "one", l: "One user"}];
const AUD_NAME = {all: "All users", active: "Active users", dead: "Dead users", dep: "Depositors", nodep: "Not deposited yet", one: "One user"};
const AUD_HELP = {all: "Every user (blocked and deleted accounts are skipped).", active: "Online or active in the last 2 days.", dead: "Signed up 2+ days ago and no activity in the last 2 days.",
  dep: "Users with at least one credited deposit.", nodep: "Users who have not deposited yet.", one: "One user: type their email or user id."};
const LINKS = [["", "No link (opens notifications)"], ["#/home", "Home"], ["#/deposit", "Deposit"], ["#/assets", "Assets"], ["#/rewards", "Rewards"], ["#/earn", "VIP Plans"], ["#/futures", "Futures"], ["#/spot", "Spot"],
  ["#/options", "Options"], ["#/copy", "AI copy trading"], ["#/referral", "Referral"], ["#/markets", "Markets"], ["#/vip", "VIP"], ["#/security", "Security"], ["#/support", "Support"], ["*", "Custom page…"]];
const LINK_RE = /^#\/[\w\-./?=&%:]{0,120}$/;
const pad = n => String(n).padStart(2, "0");
const toLocalInput = ms => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const fdt = t => { try { return new Date(t).toLocaleString(undefined, {day: "numeric", month: "short", hour: "2-digit", minute: "2-digit"}); } catch { return ""; } };
const linkName = l => { const f = LINKS.find(x => x[0] === l); return f ? f[1] : l; };
const css = document.getElementById("a7-css") || Object.assign(document.createElement("style"), {id: "a7-css"});
css.textContent = `#a7cw[hidden],#a7uw[hidden],#a7dw[hidden],#a7ce[hidden]{display:none}.a7-pv{display:flex;gap:10px;align-items:flex-start;padding:12px;border-radius:14px;background:var(--input);border:1px solid var(--line);margin:4px 0 10px;min-width:0}
.a7-pi{flex:none;width:34px;height:34px;border-radius:50%;display:grid;place-items:center;background:var(--a2-soft);color:var(--a2)}
.a7-pi.ok{background:var(--up-bg);color:var(--up)}.a7-pi.warn{background:rgba(245,165,36,.16);color:var(--a2-amber)}
.a7-pm{flex:1;min-width:0}.a7-pm b{display:block;font-size:13.5px;line-height:1.3;overflow-wrap:anywhere}.a7-pm span{display:block;font-size:12.5px;color:var(--text-2);margin-top:3px;line-height:1.4;overflow-wrap:anywhere;white-space:pre-wrap}
.a7-pm small{display:block;font-size:11px;color:var(--muted);margin-top:5px}
.a7-n{font-size:13px;margin:2px 0 10px;min-height:18px}.a7-n b{font-variant-numeric:tabular-nums}
.a7-cn{float:right;font-size:11px;color:var(--muted);font-variant-numeric:tabular-nums}
.a7-r{display:flex;gap:8px;align-items:center;padding:10px 0;border-bottom:1px solid var(--line)}.a7-r:last-child{border-bottom:0}
.a7-r .a7-m{flex:1;min-width:0}.a7-r .a7-m b{display:block;font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.a7-r .a7-m small{display:block;font-size:11.5px;color:var(--muted);margin-top:2px;line-height:1.4}
.a7-ib{flex:none;width:34px;height:34px;border-radius:9px;border:1px solid var(--line);background:none;color:inherit;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;padding:0}.a7-ib.dng{color:var(--down)}
.a7-dt{display:block;width:100%;height:44px;padding:0 12px;background:var(--input);border:1px solid transparent;border-radius:var(--r-ctl,8px);color:var(--text);font:inherit;font-size:14px;min-width:0}`;
if (!css.parentNode) document.head.appendChild(css);

/* ---------- Broadcast section ---------- */
X.addSec({k: "broadcast", t: "Broadcast", i: "bell", d: "Send or schedule notifications to users", tip: "broadcast"});

/* the form is kept here so a refresh of the page does not lose what the admin typed */
const S = {type: "update", title: "", body: "", link: "", custom: "", aud: "all", who: "", when: "now", dt: "", edit: ""};

V.broadcast = () => {
  const linkSel = LINKS.some(x => x[0] === S.link) ? S.link : (S.link ? "*" : "");
  const html = card(secH(I("bell", 18), "New broadcast", "broadcast"),
    `<div class="a2-lbl">Type</div>${chips("a7t", TYPES, S.type)}
    <label class="a2-f"><span>Title <i class="a7-cn" id="a7tc">0/60</i></span><input id="a7ti" type="text" maxlength="60" autocomplete="off" placeholder="e.g. 20% bonus on your first deposit" value="${esc(S.title)}"></label>
    <label class="a2-f"><span>Message <i class="a7-cn" id="a7bc">0/300</i></span><textarea id="a7bo" rows="3" maxlength="300" placeholder="What should users know?">${esc(S.body)}</textarea></label>
    <label class="a2-f"><span>Opens this page when tapped (optional)</span><select id="a7ln">${LINKS.map(([v, n]) => `<option value="${esc(v)}" ${v === linkSel ? "selected" : ""}>${esc(n)}</option>`).join("")}</select></label>
    <label class="a2-f" id="a7cw" ${linkSel === "*" ? "" : "hidden"}><span>Custom page inside the app</span><input id="a7cu" type="text" maxlength="120" autocomplete="off" placeholder="#/rewards" value="${esc(linkSel === "*" ? (S.link || S.custom) : S.custom)}"></label>
    <div class="a2-lbl">Preview</div><div id="a7pv"></div>
    <div class="a2-lbl">Send to</div>${chips("a7a", AUDS, S.aud)}
    <label class="a2-f" id="a7uw" ${S.aud === "one" ? "" : "hidden"}><span>User email or id</span><input id="a7us" type="text" maxlength="120" autocomplete="off" placeholder="name@example.com" value="${esc(S.who)}"></label>
    <p class="a2-hint" id="a7ah" style="margin:0 0 4px"></p><div class="a7-n" id="a7n"></div>
    <div class="a2-lbl">When</div>${chips("a7w", [{v: "now", l: "Send now"}, {v: "later", l: "Schedule"}], S.when, "seg")}
    <div id="a7dw" ${S.when === "later" ? "" : "hidden"}><label class="a2-f"><span>Date and time (your local time)</span><input class="a7-dt" id="a7d" type="datetime-local" value="${esc(S.dt)}"></label><p class="a2-hint" id="a7dh" style="margin-top:-4px"></p></div>
    <div class="a2-err" id="a7e"></div>
    <div class="a2-btns"><button class="a2-b pri" id="a7go">${I("send", 16)} <span id="a7gl">Send</span></button><button class="a2-b" id="a7ce" hidden>Cancel edit</button></div>`, "s2")
  + card(secH(I("clock", 18), "Scheduled"), `<div id="a7sc"><p class="a2-hint a2-ld">Loading…</p></div>`)
  + card(secH(I("inbox", 18), "Sent history"), `<div id="a7hi"><p class="a2-hint a2-ld">Loading…</p></div>`);
  return {title: "Broadcast", noMode: true, layout: "c2", html, mount(r){
    const q = s => r.querySelector(s);
    let nT = 0, cnt = null, busy = false, poll = 0;
    const link = () => { const v = q("#a7ln").value; return v === "*" ? q("#a7cu").value.trim() : v; };
    const audLabel = x => (AUD_NAME[x.aud] || x.aud) + (x.aud === "one" ? (x.email ? " (" + x.email + ")" : "") : "");

    /* preview of the in-app notification */
    const paintPv = () => {
      const t = q("#a7ti").value.trim(), b = q("#a7bo").value.trim(), l = link();
      q("#a7tc").textContent = q("#a7ti").value.length + "/60"; q("#a7bc").textContent = q("#a7bo").value.length + "/300";
      q("#a7pv").innerHTML = `<div class="a7-pv"><span class="a7-pi ${TCOL[S.type] === "blue" ? "" : TCOL[S.type]}">${I("bell", 18)}</span><div class="a7-pm"><b>${esc(t || "Your title")}</b><span>${esc(b || "Your message appears here.")}</span><small>Just now${l && LINK_RE.test(l) ? " · opens " + esc(linkName(l) === l ? l : linkName(l)) : ""}</small></div></div>`;
    };
    const save = () => { S.title = q("#a7ti").value; S.body = q("#a7bo").value; S.link = link(); S.custom = q("#a7cu").value; S.who = q("#a7us").value; S.dt = q("#a7d").value; };

    /* audience count (live) */
    const paintCount = () => {
      const k = ++nT, n = q("#a7n"); q("#a7ah").textContent = AUD_HELP[S.aud];
      if (S.aud === "one" && !q("#a7us").value.trim()){ cnt = null; n.textContent = ""; return; }
      n.innerHTML = `<span class="a2-hint a2-ld">Counting…</span>`;
      Cloud.call("admin/bcast/count", {aud: S.aud, uid: q("#a7us").value.trim()}).then(j => {
        if (k !== nT) return; cnt = j.n;
        n.innerHTML = S.aud === "one" ? (j.user ? `Found: <b>${esc(j.user.name)}</b> · ${esc(j.user.email)}` : `<span style="color:var(--down)">No active user found with this email or id.</span>`) : `Reaches <b>${j.n.toLocaleString()}</b> ${j.n === 1 ? "user" : "users"}`;
      }).catch(e => { if (k === nT){ cnt = null; n.textContent = e.cancel ? "" : e.message || "Could not count"; } });
    };
    let ct = 0; const countSoon = () => { clearTimeout(ct); ct = setTimeout(paintCount, 350); };

    const paintWhen = () => {
      q("#a7dw").hidden = S.when !== "later";
      const d = q("#a7d"), v = d.value, h = q("#a7dh");
      d.min = toLocalInput(Date.now() + 60e3);
      if (S.when === "later" && v){ const ms = new Date(v).getTime(); h.textContent = isFinite(ms) ? `Sends on ${fdt(ms)} (your time) · ${new Date(ms).toISOString().slice(0, 16).replace("T", " ")} UTC` : ""; } else h.textContent = "";
      q("#a7gl").textContent = S.edit ? "Save changes" : S.when === "later" ? "Schedule" : "Send now";
    };
    const paintMode = () => { q("#a7ce").hidden = !S.edit; paintWhen(); };

    bindChips(r, "a7t", v => { S.type = v; paintPv(); });
    bindChips(r, "a7a", v => { S.aud = v; q("#a7uw").hidden = v !== "one"; paintCount(); });
    bindChips(r, "a7w", v => { S.when = v; if (v === "later" && !q("#a7d").value){ const d = new Date(Date.now() + 3600e3); d.setMinutes(0, 0, 0); q("#a7d").value = toLocalInput(d.getTime()); } paintWhen(); });
    q("#a7ti").oninput = q("#a7bo").oninput = q("#a7cu").oninput = paintPv;
    q("#a7ln").onchange = () => { q("#a7cw").hidden = q("#a7ln").value !== "*"; paintPv(); };
    q("#a7us").oninput = countSoon; q("#a7d").onchange = q("#a7d").oninput = paintWhen;

    /* validate -> the request body or an error text */
    const build = () => {
      const t = q("#a7ti").value.trim(), b = q("#a7bo").value.trim(), l = link(), who = q("#a7us").value.trim();
      if (!t) return "Write a title.";
      if (!b) return "Write a message.";
      if (l && !LINK_RE.test(l)) return "The link must be a page inside the app, like #/deposit.";
      if (S.aud === "one" && !who) return "Enter the user's email or id.";
      let at = 0;
      if (S.when === "later"){
        at = new Date(q("#a7d").value).getTime();
        if (!isFinite(at)) return "Pick a date and time.";
        if (at < Date.now() + 60e3) return "Pick a time at least 1 minute from now.";
      }
      return {type: S.type, title: t, body: b, link: l, aud: S.aud, uid: who, at, edit: S.edit || undefined};
    };
    q("#a7go").onclick = () => {
      if (busy) return; save(); const er = q("#a7e"), body = build();
      if (typeof body === "string"){ er.textContent = body; return; } er.textContent = "";
      if (body.aud === "one" && cnt === 0){ er.textContent = "No active user found with this email or id."; return; }
      const who = body.aud === "one" ? "1 user" : cnt == null ? AUD_NAME[body.aud] : `${cnt.toLocaleString()} ${cnt === 1 ? "user" : "users"} (${AUD_NAME[body.aud]})`;
      const when = body.at ? `Scheduled for ${fdt(body.at)} (your time).` : "It is sent right away and cannot be undone.";
      X.confirmSheet(body.at ? (S.edit ? "Save this scheduled broadcast?" : "Schedule this broadcast?") : "Send this broadcast?",
        `<div class="a7-pv" style="margin:4px 0"><span class="a7-pi ${TCOL[body.type] === "blue" ? "" : TCOL[body.type]}">${I("bell", 18)}</span><div class="a7-pm"><b>${esc(body.title)}</b><span>${esc(body.body)}</span><small>To: ${esc(who)}</small></div></div>`,
        when, body.at ? "Schedule" : "Send", "pri", async () => {
          busy = true; q("#a7go").disabled = true;
          try {
            const j = await Cloud.call("admin/bcast/send", body);
            toast(j.st === "scheduled" ? "Broadcast scheduled" : "Broadcast sent", "ok"); U.buzz && U.buzz(8);
            Object.assign(S, {title: "", body: "", link: "", custom: "", who: "", edit: "", when: "now", dt: ""});
            q("#a7ti").value = q("#a7bo").value = q("#a7cu").value = q("#a7us").value = q("#a7d").value = ""; q("#a7ln").value = ""; q("#a7cw").hidden = true;
            r.querySelectorAll("#a7w .a2-chip").forEach(x => { const on = x.dataset.v === "now"; x.classList.toggle("on", on); x.setAttribute("aria-checked", on); });
            paintPv(); paintMode(); paintCount(); loadLists();
          } catch (e) { if (!e.cancel) er.textContent = e.message || "Could not send"; }
          busy = false; q("#a7go").disabled = false;
        });
    };
    q("#a7ce").onclick = () => { Object.assign(S, {title: "", body: "", link: "", custom: "", who: "", edit: "", when: "now", dt: ""}); App.route(); };

    /* lists */
    const stPill = x => x.st === "done" ? pill("Done", "ok") : x.st === "sending" ? pill(`Sending ${x.sent}${x.total ? "/" + x.total : ""}`, "blue") : x.st === "cancelled" ? pill("Cancelled", "mute") : pill("Scheduled", "warn");
    const rowOf = (x, act) => `<div class="a7-r" data-id="${esc(x.id)}"><div class="a7-m"><b>${esc(x.title)}</b><small><i class="a2-pill ${x.tone === "ok" ? "ok" : x.tone === "warn" ? "warn" : "blue"}" style="margin:0 6px 0 0">${x.tone === "ok" ? "Offer" : x.tone === "warn" ? "Alert" : "Update"}</i>${esc(audLabel(x))}${x.link ? " · " + esc(linkName(x.link)) : ""}</small><small>${act ? "Sends " + fdt(x.at) : `${x.sent} sent${x.total ? " of " + x.total : ""} · ${fdt(x.at)}`}${act ? "" : " " + stPill(x)}</small></div>${act || ""}</div>`;
    let LIST = [];
    const paintLists = () => {
      const sch = LIST.filter(x => x.st === "scheduled").sort((a, b) => a.at - b.at), hist = LIST.filter(x => x.st !== "scheduled").sort((a, b) => b.at - a.at);
      const bx = (c, i, t, cls = "") => `<button type="button" class="a7-ib ${cls}" data-${c} aria-label="${t}">${I(i, 16)}</button>`;
      q("#a7sc").innerHTML = sch.length ? sch.map(x => rowOf(x, bx("ed", "edit", "Edit") + bx("cx", "trash", "Cancel", "dng"))).join("") : empty("Nothing scheduled.");
      q("#a7hi").innerHTML = hist.length ? hist.map(x => rowOf(x, x.st === "sending" ? bx("cx", "trash", "Stop", "dng") : "")).join("") : empty("Nothing sent yet.");
      clearTimeout(poll); if (LIST.some(x => x.st === "sending" || (x.st === "scheduled" && x.at < Date.now() + 90e3))) poll = setTimeout(() => { if (r.isConnected) loadLists(); }, 8000);
    };
    const loadLists = () => Cloud.call("admin/bcast/list", {}).then(j => { LIST = j.list || []; paintLists(); }).catch(e => { if (!e.cancel){ q("#a7sc").innerHTML = q("#a7hi").innerHTML = `<p class="a2-hint">${esc(e.message || "Could not load")}</p>`; } });
    r.addEventListener("click", e => {
      const row = e.target.closest(".a7-r"); if (!row) return; const x = LIST.find(z => z.id === row.dataset.id); if (!x) return;
      if (e.target.closest("[data-ed]")){
        Object.assign(S, {type: x.tone === "ok" ? "offer" : x.tone === "warn" ? "alert" : "update", title: x.title, body: x.body, link: x.link, custom: "", aud: x.aud, who: x.email || x.uid || "", when: "later", dt: toLocalInput(x.at), edit: x.id});
        App.route(); setTimeout(() => window.scrollTo({top: 0, behavior: "smooth"}), 60);
      } else if (e.target.closest("[data-cx]")){
        X.confirmSheet(x.st === "sending" ? "Stop this broadcast?" : "Cancel this broadcast?", `<b>${esc(x.title)}</b>`, x.st === "sending" ? "Users who already got it keep it; the rest will not get it." : "It will not be sent.", x.st === "sending" ? "Stop" : "Cancel broadcast", "dng", async () => {
          try { await Cloud.call("admin/bcast/cancel", {id: x.id}); toast(x.st === "sending" ? "Broadcast stopped" : "Broadcast cancelled", "ok"); } catch (er) { if (!er.cancel) toast(er.message, "bad"); }
          loadLists();
        });
      }
    });
    paintPv(); paintMode(); paintCount(); loadLists();
    if (S.edit){ const g = q("#a7e"); g.textContent = "Editing a scheduled broadcast. Change what you need and save."; g.style.color = "var(--text-2)"; }
  }};
};

/* ---------- Settings: the old Announcement card moved to Broadcast ---------- */
const st0 = V.settings;
if (st0) V.settings = (...a) => {
  const p = st0(...a); if (!p || typeof p.html !== "string") return p;
  try {
    const parts = p.html.split('<section class="a2-card');
    const i = parts.findIndex(s => s.includes('<span class="a2-ht">Announcement</span>'));
    if (i > 0){
      /* a hidden stub keeps the ids the Settings code binds to, so nothing breaks */
      parts[i] = ` "><h2 class="a2-h"><span class="a2-hi">${I("bell", 18)}</span><span class="a2-ht">Broadcast</span></h2><a class="a2-link" href="#/admin/broadcast">${I("send", 16)}<span>Announcements moved to Broadcast</span>${I("chev", 14)}</a><div hidden><input id="a2an" type="text"><button type="button" id="a2sd"></button></div></section>`;
      p.html = parts.join('<section class="a2-card');
    }
  } catch (e) { console.error(e); }
  return p;
};
})();
