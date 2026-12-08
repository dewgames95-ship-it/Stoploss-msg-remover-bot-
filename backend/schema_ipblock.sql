-- v9.5 IP block (backend/eng_ipblock.js): every request from an exact blocked IP is refused by backend/worker.js (403 "Access blocked").
-- Also created on first use by the module.
-- uid: set when the IP was added by "Block user" (removed together on Unblock user); empty = added by hand
CREATE TABLE IF NOT EXISTS ip_block (ip TEXT PRIMARY KEY, note TEXT DEFAULT '', "by" TEXT DEFAULT '', t INTEGER NOT NULL, uid TEXT DEFAULT '');
CREATE INDEX IF NOT EXISTS ip_block_t ON ip_block(t);
CREATE INDEX IF NOT EXISTS ip_block_uid ON ip_block(uid);
-- accounts blocked by Admin -> Block user: login and sign-up with this email answer "Access blocked"
CREATE TABLE IF NOT EXISTS ip_block_user (uid TEXT PRIMARY KEY, email TEXT NOT NULL, note TEXT DEFAULT '', "by" TEXT DEFAULT '', t INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS ip_block_user_email ON ip_block_user(email);
-- one row (k = 'v'): changed on every add / del, so each Worker isolate re-reads the list only when it changed (checked every 60 s)
CREATE TABLE IF NOT EXISTS ip_block_ver (k TEXT PRIMARY KEY, v INTEGER NOT NULL);
