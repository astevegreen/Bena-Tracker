// Questions about one card instance that several features ask.
import type {
  BenefitDefinition,
  CardInstance,
  CardTemplateId,
  HouseholdSettings,
  IsoDate,
  MemberId,
} from '../domain/index.ts';

/** The product the account was on `date`, across product changes. */
export function templateIdOn(card: CardInstance, date: IsoDate): CardTemplateId {
  const past = (card.previousTemplates ?? [])
    .filter((p) => date <= p.until)
    .toSorted((a, b) => (a.until < b.until ? -1 : 1));
  return past[0]?.templateId ?? card.templateId;
}

/** Who has their own copy of a benefit: one entry per person, or a single `undefined` when the card shares it. */
export function benefitHolders(
  benefit: Pick<BenefitDefinition, 'perCardholder'>,
  card: CardInstance,
): (MemberId | undefined)[] {
  if (!benefit.perCardholder) return [undefined];
  return [...new Set(card.perCardholderMemberIds ?? [card.cardholderId])];
}

export function isFeeWaived(
  card: CardInstance,
  settings: Pick<HouseholdSettings, 'feeWaived'>,
): boolean {
  return card.feeWaived ?? settings.feeWaived;
}
