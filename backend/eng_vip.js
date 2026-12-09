/* v9.4 VIP Investment Plans (replaces Earn). Real account only; Demo runs the same rules on the device (js/vip.js).
   Plans: admin-edited nt_admin.vip = {enabled, plans: [Plan]} (Admin -> Trading -> VIP Plans), defaults below when missing.
   The plan terms (rate, fee, days, amount) are COPIED into the position at invest time: an admin edit never changes a running plan.
   Profit day i (i = 0 .. days-1) at start + i*24h (day 1 is paid IN ADVANCE in the invest batch): net = round6(amount * rate% * (1 - fee%))
   -> Funding (ledger "vip_profit", one row per day), or with auto-reinvest (pos.auto) added to pos.amount (no wallet move, pos.reinv total).
   At start + days*24h: the (grown) amount -> Funding ("vip_principal"), st = 1. No early exit. fee = the "Profit share" %.
   Every credit: ctx.alert "Daily profit credited" + a vip_cr row (vip/state credits, vip/seen marks them read).
   Exactly once: every payout batch has "UPDATE vip_pos ... WHERE id = ? AND last = ? AND auto = ? AND st = 0", which must change a row,
   else the whole batch (credits included) rolls back (wallet.js atomicMove), so parallel crons / state calls can never pay a day twice.
   Routes: vip/plans, vip/state, vip/invest {pid, amount, from: "spot"|"funding", auto}, vip/auto {id, auto}, vip/seen {t}, admin/vip/list {status?, q?}.
   v9.5: vip/public (no login: visible plans for the landing, also GET /api/vip/public in worker.js), vip/topup {id, amount, from} (more money into a running
   plan, new principal <= plan max), vip/upgrade {id, pid, amount, from} (move a running plan to a higher plan: the unfinished day of the old plan earns nothing,
   the position restarts on the new plan exactly like a fresh invest incl. day 1 in advance; paid totals are kept). plan.tr = per-language overrides.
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
  {id: "p1", tier: "VIP 1", name: "Beginner", bio: "A small first step. Profit is paid to your Funding wallet every day.", days: 90, rate: 0.010, fee: 30, feeLabel: "Profit share", min: 10, max: 100, banner: "assets/vip/banner1.svg", logo: "assets/vip/logo1.svg", color: "#0EA5E9", popular: false, tag: "", perks: PERK_A, on: true, order: 1},
  {id: "p2", tier: "VIP 2", name: "Starter", bio: "For growing balances. Daily profit, principal back at the end.", days: 60, rate: 0.011, fee: 20, feeLabel: "Profit share", min: 100, max: 1000, banner: "assets/vip/banner2.svg", logo: "assets/vip/logo2.svg", color: "#16A363", popular: false, tag: "", perks: PERK_A, on: true, order: 2},
  {id: "p3", tier: "VIP 3", name: "Pro", bio: "Our most chosen plan, with a higher daily rate and priority support.", days: 45, rate: 0.012, fee: 15, feeLabel: "Profit share", min: 1000, max: 5000, banner: "assets/vip/banner3.svg", logo: "assets/vip/logo3.svg", color: "#1F5CFF", popular: true, tag: "Popular", perks: ["Daily profit to Funding", "Priority support"], on: true, order: 3},
  {id: "p4", tier: "VIP 4", name: "Expert", bio: "Larger amounts over a shorter term, with priority support.", days: 30, rate: 0.013, fee: 10, feeLabel: "Profit share", min: 5000, max: 15000, banner: "assets/vip/banner4.svg", logo: "assets/vip/logo4.svg", color: "#7C3AED", popular: false, tag: "", perks: ["Daily profit to Funding", "Priority support"], on: true, order: 4},
  {id: "p5", tier: "VIP 5", name: "Elite", bio: "The best daily rate, the shortest term and a personal manager.", days: 20, rate: 0.015, fee: 5, feeLabel: "Profit share", min: 15000, max: 30000, banner: "assets/vip/banner5.svg", logo: "assets/vip/logo5.svg", color: "#D99A0B", popular: false, tag: "Best rate", perks: ["Daily profit to Funding", "Personal manager"], on: true, order: 5}]};

const str = (v, n) => String(v == null ? "" : v).replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, n).trim();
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
/* v9.5 plan.tr = {"<lang>": {tier, name, bio, tag, perks, banner, logo}}: same limits as the base fields, empty fields are dropped (the app falls back to English), max 20 languages */
export function cleanTr(tr){
  const out = {}; if (!tr || typeof tr !== "object" || Array.isArray(tr)) return out;
  let n = 0;
  for (const k of Object.keys(tr)){
    if (n >= 20) break;
    if (!/^[A-Za-z-]{2,6}$/.test(k) || k === "en") continue;
    const t = tr[k]; if (!t || typeof t !== "object" || Array.isArray(t)) continue;
    const o = {}, tier = str(t.tier, 24), name = str(t.name, 40), bio = str(t.bio, 300), tag = str(t.tag, 20), banner = cleanImg(t.banner), logo = cleanImg(t.logo);
    const perks = (Array.isArray(t.perks) ? t.perks : []).map(x => str(x, 60)).filter(Boolean).slice(0, 6);
    if (tier) o.tier = tier; if (name) o.name = name; if (bio) o.bio = bio; if (tag) o.tag = tag; if (perks.length) o.perks = perks; if (banner) o.banner = banner; if (logo) o.logo = logo;
    if (Object.keys(o).length){ out[k] = o; n++; }
  }
  return out;
}
export function cleanPlan(p, i = 0){
  if (!p || typeof p !== "object") return null;
  const id = String(p.id || ""); if (!/^[a-z0-9_-]{1,24}$/.test(id)) return null;
  const days = num(p.days, 1, 3650), rate = num(p.rate, 0, 5), fee = num(p.fee, 0, 100), min = num(p.min, 0, 1e9), max = num(p.max, 0, 1e9);
  if (!Number.isInteger(days) || isNaN(rate) || isNaN(fee) || !(min > 0) || !(max >= min)) return null;
  const color = /^#[0-9a-f]{6}$/i.test(String(p.color || "")) ? String(p.color) : "#1F5CFF";
  return {id, tier: str(p.tier, 24), name: str(p.name, 40) || id, bio: str(p.bio, 300), days, rate, fee, feeLabel: str(p.feeLabel, 30) || "Profit share", min: r2(min), max: r2(max),
    banner: cleanImg(p.banner), logo: cleanImg(p.logo), color, popular: !!p.popular, tag: str(p.tag, 20),
    perks: (Array.isArray(p.perks) ? p.perks : []).map(x => str(x, 60)).filter(Boolean).slice(0, 6), tr: cleanTr(p.tr), on: p.on !== false, order: isFinite(+p.order) ? +p.order : i + 1};
}
/* {enabled, plans (all valid plans, sorted by order)} from nt_admin.vip, defaults when missing */
export async function vipCfg(db){
  const a = await gcfg(db, "nt_admin"), v = a && a.vip && typeof a.vip === "object" && Array.isArray(a.vip.plans) ? a.vip : VIP_DEFAULTS;
  const seen = new Set(), plans = [];
  v.plans.forEach((p, i) => { const c = cleanPlan(p, i); if (c && !seen.has(c.id)){ seen.add(c.id); plans.push(c); } });
  plans.sort((x, y) => x.order - y.order);
  return {enabled: v.enabled !== false, plans};
}
/* v9.5 public plans (landing, no login): only the fields the page shows, nothing secret */
const PUB_F = ["id", "tier", "name", "bio", "days", "rate", "fee", "feeLabel", "min", "max", "banner", "logo", "color", "popular", "tag", "perks", "tr"];
export async function vipPublic(db){
  const c = await vipCfg(db);
  return {enabled: c.enabled, plans: c.plans.filter(p => p.on).map(p => Object.fromEntries(PUB_F.map(k => [k, p[k]])))};
}
const visible = c => ({enabled: c.enabled, plans: c.plans.filter(p => p.on)});

/* ---------- tables ---------- */
let TB = false;
async function tables(db){
  if (TB) return;
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS vip_pos (id TEXT PRIMARY KEY, uid TEXT NOT NULL, pid TEXT NOT NULL, tier TEXT, name TEXT, amount REAL NOT NULL, rate REAL NOT NULL, fee REAL NOT NULL, days INTEGER NOT NULL, src TEXT NOT NULL, start INTEGER NOT NULL, last INTEGER NOT NULL DEFAULT 0, paid REAL NOT NULL DEFAULT 0, st INTEGER NOT NULL DEFAULT 0, done_t INTEGER, auto INTEGER NOT NULL DEFAULT 0, reinv REAL NOT NULL DEFAULT 0, amt0 REAL)"),
    db.prepare("CREATE INDEX IF NOT EXISTS vip_pos_uid ON vip_pos(uid, st, start)"),
    db.prepare("CREATE INDEX IF NOT EXISTS vip_pos_run ON vip_pos(st, start)"),
    db.prepare("CREATE TABLE IF NOT EXISTS vip_cr (id INTEGER PRIMARY KEY AUTOINCREMENT, uid TEXT NOT NULL, pos TEXT NOT NULL, name TEXT, amount REAL NOT NULL, day INTEGER NOT NULL, auto INTEGER NOT NULL DEFAULT 0, t INTEGER NOT NULL)"),
    db.prepare("CREATE INDEX IF NOT EXISTS vip_cr_uid ON vip_cr(uid, t)"),
    db.prepare("CREATE TABLE IF NOT EXISTS vip_seen (uid TEXT PRIMARY KEY, t INTEGER NOT NULL)"),
    db.prepare("CREATE TABLE IF NOT EXISTS vip_act (id INTEGER PRIMARY KEY AUTOINCREMENT, pos_id TEXT NOT NULL, uid TEXT NOT NULL, pair TEXT, side TEXT, entry REAL, exit REAL, pnl REAL, t INTEGER NOT NULL)"),
    db.prepare("CREATE INDEX IF NOT EXISTS vip_act_pos ON vip_act(pos_id, t)")]);
  /* v9.4 auto-reinvest columns on a table made before them */
  for (const c of ["auto INTEGER NOT NULL DEFAULT 0", "reinv REAL NOT NULL DEFAULT 0", "amt0 REAL"]) try { await db.prepare("ALTER TABLE vip_pos ADD COLUMN " + c).run(); } catch {}
  TB = true;
}
/* schedule: profit day i (i = 0 .. days-1) is due at start + i*24h (day 1 = i 0 is paid at invest), principal at start + days*24h.
   last = profit payments made (1 .. days); the next event (profit or, when last = days, the principal) is due at start + last*24h. */
const netOf = (amount, p) => r6(amount * p.rate / 100 * (1 - p.fee / 100));
const nextAt = p => p.st ? null : p.start + p.last * DAY;
const pname = p => (p.tier ? p.tier + " " : "") + (p.name || "");
/* the credits of days from..to (1-based) on `amount`: auto adds each day's profit to the amount (compounding), else each goes to Funding */
function plan(p, from, to){
  let amount = +p.amount; const days = [];
  for (let d = from; d <= to; d++){ const net = netOf(amount, p); days.push({d, net}); if (p.auto) amount = r6(amount + net); }
  return {amount, days, sum: r6(days.reduce((a, x) => a + x.net, 0))};
}
const crRows = (db, p, days, t) => {
  const ok = days.filter(x => x.net > 0); if (!ok.length) return null;
  return db.prepare("INSERT INTO vip_cr (uid, pos, name, amount, day, auto, t) VALUES " + ok.map(() => "(?, ?, ?, ?, ?, ?, ?)").join(", "))
    .bind(...ok.flatMap(x => [p.uid, p.id, pname(p), x.net, x.d, p.auto ? 1 : 0, t]));
};

/* v9.4 activity of a position (vip_act): filled by the future staking / trading backend, never with made-up rows. Newest first. */
const actOut = a => ({id: a.id, pair: a.pair || "", side: a.side || "", entry: a.entry, exit: a.exit, pnl: a.pnl, t: a.t});
async function actOf(db, ids, per = 10){
  const m = new Map(ids.map(i => [i, []])); if (!ids.length) return m;
  const rs = (await db.prepare(`SELECT * FROM (SELECT a.*, ROW_NUMBER() OVER (PARTITION BY pos_id ORDER BY t DESC, id DESC) rn FROM vip_act a WHERE pos_id IN (${ids.map(() => "?").join(",")})) WHERE rn <= ? ORDER BY pos_id, t DESC, id DESC`).bind(...ids, per).all()).results;
  for (const a of rs) m.get(a.pos_id).push(actOut(a));
  return m;
}
/* v9.4 activation steps shown to the user after vip/invest: only lines that are true for what the server did.
   One function, so the future backend can add its own real steps (e.g. "Opening position on ...") here. */
export function vipSteps({src, amount, name, days, auto}){
  const S = src === "funding" ? "Funding" : "Spot";
  return [`Checking your ${S} balance`, `Reserving ${r2(amount)} USDT for ${name}`, `Starting your ${days}-day plan`,
    auto ? "Adding today's profit to your plan" : "Crediting today's profit to your Funding wallet", "Plan active"];
}

export function routes(R, ctx){
  const {E, limit, balances, atomicMove} = ctx;
  const real = me => { if (me.blocked) throw new E("Account suspended", 403); const ex = P(me.extra, {}); if (ex.frozen) throw new E("Your account is frozen. Please contact support.", 403); };
  const creditAlert = async (env, p, x) => { if (!(x > 0)) return; try {
    await ctx.alert(env, p.uid, "Daily profit credited", p.auto ? `${r6(x)} USDT was added to your ${pname(p)} plan (auto-reinvest).` : `${r6(x)} USDT from ${pname(p)} was credited to your Funding wallet. You can withdraw it now.`, "ok", "#/earn");
  } catch {} };

  /* pays every due event of one position (at most BATCH_DAYS days per batch to keep each D1 batch small, loops to catch up).
     Every batch: UPDATE ... WHERE id AND last AND auto AND st = 0 (must change a row) + credit log rows + Funding credits, all or nothing. */
  async function payPos(env, p){
    const db = env.DB; let got = 0, done = false;
    p.auto = p.auto ? 1 : 0;
    for (let guard = 0; guard < 400 && !p.st; guard++){
      const t = NOW(), due = Math.min(p.days, Math.floor((t - p.start) / DAY) + 1), end = t >= p.start + p.days * DAY;
      if (due <= p.last && !end) break;
      const to = Math.min(due, p.last + BATCH_DAYS), fin = end && to >= p.days;
      const pl = plan(p, p.last + 1, to), reinv = p.auto ? pl.sum : 0;
      const mv = p.auto ? [] : pl.days.map(x => ({uid: p.uid, w: "funding", amt: x.net, kind: "vip_profit", ref: p.id, note: `${pname(p)} · day ${x.d}/${p.days} profit`}));
      if (fin) mv.push({uid: p.uid, w: "funding", amt: pl.amount, kind: "vip_principal", ref: p.id, note: `${pname(p)} · principal back`});
      const st = [db.prepare("UPDATE vip_pos SET last = ?, amount = ?, paid = ROUND(paid + ?, 6), reinv = ROUND(reinv + ?, 6), st = ?, done_t = ? WHERE id = ? AND last = ? AND auto = ? AND st = 0")
        .bind(to, pl.amount, pl.sum, reinv, fin ? 1 : 0, fin ? t : null, p.id, p.last, p.auto)];
      const cr = crRows(db, p, pl.days, t); if (cr) st.push(cr);
      if (!(await atomicMove(db, st, mv))) break;   /* paid meanwhile by another run, or auto was switched: the next run reads the row again */
      got = r6(got + pl.sum); p.last = to; p.amount = pl.amount; p.paid = r6(p.paid + pl.sum); p.reinv = r6((p.reinv || 0) + reinv);
      await creditAlert(env, p, pl.sum);
      if (fin){ p.st = 1; p.done_t = t; done = true; }
    }
    if (done) try { await ctx.alert(env, p.uid, "VIP plan completed", `${pname(p)}: ${r2(p.amount)} USDT principal is back in your Funding wallet (total profit ${r2(p.paid)} USDT)`, "ok", "#/earn"); } catch {}
    return {paid: got, done};
  }
  async function payUser(env, uid){
    const rows = (await env.DB.prepare("SELECT * FROM vip_pos WHERE uid = ? AND st = 0 AND start + last * 86400000 <= ?").bind(uid, NOW()).all()).results;
    for (const p of rows) try { await payPos(env, p); } catch {}
  }
  const posOut = (p, plans) => { const pl = plans.find(x => x.id === p.pid);
    return {id: p.id, pid: p.pid, tier: p.tier || "", name: p.name || "", amount: p.amount, amount0: p.amt0 != null ? p.amt0 : p.amount, rate: p.rate, fee: p.fee, days: p.days, src: p.src,
      auto: !!p.auto, reinvested: p.reinv || 0, start: p.start, endAt: p.start + p.days * DAY, last: p.last, paid: p.paid, cashPaid: r6(p.paid - (p.reinv || 0)),
      daily: netOf(p.amount, p), st: p.st, doneT: p.done_t || null, nextPayAt: nextAt(p), nextIsPrincipal: !p.st && p.last >= p.days,
      color: pl ? pl.color : "#1F5CFF", logo: pl ? pl.logo : ""}; };

  async function state(env, uid){
    const db = env.DB; await tables(db);
    if (!earnMigDone()) try { await earnRefundUser(db, uid); } catch {}
    await payUser(env, uid);
    const cfg = await vipCfg(db);
    const act = (await db.prepare("SELECT * FROM vip_pos WHERE uid = ? AND st = 0 ORDER BY start").bind(uid).all()).results;
    const hist = (await db.prepare("SELECT * FROM vip_pos WHERE uid = ? AND st = 1 ORDER BY done_t DESC LIMIT 50").bind(uid).all()).results;
    const s = await db.prepare("SELECT COALESCE(SUM(paid), 0) s, COALESCE(SUM(reinv), 0) r FROM vip_pos WHERE uid = ?").bind(uid).first();
    const d0 = new Date(NOW()); d0.setUTCHours(0, 0, 0, 0);
    const td = await db.prepare("SELECT COALESCE(SUM(amount), 0) s FROM vip_cr WHERE uid = ? AND t >= ?").bind(uid, d0.getTime()).first();
    const seen = await db.prepare("SELECT t FROM vip_seen WHERE uid = ?").bind(uid).first(), seenT = seen ? seen.t : 0;
    const credits = (await db.prepare("SELECT id, pos, name, amount, day, auto, t FROM vip_cr WHERE uid = ? AND t > ? ORDER BY t DESC, id DESC LIMIT 10").bind(uid, seenT).all()).results
      .map(c => ({id: c.id, pos: c.pos, name: c.name || "", amount: c.amount, day: c.day, auto: !!c.auto, t: c.t}));
    const nx = act.map(nextAt).filter(x => x != null), b = await balances(db, uid), am = await actOf(db, act.concat(hist).map(p => p.id));
    const out = p => Object.assign(posOut(p, cfg.plans), {activity: am.get(p.id) || []});
    return {plans: visible(cfg).plans, enabled: cfg.enabled, active: act.map(out), history: hist.map(out),
      totals: {invested: r2(act.reduce((a, p) => a + p.amount, 0)), paidToday: r6(td ? td.s : 0), paidTotal: r6(s ? s.s : 0), reinvested: r6(s ? s.r : 0), nextPayAt: nx.length ? Math.min(...nx) : null},
      balances: {spot: b.spot, funding: b.funding}, credits, seenT, now: NOW()};
  }

  R["vip/plans"] = async ({db}) => visible(await vipCfg(db));
  R["vip/state"] = async ({env, me}) => state(env, me.id);
  /* v9.5 no login (listed in api.js OPEN); rate limited per IP */
  R["vip/public"] = async ({db, ip}) => { await limit(db, "vipp:" + ip, 120, 60e3); return vipPublic(db); };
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
    const id = "v" + uid6(), t = NOW(), auto = body.auto === true || body.auto === 1 ? 1 : 0;
    const pos = {id, uid: me.id, tier: p.tier, name: p.name, amount, rate: p.rate, fee: p.fee, days: p.days, auto};
    /* day 1 in advance, in the same batch: auto -> added to the amount, else -> Funding */
    const d1 = plan(pos, 1, 1), reinv = auto ? d1.sum : 0;
    /* payment + position + day 1 in ONE batch; the insert only happens while the user has fewer than MAX_RUN running plans */
    const st = [db.prepare(`INSERT INTO vip_pos (id, uid, pid, tier, name, amount, rate, fee, days, src, start, last, paid, st, auto, reinv, amt0) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 0, ?, ?, ? WHERE (SELECT COUNT(*) FROM vip_pos WHERE uid = ? AND st = 0) < ${MAX_RUN}`)
      .bind(id, me.id, p.id, p.tier, p.name, d1.amount, p.rate, p.fee, p.days, from, t, d1.sum, auto, reinv, amount, me.id)];
    const cr = crRows(db, pos, d1.days, t); if (cr) st.push(cr);
    const mv = [{uid: me.id, w: from, amt: -amount, kind: "vip_invest", ref: id, note: `${pname(p)} · ${p.days} days`}];
    if (!auto) d1.days.forEach(x => mv.push({uid: me.id, w: "funding", amt: x.net, kind: "vip_profit", ref: id, note: `${pname(p)} · day 1/${p.days} profit (paid in advance)`}));
    const ok = await atomicMove(db, st, mv);
    if (!ok) throw new E(`You can have at most ${MAX_RUN} running VIP plans.`);
    await creditAlert(env, pos, d1.sum);
    return Object.assign(await state(env, me.id), {id, steps: vipSteps({src: from, amount, name: pname(p), days: p.days, auto: !!auto})});
  };
  /* v9.5 more money into a RUNNING plan (same plan). New principal must stay <= the plan's CURRENT max. Debit + amount change in ONE batch,
     guarded by the row as read (id, uid, st = 0, last, amount): a payout or a second call in between makes the batch roll back. */
  R["vip/topup"] = async ({db, env, body, me}) => {
    real(me);
    if (body.demo || body.mode === "demo") throw new E("VIP Plans in Demo run on your device.");
    await limit(db, "vipt:" + me.id, 20, 60e3);
    await tables(db);
    const cfg = await vipCfg(db); if (!cfg.enabled) throw new E("VIP Plans are paused right now. Please try again later.");
    const from = String(body.from || ""); if (from !== "spot" && from !== "funding") throw new E("Choose Spot or Funding to pay from.");
    const a0 = +body.amount; if (!isFinite(a0) || !(a0 > 0)) throw new E("Enter a valid amount.");
    const add = Math.floor(a0 * 100 + 1e-7) / 100; if (!(add > 0)) throw new E("Enter a valid amount.");
    const id = String(body.id || ""); await payUser(env, me.id);
    const pos = await db.prepare("SELECT * FROM vip_pos WHERE id = ? AND uid = ? AND st = 0").bind(id, me.id).first();
    if (!pos) throw new E("Plan not found or already finished.");
    const p = cfg.plans.find(x => x.id === pos.pid); if (!p || !p.on) throw new E("This plan is not available.");
    if (pos.last >= pos.days) throw new E("This plan is about to finish. Please start a new plan.");
    const total = r6(pos.amount + add); if (total > p.max + 1e-9) throw new E("Above this plan's max. Upgrade to a higher plan.");
    const st = db.prepare("UPDATE vip_pos SET amount = ?, amt0 = ROUND(COALESCE(amt0, amount) + ?, 6) WHERE id = ? AND uid = ? AND st = 0 AND last = ? AND amount = ?").bind(total, add, id, me.id, pos.last, pos.amount);
    const ok = await atomicMove(db, [st], [{uid: me.id, w: from, amt: -add, kind: "vip_topup", ref: id, note: `${pname(pos)} · invest more`}]);
    if (!ok) throw new E("Your plan changed. Please try again.");
    return Object.assign(await state(env, me.id), {id});
  };
  /* v9.5 move a RUNNING plan to a higher plan. The unfinished day of the old plan earns nothing; the position restarts on the new plan like a fresh invest
     (start = now, day 1 paid in advance in the same batch, endAt = start + days). paid / reinv totals, auto flag and the first amt0 are kept. */
  R["vip/upgrade"] = async ({db, env, body, me}) => {
    real(me);
    if (body.demo || body.mode === "demo") throw new E("VIP Plans in Demo run on your device.");
    await limit(db, "vipt:" + me.id, 20, 60e3);
    await tables(db);
    const cfg = await vipCfg(db); if (!cfg.enabled) throw new E("VIP Plans are paused right now. Please try again later.");
    const a0 = body.amount == null || body.amount === "" ? 0 : +body.amount; if (!isFinite(a0) || a0 < 0) throw new E("Enter a valid amount.");
    const add = Math.floor(a0 * 100 + 1e-7) / 100, from = String(body.from || "");
    if (add > 0 && from !== "spot" && from !== "funding") throw new E("Choose Spot or Funding to pay from.");
    const id = String(body.id || ""); await payUser(env, me.id);
    const pos = await db.prepare("SELECT * FROM vip_pos WHERE id = ? AND uid = ? AND st = 0").bind(id, me.id).first();
    if (!pos) throw new E("Plan not found or already finished.");
    const cur = cfg.plans.find(x => x.id === pos.pid), np = cfg.plans.find(x => x.id === String(body.pid || ""));
    if (!np || !np.on) throw new E("This plan is not available.");
    if (np.id === pos.pid || (cur && np.order <= cur.order)) throw new E("Choose a higher plan.");
    const total = r6(pos.amount + add);
    if (total < np.min - 1e-9) throw new E(`Minimum for this plan is ${np.min} USDT.`);
    if (total > np.max + 1e-9) throw new E(`Maximum for this plan is ${np.max} USDT.`);
    const t = NOW(), auto = pos.auto ? 1 : 0, np2 = {id, uid: me.id, tier: np.tier, name: np.name, amount: total, rate: np.rate, fee: np.fee, days: np.days, auto};
    const d1 = plan(np2, 1, 1), reinv = auto ? d1.sum : 0, from0 = pos.tier || pos.name || "", to0 = np.tier || np.name || "";
    const st = [db.prepare("UPDATE vip_pos SET pid = ?, tier = ?, name = ?, amount = ?, rate = ?, fee = ?, days = ?, start = ?, last = 1, paid = ROUND(paid + ?, 6), reinv = ROUND(reinv + ?, 6), amt0 = ROUND(COALESCE(amt0, amount) + ?, 6) WHERE id = ? AND uid = ? AND st = 0 AND pid = ? AND last = ? AND amount = ? AND auto = ?")
      .bind(np.id, np.tier, np.name, d1.amount, np.rate, np.fee, np.days, t, d1.sum, reinv, add, id, me.id, pos.pid, pos.last, pos.amount, auto),
      db.prepare("INSERT INTO vip_act (pos_id, uid, pair, side, entry, exit, pnl, t) VALUES (?, ?, ?, 'upgrade', NULL, NULL, NULL, ?)").bind(id, me.id, `Upgraded from ${from0} to ${to0}`.slice(0, 80), t)];
    const cr = crRows(db, np2, d1.days, t); if (cr) st.push(cr);
    const mv = [];
    if (add > 0) mv.push({uid: me.id, w: from, amt: -add, kind: "vip_upgrade", ref: id, note: `${from0} to ${to0} · added to plan`});
    if (!auto) d1.days.forEach(x => mv.push({uid: me.id, w: "funding", amt: x.net, kind: "vip_profit", ref: id, note: `${pname(np)} · day 1/${np.days} profit (paid in advance)`}));
    const ok = await atomicMove(db, st, mv);
    if (!ok) throw new E("Your plan changed. Please try again.");
    await creditAlert(env, np2, d1.sum);
    return Object.assign(await state(env, me.id), {id});
  };
  /* turn auto-reinvest on / off on one of the user's running plans (from the next credit on) */
  R["vip/auto"] = async ({db, env, body, me}) => {
    real(me);
    if (body.demo || body.mode === "demo") throw new E("VIP Plans in Demo run on your device.");
    await limit(db, "vipa:" + me.id, 30, 60e3);
    await tables(db);
    const on = body.auto === true || body.auto === 1 ? 1 : 0;
    const r = await db.prepare("UPDATE vip_pos SET auto = ? WHERE id = ? AND uid = ? AND st = 0").bind(on, String(body.id || ""), me.id).run();
    if (!r.meta.changes) throw new E("Plan not found or already finished.");
    return state(env, me.id);
  };
  /* mark the credit notices up to t as seen */
  R["vip/seen"] = async ({db, body, me}) => {
    await tables(db);
    let t = +body.t; if (!isFinite(t) || t <= 0) t = NOW(); t = Math.min(Math.floor(t), NOW());
    await db.prepare("INSERT INTO vip_seen (uid, t) VALUES (?, ?) ON CONFLICT(uid) DO UPDATE SET t = MAX(t, excluded.t)").bind(me.id, t).run();
    return {ok: true, seenT: (await db.prepare("SELECT t FROM vip_seen WHERE uid = ?").bind(me.id).first()).t};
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
    const run = (await db.prepare("SELECT amount, rate, fee, days, start, last, st, auto FROM vip_pos WHERE st = 0").all()).results;
    const pd = await db.prepare("SELECT COALESCE(SUM(paid), 0) s, COALESCE(SUM(reinv), 0) r, COALESCE(SUM(CASE WHEN st = 1 THEN amount ELSE 0 END), 0) pr, COUNT(*) n FROM vip_pos").first();
    const t = NOW(); let due = 0;
    for (const p of run){   /* cash leaving to Funding in the next 24 h: profit days (not auto) + principal */
      let a = p.amount;
      for (let d = p.last; d < p.days && p.start + d * DAY <= t + DAY; d++){ const n = netOf(a, p); if (p.auto) a = r6(a + n); else due += n; }
      if (p.start + p.days * DAY <= t + DAY) due += a;
    }
    return {enabled: cfg.enabled,
      totals: {active: run.length, invested: r2(run.reduce((a, p) => a + p.amount, 0)), paidOut: r6(pd ? pd.s - pd.r : 0), reinvested: r6(pd ? pd.r : 0), principalBack: r2(pd ? pd.pr : 0), due24h: r2(due), all: pd ? pd.n : 0},
      positions: rows.map(p => Object.assign(posOut(p, cfg.plans), {uid: p.uid, email: p.email || "", user: p.uname || ""}))};
  };

  /* admin: the activity rows of one position (read-only) */
  R["admin/vip/act"] = async ({db, body, me}) => {
    if (me.role !== "admin") throw new E("Not allowed", 403);
    await tables(db);
    const id = String(body.pos_id || ""); if (!id) throw new E("Choose a position");
    const rows = (await db.prepare("SELECT * FROM vip_act WHERE pos_id = ? ORDER BY t DESC, id DESC LIMIT 200").bind(id).all()).results;
    return {pos_id: id, activity: rows.map(actOut)};
  };

  ctx.__vip = {payPos, payUser};
}

/* every minute: due payouts (cheap when nothing is due; at most 100 positions a run), and the one-time old Earn refund until it is done */
export async function cron(env, ctx, minute){
  const db = env.DB;
  if (!earnMigDone()) try { await earnRefundAll(env); } catch (e) { console.log("earnRefundAll", e && e.message); }
  try { await tables(db); } catch { return; }
  const rows = (await db.prepare("SELECT * FROM vip_pos WHERE st = 0 AND start + last * 86400000 <= ? ORDER BY start LIMIT 100").bind(NOW()).all()).results;
  for (const p of rows) try { await ctx.__vip.payPos(env, p); } catch (e) { console.log("vip pay", e && e.message); }
  if (minute === 29) try { await db.prepare("DELETE FROM vip_cr WHERE t < ?").bind(NOW() - 60 * DAY).run(); } catch {}
}
