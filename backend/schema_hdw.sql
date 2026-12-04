-- HD wallet (Step 6, backend/hdw.js). Apply: npx wrangler d1 execute novatrade-db --remote --file backend/schema_hdw.sql
-- EVM deposit addresses stay in the v7.8 table `addrs` (uid, idx, addr); TRON addresses use the same index here.
CREATE TABLE IF NOT EXISTS hd_tron (uid TEXT PRIMARY KEY, idx INTEGER NOT NULL UNIQUE, addr TEXT NOT NULL UNIQUE, t INTEGER NOT NULL);
-- last time a user opened a deposit address (those are checked first)
CREATE TABLE IF NOT EXISTS hd_seen (uid TEXT PRIMARY KEY, t INTEGER NOT NULL);
-- deposits of every coin/network (amt = coin amount, usd = credited micro-USDT)
CREATE TABLE IF NOT EXISTS hd_dep (id TEXT PRIMARY KEY, uid TEXT NOT NULL, net TEXT NOT NULL, coin TEXT NOT NULL, addr TEXT NOT NULL, raw TEXT NOT NULL, amt REAL NOT NULL,
  usd INTEGER NOT NULL DEFAULT 0, price REAL NOT NULL DEFAULT 0, tx TEXT DEFAULT '', block INTEGER DEFAULT 0, status TEXT NOT NULL, t INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS hd_dep_uid ON hd_dep(uid, t);
CREATE INDEX IF NOT EXISTS hd_dep_t ON hd_dep(t);
-- withdrawals: amt = coin amount the user entered (fee included), send = amount paid out, usd = micro-USDT held from the user
CREATE TABLE IF NOT EXISTS hd_wd (id TEXT PRIMARY KEY, uid TEXT NOT NULL, coin TEXT NOT NULL, net TEXT NOT NULL, addr TEXT NOT NULL, amt TEXT NOT NULL, fee TEXT NOT NULL, send TEXT NOT NULL,
  usd INTEGER NOT NULL, price REAL NOT NULL DEFAULT 1, src TEXT NOT NULL DEFAULT '{}', status TEXT NOT NULL, reason TEXT DEFAULT '', tx TEXT DEFAULT '', raw TEXT DEFAULT '',
  nonce INTEGER, exp INTEGER DEFAULT 0, auto INTEGER DEFAULT 0, err TEXT DEFAULT '', t INTEGER NOT NULL, upd INTEGER NOT NULL, done INTEGER DEFAULT 0);
CREATE INDEX IF NOT EXISTS hd_wd_uid ON hd_wd(uid, t);
CREATE INDEX IF NOT EXISTS hd_wd_st ON hd_wd(status, t);
CREATE INDEX IF NOT EXISTS hd_wd_addr ON hd_wd(addr, t);
-- sweeps from deposit addresses to the admin destination (gas_tx = native gas top-up from the hot wallet)
CREATE TABLE IF NOT EXISTS hd_sweep (id TEXT PRIMARY KEY, net TEXT NOT NULL, coin TEXT NOT NULL, addr TEXT NOT NULL, uid TEXT NOT NULL, idx INTEGER NOT NULL, status TEXT NOT NULL,
  amt TEXT DEFAULT '', gas_tx TEXT DEFAULT '', gas_raw TEXT DEFAULT '', tx TEXT DEFAULT '', raw TEXT DEFAULT '', nonce INTEGER, exp INTEGER DEFAULT 0, err TEXT DEFAULT '', tries INTEGER DEFAULT 0, force INTEGER DEFAULT 0, t INTEGER NOT NULL, upd INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS hd_sweep_st ON hd_sweep(status, upd);
CREATE INDEX IF NOT EXISTS hd_sweep_addr ON hd_sweep(net, addr);
-- native balance bookkeeping on EVM deposit addresses (detects native coin deposits): known = expected balance in wei
CREATE TABLE IF NOT EXISTS hd_nbal (net TEXT NOT NULL, addr TEXT NOT NULL, known TEXT NOT NULL, t INTEGER NOT NULL, PRIMARY KEY (net, addr));
-- our own transactions that change a deposit address balance (block NULL = not confirmed yet)
CREATE TABLE IF NOT EXISTS hd_op (id TEXT PRIMARY KEY, net TEXT NOT NULL, addr TEXT NOT NULL, delta TEXT, tx TEXT NOT NULL, block INTEGER, t INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS hd_op_addr ON hd_op(net, addr);
-- scan cursors (k = "logs:<net>", "nat:<net>", "tron") and hot-wallet nonces (k = "nonce:<net>")
CREATE TABLE IF NOT EXISTS hd_state (k TEXT PRIMARY KEY, v TEXT NOT NULL, t INTEGER NOT NULL);
-- short leases so two runs never use the hot wallet at the same time
CREATE TABLE IF NOT EXISTS hd_lock (k TEXT PRIMARY KEY, until INTEGER NOT NULL);
-- v8.2 Solana deposit addresses (same index as the EVM address; the server also creates this table on first use)
CREATE TABLE IF NOT EXISTS hd_sol (uid TEXT PRIMARY KEY, idx INTEGER NOT NULL UNIQUE, addr TEXT NOT NULL UNIQUE, t INTEGER NOT NULL);
