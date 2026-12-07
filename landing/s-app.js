/* Hero phone "app" screen: seven real app pages (Home, Markets, Up / Down, Futures, Assets, Prediction, AI Copy) shot from the real app by scripts/lp-shots.js:
   landing/shots/<lang>/<theme>-<page>.webp + landing/shots/meta.json. Each image = [fixed header strip h][page content][fixed bottom bar strip n]; meta.json says
   {lang:{theme:{page:{h, n, H}}}} (px at 360 wide, H = whole image). Like in the real app only the content scrolls (slowly, top to bottom, then the next page fades in);
   the header strip stays at the top and the bottom bar strip at the bottom. Theme = <html data-theme>, language = <html lang> (or the picker's saved choice);
   a change swaps the images IN PLACE (same page, same scroll position, no restart). */
{
const NT = window.NT = window.NT || {};
const PAGES = ["home", "markets", "updown", "futures", "assets", "predict", "copy"];
const CODES = ["en", "hi-en", "zh-CN", "zh-TW", "es", "pt-BR", "ru", "uk", "tr", "vi", "id", "th", "ko", "ja", "fr", "de", "ar", "ur", "bn", "fil"];
const LOW = Object.fromEntries(CODES.map(c => [c.toLowerCase(), c]));
const SCROLL = 4300, HOLD = 450, TAIL = 650, STILL = 3200;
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
const ease = p => p < .5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
let metaP = null;
const getMeta = () => metaP || (metaP = fetch("shots/meta.json").then(r => r.ok ? r.json() : {}).catch(() => ({})));
const loadImg = u => new Promise(res => { const im = new Image(); const to = setTimeout(() => res(null), 5000); im.onload = () => { clearTimeout(to); res(im); }; im.onerror = () => { clearTimeout(to); res(null); }; im.decoding = "async"; im.src = u; });

NT.def("app", {
  title: "App", keep: true, dur: 6e8, run() {},   /* everything is driven from init() so it also works with reduced motion */
  html: () => `<div class="ap-v">${PAGES.map(p => `<div class="ap-pg" data-p="${p}"><i class="ap-h"></i><div class="ap-b"><i class="ap-u"></i></div><i class="ap-n"></i></div>`).join("")}</div>`,
  async init(S) {
    if (!S.player || !S.player.vis) return;   /* off screen: nothing is loaded, nothing runs (Player re-inits when it comes into view) */
    const pgs = S.qa(".ap-pg"), view = S.q(".ap-v"), META = await getMeta(); if (!S.alive) return;
    let lang = curLang(), theme = curTheme(), cur = 0, t = 0, gen = 0, busy = true, last = 0;
    /* load the image of page i for the current language + theme and put it on the three layers (header strip, scrolling body, bottom strip) */
    async function paint(i) {
      const pg = pgs[i], p = PAGES[i], l0 = lang, t0 = theme; let l = l0, im = await loadImg(url(l, t0, p));
      if (!im && l !== "en") { l = "en"; im = await loadImg(url(l, t0, p)); }
      if (!im || !S.alive) return false;
      const T = Math.round(im.naturalHeight / im.naturalWidth * 360), m = (((META[l] || {})[t0] || {})[p]) || {}, h = Math.min(+m.h || 0, T), n = Math.min(+m.n || 0, T - h);
      const st = pg.style; st.setProperty("--u", `url("${im.src}")`); st.setProperty("--h", h + "px"); st.setProperty("--n", n + "px"); st.setProperty("--T", T + "px"); st.setProperty("--bh", (T - h - n) + "px");
      pg._room = Math.max(0, T - h - n - (view.clientHeight - h - n)); pg.dataset.k = l0 + "|" + t0; return true;
    }
    const warm = i => { loadImg(url(lang, theme, PAGES[i])); };
    const setY = (pg, y) => { const u = pg.querySelector(".ap-u"); if (u) u.style.transform = y ? `translate3d(0,${y.toFixed(1)}px,0)` : ""; };
    async function go(i) {
      const my = ++gen; busy = true;
      let ok = await paint(i); if (my !== gen || !S.alive) return;
      if (pgs[i].dataset.k !== lang + "|" + theme) { ok = await paint(i); if (my !== gen || !S.alive) return; }   /* language or theme changed while it loaded */
      if (!ok) { cur = i; t = 0; busy = false; return; }
      setY(pgs[i], 0); pgs.forEach(m => m.classList.toggle("on", m === pgs[i])); cur = i; t = 0; busy = false;
      warm((i + 1) % PAGES.length);
    }
    /* language / theme change: swap the images of the page on screen in place (scroll position + timer stay), the others reload on their turn */
    async function restyle() {
      const l = curLang(), th = curTheme(); if (l === lang && th === theme) return; lang = l; theme = th;
      pgs.forEach((m, i) => { if (i !== cur) { m.style.removeProperty("--u"); delete m.dataset.k; } });
      if (!busy) { await paint(cur); if (S.alive && pgs[cur].dataset.k !== lang + "|" + theme) await paint(cur); }
    }
    const mo = new MutationObserver(() => { if (!S.alive) return mo.disconnect(); restyle(); });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "lang"] });
    S.every(1500, () => { if (!S.alive) mo.disconnect(); else restyle(); });   /* also catches a language saved without an <html lang> change */
    S.loop(el => {
      const dt = Math.min(100, el - last); last = el; if (busy) return;
      t += dt; const pg = pgs[cur], room = pg._room || 0, still = reduce() || room < 40;
      if (still) { if (t > STILL) go((cur + 1) % PAGES.length); return; }
      const p = Math.min(1, Math.max(0, (t - HOLD) / SCROLL)); setY(pg, -room * ease(p));
      if (t > HOLD + SCROLL + TAIL) go((cur + 1) % PAGES.length);
    });
    go(0);
  }
});
}
