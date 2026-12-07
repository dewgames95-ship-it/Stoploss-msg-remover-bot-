#!/usr/bin/env node
/* node scripts/lp-merge.js <code> <file.json>
   Writes the translated keys in <file.json> into landing/i18n/<code>.js: replaces a key that is already there, adds a new one at the end. */
const fs = require("fs"), path = require("path");
const [code, src] = process.argv.slice(2);
if (!code || !src) { console.error("usage: node scripts/lp-merge.js <code> <file.json>"); process.exit(2); }
const f = path.join(__dirname, "..", "landing", "i18n", code + ".js");
let t = fs.readFileSync(f, "utf8"); const add = [];
const tr = JSON.parse(fs.readFileSync(src, "utf8"));
for (const [k, v] of Object.entries(tr)) {
  const re = new RegExp("^" + JSON.stringify(k).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ': "(?:[^"\\\\]|\\\\.)*"', "m");
  const line = JSON.stringify(k) + ": " + JSON.stringify(String(v));
  if (re.test(t)) t = t.replace(re, () => line); else add.push(line);
}
if (add.length) t = t.replace(/\n\};\s*$/, ",\n" + add.join(",\n") + "\n};\n");
fs.writeFileSync(f, t); console.log(code + ": " + Object.keys(tr).length + " keys (" + add.length + " new)");
