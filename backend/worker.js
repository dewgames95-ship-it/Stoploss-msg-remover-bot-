/* NovaTrade Worker: /api/* -> backend/api.js, everything else -> static site (dist/).
   v7.9 security headers on every response (OWASP: CSP, HSTS, no framing, no MIME sniffing, no referrer leaks, locked browser features). */
import {vipPublic} from "./eng_vip.js";
import {handleApi, cleanup, scanDeposits, runCrons, siteInfo} from "./api.js";
import {mediaGet} from "./eng_media.js";   /* v9.2 */
import {isBlocked} from "./eng_ipblock.js";   /* v9.5 IP block */

/* scripts: own files only (QR reader and ethers for admin are in js/vendor/), blob: (admin code,
   js/admload.js) and WebAssembly (3D race decoder). No inline scripts and no eval in the app. */
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval' blob: https://static.cloudflareinsights.com",   /* v8.6 no CDN scripts: QR reader and ethers are in js/vendor/ */
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob: https:",
  "media-src 'self' data: blob: https:",
  "connect-src 'self' https: wss: blob: data:",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "frame-src 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "upgrade-insecure-requests"
].join("; ");
/* the Money Game page (racer/index.html) still has large inline scripts: same policy plus inline scripts, for /racer/ only */
const CSP_RACER = CSP.replace("script-src 'self'", "script-src 'self' 'unsafe-inline'").replace("frame-ancestors 'none'", "frame-ancestors 'self'");   /* it runs in an iframe of the app */
const SEC = {
  "content-security-policy": CSP,
  "strict-transport-security": "max-age=31536000; includeSubDomains",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "strict-origin-when-cross-origin",
  "permissions-policy": "camera=(self), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()",
  "cross-origin-opener-policy": "same-origin"
};
function secure(res){
  const r = new Response(res.body, res);
  for (const [k, v] of Object.entries(SEC)) r.headers.set(k, v);
  r.headers.delete("x-powered-by"); r.headers.delete("server");
  return r;
}

/* v8.8 domain routing. env.DOMAIN / APP_HOST / API_HOST / ADMIN_HOST come from wrangler.toml [vars], which scripts/build.js generates from domain.json.
   Without env.DOMAIN everything behaves as before (one host serves app + API). */
const JSONH = {"content-type": "application/json; charset=utf-8", "cache-control": "no-store"};
const notFound = () => secure(new Response(JSON.stringify({ok: false, error: "Not found"}), {status: 404, headers: JSONH}));
const TXT = (b, t) => secure(new Response(b, {headers: {"content-type": t || "text/plain; charset=utf-8", "cache-control": "public, max-age=3600"}}));
const ROOT_FILES = new Set(["/domain.json", "/favicon.svg", "/favicon.ico"]);   /* served from the root of dist/ on the main domain (everything else there is the landing site) */
const CORS_HEADERS = "content-type, authorization";
function corsHeaders(origin, allowed){
  if (!origin || !allowed.has(origin)) return null;
  return {"access-control-allow-origin": origin, "access-control-allow-credentials": "true", "access-control-allow-methods": "GET, POST, OPTIONS", "access-control-allow-headers": CORS_HEADERS, "access-control-max-age": "600", "vary": "Origin"};
}
/* v8.9 GET /api/site: public brand + social links + reviews for the landing page and the login pages. Cached 60 s at the edge; no secrets. */
const SITE_H = {"content-type": "application/json; charset=utf-8", "access-control-allow-origin": "*", "access-control-allow-methods": "GET, OPTIONS", "access-control-max-age": "600"};
async function siteRes(request, env, ctx){
  if (request.method === "OPTIONS") return secure(new Response(null, {status: 204, headers: SITE_H}));
  if (request.method !== "GET" && request.method !== "HEAD") return secure(new Response(JSON.stringify({error: "Not found"}), {status: 405, headers: JSONH}));
  const key = new Request("https://site.cache.invalid/api/site"); let c = null; try { c = typeof caches !== "undefined" ? caches.default : null; } catch {}
  let hit = null; try { hit = c && await c.match(key); } catch {}
  if (hit) return secure(new Response(request.method === "HEAD" ? null : hit.body, hit));
  let body; try { body = JSON.stringify(await siteInfo(env)); } catch { body = JSON.stringify({brand: {name: "", logo: ""}, social: {}, reviews: null}); }
  const res = new Response(body, {headers: Object.assign({"cache-control": "public, max-age=60"}, SITE_H)});
  if (c) try { const p = c.put(key, res.clone()); ctx && ctx.waitUntil ? ctx.waitUntil(p) : await p; } catch {}
  return secure(new Response(request.method === "HEAD" ? null : res.body, res));
}
/* v9.5 GET/POST /api/vip/public: visible VIP plans for the landing (no login, no secrets, any origin, cached 60 s) */
const VIPP_H = {"content-type": "application/json; charset=utf-8", "access-control-allow-origin": "*", "access-control-allow-methods": "GET, POST, OPTIONS", "access-control-allow-headers": "content-type", "access-control-max-age": "600"};
async function vipPubRes(request, env, ctx){
  if (request.method === "OPTIONS") return secure(new Response(null, {status: 204, headers: VIPP_H}));
  if (request.method !== "GET" && request.method !== "HEAD" && request.method !== "POST") return secure(new Response(JSON.stringify({error: "Not found"}), {status: 405, headers: JSONH}));
  const key = new Request("https://site.cache.invalid/api/vip/public"); let c = null; try { c = typeof caches !== "undefined" ? caches.default : null; } catch {}
  let hit = null; try { hit = c && await c.match(key); } catch {}
  if (hit) return secure(new Response(request.method === "HEAD" ? null : hit.body, hit));
  let body; try { body = JSON.stringify(await vipPublic(env.DB)); } catch { body = JSON.stringify({enabled: false, plans: []}); }
  const res = new Response(body, {headers: Object.assign({"cache-control": "public, max-age=60"}, VIPP_H)});
  if (c) try { const p = c.put(key, res.clone()); ctx && ctx.waitUntil ? ctx.waitUntil(p) : await p; } catch {}
  return secure(new Response(request.method === "HEAD" ? null : res.body, res));
}
async function landing(request, env, u){
  let p = u.pathname;
  if (p === "/" || p === "/index.html" || p === "/landing" || p === "/landing/") p = "/landing/";
  else p = "/landing" + (p.startsWith("/landing/") ? p.slice(8) : p);
  const url = new URL(u); url.pathname = p;
  const res = await env.ASSETS.fetch(new Request(url, request));
  const r = new Response(res.body, res);
  /* v9.5.2 the landing page itself is re-checked on every visit (304 when unchanged), so phones see a new deploy at once and load its ?v= stamped css/js */
  if (res.ok) r.headers.set("cache-control", p === "/landing/" ? "no-cache" : "public, max-age=3600");
  return secure(r);
}
async function hostRoute(request, env, u, ctx){
  const D = String(env.DOMAIN).toLowerCase(), H = {app: env.APP_HOST || "app", api: env.API_HOST || "api", admin: env.ADMIN_HOST || "admin"};
  const host = u.hostname.toLowerCase(), known = host === D || host === "www." + D || Object.values(H).some(h => host === h + "." + D);
  const wd = host.endsWith(".workers.dev");
  if (!known && !wd) return null;   /* localhost, preview hosts etc: unchanged */
  const to = (h, code) => secure(new Response(null, {status: code, headers: {location: "https://" + h + u.pathname + u.search, "cache-control": "no-store"}}));
  if (u.protocol === "http:") return to(host, 301);
  if (wd){   /* old address: the site moves to app.<domain>; /api stays so installed apps keep working (a redirect keeps the #fragment) */
    return u.pathname.startsWith("/api/") ? null : to(H.app + "." + D, 301);
  }
  if (host === "www." + D) return to(D, 301);
  const allowed = new Set(["https://" + D, ...Object.values(H).map(h => "https://" + h + "." + D)]);
  if (host === D){
    const p = u.pathname;
    if (p === "/" && /(?:^|;\s*)nt_li=1(?:;|$)/.test(request.headers.get("cookie") || "")) return secure(new Response(null, {status: 302, headers: {location: "https://" + H.app + "." + D + "/", "cache-control": "no-store"}}));
    if (p === "/api/site") return siteRes(request, env, ctx);
    if (p.startsWith("/api/") || p === "/api") return notFound();
    if (p === "/robots.txt") return TXT(`User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: https://${D}/sitemap.xml\n`);
    if (p === "/sitemap.xml") return TXT(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>https://${D}/</loc><changefreq>weekly</changefreq><priority>1.0</priority></url>\n</urlset>\n`, "application/xml; charset=utf-8");
    if (ROOT_FILES.has(p) || p.startsWith("/apk/")) return secure(await env.ASSETS.fetch(request));
    return landing(request, env, u);
  }
  if (host === H.api + "." + D){
    if (u.pathname === "/domain.json") return secure(await env.ASSETS.fetch(request));
    if (u.pathname === "/api/site") return siteRes(request, env, ctx);
    if (u.pathname === "/api/vip/public") return vipPubRes(request, env, ctx);
    if (!u.pathname.startsWith("/api/")) return notFound();
    const cors = corsHeaders(request.headers.get("origin"), allowed);
    if (request.method === "OPTIONS") return cors ? secure(new Response(null, {status: 204, headers: cors})) : secure(new Response(null, {status: 403, headers: {vary: "Origin"}}));
    const res = secure(await handleApi(request, env, u.pathname.slice(5), ctx));
    res.headers.append("vary", "Origin");
    if (cors) for (const [k, v] of Object.entries(cors)) if (k !== "vary") res.headers.set(k, v);
    return res;
  }
  if (host === H.admin + "." + D){   /* same app as app.<domain>, never indexed */
    if (u.pathname === "/robots.txt") { const r = TXT("User-agent: *\nDisallow: /\n"); r.headers.set("x-robots-tag", "noindex, nofollow"); return r; }
    const r = await serve(request, env, u, ctx); r.headers.set("x-robots-tag", "noindex, nofollow"); return r;
  }
  return null;   /* app.<domain>: exactly as before */
}
async function serve(request, env, u, ctx){
  if (u.pathname === "/api/site") return siteRes(request, env, ctx);
  if (u.pathname === "/api/vip/public") return vipPubRes(request, env, ctx);
  if (u.pathname.startsWith("/media/")) return mediaGet(request, env, u, ctx);   /* v9.2 admin media (KV or R2) */
  if (u.pathname.startsWith("/api/")) return secure(await handleApi(request, env, u.pathname.slice(5), ctx));
  /* v8.3.1: crawler files for whatever domain the site runs on (no static copy, so a new domain needs no edit) */
  if (u.pathname === "/robots.txt") return secure(new Response(`User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /racer/\n\nSitemap: ${u.origin}/sitemap.xml\n`, {headers: {"content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600"}}));
  if (u.pathname === "/sitemap.xml") return secure(new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>${u.origin}/</loc><changefreq>weekly</changefreq><priority>1.0</priority></url>\n</urlset>\n`, {headers: {"content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=3600"}}));
  return secure(await env.ASSETS.fetch(request));
}

/* v9.5 IP block (Admin -> Logs -> Blocked IPs): a blocked IP gets nothing but this, on every host and path. Same security headers, never cached. */
const BLOCKED_HTML = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Access blocked</title></head><body><h1>Access blocked</h1></body></html>';
function blockedRes(request, u){
  const api = u.pathname === "/api" || u.pathname.startsWith("/api/");
  const head = request.method === "HEAD";
  return secure(new Response(head ? null : api ? JSON.stringify({error: "Access blocked"}) : BLOCKED_HTML, {status: 403,
    headers: {"content-type": api ? "application/json; charset=utf-8" : "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex"}}));
}

export default {
  async fetch(request, env, ctx){
    const u = new URL(request.url);
    /* v9.5 before anything else (redirects, landing, app, admin, api, media, static files): an exact blocked IP is refused.
       The block list is cached in memory per isolate (refreshed every 60 s). No CF-Connecting-IP header (local dev, tests) = never blocked. */
    try { if (await isBlocked(env, request.headers.get("cf-connecting-ip"))) return blockedRes(request, u); } catch {}
    let res = env.DOMAIN ? await hostRoute(request, env, u, ctx) : null;
    if (!res) res = await serve(request, env, u, ctx);
    /* v8.9 the Android app file is never cached (browser, edge or service worker): "Download APK" always gives the newest build */
    if (u.pathname.startsWith("/apk/")){ res = new Response(res.body, res); res.headers.set("cache-control", "no-cache, must-revalidate"); }
    return res;
  },
  /* every minute: deposit scan + module crons; once an hour: cleanup */
  async scheduled(event, env, ctx){ const mi = new Date(event.scheduledTime).getUTCMinutes(); ctx.waitUntil((async () => { try { await scanDeposits(env); } catch {} await runCrons(env, mi); if (mi === 17) await cleanup(env); })()); }
};
