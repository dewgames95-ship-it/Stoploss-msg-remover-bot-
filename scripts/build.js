/* Production build: one minified JS + one minified CSS.
   Source stays as separate files (index.html works unbundled for development).
   Output: dist/ = full copy of the site with index.html pointing at app.min.js / app.min.css.
   Usage: npm run build            (then: npm run deploy  -> publishes dist/ to the gh-pages branch) */
const fs = require("fs");
const path = require("path");
const esbuild = require("esbuild");

const ROOT = path.resolve(__dirname, "..");
const DIST = path.join(ROOT, "dist");
const SKIP = new Set(["dist", "node_modules", ".git", "android", "tests", "scripts", ".github", "backend", "wrangler.toml", "package.json", "package-lock.json", "README.md", "SETUP.md", "CLAUDE.md", "clauderules.md", ".wrangler", "setup"]);   /* server code and docs are never published */

const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const ver = (html.match(/js\/update\.js\?v=([\d.]+)/) || [])[1] || String(Date.now());

const cssRe = /<link rel="stylesheet" href="(css\/[^"?]+)(?:\?[^"]*)?">\n?/g;
const jsRe = /<script src="(js\/[^"?]+)(?:\?[^"]*)?"><\/script>\n?/g;
const cssFiles = [...html.matchAll(cssRe)].map(m => m[1]);
const jsFiles = [...html.matchAll(jsRe)].map(m => m[1]);

// JS: concatenated in page order as ONE classic script (same global scope as separate <script> tags).
const js = jsFiles.map(f => `/* ${f} */\n` + fs.readFileSync(path.join(ROOT, f), "utf8")).join("\n;\n");
const jsOut = esbuild.transformSync(js, { minify: true, target: "es2020", legalComments: "none" }).code;
const css = cssFiles.map(f => fs.readFileSync(path.join(ROOT, f), "utf8")).join("\n");
const cssOut = esbuild.transformSync(css, { loader: "css", minify: true, target: ["chrome90", "safari14"] }).code;

// fresh dist = copy of the site
fs.rmSync(DIST, { recursive: true, force: true });
(function copy(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    if (SKIP.has(e.name) || e.name.startsWith(".")) continue;
    const s = path.join(src, e.name), d = path.join(dst, e.name);
    e.isDirectory() ? copy(s, d) : fs.copyFileSync(s, d);
  }
})(ROOT, DIST);

fs.writeFileSync(path.join(DIST, "app.min.js"), jsOut);

/* v7.9 security headers for every static file (Cloudflare Workers assets read dist/_headers). Generated from SEC in backend/worker.js,
   so the API and the static site always send the same policy. */
{
  const w = fs.readFileSync(path.join(ROOT, "backend", "worker.js"), "utf8");
  const csp = [...w.match(/const CSP = \[([\s\S]*?)\]\.join/)[1].matchAll(/"([^"]+)"/g)].map(m => m[1]).join("; ");
  const sec = [...w.match(/const SEC = \{([\s\S]*?)\n\};/)[1].matchAll(/"([a-z-]+)":\s*(?:"([^"]*)"|CSP)/g)].map(m => `  ${m[1]}: ${m[2] === undefined ? csp : m[2]}`);
  if (sec.length < 6) throw new Error("build: could not read security headers from backend/worker.js");
  fs.writeFileSync(path.join(DIST, "_headers"), "/*\n" + sec.join("\n") + "\n");
}
fs.writeFileSync(path.join(DIST, "app.min.css"), cssOut);

let out = html;
let firstCss = true, firstJs = true;
out = out.replace(cssRe, () => firstCss ? (firstCss = false, `<link rel="stylesheet" href="app.min.css?v=${ver}">\n`) : "");
out = out.replace(jsRe, () => firstJs ? (firstJs = false, `<script src="app.min.js?v=${ver}"></script>\n`) : "");
fs.writeFileSync(path.join(DIST, "index.html"), out);

const kb = n => (n / 1024).toFixed(0) + " KB";
const srcJs = jsFiles.reduce((a, f) => a + fs.statSync(path.join(ROOT, f)).size, 0);
const srcCss = cssFiles.reduce((a, f) => a + fs.statSync(path.join(ROOT, f)).size, 0);
console.log(`v${ver}: ${jsFiles.length} JS files ${kb(srcJs)} -> app.min.js ${kb(jsOut.length)} | ${cssFiles.length} CSS files ${kb(srcCss)} -> app.min.css ${kb(cssOut.length)}`);
