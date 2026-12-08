-- v9.4 VIP Investment Plans (also created lazily by backend/eng_vip.js). Plan terms are copied into the row at invest time.
-- last = last paid day index (0..days), paid = net profit paid so far, st 0 running / 1 done, src = spot | funding
CREATE TABLE IF NOT EXISTS vip_pos (id TEXT PRIMARY KEY, uid TEXT NOT NULL, pid TEXT NOT NULL, tier TEXT, name TEXT, amount REAL NOT NULL, rate REAL NOT NULL, fee REAL NOT NULL, days INTEGER NOT NULL, src TEXT NOT NULL, start INTEGER NOT NULL, last INTEGER NOT NULL DEFAULT 0, paid REAL NOT NULL DEFAULT 0, st INTEGER NOT NULL DEFAULT 0, done_t INTEGER);
CREATE INDEX IF NOT EXISTS vip_pos_uid ON vip_pos(uid, st, start);
CREATE INDEX IF NOT EXISTS vip_pos_run ON vip_pos(st, start);
