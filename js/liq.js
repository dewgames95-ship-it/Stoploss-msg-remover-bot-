/* v7.4 Liquidations (agent J) — real exchange liquidation data only, never estimates.
   Totals 1H/4H/12H/24H: OKX public REST (filled liquidation orders, ~24h history, no key), back-filled once, cached per coin
   in localStorage and topped up every 20s. Live feed: OKX (polling) + Binance USDⓈ-M forceOrder WebSocket + Bybit allLiquidation
   WebSocket + Gate.io futures.public_liquidates WebSocket (v8.6), each row tagged with its exchange. Binance/Bybit have no public liquidation history, so they only feed the live list
   (from the moment the app is open) and are named in the source label only while their stream is connected.
   API: LIQ.watch(coins) -> stop(), LIQ.on(fn) -> off(), LIQ.market(), LIQ.coin(c), LIQ.openMarket(), LIQ.pair(p, box) -> cleanup,
   LIQ.srcLabel(), LIQ.fmt(v). */
(() => {
const OKX = "https://www.okx.com/api/v5/public", H = 36e5, D = 24 * H, KEY = "nt_liq2_", POLL = 20000;
const TOP = ["BTC","ETH","SOL","XRP","DOGE","BNB","ADA","SUI","LINK","AVAX","LTC","TRX"];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const ls = {get(k){ try { return JSON.parse(localStorage.getItem(k) || "null"); } catch { return null; } }, set(k, v){ try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }};
const n2 = (v, d = 2) => (+v).toLocaleString("en-US", {minimumFractionDigits: d, maximumFractionDigits: d});
const fmt = v => { v = +v || 0; const a = Math.abs(v); return "$" + (a >= 1e9 ? n2(v / 1e9) + "B" : a >= 1e6 ? n2(v / 1e6) + "M" : a >= 1e3 ? n2(v / 1e3) + "K" : n2(v)); };
const words = v => v >= 1e9 ? "$" + n2(v / 1e9) + " billion" : v >= 1e6 ? "$" + n2(v / 1e6) + " million" : "$" + Math.round(v).toLocaleString("en-US");
const hms = ts => { const d = new Date(ts), z = n => String(n).padStart(2, "0"); return `${z(d.getHours())}:${z(d.getMinutes())}:${z(d.getSeconds())}`; };

/* ---------- OKX REST with a client-side rate limit (OKX allows 20 req / 2s per IP; we stay at 12) ---------- */
const q = [], stamps = []; let running = 0, qTimer = 0;
/* v7.4.3: OKX serves the same public API on several hosts; some networks/regions block one but not another.
   Try them in order and remember the first that answers. */
const OKX_HOSTS = ["https://www.okx.com", "https://my.okx.com", "https://app.okx.com", "https://www.okx.cab"];
let okxHost = (() => { try { return +localStorage.getItem("nt_okx_h") || 0; } catch { return 0; } })() % OKX_HOSTS.length;
function okxGet(path, sig, tries = 0){
  const h = (okxHost + tries) % OKX_HOSTS.length;
  const sg = window.AbortSignal && AbortSignal.timeout ? AbortSignal.timeout(6000) : sig;
  return fetch(OKX_HOSTS[h] + "/api/v5/public" + path, {cache: "no-store", signal: sg}).then(r => r.ok ? r.json() : Promise.reject(r.status))
    .then(x => { if (!x || x.code !== "0") throw x && x.code; if (h !== okxHost){ okxHost = h; try { localStorage.setItem("nt_okx_h", h); } catch {} } return x.data || []; })
    .catch(e => tries + 1 < OKX_HOSTS.length ? okxGet(path, sig, tries + 1) : Promise.reject(e));
}
function okx(path){ return new Promise((res, rej) => { q.push({path, res, rej}); pump(); }); }
function pump(){
  while (q.length && running < 3){
    const now = Date.now(); while (stamps.length && now - stamps[0] > 2000) stamps.shift();
    if (stamps.length >= 12){ if (!qTimer) qTimer = setTimeout(() => { qTimer = 0; pump(); }, 2000 - (now - stamps[0]) + 30); return; }
    const j = q.shift(); stamps.push(now); running++;
    const sig = window.AbortSignal && AbortSignal.timeout ? AbortSignal.timeout(9000) : undefined;
    okxGet(j.path, sig).then(j.res, j.rej)
      .finally(() => { running--; pump(); });
  }
}
/* contract value per coin (USDT-margined swaps), cached a day */
let ctP = null;
function ctVals(){
  const c = ls.get(KEY + "ct"); if (c && Date.now() - c.t < D && c.m && c.m.BTC) return Promise.resolve(c.m);
  return ctP || (ctP = okx("/instruments?instType=SWAP").then(d => { const m = {}; d.forEach(x => { const mm = /^([A-Z0-9]+)-USDT-SWAP$/.exec(x.instId); if (mm) m[mm[1]] = +x.ctVal; }); if (!m.BTC) throw "ct"; ls.set(KEY + "ct", {t: Date.now(), m}); return m; }).finally(() => { ctP = null; }));
}

/* ---------- per-coin store: ev = [[ts, side(1 = long liquidated, 0 = short), usd, px]] newest first ---------- */
const recs = new Map(), subs = new Set();
function rec(c){
  let r = recs.get(c); if (r) return r;
  const s = ls.get(KEY + c), now = Date.now();
  r = {c, ev: [], from: 0, to: 0, st: "idle", busy: null, w: 0};
  if (s && s.v === 1 && Array.isArray(s.ev) && now - s.to < D){ r.ev = s.ev.filter(e => e[0] >= now - D - H); r.from = s.from; r.to = s.to; r.st = full(r) ? "ok" : "idle"; }
  recs.set(c, r); return r;
}
const full = r => r.to && r.from <= r.to - D + 5 * 6e4;
const parse = (d, ct) => d.flatMap(x => (x.details || []).map(e => { const px = +e.bkPx, sd = e.posSide === "long" ? 1 : e.posSide === "short" ? 0 : e.side === "sell" ? 1 : 0, u = +e.sz * ct * px; return [+e.ts, sd, u >= 100 ? Math.round(u) : Math.round(u * 100) / 100, px]; })).filter(e => e[0] && e[2] > 0);
const page = (c, ct, after) => okx(`/liquidation-orders?instType=SWAP&state=filled&instFamily=${c}-USDT&limit=100${after ? "&after=" + after : ""}`).then(d => parse(d, ct));
function sync(r){
  if (r.busy) return r.busy;
  if (r.st !== "ok") r.st = "loading";
  return r.busy = (async () => {
    const m = await ctVals(), ct = m[r.c]; if (!ct) { r.st = "none"; return; }
    const now = Date.now(), lim = now - D, got = []; let after = 0, n = 0, end = false, low = Infinity;
    // 1) newest pages down to what we already know (2 min overlap for late reports) or 24h back
    for (;;){ const e = await page(r.c, ct, after); n++; got.push(...e); const mn = e.reduce((a, x) => Math.min(a, x[0]), Infinity); low = Math.min(low, mn);
      if (e.length < 100){ end = true; break; } if (mn <= lim || (r.to && mn <= r.to - 12e4) || n >= 30) break; after = mn; }
    let from = r.to && low <= r.to - 12e4 ? Math.min(r.from || now, low) : Math.min(low, now);
    // 2) older history still missing (first load was interrupted)
    if (!end && from > lim + 5 * 6e4 && r.to){ after = r.from || from; for (let k = 0; k < 30; k++){ const e = await page(r.c, ct, after); got.push(...e); const mn = e.reduce((a, x) => Math.min(a, x[0]), Infinity); if (e.length < 100){ end = true; break; } from = Math.min(from, mn); if (mn <= lim) break; after = mn; } }
    if (end) from = Math.min(from, lim);   // OKX keeps ~24h; nothing older returned = nothing older happened in the window
    const seen = new Set(), all = [];
    [...got, ...r.ev].forEach(e => { const k = e[0] + "|" + e[1] + "|" + e[2]; if (!seen.has(k) && e[0] >= now - D - H){ seen.add(k); all.push(e); } });
    all.sort((a, b) => b[0] - a[0]);
    r.ev = all; r.to = now; r.from = Math.max(from, now - D - H); r.st = full(r) ? "ok" : "loading";
    ls.set(KEY + r.c, {v: 1, from: r.from, to: r.to, ev: r.ev});
  })().catch(() => { if (r.st !== "ok") r.st = "err"; }).finally(() => { r.busy = null; emit(); });
}

/* ---------- watchers + polling ---------- */
let pollT = 0;
function poll(){ const now = Date.now(); recs.forEach(r => { if (r.w > 0 && r.st !== "none" && (!r.to || now - r.to >= POLL - 1500 || r.st === "err" && now - (r.errAt || 0) > 6e4)){ if (r.st === "err") r.errAt = now; sync(r); } }); }
function watch(coins, opt){
  const list = [...new Set(coins)].map(rec), lv = !(opt && opt.live === false); list.forEach(r => { r.w++; if (r.st !== "ok" || Date.now() - r.to > POLL) sync(r); });
  if (!pollT) pollT = setInterval(poll, 5000);
  if (lv) wsUse(1); emit();
  let done = false;
  return () => { if (done) return; done = true; list.forEach(r => r.w--); if (lv) wsUse(-1); if (![...recs.values()].some(r => r.w > 0)){ clearInterval(pollT); pollT = 0; } };
}
let emT = 0;
function emit(){ if (emT) return; emT = setTimeout(() => { emT = 0; subs.forEach(f => { try { f(); } catch {} }); }, 120); }
const on = f => { subs.add(f); return () => subs.delete(f); };

/* ---------- live WebSocket feeds (Binance USDⓈ-M + Bybit linear) ---------- */
const live = [], ws = {bn: null, by: null, gt: null}, wsOk = {bn: false, by: false, gt: false}; let wsN = 0, wsT = {bn: 0, by: 0, gt: 0}, byPing = 0, bnDog = 0, gtPing = 0;
const pushLive = o => { if (!(o.usd > 0) || !o.ts) return; live.unshift(o); if (live.length > 300) live.length = 300; emit(); };
function openBn(){
  if (ws.bn || !wsN) return; let s;
  // all-market liquidation stream + a light 3s mark-price heartbeat: the stream only counts as connected once data really flows
  try { s = ws.bn = new WebSocket(((window.CONFIG && CONFIG.BINANCE_FWS) || ["wss://fstream.binance.com/market"])[0] + "/stream?streams=!forceOrder@arr/btcusdt@markPrice"); } catch { ws.bn = null; return reconn("bn"); }
  let last = 0; clearInterval(bnDog); bnDog = setInterval(() => { if (ws.bn === s && Date.now() - (last || openAt) > 30000){ if (wsOk.bn){ wsOk.bn = false; emit(); } try { s.close(); } catch {} } }, 10000); const openAt = Date.now();
  s.onmessage = m => { last = Date.now(); if (!wsOk.bn){ wsOk.bn = true; emit(); } try { const j = JSON.parse(m.data); (Array.isArray(j) ? j : [j]).forEach(x => { const o = x && (x.o || (x.data && x.data.o)); if (!o) return;
    const px = +o.ap || +o.p, qty = +o.z || +o.q; pushLive({x: "Binance", sym: o.s, s: o.S === "SELL" ? 1 : 0, usd: qty * px, px, ts: +o.T || Date.now()}); }); } catch {} };
  s.onerror = () => { try { s.close(); } catch {} };
  s.onclose = () => { if (ws.bn === s){ ws.bn = null; wsOk.bn = false; clearInterval(bnDog); emit(); reconn("bn"); } };
}
function openBy(){
  if (ws.by || !wsN) return; let s;
  try { s = ws.by = new WebSocket("wss://stream.bybit.com/v5/public/linear"); } catch { ws.by = null; return reconn("by"); }
  s.onopen = () => { for (let i = 0; i < TOP.length; i += 10) s.send(JSON.stringify({op: "subscribe", args: TOP.slice(i, i + 10).map(c => "allLiquidation." + c + "USDT")}));
    clearInterval(byPing); byPing = setInterval(() => { try { s.send('{"op":"ping"}'); } catch {} }, 20000); };
  s.onmessage = m => { try { const j = JSON.parse(m.data); if (j.op === "subscribe" && j.success){ wsOk.by = true; emit(); return; }
    if (!/^allLiquidation\./.test(j.topic || "")) return; wsOk.by = true;
    (j.data || []).forEach(o => { const px = +o.p, v = +o.v; pushLive({x: "Bybit", sym: o.s, s: o.S === "Buy" ? 1 : 0, usd: px * v, px, ts: +o.T || +j.ts}); }); } catch {} };
  s.onerror = () => { try { s.close(); } catch {} };
  s.onclose = () => { if (ws.by === s){ ws.by = null; wsOk.by = false; clearInterval(byPing); emit(); reconn("by"); } };
}
/* v8.6 Gate.io USDT perpetuals: every public liquidation ("!all"). size = the liquidated position in contracts
   (checked with live data: positive = a long was liquidated, its order_price is below the fill; negative = a short); value = |size| x multiplier x price.
   The WebSocket is often quiet, so the public REST list (liq_orders, no key) is also polled every 20s; rows are de-duplicated. */
const GTM = {}; let gtMt = 0;
function gtMult(){ if (Date.now() - gtMt < 6 * H) return Promise.resolve(); gtMt = Date.now();
  return fetch("https://api.gateio.ws/api/v4/futures/usdt/contracts", {cache: "no-store"}).then(r => r.ok ? r.json() : []).then(l => { (l || []).forEach(c => { if (c && c.name) GTM[c.name] = +c.quanto_multiplier || 0; }); }).catch(() => { gtMt = 0; }); }
const gtSeen = new Set(); let gtPoll = 0, gtLast = 0;
function gtPush(c, sz, px, ts){ const mu = GTM[c]; if (!mu || !(px > 0) || !sz) return; const k = c + "|" + Math.floor(ts / 1000) + "|" + sz;
  if (gtSeen.has(k)) return; gtSeen.add(k); if (gtSeen.size > 3000) gtSeen.clear();
  pushLive({x: "Gate", sym: c.replace("_", ""), s: sz > 0 ? 1 : 0, usd: Math.abs(sz) * mu * px, px, ts}); }
function gtRest(){
  if (!wsN) return; const from = gtLast ? Math.floor(gtLast / 1000) - 5 : Math.floor(Date.now() / 1000) - 600;
  gtMult().then(() => fetch("https://api.gateio.ws/api/v4/futures/usdt/liq_orders?limit=100&from=" + from, {cache: "no-store"})).then(r => r.ok ? r.json() : Promise.reject(r.status))
    .then(l => { if (!Array.isArray(l)) return; if (!wsOk.gt){ wsOk.gt = true; emit(); }
      l.slice().reverse().forEach(o => { const ts = (+o.time || 0) * 1000; if (ts > gtLast) gtLast = ts; gtPush(o.contract, +o.size, +o.fill_price || +o.order_price, ts); }); })
    .catch(() => {});
}
function openGt(){
  if (!gtPoll && wsN){ gtRest(); gtPoll = setInterval(gtRest, POLL); }
  if (ws.gt || !wsN) return; let s;
  try { s = ws.gt = new WebSocket("wss://fx-ws.gateio.ws/v4/ws/usdt"); } catch { ws.gt = null; return reconn("gt"); }
  gtMult();
  s.onopen = () => { const t = () => Math.floor(Date.now() / 1000); s.send(JSON.stringify({time: t(), channel: "futures.public_liquidates", event: "subscribe", payload: ["!all"]}));
    clearInterval(gtPing); gtPing = setInterval(() => { try { s.send(JSON.stringify({time: t(), channel: "futures.ping"})); } catch {} }, 20000); };
  s.onmessage = m => { try { const j = JSON.parse(m.data); if (j.channel !== "futures.public_liquidates") return;
    if (j.event === "subscribe"){ if (j.result && j.result.status === "success"){ wsOk.gt = true; emit(); } return; }
    if (j.event !== "update") return; wsOk.gt = true;
    (Array.isArray(j.result) ? j.result : [j.result]).forEach(o => { if (!o || !o.contract) return; const mu = GTM[o.contract]; if (!mu) return; const px = +o.price, sz = +o.size;
      gtPush(o.contract, sz, px, +o.time_ms || (+o.time * 1000) || Date.now()); }); } catch {} };
  s.onerror = () => { try { s.close(); } catch {} };
  s.onclose = () => { if (ws.gt === s){ ws.gt = null; wsOk.gt = false; clearInterval(gtPing); emit(); reconn("gt"); } };
}
function reconn(k){ clearTimeout(wsT[k]); if (wsN > 0) wsT[k] = setTimeout(() => k === "bn" ? openBn() : k === "gt" ? openGt() : openBy(), 15000); }
function wsUse(d){
  wsN = Math.max(0, wsN + d);
  if (wsN && typeof WebSocket === "function"){ openBn(); openBy(); openGt(); return; }
  if (!wsN){ clearInterval(gtPing); clearInterval(gtPoll); gtPoll = 0; ["bn", "by", "gt"].forEach(k => { clearTimeout(wsT[k]); const s = ws[k]; ws[k] = null; wsOk[k] = false; if (s) try { s.close(); } catch {} }); clearInterval(byPing); clearInterval(bnDog); }
}

/* ---------- numbers ---------- */
function totals(coins){
  const now = Date.now(), rs = coins.map(rec), ok = rs.filter(r => r.st === "ok"), pend = rs.filter(r => r.st === "loading" || r.st === "idle");
  const out = {ready: !pend.length && ok.length > 0, fail: !pend.length && !ok.length && rs.some(r => r.st === "err"), none: rs.every(r => r.st === "none"), loaded: ok.length, of: rs.filter(r => r.st !== "none").length, win: {}};
  [1, 4, 12, 24].forEach(h => out.win[h] = {l: 0, s: 0, n: 0});
  let big = null;
  ok.forEach(r => r.ev.forEach(e => { const age = now - e[0]; if (age > D) return;
    [1, 4, 12, 24].forEach(h => { if (age <= h * H){ const w = out.win[h]; e[1] ? w.l += e[2] : w.s += e[2]; w.n++; } });
    if (!big || e[2] > big.usd) big = {usd: e[2], c: r.c, s: e[1], ts: e[0], px: e[3]}; }));
  out.big = big; return out;
}
function liveList(coins, n){
  const set = coins && new Set(coins), out = [];
  recs.forEach(r => { if (r.st === "ok" && (!set || set.has(r.c))) r.ev.slice(0, n).forEach(e => out.push({x: "OKX", sym: r.c + "USDT", s: e[1], usd: e[2], px: e[3], ts: e[0]})); });
  live.forEach(o => { if (!set || [...set].some(c => o.sym === c + "USDT")) out.push(o); });
  return out.sort((a, b) => b.ts - a.ts).slice(0, n);
}
const liveSrc = coins => ["OKX", wsOk.bn && "Binance", wsOk.by && (!coins || coins.every(c => TOP.includes(c))) && "Bybit", wsOk.gt && "Gate"].filter(Boolean);
function srcLabel(coins){
  const t = totals(coins || TOP), lv = liveSrc(coins);
  if (t.fail) return wsOk.bn || wsOk.by || wsOk.gt ? "Live: " + lv.slice(1).join(" + ") : "";
  return "Totals: OKX · Live: " + lv.join(" + ");
}

/* ---------- UI blocks ---------- */
const INFO = `<p class="info-p"><b>Longs</b> = long positions force-closed by the exchange (price fell). <b>Shorts</b> = short positions force-closed (price rose).</p>
  <p class="info-p"><b>Totals</b> add up every filled liquidation order that OKX publishes for its USDT perpetual contracts (value = contracts × contract size × bankruptcy price). OKX keeps the last 24 hours.</p>
  <p class="info-p"><b>Live</b> shows new liquidation orders as they are reported by OKX and, while their streams are connected, Binance, Bybit and Gate.io. These do not publish a liquidation history, so they are not part of the totals.</p>`;
function tableHtml(t, scope){
  const box = h => { const w = t.win[h], tot = w.l + w.s, pl = tot ? w.l / tot * 100 : 50;
    return `<div class="lq-c"><span class="lq-k">${h}H Rekt</span><b class="num lq-v">${fmt(tot)}</b><div class="lq-bar" aria-hidden="true"><i style="width:${pl.toFixed(1)}%"></i></div>
      <div class="lq-r"><span>Longs</span><b class="num up">${fmt(w.l)}</b></div><div class="lq-r"><span>Shorts</span><b class="num down">${fmt(w.s)}</b></div></div>`; };
  const w = t.win[24], b = t.big;
  return `<div class="lq-grid">${[1, 4, 12, 24].map(box).join("")}</div>
    <ul class="lq-ul"><li>In the past 24 hours, <b class="num">${w.n.toLocaleString("en-US")}</b> ${scope ? esc(scope) + " " : ""}liquidation orders were filled on OKX, and the total liquidations come in at <b class="num">${words(w.l + w.s)}</b>.</li>
    ${b ? `<li>The largest single liquidation order happened on OKX - <b>${esc(b.c)}USDT</b> (${b.s ? "long" : "short"}) value <b class="num">${words(b.usd)}</b>.</li>` : ""}</ul>`;
}
function feedHtml(list){
  if (!list.length) return `<div class="lq-none">No liquidation orders yet. New ones appear here as they happen.</div>`;
  return list.map(o => `<div class="lq-f"><div class="lq-fl"><b>${esc(o.sym)}</b><small><span class="lq-x">${o.x}</span> ${hms(o.ts)}</small></div>
    <span class="lq-sd ${o.s ? "l" : "s"}">${o.s ? "Long" : "Short"}</span><div class="lq-fr"><b class="num ${o.s ? "up" : "down"}">${fmt(o.usd)}</b><small class="num">@ ${(+o.px).toLocaleString("en-US", {maximumFractionDigits: o.px >= 100 ? 2 : o.px >= 1 ? 4 : 6})}</small></div></div>`).join("");
}
/* paints the full block (table + live feed) for a coin list into host; returns cleanup */
function panel(host, coins, opt){
  host.classList.add("lq-pan");
  host.innerHTML = `<div class="lq-hd"><b>Total Liquidations</b><button class="lq-q" data-lqh aria-label="About liquidation data">?</button></div><div class="lq-src"></div><div class="lq-tb"></div>
    <div class="lq-hd lq-hd2"><b><i class="lq-dot"></i>Live</b><small class="lq-lsrc"></small></div><div class="lq-feed"></div>`;
  const tb = host.querySelector(".lq-tb"), src = host.querySelector(".lq-src"), fd = host.querySelector(".lq-feed"), ls2 = host.querySelector(".lq-lsrc");
  host.querySelector("[data-lqh]").onclick = e => { e.stopPropagation(); (UI.tip || UI.help)("Liquidation data", INFO); };
  let sig = "", fsig = "";
  const paint = () => {
    if (!host.isConnected) return stop();
    const t = totals(coins);
    if (t.none){ tb.innerHTML = `<div class="lq-none">Liquidation data is not available for this pair.</div>`; src.textContent = ""; }
    else if (t.fail){ tb.innerHTML = `<div class="lq-none">Liquidation data unavailable right now</div>`; src.textContent = srcLabel(coins); }
    else if (!t.ready){ if (sig !== "sk"){ sig = "sk"; tb.innerHTML = `<div class="lq-grid">${'<div class="lq-c lq-sk"><i class="sk"></i><i class="sk"></i><i class="sk"></i><i class="sk"></i></div>'.repeat(4)}</div>`; }
      src.textContent = coins.length > 1 ? `Loading OKX history… ${t.loaded} of ${t.of} coins` : "Loading OKX history…"; }
    else { const h = tableHtml(t, opt.scope); if (h !== sig){ sig = h; tb.innerHTML = h; } src.textContent = srcLabel(coins) + (coins.length > 1 ? ` · top ${t.loaded} coins` : ""); }
    const lst = liveList(coins.length > 1 ? null : coins, opt.n || 20), f = feedHtml(lst);
    ls2.textContent = liveSrc(coins).join(" + ");
    if (f !== fsig){ fsig = f; fd.innerHTML = t.fail && !lst.length ? "" : f; }
  };
  const off = on(paint), unw = watch(coins), tick = setInterval(paint, 15000); let dead = false;
  function stop(){ if (dead) return; dead = true; off(); unw(); clearInterval(tick); }
  paint(); return stop;
}
function openMarket(){
  let stop = null;
  U.sheet("Liquidations", `<div class="lq-sh"></div>`, el => { stop = panel(el.querySelector(".lq-sh"), TOP, {scope: "", n: 25}); }, () => { stop && stop(); });
}
function pair(p, box){
  const c = String(p && p.base || "").toUpperCase();
  if (!c || p.type !== "crypto"){ box.innerHTML = `<div class="lq-none">Liquidation data is not available for this pair.</div>`; return () => {}; }
  return panel(box, [c], {scope: c, n: 20});
}
/* summary for the Markets page cards: {st:"ok"|"load"|"fail", l, s, label} */
function market(){ const t = totals(TOP); return t.fail ? {st: "fail"} : !t.ready ? {st: "load"} : {st: "ok", l: t.win[24].l, s: t.win[24].s, label: "OKX · 24h"}; }
function coin(c){ const t = totals([c]); return t.none ? null : t; }
window.LIQ = {TOP, watch, on, totals, market, coin, live: liveList, srcLabel, openMarket, pair, panel, fmt, ws: wsOk};
})();
