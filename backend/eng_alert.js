/* v8.2 Price alerts on the server: the app sends its active alerts (alerts/sync), the cron checks them every minute against live prices
   (high / low since the last check, so a quick spike still counts) and sends the alert as an in-app notification + background push
   (Web Push and the Android app), even when the app is closed. Demo and Real alerts are kept apart (mode). */
import {prices} from "./prices.js";

const now = () => Date.now();
const MAX = 50;
let READY = false;
async function ensure(db){
  if (READY) return;
  await db.batch([db.prepare("CREATE TABLE IF NOT EXISTS pa_alert (uid TEXT NOT NULL, id TEXT NOT NULL, mode TEXT NOT NULL, sym TEXT NOT NULL, price REAL NOT NULL, dir INTEGER NOT NULL, t INTEGER NOT NULL, done INTEGER NOT NULL DEFAULT 0, hit INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (uid, id))"),
    db.prepare("CREATE INDEX IF NOT EXISTS pa_alert_sym ON pa_alert(done, sym)")]);
  READY = true;
}
const fmt = v => { const a = Math.abs(v); return a >= 1000 ? v.toLocaleString("en-US", {maximumFractionDigits: 2}) : a >= 1 ? String(+v.toFixed(4)) : String(+v.toPrecision(5)); };
const label = s => /USDT$/.test(s) ? s.replace(/USDT$/, "/USDT") : s;

export function routes(R, ctx){
  const {E, limit} = ctx;
  /* body: {mode, list: [{id, sym, price, last}]} = every active alert of this mode on the device. Returns the ids the server already fired. */
  R["alerts/sync"] = async ({db, body, me}) => {
    await ensure(db); await limit(db, "pa:" + me.id, 30, 60e3);
    const mode = body.mode === "real" ? "real" : "demo", list = (Array.isArray(body.list) ? body.list : []).filter(a => a && typeof a === "object").slice(0, MAX);
    const clean = list.map(a => ({id: String(a.id || "").slice(0, 40), sym: String(a.sym || "").toUpperCase().slice(0, 24), price: +a.price, last: +a.last, done: !!a.done}))
      .filter(a => /^[\w-]{1,40}$/.test(a.id) && /^[A-Z0-9]{2,24}$/.test(a.sym) && a.price > 0 && isFinite(a.price));
    const fired = (await db.prepare("SELECT id, hit FROM pa_alert WHERE uid = ? AND mode = ? AND done = 1 AND hit > ?").bind(me.id, mode, now() - 7 * 864e5).all()).results;
    const keep = new Set(clean.map(a => a.id)), st = [];
    const cur = (await db.prepare("SELECT id, done FROM pa_alert WHERE uid = ? AND mode = ?").bind(me.id, mode).all()).results, have = new Map(cur.map(x => [x.id, x]));
    for (const x of cur) if (!keep.has(x.id) && !x.done) st.push(db.prepare("DELETE FROM pa_alert WHERE uid = ? AND id = ?").bind(me.id, x.id));
    for (const a of clean){
      if (a.done){ if (have.has(a.id) && !have.get(a.id).done) st.push(db.prepare("UPDATE pa_alert SET done = 1, hit = ? WHERE uid = ? AND id = ? AND done = 0").bind(now(), me.id, a.id)); continue; }   /* the app already showed it */
      if (have.has(a.id)) continue;
      const dir = a.last > 0 ? (a.price >= a.last ? 1 : -1) : 0; if (!dir) continue;
      st.push(db.prepare("INSERT OR IGNORE INTO pa_alert (uid, id, mode, sym, price, dir, t) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(me.id, a.id, mode, a.sym, a.price, dir, now()));
    }
    if (st.length) await db.batch(st);
    return {fired: fired.map(x => ({id: x.id, hit: x.hit}))};
  };
}

export async function cron(env, ctx, minute){
  const db = env.DB; try { await ensure(db); } catch { return; }
  const syms = (await db.prepare("SELECT DISTINCT sym FROM pa_alert WHERE done = 0 LIMIT 200").all()).results.map(r => r.sym); if (!syms.length) return;
  const P = prices(env), t = now(), pick = syms.length <= 8 ? syms : Array.from({length: 8}, (_, i) => syms[(minute * 8 + i) % syms.length]);
  for (const sym of [...new Set(pick)]){
    try {
      const ck = await db.prepare("SELECT v FROM tkv WHERE k = ?").bind("pa:" + sym).first();
      const p = await P.px(sym); if (!p || !(p.price > 0)) continue;
      const from = Math.max(t - 30 * 60e3, ck ? +ck.v : t - 120e3), rg = (await P.range(sym, from, t).catch(() => null)) || {hi: p.price, lo: p.price};
      const hi = Math.max(rg.hi || p.price, p.price), lo = Math.min(rg.lo || p.price, p.price);
      const due = (await db.prepare("SELECT * FROM pa_alert WHERE done = 0 AND sym = ? AND ((dir = 1 AND price <= ?) OR (dir = -1 AND price >= ?)) LIMIT 50").bind(sym, hi, lo).all()).results;
      for (const a of due){
        if (a.t > t - 5000) continue;   /* just created: wait for the next run */
        if (a.t > from && !(a.dir > 0 ? p.price >= a.price : p.price <= a.price)) continue;   /* the range started before this alert existed: use the live price */
        const up = await db.prepare("UPDATE pa_alert SET done = 1, hit = ? WHERE uid = ? AND id = ? AND done = 0").bind(t, a.uid, a.id).run(); if (!up.meta.changes) continue;
        await ctx.alert(env, a.uid, "Price alert 🔔", `${label(sym)} reached ${fmt(a.price)}${a.mode === "real" ? "" : " (Demo)"}`, "info", "#/alerts");
      }
      await db.prepare("INSERT OR REPLACE INTO tkv (k, v, t) VALUES (?, ?, ?)").bind("pa:" + sym, String(t), t).run();
    } catch {}
  }
  if (minute === 41) try { await db.prepare("DELETE FROM pa_alert WHERE done = 1 AND hit < ?").bind(t - 7 * 864e5).run(); } catch {}
}
