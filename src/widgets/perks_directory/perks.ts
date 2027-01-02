// What the household's open cards offer besides credits, as the catalog stands today.
import { benefitHolders, templateIdOn } from '../../shared/cards/instance.ts';
import { versionOn } from '../../shared/periods/benefits.ts';
import type {
  BenefitDefinition,
  CardInstance,
  CardPerk,
  CardTemplate,
  Catalog,
  EnrollmentInfo,
  IsoDate,
  MemberId,
} from '../../shared/domain/index.ts';
import { startsEveryWord } from './words.ts';

/** An open card together with the product it is today. */
export interface HeldCard {
  card: CardInstance;
  template: CardTemplate;
}

/** The open cards whose product the catalog knows. */
export function heldCards(
  catalog: Catalog,
  cards: readonly CardInstance[],
  today: IsoDate,
): HeldCard[] {
  return cards
    .flatMap((card) => {
      const template = catalog.cards[templateIdOn(card, today)];
      return card.status === 'open' && template ? [{ card, template }] : [];
    })
    .toSorted((a, b) => a.card.label.localeCompare(b.card.label));
}

export const PERK_KINDS: Record<CardPerk['kind'], string> = {
  lounge: 'Lounges',
  travel: 'Travel',
  lodging: 'Hotels',
  dining: 'Dining',
  shopping: 'Shopping',
  entertainment: 'Entertainment',
  other: 'Other',
};

export const KIND_ORDER = Object.keys(PERK_KINDS) as CardPerk['kind'][];

/** One card's copy of a perk. */
export interface PerkOnCard {
  held: HeldCard;
  perk: CardPerk;
  /** Whom it covers when each person has their own; empty when the card shares it. */
  covers: MemberId[];
}

/** One perk, shown once however many cards have it. */
export interface PerkEntry {
  key: string;
  kind: CardPerk['kind'];
  name: string;
  on: PerkOnCard[];
}

const people = (held: HeldCard, item: Pick<CardPerk, 'perCardholder'>): MemberId[] =>
  benefitHolders(item, held.card).filter((id) => id !== undefined);

/** The name most cards use, the first of them on a tie. */
function commonName(on: readonly PerkOnCard[]): string {
  const counts = new Map<string, number>();
  for (const { perk } of on) counts.set(perk.name, (counts.get(perk.name) ?? 0) + 1);
  return [...counts].toSorted((a, b) => b[1] - a[1])[0]?.[0] ?? '';
}

export function joinPerks(held: readonly HeldCard[]): PerkEntry[] {
  const byKey = new Map<string, PerkOnCard[]>();
  for (const one of held) {
    for (const perk of one.template.perks) {
      const key = `${perk.kind}:${perk.id}`;
      const list = byKey.get(key) ?? [];
      list.push({ held: one, perk, covers: perk.perCardholder ? people(one, perk) : [] });
      byKey.set(key, list);
    }
  }
  return [...byKey]
    .map(([key, on]) => ({
      key,
      kind: (on[0] as PerkOnCard).perk.kind,
      name: commonName(on),
      on,
    }))
    .toSorted((a, b) => a.name.localeCompare(b.name));
}

/** The cards that describe a perk in the same words, listed together. */
export function bySummary(entry: PerkEntry): { summary: string; on: PerkOnCard[] }[] {
  const groups = new Map<string, PerkOnCard[]>();
  for (const one of entry.on) {
    groups.set(one.perk.summary, [...(groups.get(one.perk.summary) ?? []), one]);
  }
  return [...groups].map(([summary, on]) => ({ summary, on }));
}

export interface PerkFilter {
  search: string;
  kind: CardPerk['kind'] | 'all';
  /** A card instance id, or `''` for every card. */
  cardId: string;
}

export const isFiltering = ({ search, kind, cardId }: PerkFilter): boolean =>
  search.trim() !== '' || kind !== 'all' || cardId !== '';

/** Every typed word must begin a word of the perk's name, summary or card. */
export function filterPerks(entries: readonly PerkEntry[], filter: PerkFilter): PerkEntry[] {
  return entries.flatMap((entry) => {
    if (filter.kind !== 'all' && entry.kind !== filter.kind) return [];
    const on = entry.on.filter((one) => !filter.cardId || one.held.card.id === filter.cardId);
    if (on.length === 0) return [];
    const text = [
      entry.name,
      PERK_KINDS[entry.kind],
      entry.kind === 'lounge' ? 'lounge' : '',
      ...on.flatMap(({ perk, held }) => [
        perk.name,
        perk.summary,
        held.card.label,
        held.template.name,
        held.template.issuerName,
      ]),
    ].join(' ');
    return startsEveryWord(filter.search, text) ? [{ ...entry, on }] : [];
  });
}

/** Something on a card that has to be signed up for before it works. */
export interface SignUp {
  kind: 'perk' | 'benefit';
  targetId: string;
  name: string;
  held: HeldCard;
  info: EnrollmentInfo;
  /** Who would sign up: everyone with their own copy, else the cardholder. */
  members: MemberId[];
}

function signUp(
  held: HeldCard,
  kind: SignUp['kind'],
  item: CardPerk | BenefitDefinition,
): SignUp[] {
  if (!item.enrollment?.required) return [];
  const members = item.perCardholder ? people(held, item) : [held.card.cardholderId];
  return [{ kind, targetId: item.id, name: item.name, held, info: item.enrollment, members }];
}

export const perkSignUp = (one: PerkOnCard): SignUp | undefined =>
  signUp(one.held, 'perk', one.perk)[0];

/** The credits that need a sign-up, as their version on `today` says. */
export function benefitSignUps(held: readonly HeldCard[], today: IsoDate): SignUp[] {
  return held.flatMap((one) => {
    const ids = new Set(one.template.benefits.map((benefit) => benefit.id));
    return [...ids].flatMap((id) => {
      const benefit = versionOn(one.template.benefits, id, today);
      return benefit ? signUp(one, 'benefit', benefit) : [];
    });
  });
}
