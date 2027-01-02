import { describe, expect, test } from 'vitest';
import type { Voucher } from '../../../src/shared/domain/index.ts';
import {
  checkDraft,
  detailsOf,
  draftOf,
  formatDay,
  patchOf,
  sortIntoPiles,
} from '../../../src/widgets/vouchers_wallet/wallet.ts';

const voucher = (id: string, over: Partial<Voucher> = {}): Voucher => ({
  id,
  kind: 'free_night',
  program: 'Example Hotels',
  description: id,
  issuedOn: '2030-01-01',
  expiresOn: '2030-12-31',
  redeemed: false,
  ...over,
});

test('active vouchers are soonest first; redeemed and expired ones are apart', () => {
  const { active, done } = sortIntoPiles(
    [
      voucher('later'),
      voucher('expired', { expiresOn: '2030-03-14' }),
      voucher('today', { expiresOn: '2030-03-15' }),
      voucher('used', { redeemed: true }),
    ],
    '2030-03-15',
  );
  expect(active.map((v) => v.id)).toEqual(['today', 'later']);
  expect(done.map((v) => v.id)).toEqual(['used', 'expired']);
});

test('a day is written out without moving it', () => {
  expect(formatDay('2030-03-01')).toBe('Mar 1, 2030');
});

describe('the form', () => {
  const filled = {
    ...draftOf(undefined, '2030-03-15'),
    program: ' Sample Air ',
    description: 'Credit',
    expiresOn: '2030-09-01',
  };

  test('asks for who, what and the days', () => {
    expect(Object.keys(checkDraft(draftOf(undefined, '2030-03-15')))).toEqual([
      'program',
      'description',
      'expiresOn',
    ]);
    expect(checkDraft(filled)).toEqual({});
  });

  test('refuses a last day before the issue day, and a value that is not an amount', () => {
    expect(checkDraft({ ...filled, expiresOn: '2030-01-01', value: 'lots' })).toHaveProperty(
      'expiresOn',
    );
    expect(checkDraft({ ...filled, value: 'lots' })).toHaveProperty('value');
  });

  test('leaves empty fields and a value of 0 out', () => {
    expect(detailsOf({ ...filled, value: '0' })).toEqual({
      kind: 'free_night',
      program: 'Sample Air',
      description: 'Credit',
      issuedOn: '2030-03-15',
      expiresOn: '2030-09-01',
    });
    expect(detailsOf({ ...filled, value: '99.50' }).valueCents).toBe(9_950);
  });

  test('an edit names only what changed, and clears with null', () => {
    const opened = draftOf(voucher('v', { valueCents: 5_000, notes: 'Keep' }), '2030-03-15');
    expect(patchOf(opened, { ...opened, value: '', description: 'New' })).toEqual({
      description: 'New',
      valueCents: null,
    });
    expect(patchOf(opened, opened)).toEqual({});
  });
});
