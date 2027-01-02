// Questions about a benefit's state that the shared modules don't answer by themselves. The periods and what is left
// still come from there.
import { useMemo } from 'react';
import { useCards, useCatalog, useRepository, useToday } from '../data/hooks.ts';
import { useLive, type Live } from '../data/live.ts';
import { templateIdOn } from '../shared/cards/instance.ts';
import type {
  BenefitDefinition,
  BenefitId,
  CardInstance,
  Catalog,
  ClaimEvent,
  EventId,
  IsoDate,
  LedgerEvent,
} from '../shared/domain/index.ts';
import { foldLedger } from '../shared/ledger/fold.ts';
import { benefitStates, type BenefitState } from '../shared/ledger/states.ts';
import { versionOn } from '../shared/periods/benefits.ts';
import { rollingKey } from '../shared/periods/periods.ts';

type Whose = Pick<BenefitState, 'card' | 'benefit' | 'memberId'>;

/** One name for a benefit, card and person. Unlike `BenefitState.key` it stays the same in the next period. */
export const benefitKey = ({ card, benefit, memberId }: Whose): string =>
  JSON.stringify([card.id, benefit.id, memberId ?? null]);

/** Whether something is left to log in the current period. A locked credit can't be used yet. */
export function canLog(state: BenefitState): boolean {
  if (state.status === 'locked') return false;
  return state.remainingCents === null ? state.claims.length === 0 : state.remainingCents > 0;
}

/** Every event of the benefit on its card, all years. */
export function useBenefitEvents({ card, benefit }: Whose): Live<readonly LedgerEvent[]> {
  const { ledger } = useRepository();
  const source = useMemo(
    () => ledger.ofBenefit(card.id, benefit.id),
    [ledger, card.id, benefit.id],
  );
  return useLive(source);
}

export const isInPeriod = ({ period }: BenefitState, date: IsoDate): boolean =>
  period.firstDay <= date && (period.lastDay === null || date <= period.lastDay);

/**
 * The benefit in the period that holds `date`, as if the claim `without` had never been logged. `null`: the card
 * didn't have the benefit then.
 */
export function stateOnDay(input: {
  /** As it is today. */
  state: BenefitState;
  date: IsoDate;
  today: IsoDate;
  events: readonly LedgerEvent[];
  catalog: Pick<Catalog, 'cards'>;
  without?: EventId | undefined;
}): BenefitState | null {
  const { state, date, today, events, catalog, without } = input;
  const others = events.filter((event) => event.eventId !== without);
  const stateWith = (ledger: readonly LedgerEvent[]) =>
    benefitStates({
      cards: [state.card],
      catalog,
      ledger: foldLedger(ledger),
      // The current period is judged by today, whichever of its days the claim is for.
      today: isInPeriod(state, date) ? today : date,
    }).find((other) => benefitKey(other) === benefitKey(state)) ?? null;

  const found = stateWith(others);
  if (found?.benefit.frequency !== 'multi_year') return found;
  // A claim on `date` opens a window of its own, or stretches one, and claims of later days then fall in it. So look
  // at the window as an empty claim on that day would make it.
  const empty: ClaimEvent = {
    type: 'claim',
    eventId: '',
    cardInstanceId: state.card.id,
    benefitId: state.benefit.id,
    ...(state.memberId !== undefined && { memberId: state.memberId }),
    periodKey: rollingKey(date),
    claimedOn: date,
    amountCents: 0,
    status: 'claimed',
    updatedBy: '',
    updatedAt: '',
  };
  const joined = stateWith([...others, empty]);
  const claims = joined?.claims.filter((claim) => claim !== empty) ?? [];
  return joined && claims.length > found.claims.length ? { ...joined, claims } : found;
}

/** A benefit that an open card will have, and doesn't have today. */
export interface UpcomingBenefit {
  card: CardInstance;
  /** The version that starts. */
  benefit: BenefitDefinition;
  startsOn: IsoDate;
}

export function upcomingBenefits(
  cards: readonly CardInstance[],
  catalog: Pick<Catalog, 'cards'>,
  today: IsoDate,
): UpcomingBenefit[] {
  return cards.flatMap((card) => {
    const all =
      (card.status === 'open' && catalog.cards[templateIdOn(card, today)]?.benefits) || [];
    const first = new Map<BenefitId, UpcomingBenefit>();
    for (const benefit of all) {
      const startsOn = benefit.effectiveFrom;
      if (startsOn === undefined || startsOn <= today || versionOn(all, benefit.id, today))
        continue;
      const known = first.get(benefit.id);
      if (!known || startsOn < known.startsOn) first.set(benefit.id, { card, benefit, startsOn });
    }
    return [...first.values()];
  });
}

/** Benefits with a start day ahead. `useBenefitStates` has only the ones in force. */
export function useUpcomingBenefits(): readonly UpcomingBenefit[] {
  const cards = useCards().value;
  const catalog = useCatalog();
  const today = useToday().value;
  return useMemo(
    () => (cards && today ? upcomingBenefits(cards, catalog, today) : []),
    [cards, catalog, today],
  );
}
