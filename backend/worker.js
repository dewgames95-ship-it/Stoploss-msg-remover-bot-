/* NovaTrade Worker: /api/* -> backend/api.js, everything else -> static site (dist/). */
import {handleApi, cleanup} from "./api.js";

export default {
  async fetch(request, env){
    const u = new URL(request.url);
    if (u.pathname.startsWith("/api/")) return handleApi(request, env, u.pathname.slice(5));
    return env.ASSETS.fetch(request);
  },
  async scheduled(event, env, ctx){ ctx.waitUntil(cleanup(env)); }
};
