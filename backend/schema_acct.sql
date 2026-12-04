-- v8.0 account security, admin audit log, app error log, Real daily check-in (backend/eng_acct.js)
-- Apply: npx wrangler d1 execute novatrade-db --remote --file backend/schema_acct.sql
CREATE TABLE IF NOT EXISTS acct (
  uid TEXT PRIMARY KEY,
  tfa TEXT DEFAULT '',            -- Google Authenticator secret (AES-GCM encrypted when SEED_KEY is set)
  tfa_on INTEGER NOT NULL DEFAULT 0,
  tfa_step INTEGER NOT NULL DEFAULT 0,   -- last used 30 s step (a code works once)
  rec TEXT DEFAULT '',            -- sha256 of the recovery code
  wd_lock INTEGER NOT NULL DEFAULT 0,    -- withdrawals paused until this time (after a security change)
  pw_at INTEGER NOT NULL DEFAULT 0,
  t INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS acct_log (id INTEGER PRIMARY KEY AUTOINCREMENT, uid TEXT NOT NULL, kind TEXT NOT NULL, ip TEXT DEFAULT '', cc TEXT DEFAULT '', dev TEXT DEFAULT '', t INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS acct_log_uid ON acct_log(uid, id);
CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY AUTOINCREMENT, uid TEXT NOT NULL, path TEXT NOT NULL, info TEXT DEFAULT '', ip TEXT DEFAULT '', t INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS audit_t ON audit(t);
CREATE TABLE IF NOT EXISTS errlog (id INTEGER PRIMARY KEY AUTOINCREMENT, h TEXT NOT NULL UNIQUE, uid TEXT DEFAULT '', msg TEXT NOT NULL, src TEXT DEFAULT '', page TEXT DEFAULT '', ver TEXT DEFAULT '', ua TEXT DEFAULT '', n INTEGER NOT NULL DEFAULT 1, t0 INTEGER NOT NULL, t INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS errlog_t ON errlog(t);
CREATE TABLE IF NOT EXISTS rw_ci (uid TEXT NOT NULL, d TEXT NOT NULL, amt REAL NOT NULL, w TEXT NOT NULL, t INTEGER NOT NULL, PRIMARY KEY (uid, d));
