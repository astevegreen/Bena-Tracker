import { describe, expect, it } from 'vitest';
import {
  calendarEvents,
  calendarFeed,
  type CalendarEvent,
  readReminders,
} from '../../../src/shared/calendar/index.ts';
import { escapeText, foldLine } from '../../../src/shared/calendar/ical.ts';
import { DEFAULT_CALENDAR_PREFERENCES } from '../../../src/shared/domain/index.ts';
import { benefit, card, catalogOf, claim, template } from '../ledger/fixtures.ts';
import { household, noon, voucher } from './household.ts';

const NOW = noon('2027-03-10');
const ALL = {
  includeResets: true,
  includeVouchers: true,
  includeRenewals: true,
  includeSignupDeadlines: true,
};
const event = (over: Partial<CalendarEvent> = {}): CalendarEvent => ({
  kind: 'reset',
  uid: 'resets-card-1-2027-04-01',
  date: '2027-04-01',
  summary: 'Card 1: Dining credit resets',
  ...over,
});
const unfold = (text: string) => text.replaceAll('\r\n ', '');
const bytes = (text: string) => new TextEncoder().encode(text).length;

describe('calendarFeed', () => {
  it('writes the whole calendar', () => {
    expect(calendarFeed([event({ details: ['One', 'Two'] })], ALL, NOW).split('\r\n')).toEqual([
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Bena-Tracker//Calendar feed//EN',
      'CALSCALE:GREGORIAN',
      'X-WR-CALNAME:Bena-Tracker',
      'REFRESH-INTERVAL;VALUE=DURATION:P1D',
      'X-PUBLISHED-TTL:P1D',
      'BEGIN:VEVENT',
      'UID:resets-card-1-2027-04-01@bena-tracker',
      'DTSTAMP:20270310T170000Z',
      'DTSTART;VALUE=DATE:20270401',
      'DTEND;VALUE=DATE:20270402',
      'SUMMARY:Card 1: Dining credit resets',
      String.raw`DESCRIPTION:One\nTwo`,
      'TRANSP:TRANSPARENT',
      'END:VEVENT',
      'END:VCALENDAR',
      '',
    ]);
  });

  it.each([
    ['2027-12-31', '20280101'],
    ['2028-02-28', '20280229'],
    ['2028-02-29', '20280301'],
    ['2027-03-14', '20270315'],
    ['2027-11-07', '20271108'],
  ])('ends %s on the day after', (date, end) => {
    expect(calendarFeed([event({ date })], ALL, NOW)).toContain(`DTEND;VALUE=DATE:${end}\r\n`);
  });

  it('holds only what the member chose', () => {
    const kinds = ['reset', 'card_year_reset', 'voucher', 'renewal', 'signup_deadline'] as const;
    const events = kinds.map((kind) => event({ kind, uid: kind }));
    const uids = (preferences: typeof ALL) =>
      [...calendarFeed(events, preferences, NOW).matchAll(/UID:(.*)@/g)].map((match) => match[1]);
    expect(uids(ALL)).toEqual(kinds);
    // A reset on the renewal day would tell the renewal date.
    expect(uids(DEFAULT_CALENDAR_PREFERENCES)).toEqual(['reset', 'voucher']);
    expect(uids({ ...ALL, includeResets: false, includeVouchers: false })).toEqual([
      'renewal',
      'signup_deadline',
    ]);
  });

  it('is still a valid calendar with no events', () => {
    const text = calendarFeed([], ALL, NOW);
    expect(text).not.toContain('VEVENT');
    expect(text).toContain('BEGIN:VTIMEZONE\r\nTZID:UTC\r\nBEGIN:STANDARD\r\n');
    expect(text.endsWith('END:VTIMEZONE\r\nEND:VCALENDAR\r\n')).toBe(true);
  });

  it('tells nothing but labels, benefits, programmes, first names and dates', () => {
    const cards = [
      card({
        notes: 'PRIVATE',
        signupBonus: {
          targetCents: 987_600,
          spend: { cents: 123_400 },
          deadline: '2027-05-01',
          completed: false,
          reward: 'PRIVATE',
        },
      }),
    ];
    const ledger = [
      claim('c', {
        amountCents: 777,
        notes: 'PRIVATE',
        externalUrl: 'https://example.com/PRIVATE',
      }),
    ];
    const data = household({ cards, ledger, vouchers: [voucher({ valueCents: 55_500 })] });
    const events = calendarEvents(readReminders(data, catalogOf(template([benefit()])), NOW));
    expect(events.map((e) => e.kind).toSorted()).toEqual([
      'renewal',
      'reset',
      'signup_deadline',
      'voucher',
    ]);
    expect(unfold(calendarFeed(events, ALL, NOW))).not.toMatch(
      /PRIVATE|https?:|\$|9876|1234|777|555|Example household/,
    );
  });
});

describe('escapeText', () => {
  it('escapes what the standard says and drops control characters', () => {
    expect(escapeText('a\\b;c,d:e"f')).toBe(String.raw`a\\b\;c\,d:e"f`);
    expect(escapeText('one\r\ntwo\rthree\nfour')).toBe(String.raw`one\ntwo\nthree\nfour`);
    expect(escapeText('bell\u0007\u0000\u007f tab\t')).toBe('bell tab\t');
  });

  it('lets no label add a line of its own', () => {
    const summary = 'x\r\nEND:VEVENT\r\nATTACH:https://example.com';
    expect(calendarFeed([event({ summary })], ALL, NOW)).not.toContain('\r\nATTACH');
  });
});

describe('foldLine', () => {
  it('leaves 75 bytes alone and folds 76', () => {
    expect(foldLine('x'.repeat(75))).toBe('x'.repeat(75));
    expect(foldLine('x'.repeat(76))).toBe(`${'x'.repeat(75)}\r\n x`);
    expect(foldLine('x'.repeat(75 + 74 + 1))).toBe(`${'x'.repeat(75)}\r\n ${'x'.repeat(74)}\r\n x`);
  });

  it.each(['é', '漢', '🎟️', 'a漢é🎫'])('never splits a character: %s', (unit) => {
    for (let lead = 0; lead < 5; lead += 1) {
      const line = `${'x'.repeat(lead)}${unit.repeat(80)}`;
      const folded = foldLine(line);
      expect(unfold(folded)).toBe(line);
      for (const piece of folded.split('\r\n')) {
        expect(bytes(piece)).toBeLessThanOrEqual(75);
        // Half a character would come back from UTF-8 as something else.
        expect(new TextDecoder().decode(new TextEncoder().encode(piece))).toBe(piece);
      }
    }
  });

  it('counts half a surrogate pair as the three bytes it is written with', () => {
    for (const piece of foldLine('\ud83c'.repeat(60)).split('\r\n')) {
      expect(bytes(piece)).toBeLessThanOrEqual(75);
    }
  });
});
