// The tokens that let a phone add to its member's inbox, and do nothing else. Each is random and shown once; only its
// SHA-256 is stored, which is enough for 256 random bits: nobody can guess one from it.
//
// A token names its household and member from the day it was made. Nothing here asks the allowlist, so a removed
// member's token goes on adding to an inbox that they can no longer read, until it is full.
import {
  type CaptureToken,
  type NewCaptureToken,
  ServiceError,
} from '../../src/shared/api/index.ts';
import type { Env } from '../env.ts';
import type { AllowlistEntry } from './household.ts';

/** One for each phone and a few to spare. */
export const MAX_CAPTURE_TOKENS = 10;

const hex = (bytes: Uint8Array) =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');

const hashOf = async (token: string) =>
  hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))));

/** By UTC: the household's timezone is in Firestore, which a phone's request never reads. */
const dayOf = (instant: string) => instant.slice(0, 10);

/**
 * The id of the token that came with the request. Throws `unauthenticated` when there is none, or it is unknown or
 * revoked. Costs one query, and a write on the first use of a day.
 */
export async function requireCaptureToken(request: Request, env: Env, now: Date): Promise<string> {
  const header = request.headers.get('authorization') ?? '';
  const token = /^Bearer +(bena_[0-9a-f]{64})$/i.exec(header)?.[1];
  const found =
    token &&
    (await env.DB.prepare('SELECT id, last_used_on FROM capture_tokens WHERE token_hash = ?')
      .bind(await hashOf(token))
      .first<{ id: string; last_used_on: string | null }>());
  if (!found) throw unknownToken();
  const today = dayOf(now.toISOString());
  if (found.last_used_on !== today)
    await env.DB.prepare('UPDATE capture_tokens SET last_used_on = ? WHERE id = ?')
      .bind(today, found.id)
      .run();
  return found.id;
}

export const unknownToken = () =>
  new ServiceError('unauthenticated', 'This capture token is missing, wrong or revoked.');

/** Newest first. */
export async function listCaptureTokens(env: Env, member: AllowlistEntry): Promise<CaptureToken[]> {
  const { results } = await env.DB.prepare(
    `SELECT id, label, created_at, last_used_on FROM capture_tokens
     WHERE household_id = ? AND member_id = ? ORDER BY created_at DESC, rowid DESC`,
  )
    .bind(member.householdId, member.memberId)
    .all<{ id: string; label: string; created_at: string; last_used_on: string | null }>();
  return results.map((row) => ({
    id: row.id,
    label: row.label,
    createdOn: dayOf(row.created_at),
    ...(row.last_used_on !== null && { lastUsedOn: row.last_used_on }),
  }));
}

export async function createCaptureToken(
  env: Env,
  member: AllowlistEntry,
  label: string,
  now: Date,
): Promise<NewCaptureToken> {
  const token = `bena_${hex(crypto.getRandomValues(new Uint8Array(32)))}`;
  const id = crypto.randomUUID();
  const createdAt = now.toISOString();
  // One statement, so two requests at once can't both take the last place.
  const { meta } = await env.DB.prepare(
    `INSERT INTO capture_tokens (id, household_id, member_id, label, token_hash, created_at)
     SELECT ?1, ?2, ?3, ?4, ?5, ?6
     WHERE (SELECT count(*) FROM capture_tokens WHERE household_id = ?2 AND member_id = ?3) < ?7`,
  )
    .bind(
      id,
      member.householdId,
      member.memberId,
      label,
      await hashOf(token),
      createdAt,
      MAX_CAPTURE_TOKENS,
    )
    .run();
  if (meta.changes === 0)
    throw new ServiceError(
      'limit_reached',
      `You have ${MAX_CAPTURE_TOKENS} capture tokens. Revoke one first.`,
    );
  return { info: { id, label, createdOn: dayOf(createdAt) }, token };
}

/** From the next request on it is unknown. It is fine when there is no such token: that is what was asked for. */
export async function revokeCaptureToken(
  env: Env,
  member: AllowlistEntry,
  id: string,
): Promise<void> {
  await env.DB.prepare(
    'DELETE FROM capture_tokens WHERE id = ? AND household_id = ? AND member_id = ?',
  )
    .bind(id, member.householdId, member.memberId)
    .run();
}
