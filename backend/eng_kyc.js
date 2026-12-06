import {alertTo} from "./eng_staff.js";
/* v8.6 KYC on the server (optional: withdrawals work without it).
   kyc/state, kyc/submit {name, dob, country, doc, front, back, selfie}   user
   admin/kyc/list {st}, admin/kyc/get {uid}, admin/kyc/decide {uid, ok, note}   admin (every admin gets a notification for a new request) */
const now = () => Date.now();
const DAY = 864e5, IMG = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/, MAXIMG = 900000;
let READY = false;
async function ensure(db){
  if (READY) return;
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS kyc (uid TEXT PRIMARY KEY, st TEXT NOT NULL, name TEXT NOT NULL, dob TEXT DEFAULT '', country TEXT DEFAULT '', doc TEXT DEFAULT '', front TEXT DEFAULT '', back TEXT DEFAULT '', selfie TEXT DEFAULT '', note TEXT DEFAULT '', t INTEGER NOT NULL, rt INTEGER NOT NULL DEFAULT 0, by_uid TEXT DEFAULT '')"),
    db.prepare("CREATE INDEX IF NOT EXISTS kyc_st ON kyc(st, t)")]);
  READY = true;
}
const P = (s, d) => { try { const v = JSON.parse(s); return v == null ? d : v; } catch { return d; } };
const txt = (v, n) => String(v || "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, n);

export function routes(R, ctx){
  const {E, limit} = ctx;
  const adm = me => { if (!me || me.role !== "admin") throw new E("Not allowed", 403); };
  async function setUserKyc(db, uid, st){
    const u = await db.prepare("SELECT extra FROM users WHERE id = ?").bind(uid).first(); if (!u) return;
    const x = P(u.extra, {}); x.kyc = st; await db.prepare("UPDATE users SET extra = ?, updated = ? WHERE id = ?").bind(JSON.stringify(x), now(), uid).run();
  }
  R["kyc/state"] = async ({db, me}) => {
    await ensure(db); const k = await db.prepare("SELECT st, note, t, rt, doc, country, name FROM kyc WHERE uid = ?").bind(me.id).first();
    return k ? {st: k.st, note: k.note, t: k.t, rt: k.rt, doc: k.doc, country: k.country, name: k.name} : {st: "none"};
  };
  R["kyc/submit"] = async ({db, body, me, env}) => {
    await ensure(db); await limit(db, "kyc:" + me.id, 5, DAY);
    const cur = await db.prepare("SELECT st FROM kyc WHERE uid = ?").bind(me.id).first();
    if (cur && cur.st === "pending") throw new E("Your verification is already under review.");
    if (cur && cur.st === "verified") throw new E("Your account is already verified.");
    const name = txt(body.name, 80), dob = txt(body.dob, 10), country = txt(body.country, 60), doc = txt(body.doc, 40);
    if (name.length < 2) throw new E("Enter your full name"); if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) throw new E("Enter your date of birth");
    const img = (v, need) => { const s = String(v || ""); if (!s){ if (need) throw new E("Add the photos of your document and a selfie"); return ""; } if (!IMG.test(s) || s.length > MAXIMG) throw new E("One of the photos is too large or not an image"); return s; };
    const front = img(body.front, true), back = img(body.back, false), selfie = img(body.selfie, true);
    await db.prepare("INSERT OR REPLACE INTO kyc (uid, st, name, dob, country, doc, front, back, selfie, note, t, rt, by_uid) VALUES (?, 'pending', ?, ?, ?, ?, ?, ?, ?, '', ?, 0, '')")
      .bind(me.id, name, dob, country, doc, front, back, selfie, now()).run();
    await setUserKyc(db, me.id, "pending");
    const ad = (await alertTo(db, "kyc")).map(id => ({id}));   /* owner + members with the kyc permission only */
    for (const a of ad) await ctx.alert(env, a.id, "New KYC to review", `${me.name || "User"}: ${name} · ${doc} · ${country}`, "info", "#/admin/kyc/" + me.id);
    return {st: "pending"};
  };
  R["admin/kyc/list"] = async ({db, body, me}) => {
    adm(me); await ensure(db);
    const st = ["pending", "verified", "rejected"].includes(body.st) ? body.st : "pending";
    const r = await db.prepare("SELECT k.uid, k.st, k.name, k.dob, k.country, k.doc, k.note, k.t, k.rt, u.email, u.name AS nick FROM kyc k LEFT JOIN users u ON u.id = k.uid WHERE k.st = ? ORDER BY k.t DESC LIMIT 200").bind(st).all();
    const n = await db.prepare("SELECT COUNT(*) n FROM kyc WHERE st = 'pending'").first();
    return {list: r.results, pending: n ? n.n : 0};
  };
  R["admin/kyc/get"] = async ({db, body, me}) => {
    adm(me); await ensure(db);
    const k = await db.prepare("SELECT k.*, u.email, u.name AS nick, u.created FROM kyc k LEFT JOIN users u ON u.id = k.uid WHERE k.uid = ?").bind(String(body.uid || "")).first();
    if (!k) throw new E("Not found", 404); return {kyc: k};
  };
  R["admin/kyc/decide"] = async ({db, body, me, env}) => {
    adm(me); await ensure(db); const uid = String(body.uid || ""), ok = !!body.ok, note = txt(body.note, 300);
    if (!ok && !note) throw new E("Write the reason for the user");
    const r = await db.prepare("UPDATE kyc SET st = ?, note = ?, rt = ?, by_uid = ? WHERE uid = ? AND st = 'pending'").bind(ok ? "verified" : "rejected", ok ? "" : note, now(), me.id, uid).run();
    if (!r.meta.changes) throw new E("This request was already reviewed");
    await setUserKyc(db, uid, ok ? "verified" : "rejected");
    await ctx.alert(env, uid, ok ? "Identity verified ✅" : "Verification not approved", ok ? "Your identity verification was approved." : "Reason: " + note, ok ? "ok" : "bad", "#/profile");
    return {ok: true};
  };
}
export async function cron(){}
