import { describe, expect, it } from 'vitest';
import { weeklyDigest } from '../../../src/shared/digest/index.ts';
import { readReminders, type ReminderData } from '../../../src/shared/calendar/index.ts';
import type { BenefitDefinition } from '../../../src/shared/domain/index.ts';
import { benefit, card, catalogOf, claim, template } from '../ledger/fixtures.ts';
import { household, inZone, noon, voucher } from '../calendar/household.ts';

interface Options {
  data?: Partial<ReminderData>;
  benefits?: BenefitDefinition[];
  on?: string;
  now?: Date;
  memberId?: string;
  weeklyDigest?: boolean;
}

const digest = ({
  data,
  benefits = [benefit()],
  on = '2027-03-20',
  now = noon(on),
  memberId = 'robin',
  weeklyDigest: wanted = true,
}: Options = {}) =>
  weeklyDigest(
    readReminders(household({ cards: [card()], ...data }), catalogOf(template(benefits)), now),
    memberId,
    { weeklyDigest: wanted },
  );

const used = claim('c', { amountCents: 1_000 });

describe('when it is sent', () => {
  it('names the benefit, its card and its person, and opens Today', () => {
    expect(digest()).toEqual({
      title: '1 benefit resets by Apr 1',
      body: 'Dining credit, Card 1 (Robin): resets Apr 1',
      url: '/',
      tag: 'weekly-digest',
    });
  });

  it('starts 14 days ahead', () => {
    expect(digest({ on: '2027-03-17' })).toBeNull();
    expect(digest({ on: '2027-03-18' })).not.toBeNull();
    expect(digest({ on: '2027-03-31' })).not.toBeNull();
    // February is short, and a leap day makes it longer.
    expect(digest({ on: '2027-02-15' })).not.toBeNull();
    expect(digest({ on: '2028-02-15' })).toBeNull();
    expect(digest({ on: '2028-02-16' })).not.toBeNull();
  });

  it('is off for a member who turned it off', () => {
    expect(digest({ weeklyDigest: false })).toBeNull();
  });

  it('is never sent to an empty household, or for closed cards', () => {
    expect(digest({ data: { cards: [] } })).toBeNull();
    expect(digest({ data: { cards: [card({ status: 'closed' })] } })).toBeNull();
  });

  it('uses the household’s day, far from UTC and across a clock change', () => {
    // Already 18 March in Kiritimati (UTC+14), still the 17th in New York.
    const now = new Date('2027-03-17T12:00:00Z');
    expect(digest({ now })).toBeNull();
    expect(digest({ now, data: inZone('Pacific/Kiritimati') })).not.toBeNull();
    // New York is four hours behind since 14 March 2027, not five.
    expect(digest({ now: new Date('2027-03-18T03:30:00Z') })).toBeNull();
    expect(digest({ now: new Date('2027-03-18T04:30:00Z') })).not.toBeNull();
  });
});

describe('what it names', () => {
  it('has what is partly used, and not what is used up, pending or locked', () => {
    const ledger = (over: object) => ({ ledger: [claim('c', over)] });
    expect(digest({ data: ledger({ amountCents: 400 }) })?.title).toBe('1 benefit resets by Apr 1');
    expect(digest({ data: ledger({ amountCents: 1_000 }) })).toBeNull();
    expect(digest({ data: ledger({ amountCents: 1_000, status: 'pending' }) })).toBeNull();
    const unlock = { spendCents: 100, period: 'calendar_year' } as const;
    expect(digest({ benefits: [benefit({ unlock })] })).toBeNull();
  });

  it('has a benefit without a dollar value until it is claimed', () => {
    const benefits = [benefit({ valueCents: null })];
    expect(digest({ benefits })).not.toBeNull();
    expect(digest({ benefits, data: { ledger: [claim('c', { amountCents: 0 })] } })).toBeNull();
  });

  it('says expires when the next month is worth nothing', () => {
    expect(digest({ benefits: [benefit({ monthlyValueCents: { '4': 0 } })] })?.body).toBe(
      'Dining credit, Card 1 (Robin): expires Mar 31',
    );
  });

  it('leaves out a month worth nothing', () => {
    expect(digest({ benefits: [benefit({ monthlyValueCents: { '3': 0 } })] })).toBeNull();
  });

  it('tells each person’s own copy apart', () => {
    const data = {
      cards: [card({ perCardholderMemberIds: ['robin', 'jamie'] })],
      ledger: [claim('c', { memberId: 'robin', amountCents: 1_000 })],
    };
    const benefits = [benefit({ perCardholder: true })];
    expect(digest({ data, benefits })?.body).toBe('Dining credit, Card 1 (Jamie): resets Apr 1');
  });

  it('has a rolling credit that is partly used, and not one that never was', () => {
    const benefits = [benefit({ frequency: 'multi_year', everyYears: 4 })];
    expect(digest({ benefits })).toBeNull();
    const ledger = [claim('c', { claimedOn: '2023-03-25', periodKey: 'MY2023-03-25' })];
    expect(digest({ benefits, data: { ledger } })?.body).toBe(
      'Dining credit, Card 1 (Robin): resets Mar 25',
    );
  });

  it('says that a benefit without a next period expires, on its last day', () => {
    const benefits = [benefit({ frequency: 'annual', effectiveTo: '2027-03-31' })];
    expect(digest({ benefits })).toMatchObject({
      title: '1 benefit expires by Mar 31',
      body: 'Dining credit, Card 1 (Robin): expires Mar 31',
    });
  });

  it('has vouchers up to their last day', () => {
    const on = (expiresOn: string, over = {}) =>
      digest({ benefits: [], data: { vouchers: [voucher({ expiresOn, ...over })] } });
    expect(on('2027-03-20')?.body).toBe('Example Hotels free night: expires Mar 20');
    expect(on('2027-04-03', { memberId: 'jamie', cardInstanceId: 'card-1' })?.body).toBe(
      'Example Hotels free night, Card 1 (Jamie): expires Apr 3',
    );
    expect(on('2027-03-19')).toBeNull();
    expect(on('2027-04-04')).toBeNull();
    expect(on('2027-03-25', { redeemed: true })).toBeNull();
  });

  it('says both words for a mix', () => {
    expect(digest({ data: { vouchers: [voucher({ expiresOn: '2027-03-25' })] } })?.title).toBe(
      '2 benefits reset or expire by Apr 1',
    );
  });

  it('leaves the name out when there is one member', () => {
    const members = [{ id: 'robin', name: 'Robin', order: 0 }];
    expect(digest({ data: { members } })?.body).toBe('Dining credit, Card 1: resets Apr 1');
  });
});

describe('what starts again', () => {
  const data = { ledger: [used] };

  it('is told once, in the last week, when nothing else is left', () => {
    expect(digest({ data, on: '2027-03-24' })).toBeNull();
    expect(digest({ data, on: '2027-03-25' })).toMatchObject({
      title: '1 used benefit resets by Apr 1',
      body: 'Dining credit, Card 1 (Robin): resets Apr 1',
    });
    expect(digest({ data, on: '2027-03-31' })).not.toBeNull();
  });

  it('gives way to what can still be used', () => {
    const benefits = [benefit(), benefit({ id: 'other', name: 'Other credit' })];
    expect(digest({ data, benefits, on: '2027-03-25' })).toMatchObject({
      title: '1 benefit resets by Apr 1',
      body: 'Other credit, Card 1 (Robin): resets Apr 1',
    });
  });

  it('is silent before a month worth nothing, and about a benefit that ends', () => {
    const on = '2027-03-30';
    expect(digest({ data, on, benefits: [benefit({ monthlyValueCents: { '4': 0 } })] })).toBeNull();
    expect(digest({ data, on, benefits: [benefit({ effectiveTo: '2027-03-31' })] })).toBeNull();
    const back = benefit({ effectiveFrom: '2027-06-01' });
    expect(
      digest({ data, on, benefits: [benefit({ effectiveTo: '2027-03-31' }), back] }),
    ).toBeNull();
  });
});

describe('when there is too much', () => {
  const benefits = [
    benefit({ id: 'small', name: 'Small', valueCents: 500 }),
    benefit({ id: 'large', name: 'Large', valueCents: 9_000 }),
  ];
  const cards = [
    card({ cardholderId: 'jamie', carriedBy: [] }),
    card({ id: 'card-2', label: 'Card 2' }),
  ];

  it('names three: soonest first, then the reader’s own, then the most left', () => {
    const vouchers = [voucher({ expiresOn: '2027-03-22', memberId: 'jamie' })];
    expect(digest({ benefits, data: { cards, vouchers } })).toMatchObject({
      title: '5 benefits reset or expire by Apr 1',
      body: [
        'Example Hotels free night (Jamie): expires Mar 22',
        'Large, Card 2 (Robin): resets Apr 1',
        'Small, Card 2 (Robin): resets Apr 1',
        'and 2 more',
      ].join('\n'),
    });
    const forJamie = digest({ benefits, data: { cards }, memberId: 'jamie' });
    expect(forJamie?.body.split('\n')[0]).toBe('Large, Card 1 (Jamie): resets Apr 1');
  });

  it('names all of three', () => {
    const three = [...benefits, benefit({ id: 'third', name: 'Third' })];
    expect(digest({ benefits: three })?.body.split('\n')).toHaveLength(3);
  });

  it('cuts long names and keeps the day', () => {
    const long = '🎟'.repeat(100);
    const body = digest({
      benefits: [benefit({ name: long })],
      data: {
        cards: [card({ label: long })],
        members: [
          { id: 'robin', name: long, order: 0 },
          { id: 'jamie', name: 'Jamie', order: 1 },
        ],
      },
    })?.body;
    expect([...(body ?? '')].length).toBe(70);
    expect(body).toMatch(/…, .*… \(.*…\): resets Apr 1$/);
    expect(body?.isWellFormed()).toBe(true);
  });
});

it('has no amounts, notes or urging', () => {
  const ledger = [claim('c', { amountCents: 123, notes: 'PRIVATE' })];
  const { title, body } = digest({ data: { ledger, vouchers: [voucher()] } }) ?? {};
  expect(`${title}\n${body}`).not.toMatch(
    /PRIVATE|\$|\d{3}|!|hurry|last chance|don.t|miss|lose|waste|only|left|unused/i,
  );
});
