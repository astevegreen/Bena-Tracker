import '../../ui/helpers.ts';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { SessionProvider } from '../../../src/data/session-context.tsx';
import type { Catalog, HouseholdData, TargetedOffer } from '../../../src/shared/domain/index.ts';
import { ToastProvider } from '../../../src/ui/index.ts';
import { WhichCard } from '../../../src/which-card/view/which-card.tsx';
import widget from '../../../src/widgets/targeted_offers/index.tsx';
import { freezeToday, testCatalog, testSession, type TestSession } from '../../app/session.tsx';
import { CARD, emptyHousehold, fixtureHousehold, PLAIN_CARD } from '../../data/fixture.ts';
import { IN_TOAST } from '../../ui/in-toast.ts';

beforeEach(() => {
  freezeToday();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const category = (id: string, name: string, order: number) => ({
  id,
  name,
  order,
  keywords: [],
});

const catalog: Catalog = {
  ...testCatalog,
  categories: {
    dining: category('dining', 'Dining', 10),
    movies: category('movies', 'Movies', 20),
    'everything-else': category('everything-else', 'Everything else', 30),
  },
};

const NAME = 'Example Books, $10 back on $50 or more';

function show(session: TestSession, extra?: React.ReactNode) {
  return render(
    <ToastProvider>
      <SessionProvider value={{ session, catalog, signOut: session.signOut }}>
        <widget.Component />
        {extra}
      </SessionProvider>
    </ToastProvider>,
  );
}

async function open(data: HouseholdData = fixtureHousehold(), session = testSession(data)) {
  show(session);
  await screen.findByRole('button', { name: 'Add offer' });
  return session;
}

const saved = ({ repository }: TestSession) =>
  new Promise<readonly TargetedOffer[]>((resolve) => void repository.offers.watch(resolve));

const tap = (name: string) =>
  act(async () => {
    fireEvent.click(screen.getByRole('button', { name }));
  });

const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

const withOffer = (over: Partial<TargetedOffer>): HouseholdData => {
  const data = fixtureHousehold();
  data.offers = data.offers.map((offer) => ({ ...offer, ...over }));
  return data;
};

const withClosedCard = (data = fixtureHousehold()): HouseholdData => {
  data.cards = data.cards.map((card) =>
    card.id === CARD ? { ...card, status: 'closed' as const } : card,
  );
  return data;
};

test('an offer shows its facts', async () => {
  await open();
  const row = screen.getByRole('listitem');
  expect(within(row).getByText('Example Books')).toBeDefined();
  expect(within(row).getByText('$10 back on $50 or more')).toBeDefined();
  expect(within(row).getByText('Example 1')).toBeDefined();
  expect(within(row).getByText('Use by May 1, 2030')).toBeDefined();
});

test('no offers says so', async () => {
  await open(emptyHousehold());
  expect(screen.getByText('No active offers')).toBeDefined();
});

test('adding focuses the first invalid field, then saves', async () => {
  const session = await open();
  await tap('Add offer');
  expect(document.activeElement).toBe(screen.getByLabelText('Merchant'));

  await tap('Save');
  expect(document.activeElement).toBe(screen.getByLabelText('Merchant'));
  expect(screen.getByText('Enter the merchant.')).toBeDefined();
  expect(screen.getByText('Pick the card the offer is on.')).toBeDefined();

  type('Merchant', 'Sample Cinema');
  type('Reward', '5');
  type('Last day to use it', '2030-04-01');
  await tap('Save');
  expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'Example 1' }));

  fireEvent.click(screen.getByRole('radio', { name: 'Example 2' }));
  await tap('Save');

  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByText('$5 back on any amount')).toBeDefined();
  const added = (await saved(session)).find((offer) => offer.merchant === 'Sample Cinema');
  expect(added).toEqual({
    id: expect.any(String),
    cardInstanceId: PLAIN_CARD,
    merchant: 'Sample Cinema',
    minSpendCents: 0,
    rewardCents: 500,
    expiresOn: '2030-04-01',
    status: 'added',
  });
});

test('an error in the folded part unfolds it and takes the focus', async () => {
  await open();
  await tap('Edit ' + NAME);
  type('Notes', 'a'.repeat(4_001));
  await tap('Save');
  expect(screen.getByLabelText('Notes').closest('details')?.open).toBe(true);
  expect(document.activeElement).toBe(screen.getByLabelText('Notes'));
});

test('an error in the folded part shows along with an earlier one', async () => {
  await open();
  await tap('Edit ' + NAME);
  type('Merchant', '');
  type('Notes', 'a'.repeat(4_001));
  await tap('Save');
  expect(document.activeElement).toBe(screen.getByLabelText('Merchant'));
  expect(screen.getByLabelText('Notes').closest('details')?.open).toBe(true);
});

test('categories come from the catalog', async () => {
  const session = await open();
  await tap('Edit ' + NAME);
  const group = screen.getByRole('group', { name: 'Categories', hidden: true });
  expect(within(group).queryByRole('button', { name: 'Everything else', hidden: true })).toBeNull();
  fireEvent.click(within(group).getByRole('button', { name: 'Movies', hidden: true }));
  await tap('Save');
  expect((await saved(session))[0]?.categoryIds).toEqual(['movies']);
});

test('editing sends only what changed', async () => {
  const session = await open();
  const patch = vi.spyOn(session.repository.offers, 'patch');
  await tap('Edit ' + NAME);
  await tap('Save');
  expect(patch).not.toHaveBeenCalled();
  await tap('Edit ' + NAME);
  // Someone else adds notes while the form is open.
  await act(() => session.repository.offers.patch('offer-1', { notes: 'Changed elsewhere' }));
  type('Reward', '15');
  await tap('Save');
  expect(patch).toHaveBeenLastCalledWith('offer-1', { rewardCents: 1_500 });
  expect((await saved(session))[0]).toMatchObject({
    rewardCents: 1_500,
    notes: 'Changed elsewhere',
  });
});

test('redeeming folds it away without logging spend, and Undo brings it back', async () => {
  const session = await open();
  const spend = vi.spyOn(session.repository.cards, 'addSpend');
  const log = vi.spyOn(session.repository.ledger, 'append');
  await tap(`Mark ${NAME} redeemed`);
  expect(screen.getByText('Redeemed (1)')).toBeDefined();
  expect(screen.getByText('No active offers')).toBeDefined();
  expect((await saved(session))[0]).toMatchObject({
    status: 'redeemed',
    redeemedOn: '2030-03-15',
  });
  await waitFor(() =>
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Add offer' })),
  );

  await tap('Undo');
  expect(screen.queryByText('Redeemed (1)')).toBeNull();
  const [offer] = await saved(session);
  expect(offer?.status).toBe('added');
  expect(offer).not.toHaveProperty('redeemedOn');
  expect(spend).not.toHaveBeenCalled();
  expect(log).not.toHaveBeenCalled();
});

test('a redeemed one can be put back', async () => {
  const session = await open(withOffer({ status: 'redeemed', redeemedOn: '2030-03-01' }));
  expect(screen.getByText('Redeemed Mar 1, 2030')).toBeDefined();
  await tap(`Mark ${NAME} not redeemed`);
  expect((await saved(session))[0]?.status).toBe('added');
});

test('an expired one is folded away, and marked used it counts on its last day', async () => {
  const session = await open(withOffer({ expiresOn: '2030-03-01' }));
  expect(screen.getByText('Expired (1)')).toBeDefined();
  expect(screen.getByText('Expired Mar 1, 2030')).toBeDefined();
  await tap(`Mark ${NAME} redeemed`);
  expect((await saved(session))[0]).toMatchObject({ redeemedOn: '2030-03-01' });
});

test('an offer moves when the household’s day changes', async () => {
  // 11 pm on the 15th in the household's zone.
  freezeToday('2030-03-16T03:00:00.000Z');
  await open(withOffer({ expiresOn: '2030-03-15' }));
  expect(screen.getByText('Use by Mar 15, 2030')).toBeDefined();
  vi.setSystemTime(new Date('2030-03-16T04:30:00.000Z'));
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
  expect(screen.getByText('Expired Mar 15, 2030')).toBeDefined();
});

test('a closed card can’t be picked, but its offer still shows it', async () => {
  await open(withClosedCard());
  expect(screen.getByText('Example 1 (closed)')).toBeDefined();
  await tap('Add offer');
  expect(screen.queryByRole('radio', { name: /Example 1/ })).toBeNull();
  // The one open card is filled in.
  expect(screen.getByRole<HTMLInputElement>('radio', { name: 'Example 2' }).checked).toBe(true);
  await tap('Close');
  await tap('Edit ' + NAME);
  expect(screen.getByRole<HTMLInputElement>('radio', { name: 'Example 1 (closed)' }).checked).toBe(
    true,
  );
});

test('with no open card, the form says so', async () => {
  await open(emptyHousehold());
  await tap('Add offer');
  type('Merchant', 'Sample Cinema');
  type('Reward', '5');
  type('Last day to use it', '2030-04-01');
  await tap('Save');
  const group = screen.getByRole('group', { name: 'Card' });
  expect(document.activeElement).toBe(group);
  expect(within(group).getByText('There is no open card to add an offer to.').className).toContain(
    'text-danger',
  );
  expect(screen.queryByText('Pick the card the offer is on.')).toBeNull();
});

test('deleting asks first', async () => {
  const session = await open();
  await tap('Edit ' + NAME);
  await tap('Delete');
  expect(within(screen.getByRole('dialog')).getByText(/can’t be undone/)).toBeDefined();
  await tap('Keep it');
  expect(await saved(session)).toHaveLength(1);

  await tap('Edit ' + NAME);
  await tap('Delete');
  await tap('Delete offer');
  expect(await saved(session)).toHaveLength(0);
  expect(screen.getByText('No active offers')).toBeDefined();
});

test('a write the store refuses is reported', async () => {
  const session = testSession();
  const refuse = () => Promise.reject(new Error('Refused'));
  vi.spyOn(session.repository.offers, 'patch').mockImplementation(refuse);
  vi.spyOn(session.repository.offers, 'remove').mockImplementation(refuse);
  await open(fixtureHousehold(), session);

  await tap(`Mark ${NAME} redeemed`);
  expect(screen.getByText('That could not be saved.', IN_TOAST)).toBeDefined();
  await tap('Edit ' + NAME);
  await tap('Delete');
  await tap('Delete offer');
  expect(screen.getByText('That could not be deleted.', IN_TOAST)).toBeDefined();
});

test('it shows a placeholder while loading', () => {
  const session = testSession();
  vi.spyOn(session.repository.offers, 'watch').mockImplementation(() => () => undefined);
  show(session);
  expect(screen.getByRole('heading', { name: 'Offers' })).toBeDefined();
  expect(screen.queryByRole('button', { name: 'Add offer' })).toBeNull();
});

test('offers that cannot be read say so', async () => {
  const session = testSession();
  vi.spyOn(session.repository.offers, 'watch').mockImplementation((_value, onError) => {
    onError?.(new Error('Unreadable'));
    return () => undefined;
  });
  show(session);
  expect(await screen.findByText('The offers can’t be read')).toBeDefined();
});

test('an offer added here turns up in “Which card?”', async () => {
  const session = testSession(emptyHousehold());
  const [card] = fixtureHousehold().cards;
  if (card) await session.repository.cards.put(card);
  show(session, <WhichCard />);
  await screen.findByRole('button', { name: 'Add offer' });
  await tap('Add offer');
  type('Merchant', 'Sample Cinema');
  type('Reward', '5');
  type('Last day to use it', '2030-04-01');
  await tap('Save');

  await act(async () => {
    type('Shop or purchase', 'Sample Cinema');
  });
  expect(await screen.findByText('$5 back at Sample Cinema')).toBeDefined();
});

test('no accessibility violations, in the list and the form', async () => {
  const data = fixtureHousehold();
  data.offers.push(
    ...data.offers.map((offer) => ({ ...offer, id: 'offer-2', expiresOn: '2030-03-01' })),
  );
  await open(data);
  const check = async () => {
    const results = await axe.run(document.body, {
      // jsdom computes no colours, and one widget on its own has no landmarks or page heading.
      rules: {
        'color-contrast': { enabled: false },
        region: { enabled: false },
        'page-has-heading-one': { enabled: false },
      },
    });
    expect(results.violations).toEqual([]);
  };
  vi.useRealTimers();
  await check();
  await tap('Add offer');
  await tap('Save');
  await check();
});
