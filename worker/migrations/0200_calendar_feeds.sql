-- One calendar address for each member, and the feed's text, which the daily run writes.
CREATE TABLE calendar_feeds (
  household_id TEXT NOT NULL,
  member_id TEXT NOT NULL,
  -- SHA-256 of the token in the address. The token itself is never stored.
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  -- When it was last certain that this person is a member of the household.
  member_checked_at TEXT NOT NULL,
  -- When a daily run first found that they no longer are. The text is gone then, and the address gives nothing.
  stopped_at TEXT,
  -- Both are empty until the first daily run.
  etag TEXT,
  body TEXT,
  PRIMARY KEY (household_id, member_id)
);
