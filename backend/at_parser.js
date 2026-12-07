/* v8.9.1 API Trade signal parser — a faithful port of the signal bot's parser (pair, side, entry, 2nd entry, targets, SL, leverage, margin type).
   Tolerant of emojis, case, separators (:, -, =), '#', '/', Chinese keywords and thousands separators. Pure functions, no I/O.
   parseSignal(text) -> {symbol:"BTC/USDT:USDT", base, quote, side:"long"|"short", entry, second_entry, targets[], stop_loss, leverage, margin_type, position_pct, margin_usdt, book_pct_tp1, move_be_after_tp1} | null
   parseUpdate(text) -> {act:"cancel"|"close"|"tp1".."tp9"|"sl", symbol} | null       validateSignal(sig) -> [problems] */
const NUM = String.raw`(\d+(?:[.,]\d+)?)`;
const f = s => parseFloat(String(s).replace(",", "."));
const ZH = [["止盈目标", " TARGETS "], ["止盈目標", " TARGETS "], ["交易对", " Pair "], ["交易對", " Pair "], ["入场价", " ENTRY "], ["入場價", " ENTRY "], ["入场", " ENTRY "], ["入場", " ENTRY "],
  ["做多", " LONG "], ["做空", " SHORT "], ["买入", " BUY "], ["買入", " BUY "], ["卖出", " SELL "], ["賣出", " SELL "], ["杠杆", " Leverage "], ["槓桿", " Leverage "], ["杠桿", " Leverage "],
  ["全仓", " Cross "], ["全倉", " Cross "], ["逐仓", " Isolated "], ["逐倉", " Isolated "], ["仓位", " Position Size "], ["倉位", " Position Size "], ["止损", " STOP LOSS "], ["止損", " STOP LOSS "],
  ["目标", " Target "], ["目標", " Target "], ["方向", " Direction "], ["：", ":"]];
const THOUSANDS = /(?<![\d.,])(\d{1,3})((?:,\d{3})+)(?=(?:\.\d+)?(?![\d,]))/g;
export function clean(text){
  let t = String(text || "");
  for (const [zh, en] of ZH) t = t.split(zh).join(en);
  t = t.replace(THOUSANDS, (m, a, b) => a + b.replace(/,/g, ""));
  return t.replace(/[^\x00-\x7F—–]+/g, " ").replace(/[—–]/g, "-");
}
const PAIR_RES = [
  /(?:pair|coin|symbol)\s*[:=\-]?\s*#?\s*([A-Z0-9]{2,15})\s*[/\-_ ]?\s*(USDT|USDC|BUSD|USD)\b/i,
  /#\s*([A-Z0-9]{2,15})\s*\/?\s*(USDT|USDC|BUSD|USD)\b/i,
  /\b([A-Z0-9]{2,15})\s*\/\s*(USDT|USDC|BUSD|USD)\b/i,
  /\b([A-Z0-9]{2,15})(USDT|USDC)\b/];
const PAIR_NOQUOTE = [/(?:pair|coin|symbol)\s*[:=\-]?\s*[#$]?\s*([A-Z0-9]{2,15})\b(?!\s*\/)/gi, /[#$]([A-Z][A-Z0-9]{1,14})\b/g];
const NOT_COIN = new Set(["PAIR", "COIN", "LONG", "SHORT", "ENTRY", "TARGET", "TARGETS", "SL", "TP", "STOP", "LEVERAGE", "SIGNAL", "BUY", "SELL", "CROSS", "ISOLATED", "USDT", "USD"]);
const UPDATE_RX = /\b(hit|achieved|reached|done|closed|close|booked|profit|stopped|cancel(?:led)?|breakeven|update|running|secured|gain)\b/i;
const SIGNALISH_RX = /\b(entry|enter|buy\s*zone|stop\s*-?\s*loss|sl)\b\s*[:=\-]?\s*\d/i;
const rx = (s, fl = "i") => new RegExp(s, fl);

export function parseSignal(text){
  if (!text) return null;
  const t = clean(text);
  let base = null, quote = null;
  for (const r of PAIR_RES){ const m = t.match(r); if (m){ base = m[1].toUpperCase(); quote = m[2].toUpperCase(); if (base !== "PAIR" && base !== "COIN") break; base = null; } }
  if (!base){
    outer: for (const r of PAIR_NOQUOTE){ r.lastIndex = 0; for (const m of t.matchAll(r)){ if (!NOT_COIN.has(m[1].toUpperCase())){ base = m[1].toUpperCase(); quote = "USDT"; break outer; } } }
  }
  if (!base) return null;
  let side = null, m = t.match(/(?:direction|side|position|signal|type)\s*[:=\-]?\s*(long|short|buy|sell)/i);
  if (m) side = m[1].toLowerCase(); else { m = t.match(/\b(long|short)\b/i); if (m) side = m[1].toLowerCase(); }
  if (side === "buy") side = "long"; if (side === "sell") side = "short";
  if (!side) return null;
  const sig = {symbol: `${base}/${quote}:${quote}`, base, quote, side, entry: null, second_entry: null, targets: [], stop_loss: null, leverage: null, margin_type: null, position_pct: null, margin_usdt: null, book_pct_tp1: null, move_be_after_tp1: false};
  m = t.match(rx(String.raw`(?<!second\s)(?<!2nd\s)\b(?:entry|entry\s*(?:price|zone)?|buy\s*zone|enter)\b\s*[:=\-]?\s*` + NUM)); if (m) sig.entry = f(m[1]);
  m = t.match(rx(String.raw`(?:second|2nd)\s*entry\s*[:=\-]?\s*` + NUM)); if (m) sig.second_entry = f(m[1]);
  let tps = [];
  const tpText = t.split(/\r?\n/).filter(ln => !/\b(book|move|after|hits?|profits?|breakeven)\b/i.test(ln)).join("\n");
  let i = 0; for (const mm of tpText.matchAll(rx(String.raw`\b(?:target|tp)\s*(\d{1,2}(?=\s*[:=\-]|\s+\d))?\s*[:=\-]?\s*` + NUM, "gi"))){ tps.push([mm[1] ? +mm[1] : i + 1, f(mm[2])]); i++; }
  if (!tps.length){ m = t.match(/targets?\s*[:=]\s*([\d.,\s\-/|]+)/i); if (m) tps = [...m[1].matchAll(rx(NUM, "g"))].map((x, k) => [k + 1, f(x[1])]); }
  if (!tps.length){ m = t.match(/\btargets?\b[ \t]*\n((?:[ \t]*\d[^\n]*(?:\n|$))+)/i); if (m) m[1].split("\n").forEach((ln, k) => { const n = ln.match(rx(String.raw`^\s*` + NUM)); if (n) tps.push([k + 1, f(n[1])]); }); }
  const seen = new Set(); for (const [idx, v] of tps.sort((a, b) => a[0] - b[0])) if (!seen.has(idx)){ seen.add(idx); sig.targets.push(v); }
  m = t.match(rx(String.raw`\b(?:stop\s*-?\s*loss|stoploss|sl)\b\s*[:=\-]?\s*` + NUM)); if (m) sig.stop_loss = f(m[1]);
  m = t.match(/leverage\s*[:=\-]?\s*(isolated|cross)?\s*(\d{1,3})\s*x/i) || t.match(/(isolated|cross)?\s*(\d{1,3})\s*x\b/i);
  if (m){ sig.leverage = parseInt(m[2], 10); if (m[1]) sig.margin_type = m[1].toLowerCase(); }
  if (!sig.margin_type){ m = t.match(/\b(isolated|cross)\b/i); if (m) sig.margin_type = m[1].toLowerCase(); }
  m = t.match(rx(String.raw`position\s*size\s*[:=\-]?\s*` + NUM + String.raw`\s*%`)); if (m) sig.position_pct = f(m[1]);
  m = t.match(rx(String.raw`margin\s*[:=\-]?\s*` + NUM + String.raw`\s*(?:usdt|\$)`)); if (m) sig.margin_usdt = f(m[1]);
  m = t.match(rx(String.raw`book\s*` + NUM + String.raw`\s*%.*?(?:target|tp)\s*1`)); if (m) sig.book_pct_tp1 = f(m[1]);
  if (/(?:move|shift)\s*sl\s*to\s*(?:breakeven|break\s*even|be|entry)/i.test(t)) sig.move_be_after_tp1 = true;
  if (sig.entry == null && !sig.targets.length) return null;
  if (sig.entry == null && sig.stop_loss == null && UPDATE_RX.test(t)) return null;   /* result posts are not new signals */
  return sig;
}

export function validateSignal(sig){
  const errs = [], e = sig.entry;
  if (e == null) return errs;
  if (sig.side === "long"){ if (sig.stop_loss != null && sig.stop_loss >= e) errs.push("SL above entry for LONG"); if (sig.targets.some(x => x <= e)) errs.push("Target below entry for LONG"); }
  else { if (sig.stop_loss != null && sig.stop_loss <= e) errs.push("SL below entry for SHORT"); if (sig.targets.some(x => x >= e)) errs.push("Target above entry for SHORT"); }
  return errs;
}

export function classify(text){
  if (parseSignal(text)) return "signal";
  const t = clean(text || "");
  if (UPDATE_RX.test(t) && !SIGNALISH_RX.test(t)) return "update";
  if (SIGNALISH_RX.test(t) && /\b(long|short|buy|sell)\b/i.test(t)) return "fail";
  return UPDATE_RX.test(t) ? "update" : "other";
}

const CANCEL_RX = /\b(cancel(?:led|ed)?|cancel\s+(?:the\s+)?(?:signal|trade|order))\b/i;
const CLOSE_RX = /\b(close\s+(?:all|now|it|the\s+trade|position|trade|manually)|closed\s+(?:manually|all|in\s+(?:profit|loss))|close\s+at\s+(?:market|entry|breakeven))\b/i;
export function parseUpdate(text){
  if (!text || parseSignal(text)) return null;
  const t = clean(text);
  let act = CANCEL_RX.test(t) ? "cancel" : (CLOSE_RX.test(t) ? "close" : null);
  if (!act){
    const m = t.match(/\b(?:target|tp)\s*#?\s*(\d)\s*(?:is\s+)?(?:hit|reached|done|achieved|smashed)/i);
    if (m) act = "tp" + m[1]; else if (/\b(?:stop\s*-?\s*loss|sl)\s*(?:is\s+)?(?:hit|reached|triggered)/i.test(t)) act = "sl";
  }
  if (!act) return null;
  for (const r of PAIR_RES){ const m = t.match(r); if (m && !["PAIR", "COIN"].includes(m[1].toUpperCase())){ const b = m[1].toUpperCase(); let q = m[2].toUpperCase(); if (q === "USD") q = "USDT"; return {act, symbol: `${b}/${q}:${q}`}; } }
  return null;
}
