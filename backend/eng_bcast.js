/* v8.7 Broadcast + scheduled notifications (admin -> users): in-app notification + background push (Web Push / APK). No email.
   Table bcast: one row per broadcast. st: 'scheduled' (waits for its time) -> 'sending' (cron delivers in chunks) -> 'done'; or 'cancelled'.
   Delivery: every minute the cron claims due rows (UPDATE ... WHERE st = 'scheduled'), then each 'sending' row gets one chunk of at most
   CHUNK users (users ordered by id, `cursor` = last user already handled). A chunk is CLAIMED first with a conditional UPDATE on the cursor,
   so when the cron runs twice at once only one run delivers it (no user gets it twice). The in-app rows have fixed ids, so even a repeated
   insert can't create a second copy.
   Free plan note: one invocation may make about 50 D1 queries / subrequests, so the in-app rows of a chunk are ONE batch and push is tried
   only for users that have a device. Default 40 per minute (fits the free plan push limit); raise it with the Worker variable BCAST_CHUNK on a paid plan (max 200).
   Audience (a user is skipped when blocked, deleted / being deleted, or an admin; "one" can target any account that is not blocked or deleted):
     all      every user
     active   online or any activity in the last 2 days (seen.t, last login, last ledger row, sign-up)
     dead     signed up more than 2 days ago and no activity in the last 2 days
     dep      has a credited deposit (hd_dep, legacy deposits, or a deposit ledger row)
     nodep    no deposit yet
     one      one user (id or email)
   Routes (admin only, POST /api/...):
     admin/bcast/count  {aud, uid?}                                  -> {n, user?}
     admin/bcast/send   {type, title, body, link?, aud, uid?, at?, edit?} -> {id, st, n}   at in the future = scheduled; edit = id of a scheduled one to replace
     admin/bcast/cancel {id}                                         -> {ok}
     admin/bcast/list   {}                                           -> {list}  */

import {alert as pushAlert} from "./pushn.js";

const now = () => Date.now();
const DAY = 864e5, ACT = 2 * DAY;
const CHUNK = 200, AUDS = ["all", "active", "dead", "dep", "nodep", "one"];
const TONE = {offer: "ok", update: "info", alert: "warn"};
const LINK_RE = /^#\/[\w\-./?=&%:]{0,120}$/;
const SKIP = "u.blocked = 0 AND u.role != 'admin' AND json_extract(u.extra, '$.deleted') IS NULL AND COALESCE(json_extract(u.extra, '$.delUntil'), 0) = 0";

let READY = false;
async function ensure(db){
  if (READY) return;
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS bcast (id TEXT PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL, tone TEXT NOT NULL DEFAULT 'info', link TEXT NOT NULL DEFAULT '', aud TEXT NOT NULL, aud_uid TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL, st TEXT NOT NULL, cursor TEXT NOT NULL DEFAULT '', sent INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL DEFAULT 0, by_uid TEXT NOT NULL DEFAULT '', t INTEGER NOT NULL)"),
    db.prepare("CREATE INDEX IF NOT EXISTS bcast_st ON bcast(st, at)"),
    db.prepare("CREATE TABLE IF NOT EXISTS seen (uid TEXT PRIMARY KEY, t INTEGER NOT NULL)")]);
  READY = true;
}
/* which optional tables exist (a table is remembered once it was found) */
const HAVE = {};
async function has(db, name){
  if (HAVE[name]) return true;
  const r = await db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").bind(name).first();
  if (r) HAVE[name] = true;
  return !!r;
}

/* WHERE part (for `FROM users u`) and its arguments for an audience. ref = the time the 2-day window is measured from. */
async function audience(db, aud, uid, ref){
  if (!AUDS.includes(aud)) throw new Error("bad audience");
  const acct = await has(db, "acct_log"), led = await has(db, "ledger"), hd = await has(db, "hd_dep"), dp = await has(db, "deposits");
  const last = "MAX(u.created, COALESCE((SELECT t FROM seen WHERE uid = u.id), 0)"
    + (acct ? ", COALESCE((SELECT t FROM acct_log WHERE uid = u.id AND kind = 'login' ORDER BY id DESC LIMIT 1), 0)" : "")
    + (led ? ", COALESCE((SELECT t FROM ledger WHERE uid = u.id ORDER BY id DESC LIMIT 1), 0)" : "") + ")";
  const dep = "(" + [hd ? "EXISTS (SELECT 1 FROM hd_dep d WHERE d.uid = u.id AND d.status = 'credited')" : "", dp ? "EXISTS (SELECT 1 FROM deposits d2 WHERE d2.uid = u.id AND d2.status NOT IN ('pending', 'failed', 'rejected'))" : "",
    led ? "EXISTS (SELECT 1 FROM ledger l WHERE l.uid = u.id AND l.kind = 'deposit')" : ""].filter(Boolean).join(" OR ") + ")";
  const noDep = dep === "()";
  const cut = ref - ACT;
  switch (aud){
    case "all": return {where: SKIP, args: []};
    case "active": return {where: `${SKIP} AND ${last} >= ?`, args: [cut]};
    case "dead": return {where: `${SKIP} AND ${last} < ?`, args: [cut]};
    case "dep": return {where: noDep ? "0" : `${SKIP} AND ${dep}`, args: []};
    case "nodep": return {where: noDep ? SKIP : `${SKIP} AND NOT ${dep}`, args: []};
    default: return {where: "u.id = ? AND u.blocked = 0 AND json_extract(u.extra, '$.deleted') IS NULL", args: [String(uid || "")]};
  }
}
const countAud = async (db, aud, uid, ref) => { const a = await audience(db, aud, uid, ref); return (await db.prepare(`SELECT COUNT(*) n FROM users u WHERE ${a.where}`).bind(...a.args).first()).n | 0; };

/* one user by id or email (for the "One user" audience) */
async function findUser(db, q){
  q = String(q || "").trim(); if (!q) return null;
  return await db.prepare("SELECT id, email, name FROM users WHERE (id = ? OR email = ?) AND blocked = 0 AND json_extract(extra, '$.deleted') IS NULL LIMIT 1").bind(q, q.toLowerCase()).first();
}

/* deliver ONE chunk of a 'sending' broadcast. Returns the number of users handled (0 = nothing left or another run took it). */
export async function runChunk(env, row, chunk = CHUNK){
  const db = env.DB;
  if (row.cursor === "" && !row.sent){   /* first chunk: remember how many users it will reach (display only) */
    try { const n = await countAud(db, row.aud, row.aud_uid, row.at); await db.prepare("UPDATE bcast SET total = ? WHERE id = ? AND cursor = '' AND sent = 0").bind(n, row.id).run(); } catch {}
  }
  const a = await audience(db, row.aud, row.aud_uid, row.at);
  const ids = (await db.prepare(`SELECT u.id FROM users u WHERE ${a.where} AND u.id > ? ORDER BY u.id LIMIT ?`).bind(...a.args, row.cursor, chunk).all()).results.map(x => x.id);
  if (!ids.length){ await db.prepare("UPDATE bcast SET st = 'done' WHERE id = ? AND st = 'sending' AND cursor = ?").bind(row.id, row.cursor).run(); return 0; }
  const last = ids[ids.length - 1];
  /* claim: only the run whose cursor still matches gets this chunk */
  const claim = await db.prepare("UPDATE bcast SET cursor = ?, sent = sent + ? WHERE id = ? AND st = 'sending' AND cursor = ?").bind(last, ids.length, row.id, row.cursor).run();
  if (!claim.meta || claim.meta.changes !== 1) return 0;
  const t = now();
  /* in-app: same row format as wallet.notify (recs / nt_adm_msgq); fixed ids = never twice */
  await db.batch(ids.map(uid => {
    const id = "bc" + row.id + "_" + uid, m = {id, t, uid, title: row.title, body: row.body, tone: row.tone, link: row.link, popup: false, pushed: false, seen: false};
    return db.prepare("INSERT OR IGNORE INTO recs (k, id, uid, v, t) VALUES ('nt_adm_msgq', ?, ?, ?, ?)").bind(id, uid, JSON.stringify(m), t);
  }));
  /* background push only for users that have a device */
  try {
    const dev = (await db.prepare(`SELECT DISTINCT uid FROM push_dev WHERE live = 1 AND uid IN (${ids.map(() => "?").join(",")})`).bind(...ids).all()).results;
    await Promise.allSettled(dev.map(d => pushAlert(env, d.uid, {title: row.title, body: row.body, link: row.link})));
  } catch {}
  return ids.length;
}

export function routes(R, ctx){
  const {E, limit} = ctx;
  const adm = me => { if (!me || me.role !== "admin") throw new E("Not allowed", 403); };
  const clean = b => {
    const type = TONE[b.type] ? b.type : "update", title = String(b.title || "").trim(), body = String(b.body || "").trim(), link = String(b.link || "").trim(), aud = String(b.aud || "");
    if (!title || title.length > 60) throw new E("Title is required (max 60 characters).");
    if (!body || body.length > 300) throw new E("Message is required (max 300 characters).");
    if (link && !LINK_RE.test(link)) throw new E("Link must be a page inside the app, like #/deposit.");
    if (!AUDS.includes(aud)) throw new E("Choose who gets it.");
    return {type, title, body, link, aud};
  };

  R["admin/bcast/count"] = async ({db, body, me}) => {
    adm(me); await ensure(db);
    const aud = String(body.aud || "all");
    if (!AUDS.includes(aud)) throw new E("Choose who gets it.");
    if (aud === "one"){ const u = await findUser(db, body.uid); return {n: u ? 1 : 0, user: u ? {id: u.id, email: u.email, name: u.name} : null}; }
    return {n: await countAud(db, aud, "", now())};
  };

  R["admin/bcast/send"] = async ({db, env, body, me}) => {
    adm(me); await ensure(db);
    const c = clean(body); let uid = "";
    if (c.aud === "one"){ const u = await findUser(db, body.uid); if (!u) throw new E("User not found."); uid = u.id; }
    const t = now(), at = Math.floor(+body.at || 0);
    if (at && (!isFinite(at) || at > t + 90 * DAY)) throw new E("Pick a time within the next 90 days.");
    const later = at > t + 5000;
    await limit(db, "bc:send:" + me.id, 20, DAY);
    if (later){ const n = (await db.prepare("SELECT COUNT(*) n FROM bcast WHERE st = 'scheduled'").first()).n | 0; if (n >= 50 && !body.edit) throw new E("Too many scheduled broadcasts (50). Cancel one first."); }
    const id = "b" + t.toString(36) + Math.random().toString(36).slice(2, 6), st = later ? "scheduled" : "sending", when = later ? at : t;
    const cols = "(id, title, body, tone, link, aud, aud_uid, at, st, cursor, sent, total, by_uid, t)", vals = [id, c.title, c.body, TONE[c.type], c.link, c.aud, uid, when, st, me.id, t];
    if (body.edit){   /* replace a scheduled one: the old one is cancelled and the new one inserted in the same batch, only if the old one still waits */
      const r = await db.batch([db.prepare("UPDATE bcast SET st = 'cancelled' WHERE id = ? AND st = 'scheduled'").bind(String(body.edit)),
        db.prepare(`INSERT INTO bcast ${cols} SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, '', 0, 0, ?, ? WHERE changes() > 0`).bind(...vals)]);
      if (!r[0].meta || r[0].meta.changes !== 1) throw new E("This broadcast already started or was cancelled.", 409);
    } else await db.prepare(`INSERT INTO bcast ${cols} VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '', 0, 0, ?, ?)`).bind(...vals).run();
    let n = 0;
    if (!later){   /* send now: the first chunk goes out at once, the cron continues */
      try { const row = await db.prepare("SELECT * FROM bcast WHERE id = ?").bind(id).first(); n = await runChunk(env, row, Math.min(CHUNK, +env.BCAST_CHUNK || 40)); } catch {}
    }
    return {id, st, n};
  };

  R["admin/bcast/cancel"] = async ({db, body, me}) => {
    adm(me); await ensure(db);
    const r = await db.prepare("UPDATE bcast SET st = 'cancelled' WHERE id = ? AND st IN ('scheduled', 'sending')").bind(String(body.id || "")).run();
    if (!r.meta || r.meta.changes !== 1) throw new E("This broadcast is already finished or cancelled.", 409);
    return {ok: true};
  };

  R["admin/bcast/list"] = async ({db, me}) => {
    adm(me); await ensure(db);
    const r = await db.prepare("SELECT b.id, b.title, b.body, b.tone, b.link, b.aud, b.aud_uid, b.at, b.st, b.sent, b.total, b.t, u.email AS uemail FROM bcast b LEFT JOIN users u ON u.id = b.aud_uid AND b.aud = 'one' ORDER BY (b.st = 'scheduled') DESC, CASE WHEN b.st = 'scheduled' THEN b.at ELSE -b.at END LIMIT 120").all();
    return {list: r.results.map(x => ({id: x.id, title: x.title, body: x.body, tone: x.tone, link: x.link, aud: x.aud, uid: x.aud_uid, email: x.uemail || "", at: x.at, st: x.st, sent: x.sent, total: x.total, t: x.t}))};
  };
}

export async function cron(env, ctx, minute){
  const db = env.DB; await ensure(db);
  const t = now();
  await db.prepare("UPDATE bcast SET st = 'sending' WHERE st = 'scheduled' AND at <= ?").bind(t).run();
  const rows = (await db.prepare("SELECT * FROM bcast WHERE st = 'sending' ORDER BY at LIMIT 5").all()).results;
  const ch = Math.max(1, Math.min(CHUNK, +env.BCAST_CHUNK || 40));
  for (const row of rows){ try { await runChunk(env, row, ch); } catch (e) { console.log("bcast", row.id, e && e.message); } }
  if (minute === 7) await db.prepare("DELETE FROM bcast WHERE st IN ('done', 'cancelled') AND t < ?").bind(t - 180 * DAY).run().catch(() => {});
}
