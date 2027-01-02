import type { Catalog, IsoDate, LedgerEvent } from '../shared/domain/index.ts';
import { foldLedger } from '../shared/ledger/fold.ts';
import { benefitStates, longLivedBenefits, type BenefitState } from '../shared/ledger/states.ts';
import { recentLedgerStart } from '../shared/periods/periods.ts';
import type { HouseholdRepository } from './repository.ts';
import type { Unsubscribe, Watchable } from './watchable.ts';

const cache = new WeakMap<
  HouseholdRepository,
  { catalog: Catalog; today: IsoDate; states: Watchable<readonly BenefitState[]> }
>();

/**
 * What is left of every benefit of every open card, recomputed after each change. One computation serves the whole
 * app: the same repository, catalog and day give the same object.
 */
export function watchBenefitStates(
  repository: HouseholdRepository,
  catalog: Catalog,
  today: IsoDate,
): Watchable<readonly BenefitState[]> {
  const known = cache.get(repository);
  if (known?.catalog === catalog && known.today === today) return known.states;
  const states: Watchable<readonly BenefitState[]> = {
    watch: (onValue, onError) => combine(repository, catalog, today, onValue, onError),
  };
  cache.set(repository, { catalog, today, states });
  return states;
}

function combine(
  repository: HouseholdRepository,
  catalog: Catalog,
  today: IsoDate,
  onValue: (states: readonly BenefitState[]) => void,
  onError: ((error: Error) => void) | undefined,
): Unsubscribe {
  let cards: Parameters<typeof benefitStates>[0]['cards'] | undefined;
  let recent: readonly LedgerEvent[] | undefined;
  /** Events of the benefits whose claims can be older than `recent` reaches. `undefined`: not loaded yet. */
  const older = new Map<
    string,
    { stop: Unsubscribe; events: readonly LedgerEvent[] | undefined }
  >();
  const stops: Unsubscribe[] = [];
  let ended = false;
  /** While this runs, parts arrive one by one; nothing is sent until it is done. */
  let busy = false;

  const end = () => {
    ended = true;
    for (const stop of stops) stop();
    for (const { stop } of older.values()) stop();
  };

  const fail = (error: Error) => {
    if (ended) return;
    end();
    onError?.(error);
  };

  const update = () => {
    if (ended || busy || !cards || !recent) return;
    const parts = [...older.values()].map((o) => o.events);
    if (parts.includes(undefined)) return;
    // An event can arrive twice, from both queries; the fold counts it once.
    const ledger = foldLedger([...recent, ...parts.flatMap((events) => events ?? [])]);
    onValue(benefitStates({ cards, catalog, ledger, today }));
  };

  const together = (change: () => void) => {
    const nested = busy;
    busy = true;
    change();
    busy = nested;
    update();
  };

  const followOlder = () => {
    const wanted = new Set<string>();
    for (const { cardInstanceId, benefitId } of longLivedBenefits(cards ?? [], catalog, today)) {
      const key = JSON.stringify([cardInstanceId, benefitId]);
      wanted.add(key);
      if (older.has(key)) continue;
      const entry: { stop: Unsubscribe; events: readonly LedgerEvent[] | undefined } = {
        stop: () => undefined,
        events: undefined,
      };
      older.set(key, entry);
      entry.stop = repository.ledger.ofBenefit(cardInstanceId, benefitId).watch((events) => {
        entry.events = events;
        update();
      }, fail);
      // It failed at once, before its stop function was known.
      if (ended) entry.stop();
    }
    for (const [key, { stop }] of older) {
      if (wanted.has(key)) continue;
      stop();
      older.delete(key);
    }
  };

  together(() => {
    stops.push(
      repository.cards.watch((value) => {
        together(() => {
          cards = value;
          followOlder();
        });
      }, fail),
      repository.ledger.since(recentLedgerStart(today)).watch((events) => {
        recent = events;
        update();
      }, fail),
    );
  });
  // A source may have failed before its stop function was known.
  if (ended) end();
  return end;
}
