/* ===== v8.7 Admin part 5: team members (roles and permissions).
   - #/admin/team          (owner only) members, add / edit permissions / revoke, what only the owner can do
   - #/admin/team/<uid>    what one member did (admin change log + logins)
   - for a team member: the sections their permissions do not cover are hidden, and opening one shows "No access"
   The server decides everything again on every request (backend/eng_staff.js); this file only hides what a member cannot use. */
(function(){
const X = window.Admin2; if (!X || !window.U || !window.Pages) return;
const {V, A, I, esc, card, secH, field, tog, empty, pill, TIPS, confirmSheet, ROUTES, SECS} = X;
const {toast} = U;
const who = () => (A.me && A.me()) || {};
const isStaff = () => { const m = who(); return m.role === "admin" && Array.isArray(m.staff); };
const isOwner = () => { const m = who(); return m.role === "admin" && !Array.isArray(m.staff) && m.owner !== false; };
const fdt = t => { try { return new Date(t).toLocaleString(undefined, {day: "numeric", month: "short", hour: "2-digit", minute: "2-digit"}); } catch { return ""; } };
const seenTxt = t => !t ? "Never signed in" : Date.now() - t < 10 * 60e3 ? "Online now" : "Last seen " + X.ago(t);

/* ---------- what a team member sees: sections by permission ---------- */
/* any of these permissions opens the section; "OWNER" or a section that is not listed = owner only */
const NEED = {"": null, users: ["users_view"], finance: ["finance_view"], requests: ["finance_view", "withdraw_approve"], realfin: ["finance_view", "withdraw_approve"],
  trading: ["trading"], brand: ["content"], banners: ["content"], settings: ["content"], notifs: ["content"], promo: ["content"], kyc: ["kyc"], support: ["support"], logs: ["logs"],
  reports: ["finance_view"], broadcast: ["content"], hdw: "OWNER", ai: "OWNER", team: "OWNER"};
const allowed = key => {
  if (!isStaff()) return true;
  if (key === "" || key === "noaccess") return true;
  const need = NEED[key]; if (!Array.isArray(need)) return false;
  const have = who().staff; return need.some(k => have.includes(k));
};
const pageKey = p => p[0] === "user" ? "users" : (p[0] === "games" || p[0] === "predict") ? "trading" : (p[0] || "");
/* the full ordered list of sections is kept here, so a member whose permissions grow gets sections back without a reload */
const ALL = [];
function syncSecs(){
  for (const s of SECS) if (!ALL.some(x => x.k === s.k)){ const i = ALL.findIndex(x => x.k === "settings"); ALL.splice(i < 0 ? ALL.length : i, 0, s); }
  const keep = ALL.filter(s => allowed(s.k) && (s.k !== "team" || isOwner()));
  SECS.splice(0, SECS.length, ...keep);
}
ROUTES.noaccess = "noaccess";
V.noaccess = () => ({title: "No access", noMode: true, layout: "c1", html: card(secH(I("lock", 18), "No access"), empty("Your role does not include this section. Ask the owner to change your permissions."))});
function pruneNav(){
  const nav = document.getElementById("a2nav"); if (!nav || !isStaff()) return;
  const cut = () => nav.querySelectorAll("a[href]").forEach(a => { const k = String(a.getAttribute("href") || "").replace(/^#\/admin\/?/, "").split("/")[0]; if (!allowed(k === "user" ? "users" : k)) a.remove(); });
  cut();
  if (!nav._tm){ nav._tm = 1; new MutationObserver(cut).observe(nav, {childList: true, subtree: true}); }
}
if (Pages.admin && !Pages.admin.__team){
  const orig = Pages.admin;
  Pages.admin = (p = []) => {
    syncSecs();
    const o = orig(isStaff() && !allowed(pageKey(p)) ? ["noaccess"] : p);
    if (o && isStaff() && o.mount){ const m = o.mount; o.mount = function(){ const out = m.apply(this, arguments); pruneNav(); return out; }; }
    return o;
  };
  Pages.admin.__team = 1;
}
syncSecs();

/* ---------- Team page (owner only) ---------- */
if (!(window.Cloud && Cloud.on) || !isOwner()) return;
TIPS.team = ["Team and roles", "<p>Give a team member access to the admin panel with only the permissions you choose. The member signs in with their normal email and password and sees only the sections you allowed.</p><p>You confirm every change with your 6-digit Fund Password. You can change permissions or remove access at any time; it ends on their very next action.</p><p>Everything a member changes is written to the admin log (Logs), and you can see it under <b>Activity</b>.</p><p>Some things stay with you only: the HD wallet and keys, balance changes, passwords, the AI key, payment mode and this Team page.</p>"];
const OWNER_ONLY = ["HD wallet: seed, private keys, settings, sweeps and hot wallet", "Balance changes (credit / debit) and passwords", "Resetting a Fund Password", "AI assistant key and settings", "Payment mode (auto-pay, auto-credit)", "Team members and roles", "Your own email and password"];
X.addSec({k: "team", t: "Team and roles", i: "users", d: "Give team members admin access", tip: "team"});

const cancelled = e => !!(e && (e.cancel || e.status === 428 && /cancel/i.test(e.message || "")));
const fail = e => { if (!cancelled(e)) toast((e && e.message) || "Something went wrong", "bad"); };
const permPills = (list, ks) => `<div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:6px">${ks.map(k => { const p = list.find(x => x.k === k); return pill(p ? p.t : k, p && p.sens ? "bad" : ""); }).join("")}</div>`;

V.team = uid => {
  if (uid) return activity(uid);
  const html = card(secH(I("users", 18), "Team members", "team", `<button type="button" class="a2-b sm pri" id="tmAdd">Add member</button>`), `<div id="tmBody"><p class="a2-hint a2-ld">Loading…</p></div>`) +
    `<div id="tmForm"></div>` +
    card(secH(I("lock", 18), "Only you"), `<p class="a2-hint">These stay with the owner. They can never be given to a team member.</p>${OWNER_ONLY.map(t => `<div class="a4-ref"><div class="a4-m"><b>${esc(t)}</b></div></div>`).join("")}`);
  return {title: "Team and roles", noMode: true, layout: "c2", html, mount(r){
    const body = r.querySelector("#tmBody"), form = r.querySelector("#tmForm"); let DATA = {members: [], perms: []};
    const load = async () => {
      try { DATA = await Cloud.call("admin/staff/list", {}); } catch (e){ body.innerHTML = empty(esc((e && e.message) || "Could not load")); return; }
      for (const p of DATA.perms) TIPS["tp_" + p.k] = [p.t, `<p>${esc(p.d)}</p>${p.sens ? "<p><b>Sensitive:</b> money can leave the platform.</p>" : ""}`];
      draw();
    };
    const draw = () => {
      body.innerHTML = DATA.members.length ? DATA.members.map(m => `<div class="a4-ref" style="flex-direction:column;align-items:stretch" data-uid="${esc(m.uid)}">
        <div class="a4-m"><b>${esc(m.name || "Member")} ${m.blocked ? pill("Blocked", "bad") : ""}</b><small style="user-select:all;word-break:break-all">${esc(m.email)}</small><small>${esc(seenTxt(m.lastSeen))} · added ${esc(fdt(m.t))}</small>${permPills(DATA.perms, m.perms)}</div>
        <div class="a2-btns"><button type="button" class="a2-b sm" data-ed="${esc(m.uid)}">Edit</button><a class="a2-b sm" href="#/admin/team/${esc(m.uid)}">Activity</a><button type="button" class="a2-b sm dng" data-rv="${esc(m.uid)}">Remove</button></div></div>`).join("")
        : empty("No team members yet. Add someone who already has an account, choose what they can do, and confirm with your Fund Password.");
    };
    /* add / edit form: one switch per permission, each with a "?" that explains it */
    const openForm = m => {
      const on = new Set(m ? m.perms : []);
      form.innerHTML = card(secH(I("shield", 18), m ? "Edit permissions" : "Add member"),
        (m ? `<div class="a4-ref"><div class="a4-m"><b>${esc(m.name || "Member")}</b><small style="user-select:all;word-break:break-all">${esc(m.email)}</small></div></div>`
           : field("Member's email (they must have an account)", "tmEm", "", {type: "text", ph: "name@example.com", max: 120})) +
        `<p class="a2-hint">Tap ? to see what each permission allows.</p>` +
        DATA.perms.map(p => tog("tp_" + p.k, on.has(p.k), esc(p.t) + (p.sens ? " " + pill("Sensitive", "bad") : ""), "", "tp_" + p.k)).join("") +
        `<p class="a2-hint">You confirm with your 6-digit Fund Password.</p><div class="a2-btns"><button type="button" class="a2-b" id="tmCx">Cancel</button><button type="button" class="a2-b pri" id="tmSv">${m ? "Save" : "Give access"}</button></div>`);
      form.scrollIntoView({block: "nearest", behavior: "smooth"});
      form.querySelector("#tmCx").onclick = () => { form.innerHTML = ""; };
      const sv = form.querySelector("#tmSv");
      sv.onclick = async () => {
        const perms = DATA.perms.map(p => p.k).filter(k => form.querySelector("#tp_" + k).checked);
        if (!perms.length) return toast("Choose at least one permission", "bad");
        const email = m ? "" : form.querySelector("#tmEm").value.trim();
        if (!m && !email) return toast("Enter the member's email", "bad");
        sv.disabled = true;
        try { await Cloud.call(m ? "admin/staff/update" : "admin/staff/grant", m ? {uid: m.uid, perms} : {email, perms}); toast(m ? "Permissions saved" : "Access given", "ok"); form.innerHTML = ""; await load(); }
        catch (e){ fail(e); } finally { sv.disabled = false; }
      };
    };
    r.querySelector("#tmAdd").onclick = () => openForm(null);
    body.addEventListener("click", e => {
      const ed = e.target.closest("[data-ed]"), rv = e.target.closest("[data-rv]");
      if (ed){ const m = DATA.members.find(x => x.uid === ed.dataset.ed); if (m) openForm(m); }
      if (rv){ const m = DATA.members.find(x => x.uid === rv.dataset.rv); if (!m) return;
        confirmSheet("Remove admin access?", `<b>${esc(m.name || "Member")}</b><br>${esc(m.email)}`, "They keep their normal account but lose the admin panel at once. You confirm with your Fund Password.", "Remove access", "dng",
          async () => { try { await Cloud.call("admin/staff/revoke", {uid: m.uid}); toast("Access removed", "ok"); form.innerHTML = ""; await load(); } catch (er){ fail(er); } }); }
    });
    load();
  }};
};

/* ---------- what one member did ---------- */
const nice = p => String(p || "").replace(/^admin\//, "").replace(/\//g, " · ");
const infoTxt = o => { if (!o || typeof o !== "object") return String(o || ""); const s = Object.entries(o).filter(([, v]) => v !== "" && v != null).slice(0, 5).map(([k, v]) => k + ": " + (typeof v === "object" ? JSON.stringify(v).slice(0, 60) : String(v).slice(0, 60))).join(", "); return s; };
function activity(uid){
  const html = card(secH(I("inbox", 18), "Activity", "team"), `<div id="tmAct"><p class="a2-hint a2-ld">Loading…</p></div>`);
  return {title: "Member activity", back: "#/admin/team", noMode: true, layout: "c2", html, mount(r){
    const box = r.querySelector("#tmAct");
    Cloud.call("admin/staff/activity", {uid, limit: 150}).then(j => {
      const head = `<div class="a4-ref"><div class="a4-m"><b>${esc(j.user.name || "Member")}</b><small style="user-select:all;word-break:break-all">${esc(j.user.email || "")}</small><small>${esc(seenTxt(j.lastSeen))}</small></div></div>`;
      box.innerHTML = head + (j.list.length ? j.list.map(x => x.kind === "login"
        ? `<div class="a4-ref"><div class="a4-m"><b>Signed in ${pill("Login")}</b><small>${esc(x.place || "")} · <span style="user-select:all">${esc(x.ip)}</span> · ${esc(fdt(x.t))}</small></div></div>`
        : `<div class="a4-ref"><div class="a4-m"><b>${esc(nice(x.path))}</b><small style="word-break:break-all">${esc(infoTxt(x.info))}</small><small>${esc(x.ip)} · ${esc(fdt(x.t))}</small></div></div>`).join("")
        : empty("No activity yet."));
    }).catch(e => { box.innerHTML = empty(esc((e && e.message) || "Could not load")); });
  }};
}
/* v8.7 a team member never sees the owner-only payment mode switches on Settings (the server ignores them anyway) */
if (X.V.settings){ const s0 = X.V.settings; X.V.settings = (...a) => { const o = s0(...a); if (!isStaff() || !o || !o.mount) return o; const m = o.mount;
  o.mount = function(r){ const out = m.apply(this, arguments); const t = r.querySelector("#a2ap"); const c = t && t.closest(".a2-card"); if (c) c.remove(); return out; }; return o; }; }
})();
