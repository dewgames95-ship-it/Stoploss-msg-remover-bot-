/* Agent 4: notifications (admin + user, background), deep links
   routes(R, ctx): add API routes, R["name/path"] = async ({db, body, me, env, req, ip}) => result (me = logged-in user row; throw new ctx.E(msg, status)).
   cron(env, ctx, minute): runs every minute from the Worker cron (keep it light: free plan = 10 ms CPU per run for everything). */
export function routes(R, ctx){}
/* alert(env, target, msg): background push (app closed too) to a user (target = uid) or to every admin device (target = "admins").
   msg = {title, body, link}. Called by other modules through ctx.alert (in-app notification rows are written separately with ctx.notify). */
export async function alert(env, target, msg){}
export async function cron(env, ctx, minute){}
