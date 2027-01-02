import { base64url } from 'jose';
import {
  CALENDAR_PATHS,
  type CalendarSubscription,
  type NewCalendarSubscription,
  ServiceError,
} from '../../src/shared/api/index.ts';
import { calendarFeed } from '../../src/shared/calendar/index.ts';
import { DEFAULT_CALENDAR_PREFERENCES } from '../../src/shared/domain/index.ts';
import type { Env } from '../env.ts';
import { requireMember } from '../lib/auth.ts';
import { sha256 } from '../lib/calendar-hash.ts';
import { json, noContent } from '../lib/respond.ts';
import type { WorkerRoute } from '../types.ts';

const TOKEN_BYTES = 32;
/** The address of a feed, with a token as `newToken` makes it. */
const FEED_PATH = /^\/api\/calendar\/([\w-]{43})\.ics$/;

/**
 * A feed stops when no daily run has confirmed its owner's membership for this long. A run that works stops a
 * removed member's feed itself, so this is for when the runs fail. By then the text is a week old anyway.
 */
const MAX_UNCHECKED_MS = 7 * 86_400_000;

/** The calendar feed and its address. The wire format is in `src/shared/api/calendar.ts`. */
export const calendarRoute: WorkerRoute = {
  id: 'calendar',
  paths: ['/api/calendar/', CALENDAR_PATHS.subscription],
  handle: (request, env) => {
    const { pathname } = new URL(request.url);
    return pathname === CALENDAR_PATHS.subscription
      ? subscription(request, env)
      : feed(request, env, FEED_PATH.exec(pathname)?.[1]);
  },
};

/** The same for a token that is unknown, revoked or no token at all. */
const notFound = () => new ServiceError('not_found', 'There is nothing at this address.');

interface FeedRow {
  member_checked_at: string;
  stopped_at: string | null;
  etag: string | null;
  body: string | null;
}

/** Read by calendar apps, without a sign-in. Everything comes from the one row, and never from the household. */
async function feed(request: Request, env: Env, token: string | undefined): Promise<Response> {
  const { method } = request;
  if (token === undefined || (method !== 'GET' && method !== 'HEAD')) throw notFound();
  const row = await env.DB.prepare(
    'SELECT member_checked_at, stopped_at, etag, body FROM calendar_feeds WHERE token_hash = ?',
  )
    .bind(await sha256(token))
    .first<FeedRow>();
  if (!row) throw notFound();
  // Not a 404, which could make an app drop the subscription: a later run can bring the feed back.
  const isUnchecked = Date.now() - Date.parse(row.member_checked_at) > MAX_UNCHECKED_MS;
  if (row.stopped_at !== null || isUnchecked)
    throw new ServiceError('unavailable', 'This calendar is not up to date. Try again later.');

  const headers = new Headers({
    'content-type': 'text/calendar; charset=utf-8',
    // An app may keep it and has to ask each time whether it is still good: they ask a few times a day at most, a
    // "no change" costs next to nothing, and a revoked address ends at once.
    'cache-control': 'private, no-cache',
    'x-content-type-options': 'nosniff',
  });
  if (row.etag !== null) {
    const etag = `"${row.etag}"`;
    headers.set('etag', etag);
    // The header can hold several, and a proxy may have marked ours as weak. No other tag contains this one.
    if (request.headers.get('if-none-match')?.includes(etag))
      return new Response(null, { status: 304, headers });
  }
  // Before the first daily run: a whole calendar without events, which an app accepts and asks for again.
  const text = row.body ?? calendarFeed([], DEFAULT_CALENDAR_PREFERENCES, new Date());
  return new Response(method === 'HEAD' ? null : text, { headers });
}

async function subscription(request: Request, env: Env): Promise<Response> {
  const { householdId, memberId } = await requireMember(request, env);
  const ofMember = (sql: string) => env.DB.prepare(sql).bind(householdId, memberId);

  switch (request.method) {
    case 'GET': {
      const row = await ofMember(
        'SELECT created_at FROM calendar_feeds WHERE household_id = ? AND member_id = ?',
      ).first<{ created_at: string }>();
      const state: CalendarSubscription = row
        ? { active: true, createdOn: row.created_at.slice(0, 10) }
        : { active: false };
      return json(state);
    }
    case 'POST': {
      const token = newToken();
      // The text stays, so a new address shows the same dates at once.
      await env.DB.prepare(
        `INSERT INTO calendar_feeds (household_id, member_id, token_hash, created_at, member_checked_at)
         VALUES (?1, ?2, ?3, ?4, ?4)
         ON CONFLICT (household_id, member_id) DO UPDATE SET
           token_hash = excluded.token_hash,
           created_at = excluded.created_at,
           member_checked_at = excluded.member_checked_at,
           stopped_at = NULL`,
      )
        .bind(householdId, memberId, await sha256(token), new Date().toISOString())
        .run();
      const made: NewCalendarSubscription = {
        url: new URL(CALENDAR_PATHS.feed(token), request.url).href,
      };
      return json(made);
    }
    case 'DELETE':
      await ofMember('DELETE FROM calendar_feeds WHERE household_id = ? AND member_id = ?').run();
      return noContent();
    default:
      throw notFound();
  }
}

const newToken = () => base64url.encode(crypto.getRandomValues(new Uint8Array(TOKEN_BYTES)));
