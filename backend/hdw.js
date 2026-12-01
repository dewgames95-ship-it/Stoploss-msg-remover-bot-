/* Agent 3: HD wallet (seed on server, all chains), deposits, sweeps, hot-wallet payouts, fees, toggles
   routes(R, ctx): add API routes, R["name/path"] = async ({db, body, me, env, req, ip}) => result (me = logged-in user row; throw new ctx.E(msg, status)).
   cron(env, ctx, minute): runs every minute from the Worker cron (keep it light: free plan = 10 ms CPU per run for everything). */
export function routes(R, ctx){}
export async function cron(env, ctx, minute){}
