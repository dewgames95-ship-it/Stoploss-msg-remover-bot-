/* ===== v8.5 App language (user side only) =====
   English stays the source text everywhere in the code. This file swaps visible English text for the chosen language at
   runtime: every text node, placeholder, title and aria-label is looked up in i18n/<lang>.json (key = English text with
   whitespace collapsed; numbers become {0}, {1} ... so "Up to 125x" matches the key "Up to {0}x").
   Not translated: the admin panel (#/admin, body.adm-mode), the landing page (.lp), anything inside [data-noi18n],
   inputs the user types in, scripts, styles and code. Missing keys simply stay English.
   Adding new text later: write it in English only. `node scripts/i18n.js extract` lists every key, `node scripts/i18n.js missing`
   shows what each language still lacks (see i18n/README.md). */
(function(){
"use strict";
/* code, flag file (assets/flags/l/<cc>.svg), native name, English name, text direction */
const LANGS = [
  ["en", "us", "English", "English"], ["hi-en", "in", "Hinglish", "Hindi + English"], ["zh-CN", "cn", "简体中文", "Chinese (Simplified)"], ["zh-TW", "tw", "繁體中文", "Chinese (Traditional)"],
  ["es", "es", "Español", "Spanish"], ["pt-BR", "br", "Português (Brasil)", "Portuguese (Brazil)"], ["ru", "ru", "Русский", "Russian"], ["uk", "ua", "Українська", "Ukrainian"],
  ["tr", "tr", "Türkçe", "Turkish"], ["vi", "vn", "Tiếng Việt", "Vietnamese"], ["id", "id", "Bahasa Indonesia", "Indonesian"], ["th", "th", "ไทย", "Thai"],
  ["ko", "kr", "한국어", "Korean"], ["ja", "jp", "日本語", "Japanese"], ["fr", "fr", "Français", "French"], ["de", "de", "Deutsch", "German"],
  ["ar", "sa", "العربية", "Arabic", "rtl"], ["ur", "pk", "اردو", "Urdu", "rtl"], ["bn", "bd", "বাংলা", "Bengali"], ["fil", "ph", "Filipino", "Filipino"]];
/* older choices from the v7.6 picker map onto the closest language that is translated */
const OLD = {hi: "hi-en", "en-IN": "hi-en", pt: "pt-BR", "pt-AO": "pt-BR", "es-419": "es", "es-AR": "es", "ru-KZ": "ru", kk: "ru", ky: "ru", uz: "ru", "fr-AF": "fr", "de-CH": "de"};
const KEY = "nt.lang", VER = "9.4.1";
const byCode = c => LANGS.find(l => l[0] === c);
/* v8.9: the landing site passes the visitor's language as ?lang=<code> (or #/register?lang=<code>); it becomes the app language */
function fromLink(){
  const m = (location.search + "&" + location.hash).match(/[?&]lang=([A-Za-z-]{2,6})(?![A-Za-z-])/);
  if (!m) return null;
  const l = LANGS.find(x => x[0].toLowerCase() === m[1].toLowerCase());
  if (l) try { localStorage.setItem(KEY, l[0]); } catch (e) {}
  return l ? l[0] : null;
}
function stored(){
  let c = fromLink(); if (!c){ c = "en"; try { c = localStorage.getItem(KEY) || "en"; } catch (e) {} }
  if (!byCode(c)){ c = OLD[c] || "en"; try { localStorage.setItem(KEY, c); } catch (e) {} }
  return c;
}

let lang = stored(), dict = null, on = false;
const SCAN = (() => { try { return localStorage.getItem("nt.i18nscan") === "1"; } catch (e) { return false; } })();
const seen = SCAN ? new Set() : null;        /* scan mode (scripts/i18n.js): remember every English key shown */
/* numbers and trading pairs become {0}, {1} ... ("Open BTC/USDT" -> "Open {0}") */
const NUM = /\b[A-Z0-9]{2,12}\/[A-Z]{3,5}\b|\b[A-Z0-9]{2,10}(?:USDT|USDC)\b|[-+]?\d[\d,]*(?:\.\d+)?/g;
const ATTRS = ["placeholder", "title", "aria-label"];
const wrote = new WeakMap();                 /* text node -> text we wrote (so our own writes are ignored) */
const src = new WeakMap();                   /* text node -> English source */
const attrSrc = new WeakMap();               /* element -> {attr: [english, written]} */

const brand = () => { try { return (window.CONFIG && CONFIG.APP_NAME) || "NovaTrade"; } catch (e) { return "NovaTrade"; } };
function key(s){
  let k = s.replace(/\s+/g, " ").trim();
  const b = brand(); if (b !== "NovaTrade" && k.includes(b)) k = k.split(b).join("NovaTrade");
  return k;
}
/* translate one string; null = leave it as it is */
function tr(s){
  if (!s || !/[A-Za-z]/.test(s)) return null;
  const k = key(s); if (!k || k.length > 600) return null;
  const nums = []; const p = k.replace(NUM, m => { nums.push(m); return "{" + (nums.length - 1) + "}"; });
  if (seen) seen.add(nums.length ? p : k);
  if (!dict) return null;
  let v = dict[k];
  if (v == null && nums.length){ const t = dict[p]; if (t != null) v = t.replace(/\{(\d+)\}/g, (m, i) => nums[i] != null ? nums[i] : m); }
  if (v == null) v = plural(k);
  if (v == null || v === k) return null;
  const b = brand(); if (b !== "NovaTrade") v = v.split("NovaTrade").join(b);
  const lead = s.match(/^\s*/)[0], tail = s.match(/\s*$/)[0];
  return lead + v + tail;
}

/* keys whose English adds a word ending: "open position{1}" (s / ""), "Here {0} your" (is / are). They are matched with a pattern,
   and an ending that only makes sense in English ("s") is dropped when the translation is not in Latin letters. */
let PL = null, plFor = null;
function plural(k){
  if (plFor !== dict){ plFor = dict; PL = [];
    for (const key in dict) if (/[A-Za-z]\{\d+\}|^Here \{0\}/.test(key)){
      const glued = new Set(); let re = "";
      key.split(/(\{\d+\})/).forEach((part, j, all) => {
        const m = part.match(/^\{(\d+)\}$/);
        if (!m){ re += part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); return; }
        const prev = all[j - 1] || "";
        if (/[A-Za-z]$/.test(prev)){ glued.add(m[1]); re += "(?<p" + m[1] + ">[a-z]{0,3})"; }
        else if (j === 1 && prev === "Here ") re += "(?<p" + m[1] + ">is|are)";
        else re += "(?<p" + m[1] + ">.+?)";
      });
      try { PL.push([new RegExp("^" + re + "$"), key, glued]); } catch (e) {}
    }
  }
  if (!PL.length || k.length > 400) return null;
  for (const [re, key, glued] of PL){
    const m = re.exec(k); if (!m) continue;
    return dict[key].replace(/(.?)\{(\d+)\}/g, (all, before, i) => {
      const val = m.groups["p" + i]; if (val == null) return all;
      if ((glued.has(i) || /^(is|are)$/.test(val)) && !/[A-Za-z]/.test(before)) return before;   /* "好友{1}" -> "好友" */
      return before + val;
    });
  }
  return null;
}

const SKIP_TAG = /^(SCRIPT|STYLE|TEXTAREA|CODE|PRE|NOSCRIPT|CANVAS|TITLE)$/;
function blocked(el){
  if (!el) return true;
  if (document.body && document.body.classList.contains("adm-mode")) return true;
  for (let e = el; e && e.nodeType === 1; e = e.parentElement){
    if (SKIP_TAG.test(e.tagName) || e.isContentEditable) return true;
    if (e.hasAttribute("data-noi18n") || (e.classList && (e.classList.contains("lp") || e.id === "a2nav"))) return true;
  }
  return false;
}
const isAdmin = () => /^#\/admin/.test(location.hash) || (document.body && document.body.classList.contains("adm-mode"));

function doText(n){
  const w = wrote.get(n);
  if (w !== undefined && n.data === w) return;           /* our own text */
  const en = n.data; src.set(n, en); wrote.delete(n);
  if (!on && !seen) return;
  if (blocked(n.parentElement)) return;
  const t = tr(en);
  if (on && t != null && t !== en){ wrote.set(n, t); n.data = t; }
  /* Arabic / Urdu: a price or % on its own ("-16.47%") keeps its minus sign on the left */
  if (rtl && NUMONLY.test(en)){ const p = n.parentElement; if (p && INL.test(p.tagName) && !p.classList.contains("i18n-n")) p.classList.add("i18n-n"); }
}
const NUMONLY = /^[\s$€£¥₹+\-−–]*[\d.,]+[\s%xX×$KMBkmb+\-]*$/, INL = /^(SPAN|B|STRONG|SMALL|EM|I|LABEL|A|TD|BUTTON|SUP|SUB)$/;
let rtl = false;
function doAttrs(el){
  if (el.nodeType !== 1 || (!on && !seen)) return;
  let m = null;
  for (const a of ATTRS){
    if (!el.hasAttribute(a)) continue;
    const cur = el.getAttribute(a); m = m || attrSrc.get(el) || {};
    const r = m[a]; if (r && cur === r[1]) continue;
    if (blocked(el)) return;
    const t = tr(cur); m[a] = [cur, cur];
    if (on && t != null){ m[a][1] = t; el.setAttribute(a, t); }
  }
  if (m) attrSrc.set(el, m);
}
function walk(root){
  if (!root) return;
  if (root.nodeType === 3) return doText(root);
  if (root.nodeType !== 1 && root.nodeType !== 11) return;
  if (root.nodeType === 1 && blocked(root)) return;
  if (root.nodeType === 1) doAttrs(root);
  const it = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {acceptNode: n => n.nodeType === 1 && (SKIP_TAG.test(n.tagName) || n.hasAttribute("data-noi18n") || n.classList.contains("lp")) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT});
  for (let n = it.nextNode(); n; n = it.nextNode()){ if (n.nodeType === 3) doText(n); else doAttrs(n); }
}
/* put every node back to English (switching to English, or before switching to another language) */
function restore(root){
  const it = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  for (let n = it.nextNode(); n; n = it.nextNode()){
    if (n.nodeType === 3){ const w = wrote.get(n); if (w !== undefined && n.data === w){ const e = src.get(n); wrote.delete(n); if (e != null) n.data = e; } }
    else { const m = attrSrc.get(n); if (m) for (const a in m){ if (n.getAttribute(a) === m[a][1]) n.setAttribute(a, m[a][0]); m[a][1] = m[a][0]; } }
  }
}

let obs = null, title0 = null;
function observe(){
  if (obs || !document.body) return;
  obs = new MutationObserver(list => {
    if (isAdmin() && !seen) return;
    for (const r of list){
      if (r.type === "characterData") doText(r.target);
      else if (r.type === "attributes") doAttrs(r.target);
      else for (const n of r.addedNodes) walk(n);
    }
  });
  obs.observe(document.body, {subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS});
  const t = document.querySelector("title");
  if (t) new MutationObserver(fixTitle).observe(t, {childList: true, characterData: true, subtree: true});
}
function fixTitle(){
  const cur = document.title; if (cur === title0) return;
  if (!on || isAdmin()){ title0 = null; return; }
  /* "Page title · NovaTrade" style titles: translate each part */
  const out = cur.split(/(\s[·|–-]\s)/).map(p => tr(p) || p).join("");
  title0 = out; if (out !== cur) document.title = out;
}

/* dictionary: cached copy first (no English flash on start), then the network copy */
const CK = c => "nt.i18n." + c;
function cached(c){ try { const j = JSON.parse(localStorage.getItem(CK(c)) || "null"); return j && j._v === VER ? j : null; } catch (e) { return null; } }
function load(c){
  return fetch("i18n/" + c + ".json?v=" + VER, {cache: "no-cache"}).then(r => r.ok ? r.json() : null).then(j => {
    if (!j) return null; j._v = VER;
    try { Object.keys(localStorage).filter(k => k.startsWith("nt.i18n.") && k !== CK(c)).forEach(k => localStorage.removeItem(k)); localStorage.setItem(CK(c), JSON.stringify(j)); } catch (e) {}
    return j;
  }).catch(() => null);
}
function dirOf(c){ const l = byCode(c); return l && l[4] === "rtl" ? "rtl" : "ltr"; }
function applyHtml(c){
  const h = document.documentElement; h.lang = c === "hi-en" ? "en-IN" : c;
  h.dir = isAdmin() || (document.body && document.body.classList.contains("lp-mode")) ? "ltr" : dirOf(c);   /* admin and landing stay LTR */
  h.classList.toggle("rtl", h.dir === "rtl");
  rtl = h.dir === "rtl";
  /* Arabic / Urdu layout CSS is loaded only for those two languages */
  if (dirOf(c) === "rtl" && !document.getElementById("i18n-rtl")){ const l = document.createElement("link"); l.id = "i18n-rtl"; l.rel = "stylesheet"; l.href = "css/rtl.css?v=" + VER; document.head.appendChild(l); }
}
function translateAll(){ if (document.body){ walk(document.body); fixTitle(); } }

function use(c, d){
  lang = c; dict = c === "en" ? null : d; on = !!dict;
  applyHtml(c);
  if (document.body){ restore(document.body); if (on) translateAll(); }
  document.dispatchEvent(new CustomEvent("langchange", {detail: c}));
}
/* change language with a short cross-fade */
function set(c){
  c = byCode(c) ? c : "en";
  try { localStorage.setItem(KEY, c); } catch (e) {}
  const v = document.getElementById("view") || document.body;
  const swap = d => {
    if (!v || matchMedia("(prefers-reduced-motion: reduce)").matches) return use(c, d);
    v.classList.add("i18n-fade"); setTimeout(() => { use(c, d); requestAnimationFrame(() => v.classList.remove("i18n-fade")); }, 140);
  };
  if (document.body && document.body.classList.contains("lp-mode")){ lang = c; applyHtml(c); dict = c === "en" ? null : cached(c); on = !!dict; if (c !== "en" && !dict) load(c).then(j => { if (lang === c && j){ dict = j; on = true; } }); return Promise.resolve(); }   /* landing: just remember it */
  if (c === "en") return Promise.resolve(swap(null));
  const d = cached(c); if (d){ swap(d); return Promise.resolve(); }
  document.documentElement.classList.add("i18n-wait");
  return load(c).then(j => { document.documentElement.classList.remove("i18n-wait"); swap(j); });
}

/* start: the app hides #view until the first dictionary is ready (at most 1.5 s), so English never flashes */
function boot(){
  observe();
  applyHtml(lang);
  if (lang === "en"){ if (seen) translateAll(); return; }
  const d = cached(lang);
  if (d){ use(lang, d); load(lang).then(j => { if (j && lang !== "en" && JSON.stringify(j) !== JSON.stringify(d)) use(lang, j); }); return; }
  const h = document.documentElement; h.classList.add("i18n-wait");
  const done = setTimeout(() => h.classList.remove("i18n-wait"), 1500);
  load(lang).then(j => { clearTimeout(done); h.classList.remove("i18n-wait"); if (j && lang !== "en") use(lang, j); });
}
if (document.body) boot(); else document.addEventListener("DOMContentLoaded", boot, {once: true});
/* admin panel stays English and left-to-right */
addEventListener("hashchange", () => setTimeout(() => { applyHtml(lang); if (!isAdmin() && on) translateAll(); }, 0));

window.I18N = {
  LANGS, get lang(){ return lang; }, set, t: s => tr(String(s)) || String(s),
  current: () => byCode(lang) || LANGS[0], flag: (c, n = 20) => { const l = byCode(c) || LANGS[0]; return `<img class="i18n-flag" src="assets/flags/l/${l[1]}.svg" alt="" width="${n}" height="${Math.round(n * .75)}" loading="lazy" decoding="async">`; },
  keys: () => seen ? [...seen] : [], dir: () => dirOf(lang)
};
})();
