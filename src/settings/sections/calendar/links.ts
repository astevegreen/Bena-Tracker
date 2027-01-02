// Links that hand something to a calendar app.
import type { CalendarEvent } from '../../../shared/calendar/index.ts';
import { addDays } from '../../../shared/periods/dates.ts';

const GOOGLE = 'https://calendar.google.com/calendar/render';

/** What Apple's calendar, and others that can, open as "subscribe to this". */
export const webcalLink = (url: string) => url.replace(/^https?:/, 'webcal:');

/** Google Calendar's own question whether to add this calendar. Only its website asks it, never its phone apps. */
export const googleSubscribeLink = (url: string) =>
  `${GOOGLE}?${new URLSearchParams({ cid: webcalLink(url) })}`;

/** A new event with everything filled in, for the person to save. Works on a phone too. */
export function googleEventLink({ date, summary, details }: CalendarEvent): string {
  const day = (value: string) => value.replaceAll('-', '');
  const query = new URLSearchParams({
    action: 'TEMPLATE',
    text: summary,
    // The day after the last one.
    dates: `${day(date)}/${day(addDays(date, 1))}`,
    // Nobody is busy because a credit resets.
    trp: 'false',
  });
  if (details) query.set('details', details.join('\n'));
  return `${GOOGLE}?${query}`;
}
