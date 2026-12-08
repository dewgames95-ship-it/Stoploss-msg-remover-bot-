/* v7.7 Cloud: accounts + data sync with the NovaTrade backend (Cloudflare Pages Functions + D1, same origin /api).
   On when the site runs on a Cloudflare host (*.pages.dev or CONFIG.CLOUD_HOSTS). Anywhere else (GitHub Pages, localhost, tests) the
   app stays device-only exactly as before.
   How it works: the app keeps using localStorage. This module
     - scans the synced keys every few seconds and pushes what changed (gzip),
     - pulls changes from the server (other devices, admin settings, admin messages, KYC decisions) every 20 s,
     - applies another device's app data through a reload (stash in sessionStorage, written here before the store loads).
   Key classes (must match functions/api/[[path]].js):
     CFG     global settings: everyone reads, admin writes
     CFGA    admin-only settings
     REC     shared records (one row per item): users write their own, admin all
     ACC     nt_accounts: managed by the server (own account, or every account for the admin)
     DEVICE  never leaves this device (session, AI key, caches, UI flags)
     user    everything else under nt* / novatrade_* : private per user */
(function(){
const C = window.CONFIG || {};
const host = location.hostname;
const ON = (!navigator.webdriver || (() => { try { return localStorage.getItem("nt_cloudtest") === "1"; } catch { return false; } })()) && !!host && !/(^localhost$|^127\.|^0\.0\.0\.0$|^\[|\.github\.io$|^192\.168\.|^10\.)/.test(host) && C.CLOUD !== false;
/* v7.7.1: on for any real host (workers.dev, pages.dev, your own domain) so the same build works anywhere the Worker serves it.
   Off on GitHub Pages, localhost and LAN IPs (device-only mode). Force off with CONFIG.CLOUD = false. */
const CFG = new Set(["nt_admin", "nt_brand", "nt_banners", "nt_adm_fin", "nt_adm_rw", "nt_adm_ref", "nt_media"]);
const CFGA = new Set(["nt_adm_notes", "nt_adm_feedL", "nt_adm_seen"]);
const REC = new Set(["nt_adm_feed", "nt_kyc_req", "nt_adm_msgq", "nt_adm_inbox"]);
const ACC = "nt_accounts", SESS = "nt_session", META = "nt_cloud", STASH = "nt_cloud_stash", VIEW = "nt_cloud_view", FLAGS = "nt_cloud_flags";
const DEVICE = /^(nt\.i18n.*|nt\.i18nscan|nt_apitrade|tr_guest_uid|nt_sim_v\d+|synth_px_v1|nt_session|nt_cloud.*|nt_ai_cfg|nt_aikey_saved|nt_onb.*|nt_guest|nt_ret|nt_authtest|nt_usdtusd|nt_fx|nt_okx_h|nt_predict_cache|nt_nl_pend|nt_adminmode|nt_admview|nt_ai_ret|nt_racer_ready|ntIg.*|ntList|ntEmpty|ntBanner|nt_ai_usage|nt_pubbrand)$/;
const isUser = k => /^(novatrade_|nt|tr_|draw_|opMode$|opChart$)/.test(k) && !DEVICE.test(k) && !CFG.has(k) && !CFGA.has(k) && !REC.has(k) && k !== ACC;
const synced = k => isUser(k) || CFG.has(k) || CFGA.has(k) || REC.has(k) || k === ACC;
const LS = localStorage;
const get = k => { try { return LS.getItem(k); } catch { return null; } };
const set = (k, v) => { try { v == null ? LS.removeItem(k) : LS.setItem(k, v); return true; } catch { return false; } };
const jp = (s, d) => { try { const v = JSON.parse(s); return v == null ? d : v; } catch { return d; } };

if (ON) C.API_URL = location.origin;

/* ---------- boot: apply a stash left by login / logout / another device's data (runs before the store loads) ---------- */
let postBoot = null;
if (ON){
  let st = null; try { st = jp(sessionStorage.getItem(STASH), null); sessionStorage.removeItem(STASH); } catch {}
  if (st){
    if (st.wipe) wipeLocal();
    if (st.wipeUser){ const ks = []; for (let i = 0; i < LS.length; i++){ const k = LS.key(i); if (k && isUser(k)) ks.push(k); } ks.forEach(k => set(k, null)); }
    if (st.view !== undefined) set(VIEW, st.view ? JSON.stringify(st.view) : null);
    for (const [k, v] of Object.entries(st.set || {})) set(k, v);
    if (st.meta) set(META, JSON.stringify(st.meta));
    if (st.profile) postBoot = st.profile;
  }
}
function wipeLocal(){
  try { LS.removeItem("nt_apitrade"); } catch {}   /* v8.9.2 device-only API Trade data goes on logout too */
  const ks = []; for (let i = 0; i < LS.length; i++){ const k = LS.key(i); if (k && synced(k)) ks.push(k); }
  ks.forEach(k => set(k, null)); set(META, null);
}

/* ---------- helpers ---------- */
async function gz(s){
  const cs = new Blob([s]).stream().pipeThrough(new CompressionStream("gzip"));
  const b = new Uint8Array(await new Response(cs).arrayBuffer());
  let out = ""; for (let i = 0; i < b.length; i += 0x8000) out += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
  return "z:" + btoa(out);
}
async function gunz(v){
  if (v == null) return null;
  if (!String(v).startsWith("z:")) return String(v);
  const bin = atob(String(v).slice(2)), b = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
  const ds = new Blob([b]).stream().pipeThrough(new DecompressionStream("gzip"));
  return await new Response(ds).text();
}
function hsh(s){ if (s == null) return "-"; let h = 2166136261 >>> 0; for (let i = 0; i < s.length; i++){ h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h.toString(36) + "." + s.length; }
const sess = () => jp(get(SESS), null);
const token = () => (sess() || {}).token || "";

/* v8.6 the login lives in an HttpOnly cookie set by the server; the app keeps only a marker ("c.<user id>").
   An older stored token is sent once as Bearer, the server answers with the cookie and the copy here is replaced by the marker. */
const realTok = t => /^[0-9a-f]{64}$/.test(t || "");
/* v8.6.1 the same call (same route + same body) sent again while the first is still running gets the first one's answer:
   fast double taps and repeated clicks never reach the server twice */
const INFL = new Map();
function api(path, body = {}, tok = token()){
  const k = path + "|" + JSON.stringify(body || {}), p0 = INFL.get(k); if (p0) return p0;
  const p = api0(path, body, tok).finally(() => INFL.delete(k)); INFL.set(k, p); return p;
}
async function api0(path, body = {}, tok = token()){
  const r = await fetch("/api/" + path, {method: "POST", credentials: "same-origin", headers: {"content-type": "application/json", ...(realTok(tok) ? {authorization: "Bearer " + tok} : {})}, body: JSON.stringify(body), keepalive: JSON.stringify(body).length < 60000});
  const j = await r.json().catch(() => ({}));
  if (r.ok && realTok(tok) && tok === token()){ const s = sess(); if (s){ s.token = "c." + s.id; set(SESS, JSON.stringify(s)); } }
  /* v8.6: 428 = the server needs the 6-digit Fund Password (withdraw, Locked Earn early, admin money). "FP_SET:" = none set yet: js/srv-acct.js shows the set-up form. Ask, then send again with it */
  if (r.status === 428 && window.ASK_FP){ const fp = await window.ASK_FP(j.error); if (fp) return api(path, Object.assign({}, body, {fundpass: fp}), tok); const e = new Error("Cancelled"); e.status = 428; e.cancel = true; throw e; }
  if (!r.ok || j.error){ const e = new Error(j.error || "Network error. Please try again."); e.status = r.status; throw e; }
  return j;
}

/* meta: {since, h:{key:hash}, r:{recKey:{id:hash}}, a:{uid:hash}} — what the server already has */
const meta = () => { const m = Object.assign({since: 0, h: {}, r: {}, a: {}, t: {}}, jp(get(META), {})); m.t = m.t || {}; return m; };
const saveMeta = m => set(META, JSON.stringify(m));

/* records <-> localStorage values */
const isMap = k => k === "nt_adm_inbox";
function recItems(k, val){
  const v = jp(val, isMap(k) ? {} : []), out = {};
  if (isMap(k)){ if (v && typeof v === "object") for (const [id, x] of Object.entries(v)) out[id] = {uid: id, s: JSON.stringify(x)}; }
  else if (Array.isArray(v)) for (const x of v) if (x && x.id) out[x.id] = {uid: x.uid || "", s: JSON.stringify(x)};
  return out;
}
function recValue(k, items){
  if (isMap(k)){ const o = {}; for (const [id, x] of Object.entries(items)) o[id] = jp(x.s, []); return JSON.stringify(o); }
  return JSON.stringify(Object.values(items).map(x => jp(x.s, null)).filter(Boolean).sort((a, b) => (b.t || 0) - (a.t || 0)));
}

/* ---------- push: what changed locally since the last sync ---------- */
let busy = false, stop = false, lastPull = 0, lastPush = 0;
async function push(){
  const me = sess(); if (!me || !me.token) return;
  const m = meta(), docs = [], cfg = [], recs = [], accounts = [];
  const admin = (jp(get(ACC), []).find(x => x.id === me.id) || {}).role === "admin";
  const keys = new Set(Object.keys(m.h)); for (let i = 0; i < LS.length; i++){ const k = LS.key(i); if (k && (isUser(k) || (admin && (CFG.has(k) || CFGA.has(k))))) keys.add(k); }
  for (const k of keys){
    if (!(isUser(k) || CFG.has(k) || CFGA.has(k))) continue;
    if (!admin && (CFG.has(k) || CFGA.has(k))) continue;
    const v = get(k), h = hsh(v); if (m.h[k] === h) continue;
    const enc = v == null ? null : await gz(v);
    (isUser(k) ? docs : cfg).push(isUser(k) ? {k, v: enc, base: m.t[k] || 0, _h: h} : {k, v: enc, _h: h});
  }
  for (const k of REC){
    const cur = recItems(k, get(k)), old = m.r[k] || {};
    for (const [id, x] of Object.entries(cur)){ const h = hsh(x.s); if ((old[id] || [])[0] !== h) recs.push({k, id, uid: x.uid, v: await gz(x.s), _h: [h, x.uid]}); }
    for (const id of Object.keys(old)) if (!cur[id]) recs.push({k, id, uid: admin ? (old[id][1] || "") : me.id, v: null, _h: null});
  }
  for (const a of jp(get(ACC), [])){ if (!a || !a.id) continue; const h = hsh(JSON.stringify(a)); if (m.a[a.id] !== h) accounts.push(Object.assign({}, a, {_h: h})); }
  /* admin: AI settings (key included) live on the server so users can use the assistant */
  if (admin){ const ac = get("nt_ai_cfg"), h = hsh(ac); if (ac && m.h.nt_ai_cfg !== h){ const c = jp(ac, {}); await api("admin/aiconfig", c); const m1 = meta(); m1.h.nt_ai_cfg = h; saveMeta(m1); } }
  const view = viewing();
  if (view && docs.length){   /* "View as user": the admin's edits are saved to that user's account */
    for (const d of docs) await api("admin/setdoc", {uid: view.uid, k: d.k, v: d.v});
    const m1 = meta(); for (const d of docs) m1.h[d.k] = d._h; saveMeta(m1); docs.length = 0;
  }
  if (!docs.length && !cfg.length && !recs.length && !accounts.length) return;
  const strip = l => l.map(({_h, ...x}) => x);
  const res = await api("sync/push", {docs: strip(docs), cfg: strip(cfg), recs: strip(recs), accounts: strip(accounts)});
  const m2 = meta(), cf = new Set(res.conflicts || []);
  for (const d of docs) if (!cf.has(d.k)){ m2.h[d.k] = d._h; m2.t[d.k] = res.now; }
  for (const d of cfg) m2.h[d.k] = d._h;
  for (const r of recs){ const o = (m2.r[r.k] ||= {}); if (r._h) o[r.id] = r._h; else delete o[r.id]; }
  for (const a of accounts) m2.a[a.id] = a._h;
  saveMeta(m2);
  if (cf.size) await pull(false);   /* newer copy on the server: load it (this device's last few seconds of changes to that part are dropped) */
}

/* ---------- pull: server changes since the last pull ---------- */
const RUN_KEYS = () => [get("nt_mode") === "real" ? "novatrade_real_v1" : "novatrade_v1"];
async function pull(full){
  const me = sess(); if (!me || !me.token) return;
  const m = meta(), since = full ? 0 : m.since;
  const j = await api("sync/pull", {since});
  const reload = {};
  if (j.flags) set(FLAGS, JSON.stringify(j.flags));
  for (const [k, d] of Object.entries(viewing() ? {} : (j.docs || {}))){
    if (DEVICE.test(k)) continue;          /* v8.5: device-only (app language and its dictionary), old server copies are ignored */
    const v = await gunz(d.v), h = hsh(v);
    m.t[k] = Math.max(m.t[k] || 0, d.t);
    if (m.h[k] === h) continue;          /* the server has what this device last sent */
    m.h[k] = h;
    if (!full && (RUN_KEYS().includes(k) || /^nt_(racer|predict|copy|apitrade)/.test(k))) reload[k] = v; else set(k, v);
  }
  for (const [k, d] of Object.entries(j.cfg || {})){ const v = await gunz(d.v); m.h[k] = hsh(v); set(k, v); }
  for (const [k, rows] of Object.entries(j.recs || {})){
    const cur = recItems(k, get(k)), mk = (m.r[k] ||= {});
    for (const r of rows){
      if (r.v == null){ delete cur[r.id]; delete mk[r.id]; continue; }
      const s = await gunz(r.v); cur[r.id] = {uid: r.uid, s}; mk[r.id] = [hsh(s), r.uid];
    }
    set(k, recValue(k, cur));
  }
  if ((j.accounts || []).length || full){
    const list = full ? [] : jp(get(ACC), []);
    for (const a of j.accounts || []){ const i = list.findIndex(x => x.id === a.id); if (i >= 0) list[i] = Object.assign({}, list[i], a); else list.push(a); m.a[a.id] = hsh(JSON.stringify(i >= 0 ? list[i] : a)); }
    if (j.me && !list.some(x => x.id === j.me.id)) list.push(j.me);
    set(ACC, JSON.stringify(list));
  }
  if (j.real && !viewing()) try { Cloud.onReal && Cloud.onReal(j.real); } catch {}
  m.since = j.now; saveMeta(m); lastPull = Date.now();
  try { U.bus.emit("admin"); U.bus.emit("notifs"); U.bus.emit("kyc"); U.bus.emit("rewards"); } catch {}
  if (Object.keys(reload).length){
    stop = true;
    try { sessionStorage.setItem(STASH, JSON.stringify({set: reload, meta: m})); } catch {}
    location.reload();
  }
}

let again = false;
async function cycle(force){
  if (!ON || stop || !token()) return;
  if (busy){ if (force) again = true; return; }   /* a forced sync during a running one runs right after it */
  busy = true;
  try {
    try { summary(); } catch {}
    /* free plan: D1 allows 100k row writes a day, so changes are sent at most every 15 s (and right away when the app goes to background) */
    if (force || Date.now() - lastPush > 15000){ lastPush = Date.now(); await push(); }
    if (force || Date.now() - lastPull > 20000) await pull(false);
    Cloud.ok = true;
  } catch (e) {
    Cloud.ok = false;
    if (e.cancel) lastPush = Date.now() + 45000;   /* v9.3 the owner closed the Fund Password prompt for saving settings: ask again in about a minute, not every 15 s */
    if (e.status === 401 || e.status === 403) end(e.message);
  } finally { busy = false; if (again){ again = false; setTimeout(() => cycle(true), 0); } }
}

/* ---------- login / register / logout ---------- */
async function begin(res, profile, go){
  stop = true;
  const s = {id: res.user.id, token: realTok(res.token) ? res.token : "c." + res.user.id, t: Date.now()};
  /* full pull with the new token, then reload with the data written before the store loads */
  const j = await api("sync/pull", {since: 0}, s.token);
  const st = {wipe: true, view: null, set: {[SESS]: JSON.stringify(s), [FLAGS]: JSON.stringify(j.flags || {})}, meta: {since: j.now, h: {}, r: {}, a: {}}};
  st.meta.t = {};
  for (const [k, d] of Object.entries(j.docs || {})){ const v = await gunz(d.v); st.set[k] = v; st.meta.h[k] = hsh(v); st.meta.t[k] = d.t; }
  for (const [k, d] of Object.entries(j.cfg || {})){ const v = await gunz(d.v); st.set[k] = v; st.meta.h[k] = hsh(v); }
  for (const [k, rows] of Object.entries(j.recs || {})){
    const cur = {}, mk = (st.meta.r[k] = {});
    for (const r of rows){ if (r.v == null) continue; const x = await gunz(r.v); cur[r.id] = {uid: r.uid, s: x}; mk[r.id] = [hsh(x), r.uid]; }
    st.set[k] = recValue(k, cur);
  }
  const list = (j.accounts || []).slice(); if (j.me && !list.some(x => x.id === j.me.id)) list.push(j.me);
  list.forEach(a => st.meta.a[a.id] = hsh(JSON.stringify(a)));
  st.set[ACC] = JSON.stringify(list);
  if (profile) st.profile = profile;
  sessionStorage.setItem(STASH, JSON.stringify(st));
  location.hash = go || "#/home";
  location.reload();
}
async function login(email, pass, go){ const r = await api("auth/login", {email, pass}, ""); await begin(r, r.user.role === "admin" ? null : {name: r.user.name, email: r.user.email}, r.user.role === "admin" ? "#/admin" : go); }
async function register(name, email, pass, ref, go){ const r = await api("auth/register", {name, email, pass, ref}, ""); await begin(r, {name: r.user.name, email: r.user.email, joined: r.user.createdAt, refBy: r.user.ref || undefined, _new: true}, go); }
async function logout(){
  stop = true;
  try { await push(); } catch {}
  try { await api("auth/logout"); } catch {}
  try { sessionStorage.setItem(STASH, JSON.stringify({wipe: true})); } catch {}
  set(SESS, null);
  location.hash = "#/login"; location.reload();
}
function end(msg){
  stop = true;
  try { sessionStorage.setItem(STASH, JSON.stringify({wipe: true})); sessionStorage.setItem("nt_cloud_msg", msg || ""); } catch {}
  set(SESS, null);
  location.hash = "#/login"; location.reload();
}
async function setPass(uid, pass){ return api("admin/setpass", {uid, pass}); }
async function userDocs(uid, full){ const j = await api("admin/userdocs", {uid}); const o = {}, t = {}; for (const [k, d] of Object.entries(j.docs || {})){ o[k] = await gunz(d.v); t[k] = d.t; } return full ? {docs: o, t, sessions: j.sessions || []} : o; }
async function restoreDoc(uid, k, v){ return api("admin/setdoc", {uid, k, v: v == null ? null : await gz(v)}); }

function viewing(){ return jp(get(VIEW), null); }
/* admin opens a user's data (server copy) in this app; edits go to that user's account until Exit */
async function viewUser(u){
  stop = true;
  try { await push(); } catch {}
  const docs = await userDocs(u.id), m = meta();
  const st = {wipeUser: true, set: {}, view: {uid: u.id, name: u.name || "", email: u.email || ""}, meta: Object.assign(m, {h: Object.fromEntries(Object.entries(m.h).filter(([k]) => !isUser(k)))})};
  for (const [k, v] of Object.entries(docs)){ st.set[k] = v; st.meta.h[k] = hsh(v); }
  if (!docs.novatrade_v1 && !docs.novatrade_real_v1) st.set.novatrade_v1 = JSON.stringify({profile: {name: u.name || "", email: u.email || ""}});
  sessionStorage.setItem(STASH, JSON.stringify(st));
  location.hash = "#/admin/user/" + u.id; location.reload();
}
async function exitView(go){
  stop = true;
  try { await push(); } catch {}
  const s = sess(); await begin({token: s.token, user: {id: s.id}}, null, go || "#/admin/users");
}
function aiOn(){ return ON && !!token() && !!(jp(get(FLAGS), {}) || {}).ai; }
async function ai(body){ return api("ai/chat", body); }
/* own account summary for the admin user list (balance, last active, account mode); at most every 5 minutes */
let sumT = 0;
function summary(){
  const U = window.U; if (!U || !U.store || viewing() || Date.now() - sumT < 300000) return;
  const me = sess(); if (!me) return; const l = jp(get(ACC), []), a = l.find(x => x.id === me.id); if (!a || a.role === "admin") return;
  sumT = Date.now();
  let bal = 0; try { const w = U.store.s.wallets || {}; bal = Math.round(Object.values(w).reduce((x, y) => x + (+y || 0), 0) * 100) / 100; } catch {}
  a.lastActive = Date.now(); a.bal = bal; a.acct = get("nt_mode") === "real" ? "real" : "demo";
  set(ACC, JSON.stringify(l));
}

const Cloud = window.Cloud = {on: ON, ok: null, login, register, logout, setPass, userDocs, sync: () => cycle(true), synced, isUser, viewing, viewUser, exitView, aiOn, ai, restoreDoc, token, call: (p, b) => api(p, b)};

if (ON){
  setInterval(() => { if (!document.hidden) cycle(false); }, 4000);
  document.addEventListener("visibilitychange", () => cycle(true));
  addEventListener("pagehide", () => { if (!stop) cycle(true); });
  addEventListener("load", () => {
    if (postBoot) try { const p = U.store.s.profile; const n = postBoot._new; delete postBoot._new; Object.keys(postBoot).forEach(k => postBoot[k] === undefined && delete postBoot[k]); if (n || !p.name || p.name === "Trader") Object.assign(p, postBoot); else Object.assign(p, {email: postBoot.email}); U.store.saveNow(); } catch {}
    let msg = ""; try { msg = sessionStorage.getItem("nt_cloud_msg") || ""; sessionStorage.removeItem("nt_cloud_msg"); } catch {}
    if (msg) setTimeout(() => { try { U.toast(msg, "err"); } catch {} }, 600);
    setTimeout(() => cycle(true), 800);
    const v = viewing();
    if (v){
      const bar = document.createElement("div"); bar.className = "cv-bar"; bar.setAttribute("role", "status");
      bar.innerHTML = `<span>Viewing <b></b> (server data)</span><button type="button">Exit</button>`;
      bar.querySelector("b").textContent = v.name || v.email || v.uid;
      bar.querySelector("button").onclick = () => { bar.querySelector("button").disabled = true; exitView(); };
      document.body.appendChild(bar); document.body.classList.add("cv-on");
    }
  });
}
})();
