/* v8.0 Account security + admin logs (Real / cloud accounts). Tables: backend/schema_acct.sql (also created on first use).
   User:  auth/sec, auth/password, auth/recovery (new recovery code), auth/recover (OPEN: forgot password with the recovery code),
          auth/2fa/setup | enable | disable (Google Authenticator, TOTP 30 s / 6 digits), auth/sessions, auth/revoke, auth/activity,
          rewards/checkin (Real daily check-in, amounts from Admin -> Rewards).
   Guards (wrappers, registered last so every route exists): 2FA code on login and on withdrawals, 24 h withdrawal pause after a
          password change / recovery / 2FA off, login + signup history, admin audit log on every admin change.
   App errors: log/err (OPEN, rate limited) -> admin/logs. A route answers 428 when it needs the 2FA code: js/cloud.js asks for it and retries. */
const now = () => Date.now();
const DAY = 864e5, LOCK = DAY;
const hex = u => [...new Uint8Array(u)].map(x => x.toString(16).padStart(2, "0")).join("");
const b64 = u => btoa(String.fromCharCode(...new Uint8Array(u)));
const ub64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const sha = async s => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
const P = (s, d) => { try { const v = JSON.parse(s); return v == null ? d : v; } catch { return d; } };
const r2 = v => Math.round((+v || 0) * 100) / 100;

/* ---------- TOTP (RFC 6238) ---------- */
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function b32enc(u8){ let bits = 0, val = 0, out = ""; for (const b of u8){ val = ((val << 8) | b) & 0xffff; bits += 8; while (bits >= 5){ out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; } } if (bits > 0) out += B32[(val << (5 - bits)) & 31]; return out; }
function b32dec(s){ let bits = 0, val = 0; const out = []; for (const c of String(s).toUpperCase()){ const i = B32.indexOf(c); if (i < 0) continue; val = ((val << 5) | i) & 0xffff; bits += 5; if (bits >= 8){ out.push((val >>> (bits - 8)) & 255); bits -= 8; } } return new Uint8Array(out); }
async function hotp(key, step){
  const k = await crypto.subtle.importKey("raw", key, {name: "HMAC", hash: "SHA-1"}, false, ["sign"]);
  const m = new Uint8Array(8); let x = step; for (let i = 7; i >= 0; i--){ m[i] = x & 255; x = Math.floor(x / 256); }
  const h = new Uint8Array(await crypto.subtle.sign("HMAC", k, m)), o = h[19] & 15;
  return String((((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1e6).padStart(6, "0");
}
/* returns the matching step (> last) or 0 */
async function totpOk(secret, code, last){
  code = String(code || "").replace(/\D/g, ""); if (code.length !== 6) return 0;
  const key = b32dec(secret), st = Math.floor(now() / 30000);
  for (const d of [0, -1, 1]){ const s = st + d; if (s > last && await hotp(key, s) === code) return s; }
  return 0;
}
/* secrets at rest: AES-GCM with a key from the SEED_KEY Worker secret (plain only when no secret is set, e.g. local dev) */
async function aes(env){ if (!env.SEED_KEY) return null; const raw = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("nt-totp|" + env.SEED_KEY)); return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]); }
async function seal(env, s){ const k = await aes(env); if (!k) return "p1:" + s; const iv = crypto.getRandomValues(new Uint8Array(12)); return "e1:" + b64(iv) + ":" + b64(await crypto.subtle.encrypt({name: "AES-GCM", iv}, k, new TextEncoder().encode(s))); }
async function open(env, v){ v = String(v || ""); if (v.startsWith("p1:")) return v.slice(3); if (!v.startsWith("e1:")) return ""; const [, iv, ct] = v.split(":"); const k = await aes(env); if (!k) return ""; return new TextDecoder().decode(await crypto.subtle.decrypt({name: "AES-GCM", iv: ub64(iv)}, k, ub64(ct))); }

/* ---------- tables ---------- */
let READY = false;
async function ensure(db){
  if (READY) return; READY = true;
  try { await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS acct (uid TEXT PRIMARY KEY, tfa TEXT DEFAULT '', tfa_on INTEGER NOT NULL DEFAULT 0, tfa_step INTEGER NOT NULL DEFAULT 0, rec TEXT DEFAULT '', wd_lock INTEGER NOT NULL DEFAULT 0, pw_at INTEGER NOT NULL DEFAULT 0, t INTEGER NOT NULL DEFAULT 0)"),
    db.prepare("CREATE TABLE IF NOT EXISTS acct_log (id INTEGER PRIMARY KEY AUTOINCREMENT, uid TEXT NOT NULL, kind TEXT NOT NULL, ip TEXT DEFAULT '', cc TEXT DEFAULT '', dev TEXT DEFAULT '', t INTEGER NOT NULL)"),
    db.prepare("CREATE INDEX IF NOT EXISTS acct_log_uid ON acct_log(uid, id)"),
    db.prepare("CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY AUTOINCREMENT, uid TEXT NOT NULL, path TEXT NOT NULL, info TEXT DEFAULT '', ip TEXT DEFAULT '', t INTEGER NOT NULL)"),
    db.prepare("CREATE INDEX IF NOT EXISTS audit_t ON audit(t)"),
    db.prepare("CREATE TABLE IF NOT EXISTS errlog (id INTEGER PRIMARY KEY AUTOINCREMENT, h TEXT NOT NULL UNIQUE, uid TEXT DEFAULT '', msg TEXT NOT NULL, src TEXT DEFAULT '', page TEXT DEFAULT '', ver TEXT DEFAULT '', ua TEXT DEFAULT '', n INTEGER NOT NULL DEFAULT 1, t0 INTEGER NOT NULL, t INTEGER NOT NULL)"),
    db.prepare("CREATE INDEX IF NOT EXISTS errlog_t ON errlog(t)"),
    db.prepare("CREATE TABLE IF NOT EXISTS rw_ci (uid TEXT NOT NULL, d TEXT NOT NULL, amt REAL NOT NULL, w TEXT NOT NULL, t INTEGER NOT NULL, PRIMARY KEY (uid, d))")]); }
  catch { READY = false; }
  try { await db.prepare("ALTER TABLE acct ADD COLUMN rec_enc TEXT DEFAULT ''").run(); } catch {}   /* v8.2: backup code kept encrypted so the owner can see it again */
}
async function row(db, uid){ await ensure(db); return (await db.prepare("SELECT * FROM acct WHERE uid = ?").bind(uid).first()) || {uid, tfa: "", tfa_on: 0, tfa_step: 0, rec: "", wd_lock: 0, pw_at: 0}; }
async function put(db, uid, f){
  const cur = await row(db, uid), o = Object.assign({}, cur, f, {t: now()});
  await db.prepare("INSERT OR REPLACE INTO acct (uid, tfa, tfa_on, tfa_step, rec, wd_lock, pw_at, t, rec_enc) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(uid, o.tfa || "", o.tfa_on ? 1 : 0, +o.tfa_step || 0, o.rec || "", +o.wd_lock || 0, +o.pw_at || 0, o.t, o.rec_enc || "").run();
}
const ipOf = req => (req && req.headers.get("cf-connecting-ip")) || "";
const ccOf = req => (req && req.headers.get("cf-ipcountry")) || "";
const devOf = req => ((req && req.headers.get("user-agent")) || "").slice(0, 160);
async function log(db, uid, kind, req){ try { await ensure(db); await db.prepare("INSERT INTO acct_log (uid, kind, ip, cc, dev, t) VALUES (?, ?, ?, ?, ?, ?)").bind(uid, kind, ipOf(req), ccOf(req), devOf(req), now()).run(); } catch {} }
const maskIp = ip => !ip ? "" : ip.includes(":") ? ip.split(":").slice(0, 3).join(":") + ":…" : ip.split(".").slice(0, 2).join(".") + ".x.x";

/* recovery code: 4 groups of 4 (no 0/O/1/I), 80 bits */
const RC_AB = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function newCode(){ const b = crypto.getRandomValues(new Uint8Array(16)); let s = ""; for (let i = 0; i < 16; i++){ s += RC_AB[b[i] & 31]; if (i % 4 === 3 && i < 15) s += "-"; } return s; }
const codeNorm = c => String(c || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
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
  /* 2FA check for a sensitive action: 428 = ask the user for the code (js/cloud.js) */
  async function need2fa(db, env, uid, otp, what){
    const a = await row(db, uid); if (!a.tfa_on) return;
    if (!otp) throw new E("Enter the 6-digit code from Google Authenticator" + (what ? " to " + what : ""), 428);
    await limit(db, "otp:" + uid, 8, 900e3);
    const st = await totpOk(await open(env, a.tfa), otp, a.tfa_step);
    if (!st) throw new E("Wrong or expired code. Try the newest code in Google Authenticator.", 428);
    /* v8.5.4 a code works once: the step only moves forward, so the same code sent twice at once is accepted only once */
    const up = await db.prepare("UPDATE acct SET tfa_step = ? WHERE uid = ? AND COALESCE(tfa_step, 0) < ?").bind(st, uid, st).run();
    if (!up.meta.changes) throw new E("This code was already used. Wait for the next code in Google Authenticator.", 428);
    await db.prepare("DELETE FROM attempts WHERE key = ?").bind("otp:" + uid).run();
  }
  const passOk = async (me, pass) => { if (!(await ctx.checkPass(String(pass || ""), me.pass))) throw new E("Your current password is not correct.", 403); };

  R["auth/sec"] = async ({db, me}) => {
    const a = await row(db, me.id), n = await db.prepare("SELECT COUNT(*) n FROM sessions WHERE uid = ? AND exp > ?").bind(me.id, now()).first();
    return {tfa: !!a.tfa_on, rec: !!a.rec, wdLock: a.wd_lock > now() ? a.wd_lock : 0, pwAt: a.pw_at || 0, sessions: n ? n.n : 1};
  };
  R["auth/password"] = async ({db, body, me, env, req}) => {
    await limit(db, "pw:" + me.id, 6, 900e3);
    await passOk(me, body.old);
    const pass = String(body.pass || ""); if (pass.length < 8 || pass.length > 128) throw new E("New password must be at least 8 characters");
    if (pass === String(body.old || "")) throw new E("Choose a password you have not used here");
    await need2fa(db, env, me.id, body.otp, "change your password");
    const t = now();
    await db.batch([db.prepare("UPDATE users SET pass = ?, updated = ? WHERE id = ?").bind(await ctx.hashPass(pass), t, me.id),
      db.prepare("DELETE FROM sessions WHERE uid = ? AND th != ?").bind(me.id, me.th)]);
    await put(db, me.id, {pw_at: t, wd_lock: t + LOCK}); await log(db, me.id, "password", req);
    await alert(env, me.id, "Password changed", "Your password was changed. Other devices were signed out and withdrawals are paused for 24 hours.", "info", "#/security");
    return {ok: true, wdLock: t + LOCK};
  };
  R["auth/recovery"] = async ({db, body, me, env, req}) => {
    await limit(db, "pw:" + me.id, 6, 900e3);
    await passOk(me, body.pass);
    await need2fa(db, env, me.id, body.otp, body.view ? "see your backup code" : "create a backup code");
    /* v8.2 backup code: works every time (not only once). view = show the saved code, otherwise a new code replaces the old one */
    if (body.view){ const a = await row(db, me.id); if (a.rec && a.rec_enc){ const c = await open(env, a.rec_enc).catch(() => ""); if (c) return {code: c, old: true}; } }
    const code = newCode(); await put(db, me.id, {rec: await sha("rc|" + me.id + "|" + codeNorm(code)), rec_enc: await seal(env, code)}); await log(db, me.id, "recovery_code", req);
    return {code};
  };
  R["auth/recover"] = async ({db, body, req, ip, env}) => {
    const email = String(body.email || "").trim().toLowerCase(), pass = String(body.pass || "");
    await limit(db, "rcip:" + ip, 10, 3600e3); await limit(db, "rcem:" + email, 5, 3600e3);
    if (pass.length < 8 || pass.length > 128) throw new E("New password must be at least 8 characters");
    const bad = () => new E("Email or backup code is not correct.", 403);
    const u = await db.prepare("SELECT id, blocked FROM users WHERE email = ?").bind(email).first();
    const a = u ? await row(db, u.id) : null, h = await sha("rc|" + (u ? u.id : "-") + "|" + codeNorm(body.code));
    if (!u || !a || !a.rec || !eq(a.rec, h)) throw bad();
    if (u.blocked) throw new E("This account has been suspended. Please contact support.", 403);
    const t = now();
    await db.batch([db.prepare("UPDATE users SET pass = ?, updated = ? WHERE id = ?").bind(await ctx.hashPass(pass), t, u.id), db.prepare("DELETE FROM sessions WHERE uid = ?").bind(u.id)]);
    await put(db, u.id, {tfa: "", tfa_on: 0, tfa_step: 0, pw_at: t, wd_lock: t + LOCK}); await log(db, u.id, "recovered", req);   /* v8.2: the backup code stays valid */
    await db.prepare("DELETE FROM attempts WHERE key = ?").bind("em:" + email).run();
    await alert(env, u.id, "Account recovered", "Your password was reset with your backup code. Google Authenticator was turned off and withdrawals are paused for 24 hours. Your backup code still works; you can change it in Security.", "info", "#/security");
    return {ok: true};
  };
  R["auth/2fa/setup"] = async ({db, me, env}) => {
    const a = await row(db, me.id); if (a.tfa_on) throw new E("Google Authenticator is already on");
    await limit(db, "tfas:" + me.id, 10, 3600e3);
    const secret = b32enc(crypto.getRandomValues(new Uint8Array(20)));
    await put(db, me.id, {tfa: await seal(env, secret), tfa_on: 0, tfa_step: 0});
    const brand = env.APP_NAME || "NovaTrade";
    return {secret, uri: `otpauth://totp/${encodeURIComponent(brand + ":" + me.email)}?secret=${secret}&issuer=${encodeURIComponent(brand)}&algorithm=SHA1&digits=6&period=30`};
  };
  R["auth/2fa/enable"] = async ({db, body, me, env, req}) => {
    const a = await row(db, me.id); if (a.tfa_on) throw new E("Google Authenticator is already on"); if (!a.tfa) throw new E("Start the setup again");
    await limit(db, "otp:" + me.id, 8, 900e3);
    const st = await totpOk(await open(env, a.tfa), body.otp, 0); if (!st) throw new E("Wrong code. Check the time on your phone and enter the newest code.");
    await put(db, me.id, {tfa_on: 1, tfa_step: st}); await log(db, me.id, "2fa_on", req);
    await alert(env, me.id, "Google Authenticator on", "Login, password changes and withdrawals now need a 6-digit code.", "ok", "#/security");
    return {ok: true};
  };
  R["auth/2fa/disable"] = async ({db, body, me, env, req}) => {
    await limit(db, "pw:" + me.id, 6, 900e3);
    await passOk(me, body.pass);
    await need2fa(db, env, me.id, body.otp, "turn it off");
    const t = now(); await put(db, me.id, {tfa: "", tfa_on: 0, tfa_step: 0, wd_lock: t + LOCK}); await log(db, me.id, "2fa_off", req);
    await alert(env, me.id, "Google Authenticator off", "Two-step login was turned off. Withdrawals are paused for 24 hours.", "info", "#/security");
    return {ok: true, wdLock: t + LOCK};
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
  R["auth/activity"] = async ({db, me}) => {
    await ensure(db);
    const r = await db.prepare("SELECT kind, ip, cc, dev, t FROM acct_log WHERE uid = ? ORDER BY id DESC LIMIT 40").bind(me.id).all();
    return {list: r.results.map(x => ({kind: x.kind, ip: maskIp(x.ip), cc: x.cc, dev: x.dev, t: x.t}))};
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
    if (k === "logins") return {list: (await db.prepare("SELECT l.uid, u.email, l.kind, l.ip, l.cc, l.dev, l.t FROM acct_log l LEFT JOIN users u ON u.id = l.uid ORDER BY l.id DESC LIMIT ?").bind(lim).all()).results};
    return {list: (await db.prepare("SELECT a.uid, u.email, a.path, a.info, a.ip, a.t FROM audit a LEFT JOIN users u ON u.id = a.uid ORDER BY a.id DESC LIMIT ?").bind(lim).all()).results};
  };
  R["admin/errclear"] = async ({db, me}) => { adm(me); await ensure(db); await db.prepare("DELETE FROM errlog").run(); return {ok: true}; };
  R["admin/user2fa"] = async ({db, body, me, req}) => {   /* support: turn off a user's Google Authenticator (lost phone) */
    adm(me); const uid = String(body.uid || ""); if (!(await db.prepare("SELECT 1 FROM users WHERE id = ?").bind(uid).first())) throw new E("User not found", 404);
    if (body.off){ await put(db, uid, {tfa: "", tfa_on: 0, tfa_step: 0, wd_lock: now() + LOCK}); await log(db, uid, "2fa_off_admin", req); }
    const a = await row(db, uid); return {tfa: !!a.tfa_on, rec: !!a.rec, wdLock: a.wd_lock > now() ? a.wd_lock : 0};
  };

  /* ================= wrappers (this module is registered last) ================= */
  const wrap = (p, fn) => { const o = R[p]; if (o) R[p] = a => fn(o, a); };
  wrap("auth/login", async (o, a) => {
    const res = await o(a); const uid = res.user.id, x = await row(a.db, uid);
    if (x.tfa_on){
      try { await need2fa(a.db, a.env, uid, a.body.otp, "log in"); }
      catch (e){ await a.db.prepare("DELETE FROM sessions WHERE th = ?").bind(await sha(res.token)).run(); throw e; }
    }
    await log(a.db, uid, "login", a.req); return res;
  });
  wrap("auth/register", async (o, a) => { const res = await o(a); await log(a.db, res.user.id, "signup", a.req); return res; });
  wrap("wallet/hdw/withdraw", async (o, a) => {
    const x = await row(a.db, a.me.id);
    if (x.wd_lock > now()) throw new E(`Withdrawals are paused until ${new Date(x.wd_lock).toISOString().slice(0, 16).replace("T", " ")} UTC after a security change on your account.`, 403);
    if (ctx.bonusWdCheck) await ctx.bonusWdCheck(a.db, a.me.id);
    await need2fa(a.db, a.env, a.me.id, a.body.otp, "withdraw");
    return o(a);
  });
  /* v8.2: cancelling a Locked Earn position early asks for the 2FA code */
  wrap("earn/redeem", async (o, a) => {
    const p = await a.db.prepare("SELECT flex FROM earn_pos WHERE id = ? AND uid = ?").bind(String(a.body.id || ""), a.me.id).first();
    if (p && !p.flex) await need2fa(a.db, a.env, a.me.id, a.body.otp, "cancel this Locked Earn early");
    return o(a);
  });
  /* v8.5.4 admin money / key routes: the admin's own Google Authenticator code when 2FA is on (a stolen admin session alone can't move money) */
  for (const k of ["admin/hdw/key", "admin/hdw/seed", "admin/hdw/cfg", "admin/hdw/wd", "admin/credit", "admin/setpass"])
    wrap(k, async (o, a) => { if (a.me && a.me.role === "admin") await need2fa(a.db, a.env, a.me.id, a.body.otp, "confirm this admin action"); return o(a); });
  wrap("rewards/state", async (o, a) => { const st = await o(a); try { st.ci = Object.assign(await ciCfg(a.db), await ciState(a.db, a.me.id)); } catch {} return st; });

  /* admin audit: every admin route that changes something (reads with only an id are skipped). Secrets are never written to the log. */
  const READS = new Set(["admin/code", "admin/userdocs", "admin/logs", "admin/moreuser", "admin/realfin", "admin/hdw/lists", "admin/hdw/status", "admin/hdw/user", "admin/userwallet", "admin/aiconfig/get"]);
  const ALWAYS = new Set(["admin/hdw/key", "admin/hdw/seed", "admin/setpass"]);
  const SECRET = /pass|key|seed|mnem|priv|secret|phrase|token|xpub|code/i;
  const clean = (v, d = 0) => { if (v == null || typeof v !== "object") return typeof v === "string" ? v.slice(0, 80) : v; if (d > 2) return "…";
    const o = Array.isArray(v) ? [] : {}; for (const [k, x] of Object.entries(v).slice(0, 25)) o[k] = SECRET.test(k) && !/^(uid|addr)$/.test(k) ? (x ? "***" : x) : clean(x, d + 1); return o; };
  async function audit(db, me, path, info, ip){ try { await ensure(db); await db.prepare("INSERT INTO audit (uid, path, info, ip, t) VALUES (?, ?, ?, ?, ?)").bind(me.id, path, JSON.stringify(info).slice(0, 600), ip || "", now()).run(); } catch {} }
  for (const p of Object.keys(R).filter(k => k.startsWith("admin/") && !READS.has(k) && k !== "admin/errclear")){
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
  await db.batch([db.prepare("DELETE FROM errlog WHERE t < ?").bind(t - 30 * DAY), db.prepare("DELETE FROM acct_log WHERE t < ?").bind(t - 180 * DAY), db.prepare("DELETE FROM audit WHERE t < ?").bind(t - 365 * DAY)]);
}
