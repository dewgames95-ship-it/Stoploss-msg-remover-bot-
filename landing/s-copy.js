{
const {ic, fmt, sgn, coin, ease, rng, nav, strip} = NT.ui;
const TR = [
  {n: "Quant Alpha", i: "QA", c: ["#3A7BFF", "#6A4DFF"], roi: 48.2, wr: 68.4, dd: 9.6, cp: 1284, sub: "Trend + momentum", seed: 11},
  {n: "Delta Pulse", i: "DP", c: ["#12B886", "#0B7F9C"], roi: 36.7, wr: 63.1, dd: 12.3, cp: 842, sub: "Breakout scalper", seed: 23},
  {n: "Nova Scalper", i: "NS", c: ["#F59F00", "#E8590C"], roi: 29.4, wr: 71.8, dd: 7.9, cp: 615, sub: "Mean reversion", seed: 37}
];
const spark = seed => { const R = rng(seed), n = 28; let y = 34, pts = []; for (let k = 0; k < n; k++){ y -= 0.9 + (R() - .38) * 4.2; pts.push([k * (128 / (n - 1)), Math.max(3, Math.min(37, y + k * 0.5))]); }
  const d = pts.map((p, k) => (k ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" ");
  return `<svg viewBox="0 0 128 40" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="cpg${seed}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--up)" stop-opacity=".28"/><stop offset="1" stop-color="var(--up)" stop-opacity="0"/></linearGradient></defs><path d="${d} L128 40 L0 40Z" fill="url(#cpg${seed})"/><path d="${d}" fill="none" stroke="var(--up)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`; };
const card = (t, k) => `<div class="cp-t" data-k="${k}"><div class="r1"><span class="cp-av" style="background:linear-gradient(135deg,${t.c[0]},${t.c[1]})">${t.i}</span><div class="cp-nm"><div>${t.n}<span class="cp-ai">AI</span></div><small>Perp · ${t.sub}</small></div><span class="cp-cb">Copy</span></div>
  <div class="r2"><div><small>30D ROI</small><div class="cp-roi num" data-roi>+${t.roi.toFixed(1)}%</div></div><div class="cp-spk">${spark(t.seed)}</div></div>
  <div class="r3"><div><small>Win rate</small><b class="num">${t.wr}%</b></div><div><small>Max drawdown</small><b class="num">${t.dd}%</b></div><div><small>Copiers</small><b class="num">${fmt(t.cp, 0)}</b></div></div></div>`;
const pos = (sym, lev, id, hid) => `<div class="cp-pos${hid ? " hid" : ""}" id="${id}">${coin(sym.slice(0, 3), 28)}<div class="g"><div>${sym}<em>Perp</em><span class="nt-tag up">Long ${lev}x</span></div><small class="num" data-en></small></div><div class="p"><span class="num up" data-pn>+0.00</span><small class="num up" data-pr>+0.00%</small></div></div>`;

NT.def("copy", {
  title: "AI Copy Trading", dur: 13000,
  html: () => `${strip([["Money Game", 1], ["AI Copy Trading"], ["Options"], ["API Trade"]], 1)}
  <div class="cp-v" id="cpA">
    <div class="cp-sum"><svg width="34" height="30" viewBox="0 0 34 30" fill="none" aria-hidden="true"><rect x="1" y="9" width="14" height="14" rx="4.5" fill="#fff"/><circle cx="5.5" cy="16" r="1.6" fill="#1748D6"/><circle cx="10.5" cy="16" r="1.6" fill="#1748D6"/><path d="M8 9V5" stroke="#fff" stroke-width="2" stroke-linecap="round"/><circle cx="8" cy="4" r="2" fill="#fff"/><path d="M18 16h5" stroke="#fff" stroke-width="2" stroke-dasharray="1.5 3" stroke-linecap="round"/><path d="M22 12l4 4-4 4" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><rect x="26" y="7" width="7" height="18" rx="2.5" fill="#fff" opacity=".3"/></svg><div><b>How AI copy trading works</b><span>Pick an AI trader, set your amount. It mirrors every trade.</span></div></div>
    <div class="cp-h"><h2>AI traders</h2><span class="cp-pp"><b>Perp</b> USDⓈ-M futures</span></div>
    ${TR.map(card).join("")}
  </div>
  <div class="cp-v off" id="cpB">
    <div class="cp-tri"><div><small>Invested (USDT)</small><b class="num" id="sInv">0.00</b></div><div><small>Current value</small><b class="num" id="sVal">0.00</b></div><div><small>Unrealized PnL</small><b class="num up" id="sPl">+0.00</b></div></div>
    <div class="cp-h"><h2 id="aH">Active copies (1)</h2></div>
    <div class="cp-my" id="myc"><div class="r1"><span class="cp-av" style="background:linear-gradient(135deg,${TR[0].c[0]},${TR[0].c[1]})">QA</span><div class="cp-nm"><div>Quant Alpha<span class="cp-tg">Perp</span><span class="cp-tg br">Copy</span></div><small>Running 0m · Fixed ratio 1.00x</small></div></div>
      <div class="m"><div><small>PnL (USDT)</small><div class="cp-big num up" id="cPn">+0.00</div></div><div style="text-align:right"><small>ROI</small><b class="num up" id="cPc" style="font-size:16px">+0.00%</b></div></div>
      <div class="cp-4"><div><small>Invested</small><b class="num">500.00</b></div><div><small>Value</small><b class="num" id="cVal">500.00</b></div><div><small>Stop-loss</small><b>Off</b></div><div><small>Take-profit</small><b>Off</b></div></div>
      <div class="cp-fee">${ic("wallet", 13, 1.8)}<span>Profit share: 10% of profit, deducted weekly</span></div>
      <div class="cp-lp"><b id="lpH">Live positions (1)</b><span>Only here, not in Futures</span></div>
      ${pos("BTCUSDT", 10, "pB")}${pos("ETHUSDT", 5, "pE", 1)}
      <div class="cp-act"><span>${ic("sliders", 13, 1.8)} Adjust</span><span>${ic("gear", 13, 1.8)} Modify</span><span class="dn" id="stopB">Stop copy</span></div></div>
    <div class="cp-empty" id="cpE"><span class="cp-av" style="background:linear-gradient(135deg,${TR[0].c[0]},${TR[0].c[1]})">QA</span><div class="g">Quant Alpha · Closed<small>Copy history · 10% profit share paid</small></div><b class="num up">+24.60</b></div>
  </div>
  <div class="cp-seg"><span class="on" id="tA">Copy Trading</span><span id="tB">My copying</span><span>Community</span></div>
  ${nav("fut")}`,
  async run(S){
    const T0 = performance.now(), till = ms => S.wait(Math.max(1, ms - (performance.now() - T0)));
    const R = rng(5), q = s => S.q(s);
    const st = {b: 0, e: 0, ebase: 0}, ENT = {b: 96412.5, e: 3642.4};
    const rows = [...S.qa("[data-roi]")], base = TR.map(t => t.roi);
    S.every(550, () => rows.forEach((el, i) => { base[i] += (R() - .42) * .18; const o = el.textContent; el.textContent = "+" + base[i].toFixed(1) + "%"; el.classList.remove("nt-flashu", "nt-flashd"); void el.offsetWidth; el.classList.add(el.textContent >= o ? "nt-flashu" : "nt-flashd"); }));
    const cls = (el, v) => { el.classList.toggle("up", v >= 0); el.classList.toggle("dn", v < 0); };
    const set = (el, t, v) => { el.textContent = t; if (v != null) cls(el, v); };
    const render = () => {
      const tot = st.b + st.e;
      for (const [id, pn, ent, mk, mg] of [["pB", st.b, ENT.b, 1, 500 * .0 + 250], ["pE", st.e, ENT.e, 1, 125]]){
        const el = q("#" + id); const lev = id === "pB" ? 10 : 5, px = ent * (1 + (pn / (mg * lev)) * 1); 
        set(el.querySelector("[data-pn]"), sgn(pn), pn); set(el.querySelector("[data-pr]"), sgn(pn / mg * 100) + "%", pn);
        el.querySelector("[data-en]").textContent = "Entry " + fmt(ent, 1) + " · Mark " + fmt(px, 1);
      }
      set(q("#cPn"), sgn(tot), tot); set(q("#cPc"), sgn(tot / 500 * 100) + "%", tot); set(q("#cVal"), fmt(500 + tot)); set(q("#sPl"), sgn(tot), tot); set(q("#sVal"), fmt(500 + tot));
    };
    render();
    /* list: finger on the first Copy */
    await till(1100); await S.tap(q('[data-k="0"] .cp-cb'));
    const sh = S.sheet("Copy Quant Alpha", `<div class="nt-s-copy-sh"><div class="cp-l">Amount<span>Avbl <b class="num" style="color:var(--text)">8,420.00</b> USDT</span></div>
      <div class="cp-i" id="shI"><span id="shV" class="num"><span class="ph">Enter amount</span></span><i>USDT</i></div>
      <div class="cp-ch"><span>100</span><span id="ch5">500</span><span>1,000</span><span>5,000</span></div>
      <div class="cp-hint">Min 10 · Max 100,000 USDT</div>
      <div class="cp-nf"><div>${ic("candle", 15, 1.9)}Perp only</div><div>${ic("wallet", 15, 1.9)}Profit share 10% (only on profit)</div></div>
      <div class="nt-btn" id="shGo">Confirm</div></div>`);
    sh.parentNode.classList.add("nt-s-copy-sh-w");
    await till(2200); await S.tap(q("#shI")); q("#shI").classList.add("f");
    const v = q("#shV"); v.textContent = ""; await S.type(v, "500", 9); q("#ch5").classList.add("on");
    await till(3750); await S.tap(q("#shGo")); S.closeSheet();
    S.toast("Copying started", "ok", 1700);
    const cb = q('[data-k="0"] .cp-cb'); cb.textContent = "Copying"; cb.classList.add("on");
    q("#sInv").textContent = "500.00";
    /* My copying */
    await till(4950); await S.tap(q("#tB"));
    q("#tA").classList.remove("on"); q("#tB").classList.add("on"); q("#cpA").classList.add("off"); q("#cpB").classList.remove("off"); q("#cpB").classList.add("nt-in");
    await till(5400);
    S.tween(2500, p => { st.b = 27.3 * p; render(); }, "out");
    S.every(600, () => { const m = Math.floor((performance.now() - T0 - 4200) / 60000); });
    await till(8000);
    q("#pE").classList.remove("hid"); q("#pE").classList.add("nt-in"); set(q("#lpH"), "Live positions (2)");
    S.tween(2000, p => { st.b = 27.3 - 3.7 * p; st.e = 3.73 * p; render(); }, "inOut");
    await till(10000); await S.tap(q("#stopB"));
    S.toast('<span style="display:block;width:252px;white-space:normal;line-height:1.3">Copy closed +24.60 USDT<br>(after 10% profit share)</span>', "ok", 2300);
    q("#myc").classList.add("out"); await S.wait(420);
    q("#myc").style.display = "none"; set(q("#aH"), "Active copies (0)"); q("#cpE").classList.add("on", "nt-in");
    ["#sInv", "#sVal"].forEach(s => q(s).textContent = "0.00"); set(q("#sPl"), "+0.00", 0);
  }
});
}
