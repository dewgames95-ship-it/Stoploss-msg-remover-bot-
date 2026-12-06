{
const {ic, fmt, sgn, coin, ease, rng, nav, strip} = NT.ui;
NT.def("updown", {
  title: "Up / Down", dur: 13000,
  html: () => `${strip([[NTT.h("app.updown")], [NTT.h("app.cfd")], [NTT.h("app.prediction"), true], [NTT.h("app.moneygame"), true]], 0)}
  <div class="ud-head">
    <div class="ud-pair"><b>BTC/USDT</b><span class="ud-pay">92%</span>${ic("chev", 18, 2.2)}</div>
    <div class="ud-fee">${NTT.h("m.fee0")}</div>
    <div class="ud-ico">${ic("bell", 22, 1.8)}${ic("candle", 22, 1.8)}</div>
    <div class="ud-px"><b class="up" id="udp">96,412.30</b><span>$<u style="text-decoration:none" id="udu">96,380.12</u><i id="udc">+1.32%</i></span></div>
    <div class="ud-st"><div><span>${NTT.h("ud.hi")}</span><b>97,314.31</b></div><div><span>${NTT.h("ud.lo")}</span><b>94,832.87</b></div><div><span>${NTT.h("ud.sent")}</span><b><span class="up">68%</span> / <span class="dn">32%</span></b></div></div>
  </div>
  <div class="ud-tf"><span data-tf="t">${NTT.h("ud.time")}</span><span data-tf="1s">1s</span><span data-tf="5s">5s</span><span data-tf="30s" class="on">30s</span><span data-tf="1m">1m</span><span data-tf="15m">15m</span><div class="ud-tl">${ic("ruler", 18, 1.8)}${ic("pen", 18, 1.8)}${ic("sliders", 18, 1.8)}${ic("expand", 18, 1.8)}</div></div>
  <div class="ud-chart" id="udch"><canvas id="udcv"></canvas></div>
  <div class="ud-ord" id="udord">
    <div class="ud-o0">${ic("clock", 16, 2)}<span>${NTT.h("ud.noord")}</span></div>
    <div class="ud-o1">${coin("btc", 16)}<span>BTC/USDT</span><span class="ud-dir">${NTT.h("ud.dir", {n: 10})}</span><span class="ud-cd" id="udcd">${ic("clock", 14, 2.2)}<span>00:15</span></span><span class="ud-pl" id="udpl">+9.20</span><span class="ud-cl" id="udcl">${NTT.h("ud.closed", {a: "9.20"})}</span></div>
  </div>
  <div class="ud-ind"><span data-ind="st">${NTT.h("ud.st")}</span><span>${NTT.h("ud.sr")}</span><span>${NTT.h("ud.liq")}</span><span class="ud-set">${ic("sliders", 20, 1.8)}</span></div>
  <div class="ud-card">
    <div class="ud-inv">
      <span class="ud-sq">${ic("minus", 16, 2.4)}</span>
      <div class="ud-mid"><em>${NTT.h("ud.invest")}</em><b><u style="text-decoration:none" id="udiv">1</u><i>USDT</i></b></div>
      <span class="ud-sq">${ic("plus", 16, 2.4)}</span><span class="ud-max">${NTT.h("ud.max")}</span>
      <div class="ud-q">${["0.1", "0.5", "1", "2", "5", "10"].map(v => `<span data-q="${v}" class="${v === "1" ? "on" : ""}">${v}</span>`).join("")}</div>
    </div>
    <div class="ud-pc"><small>${NTT.h("ud.payout")}</small><b id="udpo">1.92</b><i>USDT</i><em id="udpf">${NTT.h("ud.profit", {n: 92})}</em></div>
  </div>
  <div class="ud-go"><span class="nt-btn up" id="udup">${ic("up", 18)}${NTT.h("ud.up")}</span><span class="nt-btn dn" id="uddn">${ic("down", 18)}${NTT.h("ud.down")}</span></div>
  ${nav("updown")}`,
  async run(S){
    const R = rng(11), t0 = performance.now();
    const cvEl = S.q("#udcv"), wrap = S.q("#udch"), pEl = S.q("#udp"), uEl = S.q("#udu"), cEl = S.q("#udc"), ord = S.q("#udord");
    const at = async ms => { const d = ms - (performance.now() - t0); if (d > 0) await S.wait(d); };
    const pad = n => String(n).padStart(2, "0");
    let ch, P = 0, ticks = 0, ord0 = null, tgt = null;
    /* clean SuperTrend trail drawn here (clamped inside the plot); fades in with st.stA */
    const stLine = (g, c) => { const a = ch.st.stA || 0; if (a <= 0) return; const css = k => getComputedStyle(cvEl).getPropertyValue(k).trim();
      const nb = Math.ceil(ch.st.bars), vis = ch.C.slice(-nb); let prev = null; g.save(); g.lineWidth = 1.8; g.globalAlpha = Math.min(1, a);
      vis.forEach((k, i) => { const w = vis.slice(Math.max(0, i - 3), i + 1), bull = k.c >= (vis[Math.max(0, i - 4)] || k).c;
        let v = bull ? Math.min(...w.map(z => z.l)) - 8 : Math.max(...w.map(z => z.h)) + 8; if (prev && prev.bull === bull) v = bull ? Math.max(v, prev.v) : Math.min(v, prev.v); const xx = c.x0 + i * c.cw + c.cw / 2, yy = Math.min(c.H - 10, Math.max(8, c.y(v)));
        if (prev && prev.bull === bull){ g.strokeStyle = bull ? css("--up") : css("--down"); g.beginPath(); g.moveTo(prev.x, prev.y); g.lineTo(xx, yy); g.stroke(); }
        prev = {x: xx, y: yy, bull, v}; }); g.restore(); };
    const mk = (seed, base, bars, vol) => { if (ch) ch.stop(); ch = NT.chart(cvEl, {base, n: 140, bars, vol, seed, dp: 2, timer: "00:41", now: true, nowAt: .72, onDraw: (g, c) => stLine(g, c)}); P = ch.last(); show(0); };
    const show = d => { pEl.textContent = fmt(P); uEl.textContent = fmt(P * .99967); pEl.className = d >= 0 ? "up" : "dn"; if (d){ pEl.classList.remove("nt-flashu", "nt-flashd"); void pEl.offsetWidth; pEl.classList.add(d > 0 ? "nt-flashu" : "nt-flashd"); } };
    mk(9, 96300, 44, .0005);
    S.every(500, () => {
      ticks++;
      let mv = (R() - .5) * P * .00022;
      if (tgt) mv = (tgt() - P) * .35 + (R() - .3) * P * .00005;
      else mv += (96412 - P) * .004;
      const prev = P; P += mv; if (ord0 && P < ord0.px + 3) P = ord0.px + 3 + R() * 4;
      ch.tick(P); show(P - prev);
      const rem = 60 - ((performance.now() - t0) / 1000 + 19) % 60; ch.set({timer: "00:" + pad(Math.floor(rem))});
      if (ticks % 6 === 0) ch.next();
      if (ord0){ const win = P > ord0.px; S.q("#udpl").textContent = win ? "+9.20" : "-10.00"; S.q("#udpl").style.color = win ? "var(--up)" : "var(--down)"; }
    });
    /* 1.0s tap 1m */
    await at(1000);
    await S.tap(S.q('[data-tf="1m"]'));
    S.qa(".ud-tf span").forEach(e => e.classList.remove("on")); S.q('[data-tf="1m"]').classList.add("on");
    wrap.classList.add("dim"); await S.wait(200); mk(21, 96080, 44, .0008); wrap.classList.remove("dim");
    /* 2.3s pinch zoom */
    await at(2300);
    await Promise.all([S.pinch(wrap, 16, 64, 1000), (async () => { await S.wait(200); ch.zoomTo(22, 800, S); })()]);
    /* 4.0s SuperTrend */
    await at(4000);
    await S.tap(S.q('[data-ind="st"]'));
    S.q('[data-ind="st"]').classList.add("on");
    await S.tween(800, p => ch.set({stA: p}), "out");
    /* 5.2s chip 10 */
    await at(5200);
    await S.tap(S.q('[data-q="10"]'));
    S.qa(".ud-q span").forEach(e => e.classList.toggle("on", e.dataset.q === "10"));
    S.count("#udiv", 1, 10, 450, v => Math.round(v)); S.count("#udpo", 1.92, 19.2, 450);
    /* 6.3s Up */
    await at(6300);
    await S.tap(S.q("#udup"));
    ord0 = {px: P}; tgt = () => ord0.px + ord0.px * .0007 * Math.min(1, (performance.now() - ord0.t) / 3800); ord0.t = performance.now();
    ch.set({entry: {px: P, up: true, label: NTT("ud.dir", {n: 10})}});
    S.toast(NTT.h("ud.placed", {n: 10}), "info", 2000);
    ord.classList.add("open");
    S.q("#udcd span").textContent = "00:15";
    await S.tween(4000, p => { S.q("#udcd span").textContent = "00:" + pad(Math.ceil(15 * (1 - p))); }, "lin");
    S.q("#udcd span").textContent = "00:00";
    /* win */
    ord.classList.remove("open"); ord.classList.add("done"); tgt = null; ord0 = null;
    S.toast(NTT.h("ud.won", {a: "9.20"}), "ok", 2200);
    await S.wait(300);
    ch.set({entry: null});
  }
});
}
