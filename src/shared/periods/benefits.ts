// Which version of a benefit applies, and what it is worth in a period.
import type {
  BenefitDefinition,
  BenefitId,
  Cents,
  Frequency,
  IsoDate,
  MonthNumber,
  PeriodKey,
} from '../domain/index.ts';
import { ONE_TIME_KEY, type PeriodWindow } from './periods.ts';

/** Whether a version applies on some day from `firstDay` to `lastDay`. */
function overlaps(version: BenefitDefinition, firstDay: IsoDate, lastDay: IsoDate | null): boolean {
  const startsInTime =
    version.effectiveFrom === undefined || lastDay === null || version.effectiveFrom <= lastDay;
  return startsInTime && (version.effectiveTo === undefined || version.effectiveTo >= firstDay);
}

/** The version of `benefitId` in force on `date`, or `null`. */
export function versionOn(
  benefits: readonly BenefitDefinition[],
  benefitId: BenefitId,
  date: IsoDate,
): BenefitDefinition | null {
  return benefits.find((b) => b.id === benefitId && overlaps(b, date, date)) ?? null;
}

/** Whether a benefit with this frequency counts in the period that `key` names. */
function countsIn(frequency: Frequency, key: PeriodKey): boolean {
  switch (frequency) {
    case 'monthly':
      return /^\d{4}-\d{2}$/.test(key);
    case 'quarterly':
      return /^\d{4}-Q/.test(key);
    case 'semi_annual':
      return /^\d{4}-H/.test(key);
    case 'annual':
      return /^\d{4}$/.test(key);
    case 'cardmember_year':
      return key.startsWith('CY');
    case 'multi_year':
      return key.startsWith('MY');
    case 'one_time':
      return key === ONE_TIME_KEY;
  }
}

/**
 * The version a whole period is judged by, so a change in the middle of a year never rewrites a past one: the
 * latest that applied in the period and, for the period that holds `today`, has started. It counts in periods of
 * this kind: when an annual credit became a monthly one, its year is still judged by the annual version. A benefit
 * that has ended keeps its version for the period it ended in, so look at `effectiveTo` before offering it.
 */
export function versionForPeriod(
  benefits: readonly BenefitDefinition[],
  benefitId: BenefitId,
  period: PeriodWindow,
  today: IsoDate,
): BenefitDefinition | null {
  const { key, firstDay, lastDay } = period;
  const holdsToday = firstDay <= today && (lastDay === null || today <= lastDay);
  const until = holdsToday ? today : lastDay;
  const candidates = benefits
    .filter((b) => b.id === benefitId && countsIn(b.frequency, key) && overlaps(b, firstDay, until))
    .toSorted((a, b) => ((a.effectiveFrom ?? '') < (b.effectiveFrom ?? '') ? 1 : -1));
  return candidates[0] ?? null;
}

/** The face value of `period`: the month's own value where there is one. `null`: no dollar value. */
export function valueInPeriod(benefit: BenefitDefinition, period: PeriodWindow): Cents | null {
  if (benefit.frequency !== 'monthly') return benefit.valueCents;
  const month = String(Number(period.firstDay.slice(5, 7))) as MonthNumber;
  return benefit.monthlyValueCents?.[month] ?? benefit.valueCents;
}
