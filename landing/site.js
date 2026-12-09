/* NovaTrade landing page behaviour: theme, header, reveal on scroll, "How it works" stepper synced to the phone clips,
   sample reviews carousel (native scroll-snap), FAQ accordion, language picker (translates the whole page, see i18n/README.md). */
(() => {
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const store = {get(k){ try { return localStorage.getItem(k); } catch { return null; } }, set(k, v){ try { localStorage.setItem(k, v); } catch {} }};
const reduce = (() => { try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; } })();
const esc = s => String(s).replace(/[&<>"]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"}[c]));
/* page text: i18n/<code>.js fills NTL[code]; English is the fallback (lookup in t.js) */
const NTL = window.NTL = window.NTL || {};
const LANGS = [["en", "us", "English"], ["hi-en", "in", "Hinglish"], ["zh-CN", "cn", "简体中文"], ["zh-TW", "tw", "繁體中文"], ["es", "es", "Español"], ["pt-BR", "br", "Português (Brasil)"], ["ru", "ru", "Русский"], ["uk", "ua", "Українська"], ["tr", "tr", "Türkçe"], ["vi", "vn", "Tiếng Việt"], ["id", "id", "Bahasa Indonesia"], ["th", "th", "ไทย"], ["ko", "kr", "한국어"], ["ja", "jp", "日本語"], ["fr", "fr", "Français"], ["de", "de", "Deutsch"], ["ar", "sa", "العربية"], ["ur", "pk", "اردو"], ["bn", "bd", "বাংলা"], ["fil", "ph", "Filipino"]];   /* same codes as the app (js/i18n.js) */
const RTL = ["ar", "ur"];
let lang = "en";
const T = (k, v) => NTT(k, v);

/* ---------- theme ---------- */
const root = document.documentElement;
$("#themeBtn").addEventListener("click", () => {
  const t = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
  root.setAttribute("data-theme", t); store.set("nt-lp-theme", t);
  /* canvas charts read the colours on each draw: redraw the visible phones now */
  $$(".nt-phone").forEach(p => p.__ntp && p.__ntp.refresh());   /* same moment, new colours (no restart) */
});

/* ---------- header ---------- */
const hd = $("#hd"), onScroll = () => hd.classList.toggle("sc", scrollY > 8);
addEventListener("scroll", onScroll, {passive: true}); onScroll();
const mb = $("#menuBtn"), mn = $("#mnav");
const setMenu = open => { mn.hidden = !open; mb.setAttribute("aria-expanded", String(open)); mb.setAttribute("aria-label", T(open ? "aria.menu.close" : "aria.menu.open")); hd.classList.toggle("sc", open || scrollY > 8); };
mb.addEventListener("click", () => setMenu(mn.hidden));
mn.addEventListener("click", e => { if (e.target.closest("a")) setMenu(false); });
addEventListener("keydown", e => { if (e.key === "Escape" && !mn.hidden){ setMenu(false); mb.focus(); } });
addEventListener("resize", () => { if (innerWidth > 1024 && !mn.hidden) setMenu(false); });

/* ---------- reveal on scroll (Apper: threshold .12, rootMargin bottom -40px) ---------- */
const rio = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting){ e.target.classList.add("in"); rio.unobserve(e.target); } }), {threshold: .12, rootMargin: "0px 0px -40px 0px"});
const watch = els => els.forEach(el => { if (reduce) el.classList.add("in"); else rio.observe(el); });

/* ---------- reviews carousel ---------- */
const R = [
  ["Arjun M.", "in", 5],
  ["Sofia R.", "es", 5],
  ["Daniel K.", "de", 4],
  ["Hana S.", "jp", 5],
  ["Lucas P.", "br", 5],
  ["Ayesha T.", "pk", 5],
  ["Minh N.", "vn", 4],
  ["Emre Y.", "tr", 5],
  ["Chloé D.", "fr", 5],
  ["Rizky A.", "id", 5],
  ["Ji-woo P.", "kr", 5],
  ["Mark J.", "us", 4],
  ["Priya S.", "in", 5],
  ["Omar H.", "sa", 5],
  ["Ivan P.", "ru", 4],
  ["Maria C.", "ph", 5],
  ["Carlos G.", "es", 5],
  ["Anna B.", "de", 5],
  ["Rahul V.", "in", 5],
  ["Thanh L.", "vn", 4],
  ["Kenji T.", "jp", 5],
  ["Fatima Z.", "pk", 5],
  ["Gabriel S.", "br", 5],
  ["Ece K.", "tr", 5]
];
const AV = ["#1F5CFF", "#16A363", "#E8590C", "#7C3AED", "#D9480F", "#0B7285", "#C2255C", "#5C7CFA"];
const star = on => `<svg class="${on ? "" : "off"}" width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="m12 2.8 2.8 5.8 6.3.9-4.6 4.4 1.1 6.3L12 17.2l-5.6 3 1.1-6.3L2.9 9.5l6.3-.9z"/></svg>`;
const track = $("#revTrack");
/* the reviews come from Admin -> Branding (GET /api/site -> reviews); without them the built-in list above is shown in the visitor's language */
let customRev = null;
const revItems = () => customRev ? customRev.map(r => ({n: r.n, cc: r.cc, s: r.s, t: r.t})) : R.map(([n, cc, s], i) => ({n, cc, s, t: T("rev." + i)}));
const FLAGS = new Set(["bd", "br", "cn", "de", "es", "fr", "id", "in", "jp", "kr", "ph", "pk", "ru", "sa", "th", "tr", "tw", "ua", "us", "vn"]);
const renderRev = () => { const L = revItems(); track.innerHTML = L.map(({n, cc, s, t}, i) => `<article class="rc" aria-label="${esc(T("aria.rev", {n: i + 1, total: L.length}))}">
  <div class="rc-who"><span class="rc-av" style="background:${AV[i % AV.length]}" aria-hidden="true">${esc(n.split(" ").map(w => w[0]).join("").slice(0, 2))}</span><span><b>${esc(n)}</b>${FLAGS.has(cc) ? `<small><img src="img/f-${cc}.svg" alt="" width="18" height="12">${esc(T("cn." + cc))}</small>` : ""}</span></div>
  <div class="rc-top"><span class="stars" role="img" aria-label="${esc(T("aria.stars", {n: s}))}">${[1, 2, 3, 4, 5].map(k => star(k <= s)).join("")}</span></div>
  <p>${esc(t)}</p>
</article>`).join(""); };
renderRev();
let rcs = $$(".rc", track);
const revIn = () => { rcs = $$(".rc", track); rcs.forEach(c => c.classList.add("in")); };
const rio2 = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting){ e.target.classList.add("in"); rio2.unobserve(e.target); } }), {root: null, threshold: .2});
rcs.forEach((c, i) => { c.style.transitionDelay = (i % 4) * 60 + "ms"; if (reduce) c.classList.add("in"); else rio2.observe(c); });
/* one row; arrows move one review (wrapping round); "3 / 24" counter; auto slide every 3 s */
const prev = $("#revPrev"), next = $("#revNext"), cnt = $("#revCnt");
const colW = () => rcs[0].getBoundingClientRect().width + 16;
const idx = () => Math.min(rcs.length - 1, Math.max(0, Math.round(track.scrollLeft / colW())));
const atEnd = () => track.scrollLeft + track.clientWidth >= track.scrollWidth - 8;
const goTo = i => { const n = rcs.length; i = ((i % n) + n) % n; track.scrollTo({left: rcs[i].offsetLeft - rcs[0].offsetLeft, behavior: reduce ? "auto" : "smooth"}); };
const step = dir => { if (dir > 0 && atEnd()) goTo(0); else if (dir < 0 && track.scrollLeft < 8) goTo(rcs.length - 1); else goTo(idx() + dir); };
/* room after the last card so every review can slide to the first place (counter reaches 24 / 24) */
const padEnd = () => { const pl = parseFloat(getComputedStyle(track).paddingLeft) || 0; track.style.paddingRight = Math.max(pl, track.clientWidth - pl - rcs[0].offsetWidth) + "px"; };
padEnd(); addEventListener("resize", padEnd);
const navState = () => { cnt.textContent = `${idx() + 1} / ${rcs.length}`; };
/* language change: draw the cards again in the new language, keep the scroll position */
const reRev = () => { const x = track.scrollLeft; renderRev(); rcs = $$(".rc", track); rcs.forEach(c => c.classList.add("in")); padEnd(); track.scrollLeft = x; navState(); };
prev.addEventListener("click", () => { step(-1); kick(); }); next.addEventListener("click", () => { step(1); kick(); });
track.addEventListener("scroll", navState, {passive: true}); addEventListener("resize", navState); navState();
let auto = 0, hold = false, seen = false;
const kick = () => { clearInterval(auto); if (!reduce && seen) auto = setInterval(() => { if (!hold && !document.hidden) step(1); }, 3000); };
["pointerenter", "focusin", "touchstart"].forEach(ev => track.addEventListener(ev, () => { hold = true; }, {passive: true}));
["pointerleave", "focusout", "touchend"].forEach(ev => track.addEventListener(ev, () => { hold = false; kick(); }, {passive: true}));
new IntersectionObserver(es => { seen = es[0].isIntersecting; if (seen) kick(); else clearInterval(auto); }, {threshold: .3}).observe(track);
track.addEventListener("keydown", e => { if (e.key === "ArrowRight"){ e.preventDefault(); step(1); kick(); } if (e.key === "ArrowLeft"){ e.preventDefault(); step(-1); kick(); } });

/* ---------- FAQ (10 most asked, answers match the app) ---------- */
const F = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const fl = $("#faqList");
let faqDone = false;
const renderFaq = () => { const op = faqDone ? $$(".fq", fl).findIndex(x => x.classList.contains("open")) : 0; fl.innerHTML = F.map(i => { const q = T("faq.q" + i), a = T("faq.a" + i); return `<div class="fq rv${faqDone ? " in" : ""}" style="--d:${(i % 5) * .04}s"><h3><button class="fq-q" type="button" aria-expanded="false" aria-controls="fa${i}" id="fq${i}"><span>${esc(q)}</span><span class="fq-ic" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg></span></button></h3><div class="fq-a" id="fa${i}" role="region" aria-labelledby="fq${i}"><div><p>${esc(a)}</p></div></div></div>`; }).join(""); faqDone = true; const it = fl.children[op]; if (it){ it.classList.add("open"); $(".fq-q", it).setAttribute("aria-expanded", "true"); } };
renderFaq();
fl.addEventListener("click", e => { const b = e.target.closest(".fq-q"); if (!b) return; const it = b.closest(".fq"), open = !it.classList.contains("open");
  $$(".fq.open", fl).forEach(x => { if (x !== it){ x.classList.remove("open"); $(".fq-q", x).setAttribute("aria-expanded", "false"); } });
  it.classList.toggle("open", open); b.setAttribute("aria-expanded", String(open)); });

watch($$(".rv"));

/* ---------- phones ---------- */
NT.mount();
const P = el => el.__ntp;

/* ---------- How it works: steps follow each clip's length (Apper stepper) ---------- */
const steps = $$(".step"), hph = $$(".hw-ph"), desc = $("#hwDesc"), how = $("#how");
let cur = 0, tmr = 0;
const phoneOf = i => $(".nt-phone", hph[i]);
const bar = i => $(".st-bar i", steps[i]);
function resetBars(){ steps.forEach((_, k) => { const b = bar(k); b.style.transition = "none"; b.style.width = "0%"; }); }
function show(i, fromUser){
  clearTimeout(tmr); cur = (i + steps.length) % steps.length;
  steps.forEach((s, k) => { s.classList.toggle("on", k === cur); s.setAttribute("aria-current", k === cur ? "step" : "false"); });
  hph.forEach((h, k) => { h.classList.toggle("on", k === cur); const p = P(phoneOf(k)); if (!p) return; if (k === cur){ p.pause(false); p.restart(); } else p.pause(true); });
  resetBars(); desc.textContent = $(".st-d", steps[cur]).textContent;
  if (fromUser && matchMedia("(max-width:760px)").matches){ const s = steps[cur].parentElement; s.parentElement.scrollTo({left: s.offsetLeft - (s.parentElement.clientWidth - s.offsetWidth) / 2, behavior: reduce ? "auto" : "smooth"}); }
}
/* start the bar when the visible clip really starts; move to the next step when it ends */
hph.forEach((h, k) => phoneOf(k).addEventListener("nt-start", e => {
  if (k !== cur) return; const D = e.detail.dur || 12000, at = Math.min(D, e.detail.at || 0), d = D - at, b = bar(k);   /* at > 0: language / theme change, the clip carries on */
  b.style.transition = "none"; b.style.width = (at / D * 100) + "%"; void b.offsetWidth; b.style.transition = `width ${d}ms linear`; b.style.width = "100%";
  clearTimeout(tmr); tmr = setTimeout(() => show(cur + 1), d);
}));
/* if the section leaves the screen, stop the timer (the phone stops itself) */
new IntersectionObserver(es => { if (!es[0].isIntersecting){ clearTimeout(tmr); resetBars(); } }, {threshold: .05}).observe(how);
steps.forEach((s, k) => s.addEventListener("click", () => show(k, true)));
$("#steps").addEventListener("keydown", e => { const k = steps.indexOf(document.activeElement); if (k < 0) return;
  const n = e.key === "ArrowDown" || e.key === "ArrowRight" ? k + 1 : e.key === "ArrowUp" || e.key === "ArrowLeft" ? k - 1 : null;
  if (n == null) return; e.preventDefault(); const j = (n + steps.length) % steps.length; steps[j].focus(); show(j, true); });
/* pause the hidden phones before their first play */
hph.forEach((h, k) => { const p = P(phoneOf(k)); if (p && k !== 0) p.pause(true); });
desc.textContent = $(".st-d", steps[0]).textContent;

/* ---------- public site data: app name + logo, social links, reviews (GET /api/site, set in Admin -> Branding) ---------- */
const LOGO_DEF = "img/logo.png", safeImg = v => typeof v === "string" && /^(data:image\/(png|jpe?g|webp|gif|svg\+xml);base64,|https:\/\/)/i.test(v) && !/["'<>\s]/.test(v);
let brandLogo = "", social = {};
const brandLegal = html => NTT.brand === NTT.orig ? html : html.split("NovaTrade Technologies Ltd.").join("\u0000").split(NTT.orig).join(NTT.brand).split("\u0000").join("NovaTrade Technologies Ltd.");   /* the company name in the legal text is not the app name */
function applyBrand(){
  const n = NTT.brand, lg = brandLogo || LOGO_DEF;
  document.title = n;
  $$("[data-brand]").forEach(e => { if (e.textContent !== n) e.textContent = n; });
  $$("[data-brand-logo]").forEach(i => { if (i.getAttribute("src") !== lg) i.src = lg; });
  if (brandLogo){ const l = $('link[rel="icon"]'); if (l){ l.removeAttribute("type"); l.href = brandLogo; } }
}
const SOC_IC = {
  tgChannel: '<path d="M21.5 4 2.8 11.2c-.8.3-.8 1.4 0 1.7l4.7 1.6 1.8 5.5c.2.6 1 .8 1.4.3l2.6-2.6 4.8 3.5c.6.4 1.3.1 1.5-.6L22.9 5c.2-.8-.5-1.3-1.4-1zM8 14.2l9.4-5.8-7.2 6.9-.4 3z" fill="currentColor" fill-opacity=".18"/>',
  tgGroup: '<circle cx="9" cy="8.5" r="3.2" fill="currentColor" fill-opacity=".18"/><path d="M3 19.5a6 6 0 0 1 12 0M16.2 5.6a3.2 3.2 0 0 1 0 5.8M18 13.3a6 6 0 0 1 3.2 6.2"/>',
  support: '<path d="M3 14v-2a9 9 0 0 1 18 0v2"/><rect x="2" y="14" width="5" height="7" rx="2" fill="currentColor" fill-opacity=".18"/><rect x="17" y="14" width="5" height="7" rx="2" fill="currentColor" fill-opacity=".18"/><path d="M21 19c0 1.7-2 3-5 3h-2"/>'
};
const SOC_KEY = {tgChannel: "ft.tgch", tgGroup: "ft.tggr", support: "ft.sup"};
function renderSoc(){
  const box = $("#ftSoc"); if (!box) return;
  const on = Object.keys(SOC_KEY).filter(k => social[k] && social[k].on && /^https:\/\//i.test(social[k].url || ""));
  box.hidden = !on.length;
  box.innerHTML = on.map(k => `<a role="listitem" class="soc soc-${k}" href="${esc(social[k].url)}" target="_blank" rel="noopener noreferrer"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SOC_IC[k]}</svg><span>${esc(T(SOC_KEY[k]))}</span></a>`).join("");
}
fetch("/api/site", {headers: {accept: "application/json"}}).then(r => r.ok ? r.json() : null).then(j => {
  if (!j || typeof j !== "object") return;
  const b = j.brand || {}, nm = String(b.name || "").trim().slice(0, 24);
  NTT.brand = nm || NTT.orig; brandLogo = safeImg(b.logo) ? b.logo : "";
  social = j.social && typeof j.social === "object" ? j.social : {};
  customRev = Array.isArray(j.reviews) && j.reviews.length ? j.reviews.filter(r => r && r.n && r.t).map(r => ({n: String(r.n), cc: String(r.cc || ""), tag: String(r.tag || ""), s: Math.min(5, Math.max(1, +r.s || 5)), t: String(r.t)})) : null;
  if (customRev && !customRev.length) customRev = null;
  applyLang(true);   /* redraw texts in place; the phones are not touched */
}).catch(() => {});   /* no answer: the page keeps its built-in name, logo and reviews */

/* ---------- Download APK: always the newest file (the link carries the build number, the server sends no-cache) ---------- */
{
  const links = $$("[data-apk]"); let ver = "";
  const setApk = () => links.forEach(a => { a.href = "/apk/novatrade.apk?v=" + encodeURIComponent(ver || Date.now()); });
  setApk(); links.forEach(a => a.addEventListener("click", () => { if (!ver) setApk(); }, true));
  fetch("/apk/version.txt", {cache: "no-store"}).then(r => r.ok ? r.text() : "").then(v => { v = String(v).trim(); if (/^[\w.-]{1,24}$/.test(v)){ ver = v; setApk(); } }).catch(() => {});
}

/* ---------- language picker (header) ----------
   Picking a language loads i18n/<code>.js (a script tag made here, no inline scripts), then every data-t* text and every JS-built part is drawn again.
   The choice is remembered (nt-lp-lang) and sent to the app in the Sign up / Log in links (?lang=<code>). New visitors always start in English. */
const lb = $("#langBtn"), lm = $("#langMenu"), lc = $("#langCode");
const langOf = c => { const m = LANGS.find(l => c && l[0].toLowerCase() === String(c).toLowerCase()); return m ? m[0] : null; };
let chosen = langOf(store.get("nt-lp-lang"));
{ let q = null; try { q = new URLSearchParams(location.search).get("lang"); } catch {} if (langOf(q)){ chosen = langOf(q); store.set("nt-lp-lang", chosen); } }
/* v9.5.2 cache-busting suffix: the build stamps every landing css/js URL with ?v=<app version>; copy it for language files loaded later */
const LPV = (() => { try { const t = document.querySelector('script[src*="i18n/en.js"]'); const m = t && /\?v=([^&#]+)/.exec(t.getAttribute("src") || ""); return m ? "?v=" + m[1] : ""; } catch { return ""; } })();
const loadLang = code => new Promise(res => {
  if (code === "en" || NTL[code]) return res();
  const s = document.createElement("script"); s.charset = "utf-8"; s.src = "i18n/" + code + ".js" + LPV;   /* v9.5.2 same ?v= as the page's own files (build adds it), so a cached old dictionary is not reused */
  s.onload = () => res(); s.onerror = () => { s.remove(); res(); };   /* missing file: the page just stays English */
  document.head.appendChild(s);
});
const metaD = $('meta[name="description"]');
const AT = [["t-aria", "aria-label"], ["t-alt", "alt"], ["t-title", "title"], ["t-ph", "placeholder"]];
function applyLang(noPhones){
  const rtl = RTL.includes(lang);
  root.lang = lang === "hi-en" ? "hi-Latn" : lang; if (rtl) root.dir = "rtl"; else root.removeAttribute("dir");
  /* v9.5.2 a key missing from every dictionary (e.g. an old cached i18n/en.js) keeps the English text written in the HTML instead of showing the raw key */
  const txt = (el, k) => { const v = T(k); if (v !== k || !el.textContent.trim()) el.textContent = v; };
  $$("[data-t]").forEach(el => txt(el, el.dataset.t));
  $$("[data-t-html]").forEach(el => { const k = el.dataset.tHtml, v = T(k); if (v !== k || !el.textContent.trim()) el.innerHTML = v; });
  AT.forEach(([d, a]) => $$("[data-" + d + "]").forEach(el => el.setAttribute(a, T(el.getAttribute("data-" + d)))));
  if (metaD) metaD.setAttribute("content", T("meta.desc"));
  setMenu(!mn.hidden);
  desc.textContent = $(".st-d", steps[cur]).textContent;
  reRev(); renderFaq(); renderSoc(); applyBrand();
  document.dispatchEvent(new Event("nt-lang"));
  if (!noPhones) $$(".nt-phone").forEach(p => p.__ntp && p.__ntp.refresh());   /* new language, same moment (no restart) */
}
let langTok = 0;
async function setLang(code){ const tok = ++langTok; await loadLang(code); if (tok !== langTok) return; lang = code; NTT.lang = NTL[code] ? code : "en"; applyLang(); }
lm.innerHTML = LANGS.map(([c, f, n]) => `<li role="option" tabindex="-1" data-c="${c}" lang="${c}" aria-selected="false"><img src="img/f-${f}.svg" alt="" width="20" height="14"><span>${n}</span><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg></li>`).join("");
const paintLang = () => { const c = chosen || "en"; lc.textContent = c.split("-")[0].toUpperCase(); $$("li", lm).forEach(li => li.setAttribute("aria-selected", String(li.dataset.c === c))); };
const setMenuL = open => { lm.hidden = !open; lb.setAttribute("aria-expanded", String(open)); if (open){ const on = $(`[data-c="${chosen || "en"}"]`, lm); (on || lm.firstElementChild).focus({preventScroll: true}); on && on.scrollIntoView({block: "center"}); } };
lb.addEventListener("click", e => { e.stopPropagation(); setMenuL(lm.hidden); });
document.addEventListener("click", e => { if (!lm.hidden && !e.target.closest(".lang")) setMenuL(false); });
lm.addEventListener("click", e => { const li = e.target.closest("li"); if (!li) return; chosen = li.dataset.c; store.set("nt-lp-lang", chosen); paintLang(); setAppLinks(); setMenuL(false); lb.focus(); setLang(chosen); });
lm.addEventListener("keydown", e => { const it = $$("li", lm), k = it.indexOf(document.activeElement);
  if (e.key === "ArrowDown"){ e.preventDefault(); (it[k + 1] || it[0]).focus(); } else if (e.key === "ArrowUp"){ e.preventDefault(); (it[k - 1] || it[it.length - 1]).focus(); }
  else if (e.key === "Enter" || e.key === " "){ e.preventDefault(); if (k >= 0) it[k].click(); } else if (e.key === "Escape" || e.key === "Tab"){ setMenuL(false); lb.focus(); } });
paintLang();
if (chosen && chosen !== "en") setLang(chosen);

/* ---------- links into the app: built at runtime from /domain.json (single source of truth), never hardcoded ---------- */
let appBase = "https://app." + location.hostname.replace(/^www\./, "") + "/";
fetch("/domain.json").then(r => r.ok ? r.json() : null).then(j => {
  if (j && /^[a-z0-9.-]+$/.test(j.domain || "")) appBase = "https://" + ((j.hosts && /^[a-z0-9-]+$/.test(j.hosts.app || "")) ? j.hosts.app : "app") + "." + j.domain + "/";
  setAppLinks();
}).catch(() => {});
/* the section the visitor is looking at (so the app's "Home" button brings them back to it) */
const secIds = $$("main > section[id]").map(x => x.id);
const curSec = () => { let id = "top"; const y = innerHeight * .4; for (const k of secIds){ if ($("#" + k).getBoundingClientRect().top <= y) id = k; } return id; };
const appHref = k => { const sec = curSec(); return appBase + (chosen ? "?lang=" + encodeURIComponent(chosen) : "") + "#/" + k + (/^(login|register)$/.test(k) && sec !== "top" ? "?from=" + sec : ""); };
function setAppLinks(){ $$("[data-app]").forEach(a => { a.href = appHref(a.dataset.app); }); }
setAppLinks();
document.addEventListener("click", e => { const a = e.target.closest("[data-app]"); if (a) a.href = appHref(a.dataset.app); }, true);
addEventListener("scroll", (() => { let t = 0; return () => { if (!t) t = setTimeout(() => { t = 0; setAppLinks(); }, 250); }; })(), {passive: true});

/* ---------- legal pages: open in a window on this page (Esc, X or a tap outside closes) ---------- */
{
  const md = $("#lgModal"), box = $(".lg-box", md), body = $("#lgBody"), ttl = $("#lgTitle"), tabs = $$("#lgTabs [data-lg]");
  let back = null;
  let curL = null;
  const showL = k => { const d = (window.NTLEGAL || {})[k]; if (!d) return; curL = k; ttl.textContent = T("legal." + k); body.innerHTML = brandLegal(d.html); body.scrollTop = 0;
    tabs.forEach(t => { const on = t.dataset.lg === k; t.classList.toggle("on", on); t.setAttribute("aria-selected", String(on)); }); };
  const openL = (k, from) => { back = from || document.activeElement; showL(k); md.hidden = false; document.documentElement.classList.add("lg-open"); requestAnimationFrame(() => { md.classList.add("on"); box.focus(); }); };
  const closeL = () => { if (md.hidden) return; md.classList.remove("on"); document.documentElement.classList.remove("lg-open"); setTimeout(() => { md.hidden = true; }, reduce ? 0 : 200); if (back && back.focus) back.focus(); };
  $$("[data-legal]").forEach(a => a.addEventListener("click", e => { e.preventDefault(); openL(a.dataset.legal, a); }));
  tabs.forEach(t => t.addEventListener("click", () => showL(t.dataset.lg)));
  document.addEventListener("nt-lang", () => { if (curL && !md.hidden){ const y = body.scrollTop; showL(curL); body.scrollTop = y; } });
  $("#lgX").addEventListener("click", closeL);
  md.addEventListener("click", e => { if (e.target.closest("[data-lg-close]")) closeL(); });
  addEventListener("keydown", e => { if (md.hidden) return;
    if (e.key === "Escape"){ e.preventDefault(); closeL(); }
    else if (e.key === "Tab"){ const f = $$("button,a[href]", box).filter(x => x.offsetParent); if (!f.length) return; const i = f.indexOf(document.activeElement), l = f.length - 1; if (e.shiftKey && i <= 0){ e.preventDefault(); f[l].focus(); } else if (!e.shiftKey && i === l){ e.preventDefault(); f[0].focus(); } } });
}

$("#yr").textContent = new Date().getFullYear();
})();
