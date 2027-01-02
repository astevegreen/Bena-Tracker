-- The weekly copies of a household. A row here and all its parts are written in one transaction.
CREATE TABLE snapshots (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL,
  -- The household's snapshot day it is for, YYYY-MM-DD. One each, so a repeated run can't push out an older week.
  week TEXT NOT NULL,
  taken_at TEXT NOT NULL,
  -- Size of the uncompressed JSON.
  bytes INTEGER NOT NULL,
  UNIQUE (household_id, week)
) STRICT;

CREATE TABLE snapshot_parts (
  snapshot_id TEXT NOT NULL REFERENCES snapshots (id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  -- Base64url, and not a BLOB: D1 passes a BLOB to and from a Worker as a list of numbers, one for each byte.
  content TEXT NOT NULL,
  PRIMARY KEY (snapshot_id, position)
) STRICT;
