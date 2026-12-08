-- v8.9 API Trade (signal copy on the user's own exchange) — server tables.
-- Safety model: regular users connect Read + Futures ONLY (no withdraw). Commission is taken from the user's APP wallet, never their exchange.
-- Owner / testing accounts (owner = 1, connected from Admin -> My Accounts) are the platform owner's own accounts: full control incl. withdraw,
-- and that withdraw may go ONLY to an address on the owner's own allowlist (gcfg nt_at_wl). Every exchange call egresses through the VPS executor.

-- One connected exchange account. key_enc = AES-GCM sealed JSON {key,secret,pass?} (Worker secret API_VAULT_KEY). The raw key/secret never leave the executor path.
CREATE TABLE IF NOT EXISTS at_acct (
  id       TEXT PRIMARY KEY,           -- random id
  uid      TEXT NOT NULL,              -- owner user id (the owner's own user for owner accounts)
  owner    INTEGER NOT NULL DEFAULT 0, -- 1 = platform owner's own / testing account (full control, admin-managed)
  ex       TEXT NOT NULL,              -- 'binance' | 'bingx'
  label    TEXT DEFAULT '',            -- owner-set label for My Accounts ("Main", "Test 1", ...)
  key_enc  TEXT NOT NULL,              -- sealed {key,secret,pass?}
  ip       TEXT DEFAULT '',            -- assigned sticky egress IP shown to the user to whitelist
  perms    TEXT DEFAULT '{}',          -- last validate result {read,futures,withdraw,transfer,ip,wl}
  st       TEXT NOT NULL DEFAULT 'pending', -- pending | ok | bad
  reason   TEXT DEFAULT '',            -- last failure reason
  paused   INTEGER NOT NULL DEFAULT 0, -- admin / commission pause of new copies
  grace    INTEGER NOT NULL DEFAULT 0, -- one 12h grace per cycle: ts when grace ends
  act_at   INTEGER NOT NULL DEFAULT 0, -- activation time (cycle anchor); 0 = not activated
  cyc_at   INTEGER NOT NULL DEFAULT 0, -- current 24h cycle start
  pend     INTEGER NOT NULL DEFAULT 0, -- pending commission, micro-USDT (carried forward)
  last_bal TEXT DEFAULT '',            -- cached futures balance (display)
  created  INTEGER NOT NULL,
  t        INTEGER NOT NULL,           -- last update
  deleted  INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS at_acct_uid ON at_acct(uid, deleted);
CREATE INDEX IF NOT EXISTS at_acct_owner ON at_acct(owner, deleted);

-- A copied / placed trade. v = JSON in the app's trade shape. st 0 = open/pending, 1 = closed (history).
CREATE TABLE IF NOT EXISTS at_trade (
  id    TEXT PRIMARY KEY,
  uid   TEXT NOT NULL,
  acct  TEXT NOT NULL,
  ch    TEXT DEFAULT '',   -- source signal channel
  sym   TEXT NOT NULL,
  side  TEXT NOT NULL,
  st    INTEGER NOT NULL DEFAULT 0,
  cycle INTEGER NOT NULL DEFAULT 0,   -- settlement cycle this trade's realized pnl belongs to
  pnl   INTEGER NOT NULL DEFAULT 0,   -- realized net pnl micro-USDT (after fees) once closed
  v     TEXT NOT NULL,
  t0    INTEGER NOT NULL,
  t     INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS at_trade_acct ON at_trade(acct, st, t);
CREATE INDEX IF NOT EXISTS at_trade_uid ON at_trade(uid, st, t);
CREATE INDEX IF NOT EXISTS at_trade_ch ON at_trade(ch, st, t);

-- Per (user, channel) settings. ch = '0' is the user default edited by the UI.
CREATE TABLE IF NOT EXISTS at_set (
  uid TEXT NOT NULL,
  ch  TEXT NOT NULL DEFAULT '0',
  v   TEXT NOT NULL DEFAULT '{}',
  t   INTEGER NOT NULL,
  PRIMARY KEY (uid, ch)
);

-- Commission ledger: one row per (acct, cycle). Taken from the user's APP wallet. txid = app ledger ref (not an exchange withdrawal).
CREATE TABLE IF NOT EXISTS at_comm (
  id     INTEGER PRIMARY KEY AUTOINCREMENT,
  uid    TEXT NOT NULL,
  acct   TEXT NOT NULL,
  cycle  INTEGER NOT NULL,
  net    INTEGER NOT NULL DEFAULT 0,   -- cycle net profit micro-USDT
  share  INTEGER NOT NULL DEFAULT 0,   -- commission micro-USDT booked for this cycle
  taken  INTEGER NOT NULL DEFAULT 0,   -- actually deducted so far micro-USDT
  status TEXT NOT NULL DEFAULT 'pending', -- pending | due | paid | carried | waived
  txid   TEXT DEFAULT '',              -- app wallet ledger ref
  t      INTEGER NOT NULL,
  UNIQUE (acct, cycle)
);
CREATE INDEX IF NOT EXISTS at_comm_uid ON at_comm(uid, t);

-- Signal ingestion dedup + log (the VPS worker POSTs parsed signals here).
CREATE TABLE IF NOT EXISTS at_sig (
  id    INTEGER PRIMARY KEY AUTOINCREMENT,
  ch    TEXT NOT NULL,
  msgid INTEGER NOT NULL,
  kind  TEXT NOT NULL,     -- signal | update | fail
  sym   TEXT DEFAULT '',
  side  TEXT DEFAULT '',
  v     TEXT NOT NULL DEFAULT '{}',
  t     INTEGER NOT NULL,
  UNIQUE (ch, msgid)
);
CREATE INDEX IF NOT EXISTS at_sig_t ON at_sig(t);
