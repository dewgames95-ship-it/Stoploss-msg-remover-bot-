/* v7.5 SPARK: interactive ROI / PnL area chart used by copy trading, API trade and PnL pages.
   SPARK.attach(el, pts, opts) draws into el (replaces its content) and returns {update(pts), destroy()}.
   pts  = [{t: ms, roi: %, pnl: USDT}]   opts = {h: px height (default 52), color: css colour / var(), key: "roi" | "pnl"}
   Tap or drag on the chart: dashed vertical line + dot + tooltip (date, ROI %, PnL USDT); a light haptic each time the
   point under the finger changes (throttled). Vertical page scroll still works (touch-action: pan-y). */
(function(){
"use strict";
let uid = 0;
const p2 = n => String(n).padStart(2, "0");
const sg = (v, d = 2) => (v > 0 ? "+" : v < 0 ? "-" : "") + Math.abs(v).toLocaleString("en-US", {minimumFractionDigits: d, maximumFractionDigits: d});
function dLabel(t, span){
  const d = new Date(t); if (isNaN(d)) return "";
  if (span < 2 * 864e5) return p2(d.getHours()) + ":" + p2(d.getMinutes());
  return (window.U && U.dateStr) ? U.dateStr(t) : (d.getMonth() + 1) + "-" + d.getDate();
}
function tick(){ try { if (window.U && U.store && U.store.s && U.store.s.settings && U.store.s.settings.haptic === false) return; if (navigator.vibrate && !document.hidden) navigator.vibrate(4); } catch {} }

function attach(el, pts, opts = {}){
  if (!el) return null;
  if (el.__spark) el.__spark.destroy();
  const id = "spk" + (++uid), H = opts.h || 52, key = opts.key || "roi", color = opts.color || "var(--up)";
  el.classList.add("spk-w"); el.classList.toggle("spk-sm", H < 80); el.style.height = H + "px";
  el.innerHTML = `<svg class="spk-svg" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".28"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs><path class="spk-a" fill="url(#${id})"/><path class="spk-l" fill="none" stroke="${color}"/></svg><i class="spk-v"></i><i class="spk-d" style="--c:${color}"></i><div class="spk-tt" role="status" aria-live="polite"></div>`;
  const svg = el.querySelector("svg"), pa = el.querySelector(".spk-a"), pl = el.querySelector(".spk-l"), vl = el.querySelector(".spk-v"), dot = el.querySelector(".spk-d"), tt = el.querySelector(".spk-tt");
  let P = (pts || []).filter(p => p && isFinite(+p[key])), W = 0, xs = [], ys = [], cur = -1, lastBuzz = 0, hideT = 0, down = false;

  function draw(){
    W = el.clientWidth || 0; el.classList.toggle("spk-sm", H < 80 && W >= 300); if (!W || P.length < 2){ pa.setAttribute("d", ""); pl.setAttribute("d", ""); return; }
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`); svg.setAttribute("width", W); svg.setAttribute("height", H);
    const v = P.map(p => +p[key]); let lo = Math.min(...v), hi = Math.max(...v); if (hi - lo < 1e-9){ hi += 1; lo -= 1; }
    const pad = 3, n = P.length;
    xs = v.map((_, i) => i / (n - 1) * W); ys = v.map(y => pad + (hi - y) / (hi - lo) * (H - 2 * pad));
    let d = "M" + xs[0].toFixed(1) + " " + ys[0].toFixed(1); for (let i = 1; i < n; i++) d += "L" + xs[i].toFixed(1) + " " + ys[i].toFixed(1);
    pl.setAttribute("d", d); pa.setAttribute("d", d + `L${W} ${H}L0 ${H}Z`);
    if (cur >= 0) show(Math.min(cur, n - 1), true);
  }
  function show(i, quiet){
    if (i < 0 || !xs.length) return; cur = i; const p = P[i], x = xs[i], y = ys[i];
    vl.style.transform = `translateX(${x}px)`; dot.style.transform = `translate(${x}px,${y}px)`; el.classList.add("spk-on");
    const span = (P[P.length - 1].t || 0) - (P[0].t || 0), roi = +p.roi || 0, pnl = +p.pnl || 0, cls = v => v > 0 ? "up" : v < 0 ? "down" : "";
    tt.innerHTML = `<span>${dLabel(p.t, span)}</span><b class="num ${cls(pnl)}">${sg(pnl)} USDT</b><b class="num ${cls(roi)}">${sg(roi)}%</b>`;
    el.classList.toggle("spk-lo", y < H / 2); const tw = tt.offsetWidth || 96; tt.style.transform = `translateX(${Math.max(0, Math.min(W - tw, x - tw / 2))}px)`;
    if (!quiet){ const now = Date.now(); if (now - lastBuzz > 45){ lastBuzz = now; tick(); } }
  }
  function hide(){ cur = -1; el.classList.remove("spk-on"); }
  const idxAt = cx => { const r = el.getBoundingClientRect(); if (!xs.length) return -1; return Math.max(0, Math.min(xs.length - 1, Math.round((cx - r.left) / (r.width || 1) * (xs.length - 1)))); };
  const move = e => { if (e.pointerType === "mouse" && !down && e.type === "pointermove"){ const i = idxAt(e.clientX); if (i !== cur) show(i); return; } if (!down) return; const i = idxAt(e.clientX); if (i !== cur) show(i); };
  const start = e => { down = true; clearTimeout(hideT); const i = idxAt(e.clientX); show(i, i === cur); };
  const end = e => { down = false; clearTimeout(hideT); if (e.pointerType !== "mouse") hideT = setTimeout(hide, 2500); };
  if (opts.static) el.classList.add("spk-static");   /* display only: no tap / hover tooltip (home cards) */
  else {
  el.addEventListener("pointerdown", start); el.addEventListener("pointermove", move);
  el.addEventListener("pointerup", end); el.addEventListener("pointercancel", end);
  el.addEventListener("pointerleave", e => { if (e.pointerType === "mouse"){ down = false; hide(); } });
  }
  const ro = window.ResizeObserver ? new ResizeObserver(() => { if (el.clientWidth !== W) draw(); }) : null; if (ro) ro.observe(el);
  draw(); if (!W) requestAnimationFrame(draw);
  const api = {
    update(np){ P = (np || []).filter(p => p && isFinite(+p[key])); draw(); },
    destroy(){ clearTimeout(hideT); if (ro) ro.disconnect(); el.removeEventListener("pointerdown", start); el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", end); el.removeEventListener("pointercancel", end); el.__spark = null; }
  };
  el.__spark = api; return api;
}
window.SPARK = {attach};
})();
