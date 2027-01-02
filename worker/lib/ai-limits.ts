// The daily limits on AI calls. They are what keeps a deployment far inside Google's free amount, whatever a broken
// app or a member's script does, so a call is counted before it goes out, and stays counted when it fails.
import { ServiceError } from '../../src/shared/api/index.ts';
import type { IsoDate } from '../../src/shared/domain/index.ts';
import { addDays } from '../../src/shared/periods/dates.ts';
import type { Env } from '../env.ts';
import type { AllowlistEntry } from './household.ts';

/**
 * Calls a day, for each member and for the whole deployment.
 *
 * `decision` is for purchases and coverage together. Google's free tier gives the model 10,000 requests a day
 * (<https://aistudio.google.com/docs/rate-limits#gemini-decision-2>, read on 1 Jan 2027), so this is 2% of it. A member
 * has room for a day of shopping, since a phrase that was understood is remembered by the app and not asked again, and
 * no one member can use up the day for the others.
 */
export const AI_LIMITS = {
  decision: { member: 60, deployment: 200 },
} as const;
export type AiPool = keyof typeof AI_LIMITS;

/**
 * The day a call counts for. Google's day starts at midnight in California, and this one at midnight there in winter
 * time all year: an hour late in summer, when at worst two days of calls fall in one of Google's. Asking for the real
 * time zone costs about 10 ms of CPU in a new isolate, which is all that the free plan gives a request.
 */
export const aiDay = (now: Date): IsoDate =>
  new Date(now.getTime() - 8 * 3_600_000).toISOString().slice(0, 10);

/** Takes one call from today's. Throws `limit_reached` when the member or the deployment has none left. */
export async function countAiCall(
  env: Env,
  pool: AiPool,
  member: AllowlistEntry,
  now: Date,
): Promise<void> {
  const { member: each, deployment: all } = AI_LIMITS[pool];
  // One statement, so that calls at the same moment can't pass a limit together. It returns no row at a limit.
  const counted = await env.DB.prepare(
    `INSERT INTO ai_calls (day, pool, household_id, member_id, calls)
     SELECT ?1, ?2, ?3, ?4, 1
     WHERE (SELECT coalesce(sum(calls), 0) FROM ai_calls WHERE day = ?1 AND pool = ?2) < ?6
     ON CONFLICT DO UPDATE SET calls = calls + 1 WHERE calls < ?5
     RETURNING calls`,
  )
    .bind(aiDay(now), pool, member.householdId, member.memberId, each, all)
    .first();
  if (!counted)
    throw new ServiceError('limit_reached', 'Today’s AI calls are used up. Try again tomorrow.');
}

/** Deletes the counts of days that are over. */
export async function pruneAiCalls(env: Env, now: Date): Promise<void> {
  // A day to spare, so that no clock can bring a deleted day back.
  await env.DB.prepare('DELETE FROM ai_calls WHERE day < ?')
    .bind(addDays(aiDay(now), -1))
    .run();
}
