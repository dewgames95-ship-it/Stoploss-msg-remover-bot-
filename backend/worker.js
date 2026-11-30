/* NovaTrade Worker: /api/* -> backend/api.js, everything else -> static site (dist/). */
import {handleApi} from "./api.js";

export default {
  async fetch(request, env){
    const u = new URL(request.url);
    if (u.pathname.startsWith("/api/")) return handleApi(request, env, u.pathname.slice(5));
    return env.ASSETS.fetch(request);
  }
};
