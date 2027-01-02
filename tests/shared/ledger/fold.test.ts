import { describe, expect, test } from 'vitest';
import type { ClaimEvent, LedgerEvent } from '../../../src/shared/domain/index.ts';
import { claimGroupKey, foldLedger } from '../../../src/shared/ledger/fold.ts';
import { claim, seeded, shuffled, voidOf } from './fixtures.ts';

const ids = (claims: readonly ClaimEvent[]) => claims.map((c) => c.eventId);

/** The fold as plain data, entry order included. */
const plain = (events: Iterable<LedgerEvent>) => {
  const { claims, voidedIds, groups } = foldLedger(events);
  return { claims, voidedIds: [...voidedIds], groups: [...groups] };
};

describe('claimGroupKey', () => {
  const target = { cardInstanceId: 'a', benefitId: 'b', periodKey: '2027' };

  test('ignores everything but the four fields', () => {
    expect(claimGroupKey(claim('x'))).toBe(claimGroupKey(claim('y', { amountCents: 1 })));
  });

  test('tells apart targets that differ in one field, or whose ids run together', () => {
    const targets = [
      target,
      { ...target, cardInstanceId: 'a2' },
      { ...target, benefitId: 'b2' },
      { ...target, periodKey: '2028' },
      { ...target, memberId: 'robin' },
      { ...target, memberId: 'sasha' },
      { ...target, memberId: 'null' },
      { ...target, cardInstanceId: 'a|b', benefitId: 'c' },
      { ...target, cardInstanceId: 'a', benefitId: 'b|c' },
      { ...target, cardInstanceId: 'a","b', benefitId: 'c' },
      { ...target, cardInstanceId: 'a', benefitId: 'b","c' },
    ];
    expect(new Set(targets.map(claimGroupKey)).size).toBe(targets.length);
  });
});

test('an empty ledger', () => {
  expect(plain([])).toEqual({ claims: [], voidedIds: [], groups: [] });
});

test('posted and pending amounts add up separately, over the value too', () => {
  const events = [
    claim('a', { amountCents: 700 }),
    claim('b', { amountCents: 900 }),
    claim('c', { amountCents: 250, status: 'pending' }),
  ];
  const { groups } = foldLedger(events);
  const key = claimGroupKey(claim('a'));
  expect([...groups.keys()]).toEqual([key]);
  expect(groups.get(key)).toEqual({
    key,
    cardInstanceId: 'card-1',
    benefitId: 'dining',
    periodKey: '2027-03',
    claimedCents: 1_600,
    pendingCents: 250,
    claims: events,
  });
});

test('each person, period, benefit and card is a group of its own', () => {
  const { groups } = foldLedger([
    claim('a'),
    claim('b', { memberId: 'robin' }),
    claim('c', { memberId: 'sasha' }),
    claim('d', { periodKey: '2027-04' }),
    claim('e', { benefitId: 'hotel' }),
    claim('f', { cardInstanceId: 'card-2' }),
    claim('g', { memberId: 'sasha' }),
  ]);
  expect([...groups.values()].map((g) => [g.memberId, ids(g.claims)])).toEqual([
    [undefined, ['a']],
    ['robin', ['b']],
    ['sasha', ['c', 'g']],
    [undefined, ['d']],
    [undefined, ['e']],
    [undefined, ['f']],
  ]);
  expect('memberId' in (groups.get(claimGroupKey(claim('a'))) ?? {})).toBe(false);
});

test('oldest first: by day, then time written, then id', () => {
  const sorted = [
    claim('z', { claimedOn: '2027-03-01', updatedAt: '2027-03-20T00:00:00.000Z' }),
    claim('y', { claimedOn: '2027-03-02', updatedAt: '2027-03-02T08:00:00.000Z' }),
    claim('a', { claimedOn: '2027-03-02', updatedAt: '2027-03-02T09:00:00.000Z' }),
    claim('b', { claimedOn: '2027-03-02', updatedAt: '2027-03-02T09:00:00.000Z' }),
  ];
  expect(ids(foldLedger(sorted.toReversed()).claims)).toEqual(['z', 'y', 'a', 'b']);
});

describe('voids', () => {
  const a = claim('a');
  const undoA = voidOf('undo-a', a);

  test.each<[string, LedgerEvent[], string[], string[]]>([
    ['after the claim', [a, undoA], [], ['a']],
    ['before the claim', [undoA, a], [], ['a']],
    ['twice', [a, undoA, voidOf('undo-a2', a)], [], ['a']],
    ['a void of a void leaves the claim undone', [a, undoA, voidOf('redo', undoA)], [], ['a']],
    ['a void of itself', [a, voidOf('loop', claim('loop'))], ['a'], []],
    ['a void of an unknown id', [a, voidOf('undo-b', claim('b'))], ['a'], []],
    ['only the claim it names', [a, undoA, claim('b')], ['b'], ['a']],
  ])('%s', (_name, events, live, voided) => {
    const fold = foldLedger(events);
    expect(ids(fold.claims)).toEqual(live);
    expect([...fold.voidedIds]).toEqual(voided);
    expect([...fold.groups.values()].flatMap((g) => ids(g.claims))).toEqual(live);
  });

  test('a claim logged again after its void counts', () => {
    const again = claim('a2');
    expect(ids(foldLedger([a, undoA, again]).claims)).toEqual(['a2']);
  });
});

describe('duplicates', () => {
  test('the same event counts once, whatever the order of its keys', () => {
    const a = claim('a', { spend: { cents: 1, signupBonus: false, periodKeys: ['2027'] } });
    const reordered = Object.fromEntries(Object.entries(a).toReversed()) as unknown as ClaimEvent;
    const { claims } = foldLedger([a, a, reordered, { ...a }]);
    expect(claims).toEqual([a]);
  });

  test('of two that differ, every order picks the same one', () => {
    // `amountCents` sorts first among the keys, and its text decides: "400" comes before "50".
    const low = claim('a', { amountCents: 50 });
    const high = claim('a', { amountCents: 400 });
    expect(foldLedger([low, high]).claims).toEqual([high]);
    expect(foldLedger([high, low]).claims).toEqual([high]);
  });

  test('nested values and lists are compared too', () => {
    const spend = (periodKeys: string[]) =>
      claim('a', { spend: { cents: 1, signupBonus: false, periodKeys } });
    const first = spend(['2027', 'CY2026']);
    const second = spend(['CY2026', '2027']);
    expect(foldLedger([second, first]).claims).toEqual([first]);
    expect(foldLedger([first, second]).claims).toEqual([first]);
  });

  test('a claim and a void under one id', () => {
    const a = claim('a');
    const clash = voidOf('b', a);
    const b = claim('b');
    // The claim wins (it has `amountCents`), so nothing voids `a`.
    expect(ids(foldLedger([a, clash, b]).claims)).toEqual(['a', 'b']);
    expect(ids(foldLedger([b, clash, a]).claims)).toEqual(['a', 'b']);
  });
});

test('any order and any repeats give the same answer', () => {
  const random = seeded(7);
  const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)] as T;
  const claims = Array.from({ length: 40 }, (_, i) =>
    claim(`e${i}`, {
      cardInstanceId: pick(['card-1', 'card-2']),
      benefitId: pick(['dining', 'hotel']),
      periodKey: pick(['2027-03', '2027-04']),
      claimedOn: pick(['2027-03-10', '2027-03-11', '2027-04-02']),
      amountCents: pick([0, 100, 333]),
      status: pick(['claimed', 'pending']),
      ...(random() < 0.5 ? { memberId: pick(['robin', 'sasha']) } : {}),
    }),
  );
  const undone = claims.filter((_, i) => i % 5 === 0);
  const voids = undone.map((c, i) => voidOf(`v${i}`, c));
  const conflicts = claims
    .filter((_, i) => i % 7 === 0)
    .map((c) => ({ ...c, notes: 'another version', amountCents: 777 }));
  const events: LedgerEvent[] = [...claims, ...voids, ...conflicts];
  const expected = plain(events);
  expect(expected.voidedIds).toHaveLength(undone.length);
  for (let round = 0; round < 200; round += 1) {
    const repeats = events.filter(() => random() < 0.3);
    expect(plain(shuffled([...events, ...repeats], random))).toEqual(expected);
  }
});

test('leaves its input alone', () => {
  const events = [claim('b'), claim('a')];
  const before = structuredClone(events);
  foldLedger(events);
  expect(events).toEqual(before);
});
