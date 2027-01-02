import '../../ui/helpers.ts';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { SessionProvider } from '../../../src/data/session-context.tsx';
import type {
  CardInstance,
  Catalog,
  HouseholdData,
  SignupBonus,
} from '../../../src/shared/domain/index.ts';
import { ToastProvider } from '../../../src/ui/index.ts';
import widget from '../../../src/widgets/eligibility_milestones/index.tsx';
import { freezeToday, testSession, type TestSession } from '../../app/session.tsx';
import { CARD, emptyHousehold, fixtureHousehold, ROBIN } from '../../data/fixture.ts';
import { catalogOfProducts, product } from './household.ts';

beforeEach(() => freezeToday());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const catalog: Catalog = catalogOfProducts(
  product('example/everyday', {
    rule: { cooldownMonths: 24, note: 'Two years between bonuses.' },
    benefits: [
      {
        id: 'companion',
        name: 'Companion ticket',
        category: 'airline',
        frequency: 'annual',
        valueCents: null,
        unlock: { spendCents: 2_000_000, period: 'calendar_year' },
      },
    ],
  }),
  product('example/travel', { rule: { note: 'Offers vary.' } }),
  product('example/business', { isBusiness: true, countsToward524: false }),
);

const withBusiness = (data: HouseholdData) => {
  data.cards.push({
    ...(data.cards[1] as CardInstance),
    id: 'closed-card',
    label: 'Example 3',
    status: 'closed',
    closedOn: '2030-01-01',
    openDate: '2029-08-20',
    renewalDate: '2030-08-20',
  });
  return data;
};

async function show(data: HouseholdData = fixtureHousehold()): Promise<TestSession> {
  const session = testSession(data);
  render(
    <ToastProvider>
      <SessionProvider value={{ session, catalog, signOut: session.signOut }}>
        <widget.Component />
      </SessionProvider>
    </ToastProvider>,
  );
  await screen.findByRole('button', { name: 'Add card' });
  return session;
}

const section = (name: string) => within(screen.getByRole('region', { name }));

const tap = (name: string | RegExp) =>
  act(async () => {
    const target = screen.getByRole('button', { name });
    target.focus();
    fireEvent.click(target);
  });
const type = (label: string | RegExp, value: string) =>
  act(async () => {
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  });
const submit = (name: string) =>
  act(async () => {
    const target = screen.getByRole('button', { name });
    fireEvent.submit(document.getElementById(target.getAttribute('form') ?? '') ?? target);
  });

const cardOf = ({ repository }: TestSession, id = CARD) => {
  let found: CardInstance | undefined;
  repository.cards.watch((cards) => {
    found = cards.find((card) => card.id === id);
  })();
  return found;
};

describe('spend progress', () => {
  test('shows the bonus and the unlock with their figures', async () => {
    await show();
    const progress = section('Spend progress');
    expect(progress.getByText('Example 1 · Sign-up bonus')).toBeDefined();
    expect(progress.getByText('$1,000 of $4,000 logged so far')).toBeDefined();
    expect(progress.getByText('$3,000 to go by Apr 10')).toBeDefined();
    expect(progress.getByText('Example 1 · Companion ticket')).toBeDefined();
    expect(progress.getByText('$1,000 of $20,000 logged so far')).toBeDefined();
    expect(progress.getByText('$19,000 to go by Dec 31')).toBeDefined();
  });

  test('update from statement adds what came after its day', async () => {
    const session = await show();
    await tap('Update from statement: Example 1, sign-up bonus');
    await submit('Save figure');
    expect(screen.getByText('Enter the amount, such as 1250.40.')).toBeDefined();
    expect(document.activeElement).toBe(screen.getByLabelText('Spent in all since Jan 10, 2030'));
    // No day is filled in: a figure dated today could leave out a purchase logged in between.
    expect(screen.getByLabelText<HTMLInputElement>('Latest statement’s day').value).toBe('');
    await type('Spent in all since Jan 10, 2030', '1,200');
    await type('Latest statement’s day', '2030-01-09');
    await submit('Save figure');
    expect(screen.getByText('Use a statement from Jan 10, 2030 or later.')).toBeDefined();
    await type('Latest statement’s day', '2030-03-16');
    await submit('Save figure');
    expect(screen.getByText('Enter the statement’s day.')).toBeDefined();
    await type('Latest statement’s day', '2030-03-05');
    await type('Spent after that day (optional)', '50');
    await submit('Save figure');

    expect(cardOf(session)?.signupBonus?.spend).toMatchObject({
      cents: 125_000,
      asOf: '2030-03-05',
    });
    expect(section('Spend progress').getByText('$1,250 of $4,000 as of Mar 5')).toBeDefined();
    // The year's counter is a separate figure.
    expect(cardOf(session)?.spendByPeriod?.['2030']?.cents).toBe(100_000);
  });

  test('an unlock is set for its own year only', async () => {
    const session = await show();
    await tap('Update from statement: Example 1, Companion ticket');
    await type('Spent in all since Jan 1, 2030', '2000');
    await type('Latest statement’s day', '2029-12-31');
    await submit('Save figure');
    expect(screen.getByText('Use a statement from Jan 1, 2030 or later.')).toBeDefined();
    await type('Latest statement’s day', '2030-03-01');
    await submit('Save figure');
    expect(cardOf(session)?.spendByPeriod?.['2030']).toMatchObject({ cents: 200_000 });
  });

  test('a target met says so', async () => {
    const data = fixtureHousehold();
    const card = data.cards[0] as CardInstance;
    card.signupBonus = { ...(card.signupBonus as SignupBonus), spend: { cents: 400_000 } };
    await show(data);
    expect(screen.getByText('Target reached')).toBeDefined();
  });

  test('nothing in progress says so', async () => {
    await show(emptyHousehold());
    expect(screen.getByText('No bonus or spend target is in progress')).toBeDefined();
  });
});

describe('5/24 and waits', () => {
  test('counts each person’s cards, closed ones too', async () => {
    await show(withBusiness(fixtureHousehold()));
    const count = section('Chase 5/24');
    // Robin has the card of January 2030; Jamie the closed one of 2029, the one of 2026 having dropped off.
    const of = (name: string) =>
      within(count.getByRole('heading', { name }).closest('li') as HTMLElement);
    expect(of('Robin').getByText('1 of 5')).toBeDefined();
    expect(of('Robin').getByText('Next one stops counting Feb 1, 2032')).toBeDefined();
    expect(of('Jamie').getByText('Which cards (1)')).toBeDefined();
    expect(of('Jamie').getByText(/\(closed\)/)).toBeDefined();
    expect(of('Jamie').getByText(/Opened Aug 20, 2029 · counts until Sep 1, 2031/)).toBeDefined();
  });

  test('says nothing is known where nothing is recorded, and shows words as words', async () => {
    await show();
    const waits = section('Bonus waiting periods');
    expect(
      waits.getByText('A bonus is still being earned; the wait starts after it.'),
    ).toBeDefined();
    expect(waits.getByText('Two years between bonuses.')).toBeDefined();
    expect(waits.getByText('Offers vary.')).toBeDefined();
    expect(waits.getByText(/Issuer decides|issuer decides/)).toBeDefined();
  });

  test('a recorded bonus gives the day the wait ends', async () => {
    const data = fixtureHousehold();
    const card = data.cards[0] as CardInstance;
    card.signupBonus = {
      ...(card.signupBonus as SignupBonus),
      completed: true,
      deadline: '2030-03-10',
    };
    await show(data);
    expect(screen.getByText('The records suggest a wait until Mar 10, 2032.')).toBeDefined();
  });
});

test('credits that can’t be read say so', async () => {
  const session = testSession();
  vi.spyOn(session.repository.ledger, 'since').mockReturnValue({
    watch: (_value, onError) => {
      onError?.(new Error('Unreadable'));
      return () => undefined;
    },
  });
  render(
    <ToastProvider>
      <SessionProvider value={{ session, catalog, signOut: session.signOut }}>
        <widget.Component />
      </SessionProvider>
    </ToastProvider>,
  );
  expect(await screen.findByText('Spend-unlocked credits can’t be read.')).toBeDefined();
  expect(screen.getByText('Example 1 · Sign-up bonus')).toBeDefined();
});

describe('what the records don’t settle', () => {
  const earnedLongAgo = (over: Partial<CardInstance> = {}) => {
    const data = fixtureHousehold();
    const card = data.cards[0] as CardInstance;
    data.cards[0] = {
      ...card,
      openDate: '2026-10-01',
      signupBonus: {
        ...(card.signupBonus as SignupBonus),
        completed: true,
        deadline: '2027-01-10',
      },
      ...over,
    };
    return data;
  };

  test('an old bonus on a card still open is not a wait that is over', async () => {
    await show(earnedLongAgo());
    expect(
      screen.getByText(
        'The recorded bonus is over 24 months old, but the card is open now. See the terms.',
      ),
    ).toBeDefined();
  });

  test('on a closed card it says when the months passed, and no more', async () => {
    await show(earnedLongAgo({ status: 'closed', closedOn: '2030-01-01' }));
    expect(
      screen.getByText(
        '24 months from the recorded bonus passed Jan 10, 2029. The terms may ask for more.',
      ),
    ).toBeDefined();
  });

  test('a card that doesn’t count isn’t called nothing', async () => {
    const data = fixtureHousehold();
    (data.cards[0] as CardInstance).templateId = 'example/business';
    await show(data);
    const robin = section('Chase 5/24').getByRole('heading', { name: 'Robin' }).closest('li');
    expect(within(robin as HTMLElement).getByText(/Nothing that counts was opened/)).toBeDefined();
  });
});

describe('the cards', () => {
  test('open ones listed, closed ones folded away, and a new one added', async () => {
    const session = await show(withBusiness(fixtureHousehold()));
    const cards = section('Cards');
    expect(cards.getByRole('button', { name: /^Example 1/ })).toBeDefined();
    expect(cards.getByText('Closed (1)')).toBeDefined();
    expect(cards.getByText('Closed Jan 1')).toBeDefined();

    await tap('Add card');
    await screen.findByRole('dialog', { name: 'Add card' });
    await type('Card', 'example/travel');
    await type('Short name', 'TRAVEL 9');
    await type('Cardholder', ROBIN);
    const add = within(screen.getByRole('dialog')).getByRole('button', { name: 'Add card' });
    await act(async () => {
      fireEvent.submit(document.getElementById(add.getAttribute('form') ?? '') as HTMLElement);
    });
    expect(section('Cards').getByRole('button', { name: /^TRAVEL 9/ })).toBeDefined();
    expect(cardOf(session, CARD)).toBeDefined();
  });

  test('editing moves a card to the closed list and keeps the focus somewhere', async () => {
    await show();
    await tap(/^Example 1/);
    await screen.findByRole('dialog', { name: 'Example 1' });
    await tap('Close card');
    await submit('Mark closed');
    await tap('Close');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(section('Cards').getByText('Closed (1)')).toBeDefined();
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Add card' })),
    );
  });

  test('another member’s new card appears', async () => {
    const session = await show();
    await act(() =>
      session.repository.cards.put({
        ...(fixtureHousehold().cards[1] as CardInstance),
        id: 'new',
        label: 'Example 7',
      }),
    );
    expect(section('Cards').getByRole('button', { name: /^Example 7/ })).toBeDefined();
  });

  test('cards that cannot be read say so', async () => {
    const session = testSession();
    vi.spyOn(session.repository.cards, 'watch').mockImplementation((_value, onError) => {
      onError?.(new Error('Unreadable'));
      return () => undefined;
    });
    render(
      <ToastProvider>
        <SessionProvider value={{ session, catalog, signOut: session.signOut }}>
          <widget.Component />
        </SessionProvider>
      </ToastProvider>,
    );
    expect(await screen.findByText('The cards can’t be read')).toBeDefined();
  });
});

test('is accessible', async () => {
  await show(withBusiness(fixtureHousehold()));
  const { violations } = await axe.run(document.body, {
    rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
  });
  expect(violations.map(({ id, nodes }) => `${id}: ${nodes.map((n) => n.html).join(' ')}`)).toEqual(
    [],
  );
});
