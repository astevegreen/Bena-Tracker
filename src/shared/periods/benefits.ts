// Which version of a benefit applies, and what it is worth in a period.
import type { BenefitDefinition, BenefitId, Cents, IsoDate } from '../domain/index.ts';
import type { PeriodWindow } from './periods.ts';

const todo = (): never => {
  throw new Error('not written yet');
};

/** The version of `benefitId` in force on `date`, or `null`. */
export function versionOn(
  _benefits: readonly BenefitDefinition[],
  _benefitId: BenefitId,
  _date: IsoDate,
): BenefitDefinition | null {
  return todo();
}

/**
 * The version a whole period is judged by, so a change in the middle of a year never rewrites a past one: for the
 * period that holds `today`, the version in force today; for any other, the one in force on its last day, or else
 * the latest version that overlaps it.
 */
export function versionForPeriod(
  _benefits: readonly BenefitDefinition[],
  _benefitId: BenefitId,
  _period: PeriodWindow,
  _today: IsoDate,
): BenefitDefinition | null {
  return todo();
}

/** The face value of `period`: the month's own value where there is one. `null`: no dollar value. */
export function valueInPeriod(_benefit: BenefitDefinition, _period: PeriodWindow): Cents | null {
  return todo();
}
