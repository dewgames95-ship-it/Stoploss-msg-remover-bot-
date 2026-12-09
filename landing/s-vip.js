/* VIP Investment Plans section: compact cards for the first 4 visible plans + a details window (tap outside, X or Esc closes it).
   Data: GET https://api.<domain>/api/vip/public (the plans the owner edits in Admin -> Trading -> VIP Plans, no login). If it fails the built-in
   defaults below (same as backend/eng_vip.js VIP_DEFAULTS) are shown. Plan text comes from plan.tr[<language>] with the English fields as fallback. */
(() => {
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const grid = $("#vipGrid"), md = $("#vipModal"), box = $("#vipBox"); if (!grid || !md || !box) return;
const T = (k, v) => (window.NTT ? window.NTT(k, v) : k);
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const PERK_A = ["Daily profit to Funding", "Principal back at the end"], PERK_B = ["Daily profit to Funding", "Priority support"];
const DEF = [
  {id: "p1", tier: "VIP 1", name: "Beginner", bio: "A small first step. Profit is paid to your Funding wallet every day.", days: 90, rate: 0.010, fee: 30, feeLabel: "Profit share", min: 10, max: 100, banner: "assets/vip/banner1.svg", logo: "assets/vip/logo1.svg", color: "#0EA5E9", popular: false, tag: "", perks: PERK_A},
  {id: "p2", tier: "VIP 2", name: "Starter", bio: "For growing balances. Daily profit, principal back at the end.", days: 60, rate: 0.011, fee: 20, feeLabel: "Profit share", min: 100, max: 1000, banner: "assets/vip/banner2.svg", logo: "assets/vip/logo2.svg", color: "#16A363", popular: false, tag: "", perks: PERK_A},
  {id: "p3", tier: "VIP 3", name: "Pro", bio: "Our most chosen plan, with a higher daily rate and priority support.", days: 45, rate: 0.012, fee: 15, feeLabel: "Profit share", min: 1000, max: 5000, banner: "assets/vip/banner3.svg", logo: "assets/vip/logo3.svg", color: "#1F5CFF", popular: true, tag: "Popular", perks: PERK_B},
  {id: "p4", tier: "VIP 4", name: "Expert", bio: "Larger amounts over a shorter term, with priority support.", days: 30, rate: 0.013, fee: 10, feeLabel: "Profit share", min: 5000, max: 15000, banner: "assets/vip/banner4.svg", logo: "assets/vip/logo4.svg", color: "#7C3AED", popular: false, tag: "", perks: PERK_B}];
let plans = DEF, appBase = "", apiBase = "", sec = $("#vip"), cur = null, back = null;
const host = location.hostname.replace(/^www\./, "");
const pc = v => (+(+v).toFixed(3)).toString() + "%";
const num = (v, d = 2) => (+v || 0).toLocaleString("en-US", {maximumFractionDigits: d});
const usd = (v, d = 2) => "$" + num(v, d);
const col = p => /^#[0-9a-f]{3,8}$/i.test(p.color || "") ? p.color : "#1F5CFF";
const img = u => { u = String(u || ""); if (/^https:\/\//i.test(u) || /^data:image\/(png|jpe?g|webp|gif|svg\+xml);base64,/i.test(u)) return /["'<>\s]/.test(u) ? "" : u; return /^[\w./-]+$/.test(u) && !u.includes("..") && appBase ? appBase + u.replace(/^\//, "") : ""; };
/* plan text in the visitor's language (plan.tr[lang]), English fallback per field */
const L = (p, k) => { const t = p.tr && p.tr[window.NTT && window.NTT.lang]; const v = t && t[k]; return Array.isArray(v) ? (v.length ? v : p[k]) : (v || p[k]); };
const crown = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z"/></svg>';
const ck = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7"/></svg>';
const logo = p => { const u = img(L(p, "logo")); return u ? `<img src="${esc(u)}" alt="" width="40" height="40" loading="lazy">` : crown; };
const rng = p => usd(p.min, p.min % 1 ? 2 : 0) + " - " + usd(p.max, p.max % 1 ? 2 : 0);

function draw(){
  if (!plans.length){ sec.hidden = true; return; } sec.hidden = false;
  grid.innerHTML = plans.map((p, i) => `<article class="vp" style="--c:${col(p)}"><div class="vp-h"><span class="vp-ic">${logo(p)}</span><span class="vp-n"><small>${esc(L(p, "tier"))}</small><b>${esc(L(p, "name"))}</b></span></div>
    <div class="vp-r"><b>${pc(p.rate)}</b><span>${T("vip.daily")}</span></div>
    <dl class="vp-kv"><div><dt>${T("vip.dur")}</dt><dd>${T("vip.days", {n: p.days})}</dd></div><div><dt>${T("vip.range")}</dt><dd>${rng(p)}</dd></div><div><dt>${esc(p.feeLabel && p.feeLabel !== "Profit share" ? p.feeLabel : T("vip.share"))}</dt><dd>${pc(p.fee)}</dd></div></dl>
    <button class="btn btn-out btn-sm vp-b" type="button" data-vp="${i}">${T("vip.details")}</button></article>`).join("");
}
/* the amount is always inside the plan's range: typing is calculated with the clamped value, blur / change / Enter puts the clamped value back */
const clampAmt = (p, v) => { v = +v; return !isFinite(v) || v <= 0 ? p.min : Math.min(p.max, Math.max(p.min, v)); };
function calc(fix){
  const p = cur, inp = $("#vAmt"); if (!p || !inp) return;
  const raw = +inp.value, a = clampAmt(p, raw);
  if (fix) inp.value = String(+a.toFixed(2));
  inp.classList.toggle("bad", inp.value !== "" && (raw < p.min || raw > p.max));
  const g = a * p.rate / 100, s = g * p.fee / 100, n = g - s, tot = n * p.days;
  $("#vOut").innerHTML = `<div><span>${T("vip.o.day")}</span><b>${usd(n, 4)}</b></div><div><span>${T("vip.o.share", {p: pc(p.fee)})}</span><b>-${usd(s * p.days)}</b></div><div><span>${T("vip.o.profit", {n: p.days})}</span><b>${usd(tot)}</b></div><div class="hl"><span>${T("vip.o.end")}</span><b>${usd(a + tot)}</b></div>`;
}
function fill(){
  const p = cur, b = img(L(p, "banner")), perks = (L(p, "perks") || []).filter(Boolean), tag = L(p, "tag");
  box.style.setProperty("--c", col(p));
  box.innerHTML = `<button class="vm-x" type="button" id="vX" aria-label="${esc(T("aria.close"))}"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
    ${b ? `<img class="vm-bn" src="${esc(b)}" alt="" loading="lazy">` : ""}
    <div class="vm-top"><span class="vp-ic">${logo(p)}</span><span class="vp-n"><small>${esc(L(p, "tier"))}${tag ? ` <i class="vm-tag">${esc(tag)}</i>` : ""}</small><h3 id="vipTitle">${esc(L(p, "name"))}</h3></span></div>
    ${L(p, "bio") ? `<p class="vm-bio">${esc(L(p, "bio"))}</p>` : ""}
    <div class="vm-grid"><div><span>${T("vip.range")}</span><b>${rng(p)}</b></div><div><span>${T("vip.dur")}</span><b>${T("vip.days", {n: p.days})}</b></div><div><span>${T("vip.daily")}</span><b>${pc(p.rate)}</b></div><div><span>${T("vip.total")}</span><b>${pc(p.rate * p.days)}</b></div><div><span>${esc(p.feeLabel && p.feeLabel !== "Profit share" ? p.feeLabel : T("vip.share"))}</span><b>${pc(p.fee)}</b></div><div><span>${T("vip.net")}</span><b>${pc(p.rate * p.days * (1 - p.fee / 100))}</b></div></div>
    ${perks.length ? `<ul class="vm-perks">${perks.map(x => `<li>${ck}<span>${esc(x)}</span></li>`).join("")}</ul>` : ""}
    <label class="vm-lbl" for="vAmt">${T("vip.try")}</label><input id="vAmt" type="number" inputmode="decimal" min="${p.min}" max="${p.max}" step="any" value="${p.min}"><small class="vm-lim">${T("vip.limit", {r: rng(p)})}</small><div class="vm-out" id="vOut"></div>
    <p class="vm-note">${T("vip.note")}</p>`;
  calc(); const ai = $("#vAmt"); ai.addEventListener("input", () => calc()); ai.addEventListener("change", () => calc(true)); ai.addEventListener("blur", () => calc(true)); ai.addEventListener("keydown", e => { if (e.key === "Enter") calc(true); }); $("#vX").addEventListener("click", close);
}
function open(i, from){
  if (!plans[i]) return; cur = plans[i]; back = from || document.activeElement; fill();
  md.hidden = false; document.documentElement.classList.add("vm-open"); requestAnimationFrame(() => { md.classList.add("on"); $("#vX").focus({preventScroll: true}); });
}
function close(){
  if (md.hidden) return; md.classList.remove("on"); document.documentElement.classList.remove("vm-open"); cur = null;
  setTimeout(() => { if (!cur) md.hidden = true; }, 200); if (back && back.focus) back.focus({preventScroll: true});
}
grid.addEventListener("click", e => { const b = e.target.closest("[data-vp]"); if (b) open(+b.dataset.vp, b); });
md.addEventListener("click", e => { if (!box.contains(e.target)) close(); });   /* tap outside the window */
addEventListener("keydown", e => { if (md.hidden) return;
  if (e.key === "Escape"){ e.preventDefault(); close(); }
  else if (e.key === "Tab"){ const f = $$("button,input,a[href]", box); if (!f.length) return; const i = f.indexOf(document.activeElement), l = f.length - 1;
    if (e.shiftKey && i <= 0){ e.preventDefault(); f[l].focus(); } else if (!e.shiftKey && (i === l || i < 0)){ e.preventDefault(); f[0].focus(); } } });
document.addEventListener("nt-lang", () => { draw(); if (cur && !md.hidden){ const v = $("#vAmt") && $("#vAmt").value, y = box.scrollTop; fill(); if (v) { $("#vAmt").value = v; calc(true); } box.scrollTop = y; } });

/* plans from the API (first 4 visible plans by order); any problem = the defaults stay */
const clean = j => {
  if (!j || typeof j !== "object" || j.enabled === false || !Array.isArray(j.plans)) return null;
  const ok = j.plans.filter(p => p && p.on !== false && isFinite(+p.days) && isFinite(+p.rate) && isFinite(+p.min) && isFinite(+p.max)).slice(0, 4)
    .map(p => ({...p, days: +p.days, rate: +p.rate, fee: +p.fee || 0, min: +p.min, max: +p.max, perks: Array.isArray(p.perks) ? p.perks : [], tr: p.tr && typeof p.tr === "object" ? p.tr : {}}));
  return ok.length || j.enabled === false ? ok : null;
};
const get = u => fetch(u, {headers: {accept: "application/json"}}).then(r => r.ok ? r.json() : null).catch(() => null);
(async () => {
  let d = null; try { d = await fetch("/domain.json").then(r => r.ok ? r.json() : null); } catch {}
  const dom = d && /^[a-z0-9.-]+$/.test(d.domain || "") ? d.domain : host, h = d && d.hosts || {}, sub = k => /^[a-z0-9-]+$/.test(h[k] || "") ? h[k] : k;
  appBase = "https://" + sub("app") + "." + dom + "/"; apiBase = "https://" + sub("api") + "." + dom + "/";
  draw();   /* defaults first (their images need appBase) */
  const r = clean(await get(apiBase + "api/vip/public")) ; if (r){ plans = r; draw(); }
})();
draw();
})();
