// When a benefit's current period is over, and whether the next one brings anything.
import type { IsoDate } from '../domain/index.ts';
import type { BenefitState } from '../ledger/states.ts';
import { valueInPeriod, versionOn } from '../periods/benefits.ts';
import { addDays } from '../periods/dates.ts';
import { periodOn } from '../periods/periods.ts';

/** `ends`: on its last day, with no fresh period the day after. `resets`: on the first day of a fresh one. */
export interface Turn {
  word: 'resets' | 'ends';
  date: IsoDate;
}

/** A month can be worth $0, and then its start is no news. */
function bringsSomething({ benefit, card, template }: BenefitState, resetsOn: IsoDate): boolean {
  const next = versionOn(template.benefits, benefit.id, resetsOn);
  if (!next) return false;
  if (!next.monthlyValueCents) return next.valueCents !== 0;
  return valueInPeriod(next, periodOn('monthly', resetsOn, card.renewalDate)) !== 0;
}

/** The end of the current period and the start of the next, oldest first. Usually one reset, and nothing else. */
export function turnsOf(state: BenefitState): Turn[] {
  const { lastDay, resetsOn } = state.period;
  const turns: Turn[] = [];
  // Only the benefit's own end cuts a period short, and a version like it may take over the next day.
  const cutShort = lastDay !== null && lastDay === state.benefit.effectiveTo;
  if (cutShort && (resetsOn === null || addDays(lastDay, 1) !== resetsOn)) {
    turns.push({ word: 'ends', date: lastDay });
  }
  if (resetsOn !== null && bringsSomething(state, resetsOn)) {
    turns.push({ word: 'resets', date: resetsOn });
  }
  return turns;
}
