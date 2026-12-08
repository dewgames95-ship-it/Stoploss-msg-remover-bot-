/* v8.9.2 Telegram admin bot + admin alerts.
   The same bot that reads the signal channels (AT_BOT_TOKEN, webhook /api/apitrade/tg) is also the owner's admin bot:
     - Link: Admin -> API Trade -> Telegram -> "Link my Telegram" gives a one-time code; open the bot and send /start <code>.
       Only linked chats (max 5) get alerts or answers. Anyone else gets "This is a private bot."
     - Alerts (each can be turned off): new sign-up, login, login locked (5 wrong passwords), API connected, app errors, daily report.
       Sign-up / login alerts carry the IP, country flag, region / city, device and "same IP as N other accounts" (multi-account check),
       plus a red flag for countries on the owner's watch list.
     - Commands / buttons: /menu /stats /signups /logins /errors /trades /accounts /channels /due /on /off /panel.
     - Bot added as admin of a channel -> the owner gets a button "Add as signal channel" (name + picture fetched).
   State: gcfg nt_at_tgadm {chats:[{id,name,t}], prefs:{signup,login,lock,connect,errors,daily}, watch:"US,CN", panel, bot, link:{code,exp}}
   Routes (admin): admin/atbot/state, admin/atbot/link, admin/atbot/unlink, admin/atbot/prefs, admin/atbot/test, admin/atbot/signins */
import {atCfg, atSaveCfg, atEnsure, atSetChPic, fetchChan, EXS} from "./eng_apitrade.js";

const now = () => Date.now();
const DAY = 864e5;
const JP = s => { try { return JSON.parse(s); } catch { return null; } };
const esc = s => String(s == null ? "" : s).replace(/[&<>]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;"})[c]);
const r2 = v => Math.round((+v || 0) * 100) / 100;
const fromM = m => (+m || 0) / 1e6;
export const flag = cc => /^[A-Z]{2}$/.test(cc || "") ? String.fromCodePoint(...[...cc].map(c => 0x1F1E6 + c.charCodeAt(0) - 65)) : "🏳️";
const PREF_KEYS = ["signup", "login", "lock", "connect", "errors", "daily", "trade", "key", "comm", "exec"];
const geo = req => { const c = (req && req.cf) || {}; return {ip: (req && req.headers.get("cf-connecting-ip")) || "", cc: String(c.country || (req && req.headers.get("cf-ipcountry")) || "").slice(0, 2).toUpperCase(), region: String(c.region || "").slice(0, 60), city: String(c.city || "").slice(0, 60), dev: ((req && req.headers.get("user-agent")) || "").slice(0, 160)}; };
const devShort = ua => { ua = String(ua || ""); const os = /Android/i.test(ua) ? "Android" : /iPhone|iPad|iOS/i.test(ua) ? "iOS" : /Windows/i.test(ua) ? "Windows" : /Mac OS/i.test(ua) ? "Mac" : /Linux/i.test(ua) ? "Linux" : "Other"; const app = /; wv\)|NovaTradeApp/i.test(ua) ? "App" : /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : /Firefox\//.test(ua) ? "Firefox" : "Browser"; return os + " · " + app; };
const ago = t => { const s = Math.max(0, (now() - t) / 1e3); return s < 90 ? Math.round(s) + "s" : s < 5400 ? Math.round(s / 60) + "m" : s < 129600 ? Math.round(s / 3600) + "h" : Math.round(s / 86400) + "d"; };

async function st(db){ try { const r = await db.prepare("SELECT v FROM gcfg WHERE k = 'nt_at_tgadm'").first(); const v = (r && JP(r.v)) || {}; v.chats = Array.isArray(v.chats) ? v.chats : []; v.prefs = Object.assign(Object.fromEntries(PREF_KEYS.map(k => [k, 1])), v.prefs || {}); return v; } catch { return {chats: [], prefs: Object.fromEntries(PREF_KEYS.map(k => [k, 1]))}; } }
async function save(db, v){ await db.prepare("INSERT OR REPLACE INTO gcfg (k, v, t) VALUES ('nt_at_tgadm', ?, ?)").bind(JSON.stringify(v), now()).run(); }
const watchSet = s => new Set(String(s.watch || "").toUpperCase().split(/[^A-Z]+/).filter(x => x.length === 2));

export async function tg(env, method, p){
  if (!env.AT_BOT_TOKEN) return null;
  const r = await fetch(`https://api.telegram.org/bot${env.AT_BOT_TOKEN}/${method}`, {method: "POST", headers: {"content-type": "application/json"}, body: JSON.stringify(p || {})});
  const j = await r.json().catch(() => ({})); return j.ok ? j.result : null;
}
const send = (env, chat, html, kb) => tg(env, "sendMessage", {chat_id: chat, text: html.slice(0, 4000), parse_mode: "HTML", disable_web_page_preview: true, reply_markup: kb || undefined});

/* send one alert to every linked admin chat (pref kind can be switched off in Admin) */
export async function botAlert(env, kind, html, kb){
  if (!env.AT_BOT_TOKEN) return 0;
  const s = await st(env.DB); if (!s.chats.length || (kind && !s.prefs[kind])) return 0;
  let n = 0; for (const c of s.chats.slice(0, 5)) if (await send(env, c.id, html, kb)) n++;
  return n;
}
/* in-app notification to the owner admins (not team members) */
async function appAlert(env, ctx, title, body, link){
  try { const rows = (await env.DB.prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 5").all()).results; for (const r of rows) await ctx.notify(env.DB, r.id, title, body, "info", link || "#/admin"); } catch {}
}

/* other accounts seen on the same IP (sign-up / login history) */
async function sameIp(db, ip, uid){
  if (!ip) return [];
  try { return (await db.prepare("SELECT DISTINCT u.email FROM acct_log l JOIN users u ON u.id = l.uid WHERE l.ip = ? AND l.uid != ? LIMIT 6").bind(ip, uid).all()).results.map(r => r.email); } catch { return []; }
}
async function whoHtml(env, title, u, g, extra){
  const s = await st(env.DB), w = watchSet(s), others = await sameIp(env.DB, g.ip, u.id);
  const place = [g.city, g.region].filter(Boolean).join(", ");
  return `${title}\n👤 <b>${esc(u.name || "")}</b> · <code>${esc(u.email)}</code>\n🌍 ${flag(g.cc)} ${esc(g.cc || "??")}${place ? " · " + esc(place) : ""}${w.has(g.cc) ? "  🚩 <b>watch-list country</b>" : ""}\n🖥 IP <code>${esc(g.ip || "?")}</code> · ${esc(devShort(g.dev))}` +
    (others.length ? `\n⚠️ Same IP as ${others.length}${others.length > 5 ? "+" : ""} other account(s): ${others.slice(0, 5).map(e => "<code>" + esc(e) + "</code>").join(", ")}` : "") + (extra || "");
}

/* ---------------- bot commands ---------------- */
const MENU = {inline_keyboard: [
  [{text: "📊 Stats", callback_data: "c:stats"}, {text: "🆕 Sign-ups", callback_data: "c:signups"}, {text: "🔐 Logins", callback_data: "c:logins"}],
  [{text: "📈 Trades", callback_data: "c:trades"}, {text: "🏦 My accounts", callback_data: "c:accounts"}, {text: "📣 Channels", callback_data: "c:channels"}],
  [{text: "🐞 Errors", callback_data: "c:errors"}, {text: "💰 Due", callback_data: "c:due"}, {text: "⚙️ On / Off", callback_data: "c:onoff"}],
  [{text: "📅 Last 7 days", callback_data: "c:weekly"}]]};

async function cmd(env, ctx, name){
  const db = env.DB, t = now(); await atEnsure(db);
  const one = async (q, ...b) => { try { return (await db.prepare(q).bind(...b).first()) || {}; } catch { return {}; } };
  const all = async (q, ...b) => { try { return (await db.prepare(q).bind(...b).all()).results; } catch { return []; } };
  if (name === "stats"){
    const c = await atCfg(db);
    const u = await one("SELECT COUNT(*) n, SUM(CASE WHEN created > ? THEN 1 ELSE 0 END) d FROM users", t - DAY);
    const lg = await one("SELECT COUNT(*) n, COUNT(DISTINCT uid) u FROM acct_log WHERE kind = 'login' AND t > ?", t - DAY);
    const a = await one("SELECT SUM(CASE WHEN owner = 0 THEN 1 ELSE 0 END) users, SUM(CASE WHEN owner = 0 AND st = 'ok' THEN 1 ELSE 0 END) ok, SUM(owner) own FROM at_acct WHERE deleted = 0");
    const tr = await one("SELECT SUM(CASE WHEN st = 0 THEN 1 ELSE 0 END) open, SUM(CASE WHEN st = 1 AND t > ? THEN 1 ELSE 0 END) closed, COALESCE(SUM(CASE WHEN st = 1 AND t > ? THEN pnl END),0) pnl FROM at_trade", t - DAY, t - DAY);
    const cm = await one("SELECT COALESCE(SUM(CASE WHEN status = 'paid' AND t > ? THEN taken END),0) paid FROM at_comm", t - DAY);
    const due = await one("SELECT COALESCE(SUM(pend),0) p FROM at_acct WHERE owner = 0");
    const er = await one("SELECT COUNT(*) n FROM errlog WHERE t > ?", t - DAY);
    return `📊 <b>Today (24h)</b>\n👥 Users: <b>${u.n || 0}</b> (+${u.d || 0} new)\n🔐 Logins: ${lg.n || 0} by ${lg.u || 0} users\n🔗 API accounts: ${a.ok || 0} ready / ${a.users || 0} · mine ${a.own || 0}\n📈 Copies: ${tr.open || 0} open · ${tr.closed || 0} closed · PnL ${r2(fromM(tr.pnl)) >= 0 ? "+" : ""}${r2(fromM(tr.pnl))} USDT\n💰 Profit share paid ${r2(fromM(cm.paid))} · due ${r2(fromM(due.p))} USDT\n🐞 App errors: ${er.n || 0}\n⚙️ API Trade is <b>${c.on ? "ON" : "OFF"}</b>`;
  }
  if (name === "signups" || name === "logins"){
    const k = name === "signups" ? "signup" : "login";
    const rows = await all("SELECT l.uid, u.email, l.ip, l.cc, l.city, l.region, l.dev, l.t FROM acct_log l LEFT JOIN users u ON u.id = l.uid WHERE l.kind = ? ORDER BY l.id DESC LIMIT 12", k);
    if (!rows.length) return `No ${name} yet.`;
    const s = await st(db), w = watchSet(s);
    return `${k === "signup" ? "🆕 <b>Latest sign-ups</b>" : "🔐 <b>Latest logins</b>"}\n` + rows.map(r => `${flag(r.cc)} <code>${esc(r.email || r.uid)}</code> · ${esc(r.ip)}${w.has(r.cc) ? " 🚩" : ""} · ${esc([r.city, r.cc].filter(Boolean).join(", "))} · ${esc(devShort(r.dev))} · ${ago(r.t)}`).join("\n");
  }
  if (name === "errors"){
    const rows = await all("SELECT msg, src, page, ver, n, t FROM errlog ORDER BY t DESC LIMIT 10");
    return rows.length ? "🐞 <b>Latest app errors</b>\n" + rows.map(r => `×${r.n} <code>${esc(String(r.msg).slice(0, 120))}</code>\n   ${esc(r.page || "")} · v${esc(r.ver || "?")} · ${ago(r.t)}`).join("\n") : "No app errors. 🎉";
  }
  if (name === "trades"){
    const open = await all("SELECT t.sym, t.side, COUNT(*) n FROM at_trade t WHERE t.st = 0 GROUP BY t.sym, t.side ORDER BY n DESC LIMIT 12");
    const cl = await all("SELECT t.v, t.pnl, t.t, a.owner FROM at_trade t JOIN at_acct a ON a.id = t.acct WHERE t.st = 1 ORDER BY t.t DESC LIMIT 10");
    return "📈 <b>Open copies</b>\n" + (open.length ? open.map(r => `${r.side === "long" ? "🟢" : "🔴"} ${esc(r.sym)} ${r.side.toUpperCase()} × ${r.n}`).join("\n") : "none") +
      "\n\n✅ <b>Last closed</b>\n" + (cl.length ? cl.map(r => { const v = JP(r.v) || {}; const p = r2(fromM(r.pnl)); return `${p >= 0 ? "🟢" : "🔴"} ${esc(v.symbol || v.sym)} ${esc((v.side || "").toUpperCase())} ${p >= 0 ? "+" : ""}${p} USDT${r.owner ? " · mine" : ""} · ${ago(r.t)}`; }).join("\n") : "none");
  }
  if (name === "accounts"){
    const rows = await all("SELECT ex, label, st, paused, last_bal, t FROM at_acct WHERE owner = 1 AND deleted = 0 ORDER BY created");
    return rows.length ? "🏦 <b>My exchange accounts</b>\n" + rows.map(a => { const b = JP(a.last_bal) || {}; return `${a.st === "ok" ? (a.paused ? "⏸" : "✅") : "❌"} <b>${esc((EXS[a.ex] && EXS[a.ex].n) || a.ex)}</b> ${esc(a.label || "")} · futures ${r2(b.futures)} · spot ${r2(b.spot)} USDT · ${ago(a.t)}`; }).join("\n") + "\n\nOpen Admin → API Trade for equity, assets and transfers." : "No accounts in My Accounts yet.";
  }
  if (name === "channels"){
    const c = await atCfg(db);
    const last = await all("SELECT ch, MAX(t) t, COUNT(*) n FROM at_sig WHERE kind = 'signal' GROUP BY ch");
    return c.chans.length ? "📣 <b>Signal channels</b>\n" + c.chans.map(x => { const l = last.find(r => r.ch === x.id); return `• <b>${esc(x.name || "Channel")}</b> <code>${esc(x.id)}</code> · ${l ? l.n + " signals, last " + ago(l.t) : "no signals yet"}`; }).join("\n") : "No channels yet. Add the bot as an admin of your channel, then tap “Add as signal channel”.";
  }
  if (name === "due"){
    const rows = await all("SELECT u.email, SUM(a.pend) p, MAX(a.grace) g, MAX(CASE WHEN a.paused = 2 THEN 1 ELSE 0 END) hold FROM at_acct a LEFT JOIN users u ON u.id = a.uid WHERE a.owner = 0 AND a.pend > 0 GROUP BY a.uid ORDER BY p DESC LIMIT 15");
    return rows.length ? "💰 <b>Profit share due</b>\n" + rows.map(r => `${r.hold ? "⏸" : r.g ? "⏳" : "•"} <code>${esc(r.email)}</code> ${r2(fromM(r.p))} USDT`).join("\n") : "Nothing due. ✅";
  }
  if (name === "on" || name === "off"){
    const c = await atCfg(db); c.on = name === "on" ? 1 : 0; await atSaveCfg(db, c);
    return `⚙️ API Trade is now <b>${c.on ? "ON" : "OFF"}</b>.${c.on ? "" : " Users stop copying; your own accounts keep copying."}`;
  }
  if (name === "weekly"){   /* v8.9.2 last 7 days */
    const w = t - 7 * DAY;
    const u = await one("SELECT COUNT(*) n FROM users WHERE created > ?", w);
    const lg = await one("SELECT COUNT(DISTINCT uid) u FROM acct_log WHERE kind = 'login' AND t > ?", w);
    const ac = await one("SELECT COUNT(*) n FROM at_acct WHERE owner = 0 AND deleted = 0 AND created > ?", w);
    const tr = await one("SELECT COUNT(*) n, SUM(CASE WHEN pnl > 0 THEN 1 ELSE 0 END) win, COALESCE(SUM(pnl),0) p, COALESCE(SUM(CASE WHEN a.owner = 1 THEN t.pnl END),0) mine FROM at_trade t JOIN at_acct a ON a.id = t.acct WHERE t.st = 1 AND t.t > ?", w);
    const cm = await one("SELECT COALESCE(SUM(CASE WHEN status = 'paid' THEN taken END),0) paid FROM at_comm WHERE t > ?", w);
    const sg = await all("SELECT ch, COUNT(*) n FROM at_sig WHERE kind = 'signal' AND t > ? GROUP BY ch ORDER BY n DESC LIMIT 5", w);
    const c = await atCfg(db), cn = id => (c.chans.find(x => x.id === id) || {}).name || id;
    const n = tr.n || 0;
    return `📅 <b>Last 7 days</b>\n👥 New users: <b>${u.n || 0}</b> · active: ${lg.u || 0}\n🔗 New API accounts: ${ac.n || 0}\n📈 Closed copies: ${n} · win ${n ? Math.round(100 * (tr.win || 0) / n) : 0}% · PnL ${r2(fromM(tr.p))} USDT (mine ${r2(fromM(tr.mine))})\n💰 Profit share paid: ${r2(fromM(cm.paid))} USDT` +
      (sg.length ? "\n\n📣 <b>Signals per channel</b>\n" + sg.map(r => `${esc(cn(r.ch))}: ${r.n}`).join("\n") : "");
  }
  return null;
}

async function onUpdate(env, ctx, body){
  const db = env.DB, s = await st(db), ids = (Array.isArray(s.ids) ? s.ids : []).map(String);
  /* v9.1 a chat is allowed when it was linked with a code OR its Telegram user id is in the admin's list (Admin -> API Trade -> Telegram).
     Telegram user ids can't be faked here: the webhook is checked with the secret token (AT_TG_SECRET). */
  const linked = id => s.chats.some(c => String(c.id) === String(id)) || ids.includes(String(id));
  /* bot added to / removed from a channel */
  const mc = body.my_chat_member;
  if (mc && mc.chat && mc.chat.type === "channel"){
    const on = ["administrator", "creator"].includes(mc.new_chat_member && mc.new_chat_member.status);
    const c = await atCfg(db), has = c.chans.some(x => x.id === String(mc.chat.id));
    await botAlert(env, "", on ? `📣 The bot is now an admin of <b>${esc(mc.chat.title || "")}</b> <code>${mc.chat.id}</code>.${has ? " It is already a signal channel." : ""}` : `📣 The bot was removed from <b>${esc(mc.chat.title || "")}</b> <code>${mc.chat.id}</code>. Signals from it stop.`,
      on && !has ? {inline_keyboard: [[{text: "➕ Add as signal channel", callback_data: "addch:" + mc.chat.id}]]} : undefined);
    return;
  }
  const cq = body.callback_query;
  if (cq){
    const chat = cq.message && cq.message.chat && cq.message.chat.id;
    if (!linked(chat) || !linked(cq.from && cq.from.id)){ await tg(env, "answerCallbackQuery", {callback_query_id: cq.id, text: "Not allowed"}); return; }
    const d = String(cq.data || "");
    await tg(env, "answerCallbackQuery", {callback_query_id: cq.id});
    if (d.startsWith("addch:")){
      const id = d.slice(6); if (!/^-?\d{5,20}$/.test(id)) return;
      const c = await atCfg(db); let title = "";
      try { const f = await fetchChan(env, id); title = f.title; if (f.pic) await atSetChPic(db, id, f.pic); } catch {}
      if (!c.chans.some(x => x.id === id)){ c.chans.push({id, name: title || "Channel"}); await atSaveCfg(db, c); }
      await send(env, chat, `✅ <b>${esc(title || id)}</b> is now a signal channel. New posts are copied to the followers.`);
      return;
    }
    if (d === "c:onoff"){ const c = await atCfg(db); await send(env, chat, `⚙️ API Trade is <b>${c.on ? "ON" : "OFF"}</b>.`, {inline_keyboard: [[{text: "✅ Turn ON", callback_data: "c:on"}, {text: "⛔ Turn OFF", callback_data: "c:off"}]]}); return; }
    if (d.startsWith("c:")){ const out = await cmd(env, ctx, d.slice(2)); if (out) await send(env, chat, out, MENU); }
    return;
  }
  const m = body.message;
  if (!m || !m.chat || m.chat.type !== "private") return;
  const text = String(m.text || "").trim(), c0 = (text.split(/\s+/)[0] || "").toLowerCase().replace(/@\w+$/, "").replace(/^\//, "");
  if (c0 === "start" && text.split(/\s+/)[1]){
    try { await ctx.limit(db, "tglink:" + m.chat.id, 5, 900e3); } catch { await send(env, m.chat.id, "Too many tries. Wait 15 minutes."); return; }   /* no code guessing */
    const code = text.split(/\s+/)[1].trim().toUpperCase();
    if (s.link && s.link.code && s.link.exp > now() && code === s.link.code){
      if (!linked(m.chat.id)) s.chats = s.chats.concat([{id: m.chat.id, name: String([m.from.first_name, m.from.username ? "@" + m.from.username : ""].filter(Boolean).join(" ")).slice(0, 60), t: now()}]).slice(-5);
      s.link = null; await save(db, s);
      await send(env, m.chat.id, "✅ <b>Linked.</b> You will get admin alerts here (sign-ups, logins with IP + country, API connects, app errors, daily report). Tap a button:", MENU);
    } else await send(env, m.chat.id, "This code is wrong or expired. Make a new one in Admin → API Trade → Telegram.");
    return;
  }
  if (!linked(m.chat.id)){ await send(env, m.chat.id, "This is a private bot. Your Telegram ID is <code>" + esc(String(m.from && m.from.id || "")) + "</code>. Ask the admin to add it in Admin → API Trade → Telegram."); return; }
  /* v9.1 an allowed id that is not in the alert list yet: add it, so alerts come here too */
  const mute = (Array.isArray(s.mute) ? s.mute : []).map(String);
  if (c0 === "start" && mute.includes(String(m.chat.id))){ s.mute = mute.filter(x => x !== String(m.chat.id)); await save(db, s); }
  if (!s.chats.some(c => String(c.id) === String(m.chat.id)) && s.chats.length < 5 && (c0 === "start" || !mute.includes(String(m.chat.id)))){
    s.chats = s.chats.concat([{id: m.chat.id, name: String([m.from.first_name, m.from.username ? "@" + m.from.username : ""].filter(Boolean).join(" ")).slice(0, 60), t: now()}]); await save(db, s);
    if (c0 === "start"){ await send(env, m.chat.id, "✅ <b>Welcome, admin.</b> You will get admin alerts here. Tap a button:", MENU); return; }
  }
  if (c0 === "panel"){ await send(env, m.chat.id, "🛠 Admin panel", {inline_keyboard: [[s.panel ? {text: "Open admin panel", web_app: {url: s.panel}} : {text: "Open admin panel", url: "https://t.me"}]]}); return; }
  if (c0 === "unlink"){ s.chats = s.chats.filter(c => String(c.id) !== String(m.chat.id));
    /* v9.1 an admin-ID chat keeps command access (remove the ID in the admin panel to block it) but gets no alerts until /start */
    if (ids.includes(String(m.chat.id))) s.mute = [...new Set((Array.isArray(s.mute) ? s.mute : []).map(String).concat(String(m.chat.id)))].slice(-10);
    await save(db, s); await send(env, m.chat.id, ids.includes(String(m.chat.id)) ? "Alerts stopped here. Send /start to get them again." : "Unlinked. No more alerts here."); return; }
  const out = ["start", "menu", "help"].includes(c0) ? "🤖 <b>Admin bot</b>\nPick one:" : await cmd(env, ctx, c0);
  await send(env, m.chat.id, out || "Unknown command. Send /menu.", MENU);
}

/* daily report: once a day after 03:00 UTC */
async function daily(env, ctx){
  const db = env.DB, d = new Date().toISOString().slice(0, 10);
  const r = await db.prepare("SELECT v FROM gcfg WHERE k = 'nt_at_daily'").first().catch(() => null);
  if (r && r.v === JSON.stringify(d)) return;
  await db.prepare("INSERT OR REPLACE INTO gcfg (k, v, t) VALUES ('nt_at_daily', ?, ?)").bind(JSON.stringify(d), now()).run();
  const stats = await cmd(env, ctx, "stats"), acc = await cmd(env, ctx, "accounts");
  await botAlert(env, "daily", "🗓 <b>Daily report</b>\n\n" + stats + "\n\n" + acc, MENU);
  await appAlert(env, ctx, "Daily report", stats.replace(/<[^>]+>/g, "").split("\n").slice(1, 6).join(" · "), "#/admin");
}

/* v8.9.2 weekly report: Mondays after 03:15 UTC (same switch as the daily report) */
async function weekly(env, ctx){
  const db = env.DB, wk = new Date().toISOString().slice(0, 10);
  const r = await db.prepare("SELECT v FROM gcfg WHERE k = 'nt_at_weekly'").first().catch(() => null);
  if (r && r.v === JSON.stringify(wk)) return;
  await db.prepare("INSERT OR REPLACE INTO gcfg (k, v, t) VALUES ('nt_at_weekly', ?, ?)").bind(JSON.stringify(wk), now()).run();
  const rep = await cmd(env, ctx, "weekly");
  await botAlert(env, "daily", "🗓 <b>Weekly report</b>\n\n" + rep, MENU);
  await appAlert(env, ctx, "Weekly report", rep.replace(/<[^>]+>/g, "").split("\n").slice(1, 5).join(" · "), "#/admin");
}

export function routes(R, ctx){
  const {E, limit} = ctx;
  ctx.botAlert = botAlert;   /* other modules (copy engine) send admin alerts through this */
  const adm = me => { if (!me || me.role !== "admin" || me.staff) throw new E("Not allowed", 403); };
  const wrap = (p, fn) => { const o = R[p]; if (o) R[p] = a => fn(o, a); };
  const later = (a, p) => a.wait ? a.wait(p) : p.catch(() => {});

  /* Telegram updates that are not channel posts (private chat, buttons, bot added to a channel) */
  wrap("apitrade/tg", async (o, a) => {
    const res = await o(a);   /* the original checks the secret header (throws 403 otherwise) */
    if (res && res.other && a.env.AT_BOT_TOKEN){ try { await onUpdate(a.env, ctx, a.body); } catch {} }
    return {ok: 1};
  });
  wrap("auth/register", async (o, a) => {
    const res = await o(a), g = geo(a.req), u = Object.assign({}, res.user || {});
    later(a, (async () => {
      const html = await whoHtml(a.env, "🆕 <b>New sign-up</b>", u, g, u.ref ? `\n🎁 Referred by code <code>${esc(u.ref)}</code>` : "");
      await botAlert(a.env, "signup", html);
      await appAlert(a.env, ctx, "New sign-up", `${u.email} · ${flag(g.cc)} ${g.cc} ${g.city || ""} · IP ${g.ip}`, "#/admin");
    })());
    return res;
  });
  wrap("auth/login", async (o, a) => {
    let res; const g = geo(a.req);
    try { res = await o(a); }
    catch (e){
      if (e && e.s === 429){ const em = String(a.body.email || "").trim().toLowerCase().slice(0, 120);
        later(a, (async () => { try { await limit(a.db, "tglk:" + em, 1, 900e3); } catch { return; }
          await botAlert(a.env, "lock", `🚫 <b>Login locked</b> (too many wrong passwords)\n📧 <code>${esc(em)}</code>\n🌍 ${flag(g.cc)} ${esc(g.cc)} ${esc(g.city)} · IP <code>${esc(g.ip)}</code>`); })()); }
      throw e;
    }
    const u = res.user || {};
    later(a, (async () => botAlert(a.env, "login", await whoHtml(a.env, u.role === "admin" ? "🛡 <b>Admin login</b>" : "🔐 <b>Login</b>", u, g)))());
    return res;
  });
  wrap("apitrade/connect", async (o, a) => {
    const res = await o(a);
    later(a, (async () => {
      const ex = (EXS[a.body.ex] && EXS[a.body.ex].n) || a.body.ex, ok = res && res.ok;
      const txt = `${ex} · ${ok ? "ready" : "needs fixing: " + (res.miss || []).map(x => x.label).join(", ")}`;
      await botAlert(a.env, "connect", `🔗 <b>API connected</b>\n👤 <code>${esc(a.me.email)}</code>\n🏦 ${esc(txt)}`);
      await appAlert(a.env, ctx, "API connected", `${a.me.email} · ${txt}`, "#/admin");
    })());
    return res;
  });
  wrap("log/err", async (o, a) => {
    const res = await o(a), msg = String(a.body.msg || "").slice(0, 300);
    if (msg) later(a, (async () => {
      let h = 0; for (const ch of msg) h = (h * 31 + ch.charCodeAt(0)) | 0;
      try { await limit(a.db, "tgerr:" + h, 1, 6 * 3600e3); await limit(a.db, "tgerrall", 20, 3600e3); } catch { return; }   /* the same error once per 6h, max 20 an hour */
      await botAlert(a.env, "errors", `🐞 <b>App error</b>\n<code>${esc(msg)}</code>\n📄 ${esc(String(a.body.page || "").slice(0, 80))} · v${esc(String(a.body.ver || "?").slice(0, 20))}\n🖥 ${esc(devShort(a.req.headers.get("user-agent")))} · ${flag(geo(a.req).cc)}`);
    })());
    return res;
  });

  /* ---------------- admin routes ---------------- */
  R["admin/atbot/state"] = async ({db, me, env}) => {
    adm(me); const s = await st(db);
    return {token: !!env.AT_BOT_TOKEN, bot: s.bot || "", chats: s.chats.map(c => ({id: String(c.id), name: c.name, t: c.t})), prefs: s.prefs, watch: s.watch || "", panel: s.panel || "", ids: Array.isArray(s.ids) ? s.ids : []};
  };
  /* v9.1 admin Telegram user ids that may use the bot without a link code (max 5, digits only) */
  R["admin/atbot/ids"] = async ({db, body, me}) => {
    adm(me); const s = await st(db);
    const list = (Array.isArray(body.ids) ? body.ids : String(body.ids || "").split(/[\s,]+/)).map(x => String(x).trim()).filter(Boolean);
    for (const x of list) if (!/^\d{4,15}$/.test(x)) throw new E("A Telegram ID has only digits, like 123456789");
    s.ids = [...new Set(list)].slice(0, 5);
    const keep = new Set(s.ids); s.chats = s.chats.filter(c => keep.has(String(c.id)) || !s.idsOld || !s.idsOld.includes(String(c.id)));
    s.idsOld = s.ids.slice(); await save(db, s);
    return {ok: 1, ids: s.ids};
  };
  R["admin/atbot/link"] = async ({db, me, env}) => {
    adm(me); if (!env.AT_BOT_TOKEN) throw new E("Set the Worker secret AT_BOT_TOKEN first.", 503);
    const s = await st(db);
    if (!s.bot){ const b = await tg(env, "getMe"); if (b) s.bot = b.username; }
    const code = [...crypto.getRandomValues(new Uint8Array(6))].map(x => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[x % 32]).join("");
    s.link = {code, exp: now() + 15 * 60e3}; await save(db, s);
    return {code, bot: s.bot || "", url: s.bot ? `https://t.me/${s.bot}?start=${code}` : "", exp: s.link.exp};
  };
  R["admin/atbot/unlink"] = async ({db, body, me}) => { adm(me); const s = await st(db); s.chats = s.chats.filter(c => String(c.id) !== String(body.id)); await save(db, s); return {ok: 1}; };
  R["admin/atbot/prefs"] = async ({db, body, me}) => {
    adm(me); const s = await st(db);
    if (body.prefs && typeof body.prefs === "object") for (const k of PREF_KEYS) if (k in body.prefs) s.prefs[k] = body.prefs[k] ? 1 : 0;
    if (body.watch != null) s.watch = [...watchSet({watch: body.watch})].slice(0, 60).join(",");
    await save(db, s); return {prefs: s.prefs, watch: s.watch || ""};
  };
  R["admin/atbot/test"] = async ({me, env}) => { adm(me); const n = await botAlert(env, "", "✅ Test alert from the admin panel.", MENU); if (!n) throw new E("No linked Telegram chat yet (or the bot token is missing)."); return {sent: n}; };
  /* sign-ups / logins with IP + place, and how many accounts share the IP (multi-account / fake sign-up check) */
  R["admin/atbot/signins"] = async ({db, body, me}) => {
    if (!me || me.role !== "admin") throw new E("Not allowed", 403);
    const kind = ["signup", "login"].includes(body.kind) ? body.kind : "";
    const rows = (await db.prepare(`SELECT l.uid, u.email, u.name, l.kind, l.ip, l.cc, l.region, l.city, l.dev, l.t FROM acct_log l LEFT JOIN users u ON u.id = l.uid WHERE l.kind IN ('signup','login') ${kind ? "AND l.kind = ?" : ""} ORDER BY l.id DESC LIMIT 200`).bind(...(kind ? [kind] : [])).all().catch(() => ({results: []}))).results;
    const ips = [...new Set(rows.map(r => r.ip).filter(Boolean))].slice(0, 90), cnt = {};
    if (ips.length){ try { for (const r of (await db.prepare(`SELECT ip, COUNT(DISTINCT uid) n FROM acct_log WHERE ip IN (${ips.map(() => "?").join(",")}) GROUP BY ip`).bind(...ips).all()).results) cnt[r.ip] = r.n; } catch {} }
    const s = await st(db), w = watchSet(s);
    return {list: rows.map(r => Object.assign(r, {flag: flag(r.cc), dev: devShort(r.dev), sameIp: Math.max(0, (cnt[r.ip] || 1) - 1), watch: w.has(r.cc)})), watch: s.watch || ""};
  };
}

export async function cron(env, ctx, minute){
  if (!env.AT_BOT_TOKEN) return;
  const d = new Date();
  if (d.getUTCHours() === 3 && minute >= 5 && minute < 15){ try { await daily(env, ctx); } catch {} }
  if (d.getUTCDay() === 1 && d.getUTCHours() === 3 && minute >= 15 && minute < 25){ try { await weekly(env, ctx); } catch {} }
}
