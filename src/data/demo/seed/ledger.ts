// The demo household's claims: this period and the last one, in every state a claim can be in.
import type {
  CardInstance,
  Catalog,
  ClaimEvent,
  IsoDate,
  LedgerEvent,
  MemberId,
} from '../../../shared/domain/index.ts';
import { valueInPeriod, versionOn } from '../../../shared/periods/benefits.ts';
import { addDays } from '../../../shared/periods/dates.ts';
import { periodOn, rollingKey } from '../../../shared/periods/periods.ts';
import { AVERY, instantOn, JORDAN, lastPeriod, thisPeriod } from './dates.ts';

interface Use {
  card: string;
  benefit: string;
  /** Who logged it, and whose it is when the benefit is per person. */
  by: MemberId;
  /** `this` or `last` period; a number of days ago for a benefit that runs for years. */
  when: 'this' | 'last' | number;
  /** Part of the period's value. Absent: all of it. */
  share?: number;
  pending?: boolean;
  voided?: boolean;
}

const USES: Use[] = [
  // The premium card: monthly, quarterly, half-yearly, annual and multi-year credits.
  { card: 'demo-card-1', benefit: 'digital-entertainment-credit', by: AVERY, when: 'this' },
  { card: 'demo-card-1', benefit: 'digital-entertainment-credit', by: AVERY, when: 'last' },
  { card: 'demo-card-1', benefit: 'uber-cash', by: JORDAN, when: 'this', share: 0.6 },
  { card: 'demo-card-1', benefit: 'uber-cash', by: AVERY, when: 'last' },
  { card: 'demo-card-1', benefit: 'walmart-plus-credit', by: AVERY, when: 'this', pending: true },
  { card: 'demo-card-1', benefit: 'walmart-plus-credit', by: AVERY, when: 'last', voided: true },
  { card: 'demo-card-1', benefit: 'resy-credit', by: JORDAN, when: 'this', share: 0.42 },
  { card: 'demo-card-1', benefit: 'resy-credit', by: AVERY, when: 'last' },
  { card: 'demo-card-1', benefit: 'lululemon-credit', by: JORDAN, when: 'this', voided: true },
  { card: 'demo-card-1', benefit: 'lululemon-credit', by: JORDAN, when: 'last', pending: true },
  { card: 'demo-card-1', benefit: 'hotel-credit', by: AVERY, when: 'this' },
  { card: 'demo-card-1', benefit: 'hotel-credit', by: AVERY, when: 'last', share: 0.5 },
  { card: 'demo-card-1', benefit: 'airline-fee-credit', by: AVERY, when: 'this', share: 0.225 },
  { card: 'demo-card-1', benefit: 'airline-fee-credit', by: AVERY, when: 'last' },
  { card: 'demo-card-1', benefit: 'oura-credit', by: JORDAN, when: 'last' },
  { card: 'demo-card-1', benefit: 'global-entry-credit', by: AVERY, when: 400 },
  { card: 'demo-card-1', benefit: 'global-entry-credit', by: JORDAN, when: 30, share: 0.7 },
  // The mid-tier card: a cardmember-year credit among others.
  {
    card: 'demo-card-3',
    benefit: 'chase-travel-hotel-credit',
    by: AVERY,
    when: 'this',
    share: 0.6,
  },
  { card: 'demo-card-3', benefit: 'chase-travel-hotel-credit', by: AVERY, when: 'last' },
  { card: 'demo-card-3', benefit: 'doordash-monthly-promo', by: AVERY, when: 'this' },
  { card: 'demo-card-3', benefit: 'global-entry-credit', by: AVERY, when: 200 },
  // The no-fee card.
  { card: 'demo-card-2', benefit: 'doordash-quarterly-promo', by: JORDAN, when: 'this' },
];

/** The day, period key and value of a use, or `null` when the catalog no longer has the benefit on that day. */
function placed(use: Use, card: CardInstance, catalog: Catalog, today: IsoDate) {
  const benefits = catalog.cards[card.templateId]?.benefits ?? [];
  const current = versionOn(benefits, use.benefit, today);
  if (!current) return null;
  const { frequency } = current;
  let day: IsoDate;
  if (typeof use.when === 'number') day = addDays(today, -use.when);
  else if (frequency === 'multi_year' || frequency === 'one_time') return null;
  else {
    const pick = use.when === 'this' ? thisPeriod : lastPeriod;
    day = pick(frequency, today, 2, card.renewalDate);
  }
  const version = versionOn(benefits, use.benefit, day);
  if (!version || version.frequency === 'one_time') return null;
  const window =
    version.frequency === 'multi_year'
      ? { key: rollingKey(day), firstDay: day, lastDay: null, resetsOn: null }
      : periodOn(version.frequency, day, card.renewalDate);
  return {
    day,
    periodKey: window.key,
    valueCents: valueInPeriod(version, window) ?? 0,
    perCardholder: version.perCardholder === true,
  };
}

export function demoLedger(
  today: IsoDate,
  catalog: Catalog,
  cards: readonly CardInstance[],
): LedgerEvent[] {
  const events: LedgerEvent[] = [];
  USES.forEach((use, index) => {
    const card = cards.find((c) => c.id === use.card);
    const at = card && placed(use, card, catalog, today);
    if (!card || !at) return;
    const claim: ClaimEvent = {
      type: 'claim',
      eventId: `demo-event-${index + 1}`,
      cardInstanceId: card.id,
      benefitId: use.benefit,
      ...(at.perCardholder ? { memberId: use.by } : {}),
      periodKey: at.periodKey,
      claimedOn: at.day,
      amountCents: Math.round(at.valueCents * (use.share ?? 1)),
      status: use.pending ? 'pending' : 'claimed',
      updatedBy: use.by,
      updatedAt: instantOn(at.day),
    };
    events.push(claim);
    if (!use.voided) return;
    const { type: _, amountCents: _amount, status: _status, ...target } = claim;
    events.push({
      ...target,
      type: 'void',
      eventId: `${claim.eventId}-void`,
      voidsEventId: claim.eventId,
    });
  });
  return events;
}
