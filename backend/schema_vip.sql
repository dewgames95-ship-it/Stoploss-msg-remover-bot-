-- v9.4 VIP Investment Plans (also created lazily by backend/eng_vip.js). Plan terms are copied into the row at invest time.
-- last = profit payments made (1 after invest: day 1 is paid in advance, up to days), paid = net profit total (cash + reinvested),
-- reinv = part added to the amount by auto-reinvest, amt0 = amount invested, st 0 running / 1 done, src = spot | funding
CREATE TABLE IF NOT EXISTS vip_pos (id TEXT PRIMARY KEY, uid TEXT NOT NULL, pid TEXT NOT NULL, tier TEXT, name TEXT, amount REAL NOT NULL, rate REAL NOT NULL, fee REAL NOT NULL, days INTEGER NOT NULL, src TEXT NOT NULL, start INTEGER NOT NULL, last INTEGER NOT NULL DEFAULT 0, paid REAL NOT NULL DEFAULT 0, st INTEGER NOT NULL DEFAULT 0, done_t INTEGER, auto INTEGER NOT NULL DEFAULT 0, reinv REAL NOT NULL DEFAULT 0, amt0 REAL);
CREATE INDEX IF NOT EXISTS vip_pos_uid ON vip_pos(uid, st, start);
CREATE INDEX IF NOT EXISTS vip_pos_run ON vip_pos(st, start);
-- one row per daily credit (vip/state "credits", read marks in vip_seen)
CREATE TABLE IF NOT EXISTS vip_cr (id INTEGER PRIMARY KEY AUTOINCREMENT, uid TEXT NOT NULL, pos TEXT NOT NULL, name TEXT, amount REAL NOT NULL, day INTEGER NOT NULL, auto INTEGER NOT NULL DEFAULT 0, t INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS vip_cr_uid ON vip_cr(uid, t);
CREATE TABLE IF NOT EXISTS vip_seen (uid TEXT PRIMARY KEY, t INTEGER NOT NULL);
-- activity of a position, filled by the future staking / trading backend (never with made-up rows)
CREATE TABLE IF NOT EXISTS vip_act (id INTEGER PRIMARY KEY AUTOINCREMENT, pos_id TEXT NOT NULL, uid TEXT NOT NULL, pair TEXT, side TEXT, entry REAL, exit REAL, pnl REAL, t INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS vip_act_pos ON vip_act(pos_id, t);
