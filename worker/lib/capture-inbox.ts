// The purchases that phones sent, each in the inbox of the member who made the token.
import {
  type Capture,
  CAPTURE_RETENTION_DAYS,
  type CaptureOutcome,
  MAX_PENDING_CAPTURES,
  ServiceError,
} from '../../src/shared/api/index.ts';
import type { Env } from '../env.ts';
import type { NewCapture } from './capture-input.ts';
import { MAX_CAPTURE_TOKENS, unknownToken } from './capture-tokens.ts';
import type { AllowlistEntry } from './household.ts';

/**
 * Adds a purchase to the inbox that the token belongs to. Throws `limit_reached` when `MAX_PENDING_CAPTURES` of that
 * token are waiting.
 *
 * The same request sent again, such as after a lost answer, is stored once and answered as the first was. It counts
 * as the same only when everything is equal and the phone gave the moment to the second. Any other lookalike gets an
 * entry of its own: a double costs the member one tap to dismiss, and a dropped purchase would never be noticed.
 */
export async function addCapture(env: Env, tokenId: string, capture: NewCapture): Promise<void> {
  const { merchant, amountCents, card, capturedAt, sentAt } = capture;
  // One statement, so that posts at the same moment can't pass the limit together, and a token revoked since the
  // request came in adds nothing.
  const { meta } = await env.DB.prepare(
    `INSERT INTO captures
       (id, token_id, household_id, member_id, merchant, amount_cents, card, captured_at, sent_at)
     SELECT ?1, id, household_id, member_id, ?3, ?4, ?5, ?6, ?7 FROM capture_tokens
     WHERE id = ?2
       AND (SELECT count(*) FROM captures WHERE token_id = ?2 AND handled_at IS NULL) < ?8
     ON CONFLICT DO NOTHING`,
  )
    .bind(
      crypto.randomUUID(),
      tokenId,
      merchant,
      amountCents,
      card,
      capturedAt,
      sentAt,
      MAX_PENDING_CAPTURES,
    )
    .run();
  if (meta.changes > 0) return;

  const why = await env.DB.prepare(
    `SELECT
       EXISTS (SELECT 1 FROM capture_tokens WHERE id = ?1) AS known,
       EXISTS (SELECT 1 FROM captures WHERE token_id = ?1 AND sent_at = ?2 AND merchant = ?3
         AND amount_cents = ?4 AND ifnull(card, '') = ifnull(?5, '')) AS stored`,
  )
    .bind(tokenId, sentAt, merchant, amountCents, card)
    .first<{ known: number; stored: number }>();
  if (!why?.known) throw unknownToken();
  if (!why.stored)
    throw new ServiceError('limit_reached', 'The inbox is full. Confirm or dismiss some first.');
}

/** What waits for the member, newest first. Beyond what full tokens can hold, older ones show as others are handled. */
export async function listCaptures(env: Env, member: AllowlistEntry): Promise<Capture[]> {
  const { results } = await env.DB.prepare(
    `SELECT id, merchant, amount_cents, card, captured_at FROM captures
     WHERE household_id = ? AND member_id = ? AND handled_at IS NULL
     ORDER BY captured_at DESC, rowid DESC LIMIT ?`,
  )
    .bind(member.householdId, member.memberId, MAX_CAPTURE_TOKENS * MAX_PENDING_CAPTURES)
    .all<{
      id: string;
      merchant: string;
      amount_cents: number;
      card: string | null;
      captured_at: string;
    }>();
  return results.map((row) => ({
    id: row.id,
    merchant: row.merchant,
    amountCents: row.amount_cents,
    ...(row.card !== null && { card: row.card }),
    capturedAt: row.captured_at,
  }));
}

/**
 * Takes a capture out of the inbox. Again is fine, and the first outcome stays, so the app can repeat a request whose
 * answer was lost. Throws `not_found` when the member has no such capture, or it was pruned since.
 */
export async function resolveCapture(
  env: Env,
  member: AllowlistEntry,
  id: string,
  outcome: CaptureOutcome,
  now: Date,
): Promise<void> {
  const { meta } = await env.DB.prepare(
    `UPDATE captures SET handled_at = ifnull(handled_at, ?), outcome = ifnull(outcome, ?)
     WHERE id = ? AND household_id = ? AND member_id = ?`,
  )
    .bind(now.toISOString(), outcome, id, member.householdId, member.memberId)
    .run();
  if (meta.changes === 0)
    throw new ServiceError('not_found', 'This purchase is no longer in the inbox.');
}

/** Deletes what was handled `CAPTURE_RETENTION_DAYS` ago or earlier. What still waits is never deleted. */
export async function pruneCaptures(env: Env, now: Date): Promise<void> {
  const before = new Date(now);
  before.setUTCDate(before.getUTCDate() - CAPTURE_RETENTION_DAYS);
  await env.DB.prepare('DELETE FROM captures WHERE handled_at <= ?')
    .bind(before.toISOString())
    .run();
}
