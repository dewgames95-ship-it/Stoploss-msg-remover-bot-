#!/usr/bin/env node
/* Landing page translations (landing/i18n/<code>.js).
     node scripts/lp-i18n.js keys     print how many keys landing/i18n/en.js has
     node scripts/lp-i18n.js check    every other language file: missing keys, extra keys, and {placeholders} or HTML tags that differ from English
                                      (also: every key used in the landing code exists in en.js). Exit code 1 when something is wrong.
   See landing/i18n/README.md. */
const fs = require("fs"), path = require("path"), vm = require("vm");
const L = path.join(__dirname, "..", "landing"), D = path.join(L, "i18n");
const load = f => { const c = {}; c.window = c; vm.runInNewContext(fs.readFileSync(path.join(D, f), "utf8"), c, { filename: f }); const code = f.replace(/\.js$/, ""); return (c.NTL || {})[code]; };
const en = load("en.js");
if (!en) { console.error("landing/i18n/en.js has no NTL[\"en\"]"); process.exit(1); }
const holders = s => (String(s).match(/\{\w+\}/g) || []).filter(h => h !== "{brand}").sort().join(" ");   /* {brand} = the app name from Admin -> Branding; older translations still write the name itself, both work (landing/t.js) */
const tags = s => (String(s).match(/<\/?[a-zA-Z][^>]*>/g) || []).map(t => t.replace(/\s+[^>]*>/, ">").replace(/\s*\/?>$/, ">")).sort().join(" ");
const cmd = process.argv[2];
if (cmd === "keys") { console.log(Object.keys(en).length); process.exit(0); }
if (cmd !== "check") { console.error("usage: node scripts/lp-i18n.js keys | check"); process.exit(2); }
let bad = 0;
const say = (code, msg) => { console.log(`${code}: ${msg}`); bad++; };
/* 1. keys used in the landing code must exist in en.js (literal keys only; keys built at runtime like "rev." + i are not seen here) */
const used = new Set();
for (const f of fs.readdirSync(L).filter(f => /\.(js|html)$/.test(f) && f !== "t.js")) {
  const t = fs.readFileSync(path.join(L, f), "utf8");
  for (const m of t.matchAll(/data-t(?:-[a-z]+)?="([^"]+)"/g)) used.add(m[1]);
  for (const m of t.matchAll(/\b(?:NTT(?:\.h)?|T)\(\s*"([a-z0-9.]+)"(?!\s*\+)/g)) used.add(m[1]);
}
for (const k of used) if (!(k in en)) say("en", `key used in the landing code but not defined: ${k}`);
/* 2. every other language file */
const files = fs.readdirSync(D).filter(f => /\.js$/.test(f) && f !== "en.js").sort();
for (const f of files) {
  const code = f.replace(/\.js$/, ""); let t;
  try { t = load(f); } catch (e) { say(code, "cannot run the file: " + e.message); continue; }
  if (!t) { say(code, `file does not define NTL["${code}"]`); continue; }
  const miss = Object.keys(en).filter(k => typeof t[k] !== "string" || !t[k].trim()), extra = Object.keys(t).filter(k => !(k in en));
  if (miss.length) say(code, `${miss.length} missing key(s): ${miss.slice(0, 8).join(", ")}${miss.length > 8 ? " ..." : ""}`);
  if (extra.length) say(code, `${extra.length} extra key(s): ${extra.slice(0, 8).join(", ")}${extra.length > 8 ? " ..." : ""}`);
  for (const k of Object.keys(en)) {
    if (typeof t[k] !== "string" || !t[k].trim()) continue;
    if (holders(en[k]) !== holders(t[k])) say(code, `placeholders differ in ${k}: "${holders(en[k])}" vs "${holders(t[k])}"`);
    if (tags(en[k]) !== tags(t[k])) say(code, `HTML tags differ in ${k}: "${tags(en[k])}" vs "${tags(t[k])}"`);
  }
}
console.log(bad ? `\n${bad} problem(s) in ${files.length} language file(s)` : `ok: ${Object.keys(en).length} keys, ${files.length} language file(s) checked`);
process.exit(bad ? 1 : 0);
