import { describe, expect, it } from 'vitest';
import {
  calendarEvents,
  type CalendarEvent,
  readReminders,
  type ReminderData,
} from '../../../src/shared/calendar/index.ts';
import type { BenefitDefinition } from '../../../src/shared/domain/index.ts';
import { benefit, card, catalogOf, claim, template } from '../ledger/fixtures.ts';
import { household, inZone, noon, voucher } from './household.ts';

interface Options {
  data?: Partial<ReminderData>;
  benefits?: BenefitDefinition[];
  now?: Date;
}

const all = ({ data, benefits = [benefit()], now = noon('2027-03-10') }: Options) =>
  calendarEvents(
    readReminders(household({ cards: [card()], ...data }), catalogOf(template(benefits)), now),
  );

const show = ({ date, summary }: CalendarEvent) => `${date} ${summary}`;
const resets = (options: Options = {}) =>
  all(options)
    .filter((event) => event.kind.endsWith('reset'))
    .map(show);

describe('resets', () => {
  it('has the next one of every frequency', () => {
    const benefits = (
      ['monthly', 'quarterly', 'semi_annual', 'annual', 'cardmember_year'] as const
    ).map((frequency) => benefit({ id: frequency, name: frequency, frequency }));
    expect(resets({ benefits })).toEqual([
      '2027-04-01 Card 1: 2 benefits reset',
      '2027-05-15 Card 1: cardmember_year resets',
      '2027-07-01 Card 1: semi_annual resets',
      '2028-01-01 Card 1: annual resets',
    ]);
  });

  it('lists the benefits of a shared day', () => {
    const benefits = [
      benefit({ id: 'a', name: 'First' }),
      benefit({ id: 'b', name: 'Second', perCardholder: true }),
    ];
    const cards = [card({ perCardholderMemberIds: ['robin', 'jamie'] })];
    const [event] = all({ benefits, data: { cards } });
    expect(event?.summary).toBe('Card 1: 3 benefits reset');
    expect(event?.details).toEqual(['First', 'Second (Robin)', 'Second (Jamie)']);
  });

  it('keeps the card’s own year apart, even on a shared day', () => {
    const benefits = [
      benefit({ id: 'a', name: 'First' }),
      benefit({ id: 'b', name: 'Second', frequency: 'cardmember_year' }),
    ];
    const cards = [card({ openDate: '2024-04-01', renewalDate: '2024-04-01' })];
    expect(
      all({ benefits, data: { cards } })
        .filter((event) => event.date === '2027-04-01')
        .map((event) => `${event.kind} ${event.uid} ${event.summary}`),
    ).toEqual([
      'card_year_reset card-year-card-1-2027-04-01 Card 1: Second resets',
      'renewal renewal-card-1-CY2027 Card 1 renews',
      'reset resets-card-1-2027-04-01 Card 1: First resets',
    ]);
  });

  it('is the same whatever has been used', () => {
    expect(all({ data: { ledger: [claim('c', { amountCents: 1_000 })] } })).toEqual(all({}));
  });

  it('keeps a reset for a week, then drops it', () => {
    expect(resets({ now: noon('2027-04-01') })).toEqual([
      '2027-04-01 Card 1: Dining credit resets',
      '2027-05-01 Card 1: Dining credit resets',
    ]);
    expect(resets({ now: noon('2027-04-07') })).toHaveLength(2);
    expect(resets({ now: noon('2027-04-08') })).toEqual([
      '2027-05-01 Card 1: Dining credit resets',
    ]);
  });

  it('has no past reset from before the card was opened, or of a closed card', () => {
    const now = noon('2027-04-03');
    expect(resets({ now, data: { cards: [card({ openDate: '2027-04-02' })] } })).toHaveLength(1);
    expect(resets({ now, data: { cards: [card({ openDate: '2027-04-01' })] } })).toHaveLength(1);
    expect(resets({ now, data: { cards: [card({ status: 'closed' })] } })).toEqual([]);
  });

  it('handles the 29th of February', () => {
    const benefits = [benefit({ frequency: 'cardmember_year' })];
    const cards = [card({ openDate: '2024-02-29', renewalDate: '2024-02-29' })];
    expect(resets({ benefits, data: { cards }, now: noon('2027-02-27') })).toEqual([
      '2027-02-28 Card 1: Dining credit resets',
    ]);
    expect(resets({ benefits, data: { cards }, now: noon('2028-02-28') })).toEqual([
      '2028-02-29 Card 1: Dining credit resets',
    ]);
  });

  it('follows the household’s day, across the date line and a clock change', () => {
    // 31 March in New York, 1 April in Kiritimati (UTC+14).
    const now = new Date('2027-03-31T12:00:00Z');
    expect(resets({ now })[0]).toMatch(/^2027-04-01/);
    expect(resets({ now })).toHaveLength(1);
    expect(resets({ now, data: inZone('Pacific/Kiritimati') })).toEqual([
      '2027-04-01 Card 1: Dining credit resets',
      '2027-05-01 Card 1: Dining credit resets',
    ]);
    // Clocks went forward on 14 March 2027: an hour later, 04:30 UTC is already the next day.
    expect(resets({ now: new Date('2027-04-01T03:30:00Z') })).toHaveLength(1);
    expect(resets({ now: new Date('2027-04-01T04:30:00Z') })).toHaveLength(2);
  });

  describe('of a rolling credit', () => {
    const benefits = [benefit({ frequency: 'multi_year', everyYears: 4 })];
    const used = (id: string, claimedOn: string) =>
      claim(id, { claimedOn, periodKey: `MY${claimedOn}` });

    it('has none until it is used, then one years ahead', () => {
      expect(resets({ benefits })).toEqual([]);
      const ledger = [used('c', '2024-02-29')];
      expect(resets({ benefits, data: { ledger } })).toEqual([
        '2028-02-29 Card 1: Dining credit resets',
      ]);
    });

    it('keeps a reset that happened, and drops one that a later claim moved', () => {
      const now = noon('2027-03-10');
      const ledger = [used('c', '2023-03-08')];
      expect(resets({ benefits, now, data: { ledger } })).toEqual([
        '2027-03-08 Card 1: Dining credit resets',
      ]);
      const moved = [...ledger, used('d', '2027-03-05')];
      expect(resets({ benefits, now, data: { ledger: moved } })).toEqual([
        '2031-03-05 Card 1: Dining credit resets',
      ]);
      const usedAgain = [...ledger, used('d', '2027-03-09')];
      expect(resets({ benefits, now, data: { ledger: usedAgain } })).toEqual([
        '2027-03-08 Card 1: Dining credit resets',
        '2031-03-09 Card 1: Dining credit resets',
      ]);
    });
  });

  it('has none for a one-time or a locked benefit, or before a month worth nothing', () => {
    expect(resets({ benefits: [benefit({ frequency: 'one_time' })] })).toEqual([]);
    const unlock = { spendCents: 100, period: 'calendar_year' } as const;
    expect(resets({ benefits: [benefit({ unlock })] })).toEqual([]);
    expect(resets({ benefits: [benefit({ monthlyValueCents: { '4': 0 } })] })).toEqual([]);
    expect(resets({ benefits: [benefit({ frequency: 'annual', valueCents: null })] })).toHaveLength(
      1,
    );
  });

  it('says when a benefit ends, and when it changes', () => {
    const ending = benefit({ effectiveTo: '2027-03-15' });
    expect(resets({ benefits: [ending] })).toEqual(['2027-03-15 Card 1: Dining credit ends']);
    expect(resets({ benefits: [ending], now: noon('2027-03-16') })).toEqual([
      '2027-03-15 Card 1: Dining credit ends',
    ]);
    const back = benefit({ effectiveFrom: '2027-06-01' });
    expect(resets({ benefits: [ending, back] })).toEqual(['2027-03-15 Card 1: Dining credit ends']);
    // Another kind of period takes over the next day: a reset, and it stays for its week.
    const yearly = benefit({ frequency: 'annual', effectiveTo: '2027-03-15' });
    const monthly = benefit({ effectiveFrom: '2027-03-16' });
    for (const day of ['2027-03-10', '2027-03-20']) {
      expect(resets({ benefits: [yearly, monthly], now: noon(day) })[0]).toBe(
        '2027-03-16 Card 1: Dining credit resets',
      );
    }
  });
});

describe('other dates', () => {
  const dates = (data: Partial<ReminderData>, now = noon('2027-03-10')) =>
    all({ benefits: [], data, now }).map((event) => `${event.kind} ${show(event)}`);
  const cards = [card({ renewalDate: '2027-03-12' })];

  it('has vouchers that can still be used or expired this week', () => {
    const vouchers = [
      voucher(),
      voucher({ id: 'v2', memberId: 'jamie', cardInstanceId: 'card-1', kind: 'companion' }),
      voucher({ id: 'v3', redeemed: true }),
      voucher({ id: 'v4', expiresOn: '2027-03-03' }),
      voucher({ id: 'v5', expiresOn: '2027-03-02' }),
    ];
    expect(dates({ vouchers, cards: [card({ status: 'closed' })] })).toEqual([
      'voucher 2027-03-03 Example Hotels free night expires',
      'voucher 2027-03-20 Card 1: Example Hotels companion pass (Jamie) expires',
      'voucher 2027-03-20 Example Hotels free night expires',
    ]);
  });

  it('has renewals, the past week’s too', () => {
    expect(dates({ cards })).toEqual(['renewal 2027-03-12 Card 1 renews']);
    expect(dates({ cards }, noon('2027-03-12'))).toEqual([
      'renewal 2027-03-12 Card 1 renews',
      'renewal 2028-03-12 Card 1 renews',
    ]);
    // The renewal day is a little later than the opening day: still not until next year.
    const later = [card({ openDate: '2027-02-10', renewalDate: '2028-03-15' })];
    expect(dates({ cards: later })).toEqual(['renewal 2028-03-15 Card 1 renews']);
    const isNew = [card({ openDate: '2027-03-09', renewalDate: '2028-03-09' })];
    expect(dates({ cards: isNew })).toEqual(['renewal 2028-03-09 Card 1 renews']);
  });

  it('has the deadline of an open sign-up bonus', () => {
    const signupBonus = {
      targetCents: 400_000,
      spend: { cents: 1 },
      deadline: '2027-03-11',
      completed: false,
    };
    const deadlines = (over: Partial<typeof signupBonus>) =>
      dates({ cards: [card({ signupBonus: { ...signupBonus, ...over } })] }).filter((text) =>
        text.startsWith('signup'),
      );
    expect(deadlines({})).toEqual(['signup_deadline 2027-03-11 Card 1: sign-up bonus deadline']);
    expect(deadlines({ completed: true })).toEqual([]);
    expect(deadlines({ deadline: '2027-03-02' })).toEqual([]);
  });

  it('is empty for an empty household', () => {
    expect(dates({ cards: [] })).toEqual([]);
  });
});

it('keeps ids between builds, and never uses one twice', () => {
  const benefits = [
    benefit({ id: 'a' }),
    benefit({ id: 'b', frequency: 'annual' }),
    benefit({ id: 'c', frequency: 'quarterly', effectiveTo: '2027-03-31' }),
  ];
  const data = { cards: [card(), card({ id: 'card-2' })], vouchers: [voucher()] };
  const first = all({ benefits, data, now: noon('2027-03-10') });
  const second = all({ benefits, data, now: noon('2027-03-11') });
  expect(second).toEqual(first);
  expect(new Set(first.map((event) => event.uid)).size).toBe(first.length);
  // On the day itself and after, it is still the same event.
  const later = all({ benefits, data, now: noon('2027-04-02') }).map((event) => event.uid);
  expect(later).toEqual(
    expect.arrayContaining(['resets-card-1-2027-04-01', 'ends-card-1-2027-03-31']),
  );
  expect(first.map((event) => event.uid)).toEqual(
    expect.arrayContaining(['resets-card-1-2027-04-01', 'ends-card-1-2027-03-31']),
  );
});

it('is the same in whatever order the cards come', () => {
  const two = [card(), card({ id: 'card-2', label: 'Card 2' })];
  expect(all({ data: { cards: two.toReversed() } })).toEqual(all({ data: { cards: two } }));
});
