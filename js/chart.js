/* ===== Chart engine (lightweight-charts v5, logo off) — exchange-style UX =====
   price box + countdown, crosshair price/% label + OHLC window, high/low marks, vertical pan + auto-scale,
   % axis toggle, position/TP/SL labels, B/S markers, binary expiry lines, drawing tools, indicators */
(function(){
const LW = window.LightweightCharts, {bus, store, money, mmss, signed} = U;
const TZ = -new Date().getTimezoneOffset() * 60;
let UP = "#2EBD85", DN = "#F6465D";   // Binance app candle colours (both themes)
const COL = {m7:"#F59E0B", m25:"#0EA5E9", m99:"#64748B", e7:"#F59E0B", e25:"#0EA5E9", e99:"#64748B", boll:"#0EA5E9", bollMid:"#F59E0B", rsi:"#2E6BFF", macd:"#2E6BFF", sig:"#F59E0B", sar:"#E6A23C", vwap:"#4FC3F7"};
/* user-editable indicator parameters (store.s.indSettings) — defaults here, edited on the Indicator Settings page */
const IDEF = {
  MA:{p1:7, p2:25, p3:99, c1:"#F59E0B", c2:"#0EA5E9", c3:"#64748B"},
  EMA:{p1:7, p2:25, p3:99, c1:"#F59E0B", c2:"#0EA5E9", c3:"#64748B"},
  BOLL:{n:20, m:2, c:"#0EA5E9", cm:"#F59E0B"},
  SAR:{step:0.02, max:0.2, c:"#E6A23C"},
  SUPER:{n:10, m:3, conf:0.15},
  VWAP:{c:"#4FC3F7"},
  SR:{lv:2, k:4},
  LIQ:{lev:"10,25,50,100", bins:220},
  RSI:{n:14, c:"#2E6BFF"},
  MACD:{f:12, s:26, g:9, c:"#2E6BFF", cs:"#F59E0B"}
};
const IS = k => { const o = Object.assign({}, IDEF[k], store.s.indSettings && store.s.indSettings[k]); for (const f in IDEF[k]) if (typeof IDEF[k][f] === "number"){ o[f] = +o[f]; if (!isFinite(o[f]) || o[f] <= 0) o[f] = IDEF[k][f]; } return o; };
function syncCols(){
  const a = IS("MA"), b = IS("EMA"), bo = IS("BOLL");
  Object.assign(COL, {m7:a.c1, m25:a.c2, m99:a.c3, e7:b.c1, e25:b.c2, e99:b.c3, boll:bo.c, bollMid:bo.cm, rsi:IS("RSI").c, macd:IS("MACD").c, sig:IS("MACD").cs, sar:IS("SAR").c, vwap:IS("VWAP").c});
}
const MAXI = 4, nonVol = l => l.filter(k => k !== "VOL" && k !== "AI").length;
let chart, el, sym, tf = "15m", sec = 900, bars = [], S = {}, inds = [], type = "candle", loadSeq = 0, offs = [], ro, ui = {}, dirty = false, raf, lastRender = 0, onDetail = null, hover = null, hoverPt = null, lines = new Map(), cache = {}, pctMode = false;
let aiOn = false, aiSt = null, aiKey = "", aiSum = null, aiLast = 0;
const AI_UP = "rgba(46,189,133,0.3)", AI_DN = "rgba(246,70,93,0.3)";   // forecast candles: 30% opacity so they never look like real ones
let lineSpec = new Map(), draw = {tool:null, temp:null}, drawEl = null, binExpFn = null, srOn = false, liqOn = false, srLines = [], srZones = [], srKey = "", liqKey = "", liqData = null, stSigs = [], plusUntil = 0, lastHov = null, lastTick = 0;

const css = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const dark = () => document.documentElement.dataset.theme !== "light";
function opts(){
  const d = dark(), grid = gridCol();
  return {
    // transparent canvas: the chart-wrap paints the Binance chart colour (var(--chart-bg)) and the wide grid canvas sits underneath
    layout:{background:{type:"solid", color:"transparent"}, textColor: d ? "#848E9C" : "#707A8A", fontFamily:"Manrope, system-ui, sans-serif", fontSize:10.5, attributionLogo:false,
      panes:{separatorColor: d ? "#222E45" : "#E4E9F2", separatorHoverColor:"rgba(46,107,255,.25)", enableResize:true}},
    grid:{vertLines:{color:grid}, horzLines:{visible:false}},
    rightPriceScale:{borderVisible:false, scaleMargins:{top:0.03, bottom:0.03}, minimumWidth:62, entireTextOnly:true},
    timeScale:{borderVisible:false, timeVisible:true, secondsVisible: sec < 60, rightOffset:8, barSpacing: tf === "tick" ? 3 : 7, minBarSpacing:0.8, tickMarkFormatter: undefined, tickMarkMaxCharacterLength:15},
    crosshair:{mode:0, vertLine:{color: d ? "#848E9C" : "#707A8A", style:2, width:1, labelBackgroundColor: d ? "#474D57" : "#3B424C"}, horzLine:{color: d ? "#848E9C" : "#707A8A", style:2, width:1, labelVisible:false}},
    handleScroll:{vertTouchDrag:true, mouseWheel:true, pressedMouseMove:true, horzTouchDrag:true},
    handleScale:{pinch:true, mouseWheel:true, axisPressedMouseMove:{time:true, price:true}, axisDoubleClickReset:true},
    kineticScroll:{touch:true, mouse:false},
    trackingMode:{exitMode:1},
    localization:{priceFormatter: v => M.fmtPx(M.get(sym), v), timeFormatter: t => { const d = new Date(t*1000), z = n => String(n).padStart(2,"0"); return `${d.getUTCFullYear()}-${z(d.getUTCMonth()+1)}-${z(d.getUTCDate())} ${z(d.getUTCHours())}:${z(d.getUTCMinutes())}${sec < 60 ? ":" + z(d.getUTCSeconds()) : ""}`; }}
  };
}
/* Binance chart grid: same hairline colour as Binance (#333B46 on #1F2630), wide cells (~65 px rows, ~140 px columns) */
function gridCol(){ return dark() ? "rgba(132,142,156,.2)" : "rgba(132,142,156,.15)"; }
/* LWC's own price-tick step (same algorithm as its PriceTickMarkBuilder) → grid rows sit exactly on a price label, every 1st or 2nd label */
function lwcStep(hi, lo, H, fs, minMove){
  const s = (hi - lo) * Math.ceil(2.5 * fs) / H, eps = 1e-14; let best = Infinity;
  for (const seq of [[2, 2.5, 2], [2, 2, 2.5], [2.5, 2, 2]]){
    let e = Math.pow(10, Math.max(0, Math.ceil(Math.log10(hi - lo)))), r = 0, h = seq[0];
    while (e >= minMove - eps && e > minMove + eps && e >= s * h - eps && e >= 1 - eps){ e /= h; h = seq[++r % 3]; }
    if (e <= minMove + eps) e = minMove; e = Math.max(1, e);
    if (Math.abs(e - 1) < eps && minMove < 1){ const za = [2, 2.5, 2]; r = 0; h = za[0]; while (e >= s * h - eps && e > minMove + eps){ e /= h; h = za[++r % 3]; } }
    best = Math.min(best, e);
  }
  return best;
}
function drawGrid(){
  const cv = ui.grid; if (!cv || !chart || !S.main) return;
  let H, W; try { H = chart.panes()[0].getHeight(); W = el.clientWidth; } catch { return; }
  const top = S.main.coordinateToPrice(0), bot = S.main.coordinateToPrice(H - 1), dpr = Math.min(2, window.devicePixelRatio || 1);
  const key = [W, el.clientHeight, H, top, bot, dark(), dpr, pctMode].join("|"); if (cv._k === key) return; cv._k = key;
  const Hc = el.clientHeight;
  if (cv._w !== W || cv._h !== Hc || cv._d !== dpr){ cv._w = W; cv._h = Hc; cv._d = dpr; cv.width = W * dpr; cv.height = Hc * dpr; cv.style.width = W + "px"; cv.style.height = Hc + "px"; }
  const c = cv.getContext("2d"); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, Hc);
  if (top == null || bot == null || !(top > bot) || pctMode) return;
  const dp = M.get(sym)?.dp ?? 2, mm = Math.pow(10, -dp), st = lwcStep(top, bot, H, 10.5, mm), px = st / (top - bot) * H, step = px >= 52 ? st : st * 2;
  c.fillStyle = gridCol();
  for (let v = Math.ceil(bot / step) * step; v <= top; v += step){ const y = S.main.priceToCoordinate(v); if (y == null || y < 4 || y > H - 4) continue; c.fillRect(0, Math.round(y), W, 1); }
}
const fmtVol = v => v >= 1e9 ? (v/1e9).toFixed(2)+"B" : v >= 1e6 ? (v/1e6).toFixed(2)+"M" : v >= 1e3 ? (v/1e3).toFixed(2)+"K" : (+v).toFixed(v < 10 ? 3 : 2);

function mount(container, parts, detailCb){
  destroy();
  el = container; ui = parts || {}; onDetail = detailCb;
  inds = ui.noInd ? [] : (store.s.settings.inds || []).slice(); { let n = 0; inds = inds.filter(k => k !== "AI" && (k === "VOL" || ++n <= MAXI)); } if (!ui.noInd && (ui.mode === "bin" ? store.s.settings.aiFc !== false : store.s.settings.aiFc2 === true)) inds.push("AI");   // v7.5 AI Forecast on every chart: on by default on Up / Down, off elsewhere type = "candle";   // v7.4: the candle/line toggle was removed — the "Time" interval is the line view
  offs.push(bus.on("tick", onTick), bus.on("trade", onTrade), bus.on("theme", () => { if (chart){ build(); } }), bus.on("positions", syncLines), bus.on("history", syncLines), bus.on("chartprefs", applyPrefs), bus.on("settled", binFx));
  ro = new ResizeObserver(() => { if (chart) chart.applyOptions({width: el.clientWidth, height: el.clientHeight}); ui.liqTip?.classList.add("hide"); });
  ro.observe(el);
  // overlay layers
  el.insertAdjacentHTML("afterend", `<svg class="draw-svg" id="drawSvg"></svg><canvas class="liq-cv" id="liqCv"></canvas><div class="liq-tip hide" id="liqTip"></div><div class="lqbox hide" id="lqBox"></div><div class="lqpop hide" id="lqPop"></div><div class="aibox hide" id="aiBox"></div><div class="ovl2" id="ovl2"></div><div class="cbox hide" id="cbox"></div><button class="auto-btn hide" id="autoBtn" aria-label="Auto scale">A</button>`);
  el.parentElement.querySelector(":scope > .grid-cv")?.remove(); el.insertAdjacentHTML("beforebegin", `<canvas class="grid-cv" aria-hidden="true"></canvas>`); ui.grid = el.previousElementSibling;
  if (getComputedStyle(el).position === "static") el.style.position = "relative"; el.style.zIndex = "1";
  drawEl = el.parentElement.querySelector("#drawSvg");
  ui.ovl2 = el.parentElement.querySelector("#ovl2"); ui.liq = el.parentElement.querySelector("#liqCv"); ui.liqTip = el.parentElement.querySelector("#liqTip"); ui.lqBox = el.parentElement.querySelector("#lqBox"); ui.lqPop = el.parentElement.querySelector("#lqPop"); ui.aiBox = el.parentElement.querySelector("#aiBox"); ui.cbox = el.parentElement.querySelector("#cbox"); ui.auto = el.parentElement.querySelector("#autoBtn");
  ui.auto.onclick = () => { chart?.priceScale("right").applyOptions({autoScale:true}); ui.auto.classList.add("hide"); };
  bindDraw(); bindAxisTap(); bindDrag(); bindMarks(); bindAxisDrag(); bindPbox(); bindLiq(); bindAi();
  loop();
}

/* ---- Auto-fit: the price scale always contains the visible candles' high AND low (+ room for the legend and the High/Low labels).
   Indicator overlays (SuperTrend, BOLL, ...) never stretch the scale, so candles stay full-size on every timeframe (1s ... 1M). ---- */
function fitInfo(base){
  try {
    if (!chart || !bars.length) return base();
    const vr = chart.timeScale().getVisibleLogicalRange(); if (!vr) return base();
    const lineMode = tf === "tick" || type === "line", L = bars.length - 1;
    let hi = -Infinity, lo = Infinity;
    for (let i = Math.max(0, Math.floor(vr.from)), z = Math.min(L, Math.ceil(vr.to)); i <= z; i++){ const b = bars[i]; const h = lineMode ? b.close : b.high, l = lineMode ? b.close : b.low; if (h > hi) hi = h; if (l < lo) lo = l; }
    if (!(hi >= lo) || !isFinite(hi) || !isFinite(lo)) return base();
    const ref = bars[L].close || hi, minR = Math.max(ref * 0.00035, Math.pow(10, -(M.get(sym)?.dp ?? 2)) * 8);
    if (hi - lo < minR){ const m = (hi + lo) / 2; hi = m + minR / 2; lo = m - minR / 2; }
    const lg = ui.legend ? ui.legend.offsetHeight : 0;
    return {priceRange:{minValue:lo, maxValue:hi}, margins:{above: Math.max(26, lg + 18), below: 26}};
  } catch { return base(); }
}

/* ---- Build / rebuild series ---- */
function build(){
  if (chart){ chart.remove(); chart = null; }
  lines.clear();
  UP = "#2EBD85"; DN = "#F6465D"; syncCols();
  chart = LW.createChart(el, Object.assign({width: el.clientWidth, height: el.clientHeight}, opts()));
  const p = M.get(sym), dp = p?.dp ?? 2, pf = {type:"price", precision:dp, minMove: Math.pow(10, -dp)};
  S = {};
  const lineMode = tf === "tick" || type === "line";
  if (lineMode){
    S.main = chart.addSeries(LW.AreaSeries, {lineColor:"#2E6BFF", topColor:"rgba(46,107,255,.30)", bottomColor:"rgba(46,107,255,0)", lineWidth:1.5, lineType: tf === "tick" ? 2 : 0, priceFormat:pf, autoscaleInfoProvider:fitInfo, lastPriceAnimation:1, lastValueVisible:false, priceLineVisible:false, priceLineColor: dark() ? "#B7BDC6" : "#474D57", priceLineStyle:2, crosshairMarkerRadius:3});
  } else {
    S.main = chart.addSeries(LW.CandlestickSeries, {upColor:UP, downColor:DN, borderVisible:false, wickUpColor:UP, wickDownColor:DN, priceFormat:pf, autoscaleInfoProvider:fitInfo, lastValueVisible:false, priceLineVisible:false, priceLineColor: dark() ? "#B7BDC6" : "#474D57", priceLineStyle:2});
  }
  chart.priceScale("right").applyOptions({mode: pctMode ? 2 : 0});
  try { LW.createTextWatermark(chart.panes()[0], {horzAlign:"center", vertAlign:"center", lines:[{text:"NovaTrade", color: dark() ? "rgba(148,163,184,.07)" : "rgba(100,116,139,.07)", fontSize:28, fontStyle:"700"}]}); } catch {}
  const ln = (color, w=1, pane=0, extra={}) => chart.addSeries(LW.LineSeries, Object.assign({color, lineWidth:w, autoscaleInfoProvider:() => null, priceLineVisible:false, lastValueVisible:false, crosshairMarkerVisible:false, priceFormat:pf}, extra), pane);
  if (!lineMode && inds.includes("MA")){ S.m7 = ln(COL.m7); S.m25 = ln(COL.m25); S.m99 = ln(COL.m99); }
  if (!lineMode && inds.includes("EMA")){ S.e7 = ln(COL.e7); S.e25 = ln(COL.e25); S.e99 = ln(COL.e99); }
  if (!lineMode && inds.includes("BOLL")){ S.bu = ln(COL.boll); S.bm = ln(COL.bollMid, 1, 0, {lineStyle:2}); S.bl = ln(COL.boll); }
  if (!lineMode && inds.includes("SAR")) S.sar = ln(COL.sar, 1, 0, {lineVisible:false, pointMarkersVisible:true, pointMarkersRadius:1.6});
  if (!lineMode && inds.includes("VWAP")) S.vw = ln(COL.vwap, 1.3);
  if (!lineMode && inds.includes("SUPER")) S.st = ln(UP, 1.5);
  aiOn = !lineMode && sec <= 86400 && inds.includes("AI"); aiKey = ""; aiSum = null; aiBoxSync();   // v7.5: forecast LINE on its own SVG layer (aiDraw), every chart mode
  srOn = !lineMode && inds.includes("SR"); liqOn = !lineMode && inds.includes("LIQ"); srLines = []; liqKey = "";
  let pane = 1;
  // Volume in its own pane under the candles (Binance style): bars never overlap price, no averages on it
  if (inds.includes("VOL")){
    S.vol = chart.addSeries(LW.HistogramSeries, {priceFormat:{type:"volume"}, lastValueVisible:false, priceLineVisible:false}, pane);
    S.vol.priceScale().applyOptions({scaleMargins:{top:0.22, bottom:0}});
    pane++;
  }
  if (inds.includes("RSI")){
    S.rsi = chart.addSeries(LW.LineSeries, {color:COL.rsi, lineWidth:1.2, priceLineVisible:false, lastValueVisible:true, priceFormat:{type:"price", precision:2, minMove:0.01}}, pane);
    S.rsi.createPriceLine({price:70, color:"rgba(240,67,90,.6)", lineStyle:2, lineWidth:1, axisLabelVisible:false});
    S.rsi.createPriceLine({price:30, color:"rgba(18,184,134,.6)", lineStyle:2, lineWidth:1, axisLabelVisible:false});
    pane++;
  }
  if (inds.includes("MACD")){
    const mf = {type:"price", precision: Math.max(2, dp+1), minMove: Math.pow(10, -(dp+1))};
    S.mh = chart.addSeries(LW.HistogramSeries, {priceLineVisible:false, lastValueVisible:false, priceFormat:mf}, pane);
    S.ml = chart.addSeries(LW.LineSeries, {color:COL.macd, lineWidth:1, priceLineVisible:false, lastValueVisible:false, priceFormat:mf}, pane);
    S.ms = chart.addSeries(LW.LineSeries, {color:COL.sig, lineWidth:1, priceLineVisible:false, lastValueVisible:false, priceFormat:mf}, pane);
    pane++;
  }
  const sub = Math.max(64, Math.round(el.clientHeight * 0.18));
  if (!ui.vlg){ ui.vlg = document.createElement("div"); ui.vlg.className = "vol-lg"; }
  el.parentElement.appendChild(ui.vlg); ui.vlg.style.display = S.vol ? "" : "none";
  chart.panes().forEach((pn, i) => { if (i > 0) pn.setHeight(sub); });
  chart.subscribeCrosshairMove(prm => {
    if (!prm || !prm.point){ hover = null; hoverPt = null; lastHov = null; legend(); crossBox(); return; }
    if (prm.time == null){ hover = null; lastHov = null; hoverPt = prm.point; legend(); crossBox(); priceLabel(); return; }   // right / empty area: price + % only
    const i = findIdx(prm.time - TZ); hover = i >= 0 ? i : null; hoverPt = prm.point;
    if (hover != null && hover !== lastHov){ const n = performance.now();   // haptics (Binance-strong): long pulse when the crosshair window opens, a hard 20 ms click on EVERY new candle while sliding (U.buzz respects the haptic setting)
      if (lastHov == null) U.buzz(45); else if (n - lastTick > 16) U.buzz(20); lastTick = n; lastHov = hover; }
    legend(); crossBox();
  });
  chart.subscribeClick(() => { if (hover == null) ui.cbox?.classList.add("hide"); });
  chart.timeScale().subscribeVisibleLogicalRangeChange(() => { checkAuto(); moreCheck(); });
  setAll();
  syncLines();
}
function findIdx(t){ let lo = 0, hi = bars.length - 1; while (lo <= hi){ const m = (lo+hi) >> 1; if (bars[m].time === t) return m; if (bars[m].time < t) lo = m+1; else hi = m-1; } return -1; }
function checkAuto(){ if (!chart || !ui.auto) return; const a = chart.priceScale("right").options().autoScale; ui.auto.classList.toggle("hide", a); }

/* ---- Data ---- */
const T = t => t + TZ;
function calc(){
  const c = bars.map(b => b.close), r = {};
  if (S.m7){ const q = IS("MA"); r.m7 = IND.sma(c,q.p1); r.m25 = IND.sma(c,q.p2); r.m99 = IND.sma(c,q.p3); }
  if (S.e7){ const q = IS("EMA"); r.e7 = IND.ema(c,q.p1); r.e25 = IND.ema(c,q.p2); r.e99 = IND.ema(c,q.p3); }
  if (S.bu){ const q = IS("BOLL"); r.boll = IND.boll(bars, Math.round(q.n), q.m); }
  if (S.sar){ const q = IS("SAR"); r.sar = IND.sar(bars, q.step, q.max); }
  if (S.vw) r.vw = IND.vwap(bars);
  if (S.st){ const q = IS("SUPER"); r.st = superTrend(bars, Math.round(q.n), q.m, q.conf); stSigs = r.st.sig; } else stSigs = [];
  if (S.rsi) r.rsi = IND.rsi(bars, Math.round(IS("RSI").n));
  if (S.mh){ const q = IS("MACD"); r.macd = IND.macd(bars, Math.round(q.f), Math.round(q.s), Math.round(q.g)); }
  return r;
}
/* SuperTrend — NON-REPAINTING: the trend only flips on a CLOSED candle that closes beyond the band by conf×ATR (filters wick noise);
   the forming candle never flips the direction or creates a signal. sig = [{i, d}] (d 1 = BUY, -1 = SELL) on closed candles only. */
function superTrend(bs, n, mult, conf){
  const N = bs.length, val = new Array(N).fill(null), dir = new Array(N).fill(null), sig = [], a = new Array(N).fill(null);
  let pr = null;
  for (let i = 0; i < N; i++){ const b = bs[i], pc = i ? bs[i-1].close : b.close, tr = Math.max(b.high - b.low, Math.abs(b.high - pc), Math.abs(b.low - pc));
    if (i < n){ pr = (pr || 0) + tr; if (i === n - 1){ pr /= n; a[i] = pr; } continue; } pr = (pr * (n - 1) + tr) / n; a[i] = pr; }
  let fu = null, fl = null, d = 1;
  for (let i = 0; i < N; i++){
    if (a[i] == null) continue;
    const b = bs[i], closed = i < N - 1, hl2 = (b.high + b.low) / 2, bu = hl2 + mult * a[i], bl = hl2 - mult * a[i], pc = i ? bs[i-1].close : b.close;
    const nfu = fu == null || bu < fu || pc > fu ? bu : fu, nfl = fl == null || bl > fl || pc < fl ? bl : fl;
    let nd = d;
    if (closed && val[i-1] != null){ if (d === 1 && b.close < nfl - conf * a[i]) nd = -1; else if (d === -1 && b.close > nfu + conf * a[i]) nd = 1; }
    if (closed){ fu = nfu; fl = nfl; if (nd !== d && val[i-1] != null) sig.push({i, d:nd}); d = nd; }
    val[i] = d === 1 ? nfl : nfu; dir[i] = d;
  }
  return {val, dir, sig};
}
/* Support / Resistance zones — only levels a human would draw: confirmed swing pivots (k bars each side) that price turned at TWICE or more,
   merged into a cluster (one thin zone); max 2-3 per side, spaced apart, nearest-strongest first. If a side has no repeated pivot, the single
   most prominent swing high/low on that side is used instead. Returns zones [{p, lo, hi, n, i0}] — drawn as thin translucent rectangles. */
function calcSR(){
  const q = IS("SR"), lv = Math.max(1, Math.min(3, Math.round(q.lv))), k0 = Math.max(2, Math.round(q.k)), L = bars.length - 1, out = {res:[], sup:[]};
  if (L < 24) return out;
  const last = bars[L].close, from = Math.max(0, L - 700); let atr = 0, cn = 0; for (let i = Math.max(1, L - 30); i < L; i++){ atr += bars[i].high - bars[i].low; cn++; } atr = atr / (cn || 1);
  const tol = Math.max(atr * 0.9, last * 0.0003), far = last * 0.2;
  const pivots = k => { const piv = [];
    for (let i = from + k; i <= L - 1 - k; i++){
      let h = true, l = true; for (let j = 1; j <= k; j++){ if (bars[i-j].high >= bars[i].high || bars[i+j].high > bars[i].high) h = false; if (bars[i-j].low <= bars[i].low || bars[i+j].low < bars[i].low) l = false; if (!h && !l) break; }
      if (h) piv.push({p:bars[i].high, i}); if (l) piv.push({p:bars[i].low, i}); }
    return piv; };
  const cluster = piv => { const cl = []; piv.sort((x, y) => x.p - y.p);
    piv.forEach(v => { const c = cl[cl.length - 1]; if (c && v.p - c.sum / c.n <= tol){ c.sum += v.p; c.n++; c.hi = v.p; c.last = Math.max(c.last, v.i); c.first = Math.min(c.first, v.i); } else cl.push({sum:v.p, n:1, lo:v.p, hi:v.p, last:v.i, first:v.i}); });
    return cl.map(c => { const m = c.sum / c.n, th = Math.min(Math.max(c.hi - c.lo, atr * 0.15), atr * 0.4, last * 0.0028); return {p:m, lo:m - th / 2, hi:m + th / 2, n:c.n, i0:c.first, sc:c.n * 10 + c.last / L * 6 - Math.abs(m - last) / far * 4}; }); };
  const pick = (arr, side) => { const o = []; arr.sort((x, y) => y.sc - x.sc).forEach(z => { if (o.length < lv && !o.some(y => Math.abs(y.p - z.p) < tol * 1.6)) o.push(z); }); return o.sort((x, y) => side === "res" ? x.p - y.p : y.p - x.p); };
  let cand = [];
  for (const k of [k0, 3, 2]){
    cand = cluster(pivots(k)).filter(z => z.n >= 2);
    const r = cand.filter(z => z.p > last + tol * 0.5 && z.p - last < far), sp = cand.filter(z => z.p < last - tol * 0.5 && last - z.p < far);
    out.res = pick(r, "res"); out.sup = pick(sp, "sup");
    if (out.res.length && out.sup.length) break;
  }
  // fallback: the most prominent single swing on a side that has no repeated pivot
  const all = cluster(pivots(Math.max(3, k0)));
  if (!out.res.length){ const z = all.filter(z => z.p > last + tol * 0.5 && z.p - last < far).sort((x, y) => y.p - x.p)[0]; if (z) out.res = [z]; }
  if (!out.sup.length){ const z = all.filter(z => z.p < last - tol * 0.5 && last - z.p < far).sort((x, y) => x.p - y.p)[0]; if (z) out.sup = [z]; }
  return out;
}
function syncSR(){
  if (!S.main) return;
  const lastC = bars.length ? bars[bars.length-1].close : 0;
  const key = srOn ? bars.length + "|" + bars[bars.length-1]?.time + "|" + JSON.stringify(IS("SR")) + "|" + Math.round(lastC / (lastC * 0.0015 || 1)) : "";
  if (key === srKey) return; srKey = key;
  srLines.forEach(l => { try { S.main.removePriceLine(l); } catch {} }); srLines = []; srZones = [];
  if (!srOn || !bars.length) return;
  const r = calcSR();
  srZones = [...r.res.map(z => Object.assign({k:"r"}, z)), ...r.sup.map(z => Object.assign({k:"s"}, z))];
}
/* LIQ — estimated liquidation map (a model built from the chart's own candles, not an exchange order feed).
   Every confirmed swing high / low (and each window extreme) is treated as a place where leveraged positions were opened; for each
   leverage in the settings (10x 25x 50x 100x) the liquidation price is entry x (1 -/+ 0.92/lev), sized by the candle's quote volume x a
   leverage weight x recency. Levels still ahead of the price are OPEN (longs below, shorts above); levels the price already traded through
   are LIQUIDATED at the candle that swept them. Only the big clusters are kept (C6c) and close neighbours are merged (C6f). */
const LEVW = {10:1, 25:.85, 50:.65, 100:.45};
const liqBias = (l, s) => s > l * 1.15 ? "Long" : l > s * 1.15 ? "Short" : "Neutral";
function calcLiq(bs, q){
  q = q || IS("LIQ"); bs = bs || bars;
  const levs = String(q.lev).split(",").map(Number).filter(x => x >= 2 && x <= 200), L = bs.length - 1;
  if (L < 20 || !levs.length) return null;
  const from = Math.max(0, L - 500), k = 3, last = bs[L].close;
  let lo = Infinity, hi = -Infinity; for (let i = from; i <= L; i++){ lo = Math.min(lo, bs[i].low); hi = Math.max(hi, bs[i].high); }
  const pad = Math.max((hi - lo) * 0.25, (hi + lo) / 2 * 0.025), rLo = lo - pad, rHi = hi + pad, nb = Math.max(60, Math.min(600, Math.round(q.bins))), bw = (rHi - rLo) / nb;
  let vmax = 0; for (let i = from; i <= L; i++) vmax = Math.max(vmax, bs[i].volume || 0); const vfb = vmax || 1;
  const minAfter = new Array(L + 2).fill(Infinity), maxAfter = new Array(L + 2).fill(-Infinity);
  for (let i = L; i >= 0; i--){ minAfter[i] = Math.min(minAfter[i+1], bs[i].low); maxAfter[i] = Math.max(maxAfter[i+1], bs[i].high); }
  const bins = Array.from({length:nb}, () => ({usd:0, i0:L})), sweeps = new Map();
  const add = (price, usd, i0, long) => {
    if (price < rLo || price >= rHi) return;
    const hit = long ? minAfter[i0 + 1] <= price : maxAfter[i0 + 1] >= price;
    if (!hit){ const b = bins[Math.floor((price - rLo) / bw)]; b.usd += usd; b.i0 = Math.min(b.i0, i0); return; }
    let j = i0 + 1; while (j <= L && !(long ? bs[j].low <= price : bs[j].high >= price)) j++;   // the candle that liquidated it
    if (j > L) return; const key = j + (long ? "l" : "s"), o = sweeps.get(key) || {j, side: long ? "l" : "s", usd:0, pw:0}; o.usd += usd; o.pw += usd * price; sweeps.set(key, o);
  };
  const piv = (i, kk) => { let h = true, l = true; for (let j = 1; j <= kk; j++){ if (bs[i-j].high >= bs[i].high || bs[i+j].high > bs[i].high) h = false; if (bs[i-j].low <= bs[i].low || bs[i+j].low < bs[i].low) l = false; } return [h, l]; };
  const use = (i, h, l, sw) => {
    const vol = (bs[i].volume || 0) || vfb * 0.2, usd0 = vol * bs[i].close, rec = 0.55 + 0.45 * (i - from) / (L - from);
    levs.forEach(lv => { const wt = (LEVW[lv] ?? 0.5) * rec * sw * 0.9, f = 0.92 / lv;
      if (l) add(bs[i].low * (1 - f), usd0 * wt, i, true);
      if (h) add(bs[i].high * (1 + f), usd0 * wt, i, false);
    });
  };
  for (let i = from + 2; i <= L - 2; i++){
    let [h, l] = i >= from + k && i <= L - k ? piv(i, k) : [false, false], sw = 1;   // strong pivots (3 bars each side) + weaker ones (2 bars, 60% weight)
    if (!h && !l){ [h, l] = piv(i, 2); sw = 0.6; }
    if (h || l) use(i, h, l, sw);
  }
  const win = Math.max(6, Math.round((L - from) / 24));   // window extremes: thin 1s…30s data still gets a map
  for (let w0 = from; w0 <= L - 1; w0 += win){ let hi2 = w0, lo2 = w0; for (let i = w0; i < Math.min(L, w0 + win); i++){ if (bs[i].high > bs[hi2].high) hi2 = i; if (bs[i].low < bs[lo2].low) lo2 = i; } use(hi2, true, false, 0.5); use(lo2, false, true, 0.5); }
  const mid = n => rLo + (n + .5) * bw;
  let totL = 0, totS = 0; bins.forEach((b, n) => { if (b.usd) mid(n) < last ? totL += b.usd : totS += b.usd; });
  // clusters = local peaks (±2 bins), mass = the peak bin + its two neighbours
  const pk = [];
  for (let n = 0; n < nb; n++){ const u = bins[n].usd; if (!u) continue; let top = true;
    for (let d = -2; d <= 2 && top; d++){ if (!d) continue; const v = bins[n + d] ? bins[n + d].usd : 0; if (v > u || (v === u && d < 0)) top = false; }
    if (!top) continue; let m = 0, pw = 0, i0 = L; for (let d = -1; d <= 1; d++){ const b = bins[n + d]; if (b && b.usd){ m += b.usd; pw += b.usd * mid(n + d); i0 = Math.min(i0, b.i0); } }
    pk.push({p:pw / m, usd:m, i0, side: mid(n) < last ? "l" : "s"}); }
  const gmx = pk.reduce((a, v) => Math.max(a, v.usd), 0), groups = [];
  ["l", "s"].forEach(sd => {
    const arr = pk.filter(v => v.side === sd), mx = arr.reduce((a, v) => Math.max(a, v.usd), 0);
    // only the levels that matter: >= 30% of the biggest level on this side and >= 12% of the biggest overall, max 6 → max 4 lines per side
    const sig = arr.filter(v => v.usd >= mx * 0.3 && v.usd >= gmx * 0.12).sort((a, b) => b.usd - a.usd).slice(0, 6).sort((a, b) => Math.abs(a.p - last) - Math.abs(b.p - last));
    const gs = [];
    // a level within ~25% (of its distance to the price) of a nearer one joins it — at most 3 levels in one line
    sig.forEach(v => { const g = gs.find(g => g.m.length < 3 && Math.abs(v.p - g.m[0].p) <= Math.abs(g.m[0].p - last) * 0.25); if (g) g.m.push(v); else gs.push({m:[v]}); });
    gs.forEach(g => { g.usd = g.m.reduce((a, v) => a + v.usd, 0); g.p = g.m.reduce((a, v) => a + v.p * v.usd, 0) / g.usd; g.i0 = Math.min(...g.m.map(v => v.i0)); g.side = sd; g.m.sort((a, b) => b.p - a.p); });
    gs.sort((a, b) => b.usd - a.usd).slice(0, 4).forEach(g => groups.push(g));
  });
  const past = [...sweeps.values()].map(o => ({j:o.j, side:o.side, usd:o.usd, p:o.pw / o.usd}));
  /* v7.8.3 realistic amounts: the shape stays, the total is scaled to the open interest (Binance futures) or, without it, to recent traded value */
  const tot = totL + totS; let cap = liqCap(bs, L);
  if (tot > 0 && cap > 0 && cap < tot){ const f = cap / tot; totL *= f; totS *= f; groups.forEach(g => { g.usd *= f; g.m.forEach(v => v.usd *= f); }); past.forEach(v => v.usd *= f); }
  liqReal(bs, L, past);
  const smx = past.reduce((a, v) => Math.max(a, v.usd), 0);
  return {groups, gmx: groups.reduce((a, g) => Math.max(a, g.usd), 0), past, pmx: smx, totL, totS, last, bias: liqBias(totL, totS), n: bs.length,
    chg: (last - bs[Math.max(0, L - 50)].close) / bs[Math.max(0, L - 50)].close * 100};
}
/* v7.8.4 real liquidations (OKX history ~24h + Binance / Bybit live, js/liq.js) replace the estimated tags on the candles they cover,
   so the same candle is never counted twice: estimate before the real data starts, real data after */
function liqReal(bs, L, past){
  if (!window.LIQ || !liqLive.c || !LIQ.live) return;
  const ev = LIQ.live([liqLive.c], 5000).filter(e => e.usd > 0 && e.ts); if (!ev.length) return;
  const t0 = Math.min(...ev.map(e => e.ts)) / 1000, sec2 = L > 0 ? bs[L].time - bs[L - 1].time : 60;
  if (t0 > bs[L].time + sec2) return;
  for (let i = past.length - 1; i >= 0; i--) if (bs[past[i].j].time + sec2 > t0) past.splice(i, 1);
  const m = new Map();
  ev.forEach(e => { const t = e.ts / 1000; if (t < bs[0].time) return; let lo = 0, hi = L; while (lo < hi){ const md = (lo + hi + 1) >> 1; if (bs[md].time <= t) lo = md; else hi = md - 1; }
    const side = e.s ? "l" : "s", k = lo + side, o = m.get(k) || {j: lo, side, usd: 0, pw: 0, real: true}; o.usd += e.usd; o.pw += e.usd * (e.px || bs[lo].close); m.set(k, o); });
  m.forEach(o => past.push({j: o.j, side: o.side, usd: o.usd, p: o.pw / o.usd, real: true}));
}
let liqRealAt = 0;
const liqOI = new Map();   /* sym -> {usd, t}: Binance futures open interest in USDT, refreshed every 5 min */
function liqCap(bs, L){
  const o = liqOI.get(sym), P = M.get(sym) || {};
  if ((!o || Date.now() - o.t > 3e5) && (P.type === "crypto" || P.src === "bnf")){ liqOI.set(sym, {usd: o ? o.usd : 0, t: Date.now()}); const s0 = sym;
    restJSON((window.CONFIG || {}).BINANCE_FAPI, `/fapi/v1/openInterest?symbol=${s0}`).then(j => { const usd = (+j.openInterest || 0) * (bars.length ? bars[bars.length - 1].close : 0); if (usd > 0){ liqOI.set(s0, {usd, t: Date.now()}); if (sym === s0) liqData = null; } }).catch(() => {}); }
  if (o && o.usd > 0) return o.usd * 0.6;   /* not every open position sits inside the map's price range */
  let n = 0, v = 0; for (let i = Math.max(0, L - 29); i <= L; i++){ v += (bs[i].volume || 0) * bs[i].close; n++; }
  return n ? v / n * 3 : 0;
}
const fmtUsd = v => "$" + (v >= 1e9 ? (v / 1e9).toFixed(2) + "B" : v >= 1e6 ? (v / 1e6).toFixed(1) + "M" : v >= 1e3 ? (v / 1e3).toFixed(1) + "K" : v.toFixed(0));
const LQC = () => dark() ? {line:"252,213,53", blue:"46,107,255", lab:"rgba(18,22,30,.92)", txt:"#FCD535", btxt:"#DCE6FF", mut:"#B7BDC6", brd:"rgba(252,213,53,.35)"} : {line:"201,148,0", blue:"46,107,255", lab:"rgba(255,255,255,.96)", txt:"#8A5F00", btxt:"#1F4FD1", mut:"#474D57", brd:"rgba(201,148,0,.45)"};
const LQ_UP = "#2EBD85", LQ_DN = "#F6465D";
function drawLiq(occ){
  const cv = ui.liq; if (!cv) return;
  if (!liqOn || !chart || !S.main || !bars.length){
    if (cv._on){ cv._on = false; cv._hit = null; const c = cv.getContext("2d"); c.clearRect(0, 0, cv.width, cv.height); ui.liqTip?.classList.add("hide"); ui.lqBox?.classList.add("hide"); ui.lqPop?.classList.add("hide"); } if (liqLive.c) liqLiveOff(); return; }
  const key = sym + "|" + tf + "|" + bars.length + "|" + bars[bars.length-1].time + JSON.stringify(IS("LIQ"));
  if (!liqData || liqData._k !== key){ liqData = calcLiq(bars); if (liqData) liqData._k = key; else liqData = {none:true, _k:key}; }
  const dpr = Math.min(2, window.devicePixelRatio || 1), W = el.clientWidth, H = chart.panes()[0].getHeight(), pw = chart.timeScale().width();
  if (cv._w !== W || cv._h !== H || cv._d !== dpr){ cv._w = W; cv._h = H; cv._d = dpr; cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + "px"; cv.style.height = H + "px"; }
  const c = cv.getContext("2d"); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H); cv._on = true; const hits = cv._hit = [];
  liqBoxSync();
  if (liqData.none) return;
  const d = liqData, ts = chart.timeScale(), C = LQC(), px = bars[bars.length - 1].close;
  const X0 = i => { const x = ts.logicalToCoordinate(i); return x == null ? 0 : Math.max(0, Math.min(pw, x)); };
  // 1) open levels (v7.5): a level on its own = one thin line; 2-3 levels merged into one cluster = a shaded BAND over their price range
  //    (edge lines + translucent fill). High-impact clusters (>= 55% of the biggest) are gold, the rest blue. Drawn only while inside the visible range.
  const imp = g => g.usd >= (d.gmx || 1) * 0.55, vis = [];
  d.groups.forEach(g => {
    const hiP = g.m.length > 1 ? g.m[0].p : g.p, loP = g.m.length > 1 ? g.m[g.m.length - 1].p : g.p;
    let ya = S.main.priceToCoordinate(hiP), yb = S.main.priceToCoordinate(loP); if (ya == null || yb == null) return;
    const band = g.m.length > 1; let yc = (ya + yb) / 2;
    if (band && yb - ya < 6){ ya = yc - 3; yb = yc + 3; }
    if (yb < 4 || ya > H - 4) return;
    const x0 = X0(g.i0), gold = imp(g), rgb = gold ? C.line : C.blue, t = Math.sqrt(g.usd / (d.gmx || 1));
    if (band){
      const a = Math.max(2, ya), b = Math.min(H - 2, yb);
      c.fillStyle = `rgba(${rgb},${(dark() ? 0.13 : 0.11) + 0.1 * t})`; c.fillRect(x0, a, pw - x0, b - a);
      c.fillStyle = `rgba(${rgb},${(0.55 + 0.35 * t).toFixed(2)})`; if (ya >= 2) c.fillRect(x0, Math.round(ya) - .5, pw - x0, 1); if (yb <= H - 2) c.fillRect(x0, Math.round(yb) - .5, pw - x0, 1);
      yc = Math.max(10, Math.min(H - 10, (a + b) / 2));
    } else {
      if (yc < 4 || yc > H - 4) return;
      c.fillStyle = `rgba(${rgb},${(0.4 + 0.45 * t).toFixed(2)})`; c.fillRect(x0, Math.round(yc) - .6, pw - x0, 1.2);
    }
    hits.push({x0, x1:pw, y0:Math.min(ya, yc - 7), y1:Math.max(yb, yc + 7), g, pri:1}); vis.push({g, y:yc, gold, rgb});
  });
  // 2) tags: pill at the right end of the plot (never on the price axis) + connector + ring (ring = cluster colour, dot inside = red long / green short).
  //    Gold (impact) tags add the live distance to the price: "+1.25%" above, "-0.84%" below. Of two touching tags the smaller is skipped.
  c.textBaseline = "middle"; c.textAlign = "left";
  const placed = [], F1 = "700 10px Manrope, system-ui, sans-serif", F2 = "600 9.5px Manrope, system-ui, sans-serif";
  vis.sort((a, b) => b.g.usd - a.g.usd).forEach(({g, y, gold, rgb}) => {
    if (placed.some(q => Math.abs(q - y) < 17)) return; placed.push(y);
    const tx = fmtUsd(g.usd), dist = gold && px ? (g.p - px) / px * 100 : null, ds = dist == null ? "" : `${dist >= 0 ? "+" : "-"}${Math.abs(dist).toFixed(2)}%`;
    c.font = F1; const w1 = c.measureText(tx).width; c.font = F2; const w2 = ds ? c.measureText(" · " + ds).width : 0;
    const tw = w1 + w2 + 14, x = pw - 3 - tw, col = `rgb(${rgb})`, rx = x - 15;
    if (rx < 8) return;
    // connector + ring
    c.strokeStyle = `rgba(${rgb},.9)`; c.lineWidth = 1.2; c.beginPath(); c.moveTo(rx + 3.6, y); c.lineTo(x, y); c.stroke();
    c.fillStyle = C.lab; c.beginPath(); c.arc(rx, y, 3.6, 0, 6.3); c.fill(); c.stroke();
    c.fillStyle = g.side === "s" ? LQ_UP : LQ_DN; c.beginPath(); c.arc(rx, y, 1.7, 0, 6.3); c.fill();
    // pill
    c.fillStyle = C.lab; c.strokeStyle = col; c.lineWidth = 1.2; c.beginPath(); c.roundRect(x + .5, y - 8, tw, 16, 8); c.fill(); c.stroke();
    c.font = F1; c.fillStyle = gold ? C.txt : C.btxt; c.fillText(tx, x + 7, y + .5);
    if (ds){ c.font = F2; c.fillStyle = C.mut; c.fillText(" · " + ds, x + 7 + w1, y + .5); }
    hits.push({x0:rx - 5, x1:x + tw + 4, y0:y - 11, y1:y + 11, g, pri:3});
  });
  // 3) liquidations that already happened: amount UNDER the candle that triggered them, arrow pointing up at it, below any B / BUY tag
  const vr = ts.getVisibleLogicalRange();
  if (vr && d.past.length){
    const v0 = Math.max(0, Math.floor(vr.from)), v1 = Math.min(bars.length - 1, Math.ceil(vr.to)), used = [];
    c.font = "700 9px Manrope, system-ui, sans-serif"; c.textAlign = "center";
    const pv = d.past.filter(o => o.j >= v0 && o.j <= v1), vmx = pv.reduce((a, o) => Math.max(a, o.usd), 0);
    let loJ = -1; for (let i = Math.max(0, Math.ceil(vr.from)); i <= Math.min(bars.length - 1, Math.floor(vr.to)); i++) if (loJ < 0 || bars[i].low < bars[loJ].low) loJ = i;   // the visible-low label sits there
    pv.filter(o => o.usd >= Math.max(vmx * 0.3, d.pmx * 0.05)).sort((a, b) => b.usd - a.usd).forEach(o => {
      if (used.length >= 6) return; const x = ts.logicalToCoordinate(o.j), b = bars[o.j]; if (x == null || x < 14 || x > pw - 14) return;
      const yl = S.main.priceToCoordinate(b.low); if (yl == null) return;
      const top = yl + Math.max((occ && occ[o.j]) || 3, o.j === loJ ? 8 : 0), tx = fmtUsd(o.usd), tw = c.measureText(tx).width + 10;
      if (top + 20 > H) return; if (used.some(u => Math.abs(u.x - x) < (u.w + tw) / 2 + 3 && Math.abs(u.y - top) < 20)) return;
      used.push({x, y:top, w:tw});
      const col = o.side === "l" ? LQ_DN : LQ_UP;
      c.fillStyle = col; c.beginPath(); c.moveTo(x, top); c.lineTo(x - 3.5, top + 4.5); c.lineTo(x + 3.5, top + 4.5); c.closePath(); c.fill();
      c.globalAlpha = dark() ? .9 : 1; c.fillStyle = dark() ? "rgba(24,28,36,.92)" : "rgba(255,255,255,.95)"; c.beginPath(); c.roundRect(x - tw / 2, top + 4.5, tw, 13, 3); c.fill();
      c.strokeStyle = col; c.lineWidth = 1; c.stroke(); c.globalAlpha = 1;
      c.fillStyle = col; c.fillText(tx, x, top + 11.5);
      hits.push({x0:x - tw / 2 - 3, x1:x + tw / 2 + 3, y0:top - 2, y1:top + 20, o, pri:2});
    });
    c.textAlign = "left";
  }
}
/* fixed data window (top-left): open long / short totals, suggestion with "?" (basis + other timeframes) and "i" (data source) */
const ICN_I = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="M12 11v6M12 7.5v.1"/></svg>`;
/* v7.4 (J): real filled liquidation orders (OKX REST via js/liq.js) shown under the estimate; one watcher per chart coin */
let liqLive = {c: "", stop: null, off: null};
function liqLiveOff(){ liqLive.stop && liqLive.stop(); liqLive.off && liqLive.off(); liqLive = {c: "", stop: null, off: null}; }
function liqLiveSync(c){
  if (!window.LIQ || !liqOn) c = "";
  if (c !== liqLive.c){ liqLiveOff(); if (c){ liqLive = {c, stop: LIQ.watch([c], {live: false}), off: LIQ.on(() => { if (!liqOn) return; if (Date.now() - liqRealAt > 15000){ liqRealAt = Date.now(); liqData = null; drawLiq(); return; } liqBoxSync(); })}; } }
  if (!c) return null; const t = LIQ.coin(c); return t && t.ready ? t : null;
}
function liqBoxSync(){
  const bx = ui.lqBox; if (!bx) return;
  const d = liqData; if (!d || d.none){ bx.classList.add("hide"); return; }
  const top = (ui.legend && ui.legend.offsetHeight ? ui.legend.offsetTop + ui.legend.offsetHeight + 4 : 6) + (aiOn && aiSum ? 28 : 0);
  const cls = d.bias === "Long" ? "up" : d.bias === "Short" ? "down" : "";
  let small = false; try { small = chart.panes()[0].getHeight() < 230; } catch {}
  const P = M.get(sym), cr = P && P.type === "crypto"; liqLiveSync("");   // v7.5: the "Filled 24h · OKX" row is gone (user), so no OKX watcher here
  const h = small ? `<div class="lqb-r"><i style="background:${LQ_DN}"></i><b class="num">${fmtUsd(d.totL)}</b><i style="background:${LQ_UP};margin-left:4px"></i><b class="num">${fmtUsd(d.totS)}</b></div>
    <div class="lqb-s"><b class="${cls}">${d.bias}</b><span>Est.</span><button class="lqb-q" data-lqq aria-label="How the suggestion works">?</button><button class="lqb-i" data-lqi aria-label="Data source">${ICN_I}</button></div>` : `<div class="lqb-h"><b>Liquidation map</b><button class="lqb-i" data-lqi aria-label="Data source">${ICN_I}</button></div>
    <div class="lqb-src">Estimated from ${cr ? "Binance price &amp; volume" : "price &amp; tick volume"}</div>
    <div class="lqb-r"><i style="background:${LQ_DN}"></i><span>Long liq.</span><b class="num">${fmtUsd(d.totL)}</b></div>
    <div class="lqb-r"><i style="background:${LQ_UP}"></i><span>Short liq.</span><b class="num">${fmtUsd(d.totS)}</b></div>
    <div class="lqb-s"><span>Suggestion</span><b class="${cls}">${d.bias}</b><button class="lqb-q" data-lqq aria-label="How the suggestion works">?</button></div>`;
  if (bx._h !== h){ bx._h = h; bx.innerHTML = h; }
  if (bx._t !== top){ bx._t = top; bx.style.top = top + "px"; } bx.classList.toggle("sm", small);
  bx.classList.remove("hide");
}
function liqPop(title, html){
  const p = ui.lqPop; if (!p) return;
  p.innerHTML = `<div class="lqp-h"><b>${title}</b><button class="lqp-x" data-lqx aria-label="Close">${U.ic("close", 14)}</button></div><div class="lqp-b">${html}</div>`;
  p.classList.remove("hide"); ui.liqTip?.classList.add("hide");
}
const mtfCache = new Map();
async function liqBasis(){
  const d = liqData; if (!d || d.none) return; const s0 = sym, P = M.get(sym), TFN = {"1s":"1s","5s":"5s","30s":"30s","1m":"1m","5m":"5m","15m":"15m","1h":"1H","4h":"4H","1d":"1D","3d":"3D","1w":"1W","1M":"1M"};
  const tfs = [tf, ...["15m", "1h", "4h", "1d"].filter(x => x !== tf)].slice(0, 4);
  const row = (t, x) => !x ? `<tr><td>${TFN[t] || t}</td><td colspan="4" class="lqp-mut">${x === undefined ? "Loading…" : "No data"}</td></tr>` :
    `<tr${t === tf ? ' class="cur"' : ""}><td>${TFN[t] || t}</td><td class="num">${fmtUsd(x.totL)}</td><td class="num">${fmtUsd(x.totS)}</td><td class="num ${x.chg >= 0 ? "up" : "down"}">${x.chg >= 0 ? "+" : ""}${x.chg.toFixed(2)}%</td><td class="${x.bias === "Long" ? "up" : x.bias === "Short" ? "down" : ""}"><b>${x.bias}</b></td></tr>`;
  const near = (sd) => { const g = d.groups.filter(g => g.side === sd).sort((a, b) => Math.abs(a.p - d.last) - Math.abs(b.p - d.last))[0]; return g ? `${M.fmtPx(P, g.p)} (${((g.p - d.last) / d.last * 100).toFixed(2)}%) · ${fmtUsd(g.usd)}` : "--"; };
  const body = list => `<p>The map adds up where leveraged positions opened at recent swing highs and lows would be force-closed. Price is often pulled toward the <b>bigger pool</b> of liquidity, so:</p>
    <ul class="lqp-ul"><li>Short liquidations above &gt; long liquidations below (by 15%+) → <b class="up">Long</b></li><li>Long liquidations below &gt; short above (by 15%+) → <b class="down">Short</b></li><li>Within 15% of each other → <b>Neutral</b></li></ul>
    <div class="lqp-kv"><span>Nearest short cluster</span><b class="num">${near("s")}</b></div><div class="lqp-kv"><span>Nearest long cluster</span><b class="num">${near("l")}</b></div>
    <div class="lqp-sec">Across timeframes</div>
    <table class="lqp-t"><thead><tr><th>TF</th><th>Long liq.</th><th>Short liq.</th><th>Trend*</th><th>Bias</th></tr></thead><tbody>${list.map(([t, x]) => row(t, x)).join("")}</tbody></table>
    ${list.length > 1 && list.every(([, x]) => x !== undefined) ? (() => { const v = list.filter(([, x]) => x), nL = v.filter(([, x]) => x.bias === "Long").length, nS = v.filter(([, x]) => x.bias === "Short").length;
      return `<div class="lqp-sum">${nL > nS ? `<b class="up">${nL} of ${v.length}</b> timeframes lean Long` : nS > nL ? `<b class="down">${nS} of ${v.length}</b> timeframes lean Short` : "Timeframes are mixed"}${nL === v.length || nS === v.length ? " — all aligned" : ""}.</div>`; })() : `<div class="lqp-sum lqp-mut">Loading other timeframes…</div>`}
    <p class="lqp-mut">*Trend = price change over the last 50 candles of that timeframe. Current chart: ${TFN[tf] || tf}. A suggestion is a liquidity read, not a guarantee; always use a stop loss.</p>`;
  const list = tfs.map(t => [t, t === tf ? d : (mtfCache.get(s0 + "|" + t + "|" + Math.floor(Date.now() / 60000)) )]);
  liqPop("Why " + d.bias + "?", body(list));
  const got = await Promise.all(tfs.map(async t => { if (t === tf) return d; const k = s0 + "|" + t + "|" + Math.floor(Date.now() / 60000); if (mtfCache.has(k)) return mtfCache.get(k);
    try { const r = calcLiq(await M.candles(s0, t)); mtfCache.set(k, r); return r; } catch { return null; } }));
  if (s0 !== sym || !ui.lqPop || ui.lqPop.classList.contains("hide") || !ui.lqPop.querySelector(".lqp-t")) return;
  ui.lqPop.querySelector(".lqp-b").innerHTML = body(tfs.map((t, i) => [t, got[i]]));
}
function liqSource(){
  const P = M.get(sym), cr = P && P.type === "crypto", q = IS("LIQ");
  liqPop("Data source", `<div class="lqp-sec">Liquidation map (lines and amounts on the chart)</div>
    <div class="lqp-kv"><span>Market data</span><b>${cr ? "Binance (klines)" : "NovaTrade market feed"}</b></div>
    <div class="lqp-kv"><span>Pair / interval</span><b>${U.esc(M.label ? M.label(P) : sym)} · ${tf}</b></div>
    <div class="lqp-kv"><span>Inputs</span><b>Open, high, low, close, ${cr ? "traded volume" : "tick volume"}</b></div>
    <div class="lqp-kv"><span>Leverage tiers</span><b>${String(q.lev).split(",").join("x, ")}x</b></div>
    <div class="lqp-kv"><span>Candles used</span><b class="num">${Math.min(500, bars.length).toLocaleString("en-US")}</b></div>
    <p>These are <b>estimated</b> liquidation levels calculated from ${cr ? "Binance price and volume data" : "price and tick-volume data"} — not liquidation orders reported by an exchange. Positions are assumed to open at swing highs and lows; their liquidation price is worked out for each leverage tier and sized by the candle's ${cr ? "USDT volume" : "activity (relative units)"}.</p>
    <p>Open levels are still ahead of the price. Once the price trades through a level it counts as liquidated and the amount is shown under that candle. Only the largest clusters are drawn; levels close to each other are merged into one shaded band (tap it for each level). Gold = the biggest (high-impact) clusters, with the % the price must move to reach them; blue = smaller ones. The dot in each tag's ring is red for long and green for short liquidations.</p>
    <p class="lqp-mut">Impact % = a level's share of all open estimated liquidations on this chart. The map updates with every new candle.</p>`);
}
function liqTipFor(h, x, y){
  const tip = ui.liqTip, P = M.get(sym), d = liqData; if (!tip || !d) return;
  const tot = (d.totL + d.totS) || 1, pc = v => (v / tot * 100).toFixed(v / tot < 0.1 ? 2 : 1) + "%";
  if (h.g){ const g = h.g, side = g.side === "l" ? "Long" : "Short", sideTot = (g.side === "l" ? d.totL : d.totS) || 1, dist = (g.p - d.last) / d.last * 100;
    tip.innerHTML = `<div class="lqt-h"><i style="background:${g.side === "l" ? LQ_DN : LQ_UP}"></i><b>${side} liquidations</b></div>
      <div class="lqt-kv"><span>${g.m.length > 1 ? "Avg. price" : "Price"}</span><b class="num">${M.fmtPx(P, g.p)} <small>${dist >= 0 ? "+" : ""}${dist.toFixed(2)}%</small></b></div>
      <div class="lqt-kv"><span>Amount</span><b class="num">~${fmtUsd(g.usd)}</b></div>
      <div class="lqt-imp"><span>Impact</span><b class="num">${pc(g.usd)}</b><small>${(g.usd / sideTot * 100).toFixed(1)}% of ${side.toLowerCase()} side</small></div>
      ${g.m.length > 1 ? `<div class="lqt-m">${g.m.map(v => `<div><span class="num">${M.fmtPx(P, v.p)}</span><b class="num">${fmtUsd(v.usd)}</b><em class="num">${pc(v.usd)}</em></div>`).join("")}</div>` : ""}`;
  } else { const o = h.o, b = bars[o.j], dt = new Date(b.time * 1000), z = n => String(n).padStart(2, "0");
    tip.innerHTML = `<div class="lqt-h"><i style="background:${o.side === "l" ? LQ_DN : LQ_UP}"></i><b>${o.side === "l" ? "Longs" : "Shorts"} liquidated</b></div>
      <div class="lqt-kv"><span>Candle</span><b class="num">${z(dt.getMonth() + 1)}-${z(dt.getDate())} ${z(dt.getHours())}:${z(dt.getMinutes())}</b></div>
      <div class="lqt-kv"><span>Avg. level</span><b class="num">${M.fmtPx(P, o.p)}</b></div>
      <div class="lqt-kv"><span>Amount</span><b class="num">~${fmtUsd(o.usd)}</b></div>`; }
  tip.classList.remove("hide");
  const W = el.clientWidth, tw = tip.offsetWidth || 170, th = tip.offsetHeight || 80, Hh = el.clientHeight;
  tip.style.left = Math.max(4, Math.min(x - tw / 2, W - tw - 66)) + "px"; tip.style.top = Math.max(4, Math.min(y - th - 12 < 4 ? y + 14 : y - th - 12, Hh - th - 4)) + "px";
}
function bindLiq(){
  const host = el.parentElement; let st = null, tm = 0;
  ui.lqBox?.addEventListener("click", e => { if (e.target.closest("[data-lqq]")){ U.buzz(10); liqBasis(); } else if (e.target.closest("[data-lqi]")){ U.buzz(10); liqSource(); } });
  ui.lqPop?.addEventListener("click", e => { if (e.target.closest("[data-lqx]")) ui.lqPop.classList.add("hide"); });
  host.addEventListener("pointerdown", e => { st = {x:e.clientX, y:e.clientY, t:Date.now()}; }, true);
  host.addEventListener("pointerup", e => {
    if (!st || !liqOn || !liqData || liqData.none || !S.main) { st = null; return; }
    const s0 = st; st = null; if (Math.hypot(e.clientX - s0.x, e.clientY - s0.y) > 8 || Date.now() - s0.t > 450) return;
    if (e.target.closest("[data-drag],[data-mk],.pbox,.lqbox,.lqpop,.aibox")) return;
    const r = el.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, tip = ui.liqTip; if (!tip) return;
    const hs = (ui.liq && ui.liq._hit || []).filter(h => x >= h.x0 && x <= h.x1 && y >= h.y0 && y <= h.y1).sort((a, b) => b.pri - a.pri);
    if (!hs.length){ tip.classList.add("hide"); return; }
    U.buzz(10); liqTipFor(hs[0], x, y);
    clearTimeout(tm); tm = setTimeout(() => tip.classList.add("hide"), 6000);
  }, true);
}
function point(i, r){
  const b = bars[i], t = T(b.time), o = {};
  o.main = (tf === "tick" || type === "line") ? {time:t, value:b.close} : {time:t, open:b.open, high:b.high, low:b.low, close:b.close};
  if (S.vol) o.vol = {time:t, value:b.volume || 0, color: b.close >= b.open ? "rgba(46,189,133,.7)" : "rgba(246,70,93,.7)"};
  const lp = arr => arr[i] == null ? {time:t} : {time:t, value:arr[i]};
  if (S.m7){ o.m7 = lp(r.m7); o.m25 = lp(r.m25); o.m99 = lp(r.m99); }
  if (S.e7){ o.e7 = lp(r.e7); o.e25 = lp(r.e25); o.e99 = lp(r.e99); }
  if (S.bu){ o.bu = lp(r.boll.up); o.bm = lp(r.boll.mid); o.bl = lp(r.boll.lo); }
  if (S.sar) o.sar = r.sar.val[i] == null ? {time:t} : {time:t, value:r.sar.val[i], color: r.sar.dir[i] === 1 ? UP : DN};
  if (S.vw) o.vw = lp(r.vw);
  if (S.st) o.st = r.st.val[i] == null ? {time:t} : {time:t, value:r.st.val[i], color: r.st.dir[i] === 1 ? UP : DN};
  if (S.rsi) o.rsi = lp(r.rsi);
  if (S.mh){ o.mh = r.macd.hist[i] == null ? {time:t} : {time:t, value:r.macd.hist[i], color: r.macd.hist[i] >= 0 ? "rgba(46,189,133,.7)" : "rgba(246,70,93,.7)"}; o.ml = lp(r.macd.line); o.ms = lp(r.macd.signal); }
  return o;
}
function seriesKeys(){ return Object.keys(S).filter(k => S[k] && typeof S[k].setData === "function"); }
function setAll(){
  if (!chart) return;
  const r = cache = calc(), keys = seriesKeys(), data = {}; keys.forEach(k => data[k] = []);
  for (let i=0;i<bars.length;i++){ const o = point(i, r); keys.forEach(k => o[k] && data[k].push(o[k])); }
  try { keys.forEach(k => S[k].setData(data[k])); } catch(e){ console.warn(e); }
  liqData = null; srKey = ""; syncSR(); aiSync(true);
  legend();
}
function renderLast(){
  if (!chart || !bars.length) return;
  const r = cache = calc(), o = point(bars.length - 1, r);
  try { Object.keys(o).forEach(k => S[k] && S[k].update(o[k])); } catch(e){ setAll(); }
  if (S.st){ const L = bars.length - 1, st = cache.st; if (st && st.sig.length && st.sig[st.sig.length-1].i >= L - 3){ /* a flip on a just-closed candle repaints colours of earlier points once */ if (renderLast._n !== bars.length){ renderLast._n = bars.length; setAll(); } } }
  syncSR(); aiSync();
  if (hover == null) legend();
}


/* ===== AI Forecast (v7.5): ONE forecast line ahead of the live candle — green = Long (ends higher), red = Short (ends lower), grey = Neutral.
   Up / Down chart: from a small gap after the live candle to just before the expiry line. Other charts (perp, spot, options, CFD): about
   2 minutes (or 20 candles, whichever is longer) ahead. The call is held for its horizon (min 2 min, so 1s / 5s / 30s charts do not flip
   every tick): rebuilt only when the symbol, interval or time period changes, or the horizon is reached. Only the start follows the live price.
   Shape = seeded random walk scaled by the last ~30 candles' range + slow up / down swings; direction leans on recent momentum.
   Placeholder model: swap aiBuild() for a real feed later. ===== */
const AI_TF = {"1s":"1s","5s":"5s","30s":"30s","1m":"1m","5m":"5m","15m":"15m","1h":"1H","4h":"4H","1d":"1D"};
const AI_SPARK = `<svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><defs><linearGradient id="aisg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4FC3F7"/><stop offset=".55" stop-color="#6C7BFF"/><stop offset="1" stop-color="#B15CFF"/></linearGradient></defs><path fill="url(#aisg)" d="M12 2C12.6 7.5 16.5 11.4 22 12C16.5 12.6 12.6 16.5 12 22C11.4 16.5 7.5 12.6 2 12C7.5 11.4 11.4 7.5 12 2Z"/></svg>`;
const AI_MIN = 120, AI_N = 40;
const aiDur = s => s < 60 ? Math.round(s) + "s" : s < 3600 ? Math.round(s / 60) + "m" : s < 86400 ? (Math.round(s / 360) / 10) + "h" : Math.round(s / 86400) + "d";
function aiHash(str){ let h = 2166136261; for (let i = 0; i < str.length; i++){ h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function aiRng(seed){ let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
/* v7.6.3: the call is the SAME for every user and survives refresh — seeded only by symbol + interval + a fixed time anchor
   (Up / Down: the selected expiry; other charts: a fixed clock bucket of the horizon), and momentum / range are read from
   candles that had already CLOSED at that anchor (identical Binance data for everybody). Held until the expiry / bucket end. */
function aiIdx(tsec){ let i = bars.length - 1; while (i > 0 && +bars[i].time + sec > tsec) i--; return i; }
let aiBinP = {t: 0, P: 0};
function aiAnchor(now){
  if (ui.mode === "bin"){ const te = binExpFn ? binExpFn() : 0; if (!te) return null; const tes = Math.round(te / 1000);
    /* the expiry is "now + period", so it shifts by a few seconds on every refresh: anchor on a clock bucket of the period
       length instead, so the same call shows after a refresh and for everyone who opens it in the same window */
    if (aiBinP.t !== tes) aiBinP = {t: tes, P: Math.max(AI_MIN, Math.ceil(Math.max(1, (te - now) / 1000) / 30) * 30)};   // period frozen per expiry
    const P = aiBinP.P, b0 = Math.floor(tes / P) * P;
    return {key: "bin|" + P + "|" + b0, ref: b0 - P, until: tes * 1000, span: P}; }
  const B = Math.max(AI_MIN, sec * 20), t0 = Math.floor(now / 1000 / B) * B;
  return {key: "x|" + B + "|" + t0, ref: t0, until: (t0 + B) * 1000, span: B};
}
function aiBuild(an){
  const L = aiIdx(an.ref), last = bars[L], span = an.span, hold = Math.max(AI_MIN, span);
  let mtr; { const tr = []; for (let i = Math.max(0, L - 30); i <= L; i++){ const b = bars[i], q = b.open || b.close; if (q) tr.push((b.high - b.low) / q); } tr.sort((x, y) => x - y); mtr = Math.max(tr[tr.length >> 1] || 0, 0.00004); }
  const r = aiRng(aiHash(sym + "|" + tf + "|" + an.key));
  const k = Math.min(20, L), mom = k ? (last.close - bars[L - k].close) / (last.close || 1) / (mtr * Math.sqrt(k)) : 0;
  const pUp = 0.5 + 0.16 * Math.tanh(mom * 1.5), dir = r() < 0.12 ? 0 : r() < pUp ? 1 : -1;
  const move = Math.min(4, Math.max(0.7, Math.sqrt(span / sec) * 0.75)) * mtr;   // relative size of the whole projected move
  const end = dir ? dir * move * (0.5 + 0.5 * r()) : (r() - 0.5) * move * 0.16;
  const g = () => (r() + r() + r() - 1.5) * 2, w = [0];
  for (let i = 1; i <= AI_N; i++) w.push(w[i - 1] + g());
  const wN = w[AI_N], cyc = 1.5 + r() * 2, ph = r() * Math.PI * 2, sw = move * (0.16 + r() * 0.12), nz = move * 0.5 / Math.sqrt(AI_N);
  const pts = w.map((v, i) => { const f = i / AI_N; return end * f + (v - f * wN) * nz + sw * Math.sin(2 * Math.PI * cyc * f + ph) * Math.sin(Math.PI * f); });
  pts[0] = 0; pts[AI_N] = end;
  return {sym, tf, mode: ui.mode, key: an.key, span, hold, until: an.until, pts, bias: dir > 0 ? "Long" : dir < 0 ? "Short" : "Neutral"};
}
function aiSync(){
  if (!aiOn || !chart || bars.length < 3){ if (aiSum){ aiSum = null; aiBoxSync(); } return; }
  const now = Date.now(), an = aiAnchor(now);
  if (!an){ if (aiSum){ aiSum = null; aiBoxSync(); } return; }
  let st = aiSt;
  if (!st || st.sym !== sym || st.tf !== tf || st.mode !== ui.mode || st.key !== an.key) st = aiSt = aiBuild(an);
  const h = aiDur(ui.mode === "bin" ? Math.max(1, Math.round((st.until - now) / 1000)) : st.hold);
  if (!aiSum || aiSum.bias !== st.bias || aiSum.h !== h || aiSum.tf !== tf){ aiSum = {bias: st.bias, h, tf}; aiBoxSync(); }
}
/* the line itself: own SVG layer over the candles (works on every timeframe — a 2-minute path never needs future candle slots) */
function aiDraw(now, axisX){
  let sv = ui.aiSvg; const st = aiSt;
  const clear = () => { if (sv && sv._d){ sv._d = ""; sv.innerHTML = ""; } };
  if (!aiOn || !aiSum || !st || !chart || !S.main || !bars.length || !el || !el.parentElement) return clear();
  if (!sv || !sv.isConnected){
    sv = el.parentElement.querySelector(":scope > svg.ai-fc");
    if (!sv){ sv = document.createElementNS("http://www.w3.org/2000/svg", "svg"); sv.setAttribute("class", "ai-fc"); sv.setAttribute("aria-hidden", "true"); el.after(sv); }
    sv.style.cssText = "position:absolute;left:0;top:0;pointer-events:none;z-index:3;overflow:hidden"; sv._d = ""; ui.aiSvg = sv;
  }
  const L = bars.length - 1, ts = chart.timeScale(), xl = ts.logicalToCoordinate(L); if (xl == null) return clear();
  const bw = Math.max(1, (ts.logicalToCoordinate(L + 1) ?? xl + 7) - xl), x0 = xl + Math.max(24, bw * 0.5 + 20);   // v7.6: a clear gap after the live candle
  let x1, frac = 1;
  if (ui.mode === "bin"){ const te = binExpFn ? binExpFn() : 0, xe = te ? timeToX(te / 1000) : null;   // stops a little before the expiry line
    x1 = xe == null ? axisX - 8 : xe - Math.min(10, Math.max(4, (xe - x0) * 0.15)); x1 = Math.min(x1, axisX - 8);
    if (x1 - x0 < 24) x1 = Math.min(axisX - 8, x0 + 32); }   // expiry inside a wide candle (15m chart, 30s period): still a readable line
  else { const xe = timeToX(now / 1000 + st.span); x1 = Math.min(xe == null ? axisX - 8 : xe, axisX - 8); if (x1 - x0 < 44) x1 = Math.min(axisX - 8, x0 + 64);
    /* v7.5 lead: never squeeze a long horizon into the few pixels before the price axis (it looked spiky) — draw the path at its
       real time scale and show only the part that fits on screen */
    frac = xe == null || xe <= x1 ? 1 : Math.max(0.2, Math.min(1, (x1 - x0) / Math.max(1, xe - x0))); }
  if (x0 >= axisX - 20 || x1 - x0 < 16) return clear();
  let H = 0; try { H = chart.panes()[0].getHeight(); } catch {} const W = el.clientWidth;
  if (sv._w !== W || sv._h !== H){ sv._w = W; sv._h = H; sv.setAttribute("width", W); sv.setAttribute("height", H); sv.setAttribute("viewBox", `0 0 ${W} ${H}`); }
  const base = bars[L].close, P = [];
  const at = q => { const j = Math.min(AI_N, q * AI_N), k = Math.floor(j), t = j - k; return k >= AI_N ? st.pts[AI_N] : st.pts[k] * (1 - t) + st.pts[k + 1] * t; };
  for (let i = 0; i <= AI_N; i++){ const y = S.main.priceToCoordinate(base * (1 + at(i / AI_N * frac))); if (y == null) return clear(); P.push((x0 + (x1 - x0) * i / AI_N).toFixed(1) + "," + y.toFixed(1)); }
  const c = st.bias === "Long" ? "u" : st.bias === "Short" ? "d" : "n", e = P[AI_N].split(",");
  const d = `<path class="ai-ln ${c}" d="M${P.join("L")}" fill="none" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/><circle class="ai-dt ${c}" cx="${e[0]}" cy="${e[1]}" r="2.6"/>`;
  if (sv._d !== d){ sv._d = d; sv.innerHTML = d; }
}
function aiBoxPos(){ const bx = ui.aiBox; if (!bx || bx.classList.contains("hide")) return; const top = ui.legend && ui.legend.offsetHeight ? ui.legend.offsetTop + ui.legend.offsetHeight + 4 : 6; if (bx._t !== top){ bx._t = top; bx.style.top = top + "px"; } }
function aiBoxSync(){
  const bx = ui.aiBox; if (!bx) return;
  if (!aiOn || !aiSum){ bx.classList.add("hide"); return; }
  const cls = aiSum.bias === "Long" ? "up" : aiSum.bias === "Short" ? "down" : "", arr = aiSum.bias === "Long" ? " ▲" : aiSum.bias === "Short" ? " ▼" : "";
  const h = `<span class="ai-pill" title="AI Suggestion for the next ${aiSum.h}"><i class="ai-ic">${AI_SPARK}</i><b>AI</b><s></s><b class="${cls}">${aiSum.bias}${arr}</b><em>${aiSum.h}</em></span><button class="ai-q" data-aiq type="button" aria-label="How the AI forecast works">?</button>`;
  if (bx._h !== h){ bx._h = h; bx.innerHTML = h; }
  bx.classList.remove("hide"); aiBoxPos();
}
function aiInfo(){
  const tn = AI_TF[tf] || tf, bin = ui.mode === "bin", hz = aiSum ? aiSum.h : aiDur(Math.max(AI_MIN, bin ? AI_MIN : sec * 20));
  const cd = (x, o, c, h, l) => { const col = c < o ? "var(--up)" : "var(--down)"; return `<line x1="${x}" y1="${h}" x2="${x}" y2="${l}" stroke="${col}" stroke-width="1.4"/><rect x="${x - 4}" y="${Math.min(o, c)}" width="8" height="${Math.max(3, Math.abs(c - o))}" rx="1" fill="${col}"/>`; };
  const real = [[52,44,38,58],[44,36,30,48],[36,42,30,46],[42,34,28,46],[34,28,22,38],[28,34,24,40]];
  const end = bin ? 202 : 250, fc = `M120 34 L132 30 L142 36 L152 27 L162 31 L172 22 L182 26 L192 18 L${end} 14`;
  const svg = `<svg viewBox="0 0 280 86" class="ai-svg" role="img" aria-label="Real candles, then a green forecast line ending ${bin ? "just before the expiry line" : "ahead of the live candle"}">${real.map((c, i) => cd(22 + i * 16, c[0], c[1], c[2], c[3])).join("")}
    <path d="${fc}" fill="none" stroke="var(--up)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${end}" cy="14" r="2.6" fill="var(--up)"/>
    ${bin ? `<line x1="214" y1="16" x2="214" y2="70" stroke="var(--muted)" stroke-dasharray="3 3"/><text x="214" y="11" class="bq-t" text-anchor="middle">Expiry</text>` : ""}
    <text x="62" y="82" class="bq-t" text-anchor="middle">Real candles</text><text x="${bin ? 160 : 186}" y="82" class="bq-t" text-anchor="middle">Forecast · ${hz}</text></svg>`;
  const html = `${svg}<ul class="bq-ul"><li><b>Forecast line</b> = the expected path of the price on the <b>${tn}</b> chart, starting just after the live candle and ${bin ? "ending a little before your expiry line" : `running about <b>${hz}</b> ahead`}.</li>
    <li><b class="up">Green</b> = Long (ends higher), <b class="down">red</b> = Short (ends lower), grey = Neutral.</li>
    <li>The call is kept for <b>${hz}</b> (at least 2 minutes, even on 1s / 5s / 30s charts). It is rebuilt only when that time is up or you change the interval${bin ? " or time period" : ""}.</li>
    <li><b>Built from</b> the last 30 ${tn} candles: usual candle size, recent momentum and up / down swings.</li></ul>
    <p class="info-p" style="color:var(--muted)">A statistical projection, not advice. Turn it off with the AI button on the indicator bar.</p>`;
  (window.UI && UI.tip ? UI.tip : (t, b) => U.sheet(t, b))("AI Forecast", html);
}
function bindAi(){ ui.aiBox?.addEventListener("click", e => { if (e.target.closest("[data-aiq]")){ e.stopPropagation(); U.buzz(10); aiInfo(); } }); }

/* ---- v7.4: candles WITH Binance quote volume (USDT) — kline field [7] — for the crosshair window, the volume legend and the measure tool.
   Crypto = Binance spot klines (same source as M.candles), Binance-futures-only pairs = fapi klines. Anything else (or an API failure) falls back
   to M.candles (tick volume, no USDT value). While the chart is open the last two klines are re-read every 5 s so volume keeps matching Binance. ---- */
let qvTm = 0;
async function restJSON(hosts, path){ for (const h of hosts || []){ try { const r = await fetch(h + path, {cache:"no-store"}); if (r.ok) return await r.json(); } catch {} } throw new Error("rest"); }
const kq = r => ({time: Math.floor(r[0]/1000), open:+r[1], high:+r[2], low:+r[3], close:+r[4], volume:+r[5], qv:+r[7]});
async function candlesQ(s, t){
  if (kfFut(s, t)){ try { const r = await M.history(s, t, null, true); if (r && r.length){ r.bn = true; r.fut = true; return r; } } catch {} }   // v7.6: Futures page = futures klines
  try { const r = await M.history(s, t); if (r && r.length){ r.bn = true; return r; } } catch {}   // v7.5: Binance klines with USDT volume (1,000 candles; 5s / 15s / 30s built from 1s)
  return M.candles(s, t);
}
/* ---- v7.5: older candles while the user pans left (every timeframe 1s … 1M), like the exchange app. Binance klines are paged with endTime;
   capped per timeframe so phones stay fast. Symbols without Binance history (FX, stocks) keep their own source and do not page. ---- */
const MORE_CAP = {tick:3000, "1s":5000, "5s":3000, "15s":2000, "30s":1600};
let more = {busy:false, end:false, src:false, wait:0};
function moreCheck(){
  if (!chart || !more.src || more.busy || more.end || bars.length < 2 || bars.length >= (MORE_CAP[tf] || 5000) || Date.now() < more.wait) return;
  const r = chart.timeScale().getVisibleLogicalRange(); if (!r || r.from > 40) return;
  loadOlder();
}
async function loadOlder(){
  const seq = loadSeq, s0 = sym, t0 = tf, first = bars[0].time, subMin = sec < 60;
  more.busy = true; let rows = null;
  try { rows = await M.history(s0, t0, subMin ? first + sec : first, kf.fut); } catch {}   // sub-minute: re-read the first (maybe partial) bucket too
  more.busy = false;
  if (seq !== loadSeq || s0 !== sym || t0 !== tf || !chart || !bars.length) return;
  if (!rows){ more.wait = Date.now() + 5000; return; }   // network hiccup: try again on the next pan after 5 s
  const f0 = bars[0].time, old = rows.filter(b => b.time < f0), same = rows.find(b => b.time === f0);
  if (!old.length){ more.end = true; return; }
  if (same && bars.length > 1) bars[0] = same;
  const room = (MORE_CAP[tf] || 5000) - bars.length, add = old.slice(-Math.max(0, room)); if (!add.length){ more.end = true; return; }
  const ts = chart.timeScale(), vr = ts.getVisibleLogicalRange(), n = add.length;
  bars = add.concat(bars); hover = null; lastHov = null;
  setAll();
  if (vr) ts.setVisibleLogicalRange({from: vr.from + n, to: vr.to + n});
  if (rows.length < 50) more.end = true;
}
/* ---- v7.6: LIVE candle = the exchange's own kline, not sampled ticks. Binance kline websocket (spot: data-stream / stream.binance.com,
   futures page: fstream) for the open symbol + interval; while the socket is silent (blocked / reconnecting) the last 2 klines are read over REST
   every 1.5 s. Every update overwrites the forming candle's open / high / low / close / volume with Binance's values, and the final update of a
   candle that just closed fixes it too, so candles match Binance for the same pair, interval and time (UTC boundaries, like the API).
   Sub-minute charts use the 1s kline (5s / 15s / 30s are built from it). Ticks still move the close in between (spot) for a smooth price. ---- */
let kf = {ws:null, tm:0, poll:0, at:0, key:"", fut:false, iv:"", m1:null, retry:0};
const KF_IV = {"1s":1, "5s":1, "15s":1, "30s":1, "1m":1, "5m":1, "15m":1, "1h":1, "4h":1, "1d":1, "3d":1, "1w":1, "1M":1};
function kfFut(s, t){ const p = M.get(s); return !!p && p.type === "crypto" && /^#\/futures/.test(location.hash) && M.TF_SEC[t] >= 60; }
function kfStop(){ clearTimeout(kf.tm); clearInterval(kf.poll); if (kf.ws){ kf.ws.onclose = kf.ws.onmessage = kf.ws.onerror = null; try { kf.ws.close(); } catch {} } kf = {ws:null, tm:0, poll:0, at:0, key:"", fut:false, iv:"", m1:null, retry:0}; }
function kfApply(k, E){   // k = {time, open, high, low, close, volume, qv} of interval kf.iv · E = exchange time of this update (ms)
  if (!bars.length) return; const L = bars.length - 1, last = bars[L];
  if (kf.iv === "1s" && sec > 1){   // build the 5s / 15s / 30s bucket from its 1s klines
    const t = Math.floor(k.time / sec) * sec; if (t < last.time) return; if (kf.k1 && k.time > kf.k1 + 1) kfFill(); kf.k1 = Math.max(kf.k1 || 0, k.time);
    let b = t === last.time ? last : null;
    if (!b){ b = {time:t, open:k.open, high:k.high, low:k.low, close:k.close, volume:0, qv:0}; bars.push(b); kf.m1 = null; }
    if (!kf.m1 || kf.m1.t !== k.time || kf.m1.b !== b) kf.m1 = {t:k.time, b, h:b.time === k.time ? -Infinity : b.high, l:b.time === k.time ? Infinity : b.low, v:b.time === k.time ? 0 : b.volume || 0, q:b.time === k.time ? 0 : b.qv || 0};
    const m = kf.m1, tc = kfTc(b, E); if (b.time === k.time) b.open = k.open;
    b.close = tc != null ? tc : k.close; b.high = Math.max(m.h, k.high, b.close); b.low = Math.min(m.l, k.low, b.close); b.volume = m.v + k.volume; if (b.qv != null || k.qv != null) b.qv = m.q + (k.qv || 0);
    dirty = true; return;
  }
  if (kf.iv === "1s"){ if (kf.k1 && k.time > kf.k1 + 1) kfFill(); kf.k1 = Math.max(kf.k1 || 0, k.time); }   // a skipped 1s kline → repair over REST
  if (k.time > last.time){ bars.push(Object.assign({}, k)); dirty = true; return; }
  if (k.time === last.time){ const tc = kfTc(last, E); Object.assign(last, k); if (tc != null){ last.close = tc; last.high = Math.max(last.high, tc); last.low = Math.min(last.low, tc); } dirty = true; return; }
  const i = findIdx(k.time);
  if (i < 0){ if (k.time < bars[0].time) return; let j = L; while (j > 0 && bars[j - 1].time > k.time) j--; bars.splice(j, 0, Object.assign({}, k)); kf.all = true; dirty = true; return; }   // a candle the tick feed skipped
  const b = bars[i];
  if (b.open !== k.open || b.high !== k.high || b.low !== k.low || b.close !== k.close || b.volume !== k.volume){ Object.assign(b, k); kf.all = true; dirty = true; }
}
/* a 1s kline the socket skipped (it pushes about once a second) → re-read the last minute of 1s klines over REST and repair those candles */
function kfFill(){
  if (kf.filling){ kf.again = true; return; } kf.filling = true; kf.again = false; const s0 = sym, t0 = tf, key = kf.key, C0 = window.CONFIG || {};
  setTimeout(async () => { try { const rows = (await restJSON(C0.BINANCE_REST, `/api/v3/klines?symbol=${s0}&interval=1s&limit=60`)).map(kq);
      if (kf.key !== key || sym !== s0 || tf !== t0 || !bars.length) return; const lastT = rows.length ? rows[rows.length - 1].time : 0;
      const bk = new Map(); rows.forEach(r => { const t = Math.floor(r.time / sec) * sec, a = bk.get(t); if (!a) bk.set(t, Object.assign({}, r, {time:t})); else { a.high = Math.max(a.high, r.high); a.low = Math.min(a.low, r.low); a.close = r.close; a.volume += r.volume; a.qv += r.qv; } });
      [...bk.values()].forEach(a => { if (a.time + sec > lastT || a.time < bars[0].time) return;   // closed candles only (the forming one stays on the socket)
        const i = findIdx(a.time); if (i >= 0){ if (sec > 1 && bk.size && a.time === Math.floor(rows[0].time / sec) * sec) return; Object.assign(bars[i], a); }
        else { let j = bars.length; while (j > 0 && bars[j - 1].time > a.time) j--; bars.splice(j, 0, a); }
        kf.all = true; dirty = true; });
    } catch {} finally { if (kf.key === key){ kf.filling = false; if (kf.again) kfFill(); } } }, 1200);
}
/* the latest real trade (spot aggTrade of this chart's pair) when it is NEWER than the kline update and inside this candle: the live close
   never steps back to the ~1-2 s older kline close; otherwise null (= the kline's own close) */
function kfTc(b, E){ if (kf.fut || !E || b !== bars[bars.length - 1] || !M.book || M.book.sym !== sym) return null; const tr = (M.trades || [])[0];
  return tr && tr.t > E && Math.floor(tr.t / 1000 / sec) * sec === b.time ? tr.p : null; }
function kfStart(){
  kfStop(); const p = M.get(sym); if (!chart || !p || tf === "tick" || !KF_IV[tf]) return;
  const fut = kfFut(sym, tf) && !!(bars.fut), spot = p.type === "crypto" && !fut, bnf = p.src === "bnf" && sec >= 60;
  if (!fut && !spot && !bnf) return;   // FX / stocks / metals keep their own live source
  const C0 = window.CONFIG || {}, iv = sec < 60 ? "1s" : tf, s0 = sym, t0 = tf, key = s0 + "|" + t0, useF = fut || bnf;
  kf.key = key; kf.fut = fut; kf.iv = iv;
  const mine = () => kf.key === key && sym === s0 && tf === t0 && !!chart;
  const rest = async () => { if (!mine() || document.hidden || Date.now() - kf.at < 2500) return;
    const t0q = Date.now(); try { const rows = useF ? await restJSON(C0.BINANCE_FAPI, `/fapi/v1/klines?symbol=${s0}&interval=${iv}&limit=2`) : await restJSON(C0.BINANCE_REST, `/api/v3/klines?symbol=${s0}&interval=${iv}&limit=2`);
      if (mine() && Date.now() - kf.at >= 2500) rows.map(kq).forEach(k => kfApply(k, t0q)); } catch {} };
  kf.poll = setInterval(rest, 1500);
  const hosts = useF ? (C0.BINANCE_FWS || []) : (C0.BINANCE_WS || []); if (!hosts.length || typeof WebSocket === "undefined") return;
  const open = () => { if (!mine()) return; let w;
    try { w = kf.ws = new WebSocket(hosts[kf.retry % hosts.length] + `/ws/${s0.toLowerCase()}@kline_${iv}`); } catch { return; }
    let got = false;
    w.onmessage = ev => { if (!mine()) return; let d; try { d = JSON.parse(ev.data); } catch { return; } const k = d && d.k; if (!k) return; got = true; kf.at = Date.now();
      kfApply({time: Math.floor(k.t / 1000), open:+k.o, high:+k.h, low:+k.l, close:+k.c, volume:+k.v, qv:+k.q}, +d.E || 0); };
    w.onerror = () => { try { w.close(); } catch {} };
    w.onclose = () => { if (!mine() || kf.ws !== w) return; kf.retry++; kf.tm = setTimeout(open, got ? 1000 : Math.min(20000, 1500 * kf.retry)); };
  };
  open();
}
async function qvPoll(){
  if (document.hidden || !bars.length || sec < 60) return; if (Date.now() - kf.at < 6000) return;   // v7.6: the kline feed already carries Binance volume const s0 = sym, t0 = tf, p = M.get(s0), C0 = window.CONFIG || {};
  try {
    const rows = p.type === "crypto" && kf.fut ? await restJSON(C0.BINANCE_FAPI, `/fapi/v1/klines?symbol=${s0}&interval=${t0}&limit=2`) : p.type === "crypto" ? await restJSON(C0.BINANCE_REST, `/api/v3/klines?symbol=${s0}&interval=${t0}&limit=2`) : p.src === "bnf" ? await restJSON(C0.BINANCE_FAPI, `/fapi/v1/klines?symbol=${s0}&interval=${t0}&limit=2`) : null;
    if (!rows || s0 !== sym || t0 !== tf) return;
    rows.map(kq).forEach(k => { const i = findIdx(k.time); if (i >= 0){ const b = bars[i]; if (k.volume >= b.volume || i < bars.length - 1){ b.volume = k.volume; b.qv = k.qv; } } });
    dirty = true; if (hover != null) crossBox();
  } catch {}
}
async function load(s, timeframe){
  sym = s; tf = timeframe; sec = M.TF_SEC[tf];
  const seq = ++loadSeq;
  more = {busy:false, end:false, src:false, wait:0}; kfStop();
  bars = []; aiSt = null; closeMk(); build(); msg("Loading…");
  let data = [];
  for (let i=0;i<5;i++){
    try { data = await candlesQ(sym, tf); break; }
    catch { if (seq !== loadSeq) return; msg("Reconnecting…"); await U.sleep(800 * 2**i); }
  }
  if (seq !== loadSeq) return;
  more.src = !!data.bn;
  const p = M.get(sym);
  bars = []; for (const b of data){ const l = bars[bars.length-1]; if (l && b.time <= l.time){ if (b.time === l.time) bars[bars.length-1] = b; continue; } bars.push(b); }
  if (!bars.length && p?.price){ const t = Math.floor(Date.now()/1000/sec)*sec; bars = [{time:t, open:p.price, high:p.price, low:p.price, close:p.price, volume:0}]; }
  setAll();
  chart.timeScale().scrollToRealTime();
  msg(bars.length ? "" : "Waiting for live data…");
  if (data.fut) bars.fut = true;
  clearInterval(qvTm); qvTm = bars.length && bars[0].qv != null && sec >= 60 ? setInterval(qvPoll, 5000) : 0;
  kfStart();
  if (p?.price) onTick(sym, p.price);
}
function msg(t){ if (ui.msg) ui.msg.innerHTML = !t ? "" : t === "Loading…" && U.skel ? `<div class="sk-chart">${U.skel(1, "card")}</div>` : `<span>${t}</span>`; }

/* v7.6: on a Binance kline-fed chart a new candle opens at its first trade (like Binance), not at the previous close */
function onTick(s, price){
  if (s !== sym || !price || !chart) return;
  if (kf.fut) return;   // v7.6: futures chart = futures klines only (websocket, or REST every 1.5 s): the spot tick feed is never mixed in
  const now = Math.floor(Date.now()/1000), l0 = bars[bars.length-1], bt = sec > 86400 && l0 && now < l0.time + sec ? l0.time : Math.floor(now/sec)*sec, l = l0;
  if (l && bt < l.time) return;
  const nonC = M.get(sym).type !== "crypto";
  if (l && l.time === bt){ l.high = Math.max(l.high, price); l.low = Math.min(l.low, price); l.close = price; if (nonC) l.volume += 1; }
  else bars.push(Object.assign({time:bt, open: l && !kf.key ? l.close : price, high:price, low:price, close:price, volume: nonC ? 1 : 0}, l && l.qv != null ? {qv:0} : {}));
  dirty = true; msg("");
}
function onTrade(s, tr){ if (s !== sym || !bars.length || kf.fut || Date.now() - kf.at < 4000) return; const bt = Math.floor(tr.t/1000/sec)*sec, l = bars[bars.length-1]; if (l.time === bt){ l.volume += tr.q; if (l.qv != null) l.qv += tr.q * tr.p; } }
function loop(){
  raf = requestAnimationFrame(loop);
  const n = performance.now();
  if (dirty && n - lastRender >= 120){ dirty = false; lastRender = n; if (kf.all){ kf.all = false; setAll(); } else renderLast(); }
  if (aiOn && n - aiLast > 500){ aiLast = n; aiSync(); }
  overlay(); drawGrid(); renderDraw(); if (CH.frame) CH.frame();   // every frame → HTML labels move in sync with the canvas while panning
}

/* ---- Legend (indicator values, top-left) ---- */
function legend(){
  if (!ui.legend || !bars.length) return;
  const i = hover ?? bars.length - 1, p = M.get(sym), f = v => v == null ? "--" : M.fmtPx(p, v), r = cache;
  let h = "";
  if (r.m7) h += `<div><span>MA(${IS("MA").p1}) <b style="color:${COL.m7}">${f(r.m7[i])}</b></span><span>MA(${IS("MA").p2}) <b style="color:${COL.m25}">${f(r.m25[i])}</b></span><span>MA(${IS("MA").p3}) <b style="color:${COL.m99}">${f(r.m99[i])}</b></span></div>`;
  if (r.e7) h += `<div><span>EMA(${IS("EMA").p1}) <b style="color:${COL.e7}">${f(r.e7[i])}</b></span><span>EMA(${IS("EMA").p2}) <b style="color:${COL.e25}">${f(r.e25[i])}</b></span><span>EMA(${IS("EMA").p3}) <b style="color:${COL.e99}">${f(r.e99[i])}</b></span></div>`;
  if (r.boll) h += `<div><span>BOLL(${IS("BOLL").n},${IS("BOLL").m}) <b style="color:${COL.bollMid}">${f(r.boll.mid[i])}</b></span><span>UB <b style="color:${COL.boll}">${f(r.boll.up[i])}</b></span><span>LB <b style="color:${COL.boll}">${f(r.boll.lo[i])}</b></span></div>`;
  if (r.sar) h += `<div><span>SAR(${IS("SAR").step},${IS("SAR").max}) <b style="color:${COL.sar}">${f(r.sar.val[i])}</b></span></div>`;
  if (r.vw) h += `<div><span>VWAP <b style="color:${COL.vwap}">${f(r.vw[i])}</b></span></div>`;
  if (r.st) h += `<div><span>SUPERTREND(${IS("SUPER").n},${IS("SUPER").m}) <b style="color:${r.st.dir[i] === 1 ? UP : DN}">${f(r.st.val[i])}</b></span></div>`;
  if (ui.legend._h !== h){ ui.legend._h = h; ui.legend.innerHTML = h; aiBoxPos(); }
  if (S.vol && ui.vlg && chart){ const b = bars[i] || {}, v = b.volume || 0, q = b.qv != null ? b.qv : v * (b.close || 0), k = n => n >= 1e9 ? (n/1e9).toFixed(2) + "B" : n >= 1e6 ? (n/1e6).toFixed(2) + "M" : n >= 1e3 ? (n/1e3).toFixed(2) + "K" : n.toFixed(2);
    try { ui.vlg.style.top = (chart.panes()[0].getHeight() + 3) + "px"; } catch {}
    ui.vlg.innerHTML = `Vol(${U.esc(p.base || "")}): <b>${k(v)}</b>&nbsp;&nbsp;Vol(${U.esc(p.quote || "USDT")}): <b>${k(q)}</b>`; }
}
/* ---- Crosshair window (Time/Open/High/Low/Close/Chg/%Chg/Range/Vol) + price/% label ---- */
function crossBox(){
  const box = ui.cbox; if (!box) return;
  if (hover == null || !hoverPt){ box.classList.add("hide"); if (!hoverPt){ ui.xlab && ui.xlab.remove(); ui.xlab = null; } return; }
  const b = bars[hover], p = M.get(sym), f = v => M.fmtPx(p, v), prev = hover ? bars[hover-1].close : b.open;
  const ch = b.close - prev, chp = ch / prev * 100, rng = (b.high - b.low) / (b.low || 1) * 100, d = new Date(b.time*1000);
  const ts = `${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")},${String(d.getHours()).padStart(2,"0")}:${String(d.getMinutes()).padStart(2,"0")}${sec < 60 ? ":" + String(d.getSeconds()).padStart(2,"0") : ""}`;
  const c = ch >= 0 ? "up" : "down";
  box.innerHTML = [["Time",ts],["Open",f(b.open)],["High",f(b.high)],["Low",f(b.low)],["Close",f(b.close)],["Chg",`<span class="${c}">${ch>=0?"+":""}${M.fmtPx(p,ch)}</span>`],["%Chg",`<span class="${c}">${chp>=0?"+":""}${chp.toFixed(2)}%</span>`],["Range",rng.toFixed(2)+"%"],b.qv != null ? ["Vol(USDT)",fmtVol(b.qv)] : ["Vol",fmtVol(b.volume||0)]].map(([k,v]) => `<div><span>${k}</span><b>${v}</b></div>`).join("");
  // v7.4: the Buy / Sell rows are gone — tap a B / S marker on the chart for that trade's details
  const w = el.clientWidth; box.classList.remove("hide");
  box.style.left = hoverPt.x > w/2 ? "6px" : ""; box.style.right = hoverPt.x > w/2 ? "" : "70px";
  priceLabel();
}
function priceLabel(){
  if (!hoverPt || !bars.length || !S.main) return; const p = M.get(sym);
  const pr = S.main.coordinateToPrice(hoverPt.y), last = bars[bars.length-1].close;
  if (pr == null) return;
  if (!ui.xlab){ ui.xlab = document.createElement("div"); ui.xlab.className = "xlab"; el.parentElement.appendChild(ui.xlab); }
  const dpc = (pr - last) / last * 100;
  ui.xlab.style.top = hoverPt.y + "px"; ui.xlab.innerHTML = `${M.fmtPx(p, pr)}<br>${dpc>=0?"+":""}${dpc.toFixed(2)}%`;
}

/* ---- Binary result animation: 2 s on the chart (window is already gone), then it removes itself ---- */
function binFx(rec){
  if (ui.mode !== "bin" || !el || rec.sym !== sym) return;
  const host = el.parentElement; if (!host) return;
  const w = rec.result === "win" && rec.profit > 0, l = rec.result === "loss", cls = w ? "g" : l ? "r" : "n";
  const txt = w ? "+" + money(rec.profit) : l ? "-" + money(rec.amount) : "+" + money(rec.amount);
  host.querySelectorAll(".bin-fx").forEach(n => n.remove());
  const d = document.createElement("div"); d.className = "bin-fx " + cls; d.setAttribute("role", "status");
  d.innerHTML = `<div class="bf-ring"></div><div class="bf-t">${w ? "WIN" : l ? "LOSS" : "EVEN"}</div><div class="bf-a num">${txt} USDT</div>`;
  host.appendChild(d); setTimeout(() => d.remove(), 2050);
}
/* ---- Position lines (axis labels) ---- */
let extraSpec = [];
function syncLines(){
  if (!S.main) return;
  const want = new Map(), s = store.s; lineSpec = new Map();
  const cp = s.settings.chart || {}, bin = (ui.mode !== "fut" && ui.mode !== "none") && cp.pos !== false, fut = (ui.mode !== "bin" && ui.mode !== "none") && cp.pos !== false, ordOn = (ui.mode !== "bin" && ui.mode !== "none") && cp.ord !== false;
  if (bin) s.positions.filter(x => x.sym === sym).forEach(p => { want.set("b"+p.id, {price:p.entry, color: p.dir === "up" ? UP : DN, lineStyle:2}); lineSpec.set("b"+p.id, {kind:"bin", pos:p}); });
  if (fut) s.fut.positions.filter(x => x.sym === sym).forEach(p => {
    want.set("f"+p.id, {price:p.entry, color: p.side === "long" ? UP : DN, lineStyle:2}); lineSpec.set("f"+p.id, {kind:"fut", pos:p});
    if (p.liq > 0 && cp.liq !== false) want.set("l"+p.id, {price:p.liq, color:"#F7931A", lineStyle:2});
    if (cp.tpsl === false) return;
    if (p.tp){ want.set("t"+p.id, {price:p.tp, color:UP, lineStyle:2}); lineSpec.set("t"+p.id, {kind:"tp", pos:p}); }
    if (p.sl){ want.set("s"+p.id, {price:p.sl, color:DN, lineStyle:2}); lineSpec.set("s"+p.id, {kind:"sl", pos:p}); }
  });
  if (ordOn) s.fut.orders.filter(x => x.sym === sym).forEach(o => want.set("o"+o.id, {price:o.price, color:"#0EA5E9", lineStyle:2}));
  if (ui.mode !== "none" && cp.al === true) (s.alerts || []).filter(a => a.sym === sym && !a.done).forEach(a => want.set("a"+a.id, {price:a.price, color:"#8B7CFF", lineStyle:1}));   // v7.4 chart settings: price alert lines (off by default)
  extraSpec.forEach(x => want.set("x"+x.id, {price:x.price, color:x.color, lineStyle:x.lineStyle ?? 0, ax:x}));   // CH.setExtra (e.g. options entry line)
  for (const [k, l] of lines){ if (!want.has(k)){ try { S.main.removePriceLine(l); } catch {} lines.delete(k); } }
  for (const [k, o] of want){
    const ax = o.ax ? {axisLabelColor:o.ax.color, axisLabelTextColor:o.ax.text || "#000", title:o.ax.title || ""} : {};
    if (lines.has(k)){ const l = lines.get(k); l._c = o.color; l.applyOptions({price:o.price, color:o.color, ...ax}); }
    else lines.set(k, S.main.createPriceLine({price:o.price, color:o.color, lineStyle:o.lineStyle, lineWidth:o.ax ? 2 : 1, axisLabelVisible:true, title:"", ...ax}));
  }
}
/* ---- Time → x (works for future times too) ---- */
function lx(l){ const ts = chart.timeScale(), f = Math.floor(l), a = ts.logicalToCoordinate(f), b = ts.logicalToCoordinate(f + 1); return a == null || b == null ? null : a + (b - a) * (l - f); }
function timeToX(t){
  if (!bars.length) return null;
  const L = bars.length - 1, last = bars[L].time;
  if (t >= last) return lx(L + (t - last) / sec);
  let lo = 0, hi = L; while (lo < hi){ const m = (lo + hi) >> 1; if (bars[m].time < t) lo = m + 1; else hi = m; }
  const i = lo, prevT = i ? bars[i-1].time : bars[0].time - sec, frac = (t - prevT) / Math.max(1, bars[i].time - prevT);
  return lx(i - 1 + frac);
}
function barAt(t){ if (!bars.length) return -1; const L = bars.length - 1; if (t < bars[0].time || t >= bars[L].time + sec) return -1;
  let lo = 0, hi = L; while (lo < hi){ const m = (lo + hi + 1) >> 1; if (bars[m].time <= t) lo = m; else hi = m - 1; } return lo; }
function xToTime(x){ const l = chart.timeScale().coordinateToLogical(x); if (l == null || !bars.length) return null; const L = bars.length - 1, i = Math.floor(l);
  if (i >= L) return bars[L].time + (l - L) * sec; if (i < 0) return bars[0].time + l * sec; return bars[i].time + (l - i) * (bars[i+1].time - bars[i].time); }

/* ---- HTML overlay: price box + countdown, high/low, positions, markers, expiry ---- */
function overlay(){
  const box = ui.ovl2; if (!box || !chart || !S.main || !bars.length) return;
  const s = store.s, p = M.get(sym), now = Date.now(), w = el.clientWidth, axisX = w - 64, L = bars.length - 1, last = bars[L];
  const cp = s.settings.chart || {};
  let h = "";
  // current price box with candle countdown
  const y = S.main.priceToCoordinate(last.close);
  if (y != null){
    const left = tf !== "tick" && cp.cd !== false ? Math.max(0, last.time + sec - now/1000) : null;
    const cd = left == null ? "" : sec < 60 ? mmss(Math.min(left, sec)) : left >= 3600 ? `${Math.floor(left/3600)}:${String(Math.floor(left%3600/60)).padStart(2,"0")}:${String(Math.floor(left%60)).padStart(2,"0")}` : mmss(left);
    // v7.6: the last-price dotted line runs only from the live candle to the price axis (like Binance), never through the candles
    if (cp.pl !== false){ const ts0 = chart.timeScale(), xl0 = ts0.logicalToCoordinate(L); let bs0 = 6; try { bs0 = ts0.options().barSpacing || 6; } catch {}
      let x0 = xl0 == null ? null : Math.max(0, xl0 + ((tf === "tick" || type === "line") ? 2 : bs0 / 2 + 2));
      if (x0 == null || x0 >= axisX - 2) x0 = 0;   /* v8.0: live candle scrolled off to the right: the line runs across the whole chart, price + countdown stay in the right box */
      if (x0 != null && x0 < axisX - 2) h += `<div class="plive" style="left:${Math.round(x0)}px;width:${Math.round(axisX - x0)}px;top:${Math.round(y * 2) / 2}px"></div>`; }
    h += `<div class="pbox ${last.close >= last.open ? "pu" : "pd"}" style="top:${y}px">${M.fmtPx(p, last.close)}${cd ? `<br>${cd}` : ""}</div>`;
    // "+" next to the live price: drag it up/down to create TP (profit side) or SL (loss side) for the latest position
    const tradeable = ui.mode !== "bin" && ui.mode !== "none", myPos = tradeable ? s.fut.positions.filter(x => x.sym === sym).slice(-1)[0] : null;
    // "+" = tap: quick order sheet (Long/Short or Buy/Sell); with an open futures position it can also be dragged up/down to set TP / SL
    if (tradeable && now < plusUntil && !(dragS && dragS.kind === "new")) h += `<div class="pplus${myPos ? " drag" : ""}" ${myPos ? `data-drag="new:${myPos.id}"` : 'data-qo="1"'} style="top:${y}px" title="${myPos ? "Tap: quick order · drag: TP / SL" : "Quick order"}">+</div>`;
    if (dragS && dragS.kind === "new" && dragS.price != null){ const yy2 = S.main.priceToCoordinate(dragS.price), pos2 = s.fut.positions.find(x => x.id === dragS.id);
      if (yy2 != null && pos2){ const est = E.futPnl(pos2, dragS.price).pnl; h += `<div class="dline ${dragS.as || "tp"}" style="top:${yy2}px"></div><div class="dtag ${est >= 0 ? "g" : "r"}" style="top:${yy2}px">${(dragS.as || "tp").toUpperCase()} ${M.fmtPx(p, dragS.price)} · ${signed(est)} USDT (${(est / (pos2.margin || 1) * 100).toFixed(1)}%)</div>`; } }
  }
  // visible high / low
  const vr = chart.timeScale().getVisibleLogicalRange();
  if (vr && tf !== "tick" && type !== "line" && cp.hilo !== false){
    let hi = -Infinity, lo = Infinity, hiI = -1, loI = -1;
    for (let i = Math.max(0, Math.ceil(vr.from)); i <= Math.min(L, Math.floor(vr.to)); i++){ if (bars[i].high > hi){ hi = bars[i].high; hiI = i; } if (bars[i].low < lo){ lo = bars[i].low; loI = i; } }
    // the small dash ends exactly on the wick tip (x = candle centre, y = high/low price); text sits beside it
    const mark = (i, v, top) => { const x = chart.timeScale().logicalToCoordinate(i), yy = S.main.priceToCoordinate(v); if (x == null || yy == null) return "";
      const right = x < axisX / 2; return `<div class="hl ${right?"r":"l"}" style="left:${Math.round(x * 2) / 2}px;top:${Math.round(yy * 2) / 2}px">${right ? "" : M.fmtPx(p, v)}<i></i>${right ? M.fmtPx(p, v) : ""}</div>`; };
    if (hiI >= 0) h += mark(hiI, hi, true);
    if (loI >= 0) h += mark(loI, lo, false);
  }
  const bin = (ui.mode !== "fut" && ui.mode !== "none") && cp.pos !== false, fut = (ui.mode !== "bin" && ui.mode !== "none") && cp.pos !== false, ordOn = (ui.mode !== "bin" && ui.mode !== "none") && cp.ord !== false;
  // futures: entry label (PnL | size), TP/SL labels, liq
  // futures: entry label (PnL | size) + draggable TP/SL (drag the "TP/SL" handle off the entry line, or drag existing TP/SL labels)
  if (fut) s.fut.positions.filter(x => x.sym === sym).forEach(pos => {
    const {pnl} = E.futPnl(pos), ye = S.main.priceToCoordinate(pos.entry), c = pnl >= 0 ? "g" : "r";
    if (ye != null){
      h += `<div class="plab ${c}" style="top:${ye}px;left:0"><span>PnL ${signed(pnl)}</span><span>${money(pos.qty * pos.entry)}</span></div>`;

    }
    const pv = k => dragS && dragS.id === pos.id && (dragS.kind === k || (dragS.kind === "new" && dragS.as === k)) ? dragS.price : pos[k];
    if (cp.tpsl !== false) [["tp","TP"],["sl","SL"]].forEach(([k, n]) => { const v = pv(k); if (!v) return; const yy = S.main.priceToCoordinate(v); if (yy == null) return;
      const est = E.futPnl(pos, v).pnl, roi = est / (pos.margin || 1) * 100, act = dragS && dragS.id === pos.id && (dragS.kind === k || dragS.as === k);
      if (act) h += `<div class="dline ${k}" style="top:${yy}px"></div>`;
      h += `<div class="plab o ${est>=0?"g":"r"} drag${act ? " act" : ""}" data-drag="${k}:${pos.id}" data-ln="${k}${pos.id}" style="top:${yy}px;left:${Math.max(4, axisX/2 - 90)}px"><span>${dragIcon} ${n} ${M.fmtPx(p, v)}</span><span>PnL ${signed(est)} (${roi >= 0 ? "+" : ""}${roi.toFixed(1)}%)</span></div>`; });
  });
  if (ordOn) s.fut.orders.filter(x => x.sym === sym).forEach(o => { const yy = S.main.priceToCoordinate(dragS && dragS.kind === "ord" && dragS.id === o.id ? dragS.price : o.price); if (yy != null) h += `<div class="plab o y drag" data-drag="ord:${o.id}" style="top:${yy}px;left:4px"><span>Limit ${o.side === "long" ? "Buy" : "Sell"} ${M.fmtPx(p, o.price)}</span><span>${money(o.margin * o.lev)}</span></div>`; });
  // B/S markers from trades on this symbol
  const marks = (ui.mode === "bin" || ui.mode === "none") ? [] : [...s.fut.positions.filter(x => x.sym === sym).map(x => ({t:x.open, p:x.entry, s:x.side === "long" ? "B" : "S", k:"fo", r:x})),
    ...s.fut.history.filter(x => x.sym === sym).slice(0, 40).flatMap(x => [{t:x.open, p:x.entry, s:x.side === "long" ? "B" : "S", k:"fo", r:x}, {t:x.closed, p:x.exit, s:x.side === "long" ? "S" : "B", k:"fc", r:x}])];
  if ((ui.mode !== "fut" && ui.mode !== "none")) marks.push(...s.positions.filter(x => x.sym === sym).map(x => ({t:x.open, p:x.entry, s:x.dir === "up" ? "B" : "S", k:"bo", r:x})),
    ...s.history.filter(x => x.sym === sym).slice(0, 40).map(x => ({t:x.open, p:x.entry, s:x.dir === "up" ? "B" : "S", k:"bh", r:x})));
  lastMarks = marks;
  // small B/S tags snapped to the candle: Buy below the low, Sell above the high, arrow pointing at the wick
  const lineMode = tf === "tick" || type === "line", stack = {};
  if (cp.bs !== false) marks.forEach(m => {
    const t = Math.floor(m.t/1000); let x, yy, key;
    if (!lineMode){
      const bi = barAt(t); if (bi < 0) return; const b = bars[bi];
      x = chart.timeScale().logicalToCoordinate(bi); yy = S.main.priceToCoordinate(m.s === "B" ? b.low : b.high); key = bi + m.s;
    } else { x = timeToX(t); yy = S.main.priceToCoordinate(m.p); key = Math.round((x || 0) / 6) + m.s; }
    if (x == null || yy == null || x < 0 || x > axisX) return;
    const n = stack[key] = (stack[key] || 0) + 1; if (n > 3) return;
    const off = (n - 1) * 16;
    h += `<div class="bs ${m.s === "B" ? "b" : "s"}" data-mk="${marks.indexOf(m)}" style="left:${x}px;top:${m.s === "B" ? yy + off : yy - off}px">${m.s}</div>`; });
  // binary: upcoming expiry (aligned to the candle close) for the period the user selected
  // v7.5: this line moves with the clock (a new trade always ends exactly one period after the tap), so its label is the period itself ("1m"),
  // steady, no ticking. The countdown lives on the line of each OPEN trade (below), which counts down to 00:00. With a trade open the label hides.
  if (ui.mode === "bin" && binExpFn){ const te = binExpFn(); if (te){ const xe = timeToX(te / 1000), open = cp.pos !== false && s.positions.some(x => x.sym === sym && x.exp > now);
    let ph = 0; try { ph = chart.panes()[0].getHeight(); } catch {}
    if (xe != null && xe > 0 && xe < axisX){ h += `<div class="exp-line next${open ? " busy" : ""}" style="left:${xe}px">${open ? "" : `<span class="lb" style="--lt:${ph - 24}px">${aiDur(Math.round((te - now) / 1000))}</span>`}</div>`; } } }
  aiDraw(now, axisX);
  // binary: start/expiry lines + ONE-line trade window (direction icon in a fixed colour + live result text).
  // The window is placed beside the entry candle (left of the start line, or right of the expiry line) and nudged off the
  // live price line, so the current candle and the live price always stay visible. It is removed the moment the trade settles.
  const used = [], HH = chart.panes()[0].getHeight();
  if (bin) s.positions.filter(x => x.sym === sym).forEach(pos => {
    const ye0 = S.main.priceToCoordinate(pos.entry); if (ye0 == null) return;
    const {win, pnl} = E.livePnl(pos), lft0 = (pos.exp - now) / 1000, okT = isFinite(lft0) && lft0 < 86400, lft = okT ? Math.max(0, lft0) : 0, lineM = tf === "tick" || type === "line";
    // exact candle where the trade was placed: x = centre of that candle, y = the entry price
    const bi = lineM ? -1 : barAt(Math.floor(pos.open / 1000)), xs = bi >= 0 ? chart.timeScale().logicalToCoordinate(bi) : timeToX(pos.open / 1000), xe = timeToX(pos.exp / 1000);
    const cls = win == null ? "n" : win ? "g" : "r", up = pos.dir === "up";
    if (xs != null && xs > 0 && xs < axisX){ h += `<div class="start-line" style="left:${xs}px"></div><div class="bin-dot ${up ? "g" : "r"}" style="left:${xs}px;top:${ye0}px"></div>`; }
    let xex = null; if (xe != null && okT){ xex = Math.min(Math.max(xe, 34), axisX - 38); h += `<div class="exp-line" style="left:${xex}px"><span class="cd lb" style="--lt:${HH - 24 - used.length * 18}px">⏱ ${mmss(lft)}</span></div>`; }   // v7.5: countdown at the foot of the line, never under the AI pill
    // v7.6: the tag shows the TOTAL payout (stake + profit: 10 → 19.20) while winning, the stake lost (-10.00) while losing.
    // Small, stuck ON the trade's entry line, right corner just left of the price-axis label; never over the live candle.
    const amt = (win == null ? money(pos.amount) : win ? money(pos.amount + pnl) : "-" + money(pos.amount)) + " USDT", txt = amt, pw = Math.round((amt.length + (up ? 3 : 5)) * 5.6 + 30);
    let R = axisX - 6;
    const xl = chart.timeScale().logicalToCoordinate(L); let bsp = 6; try { bsp = chart.timeScale().options().barSpacing || 6; } catch {}
    if (xl != null && xl + bsp / 2 + 6 > R - pw) R = Math.min(R, xl - bsp / 2 - 6);                       // live candle at the right: keep the tag left of it
    while (used.some(u => Math.abs(u.y - ye0) < 18 && R > u.l - 4 && R - pw < u.r + 4)) R = used.find(u => Math.abs(u.y - ye0) < 18 && R > u.l - 4 && R - pw < u.r + 4).l - 6;
    if (R - pw < 2) R = pw + 2;
    used.push({y:ye0, l:R - pw, r:R});
    const cy = Math.max(10, Math.min(HH - 10, ye0));
    h += `<div class="bin-card rt ${cls} ${up ? "u" : "d"}" style="left:${R}px;top:${cy}px" aria-label="${up ? "Up" : "Down"} trade ${txt}"><i class="bc-ic">${up ? '<svg viewBox="0 0 12 12"><path d="M6 1.5l5 8H1z"/></svg>' : '<svg viewBox="0 0 12 12"><path d="M6 10.5l5-8H1z"/></svg>'}</i><em class="bc-d">${up ? "Up" : "Down"}</em><b class="num">${amt}</b></div>`;
  });
  // Support / Resistance zones: thin translucent rectangles from the first touch to the price axis
  if (srOn && srZones.length && !(tf === "tick" || type === "line")){
    const Hh = chart.panes()[0].getHeight();
    srZones.forEach(z => { const y1 = S.main.priceToCoordinate(z.hi), y2 = S.main.priceToCoordinate(z.lo); if (y1 == null || y2 == null) return;
      const x0 = Math.max(0, chart.timeScale().logicalToCoordinate(z.i0) ?? 0), hh = Math.max(5, Math.abs(y2 - y1)), top = (y1 + y2) / 2 - hh / 2;
      if (top > Hh || top + hh < 0 || x0 >= axisX) return;
      h += `<div class="srz ${z.k}" style="left:${x0}px;width:${axisX - x0}px;top:${top}px;height:${hh}px"><em>${z.k === "r" ? "Resistance" : "Support"}</em></div>`; });
  }
  // SuperTrend BUY / SELL signals (closed candles only): rounded label + pointer exactly at the candle
  if (S.st && stSigs.length && !(tf === "tick" || type === "line")){
    const v0 = vr ? Math.floor(vr.from) - 1 : 0, v1 = vr ? Math.ceil(vr.to) + 1 : L;
    stSigs.forEach(g => { if (g.i < v0 || g.i > v1 || g.i >= L) return; const b = bars[g.i], x = chart.timeScale().logicalToCoordinate(g.i), yy = S.main.priceToCoordinate(g.d === 1 ? b.low : b.high);
      if (x == null || yy == null || x < 0 || x > axisX) return;
      h += `<div class="stsig ${g.d === 1 ? "b" : "s"}" style="left:${x}px;top:${yy}px"><i>${g.d === 1 ? "BUY" : "SELL"}</i></div>`; });
  }
  liveLines(now);
  // space already taken under each candle (B tags, SuperTrend BUY) → liquidation amounts go below it, never on top
  let occ = null;
  if (liqOn){ occ = {}; for (const k in stack) if (k.endsWith("B")) occ[parseInt(k)] = 7 + 13 + (Math.min(3, stack[k]) - 1) * 16 + 3;
    if (S.st) stSigs.forEach(g => { if (g.d === 1) occ[g.i] = Math.max(occ[g.i] || 0, 26); }); }
  drawLiq(occ);
  if (h !== box._h){ box._h = h; box.innerHTML = h; }
}
/* position / TP / SL price lines (+ their axis labels) follow the live PnL sign: green = profit, red = loss */
function liveLines(now){
  const s = store.s;
  for (const [k, l] of lines){
    const sp = lineSpec.get(k); if (!sp) continue; let c = sp.color;
    if (sp.kind === "bin"){ c = sp.pos.dir === "up" ? UP : DN; }   // fixed by direction: green = Up, red = Down
    else if (sp.kind === "fut"){ c = E.futPnl(sp.pos).pnl >= 0 ? UP : DN; }
    else if (sp.kind === "tp" || sp.kind === "sl"){ const v = sp.pos[sp.kind]; if (v) c = E.futPnl(sp.pos, v).pnl >= 0 ? UP : DN; }
    if (l._c !== c){ l._c = c; try { l.applyOptions({color:c}); } catch {} }
  }
}

/* ---- Tap a B/S marker → small trade window next to the marker (side, amount, entry / exit, PnL, ROI). ❌ or a tap on the chart closes it ---- */
let lastMarks = [], mkEl = null;
function closeMk(){ if (mkEl){ mkEl.remove(); mkEl = null; } }
function markPop(m, cx, cy){
  closeMk(); if (!el) return;
  const P = M.get(sym), r = m.r, f = v => v == null || !isFinite(v) ? "--" : M.fmtPx(P, v), pc = v => (v >= 0 ? "+" : "") + v.toFixed(2) + "%", cl = v => v >= 0 ? "up" : "down";
  let title, rows;
  if (m.k === "bo" || m.k === "bh"){
    const up = r.dir === "up", live = m.k === "bo" ? E.livePnl(r) : null, pnl = r.profit != null ? r.profit : live && live.win != null ? (live.win ? live.pnl : -r.amount) : null;
    title = `<i class="mk-s ${up ? "b" : "s"}">${up ? "B" : "S"}</i><b>${up ? "Up" : "Down"}</b><em>Up / Down</em>`;
    rows = [["Amount", money(r.amount) + " USDT"], ["Entry price", f(r.entry)], ["Exit price", r.exit != null && m.k === "bh" ? f(r.exit) : "--"],
      ["PnL", pnl == null ? "--" : `<span class="${cl(pnl)}">${signed(pnl)} USDT</span>`], ["ROI", pnl == null ? "--" : `<span class="${cl(pnl)}">${pc(pnl / (r.amount || 1) * 100)}</span>`]];
  } else {
    const lng = r.side === "long", open = r.profit == null, pnl = open ? E.futPnl(r).pnl : r.profit, roi = open ? pnl / (r.margin || 1) * 100 : (r.roi != null ? r.roi : pnl / (r.margin || 1) * 100);
    const qty = open ? r.qty : (r.maxQty || r.closedVol || 0), buy = m.s === "B";
    title = `<i class="mk-s ${buy ? "b" : "s"}">${m.s}</i><b>${m.k === "fc" ? (lng ? "Close Long" : "Close Short") : (lng ? "Open Long" : "Open Short")}</b><em>${r.lev}x</em>`;
    rows = [["Amount", `${U.fmt ? U.fmt(qty, qty >= 100 ? 2 : 4) : qty} ${U.esc(P.base || "")}`], ["Value", money(qty * r.entry) + " USDT"], ["Entry price", f(r.entry)], ["Exit price", open ? "--" : f(r.exit)],
      [open ? "Unrealized PnL" : "PnL", `<span class="${cl(pnl)}">${signed(pnl)} USDT</span>`], ["ROI", `<span class="${cl(roi)}">${pc(roi)}</span>`]];
  }
  rows.push(["Time", m.t ? U.dateStr(m.t) : "--"]);
  const d = mkEl = document.createElement("div"); d.className = "mkpop"; d.setAttribute("role", "dialog");
  d.innerHTML = `<div class="mk-h">${title}<button class="mk-x" data-mkx aria-label="Close">${U.ic("close", 13)}</button></div><div class="mk-b">${rows.map(([k, v]) => `<div><span>${k}</span><b class="num">${v}</b></div>`).join("")}</div>`;
  el.parentElement.appendChild(d);
  const W = el.clientWidth, H = el.clientHeight, w = d.offsetWidth || 180, h = d.offsetHeight || 150, r0 = el.getBoundingClientRect(), x = cx - r0.left, y = cy - r0.top;
  d.style.left = Math.max(4, Math.min(x - w / 2, W - w - 66)) + "px";
  d.style.top = (y - h - 14 >= 4 ? y - h - 14 : Math.min(y + 14, H - h - 4)) + "px";
  d.querySelector("[data-mkx]").onclick = e => { e.stopPropagation(); U.buzz(8); closeMk(); };
  d.addEventListener("pointerdown", e => e.stopPropagation());
}
function bindMarks(){
  const host = el.parentElement; let st = null;
  host.addEventListener("pointerdown", e => { const t = e.target.closest("[data-mk]"); st = t ? {i:+t.dataset.mk, x:e.clientX, y:e.clientY} : null;
    if (t){ e.preventDefault(); e.stopPropagation(); } else if (mkEl && !e.target.closest(".mkpop")) closeMk(); }, true);
  host.addEventListener("pointerup", e => { if (!st) return; const m = lastMarks[st.i]; if (m && Math.hypot(e.clientX - st.x, e.clientY - st.y) < 10){ U.buzz(10); markPop(m, st.x, st.y); } st = null; }, true);
}
/* ---- Drag the right price axis vertically to stretch / squeeze the price scale (touch + mouse) ---- */
function bindAxisDrag(){
  let d = null;
  const inAxis = (x, y) => { const r = el.getBoundingClientRect(); return x - r.left > el.clientWidth - 62 && y - r.top < el.clientHeight - 26; };
  const start = (x, y) => { const ps = chart?.priceScale("right"), vr = ps?.getVisibleRange?.(); if (!vr) return false; d = {y, from:vr.from, to:vr.to, moved:false}; return true; };
  const move = y => { if (!d) return; const dy = y - d.y; if (Math.abs(dy) > 3) d.moved = true; const k = Math.exp(dy * 0.006), mid = (d.from + d.to) / 2, half = (d.to - d.from) / 2 * k;
    try { chart.priceScale("right").applyOptions({autoScale:false}); chart.priceScale("right").setVisibleRange({from: mid - half, to: mid + half}); checkAuto(); } catch {} };
  el.addEventListener("touchstart", e => { if (e.touches.length === 1 && inAxis(e.touches[0].clientX, e.touches[0].clientY) && start(e.touches[0].clientX, e.touches[0].clientY)) e.stopPropagation(); }, {capture:true, passive:true});
  el.addEventListener("touchmove", e => { if (d){ e.stopPropagation(); e.preventDefault(); move(e.touches[0].clientY); } }, {capture:true, passive:false});
  el.addEventListener("touchend", e => { if (d){ if (d.moved) e.stopPropagation(); d = null; } }, true);
  el.addEventListener("mousedown", e => { if (inAxis(e.clientX, e.clientY) && start(e.clientX, e.clientY)){ e.stopPropagation(); const mm = ev => move(ev.clientY), mu = () => { removeEventListener("mousemove", mm); removeEventListener("mouseup", mu); d = null; }; addEventListener("mousemove", mm); addEventListener("mouseup", mu); } }, true);
}

/* ---- Drag TP / SL / limit order lines on the chart ---- */
let dragS = null;
const dragIcon = `<svg width="9" height="9" viewBox="0 0 10 10" aria-hidden="true"><path d="M5 0l3 3H2zM5 10l3-3H2z" fill="currentColor"/></svg>`;
function bindDrag(){
  const host = el.parentElement;
  host.addEventListener("pointerdown", e => {
    const t = e.target.closest("[data-drag]"); if (!t || !chart || !S.main) return;
    e.preventDefault(); e.stopPropagation();
    const [kind, id] = t.dataset.drag.split(":"); dragS = {kind, id, price:null, as:null, y0:e.clientY, moved:false};
    const move = ev => {
      if (Math.abs(ev.clientY - dragS.y0) > 6) dragS.moved = true; if (!dragS.moved) return;
      const r = el.getBoundingClientRect(), pr = S.main.coordinateToPrice(ev.clientY - r.top); if (pr == null) return;
      dragS.price = pr;
      if (kind === "new"){ const pos = store.s.fut.positions.find(x => x.id === id); if (pos) dragS.as = (pos.side === "long") === (pr > pos.entry) ? "tp" : "sl"; }
    };
    const up = () => {
      removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", up);
      const d = dragS; dragS = null; if (d && d.kind === "new") plusUntil = 0;
      if (d && d.kind === "new" && !d.moved){ U.buzz(14); if (CH.quickOrder) CH.quickOrder(sym); return; }   // plain tap on "+" → quick order
      if (!d || d.price == null) return;
      const P = M.get(sym), v = +M.fmtPx(P, d.price).replace(/,/g, "");
      if (d.kind === "ord"){ const o = store.s.fut.orders.find(x => x.id === d.id); if (o){ o.price = v; store.save(); bus.emit("positions"); U.toast(`Limit price moved to ${M.fmtPx(P, v)}`, "ok", 1400); } return; }
      const pos = store.s.fut.positions.find(x => x.id === d.id); if (!pos) return;
      const k = d.kind === "new" ? d.as : d.kind; if (!k) return;
      const err = E.setTpSl(pos.id, k === "tp" ? v : pos.tp || null, k === "sl" ? v : pos.sl || null);
      if (err) return U.toast(err, "bad");
      E.award?.("tpsl"); U.fx("notify"); U.toast(`${k.toUpperCase()} set at ${M.fmtPx(P, v)} · est. PnL ${signed(E.futPnl(pos, v).pnl)} USDT`, "ok", 1800); syncLines();
    };
    addEventListener("pointermove", move); addEventListener("pointerup", up); addEventListener("pointercancel", up);
  }, true);
}

/* ---- Long-press / tap the live price box → a "+" appears next to it; drag it to create TP / SL (futures) ---- */
function bindPbox(){
  const host = el.parentElement; let st = null, tm = 0;
  const inBox = (x, y) => { const b = ui.ovl2 && ui.ovl2.querySelector(".pbox"); if (!b) return false; const r = b.getBoundingClientRect(); return x >= r.left - 8 && x <= r.right + 8 && y >= r.top - 8 && y <= r.bottom + 8; };
  const show = () => {
    if (ui.mode === "bin" || ui.mode === "none") return;
    plusUntil = Date.now() + 6000; U.buzz(20);
  };
  host.addEventListener("pointerdown", e => { clearTimeout(tm); st = null; if (e.target.closest("[data-drag]") || !inBox(e.clientX, e.clientY)) return;
    st = {x:e.clientX, y:e.clientY}; tm = setTimeout(() => { if (st){ show(); st = null; } }, 380); }, true);
  host.addEventListener("pointermove", e => { if (st && Math.hypot(e.clientX - st.x, e.clientY - st.y) > 8){ clearTimeout(tm); st = null; } }, true);
  host.addEventListener("pointerup", e => { clearTimeout(tm); if (st){ st = null; show(); } }, true);
  host.addEventListener("pointercancel", () => { clearTimeout(tm); st = null; }, true);
  // "+" without an open position: plain tap opens the quick order sheet
  let qs = null;
  host.addEventListener("pointerdown", e => { const t = e.target.closest("[data-qo]"); qs = t ? {x:e.clientX, y:e.clientY} : null; if (t){ e.preventDefault(); e.stopPropagation(); } }, true);
  host.addEventListener("pointerup", e => { if (!qs) return; const s0 = qs; qs = null; if (Math.hypot(e.clientX - s0.x, e.clientY - s0.y) < 10){ plusUntil = 0; U.buzz(14); if (CH.quickOrder) CH.quickOrder(sym); } }, true);
}

/* ---- Tap on price axis toggles % scale ---- */
function bindAxisTap(){
  let sx = 0, sy = 0, st = 0;
  el.addEventListener("pointerdown", e => { sx = e.clientX; sy = e.clientY; st = Date.now(); }, true);
  el.addEventListener("pointerup", e => {
    const r = el.getBoundingClientRect(), x = e.clientX - r.left;
    if (Math.hypot(e.clientX - sx, e.clientY - sy) < 6 && Date.now() - st < 300 && x > el.clientWidth - 62 && e.clientY - r.top < el.clientHeight - 26){
      /* axis tap no longer toggles % mode (drag the axis to scale, double-tap to reset) */
    }
    setTimeout(checkAuto, 50);
  }, true);
  el.addEventListener("dblclick", e => { if (onDetail && hover != null) openDetail(); }, true);
}
function openDetail(){
  if (hover == null) return; const i = hover, r = calc();
  onDetail && onDetail({bar:bars[i], prev: i ? bars[i-1] : null, i, sec, tf, ind:{e7:r.e7?.[i] ?? r.m7?.[i], e25:r.e25?.[i] ?? r.m25?.[i], e99:r.e99?.[i] ?? r.m99?.[i], bu:r.boll?.up[i], bm:r.boll?.mid[i], bl:r.boll?.lo[i], st:r.st?.val[i], stDir:r.st?.dir[i], macd:r.macd?.line[i], sig:r.macd?.signal[i]}, rsiFull: IND.rsi(bars)[i]});
}

/* ---- Drawing tools: trend line, ray, horizontal line, rectangle, fib ---- */
const dKey = () => "draw_" + sym;
let dCache = null, dSym = null;
const drawings = () => { if (dSym !== sym){ dSym = sym; try { dCache = JSON.parse(localStorage.getItem(dKey()) || "[]"); } catch { dCache = []; } } return dCache.slice(); };
const saveDrawings = a => { dCache = a.slice(); dSym = sym; try { localStorage.setItem(dKey(), JSON.stringify(a)); } catch {} };
function setTool(t){ draw.tool = t; draw.temp = null; drawEl.classList.toggle("on", !!t); bus.emit("drawtool", t); }
function bindDraw(){
  const pt = e => { const r = drawEl.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; return {x, y, t:xToTime(x), p:S.main.coordinateToPrice(y)}; };
  drawEl.addEventListener("pointerdown", e => {
    if (!draw.tool || !chart) return; e.preventDefault();
    const q = pt(e); if (q.t == null || q.p == null) return;
    if (draw.tool === "hline"){ const a = drawings(); a.push({k:"hline", p:q.p}); saveDrawings(a); setTool(null); return; }
    if (!draw.temp){ draw.temp = {k:draw.tool, a:{t:q.t, p:q.p}, b:{t:q.t, p:q.p}}; return; }
    draw.temp.b = {t:q.t, p:q.p}; const a = drawings(); a.push(draw.temp); saveDrawings(a); setTool(null);
  });
  drawEl.addEventListener("pointermove", e => { if (draw.temp){ const q = pt(e); if (q.t != null && q.p != null) draw.temp.b = {t:q.t, p:q.p}; } });
}
function renderDraw(){
  if (true) return;   // v6.7: replaced by the editable drawing layer in chart3.js
  if (!drawEl || !chart || !S.main) return;
  const w = el.clientWidth - 62, H = el.clientHeight, list = drawings().concat(draw.temp ? [draw.temp] : []);
  const P = q => ({x: timeToX(q.t), y: S.main.priceToCoordinate(q.p)});
  let h = "";
  list.forEach(d => {
    if (d.k === "hline"){ const y = S.main.priceToCoordinate(d.p); if (y != null) h += `<line x1="0" x2="${w}" y1="${y}" y2="${y}" class="dl"/><text x="${w-4}" y="${y-4}" text-anchor="end" class="dt">${M.fmtPx(M.get(sym), d.p)}</text>`; return; }
    const a = P(d.a), b = P(d.b); if (a.x == null || b.x == null || a.y == null || b.y == null) return;
    if (d.k === "trend") h += `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" class="dl"/><circle cx="${a.x}" cy="${a.y}" r="3" class="dp"/><circle cx="${b.x}" cy="${b.y}" r="3" class="dp"/>`;
    if (d.k === "ray"){ const k = (b.y - a.y) / ((b.x - a.x) || 0.001), x2 = b.x >= a.x ? w : 0; h += `<line x1="${a.x}" y1="${a.y}" x2="${x2}" y2="${a.y + k*(x2 - a.x)}" class="dl"/><circle cx="${a.x}" cy="${a.y}" r="3" class="dp"/>`; }
    if (d.k === "rect") h += `<rect x="${Math.min(a.x,b.x)}" y="${Math.min(a.y,b.y)}" width="${Math.abs(b.x-a.x)}" height="${Math.abs(b.y-a.y)}" class="dr"/>`;
    if (d.k === "fib"){ [0,0.236,0.382,0.5,0.618,0.786,1].forEach(r => { const pr = d.a.p + (d.b.p - d.a.p) * r, y = S.main.priceToCoordinate(pr); if (y == null) return;
      h += `<line x1="${Math.min(a.x,b.x)}" x2="${w}" y1="${y}" y2="${y}" class="df"/><text x="${Math.min(a.x,b.x)+2}" y="${y-3}" class="dt">${r} (${M.fmtPx(M.get(sym), pr)})</text>`; }); }
  });
  const vb = `0 0 ${el.clientWidth} ${H}`;
  if (h !== drawEl._h){ drawEl._h = h; drawEl.innerHTML = h; }
  if (vb !== drawEl._vb){ drawEl._vb = vb; drawEl.setAttribute("viewBox", vb); }
}
function undoDraw(){ const a = drawings(); a.pop(); saveDrawings(a); }
function clearDraw(){ saveDrawings([]); }

function setInds(list){
  const added = list.filter(k => !inds.includes(k));
  if (added.some(k => k !== "VOL" && k !== "AI") && nonVol(list) > MAXI){ U.toast("Max 4 indicators", "info", 1600); return false; }
  const aiCh = added.includes("AI") || (inds.includes("AI") && !list.includes("AI"));
  inds = list.slice(); if (ui.mode === "bin") store.s.settings.aiFc = inds.includes("AI"); else store.s.settings.aiFc2 = inds.includes("AI"); store.s.settings.inds = inds.filter(k => k !== "AI"); store.save();   // AI Forecast (binary only) keeps its own on/off flag
  const keep = chart ? chart.timeScale().getVisibleLogicalRange() : null; build(); if (aiCh) chart.timeScale().scrollToRealTime(); else if (keep) chart.timeScale().setVisibleLogicalRange(keep); return true; }
function applyPrefs(){ if (!S.main) return; try { S.main.applyOptions({priceLineVisible:false}); } catch {} syncLines(); if (ui.ovl2) ui.ovl2._h = null; }
function refresh(){ if (!chart) return; const keep = chart.timeScale().getVisibleLogicalRange(); srKey = ""; liqData = null; build(); if (keep) chart.timeScale().setVisibleLogicalRange(keep); }
function setType(t){ type = t; store.s.settings.chartType = t; store.save(); build(); chart.timeScale().scrollToRealTime(); }
function zoom(f){ if (!chart) return; const ts = chart.timeScale(), cur = ts.options().barSpacing; ts.applyOptions({barSpacing: U.clamp(cur * f, 1, 60)}); }
function reset(){ chart?.timeScale().scrollToRealTime(); chart?.priceScale("right").applyOptions({autoScale:true}); checkAuto(); }
function resize(){ if (chart && el) chart.applyOptions({width: el.clientWidth, height: el.clientHeight}); }
function destroy(){ kfStop(); liqLiveOff(); clearInterval(qvTm); qvTm = 0; closeMk(); aiOn = false; aiSt = null; aiSum = null; extraSpec = []; offs.forEach(f => f()); offs = []; ro?.disconnect(); cancelAnimationFrame(raf); if (chart) chart.remove(); chart = null; S = {}; lines.clear(); loadSeq++; bars = []; draw = {tool:null, temp:null}; ui.xlab?.remove(); }
async function perfStats(s){
  const out = {}; try {
    const d = await M.candles(s, "1d"); if (!d.length) return out; const last = d[d.length-1].close;
    [["Today",1],["7 Days",7],["30 Days",30],["90 Days",90],["180 Days",180],["1 Year",365]].forEach(([k,n]) => { const b = d[d.length - 1 - (k === "Today" ? 0 : n)]; out[k] = b ? (last - (k === "Today" ? b.open : b.close)) / (k === "Today" ? b.open : b.close) * 100 : null; });
  } catch {} return out;
}

window.CH = {setExtra: l => { extraSpec = Array.isArray(l) ? l : []; syncLines(); }, liqState: () => liqData, geo: () => chart && S.main && bars.length ? {sym, el, tf, sec, pw: chart.timeScale().width(), h: chart.panes()[0].getHeight(), t2x: timeToX, x2t: xToTime, p2y: p => S.main.priceToCoordinate(p), y2p: y => S.main.coordinateToPrice(y)} : null, IDEF, IS, refresh, MAXI, setBinExp: f => { binExpFn = f; }, mount, load, zoom, reset, destroy, setInds, setType, resize, syncLines, setTool, undoDraw, clearDraw, performance: perfStats, get tool(){ return draw.tool; }, get mode(){ return ui.mode; }, aiState: () => ({on:aiOn, st:aiSt, sum:aiSum}), get inds(){ return inds; }, get type(){ return type; }, get bars(){ return bars; }, get feed(){ return {fut:kf.fut, iv:kf.iv, ws:!!kf.ws, live:Date.now() - kf.at < 5000}; }, get sec(){ return sec; }, applyPrefs, fmtVol};
})();
