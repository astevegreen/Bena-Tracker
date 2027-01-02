import { act, screen, within } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { CardEditor } from '../../src/card-editor/index.ts';
import { testSession } from '../app/session.tsx';
import { CARD, draft, JAMIE, PLAIN_CARD, ROBIN, TODAY } from '../data/fixture.ts';
import {
  cardOf,
  cardsOf,
  dialog,
  expectAccessible,
  freezeEachTest,
  household,
  show,
  submit,
  tap,
  type,
} from './household.tsx';
import { IN_TOAST } from '../ui/in-toast.ts';

freezeEachTest();

const open = async (cardId: string | null, session = testSession(household())) => {
  const onClose = vi.fn();
  show(<CardEditor cardId={cardId} onClose={onClose} />, session);
  await screen.findByRole('dialog', { name: cardId === null ? 'Add card' : /Example/ });
  return { session, onClose };
};

describe('adding a card', () => {
  test('validates, focusing the first bad field, then saves the record', async () => {
    const { session, onClose } = await open(null);
    await submit('Add card');
    expect(document.activeElement).toBe(screen.getByLabelText('Card'));
    expect(screen.getByText('Choose the card.')).toBeDefined();
    expect(screen.getByText('Enter a short name.')).toBeDefined();

    await type('Card', 'example/travel');
    await type('Short name', 'Visa 4111');
    await submit('Add card');
    expect(screen.getByText(/Never use digits/, { selector: '.text-danger' })).toBeDefined();
    expect(document.activeElement).toBe(screen.getByLabelText('Short name'));

    await type('Short name', 'TRAVEL 2');
    await type('Cardholder', JAMIE);
    await type('Opened', '2030-02-28');
    await submit('Add card');
    expect(onClose).toHaveBeenCalled();
    const added = cardsOf(session).find((card) => card.label === 'TRAVEL 2');
    expect(added).toMatchObject({
      templateId: 'example/travel',
      cardholderId: JAMIE,
      carriedBy: [JAMIE],
      openDate: '2030-02-28',
      // A year on, until someone says otherwise.
      renewalDate: '2031-02-28',
      isAuthorizedUser: false,
      status: 'open',
    });
    expect(added).not.toHaveProperty('perCardholderMemberIds');
    expect(added).not.toHaveProperty('feeWaived');
    expect(await screen.findByText('Added TRAVEL 2', IN_TOAST)).toBeDefined();
  });

  test('refuses a day to come and a renewal before opening', async () => {
    await open(null);
    await type('Card', 'example/travel');
    await type('Short name', 'TRAVEL 2');
    await type('Opened', '2030-03-16');
    await submit('Add card');
    expect(screen.getByText('This day hasn’t come yet.')).toBeDefined();
    await type('Opened', TODAY);
    await type('Renewal date', '2029-01-01');
    await submit('Add card');
    expect(screen.getByText('This is before the day it was opened.')).toBeDefined();
  });

  test('keeps paid authorized users beside the holder', async () => {
    const { session } = await open(null);
    await type('Card', 'example/travel');
    await type('Short name', 'TRAVEL 2');
    const group = screen.getByRole('group', { name: 'Also gets per-person benefits' });
    await act(async () => within(group).getByRole('switch', { name: 'Jamie' }).click());
    await submit('Add card');
    const added = cardsOf(session).find((card) => card.label === 'TRAVEL 2');
    expect(added?.perCardholderMemberIds).toEqual([ROBIN, JAMIE]);
  });

  test('is accessible', async () => {
    await open(null);
    await expectAccessible();
  });
});

describe('editing a card', () => {
  test('saves only what this person changed', async () => {
    const { session, onClose } = await open(CARD);
    await type('Short name', 'Blue 1');
    // Someone else changes other things while the form is open.
    await act(() =>
      session.repository.cards.patch(CARD, { notes: 'Moved', carriedBy: [ROBIN, JAMIE] }),
    );
    // A field nobody touched follows the change.
    expect(screen.getByLabelText<HTMLInputElement>('Notes (optional)').value).toBe('Moved');
    const patch = vi.spyOn(session.repository.cards, 'patch');
    await submit('Save details');
    expect(patch).toHaveBeenCalledWith(CARD, { label: 'Blue 1' });
    expect(cardOf(session)).toMatchObject({ notes: 'Moved', carriedBy: [ROBIN, JAMIE] });
    expect(onClose).toHaveBeenCalled();
  });

  test('a field put back is not a change', async () => {
    const { session } = await open(CARD);
    await type('Short name', 'Blue 1');
    await type('Short name', 'Example 1');
    const patch = vi.spyOn(session.repository.cards, 'patch');
    await submit('Save details');
    expect(patch).not.toHaveBeenCalled();
  });

  test('clearing the notes and setting the fee override', async () => {
    const { session } = await open(CARD);
    await type('Notes (optional)', '');
    await type('Fee waived', 'yes');
    await submit('Save details');
    expect(cardOf(session)).not.toHaveProperty('notes');
    expect(cardOf(session).feeWaived).toBe(true);
  });

  test('shows fees only when they are paid', async () => {
    await open(CARD);
    expect(screen.getByText(/\$95 annual fee · \$50 for each added/)).toBeDefined();
    await type('Fee waived', 'yes');
    expect(screen.queryByText(/annual fee/)).toBeNull();
  });

  test('says so when the card is gone', async () => {
    const { session } = await open(CARD);
    await act(() => session.repository.cards.remove(CARD));
    expect(screen.getByText('This card is no longer here')).toBeDefined();
  });

  test('is accessible', async () => {
    await open(CARD);
    await expectAccessible();
  });
});

describe('the account', () => {
  test('closing asks for the day, and reopening clears it', async () => {
    const { session } = await open(CARD);
    await tap('Close card');
    await type('Closed on', '2029-01-01');
    await submit('Mark closed');
    expect(screen.getByText('This is before the day it was opened.')).toBeDefined();
    await type('Closed on', '2030-03-01');
    await submit('Mark closed');
    expect(cardOf(session)).toMatchObject({ status: 'closed', closedOn: '2030-03-01' });
    expect(screen.queryByRole('switch', { name: 'Switched on with the issuer' })).toBeNull();

    await tap('Reopen card');
    expect(cardOf(session).status).toBe('open');
    expect(cardOf(session)).not.toHaveProperty('closedOn');
  });

  test('a change of product keeps the account and its history', async () => {
    const { session } = await open(PLAIN_CARD);
    await tap('Change to another card');
    // Only the same issuer's other products.
    const options = [...screen.getByLabelText<HTMLSelectElement>('Now this card').options];
    expect(options.map((option) => option.value)).toEqual([
      '',
      'example/everyday',
      'example/premium',
    ]);

    await type('Now this card', 'example/premium');
    await type('Changed on', '2026-06-01');
    await submit('Save change');
    expect(screen.getByText('This isn’t after the day it was opened.')).toBeDefined();
    await type('Changed on', '2029-07-01');
    await submit('Save change');
    expect(cardOf(session, PLAIN_CARD)).toMatchObject({
      templateId: 'example/premium',
      openDate: '2026-06-01',
      previousTemplates: [{ templateId: 'example/travel', until: '2029-06-30' }],
    });
    expect(screen.getByText('Example Bank Travel until Jun 30, 2029')).toBeDefined();

    await tap('Undo card change');
    await tap('Undo change');
    expect(cardOf(session, PLAIN_CARD).templateId).toBe('example/travel');
    expect(cardOf(session, PLAIN_CARD)).not.toHaveProperty('previousTemplates');
  });

  test('only a card with nothing on it can be deleted, after asking', async () => {
    await open(CARD);
    await screen.findByText(/can be closed but not deleted/);
    expect(screen.queryByRole('button', { name: 'Delete card' })).toBeNull();
  });

  const withMistake = () =>
    testSession(
      household((d) => {
        const copy = { ...d.cards[1], id: 'extra', label: 'Example 3' };
        d.cards.push(copy as (typeof d.cards)[number]);
      }),
    );
  const confirmDelete = () =>
    act(async () => {
      dialog('Delete card?').getByRole('button', { name: 'Delete card' }).click();
    });

  test('a figure entered while the question is open keeps the card', async () => {
    const { session } = await open('extra', withMistake());
    await screen.findByRole('button', { name: 'Delete card' });
    await tap('Delete card');
    await act(() =>
      session.repository.cards.patch('extra', { spendByPeriod: { '2030': { cents: 100 } } }),
    );
    expect(screen.queryByRole('dialog', { name: 'Delete card?' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete card' })).toBeNull();
    expect(cardsOf(session)).toHaveLength(3);
  });

  test('a claim logged while the question is open keeps the card', async () => {
    const { session } = await open('extra', withMistake());
    await screen.findByRole('button', { name: 'Delete card' });
    await tap('Delete card');
    await act(() => session.repository.ledger.append(draft({ cardInstanceId: 'extra' })).saved);
    await confirmDelete();
    expect(await screen.findByText(/so it was kept/, IN_TOAST)).toBeDefined();
    expect(cardsOf(session)).toHaveLength(3);
  });

  test('deleting a mistake removes it', async () => {
    const { session, onClose } = await open('extra', withMistake());
    await screen.findByRole('button', { name: 'Delete card' });
    await tap('Delete card');
    await tap('Keep it');
    expect(cardsOf(session)).toHaveLength(3);
    await tap('Delete card');
    await confirmDelete();
    expect(cardsOf(session)).toHaveLength(2);
    expect(onClose).toHaveBeenCalled();
  });
});
