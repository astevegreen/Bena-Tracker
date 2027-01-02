import { expect, test } from 'vitest';
import { dateInZone, daysBetween } from '../../src/shared/periods/dates.ts';
import { isWeeklyDay, WEEKLY_DAYS } from '../../worker/lib/weekly.ts';

const JOBS = Object.keys(WEEKLY_DAYS) as (keyof typeof WEEKLY_DAYS)[];
/** From the first day on Earth to the last, and two whose night has a clock change near the run. */
const ZONES = [
  'Pacific/Pago_Pago',
  'America/Adak',
  'America/Anchorage',
  'America/New_York',
  'Europe/Lisbon',
  'Asia/Tokyo',
  'Pacific/Kiritimati',
];
/** The daily runs of two years, as wrangler.jsonc has them. */
const RUNS = Array.from({ length: 730 }, (_, day) => new Date(Date.UTC(2029, 0, 1 + day, 9)));

test('the weekday is the one of the household, not of the clock in London', () => {
  const run = new Date('2030-01-08T09:00:00Z'); // A Tuesday there, and still Monday evening in Pago Pago.
  expect(isWeeklyDay('digest', run, 'Pacific/Pago_Pago')).toBe(true);
  expect(isWeeklyDay('digest', run, 'America/New_York')).toBe(false);
});

test.each(JOBS)('%s comes on every seventh day of the household, clock changes included', (job) => {
  for (const zone of ZONES) {
    const days = RUNS.filter((run) => isWeeklyDay(job, run, zone)).map((run) =>
      dateInZone(run, zone),
    );
    expect(days.length, zone).toBeGreaterThan(100);
    for (const [n, day] of days.slice(1).entries())
      expect(daysBetween(days[n] ?? '', day), `${zone}, ${day}`).toBe(7);
  }
});

test('no run does two weekly jobs, whatever timezones its households are in', () => {
  for (const run of RUNS) {
    const due = JOBS.filter((job) => ZONES.some((zone) => isWeeklyDay(job, run, zone)));
    expect(due.length, run.toISOString()).toBeLessThan(2);
  }
});
