// A made-up household's card, template and ledger events.
import type {
  BenefitDefinition,
  CardInstance,
  CardTemplate,
  ClaimEvent,
  VoidEvent,
} from '../../../src/shared/domain/index.ts';

export const benefit = (over: Partial<BenefitDefinition> = {}): BenefitDefinition => ({
  id: 'dining',
  name: 'Dining credit',
  category: 'dining',
  frequency: 'monthly',
  valueCents: 1_000,
  ...over,
});

export const template = (
  benefits: BenefitDefinition[],
  id: CardTemplate['id'] = 'bank/one',
): CardTemplate => ({
  id,
  name: 'Card One',
  issuerId: 'bank',
  issuerName: 'Bank',
  network: 'visa',
  isBusiness: false,
  countsToward524: true,
  annualFeeCents: 9_500,
  foreignTransactionFeePercent: 0,
  earningRates: [],
  benefits,
  protections: [],
  loyalty: [],
  perks: [],
  sources: [{ url: 'https://example.com/card', checkedOn: '2027-01-01' }],
});

export const catalogOf = (...templates: CardTemplate[]) => ({
  cards: Object.fromEntries(templates.map((t) => [t.id, t])),
});

export const card = (over: Partial<CardInstance> = {}): CardInstance => ({
  id: 'card-1',
  templateId: 'bank/one',
  label: 'Card 1',
  cardholderId: 'robin',
  carriedBy: ['robin'],
  isAuthorizedUser: false,
  openDate: '2024-05-15',
  renewalDate: '2024-05-15',
  status: 'open',
  ...over,
});

export const claim = (eventId: string, over: Partial<ClaimEvent> = {}): ClaimEvent => ({
  type: 'claim',
  eventId,
  cardInstanceId: 'card-1',
  benefitId: 'dining',
  periodKey: '2027-03',
  claimedOn: '2027-03-10',
  updatedBy: 'robin',
  updatedAt: '2027-03-10T18:00:00.000Z',
  amountCents: 400,
  status: 'claimed',
  ...over,
});

export const voidOf = (
  eventId: string,
  target: ClaimEvent | VoidEvent,
  over: Partial<VoidEvent> = {},
): VoidEvent => ({
  type: 'void',
  eventId,
  voidsEventId: target.eventId,
  cardInstanceId: target.cardInstanceId,
  benefitId: target.benefitId,
  periodKey: target.periodKey,
  claimedOn: target.claimedOn,
  updatedBy: 'robin',
  updatedAt: '2027-03-11T18:00:00.000Z',
  ...over,
});

/** Numbers from 0 up to 1, the same ones for the same seed (mulberry32). */
export function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

export function shuffled<T>(items: readonly T[], random: () => number): T[] {
  return items
    .map((item) => ({ item, at: random() }))
    .toSorted((a, b) => a.at - b.at)
    .map(({ item }) => item);
}
