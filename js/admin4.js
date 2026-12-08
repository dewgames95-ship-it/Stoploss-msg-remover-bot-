/* ===== v7.6.5 Admin part 3 (loads after admin3.js, rewards.js and banners.js): registers into Admin2.V
   - #/admin/promo     Rewards and Referral: referral % (default / boosted), valid-referral rules, reward tasks (on/off, amount, per, daily cap, kind)
   - #/admin/banners   Banner manager: per section add / edit / reorder / delete, image upload or URL, live preview, defaults = current slides
   - user page         + Referral card: invite code, valid referrals, rate override, each referral's progress, the user's volume / deposits */
(function(){
const X = window.Admin2; if (!X || !window.U || !window.RWD) return;
const {V, A, I, P, esc, n2, card, secH, field, tog, kv, empty, pill, TIPS} = X;
const {toast, store} = U;
const R = window.RWD, BN = window.BANNERS;
P.gift = P.gift || '<rect x="3" y="8" width="18" height="13" rx="2"/><path d="M3 12h18M12 8v13M12 8C10 4 6 4 6 6.5S10 8 12 8zM12 8c2-4 6-4 6-1.5S14 8 12 8z"/>';
P.image = P.image || '<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="8.5" cy="9.5" r="1.8"/><path d="m21 16-5-5-9 9"/>';
P.arrowup = P.arrowup || '<path d="M12 19V5M6 11l6-6 6 6"/>';
P.arrowdn = P.arrowdn || '<path d="M12 5v14M6 13l6 6 6-6"/>';
P.trash = P.trash || '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>';
TIPS.promo = ["Rewards and Referral", "<p><b>Referral</b>: users earn the default % of the trading fees their referred friends pay on every product; it becomes the boosted % once they have the required number of valid referrals. A referral is valid after the minimum deposit and the minimum trade volume (leverage counted). You can give any user a fixed % on their user page.</p><p><b>Rewards</b>: each task pays a small USDT amount per unit of volume or per milestone. <b>USDT</b> rewards are normal balance. <b>Trading bonus</b> can only be used as margin (profit made with it can be withdrawn; losses use the bonus first).</p>"];
TIPS.banners = ["Banners", "<p>Every section with a banner carousel is listed. Until you save a section, users see its original slides. Add your own banners with a title, subtitle, link, background and an image (upload or https URL). Any image is cropped to fill the rounded card, so keep the important part in the middle. Use the arrows to reorder.</p>"];
TIPS.userref = ["Referral", "<p>This user's invite code, how many friends signed up with it and how many are valid. Set a fixed commission % to override the default / boosted rate for this user only (leave empty to use the program rate).</p>"];
const sw = (on, attr) => `<button type="button" class="a4-sw ${on ? "on" : ""}" ${attr} role="switch" aria-checked="${!!on}"></button>`;
const inp = (l, attr, v, o = {}) => `<label class="a4-in"><span>${l}</span><input ${attr} type="number" inputmode="decimal" min="0" step="${o.step || "any"}" value="${esc(v ?? "")}" ${o.ph ? `placeholder="${esc(o.ph)}"` : ""}></label>`;

/* ======================= Rewards and Referral ======================= */
V.promo = () => {
  const c = R.refCfg(), rw = R.rwCfg();
  const ownerCode = u => String(u.code || "").toUpperCase();
  const refRows = () => {
    const accs = A.accounts().filter(u => u.role !== "admin"), byCode = {};
    accs.forEach(u => { const k = String(u.ref || "").toUpperCase(); if (k) (byCode[k] ||= []).push(u); });
    return Object.keys(byCode).map(code => { const s = R.refSummary(code), o = accs.find(u => ownerCode(u) === code); return {code, s, o}; }).sort((a, b) => b.s.valid - a.s.valid || b.s.list.length - a.s.list.length);
  };
  const rows = refRows(), tot = rows.reduce((a, x) => ({n: a.n + x.s.list.length, v: a.v + x.s.valid, e: a.e + x.s.earned}), {n:0, v:0, e:0});
  const refCard = card(secH(I("users", 18), "Referral program", "promo"),
    `<div class="a4-kpis"><div class="a4-kpi"><small>Referrers</small><b class="num">${rows.length}</b></div><div class="a4-kpi"><small>Referred</small><b class="num">${tot.n}</b></div><div class="a4-kpi"><small>Valid</small><b class="num">${tot.v}</b></div><div class="a4-kpi"><small>Commission</small><b class="num">${n2(tot.e)}</b></div></div>
    <div class="a4-g2">${inp("Default commission %", 'id="a4rb"', c.base)}${inp("Boosted commission %", 'id="a4rx"', c.boost)}</div>
    <div class="a4-g3" style="margin-top:8px">${inp("Valid referrals to boost", 'id="a4rn"', c.need, {step: 1})}${inp("Min deposit (USDT)", 'id="a4rd"', c.minDep)}${inp("Min volume (USDT)", 'id="a4rv"', c.minVol)}</div>
    <p class="a4-hint">Commission is a share of the trading fees referred users pay on every product. Volume counts leverage (a 10 USDT futures trade at 10x = 100 USDT).</p>
    <div class="a2-err" id="a4re"></div><div class="a2-btns"><button class="a2-b pri" id="a4rs">${I("check", 16)} Save referral settings</button><button class="a2-b" id="a4rr">Defaults</button></div>
    <div class="a2-lbl" style="margin-top:14px">Referrers</div>
    ${rows.length ? rows.slice(0, 30).map(x => `<div class="a4-ref"><div class="a4-m"><b>${x.o ? `<a href="#/admin/user/${esc(x.o.id)}">${esc(x.o.name)}</a>` : "Code " + esc(x.code)}</b><small>Code ${esc(x.code)} · ${x.s.valid}/${x.s.need} valid · ${x.s.list.length} invited · ${x.s.rate}%${x.s.over != null ? " (fixed)" : ""}</small><div class="a4-bar"><i style="width:${Math.min(100, x.s.valid / Math.max(1, x.s.need) * 100)}%"></i></div></div><b class="num">${n2(x.s.earned)}</b></div>`).join("") : `<p class="a4-hint">No user has signed up with a referral code yet.</p>`}`, "s2");
  const taskHtml = t => { const o = rw.t[t.id];
    return `<div class="a4-task ${o.on ? "" : "off"}" data-tk="${t.id}"><div class="a4-th"><div class="a4-m"><b>${esc(t.t)}</b><small>${esc(R.GROUPS.find(g => g[0] === t.g)[1])} · ${t.type === "once" ? "one-time milestone" : "repeats per unit"}</small></div>${sw(o.on, `data-ton="${t.id}" aria-label="${esc(t.t)} on or off"`)}</div>
      <div class="a4-g4">${inp("Reward USDT", `data-f="amt"`, o.amt)}${inp(t.type === "once" ? "Target (" + t.u + ")" : "Per (" + t.u + ")", `data-f="per"`, o.per)}${t.type === "once" ? `<label class="a4-in"><span>Daily cap</span><input disabled value="-"></label>` : inp("Daily cap USDT", `data-f="cap"`, o.cap, {ph: "0 = none"})}
      <label class="a4-in"><span>Paid as</span><select data-f="kind"><option value="cash" ${o.kind === "cash" ? "selected" : ""}>USDT</option><option value="bonus" ${o.kind === "bonus" ? "selected" : ""}>Trading bonus</option></select></label></div></div>`; };
  const rwCard = card(secH(I("gift", 18), "Reward tasks", "promo", sw(rw.on, 'id="a4won" aria-label="All rewards on or off"')),
    `<p class="a4-hint" style="margin:0 0 6px">Shown in the Rewards Hub. Trading bonus goes to the product's own wallet and can only be used as margin there.</p>${R.TASKS.map(taskHtml).join("")}
    <div class="a2-err" id="a4we"></div><div class="a2-btns"><button class="a2-b pri" id="a4ws">${I("check", 16)} Save reward tasks</button><button class="a2-b" id="a4wr">Defaults</button></div>`, "s2");
  /* v8.0: Real daily check-in (paid by the server, backend/eng_acct.js). Demo keeps its own fixed amounts. */
  const CID = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 1], ci0 = (() => { try { return (JSON.parse(localStorage.getItem("nt_adm_rw") || "{}") || {}).ci || {}; } catch { return {}; } })();
  const ciA = Array.isArray(ci0.amt) && ci0.amt.length === 7 ? ci0.amt : CID;
  const ciCard = (window.Cloud && Cloud.on) ? card(secH(I("gift", 18), "Daily check-in (Real)", "", sw(ci0.on !== false, 'id="a4cion" aria-label="Real daily check-in on or off"')),
    `<p class="a4-hint" style="margin:0 0 6px">Real accounts get this once a day, day 1 to day 7, then it starts again. Missing a day restarts at day 1. Demo keeps its own amounts.</p>
    <div class="a4-g4">${ciA.map((v, i) => inp("Day " + (i + 1), `data-ci="${i}"`, v)).join("")}</div>
    <label class="a4-in" style="margin-top:8px"><span>Paid as</span><select id="a4cik"><option value="bonus" ${ci0.kind !== "cash" ? "selected" : ""}>Trading bonus (Futures)</option><option value="cash" ${ci0.kind === "cash" ? "selected" : ""}>USDT (Spot)</option></select></label>
    <div class="a2-err" id="a4cie"></div><div class="a2-btns"><button class="a2-b pri" id="a4cis">${I("check", 16)} Save check-in</button></div>`, "s2") : "";
  return {title: "Rewards and Referral", noMode: true, layout: "c2", html: refCard + rwCard + ciCard, mount(r){
    const cis = r.querySelector("#a4cis");
    if (cis){
      const con = r.querySelector("#a4cion"); con.onclick = () => { const on = !con.classList.contains("on"); con.classList.toggle("on", on); con.setAttribute("aria-checked", on); };
      cis.onclick = () => { const amt = [...r.querySelectorAll("[data-ci]")].map(x => +x.value);
        if (amt.some(v => !(v >= 0 && v <= 1000))) return r.querySelector("#a4cie").textContent = "Each day must be 0 to 1000 USDT.";
        r.querySelector("#a4cie").textContent = "";
        const cur = (() => { try { return JSON.parse(localStorage.getItem("nt_adm_rw") || "{}") || {}; } catch { return {}; } })();
        R.saveRwCfg(Object.assign(cur, {ci: {on: con.classList.contains("on"), amt, kind: r.querySelector("#a4cik").value}})); U.buzz && U.buzz(8); toast("Check-in saved", "ok"); };
    }
    const q = s => r.querySelector(s), num = s => q(s).value === "" ? NaN : +q(s).value;
    q("#a4rs").onclick = () => {
      const n = {base: num("#a4rb"), boost: num("#a4rx"), need: Math.round(num("#a4rn")), minDep: num("#a4rd"), minVol: num("#a4rv")};
      const er = q("#a4re");
      if (!(n.base >= 0 && n.base <= 100) || !(n.boost >= 0 && n.boost <= 100)) return er.textContent = "Commission must be between 0 and 100%.";
      if (n.boost < n.base) return er.textContent = "Boosted % should not be lower than the default %.";
      if (!(n.need >= 1 && n.need <= 100)) return er.textContent = "Valid referrals must be 1 to 100.";
      if (!(n.minDep >= 0) || !(n.minVol >= 0)) return er.textContent = "Enter a deposit and a volume of 0 or more.";
      er.textContent = ""; R.saveRefCfg(Object.assign(R.refCfg(), n)); U.buzz && U.buzz(8); toast("Referral settings saved", "ok"); App.route();
    };
    q("#a4rr").onclick = () => X.confirmSheet("Restore referral defaults?", "", `Default ${R.REF_DEF.base}%, boosted ${R.REF_DEF.boost}% at ${R.REF_DEF.need} valid referrals, ${R.REF_DEF.minDep} USDT deposit, ${R.REF_DEF.minVol} USDT volume. Per-user rates stay.`, "Restore", "pri", () => { const o = R.refCfg(); R.saveRefCfg(Object.assign({}, R.REF_DEF, {over: o.over})); toast("Defaults restored", "ok"); App.route(); });
    r.querySelectorAll("[data-ton]").forEach(b => b.onclick = () => { const on = !b.classList.contains("on"); b.classList.toggle("on", on); b.setAttribute("aria-checked", on); b.closest(".a4-task").classList.toggle("off", !on); });
    const won = q("#a4won"); won.onclick = () => { const on = !won.classList.contains("on"); won.classList.toggle("on", on); won.setAttribute("aria-checked", on); };
    q("#a4ws").onclick = () => {
      const out = {on: won.classList.contains("on"), t: {}}; let bad = "";
      r.querySelectorAll("[data-tk]").forEach(el => { const id = el.dataset.tk, t = R.TASKS.find(x => x.id === id), g = f => el.querySelector(`[data-f="${f}"]`);
        const amt = +g("amt").value, per = +g("per").value, cap = t.type === "once" ? 0 : (g("cap").value === "" ? 0 : +g("cap").value);
        if (!(amt > 0 && amt <= 10000) || !(per > 0) || !(cap >= 0)) bad = `Check the numbers of "${t.t}".`;
        out.t[id] = {on: el.querySelector("[data-ton]").classList.contains("on"), amt, per, cap, kind: g("kind").value}; });
      if (bad) return q("#a4we").textContent = bad;
      q("#a4we").textContent = ""; const old = (() => { try { return JSON.parse(localStorage.getItem("nt_adm_rw") || "{}") || {}; } catch { return {}; } })(); if (old.ci) out.ci = old.ci;   /* v8.0: keep the Real check-in settings */
      R.saveRwCfg(out); U.buzz && U.buzz(8); toast("Reward tasks saved", "ok");
    };
    q("#a4wr").onclick = () => X.confirmSheet("Restore reward defaults?", "", "Every task goes back to its default amount, unit, daily cap and type. Rewards users already claimed stay.", "Restore", "pri", () => { R.saveRwCfg({}); toast("Defaults restored", "ok"); App.route(); });
  }};
};

/* ======================= Banners ======================= */
const readFile = f => new Promise((res, rej) => { const rd = new FileReader(); rd.onload = () => res(rd.result); rd.onerror = rej; rd.readAsDataURL(f); });
/* uploads are scaled to max 1200 px wide (JPEG) so the banner list fits in device storage */
/* v8.7: with ar (the banner frame's width / height) the image is centre-cropped to exactly that ratio (same as object-fit: cover), so what the admin sees is what users get */
function shrink(dataUrl, ar){
  return new Promise(res => { const im = new Image(); im.onload = () => { try { let sx = 0, sy = 0, sw = im.naturalWidth || 1, sh = im.naturalHeight || 1;
    if (ar > 0){ if (sw / sh > ar){ const nw = Math.round(sh * ar); sx = Math.round((sw - nw) / 2); sw = nw; } else { const nh = Math.round(sw / ar); sy = Math.round((sh - nh) / 2); sh = nh; } }
    const k = Math.min(1, 1200 / sw), w = Math.max(1, Math.round(sw * k)), h = Math.max(1, Math.round(sh * k));
    const c = document.createElement("canvas"); c.width = w; c.height = h; const g = c.getContext("2d"); g.fillStyle = "#000"; g.fillRect(0, 0, w, h); g.drawImage(im, sx, sy, sw, sh, 0, 0, w, h); res(c.toDataURL("image/jpeg", .85)); } catch { res(dataUrl); } };
    im.onerror = () => res(""); im.src = dataUrl; });
}
/* v8.7 banners per language: BNF = the "Show" filter of the list ("all", "*" = only all-languages banners, or a language code) */
let BNF = "all";
/* phone width: the title gets a full line next to the thumbnail, the four buttons sit on their own line (the language pill needs the room) */
if (!document.getElementById("a4-bn-css")){ const st = document.createElement("style"); st.id = "a4-bn-css"; st.textContent = "@media (max-width:480px){.a4-bn{flex-wrap:wrap}.a4-bn .a4-m{flex:1 1 calc(100% - 110px)}.a4-bn .a4-m small{white-space:normal}.a4-bn [data-mv=\"-1\"]{margin-left:auto}}"; document.head.appendChild(st); }
const LGS = () => (window.I18N && I18N.LANGS) || [["en", "us", "English", "English"]];
const lgName = c => { const l = LGS().find(x => x[0] === c); return l ? l[3] : c; };
const lgOpts = (cur, all) => (all ? `<option value="${all[0]}" ${String(cur) === all[0] ? "selected" : ""}>${all[1]}</option>` : "") + LGS().map(l => `<option value="${esc(l[0])}" ${cur === l[0] ? "selected" : ""}>${esc(l[3])}${l[2] !== l[3] ? " · " + esc(l[2]) : ""}</option>`).join("");
V.banners = sub => {
  const secs = BN.SECS, cur = secs.find(s => s.id === sub) || secs[0];
  const list = BN.items(cur.id), custom = BN.isCustom(cur.id);
  const vis = list.map((it, i) => i).filter(i => BNF === "all" || (BNF === "*" ? !BN.langOf(list[i]) : BN.langOf(list[i]) === BNF));
  const thumb = it => { if (it.b != null){ const d = BN.DEF[cur.id][it.b] || ["Banner"]; const bg = d[3] ? `linear-gradient(135deg,${d[3][0]},${d[3][1]})` : "linear-gradient(135deg,#2B3445,#1A2130)"; return `<span class="a4-th2" style="background:${bg}"><span>${esc(d[0])}</span></span>`; }
    const bg = Array.isArray(it.bg) ? `linear-gradient(135deg,${esc(it.bg[0])},${esc(it.bg[1])})` : ""; return `<span class="a4-th2" ${bg ? `style="background:${bg}"` : ""}>${it.img && BN.safeImg(it.img) ? `<img src="${esc(it.img)}" alt="">` : ""}${it.t && !it.img ? `<span>${esc(it.t)}</span>` : ""}</span>`; };
  const meta = it => it.b != null ? {t: (BN.DEF[cur.id][it.b] || [""])[0], s: "Original slide"} : {t: it.t || "(image only)", s: [it.s, it.link].filter(Boolean).join(" · ") || "No link"};
  const row = (it, i) => { const m = meta(it), p = vis.indexOf(i), lg = BN.langOf(it); return `<div class="a4-bn" data-bi="${i}">${thumb(it)}<div class="a4-m"><b>${esc(m.t)}</b><small>${lg ? `<i class="a2-pill blue" style="margin:0 6px 0 0">${esc(lgName(lg))}</i>` : ""}${esc(m.s)}</small></div>
    <button class="a4-ib" data-mv="-1" ${p === 0 ? "disabled" : ""} aria-label="Move up">${I("arrowup", 16)}</button><button class="a4-ib" data-mv="1" ${p === vis.length - 1 ? "disabled" : ""} aria-label="Move down">${I("arrowdn", 16)}</button>
    <button class="a4-ib" data-ed aria-label="Edit">${I("edit", 16)}</button><button class="a4-ib dng" data-del aria-label="Delete">${I("trash", 16)}</button></div>`; };
  const html = card(secH(I("image", 18), "Banners", "banners"),
    `<div class="a4-secs" role="tablist">${secs.map(s => `<button type="button" role="tab" class="${s.id === cur.id ? "on" : ""}" data-sec="${s.id}" aria-selected="${s.id === cur.id}">${esc(s.n)}<em>${BN.items(s.id).length}</em></button>`).join("")}</div>
    <div class="a4-ratio">${I("image", 16)}<span>Recommended ${cur.rec}, ${cur.px} px. Any image is cropped to fill the rounded card.</span></div>
    <div class="a2-kv"><span>Status</span><b>${custom ? pill("Edited", "blue") : pill("Original slides", "ok")}</b></div>
    <label class="a2-f"><span>Show</span><select id="a4lf" aria-label="Show banners of language"><option value="all" ${BNF === "all" ? "selected" : ""}>All banners</option><option value="*" ${BNF === "*" ? "selected" : ""}>All-languages banners only</option>${lgOpts(BNF)}</select></label>
    ${list.length && BNF !== "all" && !vis.length ? `<p class="a4-hint">${BNF === "*" ? "No all-languages banners here." : "No banners for " + esc(lgName(BNF)) + ". Users with this language see the all-languages banners."}</p>` : ""}
    ${list.length ? `<div>${vis.map(i => row(list[i], i)).join("")}</div>` : `<p class="a4-hint">${cur.anchor ? `No banners on ${esc(cur.n)} yet. Add one and a carousel appears on that page.` : "All banners removed: this section shows no carousel."}</p>`}
    <div class="a2-btns"><button class="a2-b pri" data-add>${I("plus", 16)} Add banner</button>${custom ? `<button class="a2-b" data-rst>Restore original slides</button>` : ""}<a class="a2-b" href="#/${cur.r}" data-toappv>Open ${esc(cur.n)}</a></div>`, "s3");
  return {title: "Banners", noMode: true, layout: "c1", html, mount(r){
    const go = id => { location.hash = "#/admin/banners/" + id; };
    r.querySelectorAll("[data-sec]").forEach(b => b.onclick = () => go(b.dataset.sec));
    r.querySelector("#a4lf").onchange = e => { BNF = e.target.value; App.route(); };
    const commit = (l, msg) => { if (!BN.save(cur.id, l)) return toast("Storage is full: use smaller images or image URLs", "bad"); toast(msg, "ok"); App.route(); };
    r.querySelectorAll("[data-bi]").forEach(el => { const i = +el.dataset.bi;
      el.querySelectorAll("[data-mv]").forEach(b => b.onclick = () => { const l = list.slice(), j = vis[vis.indexOf(i) + +b.dataset.mv]; if (j == null) return; [l[i], l[j]] = [l[j], l[i]]; commit(l, "Order saved"); });
      el.querySelector("[data-del]").onclick = () => X.confirmSheet("Delete this banner?", "", "It is removed from the carousel for all users. Restore original slides brings the built-in ones back.", "Delete", "dng", () => { const l = list.slice(); l.splice(i, 1); commit(l, "Banner deleted"); });
      el.querySelector("[data-ed]").onclick = () => editor(i);
    });
    r.querySelector("[data-add]").onclick = () => editor(-1);
    const rs = r.querySelector("[data-rst]"); if (rs) rs.onclick = () => X.confirmSheet("Restore original slides?", "", "Your banners for this section are removed and the original slides come back.", "Restore", "pri", () => { BN.reset(cur.id); toast("Original slides restored", "ok"); App.route(); });
    const ta = r.querySelector("[data-toappv]"); if (ta) ta.onclick = e => { e.preventDefault(); try { localStorage.setItem("nt_adminmode", "app"); } catch {} location.hash = "#/" + cur.r; };
    function editor(i){
      const src = i >= 0 ? list[i] : null, d = src && src.b != null ? BN.DEF[cur.id][src.b] || [] : null;
      const st = src && src.b == null ? Object.assign({}, src) : {id: "c" + Date.now().toString(36), t: d ? d[0] : "", s: d ? d[1] : "", link: d ? d[2] || "" : "", img: "", bg: d && d[3] ? d[3].slice() : BN.BGS[0].slice(), lang: BNF !== "all" && BNF !== "*" ? BNF : ""};
      U.sheet(i >= 0 ? "Edit banner" : "Add banner", `<div class="a2-sh">
        <div class="a4-ratio">${I("image", 16)}<span>${esc(cur.n)}: Recommended ${cur.px.replace(/ /g, "")} px (${cur.rec}). The image is cropped to the banner frame (centre), so keep the important part in the middle. This preview is the real frame.</span></div>
        <div class="a4-pv" id="a4pv" style="--bnx-ar:${cur.ar}"></div>
        ${d ? `<p class="a4-hint">Saving replaces the original artwork of this slide with your text, background and image.</p>` : ""}
        ${field("Title", "a4bt", st.t, {type: "text", max: 80, ph: "e.g. Trade gold with 1:1000"})}${field("Subtitle", "a4bs", st.s, {type: "text", max: 140, ph: "Optional short line"})}
        ${field("Link", "a4bl", st.link, {type: "text", max: 300, ph: "#/futures or https://..."})}
        <label class="a2-f"><span>Language</span><select id="a4bg">${lgOpts(st.lang || "", ["", "All languages"])}</select></label>
        <p class="a4-hint" style="margin:-4px 0 8px">Users with this language see their banners. If a language has none, they see the all-languages banners.</p>
        <div class="a2-lbl">Image</div><div class="a4-up"><label>${I("image", 16)} Upload<input type="file" id="a4bf" accept="image/png,image/jpeg,image/webp,image/gif"></label><button type="button" class="a2-b sm" id="a4bx">Remove image</button></div>
        ${field("or image URL (https)", "a4bu", st.img && /^https:/.test(st.img) ? st.img : "", {type: "text", max: 500, ph: "https://example.com/banner.jpg"})}
        <div class="a2-lbl">Background (shown without image, or behind a transparent one)</div><div class="a4-sw2">${BN.BGS.map((g, k) => `<button type="button" data-bg="${k}" style="background:linear-gradient(135deg,${g[0]},${g[1]})" aria-label="Background ${k + 1}"></button>`).join("")}</div>
        <div class="a4-err" id="a4be"></div><button class="a2-b pri" id="a4bsv">${I("check", 16)} Save banner</button></div>`, el => {
        const q = s => el.querySelector(s), pv = q("#a4pv");
        const paint = () => { pv.innerHTML = BN.cardHtml(st, {preview: true}); el.querySelectorAll("[data-bg]").forEach(b => b.classList.toggle("on", BN.BGS[+b.dataset.bg].join() === (st.bg || []).join())); };
        q("#a4bt").oninput = e => { st.t = e.target.value; paint(); }; q("#a4bs").oninput = e => { st.s = e.target.value; paint(); };
        q("#a4bl").oninput = e => { st.link = e.target.value.trim(); };
        q("#a4bu").oninput = e => { const v = e.target.value.trim(); if (!v){ if (/^https:/.test(st.img || "")) st.img = ""; } else if (BN.safeImg(v)) st.img = v; paint(); };
        q("#a4bx").onclick = () => { st.img = ""; q("#a4bu").value = ""; q("#a4bf").value = ""; paint(); };
        q("#a4bf").onchange = async e => { const f = e.target.files && e.target.files[0]; if (!f) return; if (!/^image\/(png|jpeg|webp|gif)$/.test(f.type)) return q("#a4be").textContent = "Use a PNG, JPG, WebP or GIF image.";
          if (f.size > 8e6) return q("#a4be").textContent = "Image is larger than 8 MB.";
          q("#a4be").textContent = ""; const raw = await readFile(f).catch(() => ""); const sm = raw ? await shrink(raw, cur.ar) : ""; if (!sm || !BN.safeImg(sm)) return q("#a4be").textContent = "This image could not be read."; st.img = sm; q("#a4bu").value = ""; paint(); };
        el.querySelectorAll("[data-bg]").forEach(b => b.onclick = () => { st.bg = BN.BGS[+b.dataset.bg].slice(); paint(); });
        q("#a4bsv").onclick = () => {
          st.t = q("#a4bt").value.trim(); st.s = q("#a4bs").value.trim(); st.link = q("#a4bl").value.trim();
          const er = q("#a4be");
          if (!st.t && !st.s && !st.img) return er.textContent = "Add a title or an image.";
          if (st.link && !BN.safeLink(st.link)) return er.textContent = "Link must start with #/ (a page in the app) or https://";
          const uv = q("#a4bu").value.trim(); if (uv && !BN.safeImg(uv)) return er.textContent = "Image URL must start with https://";
          const it = {id: st.id, t: st.t, s: st.s, link: st.link, img: st.img || "", bg: st.bg}, lgv = q("#a4bg").value; if (lgv) it.lang = lgv;
          const l = list.slice(); if (i >= 0) l[i] = it; else l.push(it);
          if (!BN.save(cur.id, l)) return er.textContent = "Storage is full: use a smaller image or an image URL.";
          U.closeLayer(); toast(i >= 0 ? "Banner saved" : "Banner added", "ok"); App.route();
        };
        paint();
      });
    }
  }};
};

/* ======================= user page: Referral card ======================= */
const user0 = V.user;
if (user0) V.user = id => {
  const sc = user0(id), u = A.accounts().find(x => x.id === id); if (!u || u.role === "admin" || !sc || !sc.html) return sc;
  let code = String(u.code || "").toUpperCase(); try { if (!code && u.id === X.ownerId()) code = R.myCode(); } catch {}
  const s = code ? R.refSummary(code) : null, c = R.refCfg(), over = c.over[u.id], me = R.byAccount(u.id) || {vol:0, fee:0, dep:0, p:{}};
  const prodLine = Object.keys(me.p || {}).filter(k => me.p[k] > 0).map(k => `${R.PN[k] || k} ${n2(me.p[k])}`).join(" · ");
  const refRow = x => `<div class="a4-ref"><div class="a4-m"><b><a href="#/admin/user/${esc(x.a.id)}">${esc(x.a.name)}</a> ${x.valid ? pill("Valid", "ok") : pill("Pending", "warn")}</b><small>Deposit ${n2(x.dep)}/${n2(c.minDep)} · Volume ${n2(x.vol)}/${n2(c.minVol)} · Fees ${n2(x.fee)} · Commission ${n2(x.comm)}</small><div class="a4-bar"><i style="width:${Math.min(100, (Math.min(1, x.dep / Math.max(1e-9, c.minDep)) + Math.min(1, x.vol / Math.max(1e-9, c.minVol))) * 50).toFixed(0)}%"></i></div></div></div>`;
  const html = card(secH(I("users", 18), "Referral", "userref"),
    `${kv("Invite code", code ? `<span class="num">${esc(code)}</span>` : "Not created yet")}${kv("Signed up with", esc(u.ref || "None"))}
    ${s ? kv("Valid referrals", `${s.valid} / ${s.need} (${s.list.length} invited)`) + kv("Commission rate", `${s.rate}%${s.over != null ? " (fixed by admin)" : s.valid >= s.need ? " (boosted)" : ""}`) + kv("Commission earned", n2(s.earned) + " USDT") : ""}
    ${kv("Own trade volume", n2(me.vol) + " USDT")}${kv("Own deposits", n2(me.dep) + " USDT")}${kv("Fees paid", n2(me.fee) + " USDT")}${prodLine ? `<p class="a4-hint">${esc(prodLine)}</p>` : ""}
    <div class="a4-g2" style="margin-top:10px">${inp("Fixed commission % (empty = program rate)", 'id="a4uo"', over != null ? over : "", {ph: `${c.base}% / ${c.boost}%`})}<div class="a2-btns" style="align-self:end;margin:0"><button class="a2-b pri" id="a4us">Save rate</button></div></div><div class="a2-err" id="a4ue"></div>
    ${s && s.list.length ? `<div class="a2-lbl" style="margin-top:12px">Referrals</div>${s.list.map(refRow).join("")}` : `<p class="a4-hint">No referrals yet.</p>`}`, "s2");
  sc.html += html;
  const m0 = sc.mount;
  sc.mount = function(r){
    const out = m0 && m0.apply(this, arguments);
    const b = r.querySelector("#a4us"); if (b) b.onclick = () => {
      const v = r.querySelector("#a4uo").value.trim(), o = R.refCfg();
      if (v === ""){ delete o.over[u.id]; } else { const n = +v; if (!(n >= 0 && n <= 100)) return r.querySelector("#a4ue").textContent = "Enter 0 to 100, or leave empty."; o.over[u.id] = n; }
      if (!u.code && code){ const l = A.accounts(), x = l.find(z => z.id === u.id); if (x && !l.some(z => z.code === code)){ x.code = code; A.saveAccounts(l); } }
      R.saveRefCfg(o); toast(v === "" ? "Program rate restored" : `Rate set to ${+v}%`, "ok"); App.route();
    };
    return out;
  };
  return sc;
};
})();

/* ===== v8.0 Admin Logs (server): admin changes (audit), app errors, logins. And: user page security + withdrawal controls. */
(function(){
const X = window.Admin2; if (!X || !(window.Cloud && Cloud.on)) return;
const {V, I, P, esc, card, secH, empty, pill, TIPS} = X;
const {toast} = U;
const fdt = t => { try { return new Date(t).toLocaleString(undefined, {day: "numeric", month: "short", hour: "2-digit", minute: "2-digit"}); } catch { return ""; } };
TIPS.logs = ["Logs", "<p><b>Admin changes</b>: every change made from the admin panel (who, what, when, from which IP). Passwords, keys and seeds are never written here, only ***.</p><p><b>App errors</b>: errors users' apps hit, with how many times and the page. Use them to find bugs before users report them.</p><p><b>Logins</b>: sign-ins, sign-ups, password and Fund Password changes of every account, with IP, country flag and city.</p><p>Errors are kept 30 days, logins 180 days, admin changes 1 year.</p>"];
const TABS = [["audit", "Admin changes"], ["err", "App errors"], ["logins", "Logins"], ["deleted", "Deleted accounts"]];
const short = s => { s = String(s || ""); return s.length > 160 ? s.slice(0, 160) + "…" : s; };
const rowOf = (k, x) => k === "err"
  ? `<div class="a4-ref"><div class="a4-m"><b>${esc(short(x.msg))}</b><small>${esc(x.src || "")} · ${esc(x.page || "")} · v${esc(x.ver || "?")} · ${x.n}× · last ${esc(fdt(x.t))}</small></div></div>`
  : k === "logins"
  ? `<div class="a4-ref"><div class="a4-m"><b>${esc(x.email || x.uid)}</b><small>${esc((window.SEC_KIND || {})[x.kind] || x.kind)} · ${window.FLAG_OF ? FLAG_OF(x.cc) : ""} ${esc(window.PLACE_OF ? PLACE_OF(x) : x.cc || "")} · <span style="user-select:all">${esc(x.ip || "")}</span> · ${esc(fdt(x.t))}</small></div></div>`
  : `<div class="a4-ref"><div class="a4-m"><b>${esc(x.path)}</b> ${pill(x.email || x.uid)}<small style="word-break:break-all">${esc(short(x.info))} · ${esc(x.ip || "")} · ${esc(fdt(x.t))}</small></div></div>`;
V.logs = () => ({title: "Logs", noMode: true, layout: "c2",
  html: card(secH(I("inbox", 18), "Logs", "logs"), `<div class="chips" id="lgT" role="tablist">${TABS.map(([k, n], i) => `<button type="button" role="tab" data-k="${k}" class="${i ? "" : "on"}">${n}</button>`).join("")}</div><div id="lgL" style="margin-top:10px"><p class="a2-hint a2-ld">Loading…</p></div><div class="a2-btns" id="lgB" hidden><button class="a2-b" id="lgC">Clear app errors</button></div>`, "s2"),
  mount(r){
    const L = r.querySelector("#lgL"), B = r.querySelector("#lgB"); let cur = "audit";
    const load = async () => { L.innerHTML = `<p class="a2-hint a2-ld">Loading…</p>`; B.hidden = cur !== "err";
      if (cur === "deleted"){ try { const j = await Cloud.call("admin/deleted", {}), w = j.wait.map(x => `<div class="a4-ref"><a href="#/admin/user/${esc(x.id)}" style="text-decoration:none;color:inherit;flex:1;min-width:0"><div class="a4-m"><b>${esc(x.name)} ${pill("Deletes " + fdt(x.delUntil), "warn")}</b><small style="user-select:all">${esc(x.email)}</small><small>Asked ${esc(fdt(x.delAt))} · joined ${esc(fdt(x.created))}</small></div></a>${window.Auth && Auth.me && Auth.me() && Auth.me().staff ? "" : `<button type="button" class="a2-b sm pri" data-undel="${esc(x.id)}">Recover</button>`}</div>`).join(""),
          g = j.gone.map(x => { const d = x.data || {}, wl = Object.entries(d.wallets || {}).filter(([, v]) => v).map(([k, v]) => k + " " + (+v).toFixed(2)).join(", "), lg = (d.logins || [])[0];
            return `<div class="a4-ref"><div class="a4-m"><b>${esc(x.name)} ${pill("Deleted " + fdt(x.t))}</b><small style="user-select:all">${esc(x.email)} · ${esc(x.uid)}</small><small>Joined ${esc(fdt(x.created))}${d.ref ? " · referral " + esc(d.ref) : ""}${wl ? " · " + esc(wl) : " · balance 0"}</small>${lg ? `<small>Last login ${window.FLAG_OF ? FLAG_OF(lg.cc) : ""} ${esc(window.PLACE_OF ? PLACE_OF(lg) : lg.cc || "")} · IP <span style="user-select:all">${esc(lg.ip || "")}</span> · ${esc(fdt(lg.t))}</small>` : ""}<small>Data kept until ${esc(fdt(x.purge))}</small></div></div>`; }).join("");
          L.innerHTML = (w ? `<p class="a2-hint">Waiting 30 days (everything still works; Recover brings the account back)</p>${w}` : "") + (g ? `<p class="a2-hint" style="margin-top:10px">Deleted (kept 30 days)</p>${g}` : "") || empty("No deleted accounts.");
          L.querySelectorAll("[data-undel]").forEach(b => b.onclick = async () => { if (!(await U.confirmBox("Recover this account?", "The deletion is cancelled and the user can use the account again.", "Recover"))) return; b.disabled = true; try { await Cloud.call("admin/undelete", {uid: b.dataset.undel}); U.toast("Account recovered", "ok"); load(); } catch (e){ b.disabled = false; U.toast(e.message || "Could not recover", "err"); } }); } catch (e){ L.innerHTML = empty(esc(e.message || "Could not load")); } return; }
      try { const j = await Cloud.call("admin/logs", {kind: cur}); L.innerHTML = j.list.length ? j.list.map(x => rowOf(cur, x)).join("") : empty("Nothing here yet."); }
      catch (e){ L.innerHTML = empty(esc(e.message || "Could not load")); } };
    r.querySelector("#lgT").onclick = e => { const b = e.target.closest("[data-k]"); if (!b) return; cur = b.dataset.k; r.querySelectorAll("#lgT button").forEach(x => x.classList.toggle("on", x === b)); load(); };
    r.querySelector("#lgC").onclick = async () => { try { await Cloud.call("admin/errclear", {}); toast("App errors cleared", "ok"); load(); } catch (e){ toast(e.message, "bad"); } };
    load();
  }});
/* user page (v8.6): Fund Password / backup keys status, withdrawal controls (stop + message the user sees, limits), reset Fund Password, login history */
const vu = V.user;
const {field: fld, tog: tg} = X;
if (vu) V.user = (...a) => {
  const p = vu(...a); if (!p || !p.html) return p;
  const id = String(a[0] || "");
  p.html += `<section class="a2-card s2"><div id="u2fa"><p class="a2-hint a2-ld">Loading security…</p></div></section><section class="a2-card s2"><div id="ulog"><p class="a2-hint a2-ld">Loading login history…</p></div></section>`;
  const m = p.mount;
  p.mount = function(r){ const out = m && m.apply(this, arguments); const box = r.querySelector("#u2fa"), lg = r.querySelector("#ulog"); if (!box) return out;
    const draw = j => {
      box.innerHTML = `${secH(I("key", 18), "Security and withdrawals")}
        <div class="a4-ref"><div class="a4-m"><b>Fund Password</b><small>${j.fp ? "Set" : "Not set"}</small></div></div>
        <div class="a4-ref"><div class="a4-m"><b>Backup keys</b><small>${j.rec ? "Created" : "Not created"}</small></div></div>
        ${j.wdLock ? `<p class="a2-hint">Withdrawals paused until ${esc(fdt(j.wdLock))} (security change)</p>` : ""}
        ${tg("uwS", j.stop, "Stop withdrawals", "The user gets a popup with your title, message and banner on every app start and when they tap Withdraw. Complete opens Deposit.")}
        <label class="a2-f"><span>Popup title</span><input id="uwT" type="text" maxlength="80" autocomplete="off" placeholder="Action needed on your account" value="${esc(j.title || "")}"></label>
        <label class="a2-f"><span>Message shown to the user</span><textarea id="uwM" rows="3" maxlength="600" placeholder="Withdrawals are not available on your account right now. Please contact support.">${esc(j.msg || "")}</textarea></label>
        <div class="a2-f"><span>Banner image (optional)</span><div class="a2-btns" style="margin:4px 0 0"><label class="a2-b sm" for="uwI">Choose image</label><input id="uwI" type="file" accept="image/*" hidden><button type="button" class="a2-b sm" id="uwIx" ${j.img ? "" : "hidden"}>Remove</button></div><img id="uwIp" alt="" style="${j.img ? "" : "display:none;"}max-width:100%;max-height:140px;border-radius:10px;margin-top:6px" src="${j.img ? esc(j.img) : ""}"></div>
        ${fld("Max per withdrawal (USDT, 0 = no limit)", "uwR", j.maxReq || 0, {min: 0, step: "0.01"})}


        <div class="a2-btns"><button class="a2-b" id="uwSave">Save withdrawal settings</button>${j.fp ? `<button class="a2-b" id="uwFp">Reset Fund Password</button>` : ""}</div>`;
      let IMGV;   /* undefined = keep the saved banner */
      const ip = box.querySelector("#uwIp"), ix = box.querySelector("#uwIx");
      box.querySelector("#uwI").onchange = e => { const f = e.target.files[0]; e.target.value = ""; if (!f) return; const u = URL.createObjectURL(f), im = new Image(); im.onload = () => { const k = Math.min(1, 1000 / Math.max(im.width, im.height)), c = document.createElement("canvas"); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k); c.getContext("2d").drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(u); let q = .82, d = c.toDataURL("image/jpeg", q); while (d.length > 650000 && q > .3){ q -= .12; d = c.toDataURL("image/jpeg", q); } IMGV = d; ip.src = d; ip.style.display = ""; ix.hidden = false; }; im.src = u; };
      ix.onclick = () => { IMGV = ""; ip.removeAttribute("src"); ip.style.display = "none"; ix.hidden = true; };
      box.querySelector("#uwSave").onclick = async () => { try { draw(await Cloud.call("admin/wdctl", {uid: id, set: {stop: box.querySelector("#uwS").checked, title: box.querySelector("#uwT").value.trim(), msg: box.querySelector("#uwM").value.trim(), img: IMGV, maxReq: +box.querySelector("#uwR").value || 0}})); toast("Withdrawal settings saved", "ok"); } catch (e){ if (!e.cancel) toast(e.message, "bad"); } };
      const f = box.querySelector("#uwFp"); if (f) f.onclick = () => X.confirmSheet("Reset Fund Password?", "", "Only when you checked it is really the user. They set a new one on their next withdrawal. Withdrawals are paused for 24 hours.", "Reset", "dng", async () => { try { draw(await Cloud.call("admin/wdctl", {uid: id, resetFp: true})); toast("Fund Password reset", "ok"); } catch (e){ if (!e.cancel) toast(e.message, "bad"); } });
    };
    Cloud.call("admin/wdctl", {uid: id}).then(draw).catch(e => { box.innerHTML = `<p class="a2-hint">${esc(e.message || "Could not load")}</p>`; });
    Cloud.call("admin/userlog", {uid: id}).then(j => { lg.innerHTML = secH(I("history", 18), "Login history") + (j.list.length ? j.list.map(x => window.LOGIN_ROW ? LOGIN_ROW(x) : "").join("") : empty("No logins yet.")); }).catch(e => { lg.innerHTML = `<p class="a2-hint">${esc(e.message || "Could not load")}</p>`; });
    return out; };
  return p;
};

/* ======================= v8.6 Support inbox (backend/eng_support.js, user side js/support.js) =======================
   #/admin/support          tickets (Open / Closed / All) with the user's name + email, unread first; Support settings (Telegram link, agent names / photos)
   #/admin/support/<no>     chat with the user: user card (name, email, open user, last login place + IP), replies with images, close / reopen
   Floating headset button for admins on every page with the unread count (reach support from anywhere). */
P.headset = P.headset || '<path d="M3 14v-2a9 9 0 0 1 18 0v2"/><rect x="2" y="14" width="5" height="7" rx="2"/><rect x="17" y="14" width="5" height="7" rx="2"/>';
P.ext = P.ext || '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>';
P.send = P.send || '<path d="m22 2-7 20-4-9-9-4z"/><path d="M22 2 11 13"/>';
TIPS.support = ["Support", "<p>Users open tickets from Contact Support (text + up to 4 images). Each ticket has a unique 4-digit number. You get a notification for every new ticket and message; tap it to open the chat.</p><p>Users see your replies as the support agent of their region (name and photo from Support settings), not your own name.</p><p>Telegram link: shown to users as <b>Contact support on Telegram</b>. Leave empty to hide it.</p>"];
const SPS = () => window.SUPPORT;
const SREG = [["in", "India"], ["sa", "South Asia"], ["me", "Middle East"], ["af", "Africa"], ["eu", "Europe"], ["am", "Americas"], ["as", "Asia Pacific"], ["gl", "Other countries"]];
const SDEF = {in: "Ananya", sa: "Ayesha", me: "Omar", af: "Amara", eu: "Sophie", am: "Emily", as: "Mei", gl: "Alex"};
const spCfg = () => { try { return Object.assign({tg: "", agents: {}}, Brand.get().support || {}); } catch { return {tg: "", agents: {}}; } };
const fdt2 = t => { try { return new Date(t).toLocaleString(undefined, {day: "numeric", month: "short", hour: "2-digit", minute: "2-digit"}); } catch { return ""; } };
const shrinkAv = f => new Promise(res => { if (!f) return res(""); const u = URL.createObjectURL(f), im = new Image(); im.onload = () => { try { const c = document.createElement("canvas"), m = Math.min(im.width, im.height); c.width = c.height = 160; c.getContext("2d").drawImage(im, (im.width - m) / 2, (im.height - m) / 2, m, m, 0, 0, 160, 160); URL.revokeObjectURL(u); res(c.toDataURL("image/jpeg", .82)); } catch { res(""); } }; im.onerror = () => res(""); im.src = u; });
function supList(){
  const c = spCfg();
  const set = card(secH(I("cog", 18), "Support settings", "support"), `
    <label class="a2-f"><span>Telegram link (https://t.me/…)</span><input id="spTg" type="url" maxlength="120" autocomplete="off" placeholder="https://t.me/yoursupport" value="${esc(c.tg || "")}"></label>
    <p class="a2-hint" style="margin:6px 0">Support agent shown to users by country. Name and an optional photo per region.</p>
    ${SREG.map(([k, n]) => { const a = (c.agents || {})[k] || {}; return `<div class="a4-ref sp-agr"><span data-avp="${k}">${a.p ? `<img class="sp-av" src="${a.p}" width="36" height="36" alt="">` : `<span class="sp-av sp-avi" style="width:36px;height:36px;font-size:15px;--h:220">${esc((a.n || SDEF[k])[0])}</span>`}</span><div class="a4-m"><b>${n}</b><input class="a2-in" data-agn="${k}" type="text" maxlength="24" placeholder="${SDEF[k]}" value="${esc(a.n || "")}" aria-label="${n} agent name"></div><label class="a2-b sm" for="spP_${k}">Photo</label><input id="spP_${k}" data-agp="${k}" type="file" accept="image/*" hidden>${a.p ? `<button type="button" class="a2-b sm" data-agx="${k}">Remove</button>` : ""}</div>`; }).join("")}
    <div class="a2-btns"><button class="a2-b pri" id="spSv">${I("check", 16)} Save support settings</button></div>`, "s2");
  return {title: "Support", noMode: true, layout: "c2",
    html: card(secH(I("headset", 18), "Tickets", "support"), `<div class="chips" id="spT" role="tablist">${[["open", "Open"], ["closed", "Closed"], ["all", "All"]].map(([k, n], i) => `<button type="button" role="tab" data-k="${k}" class="${i ? "" : "on"}">${n}</button>`).join("")}</div><div id="spL" style="margin-top:10px"><p class="a2-hint a2-ld">Loading…</p></div>`, "s2") + set,
    mount(r){
      const L = r.querySelector("#spL"); let cur = "open"; const photos = {};
      const load = async () => {
        try { const j = await Cloud.call("admin/support/list", {st: cur}); const l = j.list.sort((a, b) => b.unread - a.unread || b.t - a.t);
          L.innerHTML = l.length ? l.map(k => `<a class="a4-ref" href="#/admin/support/${k.no}" style="text-decoration:none;color:inherit"><div class="a4-m"><b>#${k.no} · ${esc(k.name || "User")} ${k.unread ? pill("New", "down") : ""} ${k.st === "closed" ? pill("Closed") : ""}</b><small>${esc(k.email)} · ${esc(k.topic)} · ${window.FLAG_OF ? FLAG_OF(k.cc) : ""} ${esc(fdt2(k.t))}</small><small>${k.lastA ? "You: " : ""}${esc(k.last)}</small></div><span>${I("chev", 16)}</span></a>`).join("") : empty("No tickets here.");
        } catch (e){ L.innerHTML = empty(esc(e.message || "Could not load")); }
      };
      r.querySelector("#spT").onclick = e => { const b = e.target.closest("[data-k]"); if (!b) return; cur = b.dataset.k; r.querySelectorAll("#spT button").forEach(x => x.classList.toggle("on", x === b)); load(); };
      r.querySelectorAll("[data-agp]").forEach(i => i.onchange = async () => { const k = i.dataset.agp, u = await shrinkAv(i.files[0]); i.value = ""; if (!u) return toast("Could not read that image", "bad"); photos[k] = u; r.querySelector(`[data-avp="${k}"]`).innerHTML = `<img class="sp-av" src="${u}" width="36" height="36" alt="">`; });
      r.querySelectorAll("[data-agx]").forEach(b => b.onclick = () => { photos[b.dataset.agx] = ""; r.querySelector(`[data-avp="${b.dataset.agx}"]`).innerHTML = ""; b.remove(); });
      r.querySelector("#spSv").onclick = () => {
        const tg = r.querySelector("#spTg").value.trim();
        if (tg && !/^https:\/\/(t\.me|telegram\.me)\/[\w+\-/]{2,80}$/i.test(tg)) return toast("Use a Telegram link like https://t.me/yoursupport", "bad");
        const old = spCfg().agents || {}, agents = {};
        SREG.forEach(([k]) => { const n = r.querySelector(`[data-agn="${k}"]`).value.trim().slice(0, 24), p = k in photos ? photos[k] : (old[k] || {}).p || ""; if (n || p) agents[k] = {n, p}; });
        Brand.set({support: {tg, agents, updated: Date.now()}}); toast("Support settings saved", "ok");
      };
      load();
    }};
}
function supChat(no){
  return {title: "Ticket #" + no, back: "#/admin/support", noMode: true, layout: "c2",
    html: `<section class="a2-card s2 sp-ad"><div id="spU"><p class="a2-hint a2-ld">Loading…</p></div><div class="sp-chat"><div class="sp-ch" data-hd></div><div class="sp-ms" id="spMs"></div>
      <form class="sp-cmp" id="spC" novalidate><div class="sp-attw sp-sm" id="spA2">${SPS() ? SPS().attachHtml("spAF") : ""}</div><div class="sp-row"><textarea id="spX" rows="1" maxlength="3000" placeholder="Reply to the user"></textarea><button class="sp-send" type="submit" aria-label="Send reply">${I("send", 18)}</button></div></form></div></section>`,
    mount(r){
      const S = SPS(); if (!S) return;
      const ms = r.querySelector("#spMs"), U2 = r.querySelector("#spU"), ta = r.querySelector("#spX"); let n = -1, T = 0;
      S.bindImgs(ms); const pk = S.picker(r.querySelector("#spA2"));
      const load = async force => {
        if (!r.isConnected){ clearInterval(T); return; }
        try { const j = await Cloud.call("admin/support/get", {no: +no}), u = j.user, g = j.geo, ag = S.agentOf(j.ticket.cc || (g && g.cc), j.ticket.no);
          U2.innerHTML = `<div class="sp-ur"><b>${esc(u.name || "User")} ${u.blocked ? pill("Blocked", "down") : ""}<a class="sp-uo" href="#/admin/user/${esc(u.id)}" aria-label="Open user details" title="Open user details">${I("ext", 16)}</a></b>
            <span class="sp-ue">${esc(u.email || "")}</span>
            <span>${g ? `${window.FLAG_OF ? FLAG_OF(g.cc) : ""} ${esc(window.PLACE_OF ? PLACE_OF(g) : g.cc || "")} · IP <span class="sp-ue">${esc(g.ip || "")}</span> · last login ${esc(fdt2(g.t))}` : "No login history"}</span>
            <span>Joined ${esc(u.created ? new Date(u.created).toLocaleDateString() : "?")} · ${u.tickets || 1} ticket${u.tickets === 1 ? "" : "s"} · Replying as ${esc(ag.name)}</span></div>`;
          r.querySelector("[data-hd]").innerHTML = `<div class="sp-ag sm"><div><b>#${j.ticket.no} · ${esc(j.ticket.topic)}</b><small>Opened ${esc(fdt2(j.ticket.t0))}</small></div></div><div class="sp-hb">${j.ticket.st === "open" ? pill("Open", "up") : pill("Closed")}<button type="button" class="sp-cl" data-st="${j.ticket.st === "open" ? 0 : 1}">${j.ticket.st === "open" ? "Close" : "Reopen"}</button></div>`;
          if (j.msgs.length !== n || force){ const end = ms.scrollHeight - ms.scrollTop - ms.clientHeight < 60 || n < 0 || force; n = j.msgs.length; ms.innerHTML = S.bubbles(j.msgs, "a", ag, u.name); S.loadImgs(ms); if (end) ms.scrollTop = ms.scrollHeight; }
        } catch (e){ if (n < 0) U2.innerHTML = empty(esc(e.message || "Could not load")); }
      };
      r.addEventListener("click", async e => { const b = e.target.closest("[data-st]"); if (!b) return; try { await Cloud.call("admin/support/close", {no: +no, open: b.dataset.st === "1"}); load(true); } catch (x){ toast(x.message, "bad"); } });
      ta.oninput = () => { ta.style.height = "auto"; ta.style.height = Math.min(120, ta.scrollHeight) + "px"; };
      r.querySelector("#spC").onsubmit = async e => {
        e.preventDefault(); const text = ta.value.trim(), imgs = pk.get(); if (!text && !imgs.length) return;
        const b = r.querySelector(".sp-send"); b.disabled = true;
        try { await S.sendAll("admin/support/send", {no: +no}, text, imgs); ta.value = ""; ta.style.height = ""; pk.clear(); await load(true); }
        catch (x){ toast(x.message || "Could not send", "bad"); } finally { b.disabled = false; }
      };
      load(); T = setInterval(() => { if (!document.hidden) load(); }, 7000);
    }};
}

/* ======================= v8.6 KYC (backend/eng_kyc.js): optional identity checks =======================
   #/admin/kyc          Pending / Approved / Rejected with the user's email
   #/admin/kyc/<uid>    details + document photos + selfie, Approve or Reject with a reason (the user gets a notification) */
TIPS.kyc = ["KYC", "<p>KYC is optional: users can deposit and withdraw without it. When a user sends their ID you get a notification. Open the request, check the photos match the details, then Approve or Reject with a reason the user will see.</p>"];
const kycList = () => ({title: "KYC", noMode: true, layout: "c2",
  html: card(secH(I("shield", 18), "Identity checks", "kyc"), `<div class="chips" id="kyT" role="tablist">${[["pending", "Pending"], ["verified", "Approved"], ["rejected", "Rejected"]].map(([k, n], i) => `<button type="button" role="tab" data-k="${k}" class="${i ? "" : "on"}">${n}</button>`).join("")}</div><div id="kyL" style="margin-top:10px"><p class="a2-hint a2-ld">Loading…</p></div>`, "s2"),
  mount(r){
    const L = r.querySelector("#kyL"); let cur = "pending";
    const load = async () => { try { const j = await Cloud.call("admin/kyc/list", {st: cur});
      L.innerHTML = j.list.length ? j.list.map(k => `<a class="a4-ref" href="#/admin/kyc/${esc(k.uid)}" style="text-decoration:none;color:inherit"><div class="a4-m"><b>${esc(k.name)} ${cur === "pending" ? pill("Pending", "warn") : cur === "verified" ? pill("Approved", "up") : pill("Rejected", "down")}</b><small>${esc(k.email || "")} · ${esc(k.nick || "")}</small><small>${esc(k.doc)} · ${esc(k.country)} · sent ${esc(fdt(k.t))}${k.note ? " · " + esc(k.note) : ""}</small></div><span>${I("chev", 16)}</span></a>`).join("") : empty("Nothing here."); }
      catch (e){ L.innerHTML = empty(esc(e.message || "Could not load")); } };
    r.querySelector("#kyT").onclick = e => { const b = e.target.closest("[data-k]"); if (!b) return; cur = b.dataset.k; r.querySelectorAll("#kyT button").forEach(x => x.classList.toggle("on", x === b)); load(); };
    load();
  }});
const kycOne = uid => ({title: "KYC request", back: "#/admin/kyc", noMode: true, layout: "c2",
  html: `<section class="a2-card s2"><div id="kyD"><p class="a2-hint a2-ld">Loading…</p></div></section>`,
  mount(r){
    const D = r.querySelector("#kyD");
    const ph = (src, t) => src ? `<figure style="margin:0"><figcaption class="a2-hint" style="margin:6px 0">${t}</figcaption><a href="${esc(src)}" download="kyc-${t.toLowerCase().replace(/\s+/g, "-")}.jpg"><img src="${esc(src)}" alt="${t}" style="width:100%;max-height:340px;object-fit:contain;border-radius:10px;background:#000"></a></figure>` : "";
    Cloud.call("admin/kyc/get", {uid}).then(({kyc: k}) => {
      D.innerHTML = `${secH(I("shield", 18), k.name)}
        <div class="a4-ref"><div class="a4-m"><b>${esc(k.nick || "")} <a href="#/admin/user/${esc(k.uid)}" class="a2-b sm" style="margin-left:6px">Open user</a></b><small style="user-select:all">${esc(k.email || "")}</small><small>Date of birth ${esc(k.dob)} · ${esc(k.country)} · ${esc(k.doc)}</small><small>Sent ${esc(fdt(k.t))}${k.rt ? " · reviewed " + esc(fdt(k.rt)) : ""} · status ${esc(k.st)}${k.note ? " · " + esc(k.note) : ""}</small></div></div>
        ${ph(k.front, "Document front")}${ph(k.back, "Document back")}${ph(k.selfie, "Selfie")}
        ${k.st === "pending" ? `<label class="a2-f" style="margin-top:10px"><span>Reason if rejected (the user sees it)</span><input id="kyN" type="text" maxlength="300" placeholder="Photo is blurry, please send a clear photo of all four corners"></label>
        <div class="a2-btns"><button class="a2-b pri" id="kyOk">${I("check", 16)} Approve</button><button class="a2-b dng" id="kyNo">Reject</button></div>` : ""}`;
      const go = async ok => { try { await Cloud.call("admin/kyc/decide", {uid, ok, note: (r.querySelector("#kyN") || {}).value || ""}); toast(ok ? "KYC approved" : "KYC rejected", "ok"); location.hash = "#/admin/kyc"; } catch (e){ toast(e.message, "bad"); } };
      const a = r.querySelector("#kyOk"), b = r.querySelector("#kyNo"); if (a) a.onclick = () => go(true); if (b) b.onclick = () => go(false);
    }).catch(e => { D.innerHTML = empty(esc(e.message || "Could not load")); });
  }});
V.kyc = p => p ? kycOne(String(p)) : kycList();
/* v8.6 Settings: the admin changes their own login email and password (server asks the password + Fund Password) */
if (V.settings){ const s0 = V.settings; V.settings = (...x) => {
  const s = s0(...x); if (!window.Cloud || !Cloud.on) return s;
  s.html += card(secH(I("shield", 18), "Your admin login"),
    `<p class="a2-hint">Only you can change these. Every change asks your Fund Password.</p>` +
    fld("New email", "a4em", "", {type: "email", max: 120, ph: "new@email.com"}) + fld("Current password", "a4ep", "", {type: "password", max: 128, ph: "To confirm the email change"}) +
    `<button class="a2-b" id="a4es">Change email</button>` +
    fld("Current password", "a4po", "", {type: "password", max: 128, ph: "Current password"}) + fld("New password", "a4pn", "", {type: "password", max: 128, ph: "Letters, numbers and a symbol"}) +
    `<button class="a2-b" id="a4ps">Change password</button>`);
  const m = s.mount; s.mount = r => { if (m) m(r);
    const q = k => r.querySelector(k), v = k => (q(k) || {}).value || "";
    const run = async (b, fn) => { b.disabled = true; try { await fn(); } catch (e) { if (!e.cancel) toast(e.message || "Could not save", "bad"); } b.disabled = false; };
    q("#a4es") && (q("#a4es").onclick = e => run(e.target, async () => {
      const em = v("#a4em").trim().toLowerCase(); if (window.EMAIL_OK && !EMAIL_OK(em)) throw new Error("Enter a valid email address");
      await Cloud.call("auth/email", {email: em, pass: v("#a4ep")}); toast("Email changed. Use it at your next sign in.", "ok"); q("#a4em").value = q("#a4ep").value = ""; }));
    q("#a4ps") && (q("#a4ps").onclick = e => run(e.target, async () => {
      const pe = window.PASS_ERR && PASS_ERR(v("#a4pn")); if (pe) throw new Error(pe);
      await Cloud.call("auth/password", {old: v("#a4po"), pass: v("#a4pn")}); toast("Password changed", "ok"); q("#a4po").value = q("#a4pn").value = ""; }));
  };
  return s;
}; }
V.support = p => /^\d{4}$/.test(String(p || "")) ? supChat(String(p)) : supList();
/* floating support button for admins on every page (app and admin), with the unread count */
(function fab(){
  if (!window.Cloud || !Cloud.on) return;
  let el = null, n = 0;
  const show = () => {
    const adm = (() => { try { return Auth.isAdmin(); } catch { return false; } })();
    if (!el){ el = document.createElement("a"); el.className = "sp-fab"; el.href = "#/admin/support"; el.setAttribute("aria-label", "Support inbox"); document.body.appendChild(el); }
    el.innerHTML = I("headset", 22) + (n ? `<i>${n > 99 ? "99+" : n}</i>` : "");
    el.hidden = !adm || /^#\/admin\/support/.test(location.hash) || /^#\/(login|register|landing)/.test(location.hash);
  };
  const poll = async () => { try { if (Auth.isAdmin() && !document.hidden){ n = (await Cloud.call("admin/support/unread", {})).n || 0; } } catch {} show(); };
  window.addEventListener("hashchange", show); setInterval(poll, 60000); setTimeout(poll, 1500);
})();
})();
