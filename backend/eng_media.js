/* v9.2 Media files (admin uploads), served same-origin at /media/<key>.
   Used by Admin -> Media: the Withdraw screen video and the API Trade images, per language (settings in gcfg nt_media, public).
   Storage (free, no card needed): Workers KV (binding MEDIA_KV), the file split into 10 MB chunks (KV value max 25 MB, free plan 1 GB total).
   If an R2 bucket is bound as MEDIA it is used instead (no 1 GB cap). File info lives in D1 table media_file (schema_media.sql).
   Upload is in parts, so a 10-minute video never needs one big request:
     admin/media/start {name, type, size}            -> {key, up}
     POST /api/admin/media/part?key&up&n  (raw bytes, exactly 10 MB per part except the last; handled in api.js before JSON parsing) -> {etag}
     admin/media/done  {key, up, parts:[{n, etag}]}  -> {url: "/media/<key>"}
     admin/media/del   {key}
     admin/media/usage {}                            -> {used, cap, store}
   GET /media/<key> supports Range requests (video seeking); KV chunks are kept in the edge cache to save KV reads. */
const TYPES = {"video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov", "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp"};
const MB = 1024 * 1024, CHUNK = 10 * MB;
const MAX_VIDEO = 500 * MB, MAX_IMAGE = 8 * MB, MAX_PART = 20 * MB, KV_CAP = 950 * MB;
const KEY_RE = /^m\/[0-9a-f]{24}\.(mp4|webm|mov|png|jpg|webp)$/;

class ME extends Error { constructor(m, s = 400){ super(m); this.s = s; } }
const store = env => env && env.MEDIA ? "r2" : env && env.MEDIA_KV ? "kv" : "";
const need = env => { const s = store(env); if (!s) throw new ME("Media storage is not set up yet (see SETUP.md: Media storage).", 503); return s; };
const admOnly = me => { if (!me || me.role !== "admin" || me.staff) throw new ME("Not allowed", 403); };
const hex = n => [...crypto.getRandomValues(new Uint8Array(n))].map(x => x.toString(16).padStart(2, "0")).join("");
const ck = (key, n) => "c/" + key + "/" + n;           /* KV chunk key, n = 1.. */
const row = (db, k) => db.prepare("SELECT * FROM media_file WHERE k=?").bind(k).first();
const used = async db => +((await db.prepare("SELECT COALESCE(SUM(size),0) s FROM media_file").first()) || {}).s || 0;

/* tables are created on first use too (the Cloudflare build does not run schema files) */
let ENS = null;
const ensure = db => ENS || (ENS = db.batch([
  db.prepare("CREATE TABLE IF NOT EXISTS media_file (k TEXT PRIMARY KEY, type TEXT NOT NULL, size INTEGER NOT NULL, parts INTEGER NOT NULL DEFAULT 0, done INTEGER NOT NULL DEFAULT 0, by TEXT, ts INTEGER NOT NULL)"),
  db.prepare("CREATE TABLE IF NOT EXISTS media_part (k TEXT NOT NULL, n INTEGER NOT NULL, e TEXT NOT NULL, PRIMARY KEY (k, n))")]).catch(e => { ENS = null; throw e; }));

/* delete a file's KV chunks; true when every delete worked (KV free plan: 1000 deletes a day) */
async function kvDrop(env, key, parts){
  const n = Math.max(+parts || 0, 0); let ok = true;
  for (let i = 1; i <= n; i++) await env.MEDIA_KV.delete(ck(key, i)).catch(() => { ok = false; });
  return ok;
}
/* remove a file and its info; a KV file whose chunks could not all be deleted stays listed (done = -1, still counted in usage) and the cron retries */
async function drop(env, db, r){
  let ok = true;
  if (store(env) === "r2"){ if (r.done === 0) await env.MEDIA.resumeMultipartUpload(r.k, String(r.by).split(":")[1]).abort().catch(() => {}); else await env.MEDIA.delete(r.k); }
  else ok = await kvDrop(env, r.k, r.parts);
  if (ok) await db.batch([db.prepare("DELETE FROM media_file WHERE k=?").bind(r.k), db.prepare("DELETE FROM media_part WHERE k=?").bind(r.k)]);
  else await db.prepare("UPDATE media_file SET done=-1, ts=? WHERE k=?").bind(Date.now(), r.k).run();
  return ok;
}

export function routes(R, ctx){
  const E = ctx.E || ME;
  const wrapE = fn => async a => { try { return await fn(a); } catch (e) { if (e instanceof ME) throw new E(e.message, e.s); throw e; } };
  R["admin/media/start"] = wrapE(async ({body, me, env, db}) => {
    admOnly(me); const s = need(env); await ensure(db);
    const type = String(body.type || "").toLowerCase(), ext = TYPES[type], size = +body.size || 0;
    if (!ext) throw new ME("Use an MP4 / WebM / MOV video or a PNG / JPG / WebP image.");
    const video = type.startsWith("video/");
    if (!(size > 0) || size > (video ? MAX_VIDEO : MAX_IMAGE)) throw new ME(video ? "Video must be smaller than 500 MB." : "Image must be smaller than 8 MB.");
    await ctx.limit(db, "media:" + me.id, 60, 3600e3);
    if (s === "kv"){
      const u = await used(db);
      if (u + size > KV_CAP) throw new ME(`Storage is full (${Math.round(u / MB)} MB of ${Math.round(KV_CAP / MB)} MB used). Remove an old file or upload a smaller video (720p is enough).`);
    }
    const key = "m/" + hex(12) + "." + ext;
    let up;
    if (s === "r2"){
      const mp = await env.MEDIA.createMultipartUpload(key, {httpMetadata: {contentType: type, cacheControl: "public, max-age=31536000, immutable"}, customMetadata: {by: me.id}});
      up = mp.uploadId;
    } else up = hex(8);
    await db.prepare("INSERT INTO media_file (k,type,size,parts,done,by,ts) VALUES (?,?,?,?,0,?,?)").bind(key, type, size, Math.ceil(size / CHUNK), me.id + ":" + up, Date.now()).run();
    return {key, up};
  });
  R["admin/media/done"] = wrapE(async ({body, me, env, db}) => {
    admOnly(me); const s = need(env); await ensure(db);
    const key = String(body.key || ""), up = String(body.up || "");
    if (!KEY_RE.test(key) || !up) throw new ME("Bad upload");
    const r = await row(db, key);
    if (!r || r.by !== me.id + ":" + up) throw new ME("Upload not found. Please upload again.");
    const parts = (Array.isArray(body.parts) ? body.parts : []).map(p => ({partNumber: +p.n, etag: String(p.etag || "")})).filter(p => p.partNumber > 0 && p.etag).sort((a, b) => a.partNumber - b.partNumber);
    if (!parts.length) throw new ME("Nothing was uploaded");
    if (s === "r2") await env.MEDIA.resumeMultipartUpload(key, up).complete(parts);
    else {
      if (parts.length !== r.parts || parts.some((p, i) => p.partNumber !== i + 1)) throw new ME("Some parts are missing. Please upload again.");
      /* part etags are saved in D1 by mediaPart (KV list is eventually consistent, D1 is not) */
      const got = {}; for (const x of (await db.prepare("SELECT n, e FROM media_part WHERE k=?").bind(key).all()).results || []) got[x.n] = x.e;
      if (parts.some(p => got[p.partNumber] !== p.etag)) throw new ME("Some parts are missing. Please upload again.");
    }
    await db.prepare("UPDATE media_file SET done=1, ts=? WHERE k=?").bind(Date.now(), key).run();
    return {url: "/media/" + key};
  });
  R["admin/media/del"] = wrapE(async ({body, me, env, db}) => {
    admOnly(me); const s = need(env);
    const key = String(body.key || "").replace(/^\/media\//, "");
    if (!KEY_RE.test(key)) throw new ME("Bad file");
    await ensure(db);
    const r = await row(db, key);
    if (r) await drop(env, db, r); else if (s === "r2") await env.MEDIA.delete(key);
    return {ok: 1};
  });
  R["admin/media/usage"] = wrapE(async ({me, env, db}) => {
    admOnly(me); await ensure(db);
    const s = store(env);
    return {used: await used(db), cap: s === "kv" ? KV_CAP : 0, store: s};
  });
  R["admin/media/part"] = wrapE(async ({me}) => { admOnly(me); throw new ME("Send the file bytes to this route"); });   /* real handler: mediaPart (raw body) */
}

/* hourly: drop uploads that were started but never finished (older than 1 day) */
export async function cron(env){
  if (!env || !env.DB || !store(env) || new Date().getUTCMinutes() !== 23) return;
  /* unfinished uploads older than a day + files whose delete failed earlier; at most 5 a run (<= 250 KV deletes) */
  const old = await env.DB.prepare("SELECT k, parts, by, done FROM media_file WHERE (done=0 AND ts<?) OR done=-1 LIMIT 5").bind(Date.now() - 864e5).all().catch(() => ({results: []}));
  for (const r of old.results || []){ try { if (!(await drop(env, env.DB, r))) break; } catch { break; } }
}

/* raw part upload; api.js has already checked the session is the admin owner */
export async function mediaPart(request, env, me){
  const s = need(env), u = new URL(request.url);
  const key = u.searchParams.get("key") || "", up = u.searchParams.get("up") || "", n = +u.searchParams.get("n") || 0;
  if (!KEY_RE.test(key) || !up || !(n >= 1 && n <= 10000)) throw new ME("Bad upload part");
  const len = +(request.headers.get("content-length") || 0); if (len > MAX_PART) throw new ME("Part too large", 413);
  if (env.DB) await ensure(env.DB);
  const r = env.DB ? await row(env.DB, key) : null;
  if (!r || r.done || (me && r.by !== me.id + ":" + up)) throw new ME("Upload not found. Please upload again.");
  const buf = await request.arrayBuffer(); if (!buf.byteLength || buf.byteLength > MAX_PART) throw new ME("Part too large or empty", 413);
  if (s === "r2"){
    const part = await env.MEDIA.resumeMultipartUpload(key, up).uploadPart(n, buf);
    return {etag: part.etag};
  }
  /* KV: every part except the last must be exactly CHUNK bytes so a byte offset maps to one chunk */
  if (n > r.parts) throw new ME("Bad upload part");
  const want = n < r.parts ? CHUNK : r.size - CHUNK * (r.parts - 1);
  if (buf.byteLength !== want) throw new ME("Wrong part size. Please upload again.");
  const etag = hex(8);
  await env.MEDIA_KV.put(ck(key, n), buf, {metadata: {e: etag}});
  await env.DB.prepare("INSERT OR REPLACE INTO media_part (k, n, e) VALUES (?, ?, ?)").bind(key, n, etag).run();
  return {etag};
}
export {ME as MediaErr};

/* one KV chunk, through the edge cache (Cache API) to save KV reads */
async function chunk(env, key, n, ctx){
  const cache = typeof caches !== "undefined" ? caches.default : null;
  const ckUrl = "https://media.cache/" + key + "/" + n;
  if (cache){ const hit = await cache.match(ckUrl).catch(() => null); if (hit) return new Uint8Array(await hit.arrayBuffer()); }
  const v = await env.MEDIA_KV.get(ck(key, n), {type: "arrayBuffer", cacheTtl: 86400});
  if (!v) return null;
  if (cache){
    const p = cache.put(ckUrl, new Response(v, {headers: {"cache-control": "public, max-age=31536000, immutable"}})).catch(() => {});
    if (ctx && ctx.waitUntil) ctx.waitUntil(p);
  }
  return new Uint8Array(v);
}

/* GET /media/<key>: the file, with Range support (video seeking) */
export async function mediaGet(request, env, u, ctx){
  try { return await mediaGet0(request, env, u, ctx); }
  catch { return new Response("Not available right now", {status: 503, headers: {"retry-after": "30"}}); }
}
async function mediaGet0(request, env, u, ctx){
  if (request.method !== "GET" && request.method !== "HEAD") return new Response("Method not allowed", {status: 405});
  let key; try { key = decodeURIComponent(u.pathname.slice(7)); } catch { key = ""; }
  const s = store(env);
  if (!s || !KEY_RE.test(key)) return new Response("Not found", {status: 404});
  const range = request.headers.get("range");
  const h = new Headers();
  h.set("accept-ranges", "bytes"); h.set("cache-control", "public, max-age=31536000, immutable");
  h.set("x-content-type-options", "nosniff"); h.set("cross-origin-resource-policy", "same-site");
  if (s === "r2"){
    let rg = null;
    const m = range && /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (m && m[1] !== "" && m[2] !== "" && +m[2] < +m[1]){ h.set("content-range", "bytes */*"); return new Response(null, {status: 416, headers: h}); }
    if (m && m[1] !== "") rg = m[2] !== "" ? {offset: +m[1], length: +m[2] - +m[1] + 1} : {offset: +m[1]};
    else if (m && m[2] !== "") rg = {suffix: +m[2]};
    if (rg){ const hd = await env.MEDIA.head(key); if (!hd) return new Response("Not found", {status: 404});
      if (rg.offset != null && rg.offset >= hd.size){ h.set("content-range", `bytes */${hd.size}`); return new Response(null, {status: 416, headers: h}); }
      if (rg.length != null) rg.length = Math.min(rg.length, hd.size - rg.offset);
      if (rg.suffix != null){ if (!(rg.suffix > 0)){ h.set("content-range", `bytes */${hd.size}`); return new Response(null, {status: 416, headers: h}); } rg = {offset: Math.max(hd.size - rg.suffix, 0)}; } }
    const obj = await env.MEDIA.get(key, rg ? {range: rg} : {});
    if (!obj) return new Response("Not found", {status: 404});
    if (obj.httpMetadata && obj.httpMetadata.contentType) h.set("content-type", obj.httpMetadata.contentType); h.set("etag", obj.httpEtag);
    h.set("cache-control", "public, max-age=31536000, immutable");
    if (rg && obj.range){
      const off = obj.range.offset != null ? obj.range.offset : obj.size - obj.range.suffix, ln = obj.range.length != null ? obj.range.length : obj.range.suffix != null ? obj.range.suffix : obj.size - off;
      h.set("content-range", `bytes ${off}-${off + ln - 1}/${obj.size}`); h.set("content-length", String(ln));
      return new Response(request.method === "HEAD" ? null : obj.body, {status: 206, headers: h});
    }
    h.set("content-length", String(obj.size));
    return new Response(request.method === "HEAD" ? null : obj.body, {status: 200, headers: h});
  }
  /* KV */
  if (env.DB) await ensure(env.DB);
  const r = env.DB ? await row(env.DB, key) : null;
  if (!r || !r.done) return new Response("Not found", {status: 404});
  h.set("content-type", r.type); h.set("etag", '"' + key.slice(2, 26) + '"');
  const size = r.size;
  let a = 0, b = size - 1, partial = false;
  if (range){
    const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (!m || (m[1] === "" && m[2] === "")) { h.set("content-range", `bytes */${size}`); return new Response(null, {status: 416, headers: h}); }
    if (m[1] === ""){ a = Math.max(size - +m[2], 0); }
    else { a = +m[1]; if (m[2] !== "") b = Math.min(+m[2], size - 1); }
    if (a >= size || a > b) { h.set("content-range", `bytes */${size}`); return new Response(null, {status: 416, headers: h}); }
    partial = true;
  }
  /* answer from one chunk at a time: an open range ends at the chunk edge (players then ask for the next part) */
  const n = Math.floor(a / CHUNK) + 1, cs = (n - 1) * CHUNK;
  if (partial) b = Math.min(b, cs + CHUNK - 1);
  else if (r.parts > 1){
    /* full download of a multi-chunk file: stream all chunks */
    h.set("content-length", String(size));
    if (request.method === "HEAD") return new Response(null, {status: 200, headers: h});
    const {readable, writable} = new TransformStream(), w = writable.getWriter();
    const pump = (async () => { try { for (let i = 1; i <= r.parts; i++){ const c = await chunk(env, key, i, ctx); if (!c) throw 0; await w.write(c); } await w.close(); } catch { await w.abort().catch(() => {}); } })();
    if (ctx && ctx.waitUntil) ctx.waitUntil(pump);
    return new Response(readable, {status: 200, headers: h});
  }
  h.set("content-length", String(b - a + 1));
  if (partial) h.set("content-range", `bytes ${a}-${b}/${size}`);
  if (request.method === "HEAD") return new Response(null, {status: partial ? 206 : 200, headers: h});
  const c = await chunk(env, key, n, ctx);
  if (!c) return new Response("Not found", {status: 404});
  return new Response(c.subarray(a - cs, b - cs + 1), {status: partial ? 206 : 200, headers: h});
}
