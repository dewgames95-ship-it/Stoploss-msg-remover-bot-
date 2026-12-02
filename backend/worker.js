/* NovaTrade Worker: /api/* -> backend/api.js, everything else -> static site (dist/).
   v7.9 security headers on every response (OWASP: CSP, HSTS, no framing, no MIME sniffing, no referrer leaks, locked browser features). */
import {handleApi, cleanup, scanDeposits, runCrons} from "./api.js";

/* scripts: own files only, plus the two pinned CDNs the app loads on demand (QR reader, ethers for admin) and Worker blobs (admin code).
   'unsafe-inline' stays for scripts until the inline image-fallback handlers are removed (see clauderules: CSP). */
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob: https://cdn.jsdelivr.net https://unpkg.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob: https:",
  "media-src 'self' data: blob: https:",
  "connect-src 'self' https: wss: blob: data:",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "frame-src 'none'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "upgrade-insecure-requests"
].join("; ");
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
    return secure(await env.ASSETS.fetch(request));
  },
  /* every minute: deposit scan + module crons; once an hour: cleanup */
  async scheduled(event, env, ctx){ const mi = new Date(event.scheduledTime).getUTCMinutes(); ctx.waitUntil((async () => { try { await scanDeposits(env); } catch {} await runCrons(env, mi); if (mi === 17) await cleanup(env); })()); }
};
