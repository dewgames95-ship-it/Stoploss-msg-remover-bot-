/* v8.9.2 Telegram admin bot + admin alerts.
   The same bot that reads the signal channels (AT_BOT_TOKEN, webhook /api/apitrade/tg) is also the owner's admin bot:
     - Link: Admin -> API Trade -> Telegram -> "Link my Telegram" gives a one-time code; open the bot and send /start <code>.
       Only linked chats (max 5) get alerts or answers. Anyone else gets "This is a private bot."
     - Alerts (each can be turned off): new sign-up, login, login locked (5 wrong passwords), API connected, app errors, daily report.
       Sign-up / login alerts carry the IP, country flag, region / city, device and "same IP as N other accounts" (multi-account check),
       plus a red flag for countries on the owner's watch list.
     - Commands / buttons: /menu /stats /stats /users /signups /logins /deposits /withdrawals /wallets /trades /accounts /channels /due /errors /tickets /report /onoff /help /panel.
       v9.3: buttons edit the same message, lists have ◀️ ▶️ pages, persistent reply keyboard, HTML text, India time (IST). Private admin chats only.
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
  return `${title}\n──────────────\n👤 Name: <b>${esc(u.name || "")}</b>\n📧 Email: <code>${esc(u.email)}</code>\n🌍 ${flag(g.cc)} ${esc(g.cc || "??")}${place ? " · " + esc(place) : ""}${w.has(g.cc) ? "  🚩 <b>watch-list country</b>" : ""}\n🖥 IP: <code>${esc(g.ip || "?")}</code> · ${esc(devShort(g.dev))}\n🕒 ${IST(now())}` +
    (others.length ? `\n⚠️ Same IP as ${others.length}${others.length > 5 ? "+" : ""} other account(s): ${others.slice(0, 5).map(e => "<code>" + esc(e) + "</code>").join(", ")}` : "") + (extra || "");
}

/* ---------------- bot views (v9.3) ---------------- */
/* Every section is a view(name, page, arg) -> {t: html, kb: inline rows}. A button tap EDITS the same message (editMessageText),
   a typed command / reply-keyboard tap sends one new message. Callback data is validated (CB_*) and only admin private chats are served. */
const PER = 6, SEP = "──────────────";
const IST = t => { try { return new Date(t).toLocaleString("en-GB", {timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false}) + " IST"; } catch { return new Date(t).toISOString().slice(0, 16).replace("T", " ") + " UTC"; } };
const istDay0 = t => Math.floor((t + 19800e3) / DAY) * DAY - 19800e3;   /* midnight India time */
const usd = v => (r2(v) >= 0 ? "" : "-") + Math.abs(r2(v)).toLocaleString("en-US", {maximumFractionDigits: 2}) + " USDT";
const sgn = v => (r2(v) >= 0 ? "+" : "") + r2(v);
const code = v => "<code>" + esc(v) + "</code>";
const hd = (icon, title) => `${icon} <b>${esc(title)}</b>\n${SEP}`;
const foot = (s, path, label) => s.panel && /^https:\/\//.test(s.panel) ? `\n${SEP}\n🔗 <a href="${esc(s.panel.replace(/\/?$/, "/") + "#/admin/" + path)}">${esc(label || "Open in admin panel")}</a>` : "";
const panelBtn = (s, path, label) => s.panel && /^https:\/\//.test(s.panel) ? [{text: "🛠 " + (label || "Open admin panel"), url: s.panel.replace(/\/?$/, "/") + "#/admin/" + path}] : null;
const pager = (name, p, total) => { const pages = Math.max(1, Math.ceil(total / PER)); if (pages < 2) return []; return [[{text: "◀️", callback_data: `c:${name}:${Math.max(0, p - 1)}`}, {text: `${p + 1} / ${pages}`, callback_data: `c:${name}:${p}`}, {text: "▶️", callback_data: `c:${name}:${Math.min(pages - 1, p + 1)}`}]]; };
const clampP = (p, total) => Math.max(0, Math.min(Math.max(0, Math.ceil(total / PER) - 1), p | 0));
const shortEm = e => { e = String(e || "?"); return e.length > 26 ? e.slice(0, 24) + "…" : e; };
const NAV = name => [{text: "🏠 Menu", callback_data: "c:menu"}, {text: "🔄 Refresh", callback_data: name ? `c:${name}` : "c:menu"}];

const MENU = {inline_keyboard: [
  [{text: "📊 Stats", callback_data: "c:stats"}, {text: "👥 Users", callback_data: "c:users"}, {text: "🆕 Sign-ups", callback_data: "c:signups"}],
  [{text: "🔐 Logins", callback_data: "c:logins"}, {text: "💳 Deposits", callback_data: "c:deposits"}, {text: "🏧 Withdrawals", callback_data: "c:withdrawals"}],
  [{text: "👛 Wallets", callback_data: "c:wallets"}, {text: "📈 Trades", callback_data: "c:trades"}, {text: "🏦 Accounts", callback_data: "c:accounts"}],
  [{text: "📣 Channels", callback_data: "c:channels"}, {text: "💰 Profit due", callback_data: "c:due"}, {text: "🐞 Errors", callback_data: "c:errors"}],
  [{text: "🎫 Tickets", callback_data: "c:tickets"}, {text: "📅 Report", callback_data: "c:report"}, {text: "⚙️ On / Off", callback_data: "c:onoff"}],
  [{text: "🆘 Help", callback_data: "c:help"}]]};
/* persistent keyboard under the message box */
const REPLY_KB = {keyboard: [[{text: "📊 Stats"}, {text: "🏠 Menu"}, {text: "🆘 Help"}]], resize_keyboard: true, is_persistent: true};
const KB_TEXT = {"📊 stats": "stats", "🏠 menu": "menu", "🆘 help": "help"};
export const COMMANDS = [["menu", "Admin menu"], ["stats", "Today at a glance"], ["users", "Users, top balances, search"], ["signups", "New sign-ups"], ["logins", "Latest logins"], ["deposits", "Latest deposits"], ["withdrawals", "Pending withdrawals"], ["wallets", "Wallet totals"], ["trades", "API Trade copies"], ["accounts", "Exchange accounts"], ["channels", "Signal channels"], ["due", "Profit share due"], ["errors", "App errors"], ["tickets", "Support tickets"], ["report", "Last 7 days"], ["onoff", "API Trade on / off"], ["help", "All commands"]];
const VIEWS = new Set(["menu", "stats", "users", "signups", "logins", "deposits", "withdrawals", "wallets", "trades", "accounts", "channels", "due", "errors", "tickets", "report", "onoff", "help", "on", "off", "weekly"]);

const HELP = `${hd("🆘", "Admin bot help")}
<b>Buttons</b> work on the same message: tap again to move around, nothing piles up. The keyboard under the box has 📊 Stats, 🏠 Menu, 🆘 Help.

📊 /stats  today at a glance: users, logins, API accounts, copies, profit share, errors
👥 /users  total, new today and 7 days, top balances. <code>/users name@mail.com</code> finds one user and opens a card
🆕 /signups  newest sign-ups with IP, place and device (◀️ ▶️ pages)
🔐 /logins  latest logins, flags watch-list countries
💳 /deposits  latest deposits and today's total
🏧 /withdrawals  pending withdrawal requests. Paying or rejecting needs your Fund Password, so the button opens the admin panel
👛 /wallets  money held in user wallets, pending payouts
📈 /trades  open and closed API Trade copies with PnL
🏦 /accounts  your own exchange accounts and the users' API status
📣 /channels  signal channels, signals count, pause or resume a channel
💰 /due  profit share due. Waive or Carry each row (asks you to confirm)
🐞 /errors  latest app errors
🎫 /tickets  open support tickets
📅 /report  last 7 days summary (also /weekly)
⚙️ /onoff  turn API Trade ON or OFF (also /on, /off)
🛠 /panel  open the admin panel
🔕 /unlink  stop alerts in this chat

<b>Alerts</b> arrive here by themselves: sign-up, login, locked login, API connected, app errors, daily and weekly report. Switch each one in Admin → Telegram bot.
<i>All times are India time (IST). The bot only answers private chats of listed admins.</i>`;

async function view(env, ctx, name, p = 0, arg = ""){
  const db = env.DB, t = now(); await atEnsure(db);
  const one = async (q, ...b) => { try { return (await db.prepare(q).bind(...b).first()) || {}; } catch { return {}; } };
  const all = async (q, ...b) => { try { return (await db.prepare(q).bind(...b).all()).results; } catch { return []; } };
  const s = await st(db);
  if (name === "weekly") name = "report";
  if (name === "menu") return {t: `${hd("🤖", "Admin bot")}\nPick a section.\n🕒 ${IST(t)}`, kb: MENU.inline_keyboard, nonav: 1};
  if (name === "help") return {t: HELP, kb: [NAV("")], nonav: 1};
  if (name === "stats"){
    const c = await atCfg(db), d0 = istDay0(t);
    const u = await one("SELECT COUNT(*) n, SUM(CASE WHEN created > ? THEN 1 ELSE 0 END) d FROM users", t - DAY);
    const lg = await one("SELECT COUNT(*) n, COUNT(DISTINCT uid) u FROM acct_log WHERE kind = 'login' AND t > ?", t - DAY);
    const a = await one("SELECT SUM(CASE WHEN owner = 0 THEN 1 ELSE 0 END) users, SUM(CASE WHEN owner = 0 AND st = 'ok' THEN 1 ELSE 0 END) ok, SUM(owner) own FROM at_acct WHERE deleted = 0");
    const tr = await one("SELECT SUM(CASE WHEN st = 0 THEN 1 ELSE 0 END) open, SUM(CASE WHEN st = 1 AND t > ? THEN 1 ELSE 0 END) closed, COALESCE(SUM(CASE WHEN st = 1 AND t > ? THEN pnl END),0) pnl FROM at_trade", t - DAY, t - DAY);
    const cm = await one("SELECT COALESCE(SUM(CASE WHEN status = 'paid' AND t > ? THEN taken END),0) paid FROM at_comm", t - DAY);
    const due = await one("SELECT COALESCE(SUM(pend),0) p FROM at_acct WHERE owner = 0");
    const er = await one("SELECT COUNT(*) n FROM errlog WHERE t > ?", t - DAY);
    const wd = await one("SELECT COUNT(*) n FROM withdrawals WHERE status = 'pending'");
    const tk = await one("SELECT COUNT(*) n FROM sp_ticket WHERE st = 'open'");
    return {t: `${hd("📊", "Today (24h)")}\n🕒 ${IST(t)} · since ${IST(d0).slice(0, 6)}\n` +
      `👥 Users: <b>${u.n || 0}</b>  (+${u.d || 0} new)\n🔐 Logins: <b>${lg.n || 0}</b> by ${lg.u || 0} users\n🔗 API accounts: <b>${a.ok || 0}</b> ready / ${a.users || 0}  · mine ${a.own || 0}\n` +
      `📈 Copies: <b>${tr.open || 0}</b> open · ${tr.closed || 0} closed\n💵 PnL 24h: <b>${sgn(fromM(tr.pnl))}</b> USDT\n💰 Profit share paid: ${code(r2(fromM(cm.paid)))} · due ${code(r2(fromM(due.p)))} USDT\n` +
      `🏧 Withdrawals pending: <b>${wd.n || 0}</b>\n🎫 Tickets open: <b>${tk.n || 0}</b>\n🐞 App errors: <b>${er.n || 0}</b>\n⚙️ API Trade is <b>${c.on ? "ON ✅" : "OFF ⛔"}</b>` + foot(s, ""),
      kb: [[{text: "👥 Users", callback_data: "c:users"}, {text: "🏧 Withdrawals", callback_data: "c:withdrawals"}, {text: "🎫 Tickets", callback_data: "c:tickets"}]]};
  }
  if (name === "users"){
    const q = String(arg || "").trim().toLowerCase().replace(/[%_\\]/g, "").slice(0, 60);
    if (q){
      const rows = await all("SELECT id, email, name, created FROM users WHERE lower(email) LIKE ? OR lower(name) LIKE ? ORDER BY created DESC LIMIT 6", "%" + q + "%", "%" + q + "%");
      if (rows.length === 1) return card(env, db, s, rows[0].id);
      return {t: `${hd("🔎", "Users matching “" + q + "”")}\n` + (rows.length ? rows.map(r => `👤 ${esc(r.name || "")} · ${code(r.email)}`).join("\n") : "No user found."), kb: rows.map(r => [{text: "👤 " + shortEm(r.email), callback_data: "u:" + r.id}])};
    }
    const u = await one("SELECT COUNT(*) n, SUM(CASE WHEN created > ? THEN 1 ELSE 0 END) d, SUM(CASE WHEN created > ? THEN 1 ELSE 0 END) w, SUM(blocked) b FROM users", istDay0(t), t - 7 * DAY);
    const tot = (await one("SELECT COUNT(*) n FROM (SELECT uid FROM wallets GROUP BY uid HAVING SUM(bal) > 0)")).n || 0;
    p = clampP(p, tot);
    const top = await all("SELECT u.id, u.email, SUM(w.bal) b FROM wallets w JOIN users u ON u.id = w.uid WHERE u.role = 'user' GROUP BY w.uid HAVING SUM(w.bal) > 0 ORDER BY b DESC LIMIT ? OFFSET ?", PER, p * PER);
    return {t: `${hd("👥", "Users")}\nTotal: <b>${u.n || 0}</b> · today <b>+${u.d || 0}</b> · 7 days <b>+${u.w || 0}</b> · blocked ${u.b || 0}\n\n<b>Top balances</b>\n` +
      (top.length ? top.map((r, i) => `${p * PER + i + 1}. ${code(shortEm(r.email))}  <b>${usd(fromM(r.b))}</b>`).join("\n") : "No balances yet.") + `\n\n🔎 Search: <code>/users name@mail.com</code>` + foot(s, "users"),
      kb: [...top.map(r => [{text: "👤 " + shortEm(r.email), callback_data: "u:" + r.id}]), ...pager("users", p, tot)]};
  }
  if (name === "signups" || name === "logins"){
    const k = name === "signups" ? "signup" : "login";
    const tot = (await one("SELECT COUNT(*) n FROM acct_log WHERE kind = ?", k)).n || 0; p = clampP(p, tot);
    const rows = await all("SELECT l.uid, u.email, l.ip, l.cc, l.city, l.region, l.dev, l.t FROM acct_log l LEFT JOIN users u ON u.id = l.uid WHERE l.kind = ? ORDER BY l.id DESC LIMIT ? OFFSET ?", k, PER, p * PER);
    const w = watchSet(s);
    return {t: `${hd(k === "signup" ? "🆕" : "🔐", k === "signup" ? "Latest sign-ups" : "Latest logins")}  <i>(${tot} total)</i>\n` + (rows.length ? rows.map(r => `${flag(r.cc)} ${code(r.email || r.uid)}${w.has(r.cc) ? " 🚩" : ""}\n   IP ${code(r.ip)} · ${esc([r.city, r.cc].filter(Boolean).join(", "))} · ${esc(devShort(r.dev))}\n   🕒 ${IST(r.t)} (${ago(r.t)} ago)`).join("\n") : `No ${name} yet.`) + foot(s, "signins"), kb: pager(name, p, tot)};
  }
  const DEP = "SELECT uid, amt / 1e6 AS a, chain AS c, status, t FROM deposits UNION ALL SELECT uid, COALESCE(usd, 0) AS a, coin || ' ' || net AS c, status, t FROM hd_dep";
  if (name === "deposits"){
    const tot = (await one(`SELECT COUNT(*) n FROM (${DEP})`)).n || 0; p = clampP(p, tot);
    const today = await one(`SELECT COUNT(*) n, COALESCE(SUM(a), 0) s FROM (${DEP}) WHERE t >= ?`, istDay0(t));
    const rows = await all(`SELECT x.*, u.email FROM (${DEP}) x LEFT JOIN users u ON u.id = x.uid ORDER BY x.t DESC LIMIT ? OFFSET ?`, PER, p * PER);
    return {t: `${hd("💳", "Deposits")}\nToday: <b>${today.n || 0}</b> deposits · <b>${usd(today.s || 0)}</b>\n\n` + (rows.length ? rows.map(r => `💵 <b>${usd(r.a)}</b> · ${esc(r.c)} · ${esc(r.status)}\n   ${code(shortEm(r.email))}\n   🕒 ${IST(r.t)}`).join("\n") : "No deposits yet.") + foot(s, "finance"), kb: pager("deposits", p, tot)};
  }
  if (name === "withdrawals"){
    const tot = (await one("SELECT COUNT(*) n FROM withdrawals WHERE status = 'pending'")).n || 0; p = clampP(p, tot);
    const sm = await one("SELECT COALESCE(SUM(amt), 0) a FROM withdrawals WHERE status = 'pending'");
    const pd = await one("SELECT COUNT(*) n, COALESCE(SUM(amt), 0) a FROM withdrawals WHERE status = 'paid' AND done >= ?", istDay0(t));
    const rows = await all("SELECT x.id, x.chain, x.addr, x.amt, x.fee, x.t, u.email FROM withdrawals x LEFT JOIN users u ON u.id = x.uid WHERE x.status = 'pending' ORDER BY x.t LIMIT ? OFFSET ?", PER, p * PER);
    const b = panelBtn(s, "finance", "Open admin panel to pay / reject");
    return {t: `${hd("🏧", "Withdrawals")}\nPending: <b>${tot}</b> · <b>${usd(fromM(sm.a))}</b>\nPaid today: ${pd.n || 0} · ${usd(fromM(pd.a))}\n\n` + (rows.length ? rows.map(r => `⏳ <b>${usd(fromM(r.amt))}</b> · ${esc(r.chain)}\n   ${code(shortEm(r.email))}\n   to ${code(String(r.addr).slice(0, 10) + "…" + String(r.addr).slice(-6))}\n   🕒 ${IST(r.t)} (${ago(r.t)} ago)`).join("\n") : "No pending withdrawals. ✅") +
      `\n\n🔒 Pay and Reject need your Fund Password, so they are done in the admin panel.`, kb: [...pager("withdrawals", p, tot), ...(b ? [b] : [])]};
  }
  if (name === "wallets"){
    const tw = await all("SELECT w, SUM(bal) b, COUNT(DISTINCT uid) n FROM wallets GROUP BY w ORDER BY b DESC");
    const holders = (await one("SELECT COUNT(*) n FROM (SELECT uid FROM wallets GROUP BY uid HAVING SUM(bal) > 0)")).n || 0;
    const all$ = tw.reduce((x, r) => x + (+r.b || 0), 0);
    const pw = await one("SELECT COUNT(*) n, COALESCE(SUM(amt + fee), 0) a FROM withdrawals WHERE status = 'pending'");
    const dp = await one(`SELECT COALESCE(SUM(a), 0) s FROM (${DEP}) WHERE t >= ?`, istDay0(t));
    return {t: `${hd("👛", "Wallets")}\nUser money held: <b>${usd(fromM(all$))}</b> · ${holders} users\n\n` + (tw.length ? tw.map(r => `▫️ ${esc(r.w)}: ${code(usd(fromM(r.b)))} · ${r.n} users`).join("\n") : "Empty.") + `\n\n🏧 Pending payouts: ${pw.n || 0} · ${usd(fromM(pw.a))}\n💳 Deposits today: ${usd(dp.s || 0)}` + foot(s, "finance"), kb: []};
  }
  if (name === "errors"){
    const tot = (await one("SELECT COUNT(*) n FROM errlog")).n || 0; p = clampP(p, tot);
    const rows = await all("SELECT msg, page, ver, n, t FROM errlog ORDER BY t DESC LIMIT ? OFFSET ?", PER, p * PER);
    return {t: `${hd("🐞", "App errors")}  <i>(${tot} kinds)</i>\n` + (rows.length ? rows.map(r => `×${r.n} ${code(String(r.msg).slice(0, 120))}\n   ${esc(r.page || "")} · v${esc(r.ver || "?")} · ${IST(r.t)}`).join("\n") : "No app errors. 🎉") + foot(s, "apperrors"), kb: pager("errors", p, tot)};
  }
  if (name === "trades"){
    const sm = await one("SELECT SUM(CASE WHEN st = 0 THEN 1 ELSE 0 END) open, SUM(CASE WHEN st = 1 THEN 1 ELSE 0 END) closed, COALESCE(SUM(CASE WHEN st = 1 THEN pnl END), 0) pnl, SUM(CASE WHEN st = 1 AND pnl > 0 THEN 1 ELSE 0 END) win FROM at_trade");
    const open = await all("SELECT t.sym, t.side, COUNT(*) n FROM at_trade t WHERE t.st = 0 GROUP BY t.sym, t.side ORDER BY n DESC LIMIT 10");
    const cl = await all("SELECT t.v, t.pnl, t.t, a.owner FROM at_trade t JOIN at_acct a ON a.id = t.acct WHERE t.st = 1 ORDER BY t.t DESC LIMIT 8");
    return {t: `${hd("📈", "API Trade copies")}\nOpen: <b>${sm.open || 0}</b> · closed: <b>${sm.closed || 0}</b> · win ${sm.closed ? Math.round(100 * (sm.win || 0) / sm.closed) : 0}%\nPnL all time: <b>${sgn(fromM(sm.pnl))}</b> USDT\n\n<b>Open now</b>\n` +
      (open.length ? open.map(r => `${r.side === "long" ? "🟢" : "🔴"} ${esc(r.sym)} ${r.side.toUpperCase()} × ${r.n}`).join("\n") : "none") + "\n\n<b>Last closed</b>\n" +
      (cl.length ? cl.map(r => { const v = JP(r.v) || {}; const q = r2(fromM(r.pnl)); return `${q >= 0 ? "🟢" : "🔴"} ${esc(v.symbol || v.sym)} ${esc((v.side || "").toUpperCase())} ${code(sgn(q) + " USDT")}${r.owner ? " · mine" : ""}\n   🕒 ${IST(r.t)}`; }).join("\n") : "none") + foot(s, "apitrade"), kb: []};
  }
  if (name === "accounts"){
    const tot = (await one("SELECT COUNT(*) n FROM at_acct WHERE owner = 0 AND deleted = 0")).n || 0; p = clampP(p, tot);
    const mine = p === 0 ? await all("SELECT ex, label, st, paused, last_bal, t FROM at_acct WHERE owner = 1 AND deleted = 0 ORDER BY created") : [];
    const us = await all("SELECT a.ex, a.st, a.paused, a.t, u.email FROM at_acct a LEFT JOIN users u ON u.id = a.uid WHERE a.owner = 0 AND a.deleted = 0 ORDER BY (a.st != 'ok') DESC, a.t DESC LIMIT ? OFFSET ?", PER, p * PER);
    const exn = e => (EXS[e] && EXS[e].n) || e;
    return {t: `${hd("🏦", "Exchange accounts")}\n` + (p === 0 ? "<b>Mine</b>\n" + (mine.length ? mine.map(a => { const b = JP(a.last_bal) || {}; return `${a.st === "ok" ? (a.paused ? "⏸" : "✅") : "❌"} ${esc(exn(a.ex))} ${esc(a.label || "")} · futures ${code(r2(b.futures))} · spot ${code(r2(b.spot))}`; }).join("\n") : "none") + "\n\n" : "") +
      `<b>Users</b> (${tot})\n` + (us.length ? us.map(a => `${a.st === "ok" ? (a.paused ? "⏸" : "✅") : "❌"} ${esc(exn(a.ex))} · ${code(shortEm(a.email))} · ${ago(a.t)}`).join("\n") : "none") + foot(s, "userapi"), kb: pager("accounts", p, tot)};
  }
  if (name === "channels"){
    const c = await atCfg(db); p = clampP(p, c.chans.length);
    const last = await all("SELECT ch, MAX(t) t, COUNT(*) n FROM at_sig WHERE kind = 'signal' GROUP BY ch");
    const part = c.chans.slice(p * PER, p * PER + PER);
    return {t: `${hd("📣", "Signal channels")}\n` + (part.length ? part.map(x => { const l = last.find(r => r.ch === x.id); return `${x.on === 0 ? "⏸" : "✅"} <b>${esc(x.name || "Channel")}</b> ${code(x.id)}\n   ${l ? l.n + " signals · last " + IST(l.t) : "no signals yet"}`; }).join("\n") : "No channels yet. Add the bot as an admin of your channel, then tap “Add as signal channel”.") + foot(s, "channels"),
      kb: [...part.map(x => [{text: (x.on === 0 ? "▶️ Resume " : "⏸ Pause ") + String(x.name || "Channel").slice(0, 18), callback_data: "t:" + x.id}]), ...pager("channels", p, c.chans.length)]};
  }
  if (name === "due"){
    const tot = (await one("SELECT COUNT(*) n FROM at_comm WHERE status IN ('due','pending')")).n || 0; p = clampP(p, tot);
    const rows = await all("SELECT c.id, c.share, c.taken, c.status, c.t, u.email FROM at_comm c LEFT JOIN users u ON u.id = c.uid WHERE c.status IN ('due','pending') ORDER BY c.t DESC LIMIT ? OFFSET ?", PER, p * PER);
    const sum = await one("SELECT COALESCE(SUM(share - taken), 0) a FROM at_comm WHERE status IN ('due','pending')");
    return {t: `${hd("💰", "Profit share due")}\nOpen: <b>${tot}</b> · <b>${usd(fromM(sum.a))}</b>  <i>(taken from the user's Funding wallet)</i>\n\n` + (rows.length ? rows.map(r => `${r.status === "due" ? "⏳" : "▫️"} #${r.id} ${code(shortEm(r.email))}  <b>${usd(fromM(r.share - r.taken))}</b>\n   ${esc(r.status)} · ${IST(r.t)}`).join("\n") : "Nothing due. ✅") + foot(s, "profit"),
      kb: [...rows.map(r => [{text: `🚫 Waive #${r.id}`, callback_data: "w:waive:" + r.id}, {text: `➡️ Carry #${r.id}`, callback_data: "w:carry:" + r.id}]), ...pager("due", p, tot)]};
  }
  if (name === "tickets"){
    const o = await one("SELECT COUNT(*) n, SUM(CASE WHEN last_a = 0 AND t > a_seen THEN 1 ELSE 0 END) un FROM sp_ticket WHERE st = 'open'");
    const tot = o.n || 0; p = clampP(p, tot);
    const rows = await all("SELECT k.no, k.topic, k.t, k.last, k.last_a, u.email FROM sp_ticket k LEFT JOIN users u ON u.id = k.uid WHERE k.st = 'open' ORDER BY k.t DESC LIMIT ? OFFSET ?", PER, p * PER);
    const b = panelBtn(s, "support", "Reply in admin panel");
    return {t: `${hd("🎫", "Support tickets")}\nOpen: <b>${tot}</b> · waiting for you: <b>${o.un || 0}</b>\n\n` + (rows.length ? rows.map(r => `${r.last_a ? "💬" : "🔴"} #${r.no} ${esc(r.topic)} · ${code(shortEm(r.email))}\n   ${esc(String(r.last || "").replace(/\s+/g, " ").slice(0, 80))}\n   🕒 ${IST(r.t)}`).join("\n") : "No open tickets. ✅"), kb: [...pager("tickets", p, tot), ...(b ? [b] : [])]};
  }
  if (name === "report"){
    const w = t - 7 * DAY;
    const u = await one("SELECT COUNT(*) n FROM users WHERE created > ?", w);
    const lg = await one("SELECT COUNT(DISTINCT uid) u FROM acct_log WHERE kind = 'login' AND t > ?", w);
    const ac = await one("SELECT COUNT(*) n FROM at_acct WHERE owner = 0 AND deleted = 0 AND created > ?", w);
    const tr = await one("SELECT COUNT(*) n, SUM(CASE WHEN pnl > 0 THEN 1 ELSE 0 END) win, COALESCE(SUM(pnl),0) p, COALESCE(SUM(CASE WHEN a.owner = 1 THEN t.pnl END),0) mine FROM at_trade t JOIN at_acct a ON a.id = t.acct WHERE t.st = 1 AND t.t > ?", w);
    const cm = await one("SELECT COALESCE(SUM(CASE WHEN status = 'paid' THEN taken END),0) paid FROM at_comm WHERE t > ?", w);
    const dp = await one(`SELECT COALESCE(SUM(a), 0) s FROM (${DEP}) WHERE t > ?`, w);
    const sg = await all("SELECT ch, COUNT(*) n FROM at_sig WHERE kind = 'signal' AND t > ? GROUP BY ch ORDER BY n DESC LIMIT 5", w);
    const c = await atCfg(db), cn = id => (c.chans.find(x => x.id === id) || {}).name || id;
    const n = tr.n || 0;
    return {t: `${hd("📅", "Last 7 days")}\n🕒 ${IST(w)} → ${IST(t)}\n👥 New users: <b>${u.n || 0}</b> · active: ${lg.u || 0}\n💳 Deposits: <b>${usd(dp.s || 0)}</b>\n🔗 New API accounts: <b>${ac.n || 0}</b>\n📈 Closed copies: <b>${n}</b> · win ${n ? Math.round(100 * (tr.win || 0) / n) : 0}%\n💵 PnL: <b>${sgn(fromM(tr.p))}</b> USDT (mine ${sgn(fromM(tr.mine))})\n💰 Profit share paid: <b>${usd(fromM(cm.paid))}</b>` +
      (sg.length ? `\n\n📣 <b>Signals per channel</b>\n` + sg.map(r => `▫️ ${esc(cn(r.ch))}: ${code(r.n)}`).join("\n") : "") + foot(s, ""), kb: []};
  }
  if (name === "onoff" || name === "on" || name === "off"){
    const c = await atCfg(db); let note = "";
    if (name !== "onoff"){ c.on = name === "on" ? 1 : 0; await atSaveCfg(db, c); note = `\n\n✅ Done.${c.on ? "" : " Users stop copying; your own accounts keep copying."}`; }
    return {t: `${hd("⚙️", "API Trade")}\nStatus: <b>${c.on ? "ON ✅" : "OFF ⛔"}</b> · profit share ${code(c.comm + "%")} · minimum ${code(c.min + " USDT")}${note}`, kb: [[{text: c.on ? "⛔ Turn OFF" : "✅ Turn ON", callback_data: c.on ? "c:off" : "c:on"}]]};
  }
  return null;
}
/* one user card (read-only) */
async function card(env, db, s, uid){
  const one = async (q, ...b) => { try { return (await db.prepare(q).bind(...b).first()) || {}; } catch { return {}; } };
  const all = async (q, ...b) => { try { return (await db.prepare(q).bind(...b).all()).results; } catch { return []; } };
  const u = await one("SELECT id, email, name, role, created, blocked FROM users WHERE id = ?", uid);
  if (!u.id) return {t: "User not found.", kb: []};
  const w = await all("SELECT w, bal FROM wallets WHERE uid = ? AND bal != 0", uid);
  const wd = await one("SELECT COUNT(*) n, COALESCE(SUM(CASE WHEN status = 'pending' THEN amt END), 0) p FROM withdrawals WHERE uid = ?", uid);
  const lg = await one("SELECT ip, cc, city, t FROM acct_log WHERE uid = ? AND kind = 'login' ORDER BY id DESC LIMIT 1", uid);
  const ac = await one("SELECT COUNT(*) n, SUM(CASE WHEN st = 'ok' THEN 1 ELSE 0 END) ok, COALESCE(SUM(pend), 0) pend FROM at_acct WHERE uid = ? AND deleted = 0", uid);
  const b = panelBtn(s, "user/" + uid, "Open user in admin panel");
  return {t: `${hd("👤", u.name || "User")}\n📧 ${code(u.email)}\n🆔 ${code(u.id)}\n📅 Joined: ${IST(u.created)}\n${u.blocked ? "🔴 <b>Blocked</b>\n" : ""}` +
    `\n<b>Wallets</b>\n` + (w.length ? w.map(x => `▫️ ${esc(x.w)}: ${code(usd(fromM(x.bal)))}`).join("\n") : "empty") +
    `\n\n🏧 Withdrawals: ${wd.n || 0} · pending ${usd(fromM(wd.p))}\n🔗 API accounts: ${ac.ok || 0} ready / ${ac.n || 0} · profit share due ${usd(fromM(ac.pend))}\n🔐 Last login: ${lg.t ? `${flag(lg.cc)} ${code(lg.ip)} · ${IST(lg.t)}` : "never"}`, kb: b ? [b] : [], back: "users"};
}

const cbOk = d => /^(c:[a-z]{2,12}(:\d{1,3})?|u:[\w-]{4,40}|t:-?\d{5,20}|[wy]:(waive|carry):\d{1,9}|addch:-?\d{5,20})$/.test(d);
/* send a view as a new message, or edit the message a button was tapped on */
async function show(env, chat, mid, out){
  if (!out) return;
  const kb = (out.kb || []).filter(r => r && r.length).concat(out.nonav ? [] : [NAV(out.back || out.name)]);
  const p = {chat_id: chat, text: out.t.slice(0, 4000), parse_mode: "HTML", disable_web_page_preview: true, reply_markup: {inline_keyboard: kb}};
  if (mid){ p.message_id = mid; await tg(env, "editMessageText", p); }   /* edit only: never a second message for a button tap */
  else await tg(env, "sendMessage", p);
}
/* the same view code serves reports (daily / weekly) as plain text */
const cmd = async (env, ctx, name) => (await view(env, ctx, name)) || {t: "", kb: []};
let ROUTES = null;   /* set in routes(): the admin routes the bot re-uses (same rules as the panel) */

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
    await botAlert(env, "", on ? `📣 <b>Bot added to a channel</b>\n${SEP}\n<b>${esc(mc.chat.title || "")}</b> ${code(mc.chat.id)}\n${has ? "✅ It is already a signal channel." : "Tap the button to copy its signals."}\n🕒 ${IST(now())}` : `📣 <b>Bot removed from a channel</b>\n${SEP}\n<b>${esc(mc.chat.title || "")}</b> ${code(mc.chat.id)}\n⚠️ Signals from it stop.\n🕒 ${IST(now())}`,
      on && !has ? {inline_keyboard: [[{text: "➕ Add as signal channel", callback_data: "addch:" + mc.chat.id}]]} : undefined);
    return;
  }
  const cq = body.callback_query;
  if (cq){
    const chat = cq.message && cq.message.chat && cq.message.chat.id, mid = cq.message && cq.message.message_id;
    /* admin private chats only: the chat AND the person who tapped must be allowed */
    if (!chat || (cq.message.chat.type && cq.message.chat.type !== "private") || !linked(chat) || !linked(cq.from && cq.from.id)){ await tg(env, "answerCallbackQuery", {callback_query_id: cq.id, text: "Not allowed"}); return; }
    const d = String(cq.data || "");
    if (!cbOk(d)){ await tg(env, "answerCallbackQuery", {callback_query_id: cq.id, text: "Unknown button"}); return; }
    let toast = "";
    if (d.startsWith("addch:")){
      const id = d.slice(6);
      const c = await atCfg(db); let title = "";
      try { const f = await fetchChan(env, id); title = f.title; if (f.pic) await atSetChPic(db, id, f.pic); } catch {}
      if (!c.chans.some(x => x.id === id)){ c.chans.push({id, name: title || "Channel", on: 1}); await atSaveCfg(db, c); }
      await tg(env, "answerCallbackQuery", {callback_query_id: cq.id, text: "Channel added"});
      await show(env, chat, mid, {t: `${hd("✅", "Signal channel added")}\n<b>${esc(title || id)}</b> ${code(id)}\nNew posts are copied to the followers.\n🕒 ${IST(now())}`, kb: [[{text: "📣 Channels", callback_data: "c:channels"}]], nonav: 1});
      return;
    }
    let out = null;
    if (d.startsWith("c:")){ const m = d.match(/^c:([a-z]+)(?::(\d+))?$/); if (m && VIEWS.has(m[1])){ out = await view(env, ctx, m[1], +m[2] || 0); if (out) out.name = m[1] === "weekly" ? "report" : (m[1] === "on" || m[1] === "off") ? "onoff" : m[1]; } }
    else if (d.startsWith("u:")){ out = await card(env, db, s, d.slice(2)); }
    else if (d.startsWith("t:")){   /* pause / resume one signal channel */
      const id = d.slice(2), c = await atCfg(db), ch = c.chans.find(x => x.id === id);
      if (ch){ ch.on = ch.on === 0 ? 1 : 0; await atSaveCfg(db, c); toast = ch.on ? "Resumed" : "Paused"; }
      out = await view(env, ctx, "channels"); if (out) out.name = "channels";
    }
    else if (d.startsWith("w:")){   /* ask before waiving / carrying a profit share row */
      const [, act, id] = d.split(":");
      const r = await db.prepare("SELECT c.share, c.taken, c.status, u.email FROM at_comm c LEFT JOIN users u ON u.id = c.uid WHERE c.id = ?").bind(+id).first().catch(() => null);
      out = r ? {t: `${hd("❓", (act === "waive" ? "Waive" : "Carry") + " profit share #" + id + "?")}\n${code(r.email)} · ${usd(fromM(r.share - r.taken))}\n${act === "waive" ? "The user will not pay this cycle." : "It moves to the next cycle."}`, kb: [[{text: "✅ Yes", callback_data: `y:${act}:${id}`}, {text: "✖️ Cancel", callback_data: "c:due"}]], nonav: 1} : {t: "Row not found.", kb: [[{text: "💰 Due", callback_data: "c:due"}]], nonav: 1};
    }
    else if (d.startsWith("y:")){
      const [, act, id] = d.split(":");
      try { const f = ROUTES && ROUTES["admin/apitrade/commaction"]; if (!f) throw new Error("not ready"); await f({db, env, me: {role: "admin", id: "bot"}, body: {id: +id, action: act}, req: null, ip: ""}); toast = act === "waive" ? "Waived" : "Carried"; } catch (e) { toast = "Failed: " + String((e && e.message) || "error").slice(0, 60); }
      out = await view(env, ctx, "due"); if (out) out.name = "due";
    }
    await tg(env, "answerCallbackQuery", toast ? {callback_query_id: cq.id, text: toast} : {callback_query_id: cq.id});
    await show(env, chat, mid, out);
    return;
  }
  const m = body.message;
  if (!m || !m.chat || m.chat.type !== "private") return;   /* the bot never answers groups */
  let text = String(m.text || "").trim();
  const kbWord = KB_TEXT[text.toLowerCase()]; if (kbWord) text = "/" + kbWord;
  const parts = text.split(/\s+/), c0 = (parts[0] || "").toLowerCase().replace(/@\w+$/, "").replace(/^\//, ""), arg = parts.slice(1).join(" ");
  if (c0 === "start" && parts[1]){
    try { await ctx.limit(db, "tglink:" + m.chat.id, 5, 900e3); } catch { await send(env, m.chat.id, "Too many tries. Wait 15 minutes."); return; }   /* no code guessing */
    const lcode = parts[1].trim().toUpperCase();
    if (s.link && s.link.code && s.link.exp > now() && lcode === s.link.code){
      if (!linked(m.chat.id)) s.chats = s.chats.concat([{id: m.chat.id, name: String([m.from.first_name, m.from.username ? "@" + m.from.username : ""].filter(Boolean).join(" ")).slice(0, 60), t: now()}]).slice(-5);
      s.link = null; await save(db, s);
      await send(env, m.chat.id, "✅ <b>Linked.</b> You will get admin alerts here (sign-ups, logins with IP + country, API connects, app errors, daily report).", REPLY_KB);
      await show(env, m.chat.id, 0, await view(env, ctx, "menu"));
    } else await send(env, m.chat.id, "This code is wrong or expired. Make a new one in Admin → API Trade → Telegram.");
    return;
  }
  if (!linked(m.chat.id)){ await send(env, m.chat.id, "This is a private bot. Your Telegram ID is <code>" + esc(String(m.from && m.from.id || "")) + "</code>. Ask the admin to add it in Admin → Telegram bot."); return; }
  /* v9.1 an allowed id that is not in the alert list yet: add it, so alerts come here too */
  const mute = (Array.isArray(s.mute) ? s.mute : []).map(String);
  if (c0 === "start" && mute.includes(String(m.chat.id))){ s.mute = mute.filter(x => x !== String(m.chat.id)); await save(db, s); }
  if (!s.chats.some(c => String(c.id) === String(m.chat.id)) && s.chats.length < 5 && (c0 === "start" || !mute.includes(String(m.chat.id)))){
    s.chats = s.chats.concat([{id: m.chat.id, name: String([m.from.first_name, m.from.username ? "@" + m.from.username : ""].filter(Boolean).join(" ")).slice(0, 60), t: now()}]); await save(db, s);
  }
  if (c0 === "start"){ await send(env, m.chat.id, "✅ <b>Welcome, admin.</b> You will get admin alerts here. Use the buttons below the box or send /menu.", REPLY_KB); await show(env, m.chat.id, 0, await view(env, ctx, "menu")); return; }
  if (c0 === "panel"){ const b = panelBtn(s, "", "Open admin panel"); await send(env, m.chat.id, "🛠 <b>Admin panel</b>", {inline_keyboard: [b || [{text: "Open admin panel", url: "https://t.me"}]]}); return; }
  if (c0 === "unlink"){ s.chats = s.chats.filter(c => String(c.id) !== String(m.chat.id));
    /* v9.1 an admin-ID chat keeps command access (remove the ID in the admin panel to block it) but gets no alerts until /start */
    if (ids.includes(String(m.chat.id))) s.mute = [...new Set((Array.isArray(s.mute) ? s.mute : []).map(String).concat(String(m.chat.id)))].slice(-10);
    await save(db, s); await send(env, m.chat.id, ids.includes(String(m.chat.id)) ? "Alerts stopped here. Send /start to get them again." : "Unlinked. No more alerts here."); return; }
  if (VIEWS.has(c0)){
    const out = await view(env, ctx, c0, 0, arg);
    if (out){ out.name = c0 === "weekly" ? "report" : (c0 === "on" || c0 === "off") ? "onoff" : c0; await show(env, m.chat.id, 0, out); return; }
  }
  await send(env, m.chat.id, "Unknown command. Send /menu or /help.", REPLY_KB);
}

/* daily report: once a day after 03:00 UTC */
async function daily(env, ctx){
  const db = env.DB, d = new Date().toISOString().slice(0, 10);
  const r = await db.prepare("SELECT v FROM gcfg WHERE k = 'nt_at_daily'").first().catch(() => null);
  if (r && r.v === JSON.stringify(d)) return;
  await db.prepare("INSERT OR REPLACE INTO gcfg (k, v, t) VALUES ('nt_at_daily', ?, ?)").bind(JSON.stringify(d), now()).run();
  const stats = (await cmd(env, ctx, "stats")).t, acc = (await cmd(env, ctx, "accounts")).t;
  await botAlert(env, "daily", "🗓 <b>Daily report</b>\n\n" + stats + "\n\n" + acc, MENU);
  await appAlert(env, ctx, "Daily report", stats.replace(/<[^>]+>/g, "").split("\n").slice(2, 7).join(" · "), "#/admin");
}

/* v8.9.2 weekly report: Mondays after 03:15 UTC (same switch as the daily report) */
async function weekly(env, ctx){
  const db = env.DB, wk = new Date().toISOString().slice(0, 10);
  const r = await db.prepare("SELECT v FROM gcfg WHERE k = 'nt_at_weekly'").first().catch(() => null);
  if (r && r.v === JSON.stringify(wk)) return;
  await db.prepare("INSERT OR REPLACE INTO gcfg (k, v, t) VALUES ('nt_at_weekly', ?, ?)").bind(JSON.stringify(wk), now()).run();
  const rep = (await cmd(env, ctx, "report")).t;
  await botAlert(env, "daily", "🗓 <b>Weekly report</b>\n\n" + rep, MENU);
  await appAlert(env, ctx, "Weekly report", rep.replace(/<[^>]+>/g, "").split("\n").slice(2, 6).join(" · "), "#/admin");
}

export function routes(R, ctx){
  const {E, limit} = ctx;
  ROUTES = R;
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
          await botAlert(a.env, "lock", `🚫 <b>Login locked</b>\n──────────────\nToo many wrong passwords.\n📧 Email: <code>${esc(em)}</code>\n🌍 ${flag(g.cc)} ${esc(g.cc)} ${esc(g.city)} · IP: <code>${esc(g.ip)}</code>\n🕒 ${IST(now())}`); })()); }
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
      await botAlert(a.env, "connect", `🔗 <b>API connected</b>\n──────────────\n👤 User: <code>${esc(a.me.email)}</code>\n🏦 ${ok ? "✅" : "❌"} ${esc(txt)}\n🕒 ${IST(now())}`);
      await appAlert(a.env, ctx, "API connected", `${a.me.email} · ${txt}`, "#/admin");
    })());
    return res;
  });
  wrap("log/err", async (o, a) => {
    const res = await o(a), msg = String(a.body.msg || "").slice(0, 300);
    if (msg) later(a, (async () => {
      let h = 0; for (const ch of msg) h = (h * 31 + ch.charCodeAt(0)) | 0;
      try { await limit(a.db, "tgerr:" + h, 1, 6 * 3600e3); await limit(a.db, "tgerrall", 20, 3600e3); } catch { return; }   /* the same error once per 6h, max 20 an hour */
      await botAlert(a.env, "errors", `🐞 <b>App error</b>\n──────────────\n<code>${esc(msg)}</code>\n📄 Page: ${esc(String(a.body.page || "").slice(0, 80))} · v${esc(String(a.body.ver || "?").slice(0, 20))}\n🖥 ${esc(devShort(a.req.headers.get("user-agent")))} · ${flag(geo(a.req).cc)}\n🕒 ${IST(now())}`);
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
  R["admin/atbot/test"] = async ({me, env}) => { adm(me); const n = await botAlert(env, "", `✅ <b>Test alert</b>\n──────────────\nSent from the admin panel.\n🕒 ${IST(now())}`, MENU); if (!n) throw new E("No linked Telegram chat yet (or the bot token is missing)."); return {sent: n}; };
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
