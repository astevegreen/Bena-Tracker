// The words for a credit: facts about what is used, what is left and when it starts again. Every screen that shows a
// credit uses these, so one credit never reads differently in two places.
import type { BenefitDefinition, Cents, IsoDate, PeriodKey } from '../shared/domain/index.ts';
import type { BenefitState } from '../shared/ledger/states.ts';
import { addDays } from '../shared/periods/dates.ts';
import { windowOfKey } from '../shared/periods/periods.ts';
import { formatMoney } from '../ui/index.ts';

const dayFormat = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', ...options });
const DAY = dayFormat({ month: 'short', day: 'numeric' });
const DAY_AND_YEAR = dayFormat({ month: 'short', day: 'numeric', year: 'numeric' });
const MONTH = dayFormat({ month: 'short' });
const MONTH_AND_YEAR = dayFormat({ month: 'long', year: 'numeric' });

const utc = (date: IsoDate) => new Date(`${date}T00:00:00Z`);

/** `Mar 31`, with the year when it isn't the year of `near`. Without `near`, always with the year. */
export function formatDay(date: IsoDate, near?: IsoDate): string {
  const sameYear = near !== undefined && near.slice(0, 4) === date.slice(0, 4);
  return (sameYear ? DAY : DAY_AND_YEAR).format(utc(date));
}

/** How much is used, pending or left: `$15 of $25 left`. */
export function amountText(state: BenefitState): string {
  const { status, valueCents, claimedCents, pendingCents, remainingCents } = state;
  if (valueCents === null) {
    return {
      locked: 'Locked',
      available: 'Available',
      partial: 'Partly used',
      pending: 'Pending',
      claimed: 'Used',
    }[status];
  }
  const pending = pendingCents > 0 ? `${formatMoney(pendingCents)} pending` : '';
  switch (status) {
    case 'locked':
      return `${formatMoney(valueCents)}, locked`;
    case 'available':
      return valueCents === 0 ? 'Nothing this time' : `${formatMoney(valueCents)} available`;
    case 'partial': {
      const left = `${formatMoney(remainingCents ?? 0)} of ${formatMoney(valueCents)} left`;
      return pending ? `${left} · ${pending}` : left;
    }
    case 'pending':
      return claimedCents > 0 ? `${formatMoney(claimedCents)} used · ${pending}` : pending;
    case 'claimed':
      return `${formatMoney(claimedCents)} used`;
  }
}

/** When it starts again, or ends: `Resets Apr 1`. */
export function resetText({ benefit, period }: Pick<BenefitState, 'benefit' | 'period'>): string {
  const { firstDay, lastDay, resetsOn } = period;
  const day = (date: IsoDate) => formatDay(date, firstDay);
  if (resetsOn === null) {
    return lastDay === null ? frequencyText(benefit) : `Ends ${day(lastDay)}`;
  }
  const atOnce = lastDay === null || addDays(lastDay, 1) === resetsOn;
  return atOnce ? `Resets ${day(resetsOn)}` : `Ends ${day(lastDay)}, back ${day(resetsOn)}`;
}

export function frequencyText({
  frequency,
  everyYears = 1,
}: Pick<BenefitDefinition, 'frequency' | 'everyYears'>): string {
  switch (frequency) {
    case 'monthly':
      return 'Every month';
    case 'quarterly':
      return 'Every quarter';
    case 'semi_annual':
      return 'Twice a year';
    case 'annual':
      return 'Every calendar year';
    case 'cardmember_year':
      return 'Every cardmember year';
    case 'multi_year':
      return everyYears === 1 ? 'Every year after use' : `Every ${everyYears} years after use`;
    case 'one_time':
      return 'One time';
  }
}

/** A period's name: `March 2030`, `Jan – Jun 2030`. `renewalDate` is the card's. */
export function periodText(key: PeriodKey, renewalDate: IsoDate): string {
  if (key.startsWith('MY')) return `From ${formatDay(key.slice(2))}`;
  const window = windowOfKey(key, renewalDate);
  if (!window?.lastDay) return 'One time';
  if (key.startsWith('CY')) return `Card year from ${formatDay(window.firstDay)}`;
  if (/^\d{4}$/.test(key)) return key;
  if (/^\d{4}-\d{2}$/.test(key)) return MONTH_AND_YEAR.format(utc(window.firstDay));
  const [first, last] = [window.firstDay, window.lastDay].map((day) => MONTH.format(utc(day)));
  return `${first} – ${last} ${key.slice(0, 4)}`;
}

/** What a spend threshold asks for, and how far it is. */
export function unlockText({
  neededCents,
  spentCents,
}: {
  neededCents: Cents;
  spentCents: Cents;
}): string {
  return `Unlocks at ${formatMoney(neededCents)} of spend · ${formatMoney(spentCents)} so far`;
}
