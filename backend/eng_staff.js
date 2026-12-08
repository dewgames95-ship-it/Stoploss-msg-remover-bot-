/* v8.7 Team members: admin-panel access with chosen permissions, given and changed only by the owner (users.role = 'admin')
   with the owner's 6-digit Fund Password. Revoke = delete the row: access ends on the very next request (nothing is cached).
   Routes (owner only):
     admin/staff/list                           -> {members, perms}
     admin/staff/grant    {email, perms, fundpass}
     admin/staff/update   {uid, perms, fundpass}
     admin/staff/revoke   {uid, fundpass}
     admin/staff/activity {uid, limit}          -> what one member did (admin audit log) + their logins
   backend/api.js calls gate() before every route a team member sends, and the mask helpers on the answer.
   Tables (created on first use): staff (uid, perms, by_uid, t, upd), seen (uid, t = last time the user was online). */
const now = () => Date.now();
const P = (s, d) => { try { const v = JSON.parse(s); return v == null ? d : v; } catch { return d; } };

/* ---------- permissions: key, label, short explanation (the "?" icon in the Team page), sens = money / sensitive ---------- */
export const PERMS = [
  {k: "users_view", t: "View users", d: "See the users list and each user's page (wallets, positions, history). Email addresses are masked like ab***@gmail.com unless the member also has \"See full emails\"."},
  {k: "users_pii", t: "See full emails", d: "Shows the full email address of every user. Without it emails are masked, for example ab***@gmail.com."},
  {k: "users_edit", t: "Edit users", d: "Block or unblock, freeze, change the name, notes, and the per-user withdrawal stop message. Cannot change balances or passwords."},
  {k: "kyc", t: "KYC review", d: "Open identity documents and approve or reject them."},
  {k: "support", t: "Support", d: "Read and answer support tickets, close and reopen them."},
  {k: "content", t: "Content", d: "Banners, branding, app settings text, rewards and referral settings, and notifications / broadcasts to users."},
  {k: "finance_view", t: "Finance (read only)", d: "Reports, payments, and the deposits and withdrawals lists. Cannot approve or pay anything."},
  {k: "withdraw_approve", t: "Approve withdrawals", d: "Approve or reject withdrawal requests. Money leaves the platform, so this is sensitive. The member needs their own Fund Password for each approval.", sens: 1},
  {k: "trading", t: "Trading settings", d: "Trading settings, Money Game win %, and the on / off switches of products."},
  {k: "logs", t: "Logs", d: "The admin change log, app errors and login history."}
];
export const PERM_KEYS = new Set(PERMS.map(p => p.k));
const ORDER = PERMS.map(p => p.k);
export const cleanPerms = a => { const s = new Set((Array.isArray(a) ? a : []).map(String).filter(k => PERM_KEYS.has(k))); return ORDER.filter(k => s.has(k)); };
export const parsePerms = raw => cleanPerms(P(raw, []));

/* ---------- tables ---------- */
let READY = false;
export async function staffEnsure(db){
  if (READY) return true;
  await db.prepare("CREATE TABLE IF NOT EXISTS staff (uid TEXT PRIMARY KEY, perms TEXT NOT NULL DEFAULT '[]', by_uid TEXT, t INTEGER, upd INTEGER)").run();
  await db.prepare("CREATE TABLE IF NOT EXISTS seen (uid TEXT PRIMARY KEY, t INTEGER NOT NULL)").run();
  READY = true; return true;
}
/* the member's permissions, or null when the user is not on the team */
export async function loadPerms(db, uid){
  try { await staffEnsure(db); const r = await db.prepare("SELECT perms FROM staff WHERE uid = ?").bind(uid).first(); return r ? parsePerms(r.perms) : null; } catch { return null; }
}
/* who gets an admin alert: the owner(s), plus only the team members who have that permission */
export async function alertTo(db, perm){
  const own = (await db.prepare("SELECT id FROM users WHERE role = 'admin' AND blocked = 0 LIMIT 5").all()).results.map(r => r.id);
  let mem = [];
  try { await staffEnsure(db); mem = (await db.prepare("SELECT s.uid, s.perms FROM staff s JOIN users u ON u.id = s.uid WHERE u.blocked = 0 LIMIT 100").all()).results.filter(r => parsePerms(r.perms).includes(perm)).map(r => r.uid); } catch {}
  return [...new Set(own.concat(mem))];
}
export async function isMember(db, uid){ try { await staffEnsure(db); return !!(await db.prepare("SELECT 1 FROM staff WHERE uid = ?").bind(uid).first()); } catch { return false; } }

/* ---------- what a team member may call (checked in api.js before the route runs) ---------- */
const OWNER_MSG = "Only the owner can do this";
/* never grantable: HD wallet seed / keys / settings / sweeps / hot wallet, balance changes, passwords, AI key, team management, the owner's email */
const OWNER_EXACT = new Set(["admin/credit", "admin/setpass", "admin/aiconfig", "admin/aiconfig/get", "auth/email"]);
const OWNER_PREFIX = ["admin/staff/", "admin/hdw/"];
const FIN = ["finance_view", "withdraw_approve"];
/* the only admin/hdw/* routes a member can reach: the withdrawal / deposit lists and paying or cancelling a queued withdrawal */
const HDW_OPEN = {"admin/hdw/lists": FIN, "admin/hdw/user": FIN, "admin/hdw/wd": ["withdraw_approve"]};
const PERM_OF = {
  "admin/userdocs": ["users_view"], "admin/setdoc": ["users_edit"], "admin/deleted": ["users_view"], "admin/moreuser": ["users_view"],
  "admin/userlog": ["users_view", "logs"], "admin/userwallet": ["users_view", "finance_view"],
  "admin/logs": ["logs"], "admin/errclear": ["logs"],
  "admin/realfin": FIN, "admin/copy/list": ["finance_view"], "admin/withdraw": ["withdraw_approve"],
  "admin/racer": ["trading"], "admin/vip/list": ["finance_view", "trading"], "admin/vip/act": ["finance_view", "trading"], "admin/wdctl": ["users_view", "users_edit"]
};
/* prefixes are checked in this order */
const PERM_PREFIX = [["admin/kyc/", ["kyc"]], ["admin/support/", ["support"]], ["admin/report/segments", ["users_view"]], ["admin/report/", ["finance_view"]], ["admin/bcast/", ["content"]], ["admin/aistats/", ["trading"]]];
const AWARE = new Set(["sync/pull", "sync/push", "auth/me", "admin/code"]);   /* these routes know about team members themselves */

/* gate(path, body, me) -> {deny} | {as: "admin" | "user", mask}
   as = "admin": the route sees role "admin" (admin behaviour). as = "user": the route sees an ordinary user (the member is a normal user outside their permissions). */
export function gate(path, body, me){
  const has = (...ks) => ks.some(k => me.staff.includes(k));
  const mask = !has("users_pii");
  if (path === "admin/code") return {as: "admin"};
  if (AWARE.has(path)) return {as: "admin", mask: mask && path === "sync/pull"};
  if (OWNER_EXACT.has(path) || OWNER_PREFIX.some(p => path.startsWith(p) && !HDW_OPEN[path])) return {deny: OWNER_MSG};
  if (path.startsWith("admin/")){
    if (path === "admin/wdctl" && body && body.resetFp) return {deny: OWNER_MSG};
    let need = HDW_OPEN[path] || PERM_OF[path];
    if (path === "admin/wdctl" && body && body.set) need = ["users_edit"];
    if (!need){ const p = PERM_PREFIX.find(x => path.startsWith(x[0])); need = p && p[1]; }
    if (!need) return {deny: "This action is not available to team members"};   /* unknown admin routes are denied */
    if (!has(...need)) return {deny: "You don't have permission for this"};
    return {as: "admin", mask};
  }
  /* routes everybody uses, that change when the caller is an admin */
  if (path === "community/state" || path === "community/list" || path === "community/post" || path === "community/del") return {as: has("content") ? "admin" : "user"};
  if (path === "support/img") return {as: has("support") ? "admin" : "user"};
  if (path.startsWith("trade/")){
    if (path === "trade/bin/admin" || path === "trade/opt/admin") return {deny: OWNER_MSG};   /* v9.3 closing a user's trade with a chosen payout moves money: owner only, no permission grants it */
    if (body && body.uid && body.uid !== me.id){   /* acting on or looking at another user's trading account */
      /* v8.9.2 a team member may LOOK at another user's trading account, never trade on it (that moves real money: owner only) */
      if (path !== "trade/state") return {deny: "Only the owner can trade on a user's account."};
      if (!has("users_view")) return {deny: "You don't have permission for this"};
      return {as: "admin"};
    }
  }
  return {as: "user"};
}

/* ---------- sync/pull + sync/push scopes for a member ---------- */
export const seesUsers = st => ["users_view", "users_edit", "kyc", "support", "finance_view", "withdraw_approve"].some(k => st.includes(k));
const REC_PERM = {nt_adm_feed: ["users_view", "finance_view", "withdraw_approve", "logs"], nt_kyc_req: ["kyc", "users_view"],
  nt_adm_msgq: ["content", "support", "users_edit", "kyc", "users_view"], nt_adm_inbox: ["support", "users_view", "content"]};
export const recKinds = st => Object.keys(REC_PERM).filter(k => REC_PERM[k].some(p => st.includes(p)));
export const canRec = (st, k) => !!REC_PERM[k] && REC_PERM[k].some(p => st.includes(p));
const CFG_PERM = {nt_brand: "content", nt_banners: "content", nt_adm_rw: "content", nt_adm_ref: "content"};   /* nt_adm_fin (payment mode) is owner only */
const CFG_PERSONAL = new Set(["nt_adm_notes", "nt_adm_feedL", "nt_adm_seen"]);   /* the panel's own notes and read marks */
const TRADING_KEYS = new Set(["racer", "predict", "payout"]);   /* inside nt_admin: Money Game, Prediction, payouts */
const OWNER_KEYS = {vip: "Only the owner can change VIP plans"};   /* v9.4 inside nt_admin: never a team member, whatever the permissions */
async function gunz(v){
  v = String(v == null ? "" : v); if (!v.startsWith("z:")) return v;
  try { const bin = atob(v.slice(2)), b = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
    return await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream("gzip"))).text(); } catch { return ""; }
}
/* v9.4 a member's nt_admin save that changes an owner-only part -> the refusal message (api.js answers 403), else null */
export async function ownerOnlyCfg(k, oldV, newV){
  if (k !== "nt_admin") return null;
  const a = oldV == null || oldV === "" ? {} : P(await gunz(oldV), null), b = newV == null ? {} : P(await gunz(newV), null);
  for (const f of Object.keys(OWNER_KEYS)){
    const x = a && typeof a === "object" ? a[f] : undefined, y = b && typeof b === "object" ? b[f] : undefined;
    if (JSON.stringify(x) !== JSON.stringify(y) || !a || !b) return OWNER_KEYS[f];
  }
  return null;
}
/* may the member save this admin setting? nt_admin holds the banner / announcement (content) and Money Game / Prediction / payouts (trading) */
export async function canCfg(st, k, oldV, newV){
  if (CFG_PERSONAL.has(k)) return true;
  if (CFG_PERM[k]) return st.includes(CFG_PERM[k]);
  if (k !== "nt_admin") return false;
  if (st.includes("trading") && st.includes("content")) return true;
  if (!st.includes("trading") && !st.includes("content")) return false;
  if (newV == null) return false;
  const a = oldV == null || oldV === "" ? {} : P(await gunz(oldV), null), b = P(await gunz(newV), null);
  if (!a || typeof a !== "object" || !b || typeof b !== "object") return false;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const f of keys){
    if (f === "updated" || JSON.stringify(a[f]) === JSON.stringify(b[f])) continue;
    if (!st.includes(TRADING_KEYS.has(f) ? "trading" : "content")) return false;
  }
  return true;
}
const NO_FIELD = new Set(["code", "codeOk", "delAt", "delUntil", "deleted", "staff", "owner"]);
/* which fields of ANOTHER user's account a member may save */
export const canField = (st, f) => !NO_FIELD.has(f) && (f === "kyc" ? st.includes("kyc") : st.includes("users_edit"));
export const canEditAccounts = st => st.includes("users_edit") || st.includes("kyc");

/* ---------- masking (members without "See full emails") ---------- */
export const maskEmail = e => { e = String(e || ""); const i = e.indexOf("@"); return i < 1 ? (e ? "***" : e) : e.slice(0, Math.min(2, i)) + "***" + e.slice(i); };
export const maskIp = ip => { ip = String(ip || ""); if (ip.includes(":")) return ip.split(":").slice(0, 2).join(":") + ":****"; const p = ip.split("."); return p.length === 4 ? p[0] + "." + p[1] + ".*.*" : ip ? "***" : ip; };
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
export function maskDeep(o, d = 0){
  if (!o || typeof o !== "object" || d > 8) return o;
  if (Array.isArray(o)){ for (const x of o) maskDeep(x, d + 1); return o; }
  for (const k of Object.keys(o)){
    if (typeof o[k] === "string"){ const kl = k.toLowerCase();
      if (kl === "email") o[k] = maskEmail(o[k]);
      else if (kl === "ip") o[k] = maskIp(o[k]);   /* v8.9.2 IPs and emails inside free text are masked too */
      else if (o[k].includes("@")) o[k] = o[k].replace(EMAIL_RE, maskEmail); }
    else maskDeep(o[k], d + 1);
  }
  return o;
}
/* sync/pull: the account list and the text of every record (a record may carry an email) */
export function maskPull(out, selfId){
  if (!out || typeof out !== "object") return out;
  if (Array.isArray(out.accounts)) for (const a of out.accounts) if (a && a.id !== selfId) maskDeep(a);
  if (out.recs && typeof out.recs === "object") for (const l of Object.values(out.recs)) if (Array.isArray(l)) for (const r of l) if (r && typeof r.v === "string") r.v = r.v.replace(EMAIL_RE, maskEmail);
  return out;
}

/* ---------- routes ---------- */
export function routes(R, ctx){
  const {E, limit} = ctx;
  const owner = me => { if (!me || me.role !== "admin" || me.staff || me.owner === false) throw new E(OWNER_MSG, 403); };
  const label = ks => ks.map(k => (PERMS.find(p => p.k === k) || {}).t || k).join(", ");
  const uidOf = async (db, body) => {
    const u = await db.prepare("SELECT id, name, email, role, blocked FROM users WHERE id = ?").bind(String(body.uid || "")).first();
    if (!u) throw new E("User not found", 404); return u;
  };
  const permsIn = body => { const p = cleanPerms(body.perms); if (!p.length) throw new E("Choose at least one permission"); return p; };

  R["admin/staff/list"] = async ({db, me}) => {
    owner(me); await staffEnsure(db);
    const rows = (await db.prepare("SELECT s.uid, s.perms, s.t, s.upd, u.name, u.email, u.blocked, e.t AS seen FROM staff s LEFT JOIN users u ON u.id = s.uid LEFT JOIN seen e ON e.uid = s.uid ORDER BY s.t DESC LIMIT 100").all()).results;
    return {members: rows.map(r => ({uid: r.uid, name: r.name || "", email: r.email || "", perms: parsePerms(r.perms), t: r.t || 0, upd: r.upd || 0, lastSeen: r.seen || 0, blocked: !!r.blocked})),
      perms: PERMS};
  };

  R["admin/staff/grant"] = async ({db, body, me, env}) => {
    owner(me); await staffEnsure(db); await limit(db, "staffg:" + me.id, 30, 3600e3);
    const email = String(body.email || "").trim().toLowerCase(), perms = permsIn(body);
    if (!email) throw new E("Enter the member's email");
    const u = await db.prepare("SELECT id, name, email, role, blocked FROM users WHERE email = ?").bind(email).first();
    if (!u) throw new E("No account with this email. The person must sign up first.", 404);
    if (u.id === me.id || u.role === "admin") throw new E("This is the owner account");
    if (u.blocked) throw new E("This account is blocked");
    await ctx.needFundPass(db, me.id, body.fundpass, "give admin access");
    const t = now(), had = await db.prepare("SELECT 1 FROM staff WHERE uid = ?").bind(u.id).first();
    await db.prepare("INSERT INTO staff (uid, perms, by_uid, t, upd) VALUES (?, ?, ?, ?, ?) ON CONFLICT(uid) DO UPDATE SET perms = excluded.perms, by_uid = excluded.by_uid, upd = excluded.upd")
      .bind(u.id, JSON.stringify(perms), me.id, t, t).run();
    await ctx.alert(env, u.id, had ? "Your admin access changed" : "You were added to the team", "Access: " + label(perms) + ". Open the admin panel from your profile.", "info", "#/admin");
    return {ok: true, uid: u.id, perms, updated: !!had};
  };

  R["admin/staff/update"] = async ({db, body, me, env}) => {
    owner(me); await staffEnsure(db); await limit(db, "staffg:" + me.id, 60, 3600e3);
    const u = await uidOf(db, body), perms = permsIn(body);
    if (!(await db.prepare("SELECT 1 FROM staff WHERE uid = ?").bind(u.id).first())) throw new E("This user is not a team member", 404);
    await ctx.needFundPass(db, me.id, body.fundpass, "change admin access");
    await db.prepare("UPDATE staff SET perms = ?, upd = ? WHERE uid = ?").bind(JSON.stringify(perms), now(), u.id).run();
    await ctx.alert(env, u.id, "Your admin access changed", "Access: " + label(perms), "info", "#/admin");
    return {ok: true, uid: u.id, perms};
  };

  /* revoke: the row is deleted, so the member is an ordinary user from their very next request (their login stays, only the access ends) */
  R["admin/staff/revoke"] = async ({db, body, me, env}) => {
    owner(me); await staffEnsure(db); await limit(db, "staffg:" + me.id, 60, 3600e3);
    const u = await uidOf(db, body);
    await ctx.needFundPass(db, me.id, body.fundpass, "remove admin access");
    const r = await db.prepare("DELETE FROM staff WHERE uid = ?").bind(u.id).run();
    if (r.meta && r.meta.changes) await ctx.alert(env, u.id, "Admin access removed", "Your access to the admin panel was removed.", "info", "#/home");
    return {ok: true, uid: u.id};
  };

  R["admin/staff/activity"] = async ({db, body, me}) => {
    owner(me); await staffEnsure(db);
    const u = await uidOf(db, body), lim = Math.max(1, Math.min(200, +body.limit || 100));
    let act = [], logins = [];
    try { act = (await db.prepare("SELECT path, info, ip, t FROM audit WHERE uid = ? ORDER BY id DESC LIMIT ?").bind(u.id, lim).all()).results.map(x => ({kind: "admin", path: x.path, info: P(x.info, {}), ip: x.ip || "", t: x.t})); } catch {}
    try { logins = (await db.prepare("SELECT kind, ip, cc, region, city, dev, t FROM acct_log WHERE uid = ? AND kind IN ('login', 'signup') ORDER BY id DESC LIMIT ?").bind(u.id, Math.min(lim, 30)).all()).results.map(x => ({kind: "login", ip: x.ip || "", place: [x.city, x.region, x.cc].filter(Boolean).join(", "), dev: x.dev || "", t: x.t})); } catch {}
    const seen = await db.prepare("SELECT t FROM seen WHERE uid = ?").bind(u.id).first();
    const list = act.concat(logins).sort((a, b) => b.t - a.t).slice(0, lim);
    return {user: {uid: u.id, name: u.name, email: u.email}, lastSeen: seen ? seen.t : 0, list};
  };
}
export async function cron(env, ctx, minute){}   /* nothing to do: the seen table is small (one row per user) and other reports read it */
