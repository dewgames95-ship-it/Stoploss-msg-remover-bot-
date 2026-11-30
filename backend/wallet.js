/* NovaTrade Real-money wallet (server is the only source of truth).
   - Balances in micro-USDT (integer, 1 USDT = 1,000,000) per user per wallet; every change is a ledger row.
   - Deposit addresses: derived on the server from the admin's xpub (m/44'/60'/0' -> /0/<index>); no seed or private key on the server.
   - Deposits: a cron (every minute) reads USDT Transfer logs on BSC (BEP20) and Ethereum (ERC20) and credits the user's Spot wallet.
   - Withdrawals: the amount + fee is held from Spot at once; the admin pays from their own wallet and marks it paid (or rejects = refund). */
import {HDKey} from "@scure/bip32";
import {keccak_256} from "@noble/hashes/sha3";
import {secp256k1} from "@noble/curves/secp256k1";

export const WALLETS = ["spot", "funding", "futures", "binary", "options", "earn", "games", "predict", "cfd"];
export const MICRO = 1e6;
const toM = v => Math.round((+v || 0) * MICRO), fromM = m => Math.round(+m || 0) / MICRO;
const now = () => Date.now();
export const CHAINS = {
  bsc: {name: "BEP20 (BNB Smart Chain)", net: "BEP20", rpc: "https://bsc-rpc.publicnode.com", usdt: "0x55d398326f99059ff775485246999027b3197955", dec: 18, conf: 15, range: 900, minutes: 1},
  eth: {name: "ERC20 (Ethereum)", net: "ERC20", rpc: "https://ethereum-rpc.publicnode.com", usdt: "0xdac17f958d2ee523a2206206994597c13d831ec7", dec: 6, conf: 12, range: 300, minutes: 3}
};
const TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const hex = u => [...u].map(x => x.toString(16).padStart(2, "0")).join("");

export class WErr extends Error { constructor(m, s = 400){ super(m); this.s = s; } }

function checksum(a){
  const l = a.toLowerCase().replace(/^0x/, ""), h = hex(keccak_256(new TextEncoder().encode(l)));
  return "0x" + [...l].map((c, i) => parseInt(h[i], 16) >= 8 ? c.toUpperCase() : c).join("");
}
export function deriveAddr(xpub, i){
  let n = HDKey.fromExtendedKey(xpub);
  if (n.depth === 3) n = n.deriveChild(0); else if (n.depth !== 4) throw new WErr("xpub must be at m/44'/60'/0' or m/44'/60'/0'/0");
  const pub = secp256k1.ProjectivePoint.fromHex(n.deriveChild(i).publicKey).toRawBytes(false).slice(1);
  return checksum("0x" + hex(keccak_256(pub).slice(-20)));
}

export async function hdCfg(db){
  let c = {}; try { const r = await db.prepare("SELECT v FROM secrets WHERE k = 'hdw'").first(); c = r ? JSON.parse(r.v) : {}; } catch {}
  return Object.assign({xpub: "", chains: {bsc: true, eth: false}, minDep: 10, minWd: 10, fee: {bsc: 1, eth: 5}}, c);
}

export async function balances(db, uid){
  const r = await db.prepare("SELECT w, bal FROM wallets WHERE uid = ?").bind(uid).all();
  const o = {}; WALLETS.forEach(w => o[w] = 0); for (const x of r.results) o[x.w] = fromM(x.bal);
  return o;
}
/* atomic: credit (amt > 0) or debit (amt < 0, only if enough balance). Returns new balance (USDT) or throws */
export async function move(db, uid, w, amtUsdt, kind, ref = "", note = ""){
  if (!WALLETS.includes(w)) throw new WErr("Unknown wallet");
  const m = toM(amtUsdt); if (!m) return null;
  await db.prepare("INSERT OR IGNORE INTO wallets (uid, w, bal) VALUES (?, ?, 0)").bind(uid, w).run();
  const r = m > 0 ? await db.prepare("UPDATE wallets SET bal = bal + ? WHERE uid = ? AND w = ?").bind(m, uid, w).run()
                  : await db.prepare("UPDATE wallets SET bal = bal + ? WHERE uid = ? AND w = ? AND bal >= ?").bind(m, uid, w, -m).run();
  if (!r.meta.changes) throw new WErr("Insufficient balance");
  const b = await db.prepare("SELECT bal FROM wallets WHERE uid = ? AND w = ?").bind(uid, w).first();
  await db.prepare("INSERT INTO ledger (uid, w, amt, bal, kind, ref, note, t) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").bind(uid, w, m, b.bal, kind, String(ref).slice(0, 120), String(note).slice(0, 200), now()).run();
  return fromM(b.bal);
}

/* user notification + admin feed rows (read by the app through sync like any record) */
export async function notify(db, uid, title, body, tone = "info", link = ""){
  const id = "s" + now().toString(36) + Math.random().toString(36).slice(2, 6);
  const m = {id, t: now(), uid, title, body, tone, link, popup: false, pushed: false, seen: false};
  await db.prepare("INSERT OR REPLACE INTO recs (k, id, uid, v, t) VALUES ('nt_adm_msgq', ?, ?, ?, ?)").bind(id, uid, JSON.stringify(m), now()).run();
}
export async function feed(db, uid, name, k, text, link){
  const id = "f" + now().toString(36) + Math.random().toString(36).slice(2, 6);
  const e = {id, t: now(), k, uid, name: name || "User", a: text, link: link || "#/admin/realfin", mode: "real"};
  await db.prepare("INSERT OR REPLACE INTO recs (k, id, uid, v, t) VALUES ('nt_adm_feed', ?, ?, ?, ?)").bind(id, uid, JSON.stringify(e), now()).run();
}

async function addrOf(db, uid, cfg){
  let r = await db.prepare("SELECT addr FROM addrs WHERE uid = ?").bind(uid).first();
  if (r) return r.addr;
  if (!cfg.xpub) return "";
  for (let tries = 0; tries < 3; tries++){
    const mx = await db.prepare("SELECT COALESCE(MAX(idx), -1) AS m FROM addrs").first();
    const idx = mx.m + 1, addr = deriveAddr(cfg.xpub, idx);
    const ins = await db.prepare("INSERT OR IGNORE INTO addrs (uid, idx, addr, t) VALUES (?, ?, ?, ?)").bind(uid, idx, addr.toLowerCase(), now()).run();
    if (ins.meta.changes) return addr.toLowerCase();
    r = await db.prepare("SELECT addr FROM addrs WHERE uid = ?").bind(uid).first(); if (r) return r.addr;
  }
  throw new WErr("Could not create a deposit address. Try again.");
}

const rows = async (q) => (await q.all()).results;

export function walletRoutes(R, {E, limit}){
  R["wallet/state"] = async ({db, me}) => {
    const cfg = await hdCfg(db);
    const usd = l => l.map(x => Object.assign(x, {amt: fromM(x.amt)}, x.bal != null ? {bal: fromM(x.bal)} : {}, x.fee != null ? {fee: fromM(x.fee)} : {}));
    return {wallets: await balances(db, me.id),
      ledger: usd(await rows(db.prepare("SELECT w, amt, bal, kind, ref, note, t FROM ledger WHERE uid = ? ORDER BY id DESC LIMIT 60").bind(me.id))),
      deposits: usd(await rows(db.prepare("SELECT id, chain, amt, status, t, tx FROM deposits WHERE uid = ? ORDER BY t DESC LIMIT 30").bind(me.id))),
      withdrawals: usd(await rows(db.prepare("SELECT id, chain, addr, amt, fee, status, tx, t, done FROM withdrawals WHERE uid = ? ORDER BY t DESC LIMIT 30").bind(me.id))),
      cfg: {chains: Object.entries(CHAINS).filter(([k]) => cfg.chains[k]).map(([k, c]) => ({k, name: c.name, net: c.net, conf: c.conf, minutes: c.minutes, fee: +cfg.fee[k] || 0})), minDep: cfg.minDep, minWd: cfg.minWd, ready: !!cfg.xpub}};
  };
  R["wallet/address"] = async ({db, me}) => {
    const cfg = await hdCfg(db); if (!cfg.xpub) throw new E("Deposits are not open yet. Please try later.", 503);
    return {addr: await addrOf(db, me.id, cfg)};
  };
  R["wallet/transfer"] = async ({db, body, me}) => {
    const from = String(body.from || ""), to = String(body.to || ""), a = Math.floor((+body.amount || 0) * 100) / 100;
    if (!WALLETS.includes(from) || !WALLETS.includes(to) || from === to) throw new E("Choose two different wallets");
    if (!(a > 0)) throw new E("Enter a valid amount");
    const ref = "tr" + now().toString(36);
    await move(db, me.id, from, -a, "transfer_out", ref, "To " + to);
    await move(db, me.id, to, a, "transfer_in", ref, "From " + from);
    return {wallets: await balances(db, me.id)};
  };
  R["wallet/withdraw"] = async ({db, body, me}) => {
    const cfg = await hdCfg(db), chain = String(body.chain || ""), addr = String(body.addr || "").trim(), a = Math.floor((+body.amount || 0) * 100) / 100;
    if (!CHAINS[chain] || !cfg.chains[chain]) throw new E("This network is not available");
    if (!/^0x[0-9a-fA-F]{40}$/.test(addr)) throw new E("Enter a valid address (0x...)");
    if (!(a >= cfg.minWd)) throw new E(`Minimum withdrawal is ${cfg.minWd} USDT`);
    if (me.blocked) throw new E("Account suspended", 403);
    let ex = {}; try { ex = JSON.parse(me.extra || "{}"); } catch {}
    if (ex.frozen) throw new E("Your account is frozen. Please contact support.", 403);
    await limit(db, "wd:" + me.id, 10, 864e5);
    const fee = +cfg.fee[chain] || 0, id = "w" + now().toString(36) + Math.random().toString(36).slice(2, 5);
    await move(db, me.id, "spot", -(a + fee), "withdraw_hold", id, `${a} USDT to ${addr.slice(0, 8)}… (${CHAINS[chain].net})`);
    await db.prepare("INSERT INTO withdrawals (id, uid, chain, addr, amt, fee, status, tx, t, done) VALUES (?, ?, ?, ?, ?, ?, 'pending', '', ?, 0)").bind(id, me.id, chain, addr, toM(a), toM(fee), now()).run();
    await feed(db, me.id, me.name, "wd", `Withdrawal request ${a} USDT (${CHAINS[chain].net})`, "#/admin/realfin");
    return {id, wallets: await balances(db, me.id)};
  };

  /* ---------- admin ---------- */
  const adm = me => { if (me.role !== "admin") throw new E("Not allowed", 403); };
  R["admin/hdw"] = async ({db, body, me}) => {
    adm(me); const c = await hdCfg(db);
    if (body.set){
      if (body.xpub !== undefined){
        const x = String(body.xpub || "").trim();
        if (x){ if (c.xpub && c.xpub !== x && await db.prepare("SELECT 1 FROM addrs LIMIT 1").first()) throw new E("Users already have addresses from the current xpub. Changing it would lose their deposits.");
          deriveAddr(x, 0); }
        c.xpub = x;
      }
      if (body.chains) c.chains = {bsc: !!body.chains.bsc, eth: !!body.chains.eth};
      ["minDep", "minWd"].forEach(k => { if (body[k] != null) c[k] = Math.max(1, +body[k] || 1); });
      if (body.fee) c.fee = {bsc: Math.max(0, +body.fee.bsc || 0), eth: Math.max(0, +body.fee.eth || 0)};
      await db.prepare("INSERT OR REPLACE INTO secrets (k, v, t) VALUES ('hdw', ?, ?)").bind(JSON.stringify(c), now()).run();
    }
    const n = await db.prepare("SELECT COUNT(*) AS n FROM addrs").first();
    const st = await rows(db.prepare("SELECT chain, last, t FROM chainstate"));
    return {cfg: Object.assign({}, c, {xpub: c.xpub ? c.xpub.slice(0, 12) + "…" + c.xpub.slice(-6) : ""}), hasXpub: !!c.xpub, addresses: n.n, scan: st};
  };
  R["admin/realfin"] = async ({db, me}) => {
    adm(me);
    const tot = await rows(db.prepare("SELECT w, SUM(bal) AS s FROM wallets GROUP BY w"));
    return {
      totals: Object.fromEntries(tot.map(x => [x.w, fromM(x.s)])),
      withdrawals: (await rows(db.prepare("SELECT x.*, u.name, u.email FROM withdrawals x LEFT JOIN users u ON u.id = x.uid ORDER BY (x.status = 'pending') DESC, x.t DESC LIMIT 100"))).map(x => Object.assign(x, {amt: fromM(x.amt), fee: fromM(x.fee)})),
      deposits: (await rows(db.prepare("SELECT d.*, u.name, u.email FROM deposits d LEFT JOIN users u ON u.id = d.uid ORDER BY d.t DESC LIMIT 100"))).map(x => Object.assign(x, {amt: fromM(x.amt)}))
    };
  };
  R["admin/withdraw"] = async ({db, body, me}) => {
    adm(me);
    const w = await db.prepare("SELECT * FROM withdrawals WHERE id = ?").bind(String(body.id || "")).first();
    if (!w || w.status !== "pending") throw new E("Request not found or already handled");
    if (body.ok){
      const tx = String(body.tx || "").trim(); if (tx && !/^0x[0-9a-fA-F]{64}$/.test(tx)) throw new E("Transaction hash looks wrong (0x + 64 characters)");
      const r = await db.prepare("UPDATE withdrawals SET status = 'paid', tx = ?, done = ? WHERE id = ? AND status = 'pending'").bind(tx, now(), w.id).run();
      if (!r.meta.changes) throw new E("Already handled");
      await notify(db, w.uid, "Withdrawal sent", `${fromM(w.amt)} USDT was sent to ${w.addr.slice(0, 8)}…${tx ? " · Tx " + tx.slice(0, 10) + "…" : ""}`, "ok", "#/withdraw");
    } else {
      const r = await db.prepare("UPDATE withdrawals SET status = 'rejected', done = ? WHERE id = ? AND status = 'pending'").bind(now(), w.id).run();
      if (!r.meta.changes) throw new E("Already handled");
      await move(db, w.uid, "spot", fromM(w.amt + w.fee), "withdraw_refund", w.id, String(body.reason || "Rejected"));
      await notify(db, w.uid, "Withdrawal rejected", `${fromM(w.amt)} USDT was returned to your Spot wallet${body.reason ? ": " + String(body.reason).slice(0, 120) : "."}`, "bad", "#/withdraw");
    }
    return {ok: true};
  };
  R["admin/credit"] = async ({db, body, me}) => {
    adm(me);
    const uid = String(body.uid || ""), w = String(body.w || "spot"), a = Math.round((+body.amount || 0) * 100) / 100, note = String(body.note || "Admin adjustment").slice(0, 120);
    if (!(await db.prepare("SELECT 1 FROM users WHERE id = ?").bind(uid).first())) throw new E("User not found", 404);
    if (!a) throw new E("Enter an amount");
    await move(db, uid, w, a, "admin", "adm" + now().toString(36), note);
    await notify(db, uid, a > 0 ? "Balance credited" : "Balance adjusted", `${a > 0 ? "+" : ""}${a} USDT · ${note}`, a > 0 ? "ok" : "info", "#/assets");
    return {wallets: await balances(db, uid)};
  };
  R["admin/userwallet"] = async ({db, body, me}) => {
    adm(me); const uid = String(body.uid || "");
    const a = await db.prepare("SELECT addr FROM addrs WHERE uid = ?").bind(uid).first();
    return {wallets: await balances(db, uid), addr: a ? a.addr : "", ledger: (await rows(db.prepare("SELECT w, amt, bal, kind, ref, note, t FROM ledger WHERE uid = ? ORDER BY id DESC LIMIT 100").bind(uid))).map(x => Object.assign(x, {amt: fromM(x.amt), bal: fromM(x.bal)}))};
  };
}

/* ---------- cron: scan the chains for USDT deposits ---------- */
async function rpc(url, method, params){
  const r = await fetch(url, {method: "POST", headers: {"content-type": "application/json"}, body: JSON.stringify({jsonrpc: "2.0", id: 1, method, params})});
  const j = await r.json(); if (j.error) throw new Error(j.error.message || "rpc error"); return j.result;
}
export async function scanDeposits(env){
  const db = env.DB, cfg = await hdCfg(db); if (!cfg.xpub) return;
  const all = await rows(db.prepare("SELECT a.uid, a.addr, u.name FROM addrs a JOIN users u ON u.id = a.uid"));
  const byAddr = new Map(all.map(x => [x.addr.toLowerCase(), x]));
  const minute = Math.floor(now() / 60000);
  for (const [k, c] of Object.entries(CHAINS)){
    if (!cfg.chains[k] || minute % c.minutes) continue;
    try {
      const latest = parseInt(await rpc(c.rpc, "eth_blockNumber", []), 16), safe = latest - c.conf;
      const st = await db.prepare("SELECT last FROM chainstate WHERE chain = ?").bind(k).first();
      let from = st ? st.last + 1 : safe - 50; if (safe - from > c.range * 20) from = safe - c.range * 20;   /* far behind: skip ahead */
      const to = Math.min(safe, from + c.range - 1); if (to < from) continue;
      if (byAddr.size){
        const addrs = [...byAddr.keys()];
        for (let i = 0; i < addrs.length; i += 200){
          const topics = [TRANSFER, null, addrs.slice(i, i + 200).map(a => "0x" + a.slice(2).padStart(64, "0"))];
          const logs = await rpc(c.rpc, "eth_getLogs", [{address: c.usdt, fromBlock: "0x" + from.toString(16), toBlock: "0x" + to.toString(16), topics}]);
          for (const lg of logs || []){
            const dest = "0x" + String(lg.topics[2]).slice(-40), u = byAddr.get(dest.toLowerCase()); if (!u) continue;
            const raw = BigInt(lg.data), micro = Number(c.dec > 6 ? raw / 10n ** BigInt(c.dec - 6) : raw * 10n ** BigInt(6 - c.dec));
            const id = `${k}:${lg.transactionHash}:${parseInt(lg.logIndex, 16)}`, amt = micro / MICRO;
            const ok = amt >= cfg.minDep;
            const ins = await db.prepare("INSERT OR IGNORE INTO deposits (id, uid, chain, addr, amt, block, tx, status, t) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
              .bind(id, u.uid, k, dest.toLowerCase(), micro, parseInt(lg.blockNumber, 16), lg.transactionHash, ok ? "credited" : "below_min", now()).run();
            if (!ins.meta.changes) continue;
            if (ok){
              await move(db, u.uid, "spot", amt, "deposit", id, `${c.net} deposit`);
              await notify(db, u.uid, "Deposit received", `+${amt} USDT (${c.net}) credited to your Spot wallet`, "ok", "#/assets");
              await feed(db, u.uid, u.name, "dep", `Deposit ${amt} USDT (${c.net})`, "#/admin/realfin");
            } else await notify(db, u.uid, "Deposit below minimum", `${amt} USDT (${c.net}) is below the minimum of ${cfg.minDep} USDT and was not credited. Contact support.`, "bad", "#/deposit");
          }
        }
      }
      await db.prepare("INSERT OR REPLACE INTO chainstate (chain, last, t) VALUES (?, ?, ?)").bind(k, to, now()).run();
    } catch (e) { /* network hiccup: next minute retries from the same block */ }
  }
}
