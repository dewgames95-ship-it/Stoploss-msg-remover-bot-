/* Server prices for the Real trading engines (backend/eng_trade.js). Same feeds as the app (js/market.js):
   crypto -> Binance spot (data-api.binance.vision, api.binance.com), Binance TradFi perpetuals -> fapi (fapi.binance.com, www.binance.com),
   forex / metals / indices / commodities -> biquote.io. Constants mirror js/config.js + js/engine.js.
   Test-only price override: rows "tp:<SYM>" in tkv, read ONLY when env.TEST_PRICES === "1" (never set it in production). */

export const C = {
  PAYOUT: 0.92, MAX_OPEN: 10, FEE: 0.0001, MMR: 0.004,
  BIN_EXPS: [30, 60, 120, 180, 300, 600, 900, 1800, 3600],
  LEVERAGE_MAX: {crypto: 125, forex: 500, metal: 200, stock: 20, index: 100, commodity: 100},
  TRADABLE_CRYPTO: ["BTC","ETH","BNB","SOL","XRP","DOGE","ADA","TRX","AVAX","LINK","TON","DOT","SHIB","LTC","BCH","NEAR","UNI","APT","SUI","ARB","OP","PEPE","WIF","INJ","FET","RENDER","ATOM","FIL","ICP","ETC","XLM","HBAR","SEI","TIA","AAVE","POL","TAO","WLD","ENA","ONDO","JUP","BONK","FLOKI","TRUMP"],
  STABLES: ["USDC","FDUSD","TUSD","BUSD","USDP","DAI","EUR","AEUR","USDE","PYUSD","USD1","XUSD","EURI","BFUSD","RLUSD","USDS","UST","USTC","GBP","TRY","BRL","U","RWUSD","XAUT","PAXG","WBTC","WBETH","BNSOL"]
};
const SPOT_H = ["https://data-api.binance.vision", "https://api.binance.com"];
const FAPI_H = ["https://fapi.binance.com", "https://www.binance.com"];
const BQ = "https://biquote.io";

/* fixed (biquote) instruments: same lists as js/config.js + the catalogue classes in js/market.js */
const FX = "EURUSD GBPUSD USDJPY AUDUSD USDCAD USDCHF NZDUSD EURJPY GBPJPY EURGBP EURCHF AUDJPY EURAUD GBPCHF CADJPY CHFJPY AUDCAD AUDNZD EURCAD GBPAUD USDSGD USDHKD USDMXN USDZAR USDTRY USDCNH".split(" ");
const METAL = ["XAUUSD", "XAGUSD", "XPTUSD", "XPDUSD"];
const INDEX = ["US500", "USTEC", "US30", "DE30", "UK100", "JP225", "SPX500", "NAS100", "US2000", "DXY", "GER40", "FR40", "FRA40", "JPN225", "AUS200", "HK50", "STOXX50", "ESTX50", "CHINA50"];
const COMMOD = ["USOIL", "UKOIL", "XNGUSD", "XALUSD", "XPBUSD"];
const CCY = new Set("USD EUR GBP JPY CHF AUD NZD CAD SGD HKD NOK SEK DKK MXN ZAR TRY PLN CNH HUF CZK INR BRL".split(" "));
const TF_METAL = new Set(["XAU", "XAG", "XPT", "XPD"]), TF_COMMOD = new Set(["CL", "BZ", "NATGAS", "COPPER", "XCU", "HG", "NG", "WTI", "BRENT"]);

async function jget(url, ms = 6000){
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms);
  try { const r = await fetch(url, {signal: ctl.signal, headers: {accept: "application/json"}}); if (!r.ok) { const e = new Error("HTTP " + r.status); e.status = r.status; throw e; } return await r.json(); }
  finally { clearTimeout(t); }
}
async function multi(hosts, path){
  let err; for (const h of hosts){ try { return await jget(h + path); } catch (e) { err = e; if (e.status === 400) throw e; } }
  throw err || new Error("unreachable");
}
const spot = p => multi(SPOT_H, p), fapi = p => multi(FAPI_H, p);

/* static class of a symbol (no network): bq instruments, or "usdt" (decided by Binance) */
function staticMeta(sym){
  if (FX.includes(sym)) return {sym, type: "forex", src: "bq"};
  if (METAL.includes(sym)) return {sym, type: "metal", src: "bq"};
  if (INDEX.includes(sym)) return {sym, type: "index", src: "bq"};
  if (COMMOD.includes(sym)) return {sym, type: "commodity", src: "bq"};
  if (/^[A-Z0-9]{2,20}USDT$/.test(sym)) return {sym, type: null, src: null};
  return null;
}
function tfType(base){
  if (TF_METAL.has(base)) return "metal";
  if (TF_COMMOD.has(base)) return "commodity";
  if (/^[A-Z]{6}$/.test(base) && CCY.has(base.slice(0, 3)) && CCY.has(base.slice(3))) return "forex";
  return "stock";
}

/* one price context per request / cron run (caches every lookup) */
export function prices(env){
  const db = env.DB, test = env.TEST_PRICES === "1";
  const metaC = new Map(), pxC = new Map();
  let tp = null;
  async function testPx(sym){
    if (!test) return null;
    if (!tp){ tp = new Map(); try { const r = await db.prepare("SELECT k, v FROM tkv WHERE k LIKE 'tp:%'").all(); for (const x of r.results) tp.set(x.k.slice(3), +x.v); } catch {} }
    return tp.get(sym) > 0 ? tp.get(sym) : null;
  }
  async function meta(sym){
    sym = String(sym || "").toUpperCase();
    if (metaC.has(sym)) return metaC.get(sym);
    let m = staticMeta(sym);
    if (m && !m.src){
      const base = sym.slice(0, -4);
      if (C.STABLES.includes(base) && sym !== "USDCUSDT") m = null;
      else {
        const t = await testPx(sym);
        try { const j = await spot(`/api/v3/ticker/price?symbol=${sym}`); if (+j.price > 0){ m = {sym, type: "crypto", src: "spot", base}; pxC.set(sym, {price: t || +j.price, closed: false}); } } catch {}
        if (!m.src){ try { const j = await fapi(`/fapi/v1/ticker/price?symbol=${sym}`); if (+j.price > 0){ m = {sym, type: tfType(base), src: "fapi", base}; pxC.set(sym, {price: t || +j.price, closed: false}); } } catch {} }
        if (!m.src && t){ m = {sym, type: "crypto", src: "spot", base}; }
        if (!m.src) m = null;
      }
    }
    metaC.set(sym, m); return m;
  }
  /* live price {price, closed} or null */
  async function px(sym){
    sym = String(sym || "").toUpperCase();
    if (pxC.has(sym)) return pxC.get(sym);
    const m = await meta(sym); if (!m) return null;
    if (pxC.has(sym)) return pxC.get(sym);
    let r = null; const t = await testPx(sym);
    if (t) r = {price: t, closed: false};
    else try {
      if (m.src === "spot"){ const j = await spot(`/api/v3/ticker/price?symbol=${sym}`); if (+j.price > 0) r = {price: +j.price, closed: false}; }
      else if (m.src === "fapi"){ const j = await fapi(`/fapi/v1/ticker/price?symbol=${sym}`); if (+j.price > 0) r = {price: +j.price, closed: false}; }
      else { const j = await jget(`${BQ}/api/latest?symbols=${encodeURIComponent(sym)}`), q = j && j[sym];
        const mid = q ? (+q.mid || (+q.bid + +q.ask) / 2) : 0;
        if (mid > 0) r = {price: mid, closed: String(q.marketState || "").toLowerCase() === "closed" || !!q.stale}; }
    } catch {}
    pxC.set(sym, r); return r;
  }
  /* several live prices at once (spot symbols in one call) */
  async function many(syms){
    syms = [...new Set(syms.map(s => String(s).toUpperCase()))].filter(s => !pxC.has(s));
    const sp = [];
    for (const s of syms){ const m = await meta(s); if (m && m.src === "spot" && !pxC.has(s) && !(await testPx(s))) sp.push(s); }
    if (sp.length > 1){ try { const j = await spot(`/api/v3/ticker/price?symbols=${encodeURIComponent(JSON.stringify(sp))}`); for (const x of j) if (+x.price > 0) pxC.set(x.symbol, {price: +x.price, closed: false}); } catch {} }
    const out = {}; for (const s of syms) out[s] = await px(s);
    return out;
  }
  /* price at a past moment (Up/Down and options settlement): deterministic, so late settlement gives the same result */
  async function at(sym, ms){
    sym = String(sym || "").toUpperCase();
    const t = await testPx(sym); if (t) return t;
    const m = await meta(sym); if (!m) return null;
    try {
      if (m.src === "spot"){
        const s0 = Math.floor((ms - 1) / 1000) * 1000;
        const k = await spot(`/api/v3/klines?symbol=${sym}&interval=1s&startTime=${s0}&limit=1`);
        if (k[0] && k[0][0] === s0) return +k[0][4];
        const k2 = await spot(`/api/v3/klines?symbol=${sym}&interval=1s&endTime=${ms - 1}&limit=1`); if (k2[0]) return +k2[0][4];
      } else if (m.src === "fapi"){
        const a = await fapi(`/fapi/v1/aggTrades?symbol=${sym}&startTime=${ms - 30000}&endTime=${ms - 1}&limit=1000`);
        if (a.length) return +a[a.length - 1].p;
        const k = await fapi(`/fapi/v1/klines?symbol=${sym}&interval=1m&endTime=${ms - 1}&limit=1`); if (k[0]) return +k[0][4];
      } else {
        /* v8.5.4 only a FINISHED 1-minute bar settles (its close), so the moment of settlement can't be picked to get a better live price */
        const b0 = Math.floor((ms - 1) / 60000) * 60000; if (Date.now() < b0 + 65000) return null;
        const j = await jget(`${BQ}/api/${encodeURIComponent(sym)}/ohlc?interval=1m&limit=300`);
        const bars = (j.bars || []).map(b => ({t: Date.parse(b.openTime), c: +b.close})).filter(b => b.c > 0).sort((a, b) => a.t - b.t);
        let best = null; for (const b of bars) if (b.t <= ms - 1) best = b; if (best && best.t === b0) return best.c;
        if (best && bars.some(b => b.t > b0)) return best.c;
      }
    } catch {}
    return null;
  }
  /* high / low between two moments from 1-minute candles (liquidation, TP/SL and limit fills between cron runs) */
  async function range(sym, from, to = Date.now()){
    sym = String(sym || "").toUpperCase();
    const t = await testPx(sym); if (t) return {hi: t, lo: t};
    const m = await meta(sym); if (!m) return null;
    const n = Math.max(1, Math.min(60, Math.ceil((to - from) / 60000) + 1)), st = Math.floor(from / 60000) * 60000;
    try {
      let rows;
      if (m.src === "spot") rows = (await spot(`/api/v3/klines?symbol=${sym}&interval=1m&startTime=${st}&limit=${n}`)).map(k => [+k[0], +k[2], +k[3]]);
      else if (m.src === "fapi") rows = (await fapi(`/fapi/v1/klines?symbol=${sym}&interval=1m&startTime=${st}&limit=${n}`)).map(k => [+k[0], +k[2], +k[3]]);
      else rows = ((await jget(`${BQ}/api/${encodeURIComponent(sym)}/ohlc?interval=1m&limit=${Math.min(300, n + 2)}`)).bars || []).map(b => [Date.parse(b.openTime), +b.high, +b.low]).filter(r => r[0] >= st);
      rows = rows.filter(r => r[1] > 0 && r[2] > 0);
      if (!rows.length) return null;
      return {hi: Math.max(...rows.map(r => r[1])), lo: Math.min(...rows.map(r => r[2]))};
    } catch { return null; }
  }
  /* crypto rank (top 10 by 24h quote volume among the main coins) and Up/Down tradability; cached for an hour in tkv */
  async function rankInfo(){
    let c = null; try { const r = await db.prepare("SELECT v, t FROM tkv WHERE k = 'tmeta'").first(); if (r) c = JSON.parse(r.v); if (r && Date.now() - r.t > 3600e3) c = null; } catch {}
    if (c) return c;
    try {
      const list = C.TRADABLE_CRYPTO.map(b => b + "USDT");
      const j = await spot(`/api/v3/ticker/24hr?type=MINI&symbols=${encodeURIComponent(JSON.stringify(list))}`);
      const top = j.filter(x => +x.quoteVolume > 0).sort((a, b) => b.quoteVolume - a.quoteVolume).slice(0, 10).map(x => x.symbol);
      c = {top}; await db.prepare("INSERT OR REPLACE INTO tkv (k, v, t) VALUES ('tmeta', ?, ?)").bind(JSON.stringify(c), Date.now()).run();
      return c;
    } catch { return {top: ["BTCUSDT", "ETHUSDT", "SOLUSDT", "XRPUSDT", "BNBUSDT", "DOGEUSDT", "SUIUSDT", "ADAUSDT", "TRXUSDT", "LINKUSDT"]}; }
  }
  async function binTradable(m){
    if (m.type !== "crypto") return true;
    if (C.TRADABLE_CRYPTO.includes(m.base)) return true;
    if (m.sym === "USDCUSDT") return false;
    try { const j = await spot(`/api/v3/ticker/24hr?type=MINI&symbol=${m.sym}`); return +j.quoteVolume >= 1e6; } catch { return false; }
  }
  return {meta, px, many, at, range, rankInfo, binTradable, test};
}
