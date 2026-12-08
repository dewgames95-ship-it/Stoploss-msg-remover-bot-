/* v9.5 IP block (Admin -> Logs -> Blocked IPs): the owner blocks one EXACT IP address (IPv4 or IPv6), used against spam bots.
   Every request from a blocked IP is refused in backend/worker.js fetch() before anything else, on every host (landing, app., admin., api.):
   HTML / files -> plain 403 page "Access blocked", /api/* -> 403 JSON {error: "Access blocked"}.
   Routes (owner only; team members and users are refused; add / del need the owner's Fund Password through the deny-by-default gate in eng_acct.js):
     admin/ipblock/list {q?} -> {rows (newest 300), count, shown, max, myIp};  {check: [ip]} -> {blocked: [ip], myIp}
     admin/ipblock/add  {ip, note}         -> {ok, ip, already?}
     admin/ipblock/del  {ip}               -> {ok, ip, removed}
     admin/ipblock/user {email | uid, block: true | false, note?} -> block: account blocked (users.blocked = the admin's Suspend flag), all sessions
        deleted, sign-up IP + login IPs of the last 30 days (max 20) added with uid; the caller's own IP / private IPs are skipped and listed.
        Login and sign-up with that email answer "Access blocked". Unblock: account unblocked, only the rows added for that uid removed.
     admin/ipblock/users/list {} -> {users, count};  {uid | email} -> {blocked, ips, preview (IPs a block would add), skipped}
   Tables (schema_ipblock.sql, also created on first use): ip_block (ip TEXT PRIMARY KEY, note, by, t, uid), ip_block_user (blocked accounts) and ip_block_ver (one row: version,
   changed on every add / del). The block set is kept in memory per Worker isolate and refreshed every 60 s: one 1-row query for the version,
   the list itself is read again only when the version changed. The isolate that handled add / del clears its copy at once.
   Locked out by mistake (your own IP changed and is on the list)? Remove it with:
     npx wrangler d1 execute novatrade-db --remote --command "DELETE FROM ip_block WHERE ip = '1.2.3.4'; UPDATE ip_block_ver SET v = v + 1" */

const MAX_ROWS = 5000, SHOW = 300, TTL = 60e3;

/* ---------- IP parsing: exact IPv4 / IPv6 only, normalised (IPv6 lowercase RFC 5952 short form, IPv4-mapped IPv6 -> IPv4) ---------- */
function v4parts(s){
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(s)) return null;
  const p = s.split(".").map(x => parseInt(x, 10));
  return p.every(x => x >= 0 && x <= 255) ? p : null;
}
function v6groups(s){
  if (!/^[0-9a-f:.]+$/.test(s) || s.split("::").length > 2) return null;
  let tail = [];
  const lc = s.lastIndexOf(":");
  if (s.slice(lc + 1).includes(".")){   /* embedded IPv4 at the end (::ffff:1.2.3.4) */
    const p = v4parts(s.slice(lc + 1)); if (!p) return null;
    tail = [p[0] * 256 + p[1], p[2] * 256 + p[3]];
    s = s.slice(0, lc + 1);
    if (!s.endsWith("::")) s = s.slice(0, -1);   /* "a:b:c:d:e:f:" -> "a:b:c:d:e:f"; a trailing "::" stays */
  }
  const grp = x => x === "" ? [] : x.split(":");
  const ok = g => g.every(x => /^[0-9a-f]{1,4}$/.test(x));
  let out;
  if (s.includes("::")){
    const [a, b] = s.split("::"), ga = grp(a), gb = grp(b);
    if (!ok(ga) || !ok(gb)) return null;
    const fill = 8 - tail.length - ga.length - gb.length; if (fill < 1) return null;
    out = [...ga, ...Array(fill).fill("0"), ...gb].map(x => parseInt(x, 16));
  } else {
    const g = grp(s); if (!ok(g) || g.length + tail.length !== 8) return null;
    out = g.map(x => parseInt(x, 16));
  }
  out = out.concat(tail);
  return out.length === 8 ? out : null;
}
function v6str(g){
  let bs = -1, bl = 0;
  for (let i = 0; i < 8;){ if (g[i]){ i++; continue; } let j = i; while (j < 8 && !g[j]) j++; if (j - i > bl && j - i > 1){ bs = i; bl = j - i; } i = j; }
  const h = g.map(x => x.toString(16));
  return bs < 0 ? h.join(":") : h.slice(0, bs).join(":") + "::" + h.slice(bs + bl).join(":");
}
/* -> {ip, v: 4 | 6, p: parts} or null */
export function parseIp(raw){
  let s = String(raw == null ? "" : raw).trim().toLowerCase();
  if (s.startsWith("[") && s.endsWith("]")) s = s.slice(1, -1);
  if (!s || s.length > 45 || s.includes("/") || s.includes("%")) return null;
  const p4 = v4parts(s); if (p4) return {ip: p4.join("."), v: 4, p: p4};
  if (!s.includes(":")) return null;
  let g; try { g = v6groups(s); } catch { g = null; }
  if (!g) return null;
  if (g.slice(0, 5).every(x => x === 0) && g[5] === 0xffff){ const p = [g[6] >> 8, g[6] & 255, g[7] >> 8, g[7] & 255]; return {ip: p.join("."), v: 4, p}; }
  return {ip: v6str(g), v: 6, p: g};
}
export const normIp = raw => { const x = parseIp(raw); return x ? x.ip : ""; };
/* private, loopback, link-local, shared (CGNAT), multicast and reserved addresses are never blocked (they are never a visitor's address) */
export function isPrivate(x){
  if (x.v === 4){ const [a, b] = x.p;
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127); }
  const g = x.p;
  return g.every(v => v === 0) || (g.slice(0, 7).every(v => v === 0) && g[7] === 1) || (g[0] & 0xfe00) === 0xfc00 || (g[0] & 0xffc0) === 0xfe80 || (g[0] & 0xff00) === 0xff00;
}

/* ---------- tables ---------- */
let ENS = null;
const ensure = db => ENS || (ENS = db.batch([
  db.prepare('CREATE TABLE IF NOT EXISTS ip_block (ip TEXT PRIMARY KEY, note TEXT DEFAULT \'\', "by" TEXT DEFAULT \'\', t INTEGER NOT NULL)'),
  db.prepare("CREATE INDEX IF NOT EXISTS ip_block_t ON ip_block(t)"),
  db.prepare("CREATE TABLE IF NOT EXISTS ip_block_ver (k TEXT PRIMARY KEY, v INTEGER NOT NULL)"),
  db.prepare('CREATE TABLE IF NOT EXISTS ip_block_user (uid TEXT PRIMARY KEY, email TEXT NOT NULL, note TEXT DEFAULT \'\', "by" TEXT DEFAULT \'\', t INTEGER NOT NULL)'),
  db.prepare("CREATE INDEX IF NOT EXISTS ip_block_user_email ON ip_block_user(email)")])
  .then(async () => { try { await db.prepare("ALTER TABLE ip_block ADD COLUMN uid TEXT DEFAULT ''").run(); } catch {}   /* already there */
    await db.prepare("CREATE INDEX IF NOT EXISTS ip_block_uid ON ip_block(uid)").run(); })
  .catch(e => { ENS = null; throw e; }));
/* is this email / account blocked by admin/ipblock/user? (login and sign-up refuse it with "Access blocked") */
async function userBlocked(db, email){
  if (!email) return false;
  try { await ensure(db); return !!(await db.prepare("SELECT 1 FROM ip_block_user WHERE email = ?").bind(email).first()); } catch { return false; }
}
const maskEmail = e => { e = String(e || ""); const i = e.indexOf("@"); return i < 1 ? (e ? "***" : e) : e.slice(0, Math.min(2, i)) + "***" + e.slice(i); };

/* ---------- in-memory block set (per isolate) ---------- */
const C = {set: null, ver: undefined, at: 0, p: null};
async function refresh(db){
  try {
    const r = await db.prepare("SELECT v FROM ip_block_ver WHERE k = 'v'").first();
    const ver = r ? r.v : null;
    /* no version row (rows added by hand, old database): read the list every time, it is empty or tiny then */
    if (!C.set || ver === null || ver !== C.ver){
      const rows = (await db.prepare("SELECT ip FROM ip_block LIMIT ?").bind(MAX_ROWS + 100).all()).results || [];
      C.set = new Set(rows.map(x => x.ip)); C.ver = ver;
    }
  } catch { if (!C.set) C.set = new Set(); }   /* table missing or D1 error: keep the last known set (fail open), try again in 60 s */
  C.at = Date.now();
  return C.set;
}
function blockSet(db){
  if (C.set && Date.now() - C.at < TTL) return C.set;
  if (!C.p) C.p = refresh(db).finally(() => { C.p = null; });
  return C.p;
}
/* used by worker.js on every request: true = refuse. A request without the CF-Connecting-IP header (local dev, tests) is never blocked. */
export async function isBlocked(env, rawIp){
  if (!rawIp || !env || !env.DB) return false;
  const s = await blockSet(env.DB);
  if (!s.size) return false;
  const ip = normIp(rawIp);
  return !!ip && s.has(ip);
}
export function clearCache(){ C.set = null; C.ver = undefined; C.at = 0; }
export const IPB_TEST = {clearCache, expire: () => { C.at = 0; }, cache: () => C};

/* ---------- routes ---------- */
export function routes(R, ctx){
  const {E} = ctx;
  const owner = me => { if (!me || me.role !== "admin" || me.staff || me.owner === false) throw new E("Only the owner can manage blocked IPs", 403); };
  const callerIp = a => normIp(a.ip && a.ip !== "0" ? a.ip : (a.req && a.req.headers && a.req.headers.get ? a.req.headers.get("cf-connecting-ip") : ""));
  const bump = db => db.prepare("INSERT INTO ip_block_ver (k, v) VALUES ('v', 1) ON CONFLICT(k) DO UPDATE SET v = v + 1");
  const cleanNote = v => String(v == null ? "" : v).replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);
  const like = s => "%" + s.replace(/[\\%_]/g, m => "\\" + m) + "%";

  R["admin/ipblock/list"] = async a => {
    owner(a.me); const db = a.db; await ensure(db);
    const b = a.body || {}, q = String(b.q == null ? "" : b.q).trim().toLowerCase().slice(0, 64);
    /* check: which of these IPs (shown on an admin page) are blocked, for the Block / Unblock buttons. Only that is answered. */
    if (Array.isArray(b.check)){
      const ips = [...new Set(b.check.slice(0, 300).map(normIp).filter(Boolean))], blocked = [];
      for (let i = 0; i < ips.length; i += 90){   /* D1: at most 100 bound values per query */
        const part = ips.slice(i, i + 90);
        const r = (await db.prepare("SELECT ip FROM ip_block WHERE ip IN (" + part.map(() => "?").join(",") + ")").bind(...part).all()).results;
        for (const x of r) blocked.push(x.ip);
      }
      return {blocked, myIp: callerIp(a)};
    }
    const rows = q
      ? (await db.prepare('SELECT ip, note, "by" AS by, t FROM ip_block WHERE ip LIKE ?1 ESCAPE \'\\\' OR LOWER(note) LIKE ?1 ESCAPE \'\\\' OR LOWER("by") LIKE ?1 ESCAPE \'\\\' ORDER BY t DESC LIMIT ?2').bind(like(q), SHOW).all()).results
      : (await db.prepare('SELECT ip, note, "by" AS by, t FROM ip_block ORDER BY t DESC LIMIT ?').bind(SHOW).all()).results;
    const count = ((await db.prepare("SELECT COUNT(*) n FROM ip_block").first()) || {}).n || 0;
    return {rows, count, shown: rows.length, max: MAX_ROWS, myIp: callerIp(a)};
  };

  R["admin/ipblock/add"] = async a => {
    owner(a.me); const db = a.db; await ensure(db);
    const b = a.body || {}, raw = String(b.ip == null ? "" : b.ip).trim();
    if (!raw) throw new E("Enter an IP address");
    if (raw.includes("/")) throw new E("Enter one exact IP address (ranges are not supported)");
    const x = parseIp(raw);
    if (!x) throw new E("This is not a valid IPv4 or IPv6 address");
    if (isPrivate(x)) throw new E("Private, local and reserved addresses can't be blocked");
    if (x.ip === callerIp(a)) throw new E("You can't block your own IP");
    const note = cleanNote(b.note), by = String((a.me && (a.me.email || a.me.id)) || "").slice(0, 120), t = Date.now();
    const had = await db.prepare("SELECT ip FROM ip_block WHERE ip = ?").bind(x.ip).first();
    if (had){
      await db.batch([db.prepare("UPDATE ip_block SET note = ? WHERE ip = ?").bind(note, x.ip), bump(db)]);
      clearCache();
      return {ok: true, ip: x.ip, already: true};
    }
    /* the row limit is checked inside the insert (two parallel adds can't pass 5000) */
    const res = await db.batch([
      db.prepare('INSERT INTO ip_block (ip, note, "by", t) SELECT ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM ip_block) < ? ON CONFLICT(ip) DO NOTHING').bind(x.ip, note, by, t, MAX_ROWS),
      bump(db)]);
    clearCache();
    if (!(res[0].meta && res[0].meta.changes)){
      if (await db.prepare("SELECT ip FROM ip_block WHERE ip = ?").bind(x.ip).first()) return {ok: true, ip: x.ip, already: true};
      throw new E("The block list is full (" + MAX_ROWS + " IPs). Unblock some first.");
    }
    return {ok: true, ip: x.ip};
  };

  /* ---------- block a USER: account blocked (users.blocked, the same flag as the admin's Suspend), sessions deleted, their recent IPs blocked ---------- */
  const USER_IPS = 20, USER_DAYS = 30;
  async function target(db, b){
    const uid = String(b.uid || "").trim().slice(0, 64), email = String(b.email || "").trim().toLowerCase().slice(0, 120);
    if (!uid && !email) throw new E("Enter the user's email");
    const u = uid ? await db.prepare("SELECT id, email, role, blocked FROM users WHERE id = ?").bind(uid).first()
                  : await db.prepare("SELECT id, email, role, blocked FROM users WHERE email = ?").bind(email).first();
    if (!u) throw new E("No account with this email", 404);
    return u;
  }
  /* sign-up IP + every login IP of the last 30 days, newest first, at most 20, each with why it is skipped (if it is) */
  async function userIps(a, u){
    const db = a.db, mine = callerIp(a), since = Date.now() - USER_DAYS * 864e5;
    let rows = [];
    try { rows = (await db.prepare("SELECT ip, MAX(t) t FROM acct_log WHERE uid = ? AND ip != '' AND (kind = 'signup' OR t > ?) GROUP BY ip ORDER BY t DESC LIMIT 60").bind(u.id, since).all()).results || []; } catch {}
    const seen = new Set(), ips = [], skipped = [];
    for (const r of rows){
      const x = parseIp(r.ip); if (!x || seen.has(x.ip)) continue; seen.add(x.ip);
      if (ips.length >= USER_IPS) break;
      if (isPrivate(x)) skipped.push({ip: x.ip, why: "private or local address"});
      else if (x.ip === mine) skipped.push({ip: x.ip, why: "your own current IP"});
      else ips.push(x.ip);
    }
    return {ips, skipped};
  }
  const userOut = async (db, u) => {
    const bu = await db.prepare('SELECT uid, email, note, "by" AS by, t FROM ip_block_user WHERE uid = ?').bind(u.id).first();
    const ips = (await db.prepare("SELECT ip FROM ip_block WHERE uid = ? ORDER BY t DESC").bind(u.id).all()).results.map(x => x.ip);
    return {uid: u.id, email: u.email, blocked: !!bu, accountBlocked: !!u.blocked, since: bu ? bu.t : 0, ips};
  };
  /* read: {} -> blocked users; {uid | email} -> that user (blocked? and which IPs a block would add, for the confirm sheet) */
  R["admin/ipblock/users/list"] = async a => {
    owner(a.me); const db = a.db; await ensure(db); const b = a.body || {};
    if (b.uid || b.email){
      const u = await target(db, b), o = await userOut(db, u), p = await userIps(a, u);
      return Object.assign(o, {owner: u.role === "admin", preview: p.ips, skipped: p.skipped});
    }
    const q = String(b.q == null ? "" : b.q).trim().toLowerCase().slice(0, 64);
    const rows = (await db.prepare('SELECT b.uid, b.email, b.note, b."by" AS by, b.t, (SELECT COUNT(*) FROM ip_block i WHERE i.uid = b.uid) ips FROM ip_block_user b' + (q ? " WHERE b.email LIKE ?1 ESCAPE '\\'" : "") + " ORDER BY b.t DESC LIMIT " + SHOW).bind(...(q ? [like(q)] : [])).all()).results;
    const count = ((await db.prepare("SELECT COUNT(*) n FROM ip_block_user").first()) || {}).n || 0;
    return {users: rows, count};
  };
  R["admin/ipblock/user"] = async a => {
    owner(a.me); const db = a.db; await ensure(db); const b = a.body || {};
    const u = await target(db, b);
    if (u.role === "admin" || u.id === a.me.id) throw new E("This is the owner account", 400);
    const by = String(a.me.email || a.me.id || "").slice(0, 120), t = Date.now();
    if (b.block === false || b.block === 0 || b.block === "false"){
      const res = await db.batch([
        db.prepare("DELETE FROM ip_block WHERE uid = ?").bind(u.id),
        db.prepare("DELETE FROM ip_block_user WHERE uid = ?").bind(u.id),
        db.prepare("UPDATE users SET blocked = 0, updated = ? WHERE id = ?").bind(t, u.id),
        bump(db)]);
      clearCache();
      return Object.assign({ok: true, unblocked: true, removed: (res[0].meta && res[0].meta.changes) || 0}, await userOut(db, Object.assign({}, u, {blocked: 0})));
    }
    if (b.block !== true && b.block !== 1 && b.block !== "true") throw new E("Choose block or unblock");
    const {ips, skipped} = await userIps(a, u), note = ("user " + maskEmail(u.email) + (cleanNote(b.note) ? " · " + cleanNote(b.note) : "")).slice(0, 200);
    const st = [
      db.prepare('INSERT INTO ip_block_user (uid, email, note, "by", t) VALUES (?, ?, ?, ?, ?) ON CONFLICT(uid) DO UPDATE SET email = excluded.email, note = excluded.note').bind(u.id, String(u.email || "").toLowerCase(), cleanNote(b.note), by, t),
      db.prepare("UPDATE users SET blocked = 1, updated = ? WHERE id = ?").bind(t, u.id),
      db.prepare("DELETE FROM sessions WHERE uid = ?").bind(u.id)];
    /* IPs already on the list (added by hand or for another user) stay as they are; the 5000 cap is checked inside each insert */
    for (const ip of ips) st.push(db.prepare('INSERT INTO ip_block (ip, note, "by", t, uid) SELECT ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM ip_block) < ? ON CONFLICT(ip) DO NOTHING').bind(ip, note, by, t, u.id, MAX_ROWS));
    st.push(bump(db));
    const res = await db.batch(st);
    clearCache();
    const added = [], already = [];
    ips.forEach((ip, i) => ((res[3 + i].meta && res[3 + i].meta.changes) ? added : already).push(ip));
    return Object.assign({ok: true, added, already, skipped}, await userOut(db, Object.assign({}, u, {blocked: 1})));
  };
  /* login and sign-up refuse a blocked user's email (before the password is checked) */
  for (const p of ["auth/login", "auth/register"]){
    const o = R[p]; if (!o) continue;
    R[p] = async a => { if (await userBlocked(a.db, String((a.body || {}).email || "").trim().toLowerCase())) throw new E("Access blocked", 403); return o(a); };
  }

  R["admin/ipblock/del"] = async a => {
    owner(a.me); const db = a.db; await ensure(db);
    const x = parseIp((a.body || {}).ip);
    if (!x) throw new E("This is not a valid IPv4 or IPv6 address");
    const res = await db.batch([db.prepare("DELETE FROM ip_block WHERE ip = ?").bind(x.ip), bump(db)]);
    clearCache();
    return {ok: true, ip: x.ip, removed: (res[0].meta && res[0].meta.changes) || 0};
  };
}

export async function cron(){}
