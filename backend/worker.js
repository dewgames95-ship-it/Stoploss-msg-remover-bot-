/* NovaTrade Worker: /api/* -> backend/api.js, everything else -> static site (dist/). */
import {handleApi, cleanup, scanDeposits, runCrons} from "./api.js";

export default {
  async fetch(request, env){
    const u = new URL(request.url);
    if (u.pathname.startsWith("/api/")) return handleApi(request, env, u.pathname.slice(5));
    return env.ASSETS.fetch(request);
  },
  /* every minute: USDT deposit scan; once an hour: cleanup */
  async scheduled(event, env, ctx){ const mi = new Date(event.scheduledTime).getUTCMinutes(); ctx.waitUntil((async () => { try { await scanDeposits(env); } catch {} await runCrons(env, mi); if (mi === 17) await cleanup(env); })()); }
};
