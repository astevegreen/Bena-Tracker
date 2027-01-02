import {
  type CalendarEvent,
  calendarEvents,
  calendarFeed,
} from '../../src/shared/calendar/index.ts';
import {
  type CalendarPreferences,
  DEFAULT_CALENDAR_PREFERENCES,
} from '../../src/shared/domain/index.ts';
import { sha256 } from '../lib/calendar-hash.ts';
import { currentMembers, memberKey, remindersFor, withoutText } from '../lib/calendar-run.ts';
import type { JobInput, WorkerJob } from '../types.ts';

interface FeedRow {
  household_id: string;
  member_id: string;
  stopped_at: string | null;
  etag: string | null;
}

/**
 * How long the address of someone who is off the allowlist is kept, without a text. A typing mistake in the list looks
 * the same as a removal, and a deleted address has to be set up again by hand in each calendar app.
 */
const KEEP_STOPPED_MS = 30 * 86_400_000;

/**
 * Writes each member's calendar feed, so serving it never reads the household. Without a subscriber it reads nothing.
 * A feed that can't be built stays as it is, and the others are still built.
 */
export const calendarBuildJob: WorkerJob = {
  id: 'calendar-build',
  async run(input) {
    const { env } = input;
    const { results } = await env.DB.prepare(
      'SELECT household_id, member_id, stopped_at, etag FROM calendar_feeds',
    ).all<FeedRow>();
    if (results.length === 0) return;
    const feeds = await stopRemovedMembers(input, results);
    if (feeds.length === 0) return;

    const failures: unknown[] = [];
    for (const household of await input.households()) {
      const wanted = feeds.filter((feed) => feed.household_id === household.id);
      if (wanted.length === 0) continue;
      let events: CalendarEvent[];
      try {
        events = calendarEvents(await remindersFor(input, household));
      } catch (error) {
        failures.push(withoutText(error));
        continue;
      }
      const textFor = feedTexts(events, input.now);
      for (const feed of wanted) {
        const own = household.data.preferences.find(({ id }) => id === feed.member_id);
        try {
          const preferences = own?.calendar ?? DEFAULT_CALENDAR_PREFERENCES;
          const { etag, body } = await textFor(preferences).catch((error: unknown) => {
            throw withoutText(error);
          });
          if (etag === feed.etag) continue;
          // No row is made here: whoever revoked the address meanwhile has none.
          await env.DB.prepare(
            `UPDATE calendar_feeds SET etag = ?, body = ?, stopped_at = NULL
             WHERE household_id = ? AND member_id = ?`,
          )
            .bind(etag, body, feed.household_id, feed.member_id)
            .run();
        } catch (error) {
          failures.push(error);
        }
      }
    }
    if (failures.length > 0) throw new AggregateError(failures, 'Some calendar feeds failed');
  },
};

/**
 * Comes before the household is read, which can fail or take the rest of the run's time. A stopped feed of someone who
 * is back on the list starts again once it has its text.
 */
async function stopRemovedMembers(input: JobInput, feeds: readonly FeedRow[]): Promise<FeedRow[]> {
  const { env, now } = input;
  const members = await currentMembers(input);
  const isMember = (feed: FeedRow) => members.has(memberKey(feed.household_id, feed.member_id));
  const whose = 'WHERE household_id = ? AND member_id = ?';
  const checked = env.DB.prepare(`UPDATE calendar_feeds SET member_checked_at = ? ${whose}`);
  const stopped = env.DB.prepare(
    `UPDATE calendar_feeds SET stopped_at = ?, etag = NULL, body = NULL ${whose}`,
  );
  // A new address made since this run read the row is not stopped, and stays.
  const deleted = env.DB.prepare(`DELETE FROM calendar_feeds ${whose} AND stopped_at = ?`);
  const changes = feeds.flatMap((feed) => {
    const { household_id, member_id, stopped_at } = feed;
    if (isMember(feed)) return checked.bind(now.toISOString(), household_id, member_id);
    if (stopped_at === null) return stopped.bind(now.toISOString(), household_id, member_id);
    const isOver = now.getTime() - Date.parse(stopped_at) > KEEP_STOPPED_MS;
    return isOver ? deleted.bind(household_id, member_id, stopped_at) : [];
  });
  if (changes.length > 0) await env.DB.batch(changes);
  return feeds.filter(isMember);
}

/** Members with the same preferences have the same text, so it is made once for them. */
function feedTexts(events: readonly CalendarEvent[], now: Date) {
  const made = new Map<string, { etag: string; body: string }>();
  return async (preferences: CalendarPreferences) => {
    const key = JSON.stringify(preferences);
    let text = made.get(key);
    if (!text) {
      const body = calendarFeed(events, preferences, now);
      // Every event carries the time of the build. Without it, a feed is new only when its events are.
      text = { body, etag: await sha256(body.replace(/^DTSTAMP:.*\r\n/gm, '')) };
      made.set(key, text);
    }
    return text;
  };
}
