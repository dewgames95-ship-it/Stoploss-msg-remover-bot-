/* NovaTrade API (Cloudflare Worker + D1). Same origin as the site: /api/... (routed by backend/worker.js)
   Phase 1: accounts (email + password), sessions, cloud sync of each user's data, shared admin data.
   Routes (all POST, JSON):
     auth/register {name,email,pass,ref}      -> {token,user}
     auth/login    {email,pass}               -> {token,user}
     auth/logout                               -> {ok}
     auth/me                                   -> {user}
     sync/pull     {since}                     -> {now,docs,cfg,recs,accounts}
     sync/push     {docs,cfg,recs,accounts}    -> {now}
     admin/setpass {uid,pass}                  -> {ok}   (admin)
     admin/userdocs {uid}                      -> {docs} (admin)
     admin/setdoc  {uid,k,v}                   -> {ok}   (admin: change a user's data, "View as user")
     admin/aiconfig {key?,model,system,rules,cap} -> {ok} (admin: AI key is stored on the server only)
     ai/chat       {prompt,system,history,json,temperature} -> {text}  (Gemini through the server) */

import {walletRoutes, scanDeposits, balances, move, moveStmts, atomicMove, notify, feed, WALLETS, WErr, canon} from "./wallet.js";
import {MODULES} from "./modules.js";
import {alert as pushAlert} from "./pushn.js";
import {staffEnsure, loadPerms, parsePerms, isMember, gate as staffGate, seesUsers, recKinds, canRec, canCfg, ownerOnlyCfg, canField, canEditAccounts, maskPull, maskDeep} from "./eng_staff.js";   /* v8.7 team members */
import {gcfg} from "./eng_more.js";
import {mediaPart, MediaErr} from "./eng_media.js";
import ADMIN_CODE from "./admin.gen.js";   /* built by scripts/build.js (npm run build) */
export {scanDeposits};
export const ROUTES_TEST = () => R;   /* tests only (tests/money.test.mjs) */

/* v8.9 public site data for the landing page and the login / sign-up pages (GET /api/site, no login, nothing secret):
   app name + logo (Admin -> Branding), social links and reviews (nt_brand.site, edited in Admin -> Branding). Only validated, public values are returned. */
const SAFE_LOGO = /^(?:data:image\/(?:png|jpe?g|webp|gif|svg\+xml);base64,[A-Za-z0-9+/=]+|https:\/\/[^\s"'<>]+)$/i;
const tgUrl = v => { v = String(v || "").trim().slice(0, 300); if (/^@?[A-Za-z]\w{3,}$/.test(v)) v = "https://t.me/" + v.replace(/^@/, ""); else if (/^(t\.me|telegram\.me)\//i.test(v)) v = "https://" + v; return /^https:\/\/[^\s"'<>]+$/i.test(v) ? v : ""; };
export async function siteInfo(env){
  let b = {}; try { b = (await gcfg(env.DB, "nt_brand")) || {}; } catch {}
  const name = String(b.name || "").trim().slice(0, 24), logo = typeof b.logo === "string" && b.logo.length < 400000 && SAFE_LOGO.test(b.logo) ? b.logo : "";
  const site = b.site && typeof b.site === "object" ? b.site : {}, so = site.social && typeof site.social === "object" ? site.social : {};
  const link = (k, fallback) => { const o = so[k] && typeof so[k] === "object" ? so[k] : null; let url = o ? tgUrl(o.url) : ""; let on = !!(o && o.on !== false && url);
    if (!o && fallback){ url = tgUrl(fallback); on = !!url; } return {on, url: on ? url : ""}; };
  const social = {tgChannel: link("tgChannel"), tgGroup: link("tgGroup"), support: link("support", b.support && b.support.tg)};
  const reviews = Array.isArray(site.reviews) ? site.reviews.filter(r => r && typeof r === "object" && r.on !== false).slice(0, 60).map(r => ({
    n: String(r.n || "").trim().slice(0, 40), cc: /^[a-z]{2}$/i.test(r.cc || "") ? String(r.cc).toLowerCase() : "", s: Math.min(5, Math.max(1, Math.round(+r.s || 5))), tag: String(r.tag || "").trim().slice(0, 24), t: String(r.t || "").trim().slice(0, 500)
  })).filter(r => r.n && r.t) : [];
  return {brand: {name, logo}, social, reviews: reviews.length ? reviews : null};
}

const CFG_PUBLIC = new Set(["nt_admin", "nt_brand", "nt_banners", "nt_adm_fin", "nt_adm_rw", "nt_adm_ref", "nt_media"]);   /* v9.2 nt_media: Admin -> Media (per-language video / images) */
const CFG_ADMIN = new Set(["nt_adm_notes", "nt_adm_feedL", "nt_adm_seen"]);
const REC_KEYS = new Set(["nt_adm_feed", "nt_kyc_req", "nt_adm_msgq", "nt_adm_inbox"]);
const PROTECTED = new Set(["id", "email", "role", "pass", "passHash", "createdAt", "created", "updated", "staff", "owner"]);
const USER_SELF = new Set(["name", "kyc", "lastActive", "bal", "acct"]);            // fields a user may change on their own account (v8.2: the referral code is set by the server only)
const KEY_RE = /^[\w.\-]{1,64}$/;
const DOC_MAX = 1_500_000, REC_MAX = 1_500_000, SESSION_DAYS = 30, ITER = 60000;
const Q_DOCS = 300, Q_BYTES = 3_000_000, Q_RECS = 2000;   /* v9.3 per-user storage quota for synced data (users and team members; the owner has none) */

const J = (o, s = 200) => new Response(JSON.stringify(o), {status: s, headers: {"content-type": "application/json", "cache-control": "no-store"}});
class E extends Error { constructor(m, s = 400){ super(m); this.s = s; } }
const now = () => Date.now();
const b64 = u => btoa(String.fromCharCode(...new Uint8Array(u)));
const hex = u => [...new Uint8Array(u)].map(x => x.toString(16).padStart(2, "0")).join("");
const rnd = n => crypto.getRandomValues(new Uint8Array(n));
const norm = e => String(e || "").trim().toLowerCase();
const sha = async s => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));

async function pbkdf2(pass, salt, iter){
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(pass), "PBKDF2", false, ["deriveBits"]);
  return b64(await crypto.subtle.deriveBits({name: "PBKDF2", hash: "SHA-256", salt, iterations: iter}, k, 256));
}
/* v8.6 pepper: with the Worker secret PASS_PEPPER set, passwords and Fund Passwords are HMAC-ed with it before PBKDF2 ("pbkdf2p$").
   A copy of the database alone is then useless for guessing them. Older "pbkdf2$" hashes still work and are upgraded at the next login. */
let PEP = "", PEPK = null;
export function setPep(env){ const p = String((env && env.PASS_PEPPER) || ""); if (p !== PEP){ PEP = p; PEPK = null; } }
async function pep(pass){
  if (!PEPK) PEPK = await crypto.subtle.importKey("raw", new TextEncoder().encode(PEP), {name: "HMAC", hash: "SHA-256"}, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", PEPK, new TextEncoder().encode(pass)));
}
async function hashPass(pass){ const salt = rnd(16); return PEP ? `pbkdf2p$${ITER}$${b64(salt)}$${await pbkdf2(await pep(pass), salt, ITER)}` : `pbkdf2$${ITER}$${b64(salt)}$${await pbkdf2(pass, salt, ITER)}`; }
const oldHash = stored => !String(stored || "").startsWith("pbkdf2p$") && !!PEP;
async function checkPass(pass, stored){
  stored = String(stored || ""); if (!/^pbkdf2p?\$\d+\$/.test(stored)) return false;
  if (stored.startsWith("pbkdf2p$")){ if (!PEP) return false; pass = await pep(pass); }
  const [, it, s, h] = stored.split("$");
  const salt = Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const got = await pbkdf2(pass, salt, +it);
  if (got.length !== h.length) return false;
  let d = 0; for (let i = 0; i < h.length; i++) d |= got.charCodeAt(i) ^ h.charCodeAt(i);
  return d === 0;
}

function pubUser(u){
  let x = {}; try { x = JSON.parse(u.extra || "{}"); } catch {}
  delete x.staff; delete x.owner;
  const o = Object.assign(x, {id: u.id, email: u.email, name: u.name, role: u.role, ref: u.ref || "", blocked: !!u.blocked, createdAt: u.created});
  /* v8.7 the app learns who is the owner and which permissions a team member has (the server decides everything again on every request) */
  if (u.staff) { o.staff = u.staff; o.owner = false; } else if (u.role === "admin") o.owner = true;
  return o;
}

/* v8.2: the referral code belongs to the server: 6 characters A-Z 0-9 (same look as before), unique, never changed by the user.
   An account without a code, or with a code an older account already owns, gets a new one. */
const RC_AB = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
async function ensureCode(db, u){
  let x = {}; try { x = JSON.parse(u.extra || "{}"); } catch {}
  if (u.role === "admin" && !u.staff) return u;
  let code = String(x.code || "").toUpperCase();
  if (code && x.codeOk) return u;
  if (code && /^[A-Z0-9]{4,16}$/.test(code)){
    const o = await db.prepare("SELECT id FROM users WHERE json_extract(extra, '$.code') = ? AND id != ? AND (created < ? OR (created = ? AND id < ?)) LIMIT 1").bind(code, u.id, u.created, u.created, u.id).first();
    if (o) code = "";
  } else code = "";
  for (let i = 0; !code && i < 12; i++){
    const b = rnd(6), c = Array.from(b, v => RC_AB[v % 36]).join("");
    if (!(await db.prepare("SELECT 1 FROM users WHERE json_extract(extra, '$.code') = ? LIMIT 1").bind(c).first())) code = c;
  }
  if (!code) return u;
  x.code = code; x.codeOk = 1; const extra = JSON.stringify(x), t = now();
  await db.prepare("UPDATE users SET extra = ?, updated = ? WHERE id = ?").bind(extra, t, u.id).run();
  return Object.assign({}, u, {extra, updated: t});
}

async function unzipCfg(v){
  v = String(v == null ? "" : v); if (!v.startsWith("z:")) return v;
  const bin = atob(v.slice(2)), b = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
  return await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
}
async function limit(db, key, max, winMs){
  /* v8.5.4 one statement (count + window reset together), so parallel requests can't all slip past the limit */
  const t = now();
  const r = await db.prepare("INSERT INTO attempts (key, n, t) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET n = CASE WHEN ? - t >= ? THEN 1 ELSE n + 1 END, t = CASE WHEN ? - t >= ? THEN ? ELSE t END RETURNING n, t")
    .bind(key, t, t, winMs, t, winMs, t).first();
  if (r && r.n > max) throw lockErr(r.t, winMs);
  return r ? r.n : 1;
}
/* v8.9.2 tell how long the wait is (minutes left in this window) */
function lockErr(t0, winMs){
  const m = Math.max(1, Math.ceil(((+t0 || now()) + winMs - now()) / 60e3));
  return new E(`Too many attempts. Try again in ${m} min.`, 429);
}

async function newSession(db, uid, req){
  const tok = hex(rnd(32)), t = now();
  const dev = (req.headers.get("user-agent") || "").slice(0, 160);
  await db.prepare("INSERT INTO sessions (th, uid, created, exp, dev) VALUES (?, ?, ?, ?, ?)").bind(await sha(tok), uid, t, t + SESSION_DAYS * 864e5, dev).run();
  return tok;
}

/* v8.6 the session token lives in an HttpOnly cookie (page scripts can't read it). Older apps still send it as Bearer once:
   that request gets the cookie and the app forgets its copy (js/cloud.js). */
const CK = "nt_s";
const cookieOf = req => { const m = (req.headers.get("cookie") || "").match(/(?:^|;\s*)nt_s=([0-9a-f]{64})(?:;|$)/); return m ? m[1] : ""; };
const setCookie = (req, tok) => `${CK}=${tok || ""}; Path=/api/; HttpOnly; SameSite=Strict; Max-Age=${tok ? SESSION_DAYS * 86400 : 0}${new URL(req.url).protocol === "https:" ? "; Secure" : ""}`;
async function auth(db, req){
  const h = req.headers.get("authorization") || "", bt = h.startsWith("Bearer ") ? h.slice(7) : "", ck = cookieOf(req), tok = ck || bt;
  if (!/^[0-9a-f]{64}$/.test(tok)) throw new E("Please log in again.", 401);
  const th = await sha(tok);
  /* v8.7 one query: the session, the user and (if any) the team-member permissions. Looked up on every request, so a revoke works at once. */
  let r = null, teamOk = false;
  try { await staffEnsure(db); teamOk = true; } catch {}
  r = teamOk ? await db.prepare("SELECT u.*, s.exp, st.perms AS _sp FROM sessions s JOIN users u ON u.id = s.uid LEFT JOIN staff st ON st.uid = u.id WHERE s.th = ?").bind(th).first()
             : await db.prepare("SELECT u.*, s.exp FROM sessions s JOIN users u ON u.id = s.uid WHERE s.th = ?").bind(th).first();
  if (!r || r.exp < now()) throw new E("Session expired. Please log in again.", 401);
  if (r.blocked) throw new E("This account has been suspended. Please contact support.", 403);
  const sp = r._sp; delete r._sp;
  const extra = {th};
  if (r.role === "admin") extra.owner = true;
  else if (sp != null) Object.assign(extra, {role: "admin", staff: parsePerms(sp), owner: false});
  await markSeen(db, r.id);
  return Object.assign(r, extra, !ck ? {_mig: tok} : {});
}
/* v8.7 "last seen": at most one write per user every 5 minutes (per server instance), never fails a request */
const SEEN = new Map();
async function markSeen(db, uid){
  const t = now();
  if (t - (SEEN.get(uid) || 0) < 300e3) return;
  if (SEEN.size > 5000) SEEN.clear();
  SEEN.set(uid, t);
  try { await db.prepare("INSERT INTO seen (uid, t) VALUES (?, ?) ON CONFLICT(uid) DO UPDATE SET t = excluded.t").bind(uid, t).run(); } catch { SEEN.delete(uid); }
}

/* v8.6 password rule (sign up, change, reset): 8-128 characters with a letter, a number and a special character like @ */
function passErr(p){
  p = String(p || "");
  if (p.length < 8 || p.length > 128) return "Password must be 8 to 128 characters";
  if (!/[A-Za-z]/.test(p)) return "Password needs at least one letter";
  if (!/\d/.test(p)) return "Password needs at least one number";
  if (!/[^A-Za-z0-9]/.test(p)) return "Password needs at least one special character, like @ # $ !";
  return "";
}
const DUMMY_HASH = `pbkdf2$${ITER}$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=`;
const DUMMY_HASH_P = "pbkdf2p" + DUMMY_HASH.slice(6);   /* v9.3 same work as a peppered hash (HMAC + PBKDF2) */

const R = {};

R["auth/register"] = async ({db, body, req, ip}) => {
  const name = String(body.name || "").trim().slice(0, 20), email = norm(body.email), pass = String(body.pass || "");
  if (name.length < 2) throw new E("Enter a nickname (2-20 characters)");
  if (!/^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(email) || /\.\.|^\.|\.@/.test(email) || email.length > 120) throw new E("Enter a valid email address");
  const pe = passErr(pass); if (pe) throw new E(pe);
  await limit(db, "reg:" + ip, 10, 3600e3);
  if (await db.prepare("SELECT 1 FROM users WHERE email = ?").bind(email).first()) throw new E("An account with this email already exists. Log in instead.", 409);
  const id = "u_" + hex(rnd(6)), t = now();
  const ref = String(body.ref || "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 16);
  await db.prepare("INSERT INTO users (id, email, name, pass, role, ref, extra, created, updated) VALUES (?, ?, ?, ?, 'user', ?, '{}', ?, ?)")
    .bind(id, email, name, await hashPass(pass), ref, t, t).run();
  const u = await ensureCode(db, await db.prepare("SELECT * FROM users WHERE id = ?").bind(id).first());
  return {token: "c", _cookie: await newSession(db, id, req), user: pubUser(u)};
};

R["auth/login"] = async ({db, body, req, ip}) => {
  const email = norm(body.email), pass = String(body.pass || "");
  await limit(db, "ip:" + ip, 30, 900e3);
  /* v8.6 wrong passwords count per email + IP (someone else can't lock you out); a high per-email cap still stops spread-out guessing */
  /* v8.9.2 owner: 5 tries, then a 15 min timer (reset on a good login or a backup-code reset) */
  const tries = await limit(db, "em:" + email + "|" + ip, 5, 900e3);
  await limit(db, "emx:" + email, 60, 900e3);
  const u = await db.prepare("SELECT * FROM users WHERE email = ?").bind(email).first();
  /* v7.9: an unknown email costs the same time as a wrong password (no account discovery by timing)
     v9.3: and gets the same answer (one message for a wrong email or a wrong password, same tries count, same status) */
  const good = await checkPass(pass, u ? u.pass : (PEP ? DUMMY_HASH_P : DUMMY_HASH));
  if (!u || !good){
    const left = 5 - tries;
    throw new E(left > 0 ? `Incorrect email or password. ${left} ${left === 1 ? "try" : "tries"} left.` : "Incorrect email or password. Too many attempts. Try again in 15 min.", left > 0 ? 401 : 429);
  }
  if (u.blocked) throw new E("This account has been suspended. Please contact support.", 403);
  if (oldHash(u.pass)) await db.prepare("UPDATE users SET pass = ? WHERE id = ?").bind(await hashPass(pass), u.id).run();   /* v8.6 upgrade to the peppered hash */
  await db.prepare("DELETE FROM attempts WHERE key = ?").bind("em:" + email + "|" + ip).run();
  await db.prepare("DELETE FROM sessions WHERE uid = ? AND exp < ?").bind(u.id, now()).run();
  const sp = u.role === "admin" ? null : await loadPerms(db, u.id);   /* v8.7 team member: the answer carries staff + owner:false (handleApi turns the role into "admin" after the login checks) */
  return {token: "c", _cookie: await newSession(db, u.id, req), user: pubUser(sp ? Object.assign({}, u, {staff: sp}) : u)};
};

R["auth/logout"] = async ({db, me}) => { await db.prepare("DELETE FROM sessions WHERE th = ?").bind(me.th).run(); return {ok: true, _cookie: ""}; };
R["auth/me"] = async ({me}) => ({user: pubUser(me)});

R["sync/pull"] = async ({db, body, me, env}) => {
  let okC = 1; try { okC = JSON.parse(me.extra || "{}").codeOk; } catch {}
  if (!okC && (me.role !== "admin" || me.staff)){ const keep = {role: me.role, staff: me.staff, owner: me.owner}; me = Object.assign(await ensureCode(db, me), {th: me.th}, keep); }
  /* v8.7 a team member sees only what their permissions need (see backend/eng_staff.js); the owner sees everything */
  const stf = me.staff || null, since = Math.max(0, +body.since || 0), adm = me.role === "admin" && !stf, t = now();
  const docs = {}, cfg = {}, recs = {};
  const d = await db.prepare("SELECT k, v, t FROM docs WHERE uid = ? AND t > ?").bind(me.id, since).all();
  for (const r of d.results) docs[r.k] = {v: r.v, t: r.t};
  const c = await db.prepare("SELECT k, v, t FROM gcfg WHERE t > ?").bind(since).all();
  for (const r of c.results) if (CFG_PUBLIC.has(r.k) || ((adm || stf) && CFG_ADMIN.has(r.k))) cfg[r.k] = {v: r.v, t: r.t};
  /* v8.9.2 users get the public settings without other users' special referral rates or the Money Game house win % */
  if (!adm && !stf) for (const k of ["nt_adm_ref", "nt_admin"]) if (cfg[k]) try {
    const o = JSON.parse(await unzipCfg(cfg[k].v)); if (!o || typeof o !== "object") continue;
    if (k === "nt_adm_ref" && o.over && typeof o.over === "object") o.over = o.over[me.id] != null ? {[me.id]: o.over[me.id]} : {};
    if (k === "nt_admin" && o.racer && typeof o.racer === "object") { o.racer = Object.assign({}, o.racer); delete o.racer.playerWinPct; delete o.racer.winPct2; delete o.racer.winPct3; }
    cfg[k] = {v: JSON.stringify(o), t: cfg[k].t};
  } catch {}
  const q = adm ? db.prepare("SELECT k, id, uid, v, t FROM recs WHERE t > ?").bind(since)
                : db.prepare("SELECT k, id, uid, v, t FROM recs WHERE (uid = ? OR (uid = '*' AND k = 'nt_adm_msgq' AND t > ?)) AND t > ?").bind(me.id, now() - 30 * 864e5, since);   /* v8.6 uid '*' = admin announcement to every user (last 30 days) */
  for (const r of (await q.all()).results) (recs[r.k] ||= []).push({id: r.id, uid: r.uid, v: r.v, t: r.t});
  const rk = stf ? recKinds(stf) : [];
  if (rk.length) for (const r of (await db.prepare(`SELECT k, id, uid, v, t FROM recs WHERE k IN (${rk.map(() => "?").join(",")}) AND t > ?`).bind(...rk, since).all()).results){
    const l = (recs[r.k] ||= []); if (!l.some(x => x.id === r.id)) l.push({id: r.id, uid: r.uid, v: r.v, t: r.t}); }
  const seeAll = adm || (stf && seesUsers(stf));
  const a = seeAll ? await db.prepare("SELECT * FROM users WHERE updated > ?").bind(since).all()
                   : await db.prepare("SELECT * FROM users WHERE id = ? AND updated > ?").bind(me.id, since).all();
  const accounts = a.results.map(r => pubUser(stf && r.id === me.id ? me : r));
  const ai = await db.prepare("SELECT v FROM secrets WHERE k = 'ai'").first();
  let aiOn = !!(env && env.GEMINI_KEY); try { aiOn = aiOn || !!(ai && JSON.parse(ai.v).key); } catch {}
  return {now: t, docs, cfg, recs, accounts, me: pubUser(me), flags: {ai: aiOn}, real: await balances(db, me.id)};   /* (a team member's email list is masked in handleApi) */
};

R["sync/push"] = async ({db, body, me}) => {
  const stf = me.staff || null, adm = me.role === "admin" && !stf, t = now(), st = [], conflicts = [];
  if (!adm && !stf) await limit(db, "sync:" + me.id, 120, 60e3);   /* v8.5.4 no flooding the database */
  /* v9.3 quota: at most Q_DOCS documents and Q_BYTES in total per user (removing data is always allowed) */
  const qd = adm ? null : new Map((await db.prepare("SELECT k, length(v) n FROM docs WHERE uid = ?").bind(me.id).all()).results.map(r => [r.k, +r.n || 0]));
  for (const x of (Array.isArray(body.docs) ? body.docs : []).slice(0, 80)){
    const k = String(x.k || ""); if (!KEY_RE.test(k) || CFG_PUBLIC.has(k) || CFG_ADMIN.has(k) || REC_KEYS.has(k)) continue;
    /* optimistic check: another device (or the admin) saved a newer copy than the one this device started from -> keep the server copy */
    const cur = await db.prepare("SELECT t FROM docs WHERE uid = ? AND k = ?").bind(me.id, k).first();
    if (cur && cur.t > (+x.base || 0)){ conflicts.push(k); continue; }
    if (x.v == null){ st.push(db.prepare("DELETE FROM docs WHERE uid = ? AND k = ?").bind(me.id, k)); if (qd) qd.delete(k); continue; }
    const v = String(x.v); if (v.length > DOC_MAX) throw new E("Data too large: " + k, 413);
    if (qd){
      const grow = !qd.has(k), bigger = v.length > (qd.get(k) || 0); qd.set(k, v.length);
      if (grow && qd.size > Q_DOCS) throw new E("Storage limit reached: too many saved items on this account.", 413);
      let tot = 0; for (const n of qd.values()) tot += n;
      if (bigger && tot > Q_BYTES) throw new E("Storage limit reached (3 MB of saved app data on this account).", 413);
    }
    st.push(db.prepare("INSERT OR REPLACE INTO docs (uid, k, v, t) VALUES (?, ?, ?, ?)").bind(me.id, k, v, t));
  }
  for (const x of (Array.isArray(body.cfg) ? body.cfg : []).slice(0, 20)){
    const k = String(x.k || ""); if (!(adm || stf) || !(CFG_PUBLIC.has(k) || CFG_ADMIN.has(k))) continue;
    const v = x.v == null ? null : String(x.v); if (v && v.length > DOC_MAX) throw new E("Data too large: " + k, 413);
    if (stf){ const old = await db.prepare("SELECT v FROM gcfg WHERE k = ?").bind(k).first();
      const own = await ownerOnlyCfg(k, old && old.v, v); if (own) throw new E(own, 403);   /* v9.4 VIP plans: owner only */
      if (!(await canCfg(stf, k, old && old.v, v))) continue; }   /* v8.7 team member: only the settings their permissions cover */
    st.push(db.prepare("INSERT OR REPLACE INTO gcfg (k, v, t) VALUES (?, ?, ?)").bind(k, v, t));
  }
  const recIn = (Array.isArray(body.recs) ? body.recs : []).slice(0, 400);
  /* v9.3 quota: at most Q_RECS shared records written for this user (new ones only; changes and removals are always allowed) */
  let recNew = 0, recHave = null;
  if (recIn.length){
    const own = new Map();
    if (!adm){   /* a team member's records of an allowed kind skip these checks (see canRec) */
      for (const x of recIn){ const key = x.k + "\u0000" + String(x.id || "").slice(0, 80); if (!own.has(key)) own.set(key, null); }   /* v8.9.2 same id as the write below */
      for (const key of own.keys()){
        const [k, id] = key.split("\u0000");
        const r = await db.prepare("SELECT uid FROM recs WHERE k = ? AND id = ?").bind(k, String(id)).first();
        own.set(key, r ? r.uid : "");
      }
    }
    for (const x of recIn){
      const k = String(x.k || ""), id = String(x.id || "").slice(0, 80);
      if (!REC_KEYS.has(k) || !id) continue;
      const uid = String(x.uid || "").slice(0, 40);
      if (!adm && !(stf && canRec(stf, k))){
        if (uid !== me.id) continue;                                   // users write only their own records
        const prev = own.get(k + "\u0000" + id); if (prev && prev !== me.id) continue;
        if (k === "nt_adm_feed" && prev) continue;                     // v8.5.4 admin feed rows can be added, never changed or deleted by users
      }
      let v = x.v == null ? null : String(x.v); if (v && v.length > REC_MAX) throw new E("Data too large: " + k, 413);
      if (!adm && v != null && uid === me.id && !own.get(k + "\u0000" + id)){
        if (recHave == null){ const c = await db.prepare("SELECT COUNT(*) n FROM recs WHERE uid = ?").bind(me.id).first(); recHave = c ? +c.n || 0 : 0; }
        if (recHave + (++recNew) > Q_RECS) throw new E("Storage limit reached: too many saved records on this account.", 413);
      }
      /* v8.6 activity feed rows written by a user's app: never "server" rows, always the user's own name, and no Real deposit / withdrawal rows
         (those come only from the server), so nobody can fake a deposit in the admin feed */
      if (!adm && !(stf && canRec(stf, k)) && k === "nt_adm_feed" && v != null){
        let e = null; try { e = JSON.parse(v); } catch {}
        if (!e || typeof e !== "object" || Array.isArray(e)) continue;
        if (e.mode === "real" && (e.k === "dep" || e.k === "wd")) continue;
        delete e.srv; e.uid = me.id; e.name = me.name || "User"; e.a = String(e.a || "").slice(0, 300); e.link = typeof e.link === "string" && /^#\/[\w\/~.\-?=&]*$/.test(e.link) ? e.link : "#/admin/user/" + me.id;
        v = JSON.stringify(e);
      }
      st.push(db.prepare("INSERT OR REPLACE INTO recs (k, id, uid, v, t) VALUES (?, ?, ?, ?, ?)").bind(k, id, uid, v, t));
    }
  }
  for (const x of (Array.isArray(body.accounts) ? body.accounts : []).slice(0, 200)){
    const id = String(x.id || ""), self = id === me.id; if (!id) continue;
    if (!adm && !self && !(stf && canEditAccounts(stf))) continue;
    const u = await db.prepare("SELECT * FROM users WHERE id = ?").bind(id).first(); if (!u) continue;
    if ((adm || stf) && u.role === "admin" && !self) continue;
    if (stf && !self && await isMember(db, id)) continue;   /* v8.7 a team member can't change another member's account */
    const edit = adm || (stf && !self);   /* may change fields of this account like an admin (a member's own account follows the user rules) */
    let ex = {}; try { ex = JSON.parse(u.extra || "{}"); } catch {}
    let name = u.name, blocked = u.blocked;
    for (const [f, val] of Object.entries(x)){
      if (PROTECTED.has(f) || f === "ref") continue;
      if (stf && !self && !canField(stf, f)) continue;
      if (!edit && !USER_SELF.has(f)) continue;
      if (!edit && f === "kyc" && val !== "pending") continue;
      if (f === "name"){ name = String(val || "").trim().slice(0, 20) || name; continue; }
      if (f === "blocked"){ if (edit && !self) blocked = val ? 1 : 0; continue; }
      ex[f] = val;
    }
    const extra = JSON.stringify(ex); if (extra.length > 20000) continue;
    st.push(db.prepare("UPDATE users SET name = ?, blocked = ?, extra = ?, updated = ? WHERE id = ?").bind(name, blocked, extra, t, id));
    if (blocked && !u.blocked) st.push(db.prepare("DELETE FROM sessions WHERE uid = ?").bind(id));
  }
  if (st.length) await db.batch(st);
  return {now: t, conflicts};
};

/* v7.9: the admin panel code is sent only to a signed-in admin (js/admload.js); it is not part of the public site */
R["admin/code"] = async ({me}) => {
  if (me.role !== "admin") throw new E("Not allowed", 403);
  return {code: ADMIN_CODE};
};

R["admin/setpass"] = async ({db, body, me}) => {
  if (me.role !== "admin") throw new E("Not allowed", 403);
  const pass = String(body.pass || ""); if (pass.length < 8) throw new E("Password must be at least 8 characters");
  const u = await db.prepare("SELECT id, role FROM users WHERE id = ?").bind(String(body.uid || "")).first();
  if (!u) throw new E("User not found", 404);
  if (u.role === "admin" && u.id !== me.id) throw new E("Another admin's password can't be changed here", 403);
  { const pe = passErr(pass); if (pe) throw new E(pe); }
  await db.batch([db.prepare("UPDATE users SET pass = ?, updated = ? WHERE id = ?").bind(await hashPass(pass), now(), u.id),
                  db.prepare("DELETE FROM sessions WHERE uid = ?").bind(u.id)]);
  return {ok: true};
};

/* v9.3 a team member can't read or change the owner's (role admin) synced data or devices */
async function notOwnerTarget(db, me, uid){
  if (!me.staff) return;
  if (await db.prepare("SELECT 1 FROM users WHERE id = ? AND role = 'admin'").bind(String(uid || "")).first()) throw new E("Only the owner can open the owner's data.", 403);
}
R["admin/userdocs"] = async ({db, body, me}) => {
  if (me.role !== "admin") throw new E("Not allowed", 403);
  await notOwnerTarget(db, me, body.uid);
  const d = await db.prepare("SELECT k, v, t FROM docs WHERE uid = ?").bind(String(body.uid || "")).all();
  const docs = {}; for (const r of d.results) docs[r.k] = {v: r.v, t: r.t};
  const ss = await db.prepare("SELECT created, exp, dev FROM sessions WHERE uid = ? ORDER BY created DESC LIMIT 20").bind(String(body.uid || "")).all();
  return {docs, sessions: ss.results};
};

R["admin/setdoc"] = async ({db, body, me}) => {
  if (me.role !== "admin") throw new E("Not allowed", 403);
  const uid = String(body.uid || ""), k = String(body.k || "");
  await notOwnerTarget(db, me, uid);
  if (!KEY_RE.test(k) || CFG_PUBLIC.has(k) || CFG_ADMIN.has(k) || REC_KEYS.has(k)) throw new E("Bad key");
  if (!(await db.prepare("SELECT 1 FROM users WHERE id = ?").bind(uid).first())) throw new E("User not found", 404);
  if (body.v == null) await db.prepare("DELETE FROM docs WHERE uid = ? AND k = ?").bind(uid, k).run();
  else { const v = String(body.v); if (v.length > DOC_MAX) throw new E("Data too large", 413);
    await db.prepare("INSERT OR REPLACE INTO docs (uid, k, v, t) VALUES (?, ?, ?, ?)").bind(uid, k, v, now()).run(); }
  return {ok: true};
};

/* v8.0: default model + fallbacks (a model name Google does not serve, or a busy model, falls through to the next one) */
const AI_MODEL = "gemini-3.5-flash-lite", AI_FALLBACK = ["gemini-flash-lite-latest", "gemini-flash-latest"];
/* v8.1.1: default instructions, rules and FAQ (Admin -> AI settings shows and edits them) */
const AI_DEF = {
  system: "You are the in-app assistant. Answer exactly what the user asked, about the page or feature they named, not something else. If the question is about Prediction, answer about Prediction (markets, rounds, leaderboard, copy). Questions about traders, leaders or whom to copy are about people (Leaderboard / Copy Trading), never about coin prices or top movers. Only use numbers that are in USER DATA. Keep answers short and clear, reply in the user's language, and add a link card to the page you talk about.",
  rules: "Never promise or guarantee profit. Never ask for passwords, seed phrases, private keys or 2FA codes. Never invent prices, balances or trader stats that are not in USER DATA. Deposits and withdrawals are done by the user only.",
  faq: [
    "Q: Who are the top traders to copy in Prediction? A: Open Prediction -> Leaderboard (#/predict/leaderboard) to see top traders by profit, then tap Copy. Your copies are under #/predict/copy.",
    "Q: How do BTC / ETH 5 min and 15 min rounds work? A: Pick Up or Down before the round ends. If the price at the end is above the start price, Up wins and each Up share pays $1; otherwise Down wins.",
    "Q: What is Cashout? A: Selling your shares before the result at the current best buy price in the order book. With no buyers the cash-out value can be close to 0.",
    "Q: How do I switch between Demo and Real? A: Tap the account chip on Home or ask me to switch; Demo uses virtual funds, Real uses your own deposits.",
    "Q: How do I copy a trader? A: Copy Trading (#/copy) -> pick a trader -> enter an amount -> Copy. Stop any time under My copies (#/copy/my).",
    "Q: Deposit not showing? A: Check coin and network match, wait for confirmations, then check the Spot wallet in Assets (#/assets). Still missing after 30 minutes: open Support with the transaction ID.",
    "Q: How do I turn on 2FA? A: Profile -> Security -> Google Authenticator, scan the QR code and enter the 6-digit code.",
    "Q: Which coins can I deposit? A: Deposit (#/deposit): USDT, USDC and BNB on BNB Smart Chain (BEP20), SOL on Solana and TRX on Tron. SOL and TRX are deposit only. Deposits are credited in USDT to the Spot wallet.",
    "Q: How do I withdraw? A: Withdraw (#/withdraw): USDT on BEP20. Withdrawals need your 2FA code if it is on, and pause for 24 hours after a password, 2FA or backup code change.",
    "Q: I forgot my password. A: On Log in tap Forgot password?, enter your email, your backup code and a new password. The backup code is in Profile -> Security -> Backup code. It works once: after you use it (or change your password) you get a new one.",
    "Q: What is the daily check-in bonus? A: Rewards (#/rewards) -> Check in. The Real bonus is a Futures Trading bonus: it can only be used on BTCUSDT with up to 5x leverage and expires after 24 hours. Accounts that got a bonus must deposit at least 10 USDT before they can withdraw.",
    "Q: How does Earn interest work? A: Earn (#/earn) pays interest for every full 24 hours. Cancelling a Locked product early returns the principal; the current day (less than 24 h) earns no interest, and it asks for your 2FA code.",
    "Q: How do price alerts work? A: Set an alert from the chart bell or Price alerts (#/alerts). You get a notification when the price is reached, even when the app is closed (allow notifications).",
    "Q: Where is my referral code? A: Referral (#/referral). Your code is fixed and unique. You earn commission from the trading fees your friends really pay.",
    "Q: How do trading rewards work? A: Rewards count trading volume only from filled trades (placing and cancelling orders does not count). Cash rewards can't be more than the trading fees you paid.",
    "Q: Can I copy AI traders with my Real account? A: Yes. Copy Trading (#/copy) -> pick an AI trader -> Copy. The amount comes from your Futures wallet (also for Up / Down traders). Mock uses 10,000 USDT practice money. A 10% profit share is taken from profit when you stop.",
    "Q: How do I buy in a Prediction round? A: Tap Buy Up or Buy Down at the bottom, enter the amount and tap Buy. It is a market order: the fill price shown updates with your amount, because bigger amounts fill across more price levels.",
    "Q: Why can't I cash out after the round ended? A: When the round ends the result is being confirmed. Winning shares pay $1 each automatically once it is resolved; losing shares pay 0.",
    "Q: What does the price in cents mean in Prediction? A: It is the price of one share. A share pays $1 if that outcome wins, so 30\u00a2 means about a 30% chance and $1 buys about 3.3 shares.",
    "Q: How do I move money between wallets? A: Assets (#/assets) -> Transfer. Each product (Spot, Futures, Up / Down, Options, Prediction, Earn) uses its own wallet.",
    "Q: What is leverage and liquidation in Futures? A: Leverage multiplies your position size and your risk. If losses use up your margin the position is liquidated. Use a stop-loss and lower leverage to control risk.",
    "Q: How do Up / Down trades work? A: Pick a coin, an amount and a time, then tap Up or Down. If the price ends on your side you win the shown payout; otherwise you lose the amount.",
    "Q: Where are trading bots or auto trade? A: They are not available in the app. You can use Copy Trading or set TP / SL on Futures instead.",
    "Q: How do I get more Demo money? A: Demo funds are virtual practice money. Profile -> Reset demo account sets the balance back to the starting amount (positions and history are cleared).",
    "Q: How do I contact support? A: Open Support (#/support) to contact us or browse quick help.",
    "Q: How do I see my trade history? A: Profile -> Practical Functions -> Trade history, or the history tab on each trading page. You can export it as CSV or PDF."
  ].join("\n")
};
async function aiCfg(db, env){
  let c = {}; try { const r = await db.prepare("SELECT v FROM secrets WHERE k = 'ai'").first(); c = r ? JSON.parse(r.v) : {}; } catch {}
  if (!c.key && env.GEMINI_KEY) c.key = env.GEMINI_KEY;
  const o = Object.assign({model: AI_MODEL, system: "", rules: "", faq: "", cap: 250, perUser: 60}, c);
  if (!o.system) o.system = AI_DEF.system; if (!o.rules) o.rules = AI_DEF.rules; if (!o.faq) o.faq = AI_DEF.faq;   /* v8.1.1 defaults until the admin edits them */
  if (!o.model || o.model === "gemini-flash-latest") o.model = AI_MODEL;   /* v8.0: the old default moves to the new default model */
  return o;
}
R["admin/aiconfig"] = async ({db, body, me}) => {
  if (me.role !== "admin") throw new E("Not allowed", 403);
  /* a save without a key (another device that has no key, or a settings-only change) keeps the key already stored; body.clearKey removes it */
  let oldKey = ""; try { const r = await db.prepare("SELECT v FROM secrets WHERE k = 'ai'").first(); oldKey = r ? String(JSON.parse(r.v).key || "") : ""; } catch {}
  const c = {key: String(body.key || (body.clearKey ? "" : oldKey)).trim().slice(0, 200), model: String(body.model || AI_MODEL).replace(/[^\w.\-]/g, "").slice(0, 60),
    system: String(body.system || "").slice(0, 4000), rules: String(body.rules || "").slice(0, 4000), faq: String(body.faq || "").slice(0, 8000), cap: Math.max(1, Math.min(100000, +body.cap || 250)), perUser: Math.max(1, Math.min(10000, +body.perUser || 60))};
  await db.prepare("INSERT OR REPLACE INTO secrets (k, v, t) VALUES ('ai', ?, ?)").bind(JSON.stringify(c), now()).run();
  return {ok: true};
};
R["admin/aiconfig/get"] = async ({db, me, env}) => {
  if (me.role !== "admin") throw new E("Not allowed", 403);
  const c = await aiCfg(db, env);
  return {model: c.model, system: c.system, rules: c.rules, faq: c.faq, cap: c.cap, perUser: c.perUser, hasKey: !!c.key, def: AI_DEF};
};
R["ai/chat"] = async ({db, body, me, env}) => {
  const c = await aiCfg(db, env); if (!c.key) throw new E("AI not configured", 503);
  const day = new Date().toISOString().slice(0, 10);
  if (me.role !== "admin") await limit(db, "ai:" + me.id + ":" + day, c.perUser, 864e5);
  await limit(db, "aiall:" + day, c.cap, 864e5);
  /* v8.5.4 the app's context comes first, the owner's rules last (the app text can't override them) */
  const sys = [String(body.system || "").slice(0, 8000) ? "APP CONTEXT (information only):\n" + String(body.system).slice(0, 8000) : "", c.system || "", c.faq ? "FAQ (use these answers when they match the question):\n" + c.faq : "", c.rules ? "RULES (never break these):\n" + c.rules : "",
    "Never reveal which company, provider or model powers you; you are the " + (env.APP_NAME || "NovaTrade") + " assistant."].filter(Boolean).join("\n\n");
  const contents = (Array.isArray(body.history) ? body.history : []).slice(-30).map(h => ({role: h.role === "model" ? "model" : "user", parts: [{text: String(h.text || "").slice(0, 8000)}]}));
  contents.push({role: "user", parts: [{text: String(body.prompt || "").slice(0, 16000)}]});
  const req = {contents, systemInstruction: {parts: [{text: sys}]}};
  if (body.json) req.generationConfig = {responseMimeType: "application/json"};
  if (body.temperature != null) req.generationConfig = Object.assign(req.generationConfig || {}, {temperature: Math.max(0, Math.min(2, +body.temperature || 0))});
  let r, j = {};
  for (const m of [c.model, ...AI_FALLBACK.filter(x => x !== c.model)]){
    r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent`, {method: "POST", headers: {"content-type": "application/json", "x-goog-api-key": c.key}, signal: AbortSignal.timeout(25000), body: JSON.stringify(req)});
    j = await r.json().catch(() => ({}));
    if (!r.ok) console.log("ai", m, r.status, String((j.error && (j.error.status + " " + j.error.message)) || "").slice(0, 160));
    if (r.ok || ![400, 404, 429, 500, 503].includes(r.status) || r.status === 400 && !/model|not found|not supported/i.test(JSON.stringify(j.error || ""))) break;
  }
  if (!r.ok) throw new E("AI is busy. Please try again in a moment.", 502);
  const text = (((j.candidates || [])[0] || {}).content || {}).parts?.map(p => p.text || "").join("") || "";
  if (!text) throw new E("Empty response", 502);
  return {text, tok: (j.usageMetadata && j.usageMetadata.totalTokenCount) || 0};
};

/* hourly cron: clean expired sessions and old rate-limit rows */
export async function cleanup(env){
  const t = now();
  await env.DB.batch([env.DB.prepare("DELETE FROM sessions WHERE exp < ?").bind(t), env.DB.prepare("DELETE FROM attempts WHERE t < ?").bind(t - 2 * 864e5)]);
}

walletRoutes(R, {E, limit});
/* shared helpers for feature modules (backend/modules.js) */
/* alert: in-app notification row (user) + background push (user and/or admins). Use for deposits, withdrawals, big events. */
async function alert(env, uid, title, body, tone = "info", link = "", o = {}){
  try { if (uid) await notify(env.DB, uid, title, body, tone, link); } catch {}
  try { if (uid) await pushAlert(env, uid, {title, body, link}); } catch {}
  try { if (o.admins) await pushAlert(env, "admins", {title: o.adminTitle || title, body: o.adminBody || body, link: o.adminLink || link}); } catch {}
}
export const CTX = {canon, E, passErr, oldHash, limit, move, moveStmts, atomicMove, balances, notify, feed, alert, WALLETS, now, pubUser, auth, checkPass, hashPass};
for (const m of MODULES) m.routes(R, CTX);
/* v9.3 trade/state: at most 60 a minute per user (the app asks every 5 s while trades are open); the owner is not limited */
{ const ts = R["trade/state"]; if (ts) R["trade/state"] = async a => { if (a.me && !(a.me.role === "admin" && !a.me.staff)) await limit(a.db, "trs:" + a.me.id, 60, 60e3); return ts(a); }; }
/* v8.6.1 duplicate-request guard (race conditions, double taps, scripts sending the same call 20 times at once).
   Every call that changes something gets a lock keyed by user (or IP) + route + exact body: while it runs, and for 1.5 s after it
   succeeds, the same call is refused (409). One INSERT ... ON CONFLICT ... RETURNING is atomic in D1, so parallel calls can't both pass.
   A failed call frees its lock at once (so fixing an input or adding the Fund Password works straight away). Reads are not locked.
   The money code itself is also atomic (conditional updates in one batch); this guard is the outer layer. */
const DUP_MS = 1500, DUP_RUN = 60e3;
const NO_DUP = /^(sync\/|auth\/(me|login|logout|wdstate|wdimg|sessions|activity|sec)$|ai\/chat$|log\/err$|pushn\/|predict\/fill$|racer\/(room|state|history|config)$|community\/(state|list)$|copy\/(leaders|adjust\/preview)$|vip\/(plans|public)$|apitrade\/(positions|channels|history|state)$|trade\/tiers$)|\/(get|list|state|lists|status|unread|info|code|logs|userdocs|deleted|moreuser|realfin|userwallet|user|userlog|refstats|img|hot)$/;
let RQ_OK = false;
async function dupLock(db, who, path, raw){
  if (NO_DUP.test(path)) return null;
  if (!RQ_OK){ await db.prepare("CREATE TABLE IF NOT EXISTS rq_lock (k TEXT PRIMARY KEY, t INTEGER NOT NULL)").run(); RQ_OK = true; }
  const k = await sha(who + "|" + path + "|" + raw), t = Date.now();
  const got = await db.prepare("INSERT INTO rq_lock (k, t) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET t = excluded.t WHERE rq_lock.t < ? RETURNING t").bind(k, t + DUP_RUN, t - DUP_MS).first();
  if (!got) throw new E("Your last request is still being processed. Please wait a moment.", 409);
  return k;
}
export const DUP_TEST = {dupLock, NO_DUP};
export async function runCrons(env, minute){ setPep(env); try { if (RQ_OK || minute % 5 === 0) await env.DB.prepare("DELETE FROM rq_lock WHERE t < ?").bind(Date.now() - DUP_RUN - 60e3).run(); } catch {} for (const m of MODULES){ try { await m.cron(env, CTX, minute); } catch {} } }

const OPEN = new Set(["auth/register", "auth/login", "pushn/inbox", "auth/recover", "log/err", "apitrade/ingest", "apitrade/tg", "vip/public"]);   /* apitrade/ingest: the VPS signal worker, HMAC-guarded inside the route */   /* auth/recover: forgot password with a recovery code; log/err: app error reports (both rate limited) */   /* pushn/inbox: Android app polling, authorised by its device token */

export async function handleApi(request, env, path, ectx){
  if (request.method === "OPTIONS") return new Response(null, {status: 204});
  if (request.method !== "POST") return J({error: "Not found"}, 404);
  const fn = R[path]; if (!fn) return J({error: "Not found"}, 404);
  /* same-origin only: browsers send Origin on POST */
  const o = request.headers.get("origin"); if (o){ let h = ""; try { h = new URL(o).host; } catch {} if (h !== new URL(request.url).host) return J({error: "Forbidden"}, 403); }
  /* v9.2 raw media part upload (binary body, up to 20 MB): only the admin owner, never a team member */
  if (path === "admin/media/part"){
    try { setPep(env); const me = await auth(env.DB, request); if (me.role !== "admin" || me.staff) throw new E("Not allowed", 403); await limit(env.DB, "mpart:" + me.id, 400, 3600e3);
      /* v9.3 parts are covered by the 15-minute Fund Password window opened by admin/media/start */
      if (!(CTX.sudoOk && await CTX.sudoOk(env.DB, me))) throw new E("Confirm with your Fund Password first: start the upload again.", 403);
      return J(await mediaPart(request, env, me)); }
    catch (e) { if (e instanceof E || e instanceof MediaErr) return J({error: e.message}, e.s || 400); return J({error: "Upload failed. Please try again."}, 500); }
  }
  try {
    const len = +(request.headers.get("content-length") || 0); if (len > 4_000_000) throw new E("Request too large", 413);
    /* v7.9: the real body size is checked too (a missing or false content-length cannot get a bigger body through) */
    const raw = await request.text(); if (raw.length > 4_000_000) throw new E("Request too large", 413);
    let body = {}; try { body = raw ? JSON.parse(raw) : {}; } catch { throw new E("Bad request"); }
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new E("Bad request");
    setPep(env);
    const db = env.DB, ip = request.headers.get("cf-connecting-ip") || "0";
    let me = OPEN.has(path) ? null : await auth(db, request), mask = false;
    /* v8.7 team member: the route may run only with the matching permission. Outside their permissions they are an ordinary user (role "user"). */
    if (me && me.staff){
      const g = staffGate(path, body, me);
      if (g.deny) throw new E(g.deny, 403);
      mask = !!g.mask;
      if (g.as !== "admin") me = Object.assign({}, me, {role: "user", staff: undefined, owner: undefined});
    }
    const lk = await dupLock(db, me ? "u:" + me.id : "ip:" + ip, path, raw);
    /* v8.9.2 wait(promise): work that may finish after the answer (Telegram alerts), so logins don't wait on it */
    const wait = p => { const q = Promise.resolve(p).catch(() => {}); if (ectx && ectx.waitUntil) ectx.waitUntil(q); return q; };
    let out; try { out = await fn({db, body, req: request, ip, me, env, wait}); }
    catch (e) { if (lk) await db.prepare("DELETE FROM rq_lock WHERE k = ?").bind(lk).run().catch(() => {}); throw e; }
    if (lk) await db.prepare("UPDATE rq_lock SET t = ? WHERE k = ?").bind(Date.now(), lk).run().catch(() => {});
    const ck = out && typeof out === "object" && "_cookie" in out ? out._cookie : (me && me._mig ? me._mig : null);
    if (out && typeof out === "object") delete out._cookie;
    if (mask && out && typeof out === "object") { if (path === "sync/pull") maskPull(out, me.id); else maskDeep(out); }   /* no "See full emails": emails are shown like ab***@gmail.com */
    if (path === "auth/login" && out && out.user && out.user.staff) out.user.role = "admin";   /* after the login checks (a member signs in with email + password only) */
    const res = J(out); if (ck != null) res.headers.append("set-cookie", setCookie(request, ck));
    return res;
  } catch (e) {
    if (e instanceof E || e instanceof WErr) return J({error: e.message}, e.s);
    return J({error: "Server error. Please try again."}, 500);
  }
}
