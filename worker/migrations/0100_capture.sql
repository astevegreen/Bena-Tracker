-- Quick capture: the tokens phones send with, and the purchases they sent.

CREATE TABLE capture_tokens (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL,
  member_id TEXT NOT NULL,
  label TEXT NOT NULL,
  -- SHA-256 in hex. The token itself is never stored.
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  last_used_on TEXT
) STRICT;

CREATE INDEX capture_tokens_by_member ON capture_tokens (household_id, member_id);

CREATE TABLE captures (
  -- Becomes the ledger's event id when the member confirms.
  id TEXT PRIMARY KEY,
  -- No foreign key: what a revoked token sent stays in the inbox.
  token_id TEXT NOT NULL,
  household_id TEXT NOT NULL,
  member_id TEXT NOT NULL,
  merchant TEXT NOT NULL,
  amount_cents INTEGER NOT NULL,
  card TEXT,
  captured_at TEXT NOT NULL,
  -- The moment the phone gave, when it was exact to the second: see captures_sent_once.
  sent_at TEXT,
  -- Both empty while it waits for the member.
  handled_at TEXT,
  outcome TEXT CHECK (outcome IN ('confirmed', 'dismissed')),
  CHECK ((handled_at IS NULL) = (outcome IS NULL))
) STRICT;

CREATE INDEX captures_inbox ON captures (household_id, member_id, captured_at) WHERE handled_at IS NULL;
CREATE INDEX captures_pending_by_token ON captures (token_id) WHERE handled_at IS NULL;
CREATE INDEX captures_handled ON captures (handled_at) WHERE handled_at IS NOT NULL;

-- A repeated request is stored once. Without an exact moment two posts are never the same purchase: NULLs differ.
CREATE UNIQUE INDEX captures_sent_once
  ON captures (token_id, sent_at, merchant, amount_cents, ifnull(card, ''))
  WHERE sent_at IS NOT NULL;
