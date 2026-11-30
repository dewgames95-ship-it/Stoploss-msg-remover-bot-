-- NovaTrade D1 schema (v1). Apply: npx wrangler d1 execute novatrade-db --remote --file backend/schema.sql
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  pass TEXT NOT NULL,            -- pbkdf2$iter$salt$hash
  role TEXT NOT NULL DEFAULT 'user',
  ref TEXT DEFAULT '',
  blocked INTEGER NOT NULL DEFAULT 0,
  extra TEXT NOT NULL DEFAULT '{}', -- other account fields (kyc, code, frozen, ...)
  created INTEGER NOT NULL,
  updated INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS users_upd ON users(updated);
CREATE TABLE IF NOT EXISTS sessions (
  th TEXT PRIMARY KEY,           -- sha256(token)
  uid TEXT NOT NULL,
  created INTEGER NOT NULL,
  exp INTEGER NOT NULL,
  dev TEXT DEFAULT ''
);
CREATE INDEX IF NOT EXISTS sessions_uid ON sessions(uid);
-- private per-user data (compressed app stores)
CREATE TABLE IF NOT EXISTS docs (
  uid TEXT NOT NULL, k TEXT NOT NULL, v TEXT, t INTEGER NOT NULL,
  PRIMARY KEY (uid, k)
);
CREATE INDEX IF NOT EXISTS docs_t ON docs(uid, t);
-- global settings (public read / admin write) and admin-only keys
CREATE TABLE IF NOT EXISTS gcfg (k TEXT PRIMARY KEY, v TEXT, t INTEGER NOT NULL);
-- shared records (activity feed, KYC requests, admin messages, inbox); v NULL = deleted
CREATE TABLE IF NOT EXISTS recs (
  k TEXT NOT NULL, id TEXT NOT NULL, uid TEXT NOT NULL DEFAULT '', v TEXT, t INTEGER NOT NULL,
  PRIMARY KEY (k, id)
);
CREATE INDEX IF NOT EXISTS recs_t ON recs(t);
CREATE INDEX IF NOT EXISTS recs_uid ON recs(uid, t);
-- login rate limit
CREATE TABLE IF NOT EXISTS attempts (key TEXT PRIMARY KEY, n INTEGER NOT NULL, t INTEGER NOT NULL);
-- v2: server-only secrets (AI key + AI settings). Never returned to any client.
CREATE TABLE IF NOT EXISTS secrets (k TEXT PRIMARY KEY, v TEXT, t INTEGER NOT NULL);
