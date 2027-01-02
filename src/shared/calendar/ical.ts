// Calendar events as iCalendar text (RFC 5545).
import type { CalendarPreferences } from '../domain/index.ts';
import { addDays } from '../periods/dates.ts';
import type { CalendarEvent } from './events.ts';

const MAX_OCTETS = 75;

// A calendar must hold at least one component, and one without events has none. A timezone is never shown.
const EMPTY_CALENDAR = [
  'BEGIN:VTIMEZONE',
  'TZID:UTC',
  'BEGIN:STANDARD',
  'DTSTART:19700101T000000',
  'TZOFFSETFROM:+0000',
  'TZOFFSETTO:+0000',
  'END:STANDARD',
  'END:VTIMEZONE',
];

/** What a member must have turned on, all of it. */
const NEEDS: Record<CalendarEvent['kind'], (keyof CalendarPreferences)[]> = {
  reset: ['includeResets'],
  card_year_reset: ['includeResets', 'includeRenewals'],
  voucher: ['includeVouchers'],
  renewal: ['includeRenewals'],
  signup_deadline: ['includeSignupDeadlines'],
};

/** The events whose kinds a member has turned on. */
export const chosenEvents = (
  events: readonly CalendarEvent[],
  preferences: CalendarPreferences,
): CalendarEvent[] => events.filter((event) => NEEDS[event.kind].every((key) => preferences[key]));

/** One member's whole feed. Work out `events` once: they are the same for everyone in the household. */
export function calendarFeed(
  events: readonly CalendarEvent[],
  preferences: CalendarPreferences,
  now: Date,
): string {
  const stamp = now.toISOString().replace(/[-:]|\.\d+/g, '');
  const chosen = chosenEvents(events, preferences);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Bena-Tracker//Calendar feed//EN',
    'CALSCALE:GREGORIAN',
    'X-WR-CALNAME:Bena-Tracker',
    // It is built once a day. The second line says the same to apps that don't know the first.
    'REFRESH-INTERVAL;VALUE=DURATION:P1D',
    'X-PUBLISHED-TTL:P1D',
    ...(chosen.length === 0 ? EMPTY_CALENDAR : chosen.flatMap((event) => eventLines(event, stamp))),
    'END:VCALENDAR',
  ];
  return lines.map((line) => `${foldLine(line)}\r\n`).join('');
}

const basicDate = (date: string) => date.replaceAll('-', '');

function eventLines({ uid, date, summary, details }: CalendarEvent, stamp: string): string[] {
  return [
    'BEGIN:VEVENT',
    `UID:${escapeText(uid)}@bena-tracker`,
    `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${basicDate(date)}`,
    // The day after the last one.
    `DTEND;VALUE=DATE:${basicDate(addDays(date, 1))}`,
    `SUMMARY:${escapeText(summary)}`,
    ...(details ? [`DESCRIPTION:${escapeText(details.join('\n'))}`] : []),
    // Nobody is busy because a credit resets.
    'TRANSP:TRANSPARENT',
    'END:VEVENT',
  ];
}

/** A text value: the four special characters escaped, and the control characters it may not hold left out. */
export function escapeText(text: string): string {
  return (
    text
      .replace(/\r\n?/g, '\n')
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '')
      .replace(/[\\;,]/g, String.raw`\$&`)
      .replaceAll('\n', String.raw`\n`)
  );
}

/** How many bytes a character takes in UTF-8. Half a surrogate pair is written as U+FFFD, which takes three. */
function octets(character: string): number {
  const code = character.codePointAt(0) ?? 0;
  return code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
}

/** Cuts a line into pieces of at most 75 bytes, each after the first led by a space, and never inside a character. */
export function foldLine(line: string): string {
  // No UTF-16 unit takes more than three bytes.
  if (line.length * 3 <= MAX_OCTETS) return line;
  let folded = '';
  let length = 0;
  for (const character of line) {
    const size = octets(character);
    if (length + size > MAX_OCTETS) {
      folded += '\r\n ';
      length = 1;
    }
    folded += character;
    length += size;
  }
  return folded;
}
