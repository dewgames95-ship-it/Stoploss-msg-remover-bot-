/* ===== v6.8 Prediction market (Polymarket-style) — live Polymarket data, trading against the NovaTrade `predict` wallet =====
   Routes: #/predict (markets) · #/predict/m/<event slug|id>[/<market id>] (detail) · #/predict/book/<slug>/<market id> (order book)
           #/predict/portfolio · #/predict/profile   (#/predict/perps was removed in v6.8 → redirects to #/predict)
   Market data: Gamma (events/markets), CLOB (/book, /books, /prices-history), Data API v2 (trades, holders) and the CLOB market
   websocket — all public, CORS *, no key. Money moves only through API.call(...) (js/acct.js), so a server can take over later.

   ── Backend contract (same names become POST /api/<name> on the server) ──────────────────────────────────────────
   predict.order      {mid, eid, slug, q, title, img, end, outcome, oi, token, tokens:[yes,no], side:"buy"|"sell",
                       type:"market"|"limit", amount? (USDC, market buy), shares? (sell / limit), price? (0-1, limit),
                       levels?:[[price,size],...] (client quote of the book side it hits; the server uses its own book)}
                      → {order?:Order, fill?:{shares, avg, amount, fee}, position?:Position|null, balance}
   predict.fill       {id, price}                      resting limit order crossed by the live book → {fill, balance}
   predict.cancel     {id}                             → {ok:true, refund, balance}
   predict.sell       {token, shares, levels?}         market-sell (close) a position → same as predict.order sell
   predict.settle     {mid, prices:[p0,p1]}            market resolved (pays 1 per winning share) → {payout, settled, balance}
   predict.portfolio  {}                               → {positions, orders, history, balance}
   Shapes: Position {id, token, tokens, mid, eid, slug, q, title, img, end, outcome, oi, shares, locked, cost, avg, t, last}
           Order    {id, token, tokens, mid, slug, q, title, img, outcome, oi, side, price, shares, reserved, t}
           History  {id, kind:"buy"|"sell"|"limit"|"cancel"|"fill"|"won"|"lost"|"refund", q, title, outcome,
                     shares, price, amount, fee, pnl, slug, img, t}
   Data: localStorage ACCT.key("nt_predict") = {orders, positions, history, perps:[] (always empty, kept for the contract), pnl:[{t,v}], realized, vol, seeded, joined}
   Admin: U.store.s.admin.predict = {enabled, maxBet, feePct} (perpMaxLev is ignored: Perps removed). Admin panel reads window.PRED.data() / .stats(). */
(function(){
const {esc, ic, store, fmt, toast, bus} = U;
const GAMMA = "https://gamma-api.polymarket.com", CLOB = "https://clob.polymarket.com", DAPI = "https://data-api.polymarket.com/v2", WSS = "wss://ws-subscriptions-clob.polymarket.com/ws/market";
const W = "predict", PAGE = 12;
const KEY = () => window.ACCT ? ACCT.key("nt_predict") : "nt_predict";
const CKEY = "nt_predict_cache";
const cfg = () => { const a = Object.assign({enabled:true, maxBet:5000, feePct:0, perpMaxLev:10}, (store.s.admin || {}).predict || {}); a.maxBet = +a.maxBet || 5000; a.feePct = Math.max(0, +a.feePct || 0); a.perpMaxLev = Math.max(1, Math.min(100, +a.perpMaxLev || 10)); return a; };
const isDemo = () => !window.ACCT || ACCT.isDemo();
const modeLabel = () => isDemo() ? "Demo" : "Real";
const bal = () => store.wb(W);
const r2 = v => Math.round(v * 100) / 100, r4 = v => Math.round(v * 1e4) / 1e4;
const now = () => Date.now();

/* ---------- formatting (en-US, $ amounts, ¢ prices) ---------- */
const usd = (v, d = 2) => (v < 0 ? "-" : "") + "$" + fmt(Math.abs(v || 0), d);
const usdS = v => (v > 0.004 ? "+" : v < -0.004 ? "-" : "") + "$" + fmt(Math.abs(v || 0), 2);
const hUsd = v => { v = +v || 0; return v >= 1e6 ? "$" + (v / 1e6).toFixed(2) + "M" : v >= 100 ? "$" + fmt(v, 0) : "$" + fmt(v, 2); };
const cmp = v => { v = +v || 0; const a = Math.abs(v); return a >= 1e9 ? (v/1e9).toFixed(1) + "B" : a >= 1e6 ? (v/1e6).toFixed(1) + "M" : a >= 1e3 ? (v/1e3).toFixed(a >= 1e4 ? 0 : 1) + "K" : fmt(v, 0); };
const cents = p => { if (p == null || isNaN(p)) return "--"; const v = p * 100; if (v > 0 && v < .1) return "<0.1¢"; return (Math.abs(v - Math.round(v)) < 1e-6 ? String(Math.round(v)) : v.toFixed(1)) + "¢"; };
const chancePct = p => p == null || isNaN(p) ? "--" : p * 100 < 1 && p > 0 ? "<1%" : p * 100 > 99 && p < 1 ? ">99%" : Math.round(p * 100) + "%";
const shr = v => fmt(v, 2);
const dShort = iso => { const t = Date.parse(iso); return isNaN(t) ? "" : new Date(t).toLocaleDateString("en-US", {month:"short", day:"numeric", year:"numeric"}); };
const ago = t => { const d = (now() - t) / 1000; if (d < 60) return Math.max(1, Math.floor(d)) + "s ago"; if (d < 3600) return Math.floor(d/60) + "m ago"; if (d < 86400) return Math.floor(d/3600) + "h ago"; return Math.floor(d/86400) + "d ago"; };
const endsIn = iso => { const t = Date.parse(iso); if (isNaN(t)) return ""; const d = t - now(); if (d <= 0) return "Ended"; if (d < 3600e3) return Math.ceil(d/60e3) + "m left"; if (d < 86400e3) return Math.floor(d/3600e3) + "h left"; return dShort(iso); };
/* v7.6.4: live "Ending in 5d 7h 7m 7s" countdown (units that are zero are dropped from the left). ONE shared 1 s ticker for every [data-cd]
   element in the document; screens call `offs.push(cdAcquire())` on mount so it stops when the last one unmounts. */
const cdParts = iso => { const t = Date.parse(iso); if (isNaN(t)) return null; let s = Math.floor((t - now()) / 1000); if (s <= 0) return ""; const v = [Math.floor(s / 86400), Math.floor(s % 86400 / 3600), Math.floor(s % 3600 / 60), s % 60], L = ["d", "h", "m", "s"]; let i = 0; while (i < 3 && v[i] === 0) i++; return v.slice(i).map((x, k) => x + L[i + k]).join(" "); };
const cdTxt = (iso, pre = "Ending in ", ended = "Ended") => { const x = cdParts(iso); return x == null ? "" : x === "" ? ended : pre + x; };
const cdEl = (iso, pre = "Ending in ", ended = "Ended", cls = "") => `<span class="num pd-cd ${cls}" data-cd="${esc(iso)}" data-cdp="${esc(pre)}" data-cde="${esc(ended)}">${esc(cdTxt(iso, pre, ended))}</span>`;
let cdN = 0, cdT = 0;
function cdTick(){ if (document.hidden) return; document.querySelectorAll("[data-cd]").forEach(el => { const t = cdTxt(el.dataset.cd, el.dataset.cdp, el.dataset.cde); if (t && el.textContent !== t) el.textContent = t; }); }
function cdAcquire(){ cdN++; if (!cdT) cdT = setInterval(cdTick, 1000); let done = false; return () => { if (done) return; done = true; if (--cdN <= 0){ cdN = 0; clearInterval(cdT); cdT = 0; } }; }
window.PDCD = {txt: cdTxt, el: cdEl, acquire: cdAcquire};
/* v7.1: small countdown under the end date: "3d 7h 3m left" / "7h 3m left" / "12m left" (refreshed every minute) */
const leftTxt = iso => { const t = Date.parse(iso); if (isNaN(t)) return ""; let m = Math.ceil((t - now()) / 60e3); if (m <= 0) return "Ended"; const d = Math.floor(m / 1440), h = Math.floor(m % 1440 / 60), mm = m % 60; return (d ? d + "d " : "") + (d || h ? h + "h " : "") + mm + "m left"; };
const img = (src, cls = "pd-img", alt = "") => src ? `<img class="${cls}" src="${esc(src)}" alt="${esc(alt)}" loading="lazy" decoding="async" data-oe="vh">` : `<span class="${cls} pd-img-ph">${ic("target", 18)}</span>`;
const raf = fn => { let q = false; return () => { if (q) return; q = true; requestAnimationFrame(() => { q = false; fn(); }); }; };
const hap = (p = 8) => U.buzz && U.buzz(p);
const notif = (title, body, tone = "info") => { try { if (U.pushNotif) U.pushNotif("predict", title, body, tone); else store.notify && store.notify(title, body, tone); } catch {} };

/* ---------- comma-formatted numeric inputs (v6.9) ---------- */
const unc = v => String(v == null ? "" : v).replace(/,/g, "");
const cin = v => { v = unc(v); if (v === "") return ""; const k = v.indexOf("."), i = (k < 0 ? v : v.slice(0, k)).replace(/^0+(?=\d)/, ""), d = k < 0 ? null : v.slice(k + 1); return (i === "" ? "0" : i).replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (d != null ? "." + d : ""); };
function numInput(el, dec, onCh){
  if (!el) return;
  el.addEventListener("input", () => {
    const pos = el.selectionStart == null ? el.value.length : el.selectionStart, raw = el.value; let before = 0; for (let i = 0; i < pos; i++) if (/[\d.]/.test(raw[i])) before++;
    let v = raw.replace(/[^\d.]/g, ""); const dot = v.indexOf(".");
    if (dec <= 0) v = v.replace(/\./g, ""); else if (dot >= 0) v = v.slice(0, dot + 1) + v.slice(dot + 1).replace(/\./g, "").slice(0, dec);
    const out = cin(v); el.value = out;
    let c = 0, i = 0; while (i < out.length && c < before){ if (/[\d.]/.test(out[i])) c++; i++; }
    try { el.setSelectionRange(i, i); } catch {}
    onCh(unc(out));
  });
}

/* ---------- own overlay layer (confirm + help popups; never replaces the open sheet) ---------- */
function pdOverlay(cls, html){ const el = document.createElement("div"); el.className = "pd-ovl " + cls; el.innerHTML = html; document.body.appendChild(el); requestAnimationFrame(() => el.classList.add("show")); return el; }
function closeOvl(el){ if (!el) return; el.classList.remove("show"); setTimeout(() => el.remove(), 200); }
const closeAllOvl = () => document.querySelectorAll(".pd-ovl").forEach(e => e.remove());
/* confirmation with details; resolves true only on Confirm.
   v7.1: pass `live: () => ({rows, ok, px})` to keep the sheet in step with the market while it is open: the live price line, every row
   (price, profit / loss, ROI, you'll receive) and the confirm button text are re-computed on every price tick (and once a second as a fallback). */
function pdConfirm({title, sub = "", rows = [], ok = "Confirm", tone = "yes", live = null, pxLabel = "Live price", poll = null, help = null}){
  return new Promise(res => {
    const L0 = live ? live() : null; if (L0){ rows = L0.rows; ok = L0.ok || ok; }
    const rowHtml = ([k, v, c], i) => `<div class="${c || ""}" data-cr="${i}"><span>${k}</span><b class="num">${v}</b></div>`;
    const el = pdOverlay("pd-cfw", `<div class="pd-cf" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="pd-cf-h"><b>${esc(title)}</b><button type="button" data-x aria-label="Close">${ic("close", 18)}</button></div>${sub ? `<div class="pd-cf-sub">${sub}</div>` : ""}
      ${L0 && L0.px != null ? `<div class="pd-cf-live"><span><i class="pd-live"></i>${esc(pxLabel)}</span><b class="num" data-lpx>${L0.px}</b></div>` : ""}
      ${L0 && L0.entry != null ? `<div class="pd-cf-live pd-cf-ent"><span>Entry price</span><b class="num" data-lent>${L0.entry}</b></div>` : ""}
      <div class="pd-cf-rows">${rows.map(rowHtml).join("")}</div>
      <div class="pd-cf-btns"><button type="button" class="pd-cf-no" data-no>Cancel</button><button type="button" class="pd-cf-ok ${tone}" data-yes>${esc(ok)}</button></div></div>`);
    let done = false, tm = 0, tp = 0, off = null;
    const fin = v => { if (done) return; done = true; clearInterval(tm); clearInterval(tp); off && off(); closeOvl(el); res(v); };
    if (live){
      const set = (node, html) => { if (!node || node.innerHTML === html) return false; node.innerHTML = html; return true; };
      const upd = () => {
        if (done || !el.isConnected) return; let L; try { L = live(); } catch { return; } if (!L) return;
        const lp = el.querySelector("[data-lpx]"); if (lp && L.px != null){ const old = parseFloat(lp.textContent); if (set(lp, L.px)){ const nw = parseFloat(L.px); if (!isNaN(old) && !isNaN(nw) && old !== nw) flash(lp, nw > old); } }
        L.rows.forEach((r, i) => { const row = el.querySelector(`[data-cr="${i}"]`); if (!row) return; if (row.className !== (r[2] || "")) row.className = r[2] || ""; const b = row.querySelector("b"); set(b, r[1]); });
        const le = el.querySelector("[data-lent]"); if (le && L.entry != null) set(le, L.entry);
        const yb = el.querySelector("[data-yes]"); if (yb && L.ok && yb.textContent !== L.ok) yb.textContent = L.ok;
      };
      const f = () => upd(); pxListeners.add(f); off = () => pxListeners.delete(f); tm = setInterval(upd, 1000);
    }
    if (poll){ let busy = false; tp = setInterval(() => { if (busy || done || document.hidden) return; busy = true; Promise.resolve().then(poll).catch(() => {}).finally(() => { busy = false; }); }, 1000); }
    if (help) el.addEventListener("click", e => { if (e.target.closest("[data-hqc]")){ e.stopPropagation(); pdPop(help[0], help[1]); } });
    el.querySelector("[data-yes]").onclick = () => fin(true);
    el.querySelector("[data-no]").onclick = el.querySelector("[data-x]").onclick = () => fin(false);
    el.addEventListener("click", e => { if (e.target === el) fin(false); });
  });
}
/* small help popup: title, short text, optional graphic, X close */
function pdPop(title, html, onMount){
  const el = pdOverlay("pd-popw", `<div class="pd-pop" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="pd-pop-h"><b>${esc(title)}</b><button type="button" data-x aria-label="Close">${ic("close", 18)}</button></div><div class="pd-pop-b">${html}</div></div>`);
  const close = () => closeOvl(el);
  el.querySelector("[data-x]").onclick = close; el.addEventListener("click", e => { if (e.target === el) close(); });
  onMount && onMount(el, close); return el;
}
const qIcon = (s = 16) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="M9.2 9.3a2.9 2.9 0 0 1 5.6 1c0 1.9-2.8 2.3-2.8 4"/><circle cx="12" cy="17.6" r=".6" fill="currentColor"/></svg>`;

/* ---------- persistent data (per account mode) ---------- */
let D = null, svT = 0;
function data(){
  if (!D){
    let x = {}; try { x = JSON.parse(localStorage.getItem(KEY()) || "{}") || {}; } catch {}
    D = Object.assign({orders:[], positions:[], history:[], perps:[], pnl:[], realized:0, vol:0, seeded:false, joined:now()}, x);
    ["orders","positions","history","perps","pnl"].forEach(k => { if (!Array.isArray(D[k])) D[k] = []; });
  }
  return D;
}
function save(){ clearTimeout(svT); svT = setTimeout(saveNow, 120); }
function saveNow(){ clearTimeout(svT); try { localStorage.setItem(KEY(), JSON.stringify(D)); } catch {} }
const emit = () => bus.emit("predict");
function hist(h){ const d = data(); d.history.unshift(Object.assign({id: U.uid(), t: now()}, h)); if (d.history.length > 300) d.history.length = 300; }
function realize(p){ const d = data(); d.realized = r2((d.realized || 0) + p); d.pnl.push({t: now(), v: d.realized}); if (d.pnl.length > 500) d.pnl.splice(0, d.pnl.length - 500); }
const meta = r => ({mid: String(r.mid), eid: r.eid, slug: r.slug, q: r.q, title: r.title || "", img: r.img, end: r.end, outcome: r.outcome, oi: +r.oi || 0, token: r.token, tokens: r.tokens, outs: r.outs});

/* ---------- money (only through API.call, js/acct.js) ---------- */
async function debit(amount, reason){
  amount = r2(amount); if (!(amount > 0)) return;
  if (window.API) return API.call("wallet.debit", {wallet: W, amount, reason});
  if (bal() + 1e-9 < amount) throw new Error("Insufficient balance"); store.addWallet(W, -amount, reason);
}
async function credit(amount, reason){
  amount = r2(amount); if (!(amount > 0)) return;
  if (window.API) return API.call("wallet.credit", {wallet: W, amount, reason});
  store.addWallet(W, amount, reason);
}

/* ---------- live market state ---------- */
const EV = new Map();          // slug|id -> normalized event
const PX = {};                 // token -> {bid, ask, last, t}
const BOOK = {};               // token -> {b: Map(price->size), a: Map}
const TRADES = {};             // token -> [{p, s, side, t}]
const pxListeners = new Set(); // fn(token)
const tradeListeners = new Set();
const J = s => { try { return typeof s === "string" ? JSON.parse(s) : (s || []); } catch { return []; } };
function normM(m){
  const tokens = J(m.clobTokenIds).map(String), outs = J(m.outcomes), prices = J(m.outcomePrices).map(Number);
  return {id: String(m.id), q: m.question || "", gt: m.groupItemTitle || "", cid: m.conditionId, slug: m.slug, img: m.icon || m.image || "",
    tokens, outs: outs.length === 2 ? outs : ["Yes","No"], prices: prices.length === 2 ? prices : [.5,.5],
    bid: +m.bestBid || 0, ask: +m.bestAsk || 0, last: +m.lastTradePrice || 0, closed: !!m.closed, active: m.active !== false,
    accepting: m.acceptingOrders !== false, vol: +m.volumeNum || +m.volume || 0, vol24: +m.volume24hr || 0, chg: +m.oneDayPriceChange || 0,
    end: m.endDate || "", tick: +m.orderPriceMinTickSize || .01, desc: m.description || "", start: m.startDate || ""};
}
function normE(e){
  let ms = (e.markets || []).map(normM).filter(m => m.tokens.length === 2);
  const open = ms.filter(m => !m.closed && m.active);
  if (open.length) ms = open;
  ms.sort((a, b) => chance(b) - chance(a));
  return {id: String(e.id), slug: e.slug || String(e.id), title: e.title || (ms[0] && ms[0].q) || "", img: e.icon || e.image || (ms[0] && ms[0].img) || "",
    vol: +e.volume || ms.reduce((a, m) => a + (m.vol || 0), 0) || 0, vol24: +e.volume24hr || 0, liq: +e.liquidity || 0, end: e.endDate || (ms[0] && ms[0].end) || "", start: e.startDate || "",
    created: e.creationDate || e.createdAt || "", desc: e.description || (ms[0] && ms[0].desc) || "", res: e.resolutionSource || "",
    tags: (e.tags || []).map(t => t.slug).filter(Boolean).slice(0, 6), cc: e.commentCount != null ? +e.commentCount || 0 : null, closed: !!e.closed, markets: ms, full: !!e.description};
}
const slim = e => Object.assign({}, e, {desc: "", full: false, markets: e.markets.slice(0, 4).map(m => Object.assign({}, m, {desc: ""}))});
function remember(e){ const old = EV.get(e.slug); if (old && old.full && !e.full) return old; EV.set(e.slug, e); EV.set(e.id, e); return e; }
const mPx = m => PX[m.tokens[0]] || {};
function chance(m){
  const px = mPx(m), bid = px.bid ?? m.bid, ask = px.ask ?? m.ask, last = px.last ?? m.last;
  if (m.closed) return m.prices[0];
  if (bid > 0 && ask > 0 && ask - bid <= .1 + 1e-9) return (bid + ask) / 2;
  return last || m.prices[0] || 0;
}
/* best price to BUY outcome oi (its ask) / to SELL it (its bid) */
function buyPx(m, oi){ const L = levels(m, oi, "ask"); if (L.length) return L[0][0]; const px = mPx(m), bid = px.bid ?? m.bid, ask = px.ask ?? m.ask; return oi ? (bid > 0 ? r4(1 - bid) : m.prices[1]) : (ask > 0 ? ask : m.prices[0]); }
function sellPx(m, oi){ const L = levels(m, oi, "bid"); if (L.length) return L[0][0]; const px = mPx(m), bid = px.bid ?? m.bid, ask = px.ask ?? m.ask; return oi ? (ask > 0 ? r4(1 - ask) : m.prices[1]) : (bid > 0 ? bid : m.prices[0]); }
function outPx(m, oi){ const c = chance(m); return oi ? r4(1 - c) : c; }
function sideLv(B, side){ const src = side === "ask" ? B.a : B.b, out = []; src.forEach((s, p) => { if (s > 0) out.push([p, s]); }); return out.sort((x, y) => side === "ask" ? x[0] - y[0] : y[0] - x[0]); }
/* ask = ascending (best first), bid = descending; No-side derived from the Yes book when its own book is missing */
function levels(m, oi, side){
  const B = BOOK[m.tokens[oi]]; if (B){ const L = sideLv(B, side); if (L.length) return L; }
  const O = BOOK[m.tokens[1 - oi]]; if (O){ const L = sideLv(O, side === "ask" ? "bid" : "ask"); if (L.length) return L.map(([p, s]) => [r4(1 - p), s]); }
  return [];
}
function setBest(tk){ const B = BOOK[tk]; if (!B) return; const a = sideLv(B, "ask"), b = sideLv(B, "bid"), px = PX[tk] || (PX[tk] = {}); if (a.length) px.ask = a[0][0]; if (b.length) px.bid = b[0][0]; px.t = now(); }
function snap(tk, bids, asks){
  const B = BOOK[tk] = {b: new Map(), a: new Map(), t: now()};
  (bids || []).forEach(l => B.b.set(+l.price, +l.size)); (asks || []).forEach(l => B.a.set(+l.price, +l.size)); setBest(tk);
}
function notifyPx(tk){ pxListeners.forEach(f => { try { f(tk); } catch (e) { console.error(e); } }); checkOrders(tk); }
function handleWS(x){
  if (!x || typeof x !== "object") return;
  if (x.asset_id && Array.isArray(x.bids) && Array.isArray(x.asks)){ snap(x.asset_id, x.bids, x.asks); notifyPx(x.asset_id); return; }
  const ch = x.price_changes || (x.changes && x.asset_id ? x.changes.map(c => Object.assign({asset_id: x.asset_id}, c)) : null);
  if (ch){ const seen = new Set();
    ch.forEach(c => { const tk = c.asset_id, B = BOOK[tk];
      if (B){ const side = String(c.side).toUpperCase() === "BUY" ? B.b : B.a, p = +c.price, s = +c.size; if (s > 0) side.set(p, s); else side.delete(p); }
      const px = PX[tk] || (PX[tk] = {}); if (c.best_bid != null && +c.best_bid > 0) px.bid = +c.best_bid; if (c.best_ask != null && +c.best_ask > 0) px.ask = +c.best_ask;
      if (B && c.best_bid == null) setBest(tk); px.t = now(); seen.add(tk); });
    seen.forEach(notifyPx); return; }
  if (x.event_type === "last_trade_price" && x.asset_id){
    const px = PX[x.asset_id] || (PX[x.asset_id] = {}); px.last = +x.price;
    const tr = {p: +x.price, s: +x.size || 0, side: x.side, t: +x.timestamp > 1e12 ? +x.timestamp : now(), tk: x.asset_id};
    (TRADES[x.asset_id] ||= []).unshift(tr); if (TRADES[x.asset_id].length > 60) TRADES[x.asset_id].length = 60;
    tradeListeners.forEach(f => { try { f(tr); } catch {} }); notifyPx(x.asset_id);
  }
}
/* one socket per screen; returns close() */
let WSN = 0;   // open market sockets (drives the "Live" dot)
function openWS(assets){
  assets = [...new Set(assets.filter(Boolean))].slice(0, 120);
  let ws = null, alive = true, ping = 0, tries = 0, rt = 0, on = false;
  const mark = v => { if (v === on) return; on = v; WSN += v ? 1 : -1; };
  const connect = () => {
    if (!alive || !assets.length || typeof WebSocket === "undefined") return;
    try { ws = new WebSocket(WSS); } catch { return; }
    ws.onopen = () => { tries = 0; mark(true); try { ws.send(JSON.stringify({assets_ids: assets, type: "market"})); } catch {} clearInterval(ping); ping = setInterval(() => { try { ws.readyState === 1 && ws.send("PING"); } catch {} }, 10000); };
    ws.onmessage = e => { if (typeof e.data !== "string" || e.data[0] !== "{" && e.data[0] !== "[") return; let d; try { d = JSON.parse(e.data); } catch { return; } (Array.isArray(d) ? d : [d]).forEach(handleWS); };
    ws.onclose = () => { mark(false); clearInterval(ping); if (alive){ clearTimeout(rt); rt = setTimeout(connect, Math.min(20000, 1000 * 2 ** tries++)); } };
    ws.onerror = () => { try { ws.close(); } catch {} };
  };
  connect();
  return () => { alive = false; mark(false); clearInterval(ping); clearTimeout(rt); try { ws && ws.close(); } catch {} };
}

/* ---------- REST ---------- */
async function getJ(url, opt = {}, ms = 10000){
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), ms);
  try { const r = await fetch(url, Object.assign({signal: ac.signal}, opt)); if (!r.ok) throw new Error("HTTP " + r.status); return await r.json(); }
  finally { clearTimeout(t); }
}
async function loadBooks(tokens){
  tokens = [...new Set(tokens.filter(Boolean))]; if (!tokens.length) return;
  for (let i = 0; i < tokens.length; i += 40){
    const part = tokens.slice(i, i + 40);
    try {
      const r = await getJ(CLOB + "/books", {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(part.map(t => ({token_id: t})))}, 8000);
      (Array.isArray(r) ? r : []).forEach(b => { if (b && b.asset_id){ snap(b.asset_id, b.bids, b.asks); } });
    } catch {
      await Promise.all(part.map(t => getJ(`${CLOB}/book?token_id=${t}`, {}, 8000).then(b => snap(t, b.bids, b.asks)).catch(() => {})));
    }
    part.forEach(notifyPx);
  }
}
const CATS = [["hot","Hot",""],["live","Live",""],["end1h","Ending in 1h",""],["end24h","Ending in 24h",""],["new","New",""],["politics","Politics","politics"],["sports","Sports","sports"],["crypto","Crypto","crypto"],["economy","Economy","economy"],["tech","Tech","tech"],["culture","Culture","pop-culture"],["geopolitics","World","geopolitics"],["finance","Finance","finance"]];
const SORTS = [["vol","Volume"],["liq","Liquidity"],["end","Ending soon"],["new","Newest"],["trend","Trending"]];
const WINS = [[0,"Any time"],[1,"Within 1 hour"],[24,"Within 24 hours"],[168,"Within 7 days"],[720,"Within 30 days"]];
const DEFF = {sort: "trend", status: "open", win: 0};
const isoT = ms => new Date(ms).toISOString().replace(/\.\d+Z$/, "Z");
function listUrl(cat, offset, f = DEFF){
  const c = CATS.find(x => x[0] === cat) || CATS[0]; let sort = f.sort, win = f.win;
  if (cat === "end1h"){ win = 1; sort = "end"; } else if (cat === "end24h"){ win = 24; sort = "end"; } else if (cat === "new") sort = "new";
  const order = {vol: "volume", liq: "liquidity", end: "endDate", new: "startDate", trend: "volume24hr"}[sort] || "volume24hr", asc = sort === "end";
  const resolved = f.status === "resolved";
  let u = `${GAMMA}/events?limit=${PAGE}&offset=${offset}&` + (resolved ? "closed=true" : "active=true&closed=false&archived=false") + `&order=${order}&ascending=${asc}&exclude_tag_id=102127`;
  if (!resolved){ u += "&end_date_min=" + encodeURIComponent(isoT(now())); if (win) u += "&end_date_max=" + encodeURIComponent(isoT(now() + win * 3600e3)); }
  return u + (c[2] ? "&tag_slug=" + c[2] : "");
}
async function fetchEvent(key){
  key = String(key);
  let arr = /^\d+$/.test(key) ? [await getJ(`${GAMMA}/events/${key}`).catch(() => null)].filter(Boolean) : await getJ(`${GAMMA}/events?slug=${encodeURIComponent(key)}`);
  if (!arr.length){   // maybe a market slug
    const ms = await getJ(`${GAMMA}/markets?slug=${encodeURIComponent(key)}`).catch(() => []);
    const es = ms[0] && ms[0].events && ms[0].events[0]; if (es) arr = await getJ(`${GAMMA}/events?slug=${encodeURIComponent(es.slug)}`);
  }
  if (!arr.length) throw new Error("Market not found");
  const e = normE(arr[0]); e.full = true; EV.set(e.slug, e); EV.set(e.id, e); if (key !== e.slug) EV.set(key, e); return e;
}
const cache = {
  get(k){ try { return (JSON.parse(localStorage.getItem(CKEY) || "{}") || {})[k] || null; } catch { return null; } },
  set(k, v){ try { const all = JSON.parse(localStorage.getItem(CKEY) || "{}") || {}; all[k] = {t: now(), v}; const keys = Object.keys(all).sort((a, b) => all[b].t - all[a].t); keys.slice(8).forEach(x => delete all[x]); localStorage.setItem(CKEY, JSON.stringify(all)); } catch {} }
};

/* ---------- order matching (walk the book) ---------- */
function walkBuy(L, usdAmt, fb){
  let left = usdAmt, sh = 0, worst = 0;
  for (const [p, s] of L || []){ if (left <= 1e-9) break; if (!(p > 0 && p < 1)) continue; const take = Math.min(s, left / p); sh += take; left -= take * p; worst = p; }
  if (left > 1e-9){ const p = Math.min(.999, worst || fb || .5); sh += left / p; worst = p; }
  return {shares: sh, avg: sh ? usdAmt / sh : 0, worst};
}
function walkSell(L, shares, fb){
  let left = shares, got = 0, worst = 0;
  for (const [p, s] of L || []){ if (left <= 1e-9) break; if (!(p > 0)) continue; const take = Math.min(s, left); got += take * p; left -= take; worst = p; }
  if (left > 1e-9){ const p = Math.max(0, worst || (fb > 0 ? fb : 0)); got += left * p; worst = p; }   /* v8.1.1: no bids = live price, never a 50¢ guess */
  return {proceeds: got, avg: shares ? got / shares : 0, worst};
}
function addPos(r, shares, cost){
  const d = data(); let p = d.positions.find(x => x.token === r.token);
  if (!p){ p = Object.assign(meta(r), {id: r.token, shares: 0, locked: 0, cost: 0, avg: 0, t: now()}); d.positions.unshift(p); }
  p.shares = r4(p.shares + shares); p.cost = r4(p.cost + cost); p.avg = p.shares ? p.cost / p.shares : 0; p.last = p.avg; return p;
}
function reducePos(p, shares){
  const d = data(), basis = p.avg * shares;
  p.shares = r4(p.shares - shares); p.cost = r4(Math.max(0, p.cost - basis));
  if (p.shares < .005){ d.positions = d.positions.filter(x => x !== p); }
  return basis;
}

/* ---------- API handlers (local implementation of the backend contract) ---------- */
function reg(name, fn){ if (window.API) API.register(name, fn); }
async function order(r){
  const c = cfg(), d = data(), fee = c.feePct / 100;
  if (!c.enabled) throw new Error("Prediction market is under maintenance");
  if (r.side === "buy"){
    if (r.type === "market"){
      const amt = r2(+r.amount); if (!(amt >= 1)) throw new Error("Minimum order is $1");
      if (amt > c.maxBet) throw new Error(`Max per order is $${fmt(c.maxBet, 0)}`);
      if (amt > bal() + 1e-9) throw new Error("Insufficient balance");
      const f = r2(amt * fee), w = walkBuy(r.levels, amt - f, r.price);
      await debit(amt, "predict");
      const pos = addPos(r, w.shares, amt);
      hist(Object.assign(meta(r), {kind: "buy", shares: w.shares, price: w.avg, amount: amt, fee: f}));
      d.vol = r2((d.vol || 0) + amt); save(); emit();
      return {fill: {shares: w.shares, avg: w.avg, amount: amt, fee: f}, position: pos, balance: bal()};
    }
    const p = r4(+r.price), sh = r2(+r.shares);
    if (!(p >= .001 && p <= .999)) throw new Error("Limit price must be between 0.1¢ and 99.9¢");
    if (!(sh >= 1)) throw new Error("Order too small: increase the amount");
    const total = r2(p * sh * (1 + fee)); if (total < 1) throw new Error("Minimum order is $1");
    if (total > c.maxBet) throw new Error(`Max per order is $${fmt(c.maxBet, 0)}`);
    if (total > bal() + 1e-9) throw new Error("Insufficient balance");
    await debit(total, "predict");
    const o = Object.assign(meta(r), {id: U.uid(), side: "buy", price: p, shares: sh, reserved: total, t: now()});
    const ask = r.levels && r.levels[0] ? r.levels[0][0] : null;
    if (ask != null && ask <= p + 1e-9){   // marketable limit → fills now at the better price
      const cost = r2(ask * sh * (1 + fee)), pos = addPos(r, sh, cost), refund = r2(total - cost);
      if (refund > 0) await credit(refund, "predict");
      hist(Object.assign(meta(r), {kind: "buy", shares: sh, price: ask, amount: cost, fee: r2(ask * sh * fee)}));
      d.vol = r2((d.vol || 0) + cost); save(); emit();
      return {fill: {shares: sh, avg: ask, amount: cost, fee: r2(ask * sh * fee)}, position: pos, balance: bal()};
    }
    d.orders.unshift(o); hist(Object.assign(meta(r), {kind: "limit", side: "buy", shares: sh, price: p, amount: total})); save(); emit();
    return {order: o, balance: bal()};
  }
  /* sell */
  const pos = d.positions.find(x => x.token === r.token); if (!pos) throw new Error("You have no shares to sell");
  const free = r4(pos.shares - (pos.locked || 0)); let sh = r4(Math.min(+r.shares || 0, free));
  if (free - sh < .01) sh = free;   // never leave dust shares behind
  if (!(sh > 0)) throw new Error(free > 0 ? "Enter shares to sell" : "Shares are locked in open sell orders");
  if (r.type === "market"){
    const w = walkSell(r.levels, sh, r.price), gross = r2(w.proceeds), f = r2(gross * fee), net = r2(gross - f);
    const basis = reducePos(pos, sh), pnl = r2(net - basis);
    await credit(net, "predict"); realize(pnl);
    hist(Object.assign(meta(Object.assign({}, pos, r)), {kind: "sell", shares: sh, price: w.avg, amount: net, fee: f, pnl}));
    d.vol = r2((d.vol || 0) + gross); save(); emit();
    return {fill: {shares: sh, avg: w.avg, amount: net, fee: f, pnl}, position: d.positions.includes(pos) ? pos : null, balance: bal()};
  }
  const p = r4(+r.price); if (!(p >= .001 && p <= .999)) throw new Error("Limit price must be between 0.1¢ and 99.9¢");
  const bid = r.levels && r.levels[0] ? r.levels[0][0] : null;
  if (bid != null && bid >= p - 1e-9) return order(Object.assign({}, r, {type: "market", shares: sh, levels: [[bid, sh]]}));
  pos.locked = r4((pos.locked || 0) + sh);
  const o = Object.assign(meta(Object.assign({}, pos, r)), {id: U.uid(), side: "sell", price: p, shares: sh, reserved: 0, t: now()});
  d.orders.unshift(o); hist(Object.assign(meta(Object.assign({}, pos, r)), {kind: "limit", side: "sell", shares: sh, price: p, amount: r2(p * sh)})); save(); emit();
  return {order: o, balance: bal()};
}
reg("predict.order", order);
reg("predict.sell", r => { const pos = data().positions.find(x => x.token === r.token); if (!pos) throw new Error("No position"); return order(Object.assign(meta(pos), {side: "sell", type: "market", shares: r.shares, levels: r.levels, price: r.price})); });
reg("predict.fill", async ({id, price}) => {
  const d = data(), o = d.orders.find(x => x.id === id); if (!o) throw new Error("Order not found");
  const fee = cfg().feePct / 100; d.orders = d.orders.filter(x => x !== o);
  if (o.side === "buy"){
    addPos(o, o.shares, o.reserved); d.vol = r2((d.vol || 0) + o.reserved);
    hist(Object.assign(meta(o), {kind: "fill", side: "buy", shares: o.shares, price: o.price, amount: o.reserved}));
  } else {
    const pos = d.positions.find(x => x.token === o.token);
    const sh = pos ? Math.min(o.shares, pos.shares) : 0, gross = r2(o.price * sh), net = r2(gross * (1 - fee));
    let pnl = 0; if (pos){ pos.locked = r4(Math.max(0, (pos.locked || 0) - o.shares)); pnl = r2(net - reducePos(pos, sh)); }
    await credit(net, "predict"); realize(pnl); d.vol = r2((d.vol || 0) + gross);
    hist(Object.assign(meta(o), {kind: "fill", side: "sell", shares: sh, price: o.price, amount: net, pnl}));
  }
  save(); emit(); return {fill: {shares: o.shares, price: o.price, side: o.side}, balance: bal()};
});
reg("predict.cancel", async ({id}) => {
  const d = data(), o = d.orders.find(x => x.id === id); if (!o) throw new Error("Order not found");
  d.orders = d.orders.filter(x => x !== o); let refund = 0;
  if (o.side === "buy"){ refund = o.reserved; await credit(refund, "predict"); }
  else { const pos = d.positions.find(x => x.token === o.token); if (pos) pos.locked = r4(Math.max(0, (pos.locked || 0) - o.shares)); }
  hist(Object.assign(meta(o), {kind: "cancel", side: o.side, shares: o.shares, price: o.price, amount: refund})); save(); emit();
  return {ok: true, refund, balance: bal()};
});
reg("predict.settle", async ({mid, prices}) => {
  const d = data(); let payout = 0, n = 0;
  for (const o of d.orders.filter(x => x.mid === String(mid))){ d.orders = d.orders.filter(x => x !== o); if (o.side === "buy"){ await credit(o.reserved, "predict"); } }
  for (const p of d.positions.filter(x => x.mid === String(mid))){
    const won = +prices[p.oi] || 0, pay = r2(p.shares * won), pnl = r2(pay - p.cost);
    d.positions = d.positions.filter(x => x !== p); if (pay > 0) await credit(pay, "predict"); realize(pnl); payout += pay; n++;
    hist(Object.assign(meta(p), {kind: pay > 0 ? "won" : "lost", shares: p.shares, price: won, amount: pay, pnl}));
  }
  save(); emit(); return {payout, settled: n, balance: bal()};
});
reg("predict.portfolio", () => { const d = data(); return {positions: d.positions, orders: d.orders, history: d.history, perps: [], balance: bal()}; });

/* ---------- legacy perps (feature removed in v6.8): refund margin + unrealized PnL once, then drop them ---------- */
async function refundPerps(tries = 0){
  const d = data(); if (!d.perps.length) return;
  const markOf = sym => { const p = window.M && M.get(sym); return p && p.price > 0 ? p.price : null; };
  if (tries < 6 && d.perps.some(x => markOf(x.sym) == null)) return void setTimeout(() => refundPerps(tries + 1), 5000);   // wait for live prices (max ~30s)
  const list = d.perps.slice(); d.perps = []; let total = 0;
  for (const x of list){
    const m = markOf(x.sym), pnl = m ? (x.side === "long" ? 1 : -1) * (m - x.entry) * (x.qty || 0) - (x.fund || 0) : 0, pay = r2(Math.max(0, (+x.margin || 0) + pnl));
    total += pay; realize(r2(pay - (+x.margin || 0)));
    hist({kind: "refund", q: `${x.name || x.sym} perp (closed)`, title: "Margin + PnL returned", outcome: x.side, shares: x.qty || 0, price: m || x.entry || 0, amount: pay, pnl: r2(pay - (+x.margin || 0))});
  }
  saveNow();
  try { if (total > 0) await credit(total, "predict-perp-refund"); } catch {}
  emit(); if (total > 0) toast(`Perps closed: ${usd(total)} returned to your Prediction wallet`, "info", 3600);
}
setTimeout(() => { try { refundPerps(); } catch {} }, 4000);

/* ---------- background engine: limit fills, settlement ---------- */
const busy = new Set();
function checkOrders(tk){
  const d = D; if (!d || !d.orders.length) return;
  d.orders.forEach(o => {
    if (busy.has(o.id) || (tk && o.token !== tk && !(o.tokens || []).includes(tk))) return;
    const m = {tokens: o.tokens || [o.token], prices: [.5,.5]};
    if (!o.tokens || o.tokens.length < 2) return;
    const L = levels(m, o.oi, o.side === "buy" ? "ask" : "bid"); if (!L.length) return;
    const best = L[0][0], hit = o.side === "buy" ? best <= o.price + 1e-9 : best >= o.price - 1e-9;
    if (!hit) return;
    busy.add(o.id);
    API.call("predict.fill", {id: o.id, price: o.price}).then(() => {
      U.fx("open"); toast(`Limit order filled: ${o.side === "buy" ? "Bought" : "Sold"} ${shr(o.shares)} ${o.outcome} at ${cents(o.price)}`, "ok", 3200);
      notif("Limit order filled", `${o.side === "buy" ? "Bought" : "Sold"} ${shr(o.shares)} ${o.outcome} at ${cents(o.price)} · ${o.q}`, "ok");
    }).catch(() => {}).finally(() => busy.delete(o.id));
  });
}
let settling = false;
async function checkSettle(){
  const d = data(); if (settling) return; const mids = [...new Set(d.positions.map(p => p.mid).concat(d.orders.map(o => o.mid)))].filter(Boolean);
  if (!mids.length) return; settling = true;
  try {
    for (let i = 0; i < mids.length; i += 20){
      const ms = await getJ(`${GAMMA}/markets?closed=true&limit=20&` + mids.slice(i, i + 20).map(id => "id=" + id).join("&")).catch(() => []);
      for (const raw of ms || []){
        const m = normM(raw); if (!m.closed) continue;
        const pr = m.prices; if (!(pr.some(v => v >= .99) || pr.every(v => v === .5))) continue;   // resolved (1/0) or 50/50
        const before = d.positions.filter(p => p.mid === m.id);
        const r = await API.call("predict.settle", {mid: m.id, prices: pr});
        /* v7.6.5: positions opened by copy trading report through the copy notifications only (small popup, own on/off switch): no confetti */
        if (r.settled && !(before.length && before.every(p => p.cp))){
          const won = r.payout > 0; U.fx(won ? "win" : "loss"); if (won && U.confetti) U.confetti();
          toast(`Market resolved: ${String(before[0] ? before[0].q : m.q).slice(0, 60)} · ${won ? "You won " + usd(r.payout) : "Position expired at $0"}`, won ? "ok" : "info", 4200);
          notif(won ? "Prediction won" : "Prediction lost", `${before[0] ? before[0].q : m.q} · ${won ? "You won " + usd(r.payout) : "Position expired at $0"}`, won ? "ok" : "bad");
        }
      }
    }
  } finally { settling = false; }
}
let bgN = 0;
function bgLoop(){
  if (document.hidden) return; const d = data(); bgN++;
  if (d.orders.length && !curScreen) loadBooks(d.orders.flatMap(o => o.tokens || [o.token])).catch(() => {});
  if ((d.positions.length || d.orders.length) && bgN % 4 === 1) checkSettle().catch(() => {});
}
setTimeout(() => { try { bgLoop(); } catch {} setInterval(() => { try { bgLoop(); } catch {} }, 30000); }, 7000);

/* ---------- admin contract ---------- */
function posValue(p){ const px = p.tokens && p.tokens.length === 2 ? outPxTok(p) : null; return p.shares * (px ?? p.last ?? p.avg); }
function outPxTok(p){
  const B = BOOK[p.token]; let bid = null, ask = null;
  if (B){ const b = sideLv(B, "bid"), a = sideLv(B, "ask"); if (b.length) bid = b[0][0]; if (a.length) ask = a[0][0]; }
  else { const o = PX[p.tokens[1 - p.oi]], s = PX[p.token]; if (s && s.bid != null){ bid = s.bid; ask = s.ask; } else if (o && o.bid != null){ bid = o.ask ? r4(1 - o.ask) : null; ask = o.bid ? r4(1 - o.bid) : null; } }
  let v = null; if (bid != null && ask != null && ask - bid <= .1 + 1e-9) v = (bid + ask) / 2; else if (PX[p.token] && PX[p.token].last) v = PX[p.token].last; else if (bid != null) v = bid;
  if (v != null) p.last = v; return v;
}
function stats(){
  const d = data(), pv = d.positions.reduce((a, p) => a + posValue(p), 0), cost = d.positions.reduce((a, p) => a + p.cost, 0);
  const wins = d.history.filter(h => h.pnl > 0).map(h => h.pnl);
  return {mode: modeLabel().toLowerCase(), balance: bal(), positions: d.positions.length, positionsValue: r2(pv), unrealized: r2(pv - cost), openOrders: d.orders.length,
    orderReserved: r2(d.orders.reduce((a, o) => a + (o.reserved || 0), 0)), perps: 0, perpEquity: 0, volume: r2(d.vol || 0), realized: r2(d.realized || 0),
    trades: d.history.filter(h => /^(buy|sell|fill)$/.test(h.kind)).length, marketsTraded: new Set(d.history.filter(h => h.mid).map(h => h.mid)).size,
    biggestWin: wins.length ? Math.max(...wins) : 0, won: d.history.filter(h => h.kind === "won").length, lost: d.history.filter(h => h.kind === "lost").length, enabled: cfg().enabled};
}
window.PRED = {data: () => JSON.parse(JSON.stringify(data())), stats, cfg, settle: checkSettle, _data: data, _internal: {PX, BOOK, EV, levels, loadBooks, handleWS}};
let curScreen = null;

/* =====================================================================================================
   Live crypto rounds — Polymarket's real "Bitcoin/Ethereum Up or Down" 5-minute and 15-minute markets
   Gamma slug: <btc|eth>-updown-<5|15>m-<round start unix seconds>; resolves by Chainlink; chart reference from Binance spot.
   ===================================================================================================== */
const RA = [{k: "btc", n: "BTC", sym: "BTCUSDT", name: "Bitcoin"}, {k: "eth", n: "ETH", sym: "ETHUSDT", name: "Ethereum"}], RIV = [5, 15];
const rStart = (iv, t = now()) => Math.floor(t / 1000 / (iv * 60)) * iv * 60;
function roundOf(ev){ const x = /^(btc|eth)-updown-(5|15)m-(\d+)$/.exec(ev && ev.slug || ""); if (!x) return null; const a = RA.find(r => r.k === x[1]), iv = +x[2], t0 = +x[3]; return {a, iv, t0, t1: t0 + iv * 60, sym: a.sym}; }
const rTitle = r => `${r.a.n} Up or Down · ${r.iv}m`;
const mmss = ms => { const t = Math.max(0, Math.ceil(ms / 1000)), m = Math.floor(t / 60), s = t % 60; return String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0"); };
const clockET = sec => new Date(sec * 1000).toLocaleTimeString("en-US", {hour: "numeric", minute: "2-digit", timeZone: "America/New_York"});
const ROUNDS = {};
function loadRound(a, iv){
  const t0 = rStart(iv), key = a.k + iv, c = ROUNDS[key];
  if (c && c.t0 === t0) return c.p;
  const p = fetchEvent(`${a.k}-updown-${iv}m-${t0}`).then(e => { e.round = true; return e; });
  ROUNDS[key] = {t0, p}; p.catch(() => { if (ROUNDS[key] && ROUNDS[key].p === p) delete ROUNDS[key]; });
  return p;
}
const roundEnded = ev => { const r = roundOf(ev); return !!r && now() >= r.t1 * 1000; };
/* round start price: Binance 1-minute candle open at the round start (reference for the chart line) */
const SP = {};
async function priceAt(sym, t){
  const k = sym + t; if (SP[k] != null) return SP[k];
  const hosts = (window.CONFIG && CONFIG.BINANCE_REST) || ["https://data-api.binance.vision"];
  for (const h of hosts){
    try { const d = await getJ(`${h}/api/v3/klines?symbol=${sym}&interval=1m&startTime=${t * 1000}&limit=1`, {}, 6000); if (d && d[0] && +d[0][1] > 0 && Math.abs(d[0][0] - t * 1000) < 120e3){ SP[k] = +d[0][1]; return SP[k]; } } catch {}
  }
  return null;
}
const startPrice = r => priceAt(r.sym, r.t0);
/* 1-minute closes between the round start and end (for the result chart of a finished round) */
async function roundCloses(r){
  const hosts = (window.CONFIG && CONFIG.BINANCE_REST) || ["https://data-api.binance.vision"];
  for (const h of hosts){
    try { const d = await getJ(`${h}/api/v3/klines?symbol=${r.sym}&interval=1m&startTime=${r.t0 * 1000}&endTime=${r.t1 * 1000}&limit=${r.iv + 2}`, {}, 6000); if (d && d.length) return d.map(k => [Math.max(k[0], r.t0 * 1000), +k[4], +k[1]]); } catch {}
  }
  return [];
}
/* a round of a series at an exact start time (cached; a finished round never changes, an unresolved one is re-read after 15s) */
const RAT = {};
const roundSlug = (a, iv, t0) => `${a.k}-updown-${iv}m-${t0}`;
function loadRoundAt(a, iv, t0){
  const k = roundSlug(a, iv, t0); if (RAT[k]) return RAT[k];
  const p = fetchEvent(k).then(e => { e.round = true; if (!(e.markets[0] && e.markets[0].closed)) setTimeout(() => { if (RAT[k] === p) delete RAT[k]; }, 15000); return e; });
  RAT[k] = p; p.catch(() => { if (RAT[k] === p) delete RAT[k]; }); return p;
}
/* winning side of a resolved round: 0 = Up, 1 = Down, null = not resolved yet */
const winnerOf = ev => { const m = ev && ev.markets[0]; if (!m || !m.closed) return null; return m.prices[0] >= .99 ? 0 : m.prices[1] >= .99 ? 1 : null; };
/* chart of a finished round: price line between start and end, start price as a dashed line, end price as a dot */
function pastChartSvg(cl, sp, ep, r, W, fp){
  W = Math.max(260, Math.round(W)); const H = 210, L = 10, R = 10, T = 22, B = 24, t0 = r.t0 * 1000, t1 = r.t1 * 1000;
  const pts = [[t0, sp]].concat(cl.map(x => [Math.min(x[0] + 60e3, t1), x[1]])); if (ep != null) pts.push([t1, ep]);
  const vals = pts.map(p => p[1]).concat([sp]), lo0 = Math.min(...vals), hi0 = Math.max(...vals), pad = Math.max((hi0 - lo0) * .18, sp * 1e-5), lo = lo0 - pad, hi = hi0 + pad;
  const x = t => L + (t - t0) / (t1 - t0) * (W - L - R), y = v => T + (hi - v) / (hi - lo) * (H - T - B);
  const d = pts.map((p, i) => (i ? "L" : "M") + x(p[0]).toFixed(1) + " " + y(p[1]).toFixed(1)).join(" "), last = pts[pts.length - 1], up = ep == null || ep >= sp, col = up ? "up" : "down";
  const anchorR = x(last[0]) > W * .6;
  return `<svg class="pd-pcs" viewBox="0 0 ${W} ${H}" width="100%" height="${H}" role="img" aria-label="Price during the round: from ${fp(sp)} to ${ep != null ? fp(ep) : "unknown"}">
    <line class="pd-pc-s" x1="${L}" x2="${W - R}" y1="${y(sp).toFixed(1)}" y2="${y(sp).toFixed(1)}"/>
    <text class="pd-pc-t" x="${L + 2}" y="${(y(sp) - 6).toFixed(1)}">Start ${fp(sp)}</text>
    <path class="pd-pc-a ${col}" d="${d} L${x(last[0]).toFixed(1)} ${y(sp).toFixed(1)} L${x(t0).toFixed(1)} ${y(sp).toFixed(1)} Z"/>
    <path class="pd-pc-l ${col}" d="${d}"/>
    <circle class="pd-pc-d ${col}" cx="${x(last[0]).toFixed(1)}" cy="${y(last[1]).toFixed(1)}" r="4.5"/>
    ${ep != null ? `<text class="pd-pc-t" x="${anchorR ? W - R - 2 : x(last[0]) + 8}" y="${Math.max(T - 6, y(ep) - 9).toFixed(1)}" text-anchor="${anchorR ? "end" : "start"}">End ${fp(ep)}</text>` : ""}
    <text class="pd-pc-x" x="${L}" y="${H - 6}">${clockET(r.t0)}</text><text class="pd-pc-x" x="${W - R}" y="${H - 6}" text-anchor="end">${clockET(r.t1)} ET</text></svg>`;
}
/* time chips (past rounds, the live round, upcoming rounds) + series switch (asset and duration) */
function roundStripHtml(r){
  const live = rStart(r.iv), step = r.iv * 60, href = (a, iv, t) => `#/predict/m/${roundSlug(a, iv, t)}`;
  const chips = []; for (let k = -4; k <= 4; k++){ const t = live + k * step, kind = k < 0 ? "past" : k === 0 ? "live" : "next", on = t === r.t0;
    chips.push(`<a class="pd-rch ${kind}${on ? " on" : ""}" href="${href(r.a, r.iv, t)}" data-rc data-rt="${t}"${on ? ' aria-current="true"' : ""} aria-label="${clockET(t)} ET round, ${kind === "live" ? "live" : kind === "past" ? "finished" : "upcoming"}"><b class="num">${clockET(t)}</b><small data-rcs="${t}">${kind === "live" ? '<i class="pd-live"></i>Live' : kind === "past" ? "Ended" : "Upcoming"}</small></a>`); }
  return `<div class="pd-rs" id="pdRs" data-live="${live}"><div class="pd-rs-sw"><div class="pd-seg" role="group" aria-label="Asset">${RA.map(a => `<a data-rc href="${href(a, r.iv, rStart(r.iv))}" class="${a.k === r.a.k ? "on" : ""}">${a.n}</a>`).join("")}</div><div class="pd-seg" role="group" aria-label="Round length">${RIV.map(v => `<a data-rc href="${href(r.a, v, rStart(v))}" class="${v === r.iv ? "on" : ""}">${v}m</a>`).join("")}</div>${hiwBtn}</div>
    <div class="pd-rs-c" role="list" aria-label="Rounds">${chips.join("")}</div></div>`;
}
const livePx = sym => { const q = window.M && M.get(sym); return q && q.price > 0 ? q.price : null; };
/* faster settlement polling for rounds that just ended */
setInterval(() => { try {
  if (document.hidden || !D) return;
  if (D.positions.concat(D.orders).some(x => { const r = roundOf({slug: x.slug}); return r && now() > r.t1 * 1000 + 20e3; })) checkSettle().catch(() => {});
} catch {} }, 8000);

/* =====================================================================================================
   Quick guide (4 steps) + data-source info popup
   ===================================================================================================== */
/* v7.6.3 "How it works": mostly graphics (step strip, start/end chart, price = chance gauge, worked example) + short chips. kind "ud" = Up/Down rounds, "gen" = Yes/No markets */
const SV = (vb, label, b) => `<svg viewBox="${vb}" class="pd-hwg" role="img" aria-label="${esc(label)}">${b}</svg>`;
function hiwBody(kind){
  const fee = cfg().feePct, ud = kind === "ud", A = ud ? "Up" : "Yes", B = ud ? "Down" : "No";
  const steps = ud ? [["target", "Pick " + A + " or " + B, "Will the price end above where it started?"], ["pie", "Price = chance", "Cents show what traders expect."], ["wallet", "Get paid", "Winning shares pay $1 each."]]
    : [["target", "Pick " + A + " or " + B, "Choose the outcome you believe in."], ["pie", "Price = chance", "Cents show what traders expect."], ["wallet", "Get paid", "Winning shares pay $1 each."]];
  const chart = ud ? `<div class="pd-hx-card"><div class="pd-hx-h"><b>Start vs End</b><span>5m and 15m rounds</span></div>${SV("0 0 300 150", "Price chart with a start line and an end line: ending above the start means Up wins, below means Down wins",
    `<rect x="40" y="6" width="220" height="64" rx="6" class="hw-up"/><rect x="40" y="76" width="220" height="64" rx="6" class="hw-dn"/><line x1="40" y1="73" x2="260" y2="73" class="hw-st"/><line x1="40" y1="4" x2="40" y2="142" class="hw-vl"/><line x1="260" y1="4" x2="260" y2="142" class="hw-vl"/>
    <path d="M40 73C62 78 76 92 100 86S134 62 160 66S206 50 232 42S250 34 260 30" class="hw-ln"/><path d="M232 42C240 54 250 66 260 100" class="hw-ln hw-alt"/><circle cx="40" cy="73" r="4.5" class="hw-dot"/><circle cx="260" cy="30" r="5" class="hw-dot up"/><circle cx="260" cy="100" r="4.5" class="hw-dot dn"/>
    <text x="40" y="148" text-anchor="middle" class="hw-s">Start</text><text x="260" y="148" text-anchor="middle" class="hw-s">End</text>
    <text x="50" y="20" class="hw-t up">End above: UP wins</text><text x="50" y="132" class="hw-t down">End below: DOWN wins</text>`)}</div>`
    : `<div class="pd-hx-card"><div class="pd-hx-h"><b>One answer pays</b><span>Yes or No</span></div><div class="pd-hx-two"><div class="up"><i>${ic("check", 18, 2.6)}</i><b>Yes</b><small>pays $1</small></div><div class="down"><i>${ic("close", 18, 2.6)}</i><b>No</b><small>pays $1</small></div></div><p class="pd-hx-n">Only the answer that happens pays. The other is worth $0.</p></div>`;
  const gauge = `<div class="pd-hx-card"><div class="pd-hx-h"><b>Price = chance</b><span>1¢ to 99¢</span></div>${SV("0 0 300 84", "Gauge: a price of 47 cents means a 47 percent chance",
    `<rect x="10" y="40" width="280" height="14" rx="7" class="hw-gt"/><rect x="10" y="40" width="131.6" height="14" rx="7" class="hw-fup"/><path d="M141.6 24l-7-9h14z" class="hw-mk"/><rect x="118" y="2" width="47" height="18" rx="9" class="hw-fst"/><text x="141.6" y="15" text-anchor="middle" class="hw-w s">47¢</text><circle cx="141.6" cy="47" r="9" class="hw-knob"/>
    <text x="10" y="74" class="hw-s">0¢ · 0%</text><text x="290" y="74" text-anchor="end" class="hw-s">$1 · 100%</text><text x="150" y="74" text-anchor="middle" class="hw-t">47¢ = 47% chance</text>`)}
    <p class="pd-hx-n">${A} 47¢ + ${B} 53¢ = $1.00</p></div>`;
  const ex = `<div class="pd-hx-card pd-hx-ex"><div class="pd-hx-h"><b>Example</b><span>${ud ? "BTC Up or Down · 5m" : "Any Yes / No market"}</span></div>
    <div class="pd-hx-buy"><span>Buy <b class="num">$10</b> of <b class="up">${A}</b> at <b class="num">50¢</b></span><i>${ic("chevd", 14, 2.4)}</i><span><b class="num">20 shares</b> <small>($10 ÷ 50¢)</small></span></div>
    <div class="pd-hx-res"><div class="up"><small>${A} wins</small><b class="num">20 × $1 = $20</b><em class="num">+$10 profit</em></div><div class="down"><small>${B} wins</small><b class="num">$0</b><em class="num">-$10 loss</em></div></div>
    <div class="pd-hx-co"><i>${ic("history", 15, 2.2)}</i><span><b>Cash out early</b> Sell any time at the current bid and keep the difference.</span></div></div>`;
  const chips = [["clock", ud ? "A new round starts right after each one ends" : "Resolves when the event ends"], ["wallet", "Wins are paid into your Prediction wallet"], ["layers", "Limit orders: set your price, they fill when the market reaches it"], ["file", ud ? "Result follows the market's resolution source; chart is a Binance reference" : "Result follows the market's resolution source"], ...(fee > 0 ? [["info", `Fee ${fmt(fee, fee < 1 ? 2 : 1)}%, shown before you confirm`]] : []), ["target", "You can lose all you pay, so trade only what you can afford"]];
  return `<p class="pd-hw-lead">${ud ? "Will the price be <b>higher in 5 or 15 minutes</b> than it is now? Buy shares in your answer." : "Buy shares in the outcome you believe in."}</p>
    <ol class="pd-hx-steps">${steps.map(([i, t, d], n) => `<li><em>${n + 1}</em><i>${ic(i, 20, 2)}</i><b>${esc(t)}</b><small>${esc(d)}</small></li>`).join("")}</ol>
    ${chart}${gauge}${ex}
    <ul class="pd-hx-chips">${chips.map(([i, t]) => `<li><i>${ic(i, 13, 2.2)}</i><span>${esc(t)}</span></li>`).join("")}</ul>`;
}
function hiwPop(kind){ pdPop("How it works", hiwBody(kind), el => { const b = el.querySelector(".pd-pop"); if (b) b.classList.add("pd-hiw-pop"); }); }
const hiwBtn = `<button type="button" class="pd-hiw" data-hiw aria-haspopup="dialog">${ic("info", 16)}<span>How it works</span></button>`;
const tutHtml = () => `<div class="pd-hiw-r" id="pdTut">${hiwBtn}</div>`;
function infoPop(){
  pdPop("Where the data comes from", `<div class="pd-flow" aria-hidden="true"><span><b>Polymarket</b><small>markets &amp; order books</small></span><i>&rarr;</i><span class="on"><b>NovaTrade</b><small>live feed</small></span><i>&rarr;</i><span><b>You</b><small>${WSN > 0 ? "live now" : "connecting"}</small></span></div>
    <ul class="pd-info">
      <li><b>Markets and volume</b> come from the Polymarket Gamma API.</li>
      <li><b>Prices</b> are live order-book midpoints (between the best bid and best ask) from the Polymarket CLOB. Order books load first, then every change is pushed over a WebSocket in real time.</li>
      <li><b>Your fills</b> walk the live order book: best asks first when you buy, best bids first when you sell.</li>
      <li><b>BTC and ETH Up or Down</b> rounds are Polymarket's real 5-minute and 15-minute markets. The chart uses Binance spot prices.</li>
      <li><b>Settlement</b> follows each market's Polymarket resolution source. Winning shares pay $1, losing shares $0, credited to your Prediction wallet automatically.</li>
    </ul>`);
}

/* =====================================================================================================
   UI building blocks
   ===================================================================================================== */
const STRIP = `<div class="tabs pd-strip" style="gap:20px;margin:0 -16px;padding:4px 16px 0;border:0"><a class="tab" href="#/futures/BTCUSDT" style="font-size:17px">USDⓈ-M</a><a class="tab" href="#/spot/BTCUSDT" style="font-size:17px">Spot</a><a class="tab" href="#/trade/BTCUSDT" style="font-size:17px">Up / Down</a><button class="tab tab-hot on" style="font-size:17px">Prediction</button><a class="tab tab-hot" href="#/racer" style="font-size:17px">Money Game</a><a class="tab" href="#/options" style="font-size:17px">Options</a><a class="tab" href="#/copy" style="font-size:17px">AI Copy Trading</a></div>`;
const SUB = [["", "Markets"], ["leaderboard", "Leaderboard"], ["copy", "Copy"], ["portfolio", "Portfolio"], ["profile", "Profile"]];
const subnav = on => `<nav class="pd-sub" aria-label="Prediction sections">${SUB.map(([k, l]) => `<a href="#/predict${k ? "/" + k : ""}" class="${on === k ? "on" : ""}" ${on === k ? 'aria-current="page"' : ""}>${l}</a>`).join("")}</nav>`;
const balBar = () => `<div class="pd-bal"><div class="pd-bal-l"><span class="pd-bal-k">Prediction balance<span class="pd-lv" data-lv><i></i>Live</span>${UI.feeBadge("predict")}</span><b class="num" data-pd-bal>${usd(bal())}</b></div>
  <button class="pd-bell" data-pdnotif type="button" aria-label="Notifications">${ic("bell", 18, 2)}<i class="pd-bell-d" data-pdnd hidden></i></button>
  <button class="pd-mode ${isDemo() ? "demo" : "real"}" data-acct type="button" aria-label="Account: ${modeLabel()}. Tap to switch">${modeLabel()}${ic("chevd", 12, 2.4)}</button>
  <button class="pd-xf" data-pd-xf type="button" aria-label="Transfer to Prediction wallet">${ic("plus", 18, 2.4)}</button></div>`;
const backHead = (title, right = "") => `<header class="pd-head"><button class="pd-ib" data-back aria-label="Go back">${ic("back", 22)}</button><h1>${esc(title)}</h1>${right || '<span class="pd-ib"></span>'}</header>`;
function bindCommon(root, offs){
  /* v6.9: leaving Prediction (tab strip / bottom nav / back) asks first; moving between Prediction screens does not */
  if (window.App && App.guardNav){
    App.guardNav("Prediction"); const ask = window.NAV_GUARD;
    const g = (to, from) => /^#\/predict/.test(to || "") || !orderPending() ? true : ask(to, from);   // v7.2: only ask while an order is being placed
    window.NAV_GUARD = g; offs.push(() => { if (window.NAV_GUARD === g) window.NAV_GUARD = null; });
  }
  root.querySelectorAll("[data-acct]").forEach(b => b.onclick = e => { e.stopPropagation(); if (window.ACCT) ACCT.sheet(); else toast("Demo account", "info"); });
  root.addEventListener("click", e => { if (e.target.closest("[data-pd-xf]")){ hap(10); UI.transferSheet({to: W}); } if (e.target.closest("[data-pdnotif]")){ hap(6); try { window.PDX && PDX.openNotif && PDX.openNotif(); } catch (er) { console.error(er); } } const hw = e.target.closest("[data-hiw]"); if (hw){ hap(6); hiwPop(hw.closest(".pd-rs") ? "ud" : "gen"); } });
  const upd = () => root.querySelectorAll("[data-pd-bal]").forEach(b => b.textContent = usd(bal()));
  offs.push(bus.on("balance", upd)); upd();
  const lv = () => root.querySelectorAll("[data-lv]").forEach(b => b.classList.toggle("off", WSN <= 0)); lv();
  const nd = () => { let n = 0; try { n = window.PDX && PDX.unread ? +PDX.unread() || 0 : 0; } catch {} root.querySelectorAll("[data-pdnd]").forEach(d => { d.hidden = !(n > 0); }); }; nd();
  const lvT = setInterval(() => { lv(); nd(); }, 2000); offs.push(() => clearInterval(lvT));
}
function seed(){
  const d = data(); if (d.seeded) return; d.seeded = true;
  if (isDemo() && bal() <= 0){
    const amt = Math.min(1000, Math.floor(store.wb("spot") * 100) / 100);
    if (amt > 0 && !store.transfer("spot", W, amt)) setTimeout(() => toast(`Prediction wallet funded: ${fmt(amt, 2)} USDT moved from Spot`, "ok", 3400), 500);
  }
  saveNow();
}
const maint = () => `<div class="pd-maint">${ic("gear", 40, 1.4)}<b>Prediction market is under maintenance</b><span>Trading is paused by the admin. Your positions and balance are safe. Please check back soon.</span><a class="btn btn-ghost" href="#/home">Back to Home</a></div>`;
const gcol = c => c >= .5 ? "var(--up)" : c >= .2 ? "var(--warn)" : "var(--down)";
const gauge = (c, mid) => `<div class="pd-gauge" data-g="${mid}"><svg viewBox="0 0 60 34" aria-hidden="true"><path d="M5 31A25 25 0 0 1 55 31" class="pd-g-bg"/><path d="M5 31A25 25 0 0 1 55 31" class="pd-g-fg" pathLength="100" stroke-dasharray="100" stroke-dashoffset="${(100 - c * 100).toFixed(1)}" style="stroke:${gcol(c)}"/></svg><b class="num" data-ch="${mid}">${chancePct(c)}</b><small>chance</small></div>`;
function flash(el, up){ if (!el) return; el.classList.remove("pd-fu", "pd-fd"); void el.offsetWidth; el.classList.add(up ? "pd-fu" : "pd-fd"); }
function setTxt(el, txt){ if (!el || el.textContent === txt) return false; const old = parseFloat(el.textContent); el.textContent = txt; const nw = parseFloat(txt); if (!isNaN(old) && !isNaN(nw) && old !== nw) flash(el, nw > old); return true; }
const setTxt2 = (el, t) => { if (el && el.textContent !== t) el.textContent = t; };
const short = s => String(s || "").length > 14 ? String(s).slice(0, 13) + "…" : String(s || "");
const reqMeta = (ev, m, oi) => ({mid: m.id, eid: ev.id, slug: ev.slug, q: m.q || ev.title, title: ev.markets.length > 1 ? (m.gt || m.q) : "", img: m.img || ev.img, end: m.end || ev.end, outcome: m.outs[oi], oi, token: m.tokens[oi], tokens: m.tokens, outs: m.outs});
const findPos = tk => data().positions.find(p => p.token === tk);
const z0 = v => Math.abs(v) < .005 ? 0 : v;
const pctN = (v, cost) => { const x = cost ? v / cost * 100 : 0; return fmt(Math.abs(x) < .05 ? 0 : x, 1); };
/* invested vs current value, live */
function posGrid(p){
  const v = posValue(p), pnl = z0(v - p.cost), cur = p.shares ? v / p.shares : 0;
  return `<div class="pd-pg"><div><span>Invested</span><b class="num">${usd(p.cost)}</b></div><div><span>Current value</span><b class="num" data-pv>${usd(v)}</b></div><div><span>PnL</span><b class="num ${pnl >= 0 ? "up" : "down"}" data-pp>${usdS(pnl)}<small>${pctN(pnl, p.cost)}%</small></b></div><div><span>Now</span><b class="num" data-pc>${cents(cur)}</b></div></div>`;
}
function posGridTick(r, p){
  const v = posValue(p), pnl = z0(v - p.cost);
  setTxt(r.querySelector("[data-pv]"), usd(v)); setTxt(r.querySelector("[data-pc]"), cents(p.shares ? v / p.shares : 0));
  const e = r.querySelector("[data-pp]"); if (e){ e.innerHTML = `${usdS(pnl)}<small>${pctN(pnl, p.cost)}%</small>`; e.className = "num " + (pnl >= 0 ? "up" : "down"); }
}
const posBtns = p => `<button type="button" class="pd-cash" data-cash="${p.token}">Cashout</button><button type="button" class="pd-sell" data-sellp="${p.token}">Sell</button>`;

/* ---------- SVG line chart with touch crosshair ---------- */
const COLS = ["var(--brand)", "#F59E0B", "#20B26C", "#A855F7"];
function drawChart(box, series, o = {}){
  if (!box) return;
  const W0 = Math.max(240, box.clientWidth || 340), H = o.h || 190, pr = o.padR ?? 42, pt = 12, pb = 22;
  series = series.filter(s => s.pts && s.pts.length);
  const all = series.flatMap(s => s.pts);
  if (all.length < 2){ box.innerHTML = `<div class="pd-ch-empty" style="height:${H}px">${esc(o.empty || "No price history yet")}</div>`; box._pd = null; return; }
  const t0 = o.t0 != null ? o.t0 : Math.min(...all.map(p => p[0])), t1 = o.t1 != null ? o.t1 : Math.max(...all.map(p => p[0]));
  let v0 = Math.min(...all.map(p => p[1])), v1 = Math.max(...all.map(p => p[1]));
  if (o.pct){ const pad = Math.max(.02, (v1 - v0) * .18); v0 = Math.max(0, v0 - pad); v1 = Math.min(1, v1 + pad); }
  else { const pad = Math.max(Math.abs(v1) * .02, (v1 - v0) * .15, 1e-6); v0 -= pad; v1 += pad; if (o.zero){ v0 = Math.min(v0, 0); v1 = Math.max(v1, 0); } }
  const X = t => (t - t0) / (t1 - t0 || 1) * (W0 - pr), Y = v => pt + (v1 - v) / (v1 - v0 || 1) * (H - pt - pb);
  const fmtV = o.fmt || (v => Math.round(v * 100) + "%");
  let g = ""; for (let i = 0; i <= 3; i++){ const v = v0 + (v1 - v0) * i / 3, y = Y(v).toFixed(1); g += `<line x1="0" x2="${W0 - pr + 4}" y1="${y}" y2="${y}" class="pd-ch-g"/><text x="${W0 - 2}" y="${(+y + 4).toFixed(1)}" text-anchor="end" class="pd-ch-t">${esc(fmtV(v))}</text>`; }
  const span = (t1 - t0) / 1000, tf = t => { const d = new Date(t); return span < 600 ? d.toLocaleTimeString("en-US", {hour: "numeric", minute: "2-digit", second: "2-digit"}) : span < 2 * 86400 ? d.toLocaleTimeString("en-US", {hour: "numeric", minute: "2-digit"}) : span < 400 * 86400 ? d.toLocaleDateString("en-US", {month: "short", day: "numeric"}) : d.toLocaleDateString("en-US", {month: "short", year: "2-digit"}); };
  if (o.ticks) o.ticks.forEach(([t, l, an]) => { g += `<text x="${(an === "end" ? W0 - pr : X(t)).toFixed(1)}" y="${H - 5}" text-anchor="${an || "middle"}" class="pd-ch-t">${esc(l)}</text>`; });
  else for (let i = 0; i < 3; i++){ const t = t0 + (t1 - t0) * (i * 2 + 1) / 6; g += `<text x="${X(t).toFixed(1)}" y="${H - 5}" text-anchor="middle" class="pd-ch-t">${esc(tf(t))}</text>`; }
  if (o.ref != null && o.ref > v0 && o.ref < v1) g += `<line x1="0" x2="${W0 - pr + 4}" y1="${Y(o.ref).toFixed(1)}" y2="${Y(o.ref).toFixed(1)}" class="pd-ch-ref"/>`;
  if (o.end) g += `<line x1="${(W0 - pr).toFixed(1)}" x2="${(W0 - pr).toFixed(1)}" y1="${pt}" y2="${H - pb}" class="pd-ch-end"/>`;
  let paths = "", dots = "", defs = "";
  series.forEach((s, i) => {
    const col = s.color || COLS[i % COLS.length], d = s.pts.map((p, j) => (j ? "L" : "M") + X(p[0]).toFixed(1) + " " + Y(p[1]).toFixed(1)).join("");
    if (series.length === 1 && o.area !== false){ const id = "pdg" + U.uid(); defs += `<linearGradient id="${id}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${col}" stop-opacity=".22"/><stop offset="1" stop-color="${col}" stop-opacity="0"/></linearGradient>`;
      const l = s.pts[s.pts.length - 1]; paths += `<path d="${d}L${X(l[0]).toFixed(1)} ${H - pb}L${X(s.pts[0][0]).toFixed(1)} ${H - pb}Z" fill="url(#${id})"/>`; }
    paths += `<path d="${d}" fill="none" stroke="${col}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
    const l = s.pts[s.pts.length - 1]; dots += `<circle cx="${X(l[0]).toFixed(1)}" cy="${Y(l[1]).toFixed(1)}" r="7" fill="${col}" class="pd-ch-pulse"/><circle cx="${X(l[0]).toFixed(1)}" cy="${Y(l[1]).toFixed(1)}" r="3.5" fill="${col}"/>`;
  });
  box.innerHTML = `<svg class="pd-ch-svg" viewBox="0 0 ${W0} ${H}" width="${W0}" height="${H}" role="img" aria-label="${esc(o.label || "Price chart")}"><defs>${defs}</defs>${g}${paths}${dots}<g class="pd-ch-x" style="display:none"><line y1="${pt}" y2="${H - pb}" class="pd-ch-xl"/></g></svg><div class="pd-ch-tip" style="display:none"></div>`;
  const svg = box.firstChild, xg = svg.querySelector(".pd-ch-x"), tip = box.querySelector(".pd-ch-tip");
  let lastIdx = -1, lastBuzz = 0, hideT = 0, down = false;
  const tick = () => { try { if (U.store && U.store.s && U.store.s.settings && U.store.s.settings.haptic === false) return; if (navigator.vibrate && !document.hidden) navigator.vibrate(4); } catch {} };
  const near = (pts, t) => { let lo = 0, hi = pts.length - 1; while (hi - lo > 1){ const mid = (lo + hi) >> 1; if (pts[mid][0] < t) lo = mid; else hi = mid; } return Math.abs(pts[lo][0] - t) < Math.abs(pts[hi][0] - t) ? pts[lo] : pts[hi]; };
  const move = e => {
    const r = svg.getBoundingClientRect(), x = Math.max(0, Math.min(W0 - pr, (e.clientX - r.left) * W0 / r.width)), t = t0 + x / (W0 - pr) * (t1 - t0);
    const pts = series.map(s => near(s.pts, t)), xx = X(pts[0][0]);
    xg.style.display = ""; xg.querySelector("line").setAttribute("x1", xx); xg.querySelector("line").setAttribute("x2", xx);
    xg.querySelectorAll("circle").forEach(c => c.remove());
    pts.forEach((p, i) => { const c = document.createElementNS("http://www.w3.org/2000/svg", "circle"); c.setAttribute("cx", X(p[0])); c.setAttribute("cy", Y(p[1])); c.setAttribute("r", 4.5); c.setAttribute("fill", series[i].color || COLS[i % COLS.length]); c.setAttribute("class", "pd-ch-hd"); xg.appendChild(c); });
    tip.style.display = ""; tip.innerHTML = `<small>${esc(U.dateStr(pts[0][0]))}</small>` + pts.map((p, i) => `<span><i style="background:${series[i].color || COLS[i % COLS.length]}"></i>${series.length > 1 ? esc(short(series[i].name)) + " " : ""}<b class="num">${esc(fmtV(p[1]))}</b></span>`).join("");
    const px = xx / W0 * r.width; tip.style.left = Math.max(4, Math.min(r.width - tip.offsetWidth - 4, px - tip.offsetWidth / 2)) + "px";
    const idx = series[0].pts.indexOf(pts[0]); if (idx !== lastIdx){ lastIdx = idx; if (now() - lastBuzz > 45){ lastBuzz = now(); tick(); } }
  };
  const leave = () => { clearTimeout(hideT); xg.style.display = "none"; tip.style.display = "none"; lastIdx = -1; };
  const onMove = e => { if (e.pointerType === "mouse" || down) move(e); };
  const onDown = e => { down = true; clearTimeout(hideT); move(e); };
  const onEnd = e => { down = false; clearTimeout(hideT); if (e.pointerType !== "mouse") hideT = setTimeout(leave, 2500); };
  svg.style.touchAction = "pan-y";
  svg.addEventListener("pointermove", onMove); svg.addEventListener("pointerdown", onDown); svg.addEventListener("pointerup", onEnd); svg.addEventListener("pointercancel", onEnd);
  svg.addEventListener("pointerleave", e => { if (e.pointerType === "mouse"){ down = false; leave(); } });
  box._pd = {series, o};
}

/* ---------- Trade panel (detail page + quick sheet) — v6.9: cards, $ or shares, % chips, confirmation ---------- */
function walkBuySh(L, shares, fb){
  let left = shares, cost = 0, worst = 0;
  for (const [p, s] of L || []){ if (left <= 1e-9) break; if (!(p > 0 && p < 1)) continue; const take = Math.min(s, left); cost += take * p; left -= take; worst = p; }
  if (left > 1e-9){ const p = Math.min(.999, worst || fb || .5); cost += left * p; }
  return {cost, avg: shares ? cost / shares : 0};
}
function sharesForProceeds(L, target, fb, cap){
  let left = target, sh = 0;
  for (const [p, s] of L || []){ if (left <= 1e-9 || sh >= cap) break; if (!(p > 0)) continue; const take = Math.min(s, left / p, cap - sh); sh += take; left -= take * p; }
  if (left > 1e-9 && sh < cap) sh = Math.min(cap, sh + left / Math.max(.001, fb || .5));
  return sh;
}
const fl2 = v => Math.floor((v + 1e-9) * 100) / 100;
/* v7.2: an order is "in progress" while a trade panel in an open sheet/page has an amount typed or a request in flight */
const PANELS = new Set();
const orderPending = () => { let on = busy.size > 0; PANELS.forEach(p => { if (!p.host || !p.host.isConnected) PANELS.delete(p); else if (p.pending()) on = true; }); return on; };
function tradePanel(host, st, opts = {}){
  const uid = "t" + U.uid().slice(0, 6); let busyGo = false;
  if (!st.unit) st.unit = "usd";
  const P = {st, render, tick, host, pending: () => busyGo || (+st.amt || 0) > 0 || (+st.sh || 0) > 0};
  PANELS.add(P);
  const q = s => host.querySelector(s);
  const px = i => st.side === "buy" ? buyPx(st.m, i) : sellPx(st.m, i);
  const posNow = () => findPos(st.m.tokens[st.oi]);
  const freeSh = () => { const p = posNow(); return p ? r4(p.shares - (p.locked || 0)) : 0; };
  const feeR = () => cfg().feePct / 100;
  /* what the user typed → {sh, usd, avg}; usd = total cost (buy) or net proceeds (sell) */
  function quote(){
    const {m, oi, side, type, unit} = st, f = feeR(), a = +st.amt || 0, s0 = +st.sh || 0;
    if (type === "limit"){
      const p = (+st.lp || 0) / 100; if (!(p > 0)) return {sh: 0, usd: 0, avg: 0};
      if (side === "buy"){ const sh = unit === "sh" ? s0 : fl2(a / (p * (1 + f))); return {sh, usd: p * sh * (1 + f), avg: p}; }
      const sh = Math.min(st.exact || (unit === "sh" ? s0 : fl2(a / (p * (1 - f)))), freeSh()); return {sh, usd: p * sh * (1 - f), avg: p};
    }
    if (side === "buy"){
      const L = levels(m, oi, "ask"), fb = buyPx(m, oi);
      if (unit === "usd"){ const w = walkBuy(L, a * (1 - f), fb); return {sh: a ? w.shares : 0, usd: a, avg: a ? w.avg : fb}; }
      const w = walkBuySh(L, s0, fb); return {sh: s0, usd: s0 ? w.cost / (1 - f) : 0, avg: s0 ? w.avg : fb};
    }
    const L = levels(m, oi, "bid"), fb = sellPx(m, oi), free = freeSh();
    let sh = st.exact ? Math.min(st.exact, free) : unit === "sh" ? Math.min(s0, free) : Math.min(sharesForProceeds(L, a / (1 - f), fb, free), free);
    if (free - sh < .01) sh = free && sh > 0 ? free : sh;
    const w = walkSell(L, sh, fb); return {sh, usd: sh ? w.proceeds * (1 - f) : 0, avg: sh ? w.avg : fb};
  }
  function render(){
    if (opts.simple){ st.type = "market"; st.side = "buy"; }   /* v8.1.1: outcome comes from the Buy Up / Buy Down bar, market order only */
    const {ev, m, oi, side, type, unit} = st, multi = ev.markets.length > 1, closed = m.closed || !m.accepting || roundEnded(ev);
    const pos = posNow();
    if (st.lp == null) st.lp = Math.round(Math.min(99, Math.max(1, outPx(m, oi) * 100)));
    const inp = unit === "sh"
      ? `<div class="pd-amt big"><input id="${uid}a" data-ssh ${type === "limit" ? "data-lsh " : ""}inputmode="decimal" size="1" placeholder="0" value="${esc(cin(st.sh))}" autocomplete="off" aria-label="Shares"></div>`
      : `<div class="pd-amt big"><span>$</span><input id="${uid}a" data-amt inputmode="decimal" size="1" placeholder="0" value="${esc(cin(st.amt))}" autocomplete="off" aria-label="Amount in dollars"></div>`;
    const slideMax = side === "buy" ? Math.min(bal(), cfg().maxBet) : freeSh(), slideOff = !(slideMax > 0);
    const slide = `<div class="pd-slw${slideOff ? " off" : ""}"><div class="pd-slh"><span data-slp>0% of ${side === "buy" ? "balance" : "position"}</span><b class="num" data-slv>${unit === "sh" && side === "buy" ? "0 shares" : usd(0)}</b></div>
      <input type="range" class="pd-slider" data-slide min="0" max="100" step="1" value="0" ${slideOff ? "disabled" : ""} aria-label="${side === "buy" ? "Amount as a percentage of your balance" : "Shares to sell as a percentage of your position"}">
      <div class="pd-slt" aria-hidden="true"><span>0%</span><span>25%</span><span>50%</span><span>75%</span><span>100%</span></div><small class="pd-slhint">${side === "buy" ? "Add funds to your Prediction wallet to use the slider, or type an amount." : "You have nothing to sell here."}</small></div>`;
    const lpf = type === "limit" ? `<div class="pd-field"><label for="${uid}p">Limit price</label><div class="pd-step"><button type="button" data-lp="-1" aria-label="Lower price">${ic("minus", 16, 2.4)}</button><div class="pd-amt pd-cents"><input id="${uid}p" data-lpv inputmode="decimal" size="1" value="${esc(String(st.lp))}" autocomplete="off" aria-label="Limit price in cents"><span>¢</span></div><button type="button" data-lp="1" aria-label="Raise price">${ic("plus", 16, 2.4)}</button></div></div>` : "";
    const entry = `${lpf}<div class="pd-field"><div class="pd-fl"><label for="${uid}a">${unit === "sh" ? "Shares" : "Amount"}</label><button type="button" class="pd-unit" data-unit aria-label="Switch between amount and shares">${ic("swap", 16, 2)}</button></div>${inp}</div>
      ${slide}`;
    const own = pos ? `<div class="pd-own">In position: invested <b class="num">${usd(pos.cost)}</b> · value <b class="num">${usd(posValue(pos))}</b></div>` : side === "sell" ? `<div class="pd-own muted">You have no ${esc(m.outs[oi])} position in this market.</div>` : "";
    host.classList.toggle("pd-tpc", !!opts.compact);
    host.innerHTML = `${opts.showQ ? `<div class="pd-tp-q">${img(m.img || ev.img, "pd-img sm")}<div><b>${esc(multi ? (m.gt || m.q) : ev.title)}</b>${multi ? `<small>${esc(ev.title)}</small>` : ""}</div></div>` : ""}
      ${opts.sheet ? `<div class="pd-c"><div class="pd-tp-top pd-tp-sh"><b class="pd-tp-sht ${side === "sell" ? "" : oi ? "down" : "up"}">${side === "sell" ? "Sell" : "Buy"} ${esc(short(m.outs[oi]))}</b><div class="pd-ty" role="tablist" aria-label="Order type"><button type="button" data-type="market" class="${type === "market" ? "on" : ""}">Market</button><button type="button" data-type="limit" class="${type === "limit" ? "on" : ""}">Limit</button></div></div>${own}</div>` : ""}${opts.simple || opts.sheet ? "" : `<div class="pd-c">${opts.compact ? "" : `<div class="pd-tp-top"><div class="pd-bs" role="tablist" aria-label="Buy or sell"><button type="button" role="tab" data-side="buy" class="${side === "buy" ? "on" : ""}" aria-selected="${side === "buy"}">Buy</button><button type="button" role="tab" data-side="sell" class="${side === "sell" ? "on" : ""}" aria-selected="${side === "sell"}">Sell</button></div>
        <div class="pd-ty" role="tablist" aria-label="Order type"><button type="button" data-type="market" class="${type === "market" ? "on" : ""}">Market</button><button type="button" data-type="limit" class="${type === "limit" ? "on" : ""}">Limit</button></div></div>`}
        <div class="pd-oc">${[0, 1].map(i => `<button type="button" class="pd-ocb ${i ? "no" : "yes"} ${oi === i ? "on" : ""}" data-oi="${i}" aria-pressed="${oi === i}"><span>${esc(short(m.outs[i]))}</span><b class="num" data-tpx="${i}">${cents(px(i))}</b></button>`).join("")}</div>${opts.compact ? "" : own}</div>`}${opts.simple && pos ? `<div class="pd-c">${own}</div>` : ""}
      ${closed ? `<div class="pd-c"><div class="pd-closed">${ic("lock", 16)}<span>${roundEnded(ev) && !m.closed ? "Round ended · result pending" : m.closed ? "This market is closed" + (m.prices.some(v => v >= .99) ? ` · resolved <b>${esc(m.outs[m.prices[0] >= .99 ? 0 : 1])}</b>` : " · awaiting resolution") : "Trading is paused for this market"}</span></div></div>` : `<div class="pd-c pd-c-in">${entry}</div>`}
      <div class="pd-c pd-c-sum" data-sumc><div class="pd-sum" data-sum></div></div>
      <button type="button" class="pd-go ${side === "sell" ? "sell" : oi ? "no" : "yes"}" data-go ${closed ? "disabled" : ""}>${goLabel()}</button>
      <div class="pd-tp-bal"><span>Balance <b class="num" data-pd-bal>${usd(bal())}</b> · <span class="pd-modetag">${modeLabel()}</span></span><button type="button" data-pd-xf2>${ic("plus", 14, 2.4)}Add funds</button></div>`;
    bind(); calc();
  }
  function goLabel(){ const {m, oi, side, type} = st; return type === "limit" ? `${side === "buy" ? "Buy" : "Sell"} ${esc(short(m.outs[oi]))} · Limit` : `${side === "buy" ? "Buy" : "Sell"} ${esc(short(m.outs[oi]))}`; }
  const setVal = (key, v, inputSel) => { st[key] = v; const el = q(inputSel); if (el) el.value = cin(v); };
  /* write a USD budget into whichever unit is active (buy) */
  function setBudget(v){
    v = fl2(Math.max(0, v)); st.exact = null;
    if (st.unit === "usd"){ setVal("amt", v ? String(v) : "", "[data-amt]"); return; }
    const m = st.m, oi = st.oi, f = feeR(), lim = st.type === "limit", p = (+st.lp || 0) / 100;
    const sh = lim ? (p > 0 ? fl2(v / (p * (1 + f))) : 0) : fl2(walkBuy(levels(m, oi, "ask"), v * (1 - f), buyPx(m, oi)).shares);
    setVal("sh", sh ? String(sh) : "", "[data-ssh]");
  }
  /* slider: k = 0..1 of (balance, capped by the max bet) when buying, or of the free position when selling */
  function applyPct(k){
    if (st.side === "buy"){ setBudget(Math.min(bal(), cfg().maxBet) * k); }
    else {
      const free = freeSh(); if (!(free > 0)) return;
      const sh = k >= 1 ? free : fl2(free * k); st.exact = sh || null;
      if (st.unit === "sh") setVal("sh", sh ? String(sh) : "", "[data-ssh]");
      else { const f = feeR(), v = st.type === "limit" ? (+st.lp || 0) / 100 * sh * (1 - f) : walkSell(levels(st.m, st.oi, "bid"), sh, sellPx(st.m, st.oi)).proceeds * (1 - f); setVal("amt", sh ? String(r2(v)) : "", "[data-amt]"); st.exact = sh || null; }
    }
    calc();
  }
  function paintSlider(pc){
    const SL = q("[data-slide]"); if (!SL) return; const Q = quote();
    SL.style.setProperty("--p", pc + "%");
    const pe = q("[data-slp]"), ve = q("[data-slv]"), who = st.side === "buy" ? "balance" : "position";
    if (pe) pe.textContent = fmt(pc, 0) + "% of " + who;
    if (ve) ve.textContent = st.side === "buy" && st.unit === "sh" ? shr(Q.sh) + " shares" : usd(Q.usd);
  }
  function syncSlider(){
    const SL = q("[data-slide]"); if (!SL) return;
    const mx = st.side === "buy" ? Math.min(bal(), cfg().maxBet) : freeSh(), Q = quote();
    const v = mx > 0 ? (st.side === "buy" ? Q.usd : Q.sh) / mx * 100 : 0, pc = Math.max(0, Math.min(100, Math.round(v)));
    SL.disabled = !(mx > 0); SL.parentElement.classList.toggle("off", !(mx > 0));
    if (!st.drag) SL.value = String(pc);
    paintSlider(st.drag ? +SL.value : pc);
  }
  function bind(){
    host.querySelectorAll("[data-side]").forEach(b => b.onclick = () => { if (st.side === b.dataset.side) return; st.side = b.dataset.side; st.exact = null; st.amt = ""; st.sh = ""; hap(8); render(); });
    host.querySelectorAll("[data-type]").forEach(b => b.onclick = () => { if (st.type === b.dataset.type) return; st.type = b.dataset.type; st.lp = null; st.exact = null; hap(8); render(); });
    host.querySelectorAll("[data-oi]").forEach(b => b.onclick = () => { const i = +b.dataset.oi; if (st.oi === i) return; st.oi = i; st.lp = null; st.exact = null; hap(8); render(); opts.onOi && opts.onOi(i); });
    const A = q("[data-amt]"), S = q("[data-ssh]"), LP = q("[data-lpv]");
    numInput(A, 2, v => { st.amt = v; st.exact = null; calc(); });
    numInput(S, 2, v => { st.sh = v; st.exact = null; calc(); });
    numInput(LP, 1, v => { st.lp = v; calc(); });
    const sw = q("[data-unit]"); if (sw) sw.onclick = () => {
      const Q = quote(); hap(6); st.exact = null;
      if (st.unit === "usd"){ st.unit = "sh"; st.sh = Q.sh ? String(fl2(Q.sh)) : ""; } else { st.unit = "usd"; st.amt = Q.usd ? String(r2(Q.usd)) : ""; }
      render();
    };
    const SL = q("[data-slide]");
    if (SL){
      SL.addEventListener("input", () => { st.drag = true; applyPct(+SL.value / 100); paintSlider(+SL.value); });
      SL.addEventListener("change", () => { st.drag = false; hap(+SL.value >= 100 ? 10 : 6); });
      SL.addEventListener("pointerup", () => { st.drag = false; }); SL.addEventListener("blur", () => { st.drag = false; });
    }
    host.querySelectorAll("[data-lp]").forEach(b => b.onclick = () => { const step = st.m.tick < .01 ? .1 : 1; st.lp = String(Math.round(Math.min(99.9, Math.max(.1, (+st.lp || 50) + step * +b.dataset.lp)) * 10) / 10); if (LP) LP.value = st.lp; hap(6); calc(); });
    q("[data-go]").onclick = go;
    const xf = q("[data-pd-xf2]"); if (xf) xf.onclick = () => { hap(10); UI.transferSheet({to: W}); };
  }
  function sellValue(){ const pos = posNow(); if (!pos) return 0; const f = feeR(); return walkSell(levels(st.m, st.oi, "bid"), freeSh(), sellPx(st.m, st.oi)).proceeds * (1 - f); }
  function calc(){
    const box = q("[data-sum]"); if (!box) return;
    const {m, oi, side, type, unit} = st, f = feeR(); let rows = [], btn = q("[data-go]");
    if (m.closed || !m.accepting || roundEnded(st.ev)){ box.innerHTML = ""; box.parentElement.hidden = true; return; }
    const Q = quote(), pos = posNow();
    if (type === "limit"){
      const p = (+st.lp || 0) / 100;
      rows = side === "buy" ? [["Total", usd(Q.usd)]].concat(unit === "usd" ? [] : []).concat([["To win", `<em class="up">${usd(Q.sh)}</em>`, "big"]]) : [["You'll receive", `<em class="up">${usd(Q.usd)}</em>`, "big"]];
      if (p > 0){ const best = side === "buy" ? buyPx(m, oi) : sellPx(m, oi), cross = side === "buy" ? best <= p : best >= p; rows.unshift(["Fills", cross ? "Instantly" : `When price ${side === "buy" ? "drops to" : "rises to"} ${cents(p)}`]); }
      if (side === "buy" && f) rows.splice(1, 0, ["Fee", usd(Q.sh * p * f)]);
    } else if (side === "buy"){
      rows = [["Live price", cents(buyPx(m, oi))], [type === "market" ? "Fill price (avg)" : "Avg price", Q.sh ? cents(Q.avg) : cents(buyPx(m, oi))]];
      if (unit === "sh") rows.push(["Total cost", usd(Q.usd)]);
      if (f && Q.usd) rows.push(["Fee", usd(Q.usd * f)]);
      rows.push(["To win", `<em class="up">${usd(Q.sh)}</em>${Q.usd ? ` <small class="up">(+${fmt((Q.sh / Q.usd - 1) * 100, 0)}%)</small>` : ""}`, "big"]);
    } else {
      rows = [["Live price", cents(sellPx(m, oi))], ["Avg price", Q.sh ? cents(Q.avg) : cents(sellPx(m, oi))]];
      if (pos && Q.sh){ const pnl = Q.usd - pos.avg * Q.sh; rows.push(["Est. PnL", `<span class="${pnl >= 0 ? "up" : "down"}">${usdS(pnl)}</span>`]); }
      rows.push(["You'll receive", `<em class="up">${usd(Q.usd)}</em>`, "big"]);
    }
    box.parentElement.hidden = false;
    box.innerHTML = rows.map(([k, v, c]) => `<div class="${c || ""}"><span>${k}</span><b class="num">${v}</b></div>`).join("");
    if (btn && !btn.classList.contains("done") && !btn.classList.contains("loading")) btn.innerHTML = goLabel() + (Q.usd ? ` <small class="num">· ${usd(Q.usd)}</small>` : "");
    syncSlider();
  }
  function tick(){
    if (!host.isConnected) return;
    [0, 1].forEach(i => { const el = q(`[data-tpx="${i}"]`); if (el) setTxt(el, cents(px(i))); });
    calc(); const b = q("[data-pd-bal]"); if (b) b.textContent = usd(bal());
  }
  async function go(){
    if (busyGo) return; const {ev, m, oi, side, type} = st, btn = q("[data-go]");
    const bad = msg => { U.fx("err"); toast(msg, "bad"); btn.classList.remove("pd-shake"); void btn.offsetWidth; btn.classList.add("pd-shake"); };
    if (roundEnded(ev)) return bad("This round has ended");
    if (!BOOK[m.tokens[0]] && !BOOK[m.tokens[1]]) await loadBooks(m.tokens).catch(() => {});
    const Q = quote(), req = Object.assign(reqMeta(ev, m, oi), {side, type}), pos = posNow();
    if (type === "limit"){
      req.price = (+st.lp || 0) / 100; req.shares = r2(Q.sh);
      if (!(req.price > 0 && req.price < 1)) return bad("Enter a limit price between 1¢ and 99¢");
      if (!(req.shares > 0)) return bad("Enter an amount");
      if (side === "buy" && Q.usd > bal() + 1e-9){ bad("Insufficient balance: Add funds to your Prediction wallet"); setTimeout(() => UI.transferSheet({to: W, amount: r2(Q.usd - bal())}), 400); return; }
    } else if (side === "buy"){
      req.amount = Math.ceil(Q.usd * 100 - 1e-6) / 100; if (!(req.amount > 0)) return bad("Enter an amount");
      if (req.amount > bal() + 1e-9){ bad("Insufficient balance: Add funds to your Prediction wallet"); setTimeout(() => UI.transferSheet({to: W, amount: r2(req.amount - bal())}), 400); return; }
    } else { req.shares = Q.sh; if (!(req.shares > 0)) return bad(pos ? "Enter an amount" : "You have no position to sell"); }
    /* confirmation with details — executes only on Confirm */
    const out = `<span class="pd-pill ${oi ? "no" : "yes"}">${esc(short(m.outs[oi]))}</span>`, f = feeR();
    let cAvg = 0;
    const mkRows = () => {
      const Qn = type === "limit" ? Q : quote(); cAvg = Qn.avg; const rows = [["Outcome", out], ["Order type", type === "limit" ? "Limit" : "Market"]];
      if (side === "buy"){ rows.push([type === "limit" ? "Limit price" : "Avg price", cents(type === "limit" ? req.price : Qn.avg)], ["Shares", shr(Qn.sh)], ["Total", usd(Qn.usd)]); if (f) rows.push(["Fee", usd(Qn.usd * f / (1 + (type === "limit" ? f : 0)))]); rows.push(["To win", usd(Qn.sh), "big up"]); }
      else { const basis = pos ? pos.avg * Qn.sh : 0, pl = Qn.usd - basis; rows.push([type === "limit" ? "Limit price" : "Avg price", cents(type === "limit" ? req.price : Qn.avg)], ["Shares", shr(Qn.sh)], ["Invested", usd(basis)], ["Est. PnL", `<span class="${pl >= 0 ? "up" : "down"}">${usdS(pl)} (${pl >= 0 ? "+" : "-"}${fmt(Math.abs(basis ? pl / basis * 100 : 0), 1)}%)</span>`], ["You'll receive", usd(Qn.usd), "big up"]); }
      return {rows, px: cents(side === "buy" ? buyPx(m, oi) : sellPx(m, oi))};
    };
    const ok = opts.noConfirm ? true : await pdConfirm({title: side === "buy" ? "Confirm buy" : "Confirm sell", sub: esc(ev.markets.length > 1 ? (m.gt || m.q) + " · " + ev.title : ev.title), live: mkRows, ok: `${side === "buy" ? "Buy" : "Sell"} ${short(m.outs[oi])}`, tone: side === "sell" ? "sell" : oi ? "no" : "yes"});
    if (!ok || !host.isConnected) return;
    /* v8.5.4 slippage guard: if the market price moved more than 5% against you after you confirmed, ask again */
    if (type === "market" && cAvg > 0 && !opts.noConfirm){ const nq = quote(), worse = side === "buy" ? nq.avg > cAvg * 1.05 : nq.avg < cAvg * 0.95;
      if (worse && !(await U.confirmBox("Price changed", `The ${side === "buy" ? "average buy" : "average sell"} price moved from ${cents(cAvg)} to ${cents(nq.avg)}. Continue at the new price?`, "Continue"))) return; }
    busyGo = true; btn.classList.add("loading"); btn.setAttribute("aria-busy", "true");
    try {
      req.levels = levels(m, oi, side === "buy" ? "ask" : "bid").slice(0, 60);
      if (type === "market") req.price = side === "buy" ? buyPx(m, oi) : sellPx(m, oi);
      const r = await API.call("predict.order", req);
      if (r.fill){
        const fi = r.fill;
        if (side === "buy"){ U.fx("open"); toast(`Order filled: Bought ${shr(fi.shares)} ${m.outs[oi]} at ${cents(fi.avg)} avg · ${usd(fi.amount)}`, "ok", 3000); notif("Order filled", `Bought ${shr(fi.shares)} ${m.outs[oi]} at ${cents(fi.avg)} · ${usd(fi.amount)} · ${ev.title}`, "ok"); }
        else { U.fx(fi.pnl >= 0 ? "claim" : "close"); toast(`Sold ${shr(fi.shares)} ${m.outs[oi]}: ${usd(fi.amount)} received · PnL ${usdS(fi.pnl || 0)}`, fi.pnl >= 0 ? "ok" : "info", 3000); notif("Position closed", `Sold ${shr(fi.shares)} ${m.outs[oi]} · ${usd(fi.amount)} received · PnL ${usdS(fi.pnl || 0)}`, fi.pnl >= 0 ? "ok" : "bad"); }
        st.amt = ""; st.sh = ""; st.exact = null;
      } else if (r.order){ U.fx("notify"); toast(`Limit order placed: ${side === "buy" ? "Buy" : "Sell"} ${shr(r.order.shares)} ${m.outs[oi]} at ${cents(r.order.price)}`, "ok", 3000); notif("Limit order placed", `${side === "buy" ? "Buy" : "Sell"} ${shr(r.order.shares)} ${m.outs[oi]} at ${cents(r.order.price)} · ${ev.title}`, "info"); st.amt = ""; st.sh = ""; st.exact = null; }
      btn.classList.remove("loading"); btn.classList.add("done"); btn.innerHTML = ic("check", 18, 3) + (r.fill ? " Filled" : " Placed");
      setTimeout(() => { busyGo = false; if (host.isConnected) render(); }, 750);
      opts.onDone && opts.onDone(r);
    } catch (e){
      busyGo = false; btn.classList.remove("loading"); btn.removeAttribute("aria-busy");
      bad(e.message || "Order failed"); if (/insufficient/i.test(e.message || "")) setTimeout(() => UI.transferSheet({to: W}), 400);
    }
  }
  return P;
}
/* Cashout: sell the whole free position at the current book price — details, then one confirm */
async function cashout(p){
  if (roundEnded({slug: p.slug}) || Date.parse(p.end) < now()) return toast("Round ended. The result is being confirmed", "info");
  const {ev, m} = posMarket(p), free = r4(p.shares - (p.locked || 0));
  if (!(free > 0)) return toast("This position is locked in open sell orders", "info");
  if (!BOOK[m.tokens[0]] && !BOOK[m.tokens[1]]) await loadBooks(m.tokens).catch(() => {});
  const f = cfg().feePct / 100, calc = () => { const L = levels(m, p.oi, "bid"), w = walkSell(L, free, sellPx(m, p.oi)), net = w.proceeds * (1 - f); return {L, w, net, pnl: net - p.avg * free}; };
  const mk = () => { const c = calc(); return {c, px: cents(sellPx(m, p.oi)), entry: cents(p.avg), ok: "Cash out " + usd(c.net),
    rows: [["Outcome", `<span class="pd-pill ${p.oi ? "no" : "yes"}">${esc(short(p.outcome))}</span>`], ["Shares", shr(free)], ["Invested", usd(p.cost)], [`Cash-out price <i class="hq" role="button" tabindex="0" data-hqc aria-label="How is the cash-out price set?">?</i>`, cents(c.w.avg)], ["Profit / loss", `<span class="${c.pnl >= 0 ? "up" : "down"}">${usdS(c.pnl)} (${c.pnl >= 0 ? "+" : "-"}${fmt(Math.abs(p.cost ? c.pnl / p.cost * 100 : 0), 1)}%)</span>`]]}; };
  const ok = await pdConfirm({title: "Cash out", sub: esc(p.q + (p.title ? " · " + p.title : "")), tone: "sell", live: mk, poll: () => getJ(`${CLOB}/book?token_id=${p.token}`, {}, 2500).then(b => { snap(p.token, b.bids, b.asks); notifyPx(p.token); }),
    help: ["Cash-out price", "<p>You sell your shares to the best buy orders in the order book.</p><p>A big amount fills across several price levels, so the average price can be lower than the top bid.</p><p>The price updates live with the order book.</p>"]});
  if (!ok) return;
  try {
    const n = calc(), r = await API.call("predict.sell", {token: p.token, shares: free, levels: n.L.slice(0, 60), price: sellPx(m, p.oi)}), fi = r.fill || {};
    const pnl = fi.pnl != null ? fi.pnl : n.pnl; U.fx(pnl >= 0 ? "claim" : "close");
    toast(`Cashed out ${usd(fi.amount != null ? fi.amount : n.net)} · PnL ${usdS(pnl)}`, pnl >= 0 ? "ok" : "info", 3200);
    notif("Cashed out", `${p.q} · ${usd(fi.amount != null ? fi.amount : n.net)} received · PnL ${usdS(pnl)}`, pnl >= 0 ? "ok" : "bad");
  } catch (e){ U.fx("err"); toast(e.message || "Could not cash out", "bad"); }
}
/* positions + open orders of one event (used by the event page section and by the quick-buy sheet); posBtn lets the sheet show Cashout only */
function mineHtml(ev, sheet){
  const d = data(), ids = new Set(ev.markets.map(m => m.id)), ps = d.positions.filter(p => ids.has(p.mid)), os = d.orders.filter(o => ids.has(o.mid));
  if (!ps.length && !os.length) return "";
  const btns = p => sheet ? `<button type="button" class="pd-cash" data-cash="${p.token}">Cashout</button>` : posBtns(p);
  return `<section class="${sheet ? "pd-qs-mine" : "pd-sec"}"><h3 class="pd-h3">Your positions</h3>${ps.map(p => `<div class="pd-mine pd-mp" data-ptk="${p.token}"><div class="pd-mp-h"><span class="pd-pill ${p.oi ? "no" : "yes"}">${esc(short(p.outcome))}</span>${p.title ? `<small>${esc(p.title)}</small>` : ""}<span class="pd-mine-s num">${shr(p.shares)} shares · avg ${cents(p.avg)}</span></div>${posGrid(p)}<div class="pd-mp-b">${btns(p)}</div></div>`).join("")}
      ${os.length ? `<h3 class="pd-h3" style="margin-top:12px">Open orders</h3>` + os.map(o => `<div class="pd-mine"><div><span class="pd-pill ${o.side === "buy" ? "yes" : "no"}">${o.side === "buy" ? "Buy" : "Sell"} ${esc(short(o.outcome))}</span>${o.title ? `<small>${esc(o.title)}</small>` : ""}<div class="pd-mine-s num">${shr(o.shares)} shares @ ${cents(o.price)}</div></div><div class="pd-mine-r"><b class="num">${usd(o.price * o.shares)}</b><small>${ago(o.t)}</small></div><button type="button" class="pd-cancel" data-cancel="${o.id}">Cancel</button></div>`).join("") : ""}</section>`;
}
/* Quick buy: small bottom sheet from the fixed Buy Up / Buy Down bar. Amount, slider, To win, one confirm button; after a fill the new position shows below the form. */
function quickBuy(ev, m, oi){
  if (!cfg().enabled) return toast("Prediction market is under maintenance", "info");
  const st = {ev, m, oi, side: "buy", type: "market", unit: "usd", amt: "", sh: "", lp: null}, rd = roundOf(ev);
  let off = null, close = null, panel = null, el0 = null;
  const sub = rd ? `${rTitle(rd)} · ${clockET(rd.t0)} – ${clockET(rd.t1)} ET` : ev.title;
  hap(10);
  U.sheet("Quick buy", `<div class="pd-qb-q">${esc(sub)}</div><div class="pd-qs pd-qb" data-tp></div><div class="pd-qb-m" data-qm></div>`, el => {
    el0 = el; el.style.maxHeight = "min(68vh, 560px)";
    const sc = document.getElementById("scrim"); if (sc) sc.classList.add("pd-lite");
    const mine = () => { const b = el.querySelector("[data-qm]"); if (b) b.innerHTML = mineHtml(ev, true); };
    panel = tradePanel(el.querySelector("[data-tp]"), st, {compact: true, noConfirm: true, onDone: r => { if (r.fill || r.order){ mine(); setTimeout(() => { const b = el.querySelector("[data-qm]"); const sb = el.querySelector(".sheet-b"); if (b && sb && b.firstElementChild) sb.scrollTo({top: b.offsetTop - 8, behavior: "smooth"}); }, 820); } }});
    panel.render(); mine();
    const tk = raf(() => { panel.tick(); el.querySelectorAll("[data-qm] [data-ptk]").forEach(r => { const p = findPos(r.dataset.ptk); if (p) posGridTick(r, p); }); });
    const f = t => { if (m.tokens.includes(t)) tk(); }; pxListeners.add(f); off = () => pxListeners.delete(f);
    loadBooks(m.tokens).then(tk).catch(() => {}); close = openWS(m.tokens);
    const ob = bus.on("balance", () => panel && panel.tick()), op = bus.on("predict", () => mine()); const o0 = off; off = () => { o0 && o0(); ob(); op(); };
    el.addEventListener("click", e => {
      const c = e.target.closest("[data-cash]"); if (c){ const p = findPos(c.dataset.cash); if (p) cashout(p); return; }
      const x = e.target.closest("[data-cancel]"); if (x) cancelOrder(x.dataset.cancel);
    });
  }, () => { off && off(); close && close(); const sc = document.getElementById("scrim"); if (sc) sc.classList.remove("pd-lite"); const sh = document.getElementById("sheet"); if (sh) sh.style.maxHeight = ""; });
}
function quickTrade(ev, m, oi, side = "buy"){
  if (!cfg().enabled) return toast("Prediction market is under maintenance", "info");
  const st = {ev, m, oi, side, type: "market", unit: "usd", amt: "", sh: "", lp: null};
  let off = null, close = null, panel = null;
  hap(10);
  U.sheet(side === "buy" ? "Buy" : "Sell", `<div class="pd-qs" data-tp></div><a class="pd-qs-more" href="#/predict/m/${encodeURIComponent(ev.slug)}/${m.id}">Open market ${ic("chev", 14)}</a>`, el => {
    el.style.maxHeight = "calc(100vh - 88px)";
    panel = tradePanel(el.querySelector("[data-tp]"), st, {showQ: true, onDone: r => { if (r.fill) setTimeout(() => U.closeLayer(), 800); }});
    panel.render();
    const tk = raf(() => panel.tick());
    const f = t => { if (m.tokens.includes(t)) tk(); }; pxListeners.add(f); off = () => pxListeners.delete(f);
    loadBooks(m.tokens).then(tk).catch(() => {}); close = openWS(m.tokens);
    el.querySelector(".pd-qs-more").onclick = () => U.closeLayer();
    setTimeout(() => { const a = el.querySelector("[data-amt],[data-ssh]"); if (a && matchMedia("(pointer:fine)").matches) a.focus(); }, 320);
    const ob = bus.on("balance", () => panel && panel.tick()); const o0 = off; off = () => { o0 && o0(); ob(); };
  }, () => { off && off(); close && close(); const sh = document.getElementById("sheet"); if (sh) sh.style.maxHeight = ""; });
}

/* =====================================================================================================
   Screen 1: Markets list  (#/predict)
   ===================================================================================================== */
function ynBtn(m, i){ return `<button type="button" class="pd-ynb ${i ? "no" : "yes"}" data-buy="${m.id}" data-oi="${i}"><span>${esc(short(m.outs[i]))}</span><b class="num" data-${i ? "nb" : "yb"}="${m.id}">${cents(buyPx(m, i))}</b></button>`; }
function card(e){
  const href = `#/predict/m/${encodeURIComponent(e.slug)}`, live = Date.parse(e.end) - now() < 86400e3 && Date.parse(e.end) > now();
  const foot = `<div class="pd-card-f"><span class="num">${live ? '<i class="pd-live"></i>' : ""}$${cmp(e.vol)} Vol.</span><span class="pd-endc"><span class="pd-endd">${ic("clock", 12)}${cdEl(e.end)}</span></span></div>`;
  if (e.markets.length === 1){
    const m = e.markets[0];
    return `<article class="pd-card" data-ev="${esc(e.slug)}"><div class="pd-card-h">${img(e.img)}<a class="pd-card-q" href="${href}">${esc(e.title)}</a>${gauge(chance(m), m.id)}</div>
      <div class="pd-yn">${ynBtn(m, 0)}${ynBtn(m, 1)}</div>${foot}</article>`;
  }
  const rows = e.markets.slice(0, 3).map(m => `<div class="pd-orow"><span class="pd-on">${esc(m.gt || m.q)}</span><b class="num" data-ch="${m.id}">${chancePct(chance(m))}</b><button type="button" class="pd-mini yes" data-buy="${m.id}" data-oi="0" aria-label="Buy ${esc(m.outs[0])} on ${esc(m.gt || m.q)}">${esc(short(m.outs[0]))}</button><button type="button" class="pd-mini no" data-buy="${m.id}" data-oi="1" aria-label="Buy ${esc(m.outs[1])} on ${esc(m.gt || m.q)}">${esc(short(m.outs[1]))}</button></div>`).join("");
  return `<article class="pd-card" data-ev="${esc(e.slug)}"><div class="pd-card-h">${img(e.img)}<a class="pd-card-q" href="${href}">${esc(e.title)}</a></div>
    <div class="pd-orows">${rows}</div>${e.markets.length > 3 ? `<div class="pd-more-o">+${e.markets.length - 3} more outcomes</div>` : ""}${foot}</article>`;
}
const skel = n => Array.from({length: n}, () => `<div class="pd-card pd-skel"><div class="pd-card-h"><span class="pd-img sk"></span><span class="sk sk-t"></span><span class="sk sk-g"></span></div><div class="pd-yn"><span class="sk sk-b"></span><span class="sk sk-b"></span></div><span class="sk sk-f"></span></div>`).join("");

const catBtn = ([k, l], cat) => `<button type="button" role="tab" data-cat="${k}" class="${k === cat ? "on" : ""}" aria-selected="${k === cat}">${k === "hot" ? `<span class="pd-fire">${ic("fire", 14, 2)}</span>` : k === "live" ? '<i class="pd-live"></i>' : k.startsWith("end") ? ic("clock", 13, 2.2) : ""}${l}</button>`;
/* live round card (real Polymarket 5m / 15m Up-or-Down market) */
function rcard(e){
  const m = e.markets[0], r = roundOf(e), href = `#/predict/m/${encodeURIComponent(e.slug)}`;
  return `<article class="pd-card pd-rc" data-ev="${esc(e.slug)}" data-rc="${r.a.k}${r.iv}"><div class="pd-card-h">${img(e.img, "pd-img sm")}<a class="pd-card-q" href="${href}">${esc(rTitle(r))}<small>${clockET(r.t0)} – ${clockET(r.t1)} ET</small></a><span class="pd-rc-t num" data-rct="${r.t1}">${mmss(r.t1 * 1000 - now())}</span></div>
    <div class="pd-rc-bar"><i data-rcbar="${r.t0},${r.t1}"></i></div><div class="pd-yn">${ynBtn(m, 0)}${ynBtn(m, 1)}</div></article>`;
}
const rskel = () => Array.from({length: 4}, () => `<div class="pd-card pd-rc pd-skel"><div class="pd-card-h"><span class="pd-img sm sk"></span><span class="sk sk-t" style="height:30px"></span></div><div class="pd-yn"><span class="sk sk-b"></span><span class="sk sk-b"></span></div></div>`).join("");

function listScreen(){
  let root, cat = sessionStorage.getItem("pd_cat") || "hot", qs = "", events = [], offset = 0, loading = false, done = false, err = null, stale = false, reqId = 0;
  let closeWS = null, io = null, offs = [], st = 0, timers = [], rounds = [], rReq = 0, rLoaded = false;
  if (cat === "trending") cat = "hot";
  if (!CATS.some(c => c[0] === cat)) cat = "hot";
  let F = Object.assign({}, DEFF); try { Object.assign(F, JSON.parse(sessionStorage.getItem("pd_f") || "{}")); } catch {}
  const defF = () => F.sort === DEFF.sort && F.status === DEFF.status && F.win === DEFF.win;
  const html = `${STRIP}${subnav("")}<div class="pd-page">${balBar()}<div id="pdTutBox">${tutHtml()}</div>
    <div class="pd-srow"><div class="pd-search">${ic("search", 18)}<input type="search" id="pdQ" placeholder="Search markets" autocomplete="off" enterkeyhint="search" aria-label="Search markets"><button type="button" class="pd-qx" data-qx aria-label="Clear search" hidden>${ic("close", 16)}</button></div>
      <button type="button" class="pd-ibx" data-filt aria-label="Sort and filter">${ic("sort", 18, 1.9)}<i class="pd-dot" hidden></i></button><button type="button" class="pd-ibx" data-info aria-label="Where does the data come from?">${qIcon(18)}</button></div>
    <div class="pd-chips-row" id="pdCats" role="tablist">${CATS.map(c => catBtn(c, cat)).join("")}</div>
    <div id="pdNote"></div><div id="pdRounds"></div><div class="pd-list" id="pdList"></div><div class="pd-foot" id="pdMore"></div></div>`;
  const $ = s => root ? root.querySelector(s) : null;
  const tokMap = new Map();
  function indexTokens(){ tokMap.clear(); events.forEach(e => e.markets.slice(0, 3).forEach(m => tokMap.set(m.tokens[0], m))); rounds.forEach(e => tokMap.set(e.markets[0].tokens[0], e.markets[0])); }
  function subscribe(){ closeWS && closeWS(); indexTokens(); closeWS = openWS([...tokMap.keys()].slice(0, 100)); }
  const dirty = new Set();
  const flush = raf(() => { dirty.forEach(tk => { const m = tokMap.get(tk); if (!m) return; const c = chance(m);
    root.querySelectorAll(`[data-ch="${m.id}"]`).forEach(el => setTxt(el, chancePct(c)));
    const g = root.querySelector(`[data-g="${m.id}"] .pd-g-fg`); if (g){ g.setAttribute("stroke-dashoffset", (100 - c * 100).toFixed(1)); g.style.stroke = gcol(c); }
    root.querySelectorAll(`[data-yb="${m.id}"]`).forEach(el => setTxt(el, cents(buyPx(m, 0)))); root.querySelectorAll(`[data-nb="${m.id}"]`).forEach(el => setTxt(el, cents(buyPx(m, 1)))); }); dirty.clear(); });
  const onPx = tk => { if (tokMap.has(tk)){ dirty.add(tk); flush(); } };
  const showRounds = () => (cat === "hot" || cat === "live") && !qs && (cat === "live" || defF());
  function renderRounds(){
    const b = $("#pdRounds"); if (!b) return;
    if (!showRounds()){ b.innerHTML = ""; b.className = ""; return; }
    b.className = "pd-rounds " + (cat === "live" ? "grid" : "strip");
    const head = cat === "live" ? "" : `<div class="pd-rhd"><b>${ic("zap", 14, 2.2)}Live crypto rounds</b><a href="#/predict" data-rall>BTC &amp; ETH · 5m / 15m</a></div>`;
    b.innerHTML = head + `<div class="pd-rcs">${rounds.length ? rounds.map(rcard).join("") : rLoaded ? `<div class="pd-err" style="grid-column:1/-1"><b>Live rounds unavailable</b><span>Couldn't reach Polymarket. Try again shortly.</span><button type="button" class="btn btn-primary" data-rretry>Retry</button></div>` : rskel()}</div>`;
    const ra = b.querySelector("[data-rall]"); if (ra) ra.onclick = e => { e.preventDefault(); switchCat("live"); };
  }
  async function loadRounds(){
    const my = ++rReq;
    const res = await Promise.all(RA.flatMap(a => RIV.map(iv => loadRound(a, iv).catch(() => null))));
    if (my !== rReq || !root) return;
    rounds = res.filter(Boolean); rLoaded = true; rounds.forEach(remember);
    renderRounds(); if (rounds.length){ loadBooks(rounds.flatMap(e => e.markets[0].tokens)).catch(() => {}); subscribe(); }
  }
  function tickRounds(){
    if (!root) return; let expired = false; const t = now();
    root.querySelectorAll("[data-rct]").forEach(el => { const e = +el.dataset.rct * 1000; setTxt2(el, mmss(e - t)); if (e - t <= 0) expired = true; });
    root.querySelectorAll("[data-rcbar]").forEach(el => { const [a, b] = el.dataset.rcbar.split(",").map(Number); el.style.width = Math.max(0, Math.min(100, (t / 1000 - a) / (b - a) * 100)).toFixed(1) + "%"; });
    if (expired && !loading && rounds.length && !tickRounds.busy){ tickRounds.busy = true; loadRounds().finally(() => setTimeout(() => { tickRounds.busy = false; }, 2500)); }
  }
  function renderNote(){ const n = $("#pdNote"); if (!n) return; n.innerHTML = stale && events.length ? `<div class="pd-note">${ic("info", 14)}<span>Showing saved markets. Live data unavailable.</span><button type="button" data-retry>Retry</button></div>` : ""; }
  function renderMore(){
    const f = $("#pdMore"); if (!f) return;
    if (cat === "live" && !qs){ f.innerHTML = ""; return; }
    if (!events.length){ f.innerHTML = ""; return; }
    f.innerHTML = loading ? `<div class="pd-spin" role="status" aria-label="Loading"></div>` : err && !stale ? `<button type="button" class="pd-more-b" data-more>Couldn't load more · Retry</button>` : done ? `<div class="pd-end">You're all caught up</div>` : `<button type="button" class="pd-more-b" data-more>Load more</button>`;
  }
  function renderList(){
    const box = $("#pdList"); if (!box) return;
    if (cat === "live" && !qs){ box.innerHTML = ""; renderMore(); renderNote(); return; }
    if (!events.length){
      box.innerHTML = loading ? skel(4) : err ? `<div class="pd-err">${ic("info", 34, 1.4)}<b>Couldn't load markets</b><span>Check your connection and try again.</span><button type="button" class="btn btn-primary" data-retry>Retry</button></div>`
        : `<div class="pd-err">${ic("search", 34, 1.4)}<b>No markets found</b><span>${qs ? "Try a different search." : !defF() || cat !== "hot" ? "Nothing matches these filters right now." : "Nothing here right now."}</span></div>`;
    } else box.innerHTML = events.map(card).join("");
    renderMore(); renderNote();
  }
  const ckey = () => "list_" + cat + (defF() ? "" : "_f");
  async function load(reset){
    renderRounds();
    if (cat === "live" && !qs){ events = []; renderList(); if (!rounds.length || reset) loadRounds(); return; }
    if (loading && !reset) return; const my = ++reqId; loading = true;
    if (reset){ offset = 0; done = false; if (!events.length) renderList(); else renderMore(); } else renderMore();
    try {
      let raw, evs;
      if (qs){ const d = await getJ(`${GAMMA}/public-search?q=${encodeURIComponent(qs)}&limit_per_type=20&events_status=${F.status === "resolved" ? "closed" : "active"}&page=${Math.floor(offset / 20) + 1}`); raw = d.events || []; done = !(d.pagination && d.pagination.hasMore) || raw.length < 20; }
      else { raw = await getJ(listUrl(cat, offset, F)); done = raw.length < PAGE; }
      if (my !== reqId) return;
      evs = raw.map(normE).filter(e => e.markets.length && (F.status === "resolved" || !e.closed) && !roundOf(e)).map(remember);
      if (reset){ events = evs; } else { const have = new Set(events.map(e => e.id)); const add = evs.filter(e => !have.has(e.id)); events = events.concat(add);
        loading = false; err = null; const box = $("#pdList"); if (box){ box.insertAdjacentHTML("beforeend", add.map(card).join("")); } offset += raw.length; renderMore(); subscribe(); return; }
      offset = raw.length; err = null; stale = false; loading = false;
      if (!qs) cache.set(ckey(), events.slice(0, 24).map(slim));
      renderList(); subscribe();
    } catch (e){
      if (my !== reqId) return; loading = false; err = e;
      if (reset && !events.length){ const c = !qs && cache.get(ckey()); if (c){ events = c.v.map(remember); stale = true; } }
      else if (reset) stale = true;
      renderList(); if (events.length) subscribe();
    }
  }
  function showCached(){ if (cat === "live" && !qs){ events = []; renderList(); return; } const c = cache.get(ckey()); events = c ? c.v.map(remember) : []; renderList(); if (events.length) subscribe(); }
  function filtDot(){ const d = $(".pd-dot"); if (d) d.hidden = defF(); }
  function switchCat(k){
    if (qs){ const Q = $("#pdQ"); Q.value = ""; $("[data-qx]").hidden = true; qs = ""; root.querySelectorAll("[data-cat]").forEach(x => x.classList.remove("dim")); }
    cat = k; try { sessionStorage.setItem("pd_cat", cat); } catch {}
    root.querySelectorAll("[data-cat]").forEach(x => { const on = x.dataset.cat === k; x.classList.toggle("on", on); x.setAttribute("aria-selected", on); if (on) x.scrollIntoView({inline: "center", block: "nearest", behavior: "smooth"}); });
    showCached(); load(true);
  }
  function filterSheet(){
    const w = Object.assign({}, F, {cat}); hap(8);
    const cats = CATS.filter(c => c[0] === "hot" || c[2]);
    const chips = (items, key) => items.map(([k, l]) => `<button type="button" data-w="${key}" data-v="${k}" class="${String(w[key]) === String(k) ? "on" : ""}">${k === "hot" && key === "cat" ? "All" : l}</button>`).join("");
    U.sheet("Sort & filter", `<div class="pd-fs"><section><h4>Sort by</h4><div class="pd-fchips">${chips(SORTS, "sort")}</div></section>
      <section><h4>Category</h4><div class="pd-fchips">${chips(cats, "cat")}</div></section>
      <section><h4>Status</h4><div class="pd-fchips">${chips([["open", "Open"], ["resolved", "Resolved"]], "status")}</div></section>
      <section><h4>Ending</h4><div class="pd-fchips">${chips(WINS, "win")}</div></section>
      <div class="pd-fs-btns"><button type="button" class="pd-pb" data-reset>Reset</button><button type="button" class="pd-pb pri" data-apply>Show results</button></div></div>`, el => {
      el.querySelector(".pd-fs").addEventListener("click", e => {
        const b = e.target.closest("[data-w]"); if (b){ w[b.dataset.w] = b.dataset.w === "win" ? +b.dataset.v : b.dataset.v; hap(6); el.querySelectorAll(`[data-w="${b.dataset.w}"]`).forEach(x => x.classList.toggle("on", x === b)); return; }
        if (e.target.closest("[data-reset]")){ Object.assign(w, DEFF, {cat: "hot"}); hap(6); el.querySelectorAll("[data-w]").forEach(x => x.classList.toggle("on", String(w[x.dataset.w]) === x.dataset.v)); return; }
        if (e.target.closest("[data-apply]")){
          hap(10); F = {sort: w.sort, status: w.status, win: w.win}; try { sessionStorage.setItem("pd_f", JSON.stringify(F)); } catch {}
          U.closeLayer(); filtDot();
          if (w.cat !== cat || true){ cat = w.cat === "live" ? "hot" : w.cat; if (!CATS.some(c => c[0] === cat)) cat = "hot"; try { sessionStorage.setItem("pd_cat", cat); } catch {}
            root.querySelectorAll("[data-cat]").forEach(x => { const on = x.dataset.cat === cat; x.classList.toggle("on", on); if (on) x.scrollIntoView({inline: "center", block: "nearest"}); }); }
          if (qs){ $("#pdQ").value = ""; $("[data-qx]").hidden = true; qs = ""; }
          events = []; renderList(); load(true);
        }
      });
    });
  }
  function mount(r){
    root = r; curScreen = "list"; seed(); bindCommon(root, offs);
    pxListeners.add(onPx); offs.push(() => pxListeners.delete(onPx));
    const Q = $("#pdQ"), X = root.querySelector("[data-qx]"); filtDot();
    Q.oninput = () => { X.hidden = !Q.value; clearTimeout(st); st = setTimeout(() => { const v = Q.value.trim(); if (v === qs) return; qs = v; root.querySelectorAll("[data-cat]").forEach(b => b.classList.toggle("dim", !!qs)); events = []; renderRounds(); load(true); }, 380); };
    Q.onkeydown = e => { if (e.key === "Enter"){ Q.blur(); } };
    X.onclick = () => { Q.value = ""; X.hidden = true; qs = ""; root.querySelectorAll("[data-cat]").forEach(b => b.classList.remove("dim")); showCached(); load(true); };
    $("#pdCats").onclick = e => { const b = e.target.closest("[data-cat]"); if (!b) return; hap(6);
      if (b.dataset.cat === cat && !qs){ load(true); return; }
      switchCat(b.dataset.cat); };
    root.addEventListener("click", e => {
      const T = e.target;
      if (T.closest("[data-filt]")){ filterSheet(); return; }
      if (T.closest("[data-info]")){ hap(6); infoPop(); return; }
      if (T.closest("[data-rretry]")){ rLoaded = false; renderRounds(); loadRounds(); return; }
      if (T.closest("[data-retry]")){ hap(8); load(true); return; }
      if (T.closest("[data-more]")){ load(false); return; }
      const b = T.closest("[data-buy]");
      if (b){ e.preventDefault(); const c = b.closest("[data-ev]"), ev = EV.get(c.dataset.ev), m = ev && ev.markets.find(x => x.id === b.dataset.buy); if (m) quickTrade(ev, m, +b.dataset.oi); return; }
      const c = T.closest(".pd-card[data-ev]"); if (c && !T.closest("a")) location.hash = `#/predict/m/${encodeURIComponent(c.dataset.ev)}`;
    });
    if ("IntersectionObserver" in window){ io = new IntersectionObserver(es => { if (es.some(x => x.isIntersecting) && events.length && !loading && !done && !err) load(false); }, {rootMargin: "600px"}); io.observe($("#pdMore")); }
    if (!cfg().enabled) return;
    offs.push(cdAcquire());
    timers.push(setInterval(() => { if (!document.hidden) tickRounds(); }, 1000));
    const tickLeft = () => { if (document.hidden || !root) return; root.querySelectorAll("[data-left]").forEach(el => { const t = leftTxt(el.dataset.left); if (el.textContent !== t) el.textContent = t; }); };
    timers.push(setInterval(tickLeft, 15000)); document.addEventListener("visibilitychange", tickLeft); offs.push(() => document.removeEventListener("visibilitychange", tickLeft));
    renderRounds(); if (showRounds()) loadRounds();
    showCached(); if (!events.length && !(cat === "live" && !qs)){ loading = true; renderList(); loading = false; }
    load(true);
  }
  function unmount(){ curScreen = null; closeWS && closeWS(); io && io.disconnect(); clearTimeout(st); timers.forEach(clearInterval); offs.forEach(f => f()); reqId++; rReq++; closeAllOvl(); }
  return {html: cfg().enabled ? html : STRIP + subnav("") + maint(), title: "Prediction", mount: cfg().enabled ? mount : () => {}, unmount};
}

/* =====================================================================================================
   Screen 2: Market detail  (#/predict/m/<slug>[/<market id>])
   ===================================================================================================== */
/* ---------- v7.6.4: "AI suggests" on multi-outcome events (no external AI: a deterministic whale-style heuristic) ----------
   Only for events with 2+ open outcomes that are not crypto Up / Down rounds (those have the AI forecast), and only once some outcome is at 80c or more.
   Scores use bucketed inputs (prices to 5c, volume shares to 5%, momentum to 2c, time to days) and ties break by market id, so every user computes the same pick.
   The first pick is stored per event id in localStorage `nt.pdAi` and reused until the event ends. */
const AIK = "nt.pdAi";
const aiLoad = () => { try { return JSON.parse(localStorage.getItem(AIK) || "{}") || {}; } catch { return {}; } };
const aiSave = o => { try { localStorage.setItem(AIK, JSON.stringify(o)); } catch {} };
const aiSkip = ev => !ev || !ev.markets || ev.markets.length < 2 || ev.closed || /up[\s-]*(or|and)?[\s-]*down|updown/i.test((ev.slug || "") + " " + (ev.title || "")) || !!roundOf(ev);
const aiIn = end => { const t = Date.parse(end); if (isNaN(t)) return ""; const h = (t - now()) / 36e5; return h <= 0 ? "" : h < 24 ? Math.max(1, Math.round(h)) + "h" : Math.round(h / 24) + "d"; };
function aiCompute(ev){
  const ms = ev.markets.filter(m => !m.closed && m.accepting !== false); if (ms.length < 2) return null;
  const b5 = v => Math.round(v * 20) / 20, c = ms.map(m => chance(m)); if (Math.max(...c) < .8) return null;
  const tv = ms.reduce((a, m) => a + (m.vol || 0), 0) || 1, t24 = ms.reduce((a, m) => a + (m.vol24 || 0), 0) || 0;
  const days = Math.max(0, Math.floor((Date.parse(ev.end || ms[0].end) - now()) / 864e5)), cl = (v, a, z) => Math.max(a, Math.min(z, v));
  const rows = ms.map((m, i) => ({m, p: b5(c[i]), pr: c[i], sh: Math.round((m.vol || 0) / tv * 20) / 20, shr: (m.vol || 0) / tv, s24: t24 ? Math.round((m.vol24 || 0) / t24 * 20) / 20 : 0, mom: cl(Math.round((m.chg || 0) * 100 / 2) * 2, -8, 8)}));
  const fav = rows.slice().sort((a, b) => b.p - a.p || b.sh - a.sh || (a.m.id < b.m.id ? -1 : 1))[0], cand = [];
  rows.forEach(r => {
    if (r.p >= .8){ cand.push({r, side: "YES", sc: 30 * (r.p - .5) + 20 * r.sh + 2.5 * cl(r.mom, -6, 6) + 4 * r.s24 - (r.p >= .95 ? 4 : 0) - (r.p >= .95 && days > 7 ? 8 : 0) - (days > 30 ? 4 : 0)}); }
    else if (r !== fav && r.p >= .05 && r.p <= .3){ cand.push({r, side: "NO", sc: 4 + 40 * (fav.p - .75) + 2 * cl(r.mom, 0, 8) - 40 * r.sh - (days > 30 ? 2 : 0)}); }
  });
  if (!cand.length) return null; cand.sort((a, b) => b.sc - a.sc || (a.r.m.id < b.r.m.id ? -1 : 1));
  const w = cand[0], r = w.r, m = r.m, others = Math.max(1, tv - (m.vol || 0)) / Math.max(1, ms.length - 1), mult = (m.vol || 0) / others;
  const cn = Math.round(r.pr * 100), mv = Math.round((m.chg || 0) * 100), mvT = mv > 0 ? `price up ${mv}¢ today` : mv < 0 ? `price down ${-mv}¢ today` : "price flat today";
  let why;
  if (w.side === "YES") why = `${cn}¢ YES with $${cmp(m.vol || 0)} volume — ${mult >= 1.5 ? (mult >= 10 ? Math.round(mult) : mult.toFixed(1)) + "× the average of the other outcomes" : Math.round(r.shr * 100) + "% of the event’s volume"}; ${mvT}`;
  else why = `Yes is only ${cn}¢ on $${cmp(m.vol || 0)} volume (${Math.round(r.shr * 100)}% of the event) while ${fav.m.gt || fav.m.q} leads at ${Math.round(fav.pr * 100)}¢; ${mvT}, so Yes looks overpriced`;
  return {mid: m.id, side: w.side, why, end: ev.end || m.end || "", t: now()};
}
function aiPick(ev){
  if (aiSkip(ev) || !ev.id) return null;
  { const te = Date.parse(ev.end || (ev.markets[0] && ev.markets[0].end)); if (!isNaN(te) && te <= now()) return null; }
  const all = aiLoad(), k = String(ev.id); let a = all[k];
  if (!a){ a = aiCompute(ev); if (!a) return null; all[k] = a; const lim = now() - 7 * 864e5; Object.keys(all).forEach(x => { const t = Date.parse(all[x].end); if (!isNaN(t) && t < lim) all[x] = undefined; }); aiSave(all); }
  return ev.markets.some(m => m.id === a.mid) ? a : null;
}
const AI_SPARK = `<svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><defs><linearGradient id="pdaisg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4FC3F7"/><stop offset=".55" stop-color="#6C7BFF"/><stop offset="1" stop-color="#B15CFF"/></linearGradient></defs><path fill="url(#pdaisg)" d="M12 2C12.6 7.5 16.5 11.4 22 12C16.5 12.6 12.6 16.5 12 22C11.4 16.5 7.5 12.6 2 12C7.5 11.4 11.4 7.5 12 2Z"/></svg>`;
function aiChip(a){
  const t = aiIn(a.end), why = a.why + (t ? `; resolves in ${t}` : "") + ". Heuristic signal, not a guarantee.";
  return `<div class="pd-ai"><span class="pd-ai-p"><i>${AI_SPARK}</i>AI suggests <b class="${a.side === "YES" ? "up" : "down"}">${a.side}</b><button type="button" class="pd-ai-q" data-aiq aria-label="Why this suggestion?" aria-expanded="false">?</button></span><div class="pd-ai-pop" role="tooltip" hidden><b>Why?</b> ${esc(why)}</div></div>`;
}

const TFS = [["1h", "1H", "1h", 1], ["6h", "6H", "6h", 2], ["1d", "1D", "1d", 5], ["1w", "1W", "1w", 30], ["1m", "1M", "1m", 180], ["max", "ALL", "max", 720]];
const HI = {};
async function history(tk, tf){
  const k = tk + tf, c = HI[k]; if (c && now() - c.t < 60e3) return c.v;
  const T = TFS.find(x => x[0] === tf) || TFS[2];
  const d = await getJ(`${CLOB}/prices-history?market=${tk}&interval=${T[2]}&fidelity=${T[3]}`);
  const v = (d.history || []).map(p => [p.t * 1000, +p.p]).filter(p => p[1] >= 0);
  HI[k] = {t: now(), v}; return v;
}
const nm = s => { s = String(s || ""); const x = /^(0x[0-9a-f]{12,})(?:-\d+)?$/i.exec(s); return x ? x[1].slice(0, 6) + "…" + x[1].slice(-4) : (s || "Trader"); };
const nameAv = (seed, size = 30) => { let h = 0; for (const ch of String(seed)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; const hue = h % 360; return `<span class="pd-av" style="width:${size}px;height:${size}px;background:linear-gradient(135deg,hsl(${hue} 70% 58%),hsl(${(hue + 50) % 360} 75% 48%))">${esc(String(seed || "?").replace(/^0x/, "")[0] || "?").toUpperCase()}</span>`; };
const SIMN = ["Theo4","Fredi9999","PrincessCaro","zxgngl","Domer","50pence","JustKen","CigarettesAfterSex","WindWalk3","kch123","gopfan2","RepTrump","sargallot","bobe2","HyperLiquid0xb","Erasmus","Car","BrokenStrategy"];
function simTrades(m, n = 14){ const out = [], c = chance(m); for (let i = 0; i < n; i++){ const yes = Math.random() < c + .1, p = Math.max(.01, Math.min(.99, (yes ? c : 1 - c) + (Math.random() - .5) * .02)); out.push({name: SIMN[(i * 7 + m.id.length) % SIMN.length], side: Math.random() < .78 ? "BUY" : "SELL", outcome: m.outs[yes ? 0 : 1], size: Math.round(5 + Math.random() ** 2 * 3000), price: p, t: now() - i * (40e3 + Math.random() * 200e3), sim: true}); } return out; }
function simHolders(m){ return [0, 1].map(oi => SIMN.slice(oi * 6, oi * 6 + 8).map((n, i) => ({name: n, amount: Math.round(250000 / (i + 1.3) * (oi ? 1 - chance(m) : chance(m)) + 900), sim: true}))); }

/* =====================================================================================================
   v7.5: real traders of an event (name, photo, wallet) + invested / value now / PnL, from the Data API v2 trades of THIS market
   ===================================================================================================== */
const volTxt = v => "Vol " + fmt(+v || 0, 2) + " USDT";
const wShort = w => w ? w.slice(0, 6) + "…" + w.slice(-4) : "";
const pctS = v => (v > 0.04 ? "+" : v < -0.04 ? "-" : "") + fmt(Math.abs(v || 0), 1) + "%";
const sgn = v => v > 0.004 ? "up" : v < -0.004 ? "down" : "";
const pimg = o => (o && (o.profile_image_optimized || o.profile_image || o.profileImage || o.profile_image_url || o.pfp)) || "";
const avPic = (name, img, size = 34) => `<span class="pd-avw" style="width:${size}px;height:${size}px">${nameAv(name || "?", size)}${img ? `<img class="pd-avi" src="${esc(img)}" alt="" loading="lazy" decoding="async" data-oe="rm">` : ""}</span>`;
const TCACHE = {};
function normTrade(t, m){
  const oi = t.outcome_index != null ? +t.outcome_index : (t.outcome === m.outs[1] ? 1 : 0), w = t.proxy_wallet || "";
  return {w, name: nm(t.name || t.pseudonym || w), img: pimg(t), side: String(t.side || "BUY").toUpperCase(), oi: oi === 1 ? 1 : 0, outcome: t.outcome || m.outs[oi === 1 ? 1 : 0], size: +t.size || 0, price: +t.price || 0, t: (+t.timestamp || 0) * 1000};
}
/* pages = 1: the latest 40 trades (Activity); pages > 1: up to that many pages of 500 trades (money makers / losers / holders) */
async function tradesFor(m, pages = 1){
  if (!m.cid) return []; const k = pages > 1 ? m.cid : m.cid + "_l", c = TCACHE[k];
  if (c && c.pages >= pages && now() - c.t < (pages > 1 ? 25e3 : 3500)) return c.rows;
  if (c && c.pending && c.pages >= pages) return c.pending;
  const p = (async () => {
    let rows = [], cur = "", more = false;
    for (let i = 0; i < pages; i++){
      const d = await getJ(`${DAPI}/trades?condition=${m.cid}&limit=${pages > 1 ? 500 : 40}` + (cur ? "&cursor=" + encodeURIComponent(cur) : ""), {}, 12000);
      rows = rows.concat(d.data || []); const pg = d.pagination || {}; cur = pg.has_more ? pg.next_cursor : ""; more = !!cur; if (!cur) break;
    }
    const out = rows.map(t => normTrade(t, m)); TCACHE[k] = {t: now(), pages, rows: out, more}; return out;
  })();
  TCACHE[k] = Object.assign({}, c || {rows: [], t: 0}, {pages, pending: p}); p.catch(() => { if (TCACHE[k] && TCACHE[k].pending === p) delete TCACHE[k]; });
  return p;
}
/* per wallet, for THIS market: shares bought / sold and money paid / received per side, then invested, value now, PnL and ROI */
function aggTraders(rows, m){
  const px = [outPx(m, 0), outPx(m, 1)], map = new Map();
  rows.forEach(t => {
    if (!t.w) return; let a = map.get(t.w);
    if (!a) map.set(t.w, a = {w: t.w, name: t.name, img: t.img, buy: [0, 0], cost: [0, 0], sell: [0, 0], proc: [0, 0], n: 0});
    if (!a.img && t.img) a.img = t.img; a.n++;
    if (t.side === "SELL"){ a.sell[t.oi] += t.size; a.proc[t.oi] += t.size * t.price; } else { a.buy[t.oi] += t.size; a.cost[t.oi] += t.size * t.price; }
  });
  map.forEach(a => {
    a.held = [0, 1].map(i => Math.max(0, a.buy[i] - a.sell[i]));
    const sold = [0, 1].map(i => Math.min(a.sell[i], a.buy[i])), proc = [0, 1].map(i => a.sell[i] > 0 ? a.proc[i] * sold[i] / a.sell[i] : 0);
    a.invested = a.cost[0] + a.cost[1]; a.value = a.held[0] * px[0] + a.held[1] * px[1]; a.pnl = proc[0] + proc[1] + a.value - a.invested;
    a.roi = a.invested > 0 ? a.pnl / a.invested * 100 : 0; a.bought = a.buy[0] + a.buy[1];
    a.avg = [0, 1].map(i => a.buy[i] > 0 ? a.cost[i] / a.buy[i] : null);
  });
  return map;
}
function chipHtml(icon, label, val, cls = ""){ return `<span class="pd-chip"><i>${ic(icon, 12, 2)}</i><small>${esc(label)}</small><b class="num ${cls}">${val}</b></span>`; }
/* positions of one wallet in one market (Data API v2 positions): avg price, invested, value now, PnL. Cached per wallet. */
const POSC = {};
const posNorm = r => { const size = +r.current_size || +r.total_size || 0, avg = +r.avg_price || 0; return {tk: String(r.token_id || ""), oi: +r.outcome_index === 1 ? 1 : 0, size, avg, cost: +r.entry_cost_usdc || avg * size, value: +r.current_value || 0, pnl: +r.total_pnl || 0, pct: +r.percent_pnl || 0}; };
function posFor(m, w, force){
  const k = m.cid + "|" + w, c = POSC[k];
  if (c && c.pend) return c.pend;
  if (c && !force && now() - c.t < 15e3) return Promise.resolve(c.v || []);
  const prev = c && c.v;
  const p = getJ(`${DAPI}/positions?user=${w}&condition=${m.cid}&limit=20`, {}, 9000).then(d => { const v = (d.data || []).map(posNorm); POSC[k] = {t: now(), v}; return v; })
    .catch(() => { POSC[k] = {t: now(), v: prev}; return prev || []; });
  POSC[k] = {t: c ? c.t : 0, v: prev, pend: p}; return p;
}
/* ONE source of truth for a wallet's money in a market: Data API v2 positions (entry cost / current value / PnL) with "Now" re-priced from the live CLOB price.
   Used by Top Holders, Top Money Makers / Losers and the trader sheet so the same trader shows identical numbers everywhere. fb = trade-based fallback. */
function wfig(m, w, fb){
  const ps = w ? posGet(m, w) : null;
  if (ps && ps.length){
    let inv = 0, val = 0, pnl = 0;
    ps.forEach(x => { const lp = x.size > 0 ? x.size * outPx(m, x.oi) : x.value, v = lp > 0 || x.size > 0 ? lp : x.value; inv += x.cost; val += v; pnl += x.pnl + (v - x.value); });
    return {inv, val, pnl, roi: inv > 0 ? pnl / inv * 100 : 0, src: "pos"};
  }
  return fb ? {inv: fb.invested, val: fb.value, pnl: fb.pnl, roi: fb.roi, src: "agg"} : null;
}
const posGet = (m, w) => { const c = POSC[m.cid + "|" + w]; return c && c.v ? c.v : null; };
/* small pool: run fn over items, at most n at a time */
async function pool(items, n, fn){ let i = 0; await Promise.all(Array.from({length: Math.min(n, items.length)}, async () => { while (i < items.length){ const x = items[i++]; try { await fn(x); } catch {} } })); }
/* one holder row (v7.6.3, two columns side by side): rank, photo, name; under it "Invested $x", "Now $y" and the PnL (Now - Invested) */
const hcU = v => Math.abs(v) >= 1e5 ? (v < 0 ? "-" : "") + "$" + cmp(Math.abs(v)) : usd(v);
function holderCard(h, i, oi, m, byW){
  const px = outPx(m, oi), a = byW && h.addr ? byW.get(h.addr) : null, f = h.addr ? wfig(m, h.addr, a) : null;
  const avg = a && a.avg[oi] != null ? a.avg[oi] : null, val0 = h.amount * px, inv = f ? f.inv : avg != null ? avg * h.amount : null, val = f ? f.val : val0, pnl = f ? f.pnl : inv != null ? val0 - inv : null;
  return `<div class="pd-hc pd-hcr pd-hcc ${oi ? "dn" : "up"}" ${h.addr ? `data-pw="${esc(h.addr)}" data-pwn="${esc(h.name)}" data-pwi="${esc(h.img || "")}" role="button" tabindex="0"` : ""}>
    <div class="pd-hcc-h"><span class="pd-hn">${i + 1}</span>${avPic(h.name, h.img, 24)}<b>${esc(h.name)}</b></div>
    <div class="pd-hcc-b"><small>Invested <span class="num">${inv != null ? hcU(inv) : "--"}</span></small><small>Now <span class="num">${hcU(val)}</span></small>${pnl != null ? `<small class="pd-hcc-p num ${sgn(pnl)}">${pnl > 0.004 ? "+" : pnl < -0.004 ? "-" : ""}${hcU(Math.abs(pnl))}</small>` : ""}</div></div>`;
}
/* one money maker / loser card */
function traderCard(a, i, m, kind){
  const sides = [0, 1].filter(k => a.buy[k] > 0), f = wfig(m, a.w, a) || {inv: a.invested, pnl: a.pnl, roi: a.roi};
  return `<div class="pd-hc pd-tcd ${kind}" data-pw="${esc(a.w)}" data-pwn="${esc(a.name)}" data-pwi="${esc(a.img || "")}" role="button" tabindex="0">
    <div class="pd-hc-h"><span class="pd-hn">${i + 1}</span>${avPic(a.name, a.img, 38)}<div class="pd-hc-m"><b>${esc(a.name)}</b><small>${i === 0 ? `<em class="pd-top-b ${kind}">${ic(kind === "mk" ? "crown" : "down", 11, 2.2)}${kind === "mk" ? "Top money maker" : "Biggest loss"}</em>` : esc(wShort(a.w))}</small></div><div class="pd-hc-v"><b class="num ${sgn(f.pnl)}">${usdS(f.pnl)}</b><small class="num ${sgn(f.pnl)}">${pctS(f.roi)} ROI</small></div></div>
    <div class="pd-hc-s">${chipHtml("wallet", "Invested", usd(f.inv))}${chipHtml("pie", "Avg odds", sides.map(k => `${esc(short(m.outs[k]))} ${cents(a.avg[k])}`).join(" · ") || "--")}${chipHtml("layers", "Bought", sides.map(k => `${shr(a.buy[k])} ${esc(short(m.outs[k]))}`).join(" · ") || "--")}</div></div>`;
}
/* bottom sheet with a trader's profile: photo, name, wallet, links, stats and their trades in this event */
const isW = w => /^0x[0-9a-f]{40}$/i.test(String(w || ""));
function traderSheet(w, name, img, m, extra = []){
  w = String(w || "").trim(); const wl = w.toLowerCase(), pmUrl = isW(wl) ? "https://polymarket.com/profile/" + wl : "https://polymarket.com/profile/" + encodeURIComponent(w);
  const mine = () => (((TCACHE[m.cid] || {}).rows || []).concat((TCACHE[m.cid + "_l"] || {}).rows || [], extra)).filter((t, i, arr) => t.w === w && arr.findIndex(x => x.t === t.t && x.size === t.size && x.price === t.price && x.w === t.w && x.side === t.side) === i).sort((x, y) => y.t - x.t);
  const stat = (l, v, c = "") => `<div><span>${l}</span><b class="num ${c}">${v}</b></div>`;
  const gridIn = g => stat("Invested", usd(g.inv)) + stat("Value now", usd(g.val)) + stat("PnL", usdS(g.pnl), sgn(g.pnl)) + stat("ROI", pctS(g.roi), sgn(g.roi));
  let own = null, ps = null, loading = !!m.cid;
  const body = rows => {
    const a = aggTraders(rows, m).get(w), nm0 = name || (rows[0] && rows[0].name) || wShort(w), im = img || (rows[0] && rows[0].img) || "";
    const g = wfig(m, w, a);
    return `<div class="pd-pf"><div class="pd-pf-h">${avPic(nm0, im, 64)}<div><b>${esc(nm0)}</b><span class="num">${esc(wShort(w))}</span></div></div>
    <a class="btn btn-primary pd-pf-l" href="${esc(pmUrl)}" target="_blank" rel="noopener noreferrer">View on Polymarket ${ic("share", 15)}</a>
    ${isW(wl) ? `<button type="button" class="btn pd-pf-l pd-pf-l2" data-fullprof>View full profile ${ic("user", 15)}</button>` : ""}
    ${g ? `<div class="pd-pf-g" data-pfg>${gridIn(g)}</div>` : ""}
    <h4 class="pd-pf-t">Trades in this event</h4>${rows.length ? `<div class="pd-pf-r">${rows.slice(0, 25).map(t => `<div><span>${t.side === "SELL" ? "Sold" : "Bought"} <em class="num ${t.oi ? "down" : "up"}">${shr(t.size)} ${esc(short(t.outcome))}</em> worth <span class="num">${usd(t.size * t.price)}</span> at <span class="num">${cents(t.price)}</span></span><small>${ago(t.t)}</small></div>`).join("")}</div>` : loading ? '<div class="pd-ch-empty" style="height:60px"><span class="pd-spin"></span></div>' : `<div class="pd-fine">No trades from this trader in this event.</div>`}
    <div class="pd-fine">Position figures are the wallet\u2019s real holdings in this market, refreshed live.</div></div>`;
  };
  const merge = () => { const r = mine(), seen = new Set(r.map(t => t.t + "|" + t.size + "|" + t.side)); (own || []).forEach(t => { const k = t.t + "|" + t.size + "|" + t.side; if (!seen.has(k)){ seen.add(k); r.push(t); } }); return r.sort((x, y) => y.t - x.t); };
  U.sheet("Trader profile", body(merge()), el => {
    const redraw = () => { const box = el.querySelector(".pd-pf"); if (box) box.outerHTML = body(merge()); };
    (el.querySelector(".sheet-b") || el).addEventListener("click", e => { if (e.target.closest("[data-fullprof]")){ hap(6); if (window.PDX && PDX.openProfile){ try { PDX.openProfile(wl, {name, img}); return; } catch (er) { console.error(er); } } traderPage(wl, name, img); } });
    if (!m.cid){ loading = false; return; }
    const tr = getJ(`${DAPI}/trades?condition=${m.cid}&user=${wl}&limit=50`, {}, 12000).then(d => (d.data || []).map(t => normTrade(t, m))).catch(() => null)
      .then(async r => { if (r && r.length) return r; const d = await getJ(`${DAPI}/activity?user=${wl}&condition=${m.cid}&limit=50`, {}, 12000).catch(() => null); return ((d && d.data) || []).filter(t => String(t.type || "TRADE").toUpperCase() === "TRADE").map(t => normTrade(t, m)); });
    tr.then(r => { own = (r || []).map(t => Object.assign({}, t, {w})); redraw(); });
    posFor(m, wl).then(r => { ps = r; redraw(); });
    Promise.all([tr, posFor(m, wl)]).finally(() => { loading = false; redraw(); });
    /* live: re-price from the CLOB every 2.5 s, re-read the wallet's positions every ~10 s while the sheet is open */
    let n = 0; const iv = setInterval(() => {
      if (!el.isConnected){ clearInterval(iv); return; } if (document.hidden) return; n++;
      const refresh = () => { const a = aggTraders(merge(), m).get(w), g = wfig(m, w, a), box = el.querySelector("[data-pfg]"); if (g && box){ const h = gridIn(g); if (box.innerHTML !== h) box.innerHTML = h; } else if (g) redraw(); };
      if (n % 4 === 0) posFor(m, wl, true).then(r => { ps = r; refresh(); }); else refresh();
    }, 2500);
  });
}
/* full-screen trader page: stats, open positions and recent activity from the Data API v2; the back arrow returns to where the user was */
function traderPage(w, name, img){
  const el = document.createElement("div"); el.className = "pd-fp"; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", "Trader profile");
  const nm0 = name || wShort(w), spin = '<div class="pd-ch-empty" style="height:80px"><span class="pd-spin"></span></div>';
  el.innerHTML = `<div class="pd-fp-in"><header class="pd-head"><button type="button" class="pd-ib" data-fpback aria-label="Back">${ic("back", 22)}</button><h1>Trader profile</h1><span class="pd-ib"></span></header>
    <div class="pd-fp-id">${avPic(nm0, img, 64)}<div><b>${esc(nm0)}</b><span class="num">${esc(wShort(w))}</span><a class="pd-fp-pm" href="https://polymarket.com/profile/${esc(w)}" target="_blank" rel="noopener noreferrer">Polymarket ${ic("share", 12)}</a></div></div>
    <div class="pd-pf-g pd-fp-g" data-fpst><div><span>Positions value</span><b class="num">--</b></div><div><span>Open positions</span><b class="num">--</b></div><div><span>Open PnL</span><b class="num">--</b></div></div>
    <div class="pd-tabs" role="tablist"><button type="button" role="tab" data-fpt="pos" class="on">Positions</button><button type="button" role="tab" data-fpt="act">Activity</button></div>
    <div data-fpb>${spin}</div></div>`;
  document.body.appendChild(el); requestAnimationFrame(() => el.classList.add("show"));
  const D = {pos: null, act: null}, st = {tab: "pos"}, q = s => el.querySelector(s);
  const close = () => { document.removeEventListener("keydown", onKey); removeEventListener("hashchange", close); el.classList.remove("show"); setTimeout(() => el.remove(), 180); };
  const onKey = e => { if (e.key === "Escape") close(); };
  document.addEventListener("keydown", onKey); addEventListener("hashchange", close);
  const link = x => x.event_slug || x.slug ? `href="#/predict/m/${encodeURIComponent(x.event_slug || x.slug)}" data-fpgo` : "";
  const empty = t => `<div class="pd-fine pd-fp-e">${t}</div>`;
  function draw(){
    const box = q("[data-fpb]"); if (!box) return; const L = D[st.tab];
    if (L === undefined || L === null){ box.innerHTML = spin; return; }
    if (L === false){ box.innerHTML = `<div class="pd-err"><b>Couldn't load</b><span>Check your connection and try again.</span><button type="button" class="btn btn-primary" data-fpretry>Retry</button></div>`; return; }
    if (st.tab === "pos") box.innerHTML = L.length ? `<div class="pd-fp-l">${L.map(x => { const o = +x.outcome_index === 1 ? 1 : 0, pct = +x.percent_pnl || 0; return `<a class="pd-fp-c" ${link(x)}><div class="pd-fp-t">${esc(x.title || x.event_title || "Market")}</div><div class="pd-fp-m"><span class="pd-pill ${o ? "no" : "yes"}">${esc(short(x.outcome || (o ? "No" : "Yes")))}</span><span class="num">${shr(+x.current_size || 0)} sh · avg ${cents(+x.avg_price || 0)}</span><b class="num">${usd(+x.current_value || 0)}</b><em class="num ${sgn(pct)}">${pctS(pct)}</em></div></a>`; }).join("")}</div>` : empty("No open positions.");
    else box.innerHTML = L.length ? `<div class="pd-fp-l">${L.map(x => { const ty = String(x.type || "TRADE").toUpperCase(), tr = ty === "TRADE", o = +x.outcome_index === 1 ? 1 : 0, lab = tr ? (String(x.side).toUpperCase() === "SELL" ? "Sell" : "Buy") : ty.charAt(0) + ty.slice(1).toLowerCase(); return `<a class="pd-fp-c" ${link(x)}><div class="pd-fp-t">${esc(x.title || "Market")}</div><div class="pd-fp-m"><b class="${lab === "Sell" ? "down" : tr ? "up" : ""}">${esc(lab)}</b>${x.outcome ? `<span class="pd-pill ${o ? "no" : "yes"}">${esc(short(x.outcome))}</span>` : ""}<span class="num">${tr ? `${shr(+x.size || 0)} sh worth ${usd(+x.usdc_size || (+x.size || 0) * (+x.price || 0))} at ${cents(+x.price || 0)}` : usd(+x.usdc_size || 0)}</span><small>${ago((+x.timestamp || 0) * 1000)}</small></div></a>`; }).join("")}</div>` : empty("No activity yet.");
  }
  function stats(){
    const P = D.pos || [], pnl = P.reduce((qq, x) => qq + (+x.total_pnl || 0), 0), cells = q("[data-fpst]").children;
    if (D.val != null) cells[0].querySelector("b").textContent = usd(D.val);
    if (D.pos){ cells[1].querySelector("b").textContent = String(P.length); const b = cells[2].querySelector("b"); b.textContent = Math.abs(pnl) >= 1e5 ? (pnl < 0 ? "-" : "+") + "$" + fmt(Math.abs(pnl) / 1e3, 1) + "K" : usdS(pnl); b.className = "num " + sgn(pnl); }
  }
  function load(){
    const base = `${DAPI}`;
    getJ(`${base}/value?user=${w}`, {}, 9000).then(d => { D.val = +((d.data || {}).value) || 0; stats(); }).catch(() => {});
    getJ(`${base}/positions?user=${w}&sizeThreshold=0.1&limit=50`, {}, 12000).then(d => { D.pos = (d.data || []).sort((a, b) => (+b.current_value || 0) - (+a.current_value || 0)); stats(); if (st.tab === "pos") draw(); }).catch(() => { D.pos = false; if (st.tab === "pos") draw(); });
    getJ(`${base}/activity?user=${w}&limit=50`, {}, 12000).then(d => { D.act = d.data || []; if (st.tab === "act") draw(); }).catch(() => { D.act = false; if (st.tab === "act") draw(); });
  }
  el.addEventListener("click", e => {
    const t = e.target;
    if (t.closest("[data-fpback]")){ hap(6); close(); return; }
    const tb = t.closest("[data-fpt]"); if (tb){ st.tab = tb.dataset.fpt; el.querySelectorAll("[data-fpt]").forEach(x => x.classList.toggle("on", x === tb)); hap(6); draw(); return; }
    if (t.closest("[data-fpretry]")){ D.pos = D.act = null; draw(); load(); return; }
    if (t.closest("[data-fpgo]")){ close(); try { U.closeLayer && U.closeLayer(); } catch {} }
  });
  load(); draw();
}

function detailScreen(key, mid){
  let root, ev = EV.get(key) || null, sel = 0, tf = sessionStorage.getItem("pd_tf") || "1d", tab = "book", panel = null, pagePanel = null, sheetPanel = null, closeWS = null, offs = [], timers = [], loadErr = null;
  /* v8.2.2: the trade form opens as a popup from the bottom Buy Up / Buy Down buttons (Market by default, Limit selectable) */
  function openTrade(focus){
    if (!cfg().enabled) return toast("Prediction market is under maintenance", "info");
    if (sheetPanel){ sheetPanel.render(); return; }
    hap(10);
    U.sheet("Trade", `<div class="pd-qs pd-qtr" data-tp></div>`, el => {
      el.style.maxHeight = "calc(100vh - 88px)";
      sheetPanel = tradePanel(el.querySelector("[data-tp]"), st, {sheet: true, noConfirm: true, onOi: () => { renderTab(); }, onDone: r => { if (r && (r.fill || r.order)) setTimeout(() => U.closeLayer(), 700); }});
      panel = sheetPanel; panel.render();
      if (focus){ const a = el.querySelector("[data-amt],[data-ssh]"); if (a) setTimeout(() => a.focus({preventScroll: true}), 320); }
    }, () => { sheetPanel = null; st.amt = ""; st.sh = ""; st.exact = null; panel = pagePanel; if (panel && panel.host && panel.host.isConnected) panel.render(); });
  }
  let trades = [], holders = null, related = null, chartTok = "", series = [], cmtOff = null, cmtBox = null;
  let deep = null, deepX = [], deepXd = false, pmode = "price", probHist = [], probRec = [], probT = 0, tgEl = null, volT = 0;
  let rd = null, roundDone = false, startPx = null, slEl = null, svEl = null, rPoll = 0, shown = "", endPx = null, fsx = null, rollT = 0, rtry = 0;
  const keyRound = roundOf({slug: String(key)});
  const phase = () => !rd ? "" : now() < rd.t0 * 1000 ? "next" : now() < rd.t1 * 1000 ? "live" : "past";
  const st = {ev, m: null, oi: 0, side: "buy", type: "market", unit: "usd", amt: "", sh: "", lp: null};
  const $ = s => root ? root.querySelector(s) : null;
  const html = `<div class="pd-page pd-det">${backHead("Market", `<button class="pd-ib" data-share aria-label="Share market">${ic("share", 20)}</button>`)}<div id="pdDet">${skelDet()}</div></div>`;
  function skelDet(){ return `<div class="pd-skel"><div class="pd-dh"><span class="pd-img lg sk"></span><span class="sk sk-t" style="height:44px"></span></div><span class="sk" style="display:block;height:34px;width:40%;margin:14px 0"></span><span class="sk" style="display:block;height:190px"></span></div>`; }
  function selM(){ return ev.markets[sel] || ev.markets[0]; }
  function pickInitial(){
    sel = 0; if (mid){ const i = ev.markets.findIndex(m => m.id === String(mid)); if (i >= 0) sel = i; }
    try { const pf = JSON.parse(sessionStorage.getItem("pd_prefill") || "null"); if (pf && ev.markets.some(m => m.id === pf.mid)){ sel = ev.markets.findIndex(m => m.id === pf.mid); st.oi = pf.oi; st.type = "limit"; st.lp = Math.round(pf.price * 1000) / 10; st.side = pf.side || "buy"; } sessionStorage.removeItem("pd_prefill"); } catch {}
    st.ev = ev; st.m = selM();
  }
  function render(){
    const box = $("#pdDet"); if (!box) return;
    if (!ev && loadErr && keyRound){ shellRound(box); return; }
    if (!ev){ box.innerHTML = loadErr ? `<div class="pd-err">${ic("info", 34, 1.4)}<b>Couldn't load this market</b><span>${esc(/fetch|network|abort/i.test(loadErr.message || "") ? "Network error. Check your connection and try again." : loadErr.message || "Network error")}</span><button type="button" class="btn btn-primary" data-retry>Retry</button></div>` : skelDet(); return; }
    const m = selM(), multi = ev.markets.length > 1, c = chance(m); rd = roundOf(ev); roundDone = false; shown = phase(); endPx = null; if (rd && shown !== "live") startPx = null;
    const hero = rd ? roundHeroHtml(m, c) : `<section class="pd-sec pd-hero"><div class="pd-chance">${multi ? `<span class="pd-chname">${esc(m.gt || m.q)}</span>` : ""}<b class="num" data-dch>${chancePct(c)}</b><span>chance</span><em class="num ${m.chg >= 0 ? "up" : "down"}" data-dchg>${m.chg ? (m.chg >= 0 ? "▲" : "▼") + " " + Math.abs(Math.round(m.chg * 100)) + "%" : ""}</em></div>
      <div class="pd-chart" id="pdChart"><div class="pd-ch-empty" style="height:190px"><span class="pd-spin"></span></div></div>
      ${multi ? `<div class="pd-legend" id="pdLeg"></div>` : ""}
      <div class="pd-tfs" role="tablist">${TFS.map(([k, l]) => `<button type="button" role="tab" data-tf="${k}" class="${k === tf ? "on" : ""}">${l}</button>`).join("")}</div></section>`;
    box.innerHTML = `<div class="pd-dh">${img(ev.img, "pd-img lg")}<div><h2 class="pd-dt">${esc(rd ? rTitle(rd) : ev.title)}</h2>${rd ? `<div class="pd-dmeta"><span class="num" data-rvol>${volTxt(ev.vol)}</span>${tagHtml(shown)}</div>` : `<div class="pd-dmeta"><span class="num" data-rvol>${volTxt(ev.vol)}</span><span>${ic("clock", 12)}${cdEl(m.end || ev.end)}</span>${ev.closed || m.closed ? '<span class="pd-tag">Closed</span>' : '<span class="pd-tag live"><i class="pd-live"></i>Live</span>'}</div>`}</div></div>
      ${rd ? roundStripHtml(rd) : ""}
      ${hero}
      ${multi ? `<section class="pd-sec"><h3 class="pd-h3">Outcomes <small>${ev.markets.length}</small></h3><div class="pd-outs" id="pdOuts">${outsHtml()}</div></section>` : ""}
      <section class="pd-sec pd-trade" id="pdTrade" hidden></section>
      <div id="pdMine"></div>
      <section class="pd-sec"><div class="pd-tabs" role="tablist">${[["book", "Order Book"], ["activity", "Activity"], ["holders", "Top Holders"], ["makers", "Top Money Makers"], ["losers", "Top Losers"], ...(window.PSOC && (ev.cc == null || ev.cc > 0) ? [["comments", "Comments"]] : []), ["rules", "Rules"]].map(([k, l]) => `<button type="button" role="tab" data-tab="${k}" class="${k === tab ? "on" : ""}">${l}</button>`).join("")}</div><div id="pdTab"></div></section>
      <section class="pd-sec"><h3 class="pd-h3">Related markets</h3><div id="pdRel"><div class="pd-spin"></div></div></section>
      <div class="pd-sticky" id="pdSticky">${[0, 1].map(i => `<button type="button" class="pd-ynb ${i ? "no" : "yes"}" data-stk="${i}"><span>Buy ${esc(short(m.outs[i]))}</span><b class="num" data-stp="${i}">${cents(buyPx(m, i))}</b></button>`).join("")}</div>`;
    pagePanel = tradePanel($("#pdTrade"), st, {simple: true, onOi: () => { renderTab(); }});
    if (sheetPanel){ panel = sheetPanel; panel.render(); } else { panel = pagePanel; panel.render(); }
    renderMine(); renderTab(); renderRel();
    if (rd){ mountRoundChart(); stripInit(); } else loadChart();
  }
  /* ---- round hero: live price, start price, countdown, app chart (timeframes + indicators); upcoming and finished rounds have their own states ---- */
  const tagHtml = ph => ph === "live" ? `<span class="pd-tag live" data-rtag><i class="pd-live"></i>Live</span>` : ph === "next" ? `<span class="pd-tag" data-rtag>Upcoming</span>` : `<span class="pd-tag" data-rtag>${ev && winnerOf(ev) != null ? "Resolved" : "Ended"}</span>`;
  function roundHeroHtml(m, c){
    const ph = phase(), cdT = (ph === "next" ? rd.t0 : rd.t1) * 1000 - now();
    const top = ph === "past"
      ? `<div class="pd-rh-p"><span>Final price</span><b class="num" data-rpx>--</b><em class="num" data-rdl></em></div><div class="pd-rh-cd"><span>Result</span><b class="num" data-rwin>--</b></div>`
      : `<div class="pd-rh-p"><span>${esc(rd.a.name)} price</span><b class="num" data-rpx>--</b><em class="num" data-rdl></em></div><div class="pd-rh-cd"><span data-rcl>${ph === "next" ? "Starts in" : "Ends in"}</span><b class="num" data-rcd>${mmss(cdT)}</b></div>`;
    const meta = ph === "past" ? `<span>Start price <b class="num" data-rsp>--</b></span><span>End price <b class="num" data-rep>--</b></span>` : `<span>Start price <b class="num" data-rsp>--</b></span><span>${esc(m.outs[0])} <b class="num up" data-dch>${chancePct(c)}</b></span>`;
    /* v7.1: the chart (interval row + indicator bar) lives in its own card under the compact price card */
    const chart = ph === "past" ? `<section class="pd-sec pd-chc"><div id="pdRC" class="pd-pch"><div class="pd-ch-empty" style="height:210px"><span class="pd-spin"></span></div></div></section>` : `<section class="pd-sec pd-chc"><div id="pdRC" style="height:280px"></div></section>`;
    return `<section class="pd-sec pd-rh"><div class="pd-rh-top">${top}</div>
      <div class="pd-rc-bar"><i data-rcbar="${rd.t0},${rd.t1}"></i></div>
      <div class="pd-rh-meta">${meta}</div>
      <div class="pd-fine" data-rres>${ph === "next" ? "This round has not started yet. You can already buy; the start price is set when it begins." : ""}</div></section>${chart}`;
  }
  function mountRoundChart(){
    const host = $("#pdRC"); if (!host) return;
    if (phase() === "past"){ loadPast(); if (winnerOf(ev) == null){ rPoll = 0; pollRound(); } updateRound(); return; }
    if (!window.CH) return;
    try { CH.mount(host, {sym: rd.sym, tf: sessionStorage.getItem("tf_ch3") || "1m", indicators: true, compact: true, tfbar: true, mode: "none", height: "280px", tfs: ["1s", "1m", "5m", "15m", "1h", "4h", "1d"]}); } catch (e){ console.warn(e); }
    /* drags that start on the chart pan / scale the chart only; the page does not scroll (touch-action:none in css + this guard) */
    const cw = host.closest(".chart-wrap"); if (cw && !cw._pdTm){ cw._pdTm = 1; cw.addEventListener("touchmove", e => { if (e.target && e.target.closest && e.target.closest(".lqpop,.ip-body")) return; if (e.cancelable) e.preventDefault(); }, {passive: false}); }   /* v8.2.3: help popups inside the chart still scroll */
    if (phase() === "live") startPrice(rd).then(v => { if (phase() === "live"){ startPx = v != null ? v : livePx(rd.sym); updateRound(); } });
    updateRound(); cancelAnimationFrame(fr); fr = requestAnimationFrame(frameLoop);
  }
  /* finished round: start and end price from 1-minute prices, plus a small chart of the round */
  async function loadPast(){
    const r = rd; if (!r) return;
    const [sp, cl] = await Promise.all([startPrice(r), roundCloses(r)]); if (!root || rd !== r) return;
    let ep = await priceAt(r.sym, r.t1); if (!root || rd !== r) return;
    if (ep == null && cl.length) ep = cl[cl.length - 1][1];
    startPx = sp != null ? sp : cl[0] ? cl[0][2] : null; endPx = ep;
    const host = $("#pdRC"); if (host) host.innerHTML = cl.length && startPx != null ? pastChartSvg(cl, startPx, endPx, r, host.clientWidth || 340, fp) : `<div class="pd-ch-empty" style="height:120px">Price chart unavailable for this round</div>`;
    updateRound();
  }
  function stripInit(){
    const rs = $("#pdRs"); if (!rs || !rd) return; const r = rd, live = rStart(r.iv), step = r.iv * 60;
    const c = rs.querySelector(".pd-rch.on"), sc = rs.querySelector(".pd-rs-c"); if (c && sc) sc.scrollLeft = Math.max(0, c.offsetLeft - (sc.clientWidth - c.offsetWidth) / 2);
    for (let k = -4; k < 0; k++){ const t = live + k * step; loadRoundAt(r.a, r.iv, t).then(e => { const el = root && root.querySelector(`[data-rcs="${t}"]`); if (!el) return; const w = winnerOf(e); el.innerHTML = w == null ? "Resolving" : `<span class="${w ? "down" : "up"}">${w ? "\u25BC" : "\u25B2"} ${esc(e.markets[0].outs[w])}</span>`; }).catch(() => {}); }
  }
  const fp = v => { if (v == null) return "--"; try { const pr = window.M && M.fmtPx && M.get && M.get(rd.sym); if (pr) return M.fmtPx(pr, v); } catch {} return fmt(v, 2); };
  /* v7.0: the Start line / label and the start-time marker are HTML overlays, so they are re-placed on EVERY animation frame
     (right after the chart repaints) from the chart's own price-to-y mapping. They cannot drift when the chart autoscales, pans or resizes. */
  let slY = NaN, slX = NaN, slT = "", slE = "", fr = 0;
  function placeLines(){
    const g = window.CH && CH.geo && CH.geo(); const wrap = g && g.el && g.el.parentElement;
    if (!wrap || !rd || pmode !== "price"){ if (slEl) slEl.style.display = "none"; if (svEl) svEl.style.display = "none"; slY = slX = NaN; ensureToggle(); return; }
    if (!slEl || !slEl.isConnected){ slEl = document.createElement("div"); slEl.className = "pd-sl"; slEl.innerHTML = "<i></i><span></span>"; wrap.appendChild(slEl); svEl = document.createElement("div"); svEl.className = "pd-sv"; svEl.innerHTML = "<span></span>"; svEl.firstChild.textContent = "End " + clockET(rd.t1); wrap.appendChild(svEl); slY = slX = NaN; slT = slE = ""; }
    ensureToggle();
    const y = startPx == null ? null : g.p2y(startPx), txt = "Start " + fp(startPx);
    if (y == null || isNaN(y)){ slEl.style.display = "none"; slY = NaN; }
    else {
      /* start price outside the visible range: keep a small arrow chip at the edge instead of losing it */
      const out = y < 0 ? "up" : y > g.h ? "down" : "", yy = out === "up" ? 12 : out === "down" ? g.h - 12 : y;
      if (slEl.style.display === "none") slEl.style.display = "";
      if (!(Math.abs(yy - slY) <= .04)){ slEl.style.transform = "translateY(" + (yy - .75).toFixed(2) + "px)"; slY = yy; }
      if (out !== slE){ slE = out; slEl.className = "pd-sl" + (out ? " edge " + out : ""); }
      const lab = out ? (out === "up" ? "▲ " : "▼ ") + txt : txt; if (lab !== slT){ slT = lab; slEl.lastChild.textContent = lab; }
    }
    /* v7.5: the vertical line marks the exact END time of the round (it used to mark the start) */
    let x = null; try { x = g.t2x(rd.t1); } catch {}
    /* the Start line stops at the End line (it must not run on to the right, over the price scale) */
    const sw = x == null || isNaN(x) || x > g.pw ? g.pw : Math.max(0, x), swp = Math.round(sw) + "px"; if (slEl.style.width !== swp){ slEl.style.width = swp; slEl.style.right = "auto"; }
    if (x == null || isNaN(x) || x < 0 || x > g.pw){ svEl.style.display = "none"; slX = NaN; } else { if (svEl.style.display === "none") svEl.style.display = ""; if (!(Math.abs(x - slX) <= .04)){ svEl.style.transform = "translateX(" + x.toFixed(2) + "px)"; slX = x; } }
  }
  /* v7.5: small fixed control under the chart's auto-fit "A" button: switch between the price chart and the Up / Down probability chart */
  function ensureToggle(){
    if (!rd || !root) return; const sec = $(".pd-chc"); if (!sec) return;
    const g = window.CH && CH.geo && CH.geo(), wrap = pmode === "price" && g && g.el && g.el.parentElement, parent = wrap || sec;
    if (!tgEl){ tgEl = document.createElement("button"); tgEl.type = "button"; tgEl.setAttribute("data-ptg", ""); tgEl.onclick = e => { e.stopPropagation(); setPmode(pmode === "price" ? "prob" : "price"); }; }
    if (tgEl.parentElement !== parent) parent.appendChild(tgEl);
    const cls = "pd-ptg" + (wrap ? "" : " sec") + (pmode === "prob" ? " on" : ""); if (tgEl.className !== cls){ tgEl.className = cls; }
    const lab = pmode === "price" ? "%" : "$", al = pmode === "price" ? "Show Up / Down probability chart" : "Show price chart", tx = pmode === "price" ? "See odds %" : "See price $";
    if (tgEl.dataset.m !== pmode){ tgEl.dataset.m = pmode; tgEl.innerHTML = `<i>${lab}</i><span>${tx}</span>`; tgEl.setAttribute("aria-label", al); tgEl.title = al; }
  }
  function setPmode(mo){
    const sec = $(".pd-chc"); if (!sec || !rd) return; if (fsx) closeFS(true);
    const host = $("#pdRC"), box = host && (host.closest(".ch3-box") || host); pmode = mo; hap(8);
    let pb = $("#pdProb");
    if (mo === "prob"){
      if (box) box.style.display = "none";
      if (!pb){ pb = document.createElement("div"); pb.id = "pdProb"; pb.className = "pd-prob"; pb.innerHTML = '<div class="pd-pbh"><span class="up"><i></i>Up <b class="num" data-pbu>--</b></span><span class="down"><i></i>Down <b class="num" data-pbd>--</b></span><small>Odds over time</small></div><div id="pdPC" class="pd-pcbox"><div class="pd-ch-empty" style="height:250px"><span class="pd-spin"></span></div></div>'; sec.appendChild(pb); }
      pb.hidden = false; ensureToggle(); drawProb(); loadProbHist();
    } else {
      if (pb) pb.hidden = true; if (box) box.style.display = ""; ensureToggle();
      setTimeout(() => { try { CH.resize(); } catch {} }, 30); setTimeout(() => { try { CH.resize(); } catch {} }, 300);
    }
  }
  let probLoad = 0;
  async function loadProbHist(){
    const r = rd, m = selM(); if (!r || !m || !m.tokens[0] || now() < r.t0 * 1000) return;
    try {
      const d = await getJ(`${CLOB}/prices-history?market=${m.tokens[0]}&startTs=${r.t0 - 120}&endTs=${Math.min(r.t1 + 60, Math.floor(now() / 1000) + 30)}&fidelity=1`);
      if (!root || rd !== r) return; probHist = (d.history || []).map(p => [p.t * 1000, +p.p]).filter(p => p[1] >= 0); probLoad = now();
    } catch {}
    drawProb();
  }
  function probPts(){
    const t0 = rd.t0 * 1000, t1 = rd.t1 * 1000, out = []; let pre = null;
    probHist.forEach(p => { if (p[0] < t0) pre = p; else if (p[0] <= t1 + 5e3) out.push(p); });
    if (pre) out.unshift([t0, pre[1]]);
    const lastT = out.length ? out[out.length - 1][0] : 0;
    probRec.forEach(p => { if (p[0] > lastT && p[0] >= t0 && p[0] <= t1) out.push(p); });
    const w = winnerOf(ev); if (phase() === "past" && w != null && (!out.length || out[out.length - 1][1] !== (w ? 0 : 1))) out.push([t1, w ? 0 : 1]);
    return out;
  }
  function drawProb(){
    const pb = $("#pdProb"), box = $("#pdPC"); if (!pb || !box || pmode !== "prob" || !rd) return;
    const tip = box.querySelector(".pd-ch-tip"); if (tip && tip.style.display !== "none") return;
    const m = selM(), c = chance(m), pts = probPts(), t0 = rd.t0 * 1000, t1 = rd.t1 * 1000, ph = phase();
    if (ph === "live" && (!pts.length || pts[pts.length - 1][0] < now() - 1500)) pts.push([Math.min(now(), t1), c]);
    setTxt2(pb.querySelector("[data-pbu]"), chancePct(c)); setTxt2(pb.querySelector("[data-pbd]"), chancePct(1 - c));
    drawChart(box, [{name: "Up", color: "var(--up)", pts}, {name: "Down", color: "var(--down)", pts: pts.map(p => [p[0], 1 - p[1]])}],
      {pct: true, h: 250, t0, t1, ref: .5, end: true, label: "Up and Down odds over time", empty: ph === "next" ? "The round has not started yet" : "No odds history yet",
       ticks: [[t0, clockET(rd.t0), "start"], [(t0 + t1) / 2, clockET((rd.t0 + rd.t1) / 2)], [t1, clockET(rd.t1) + " ET", "end"]]});
  }
  /* live odds recorded while this page is open (fallback / gap filler for the probability chart) + volume refresh */
  function probTick(){
    if (!rd || !ev || !root) return; const t = now(), ph = phase();
    if (ph === "live" && t - probT > 2500){ probT = t; const c = chance(selM()); probRec.push([t, c]); if (probRec.length > 900) probRec.splice(0, probRec.length - 900); if (pmode === "prob"){ if (t - probLoad > 20e3){ probLoad = t; loadProbHist(); } else drawProb(); } }
    else if (ph === "next" && pmode === "prob" && t - probT > 4000){ probT = t; drawProb(); }
  }
  /* header volume. Polymarket shows Gamma's event volume in US dollars (checked on polymarket.com: resolved rounds show exactly Gamma's number; for a live round Gamma lags, so its page under-counts).
     The Data API live-volume is counted in SHARES (not dollars), so it is not used as the figure. Live / upcoming rounds: dollar volume = sum of size x price over the market's trades (Data API v2),
     refreshed every ~12 s, plus the shares traded since then (live-volume, cheap, polled ~4 s) at the average price; never lower than Gamma's number. Resolved rounds: Gamma's final volume. */
  let volBusy = 0, vsum = null;
  async function sumTrades(cid){
    let usd = 0, sh = 0, cur = "";
    for (let i = 0; i < 8; i++){
      const d = await getJ(`${DAPI}/trades?condition=${cid}&limit=500` + (cur ? "&cursor=" + encodeURIComponent(cur) : ""), {}, 8000);
      (d.data || []).forEach(t => { usd += (+t.size || 0) * (+t.price || 0); sh += +t.size || 0; }); const pg = d.pagination || {}; cur = pg.has_more ? pg.next_cursor : ""; if (!cur) break;
    }
    return {usd, sh};
  }
  async function refreshVol(){
    if (!ev || !root || document.hidden || (volBusy && now() - volBusy < 6000)) return;
    const e0 = ev, cid = e0.markets && e0.markets[0] && e0.markets[0].cid; volBusy = now();
    try {
      const live = rd && phase() !== "past";
      const [g, lv] = await Promise.all([getJ(`${GAMMA}/events?slug=${encodeURIComponent(e0.slug)}`, {}, 6000).catch(() => null), live && e0.id ? getJ(`${DAPI}/live-volume?id=${encodeURIComponent(e0.id)}`, {}, 6000).catch(() => null) : null]);
      if (!root || ev !== e0) return;
      const e = g && g[0], gv = e ? (+e.volume || (e.markets || []).reduce((q, x) => q + (+x.volumeNum || +x.volume || 0), 0)) : 0, lsh = lv && lv.data ? +lv.data.taker_volume_total : NaN;
      let v = gv;
      if (live){
        if (cid && lsh > 0){
          if (!vsum || vsum.cid !== cid || now() - vsum.t > 12000 || lsh < vsum.lsh){ try { const r = await sumTrades(cid); vsum = {cid, t: now(), usd: r.usd, sh: r.sh, lsh}; } catch {} }
          if (vsum && vsum.cid === cid) v = Math.max(gv, vsum.usd + Math.max(0, lsh - vsum.lsh) * (vsum.sh ? vsum.usd / vsum.sh : 0.5));
        }
      } else if (!(gv > 0) && cid){ try { v = (await sumTrades(cid)).usd; } catch {} }
      if (!root || ev !== e0) return;
      if (v >= 0 && isFinite(v)){ e0.vol = v; const el = $("[data-rvol]"); if (el) setTxt2(el, volTxt(v)); }
    } catch {} finally { volBusy = 0; }
  }
  const frameLoop = () => { fr = requestAnimationFrame(frameLoop); if (root && rd && !document.hidden) placeLines(); };
  const resText = () => {
    const w = winnerOf(ev), est = w == null && startPx != null && endPx != null ? (endPx >= startPx ? 0 : 1) : null, side = w != null ? w : est, d = startPx != null && endPx != null ? ` The price went from ${fp(startPx)} to ${fp(endPx)}.` : "";
    if (side == null) return "Waiting for the final result.";
    const px2 = startPx != null && endPx != null ? (endPx >= startPx ? 0 : 1) : null;
    return w != null ? `Result: <b class="${w ? "down" : "up"}">${esc(ev.markets[0].outs[w])}</b> won. Winning shares pay $1 each.${d}${px2 != null && px2 !== w ? " The official source decided this round, and its price can differ slightly from the Binance prices shown here." : ""}` : `The price ended ${est ? "below" : "at or above"} the start, so <b class="${est ? "down" : "up"}">${esc(ev.markets[0].outs[est])}</b> looks like the winner. The official result is confirmed shortly, so the round can still change.${d}`;
  };
  function updateRound(){
    if (!rd || !root) return; const t = now(), ph = phase(); probTick();
    if (ph !== shown){
      if (shown === "next" && ph === "live"){ shown = ph; try { CH.destroy(); } catch {} render(); return; }
      shown = ph; if (ph === "past"){ onRoundEnd(); return; }
    }
    const px = livePx(rd.sym);
    if (ph === "past"){
      const w = winnerOf(ev), est = w == null && startPx != null && endPx != null ? (endPx >= startPx ? 0 : 1) : null, side = w != null ? w : est;
      setTxt2($("[data-rpx]"), fp(endPx)); setTxt2($("[data-rsp]"), fp(startPx)); setTxt2($("[data-rep]"), fp(endPx));
      const we = $("[data-rwin]"); if (we){ setTxt2(we, side == null ? "--" : ev.markets[0].outs[side] + (w == null ? "?" : " won")); we.className = "num " + (side == null ? "" : side ? "down" : "up"); }
      if (startPx != null && endPx != null){ const d = endPx - startPx, e = $("[data-rdl]"); if (e){ e.textContent = (d >= 0 ? "+" : "-") + fp(Math.abs(d)) + " (" + (d >= 0 ? "+" : "-") + fmt(Math.abs(d / startPx * 100), 3) + "%)"; e.className = "num " + (d >= 0 ? "up" : "down"); } }
      const bar = $("[data-rcbar]"); if (bar) bar.style.width = "100%";
      const rs = $("[data-rres]"); if (rs){ const h = resText(); if (rs.dataset.h !== h){ rs.dataset.h = h; rs.innerHTML = h; } }
      const tg = $("[data-rtag]"); if (tg && w != null && tg.textContent !== "Resolved") tg.textContent = "Resolved";
      return;
    }
    const left = (ph === "next" ? rd.t0 : rd.t1) * 1000 - t;
    setTxt2($("[data-rcd]"), mmss(left));
    const bar = $("[data-rcbar]"); if (bar) bar.style.width = Math.max(0, Math.min(100, (t / 1000 - rd.t0) / (rd.t1 - rd.t0) * 100)).toFixed(1) + "%";
    if (px != null){ setTxt($("[data-rpx]"), fp(px)); if (ph === "live" && startPx != null){ const d = px - startPx, e = $("[data-rdl]"); if (e){ e.textContent = (d >= 0 ? "+" : "-") + fp(Math.abs(d)) + " (" + (d >= 0 ? "+" : "-") + fmt(Math.abs(d / startPx * 100), 3) + "%)"; e.className = "num " + (d >= 0 ? "up" : "down"); } } }
    setTxt2($("[data-rsp]"), ph === "next" ? "At start" : fp(startPx));
    placeLines();
    const sr = $("#pdRs"); if (sr && +sr.dataset.live !== rStart(rd.iv)){ const n = document.createElement("div"); n.innerHTML = roundStripHtml(rd); sr.replaceWith(n.firstElementChild); stripInit(); }
  }
  /* the live round just ended: roll straight into the next round of the same length (same series) */
  function onRoundEnd(){
    roundDone = true; closeFS(true);
    const l = $("[data-rcl]"); if (l) l.textContent = "Round ended"; setTxt2($("[data-rcd]"), "00:00");
    const tg = $("[data-rtag]"); if (tg){ tg.classList.remove("live"); tg.textContent = "Ended"; }
    const rs = $("[data-rres]"); if (rs) rs.textContent = "Round ended. Starting the next round...";
    panel && panel.render();
    const had = data().positions.some(p => p.slug === ev.slug) || data().orders.some(o => o.slug === ev.slug), nx = `#/predict/m/${roundSlug(rd.a, rd.iv, rd.t1)}`;
    clearTimeout(rollT); rollT = setTimeout(() => { if (!root) return; toast(had ? "Round ended. Your result settles automatically. The next round is live." : "The next round has started", "info", had ? 3600 : 2000); location.replace(nx); }, 1500);
  }
  /* past round whose result is not confirmed yet */
  async function pollRound(){
    if (!root || !rd || phase() !== "past") return;
    try {
      const e = await fetchEvent(ev.slug), nm0 = e.markets[0], m = ev.markets[0];
      if (nm0 && nm0.closed){ Object.assign(m, {closed: true, prices: nm0.prices, active: nm0.active, accepting: false});
        updateRound(); panel && panel.render(); renderMine(); checkSettle().catch(() => {}); return; }
    } catch {}
    rPoll++; if (root && rPoll < 90) setTimeout(pollRound, 4000);
  }
  /* ---- full screen chart: fixed overlay + the Fullscreen API where it exists; Back (top left) and X (top right) both close it ---- */
  function openFS(){
    if (fsx || !rd) return; const host = $("#pdRC"), box = host && host.closest(".ch3-box"); if (!box) return;
    const mk = document.createElement("span"); mk.hidden = true; box.before(mk);
    const ov = document.createElement("div"); ov.className = "fs3 pd-fsc"; ov.setAttribute("role", "dialog"); ov.setAttribute("aria-modal", "true"); ov.setAttribute("aria-label", "Chart full screen");
    ov.innerHTML = `<div class="pd-fsc-h"><button type="button" class="pd-fsc-b" data-fsb aria-label="Back">${ic("back", 22)}</button><div class="pd-fsc-t"><b>${esc(rTitle(rd))}</b><span class="num" data-fsp></span></div><button type="button" class="pd-fsc-b" data-fsx aria-label="Close full screen">${ic("close", 20)}</button></div>`;
    ov.appendChild(box); document.body.appendChild(ov); document.body.classList.add("fs-on");
    const F = fsx = {ov, box, mk, entered: false, pushed: false, off: []};
    const on = (t, ev2, fn, o) => { t.addEventListener(ev2, fn, o); F.off.push(() => t.removeEventListener(ev2, fn, o)); };
    ov.querySelector("[data-fsb]").onclick = () => closeFS(); ov.querySelector("[data-fsx]").onclick = () => closeFS();
    const upd = () => { const e = ov.querySelector("[data-fsp]"), q = livePx(rd.sym); if (e && q != null) e.textContent = fp(q); }; upd(); F.tm = setInterval(upd, 1000);
    on(document, "keydown", e => { if (e.key === "Escape") closeFS(); });
    on(window, "hashchange", () => closeFS(true)); on(window, "popstate", () => closeFS(true));
    on(document, "fullscreenchange", () => { if (fsx === F && F.entered && !document.fullscreenElement) closeFS(); });
    on(window, "resize", () => { try { CH.resize(); } catch {} }); on(window, "orientationchange", () => setTimeout(() => { try { CH.resize(); } catch {} }, 200));
    try { history.pushState({pdfs: 1}, "", location.href); F.pushed = true; } catch {}
    try { const r = document.documentElement.requestFullscreen && document.documentElement.requestFullscreen(); if (r && r.then) r.then(() => { F.entered = true; setTimeout(() => { try { CH.resize(); } catch {} }, 120); }).catch(() => {}); } catch {}
    hap(8); setTimeout(() => { try { CH.resize(); } catch {} }, 60);
  }
  function closeFS(noBack){
    const F = fsx; if (!F) return; fsx = null; clearInterval(F.tm); F.off.forEach(f => f());
    if (F.mk.isConnected) F.mk.replaceWith(F.box); else F.box.remove();
    F.ov.remove(); document.body.classList.remove("fs-on");
    if (F.entered && document.fullscreenElement){ try { document.exitFullscreen(); } catch {} }
    if (F.pushed && !noBack){ try { if (history.state && history.state.pdfs) history.back(); } catch {} }
    setTimeout(() => { try { CH.resize(); } catch {} }, 60); setTimeout(() => { try { CH.resize(); } catch {} }, 350);
  }
  /* round page whose event could not be loaded (an upcoming round that is not open yet, or a network problem): keep the time chips usable */
  function shellRound(box){
    const r = keyRound, ph = now() < r.t0 * 1000 ? "next" : now() < r.t1 * 1000 ? "live" : "past", soon = ph === "next";
    const startsAt = `${clockET(r.t0)} ET`, inTxt = mmss(r.t0 * 1000 - now());
    box.innerHTML = `<div class="pd-dh">${img("", "pd-img lg")}<div><h2 class="pd-dt">${esc(rTitle(r))}</h2><div class="pd-dmeta"><span class="num" data-rvol>${volTxt(0)}</span><span class="pd-tag">${soon ? "Upcoming" : ph === "live" ? "Live" : "Ended"}</span></div></div></div>${roundStripHtml(r)}
      <div class="pd-err pd-soon">${ic(soon ? "clock" : "info", 34, 1.4)}<b>${soon ? "Starts at " + startsAt : ph === "live" ? "Loading this round" : "Round data is not available"}</b><span>${soon ? `Starts in <b class="num" data-scd>${inTxt}</b>. This round opens for trading a little before it starts. This page checks again by itself.` : ph === "live" ? "The market for this round is still loading. This page checks again by itself." : "Polymarket has no data for this round. Pick another time above."}</span><button type="button" class="btn btn-primary" data-retry>Check again</button></div>`;
    setTimeout(() => { if (root) stripInit0(r); }, 0);
  }
  function stripInit0(r){ const rs = $("#pdRs"), c = rs && rs.querySelector(".pd-rch.on"), sc = rs && rs.querySelector(".pd-rs-c"); if (c && sc) sc.scrollLeft = Math.max(0, c.offsetLeft - (sc.clientWidth - c.offsetWidth) / 2); }
  function outsHtml(){
    const ai = ev.markets.length > 1 ? aiPick(ev) : null;
    return ev.markets.map((m, i) => `<div class="pd-out ${i === sel ? "on" : ""}" data-sel="${i}" role="button" tabindex="0"><div class="pd-out-l">${ev.markets.length > 1 && m.img && m.img !== ev.img ? img(m.img, "pd-img xs") : ""}<div><b>${esc(m.gt || m.q)}</b><small class="num">$${cmp(m.vol)} Vol.</small>${ai && ai.mid === m.id ? aiChip(ai) : ""}</div></div>
      <b class="num pd-out-c" data-och="${m.id}">${chancePct(chance(m))}</b><div class="pd-out-b"><button type="button" class="pd-mini yes" data-ob="${i}" data-oi="0"><span>${esc(short(m.outs[0]))}</span> <b class="num" data-oyb="${m.id}">${cents(buyPx(m, 0))}</b></button><button type="button" class="pd-mini no" data-ob="${i}" data-oi="1"><span>${esc(short(m.outs[1]))}</span> <b class="num" data-onb="${m.id}">${cents(buyPx(m, 1))}</b></button></div></div>`).join("");
  }
  function select(i, oi){
    if (i !== sel){ sel = i; st.m = selM(); st.lp = null; trades = []; holders = null; deep = null; deepX = []; deepXd = false; deepErr = false; hap(8);
      root.querySelectorAll("[data-sel]").forEach(x => x.classList.toggle("on", +x.dataset.sel === sel));
      const m = selM(); const cn = $(".pd-chname"); if (cn) cn.textContent = m.gt || m.q; loadBooks(m.tokens).catch(() => {}); loadTabData(); }
    if (oi != null) st.oi = oi;
    panel.render(); renderMine(); renderTab(); updateHead(); if (!rd) loadChart(true);
  }
  function updateHead(){
    if (!ev) return; const m = selM(), c = chance(m);
    setTxt($("[data-dch]"), chancePct(c));
    [0, 1].forEach(i => { setTxt(root.querySelector(`[data-stp="${i}"]`), cents(buyPx(m, i))); const b = root.querySelector(`[data-stk="${i}"] span`); if (b) b.textContent = "Buy " + short(m.outs[i]); });
    ev.markets.forEach(x => { setTxt(root.querySelector(`[data-och="${x.id}"]`), chancePct(chance(x))); setTxt(root.querySelector(`[data-oyb="${x.id}"]`), cents(buyPx(x, 0))); setTxt(root.querySelector(`[data-onb="${x.id}"]`), cents(buyPx(x, 1))); });
  }
  /* chart: selected market (binary) or top 4 outcomes (multi) */
  let chartReq = 0, lastChartDraw = 0;
  async function loadChart(force){
    const box = $("#pdChart"); if (!box || !ev) return; const my = ++chartReq;
    const ms = ev.markets.length > 1 ? [selM()].concat(ev.markets.filter(x => x !== selM()).slice(0, 3)) : [selM()];
    try {
      const hs = await Promise.all(ms.map(m => history(m.tokens[0], tf).catch(() => [])));
      if (my !== chartReq || !root) return;
      series = ms.map((m, i) => ({name: m.gt || m.outs[0], color: COLS[i], pts: hs[i].concat([[now(), chance(m)]]), m}));
      drawSeries();
      const leg = $("#pdLeg"); if (leg) leg.innerHTML = series.map(s => `<span><i style="background:${s.color}"></i>${esc(short(s.name))} <b class="num" data-leg="${s.m.id}">${chancePct(chance(s.m))}</b></span>`).join("");
    } catch { box.innerHTML = `<div class="pd-ch-empty" style="height:190px">Chart unavailable <button type="button" data-chretry>Retry</button></div>`; }
  }
  function drawSeries(){ lastChartDraw = now(); drawChart($("#pdChart"), series, {pct: true, h: 190, label: "Chance over time"}); }
  function liveChart(){
    if (rd || !series.length || now() - lastChartDraw < 1500) return;
    let ch = false; series.forEach(s => { const c = chance(s.m), l = s.pts[s.pts.length - 1]; if (l && Math.abs(l[1] - c) > 1e-6){ s.pts.push([now(), c]); ch = true; } else if (l) l[0] = now(); });
    const tip = $("#pdChart .pd-ch-tip"); if (ch && (!tip || tip.style.display === "none")) drawSeries();
    series.forEach(s => setTxt(root.querySelector(`[data-leg="${s.m.id}"]`), chancePct(chance(s.m))));
  }
  /* your position + open orders in this event */
  function renderMine(){
    const box = $("#pdMine"); if (!box || !ev) return;
    const h = mineHtml(ev);
    box.innerHTML = h || (rd ? `<section class="pd-sec"><h3 class="pd-h3">Your positions and orders</h3>${UI.emptyState("target", "You have no positions.")}</section>` : "");
  }
  function tickMine(){ const box = $("#pdMine"); if (!box) return; box.querySelectorAll("[data-ptk]").forEach(r => { const p = findPos(r.dataset.ptk); if (p) posGridTick(r, p); }); }
  /* tabs */
  function bookHtml(m, oi, n){
    const asks = levels(m, oi, "ask").slice(0, n), bids = levels(m, oi, "bid").slice(0, n);
    if (!asks.length && !bids.length) return `<div class="pd-ch-empty" style="height:120px">${BOOK[m.tokens[0]] ? "No orders in the book" : '<span class="pd-spin"></span>'}</div>`;
    const cum = L => { let a = 0; return L.map(([p, s]) => (a += p * s, [p, s, a])); }, A = cum(asks), B = cum(bids), mx = Math.max(A.length ? A[A.length - 1][2] : 0, B.length ? B[B.length - 1][2] : 0) || 1;
    const row = (cls, [p, s, a]) => `<div class="pd-bk-r ${cls}" data-bkp="${p}"><i style="width:${(a / mx * 100).toFixed(1)}%"></i><span class="num">${cents(p)}</span><span class="num">${fmt(s, 2)}</span><span class="num">${usd(a, 2)}</span></div>`;
    const sp = asks.length && bids.length ? asks[0][0] - bids[0][0] : null, l0 = (PX[m.tokens[oi]] || {}).last, l1 = (PX[m.tokens[1 - oi]] || {}).last, last = l0 != null ? l0 : l1 != null ? r4(1 - l1) : outPx(m, oi);
    return `<div class="pd-bk"><div class="pd-bk-h"><span>Price</span><span>Shares</span><span>Total</span></div>
      ${A.slice().reverse().map(x => row("ask", x)).join("")}
      <div class="pd-bk-mid"><span>Last <b class="num">${cents(last)}</b></span><span>Spread <b class="num">${sp != null ? cents(Math.max(0, sp)) : "--"}</b></span></div>
      ${B.map(x => row("bid", x)).join("")}</div>`;
  }
  function renderTab(){
    const box = $("#pdTab"); if (!box || !ev) return; const m = selM();
    if (cmtOff && (tab !== "comments" || cmtBox !== box)){ cmtOff(); cmtOff = null; }   /* v7.0 comments */
    if (tab === "book"){
      box.innerHTML = `<div class="pd-bk-oc">${[0, 1].map(i => `<button type="button" data-bkoi="${i}" class="${st.oi === i ? "on" : ""}">Trade ${esc(short(m.outs[i]))}</button>`).join("")}</div><div id="pdBk">${bookHtml(m, st.oi, 6)}</div><a class="pd-link" href="#/predict/book/${encodeURIComponent(ev.slug)}/${m.id}">Full order book ${ic("chev", 14)}</a>`;
    } else if (tab === "activity"){
      const list = trades.slice().sort((x, y) => y.t - x.t).slice(0, 30);
      box.innerHTML = list.length ? `<div class="pd-acts">${list.map(t => `<div class="pd-act" ${t.w ? `data-pw="${esc(t.w)}" data-pwn="${esc(t.name)}" data-pwi="${esc(t.img || "")}" role="button" tabindex="0"` : ""}>${avPic(t.name, t.img, 30)}<div><b>${esc(t.name)}</b><span>${t.side === "SELL" ? "sold" : "bought"} <em class="num ${t.outcome === m.outs[0] ? "up" : "down"}">${shr(t.size)} ${esc(short(t.outcome))}</em> worth <span class="num">${usd(t.size * t.price)}</span> at <span class="num">${cents(t.price)}</span></span></div><div class="pd-act-r"><small>${ago(t.t)}</small></div></div>`).join("")}</div>${trades[0] && trades[0].sim ? '<div class="pd-fine">Sample activity (live feed unavailable)</div>' : ""}` : `<div class="pd-ch-empty" style="height:100px"><span class="pd-spin"></span></div>`;
    } else if (tab === "comments"){
      if (!cmtOff && window.PSOC){ cmtBox = box; box.innerHTML = ""; cmtOff = PSOC.comments(box, ev); }
    } else if (tab === "holders"){
      const byW = deep ? aggTraders(deep.concat(deepX), m) : null;
      box.innerHTML = holders ? `<div class="pd-hold">${[0, 1].map(oi => `<div class="pd-hside"><h4 class="${oi ? "down" : "up"}">${esc(short(m.outs[oi]))} holders <small>Top 10</small></h4>${(holders[oi] || []).slice(0, 10).map((h, i) => holderCard(h, i, oi, m, byW)).join("") || '<div class="pd-fine">No holders</div>'}</div>`).join("")}</div><div class="pd-fine">Invested, Now and PnL come from each wallet\u2019s real position in this market; Now uses the live price and refreshes every few seconds.</div>${holders.sim ? '<div class="pd-fine">Sample holders (live data unavailable)</div>' : ""}` : `<div class="pd-ch-empty" style="height:100px"><span class="pd-spin"></span></div>`;
    } else if (tab === "makers" || tab === "losers"){
      const mk = tab === "makers";
      if (!deep) box.innerHTML = deepErr ? `<div class="pd-err"><b>Couldn't load trades</b><span>Check your connection and try again.</span><button type="button" class="btn btn-primary" data-deepretry>Retry</button></div>` : `<div class="pd-ch-empty" style="height:100px"><span class="pd-spin"></span></div>`;
      else {
        const all = [...aggTraders(deep.concat(deepX), m).values()].filter(a => a.invested > 0), fp = a => (wfig(m, a.w, a) || a).pnl;
        const cand = all.filter(a => mk ? a.pnl > 0.004 : a.pnl < -0.004).sort((x, y) => mk ? y.pnl - x.pnl : x.pnl - y.pnl).slice(0, 16); fillTop(cand);
        const list = cand.filter(a => mk ? fp(a) > 0.004 : fp(a) < -0.004).sort((x, y) => mk ? fp(y) - fp(x) : fp(x) - fp(y)).slice(0, 10); visW = list.map(a => a.w);
        box.innerHTML = `<div class="pd-tl-h"><b class="${mk ? "up" : "down"}">${mk ? "Top money makers" : "Top losers"} <small>Top 10</small></b></div>` + (list.length ? `<div class="pd-tl">${list.map((a, i) => traderCard(a, i, m, mk ? "mk" : "ls")).join("")}</div>` : `<div class="pd-err"><b>${mk ? "No profit yet" : "No losses yet"}</b><span>${mk ? "Nobody is in profit in this event so far." : "Nobody is at a loss in this event so far."}</span></div>`) + `<div class="pd-fine">Traders are found from this event's trades${(TCACHE[m.cid] || {}).more ? " (the latest 2,000)" : ""}; Invested, Now and PnL are each wallet\u2019s real position in this market, refreshed live.</div>`;
      }
    } else {
      const desc = (m.desc || ev.desc || "").trim();
      box.innerHTML = `<div class="pd-rules"><p>${esc(desc || "No rules provided.").replace(/\n+/g, "<br><br>")}</p><div class="pd-kv"><div><span>Market opened</span><b>${esc(dShort(m.start || ev.start) || "--")}</b></div><div><span>End date</span><b>${esc(dShort(m.end || ev.end) || "--")}</b></div><div><span>Resolver</span><b>UMA optimistic oracle</b></div>${ev.res ? `<div><span>Source</span><b><a href="${esc(ev.res)}" target="_blank" rel="noopener noreferrer">${esc(ev.res.replace(/^https?:\/\//, "").slice(0, 40))}</a></b></div>` : ""}</div></div>`;
    }
  }
  const tickBook = raf(() => { if (tab === "book"){ const b = $("#pdBk"); if (b) b.innerHTML = bookHtml(selM(), st.oi, 6); } });
  let deepErr = false;
  function refreshTrades(){
    const m = selM(); if (!m || !m.cid) return;
    tradesFor(m, 1).then(rows => { if (selM() !== m || !root) return; if (rows.length) trades = rows; else if (!trades.length) trades = simTrades(m); if (tab === "activity") renderTab(); })
      .catch(() => { if (!trades.length){ trades = simTrades(m); if (tab === "activity") renderTab(); } });
  }
  function loadDeep(){
    const m = selM(); if (!m || !m.cid || deep) return; deepErr = false;
    tradesFor(m, 4).then(rows => { if (selM() !== m || !root) return; deep = rows; if (rows.length && (!trades.length || trades[0].sim)) trades = rows.slice(0, 40); if (["holders", "makers", "losers", "activity"].includes(tab)) renderTab(); fillHolders(); })
      .catch(() => { if (selM() !== m || !root) return; deepErr = true; if (tab === "makers" || tab === "losers") renderTab(); });
  }
  /* top holders: read each wallet's own position in this market (avg price, invested) so Invested is filled for everyone */
  function fillHolders(){
    const m = selM(); if (!holders || holders.sim || deepXd || !m || !m.cid) return; deepXd = true;
    const need = [...new Set([].concat(...holders).map(h => h.addr).filter(Boolean))].slice(0, 24); if (!need.length) return;
    let t = 0; const flush = () => { clearTimeout(t); t = setTimeout(() => { if (selM() === m && root && tab === "holders") renderTab(); }, 150); };
    pool(need, 5, a => posFor(m, a).then(flush)).then(() => { if (selM() === m && root && tab === "holders") renderTab(); });
  }
  /* money makers / losers: read each candidate's real position (same numbers as Top Holders and the trader sheet) */
  let visW = [], mkBusy = 0;
  function fillTop(cand){
    const m = selM(); if (!m || !m.cid || mkBusy > now() - 8000) return; const need = cand.filter(a => !posGet(m, a.w)).map(a => a.w); if (!need.length) return; mkBusy = now();
    pool(need, 5, w => posFor(m, w)).then(() => { mkBusy = 0; if (selM() === m && root && (tab === "makers" || tab === "losers")) renderTab(); });
  }
  /* every ~10 s while visible: re-read the positions of the wallets on screen, then repaint with the live CLOB price */
  function refreshFigs(){
    const m = selM(); if (!m || !m.cid || document.hidden || !root) return;
    const ws = tab === "holders" && holders ? [...new Set([].concat(...holders).map(h => h.addr).filter(Boolean))].slice(0, 24) : tab === "makers" || tab === "losers" ? visW : []; if (!ws.length) return;
    pool(ws, 5, w => posFor(m, w, true)).then(() => { if (selM() === m && root && tab !== "book" && !document.hidden) renderTab(); });
  }
  async function loadTabData(){
    const m = selM(); if (!m || !m.cid) return;
    refreshTrades(); loadDeep();
    if (!holders) getJ(`${DAPI}/holders?condition=${m.cid}&limit=10`).then(d => { if (selM() !== m) return; const rows = d.data || []; holders = [0, 1].map(oi => { const g = rows.find(r => r.token_id === m.tokens[oi]); return ((g && g.holders) || []).map(h => ({name: nm(h.name || h.pseudonym || h.proxy_wallet), img: pimg(h), amount: +h.amount, addr: h.proxy_wallet || ""})); }); if (!holders[0].length && !holders[1].length){ holders = simHolders(m); holders.sim = true; } if (tab === "holders") renderTab(); fillHolders(); })
      .catch(() => { holders = simHolders(m); holders.sim = true; if (tab === "holders") renderTab(); });
  }
  async function renderRel(){
    const box = $("#pdRel"); if (!box || !ev) return;
    if (rd){
      const hd = box.parentElement.querySelector(".pd-h3"); if (hd) hd.textContent = "More live rounds";
      const res = await Promise.all(RA.flatMap(a => RIV.map(iv => loadRound(a, iv).catch(() => null)))); const b2 = $("#pdRel"); if (!b2) return;
      b2.innerHTML = res.filter(e => e && e.slug !== ev.slug).map(e => { const r = roundOf(e); return `<a class="pd-rel" href="#/predict/m/${encodeURIComponent(e.slug)}">${img(e.img, "pd-img sm")}<span>${esc(rTitle(r))}<small class="pd-rel-s">ends ${clockET(r.t1)} ET</small></span><b class="num">${chancePct(chance(e.markets[0]))}</b></a>`; }).join("") || `<div class="pd-fine">No other rounds right now.</div>`;
      return;
    }
    if (!related){
      try { const tag = ev.tags.find(t => !/^(all|recurring|hide|featured)/i.test(t)) || "";
        const raw = await getJ(`${GAMMA}/events?active=true&closed=false&order=volume24hr&ascending=false&limit=8` + (tag ? "&tag_slug=" + encodeURIComponent(tag) : ""));
        related = raw.map(normE).filter(e => e.markets.length && e.id !== ev.id).slice(0, 5).map(remember);
      } catch { related = []; }
    }
    const b = $("#pdRel"); if (!b) return;
    b.innerHTML = related.length ? related.map(e => `<a class="pd-rel" href="#/predict/m/${encodeURIComponent(e.slug)}">${img(e.img, "pd-img sm")}<span>${esc(e.title)}</span><b class="num">${chancePct(chance(e.markets[0]))}</b></a>`).join("") : `<div class="pd-fine">No related markets right now.</div>`;
  }
  const onPx = raf(() => { if (!root || !ev) return; updateHead(); panel && panel.tick(); tickBook(); tickMine(); liveChart(); });
  const onTrade = tr => { if (tab === "activity" && ev && selM().tokens.includes(tr.tk)) refreshTrades(); };
  async function boot(){
    try {
      if (!ev || !ev.full){ const e = await fetchEvent(key); if (!root) return; ev = e; }
      loadErr = null; pickInitial(); render(); refreshVol();
      const toks = ev.markets.slice(0, 40).flatMap(m => m.tokens);
      loadBooks(selM().tokens).then(() => { onPx(); }).catch(() => {});
      closeWS && closeWS(); closeWS = openWS(toks);
      loadTabData();
      if (ev.markets.some(m => m.closed)) checkSettle().catch(() => {});
    } catch (e){ loadErr = e; if (!ev) render(); else { pickInitial(); render(); } if (!ev && keyRound && rtry++ < 240) timers.push(setTimeout(() => { if (root && !ev) boot(); }, keyRound.t0 * 1000 - now() > 600e3 ? 12000 : 4000)); }
  }
  function mount(r){
    root = r; curScreen = "detail"; bindCommon(root, offs); offs.push(cdAcquire());
    pxListeners.add(onPx); tradeListeners.add(onTrade); offs.push(() => { pxListeners.delete(onPx); tradeListeners.delete(onTrade); });
    /* the chart tool row's expand arrow: our own full screen (runs before the chart's built-in handler) */
    const onFsClick = e => { const b = rd && e.target.closest && e.target.closest("[data-fs]"); if (!b || !((root && root.contains(b)) || (fsx && fsx.ov.contains(b)))) return; e.stopImmediatePropagation(); e.preventDefault(); if (fsx) closeFS(); else openFS(); };
    window.addEventListener("click", onFsClick, true); offs.push(() => window.removeEventListener("click", onFsClick, true));
    offs.push(bus.on("predict", () => { renderMine(); panel && panel.render(); }));
    if (ev){ pickInitial(); render(); }
    root.addEventListener("click", e => {
      const t = e.target;
      const rc = t.closest("[data-rc]"); if (rc){ e.preventDefault(); hap(6); const h = rc.getAttribute("href"); location.replace(h); setTimeout(() => { if (location.hash !== h) location.hash = h; }, 120); return; }
      if (t.closest("[data-retry]")){ ev = null; render(); boot(); return; }
      if (t.closest("[data-chretry]")){ loadChart(true); return; }
      if (t.closest("[data-share]")){ const url = location.href.split("#")[0] + `#/predict/m/${encodeURIComponent(ev ? ev.slug : key)}`; if (navigator.share) navigator.share({title: ev ? ev.title : "Prediction", url}).catch(() => {}); else U.copyText(url, "Link copied"); return; }
      const tfb = t.closest("[data-tf]"); if (tfb){ tf = tfb.dataset.tf; try { sessionStorage.setItem("pd_tf", tf); } catch {} root.querySelectorAll("[data-tf]").forEach(x => x.classList.toggle("on", x === tfb)); hap(6); loadChart(true); return; }
      const aq = t.closest("[data-aiq]"); if (aq){ e.stopPropagation(); const w = aq.closest(".pd-ai"), pop = w && w.querySelector(".pd-ai-pop"), open = pop && pop.hidden; root.querySelectorAll(".pd-ai-pop").forEach(x => { x.hidden = true; }); root.querySelectorAll("[data-aiq]").forEach(x => x.setAttribute("aria-expanded", "false")); if (pop && open){ pop.hidden = false; aq.setAttribute("aria-expanded", "true"); } hap(6); return; }
      if (t.closest(".pd-ai-pop")) return;
      root.querySelectorAll(".pd-ai-pop:not([hidden])").forEach(x => { x.hidden = true; });
      const ob = t.closest("[data-ob]"); if (ob){ select(+ob.dataset.ob, +ob.dataset.oi); st.side = "buy"; st.type = "market"; openTrade(); return; }
      const so = t.closest("[data-sel]"); if (so){ select(+so.dataset.sel); return; }
      const sk = t.closest("[data-stk]"); if (sk){ st.oi = +sk.dataset.stk; st.side = "buy"; st.type = "market"; st.lp = null; st.exact = null; renderTab(); openTrade(); return; }
      const pw = t.closest("[data-pw]"); if (pw && ev){ hap(6); traderSheet(pw.dataset.pw, pw.dataset.pwn, pw.dataset.pwi, selM(), deepX); return; }
      if (t.closest("[data-deepretry]")){ deep = null; deepErr = false; TCACHE[selM().cid] = null; renderTab(); loadDeep(); return; }
      const tb = t.closest("[data-tab]"); if (tb){ tab = tb.dataset.tab; root.querySelectorAll("[data-tab]").forEach(x => x.classList.toggle("on", x === tb)); hap(6); renderTab(); return; }
      const bo = t.closest("[data-bkoi]"); if (bo){ st.oi = +bo.dataset.bkoi; st.lp = null; panel.render(); renderTab(); return; }
      const bp = t.closest("[data-bkp]"); if (bp){ st.type = "limit"; st.lp = Math.round(+bp.dataset.bkp * 1000) / 10; st.side = bp.classList.contains("ask") ? "buy" : "sell"; if (st.side === "sell" && !findPos(selM().tokens[st.oi])) st.side = "buy"; hap(8); openTrade(); return; }
      const ch = t.closest("[data-cash]"); if (ch){ const p = findPos(ch.dataset.cash); if (p) cashout(p); return; }
      const sp = t.closest("[data-sellp]"); if (sp){ const p = findPos(sp.dataset.sellp); if (p){ st.oi = p.oi; const i = ev.markets.findIndex(x => x.id === p.mid); if (i >= 0 && i !== sel) select(i, p.oi); st.side = "sell"; st.type = "market"; st.unit = "usd"; st.amt = ""; st.sh = ""; st.exact = null; openTrade(true); } return; }
      const cc = t.closest("[data-cancel]"); if (cc){ cancelOrder(cc.dataset.cancel); return; }
    });
    timers.push(setInterval(() => { if (!document.hidden) liveChart(); }, 5000));
    timers.push(setInterval(() => { if (!document.hidden && rd) updateRound(); else if (!document.hidden && !ev && keyRound){ const e = $("[data-scd]"); if (e) setTxt2(e, mmss(keyRound.t0 * 1000 - now())); } }, 500));
    timers.push(setInterval(() => { if (!document.hidden && ev && tab === "activity") refreshTrades(); }, 4000));
    timers.push(setInterval(refreshVol, 4000));
    timers.push(setInterval(refreshFigs, 10000));
    timers.push(setInterval(() => { if (!document.hidden && ev && WSN <= 0) loadBooks(selM().tokens).then(onPx).catch(() => {}); else if (!document.hidden && ev && now() - ((PX[selM().tokens[0]] || {}).t || 0) > 8000) loadBooks(selM().tokens).then(onPx).catch(() => {}); }, 6000));
    timers.push(setInterval(() => { if (!document.hidden && ev && ev.markets.some(m => Date.parse(m.end) < now())) checkSettle().catch(() => {}); }, 90000));
    let rz = 0; const onRz = () => { clearTimeout(rz); rz = setTimeout(() => series.length && drawSeries(), 200); }; addEventListener("resize", onRz); offs.push(() => removeEventListener("resize", onRz));
    boot();
  }
  function unmount(){ curScreen = null; root = null; cancelAnimationFrame(fr); clearTimeout(rollT); closeFS(true); cmtOff && cmtOff(); cmtOff = null; closeWS && closeWS(); timers.forEach(clearInterval); offs.forEach(f => f()); closeAllOvl(); if (rd){ try { CH.destroy(); } catch {} } }
  return {html: cfg().enabled ? html : backHead("Market") + maint(), title: ev ? ev.title : "Prediction market", mount: cfg().enabled ? mount : () => {}, unmount};
}
async function cancelOrder(id){
  try { const r = await API.call("predict.cancel", {id}); U.fx("close"); toast(`Order cancelled${r.refund ? ": " + usd(r.refund) + " returned" : ""}`, "ok"); }
  catch (e){ U.fx("err"); toast(e.message || "Could not cancel", "bad"); }
}

/* =====================================================================================================
   Screen 2b: Full order book  (#/predict/book/<slug>/<market id>)
   ===================================================================================================== */
function bookScreen(key, mid){
  let root, ev = EV.get(key) || null, m = null, oi = 0, closeWS = null, offs = [], err = null;
  const $ = s => root ? root.querySelector(s) : null;
  const html = `<div class="pd-page">${backHead("Order Book")}<div id="pdOB"><div class="pd-ch-empty" style="height:240px"><span class="pd-spin"></span></div></div></div>`;
  function frame(){
    const box = $("#pdOB"); if (!box) return;
    if (!m){ box.innerHTML = err ? `<div class="pd-err">${ic("info", 34, 1.4)}<b>Couldn't load the order book</b><button type="button" class="btn btn-primary" data-retry>Retry</button></div>` : `<div class="pd-ch-empty" style="height:240px"><span class="pd-spin"></span></div>`; return; }
    box.innerHTML = `<section class="pd-sec pd-obtop"><a class="pd-obq" href="#/predict/m/${encodeURIComponent(ev.slug)}/${m.id}">${img(m.img || ev.img, "pd-img sm")}<span><b>${esc(ev.markets.length > 1 ? (m.gt || m.q) : ev.title)}</b>${ev.markets.length > 1 ? `<small>${esc(ev.title)}</small>` : ""}</span>${ic("chev", 16)}</a>
      <div class="pd-bk-oc">${[0, 1].map(i => `<button type="button" data-oi="${i}" class="${oi === i ? "on" : ""}">Trade ${esc(short(m.outs[i]))}</button>`).join("")}</div>
      <div class="pd-obs" id="pdObs"></div></section><section class="pd-sec" id="pdObB"></section>
      <section class="pd-sec"><h3 class="pd-h3">Recent trades <span class="pd-tag live"><i class="pd-live"></i>Live</span></h3><div id="pdObT"></div></section>
      <p class="pd-fine">Tap a price to place a limit order at that level.</p>`;
    tick(); trades();
  }
  const tick = raf(() => {
    if (!root || !m) return; const b = $("#pdObB"), s = $("#pdObs"); if (!b) return;
    const asks = levels(m, oi, "ask").slice(0, 14), bids = levels(m, oi, "bid").slice(0, 14);
    const sp = asks.length && bids.length ? asks[0][0] - bids[0][0] : null, mid2 = asks.length && bids.length ? (asks[0][0] + bids[0][0]) / 2 : outPx(m, oi);
    s.innerHTML = `<div><span>Best bid</span><b class="num up">${bids.length ? cents(bids[0][0]) : "--"}</b></div><div><span>Mid</span><b class="num">${cents(mid2)}</b></div><div><span>Best ask</span><b class="num down">${asks.length ? cents(asks[0][0]) : "--"}</b></div><div><span>Spread</span><b class="num">${sp != null ? cents(Math.max(0, sp)) : "--"}</b></div>`;
    if (!asks.length && !bids.length){ b.innerHTML = `<div class="pd-ch-empty" style="height:160px">No orders in the book</div>`; return; }
    const cum = L => { let a = 0; return L.map(([p, q]) => (a += p * q, [p, q, a])); }, A = cum(asks), B = cum(bids), mx = Math.max(A.length ? A[A.length - 1][2] : 0, B.length ? B[B.length - 1][2] : 0) || 1;
    const row = (cls, [p, q, a]) => `<div class="pd-bk-r ${cls}" data-bkp="${p}"><i style="width:${(a / mx * 100).toFixed(1)}%"></i><span class="num">${cents(p)}</span><span class="num">${fmt(q, 2)}</span><span class="num">${usd(a, 2)}</span></div>`;
    const l0 = (PX[m.tokens[oi]] || {}).last, l1 = (PX[m.tokens[1 - oi]] || {}).last, last = l0 != null ? l0 : l1 != null ? r4(1 - l1) : m.last ? (oi ? r4(1 - m.last) : m.last) : null;
    b.innerHTML = `<div class="pd-bk big"><div class="pd-bk-h"><span>Price</span><span>Shares</span><span>Total</span></div><div class="pd-bk-lbl down">Asks</div>${A.slice().reverse().map(x => row("ask", x)).join("")}
      <div class="pd-bk-mid"><span>Last <b class="num">${last != null ? cents(last) : "--"}</b></span><span>Spread <b class="num">${sp != null ? cents(Math.max(0, sp)) : "--"}</b></span></div><div class="pd-bk-lbl up">Bids</div>${B.map(x => row("bid", x)).join("")}</div>`;
  });
  function trades(){
    const box = $("#pdObT"); if (!box || !m) return;
    const list = (TRADES[m.tokens[0]] || []).concat(TRADES[m.tokens[1]] || []).sort((a, b) => b.t - a.t).slice(0, 20);
    box.innerHTML = list.length ? `<div class="pd-trs"><div class="pd-tr h"><span>Outcome</span><span>Price</span><span>Shares</span><span>Time</span></div>${list.map(t => { const o = t.tk === m.tokens[0] ? 0 : 1; return `<div class="pd-tr"><span class="${o ? "down" : "up"}">${esc(short(m.outs[o]))}</span><span class="num">${cents(t.p)}</span><span class="num">${fmt(t.s, 2)}</span><span>${new Date(t.t).toLocaleTimeString("en-US", {hour: "2-digit", minute: "2-digit", second: "2-digit"})}</span></div>`; }).join("")}</div>` : `<div class="pd-fine">Waiting for trades…</div>`;
  }
  async function boot(){
    try { if (!ev || !ev.full) ev = await fetchEvent(key); if (!root) return; m = ev.markets.find(x => x.id === String(mid)) || ev.markets[0]; err = null; frame();
      await loadBooks(m.tokens); closeWS && closeWS(); closeWS = openWS(m.tokens); tick();
    } catch (e){ err = e; frame(); }
  }
  function mount(r){
    root = r; curScreen = "book";
    const onPx = tk => { if (m && m.tokens.includes(tk)) tick(); }, onTr = tr => { if (m && m.tokens.includes(tr.tk)) trades(); };
    pxListeners.add(onPx); tradeListeners.add(onTr); offs.push(() => { pxListeners.delete(onPx); tradeListeners.delete(onTr); });
    root.addEventListener("click", e => {
      if (e.target.closest("[data-retry]")){ boot(); return; }
      const o = e.target.closest("[data-oi]"); if (o){ oi = +o.dataset.oi; root.querySelectorAll("[data-oi]").forEach(x => x.classList.toggle("on", x === o)); hap(6); tick(); return; }
      const p = e.target.closest("[data-bkp]"); if (p && m){ hap(10); try { sessionStorage.setItem("pd_prefill", JSON.stringify({mid: m.id, oi, price: +p.dataset.bkp, side: p.classList.contains("ask") ? "buy" : (findPos(m.tokens[oi]) ? "sell" : "buy")})); } catch {} location.hash = `#/predict/m/${encodeURIComponent(ev.slug)}/${m.id}`; }
    });
    if (ev){ m = ev.markets.find(x => x.id === String(mid)) || ev.markets[0]; frame(); }
    boot();
  }
  function unmount(){ curScreen = null; root = null; closeWS && closeWS(); offs.forEach(f => f()); }
  return {html, title: "Order Book", mount, unmount};
}

/* =====================================================================================================
   Screen 3: Portfolio  (#/predict/portfolio)
   ===================================================================================================== */
function posMarket(p){
  const outs = p.outs && p.outs.length === 2 ? p.outs : p.oi ? ["Yes", p.outcome] : [p.outcome, "No"];
  const m = {id: p.mid, q: p.q, gt: p.title || "", tokens: p.tokens || [p.token], outs, prices: [.5, .5], bid: 0, ask: 0, last: 0, closed: false, accepting: true, tick: .01, img: p.img, end: p.end, desc: ""};
  const live = EV.get(p.slug); const lm = live && live.markets.find(x => x.id === p.mid);
  return lm ? {ev: live, m: lm} : {ev: {id: p.eid, slug: p.slug, title: p.q, img: p.img, end: p.end, markets: [m]}, m};
}
const KIND = {buy: "Bought", sell: "Sold", limit: "Limit order", fill: "Limit filled", cancel: "Cancelled", won: "Won", lost: "Lost", "perp-open": "Opened perp", "perp-close": "Closed perp", liq: "Liquidated", refund: "Perp refund"};
function histRow(h){
  const pnl = h.pnl != null && h.kind !== "buy" ? `<small class="num ${h.pnl >= 0 ? "up" : "down"}">${usdS(h.pnl)}</small>` : "";
  const what = /perp|liq|refund/.test(h.kind) ? `${esc(h.title || "")} · ${fmt(h.shares || 0, 4)} @ ${fmt(h.price || 0, 2)}` : `${h.side ? (h.side === "buy" ? "Buy " : "Sell ") : ""}<span class="${h.oi ? "down" : "up"}">${esc(short(h.outcome || ""))}</span> · ${shr(h.shares || 0)} @ ${cents(h.price || 0)}`;
  const href = h.slug ? `href="#/predict/m/${encodeURIComponent(h.slug)}"` : "";
  return `<a class="pd-hrow" ${href}><span class="pd-hk ${h.kind}">${esc(KIND[h.kind] || h.kind)}</span><div class="pd-hrow-m"><b>${esc(h.q || "")}${h.title && !/perp|liq/.test(h.kind) ? " · " + esc(h.title) : ""}</b><span class="num">${what}</span></div><div class="pd-hrow-r"><b class="num">${usd(h.amount || 0)}</b>${pnl}<small>${ago(h.t)}</small></div></a>`;
}
/* one open-position card (portfolio + my profile) */
function posRow(p){
  const ended = Date.parse(p.end) < now();
  return `<div class="pd-prow" data-ptk="${p.token}"><a class="pd-prow-t" href="#/predict/m/${encodeURIComponent(p.slug)}/${p.mid}">${img(p.img, "pd-img sm")}<div><b>${esc(p.q)}</b><span><span class="pd-pill ${p.oi ? "no" : "yes"}">${esc(short(p.outcome))}</span>${p.title ? esc(p.title) + " · " : ""}<span class="num">${shr(p.shares)} shares · avg ${cents(p.avg)}</span></span></div></a>
    ${posGrid(p)}
    <div class="pd-prow-f"><span>${ended ? `${ic("clock", 12)}Awaiting resolution` : `<span class="pd-endchip">${ic("clock", 12)}${cdEl(p.end, "Ending in ", "Awaiting resolution")}</span>`}${p.locked ? ` · <span class="num">${shr(p.locked)}</span> in orders` : ""}</span><span class="pd-prow-b">${posBtns(p)}</span></div></div>`;
}
function portfolioScreen(){
  let root, tab = sessionStorage.getItem("pd_ptab") || "pos", closeWS = null, offs = [], timers = [];
  const $ = s => root ? root.querySelector(s) : null;
  const html = `${STRIP}${subnav("portfolio")}<div class="pd-page">${balBar()}${tutHtml()}<div class="pd-sum-card" id="pdPS"></div>
    <section class="pd-sec"><div class="pd-tabs" role="tablist" id="pdPT"></div><div id="pdPL"></div></section></div>`;
  function totals(){ const d = data(), pv = d.positions.reduce((a, p) => a + posValue(p), 0), cost = d.positions.reduce((a, p) => a + p.cost, 0), res = d.orders.reduce((a, o) => a + (o.reserved || 0), 0);
    return {pv, cost, res, un: pv - cost, total: bal() + pv + res, real: d.realized || 0}; }
  function renderSum(){
    const t = totals(), box = $("#pdPS"); if (!box) return;
    box.innerHTML = `<div class="pd-sum-top"><span>Portfolio value</span><b class="num" data-tv>${usd(t.total)}</b><small class="num ${t.un > -.005 ? "up" : "down"}" data-tu>${usdS(t.un)} unrealized</small></div>
      <div class="pd-sum-g"><div><span>Cash</span><b class="num" data-pd-bal>${usd(bal())}</b></div><div><span>Positions</span><b class="num" data-tp>${usd(t.pv)}</b></div><div><span>In orders</span><b class="num">${usd(t.res)}</b></div><div><span>Realized PnL</span><b class="num ${t.real >= 0 ? "up" : "down"}">${usdS(t.real)}</b></div></div>`;
  }
  function renderTabs(){ const d = data(); $("#pdPT").innerHTML = [["pos", `Positions (${d.positions.length})`], ["ord", `Open orders (${d.orders.length})`], ["hist", "History"]].map(([k, l]) => `<button type="button" role="tab" data-pt="${k}" class="${k === tab ? "on" : ""}">${l}</button>`).join(""); }
  function renderList(){
    const d = data(), box = $("#pdPL"); if (!box) return;
    if (tab === "pos"){
      box.innerHTML = d.positions.length ? d.positions.map(posRow).join("")
        : `<div class="pd-err">${ic("pie", 34, 1.4)}<b>No positions yet</b><span>Buy Yes or No on any market and it shows up here.</span><a class="btn btn-primary" href="#/predict">Browse markets</a></div>`;
    } else if (tab === "ord"){
      box.innerHTML = d.orders.length ? d.orders.map(o => `<div class="pd-prow"><a class="pd-prow-t" href="#/predict/m/${encodeURIComponent(o.slug)}/${o.mid}">${img(o.img, "pd-img sm")}<div><b>${esc(o.q)}</b><span><span class="pd-pill ${o.side === "buy" ? "yes" : "no"}">${o.side === "buy" ? "Buy" : "Sell"}</span>${esc(short(o.outcome))}${o.title ? " · " + esc(o.title) : ""}</span></div></a>
        <div class="pd-prow-g"><div><span>Price</span><b class="num">${cents(o.price)}</b></div><div><span>Shares</span><b class="num">${shr(o.shares)}</b></div><div><span>Total</span><b class="num">${usd(o.price * o.shares)}</b></div><div><span>Filled</span><b class="num">0%</b></div></div>
        <div class="pd-prow-f"><span>${ic("clock", 12)}Placed ${ago(o.t)} · GTC</span><button type="button" class="pd-cancel" data-cancel="${o.id}">Cancel</button></div></div>`).join("")
        : `<div class="pd-err">${ic("file", 34, 1.4)}<b>No open orders</b><span>Limit orders waiting to fill appear here.</span></div>`;
    } else {
      box.innerHTML = d.history.length ? `<div class="pd-hlist">${d.history.slice(0, 80).map(histRow).join("")}</div>` : `<div class="pd-err">${ic("history", 34, 1.4)}<b>No history</b></div>`;
    }
  }
  const tick = raf(() => { if (!root) return; const t = totals(); setTxt($("[data-tv]"), usd(t.total)); const u = $("[data-tu]"); if (u){ u.textContent = usdS(t.un) + " unrealized"; u.className = "num " + (t.un > -.005 ? "up" : "down"); } setTxt($("[data-tp]"), usd(t.pv));
    if (tab === "pos") root.querySelectorAll("[data-ptk]").forEach(r => { const p = findPos(r.dataset.ptk); if (p) posGridTick(r, p); }); });
  function live(){ const d = data(), toks = d.positions.flatMap(p => p.tokens || [p.token]).concat(d.orders.flatMap(o => o.tokens || [o.token])); closeWS && closeWS(); closeWS = toks.length ? openWS(toks) : null; loadBooks(toks).then(tick).catch(() => {}); }
  function all(){ renderSum(); renderTabs(); renderList(); }
  function mount(r){
    root = r; curScreen = "portfolio"; seed(); bindCommon(root, offs); offs.push(cdAcquire()); all();
    const onPx = () => tick(); pxListeners.add(onPx); offs.push(() => pxListeners.delete(onPx));
    offs.push(bus.on("predict", () => { all(); }));
    root.addEventListener("click", e => {
      const t = e.target.closest("[data-pt]"); if (t){ tab = t.dataset.pt; try { sessionStorage.setItem("pd_ptab", tab); } catch {} hap(6); renderTabs(); renderList(); return; }
      const ch = e.target.closest("[data-cash]"); if (ch){ const p = findPos(ch.dataset.cash); if (p) cashout(p); return; }
      const s = e.target.closest("[data-sellp]"); if (s){ const p = findPos(s.dataset.sellp); if (p){ const {ev, m} = posMarket(p); quickTrade(ev, m, p.oi, "sell"); } return; }
      const c = e.target.closest("[data-cancel]"); if (c) cancelOrder(c.dataset.cancel);
    });
    live(); checkSettle().catch(() => {});
    timers.push(setInterval(() => { if (!document.hidden){ const d = data(); loadBooks(d.positions.flatMap(p => p.tokens || [p.token])).then(tick).catch(() => {}); } }, 20000));
  }
  function unmount(){ curScreen = null; root = null; closeWS && closeWS(); timers.forEach(clearInterval); offs.forEach(f => f()); closeAllOvl(); }
  return {html, title: "Prediction portfolio", mount, unmount};
}

/* =====================================================================================================
   Prediction-only profile (name, avatar, bio): kept in store.s.predict.profile, used in the Prediction profile header only
   ===================================================================================================== */
const PD_AVS = [["#2E6BFF", "#4C9BFF"], ["#12B886", "#38D9A9"], ["#F59E0B", "#FCC419"], ["#F0435A", "#FF8787"], ["#7C5CFF", "#B197FC"], ["#0EA5E9", "#22D3EE"], ["#EC4899", "#F9A8D4"], ["#475569", "#94A3B8"]];
const pdProf = () => { const x = (store.s.predict || {}).profile; return x && typeof x === "object" ? x : {}; };
function pdAvatar(q, name, size = 64){
  if (q && q.img) return `<img src="${esc(q.img)}" alt="" width="${size}" height="${size}" style="width:${size}px;height:${size}px;border-radius:50%;object-fit:cover">`;
  if (q && q.av != null && PD_AVS[q.av]){ const g = PD_AVS[q.av]; return `<span class="pd-av" style="width:${size}px;height:${size}px;font-size:${Math.round(size * .42)}px;background:linear-gradient(135deg,${g[0]},${g[1]})">${esc((String(name || "T").trim()[0] || "T").toUpperCase())}</span>`; }
  return window.UserAvatar ? UserAvatar(size) : nameAv(name, size);
}
/* downscale a picked image to 160px and keep the result under ~200 KB */
function pdPhoto(file){
  return new Promise((ok, no) => {
    const fr = new FileReader(); fr.onerror = () => no(new Error("read")); fr.onload = () => { const im = new Image(); im.onerror = () => no(new Error("img")); im.onload = () => {
      const S = 160, c = document.createElement("canvas"); c.width = c.height = S; const cx = c.getContext("2d"), k = Math.max(S / im.width, S / im.height), w = im.width * k, h = im.height * k;
      cx.fillStyle = "#fff"; cx.fillRect(0, 0, S, S); cx.drawImage(im, (S - w) / 2, (S - h) / 2, w, h);
      let q = .85, u = c.toDataURL("image/jpeg", q); while (u.length > 270000 && q > .3){ q -= .15; u = c.toDataURL("image/jpeg", q); }
      u.length > 270000 ? no(new Error("big")) : ok(u); }; im.src = fr.result; }; fr.readAsDataURL(file);
  });
}
function editProfileSheet(done){
  const cur = pdProf(), base = store.s.profile || {};
  const st = {name: cur.name || "", bio: cur.bio || "", av: cur.av != null ? cur.av : null, img: cur.img || ""};
  const prev = () => pdAvatar(st, st.name || base.name || "Trader", 72);
  U.sheet("Edit profile", `<div class="pd-pe"><div class="pd-pe-top"><span class="pd-pe-pv" data-pe-pv>${prev()}</span>
      <div class="pd-pe-up"><label class="btn pd-pe-file">${ic("plus", 15)} Upload photo<input type="file" accept="image/*" hidden data-pe-file></label><button type="button" class="pd-pe-rm" data-pe-rm ${st.img ? "" : "hidden"}>Remove photo</button></div></div>
    <div class="pd-pe-l">Choose an avatar</div><div class="pd-pe-avs" role="radiogroup" aria-label="Avatar">${PD_AVS.map((g, i) => `<button type="button" role="radio" data-pe-av="${i}" aria-label="Avatar ${i + 1}" aria-checked="${!st.img && st.av === i}" class="${!st.img && st.av === i ? "on" : ""}" style="background:linear-gradient(135deg,${g[0]},${g[1]})"></button>`).join("")}</div>
    <label class="pd-pe-l" for="pdPeN">Display name</label><input id="pdPeN" class="pd-pe-in" maxlength="24" autocomplete="off" placeholder="${esc(base.name || "Trader")}" value="${esc(st.name)}">
    <label class="pd-pe-l" for="pdPeB">Bio <small data-pe-cnt>${st.bio.length}/160</small></label><textarea id="pdPeB" class="pd-pe-in" rows="3" maxlength="160" placeholder="Tell traders about yourself">${esc(st.bio)}</textarea>
    <p class="pd-fine">This only changes how you look in Prediction. Your main profile stays the same.</p>
    <button type="button" class="btn btn-primary pd-pe-save" data-pe-save>Save</button></div>`, el => {
    const q = s => el.querySelector(s), draw = () => { q("[data-pe-pv]").innerHTML = prev(); q("[data-pe-rm]").hidden = !st.img; el.querySelectorAll("[data-pe-av]").forEach(b => { const on = !st.img && st.av === +b.dataset.peAv; b.classList.toggle("on", on); b.setAttribute("aria-checked", on); }); };
    q("[data-pe-file]").onchange = async e => { const f = e.target.files && e.target.files[0]; if (!f) return; try { st.img = await pdPhoto(f); st.av = null; draw(); } catch { toast("Couldn't use that image. Try a smaller one.", "bad"); } e.target.value = ""; };
    q("[data-pe-rm]").onclick = () => { st.img = ""; draw(); };
    el.querySelectorAll("[data-pe-av]").forEach(b => b.onclick = () => { st.av = +b.dataset.peAv; st.img = ""; hap(6); draw(); });
    q("#pdPeN").oninput = e => { st.name = e.target.value; if (!st.img) q("[data-pe-pv]").innerHTML = prev(); };
    q("#pdPeB").oninput = e => { st.bio = e.target.value.slice(0, 160); q("[data-pe-cnt]").textContent = st.bio.length + "/160"; };
    q("[data-pe-save]").onclick = () => {
      const o = {name: st.name.trim().slice(0, 24), bio: st.bio.trim().slice(0, 160), av: st.img ? null : st.av, img: st.img};
      store.s.predict = Object.assign({}, store.s.predict, {profile: o}); try { store.save(); } catch {}
      hap(10); toast("Profile saved", "ok"); U.closeLayer && U.closeLayer(); done && done();
    };
  });
}

/* =====================================================================================================
   Screen 4: Prediction profile  (#/predict/profile)
   ===================================================================================================== */
function profileScreen(){
  let root, tf = "all", offs = [], timers = [];
  const $ = s => root ? root.querySelector(s) : null, p = store.s.profile || {};
  const html = `${STRIP}${subnav("profile")}<div class="pd-page"><section class="pd-sec pd-prof-card"><div class="pd-prof" id="pdPrH"></div><div class="pd-stats" id="pdPrS"></div></section>
    <section class="pd-sec pd-pnl"><div class="pd-pnl-h"><div><span>Profit/Loss</span><b class="num" id="pdPnlV">--</b><small id="pdPnlT"></small></div><div class="pd-tfs sm">${[["1d", "1D"], ["1w", "1W"], ["1m", "1M"], ["all", "ALL"]].map(([k, l]) => `<button type="button" data-ptf="${k}" class="${k === tf ? "on" : ""}">${l}</button>`).join("")}</div></div><div class="pd-chart" id="pdPnlC"></div></section>
    <section class="pd-sec"><h3 class="pd-h3">Open positions</h3><div id="pdPrP"></div></section>
    <section class="pd-sec"><h3 class="pd-h3">Activity</h3><div id="pdPrA"></div></section></div>`;
  function head(){
    const d = data(), joined = Math.min(d.joined || now(), p.joined || now());
    const q = pdProf(), nmv = q.name || p.name || "Trader";
    $("#pdPrH").innerHTML = `<div class="pd-prof-av">${pdAvatar(q, nmv, 64)}</div><div class="pd-prof-m"><h2>${esc(nmv)}</h2>${q.bio ? `<p class="pd-prof-bio">${esc(q.bio)}</p>` : ""}<span>Joined ${new Date(joined).toLocaleDateString("en-US", {month: "short", year: "numeric"})} · <span class="pd-modetag">${modeLabel()}</span></span>${p.uid ? `<small class="num">UID ${esc(p.uid)}</small>` : ""}</div><button type="button" class="pd-ib" data-pedit aria-label="Edit profile">${ic("edit", 18)}</button>`;
  }
  function posList(){ const d = data(), box = $("#pdPrP"); if (!box) return; box.innerHTML = d.positions.length ? d.positions.map(posRow).join("") : `<div class="pd-fine pd-fp-e">No open positions.</div>`; }
  const tickP = raf(() => { if (root) root.querySelectorAll("[data-ptk]").forEach(r => { const p = findPos(r.dataset.ptk); if (p) posGridTick(r, p); }); });
  function statsHtml(){
    const s = stats(), pl = s.realized + s.unrealized;
    $("#pdPrS").innerHTML = [["Positions value", usd(s.positionsValue)], ["Profit/Loss", `<span class="${pl >= 0 ? "up" : "down"}">${usdS(pl)}</span>`], ["Volume traded", "$" + cmp(s.volume)], ["Markets traded", fmt(s.marketsTraded, 0)], ["Biggest win", s.biggestWin > 0 ? `<span class="up">${usdS(s.biggestWin)}</span>` : "—"], ["Predictions", fmt(s.trades, 0)]]
      .map(([k, v]) => `<div><span>${k}</span><b class="num">${v}</b></div>`).join("");
    return pl;
  }
  function chart(){
    const d = data(), s = stats(), cur = s.realized + s.unrealized, start = {"1d": now() - 864e5, "1w": now() - 7 * 864e5, "1m": now() - 30 * 864e5, all: Math.min(d.joined || now(), d.pnl[0] ? d.pnl[0].t : now()) - 1}[tf];
    let base = 0; const pts = []; d.pnl.forEach(x => { if (x.t < start) base = x.v; else pts.push([x.t, x.v]); });
    const series = [[start, base]].concat(pts, [[now(), cur]]);
    const v = $("#pdPnlV"); v.textContent = usdS(cur - (tf === "all" ? 0 : base)); v.className = "num " + (cur - base >= 0 ? "up" : "down");
    $("#pdPnlT").textContent = {"1d": "Past day", "1w": "Past week", "1m": "Past month", all: "All time"}[tf];
    drawChart($("#pdPnlC"), [{pts: series, color: cur - base >= 0 ? "var(--up)" : "var(--down)", name: "PnL"}], {h: 150, fmt: v => usdS(v).replace("+", ""), zero: true, label: "Profit and loss", padR: 56});
  }
  function acts(){ const d = data(); $("#pdPrA").innerHTML = d.history.length ? `<div class="pd-hlist">${d.history.slice(0, 40).map(histRow).join("")}</div>` : `<div class="pd-err">${ic("target", 34, 1.4)}<b>No predictions yet</b><span>Your trades, wins and losses show up here.</span><a class="btn btn-primary" href="#/predict">Make a prediction</a></div>`; }
  function all(){ head(); statsHtml(); chart(); posList(); acts(); }
  function mount(r){
    root = r; curScreen = "profile"; seed(); bindCommon(root, offs); offs.push(cdAcquire()); all();
    offs.push(bus.on("predict", all));
    const onPx = () => tickP(); pxListeners.add(onPx); offs.push(() => pxListeners.delete(onPx));
    root.addEventListener("click", e => {
      if (e.target.closest("[data-pedit]")){ hap(6); editProfileSheet(() => { if (root) head(); }); return; }
      const ch = e.target.closest("[data-cash]"); if (ch){ const p = findPos(ch.dataset.cash); if (p) cashout(p); return; }
      const sl = e.target.closest("[data-sellp]"); if (sl){ const p = findPos(sl.dataset.sellp); if (p){ const {ev, m} = posMarket(p); quickTrade(ev, m, p.oi, "sell"); } return; }
      const b = e.target.closest("[data-ptf]"); if (b){ tf = b.dataset.ptf; root.querySelectorAll("[data-ptf]").forEach(x => x.classList.toggle("on", x === b)); hap(6); chart(); } });
    const d = data(), toks = d.positions.flatMap(p => p.tokens || [p.token]);
    if (toks.length) loadBooks(toks).then(() => { if (root){ statsHtml(); chart(); tickP(); } }).catch(() => {});
    timers.push(setInterval(() => { if (!document.hidden && root){ statsHtml(); } }, 5000));
  }
  function unmount(){ curScreen = null; root = null; timers.forEach(clearInterval); offs.forEach(f => f()); closeAllOvl(); }
  return {html, title: "Prediction profile", mount, unmount};
}

/* =====================================================================================================
   Screens 5 + 6: Leaderboard / Copy  (#/predict/leaderboard, #/predict/copy) - content is built by window.PDX (js/predict-pro.js)
   ===================================================================================================== */
function pdxScreen(kind){
  let root, offs = [], stop = null, tm = 0;
  const html = `${STRIP}${subnav(kind)}<div class="pd-page">${balBar()}<div id="pdxRoot"><div class="pd-ch-empty" style="height:140px"><span class="pd-spin"></span></div></div></div>`;
  function mountPdx(){
    const box = root && root.querySelector("#pdxRoot"), fn = window.PDX && (kind === "copy" ? PDX.mountCopy : PDX.mountLeaderboard);
    if (!box) return;
    if (!fn){ tm = setTimeout(mountPdx, 400); return; }
    try { box.innerHTML = ""; const r = fn.call(window.PDX, box); stop = typeof r === "function" ? r : null; } catch (e){ console.error(e); }
  }
  function mount(r){ root = r; seed(); bindCommon(root, offs); mountPdx(); }
  function unmount(){ clearTimeout(tm); try { stop && stop(); } catch {} stop = null; root = null; offs.forEach(f => f()); closeAllOvl(); }
  return {html, title: kind === "copy" ? "Prediction copy trading" : "Prediction leaderboard", mount, unmount};
}

/* =====================================================================================================
   Router
   ===================================================================================================== */
window.Pages = window.Pages || {};
Pages.predict = (params = []) => {
  const [a, b, c] = params, dec = s => { try { return decodeURIComponent(s); } catch { return s; } };
  let scr; try { scr = a === "m" && b ? detailScreen(dec(b), c) : a === "book" && b ? bookScreen(dec(b), c) : a === "portfolio" ? portfolioScreen()
    : a === "profile" ? profileScreen() : a === "leaderboard" || a === "copy" ? pdxScreen(a) : listScreen(); } catch (e){ console.error(e); scr = listScreen(); }   /* never fall through to the 404 page */
  if (a === "perps") setTimeout(() => { if (/^#\/predict\/perps/.test(location.hash)) location.replace("#/predict"); }, 0);   // Perps removed (duplicated USDⓈ-M futures)
  /* the router reuses #view, so every screen gets its own root element (listeners die with it on navigation) */
  return {html: `<div class="pd-root">${scr.html}</div>`, title: scr.title,
    mount(view){ const r = view.querySelector(".pd-root") || view; document.body.classList.add("pd-pm"); const sn = r.querySelector(".pd-sub"), on = sn && sn.querySelector("a.on"); if (on) sn.scrollLeft = Math.max(0, on.offsetLeft - (sn.clientWidth - on.offsetWidth) / 2); return scr.mount(r); },
    unmount(){ document.body.classList.remove("pd-pm"); return scr.unmount && scr.unmount(); }};
};
/* PDX bridge: v7.6.3/v7.6.4 internals for js/predict-pro.js (leaderboard, copy trading, full trader profile) as window.PDB.
   Copied trades go through the same API.call("predict.order" / "predict.sell") as manual ones (live CLOB book, same balance,
   positions, history, PnL); they are tagged {cp: trader name, cpw: wallet} and the rows show "Copied from <name>". */
try {
  KIND.skip = "Skipped";
  const cpTag = (n, w) => `<small class="pdx-tag" title="${esc(w || "")}"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="3.3"/><path d="M2 20a6 6 0 0 1 12 0"/><path d="M15.5 8.5h6M19 6l2.5 2.5L19 11"/><path d="M21.5 15.5h-6M18 13l-2.5 2.5L18 18"/></svg>Copied from ${esc(n || "trader")}</small>`;
  if (typeof histRow === "function"){ const hr0 = histRow; histRow = h => {
    if (h && h.kind === "skip") return `<a class="pd-hrow" ${h.slug ? `href="#/predict/m/${encodeURIComponent(h.slug)}"` : ""}><span class="pd-hk skip">${esc(KIND.skip)}</span><div class="pd-hrow-m"><b>${esc(h.q || "")}</b><span>${esc(h.note || "")}</span>${h.cp ? cpTag(h.cp, h.cpw) : ""}</div><div class="pd-hrow-r"><b class="num">${usd(h.amount || 0)}</b><small>${ago(h.t)}</small></div></a>`;
    const s = hr0(h); return h && h.cp ? s.replace('</div><div class="pd-hrow-r">', cpTag(h.cp, h.cpw) + '</div><div class="pd-hrow-r">') : s; }; }
  if (typeof posRow === "function"){ const pr0 = posRow; posRow = p => { const s = pr0(p); return p && p.cp ? s.replace('<div class="pd-pg">', `<div class="pdx-ptag">${cpTag(p.cp, p.cpw)}</div><div class="pd-pg">`) : s; }; }
  const tagLast = (token, kind, cp, extra) => { const d = data(), h = d.history.find(x => x.token === token && x.kind === kind); if (h && cp){ h.cp = cp.name; h.cpw = cp.w; } if (h && extra) Object.assign(h, extra); const p = findPos(token); if (p && cp && kind === "buy"){ p.cp = cp.name; p.cpw = cp.w; } save(); emit(); return h; };
  async function pdbMarket(o){
    let ev = o.eslug ? EV.get(o.eslug) : null; if (o.eslug && (!ev || !ev.full)) ev = await fetchEvent(o.eslug).catch(() => null);
    let m = ev && ev.markets.find(x => (o.cid && x.cid === o.cid) || x.tokens.includes(String(o.token)));
    if (!m){ const ms = await getJ(`${GAMMA}/markets?condition_ids=${encodeURIComponent(o.cid || "")}`).catch(() => []); if (ms && ms[0]){ m = normM(ms[0]); const e0 = ms[0].events && ms[0].events[0]; if (!ev) ev = {id: String(e0 ? e0.id : m.id), slug: e0 ? e0.slug : m.slug, title: e0 ? e0.title : m.q, img: m.img, end: m.end, markets: [m]}; } }
    if (!m || m.tokens.length !== 2) throw new Error("Market not found");
    return {ev, m};
  }
  /* v7.6.4: copied buys are sized by ratio and may be fractional (down to $0.01): same fill as a market buy in order(), without the
     $1 minimum of manual orders (orders of $1 or more go through order() itself) */
  reg("predict.copybuy", async r => {
    const amt = r2(+r.amount); if (amt >= 1) return order(Object.assign({}, r, {side: "buy", type: "market"}));
    const c = cfg(), d = data(), fee = c.feePct / 100;
    if (!c.enabled) throw new Error("Prediction market is under maintenance");
    if (!(amt >= .01)) throw new Error("Minimum copied order is $0.01");
    if (amt > bal() + 1e-9) throw new Error("Insufficient balance");
    const f = r2(amt * fee), w = walkBuy(r.levels, amt - f, r.price);
    await debit(amt, "predict"); const pos = addPos(r, w.shares, amt);
    hist(Object.assign(meta(r), {kind: "buy", shares: w.shares, price: w.avg, amount: amt, fee: f}));
    d.vol = r2((d.vol || 0) + amt); save(); emit();
    return {fill: {shares: w.shares, avg: w.avg, amount: amt, fee: f}, position: pos, balance: bal()};
  });
  window.PDB = {
    W, DAPI, GAMMA, CLOB, getJ, esc, ic, fmt, toast, bus, store, usd, usdS, hUsd, cmp, cents, shr, ago, dShort, pctS, sgn, nm, wShort, isW, avPic, nameAv, img, hap, notif, raf,
    drawChart, pdPop, closeOvl, bal, cfg, seed, data: () => data(), positions: () => data().positions, findPos, posValue, loadBooks, openWS,
    onPx: fn => { pxListeners.add(fn); return () => pxListeners.delete(fn); }, onChange: fn => bus.on("predict", fn),
    transfer: () => UI.transferSheet({to: W}), traderSheet,
    /* market BUY of `amount` USDT of the outcome token at the live CLOB book: {eslug, cid, token, oi, amount, cp:{name, w}} */
    async buy(o){
      if (!cfg().enabled) throw new Error("Prediction market is under maintenance");
      const {ev, m} = await pdbMarket(o); if (m.closed || !m.accepting) throw new Error("This market is closed");
      let oi = m.tokens.indexOf(String(o.token)); if (oi < 0) oi = +o.oi === 1 ? 1 : 0;
      await loadBooks(m.tokens).catch(() => {});
      const req = Object.assign(reqMeta(ev, m, oi), {side: "buy", type: "market", amount: r2(+o.amount || 0), levels: levels(m, oi, "ask").slice(0, 60), price: buyPx(m, oi)});
      const r = await API.call("predict.copybuy", req); tagLast(req.token, "buy", o.cp);
      return Object.assign({}, r, {token: req.token, outcome: m.outs[oi], q: req.q, price: req.price, slug: ev.slug});
    },
    /* market SELL of `shares` of a held token (capped by the free shares): {token, shares, cp:{name, w}} */
    async sell(o){
      const p = findPos(String(o.token)); if (!p) throw new Error("You have no shares to sell");
      const free = r4(p.shares - (p.locked || 0)), sh = r4(Math.min(+o.shares || 0, free)); if (!(sh > 0)) throw new Error("Shares are locked in open sell orders");
      const {m} = posMarket(p); await loadBooks(m.tokens).catch(() => {});
      const r = await API.call("predict.sell", {token: p.token, shares: sh, levels: levels(m, p.oi, "bid").slice(0, 60), price: sellPx(m, p.oi)}); tagLast(p.token, "sell", o.cp);
      return Object.assign({}, r, {token: p.token, outcome: p.outcome, q: p.q});
    },
    /* a "Skipped" line in the prediction history (e.g. a copied trade that could not be placed) */
    note(h){ hist(Object.assign({kind: "skip", amount: 0}, h)); save(); emit(); }
  };
} catch (e){ console.error(e); }
})();
