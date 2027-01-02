-- One browser on one device that a member wants the weekly message on.
CREATE TABLE push_devices (
  -- Whoever has it, and the keys, can reach the device: never in a log or an answer.
  endpoint TEXT PRIMARY KEY,
  household_id TEXT NOT NULL,
  member_id TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  registered_at TEXT NOT NULL,
  -- The household's day of the last weekly message, written just before it is sent.
  digest_on TEXT
);
