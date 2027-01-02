import '../ui/helpers.ts';
import { screen, within } from '@testing-library/react';
import { expect, test } from 'vitest';
import { useBenefitStates } from '../../src/data/hooks.ts';
import { CreditList } from '../../src/ledger-ui/index.ts';
import { CARD, claim, JAMIE, TODAY } from '../data/fixture.ts';
import {
  claimsOf,
  eventsOf,
  expectAccessible,
  freezeEachTest,
  household,
  show,
  submit,
  tap,
  type,
} from './household.tsx';

freezeEachTest();

const Credits = () => <CreditList label="Credits" states={useBenefitStates().value ?? []} />;
const sheet = (name: string) => within(screen.getByRole('dialog', { name }));

test('the sheet has the facts, this period’s entries and the earlier ones', async () => {
  await show(<Credits />);
  await tap(/^Dining credit/);
  const dining = sheet('Dining credit');
  expect(dining.getByText('Example 1 · example/everyday')).toBeDefined();
  expect(dining.getByText('Every month · Resets Apr 1')).toBeDefined();
  expect(dining.getByRole('progressbar', { name: '$10 of $25 logged' })).toBeDefined();
  expect(dining.getByText('Entries, March 2030')).toBeDefined();
  expect(dining.getByText('Lunch')).toBeDefined();
  expect(dining.getByText('Earlier entries (1)')).toBeDefined();
  expect(dining.getByText('February 2030')).toBeDefined();
  expect(dining.getByText('Feb 10, 2030 · logged by Jamie')).toBeDefined();
  await expectAccessible();
});

test('how to use it, and that it needs enrollment', async () => {
  await show(<Credits />);
  await tap(/^Streaming credit/);
  const stream = sheet('Streaming credit');
  expect(stream.getByText('Pay with the card at a streaming service.')).toBeDefined();
  expect(stream.getByText(/Enroll on the bank’s site first/)).toBeDefined();
  expect(stream.getByText('Nothing logged')).toBeDefined();
});

test('logging all from the sheet closes it', async () => {
  const repository = await show(<Credits />);
  await tap(/^Dining credit/);
  await tap('Log $15');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(claimsOf(repository, 'dining-credit').at(-1)?.amountCents).toBe(1_500);
});

test('undo voids the entry and keeps the sheet; it can be logged again', async () => {
  const repository = await show(<Credits />);
  await tap(/^Dining credit/);
  await tap('Undo: $10, Mar 2, 2030');
  expect(sheet('Dining credit').getByText('$25 available')).toBeDefined();
  expect(document.activeElement?.textContent).toBe('Entries, March 2030');
  expect(sheet('Dining credit').getByText('Undone entries (1)')).toBeDefined();
  expect(eventsOf(repository, 'dining-credit').filter((e) => e.type === 'void')).toHaveLength(1);
  await expectAccessible();
  await tap('Log again');
  expect(claimsOf(repository, 'dining-credit').at(-1)).toMatchObject({
    amountCents: 1_000,
    claimedOn: '2030-03-02',
    notes: 'Lunch',
  });
});

test('a pending entry is marked as credited', async () => {
  const repository = await show(<Credits />);
  await tap(/^Office credit/);
  expect(sheet('Office credit').getByText('Pending')).toBeDefined();
  await tap('Mark as credited: $20, Mar 2, 2030');
  expect(sheet('Office credit').getByText('$20 used')).toBeDefined();
  expect(claimsOf(repository, 'office')).toMatchObject([
    { amountCents: 2_000, status: 'claimed', claimedOn: '2030-03-02' },
  ]);
});

test('a correction voids the entry and logs another, up to what was left without it', async () => {
  const repository = await show(<Credits />);
  await tap(/^Dining credit/);
  await tap('Correct: $10, Mar 2, 2030');
  const form = sheet('Correct entry');
  expect(form.getByLabelText<HTMLInputElement>('Amount').value).toBe('10');
  expect(form.getByText('$25 left in March 2030')).toBeDefined();
  await expectAccessible();
  await type('Amount', '25');
  // Cleared, so the new entry has none.
  await type('Note', '');
  await submit('Save correction');
  // Back where the entry is.
  expect(sheet('Dining credit').getByText('$25 used')).toBeDefined();
  const [, corrected] = claimsOf(repository, 'dining-credit');
  expect(corrected).toMatchObject({ amountCents: 2_500, claimedOn: '2030-03-02' });
  expect(corrected).not.toHaveProperty('notes');
});

test('an entry moves to another month', async () => {
  const repository = await show(<Credits />);
  await tap(/^Ride credit/);
  await tap('Correct: $15, Mar 2, 2030');
  await type('Day used', '2030-02-28');
  await submit('Save correction');
  expect(claimsOf(repository, 'ride')).toMatchObject([{ periodKey: '2030-02' }]);
  expect(sheet('Ride credit').getByText('$15 available')).toBeDefined();
});

test('a person’s sheet has their entries alone', async () => {
  await show(<Credits />);
  await tap(/^Resort credit \$100 available/);
  expect(sheet('Resort credit').getByText('Nothing logged')).toBeDefined();
  expect(sheet('Resort credit').queryByText(/Earlier entries/)).toBeNull();
  await tap('Close');
  await tap(/^Resort credit \$100 used/);
  expect(sheet('Resort credit').getByText('Example 1 · example/everyday · Jamie')).toBeDefined();
  expect(sheet('Resort credit').getByText(/logged by Robin/)).toBeDefined();
});

test('an old entry of a credit that runs for years keeps its window', async () => {
  const old = (eventId: string, claimedOn: string, status: 'claimed' | 'pending') =>
    claim({
      eventId,
      benefitId: 'entry',
      periodKey: 'MY2024-05-03',
      claimedOn,
      amountCents: 6_000,
      status,
      updatedBy: JAMIE,
    });
  const data = household(old('a', '2024-05-03', 'claimed'), old('b', '2024-06-04', 'pending'));
  // Older than the card in the fixture.
  data.cards = data.cards.map((c) => (c.id === CARD ? { ...c, openDate: '2020-01-10' } : c));
  const repository = await show(<Credits />, { data });
  await tap(/^Entry program fee/);
  expect(sheet('Entry program fee').getByText('From May 3, 2024')).toBeDefined();
  await tap('Mark as credited: $60, Jun 4, 2024');
  expect(claimsOf(repository, 'entry').map((c) => [c.periodKey, c.status])).toEqual([
    ['MY2024-05-03', 'claimed'],
    ['MY2024-05-03', 'claimed'],
  ]);
});

test('only a web address becomes a link', async () => {
  const withLink = (eventId: string, externalUrl: string) =>
    claim({ eventId, benefitId: 'air', periodKey: '2030', claimedOn: TODAY, externalUrl });
  const data = household(
    withLink('safe', 'https://air.example.com/'),
    withLink('unsafe', 'javascript:alert(1)'),
  );
  await show(<Credits />, { data });
  await tap(/^Airline credit/);
  expect(screen.getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual([
    'https://air.example.com/',
  ]);
});

test('the sheet says so when the earlier entries can’t be read', async () => {
  await show(<Credits />, {
    change: ({ ledger }) => {
      const broken: ReturnType<typeof ledger.ofBenefit> = {
        watch: (_onValue, onError) => {
          onError?.(new Error('offline'));
          return () => undefined;
        },
      };
      const { ofBenefit } = ledger;
      ledger.ofBenefit = (card, benefit) =>
        benefit === 'dining-credit' ? broken : ofBenefit.call(ledger, card, benefit);
    },
  });
  await tap(/^Dining credit/);
  expect(screen.getByText('The earlier entries can’t be read.')).toBeDefined();
  await tap('Other amount or day');
  await type('Day used', '2030-02-20');
  await submit('Log');
  expect(screen.getByText('The earlier entries can’t be read. Try again later.')).toBeDefined();
});
