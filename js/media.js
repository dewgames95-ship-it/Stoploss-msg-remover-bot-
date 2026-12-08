/* ===== v9.2 Media helpers (window.NTMedia). Admin > Media saves localStorage nt_media (public config, synced like nt_banners):
   {wd:{<lang>:{url,w,h,dur}}, atConn:{<lang>:{url,w,h}}, atImgs:{<lang>:[{url,w,h,cap}]}}. Nothing set = every screen stays as it was. ===== */
(function(){
const KEY = "nt_media";
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const load = () => { try { const v = JSON.parse(localStorage.getItem(KEY)); return v && typeof v === "object" ? v : {}; } catch { return {}; } };
let CF = load();
const subs = new Set();
const fire = () => subs.forEach(f => { try { f(CF); } catch {} });
addEventListener("storage", e => { if (e.key === KEY){ CF = load(); fire(); } });
/* same-tab writes (cloud sync / admin save) do not fire "storage": watch the raw value cheaply */
let raw = ""; try { raw = localStorage.getItem(KEY) || ""; } catch {}
setInterval(() => { let r = ""; try { r = localStorage.getItem(KEY) || ""; } catch {} if (r !== raw){ raw = r; CF = load(); fire(); } }, 2000);
const lang = () => { try { return (window.I18N && I18N.lang) || localStorage.getItem("nt.lang") || "en"; } catch { return "en"; } };
const okUrl = u => typeof u === "string" && (/^\/media\/[\w\-./%]+$/.test(u) || /^https:\/\/[^\s"'<>()]+$/i.test(u));
const dim = (w, h) => { w = +w; h = +h; return w > 0 && h > 0 ? {w, h} : {w: 16, h: 9}; };
function pick(sec){
  const m = (CF && CF[sec]) || {}, l = lang();
  const arr = x => Array.isArray(x) ? x.filter(Boolean) : x;
  const a = arr(m[l]), e = arr(m.en);
  const v = a != null && !(Array.isArray(a) && !a.length) ? a : e;
  if (Array.isArray(v)) return v.length ? v : null;
  return v && typeof v === "object" && okUrl(v.url) ? v : null;
}
function imgHtml(it, cap){
  if (!it || !okUrl(it.url)) return "";
  const d = dim(it.w, it.h), t = String(cap != null ? cap : it.cap || "");
  return `<div class="ntm-img" style="aspect-ratio:${d.w}/${d.h}"><img src="${esc(it.url)}" alt="${esc(t)}" loading="lazy" decoding="async" draggable="false" data-oe="rm"></div>`;
}
function imgsHtml(list){
  return (Array.isArray(list) ? list : []).filter(it => it && okUrl(it.url)).slice(0, 2).map(it => `<figure class="ntm-fig">${imgHtml(it)}${it.cap ? `<figcaption>${esc(String(it.cap).slice(0, 200))}</figcaption>` : ""}</figure>`).join("");
}
function videoCard(it){
  if (!it || !okUrl(it.url)) return "";
  const d = dim(it.w, it.h);
  return `<div class="ntm-vid"><div class="ntm-vf" style="aspect-ratio:${d.w}/${d.h}"><video src="${esc(it.url)}" playsinline webkit-playsinline controls preload="metadata" controlsList="nodownload" disablepictureinpicture></video></div></div>`;
}
/* play with sound at >= 90% visible, pause below 50%, pause on hidden tab / unmount; muted fallback unmuted by the first tap */
function mountVideos(root){
  const vids = [...(root || document).querySelectorAll(".ntm-vf video")];
  if (!vids.length) return () => {};
  const offs = [];
  vids.forEach(v => {
    let ratio = 0, held = false, tapOff = null;
    const unmuteOnTap = () => {
      if (tapOff) return;
      const f = () => { v.muted = false; tapOff && tapOff(); };
      ["pointerdown", "touchstart", "click", "keydown"].forEach(e => document.addEventListener(e, f, true));
      tapOff = () => { ["pointerdown", "touchstart", "click", "keydown"].forEach(e => document.removeEventListener(e, f, true)); tapOff = null; };
    };
    const play = () => {
      if (document.hidden) return;
      let p; try { p = v.play(); } catch { return; }
      if (p && p.catch) p.catch(() => {
        if (!v.isConnected || document.hidden) return;
        v.muted = true; unmuteOnTap();
        try { const q = v.play(); q && q.catch && q.catch(() => {}); } catch {}
      });
    };
    const pause = () => { try { v.pause(); } catch {} };
    v.addEventListener("pause", () => { if (ratio >= 0.9 && !document.hidden && !v.ended) held = true; });
    v.addEventListener("play", () => { held = false; });
    const io = "IntersectionObserver" in window ? new IntersectionObserver(es => {
      ratio = es[es.length - 1].intersectionRatio;
      if (ratio >= 0.9){ if (v.paused && !held && !v.ended) play(); }
      else if (ratio < 0.5){ held = false; if (!v.paused) pause(); }
    }, {threshold: [0, 0.25, 0.5, 0.75, 0.9, 1]}) : null;
    if (io) io.observe(v);
    const vis = () => { if (document.hidden) pause(); else if (ratio >= 0.9 && v.paused && !held && !v.ended) play(); };
    document.addEventListener("visibilitychange", vis);
    offs.push(() => { io && io.disconnect(); document.removeEventListener("visibilitychange", vis); tapOff && tapOff(); pause(); try { v.removeAttribute("src"); v.load(); } catch {} });
  });
  return () => offs.splice(0).forEach(f => { try { f(); } catch {} });
}
/* Withdraw screens: add the video card under the page content and bind it (nothing set -> page returned untouched) */
function wrapPage(p){
  const it = p && pick("wd");
  if (!it || !p.html) return p;
  const card = `<div class="ntm-wd">${videoCard(it)}</div>`;
  p.html = /<div class="wd-bar">/.test(p.html) ? p.html.replace('<div class="wd-bar">', card + '<div class="wd-bar">') : p.html + card;
  const m0 = p.mount;
  p.mount = function(r){
    const res = m0 ? m0.call(this, r) : undefined, self = this;
    const off = mountVideos(r);
    const hook = () => { const prev = self.unmount; self.unmount = () => { off(); if (typeof prev === "function") prev.call(self); }; };
    hook();                                                       /* sync mounts */
    if (res && typeof res.then === "function") res.then(hook, hook);   /* async mounts set this.unmount after an await: wrap again once they are done */
    return res;
  };
  return p;
}
window.NTMedia = {get: () => CF, pick, videoCard, mountVideos, imgsHtml, imgHtml, onChange: f => { if (typeof f === "function"){ subs.add(f); return () => subs.delete(f); } }, wrapPage};
})();
