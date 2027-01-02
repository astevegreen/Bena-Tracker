// Which credits the widget lists, and in what order. What is left and when a period ends come from the state.
import { canLog } from '../../ledger-ui/index.ts';
import type { IsoDate } from '../../shared/domain/index.ts';
import type { BenefitState } from '../../shared/ledger/states.ts';
import { addDays } from '../../shared/periods/dates.ts';

/**
 * How far ahead the list looks. It holds the whole of any month, so a monthly credit is listed from its first day,
 * and it brings a longer credit in six weeks before it resets. Much further, and the start of a quarter or a year
 * would fill the list with credits that have months to run.
 */
export const DAYS_AHEAD = 45;

/**
 * The credits with something left that reset, or end for good, within `DAYS_AHEAD` days, soonest first. On the same
 * day the larger credit comes first, then the order given. Logging part of one doesn't move it.
 */
export function soonest(states: readonly BenefitState[], today: IsoDate): BenefitState[] {
  const end = addDays(today, DAYS_AHEAD);
  return states
    .flatMap((state) => {
      const { lastDay } = state.period;
      return lastDay !== null && lastDay < end && canLog(state) ? [{ state, lastDay }] : [];
    })
    .toSorted(
      (a, b) =>
        a.lastDay.localeCompare(b.lastDay) || (b.state.valueCents ?? 0) - (a.state.valueCents ?? 0),
    )
    .map(({ state }) => state);
}
