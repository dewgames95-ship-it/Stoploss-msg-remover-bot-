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
function shrink(dataUrl){
  return new Promise(res => { const im = new Image(); im.onload = () => { try { const k = Math.min(1, 1200 / (im.naturalWidth || 1)), w = Math.max(1, Math.round(im.naturalWidth * k)), h = Math.max(1, Math.round(im.naturalHeight * k));
    const c = document.createElement("canvas"); c.width = w; c.height = h; const g = c.getContext("2d"); g.fillStyle = "#000"; g.fillRect(0, 0, w, h); g.drawImage(im, 0, 0, w, h); res(c.toDataURL("image/jpeg", .85)); } catch { res(dataUrl); } };
    im.onerror = () => res(""); im.src = dataUrl; });
}
V.banners = sub => {
  const secs = BN.SECS, cur = secs.find(s => s.id === sub) || secs[0];
  const list = BN.items(cur.id), custom = BN.isCustom(cur.id);
  const thumb = it => { if (it.b != null){ const d = BN.DEF[cur.id][it.b] || ["Banner"]; const bg = d[3] ? `linear-gradient(135deg,${d[3][0]},${d[3][1]})` : "linear-gradient(135deg,#2B3445,#1A2130)"; return `<span class="a4-th2" style="background:${bg}"><span>${esc(d[0])}</span></span>`; }
    const bg = Array.isArray(it.bg) ? `linear-gradient(135deg,${esc(it.bg[0])},${esc(it.bg[1])})` : ""; return `<span class="a4-th2" ${bg ? `style="background:${bg}"` : ""}>${it.img && BN.safeImg(it.img) ? `<img src="${esc(it.img)}" alt="">` : ""}${it.t && !it.img ? `<span>${esc(it.t)}</span>` : ""}</span>`; };
  const meta = it => it.b != null ? {t: (BN.DEF[cur.id][it.b] || [""])[0], s: "Original slide"} : {t: it.t || "(image only)", s: [it.s, it.link].filter(Boolean).join(" · ") || "No link"};
  const row = (it, i) => { const m = meta(it); return `<div class="a4-bn" data-bi="${i}">${thumb(it)}<div class="a4-m"><b>${esc(m.t)}</b><small>${esc(m.s)}</small></div>
    <button class="a4-ib" data-mv="-1" ${i === 0 ? "disabled" : ""} aria-label="Move up">${I("arrowup", 16)}</button><button class="a4-ib" data-mv="1" ${i === list.length - 1 ? "disabled" : ""} aria-label="Move down">${I("arrowdn", 16)}</button>
    <button class="a4-ib" data-ed aria-label="Edit">${I("edit", 16)}</button><button class="a4-ib dng" data-del aria-label="Delete">${I("trash", 16)}</button></div>`; };
  const html = card(secH(I("image", 18), "Banners", "banners"),
    `<div class="a4-secs" role="tablist">${secs.map(s => `<button type="button" role="tab" class="${s.id === cur.id ? "on" : ""}" data-sec="${s.id}" aria-selected="${s.id === cur.id}">${esc(s.n)}<em>${BN.items(s.id).length}</em></button>`).join("")}</div>
    <div class="a4-ratio">${I("image", 16)}<span>Recommended ${cur.rec}, ${cur.px} px. Any image is cropped to fill the rounded card.</span></div>
    <div class="a2-kv"><span>Status</span><b>${custom ? pill("Edited", "blue") : pill("Original slides", "ok")}</b></div>
    ${list.length ? `<div>${list.map(row).join("")}</div>` : `<p class="a4-hint">${cur.anchor ? `No banners on ${esc(cur.n)} yet. Add one and a carousel appears on that page.` : "All banners removed: this section shows no carousel."}</p>`}
    <div class="a2-btns"><button class="a2-b pri" data-add>${I("plus", 16)} Add banner</button>${custom ? `<button class="a2-b" data-rst>Restore original slides</button>` : ""}<a class="a2-b" href="#/${cur.r}" data-toappv>Open ${esc(cur.n)}</a></div>`, "s3");
  return {title: "Banners", noMode: true, layout: "c1", html, mount(r){
    const go = id => { location.hash = "#/admin/banners/" + id; };
    r.querySelectorAll("[data-sec]").forEach(b => b.onclick = () => go(b.dataset.sec));
    const commit = (l, msg) => { if (!BN.save(cur.id, l)) return toast("Storage is full: use smaller images or image URLs", "bad"); toast(msg, "ok"); App.route(); };
    r.querySelectorAll("[data-bi]").forEach(el => { const i = +el.dataset.bi;
      el.querySelectorAll("[data-mv]").forEach(b => b.onclick = () => { const l = list.slice(), j = i + +b.dataset.mv; if (j < 0 || j >= l.length) return; [l[i], l[j]] = [l[j], l[i]]; commit(l, "Order saved"); });
      el.querySelector("[data-del]").onclick = () => X.confirmSheet("Delete this banner?", "", "It is removed from the carousel for all users. Restore original slides brings the built-in ones back.", "Delete", "dng", () => { const l = list.slice(); l.splice(i, 1); commit(l, "Banner deleted"); });
      el.querySelector("[data-ed]").onclick = () => editor(i);
    });
    r.querySelector("[data-add]").onclick = () => editor(-1);
    const rs = r.querySelector("[data-rst]"); if (rs) rs.onclick = () => X.confirmSheet("Restore original slides?", "", "Your banners for this section are removed and the original slides come back.", "Restore", "pri", () => { BN.reset(cur.id); toast("Original slides restored", "ok"); App.route(); });
    const ta = r.querySelector("[data-toappv]"); if (ta) ta.onclick = e => { e.preventDefault(); try { localStorage.setItem("nt_adminmode", "app"); } catch {} location.hash = "#/" + cur.r; };
    function editor(i){
      const src = i >= 0 ? list[i] : null, d = src && src.b != null ? BN.DEF[cur.id][src.b] || [] : null;
      const st = src && src.b == null ? Object.assign({}, src) : {id: "c" + Date.now().toString(36), t: d ? d[0] : "", s: d ? d[1] : "", link: d ? d[2] || "" : "", img: "", bg: d && d[3] ? d[3].slice() : BN.BGS[0].slice()};
      U.sheet(i >= 0 ? "Edit banner" : "Add banner", `<div class="a2-sh">
        <div class="a4-ratio">${I("image", 16)}<span>${esc(cur.n)}: recommended ${cur.rec} (${cur.px} px). Any image auto-fits the rounded card.</span></div>
        <div class="a4-pv" id="a4pv" style="--bnx-h:${Math.round(320 / cur.ar)}px"></div>
        ${d ? `<p class="a4-hint">Saving replaces the original artwork of this slide with your text, background and image.</p>` : ""}
        ${field("Title", "a4bt", st.t, {type: "text", max: 80, ph: "e.g. Trade gold with 1:1000"})}${field("Subtitle", "a4bs", st.s, {type: "text", max: 140, ph: "Optional short line"})}
        ${field("Link", "a4bl", st.link, {type: "text", max: 300, ph: "#/futures or https://..."})}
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
          q("#a4be").textContent = ""; const raw = await readFile(f).catch(() => ""); const sm = raw ? await shrink(raw) : ""; if (!sm || !BN.safeImg(sm)) return q("#a4be").textContent = "This image could not be read."; st.img = sm; q("#a4bu").value = ""; paint(); };
        el.querySelectorAll("[data-bg]").forEach(b => b.onclick = () => { st.bg = BN.BGS[+b.dataset.bg].slice(); paint(); });
        q("#a4bsv").onclick = () => {
          st.t = q("#a4bt").value.trim(); st.s = q("#a4bs").value.trim(); st.link = q("#a4bl").value.trim();
          const er = q("#a4be");
          if (!st.t && !st.s && !st.img) return er.textContent = "Add a title or an image.";
          if (st.link && !BN.safeLink(st.link)) return er.textContent = "Link must start with #/ (a page in the app) or https://";
          const uv = q("#a4bu").value.trim(); if (uv && !BN.safeImg(uv)) return er.textContent = "Image URL must start with https://";
          const it = {id: st.id, t: st.t, s: st.s, link: st.link, img: st.img || "", bg: st.bg};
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
const {V, I, esc, card, secH, empty, pill, TIPS} = X;
const {toast} = U;
const fdt = t => { try { return new Date(t).toLocaleString(undefined, {day: "numeric", month: "short", hour: "2-digit", minute: "2-digit"}); } catch { return ""; } };
TIPS.logs = ["Logs", "<p><b>Admin changes</b>: every change made from the admin panel (who, what, when, from which IP). Passwords, keys and seeds are never written here, only ***.</p><p><b>App errors</b>: errors users' apps hit, with how many times and the page. Use them to find bugs before users report them.</p><p><b>Logins</b>: sign-ins, sign-ups, password and Fund Password changes of every account, with IP, country flag and city.</p><p>Errors are kept 30 days, logins 180 days, admin changes 1 year.</p>"];
const TABS = [["audit", "Admin changes"], ["err", "App errors"], ["logins", "Logins"]];
const short = s => { s = String(s || ""); return s.length > 160 ? s.slice(0, 160) + "…" : s; };
const rowOf = (k, x) => k === "err"
  ? `<div class="a4-ref"><div class="a4-m"><b>${esc(short(x.msg))}</b><small>${esc(x.src || "")} · ${esc(x.page || "")} · v${esc(x.ver || "?")} · ${x.n}× · last ${esc(fdt(x.t))}</small></div></div>`
  : k === "logins"
  ? `<div class="a4-ref"><div class="a4-m"><b>${esc(x.email || x.uid)}</b><small>${esc((window.SEC_KIND || {})[x.kind] || x.kind)} · ${window.FLAG_OF ? FLAG_OF(x.cc) : ""} ${esc(window.PLACE_OF ? PLACE_OF(x) : x.cc || "")} · <span style="user-select:all">${esc(x.ip || "")}</span> · ${esc(fdt(x.t))}</small></div></div>`
  : `<div class="a4-ref"><div class="a4-m"><b>${esc(x.path)}</b> ${pill(x.email || x.uid)}<small style="word-break:break-all">${esc(short(x.info))} · ${esc(x.ip || "")} · ${esc(fdt(x.t))}</small></div></div>`;
V.logs = () => ({title: "Logs", noMode: true, layout: "c2",
  html: card(secH(I("inbox", 18), "Logs", "logs"), `<div class="chips" id="lgT" role="tablist">${TABS.map(([k, n], i) => `<button type="button" role="tab" data-k="${k}" class="${i ? "" : "on"}">${n}</button>`).join("")}</div><div id="lgL" style="margin-top:10px"><p class="a2-hint">Loading…</p></div><div class="a2-btns" id="lgB" hidden><button class="a2-b" id="lgC">Clear app errors</button></div>`, "s2"),
  mount(r){
    const L = r.querySelector("#lgL"), B = r.querySelector("#lgB"); let cur = "audit";
    const load = async () => { L.innerHTML = `<p class="a2-hint">Loading…</p>`; B.hidden = cur !== "err";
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
  p.html += `<section class="a2-card s2"><div id="u2fa"><p class="a2-hint">Loading security…</p></div></section><section class="a2-card s2"><div id="ulog"><p class="a2-hint">Loading login history…</p></div></section>`;
  const m = p.mount;
  p.mount = function(r){ const out = m && m.apply(this, arguments); const box = r.querySelector("#u2fa"), lg = r.querySelector("#ulog"); if (!box) return out;
    const draw = j => {
      box.innerHTML = `${secH(I("key", 18), "Security and withdrawals")}
        <div class="a4-ref"><div class="a4-m"><b>Fund Password</b><small>${j.fp ? "Set" : "Not set"}</small></div></div>
        <div class="a4-ref"><div class="a4-m"><b>Backup keys</b><small>${j.rec ? "Created" : "Not created"}</small></div></div>
        ${j.wdLock ? `<p class="a2-hint">Withdrawals paused until ${esc(fdt(j.wdLock))} (security change)</p>` : ""}
        ${tg("uwS", j.stop, "Stop withdrawals", "The user sees your message when they tap Withdraw")}
        <label class="a2-f"><span>Message shown to the user</span><input id="uwM" type="text" maxlength="300" autocomplete="off" placeholder="Withdrawals are not available on your account right now. Please contact support." value="${esc(j.msg || "")}"></label>
        ${fld("Max per withdrawal (USDT, 0 = no limit)", "uwR", j.maxReq || 0, {min: 0, step: "0.01"})}
        ${fld("Max per 24 hours (USDT, 0 = no limit)", "uwD", j.maxDay || 0, {min: 0, step: "0.01"})}
        <p class="a2-hint">Withdrawn in the last 24 hours: ${(+j.usedDay || 0).toFixed(2)} USDT</p>
        <div class="a2-btns"><button class="a2-b" id="uwSave">Save withdrawal settings</button>${j.fp ? `<button class="a2-b" id="uwFp">Reset Fund Password</button>` : ""}</div>`;
      box.querySelector("#uwSave").onclick = async () => { try { draw(await Cloud.call("admin/wdctl", {uid: id, set: {stop: box.querySelector("#uwS").checked, msg: box.querySelector("#uwM").value.trim(), maxReq: +box.querySelector("#uwR").value || 0, maxDay: +box.querySelector("#uwD").value || 0}})); toast("Withdrawal settings saved", "ok"); } catch (e){ if (!e.cancel) toast(e.message, "bad"); } };
      const f = box.querySelector("#uwFp"); if (f) f.onclick = () => X.confirmSheet("Reset Fund Password?", "", "Only when you checked it is really the user. They set a new one on their next withdrawal. Withdrawals are paused for 24 hours.", "Reset", "dng", async () => { try { draw(await Cloud.call("admin/wdctl", {uid: id, resetFp: true})); toast("Fund Password reset", "ok"); } catch (e){ if (!e.cancel) toast(e.message, "bad"); } });
    };
    Cloud.call("admin/wdctl", {uid: id}).then(draw).catch(e => { box.innerHTML = `<p class="a2-hint">${esc(e.message || "Could not load")}</p>`; });
    Cloud.call("admin/userlog", {uid: id}).then(j => { lg.innerHTML = secH(I("history", 18), "Login history") + (j.list.length ? j.list.map(x => window.LOGIN_ROW ? LOGIN_ROW(x) : "").join("") : empty("No logins yet.")); }).catch(e => { lg.innerHTML = `<p class="a2-hint">${esc(e.message || "Could not load")}</p>`; });
    return out; };
  return p;
};
})();
