/* NovaTrade Worker: /api/* -> backend/api.js, everything else -> static site (dist/).
   v7.9 security headers on every response (OWASP: CSP, HSTS, no framing, no MIME sniffing, no referrer leaks, locked browser features). */
import {handleApi, cleanup, scanDeposits, runCrons} from "./api.js";

/* scripts: own files only, plus the two pinned CDNs the app loads on demand (QR reader, ethers for admin), blob: (admin code,
   js/admload.js) and WebAssembly (3D race decoder). No inline scripts and no eval in the app. */
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval' blob: https://cdn.jsdelivr.net https://unpkg.com",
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

export default {
  async fetch(request, env){
    const u = new URL(request.url);
    if (u.pathname.startsWith("/api/")) return secure(await handleApi(request, env, u.pathname.slice(5)));
    /* v8.3.1: crawler files for whatever domain the site runs on (no static copy, so a new domain needs no edit) */
    if (u.pathname === "/robots.txt") return secure(new Response(`User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /racer/\n\nSitemap: ${u.origin}/sitemap.xml\n`, {headers: {"content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600"}}));
    if (u.pathname === "/sitemap.xml") return secure(new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>${u.origin}/</loc><changefreq>weekly</changefreq><priority>1.0</priority></url>\n</urlset>\n`, {headers: {"content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=3600"}}));
    return secure(await env.ASSETS.fetch(request));
  },
  /* every minute: deposit scan + module crons; once an hour: cleanup */
  async scheduled(event, env, ctx){ const mi = new Date(event.scheduledTime).getUTCMinutes(); ctx.waitUntil((async () => { try { await scanDeposits(env); } catch {} await runCrons(env, mi); if (mi === 17) await cleanup(env); })()); }
};
