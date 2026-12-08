/* v9.4 VIP Investment Plans (replaces Earn). Real account only; Demo runs the same rules on the device (js/vip.js).
   Plans: admin-edited nt_admin.vip = {enabled, plans: [Plan]} (Admin -> Trading -> VIP Plans), defaults below when missing.
   The plan terms (rate, fee, days, amount) are COPIED into the position at invest time: an admin edit never changes a running plan.
   Every 24 h from the start: net = round6(amount * rate% * (1 - fee%)) -> Funding (ledger "vip_profit"), one ledger row per day.
   After `days` days: principal -> Funding ("vip_principal"), st = 1. No early exit.
   Exactly once: every payout batch has "UPDATE vip_pos ... WHERE id = ? AND last = ? AND st = 0" first and each credit only runs
   when the step before it changed a row (wallet.js atomicMove), so parallel crons / state calls can never pay a day twice.
   Routes: vip/plans, vip/state, vip/invest {pid, amount, from: "spot"|"funding"}, admin/vip/list {status?, q?}.
   Old Earn: the one-time refund (earnRefundAll / earnRefundUser in eng_more.js) runs from the cron and on vip/state. */
import {earnRefundAll, earnRefundUser, earnMigDone, gcfg} from "./eng_more.js";

const DAY = 864e5, MAX_RUN = 20, BATCH_DAYS = 10;
const r2 = v => Math.round((+v || 0) * 100) / 100, r6 = v => Math.round((+v || 0) * 1e6) / 1e6;
let NOW = () => Date.now();
/* tests only: fake clock (tests/vip.test.mjs) */
export const VIP_TEST = {setNow: f => { NOW = typeof f === "function" ? f : () => Date.now(); }};
const uid6 = () => NOW().toString(36) + Array.from(crypto.getRandomValues(new Uint8Array(4)), x => x.toString(16).padStart(2, "0")).join("");
const P = (s, d) => { try { const v = JSON.parse(s); return v == null ? d : v; } catch { return d; } };

/* ---------- plans ---------- */
const PERK_A = ["Daily profit to Funding", "Principal back at the end"];
export const VIP_DEFAULTS = {enabled: true, plans: [
  {id: "p1", tier: "VIP 1", name: "Beginner", bio: "A small first step. Profit is paid to your Funding wallet every day.", days: 90, rate: 0.010, fee: 10, min: 10, max: 100, banner: "", logo: "", color: "#0EA5E9", popular: false, tag: "", perks: PERK_A, on: true, order: 1},
  {id: "p2", tier: "VIP 2", name: "Starter", bio: "For growing balances. Daily profit, principal back at the end.", days: 60, rate: 0.011, fee: 10, min: 100, max: 1000, banner: "", logo: "", color: "#16A363", popular: false, tag: "", perks: PERK_A, on: true, order: 2},
  {id: "p3", tier: "VIP 3", name: "Pro", bio: "Our most chosen plan, with a higher daily rate and priority support.", days: 45, rate: 0.012, fee: 10, min: 1000, max: 5000, banner: "", logo: "", color: "#1F5CFF", popular: true, tag: "Popular", perks: ["Daily profit to Funding", "Priority support"], on: true, order: 3},
  {id: "p4", tier: "VIP 4", name: "Expert", bio: "Larger amounts over a shorter term, with priority support.", days: 30, rate: 0.013, fee: 10, min: 5000, max: 15000, banner: "", logo: "", color: "#7C3AED", popular: false, tag: "", perks: ["Daily profit to Funding", "Priority support"], on: true, order: 4},
  {id: "p5", tier: "VIP 5", name: "Elite", bio: "The best daily rate, the shortest term and a personal manager.", days: 20, rate: 0.015, fee: 10, min: 15000, max: 30000, banner: "", logo: "", color: "#D99A0B", popular: false, tag: "Best rate", perks: ["Daily profit to Funding", "Personal manager"], on: true, order: 5}]};

const str = (v, n) => String(v == null ? "" : v).replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, n);
/* image URLs: https:// or a same-origin path (/media/..., assets/...); anything else is dropped */
export function cleanImg(u){
  u = String(u == null ? "" : u).trim(); if (!u || u.length > 600) return "";
  if (/["'<>\s\\`]/.test(u)) return "";
  if (/^https:\/\/[a-z0-9.-]+(:\d+)?(\/|$)/i.test(u)) return u;
  if (/^\/(?!\/)[A-Za-z0-9._~\-\/%?=&]*$/.test(u)) return u;
  if (/^assets\/[A-Za-z0-9._~\-\/%?=&]*$/.test(u)) return u;
  return "";
}
const num = (v, lo, hi) => { if (v === "" || v == null) return NaN; const x = +v; return isFinite(x) && x >= lo && x <= hi ? x : NaN; };
export function cleanPlan(p, i = 0){
  if (!p || typeof p !== "object") return null;
  const id = String(p.id || ""); if (!/^[a-z0-9_-]{1,24}$/.test(id)) return null;
  const days = num(p.days, 1, 3650), rate = num(p.rate, 0, 5), fee = num(p.fee, 0, 100), min = num(p.min, 0, 1e9), max = num(p.max, 0, 1e9);
  if (!Number.isInteger(days) || isNaN(rate) || isNaN(fee) || !(min > 0) || !(max >= min)) return null;
  const color = /^#[0-9a-f]{6}$/i.test(String(p.color || "")) ? String(p.color) : "#1F5CFF";
  return {id, tier: str(p.tier, 24), name: str(p.name, 40) || id, bio: str(p.bio, 300), days, rate, fee, min: r2(min), max: r2(max),
    banner: cleanImg(p.banner), logo: cleanImg(p.logo), color, popular: !!p.popular, tag: str(p.tag, 20),
    perks: (Array.isArray(p.perks) ? p.perks : []).map(x => str(x, 60)).filter(Boolean).slice(0, 6), on: p.on !== false, order: isFinite(+p.order) ? +p.order : i + 1};
}
/* {enabled, plans (all valid plans, sorted by order)} from nt_admin.vip, defaults when missing */
export async function vipCfg(db){
  const a = await gcfg(db, "nt_admin"), v = a && a.vip && typeof a.vip === "object" && Array.isArray(a.vip.plans) ? a.vip : VIP_DEFAULTS;
  const seen = new Set(), plans = [];
  v.plans.forEach((p, i) => { const c = cleanPlan(p, i); if (c && !seen.has(c.id)){ seen.add(c.id); plans.push(c); } });
  plans.sort((x, y) => x.order - y.order);
  return {enabled: v.enabled !== false, plans};
}
const visible = c => ({enabled: c.enabled, plans: c.plans.filter(p => p.on)});

/* ---------- table ---------- */
let TB = false;
async function tables(db){
  if (TB) return;
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS vip_pos (id TEXT PRIMARY KEY, uid TEXT NOT NULL, pid TEXT NOT NULL, tier TEXT, name TEXT, amount REAL NOT NULL, rate REAL NOT NULL, fee REAL NOT NULL, days INTEGER NOT NULL, src TEXT NOT NULL, start INTEGER NOT NULL, last INTEGER NOT NULL DEFAULT 0, paid REAL NOT NULL DEFAULT 0, st INTEGER NOT NULL DEFAULT 0, done_t INTEGER)"),
    db.prepare("CREATE INDEX IF NOT EXISTS vip_pos_uid ON vip_pos(uid, st, start)"),
    db.prepare("CREATE INDEX IF NOT EXISTS vip_pos_run ON vip_pos(st, start)")]);
  TB = true;
}
const netDay = p => r6(p.amount * p.rate / 100 * (1 - p.fee / 100));
const nextAt = p => p.st ? null : p.start + (p.last + 1) * DAY;

export function routes(R, ctx){
  const {E, limit, balances, atomicMove} = ctx;
  const real = me => { if (me.blocked) throw new E("Account suspended", 403); const ex = P(me.extra, {}); if (ex.frozen) throw new E("Your account is frozen. Please contact support.", 403); };

  /* pays every due day of one position (at most BATCH_DAYS per batch to keep each D1 batch small, loops to catch up). Returns {paid, done} of this call. */
  async function payPos(env, p){
    const db = env.DB; let got = 0, done = false;
    for (let guard = 0; guard < 400 && !p.st; guard++){
      const due = Math.min(p.days, Math.floor((NOW() - p.start) / DAY));
      if (due <= p.last) break;
      const to = Math.min(due, p.last + BATCH_DAYS), net = netDay(p), fin = to >= p.days, add = r6(net * (to - p.last)), t = NOW();
      const mv = [];
      for (let d = p.last + 1; d <= to; d++) mv.push({uid: p.uid, w: "funding", amt: net, kind: "vip_profit", ref: p.id, note: `${p.tier ? p.tier + " " : ""}${p.name} · day ${d}/${p.days} profit`});
      if (fin) mv.push({uid: p.uid, w: "funding", amt: p.amount, kind: "vip_principal", ref: p.id, note: `${p.tier ? p.tier + " " : ""}${p.name} · principal back`});
      const st = db.prepare("UPDATE vip_pos SET last = ?, paid = ROUND(paid + ?, 6), st = ?, done_t = ? WHERE id = ? AND last = ? AND st = 0")
        .bind(to, add, fin ? 1 : 0, fin ? t : null, p.id, p.last);
      if (!(await atomicMove(db, st, mv))) break;   /* someone else paid it meanwhile */
      got = r6(got + add); p.last = to; p.paid = r6(p.paid + add);
      if (fin){ p.st = 1; p.done_t = t; done = true; }
    }
    if (done) try { await ctx.alert(env, p.uid, "VIP plan completed", `${p.tier ? p.tier + " " : ""}${p.name}: ${r2(p.amount)} USDT principal + ${r2(p.paid)} USDT total profit are in your Funding wallet`, "ok", "#/earn"); } catch {}
    return {paid: got, done};
  }
  async function payUser(env, uid){
    const rows = (await env.DB.prepare("SELECT * FROM vip_pos WHERE uid = ? AND st = 0 AND start + (last + 1) * 86400000 <= ?").bind(uid, NOW()).all()).results;
    for (const p of rows) try { await payPos(env, p); } catch {}
  }
  const posOut = (p, plans) => { const pl = plans.find(x => x.id === p.pid);
    return {id: p.id, pid: p.pid, tier: p.tier || "", name: p.name || "", amount: p.amount, rate: p.rate, fee: p.fee, days: p.days, src: p.src,
      start: p.start, endAt: p.start + p.days * DAY, last: p.last, paid: p.paid, daily: netDay(p), st: p.st, doneT: p.done_t || null, nextPayAt: nextAt(p),
      color: pl ? pl.color : "#1F5CFF", logo: pl ? pl.logo : ""}; };

  async function state(env, uid){
    const db = env.DB; await tables(db);
    if (!earnMigDone()) try { await earnRefundUser(db, uid); } catch {}
    await payUser(env, uid);
    const cfg = await vipCfg(db);
    const act = (await db.prepare("SELECT * FROM vip_pos WHERE uid = ? AND st = 0 ORDER BY start").bind(uid).all()).results;
    const hist = (await db.prepare("SELECT * FROM vip_pos WHERE uid = ? AND st = 1 ORDER BY done_t DESC LIMIT 50").bind(uid).all()).results;
    const s = await db.prepare("SELECT COALESCE(SUM(paid), 0) s FROM vip_pos WHERE uid = ?").bind(uid).first();
    const d1 = new Date(); d1.setUTCHours(0, 0, 0, 0);   /* ledger rows carry the real clock */
    const td = await db.prepare("SELECT COALESCE(SUM(amt), 0) s FROM ledger WHERE uid = ? AND kind = 'vip_profit' AND t >= ?").bind(uid, d1.getTime()).first();
    const nx = act.map(nextAt).filter(x => x != null), b = await balances(db, uid);
    return {plans: visible(cfg).plans, enabled: cfg.enabled, active: act.map(p => posOut(p, cfg.plans)), history: hist.map(p => posOut(p, cfg.plans)),
      totals: {invested: r2(act.reduce((a, p) => a + p.amount, 0)), paidToday: r6((td ? td.s : 0) / 1e6), paidTotal: r6(s ? s.s : 0), nextPayAt: nx.length ? Math.min(...nx) : null},
      balances: {spot: b.spot, funding: b.funding}};
  }

  R["vip/plans"] = async ({db}) => visible(await vipCfg(db));
  R["vip/state"] = async ({env, me}) => state(env, me.id);
  R["vip/invest"] = async ({db, env, body, me}) => {
    real(me);
    if (body.demo || body.mode === "demo") throw new E("VIP Plans in Demo run on your device.");
    await limit(db, "vip:" + me.id, 20, 60e3);
    await tables(db);
    const cfg = await vipCfg(db); if (!cfg.enabled) throw new E("VIP Plans are paused right now. Please try again later.");
    const p = cfg.plans.find(x => x.id === String(body.pid || "")); if (!p || !p.on) throw new E("This plan is not available.");
    const from = String(body.from || ""); if (from !== "spot" && from !== "funding") throw new E("Choose Spot or Funding to pay from.");
    const a0 = +body.amount; if (!isFinite(a0) || !(a0 > 0)) throw new E("Enter a valid amount.");
    const amount = Math.floor(a0 * 100 + 1e-7) / 100;
    if (amount < p.min) throw new E(`Minimum for this plan is ${p.min} USDT.`);
    if (amount > p.max) throw new E(`Maximum for this plan is ${p.max} USDT.`);
    const id = "v" + uid6(), t = NOW();
    /* payment + position in ONE batch; the insert only happens while the user has fewer than MAX_RUN running plans */
    const ins = db.prepare(`INSERT INTO vip_pos (id, uid, pid, tier, name, amount, rate, fee, days, src, start, last, paid, st) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0 WHERE (SELECT COUNT(*) FROM vip_pos WHERE uid = ? AND st = 0) < ${MAX_RUN}`)
      .bind(id, me.id, p.id, p.tier, p.name, amount, p.rate, p.fee, p.days, from, t, me.id);
    const ok = await atomicMove(db, ins, [{uid: me.id, w: from, amt: -amount, kind: "vip_invest", ref: id, note: `${p.tier ? p.tier + " " : ""}${p.name} · ${p.days} days`}]);
    if (!ok) throw new E(`You can have at most ${MAX_RUN} running VIP plans.`);
    return Object.assign(await state(env, me.id), {id});
  };

  /* admin list (owner; team members with Finance or Trading permission, emails masked by api.js) */
  R["admin/vip/list"] = async ({db, body, me}) => {
    if (me.role !== "admin") throw new E("Not allowed", 403);
    await tables(db);
    const cfg = await vipCfg(db), stx = String(body.status || "all"), q = str(body.q, 60).toLowerCase();
    const w = []; const b = [];
    if (stx === "running" || stx === "active") w.push("v.st = 0"); else if (stx === "done") w.push("v.st = 1");
    if (q){ w.push("(LOWER(u.email) LIKE ? OR LOWER(u.name) LIKE ? OR LOWER(v.name) LIKE ? OR LOWER(v.tier) LIKE ? OR v.pid = ? OR v.uid = ? OR v.id = ?)"); const l = "%" + q.replace(/[%_]/g, "") + "%"; b.push(l, l, l, l, q, q, q); }
    const rows = (await db.prepare(`SELECT v.*, u.email, u.name AS uname FROM vip_pos v LEFT JOIN users u ON u.id = v.uid ${w.length ? "WHERE " + w.join(" AND ") : ""} ORDER BY v.st, v.start DESC LIMIT 300`).bind(...b).all()).results;
    const run = (await db.prepare("SELECT amount, rate, fee, days, start, last, st FROM vip_pos WHERE st = 0").all()).results;
    const pd = await db.prepare("SELECT COALESCE(SUM(paid), 0) s, COALESCE(SUM(CASE WHEN st = 1 THEN amount ELSE 0 END), 0) pr, COUNT(*) n FROM vip_pos").first();
    const t = NOW(); let due = 0;
    for (const p of run){
      for (let d = p.last + 1; d <= p.days && p.start + d * DAY <= t + DAY; d++){ due += netDay(p); if (d === p.days) due += p.amount; }
    }
    return {enabled: cfg.enabled,
      totals: {active: run.length, invested: r2(run.reduce((a, p) => a + p.amount, 0)), paidOut: r6(pd ? pd.s : 0), principalBack: r2(pd ? pd.pr : 0), due24h: r2(due), all: pd ? pd.n : 0},
      positions: rows.map(p => Object.assign(posOut(p, cfg.plans), {uid: p.uid, email: p.email || "", user: p.uname || ""}))};
  };

  ctx.__vip = {payPos, payUser};
}

/* every minute: due payouts (cheap when nothing is due; at most 100 positions a run), and the one-time old Earn refund until it is done */
export async function cron(env, ctx){
  const db = env.DB;
  if (!earnMigDone()) try { await earnRefundAll(env); } catch (e) { console.log("earnRefundAll", e && e.message); }
  try { await tables(db); } catch { return; }
  const rows = (await db.prepare("SELECT * FROM vip_pos WHERE st = 0 AND start + (last + 1) * 86400000 <= ? ORDER BY start LIMIT 100").bind(NOW()).all()).results;
  for (const p of rows) try { await ctx.__vip.payPos(env, p); } catch (e) { console.log("vip pay", e && e.message); }
}
