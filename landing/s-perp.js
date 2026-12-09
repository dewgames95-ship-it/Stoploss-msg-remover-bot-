/* Perp (USDⓈ-M futures) + Spot: open a 10x long, close with profit, then buy BTC on Spot */
{
const {ic, fmt, sgn, coin, ease, rng, nav, strip} = NT.ui;
const ENTRY = 96512.40, MARGIN = 500, LEV = 10, SIZE = MARGIN * LEV / ENTRY, PNL_END = 38.40, DRIFT = PNL_END / SIZE;
const AOFF = [0.1, 0.3, 0.9, 1.6, 2.4, 3.3, 4.5], BOFF = [0.1, 0.4, 1.0, 1.5, 2.6, 3.4, 4.8];
let R, ST;
const init = () => {
  R = rng(20260);
  ST = {base: ENTRY, drift: 0, noise: 0, px: ENTRY, last: ENTRY,
    f: {a: AOFF.map(() => 2 + R() * 40), b: BOFF.map(() => 2 + R() * 40)},
    s: {a: AOFF.map(() => .02 + R() * .9), b: BOFF.map(() => .02 + R() * .9)}};
};
const kfmt = v => v >= 1000 ? (v / 1000).toFixed(2) + "K" : v.toFixed(2);
const p1 = v => fmt(v, 2);
const bookHtml = (k, unit) => {
  const A = ST[k], mx = a => Math.max(...a), px = ST.px, f = k === "f" ? kfmt : v => v.toFixed(5);
  const rows = (side, off, sign) => off.map((o, i) => ({o, i})).map(({o, i}) => `<div class="bk ${side}" data-i="${i}"><i class="bar" style="--w:${Math.round(A[side === "ask" ? "a" : "b"][i] / mx(A[side === "ask" ? "a" : "b"]) * 100)}%"></i><span class="p num">${p1(px + sign * o)}</span><span class="a num">${f(A[side === "ask" ? "a" : "b"][i])}</span></div>`);
  return `<div class="bh"><span>${NTT.h("pp.price")}<br>(USDT)</span><span>${NTT.h("pp.amount")}<br>(${unit})</span></div>
    <div class="asks">${rows("ask", AOFF, 1).reverse().join("")}</div>
    <div class="mid"><b class="num up">${p1(px)}</b><u class="num">$${p1(px - 14.3)}</u></div>
    <div class="bids">${rows("bid", BOFF, -1).join("")}</div>
    <div class="ratio"><span class="up num">58.4%</span><div class="rb"><i style="width:58.4%"></i></div><span class="dn num">41.6%</span></div>`;
};
const sl = pct => `<div class="sl"><span class="tr"></span><i style="left:25%"></i><i style="left:50%"></i><i style="left:75%"></i><i style="left:100%"></i><b style="left:${pct}%"></b></div>`;

NT.def("perp", {
  title: "Perp and Spot", dur: 14000,
  html(){
    init();
    return `<div class="sw">${strip([["<span class=\"usd\">USD<span class=\"sm\">S</span>-M</span>"], [NTT.h("app.spot")], [NTT.h("app.updown")], [NTT.h("app.cfd")]], 0)}</div>
<div class="views">
 <section class="v vf">
  <div class="phd"><div><div class="pr"><b>BTCUSDT</b><span class="nt-tag gh">${NTT.h("m.perp")}</span>${ic("chev", 18, 2)}</div><div class="chg"><span class="up num" data-chg>+2.34%</span><em>${NTT.h("pp.bitcoin")}</em></div></div><div class="hi">${ic("candle", 22, 1.8)}${ic("dots", 22, 2)}</div></div>
  <div class="mn">
   <div class="fm">
    <div class="seg"><span class="on">${NTT.h("pp.open")}</span><span>${NTT.h("pp.close")}</span></div>
    <div class="chips"><span class="c">${NTT.h("pp.cross")}</span><span class="c lev" data-lev>5x</span><span class="c">S</span></div>
    <div class="sel"><span>${NTT.h("pd.market")}</span>${ic("chev", 16, 2)}</div>
    <div class="inp"><span class="val" data-ph="${NTT.h("pp.amount")}" data-amt></span><span class="un">USDT ${ic("chev", 12, 2.4)}</span></div>
    ${sl(0)}
    <div class="ln"><span>${NTT.h("pp.avbl")}</span><b class="num" data-avbl>1,000.00 USDT</b></div>
    <div class="ln s"><span class="ul">${NTT.h("pp.liq")}</span><b class="num" data-liq>--</b></div>
    <div class="ln s"><span>${NTT.h("pp.cost")}</span><b class="num" data-cost>-- USDT</b></div>
    <div class="nt-btn up" data-long>${NTT.h("pp.openlong")}</div>
    <div class="nt-btn dn" data-short>${NTT.h("pp.openshort")}</div>
    <div class="ln s"><span>${NTT.h("pp.maxopen")}</span><b class="num">19.96K USDT</b></div>
    <div class="ln s"><span>${NTT.h("m.fee")} <b>0.01%</b> <s>0.05%</s></span><em class="nt-tag br">${NTT.h("pp.5x")}</em></div>
   </div>
   <div class="bkw" data-book="f">${bookHtml("f", "USDT")}</div>
  </div>
  <div class="pz">
   <div class="pt"><span class="on" data-ptab>${NTT.h("pp.pos", {n: 0})}</span><span>${NTT.h("pp.oo", {n: 0})}</span><span>${NTT.h("app.aicopy")}</span></div>
   <div class="pb" data-pb><div class="empty">${ic("fut", 26, 1.4)}<span>${NTT.h("pp.nopos")}</span></div></div>
  </div>
 </section>
 <section class="v vs">
  <div class="phd"><div><div class="pr"><b>BTC/USDT</b>${ic("chev", 18, 2)}</div><div class="chg"><span class="up num" data-chg>+2.18%</span></div></div><div class="hi">${ic("candle", 22, 1.8)}</div></div>
  <div class="mn">
   <div class="fm">
    <div class="seg bs"><span class="on bu">${NTT.h("pp.buy")}</span><span>${NTT.h("pp.sell")}</span></div>
    <div class="sel"><span>${NTT.h("pd.market")}</span>${ic("chev", 16, 2)}</div>
    <div class="inp"><span class="val" data-ph="${NTT.h("pp.amount")}" data-samt></span><span class="un">USDT ${ic("chev", 12, 2.4)}</span></div>
    ${sl(0)}
    <div class="ln"><span>${NTT.h("pp.avbl")}</span><b class="num" data-savbl>1,000.00 USDT</b></div>
    <div class="ln s"><span class="ul">${NTT.h("pp.rcv")}</span><b class="num" data-rcv>-- BTC</b></div>
    <div class="ln s"><span class="ul">${NTT.h("pp.efee")}</span><b class="num" data-sfee>-- USDT</b></div>
    <div class="nt-btn up" data-buy>${NTT.h("pp.buybtc")}</div>
    <div class="slip"><span class="nt-tag br">${NTT.h("pp.slip")}</span></div>
    <div class="ln s"><span>${NTT.h("m.fee")} <b>0.02%</b> <s>0.10%</s></span><em class="nt-tag br">${NTT.h("pp.5x")}</em></div>
   </div>
   <div class="bkw" data-book="s">${bookHtml("s", "BTC")}</div>
  </div>
  <div class="pz">
   <div class="pt"><span class="on" data-stab="o">${NTT.h("pp.oo2", {n: 0})}</span><span data-stab="h">${NTT.h("pp.hold")}</span><span>${NTT.h("pp.hist")}</span></div>
   <div class="pb" data-spb><div class="empty">${ic("clock", 26, 1.4)}<span>${NTT.h("ud.noord")}</span></div></div>
  </div>
 </section>
</div>${nav("fut")}`;
  },
  async run(S){
    const t0 = S.now(), at = async ms => { const d = ms - (S.now() - t0); if (d > 0) await S.wait(d); };
    const q = s => S.q(s), $ = s => S.qa(s);
    let phase = "f", open = false;
    const flash = (el, up) => { el.classList.remove("nt-flashu", "nt-flashd"); void el.offsetWidth; el.classList.add(up ? "nt-flashu" : "nt-flashd"); };
    const setBook = k => {
      const w = q(`[data-book="${k}"]`), A = ST[k], px = ST.px, f = k === "f" ? kfmt : v => v.toFixed(5);
      ["ask", "bid"].forEach(side => { const key = side === "ask" ? "a" : "b", off = side === "ask" ? AOFF : BOFF, sg = side === "ask" ? 1 : -1, mx = Math.max(...A[key]);
        w.querySelectorAll(".bk." + side).forEach(r => { const i = +r.dataset.i; r.querySelector(".p").textContent = p1(px + sg * off[i]); r.querySelector(".a").textContent = f(A[key][i]); r.querySelector(".bar").style.setProperty("--w", Math.round(A[key][i] / mx * 100) + "%"); }); });
      const m = w.querySelector(".mid b"), up = px >= ST.last; m.textContent = p1(px); m.className = "num " + (up ? "up" : "dn"); w.querySelector(".mid u").textContent = "$" + p1(px - 14.3);
    };
    const wiggle = k => { const A = ST[k], sc = k === "f" ? 1 : .02, w = q(`[data-book="${k}"]`);
      for (let n = 0; n < 4; n++){ const key = R() < .5 ? "a" : "b", i = Math.floor(R() * 7), mul = .55 + R() * 1.0; A[key][i] = Math.max(sc * .05, Math.min(k === "f" ? 60 : 1.3, A[key][i] * mul)); const row = w.querySelector(`.bk.${key === "a" ? "ask" : "bid"}[data-i="${i}"]`); }
      const g = 54 + R() * 10; w.querySelector(".rb i").style.width = g.toFixed(1) + "%"; w.querySelector(".ratio .up").textContent = g.toFixed(1) + "%"; w.querySelector(".ratio .dn").textContent = (100 - g).toFixed(1) + "%"; };
    const setPx = () => { ST.px = ST.base + ST.drift + ST.noise; $("[data-chg]").forEach((e, i) => e.textContent = "+" + ((ST.px / (i ? 94440 : 94310) - 1) * 100).toFixed(2) + "%"); };
    let tp = 0;
    S.every(480, () => { ST.last = ST.px; const amp = open ? 6 : 10; ST.noise = ST.noise * .5 + (R() - .5) * amp * 2; if (!open && ST.drift === 0) ST.base += 0; if (ST.pnlLock) ST.noise = 0; setPx(); setBook("f"); setBook("s"); wiggle("f"); wiggle("s"); tp++; });
    const setLev = x => { q("[data-lev]").textContent = x + "x"; };
    const pos = () => {
      const el = document.createElement("div"); el.className = "pc nt-in";
      el.innerHTML = `<div class="r1"><b>BTCUSDT ${NTT.h("m.perp")}</b><span class="nt-tag up">${NTT.h("m.long", {n: 10})}</span><span class="nt-tag gh">${NTT.h("pp.cross")}</span><span class="cl" data-close>${NTT.h("pp.close")}</span></div>
       <div class="r2"><div><small>${NTT.h("pp.upnl")}</small><b class="num up" data-pnl>+0.00</b></div><div class="roe"><small>${NTT.h("pp.roe")}</small><b class="num up" data-roe>+0.00%</b></div></div>
       <div class="r3"><div><small>${NTT.h("pp.size")}</small><b class="num">${fmt(MARGIN * LEV)}</b></div><div><small>${NTT.h("pp.entry")}</small><b class="num">${fmt(ENTRY)}</b></div><div><small>${NTT.h("pp.mark")}</small><b class="num" data-mark>${fmt(ENTRY)}</b></div><div><small>${NTT.h("pp.liqp")}</small><b class="num">${fmt(ENTRY * .9055)}</b></div></div>`;
      return el;
    };

    /* 1.0 leverage chip -> sheet */
    await at(1000); await S.tap(q("[data-lev]"));
    const sh = S.sheet(NTT.h("pp.adjlev"), `<div class="lv"><div class="lvs"><span>${ic("minus", 18, 2.4)}</span><b class="num">10x</b><span>${ic("plus", 18, 2.4)}</span></div>
      <div class="lvc">${[1, 5, 10, 20, 50].map(x => `<span class="${x === 10 ? "on" : ""}">${x}x</span>`).join("")}</div>
      <p>${NTT.h("pp.maxpos", {n: 10, v: "\u0001"}).replace("\u0001", "<b class=\"num\">500,000 USDT</b>")}</p><p class="w">${NTT.h("pp.levwarn")}</p><div class="nt-btn cf">${NTT.h("m.confirm")}</div></div>`);
    sh.classList.add("lvsheet");
    await S.wait(550); await S.tap(sh.querySelector(".cf"));
    S.closeSheet(); setLev(10); q("[data-lev]").classList.add("nt-pop");
    /* 2.6 amount */
    await at(2600); await S.tap(q("[data-amt]")); await S.type(q("[data-amt]"), "500", 12);
    q("[data-cost]").textContent = "500.00 USDT"; q("[data-liq]").textContent = fmt(ENTRY * .9055);
    S.tween(500, t => { q(".vf .sl b").style.left = (50 * t) + "%"; });
    /* 3.6 open long */
    await at(3600); await S.tap(q("[data-long]"));
    ST.pnlLock = false; ST.noise = 0; ST.base = ENTRY; ST.drift = 0; setPx(); setBook("f");
    open = true; S.sfx("open"); S.toast(NTT.h("pp.opened", {n: 10}), "ok", 1700);
    q("[data-ptab]").textContent = NTT("pp.pos", {n: 1}); q("[data-avbl]").textContent = "500.00 USDT";
    const pb = q("[data-pb]"); pb.innerHTML = ""; const card = pos(); pb.appendChild(card);
    q("[data-amt]").textContent = ""; q("[data-cost]").textContent = "-- USDT"; q("[data-liq]").textContent = "--"; q(".vf .sl b").style.left = "0%";
    /* PnL counts up live */
    await at(4300);
    const pnlEl = card.querySelector("[data-pnl]"), roeEl = card.querySelector("[data-roe]"), markEl = card.querySelector("[data-mark]");
    S.tween(3000, (p, raw) => { ST.drift = DRIFT * p; const pn = SIZE * (ST.drift + ST.noise * (1 - p) * .6);
      pnlEl.textContent = "+" + fmt(Math.max(0, pn)); roeEl.textContent = "+" + fmt(Math.max(0, pn) / MARGIN * 100) + "%"; markEl.textContent = fmt(ENTRY + ST.drift + ST.noise * (1 - p) * .6); if (raw >= 1){ ST.pnlLock = true; ST.noise = 0; pnlEl.textContent = "+38.40"; roeEl.textContent = "+7.68%"; markEl.textContent = fmt(ENTRY + DRIFT); } }, "inOut");
    /* 7.6 close */
    await at(7600); await S.tap(card.querySelector("[data-close]"));
    S.sfx("close"); S.toast(NTT.h("pp.closedt", {a: "38.40"}), "ok", 1800);
    card.style.transition = "opacity .5s, transform .5s"; card.style.opacity = "0"; card.style.transform = "translateY(8px)";
    q("[data-avbl]").textContent = "1,038.40 USDT"; q("[data-ptab]").textContent = NTT("pp.pos", {n: 0}); open = false; ST.pnlLock = false;
    S.at(550, () => { pb.innerHTML = `<div class="empty nt-in">${ic("fut", 26, 1.4)}<span>${NTT.h("pp.nopos")}</span></div>`; });
    /* 8.8 switch to Spot */
    await at(8800); const tabs = $(".nt-strip-in span");
    await S.tap(tabs[1]);
    tabs[0].classList.remove("on"); tabs[1].classList.add("on"); q(".vf").classList.add("gone"); q(".vs").classList.add("in");
    ST.base = ENTRY + 14;
    /* 10.0 spot amount */
    await at(10000); await S.tap(q("[data-samt]")); await S.type(q("[data-samt]"), "200", 12);
    q("[data-rcv]").textContent = "≈ 0.00207 BTC"; q("[data-sfee]").textContent = "0.04 USDT";
    S.tween(500, t => { q(".vs .sl b").style.left = (20 * t) + "%"; });
    /* 11.0 buy */
    await at(11000); await S.tap(q("[data-buy]"));
    S.sfx("open"); S.toast(NTT.h("pp.bought", {a: "0.00207"}), "ok", 1800);
    q("[data-savbl]").textContent = "800.00 USDT"; q("[data-samt]").textContent = ""; q("[data-rcv]").textContent = "-- BTC"; q("[data-sfee]").textContent = "-- USDT"; q(".vs .sl b").style.left = "0%";
    await at(11900); const hp = q("[data-spb]"); $("[data-stab]").forEach(e => e.classList.toggle("on", e.dataset.stab === "h"));
    hp.innerHTML = `<div class="hold nt-in">${coin("btc", 28)}<div class="hn"><b>BTC</b><small>${NTT.h("pp.bitcoin")}</small></div><div class="hv"><b class="num">0.00207</b><small class="num">≈ 199.84 USDT</small></div></div>`;
  }
});
}
