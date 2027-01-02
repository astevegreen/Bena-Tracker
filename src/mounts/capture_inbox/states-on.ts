// What is left of one card's credits as of the day of a purchase. Periods and amounts come from the shared module.
// Not `watchBenefitStates` for another day: it keeps one day per household, and the widgets' day would be lost.
import { useMemo, useState } from 'react';
import { useCatalog, useRepository } from '../../data/hooks.ts';
import { useLive, type Live } from '../../data/live.ts';
import type { HouseholdRepository } from '../../data/repository.ts';
import type { Watchable } from '../../data/watchable.ts';
import { stateOnDay } from '../../ledger-ui/benefits.ts';
import { templateIdOn } from '../../shared/cards/instance.ts';
import type { CardInstance, Catalog, IsoDate, LedgerEvent } from '../../shared/domain/index.ts';
import { foldLedger } from '../../shared/ledger/fold.ts';
import { benefitStates, type BenefitState } from '../../shared/ledger/states.ts';

function statesOn(
  card: CardInstance,
  catalog: Catalog,
  day: IsoDate,
  events: readonly LedgerEvent[],
): BenefitState[] {
  return benefitStates({ cards: [card], catalog, ledger: foldLedger(events), today: day }).map(
    (state) =>
      // A claim on `day` can join a window that a later one opened.
      state.benefit.frequency === 'multi_year'
        ? (stateOnDay({ state, date: day, today: day, events, catalog }) ?? state)
        : state,
  );
}

/** All years of every credit the card had that day, so that the long-lived ones are right too. */
function watchStates(
  repository: HouseholdRepository,
  catalog: Catalog,
  card: CardInstance,
  day: IsoDate,
): Watchable<readonly BenefitState[]> {
  const benefits = catalog.cards[templateIdOn(card, day)]?.benefits ?? [];
  const ids = [...new Set(benefits.map((benefit) => benefit.id))];
  return {
    watch: (onValue, onError) => {
      const events = new Map<string, readonly LedgerEvent[]>();
      const send = () => {
        if (events.size === ids.length) {
          onValue(statesOn(card, catalog, day, [...events.values()].flat()));
        }
      };
      const stops = ids.map((id) =>
        repository.ledger.ofBenefit(card.id, id).watch((found) => {
          events.set(id, found);
          send();
        }, onError),
      );
      if (ids.length === 0) send();
      return () => {
        for (const stop of stops) stop();
      };
    },
  };
}

const NEVER: Watchable<never> = { watch: () => () => undefined };

/**
 * `null` card: nothing is asked, and it stays loading. When the card's record changes, the states it had stay until
 * the new ones are there, so that an open form outlives another person's change.
 */
export function useStatesOn(
  card: CardInstance | undefined,
  day: IsoDate,
): Live<readonly BenefitState[]> {
  const repository = useRepository();
  const catalog = useCatalog();
  const source = useMemo(
    () => (card ? watchStates(repository, catalog, card, day) : NEVER),
    [repository, catalog, card, day],
  );
  const live = useLive<readonly BenefitState[]>(source);
  const asked = `${card?.id} ${day}`;
  const [last, setLast] = useState({ asked, live });
  if (live.status === 'ready' && live !== last.live) setLast({ asked, live });
  return live.status === 'loading' && last.asked === asked && last.live.status === 'ready'
    ? last.live
    : live;
}
