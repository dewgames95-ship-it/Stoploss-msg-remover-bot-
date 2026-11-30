/* NovaTrade API (Cloudflare Pages Functions + D1). Same origin as the site: /api/...
   Phase 1: accounts (email + password), sessions, cloud sync of each user's data, shared admin data.
   Routes (all POST, JSON):
     auth/register {name,email,pass,ref}      -> {token,user}
     auth/login    {email,pass}               -> {token,user}
     auth/logout                               -> {ok}
     auth/me                                   -> {user}
     sync/pull     {since}                     -> {now,docs,cfg,recs,accounts}
     sync/push     {docs,cfg,recs,accounts}    -> {now}
     admin/setpass {uid,pass}                  -> {ok}   (admin)
     admin/userdocs {uid}                      -> {docs} (admin) */

const CFG_PUBLIC = new Set(["nt_admin", "nt_brand", "nt_banners", "nt_adm_fin", "nt_adm_rw", "nt_adm_ref"]);
const CFG_ADMIN = new Set(["nt_adm_notes", "nt_adm_feedL", "nt_adm_seen"]);
const REC_KEYS = new Set(["nt_adm_feed", "nt_kyc_req", "nt_adm_msgq", "nt_adm_inbox"]);
const PROTECTED = new Set(["id", "email", "role", "pass", "passHash", "createdAt", "created", "updated"]);
const USER_SELF = new Set(["name", "code", "kyc"]);            // fields a user may change on their own account
const KEY_RE = /^[\w.\-]{1,64}$/;
const DOC_MAX = 1_500_000, REC_MAX = 1_500_000, SESSION_DAYS = 30, ITER = 60000;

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
async function hashPass(pass){ const salt = rnd(16); return `pbkdf2$${ITER}$${b64(salt)}$${await pbkdf2(pass, salt, ITER)}`; }
async function checkPass(pass, stored){
  const [, it, s, h] = String(stored).split("$");
  const salt = Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const got = await pbkdf2(pass, salt, +it);
  if (got.length !== h.length) return false;
  let d = 0; for (let i = 0; i < h.length; i++) d |= got.charCodeAt(i) ^ h.charCodeAt(i);
  return d === 0;
}

function pubUser(u){
  let x = {}; try { x = JSON.parse(u.extra || "{}"); } catch {}
  return Object.assign(x, {id: u.id, email: u.email, name: u.name, role: u.role, ref: u.ref || "", blocked: !!u.blocked, createdAt: u.created});
}

async function limit(db, key, max, winMs){
  const r = await db.prepare("SELECT n, t FROM attempts WHERE key = ?").bind(key).first();
  const t = now();
  if (r && t - r.t < winMs && r.n >= max) throw new E("Too many attempts. Please wait a few minutes and try again.", 429);
  if (!r || t - r.t >= winMs) await db.prepare("INSERT OR REPLACE INTO attempts (key, n, t) VALUES (?, 1, ?)").bind(key, t).run();
  else await db.prepare("UPDATE attempts SET n = n + 1 WHERE key = ?").bind(key).run();
}

async function newSession(db, uid, req){
  const tok = hex(rnd(32)), t = now();
  const dev = (req.headers.get("user-agent") || "").slice(0, 160);
  await db.prepare("INSERT INTO sessions (th, uid, created, exp, dev) VALUES (?, ?, ?, ?, ?)").bind(await sha(tok), uid, t, t + SESSION_DAYS * 864e5, dev).run();
  return tok;
}

async function auth(db, req){
  const h = req.headers.get("authorization") || "", tok = h.startsWith("Bearer ") ? h.slice(7) : "";
  if (!/^[0-9a-f]{64}$/.test(tok)) throw new E("Please log in again.", 401);
  const th = await sha(tok);
  const r = await db.prepare("SELECT u.*, s.exp FROM sessions s JOIN users u ON u.id = s.uid WHERE s.th = ?").bind(th).first();
  if (!r || r.exp < now()) throw new E("Session expired. Please log in again.", 401);
  if (r.blocked) throw new E("This account has been suspended. Please contact support.", 403);
  return Object.assign(r, {th});
}

const R = {};

R["auth/register"] = async ({db, body, req, ip}) => {
  const name = String(body.name || "").trim().slice(0, 20), email = norm(body.email), pass = String(body.pass || "");
  if (name.length < 2) throw new E("Enter a nickname (2-20 characters)");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 120) throw new E("Enter a valid email address");
  if (pass.length < 8 || pass.length > 128) throw new E("Password must be at least 8 characters");
  await limit(db, "reg:" + ip, 10, 3600e3);
  if (await db.prepare("SELECT 1 FROM users WHERE email = ?").bind(email).first()) throw new E("An account with this email already exists. Log in instead.", 409);
  const id = "u_" + hex(rnd(6)), t = now();
  const ref = String(body.ref || "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 16);
  await db.prepare("INSERT INTO users (id, email, name, pass, role, ref, extra, created, updated) VALUES (?, ?, ?, ?, 'user', ?, '{}', ?, ?)")
    .bind(id, email, name, await hashPass(pass), ref, t, t).run();
  const u = await db.prepare("SELECT * FROM users WHERE id = ?").bind(id).first();
  return {token: await newSession(db, id, req), user: pubUser(u)};
};

R["auth/login"] = async ({db, body, req, ip}) => {
  const email = norm(body.email), pass = String(body.pass || "");
  await limit(db, "ip:" + ip, 30, 900e3);
  await limit(db, "em:" + email, 8, 900e3);
  const u = await db.prepare("SELECT * FROM users WHERE email = ?").bind(email).first();
  if (!u || !(await checkPass(pass, u.pass))) throw new E("Incorrect email or password.", 401);
  if (u.blocked) throw new E("This account has been suspended. Please contact support.", 403);
  await db.prepare("DELETE FROM attempts WHERE key = ?").bind("em:" + email).run();
  await db.prepare("DELETE FROM sessions WHERE uid = ? AND exp < ?").bind(u.id, now()).run();
  return {token: await newSession(db, u.id, req), user: pubUser(u)};
};

R["auth/logout"] = async ({db, me}) => { await db.prepare("DELETE FROM sessions WHERE th = ?").bind(me.th).run(); return {ok: true}; };
R["auth/me"] = async ({me}) => ({user: pubUser(me)});

R["sync/pull"] = async ({db, body, me}) => {
  const since = Math.max(0, +body.since || 0), adm = me.role === "admin", t = now();
  const docs = {}, cfg = {}, recs = {};
  const d = await db.prepare("SELECT k, v, t FROM docs WHERE uid = ? AND t > ?").bind(me.id, since).all();
  for (const r of d.results) docs[r.k] = {v: r.v, t: r.t};
  const c = await db.prepare("SELECT k, v, t FROM gcfg WHERE t > ?").bind(since).all();
  for (const r of c.results) if (CFG_PUBLIC.has(r.k) || (adm && CFG_ADMIN.has(r.k))) cfg[r.k] = {v: r.v, t: r.t};
  const q = adm ? db.prepare("SELECT k, id, uid, v, t FROM recs WHERE t > ?").bind(since)
                : db.prepare("SELECT k, id, uid, v, t FROM recs WHERE uid = ? AND t > ?").bind(me.id, since);
  for (const r of (await q.all()).results) (recs[r.k] ||= []).push({id: r.id, uid: r.uid, v: r.v, t: r.t});
  const a = adm ? await db.prepare("SELECT * FROM users WHERE updated > ?").bind(since).all()
                : await db.prepare("SELECT * FROM users WHERE id = ? AND updated > ?").bind(me.id, since).all();
  const accounts = a.results.map(pubUser);
  return {now: t, docs, cfg, recs, accounts, me: pubUser(me)};
};

R["sync/push"] = async ({db, body, me}) => {
  const adm = me.role === "admin", t = now(), st = [];
  for (const x of (Array.isArray(body.docs) ? body.docs : []).slice(0, 80)){
    const k = String(x.k || ""); if (!KEY_RE.test(k) || CFG_PUBLIC.has(k) || CFG_ADMIN.has(k) || REC_KEYS.has(k)) continue;
    if (x.v == null){ st.push(db.prepare("DELETE FROM docs WHERE uid = ? AND k = ?").bind(me.id, k)); continue; }
    const v = String(x.v); if (v.length > DOC_MAX) throw new E("Data too large: " + k, 413);
    st.push(db.prepare("INSERT OR REPLACE INTO docs (uid, k, v, t) VALUES (?, ?, ?, ?)").bind(me.id, k, v, t));
  }
  for (const x of (Array.isArray(body.cfg) ? body.cfg : []).slice(0, 20)){
    const k = String(x.k || ""); if (!adm || !(CFG_PUBLIC.has(k) || CFG_ADMIN.has(k))) continue;
    const v = x.v == null ? null : String(x.v); if (v && v.length > DOC_MAX) throw new E("Data too large: " + k, 413);
    st.push(db.prepare("INSERT OR REPLACE INTO gcfg (k, v, t) VALUES (?, ?, ?)").bind(k, v, t));
  }
  const recIn = (Array.isArray(body.recs) ? body.recs : []).slice(0, 400);
  if (recIn.length){
    const own = new Map();
    if (!adm){
      for (const x of recIn){ const key = x.k + "\u0000" + x.id; if (!own.has(key)) own.set(key, null); }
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
      if (!adm){
        if (uid !== me.id) continue;                                   // users write only their own records
        const prev = own.get(k + "\u0000" + x.id); if (prev && prev !== me.id) continue;
      }
      const v = x.v == null ? null : String(x.v); if (v && v.length > REC_MAX) throw new E("Data too large: " + k, 413);
      st.push(db.prepare("INSERT OR REPLACE INTO recs (k, id, uid, v, t) VALUES (?, ?, ?, ?, ?)").bind(k, id, uid, v, t));
    }
  }
  for (const x of (Array.isArray(body.accounts) ? body.accounts : []).slice(0, 200)){
    const id = String(x.id || ""); if (!id || (!adm && id !== me.id)) continue;
    const u = await db.prepare("SELECT * FROM users WHERE id = ?").bind(id).first(); if (!u) continue;
    if (adm && u.role === "admin" && id !== me.id) continue;
    let ex = {}; try { ex = JSON.parse(u.extra || "{}"); } catch {}
    let name = u.name, blocked = u.blocked;
    for (const [f, val] of Object.entries(x)){
      if (PROTECTED.has(f) || f === "ref") continue;
      if (!adm && !USER_SELF.has(f)) continue;
      if (!adm && f === "kyc" && val !== "pending") continue;
      if (f === "name"){ name = String(val || "").trim().slice(0, 20) || name; continue; }
      if (f === "blocked"){ if (adm && id !== me.id) blocked = val ? 1 : 0; continue; }
      ex[f] = val;
    }
    const extra = JSON.stringify(ex); if (extra.length > 20000) continue;
    st.push(db.prepare("UPDATE users SET name = ?, blocked = ?, extra = ?, updated = ? WHERE id = ?").bind(name, blocked, extra, t, id));
    if (blocked && !u.blocked) st.push(db.prepare("DELETE FROM sessions WHERE uid = ?").bind(id));
  }
  if (st.length) await db.batch(st);
  return {now: t};
};

R["admin/setpass"] = async ({db, body, me}) => {
  if (me.role !== "admin") throw new E("Not allowed", 403);
  const pass = String(body.pass || ""); if (pass.length < 8) throw new E("Password must be at least 8 characters");
  const u = await db.prepare("SELECT id, role FROM users WHERE id = ?").bind(String(body.uid || "")).first();
  if (!u) throw new E("User not found", 404);
  await db.batch([db.prepare("UPDATE users SET pass = ?, updated = ? WHERE id = ?").bind(await hashPass(pass), now(), u.id),
                  db.prepare("DELETE FROM sessions WHERE uid = ?").bind(u.id)]);
  return {ok: true};
};

R["admin/userdocs"] = async ({db, body, me}) => {
  if (me.role !== "admin") throw new E("Not allowed", 403);
  const d = await db.prepare("SELECT k, v, t FROM docs WHERE uid = ?").bind(String(body.uid || "")).all();
  const docs = {}; for (const r of d.results) docs[r.k] = {v: r.v, t: r.t};
  return {docs};
};

const OPEN = new Set(["auth/register", "auth/login"]);

export async function onRequest({request, env, params}){
  const path = [].concat(params.path || []).join("/");
  if (request.method === "OPTIONS") return new Response(null, {status: 204});
  if (request.method !== "POST") return J({error: "Not found"}, 404);
  const fn = R[path]; if (!fn) return J({error: "Not found"}, 404);
  /* same-origin only: browsers send Origin on POST */
  const o = request.headers.get("origin"); if (o && new URL(o).host !== new URL(request.url).host) return J({error: "Forbidden"}, 403);
  try {
    const len = +(request.headers.get("content-length") || 0); if (len > 4_000_000) throw new E("Request too large", 413);
    const body = await request.json().catch(() => ({}));
    const db = env.DB, ip = request.headers.get("cf-connecting-ip") || "0";
    const me = OPEN.has(path) ? null : await auth(db, request);
    return J(await fn({db, body, req: request, ip, me}));
  } catch (e) {
    if (e instanceof E) return J({error: e.message}, e.s);
    return J({error: "Server error. Please try again."}, 500);
  }
}
