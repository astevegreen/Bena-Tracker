-- How many AI calls each member made on a day. Only the number: never what was asked or answered.

CREATE TABLE ai_calls (
  -- The day that Google's daily amounts go by, or nearly: `aiDay` in worker/lib/ai-limits.ts.
  day TEXT NOT NULL,
  -- Calls that share one limit.
  pool TEXT NOT NULL,
  household_id TEXT NOT NULL,
  member_id TEXT NOT NULL,
  calls INTEGER NOT NULL CHECK (calls > 0),
  PRIMARY KEY (day, pool, household_id, member_id)
) STRICT, WITHOUT ROWID;
