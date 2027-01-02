// What the calendar feed and the weekly message both start from, worked out once a day for the whole household: the
// Worker has 10 ms for everything it does in a run.
import type { BenefitId, Catalog, HouseholdData, IsoDate } from '../domain/index.ts';
import { foldLedger, type LedgerFold } from '../ledger/fold.ts';
import { benefitStates, type BenefitState } from '../ledger/states.ts';
import { dateInZone } from '../periods/dates.ts';

/** The parts of the household that reminders read. */
export type ReminderData = Pick<
  HouseholdData,
  'settings' | 'members' | 'cards' | 'ledger' | 'vouchers'
>;

export interface Reminders {
  data: ReminderData;
  catalog: Pick<Catalog, 'cards'>;
  /** The day it is for the household. */
  today: IsoDate;
  /** Every benefit of every open card, today. */
  states: readonly BenefitState[];
  /** The same on another day, for some benefits. */
  statesOn(day: IsoDate, benefitIds: ReadonlySet<BenefitId>): BenefitState[];
}

export function readReminders(
  data: ReminderData,
  catalog: Pick<Catalog, 'cards'>,
  now: Date,
): Reminders {
  const today = dateInZone(now, data.settings.timezone);
  const ledger = withFewerClaims(foldLedger(data.ledger), catalog);
  const { cards } = data;
  return {
    data,
    catalog,
    today,
    states: benefitStates({ cards, catalog, ledger, today }),
    statesOn: (day, benefitIds) =>
      benefitStates({ cards, catalog: withOnly(catalog, benefitIds), ledger, today: day }),
  };
}

function withOnly(
  catalog: Pick<Catalog, 'cards'>,
  benefitIds: ReadonlySet<BenefitId>,
): Pick<Catalog, 'cards'> {
  const cards = Object.entries(catalog.cards).map(([id, template]) => [
    id,
    { ...template, benefits: template.benefits.filter((benefit) => benefitIds.has(benefit.id)) },
  ]);
  return { cards: Object.fromEntries(cards) as Catalog['cards'] };
}

/**
 * `benefitStates` searches the list of claims for every rolling and one-time benefit, and finds the others by their
 * period. So the list needs the claims of those benefits alone, and the search is most of its work.
 */
function withFewerClaims(ledger: LedgerFold, catalog: Pick<Catalog, 'cards'>): LedgerFold {
  const searched = new Set<string>();
  for (const { benefits } of Object.values(catalog.cards)) {
    for (const { id, frequency } of benefits) {
      if (frequency === 'multi_year' || frequency === 'one_time') searched.add(id);
    }
  }
  return { ...ledger, claims: ledger.claims.filter((claim) => searched.has(claim.benefitId)) };
}
