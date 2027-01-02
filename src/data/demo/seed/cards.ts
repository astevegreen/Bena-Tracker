// The demo household's cards: five accounts over the three example templates.
import type { CardInstance, Catalog, IsoDate, SpendCounter } from '../../../shared/domain/index.ts';
import { addDays, addMonths, addYears } from '../../../shared/periods/dates.ts';
import { periodOn, quarterKey } from '../../../shared/periods/periods.ts';
import { AVERY, instantOn, JORDAN, thisPeriod } from './dates.ts';

const PLATINUM = 'amex/platinum';
const FLEX = 'chase/freedom-flex';
const PREFERRED = 'chase/sapphire-preferred';

/** A counter set from a statement of `asOf`. */
const fromStatement = (cents: number, asOf: IsoDate): SpendCounter => ({
  cents,
  asOf,
  setAt: instantOn(asOf),
});

const opened = (openDate: IsoDate) => ({ openDate, renewalDate: addYears(openDate, 1) });

export function demoCards(today: IsoDate, catalog: Catalog): CardInstance[] {
  const quarter = quarterKey(today);
  const lastQuarter = quarterKey(addDays(periodOn('quarterly', today, today).firstDay, -1));
  const rotating = catalog.cards[FLEX]?.rotating;
  const rotatingId = rotating?.id ?? 'quarterly';

  const platinum = opened(addMonths(today, -40));
  const newFlex = opened(addDays(today, -50));
  const preferred = opened(addMonths(today, -15));
  const yearKey = periodOn('annual', today, platinum.renewalDate).key;
  const cardYearKey = periodOn('cardmember_year', today, platinum.renewalDate).key;

  return [
    {
      id: 'demo-card-1',
      templateId: PLATINUM,
      label: 'AMEX 1',
      cardholderId: AVERY,
      carriedBy: [AVERY, JORDAN],
      perCardholderMemberIds: [AVERY, JORDAN],
      isAuthorizedUser: false,
      ...platinum,
      status: 'open',
      spendByPeriod: {
        [yearKey]: fromStatement(1_842_000, thisPeriod('annual', today, 5)),
        [cardYearKey]: { cents: 2_310_000 },
      },
    },
    {
      id: 'demo-card-2',
      templateId: FLEX,
      label: 'CHASE 1',
      cardholderId: JORDAN,
      carriedBy: [JORDAN],
      isAuthorizedUser: false,
      ...newFlex,
      status: 'open',
      signupBonus: {
        targetCents: 50_000,
        spend: fromStatement(31_500, addDays(today, -4)),
        deadline: addMonths(newFlex.openDate, 3),
        completed: false,
        reward: '$200 cash back',
      },
      activatedQuarters: { [quarter]: true },
      // A quarter the catalog doesn't have yet is one a member typed in.
      ...(rotating?.quarters[quarter]
        ? {}
        : { rotatingCategories: { [quarter]: ['gas', 'dining'] } }),
    },
    {
      id: 'demo-card-3',
      templateId: PREFERRED,
      label: 'CHASE 2',
      cardholderId: AVERY,
      carriedBy: [AVERY],
      isAuthorizedUser: false,
      ...preferred,
      feeWaived: true,
      status: 'open',
      signupBonus: {
        targetCents: 500_000,
        spend: { cents: 523_400 },
        deadline: addMonths(preferred.openDate, 3),
        completed: true,
        reward: '75,000 points',
      },
    },
    {
      id: 'demo-card-4',
      templateId: FLEX,
      label: 'CHASE 3',
      cardholderId: JORDAN,
      carriedBy: [],
      isAuthorizedUser: true,
      ...opened(addMonths(today, -26)),
      status: 'open',
      activatedQuarters: { [lastQuarter]: true, [quarter]: false },
      capReached: { [rotatingId]: { [lastQuarter]: true } },
      notes: 'Stays in the kitchen drawer.',
    },
    {
      id: 'demo-card-5',
      templateId: PREFERRED,
      label: 'CHASE 4',
      cardholderId: JORDAN,
      carriedBy: [],
      isAuthorizedUser: false,
      ...opened(addMonths(today, -30)),
      status: 'closed',
      closedOn: addDays(today, -120),
    },
  ];
}
