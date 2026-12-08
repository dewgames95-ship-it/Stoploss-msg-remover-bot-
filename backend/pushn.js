/* Agent 4: background notifications for users and admins (app closed too), tap = open the exact page.
   Two delivery paths, both keyed by a DEVICE token (not the login session), so an admin phone keeps getting alerts after logout:
     - Web Push (browsers / PWA): VAPID (RFC 8292, ES256) + aes128gcm payload encryption (RFC 8291), all with WebCrypto, no libraries.
       Secret: env.VAPID_PRIVATE = JWK JSON (or base64url of that JSON). The public key is derived from it (route pushn/key).
     - Android APK (WebView has no Web Push): rows in pushn_inbox, the app polls pushn/inbox with its device token (WorkManager, every 15 min + on open).
   alert(env, target, msg): target = uid | "admins"; msg = {title, body, link}.
   Routes (POST /api/...):
     pushn/key        (login) -> {key}                         VAPID public key (base64url, "" = web push not configured)
     pushn/register   (login) {dev?, kind:"web"|"apk", sub?, name?} -> {dev, key}   upsert this device; admin devices are flagged
     pushn/logout     (login) {dev}   admin device: stays registered (live=0, still gets admin alerts); user device: deleted
     pushn/unregister (login) {dev}   delete one of my devices
     pushn/test       (login)         send myself (admins: all admin devices) a test notification
     pushn/devices    (admin)         list admin devices
     pushn/remove     (admin) {h}     remove a device
     pushn/inbox      (device token, no login) {dev, ack} -> {items:[{id,title,body,link,t}]}   APK polling; ack deletes rows <= ack */

const enc = new TextEncoder();
const b64u = u => { const a = new Uint8Array(u); let s = ""; for (let i = 0; i < a.length; i++) s += String.fromCharCode(a[i]); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
const unb64u = s => { s = String(s || "").replace(/-/g, "+").replace(/_/g, "/"); while (s.length % 4) s += "="; const b = atob(s), a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; };
const cat = (...l) => { const o = new Uint8Array(l.reduce((n, x) => n + x.length, 0)); let p = 0; for (const x of l){ o.set(x, p); p += x.length; } return o; };
const sha = async s => [...new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s)))].map(x => x.toString(16).padStart(2, "0")).join("");
const hexTok = () => [...crypto.getRandomValues(new Uint8Array(32))].map(x => x.toString(16).padStart(2, "0")).join("");

/* ---------------- RFC 8291 aes128gcm (exported for the unit test; opt = {asPrivJwk, salt} fixes the random parts for the RFC test vector) ---------------- */
async function hkdf(salt, ikm, info, bytes){
  const k = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({name: "HKDF", hash: "SHA-256", salt, info}, k, bytes * 8));
}
export async function encryptPayload(payload, uaPublic, authSecret, opt = {}){
  uaPublic = uaPublic instanceof Uint8Array ? uaPublic : unb64u(uaPublic);
  authSecret = authSecret instanceof Uint8Array ? authSecret : unb64u(authSecret);
  if (uaPublic.length !== 65 || uaPublic[0] !== 4) throw new Error("bad p256dh");
  if (authSecret.length !== 16) throw new Error("bad auth");
  let asPriv, asPub;
  if (opt.asPrivJwk){
    asPriv = await crypto.subtle.importKey("jwk", opt.asPrivJwk, {name: "ECDH", namedCurve: "P-256"}, true, ["deriveBits"]);
    asPub = cat(new Uint8Array([4]), unb64u(opt.asPrivJwk.x), unb64u(opt.asPrivJwk.y));
  } else {
    const kp = await crypto.subtle.generateKey({name: "ECDH", namedCurve: "P-256"}, true, ["deriveBits"]);
    asPriv = kp.privateKey; asPub = new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey));
  }
  const uaKey = await crypto.subtle.importKey("raw", uaPublic, {name: "ECDH", namedCurve: "P-256"}, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({name: "ECDH", public: uaKey}, asPriv, 256));
  const ikm = await hkdf(authSecret, ecdh, cat(enc.encode("WebPush: info\0"), uaPublic, asPub), 32);
  const salt = opt.salt || crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);
  const data = typeof payload === "string" ? enc.encode(payload) : payload;
  if (data.length > 3993) throw new Error("payload too large");
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const ct = new Uint8Array(await crypto.subtle.encrypt({name: "AES-GCM", iv: nonce}, key, cat(data, new Uint8Array([2]))));
  const rs = new Uint8Array([0, 0, 0x10, 0]);   /* record size 4096, big endian */
  return cat(salt, rs, new Uint8Array([65]), asPub, ct);
}

/* ---------------- VAPID (RFC 8292) ---------------- */
let KC = null;   /* cached {src, jwk, priv, pub} */
async function vapidKeys(env){
  const src = String(env.VAPID_PRIVATE || "").trim();
  if (!src) return null;
  if (KC && KC.src === src) return KC;
  let jwk = null;
  try { jwk = JSON.parse(src); } catch { try { jwk = JSON.parse(new TextDecoder().decode(unb64u(src))); } catch {} }
  if (!jwk || !jwk.d || !jwk.x || !jwk.y) return null;
  jwk = {kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y, d: jwk.d};
  const priv = await crypto.subtle.importKey("jwk", jwk, {name: "ECDSA", namedCurve: "P-256"}, false, ["sign"]);
  KC = {src, jwk, priv, pub: b64u(cat(new Uint8Array([4]), unb64u(jwk.x), unb64u(jwk.y))), jwt: {}};
  return KC;
}
export async function vapidJwt(K, audience, nowMs = Date.now(), subject = "mailto:admin@example.com"){
  const h = b64u(enc.encode(JSON.stringify({typ: "JWT", alg: "ES256"}))), p = b64u(enc.encode(JSON.stringify({aud: audience, exp: Math.floor(nowMs / 1000) + 12 * 3600, sub: subject})));
  const sig = new Uint8Array(await crypto.subtle.sign({name: "ECDSA", hash: "SHA-256"}, K.priv, enc.encode(h + "." + p)));   /* WebCrypto = r||s (64 bytes) = JWT format */
  return h + "." + p + "." + b64u(sig);
}
async function jwtFor(K, env, aud){
  const c = K.jwt[aud];
  if (c && c.exp > Date.now() + 3600e3) return c.v;
  const v = await vapidJwt(K, aud, Date.now(), env.VAPID_SUBJECT || "mailto:admin@example.com");
  K.jwt[aud] = {v, exp: Date.now() + 11 * 3600e3};
  return v;
}

/* push services we accept (the Worker fetches the endpoint, so it must not be an arbitrary URL) */
const PUSH_HOSTS = /^(fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com|[\w-]+\.push\.services\.mozilla\.com|[\w.-]+\.push\.apple\.com|[\w.-]+\.notify\.windows\.com)$/i;   /* v8.5.4 only real push services */
export function okEndpoint(ep){
  try { const u = new URL(ep); return u.protocol === "https:" && !u.port && PUSH_HOSTS.test(u.hostname) && ep.length < 1000; } catch { return false; }
}

async function sendWeb(env, K, d, msg){
  const u = new URL(d.ep);
  const body = await encryptPayload(JSON.stringify({title: msg.title, body: msg.body, link: msg.link, t: Date.now()}), d.p256, d.auth);
  const jwt = await jwtFor(K, env, u.origin);
  const r = await fetch(d.ep, {method: "POST", headers: {"Authorization": `vapid t=${jwt}, k=${K.pub}`, "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", "TTL": "86400", "Urgency": "high"}, body, signal: AbortSignal.timeout(10000)});
  return r.status;
}

const clip = (s, n) => String(s == null ? "" : s).slice(0, n);
const okLink = l => /^(#\/[\w\-./?=&%:]*|msg:[\w\-]+)$/.test(l) ? l : "";

/* alert: target = uid (that user's logged-in devices) or "admins" (every admin device, logged in or not) */
export async function alert(env, target, msg){
  const db = env.DB; if (!db || !target) return;
  const m = {title: clip(msg && msg.title, 80) || "NovaTrade", body: clip(msg && msg.body, 200), link: okLink(clip(msg && msg.link, 200))};
  const rows = target === "admins"
    ? (await db.prepare("SELECT h, kind, ep, p256, auth FROM push_dev WHERE admin = 1 AND live = 1 LIMIT 20").all()).results
    : (await db.prepare("SELECT h, kind, ep, p256, auth FROM push_dev WHERE uid = ? AND live = 1 LIMIT 10").bind(String(target)).all()).results;
  if (!rows || !rows.length) return;
  const t = Date.now(), stmts = [], dead = [];
  let K = null; try { K = await vapidKeys(env); } catch {}
  const jobs = [];
  for (const d of rows){
    if (d.kind === "apk") stmts.push(db.prepare("INSERT INTO pushn_inbox (h, title, body, link, t) VALUES (?, ?, ?, ?, ?)").bind(d.h, m.title, m.body, m.link, t));
    else if (K && d.ep && okEndpoint(d.ep)) jobs.push(sendWeb(env, K, d, m).then(s => { if (s === 404 || s === 410) dead.push(d.h); }, () => {}));
  }
  await Promise.all(jobs);
  for (const h of dead) stmts.push(db.prepare("DELETE FROM push_dev WHERE h = ?").bind(h));
  if (stmts.length) await db.batch(stmts);
}

const short = r => ({h: r.h, uid: r.uid, name: r.name || "", kind: r.kind, admin: !!r.admin, live: !!r.live, created: r.created, seen: r.seen, user: r.uname || ""});

export function routes(R, ctx){
  const {E, limit} = ctx;
  const key = async env => { try { const K = await vapidKeys(env); return K ? K.pub : ""; } catch { return ""; } };

  R["pushn/key"] = async ({env}) => ({key: await key(env)});

  R["pushn/register"] = async ({db, body, me, env}) => {
    await limit(db, "pn:reg:" + me.id, 30, 3600e3);
    const kind = body.kind === "apk" ? "apk" : "web", t = Date.now(), adm = me.role === "admin" ? 1 : 0;
    let ep = "", p256 = "", auth = "";
    if (kind === "web"){
      const s = body.sub || {}, k = s.keys || {};
      if (!okEndpoint(String(s.endpoint || "")) || unb64u(k.p256dh).length !== 65 || unb64u(k.auth).length !== 16) throw new E("Invalid push subscription.", 400);
      ep = s.endpoint; p256 = k.p256dh; auth = k.auth;
    }
    const name = clip(body.name, 60);
    let tok = /^[0-9a-f]{64}$/.test(body.dev || "") ? body.dev : "", h = tok ? await sha(tok) : "";
    const ex = h ? await db.prepare("SELECT h FROM push_dev WHERE h = ?").bind(h).first() : null;
    if (ex) await db.prepare("UPDATE push_dev SET uid = ?, kind = ?, admin = ?, live = 1, ep = ?, p256 = ?, auth = ?, name = ?, seen = ? WHERE h = ?").bind(me.id, kind, adm, ep, p256, auth, name, t, h).run();
    else {
      tok = hexTok(); h = await sha(tok);
      await db.prepare("INSERT INTO push_dev (h, uid, kind, admin, live, ep, p256, auth, name, created, seen) VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?)").bind(h, me.id, kind, adm, ep, p256, auth, name, t, t).run();
      /* same browser re-subscribed with a new token: drop the older rows with the same endpoint; cap 10 devices per user */
      if (ep) await db.prepare("DELETE FROM push_dev WHERE ep = ? AND h <> ?").bind(ep, h).run();
      await db.prepare("DELETE FROM push_dev WHERE uid = ? AND h NOT IN (SELECT h FROM push_dev WHERE uid = ? ORDER BY seen DESC LIMIT 10)").bind(me.id, me.id).run();
    }
    return {dev: tok, key: await key(env)};
  };

  R["pushn/logout"] = async ({db, body, me}) => {
    if (!/^[0-9a-f]{64}$/.test(body.dev || "")) return {ok: true};
    const h = await sha(body.dev);
    if (me.role === "admin") await db.prepare("UPDATE push_dev SET live = 0 WHERE h = ? AND uid = ?").bind(h, me.id).run();
    else await db.prepare("DELETE FROM push_dev WHERE h = ? AND uid = ?").bind(h, me.id).run();
    return {ok: true, kept: me.role === "admin"};
  };

  R["pushn/unregister"] = async ({db, body, me}) => {
    if (/^[0-9a-f]{64}$/.test(body.dev || "")) await db.prepare("DELETE FROM push_dev WHERE h = ? AND uid = ?").bind(await sha(body.dev), me.id).run();
    return {ok: true};
  };

  R["pushn/test"] = async ({db, me, env}) => {
    await limit(db, "pn:test:" + me.id, 10, 3600e3);
    const m = {title: "NovaTrade test", body: "Background notifications work on this device.", link: "#/home"};
    await alert(env, me.role === "admin" ? "admins" : me.id, m);
    return {ok: true};
  };

  R["pushn/devices"] = async ({db, me}) => {
    if (me.role !== "admin") throw new E("Admin only.", 403);
    const r = await db.prepare("SELECT d.*, u.name AS uname FROM push_dev d LEFT JOIN users u ON u.id = d.uid WHERE d.admin = 1 ORDER BY d.seen DESC LIMIT 50").all();
    return {devices: (r.results || []).map(short)};
  };

  R["pushn/remove"] = async ({db, body, me}) => {
    if (me.role !== "admin") throw new E("Admin only.", 403);
    if (!/^[0-9a-f]{64}$/.test(body.h || "")) throw new E("Bad device.", 400);
    await db.prepare("DELETE FROM push_dev WHERE h = ? AND admin = 1").bind(body.h).run();
    return {ok: true};
  };

  /* APK polling: no login, the device token is the credential. ack = highest id the app has shown (those rows are deleted). */
  R["pushn/inbox"] = async ({db, body, ip}) => {
    if (!/^[0-9a-f]{64}$/.test(body.dev || "")) throw new E("Bad device.", 400);
    const h = await sha(body.dev);
    const d = await db.prepare("SELECT h FROM push_dev WHERE h = ?").bind(h).first();
    if (!d) throw new E("Device not registered.", 404);
    await limit(db, "pn:in:" + h, 40, 600e3);
    const ack = Math.max(0, +body.ack || 0), t = Date.now();
    if (ack) await db.prepare("DELETE FROM pushn_inbox WHERE h = ? AND id <= ?").bind(h, ack).run();
    const r = await db.prepare("SELECT id, title, body, link, t FROM pushn_inbox WHERE h = ? ORDER BY id LIMIT 20").bind(h).all();
    await db.prepare("UPDATE push_dev SET seen = ? WHERE h = ? AND seen < ?").bind(t, h, t - 3600e3).run();
    return {items: r.results || [], now: t};
  };
}

/* light cleanup, once an hour (minute 23) */
export async function cron(env, ctx, minute){
  if (minute !== 23 || !env.DB) return;
  const t = Date.now();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM pushn_inbox WHERE t < ?").bind(t - 3 * 864e5),
    env.DB.prepare("DELETE FROM push_dev WHERE seen < ?").bind(t - 120 * 864e5),
    env.DB.prepare("DELETE FROM push_dev WHERE live = 0 AND admin = 0")
  ]);
}
