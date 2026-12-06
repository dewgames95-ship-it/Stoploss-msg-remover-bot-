/* "Extra indicators" showcase: three small chart mockups drawn as inline SVG (no images), themed through CSS variables.
   data-ind = sr (Support / Resistance), liq (Liquidation), ai (AI Forecast). Same candles in each frame, seeded so they never change. */
(() => {
const NS = "http://www.w3.org/2000/svg";
const W = 340, H = 236, AX = 52, PL = 8, PT = 20, PB = 14;
const rng = seed => { let s = seed >>> 0 || 1; return () => (s = s * 16807 % 2147483647) / 2147483647; };
const fmt = v => v.toLocaleString("en-US", {maximumFractionDigits: 0});
function candles(n, seed){
  const R = rng(seed), out = []; let p = 96100;
  for (let i = 0; i < n; i++){
    const wave = Math.sin(i / 4.2) * 70 + Math.sin(i / 9) * 90;
    const o = p, c = o + (R() - .46) * 150 + wave * .12;
    out.push({o, c, h: Math.max(o, c) + R() * 70, l: Math.min(o, c) - R() * 70}); p = c;
  }
  return out;
}
const el = (t, a, kids) => { const e = document.createElementNS(NS, t); for (const k in a) e.setAttribute(k, a[k]); if (kids) e.innerHTML = kids; return e; };
function frame(host, kind){
  const nb = kind === "ai" ? 26 : 34, C = candles(nb, kind === "liq" ? 21 : kind === "ai" ? 8 : 14);
  const fut = kind === "ai" ? 11 : 0, total = nb + fut;
  const hi = Math.max(...C.map(k => k.h)) + (kind === "ai" ? 470 : 140), lo = Math.min(...C.map(k => k.l)) - 90;
  const cw = (W - AX - PL * 2) / total, y = v => PT + (hi - v) / (hi - lo) * (H - PT - PB), x = i => PL + i * cw;
  const svg = el("svg", {viewBox: `0 0 ${W} ${H}`, class: "ind-svg", "aria-hidden": "true", focusable: "false"});
  let g = "";
  /* grid + price axis */
  for (let k = 0; k < 5; k++){ const yy = PT + k * (H - PT - PB) / 4, v = hi - k * (hi - lo) / 4; g += `<line class="gl" x1="0" x2="${W - AX}" y1="${yy}" y2="${yy}"/><text class="ax" x="${W - AX + 6}" y="${yy + 3.5}">${fmt(v)}</text>`; }
  const R1 = Math.max(...C.slice(4, 30).map(k => k.h)) - 20, S1 = Math.min(...C.slice(2, 28).map(k => k.l)) + 20;
  if (kind === "sr"){
    g += `<rect class="zr" x="0" y="${y(R1 + 60)}" width="${W - AX}" height="${y(R1 - 60) - y(R1 + 60)}"/><line class="lr" x1="0" x2="${W - AX}" y1="${y(R1)}" y2="${y(R1)}"/>`;
    g += `<rect class="zs" x="0" y="${y(S1 + 60)}" width="${W - AX}" height="${y(S1 - 60) - y(S1 + 60)}"/><line class="ls" x1="0" x2="${W - AX}" y1="${y(S1)}" y2="${y(S1)}"/>`;
  }
  if (kind === "liq"){
    const L = [[hi - (hi - lo) * .12, .55, "s"], [hi - (hi - lo) * .27, .9, "s"], [hi - (hi - lo) * .41, .4, "s"], [lo + (hi - lo) * .33, .7, "l"], [lo + (hi - lo) * .2, 1, "l"], [lo + (hi - lo) * .09, .5, "l"]];
    L.forEach(([v, w, t]) => { g += `<rect class="lq ${t}" x="${W - AX - 118 * w}" y="${y(v) - 4}" width="${118 * w}" height="8" rx="2"/>`; });
  }
  /* candles */
  C.forEach((k, i) => { const up = k.c >= k.o, cx = x(i) + cw / 2, bw = Math.max(2, cw * .62), yt = y(Math.max(k.o, k.c)), yb = y(Math.min(k.o, k.c));
    g += `<g class="${up ? "cu" : "cd"}"><line x1="${cx}" x2="${cx}" y1="${y(k.h)}" y2="${y(k.l)}"/><rect x="${cx - bw / 2}" y="${yt}" width="${bw}" height="${Math.max(1.4, yb - yt)}" rx=".6"/></g>`; });
  const last = C[C.length - 1], lx = x(nb - 1) + cw / 2, ly = y(last.c);
  if (kind === "ai"){
    const tgt = last.c + 520, pts = [], up = [], dn = [];
    for (let i = 0; i <= fut; i++){ const t = i / fut, mid = last.c + (tgt - last.c) * (1 - Math.pow(1 - t, 1.6)) + Math.sin(i * 1.3) * 22 * t, sp = 40 + 210 * t; pts.push([lx + i * cw, y(mid)]); up.push([lx + i * cw, y(mid + sp)]); dn.push([lx + i * cw, y(mid - sp)]); }
    const poly = up.concat(dn.slice().reverse()).map(p => p[0].toFixed(1) + "," + p[1].toFixed(1)).join(" ");
    g += `<polygon class="fb" points="${poly}"/><polyline class="fl" points="${pts.map(p => p[0].toFixed(1) + "," + p[1].toFixed(1)).join(" ")}"/>`;
    const ex = pts[pts.length - 1];
    g += `<circle class="fd" cx="${ex[0]}" cy="${ex[1]}" r="4"/><line class="nw" x1="${lx}" x2="${lx}" y1="${PT - 8}" y2="${H - PB}"/>`;
    g += `<g transform="translate(10,${PT + 4})"><rect class="pl" width="108" height="22" rx="11"/><path class="sp" transform="translate(11,11) scale(.55)" d="M0-9 2.4-2.4 9 0 2.4 2.4 0 9-2.4 2.4-9 0-2.4-2.4z"/><text class="pt" x="23" y="15">${NTT.h("ind.fc", {n: "+0.5%"})}</text></g>`;
  }
  /* last price tag */
  g += `<line class="pl-l" x1="${lx}" x2="${W - AX}" y1="${ly}" y2="${ly}"/><rect class="tg" x="${W - AX}" y="${ly - 9}" width="${AX - 2}" height="18" rx="4"/><text class="tt" x="${W - AX + (AX - 2) / 2}" y="${ly + 3.5}">${fmt(last.c)}</text>`;
  if (kind === "sr"){
    g += `<g transform="translate(8,${y(R1) - 21})"><rect class="bd r" width="92" height="17" rx="5"/><text class="bt" x="8" y="12">${NTT.h("ind.res", {v: fmt(R1)})}</text></g>`;
    g += `<g transform="translate(8,${y(S1) + 4})"><rect class="bd s" width="86" height="17" rx="5"/><text class="bt" x="8" y="12">${NTT.h("ind.sup", {v: fmt(S1)})}</text></g>`;
  }
  if (kind === "liq"){
    g += `<g transform="translate(10,${PT + 4})"><rect class="bd o" width="144" height="17" rx="5"/><text class="bt" x="8" y="12">${NTT.h("ind.liq24", {v: "$182.4M"})}</text></g>`;
  }
  svg.innerHTML = g;
  /* header like the app's chart: pair, timeframe, indicator chips */
  const chips = [[NTT.h("ud.st"), 0], [NTT.h("ud.sr"), kind === "sr"], [NTT.h("ud.liq"), kind === "liq"], [NTT.h("ind.ai"), kind === "ai"]];
  const hd = document.createElement("div"); hd.className = "ind-hd";
  hd.innerHTML = `<div class="ind-pair"><b>BTC/USDT</b><span>15m</span></div><div class="ind-chips">${chips.map(([n, on]) => `<span class="${on ? "on" : ""}">${n}</span>`).join("")}</div>`;
  host.appendChild(hd); host.appendChild(svg);
  /* label pills were drawn for the English width: grow each one when the (translated) text is wider */
  svg.querySelectorAll("g > rect.pl, g > rect.bd").forEach(r => { const t = r.parentNode.querySelector("text"), w = t && t.getComputedTextLength ? t.getComputedTextLength() : 0; const need = Math.ceil(w + (r.classList.contains("pl") ? 23 + 12 : 16)); if (w > 0 && need > +r.getAttribute("width")) r.setAttribute("width", need); });
}
/* (re)draw all three frames: called once now and again by site.js after every language change */
window.NTIND = () => document.querySelectorAll(".ind-fr[data-ind]").forEach(h => { h.textContent = ""; frame(h, h.dataset.ind); });
window.NTIND();
})();
