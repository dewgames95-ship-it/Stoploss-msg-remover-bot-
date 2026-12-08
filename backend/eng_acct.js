/* v8.0 Account security + admin logs (Real / cloud accounts). Tables: backend/schema_acct.sql (also created on first use).
   User:  auth/sec, auth/password, auth/recovery (backup keys), auth/recover (OPEN: forgot password with the backup code),
          auth/fundpass (set / change the 6-digit Fund Password), auth/sessions, auth/revoke, auth/activity (login history with IP + place),
          auth/delete (delete account, only when everything is zero), rewards/checkin (Real daily check-in, amounts from Admin -> Rewards).
   Admin: admin/wdctl (per-user "withdrawals stopped" + message + limits), admin/userlog (a user's login history), admin/logs.
   v8.6: Google Authenticator was removed. The Fund Password (6 digits, PBKDF2 like the login password) is needed for Real withdrawals,
          cancelling a Locked Earn early and the sensitive admin routes (needFundPass). A route answers 428 when it needs it: js/cloud.js asks and retries
          with body.fundpass. 5 wrong tries lock it for 30 minutes.
   Guards (wrappers, registered last so every route exists): per-user withdraw stop / limits, 24 h withdrawal pause after a password /
          fund password change / recovery, login + signup history (with Cloudflare country / region / city), admin audit log on every admin change.
   v9.3: owner admin writes need the Fund Password by default (FP_READ / COND = reads) with a 15-minute window per session (table sudo);
          the backup code works once and is never stored in plain text.
   App errors: log/err (OPEN, rate limited) -> admin/logs. */
const now = () => Date.now();
const DAY = 864e5, LOCK = DAY;
const hex = u => [...new Uint8Array(u)].map(x => x.toString(16).padStart(2, "0")).join("");
const b64 = u => btoa(String.fromCharCode(...new Uint8Array(u)));
const ub64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const sha = async s => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
const P = (s, d) => { try { const v = JSON.parse(s); return v == null ? d : v; } catch { return d; } };
const r2 = v => Math.round((+v || 0) * 100) / 100;

/* secrets at rest: AES-GCM with a key from the SEED_KEY Worker secret (plain only when no secret is set, e.g. local dev) */
async function aes(env){ if (!env.SEED_KEY) return null; const raw = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("nt-totp|" + env.SEED_KEY)); return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]); }
async function seal(env, s){ const k = await aes(env); if (!k) return "p1:" + s; const iv = crypto.getRandomValues(new Uint8Array(12)); return "e1:" + b64(iv) + ":" + b64(await crypto.subtle.encrypt({name: "AES-GCM", iv}, k, new TextEncoder().encode(s))); }
async function open(env, v){ v = String(v || ""); if (v.startsWith("p1:")) return v.slice(3); if (!v.startsWith("e1:")) return ""; const [, iv, ct] = v.split(":"); const k = await aes(env); if (!k) return ""; return new TextDecoder().decode(await crypto.subtle.decrypt({name: "AES-GCM", iv: ub64(iv)}, k, ub64(ct))); }

/* ---------- tables ---------- */
let READY = null;
function ensure(db){
  return READY || (READY = (async () => {
    try { await db.batch([
      db.prepare("CREATE TABLE IF NOT EXISTS acct (uid TEXT PRIMARY KEY, tfa TEXT DEFAULT '', tfa_on INTEGER NOT NULL DEFAULT 0, tfa_step INTEGER NOT NULL DEFAULT 0, rec TEXT DEFAULT '', wd_lock INTEGER NOT NULL DEFAULT 0, pw_at INTEGER NOT NULL DEFAULT 0, t INTEGER NOT NULL DEFAULT 0, rec_enc TEXT DEFAULT '', fp TEXT DEFAULT '', fp_at INTEGER NOT NULL DEFAULT 0)"),
      db.prepare("CREATE TABLE IF NOT EXISTS acct_log (id INTEGER PRIMARY KEY AUTOINCREMENT, uid TEXT NOT NULL, kind TEXT NOT NULL, ip TEXT DEFAULT '', cc TEXT DEFAULT '', dev TEXT DEFAULT '', t INTEGER NOT NULL, region TEXT DEFAULT '', city TEXT DEFAULT '')"),
      db.prepare("CREATE INDEX IF NOT EXISTS acct_log_uid ON acct_log(uid, id)"),
      db.prepare("CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY AUTOINCREMENT, uid TEXT NOT NULL, path TEXT NOT NULL, info TEXT DEFAULT '', ip TEXT DEFAULT '', t INTEGER NOT NULL)"),
      db.prepare("CREATE INDEX IF NOT EXISTS audit_t ON audit(t)"),
      db.prepare("CREATE TABLE IF NOT EXISTS errlog (id INTEGER PRIMARY KEY AUTOINCREMENT, h TEXT NOT NULL UNIQUE, uid TEXT DEFAULT '', msg TEXT NOT NULL, src TEXT DEFAULT '', page TEXT DEFAULT '', ver TEXT DEFAULT '', ua TEXT DEFAULT '', n INTEGER NOT NULL DEFAULT 1, t0 INTEGER NOT NULL, t INTEGER NOT NULL)"),
      db.prepare("CREATE INDEX IF NOT EXISTS errlog_t ON errlog(t)"),
      db.prepare("CREATE TABLE IF NOT EXISTS wd_ctl (uid TEXT PRIMARY KEY, stop INTEGER NOT NULL DEFAULT 0, msg TEXT DEFAULT '', max_req REAL NOT NULL DEFAULT 0, max_day REAL NOT NULL DEFAULT 0, t INTEGER NOT NULL DEFAULT 0)"),
      db.prepare("CREATE TABLE IF NOT EXISTS del_users (uid TEXT PRIMARY KEY, email TEXT NOT NULL, name TEXT DEFAULT '', created INTEGER NOT NULL DEFAULT 0, data TEXT DEFAULT '{}', t INTEGER NOT NULL, purge INTEGER NOT NULL)"),
      db.prepare("CREATE TABLE IF NOT EXISTS rw_ci (uid TEXT NOT NULL, d TEXT NOT NULL, amt REAL NOT NULL, w TEXT NOT NULL, t INTEGER NOT NULL, PRIMARY KEY (uid, d))"),
      db.prepare("CREATE TABLE IF NOT EXISTS sudo (th TEXT PRIMARY KEY, uid TEXT NOT NULL, until INTEGER NOT NULL)")]); }   /* v9.3 15-minute admin confirmation window per session */
    catch { READY = null; return; }
    /* older databases: add the newer columns (harmless when they exist) */
    for (const q of ["ALTER TABLE acct ADD COLUMN rec_enc TEXT DEFAULT ''", "ALTER TABLE acct ADD COLUMN fp TEXT DEFAULT ''", "ALTER TABLE acct ADD COLUMN fp_at INTEGER NOT NULL DEFAULT 0",
      "ALTER TABLE acct_log ADD COLUMN region TEXT DEFAULT ''", "ALTER TABLE acct_log ADD COLUMN city TEXT DEFAULT ''",
      "ALTER TABLE wd_ctl ADD COLUMN title TEXT DEFAULT ''", "ALTER TABLE wd_ctl ADD COLUMN img TEXT DEFAULT ''"]) try { await db.prepare(q).run(); } catch {}
  })());
}
async function row(db, uid){ await ensure(db); return (await db.prepare("SELECT * FROM acct WHERE uid = ?").bind(uid).first()) || {uid, rec: "", wd_lock: 0, pw_at: 0, fp: "", fp_at: 0}; }
async function put(db, uid, f){
  const cur = await row(db, uid), o = Object.assign({}, cur, f, {t: now()});
  await db.prepare("INSERT OR REPLACE INTO acct (uid, tfa, tfa_on, tfa_step, rec, wd_lock, pw_at, t, rec_enc, fp, fp_at) VALUES (?, '', 0, 0, ?, ?, ?, ?, ?, ?, ?)")
    .bind(uid, o.rec || "", +o.wd_lock || 0, +o.pw_at || 0, o.t, o.rec_enc || "", o.fp || "", +o.fp_at || 0).run();
}
const ipOf = req => (req && req.headers.get("cf-connecting-ip")) || "";
const ccOf = req => ((req && ((req.cf && req.cf.country) || req.headers.get("cf-ipcountry"))) || "").toString().slice(0, 2).toUpperCase();
const devOf = req => ((req && req.headers.get("user-agent")) || "").slice(0, 160);
/* v8.6 place of the login from Cloudflare (request.cf): country code, region / state, city */
const geoOf = req => { const c = (req && req.cf) || {}; return {cc: ccOf(req), region: String(c.region || "").slice(0, 60), city: String(c.city || "").slice(0, 60)}; };
async function log(db, uid, kind, req){ try { await ensure(db); const g = geoOf(req); await db.prepare("INSERT INTO acct_log (uid, kind, ip, cc, dev, t, region, city) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").bind(uid, kind, ipOf(req), g.cc, devOf(req), now(), g.region, g.city).run(); } catch {} }

/* recovery code: 4 groups of 4 (no 0/O/1/I), 80 bits */
const RC_AB = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function newCode(){ const b = crypto.getRandomValues(new Uint8Array(16)); let s = ""; for (let i = 0; i < 16; i++){ s += RC_AB[b[i] & 31]; if (i % 4 === 3 && i < 15) s += "-"; } return s; }
const codeNorm = c => String(c || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
/* v9.3 a new backup code: only its hash is kept for the check; a copy that can be shown again is kept only encrypted (SEED_KEY),
   never in plain text. Without SEED_KEY the code is shown once (when it is created) and can't be shown again. */
async function newRec(db, env, uid){
  const code = newCode();
  await put(db, uid, {rec: await sha("rc|" + uid + "|" + codeNorm(code)), rec_enc: env && env.SEED_KEY ? await seal(env, code) : ""});
  return code;
}
const eq = (a, b) => { a = String(a); b = String(b); if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };

async function gunz(v){
  if (v == null) return null; v = String(v); if (!v.startsWith("z:")) return v;
  const bin = atob(v.slice(2)), b = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
  return await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
}
/* Real daily check-in: Admin -> Rewards and Referral (nt_adm_rw.ci). Default: small Trading bonus, 7-day cycle. */
const CI_DEF = {on: true, amt: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 1], kind: "bonus"};
async function ciCfg(db){
  let c = {}; try { const r = await db.prepare("SELECT v FROM gcfg WHERE k = 'nt_adm_rw'").first(); if (r && r.v) c = P(await gunz(r.v), {}) || {}; } catch {}
  const x = c.ci || {}, amt = Array.isArray(x.amt) && x.amt.length === 7 && x.amt.every(v => +v >= 0 && +v <= 1000) ? x.amt.map(v => r2(v)) : CI_DEF.amt;
  return {on: x.on !== false && c.on !== false, amt, kind: x.kind === "cash" ? "cash" : "bonus"};
}
const dkey = (t = now()) => new Date(t).toISOString().slice(0, 10);
async function ciState(db, uid){
  await ensure(db);
  const days = (await db.prepare("SELECT d FROM rw_ci WHERE uid = ? ORDER BY d DESC LIMIT 60").bind(uid).all()).results.map(x => x.d);
  const set = new Set(days); let n = 0, t = now(); if (!set.has(dkey(t))) t -= DAY; while (set.has(dkey(t))){ n++; t -= DAY; }
  return {days, streak: n, today: set.has(dkey())};
}

export function routes(R, ctx){
  const {E, limit, move, atomicMove, notify, alert} = ctx;
  const adm = me => { if (me.role !== "admin") throw new E("Not allowed", 403); };
  /* v8.6 Fund Password for a sensitive action: 428 = ask (js/cloud.js). "FP_SET:" at the start = none set yet, the app shows the set-up form. */
  async function needFundPass(db, uid, fp, what){
    const a = await row(db, uid);
    if (!a.fp) throw new E("FP_SET:Set a 6-digit Fund Password to " + what, 428);
    fp = String(fp || "");
    if (!fp) throw new E("Enter your 6-digit Fund Password to " + what, 428);
    await limit(db, "fp:" + uid, 5, 1800e3);
    if (!/^\d{6}$/.test(fp) || !(await ctx.checkPass(fp, a.fp))) throw new E("Wrong Fund Password. After 5 wrong tries it is locked for 30 minutes.", 428);
    await db.prepare("DELETE FROM attempts WHERE key = ?").bind("fp:" + uid).run();
    if (ctx.oldHash(a.fp)) await db.prepare("UPDATE acct SET fp = ? WHERE uid = ?").bind(await ctx.hashPass(fp), uid).run();   /* v8.6 upgrade to the peppered hash */
  }
  ctx.needFundPass = needFundPass;
  /* v9.3 admin "sudo" window: after one correct Fund Password on an admin write, the same session (sessions.th) is not asked again for
     15 minutes. Kept per session in the sudo table; a session without th (never in real requests) gets no window. */
  const SUDO_MS = 15 * 60e3;
  async function sudoOk(db, me){
    if (!me || !me.th) return false; await ensure(db);
    const r = await db.prepare("SELECT until FROM sudo WHERE th = ? AND uid = ?").bind(me.th, me.id).first().catch(() => null);
    return !!(r && r.until > now());
  }
  ctx.sudoOk = sudoOk;
  async function adminFp(a, what = "confirm this admin action"){
    if (await sudoOk(a.db, a.me)) return;
    await needFundPass(a.db, a.me.id, a.body && a.body.fundpass, what);
    if (a.me.th) await a.db.prepare("INSERT OR REPLACE INTO sudo (th, uid, until) VALUES (?, ?, ?)").bind(a.me.th, a.me.id, now() + SUDO_MS).run();
  }
  const passOk = async (me, pass) => { if (!(await ctx.checkPass(String(pass || ""), me.pass))) throw new E("Your login password is not correct.", 403); };
  const easyFp = fp => /^(\d)\1{5}$/.test(fp) || "01234567890".includes(fp) || "09876543210".includes(fp);
  /* per-user withdrawal controls set by the admin */
  /* v8.6 per-user withdrawal stop set by the admin: title + message + optional banner image, shown to the user as a popup
     (every cold app start and on Withdraw) with Complete (opens Deposit) / Later. No 24 h limit; an optional max per withdrawal stays. */
  async function wdCtl(db, uid){ await ensure(db); const c = await db.prepare("SELECT * FROM wd_ctl WHERE uid = ?").bind(uid).first();
    return {stop: !!(c && c.stop), title: (c && c.title) || "", msg: (c && c.msg) || "", img: !!(c && c.img), maxReq: c ? +c.max_req || 0 : 0}; }
  const IMG_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
  const STOP_MSG = "Withdrawals are not available on your account right now. Please contact support.";

  R["auth/sec"] = async ({db, me}) => {
    const a = await row(db, me.id), n = await db.prepare("SELECT COUNT(*) n FROM sessions WHERE uid = ? AND exp > ?").bind(me.id, now()).first();
    return {fp: !!a.fp, fpAt: a.fp_at || 0, rec: !!a.rec, wdLock: a.wd_lock > now() ? a.wd_lock : 0, pwAt: a.pw_at || 0, sessions: n ? n.n : 1};
  };
  /* what the Withdraw screen needs before the form: admin stop + message, limits, Fund Password set or not */
  R["auth/wdstate"] = async ({db, me}) => {
    const a = await row(db, me.id), c = await wdCtl(db, me.id);
    return {stop: c.stop, title: c.stop ? c.title : "", msg: c.stop ? (c.msg || STOP_MSG) : "", img: c.stop && c.img, maxReq: c.maxReq, fp: !!a.fp, wdLock: a.wd_lock > now() ? a.wd_lock : 0};
  };
  /* the banner image of the withdrawal notice (only while withdrawals are stopped for this user) */
  R["auth/wdimg"] = async ({db, me}) => { await ensure(db); const c = await db.prepare("SELECT img FROM wd_ctl WHERE uid = ? AND stop = 1").bind(me.id).first(); return {img: (c && c.img) || ""}; };
  R["auth/password"] = async ({db, body, me, env, req}) => {
    await limit(db, "pw:" + me.id, 6, 900e3);
    await passOk(me, body.old);
    const pass = String(body.pass || ""); { const pe = ctx.passErr(pass); if (pe) throw new E(pe); }
    if (pass === String(body.old || "")) throw new E("Choose a password you have not used here");
    const t = now();
    await db.batch([db.prepare("UPDATE users SET pass = ?, updated = ? WHERE id = ?").bind(await ctx.hashPass(pass), t, me.id),
      db.prepare("DELETE FROM sessions WHERE uid = ? AND th != ?").bind(me.id, me.th)]);
    await put(db, me.id, {pw_at: t, wd_lock: t + LOCK}); await log(db, me.id, "password", req);
    /* v9.3 every password change makes a new backup code (the old one stops working); the app shows it once */
    const code = await newRec(db, env, me.id);
    await alert(env, me.id, "Password changed", "Your password was changed. Other devices were signed out, withdrawals are paused for 24 hours and you have a new backup code.", "info", "#/security");
    return {ok: true, wdLock: t + LOCK, code};
  };
  /* v8.6 set (first time, login password) or change (login password + current Fund Password = 24 h withdrawal pause) */
  R["auth/fundpass"] = async ({db, body, me, env, req}) => {
    await limit(db, "pw:" + me.id, 6, 900e3);
    await passOk(me, body.pass);
    const fp = String(body.fp || "");
    if (!/^\d{6}$/.test(fp)) throw new E("Fund Password must be exactly 6 digits");
    if (easyFp(fp)) throw new E("This Fund Password is too easy to guess. Choose another one.");
    const a = await row(db, me.id), t = now(), change = !!a.fp;
    if (change) await needFundPass(db, me.id, body.fundpass, "change it");
    await put(db, me.id, {fp: await ctx.hashPass(fp), fp_at: t, wd_lock: change ? t + LOCK : a.wd_lock});
    await log(db, me.id, change ? "fundpass_change" : "fundpass_set", req);
    if (change) await alert(env, me.id, "Fund Password changed", "Your Fund Password was changed. Withdrawals are paused for 24 hours.", "info", "#/security");
    return {ok: true, wdLock: change ? t + LOCK : 0};
  };
  R["auth/recovery"] = async ({db, body, me, env, req}) => {
    await limit(db, "pw:" + me.id, 6, 900e3);
    await passOk(me, body.pass);
    /* v9.3 the backup code works ONCE (a new one is made after it is used and after every password change).
       Seeing it again or making a new one also needs the Fund Password when one is set (login password only when none is set).
       view = show the saved code (only an encrypted copy, needs SEED_KEY); otherwise a new code replaces the old one. */
    const a = await row(db, me.id);
    if (a.fp) await needFundPass(db, me.id, body.fundpass, body.view ? "see your backup code" : "create a new backup code");
    if (body.view){
      if (a.rec && String(a.rec_enc || "").startsWith("e1:")){ const c = await open(env, a.rec_enc).catch(() => ""); if (c) return {code: c, old: true}; }
      if (a.rec_enc) await put(db, me.id, {rec_enc: ""});   /* an older plain-text copy is removed */
      throw new E("Your backup code can't be shown again. Create a new code (the old one stops working).");
    }
    const code = await newRec(db, env, me.id); await log(db, me.id, "recovery_code", req);
    return {code};
  };
  R["auth/recover"] = async ({db, body, req, ip, env}) => {
    const email = String(body.email || "").trim().toLowerCase(), pass = String(body.pass || "");
    await limit(db, "rcip:" + ip, 10, 3600e3); await limit(db, "rcem:" + email + "|" + ip, 5, 3600e3); await limit(db, "rcemx:" + email, 40, 3600e3);
    { const pe = ctx.passErr(pass); if (pe) throw new E(pe); }
    const bad = () => new E("Email or backup code is not correct.", 403);
    const u = await db.prepare("SELECT id, blocked FROM users WHERE email = ?").bind(email).first();
    const a = u ? await row(db, u.id) : null, h = await sha("rc|" + (u ? u.id : "-") + "|" + codeNorm(body.code));
    if (!u || !a || !a.rec || !eq(a.rec, h)) throw bad();
    if (u.blocked) throw new E("This account has been suspended. Please contact support.", 403);
    const t = now();
    await db.batch([db.prepare("UPDATE users SET pass = ?, updated = ? WHERE id = ?").bind(await ctx.hashPass(pass), t, u.id), db.prepare("DELETE FROM sessions WHERE uid = ?").bind(u.id)]);
    const isAdm = !!(await db.prepare("SELECT 1 FROM users WHERE id = ? AND role = 'admin'").bind(u.id).first());
    await put(db, u.id, isAdm ? {pw_at: t, wd_lock: t + LOCK} : {fp: "", fp_at: 0, pw_at: t, wd_lock: t + LOCK}); await log(db, u.id, "recovered", req);   /* v8.6 the admin keeps the Fund Password (a backup code alone can't open the admin panel); a user's Fund Password is cleared (set a new one) */
    /* v9.3 the used backup code stops working: a new one replaces it (returned once here; Security -> Backup keys shows it again only when it is stored encrypted) */
    const code = await newRec(db, env, u.id);
    await db.prepare("DELETE FROM attempts WHERE key LIKE ?").bind("em:" + email + "|%").run();
    await alert(env, u.id, "Account recovered", "Your password was reset with your backup code. The used code no longer works: open Security -> Backup keys for a new one. " + (isAdm ? "" : "Your Fund Password was cleared (set a new one in Security). ") + "Withdrawals are paused for 24 hours.", "info", "#/security");
    return {ok: true, code};
  };
  R["auth/sessions"] = async ({db, me}) => {
    const r = await db.prepare("SELECT th, created, exp, dev FROM sessions WHERE uid = ? AND exp > ? ORDER BY created DESC LIMIT 30").bind(me.id, now()).all();
    return {list: r.results.map(s => ({id: s.th.slice(0, 16), created: s.created, dev: s.dev || "", cur: s.th === me.th}))};
  };
  R["auth/revoke"] = async ({db, body, me, req}) => {
    const id = String(body.id || "");
    if (id === "others") await db.prepare("DELETE FROM sessions WHERE uid = ? AND th != ?").bind(me.id, me.th).run();
    else { if (!/^[0-9a-f]{16}$/.test(id) || me.th.startsWith(id)) throw new E("Choose another device"); await db.prepare("DELETE FROM sessions WHERE uid = ? AND substr(th, 1, 16) = ?").bind(me.id, id).run(); }
    await log(db, me.id, "signout_device", req); return {ok: true};
  };
  const logRow = x => ({kind: x.kind, ip: x.ip || "", cc: x.cc || "", region: x.region || "", city: x.city || "", dev: x.dev || "", t: x.t});
  R["auth/activity"] = async ({db, me}) => {
    await ensure(db);
    const r = await db.prepare("SELECT kind, ip, cc, region, city, dev, t FROM acct_log WHERE uid = ? ORDER BY id DESC LIMIT 50").bind(me.id).all();
    return {list: r.results.map(logRow)};
  };
  /* v8.6 delete account: password + typed DELETE, only when every balance is 0 and nothing is open. The row is anonymised (records that point to it stay valid, the email is free again). */
  R["auth/delete"] = async ({db, body, me, req}) => {
    if (me.role === "admin") throw new E("The admin account can't be deleted");
    await limit(db, "pw:" + me.id, 6, 900e3);
    await passOk(me, body.pass);
    if (String(body.confirm || "").trim().toUpperCase() !== "DELETE") throw new E("Type DELETE to confirm");
    const cnt = async (sql) => { try { const r = await db.prepare(sql).bind(me.id).first(); return r ? +r.n || 0 : 0; } catch { return 0; } };
    if (await cnt("SELECT COUNT(*) n FROM wallets WHERE uid = ? AND bal >= 10000")) throw new E("Your balance must be 0 in every account. Withdraw or move it first.");
    const open = [["tpos", "SELECT COUNT(*) n FROM tpos WHERE uid = ? AND st = 0"], ["earn", "SELECT COUNT(*) n FROM earn_pos WHERE uid = ?"], ["copy", "SELECT COUNT(*) n FROM cp_pos WHERE uid = ? AND st = 0"],
      ["predict", "SELECT COUNT(*) n FROM pm_pos WHERE uid = ? AND shares > 0.000001"], ["wd", "SELECT COUNT(*) n FROM hd_wd WHERE uid = ? AND status IN ('review', 'queued', 'sending', 'new', 'pending')"],
      ["apitrade", "SELECT COUNT(*) n FROM at_trade WHERE uid = ? AND st = 0"], ["share", "SELECT COUNT(*) n FROM at_acct WHERE uid = ? AND owner = 0 AND pend > 0"]];
    for (const [, q] of open) if (await cnt(q)) throw new E("Close your open trades, API Trade copies, Earn and withdrawals (and pay any profit share due) first, then try again.");
    /* v9.1 deleting the account also needs the 6-digit Fund Password */
    await needFundPass(db, me.id, body.fundpass, "delete your account");
    /* v9.1 the account is deleted after 30 days (was 10): until then everything stays as it is, the user can log in and keep it
       (auth/undelete) and the admin can recover it on request (admin/undelete) */
    const t = now(); let ex = {}; try { ex = JSON.parse(me.extra || "{}"); } catch {}
    ex.delAt = t; ex.delUntil = t + 30 * DAY;
    await db.batch([db.prepare("UPDATE users SET extra = ?, updated = ? WHERE id = ? AND role != 'admin'").bind(JSON.stringify(ex), t, me.id),
      db.prepare("DELETE FROM sessions WHERE uid = ?").bind(me.id)]);
    /* v9.1 API Trade: no new copies while the account waits for deletion (open ones are still followed; the user turns copying back on after recovery) */
    try { await db.prepare("UPDATE at_acct SET paused = 1 WHERE uid = ? AND owner = 0 AND paused = 0").bind(me.id).run(); } catch {}
    await log(db, me.id, "delete_request", req);
    return {ok: true, until: ex.delUntil, _cookie: ""};
  };

  R["auth/undelete"] = async ({db, me, req}) => {
    let ex = {}; try { ex = JSON.parse(me.extra || "{}"); } catch {}
    if (!ex.delUntil) return {ok: true};
    delete ex.delAt; delete ex.delUntil;
    await db.prepare("UPDATE users SET extra = ?, updated = ? WHERE id = ?").bind(JSON.stringify(ex), now(), me.id).run();
    await log(db, me.id, "delete_cancel", req);
    return {ok: true};
  };
  /* v9.1 admin: recover an account that is waiting for deletion (user asked support) */
  R["admin/undelete"] = async ({db, body, me, req}) => {
    adm(me); const uid = String(body.uid || "");
    const u = await db.prepare("SELECT id, extra FROM users WHERE id = ? AND role != 'admin'").bind(uid).first();
    if (!u) throw new E("User not found", 404);
    const ex = P(u.extra, {}); if (!ex.delUntil) return {ok: true};
    delete ex.delAt; delete ex.delUntil;
    await db.prepare("UPDATE users SET extra = ?, updated = ? WHERE id = ?").bind(JSON.stringify(ex), now(), uid).run();
    await log(db, uid, "delete_cancel_admin", req);
    return {ok: true};
  };
  /* admin: accounts waiting for deletion + deleted accounts (kept 30 days) */
  R["admin/deleted"] = async ({db, me}) => {
    adm(me); await ensure(db);
    const wait = (await db.prepare("SELECT id, email, name, created, extra FROM users WHERE json_extract(extra, '$.delUntil') > 0 ORDER BY updated DESC LIMIT 200").all()).results
      .map(u => { const x = P(u.extra, {}); return {id: u.id, email: u.email, name: u.name, created: u.created, delAt: x.delAt || 0, delUntil: x.delUntil || 0}; });
    const gone = (await db.prepare("SELECT uid, email, name, created, data, t, purge FROM del_users ORDER BY t DESC LIMIT 200").all()).results.map(r => Object.assign(r, {data: P(r.data, {})}));
    return {wait, gone};
  };
  /* ---------- Real daily check-in ---------- */
  R["rewards/checkin"] = async ({db, me, env}) => {
    if (me.blocked) throw new E("Account suspended", 403);
    if (P(me.extra, {}).frozen) throw new E("Your account is frozen. Please contact support.", 403);
    await limit(db, "ci:" + me.id, 10, 60e3);
    const c = await ciCfg(db); if (!c.on) throw new E("Daily check-in is not available right now");
    const s = await ciState(db, me.id); if (s.today) throw new E("Already checked in today. Come back tomorrow.");
    const day = s.streak % 7, amt = c.amt[day], w = c.kind === "bonus" ? "futures" : "spot", t = now();
    /* v8.5.4 check-in record + payout in one batch */
    if (!(await atomicMove(db, db.prepare("INSERT OR IGNORE INTO rw_ci (uid, d, amt, w, t) VALUES (?, ?, ?, ?, ?)").bind(me.id, dkey(t), amt, w, t),
      amt > 0 ? [{uid: me.id, w, amt, kind: "checkin", ref: dkey(t), note: `Daily check-in · Day ${day + 1}`}] : []))) throw new E("Already checked in today. Come back tomorrow.");
    if (amt > 0){
      try { if (c.kind === "bonus"){ if (ctx.bonusAdd) await ctx.bonusAdd(db, me.id, w, amt); else await db.prepare("INSERT INTO rw_bonus (uid, w, b) VALUES (?, ?, ?) ON CONFLICT(uid, w) DO UPDATE SET b = b + excluded.b").bind(me.id, w, amt).run(); }
        await db.prepare("INSERT INTO rw_log (uid, t, tid, amt, kind, w) VALUES (?, ?, ?, ?, ?, ?)").bind(me.id, t, "checkin", amt, c.kind, w).run(); } catch {}
      await notify(db, me.id, "Daily check-in", `+${amt} USDT${c.kind === "bonus" ? " Trading bonus (Futures · BTCUSDT up to 5x · expires in 24 h)" : ""} · Day ${day + 1}`, "ok", "#/rewards");
    }
    return {amt, day: day + 1, kind: c.kind, ci: Object.assign(c, await ciState(db, me.id))};
  };

  /* ---------- app error log ---------- */
  R["log/err"] = async ({db, body, req, ip}) => {
    await limit(db, "err:" + ip, 40, 3600e3); await ensure(db);
    let uid = ""; try { const h = req.headers.get("authorization") || ""; if (h.startsWith("Bearer ")){ const u = await ctx.auth(db, req); uid = u.id; } } catch {}
    const msg = String(body.msg || "").slice(0, 300); if (!msg) return {ok: true};
    const src = String(body.src || "").slice(0, 200), t = now(), h = (await sha(msg + "|" + src)).slice(0, 32);
    await db.prepare("INSERT INTO errlog (h, uid, msg, src, page, ver, ua, n, t0, t) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?) ON CONFLICT(h) DO UPDATE SET n = n + 1, t = excluded.t, uid = excluded.uid, page = excluded.page, ver = excluded.ver, ua = excluded.ua")
      .bind(h, uid, msg, src, String(body.page || "").slice(0, 80), String(body.ver || "").slice(0, 20), devOf(req), t, t).run();
    return {ok: true};
  };
  R["admin/logs"] = async ({db, body, me}) => {
    adm(me); await ensure(db);
    const k = String(body.kind || "audit"), lim = 200;
    if (k === "err") return {list: (await db.prepare("SELECT id, uid, msg, src, page, ver, ua, n, t0, t FROM errlog ORDER BY t DESC LIMIT ?").bind(lim).all()).results};
    if (k === "logins") return {list: (await db.prepare("SELECT l.uid, u.email, l.kind, l.ip, l.cc, l.region, l.city, l.dev, l.t FROM acct_log l LEFT JOIN users u ON u.id = l.uid ORDER BY l.id DESC LIMIT ?").bind(lim).all()).results};
    return {list: (await db.prepare("SELECT a.uid, u.email, a.path, a.info, a.ip, a.t FROM audit a LEFT JOIN users u ON u.id = a.uid ORDER BY a.id DESC LIMIT ?").bind(lim).all()).results};
  };
  R["admin/errclear"] = async ({db, me}) => { adm(me); await ensure(db); await db.prepare("DELETE FROM errlog").run(); return {ok: true}; };
  /* v8.6 one user's login history (IP + place), for the admin user page and the support chat */
  R["admin/userlog"] = async ({db, body, me}) => {
    adm(me); await ensure(db);
    const r = await db.prepare("SELECT kind, ip, cc, region, city, dev, t FROM acct_log WHERE uid = ? ORDER BY id DESC LIMIT 50").bind(String(body.uid || "")).all();
    return {list: r.results.map(logRow)};
  };
  /* v8.6 per-user withdrawal controls: stop + message shown when the user taps Withdraw, max per request / per 24 h (USDT), reset Fund Password */
  R["admin/wdctl"] = async ({db, body, me, req, env}) => {
    adm(me); await ensure(db); const uid = String(body.uid || "");
    if (!(await db.prepare("SELECT 1 FROM users WHERE id = ?").bind(uid).first())) throw new E("User not found", 404);
    if (body.set && typeof body.set === "object"){ const s = body.set;
      const cur = await db.prepare("SELECT img FROM wd_ctl WHERE uid = ?").bind(uid).first();
      let img = s.img === undefined ? ((cur && cur.img) || "") : String(s.img || ""); if (img && (!IMG_RE.test(img) || img.length > 700000)) throw new E("The banner must be a JPEG, PNG or WebP image under 500 KB");
      await db.prepare("INSERT OR REPLACE INTO wd_ctl (uid, stop, title, msg, img, max_req, max_day, t) VALUES (?, ?, ?, ?, ?, ?, 0, ?)").bind(uid, s.stop ? 1 : 0, String(s.title || "").slice(0, 80), String(s.msg || "").slice(0, 600), img, Math.max(0, Math.min(1e9, +s.maxReq || 0)), now()).run();
      if (s.stop && !(cur && cur.stop === 1)) await alert(env, uid, String(s.title || "").slice(0, 80) || "Action needed on your account", String(s.msg || STOP_MSG).slice(0, 160), "info", "#/home"); }
    if (body.resetFp && (await db.prepare("SELECT 1 FROM users WHERE id = ? AND role = 'admin'").bind(uid).first())) throw new E("An admin's Fund Password can only be changed by that admin", 403);
    if (body.resetFp){ await put(db, uid, {fp: "", fp_at: 0, wd_lock: now() + LOCK}); await log(db, uid, "fundpass_reset_admin", req); }
    const a = await row(db, uid), c = await wdCtl(db, uid);
    const im = c.img ? await db.prepare("SELECT img FROM wd_ctl WHERE uid = ?").bind(uid).first() : null;
    return Object.assign(c, {img: (im && im.img) || "", fp: !!a.fp, rec: !!a.rec, wdLock: a.wd_lock > now() ? a.wd_lock : 0});
  };

  /* ================= wrappers (this module is registered last) ================= */
  const wrap = (p, fn) => { const o = R[p]; if (o) R[p] = a => fn(o, a); };
  wrap("auth/login", async (o, a) => {
    const res = await o(a);
    /* v8.6 the admin signs in with email + password + Fund Password (checked after the password, so nobody learns which email is the admin) */
    if (res.user && res.user.role === "admin"){
      const x = await row(a.db, res.user.id);
      if (x.fp){ try { await needFundPass(a.db, res.user.id, a.body.fundpass, "sign in to the admin panel"); }
        catch (e){ if (res._cookie) await a.db.prepare("DELETE FROM sessions WHERE th = ?").bind(await sha(res._cookie)).run(); throw e; } }
    }
    await log(a.db, res.user.id, "login", a.req); return res; });
  wrap("auth/password", async (o, a) => { if (a.me && a.me.role === "admin") await needFundPass(a.db, a.me.id, a.body.fundpass, "change the admin password"); return o(a); });
  /* v8.6 the admin changes their own login email (password + Fund Password) */
  R["auth/email"] = async ({db, body, me, req}) => {
    adm(me); await limit(db, "pw:" + me.id, 6, 900e3); await passOk(me, body.pass);
    await needFundPass(db, me.id, body.fundpass, "change the admin email");
    const email = String(body.email || "").trim().toLowerCase();
    if (!/^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(email) || /\.\.|^\.|\.@/.test(email) || email.length > 120) throw new E("Enter a valid email address");
    if (email === me.email) throw new E("This is already your email");
    if (await db.prepare("SELECT 1 FROM users WHERE email = ?").bind(email).first()) throw new E("This email is already used by another account");
    await db.prepare("UPDATE users SET email = ?, updated = ? WHERE id = ?").bind(email, now(), me.id).run();
    await log(db, me.id, "email_change", req);
    return {ok: true, email};
  };
  wrap("auth/register", async (o, a) => { const res = await o(a); await log(a.db, res.user.id, "signup", a.req); return res; });
  wrap("wallet/hdw/withdraw", async (o, a) => {
    const c = await wdCtl(a.db, a.me.id);
    if (c.stop) throw new E("WD_STOP:" + (c.msg || STOP_MSG), 403);
    const x = await row(a.db, a.me.id);
    if (x.wd_lock > now()) throw new E(`Withdrawals are paused until ${new Date(x.wd_lock).toISOString().slice(0, 16).replace("T", " ")} UTC after a security change on your account.`, 403);
    if (ctx.bonusWdCheck) await ctx.bonusWdCheck(a.db, a.me.id);
    await needFundPass(a.db, a.me.id, a.body.fundpass, "withdraw");
    /* limits are checked by the withdraw route itself (it knows the USDT value) */
    return o(Object.assign({}, a, {wdMax: {req: c.maxReq, day: 0}}));
  });
  /* cancelling a Locked Earn position early asks for the Fund Password */
  wrap("earn/redeem", async (o, a) => {
    const p = await a.db.prepare("SELECT flex FROM earn_pos WHERE id = ? AND uid = ?").bind(String(a.body.id || ""), a.me.id).first();
    if (p && !p.flex) await needFundPass(a.db, a.me.id, a.body.fundpass, "cancel this Locked Earn early");
    return o(a);
  });
  /* admin money / key routes: the admin's own Fund Password (a stolen admin session alone can't move money). Owner and team members.
     v9.3: a correct Fund Password opens the 15-minute window (adminFp), except showing a key / the seed: always asked. */
  const FP_LIST = ["admin/hdw/key", "admin/hdw/seed", "admin/hdw/cfg", "admin/hdw/wd", "admin/hdw/sweep", "admin/withdraw", "admin/credit", "admin/setpass", "admin/racer", "admin/wdctl"];
  const FP_EVERY_TIME = new Set(["admin/hdw/key", "admin/hdw/seed"]);
  for (const k of FP_LIST)
    wrap(k, async (o, a) => { if (a.me && a.me.role === "admin" && (k !== "admin/wdctl" || a.body.set || a.body.resetFp) && (k !== "admin/racer" || a.body.set)){
      if (FP_EVERY_TIME.has(k)) await needFundPass(a.db, a.me.id, a.body.fundpass, "confirm this admin action"); else await adminFp(a); } return o(a); });
  /* v9.3 deny by default: every OTHER owner route that changes something needs the Fund Password too (once per 15-minute window).
     Read-only routes are listed here (exact names); a route that reads or writes depending on the body is in COND (write = true).
     A new admin route is a write until it is added to FP_READ. Team members are limited by their permissions (backend/eng_staff.js). */
  const FP_READ = new Set(["admin/code", "admin/userdocs", "admin/logs", "admin/userlog", "admin/deleted", "admin/moreuser", "admin/realfin", "admin/userwallet",
    "admin/aiconfig/get", "admin/aistats/get", "admin/copy/list", "admin/hdw/lists", "admin/hdw/status", "admin/hdw/user", "admin/hdw/hot",
    "admin/support/list", "admin/support/get", "admin/support/unread", "admin/kyc/list", "admin/kyc/get", "admin/media/usage",
    "admin/report/stats", "admin/report/payments", "admin/report/segments", "admin/staff/list", "admin/staff/activity", "admin/bcast/list", "admin/bcast/count",
    "admin/atbot/state", "admin/atbot/signins", "admin/apitrade/accounts", "admin/apitrade/stats", "admin/apitrade/trades", "admin/apitrade/ustate",
    "admin/apitrade/comm", "admin/apitrade/parse", "admin/apitrade/detail", "admin/apitrade/balances", "admin/vip/list", "admin/vip/act", "admin/ipblock/list", "admin/ipblock/users/list"]);
  const COND = {
    "admin/apitrade/cfg": b => !!b.set || b.wl != null,
    "admin/apitrade/chmeta": b => !!b.set,
    "admin/apitrade/chfetch": b => !!b.add,
    "admin/apitrade/ucomm": b => !!b.uid,
    "admin/apitrade/wl": b => !!b.import,
    "admin/atbot/prefs": b => !!b.prefs || b.watch != null
  };
  const isOwner = me => !!(me && me.role === "admin" && !me.staff);
  const fpWrite = (p, b) => !FP_READ.has(p) && (!COND[p] || COND[p](b || {}));
  for (const p of Object.keys(R).filter(k => (k.startsWith("admin/") && !FP_LIST.includes(k) && k !== "admin/media/part") || k === "trade/opt/admin" || k === "trade/bin/admin"))
    wrap(p, async (o, a) => { if (isOwner(a.me) && a.req && fpWrite(p, a.body)) await adminFp(a); return o(a); });   /* a.req is null only for the server's own calls (Telegram admin bot buttons, eng_atbot.js) */
  /* the owner's settings go through sync/push (cfg): a changed setting needs the Fund Password too */
  wrap("sync/push", async (o, a) => {
    if (isOwner(a.me) && Array.isArray(a.body.cfg) && a.body.cfg.length){
      let changed = false;
      for (const x of a.body.cfg.slice(0, 20)){
        const k = String((x && x.k) || ""); if (!k) continue;
        const cur = await a.db.prepare("SELECT v FROM gcfg WHERE k = ?").bind(k).first().catch(() => null);
        if ((cur ? cur.v : null) !== (x.v == null ? null : String(x.v))){ changed = true; break; }
      }
      if (changed) await adminFp(a, "save the admin settings");
    }
    return o(a);
  });
  ctx.FP_TEST = {FP_READ, COND, fpWrite};
  wrap("rewards/state", async (o, a) => { const st = await o(a); try { st.ci = Object.assign(await ciCfg(a.db), await ciState(a.db, a.me.id)); } catch {} return st; });

  /* admin audit: every admin route that changes something (reads with only an id are skipped). Secrets are never written to the log. */
  const READS = new Set(["admin/code", "admin/userdocs", "admin/logs", "admin/moreuser", "admin/realfin", "admin/hdw/lists", "admin/hdw/status", "admin/hdw/user", "admin/userwallet", "admin/aiconfig/get", "admin/support/list", "admin/support/get", "admin/support/unread", "admin/deleted", "admin/kyc/list", "admin/kyc/get", "admin/vip/list", "admin/vip/act"]);
  const ALWAYS = new Set(["admin/hdw/key", "admin/hdw/seed", "admin/setpass"]);
  const SECRET = /pass|key|seed|mnem|priv|secret|phrase|token|xpub|code|fp/i;
  const clean = (v, d = 0) => { if (v == null || typeof v !== "object") return typeof v === "string" ? v.slice(0, 80) : v; if (d > 2) return "…";
    const o = Array.isArray(v) ? [] : {}; for (const [k, x] of Object.entries(v).slice(0, 25)) o[k] = SECRET.test(k) && !/^(uid|addr)$/.test(k) ? (x ? "***" : x) : clean(x, d + 1); return o; };
  async function audit(db, me, path, info, ip){ try { await ensure(db); await db.prepare("INSERT INTO audit (uid, path, info, ip, t) VALUES (?, ?, ?, ?, ?)").bind(me.id, path, JSON.stringify(info).slice(0, 600), ip || "", now()).run(); } catch {} }
  for (const p of Object.keys(R).filter(k => k.startsWith("admin/") && !READS.has(k) && !/\/(get|list|stats|report|export|state|segments|activity)$/.test(k) && k !== "admin/errclear")){
    wrap(p, async (o, a) => {
      const res = await o(a);
      const keys = Object.keys(a.body || {}).filter(k => !["uid", "kind", "page", "limit", "since"].includes(k));
      if (a.me && a.me.role === "admin" && (keys.length || ALWAYS.has(p))) await audit(a.db, a.me, p, clean(a.body), a.ip);
      return res;
    });
  }
  wrap("admin/errclear", async (o, a) => { const r = await o(a); await audit(a.db, a.me, "admin/errclear", {}, a.ip); return r; });
  /* admin changes to other users' accounts go through sync/push (balance, freeze, block, KYC ...) */
  wrap("sync/push", async (o, a) => {
    const res = await o(a);
    if (a.me && a.me.role === "admin"){
      const ch = (Array.isArray(a.body.accounts) ? a.body.accounts : []).filter(x => x && x.id && x.id !== a.me.id).slice(0, 20)
        .map(x => ({id: String(x.id).slice(0, 40), f: Object.keys(x).filter(k => k !== "id").slice(0, 12)}));
      const cfg = (Array.isArray(a.body.cfg) ? a.body.cfg : []).map(x => String(x.k || "")).filter(Boolean).slice(0, 10);
      if (ch.length || cfg.length) await audit(a.db, a.me, "sync/push", {accounts: ch, settings: cfg}, a.ip);
    }
    return res;
  });
}

export async function cron(env, ctx, minute){
  if (minute !== 23) return;
  const db = env.DB, t = now(); await ensure(db);
  /* v8.6 accounts past their 30 days (v9.1): a copy for the admin (30 days), then the account is anonymised (email free again) */
  try {
    const due = (await db.prepare("SELECT * FROM users WHERE role != 'admin' AND json_extract(extra, '$.delUntil') > 0 AND json_extract(extra, '$.delUntil') < ? LIMIT 50").bind(t).all()).results;
    for (const u of due){
      let w = {}; try { for (const r of (await db.prepare("SELECT w, bal FROM wallets WHERE uid = ?").bind(u.id).all()).results) w[r.w] = r.bal / 1e6; } catch {}
      const logins = (await db.prepare("SELECT kind, ip, cc, region, city, dev, t FROM acct_log WHERE uid = ? ORDER BY id DESC LIMIT 30").bind(u.id).all().catch(() => ({results: []}))).results;
      const data = JSON.stringify({extra: P(u.extra, {}), ref: u.ref || "", wallets: w, logins});
      await db.batch([
        db.prepare("INSERT OR REPLACE INTO del_users (uid, email, name, created, data, t, purge) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(u.id, u.email, u.name, u.created, data.slice(0, 200000), t, t + 30 * DAY),
        db.prepare("UPDATE users SET email = ?, name = 'Deleted user', pass = ?, blocked = 1, extra = ?, updated = ? WHERE id = ? AND role != 'admin'").bind("deleted-" + u.id + "@deleted.invalid", await ctx.hashPass(hex(crypto.getRandomValues(new Uint8Array(24)))), JSON.stringify({deleted: t}), t, u.id),
        db.prepare("DELETE FROM sessions WHERE uid = ?").bind(u.id), db.prepare("DELETE FROM docs WHERE uid = ?").bind(u.id)]);
      /* v9.1 the stored exchange keys go with the account */
      try { await db.prepare("UPDATE at_acct SET deleted = 1, paused = 1, key_enc = '' WHERE uid = ? AND owner = 0").bind(u.id).run(); await db.prepare("DELETE FROM at_set WHERE uid = ?").bind(u.id).run(); } catch {}
    }
    await db.prepare("DELETE FROM del_users WHERE purge < ?").bind(t).run();
  } catch {}
  await db.batch([db.prepare("DELETE FROM errlog WHERE t < ?").bind(t - 30 * DAY), db.prepare("DELETE FROM acct_log WHERE t < ?").bind(t - 180 * DAY), db.prepare("DELETE FROM audit WHERE t < ?").bind(t - 365 * DAY), db.prepare("DELETE FROM sudo WHERE until < ?").bind(t)]);
}
