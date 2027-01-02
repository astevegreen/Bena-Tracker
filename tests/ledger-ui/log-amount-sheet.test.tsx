import '../ui/helpers.ts';
import { act, fireEvent, screen } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { useBenefitStates } from '../../src/data/hooks.ts';
import { LogAmountSheet } from '../../src/ledger-ui/index.ts';
import { claim, TODAY } from '../data/fixture.ts';
import {
  claimsOf,
  expectAccessible,
  freezeEachTest,
  household,
  show,
  submit,
  tap,
  type,
} from './household.tsx';

freezeEachTest();

const closed = vi.fn();
const Amount = ({ id, purchaseCents }: { id: string; purchaseCents?: number }) => {
  const state = useBenefitStates().value?.find((s) => s.benefit.id === id);
  return state ? (
    <LogAmountSheet state={state} purchaseCents={purchaseCents} onClose={closed} />
  ) : null;
};
const amount = () => screen.getByLabelText<HTMLInputElement>('Amount');
const focused = () => document.activeElement;
const describedBy = (element: HTMLElement) =>
  (element.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent)
    .join(' ');

test('the form opens on what is left, and logs a part of it', async () => {
  const repository = await show(<Amount id="dining-credit" />);
  expect(amount().value).toBe('15');
  expect(focused()).toBe(amount());
  expect(describedBy(amount())).toBe('$15 left in March 2030');
  await expectAccessible();
  await type('Amount', '4.50');
  await submit('Log');
  expect(claimsOf(repository, 'dining-credit').at(-1)).toMatchObject({
    amountCents: 450,
    claimedOn: TODAY,
    status: 'claimed',
  });
  expect(closed).toHaveBeenCalledOnce();
});

test('a pending amount with a note and a link', async () => {
  const repository = await show(<Amount id="dining-credit" />);
  await tap('Add a note or link');
  await act(async () => {
    fireEvent.click(screen.getByRole('switch', { name: 'Pending' }));
  });
  await type('Note', '  Gift card ');
  await type('Link', 'https://shop.example.com/order');
  await submit('Log');
  expect(claimsOf(repository, 'dining-credit').at(-1)).toMatchObject({
    amountCents: 1_500,
    status: 'pending',
    notes: 'Gift card',
    externalUrl: 'https://shop.example.com/order',
  });
});

test('errors wait for a try, take the focus and go when mended', async () => {
  const repository = await show(<Amount id="dining-credit" />);
  await type('Amount', '20');
  expect(amount().getAttribute('aria-invalid')).toBeNull();
  await submit('Log');
  expect(focused()).toBe(amount());
  expect(describedBy(amount())).toContain('Enter $15 or less: that is what is left.');
  await expectAccessible();
  await type('Amount', '');
  expect(describedBy(amount())).toContain('Enter an amount above $0.');
  await type('Amount', '15');
  expect(amount().getAttribute('aria-invalid')).toBeNull();
  await tap('Add a note or link');
  await type('Link', 'javascript:alert(1)');
  await submit('Log');
  expect(focused()).toBe(screen.getByLabelText('Link'));
  expect(claimsOf(repository, 'dining-credit')).toHaveLength(2);
});

test('an earlier day is checked against what was left then', async () => {
  const repository = await show(<Amount id="dining-credit" />);
  // $10 of February's $25 is logged.
  await type('Day used', '2030-02-20');
  expect(describedBy(amount())).toBe('$15 left in February 2030');
  await type('Day used', '2030-01-20');
  expect(amount().value).toBe('25');
  await submit('Log');
  expect(claimsOf(repository, 'dining-credit')).toContainEqual(
    expect.objectContaining({ periodKey: '2030-01', amountCents: 2_500 }),
  );
});

test.each([
  ['2030-03-16', 'Enter today or an earlier day.'],
  ['', 'Enter the day it was used.'],
])('the day %o is refused', async (day, message) => {
  const repository = await show(<Amount id="dining-credit" />);
  await type('Day used', day);
  await submit('Log');
  expect(describedBy(screen.getByLabelText('Day used'))).toBe(message);
  expect(claimsOf(repository, 'dining-credit')).toHaveLength(2);
});

test('a credit without a dollar value asks for a day alone, once a period', async () => {
  const used = claim({
    eventId: 'class-claim',
    benefitId: 'class',
    periodKey: '2030-02',
    claimedOn: '2030-02-10',
    amountCents: 0,
  });
  const repository = await show(<Amount id="class" />, { data: household(used) });
  expect(screen.queryByLabelText('Amount')).toBeNull();
  await type('Day used', '2030-02-20');
  await submit('Log');
  expect(screen.getByText('It is logged for that time already. Enter another day.')).toBeDefined();
  await type('Day used', '2030-01-20');
  await submit('Log');
  expect(claimsOf(repository, 'class')).toHaveLength(2);
});

test('a purchase fills in no more than it cost, and counts as spend', async () => {
  const repository = await show(<Amount id="dining-credit" purchaseCents={800} />);
  expect(amount().value).toBe('8');
  await submit('Log');
  expect(claimsOf(repository, 'dining-credit').at(-1)).toMatchObject({
    amountCents: 800,
    spend: { cents: 800, periodKeys: ['2030', 'CY2030'], signupBonus: true },
  });
});

describe('a credit that comes back after some years', () => {
  const entry = (eventId: string, claimedOn: string, amountCents: number) =>
    claim({ eventId, benefitId: 'entry', periodKey: `MY${claimedOn}`, claimedOn, amountCents });

  test('can’t be used again on a day just before it was used', async () => {
    const data = household(entry('a', '2030-02-10', 12_000));
    const repository = await show(<Amount id="entry" />, { data });
    await type('Day used', '2030-02-09');
    await submit('Log');
    expect(describedBy(amount())).toContain('Nothing is left for that day.');
    expect(claimsOf(repository, 'entry')).toHaveLength(1);
  });

  test('has what its later uses leave on an earlier day', async () => {
    const data = household(entry('a', '2030-02-10', 5_000), entry('b', '2030-03-01', 3_000));
    const repository = await show(<Amount id="entry" />, { data });
    await type('Day used', '2030-02-09');
    expect(amount().value).toBe('40');
    await submit('Log');
    expect(claimsOf(repository, 'entry')).toHaveLength(3);
  });
});

test.each([
  ['dining-credit', '2030-01-09', 'This credit wasn’t on the card that day. Enter another day.'],
  ['companion', '2030-02-01', 'It was locked then. Enter another day.'],
])('%s on %s is refused', async (id, day, message) => {
  const repository = await show(<Amount id={id} />);
  const before = claimsOf(repository, id).length;
  await type('Day used', day);
  await submit('Log');
  expect(describedBy(screen.getByLabelText('Day used'))).toBe(message);
  expect(claimsOf(repository, id)).toHaveLength(before);
});
