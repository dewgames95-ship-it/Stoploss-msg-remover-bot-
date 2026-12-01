-- Background notifications (backend/pushn.js). Safe to re-run.
-- One row per device (browser/PWA or the Android app). h = sha256(device token); the token itself lives only on the device.
CREATE TABLE IF NOT EXISTS push_dev (
  h TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'web',        -- web (Web Push) | apk (polls pushn/inbox)
  admin INTEGER NOT NULL DEFAULT 0,        -- 1 = admin device: also gets "admins" alerts after logout
  live INTEGER NOT NULL DEFAULT 1,         -- 0 = logged out (only kept for admin devices)
  ep TEXT NOT NULL DEFAULT '',             -- web push endpoint
  p256 TEXT NOT NULL DEFAULT '',
  auth TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  created INTEGER NOT NULL DEFAULT 0,
  seen INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS push_dev_uid ON push_dev(uid);
CREATE INDEX IF NOT EXISTS push_dev_admin ON push_dev(admin);
-- queue for the Android app (WorkManager polls it); rows are deleted on ack and after 3 days
CREATE TABLE IF NOT EXISTS pushn_inbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  h TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  link TEXT NOT NULL DEFAULT '',
  t INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS pushn_inbox_h ON pushn_inbox(h, id);
