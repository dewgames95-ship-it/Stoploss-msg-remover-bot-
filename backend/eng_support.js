import {alertTo} from "./eng_staff.js";
/* v8.6 Support tickets on the server (Real people, no AI).
   A user opens a ticket (unique 4-digit number) with text and up to 4 images; every admin gets an in-app notification + background push
   that opens the ticket in Admin -> Support. Admin replies (text + images) reach the user the same way. Both sides see a chat.
   Routes (login):  support/list, support/open {topic, text, imgs}, support/get {no}, support/send {no, text, imgs}, support/close {no}, support/img {id}
   Routes (admin):  admin/support/list {st}, admin/support/get {no}, admin/support/send {no, text, imgs}, admin/support/close {no, open}, admin/support/unread */
const now = () => Date.now();
const DAY = 864e5, MAXIMG = 4, IMGLEN = 700000, IMG_DAY = 10, KEEP_IMG = 48 * 3600e3;   /* 4 per request (the app sends more as several messages), 10 a day per user (v9.3, was 50), images removed 48 h after a ticket is closed */
const TOPICS = ["Deposit", "Withdraw", "KYC", "Trading", "Account", "Other"];
let READY = false;
async function ensure(db){
  if (READY) return;
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS sp_ticket (no INTEGER PRIMARY KEY, uid TEXT NOT NULL, topic TEXT NOT NULL, st TEXT NOT NULL DEFAULT 'open', cc TEXT DEFAULT '', t0 INTEGER NOT NULL, t INTEGER NOT NULL, last TEXT DEFAULT '', last_a INTEGER NOT NULL DEFAULT 0, u_seen INTEGER NOT NULL DEFAULT 0, a_seen INTEGER NOT NULL DEFAULT 0)"),
    db.prepare("CREATE INDEX IF NOT EXISTS sp_ticket_uid ON sp_ticket(uid, t)"),
    db.prepare("CREATE INDEX IF NOT EXISTS sp_ticket_t ON sp_ticket(st, t)"),
    db.prepare("CREATE TABLE IF NOT EXISTS sp_msg (id INTEGER PRIMARY KEY AUTOINCREMENT, no INTEGER NOT NULL, a INTEGER NOT NULL DEFAULT 0, aid TEXT DEFAULT '', text TEXT NOT NULL DEFAULT '', imgs TEXT DEFAULT '', t INTEGER NOT NULL)"),
    db.prepare("CREATE INDEX IF NOT EXISTS sp_msg_no ON sp_msg(no, id)"),
    db.prepare("CREATE TABLE IF NOT EXISTS sp_img (id INTEGER PRIMARY KEY AUTOINCREMENT, no INTEGER NOT NULL, data TEXT NOT NULL, t INTEGER NOT NULL)"),
    db.prepare("CREATE INDEX IF NOT EXISTS sp_img_no ON sp_img(no)")]);
  try { await db.prepare("ALTER TABLE sp_ticket ADD COLUMN closed_at INTEGER NOT NULL DEFAULT 0").run(); } catch {}
  READY = true;
}
const short = s => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > 90 ? s.slice(0, 90) + "…" : s; };

export function routes(R, ctx){
  const {E, limit} = ctx;
  const cleanText = v => String(v || "").replace(/\r/g, "").replace(/[\u0000-\u0008\u000b-\u001f]/g, "").trim().slice(0, 3000);
  const cleanImgs = v => {
    const a = Array.isArray(v) ? v : []; if (a.length > MAXIMG) throw new E(`You can attach up to ${MAXIMG} images.`);
    return a.map(x => { const s = String(x || ""); if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(s) || s.length > IMGLEN) throw new E("One of the images is too large or not a photo."); return s; });
  };
  /* message + images in one batch; returns the image ids */
  async function addMsg(db, no, a, aid, text, imgs){
    const t = now(), ids = [];
    if (!a && imgs.length){ const d = new Date().toISOString().slice(0, 10); for (let i = 0; i < imgs.length; i++) await limit(db, "spi:" + aid + ":" + d, IMG_DAY, DAY).catch(() => { throw new E(`You can send up to ${IMG_DAY} images a day. Please try again tomorrow.`, 429); }); }
    for (const d of imgs){ const r = await db.prepare("INSERT INTO sp_img (no, data, t) VALUES (?, ?, ?)").bind(no, d, t).run(); ids.push(r.meta.last_row_id); }
    await db.prepare("INSERT INTO sp_msg (no, a, aid, text, imgs, t) VALUES (?, ?, ?, ?, ?, ?)").bind(no, a ? 1 : 0, aid || "", text, ids.join(","), t).run();
    const last = short(text) || (ids.length ? `📷 ${ids.length} image${ids.length > 1 ? "s" : ""}` : "");
    await db.prepare(`UPDATE sp_ticket SET t = ?, last = ?, last_a = ?, st = 'open', closed_at = 0, ${a ? "a_seen" : "u_seen"} = ? WHERE no = ?`).bind(t, last, a ? 1 : 0, t, no).run();
    return {ids, t, last};
  }
  const msgsOf = async (db, no) => (await db.prepare("SELECT id, a, text, imgs, t FROM sp_msg WHERE no = ? ORDER BY id LIMIT 500").bind(no).all()).results
    .map(m => ({id: m.id, a: !!m.a, text: m.text, imgs: m.imgs ? m.imgs.split(",").map(Number) : [], t: m.t}));
  const own = async (db, me, no) => { const k = await db.prepare("SELECT * FROM sp_ticket WHERE no = ?").bind(+no || 0).first(); if (!k || (k.uid !== me.id && me.role !== "admin")) throw new E("Ticket not found", 404); return k; };
  const tkOut = k => ({no: k.no, topic: k.topic, st: k.st, t0: k.t0, t: k.t, last: k.last, lastA: !!k.last_a});
  async function tellAdmins(env, db, me, no, topic, text, first){
    const ad = (await alertTo(db, "support")).map(id => ({id}));   /* owner + members with the support permission only */
    const title = first ? `New ticket #${no}` : `Ticket #${no}: new message`, body = `${me.name || "User"} (${topic}): ${short(text) || "sent images"}`;
    for (const a of ad) await ctx.alert(env, a.id, title, body, "info", "#/admin/support/" + no);
  }

  /* ---- user ---- */
  R["support/list"] = async ({db, me, req}) => {
    await ensure(db);
    const L = (await db.prepare("SELECT * FROM sp_ticket WHERE uid = ? ORDER BY t DESC LIMIT 50").bind(me.id).all()).results;
    return {list: L.map(k => Object.assign(tkOut(k), {unread: k.last_a && k.t > k.u_seen ? 1 : 0})), cc: String((req && req.cf && req.cf.country) || "")};
  };
  R["support/open"] = async ({db, body, me, req, env}) => {
    await ensure(db); await limit(db, "spo:" + me.id, 6, 3600e3);
    const topic = TOPICS.includes(body.topic) ? body.topic : "Other", text = cleanText(body.text), imgs = cleanImgs(body.imgs);
    if (text.length < 10) throw new E("Please describe your issue (at least 10 characters).");
    const open = await db.prepare("SELECT COUNT(*) n FROM sp_ticket WHERE uid = ? AND st = 'open'").bind(me.id).first();
    if (open && open.n >= 5) throw new E("You already have 5 open tickets. Please continue in one of them.");
    const t = now(), cc = String((req && req.cf && req.cf.country) || "").slice(0, 2);
    let no = 0;
    for (let i = 0; i < 40 && !no; i++){
      const n = 1000 + Math.floor(Math.random() * 9000);
      const r = await db.prepare("INSERT OR IGNORE INTO sp_ticket (no, uid, topic, st, cc, t0, t, u_seen) VALUES (?, ?, ?, 'open', ?, ?, ?, ?)").bind(n, me.id, topic, cc, t, t, t).run();
      if (r.meta.changes) no = n;
    }
    if (!no) throw new E("Could not open a ticket right now. Please try again.", 503);
    await addMsg(db, no, false, me.id, text, imgs);
    await tellAdmins(env, db, me, no, topic, text, true);
    return {no};
  };
  R["support/get"] = async ({db, body, me}) => {
    await ensure(db); const k = await own(db, me, body.no);
    if (k.uid === me.id) await db.prepare("UPDATE sp_ticket SET u_seen = ? WHERE no = ?").bind(now(), k.no).run();
    return {ticket: tkOut(k), msgs: await msgsOf(db, k.no)};
  };
  R["support/send"] = async ({db, body, me, env}) => {
    await ensure(db); await limit(db, "sps:" + me.id, 30, 600e3);
    const k = await own(db, me, body.no); if (k.uid !== me.id) throw new E("Ticket not found", 404);
    const text = cleanText(body.text), imgs = cleanImgs(body.imgs); if (!text && !imgs.length) throw new E("Write a message or add an image.");
    await addMsg(db, k.no, false, me.id, text, imgs);
    await tellAdmins(env, db, me, k.no, k.topic, text, false);
    return {ok: true};
  };
  R["support/close"] = async ({db, body, me}) => {
    await ensure(db); const k = await own(db, me, body.no); if (k.uid !== me.id) throw new E("Ticket not found", 404);
    await db.prepare("UPDATE sp_ticket SET st = 'closed', closed_at = ? WHERE no = ?").bind(now(), k.no).run(); return {ok: true};
  };
  R["support/img"] = async ({db, body, me}) => {
    await ensure(db);
    const im = await db.prepare("SELECT i.data, k.uid FROM sp_img i JOIN sp_ticket k ON k.no = i.no WHERE i.id = ?").bind(+body.id || 0).first();
    if (!im || (im.uid !== me.id && me.role !== "admin")) throw new E("This image was removed (tickets keep images for 48 hours after they are closed).", 404);
    return {data: im.data};
  };

  /* ---- admin ---- */
  const adm = me => { if (!me || me.role !== "admin") throw new E("Not allowed", 403); };
  R["admin/support/list"] = async ({db, body, me}) => {
    adm(me); await ensure(db);
    const st = body.st === "closed" ? "closed" : body.st === "all" ? "" : "open";
    const L = (await db.prepare(`SELECT k.*, u.name, u.email FROM sp_ticket k LEFT JOIN users u ON u.id = k.uid ${st ? "WHERE k.st = ?" : ""} ORDER BY k.t DESC LIMIT 200`).bind(...(st ? [st] : [])).all()).results;
    return {list: L.map(k => Object.assign(tkOut(k), {uid: k.uid, name: k.name || "", email: k.email || "", cc: k.cc, unread: !k.last_a && k.t > k.a_seen ? 1 : 0}))};
  };
  R["admin/support/unread"] = async ({db, me}) => {
    adm(me); await ensure(db);
    const r = await db.prepare("SELECT COUNT(*) n FROM sp_ticket WHERE st = 'open' AND last_a = 0 AND t > a_seen").first();
    return {n: r ? r.n : 0};
  };
  R["admin/support/get"] = async ({db, body, me}) => {
    adm(me); await ensure(db); const k = await own(db, me, body.no);
    await db.prepare("UPDATE sp_ticket SET a_seen = ? WHERE no = ?").bind(now(), k.no).run();
    const u = await db.prepare("SELECT id, name, email, created, blocked FROM users WHERE id = ?").bind(k.uid).first();
    let geo = null; try { geo = await db.prepare("SELECT ip, cc, region, city, t FROM acct_log WHERE uid = ? ORDER BY id DESC LIMIT 1").bind(k.uid).first(); } catch {}
    const n = await db.prepare("SELECT COUNT(*) n FROM sp_ticket WHERE uid = ?").bind(k.uid).first();
    return {ticket: Object.assign(tkOut(k), {cc: k.cc}), msgs: await msgsOf(db, k.no),
      user: u ? {id: u.id, name: u.name, email: u.email, created: u.created, blocked: !!u.blocked, tickets: n ? n.n : 1} : {id: k.uid, name: "Deleted user", email: ""}, geo};
  };
  R["admin/support/send"] = async ({db, body, me, env}) => {
    adm(me); await ensure(db); const k = await own(db, me, body.no);
    const text = cleanText(body.text), imgs = cleanImgs(body.imgs); if (!text && !imgs.length) throw new E("Write a message or add an image.");
    await addMsg(db, k.no, true, me.id, text, imgs);
    await ctx.alert(env, k.uid, `Support replied · #${k.no}`, short(text) || "Support sent you an image.", "info", "#/support/" + k.no);
    return {ok: true};
  };
  R["admin/support/close"] = async ({db, body, me}) => {
    adm(me); await ensure(db); const k = await own(db, me, body.no);
    await db.prepare("UPDATE sp_ticket SET st = ?, closed_at = ? WHERE no = ?").bind(body.open ? "open" : "closed", body.open ? 0 : now(), k.no).run(); return {ok: true};
  };
}

/* hourly: images of tickets closed more than 48 h ago are removed (the chat text stays); closed tickets older than 180 days are removed (frees their numbers) */
export async function cron(env, ctx, minute){
  if (minute !== 17) return;
  const db = env.DB; try { await ensure(db); } catch { return; }
  try { await db.prepare("DELETE FROM sp_img WHERE no IN (SELECT no FROM sp_ticket WHERE st = 'closed' AND closed_at > 0 AND closed_at < ?)").bind(now() - KEEP_IMG).run(); } catch {}
  const old = (await db.prepare("SELECT no FROM sp_ticket WHERE st = 'closed' AND t < ? LIMIT 100").bind(now() - 180 * DAY).all()).results;
  for (const k of old) await db.batch([db.prepare("DELETE FROM sp_img WHERE no = ?").bind(k.no), db.prepare("DELETE FROM sp_msg WHERE no = ?").bind(k.no), db.prepare("DELETE FROM sp_ticket WHERE no = ?").bind(k.no)]);
}
