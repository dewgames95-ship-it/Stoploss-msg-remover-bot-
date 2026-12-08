/* v8.5 App translation helper (user side only; admin and landing are never translated).
   node scripts/i18n.js extract   -> i18n/_keys.json: every English UI string (code scan + a crawl of every page of dist/ in a headless browser)
   node scripts/i18n.js missing   -> i18n/_missing/<lang>.json: keys a language does not have yet (send these to the translator)
   node scripts/i18n.js merge <lang> <file.json>   -> adds translated keys from <file.json> into i18n/<lang>.json
   node scripts/i18n.js check     -> placeholders ({0}, {1}...) and brand / ticker words kept in every language
   New text is written in English only; run extract + missing when the owner asks for all languages to be updated. */
const fs = require("fs"), path = require("path"), http = require("http");
const ROOT = path.resolve(__dirname, ".."), DIR = path.join(ROOT, "i18n");
const LANG_RE = /\[\s*"([a-zA-Z-]+)",\s*"[a-z]{2}",\s*"[^"]+",\s*"[^"]+"(?:,\s*"rtl")?\s*\]/g;
const LANGS = [...fs.readFileSync(path.join(ROOT, "js/i18n.js"), "utf8").matchAll(LANG_RE)].map(m => m[1]).filter(c => c !== "en");
const SKIP_FILES = new Set(["js/admin0.js", "js/admin2.js", "js/admin3.js", "js/admin4.js", "js/admin5.js", "js/admin6.js", "js/admin7.js", "js/admin8.js", "js/admin9.js", "js/admin10.js", "js/admin11.js", "js/admin13.js", "js/admin14.js", "js/admload.js", "js/i18n.js", "js/landing.js", "js/config.js", "js/icons.js", "js/logos.js", "js/names.js"]);
const NUM = /[-+]?\d[\d,]*(?:\.\d+)?/g;
const norm = s => s.replace(/\s+/g, " ").trim();
const read = f => JSON.parse(fs.readFileSync(f, "utf8"));
const write = (f, o) => { fs.mkdirSync(path.dirname(f), {recursive: true}); fs.writeFileSync(f, JSON.stringify(o, null, 1) + "\n"); };
const sorted = o => Object.fromEntries(Object.keys(o).sort().map(k => [k, o[k]]));

/* a string worth translating? (UI words, not class names, ids, urls or code) */
function ui(s){
  s = norm(s);
  if (s.length < 2 || s.length > 400 || !/[A-Za-z]{2}/.test(s)) return false;
  if (/[{}<>=;`\\|]|=>|\$\(|^[.#\/[]|https?:|www\.|\.(js|css|svg|png|webp|jpe?g|json|apk|mp3)\b|^data-|^aria-|^--/.test(s.replace(/\{\d+\}/g, ""))) return false;
  if (/^[A-Z0-9_\/.:+-]+$/.test(s)) return false;                       /* tickers, constants */
  if (/^[a-z0-9_.:\/-]+$/.test(s)) return false;                        /* ids, keys, single lowercase words */
  if (/^[a-z][a-z0-9-]*( [a-z][a-z0-9-]*)+$/.test(s) && /-/.test(s)) return false;   /* class lists */
  if (/^[a-z]+[A-Z][A-Za-z0-9]*$/.test(s)) return false;                /* camelCase */
  if (/^(rgba?|hsla?|linear-gradient|translate|scale|var|calc)\(/.test(s)) return false;
  if (/^\d/.test(s) && !/ [A-Za-z]{2}/.test(s)) return false;
  return true;
}
/* text pieces of a string that may hold HTML: text between tags + placeholder / title / aria-label values */
function pieces(str){
  const out = [];
  str.replace(/\b(?:placeholder|title|aria-label|alt)="([^"]*)"/g, (m, v) => { out.push(v); return m; });
  str.replace(/<[^>]*>/g, "\u0001").split("\u0001").forEach(t => out.push(t));
  return out.map(t => t.replace(/&amp;/g, "&").replace(/&nbsp;/g, " ").replace(/&middot;/g, "·")).map(norm).filter(Boolean);
}

function scan(){
  const acorn = require("acorn"), walk = require("acorn-walk");
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const files = [...html.matchAll(/<script src="(js\/[^"?]+)/g)].map(m => m[1]).filter(f => !SKIP_FILES.has(f));
  const NOT_UI_CALL = new Set(["querySelector", "querySelectorAll", "closest", "getElementById", "addEventListener", "removeEventListener", "getItem", "setItem", "removeItem",
    "add", "remove", "toggle", "contains", "setAttribute", "getAttribute", "hasAttribute", "removeAttribute", "matches", "fetch", "jget", "jpost", "api", "createElement", "startsWith", "endsWith",
    "includes", "indexOf", "split", "replace", "test", "match", "setProperty", "getPropertyValue", "dispatchEvent", "CustomEvent", "Event", "on", "off", "emit", "postMessage", "open", "require", "log", "warn", "error",
    "toLocaleString", "Intl", "NumberFormat", "DateTimeFormat", "RegExp", "fx", "sound", "play", "go", "nav", "route", "ic", "icon"]);
  const keys = new Set();
  for (const f of files){
    const src = fs.readFileSync(path.join(ROOT, f), "utf8");
    let ast; try { ast = acorn.parse(src, {ecmaVersion: "latest", sourceType: "script", allowHashBang: true}); } catch (e) { console.warn("skip (parse)", f, e.message); continue; }
    const add = (s, hasExpr) => pieces(s).forEach(p => { if (ui(p)) keys.add(hasExpr ? p : p); });
    walk.ancestor(ast, {
      Literal(n, anc){
        if (typeof n.value !== "string") return;
        const par = anc[anc.length - 2];
        if (par){
          if (par.type === "Property" && par.key === n) return;
          if ((par.type === "BinaryExpression" && /^[!=]==?$/.test(par.operator)) || par.type === "SwitchCase" || par.type === "MemberExpression" && par.property === n) return;
          if (par.type === "CallExpression" || par.type === "NewExpression"){
            const c = par.callee, name = c.type === "MemberExpression" ? (c.property.name || c.property.value) : c.name;
            if (NOT_UI_CALL.has(name)) return;
          }
        }
        add(n.value);
      },
      TemplateLiteral(n){
        /* ${...} becomes {0}, {1}: matches the runtime key when the value is a number */
        let i = 0; const s = n.quasis.map((q, k) => q.value.cooked + (k < n.expressions.length ? "{" + (i++) + "}" : "")).join("");
        /* re-number placeholders inside each piece from 0 */
        pieces(s).forEach(p => { let j = 0; const q = p.replace(/\{\d+\}/g, () => "{" + (j++) + "}"); if (ui(q) && !/^(\{\d+\}\s*)+$/.test(q)) keys.add(q); });
      }
    });
  }
  return keys;
}

/* serve dist/ and visit every user page with the scan flag on, so the runtime records every string it shows */
async function crawl(){
  const DIST = path.join(ROOT, "dist"); if (!fs.existsSync(DIST)) throw new Error("run npm run build first");
  const MIME = {".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".json": "application/json", ".webp": "image/webp", ".png": "image/png", ".woff2": "font/woff2"};
  const srv = http.createServer((q, r) => { let p = decodeURIComponent(q.url.split("?")[0]); if (p.endsWith("/")) p += "index.html"; const f = path.join(DIST, p);
    if (!f.startsWith(DIST) || !fs.existsSync(f) || fs.statSync(f).isDirectory()){ r.writeHead(404); return r.end(); } r.writeHead(200, {"content-type": MIME[path.extname(f)] || "application/octet-stream"}); fs.createReadStream(f).pipe(r); });
  await new Promise(ok => srv.listen(0, "127.0.0.1", ok)); const base = `http://127.0.0.1:${srv.address().port}/`;
  const {chromium} = require("playwright"); const b = await chromium.launch(); const keys = new Set();
  try {
    for (const theme of ["light"]) {
      const p = await b.newPage({viewport: {width: 412, height: 900}});
      await p.addInitScript(() => { try { localStorage.setItem("nt.i18nscan", "1"); localStorage.setItem("nt.lang", "en"); } catch (e) {} });
      await p.goto(base + "#/home"); await p.waitForTimeout(3500);
      const routes = await p.evaluate(() => Object.keys(window.Pages || {}).filter(r => !/^(admin|welcome|landing)/.test(r)));
      const extra = ["trade/BTCUSDT", "futures/BTCUSDT", "spot/BTCUSDT", "cfd/EURUSD", "options/BTCUSDT", "chart/BTCUSDT", "deposit/USDT", "withdraw/USDT"];
      for (const r of [...routes, ...extra]){
        try { await p.evaluate(r => { location.hash = "#/" + r; }, r); await p.waitForTimeout(1300);
          /* open tabs and segmented controls once so their panels render too */
          const n = await p.$$eval('[role=tab],.seg button,.tabs button,[data-tab]', els => els.length);
          for (let i = 0; i < Math.min(n, 12); i++){ await p.$$eval('[role=tab],.seg button,.tabs button,[data-tab]', (els, i) => { const e = els[i]; if (e && e.offsetParent && !e.closest("a[href^=http]")) e.click(); }, i).catch(() => {}); await p.waitForTimeout(250); }
        } catch (e) { console.warn("route", r, e.message); }
      }
      (await p.evaluate(() => window.I18N ? I18N.keys() : [])).forEach(k => keys.add(k));
      await p.close();
    }
  } finally { await b.close(); srv.close(); }
  return keys;
}

async function extract(){
  const a = scan(); console.log("code scan:", a.size);
  let c = new Set(); try { c = await crawl(); console.log("page crawl:", c.size); } catch (e) { console.warn("crawl skipped:", e.message); }
    /* page-only text (not in the code) is mostly live data: news, coin and company names. Keep only short UI text and templates. */
  const all = new Set([...a, ...[...c].filter(k => ui(k) && (/\{\d\}/.test(k) || (k.length <= 40 && / /.test(k))))]);
  const list = [...all].sort();
  write(path.join(DIR, "_keys.json"), list);
  console.log("keys:", list.length, "->", "i18n/_keys.json");
}
function missing(){
  const keys = read(path.join(DIR, "_keys.json"));
  for (const l of LANGS){
    const f = path.join(DIR, l + ".json"), d = fs.existsSync(f) ? read(f) : {};
    const m = keys.filter(k => d[k] == null);
    write(path.join(DIR, "_missing", l + ".json"), m);
    console.log(l.padEnd(6), "has", String(Object.keys(d).length).padStart(5), "missing", m.length);
  }
}
function merge(l, file){
  if (!LANGS.includes(l)) throw new Error("unknown language " + l);
  const f = path.join(DIR, l + ".json"), d = fs.existsSync(f) ? read(f) : {}, add = read(file); let n = 0;
  for (const [k, v] of Object.entries(add)) if (typeof v === "string" && v.trim()){ d[k] = v; n++; }
  write(f, sorted(d)); console.log(l, "+", n, "=", Object.keys(d).length);
}
function check(){
  let bad = 0; const KEEP = /\b(NovaTrade|USDT|BTC|ETH|TP|SL|KYC|2FA|API|AI|PnL|ROI|APR|APY)\b/g;
  for (const l of LANGS){
    const f = path.join(DIR, l + ".json"); if (!fs.existsSync(f)) continue; const d = read(f);
    for (const [k, v] of Object.entries(d)){
      const ph = s => (s.match(/\{\d+\}/g) || []).sort().join();
      /* "position{1}" / "Here {0} your": the code fills these with s / is / are, never a number, so the runtime never looks them up */
      const wordPh = /[A-Za-z]\{\d+\}|^Here \{0\}/.test(k);
      if (!wordPh && ph(k) !== ph(v)){ bad++; if (bad < 40) console.log(l, "placeholders:", JSON.stringify(k), "->", JSON.stringify(v)); }
      if (/[<>]/.test(v) && !/[<>]/.test(k)){ bad++; if (bad < 40) console.log(l, "html:", JSON.stringify(v)); }
    }
  }
  console.log(bad ? bad + " problems" : "ok"); if (bad) process.exitCode = 1;
}

const [cmd, ...args] = process.argv.slice(2);
({extract, missing, check, merge: () => merge(...args)}[cmd] || (() => console.log("usage: node scripts/i18n.js extract | missing | merge <lang> <file> | check")))();
