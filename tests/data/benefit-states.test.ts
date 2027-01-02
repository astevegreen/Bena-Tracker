import { expect, test, vi } from 'vitest';
import { watchBenefitStates } from '../../src/data/benefit-states.ts';
import { createDemoRepository } from '../../src/data/demo/repository.ts';
import { memoryStore } from '../../src/data/demo/storage.ts';
import type { HouseholdRepository } from '../../src/data/repository.ts';
import type { BenefitState } from '../../src/shared/ledger/states.ts';
import type { Catalog } from '../../src/shared/domain/index.ts';
import { testCatalog } from '../app/session.tsx';
import { draft, fixtureHousehold, NOW, PLAIN_CARD, ROBIN, TODAY } from './fixture.ts';

const everyday = testCatalog.cards['example/everyday'];
const travel = testCatalog.cards['example/travel'];
if (!everyday || !travel) throw new Error('The test catalog has changed');
/** With a benefit whose last claim, in 2027, is older than the recent part of the ledger. */
const catalog: Catalog = {
  ...testCatalog,
  cards: {
    'example/everyday': everyday,
    'example/travel': {
      ...travel,
      benefits: [
        {
          id: 'entry-fee',
          name: 'Entry fee',
          category: 'travel',
          frequency: 'multi_year',
          everyYears: 4,
          valueCents: 1_000,
        },
      ],
    },
  },
};

const open = (): HouseholdRepository =>
  createDemoRepository({
    seed: () => ({ data: fixtureHousehold(), memberId: ROBIN, diningSearches: [] }),
    store: memoryStore(),
    now: () => new Date(NOW),
  });

function follow(repository: HouseholdRepository) {
  const seen: (readonly BenefitState[])[] = [];
  const onError = vi.fn();
  const stop = watchBenefitStates(repository, catalog, TODAY).watch((s) => seen.push(s), onError);
  const last = (benefitId: string) => seen.at(-1)?.find((s) => s.benefit.id === benefitId);
  return { seen, stop, last, onError };
}

test('it knows an old claim of a benefit that comes back only every few years', async () => {
  const { last } = follow(open());
  await vi.waitFor(() => expect(last('dining-credit')?.remainingCents).toBe(1_500));
  expect(last('entry-fee')).toMatchObject({ remainingCents: 0 });
});

test('it follows new claims and new cards, and stops when told', async () => {
  const repository = open();
  const { seen, last, stop } = follow(repository);
  await vi.waitFor(() => expect(last('dining-credit')).toBeDefined());
  await repository.ledger.append(draft({ amountCents: 1_500 })).saved;
  expect(last('dining-credit')?.remainingCents).toBe(0);
  await repository.cards.remove(PLAIN_CARD);
  expect(last('entry-fee')).toBeUndefined();
  stop();
  const before = seen.length;
  await repository.ledger.append(draft()).saved;
  expect(seen).toHaveLength(before);
});

test('the whole app shares one computation for a day', () => {
  const repository = open();
  const states = watchBenefitStates(repository, catalog, TODAY);
  expect(watchBenefitStates(repository, catalog, TODAY)).toBe(states);
  expect(watchBenefitStates(repository, catalog, '2030-03-16')).not.toBe(states);
  expect(watchBenefitStates(open(), catalog, TODAY)).not.toBe(states);
});

test('one source that fails ends the whole and reports it once', () => {
  const repository = open();
  const broken: HouseholdRepository = {
    ...repository,
    ledger: {
      ...repository.ledger,
      since: () => ({
        watch: (_value, error) => {
          error?.(new Error('denied'));
          return () => undefined;
        },
      }),
    },
  };
  const { seen, onError } = follow(broken);
  expect(seen).toEqual([]);
  expect(onError).toHaveBeenCalledExactlyOnceWith(new Error('denied'));
});
