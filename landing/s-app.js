/* Hero phone "app" screen: five real app pages (Home, Markets, Up / Down, Futures, Assets) as screenshots from landing/shots/<lang>/<theme>-<page>.webp
   (made by scripts/lp-shots.js). Each page scrolls slowly top to bottom, then crossfades to the next one, in a loop.
   Theme = <html data-theme>, language = <html lang> (or the picker's saved choice); both are watched, so a change swaps the images at once. */
{
const NT = window.NT = window.NT || {};
const PAGES = ["home", "markets", "updown", "futures", "assets"];
const CODES = ["en", "hi-en", "zh-CN", "zh-TW", "es", "pt-BR", "ru", "uk", "tr", "vi", "id", "th", "ko", "ja", "fr", "de", "ar", "ur", "bn", "fil"];
const LOW = Object.fromEntries(CODES.map(c => [c.toLowerCase(), c]));
const SCROLL = 4300, HOLD = 450, FADE = 600;
const reduce = () => { try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; } };
const norm = v => {
  v = String(v || "").trim().replace(/_/g, "-").toLowerCase(); if (!v) return "";
  if (LOW[v]) return LOW[v];
  const p = v.split("-")[0];
  return { zh: v.includes("tw") || v.includes("hant") || v.includes("hk") ? "zh-TW" : "zh-CN", pt: "pt-BR", hi: "hi-en", tl: "fil", en: v === "en-in" ? "hi-en" : "en" }[p] || LOW[p] || "";
};
const curLang = () => {
  let l = norm(document.documentElement.lang);
  if (!l || l === "en") { try { const s = norm(localStorage.getItem("nt-lp-lang")); if (s) l = s; } catch {} }
  return l || "en";
};
const curTheme = () => document.documentElement.dataset.theme === "dark" ? "dark" : "light";
const url = (lang, theme, page) => `shots/${lang}/${theme}-${page}.webp`;

NT.def("app", {
  title: "App", keep: true, dur: 6e8, run() {},   /* everything is driven from init() so it also works with reduced motion */
  html: () => `<div class="ap-v">${PAGES.map(p => `<img class="ap-i" data-p="${p}" alt="" width="360" decoding="async" draggable="false">`).join("")}</div>`,
  init(S) {
    if (!S.player || !S.player.vis) return;   /* off screen: nothing is loaded, nothing runs (Player re-inits when it comes into view) */
    const imgs = S.qa(".ap-i"), pre = new Image();
    let lang = curLang(), theme = curTheme(), idx = 0, tm = 0, run = 0;
    const load = (img, l, t) => { const u = url(l, t, img.dataset.p); if (img.getAttribute("src") !== u) { img.removeAttribute("src"); img.src = u; img.onerror = () => { if (l !== "en") img.src = url("en", t, img.dataset.p); }; } };
    const ready = img => img.complete && img.naturalWidth ? Promise.resolve() : new Promise(r => { const d = () => r(); img.addEventListener("load", d, { once: true }); img.addEventListener("error", d, { once: true }); setTimeout(d, 4000); });
    async function show(i) {
      const my = ++run; idx = i; const img = imgs[i];
      load(img, lang, theme); await ready(img); if (my !== run || !S.alive) return;
      imgs.forEach(m => { if (m !== img) m.classList.remove("on"); });
      img.style.transition = "none"; img.style.transform = "translateY(0)"; void img.offsetWidth; img.style.transition = "";
      img.classList.add("on");
      const next = (i + 1) % PAGES.length; pre.src = url(lang, theme, PAGES[next]);   /* warm the next image before it is needed */
      const room = Math.max(0, img.naturalHeight / img.naturalWidth * 360 - 760), still = reduce() || room < 40;
      if (!still) tm = setTimeout(() => { if (my !== run || !S.alive) return; img.style.transition = `opacity ${FADE}ms ease, transform ${SCROLL}ms cubic-bezier(.45,0,.55,1)`; img.style.transform = `translateY(${-room}px)`; }, HOLD);
      tm = setTimeout(() => { if (my === run && S.alive) show(next); }, still ? 3200 : HOLD + SCROLL + 650);
    }
    const mo = new MutationObserver(() => {
      if (!S.alive) return mo.disconnect();
      const l = curLang(), t = curTheme(); if (l === lang && t === theme) return;
      lang = l; theme = t; imgs.forEach(m => { if (m !== imgs[idx]) m.removeAttribute("src"); });   /* only the current page is kept, the rest load again on their turn */
      show(idx);
    });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "lang"] });
    S.every(1500, () => { if (!S.alive) { mo.disconnect(); return; } const l = curLang(), t = curTheme(); if (l !== lang || t !== theme) { lang = l; theme = t; show(idx); } });   /* also catches a language saved without an <html lang> change */
    show(0);
  }
});
}
