-- v9.2 Admin media (Withdraw video, API Trade images). Bytes live in Workers KV (binding MEDIA_KV, 10 MB chunks) or R2 (binding MEDIA); this table keeps the file info.
CREATE TABLE IF NOT EXISTS media_file (k TEXT PRIMARY KEY, type TEXT NOT NULL, size INTEGER NOT NULL, parts INTEGER NOT NULL DEFAULT 0, done INTEGER NOT NULL DEFAULT 0, by TEXT, ts INTEGER NOT NULL);
