-- Real trading engines (backend/eng_trade.js). Apply after schema.sql. Safe to run again.
-- tpos: every open position / order (st = 0) and history row (st = 1) of Up/Down, Futures, Spot, Options and CFD, per user.
CREATE TABLE IF NOT EXISTS tpos (
  uid TEXT NOT NULL,
  id TEXT NOT NULL,
  k TEXT NOT NULL,            -- bin | fut | ford | flog | hold | sord | sfill | opt | cfd
  st INTEGER NOT NULL DEFAULT 0,
  sym TEXT NOT NULL DEFAULT '',
  v TEXT NOT NULL,            -- the record in the app's own shape (JSON)
  t INTEGER NOT NULL DEFAULT 0,
  due INTEGER NOT NULL DEFAULT 0,   -- expiry (bin / opt) or 1 = spot holding with TP/SL
  tc INTEGER NOT NULL DEFAULT 0,    -- closed time (history)
  PRIMARY KEY (uid, id)
);
CREATE INDEX IF NOT EXISTS tpos_due ON tpos (st, k, due);
CREATE INDEX IF NOT EXISTS tpos_sym ON tpos (st, sym);
CREATE INDEX IF NOT EXISTS tpos_hist ON tpos (uid, st, tc);
-- tkv: small server caches (crypto rank, cron cursors per symbol) and test-only forced prices (tp:<SYM>, read only when TEST_PRICES = "1")
CREATE TABLE IF NOT EXISTS tkv (k TEXT PRIMARY KEY, v TEXT, t INTEGER);
