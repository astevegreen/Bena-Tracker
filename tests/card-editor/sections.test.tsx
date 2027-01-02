import { act, screen } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { CardEditor } from '../../src/card-editor/index.ts';
import { testSession, type TestSession } from '../app/session.tsx';
import { CARD, PLAIN_CARD } from '../data/fixture.ts';
import {
  cardOf,
  dialog,
  freezeEachTest,
  household,
  show,
  submit,
  tap,
  toggle,
  type,
} from './household.tsx';
import { IN_TOAST } from '../ui/in-toast.ts';

freezeEachTest();

const open = async (cardId: string = CARD, session: TestSession = testSession(household())) => {
  show(<CardEditor cardId={cardId} onClose={vi.fn()} />, session);
  await screen.findByRole('dialog', { name: /Example/ });
  return session;
};

describe('the sign-up bonus', () => {
  test('adding validates, then keeps a starting figure with its statement day', async () => {
    const session = await open(PLAIN_CARD);
    await tap('Add sign-up bonus');
    expect(screen.getByLabelText<HTMLInputElement>('Last day to spend it').value).toBe(
      '2026-09-01',
    );
    await submit('Save bonus');
    expect(screen.getByText('Enter the spend it takes, such as 4000.')).toBeDefined();
    await type('Spend needed', '6,000');
    await type('Last day to spend it', '2026-05-01');
    await submit('Save bonus');
    expect(screen.getByText('This is before the card was opened.')).toBeDefined();
    await type('Last day to spend it', '2030-06-01');
    await type('Spent so far (optional)', '250');
    await type('As of', '2030-03-16');
    await submit('Save bonus');
    expect(screen.getByText('Enter a day from when the card was opened to today.')).toBeDefined();
    await type('As of', '2030-03-01');
    await submit('Save bonus');
    expect(cardOf(session, PLAIN_CARD).signupBonus).toMatchObject({
      targetCents: 600_000,
      deadline: '2030-06-01',
      completed: false,
      spend: { cents: 25_000, asOf: '2030-03-01' },
    });
    expect(screen.getByText(/\$250 of \$6,000 as of Mar 1 · by Jun 1/)).toBeDefined();
  });

  test('editing writes only what changed and leaves the spend', async () => {
    const session = await open();
    await tap('Edit bonus');
    // Spend arrives, and someone else moves the deadline, while the form is open.
    await act(() => session.repository.cards.addSpend(CARD, [{ kind: 'signup_bonus' }], 5_000));
    await act(() => session.repository.cards.patchSignupBonus(CARD, { deadline: '2030-05-01' }));
    await type('What it pays (optional)', '50,000 points');
    const patch = vi.spyOn(session.repository.cards, 'patchSignupBonus');
    await submit('Save bonus');
    expect(patch).toHaveBeenCalledWith(CARD, { reward: '50,000 points' });
    expect(cardOf(session).signupBonus).toMatchObject({
      deadline: '2030-05-01',
      spend: { cents: 105_000 },
    });
  });

  test('one added by someone else meanwhile is not replaced', async () => {
    const session = await open(PLAIN_CARD);
    await tap('Add sign-up bonus');
    const theirs = {
      targetCents: 100_000,
      spend: { cents: 0 },
      deadline: '2030-05-01',
      completed: false,
    };
    await act(() => session.repository.cards.patch(PLAIN_CARD, { signupBonus: theirs }));
    await type('Spend needed', '6000');
    await type('Last day to spend it', '2030-06-01');
    await submit('Save bonus');
    expect(
      await screen.findByText('This card already has a bonus. Edit that one.', IN_TOAST),
    ).toBeDefined();
    expect(cardOf(session, PLAIN_CARD).signupBonus).toEqual(theirs);
  });

  test('a field typed and put back is not written', async () => {
    const session = await open();
    await tap('Edit bonus');
    await type('Spend needed', '5000');
    await type('Spend needed', '4000');
    const patch = vi.spyOn(session.repository.cards, 'patchSignupBonus');
    await submit('Save bonus');
    expect(patch).not.toHaveBeenCalled();
  });

  test('marking it earned, and removing it after asking', async () => {
    const session = await open();
    await tap('Mark earned');
    expect(cardOf(session).signupBonus?.completed).toBe(true);
    await tap('Mark not earned');
    expect(cardOf(session).signupBonus?.completed).toBe(false);
    await tap('Remove bonus');
    await act(async () => {
      dialog('Remove bonus?').getByRole('button', { name: 'Remove' }).click();
    });
    expect(cardOf(session)).not.toHaveProperty('signupBonus');
  });
});

describe('rotating categories', () => {
  test('switches this quarter on and off', async () => {
    const session = await open();
    // The fixture has it on already.
    await toggle('Switched on with the issuer');
    expect(cardOf(session).activatedQuarters?.['2030-Q1']).toBe(false);
    expect(
      screen.getByRole<HTMLAnchorElement>('link', { name: 'Open Example Bank’s page' }).href,
    ).toBe('https://bank.example.com/activate');
    await toggle('Switched on with the issuer');
    expect(cardOf(session).activatedQuarters?.['2030-Q1']).toBe(true);
  });

  test('takes the household’s own categories, and goes back to the catalog’s', async () => {
    const session = await open();
    expect(screen.getByText('Groceries', { selector: 'p' })).toBeDefined();
    await tap('Set categories');
    await toggle('Groceries');
    await submit('Save categories');
    expect(screen.getByText('Choose at least one category.')).toBeDefined();
    await toggle('Gas');
    await toggle('Dining');
    await submit('Save categories');
    expect(cardOf(session).rotatingCategories?.['2030-Q1']).toEqual(['gas', 'dining']);
    expect(screen.getByText(/entered by your household/)).toBeDefined();
    await tap('Use the catalog’s');
    expect(cardOf(session).rotatingCategories).toEqual({});
  });
});

test('categories left alone don’t overwrite what someone else saved meanwhile', async () => {
  const session = await open();
  await tap('Set categories');
  await act(() => session.repository.cards.setRotatingCategories(CARD, '2030-Q1', ['gas']));
  const save = vi.spyOn(session.repository.cards, 'setRotatingCategories');
  await submit('Save categories');
  expect(save).not.toHaveBeenCalled();
  expect(cardOf(session).rotatingCategories?.['2030-Q1']).toEqual(['gas']);
});

describe('caps and choices', () => {
  test('marks a cap used up for its own period', async () => {
    const session = await open();
    await toggle(/^Dining · 2030/);
    await toggle(/^Rotating categories · Jan – Mar 2030/);
    expect(cardOf(session).capReached).toEqual({
      dining: { '2030': true },
      quarterly: { '2030-Q1': true },
    });
    expect(screen.getByText('Cap of $1,500 a quarter reached: 1x')).toBeDefined();
  });

  test('saves the picked category, and clears it', async () => {
    const session = await open();
    await type('3x category', 'gas');
    expect(cardOf(session).chosenCategories).toEqual({ picked: ['gas'] });
    await type('3x category', '');
    expect(cardOf(session).chosenCategories).toEqual({});
  });

  test('a card without any of them shows none', async () => {
    await open(PLAIN_CARD);
    expect(screen.queryByText(/Rotating categories|Spend caps|Categories you picked/)).toBeNull();
  });
});
