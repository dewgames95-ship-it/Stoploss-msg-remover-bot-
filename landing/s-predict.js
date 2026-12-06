{
const {ic, fmt, sgn, coin, ease, rng, nav, strip} = NT.ui;
const MK = [
  {c: "btc", q: "BTC above $100,000 on Dec 31?", p: 62, vol: "$2.4M Vol.", end: "Ends in 24d 6h"},
  {c: "eth", q: "ETH above $4,000 this month?", p: 41, vol: "$1.1M Vol.", end: "Ends in 9d 3h"},
  {c: "sol", q: "SOL above $250 by Friday?", p: 27, vol: "$640K Vol.", end: "Ends in 2d 11h"}
];
const card = (m, i) => `<div class="pr-card" data-i="${i}"><div class="pr-top">${coin(m.c, 32)}<div class="pr-q">${m.q}</div><div class="pr-pct"><span data-pc>${m.p}%</span><small>chance</small></div></div>
<div class="pr-yn"><span class="y">Yes <span data-y>${m.p}</span>&cent;</span><span class="n">No <span data-n>${100 - m.p}</span>&cent;</span></div>
<div class="pr-meta"><span>${m.vol}</span><span>${ic("clock", 12, 2)}${m.end}</span></div></div>`;

NT.def("predict", {
  title: "Prediction markets", dur: 13000,
  html: () => `${strip([["Up / Down"], ["CFD Trade"], ["Prediction", true], ["Money Game", true]], 2)}
<div class="pr-sub"><span class="on">Markets</span><span>Leaderboard</span><span>Copy</span><span>Portfolio</span><span>Profile</span></div>
<div class="pr-bal"><div class="l"><small>Prediction balance</small><div class="row"><span class="live">Live</span><span class="fee">0% fee</span></div><b data-bal>$1,000.00</b></div><span class="pr-ib">${ic("bell", 18, 1.8)}</span><span class="pr-demo">Demo ${ic("chev", 14, 2.4)}</span><span class="pr-plus">${ic("plus", 18, 2.6)}</span></div>
<div class="pr-chips"><span class="on">${ic("fire", 14, 1.8)}Hot</span><span>Live</span><span>${ic("clock", 13, 2)}Ending in 1h</span><span>Crypto</span></div>
<div class="pr-list">${MK.map(card).join("")}</div>
${nav("")}
<div class="pr-det">
 <div class="pr-dh"><span class="bk">${ic("chevr", 22, 2.2)}</span>Market</div>
 <div class="pr-db">
  <div class="pr-dt">${coin("btc", 36)}<div class="pr-q">${MK[0].q}</div></div>
  <div class="pr-big"><b data-big>62%</b><span>chance</span><em class="up" data-chg>+1.8%</em></div>
  <canvas class="pr-cv"></canvas>
  <div class="pr-yesno"><div class="y">Yes <b data-dy>62&cent;</b></div><div class="n">No <b data-dn>38&cent;</b></div></div>
  <div class="pr-pos" data-pos></div>
 </div>
 <div class="pr-buy"><span class="nt-btn up" data-by>Buy Yes</span><span class="nt-btn dn">Buy No</span></div>
</div>`,
  run: async S => {
    const R = rng(11);
    const root = S.q(".nt-app");
    // ---- chart data: probability series (percent) ----
    const base = []; let v = 55;
    for (let i = 0; i < 34; i++){ v += (R() - .45) * 2.6 + (62 - v) * .06; base.push(Math.max(40, Math.min(75, v))); }
    base[base.length - 1] = 62;
    const cv = S.q(".pr-cv");
    let extra = [], cur = 62, total = 49;
    const css = k => getComputedStyle(cv).getPropertyValue(k).trim();
    function draw(){
      const W = cv.clientWidth, H = cv.clientHeight; if (!W || !H) return;
      const sc = (+cv.closest(".nt-stage").dataset.s || 1) * (window.devicePixelRatio || 1);
      if (cv.width !== Math.round(W * sc) || cv.height !== Math.round(H * sc)){ cv.width = Math.round(W * sc); cv.height = Math.round(H * sc); }
      const g = cv.getContext("2d"); g.setTransform(sc, 0, 0, sc, 0, 0); g.clearRect(0, 0, W, H);
      const up = css("--up"), line = css("--line"), mut = css("--muted"), bg = css("--bg"), txt = css("--text");
      const AX = 34, pw = W - AX, top = 8, bot = H - 6, y = p => top + (100 - p) / 100 * (bot - top) * 1;
      const lo = 20, hi = 102, yy = p => top + (hi - p) / (hi - lo) * (bot - top);
      g.font = "500 10.5px Manrope, system-ui, sans-serif"; g.textBaseline = "middle"; g.lineWidth = 1;
      [30, 50, 70, 90].forEach(p => { const Y = Math.round(yy(p)) + .5; g.strokeStyle = line; g.beginPath(); g.moveTo(0, Y); g.lineTo(pw, Y); g.stroke(); g.fillStyle = mut; g.textAlign = "left"; g.fillText(p + "%", pw + 6, Y); });
      const pts = base.concat(extra), n = pts.length, step = pw / (total - 1);
      g.beginPath(); pts.forEach((p, i) => { const X = i * step, Y = yy(p); i ? g.lineTo(X, Y) : g.moveTo(X, Y); });
      const lx = (n - 1) * step, ly = yy(pts[n - 1]);
      g.save(); g.lineTo(lx, bot); g.lineTo(0, bot); g.closePath();
      const gr = g.createLinearGradient(0, top, 0, bot); gr.addColorStop(0, up + "44"); gr.addColorStop(1, up + "00"); g.fillStyle = gr; g.fill(); g.restore();
      g.beginPath(); pts.forEach((p, i) => { const X = i * step, Y = yy(p); i ? g.lineTo(X, Y) : g.moveTo(X, Y); });
      g.strokeStyle = up; g.lineWidth = 2; g.lineJoin = "round"; g.stroke();
      g.setLineDash([3, 3]); g.strokeStyle = mut; g.lineWidth = 1; g.beginPath(); g.moveTo(lx, ly); g.lineTo(pw, ly); g.stroke(); g.setLineDash([]);
      g.fillStyle = bg; g.strokeStyle = up; g.lineWidth = 2; g.beginPath(); g.arc(lx, ly, 4.5, 0, 7); g.fill(); g.stroke();
      const lab = Math.round(pts[n - 1]) + "%"; g.fillStyle = up; g.textAlign = "center"; g.fillRect(pw + 1, ly - 9, AX - 1, 18); g.fillStyle = "#fff"; g.font = "700 10.5px Manrope, system-ui, sans-serif"; g.fillText(lab, pw + AX / 2 + .5, ly + .5);
    }
    const setOdds = p => {
      cur = p; const r = Math.round(p);
      S.q("[data-big]").textContent = r + "%"; S.q("[data-dy]").innerHTML = r + "&cent;"; S.q("[data-dn]").innerHTML = (100 - r) + "&cent;";
      S.q("[data-chg]").textContent = "+" + (p - 60.2).toFixed(1) + "%";
    };
    draw();
    // ---- list odds tick ----
    const prices = MK.map(m => m.p);
    const setCard = (i, p) => { const el = S.qa(".pr-card")[i]; if (!el) return;
      el.querySelector("[data-pc]").textContent = p + "%"; el.querySelector("[data-y]").textContent = p; el.querySelector("[data-n]").textContent = 100 - p;
      const t = el.querySelector(".pr-pct"); t.classList.remove("nt-flashu", "nt-flashd"); void t.offsetWidth; t.classList.add(p > prices[i] ? "nt-flashu" : "nt-flashd"); prices[i] = p; };
    S.at(150, () => { S.q("[data-pc]").textContent = "61%"; });
    const tk = S.every(650, () => { if (S.q(".pr-det").classList.contains("on")) return; const i = 1 + Math.floor(R() * 2), d = R() < .5 ? -1 : 1; setCard(i, Math.max(5, Math.min(95, prices[i] + d))); });
    await S.wait(650); setCard(0, 62);
    await S.wait(100);
    // ---- open detail ----
    await S.tap(".pr-card");
    S.q(".pr-det").classList.add("on");
    const base0 = base[base.length - 1];
    S.every(450, () => { if (extra.length) return; base[base.length - 1] = 62 + (R() - .5) * .8; draw(); });
    await S.wait(1500);
    // ---- Buy Yes ----
    await S.tap("[data-by]");
    const sh = S.sheet("Buy Yes", `<div class="pr-sh-l">Amount (USDT)</div><div class="pr-sh-in"><span data-amt></span><i>USDT</i></div>
<div class="pr-sh-ch"><span>10</span><span>25</span><span>50</span><span>100</span></div>
<div class="pr-sh-r"><span>Avg price</span><b>62&cent;</b></div>
<div class="pr-sh-r"><span>Shares</span><b data-sh>0.00</b></div>
<div class="pr-sh-r hi"><span>Potential payout</span><b data-po>0.00 USDT</b></div>
<div class="pr-sh-r"><span>Fee</span><b>0%</b></div>
<div class="nt-btn up" data-ok style="margin-top:8px">Confirm</div>`);
    const upd = () => { const a = parseFloat(sh.querySelector("[data-amt]").textContent) || 0, s = a / .62;
      sh.querySelector("[data-sh]").textContent = fmt(Math.floor(s * 100) / 100); sh.querySelector("[data-po]").textContent = fmt(Math.floor(s * 100) / 100) + " USDT"; };
    S.every(60, upd);
    await S.wait(500);
    await S.type(sh.querySelector("[data-amt]"), "50", 8);
    upd();
    await S.wait(500);
    // ---- confirm ----
    await S.tap(sh.querySelector("[data-ok]"));
    S.closeSheet();
    S.toast("Bought 80.64 Yes shares");
    S.q("[data-pos]").innerHTML = `<h4>Your position</h4><div class="pr-prow nt-in"><div class="l"><b>Yes &middot; 80.64 shares</b>Avg 62&cent; &middot; Cost 50.00 USDT</div><div class="r">Value<b data-val>50.00</b><i class="up" data-pnl>+0.00</i></div></div>`;
    const val = S.q("[data-val]"), pnl = S.q("[data-pnl]");
    const setVal = x => { val.textContent = fmt(x); pnl.textContent = sgn(x - 50); pnl.className = x >= 50 ? "up" : "dn"; };
    await S.wait(600);
    // ---- odds rise 62 -> 74 ----
    const R2 = rng(5);
    const steps = 14, from = 62, to = 74;
    let wob = 0;
    await S.tween(3000, t => {
      const target = from + (to - from) * t;
      const want = Math.floor(t * steps) + 1;
      while (extra.length < want){ wob = (R2() - .5) * 1.6; extra.push(from + (to - from) * (extra.length + 1) / steps + wob * (1 - t)); }
      extra[extra.length - 1] = target;
      setOdds(target); setVal(80.64 * target / 100);
      draw();
    }, "inOut");
    await S.wait(500);
    // ---- resolved ----
    extra.push(74);
    await S.tween(450, t => { const x = 74 + 26 * t; extra[extra.length - 1] = x; setOdds(x); S.q("[data-chg]").textContent = "+" + (x - 60.2).toFixed(1) + "%"; draw(); });
    const ban = document.createElement("div"); ban.className = "pr-res nt-pop"; ban.innerHTML = `${ic("check", 26, 3)}<div>Resolved: YES<small>BTC closed above $100,000</small></div>`;
    S.q(".pr-det").appendChild(ban);
    S.count(val, 74 * .8064, 80.64, 600); S.at(620, () => setVal(80.64));
    S.toast("You won +30.64 USDT", "ok", 2400);
    await S.wait(2800);
  }
});
}
