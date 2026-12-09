/* ===== v9.4 admin part 13 (admin-only bundle): VIP Plans (replaces the Earn tab in Admin -> Trading)
   Plans live in nt_admin.vip = {enabled, plans:[{id,tier,name,bio,days,rate,fee,min,max,banner,logo,color,popular,tag,perks,on,order}]}.
   Saved with A.saveAdmin (owner Fund Password prompt appears there). Live stats from the server route admin/vip/list. */
(function(){
const reg = fn => { if (typeof window.onAdmin === "function") window.onAdmin(fn); else if (window.Admin2) fn(window.Admin2); };
reg(X => {
if (!X || !window.U) return;
const {A, I, P, esc, n2, tstr, dstr, card, secH, kpi, field, tog} = X;
const {toast} = U;
const CLD = () => !!(window.Cloud && Cloud.on && Cloud.call);
if (P) P.upload = P.upload || '<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>';
const PERKS = ["Daily profit to Funding", "Principal back at the end", "Priority support", "Personal manager"];
const DEF = [
  {id: "p1", tier: "VIP 1", fee: 30, banner: "assets/vip/banner1.svg", logo: "assets/vip/logo1.svg", name: "Beginner", days: 90, rate: 0.010, min: 10, max: 100, color: "#0EA5E9", popular: false, tag: "", perks: PERKS.slice(0, 2)},
  {id: "p2", tier: "VIP 2", fee: 20, banner: "assets/vip/banner2.svg", logo: "assets/vip/logo2.svg", name: "Starter", days: 60, rate: 0.011, min: 100, max: 1000, color: "#16A363", popular: false, tag: "", perks: PERKS.slice(0, 2)},
  {id: "p3", tier: "VIP 3", fee: 15, banner: "assets/vip/banner3.svg", logo: "assets/vip/logo3.svg", name: "Pro", days: 45, rate: 0.012, min: 1000, max: 5000, color: "#1F5CFF", popular: true, tag: "Popular", perks: PERKS.slice(0, 3)},
  {id: "p4", tier: "VIP 4", fee: 10, banner: "assets/vip/banner4.svg", logo: "assets/vip/logo4.svg", name: "Expert", days: 30, rate: 0.013, min: 5000, max: 15000, color: "#7C3AED", popular: false, tag: "", perks: PERKS.slice(0, 3)},
  {id: "p5", tier: "VIP 5", fee: 5, banner: "assets/vip/banner5.svg", logo: "assets/vip/logo5.svg", name: "Elite", days: 20, rate: 0.015, min: 15000, max: 30000, color: "#D99A0B", popular: false, tag: "Best rate", perks: PERKS}
].map((p, i) => ({bio: "Stake USDT and earn a small daily profit, paid to your Funding wallet.", fee: 10, banner: "", logo: "", on: true, order: i + 1, ...p}));

const okUrl = u => { u = String(u || "").trim(); return /^https:\/\/[^\s"'<>]+$/i.test(u) || /^\/?(media|assets)\/[^\s"'<>]+$/.test(u) ? u.slice(0, 500) : ""; };
const num = (v, d) => { v = +v; return isFinite(v) ? v : d; };
const normTr = t => {
  const o = {}; if (!t || typeof t !== "object") return o;
  Object.keys(t).filter(k => /^[A-Za-z-]{2,6}$/.test(k) && k !== "en").slice(0, 20).forEach(k => {
    const x = t[k]; if (!x || typeof x !== "object") return; const r = {};
    [["tier", 16], ["name", 40], ["bio", 300], ["tag", 20]].forEach(([f, n]) => { const v = String(x[f] || "").trim().slice(0, n); if (v) r[f] = v; });
    const pk = (Array.isArray(x.perks) ? x.perks : []).map(v => String(v).trim().slice(0, 60)).filter(Boolean).slice(0, 6); if (pk.length) r.perks = pk;
    ["banner", "logo"].forEach(f => { const v = okUrl(x[f]); if (v) r[f] = v; });
    if (Object.keys(r).length) o[k] = r; });
  return o;
};
const norm = (p, i) => {
  p = p && typeof p === "object" ? p : {};
  const min = Math.max(0.01, num(p.min, 10));
  return {id: /^[a-z0-9_-]{1,24}$/.test(p.id) ? p.id : "p" + (i + 1), tier: String(p.tier || "").slice(0, 16), name: String(p.name || "Plan").slice(0, 40), bio: String(p.bio || "").slice(0, 300),
    days: Math.min(3650, Math.max(1, Math.round(num(p.days, 30)))), rate: Math.min(5, Math.max(0, num(p.rate, 0.01))), fee: Math.min(100, Math.max(0, num(p.fee, 10))), feeLabel: String(p.feeLabel || "").trim().slice(0, 30) || "Profit share",
    min, max: Math.max(min, num(p.max, min)), banner: okUrl(p.banner), logo: okUrl(p.logo), color: /^#[0-9a-f]{6}$/i.test(p.color) ? p.color : "#1F5CFF",
    popular: !!p.popular, tag: String(p.tag || "").slice(0, 20), perks: (Array.isArray(p.perks) ? p.perks : []).map(x => String(x).trim().slice(0, 60)).filter(Boolean).slice(0, 6), on: p.on !== false, order: num(p.order, i + 1), tr: normTr(p.tr)};
};
const saved = () => { const v = (A.adminSettings() || {}).vip; return {enabled: !v || v.enabled !== false, plans: (v && Array.isArray(v.plans) ? v.plans : DEF).map(norm).sort((a, b) => a.order - b.order)}; };
let D = null, DIRTY = false;
const draft = () => { if (!D || !DIRTY) D = saved(); return D; };
const usd = v => (+v).toLocaleString("en-US", {maximumFractionDigits: 2});
const pct = v => (+(+v).toFixed(3)).toString() + "%";
const crown = '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3 7l4.5 4L12 4l4.5 7L21 7l-2 11H5z"/></svg>';
const logoHtml = p => p.logo ? `<span class="a13-lg"><img src="${esc(p.logo)}" alt="" data-oe="rm"></span>` : `<span class="a13-lg" style="color:${esc(p.color)};background:color-mix(in srgb,${esc(p.color)} 16%,transparent)">${crown}</span>`;

const css = document.getElementById("a13-css") || Object.assign(document.createElement("style"), {id: "a13-css"});
css.textContent = `.a13-lb{display:flex;gap:6px;flex-wrap:wrap;margin:0 0 10px}.a13-lb .ch{display:inline-flex;align-items:center;gap:5px;height:30px;border-radius:999px;border:1px solid var(--line);background:var(--input);color:var(--text);font:inherit;font-size:12px;padding:0 9px;cursor:pointer;white-space:nowrap}.a13-lb .ch.on{border-color:#1F5CFF;box-shadow:0 0 0 2px rgba(31,92,255,.25)}.a13-lb .ch img{width:16px;height:12px;border-radius:2px;object-fit:cover}.a13-lb .ch svg{color:#1F5CFF}.a13-lb .ch .x{margin-left:2px;color:var(--muted);font-size:14px;line-height:1;padding:0 2px}.a13-lp{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:6px;margin:0 0 12px;padding:8px;border:1px solid var(--line);border-radius:12px}.a13-lp[hidden]{display:none}.a13-lp .ch{justify-content:flex-start}.a13-lp .ch[disabled]{opacity:.45}.a13-row .a2-b{font-size:12px;padding:5px 9px;white-space:nowrap;min-width:0}.a13-row{display:flex;align-items:center;gap:10px;padding:10px 0;border-top:1px solid var(--line);flex-wrap:wrap}.a13-row:first-child{border-top:0}
.a13-row.off{opacity:.55}
.a13-lg{flex:none;width:40px;height:40px;border-radius:50%;display:grid;place-items:center;overflow:hidden;background:var(--input)}.a13-lg img{width:100%;height:100%;object-fit:cover}
.a13-m{flex:1 1 150px;min-width:0}.a13-m b{display:block;font-size:14px}.a13-m small{display:block;color:var(--muted);font-size:12px;margin-top:2px}
.a13-m small i{font-style:normal;font-size:11px;font-weight:700;color:#fff;border-radius:9px;padding:1px 7px;margin-left:6px}
.a13-ac{display:flex;gap:6px;align-items:center;flex-wrap:wrap}.a13-ac .a2-b{width:auto;margin:0;padding:0 11px;height:34px;font-size:12.5px}
.a13-ac .a2-b.sq{padding:0;width:34px}
.a13-bar{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px;align-items:center}.a13-bar .a2-b{width:auto;margin:0;flex:1 1 140px}
.a13-dirty{font-size:12px;color:#F5A524;margin:8px 0 0}
.a13-pv{position:relative;border:1.5px solid var(--line);border-radius:16px;overflow:hidden;background:var(--card,var(--input));margin:0 0 12px}
.a13-pv.top{border-color:var(--c);box-shadow:0 0 0 3px color-mix(in srgb,var(--c) 22%,transparent)}
.a13-pv .bn{aspect-ratio:16/5;background:color-mix(in srgb,var(--c) 14%,transparent);overflow:hidden}.a13-pv .bn img{width:100%;height:100%;object-fit:cover;display:block}
.a13-pv .hd{display:flex;gap:10px;align-items:center;padding:12px 12px 4px}.a13-pv .hd small{display:block;color:var(--muted);font-size:11px}.a13-pv .hd h4{margin:0;font-size:16px}
.a13-pv .bi{padding:0 12px;font-size:12.5px;color:var(--text-2);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;min-height:18px}
.a13-pv .st{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;padding:10px 12px;font-size:11px;color:var(--muted)}.a13-pv .st b{display:block;color:var(--text);font-size:13px;margin-top:2px}.a13-pv .st b.big{color:var(--c);font-size:16px}
.a13-pv .tg{position:absolute;top:8px;right:8px;background:var(--c);color:#fff;border-radius:999px;font-size:11px;font-weight:700;padding:3px 10px}
.a13-pv .rg{padding:0 12px 12px;font-size:12px;color:var(--text-2)}
.a13-up{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:4px 0 10px}.a13-up .a2-b{width:auto;margin:0;height:34px;padding:0 12px;font-size:12.5px}
.a13-up .a13-lg{width:34px;height:34px}.a13-in{position:absolute;width:1px;height:1px;opacity:0;pointer-events:none}
.a13-ta{width:100%;min-height:74px;border-radius:12px;border:1px solid var(--line);background:var(--input);color:var(--text);font:inherit;font-size:13px;padding:10px;resize:vertical;box-sizing:border-box}
.a13-cn{float:right;font-size:11px;color:var(--muted)}.a13-col{width:100%;height:42px;border-radius:10px;border:1px solid var(--line);background:var(--input);padding:3px}
.a13-sc{overflow-x:auto}.a13-flt{display:flex;gap:8px;flex-wrap:wrap;margin:10px 0}.a13-flt input,.a13-flt select{height:38px;border-radius:10px;border:1px solid var(--line);background:var(--input);color:var(--text);font:inherit;font-size:13px;padding:0 10px;flex:1 1 140px;min-width:0}`;
if (!css.parentNode) document.head.appendChild(css);

/* ---------- image upload (start -> part -> done), images up to 2 MB ---------- */
function sendPart(key, up, blob){
  return new Promise((res, rej) => {
    const x = new XMLHttpRequest();
    x.open("POST", "/api/admin/media/part?key=" + encodeURIComponent(key) + "&up=" + encodeURIComponent(up) + "&n=1");
    x.withCredentials = true; x.setRequestHeader("content-type", "application/octet-stream");
    try { const t = Cloud.token && Cloud.token(); if (t) x.setRequestHeader("authorization", "Bearer " + t); } catch {}
    x.onerror = () => rej(new Error("Network error"));
    x.onload = () => { let j = {}; try { j = JSON.parse(x.responseText); } catch {} x.status >= 200 && x.status < 300 && j.etag ? res(j.etag) : rej(new Error(j.error || "Upload failed (" + x.status + ")")); };
    x.send(blob);
  });
}
async function uploadImg(file){
  if (!CLD()) throw new Error("Upload needs the server. Paste an image URL instead.");
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error("Use a PNG, JPG or WebP image");
  if (file.size > 2 * 1024 * 1024) throw new Error("Image is too big (max 2 MB)");
  const st = await Cloud.call("admin/media/start", {name: file.name || "image", type: file.type, size: file.size});
  const etag = await sendPart(st.key, st.up, file);
  const d = await Cloud.call("admin/media/done", {key: st.key, up: st.up, parts: [{n: 1, etag}]});
  return d.url;
}

/* ---------- preview card ---------- */
const cardHtml = p => {
  const tot = p.rate * p.days, tagT = p.tag || (p.popular ? "Popular" : "");
  return `<div class="a13-pv ${p.popular ? "top" : ""}" style="--c:${esc(p.color)}">${p.banner ? `<div class="bn"><img src="${esc(p.banner)}" alt="" loading="lazy" data-oe="rm"></div>` : ""}${tagT && (p.popular || p.tag) ? `<span class="tg">${esc(tagT)}</span>` : ""}
<div class="hd">${logoHtml(p)}<div><small>${esc(p.tier)}</small><h4>${esc(p.name)}</h4></div></div><div class="bi">${esc(p.bio)}</div>
<div class="st"><div>Daily<b class="big">${pct(p.rate)}</b></div><div>Duration<b>${p.days}d</b></div><div>Total est.<b>${pct(tot)}</b></div><div>Fee<b>${pct(p.fee)}</b></div></div>
<div class="rg">${usd(p.min)} to ${usd(p.max)} USDT${p.perks.length ? " · " + esc(p.perks.join(" · ")) : ""}</div></div>`;
};

/* ---------- editor sheet ---------- */
function editor(plan, isNew, done){
  const p = {...plan, perks: plan.perks.slice()};
  const html = `<div class="a2-sh"><div class="a13-lb" id="a13lb"></div><div class="a13-lp" id="a13lp" hidden></div><div id="a13pv"></div>
    <div class="a2-g2">${field("Tier label", "a13t", p.tier, {type: "text", max: 16})}${field("Name (header)", "a13n", p.name, {type: "text", max: 40})}</div>
    <div class="a2-lbl">Description <span class="a13-cn" id="a13bc"></span></div><textarea class="a13-ta" id="a13b" maxlength="300"></textarea>
    <div data-en><div class="a2-g3">${field("Days", "a13d", p.days, {min: 1, step: 1})}${field("Daily %", "a13r", p.rate, {min: 0, step: "any"})}${field("Profit share %", "a13f", p.fee, {min: 0, step: "any"})}</div>
    ${field("Profit share label (shown to users)", "a13fl", p.feeLabel, {type: "text", max: 30, ph: "Profit share"})}
    <div class="a2-g2">${field("Min (USDT)", "a13mn", p.min, {min: 0, step: "any"})}${field("Max (USDT)", "a13mx", p.max, {min: 0, step: "any"})}</div>
    <div class="a2-lbl">Colour</div><input type="color" class="a13-col" id="a13c" value="${esc(p.color)}" aria-label="Plan colour">
    ${tog("a13p", p.popular, "Popular", "Highlight in the plan colour with a tag")}</div>
    ${field("Tag text", "a13g", p.tag, {type: "text", max: 20, ph: "Popular, Best rate"})}
    <div class="a2-lbl">Perks (one per line, up to 6) <span class="a13-cn" id="a13pc"></span></div><textarea class="a13-ta" id="a13pk"></textarea>
    <div class="a2-lbl">Banner image (top of the card)</div><div class="a13-up"><button type="button" class="a2-b" data-up="banner">${I("upload", 14)} Upload</button><button type="button" class="a2-b" data-rm="banner">Remove</button></div>
    ${field("Banner URL (https or /media/...)", "a13bu", p.banner, {type: "text", max: 500})}
    <div class="a2-lbl">Logo (round, default is a crown)</div><div class="a13-up"><button type="button" class="a2-b" data-up="logo">${I("upload", 14)} Upload</button><button type="button" class="a2-b" data-rm="logo">Remove</button></div>
    ${field("Logo URL (https or /media/...)", "a13lu", p.logo, {type: "text", max: 500})}
    <button class="a2-b pri" id="a13ok">${isNew ? "Add plan" : "Apply changes"}</button></div>`;
  U.sheet(isNew ? "Add plan" : "Edit plan", html, el => {
    const q = s => el.querySelector(s);
    const m = {...p, tr: JSON.parse(JSON.stringify(p.tr || {}))}; let cur = "en";
    const LG = (window.I18N && I18N.LANGS || []).filter(l => l[0] !== "en");
    const lgn = c => (LG.find(l => l[0] === c) || [c, "us", c]);
    const fl = c => `<img src="assets/flags/l/${esc(lgn(c)[1])}.svg" alt="" data-oe="rm">`;
    const tick = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>';
    const F = ["tier", "name", "bio", "tag", "perks", "banner", "logo"];
    const ids = {tier: "#a13t", name: "#a13n", bio: "#a13b", tag: "#a13g", perks: "#a13pk", banner: "#a13bu", logo: "#a13lu"};
    const src = () => cur === "en" ? m : (m.tr[cur] || {});
    const load = () => { const s = src(), en = cur === "en";
      F.forEach(f => { const e = q(ids[f]), v = s[f] == null ? "" : s[f]; e.value = f === "perks" ? (v || []).join("\n") : v; if (!en) { const b = m[f]; e.placeholder = (f === "perks" ? (b || []).join(", ") : b || "") + " (English)"; } else e.placeholder = e.dataset.ph0 || ""; });
      el.querySelectorAll("[data-en]").forEach(x => x.hidden = !en); };
    const flush = () => { const o = {};
      F.forEach(f => { const v = q(ids[f]).value; o[f] = f === "perks" ? v.split("\n").map(x => x.trim()).filter(Boolean) : v.trim(); });
      if (cur === "en") Object.assign(m, o); else { const r = {}; F.forEach(f => { if (f === "perks" ? o[f].length : o[f]) r[f] = o[f]; }); if (Object.keys(r).length) m.tr[cur] = r; else delete m.tr[cur]; } };
    const bar = () => { const keys = Object.keys(m.tr);
      q("#a13lb").innerHTML = `<button type="button" class="ch ${cur === "en" ? "on" : ""}" data-lg="en">${I18N && I18N.flag ? '<img src="assets/flags/l/us.svg" alt="" data-oe="rm">' : ""}English</button>` + keys.map(c => `<span class="ch ${cur === c ? "on" : ""}" data-lg="${esc(c)}">${fl(c)}${esc(lgn(c)[3] || lgn(c)[2])}${tick}<span class="x" data-lx="${esc(c)}" title="Remove">&times;</span></span>`).join("") + `<button type="button" class="ch" id="a13la">+ Add language</button>`;
      q("#a13lp").innerHTML = LG.map(l => `<button type="button" class="ch" data-add="${esc(l[0])}" ${m.tr[l[0]] ? "disabled" : ""}>${fl(l[0])}${esc(l[3])}</button>`).join(""); };
    const go = c => { flush(); cur = c; load(); bar(); q("#a13lp").hidden = true; pv(); };
    el.addEventListener("click", e => {
      const x = e.target.closest("[data-lx]"), a = e.target.closest("[data-add]"), g = e.target.closest("[data-lg]");
      if (x) { e.stopPropagation(); const c = x.dataset.lx;
        flush(); delete m.tr[c]; if (cur === c) cur = "en"; load(); bar(); pv(); return; }
      if (a) { flush(); m.tr[a.dataset.add] = m.tr[a.dataset.add] || {}; cur = a.dataset.add; load(); bar(); q("#a13lp").hidden = true; pv(); return; }
      if (g) return go(g.dataset.lg);
      if (e.target.closest("#a13la")) q("#a13lp").hidden = !q("#a13lp").hidden; });
    q("#a13b").value = p.bio; q("#a13pk").value = p.perks.join("\n");
    ["#a13t", "#a13n", "#a13g", "#a13bu", "#a13lu"].forEach(i => { q(i).dataset.ph0 = q(i).placeholder || ""; });
    const read = () => { flush(); return norm({...m, days: q("#a13d").value, rate: q("#a13r").value, fee: q("#a13f").value, feeLabel: q("#a13fl").value,
      min: q("#a13mn").value, max: q("#a13mx").value, color: q("#a13c").value, popular: q("#a13p").checked}, 0); };
    const pv = () => { const v = read(), t = cur === "en" ? {} : (v.tr[cur] || {}); q("#a13pv").innerHTML = cardHtml({...v, ...t}); q("#a13bc").textContent = q("#a13b").value.length + " / 300"; q("#a13pc").textContent = q("#a13pk").value.split("\n").filter(x => x.trim()).length + " / 6"; };
    el.addEventListener("input", pv); el.addEventListener("change", pv); pv();
    el.querySelectorAll("[data-rm]").forEach(b => b.onclick = () => { q(b.dataset.rm === "banner" ? "#a13bu" : "#a13lu").value = ""; pv(); });
    el.querySelectorAll("[data-up]").forEach(b => b.onclick = () => {
      const i = document.createElement("input"); i.type = "file"; i.accept = "image/png,image/jpeg,image/webp"; i.className = "a13-in"; document.body.appendChild(i);
      i.onchange = async () => { const f = i.files[0]; i.remove(); if (!f) return; b.disabled = true; const t0 = b.textContent; b.textContent = "Uploading...";
        try { const u = await uploadImg(f); q(b.dataset.up === "banner" ? "#a13bu" : "#a13lu").value = u; pv(); toast("Image uploaded", "ok"); } catch (e) { toast(e.message || "Upload failed", "bad"); }
        b.disabled = false; b.textContent = t0; };
      i.click(); setTimeout(() => { if (!i.files.length) i.remove(); }, 120000); });
    q("#a13ok").onclick = () => {
      const days = +q("#a13d").value, rate = +q("#a13r").value, fee = +q("#a13f").value, mn = +q("#a13mn").value, mx = +q("#a13mx").value;
      flush(); if (!String(m.name || "").trim()) return toast("Enter the English plan name", "bad");
      if (!(Number.isInteger(days) && days >= 1 && days <= 3650)) return toast("Days must be a whole number 1 to 3650", "bad");
      if (!(rate >= 0 && rate <= 5)) return toast("Daily % must be 0 to 5", "bad");
      if (!(fee >= 0 && fee <= 100)) return toast("Profit share % must be 0 to 100", "bad");
      if (!(mn > 0)) return toast("Min must be above 0", "bad");
      if (!(mx >= mn)) return toast("Max must be at least the min", "bad");
      const all = [m, ...Object.values(m.tr)];
      if (all.some(x => ["banner", "logo"].some(k => x[k] && !okUrl(x[k])))) return toast("Image URL must start with https:// or /media/", "bad");
      if (all.some(x => (x.perks || []).length > 6)) return toast("Up to 6 perks", "bad");
      done(read()); U.closeLayer();
    };
  });
}

/* ---------- stats + positions ---------- */
function stats(box){
  box.innerHTML = `<div class="a2-kpis c4" id="a13k">${kpi("Active plans", "…", "layers")}${kpi("Invested (USDT)", "…", "wallet")}${kpi("Paid out (USDT)", "…", "chart")}${kpi("Due next 24 h", "…", "clock")}</div>
    <div class="a13-flt"><input id="a13q" type="search" placeholder="Search email, plan, id" aria-label="Search"><select id="a13s" aria-label="Status"><option value="">All</option><option value="running">Running</option><option value="done">Finished</option></select></div><div id="a13t"></div>`;
  if (!CLD()){ box.querySelector("#a13t").innerHTML = `<p class="a2-hint">Live stats need the server (Cloudflare).</p>`; return; }
  const q = s => box.querySelector(s); let t = 0;
  const load = () => {
    const body = {}; const st = q("#a13s").value, s = q("#a13q").value.trim(); if (st) body.status = st; if (s) body.q = s;
    Cloud.call("admin/vip/list", body).then(j => {
      if (!box.isConnected || !j) return; const T = j.totals || {}, g = (...k) => { for (const x of k) if (T[x] != null) return +T[x] || 0; return 0; };
      q("#a13k").innerHTML = kpi("Active plans", usd(g("active", "count")), "layers") + kpi("Invested (USDT)", usd(g("invested")), "wallet") + kpi("Paid out (USDT)", usd(g("paid", "paidOut", "paid_out")), "chart") + kpi("Due next 24 h", usd(g("due24", "due", "due24h", "dueNext24h")), "clock");
      const L = j.positions || j.list || j.rows || [];
      q("#a13t").innerHTML = L.length ? `<div class="a13-sc"><table class="a2-t"><thead><tr><th>User</th><th>Plan</th><th>Amount</th><th>Daily</th><th>Day</th><th>Paid</th><th>Started</th><th>Status</th></tr></thead><tbody>${L.map(x => {
        const days = +x.days || 0, last = Math.min(days, +x.last || 0);
        return `<tr><td>${esc(x.email || x.user || x.uid || "")}</td><td>${esc((x.tier ? x.tier + " " : "") + (x.name || x.pid || ""))}</td><td class="num">${n2(x.amount)}</td><td class="num">${pct(x.rate)}</td><td class="num">${last}/${days}</td><td class="num">${n2(x.paid || 0)}</td><td>${x.start ? dstr(+x.start) : ""}</td><td>${+x.st === 1 || x.status === "done" ? "Finished" : "Running"}</td></tr>`;
      }).join("")}</tbody></table></div>` : `<p class="a2-hint">No VIP positions found.</p>`;
    }).catch(() => { if (box.isConnected) q("#a13t").innerHTML = `<p class="a2-hint">Could not load VIP positions.</p>`; });
  };
  q("#a13s").onchange = load; q("#a13q").oninput = () => { clearTimeout(t); t = setTimeout(load, 350); };
  load();
}

/* ---------- main panel ---------- */
X.vipMount = function(root){
  if (!root || !root.isConnected) return;
  const cur = () => A.adminSettings() || {};
  const draw = () => {
    const d = draft(), L = d.plans;
    root.innerHTML = `<section class="a2-card">${secH(I("earn", 18), "VIP Plans", null)}<p class="a2-hint">VIP Investment Plans replaced the old staking. Users stake USDT, profit is paid to their Funding wallet every 24 h, the principal comes back at the end. Running plans keep the terms they started with.</p>
      ${tog("a13en", d.enabled, "VIP Plans enabled", "Users can see and buy plans")}
      <div id="a13l">${L.length ? L.map((p, i) => `<div class="a13-row ${p.on ? "" : "off"}" data-i="${i}">${logoHtml(p)}<div class="a13-m"><b>${esc(p.tier ? p.tier + " · " : "")}${esc(p.name)}</b><small>${pct(p.rate)} daily · ${p.days} days · ${usd(p.min)} to ${usd(p.max)} USDT${p.popular ? `<i style="background:${esc(p.color)}">${esc(p.tag || "Popular")}</i>` : ""}</small></div>
        <div class="a13-ac"><label class="a2-sw"><input type="checkbox" data-on ${p.on ? "checked" : ""} aria-label="Shown to users"><i></i></label>
        <button type="button" class="a2-b sq" data-mv="-1" aria-label="Move up" ${i === 0 ? "disabled" : ""}>&#8593;</button><button type="button" class="a2-b sq" data-mv="1" aria-label="Move down" ${i === L.length - 1 ? "disabled" : ""}>&#8595;</button>
        <button type="button" class="a2-b" data-ed>Edit</button><button type="button" class="a2-b" data-del>Delete</button></div></div>`).join("") : `<p class="a2-hint">No plans yet.</p>`}</div>
      <div class="a13-bar"><button type="button" class="a2-b" id="a13add">${I("plus", 14)} Add plan</button><button type="button" class="a2-b pri" id="a13sv">Save VIP Plans</button><button type="button" class="a2-b" id="a13rs">Reset to defaults</button></div>
      ${DIRTY ? `<p class="a13-dirty">Unsaved changes. Press Save VIP Plans.</p>` : ""}</section>
      <section class="a2-card">${secH(I("chart", 18), "VIP Plans live stats", null)}<div id="a13st"></div></section>`;
    const q = s => root.querySelector(s);
    const dirty = () => { DIRTY = true; draw(); };
    const re = () => d.plans.forEach((p, i) => p.order = i + 1);
    q("#a13en").onchange = e => { d.enabled = e.target.checked; dirty(); };
    root.querySelectorAll(".a13-row").forEach(r => {
      const i = +r.dataset.i;
      r.querySelector("[data-on]").onchange = e => { d.plans[i].on = e.target.checked; dirty(); };
      r.querySelectorAll("[data-mv]").forEach(b => b.onclick = () => { const j = i + +b.dataset.mv; if (j < 0 || j >= d.plans.length) return; d.plans.splice(j, 0, d.plans.splice(i, 1)[0]); re(); dirty(); });
      r.querySelector("[data-ed]").onclick = () => editor(d.plans[i], false, v => { d.plans[i] = {...v, id: d.plans[i].id, on: d.plans[i].on, order: i + 1}; dirty(); });
      r.querySelector("[data-del]").onclick = async () => { if (!(await U.confirmBox("Delete plan?", `${d.plans[i].name} will be removed for new buyers. Running plans keep paying.`, "Delete", true))) return; d.plans.splice(i, 1); re(); dirty(); };
    });
    q("#a13add").onclick = () => { if (d.plans.length >= 20) return toast("Up to 20 plans", "bad"); const ids = new Set(d.plans.map(x => x.id)); let n = d.plans.length + 1; while (ids.has("p" + n)) n++;
      editor(norm({id: "p" + n, tier: "VIP " + (d.plans.length + 1), name: "New plan", bio: DEF[0].bio, days: 30, rate: 0.01, fee: 10, min: 10, max: 100, color: "#1F5CFF", perks: PERKS.slice(0, 2)}, d.plans.length), true, v => { d.plans.push({...v, order: d.plans.length + 1}); dirty(); }); };
    q("#a13rs").onclick = async () => { if (!(await U.confirmBox("Reset VIP Plans?", "Replaces the list with the 5 default plans (not saved until you press Save).", "Reset", true))) return; d.plans = DEF.map(p => ({...p, perks: p.perks.slice()})); d.enabled = true; dirty(); };
    q("#a13sv").onclick = () => {
      if (!d.plans.length && d.enabled) return toast("Add at least one plan or switch VIP Plans off", "bad");
      const plans = d.plans.map((p, i) => ({...norm(p, i), order: i + 1}));
      A.saveAdmin({...cur(), vip: {enabled: d.enabled, plans}}); DIRTY = false; D = null; toast("VIP Plans saved", "ok"); if (root.isConnected) draw();
    };
    stats(q("#a13st"));
  };
  draw();
};

});
})();
