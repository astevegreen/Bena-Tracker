// What each card earns on a purchase today: which of its rates apply, which need something from the member, and the
// switches (a rotating quarter, a spend cap) that change the answer.
import {
  BASE_CATEGORY,
  type CapPeriod,
  type CardInstance,
  type CardTemplate,
  type Catalog,
  type CategoryId,
  type CurrencyId,
  type EarningRate,
  type IsoDate,
  type PeriodKey,
  type SpendCap,
} from '../shared/domain/index.ts';
import { templateIdOn } from '../shared/cards/instance.ts';
import { periodOn, quarterKey } from '../shared/periods/periods.ts';
import { formatMoney } from '../ui/money-format.ts';
import { categoryName, either, inText } from './facts.ts';
import { isWithin, namesMerchant } from './matcher.ts';
import type { WhichCardContext } from './types.ts';

/** One of a card's rates that fits the purchase. */
export interface CardRate {
  rateId: string;
  currencyId: CurrencyId;
  multiplier: number;
  /** The card's rate for everything else. */
  base: boolean;
  /** Set when it is the merchant that earns it, not the purchase's category. */
  merchant?: string;
  /** Earns only when bought a certain way that the app can't know about, as this says. */
  condition?: string;
  cap?: { terms: SpendCap; periodKey: PeriodKey; reached: boolean };
  /** A rotating rate: what the quarter covers, and whether it counts yet. */
  rotating?: {
    quarter: PeriodKey;
    label: string;
    needsActivation: boolean;
    activated: boolean;
    url?: string;
  };
  note?: string;
}

interface Purchase {
  catalog: Catalog;
  today: IsoDate;
  phrase: string;
  /** The most likely category; `everything-else` when nothing matched. */
  categoryId: CategoryId;
}

export const purchaseOf = ({ query, catalog, today }: WhichCardContext): Purchase => ({
  catalog,
  today,
  phrase: query.phrase,
  categoryId: query.categoryIds[0] ?? BASE_CATEGORY,
});

const named = ({ catalog, phrase }: Purchase, merchants: readonly string[]) =>
  merchants.find((merchant) => namesMerchant(catalog, phrase, merchant));

const within = ({ catalog, categoryId }: Purchase, ids: readonly CategoryId[]) =>
  ids.some((id) => isWithin(catalog, categoryId, id));

function capState(
  card: CardInstance,
  rateId: string,
  terms: SpendCap | undefined,
  today: IsoDate,
): Pick<CardRate, 'cap'> {
  if (!terms) return {};
  const periodKey = periodOn(terms.period, today, card.renewalDate).key;
  return { cap: { terms, periodKey, reached: card.capReached?.[rateId]?.[periodKey] === true } };
}

/** A rate from the card's list, or `null` when it doesn't apply to this purchase today. */
function fixedRate(
  card: CardInstance,
  template: CardTemplate,
  rate: EarningRate,
  purchase: Purchase,
): CardRate | null {
  const { today } = purchase;
  if (rate.effectiveFrom !== undefined && today < rate.effectiveFrom) return null;
  if (rate.effectiveTo !== undefined && today > rate.effectiveTo) return null;
  const base = rate.categoryIds.includes(BASE_CATEGORY);
  const chosen = card.chosenCategories?.[rate.id] ?? [];
  const ids =
    rate.choice?.pickedBy === 'member'
      ? rate.categoryIds.filter((id) => chosen.includes(id))
      : rate.categoryIds;
  const merchant = rate.merchants && named(purchase, rate.merchants);
  if (rate.merchants) {
    if (merchant === undefined) return null;
  } else if (!base && !within(purchase, ids)) {
    return null;
  }
  const condition =
    rate.choice?.pickedBy === 'issuer'
      ? 'if it is your top category'
      : rate.channel === 'portal'
        ? `if booked through ${template.issuerName}`
        : undefined;
  const note = [rate.channel === 'direct' ? 'When bought directly' : undefined, rate.note]
    .filter(Boolean)
    .join('. ');
  return {
    rateId: rate.id,
    currencyId: rate.currencyId,
    multiplier: rate.multiplier,
    base,
    ...(merchant === undefined ? {} : { merchant }),
    ...(condition === undefined ? {} : { condition }),
    ...capState(card, rate.id, rate.cap, today),
    ...(note === '' ? {} : { note }),
  };
}

function rotatingRate(
  card: CardInstance,
  template: CardTemplate,
  purchase: Purchase,
): CardRate | null {
  const schedule = template.rotating;
  if (!schedule) return null;
  const { catalog, today } = purchase;
  const quarter = quarterKey(today);
  // What a member entered replaces the catalog's categories and merchants for that quarter.
  const entered = card.rotatingCategories?.[quarter];
  const announced = schedule.quarters[quarter];
  const ids = entered ?? announced?.categoryIds ?? [];
  const merchants = entered ? [] : (announced?.merchants ?? []);
  const category = within(purchase, ids);
  const merchant = category ? undefined : named(purchase, merchants);
  if (!category && merchant === undefined) return null;
  const label =
    (entered ? undefined : announced?.label) ??
    either(ids.map((id) => inText(categoryName(catalog, id))));
  return {
    rateId: schedule.id,
    currencyId: schedule.currencyId,
    multiplier: schedule.multiplier,
    base: false,
    ...(merchant === undefined ? {} : { merchant }),
    ...capState(card, schedule.id, schedule.cap, today),
    rotating: {
      quarter,
      label,
      needsActivation: schedule.activationRequired,
      activated: card.activatedQuarters?.[quarter] === true,
      ...(schedule.activationUrl === undefined ? {} : { url: schedule.activationUrl }),
    },
  };
}

/** The product a card is today, when the catalog has it. */
export function templateOf(
  card: CardInstance,
  catalog: Catalog,
  today: IsoDate,
): CardTemplate | undefined {
  return catalog.cards[templateIdOn(card, today)];
}

/** Every rate of the card that fits the purchase, whether or not it counts yet. */
export function ratesFor(card: CardInstance, purchase: Purchase): CardRate[] {
  const template = templateOf(card, purchase.catalog, purchase.today);
  if (!template) return [];
  const fixed = template.earningRates.flatMap(
    (rate) => fixedRate(card, template, rate, purchase) ?? [],
  );
  const rotating = rotatingRate(card, template, purchase);
  return rotating ? [...fixed, rotating] : fixed;
}

/** A rotating quarter that is switched on, or needs no switch. */
const isOn = ({ rotating }: CardRate) =>
  !rotating || !rotating.needsActivation || rotating.activated;

/**
 * What the card earns as things stand. A used-up category rate is skipped for its period; a used-up rate for
 * everything else goes on at the lower number.
 */
export function counting(rate: CardRate): CardRate | null {
  if (!isOn(rate)) return null;
  if (!rate.cap?.reached) return rate;
  return rate.base ? { ...rate, multiplier: rate.cap.terms.thenMultiplier } : null;
}

const CAP_PERIOD: Record<CapPeriod, string> = {
  monthly: 'a month',
  quarterly: 'a quarter',
  semi_annual: 'each half year',
  annual: 'a year',
  cardmember_year: 'a cardmember year',
};

export function capFact({ terms, reached }: NonNullable<CardRate['cap']>): string {
  const limit = `${formatMoney(terms.spendCents)} ${CAP_PERIOD[terms.period]}`;
  return reached
    ? `Cap of ${limit} reached: ${terms.thenMultiplier}x`
    : `Up to ${limit}, then ${terms.thenMultiplier}x`;
}

/** Something the member can mark that changes the answer. */
export interface RateSwitch {
  kind: 'activation' | 'cap';
  card: CardInstance;
  rateId: string;
  periodKey: PeriodKey;
  on: boolean;
  multiplier: number;
  currencyId: CurrencyId;
  /** What the rate covers, for a rotating one. */
  label?: string;
  /** Where the issuer switches it on. */
  url?: string;
}

/** The switches that bear on this purchase: quarters to switch on, and caps to mark as used up. */
export function rateSwitches(context: WhichCardContext): RateSwitch[] {
  const purchase = purchaseOf(context);
  return context.cards.flatMap((card) =>
    ratesFor(card, purchase).flatMap((rate) => {
      const { rateId, multiplier, currencyId, rotating, cap } = rate;
      const shared = { card, rateId, multiplier, currencyId };
      const switches: RateSwitch[] = [];
      if (rotating?.needsActivation) {
        switches.push({
          ...shared,
          kind: 'activation',
          periodKey: rotating.quarter,
          on: rotating.activated,
          label: rotating.label,
          ...(rotating.url === undefined ? {} : { url: rotating.url }),
        });
      }
      if (cap && isOn(rate)) {
        switches.push({ ...shared, kind: 'cap', periodKey: cap.periodKey, on: cap.reached });
      }
      return switches;
    }),
  );
}
