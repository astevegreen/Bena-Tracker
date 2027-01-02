// From what a member typed, or the chip they tapped, to categories, merchants and perks. Pure and offline: the
// words come from the catalog, the household's offers and the phrases it has saved.
import {
  normalizePhrase,
  type CardPerk,
  type CardTemplateId,
  type Catalog,
  type CategoryId,
  type Cents,
  type LearnedAlias,
  type TargetedOffer,
} from '../shared/domain/index.ts';
import { parseMoney } from '../ui/money-format.ts';
import { spansOf, startsName, words, type Span } from './terms.ts';

export interface PerkMatch {
  templateId: CardTemplateId;
  perk: CardPerk;
}

export interface Match {
  /** The phrase without its amount. */
  phrase: string;
  /** A dollar amount in the phrase, such as `$40 dinner`. */
  amountCents?: Cents;
  /** Most likely first, without the broader categories that a matched one belongs to. */
  categoryIds: CategoryId[];
  /** Merchants the phrase names, as the catalog or an offer writes them. */
  merchants: string[];
  perks: PerkMatch[];
  /** Set when a saved phrase decided the categories. */
  alias?: LearnedAlias;
}

export interface MatchSources {
  catalog: Catalog;
  aliases?: readonly LearnedAlias[];
  offers?: readonly TargetedOffer[];
}

interface Term {
  words: string[];
  categoryIds: readonly CategoryId[];
  /** The merchant's name; a category's keyword has none. */
  merchant?: string;
}

interface Index {
  terms: Term[];
  /** Every word of every term: a typed word that is one of them is finished, not half-typed. */
  vocabulary: Set<string>;
  /** Every merchant's whole name: a phrase that is one of them means no longer name. */
  names: Set<string>;
}

const indexes = new WeakMap<Catalog, Index>();

function addTerm(index: Index, name: string, term: Omit<Term, 'words'>): void {
  const parts = words(name);
  if (parts.length === 0) return;
  for (const word of parts) index.vocabulary.add(word);
  if (term.merchant !== undefined) index.names.add(parts.join(' '));
  index.terms.push({ words: parts, ...term });
}

/** Built once per catalog. */
function indexOf(catalog: Catalog): Index {
  const known = indexes.get(catalog);
  if (known) return known;
  const index: Index = { terms: [], vocabulary: new Set(), names: new Set() };
  for (const { id, name, keywords } of Object.values(catalog.categories)) {
    for (const keyword of [name, ...keywords]) addTerm(index, keyword, { categoryIds: [id] });
  }
  const merchant = (name: string, categoryIds: readonly CategoryId[]) => {
    addTerm(index, name, { merchant: name, categoryIds });
  };
  for (const card of Object.values(catalog.cards)) {
    for (const benefit of card.benefits) {
      for (const name of benefit.merchants ?? []) merchant(name, benefit.spendCategoryIds ?? []);
    }
    for (const rate of card.earningRates) {
      for (const name of rate.merchants ?? []) merchant(name, rate.categoryIds);
    }
    // A quarter's merchants say nothing about their category: the quarter has several.
    for (const quarter of Object.values(card.rotating?.quarters ?? {})) {
      for (const name of quarter.merchants ?? []) merchant(name, []);
    }
  }
  indexes.set(catalog, index);
  return index;
}

/** Whether the last word may still be half-typed. */
const isTyping = (index: Index, phrase: readonly string[]) => {
  const last = phrase.at(-1);
  return last !== undefined && !index.vocabulary.has(last);
};

/**
 * Where the phrase names a merchant: by its whole name, by the word being typed, or by the name's first words when
 * they are not themselves a merchant (`united` for `United Airlines`, but `uber` is not `Uber Eats`).
 */
function nameSpans(
  index: Index,
  typed: readonly string[],
  name: readonly string[],
  typing: boolean,
): Span[] {
  const spans = spansOf(typed, name, typing);
  if (spans.length > 0 || index.names.has(typed.join(' ')) || !startsName(typed, name)) {
    return spans;
  }
  return [{ first: 0, end: typed.length, partial: true }];
}

/** Whether the phrase names `merchant`, as `matchPhrase` would find it. */
export function namesMerchant(catalog: Catalog, phrase: string, merchant: string): boolean {
  const index = indexOf(catalog);
  const typed = words(phrase);
  return nameSpans(index, typed, words(merchant), isTyping(index, typed)).length > 0;
}

/** Whether `category` is `id` or a kind of it: `flights` is within `travel`. */
export function isWithin(
  catalog: Pick<Catalog, 'categories'>,
  category: CategoryId,
  id: CategoryId,
): boolean {
  const seen = new Set<CategoryId>();
  for (
    let next: CategoryId | undefined = category;
    next !== undefined && !seen.has(next);
    next = catalog.categories[next]?.parentId
  ) {
    if (next === id) return true;
    seen.add(next);
  }
  return false;
}

/** Drops the categories that another one in the list is a kind of. */
function narrowest(catalog: Catalog, ids: readonly CategoryId[]): CategoryId[] {
  const unique = [...new Set(ids)];
  return unique.filter(
    (id) => !unique.some((other) => other !== id && isWithin(catalog, other, id)),
  );
}

const AMOUNT = /(?:^|\s)\$\s?(\d[\d,]*(?:\.\d{1,2})?)(?=\s|$)/;

/** `$40 dinner` is a purchase of $40 at dinner. Only with the `$`: `7 eleven` is a shop. */
function withoutAmount(text: string): { phrase: string; amountCents?: Cents } {
  const found = AMOUNT.exec(text);
  const amountCents = found ? parseMoney(found[1] as string) : null;
  if (!found || amountCents === null) return { phrase: text.trim() };
  const phrase = `${text.slice(0, found.index)} ${text.slice(found.index + found[0].length)}`;
  return { phrase: phrase.replace(/\s+/g, ' ').trim(), amountCents };
}

/**
 * The matches that no longer one covers: `uber eats` is not also `uber`, `plane ticket` not also `ticket`. A longer
 * name without a category leaves the one that it ends in: `Example Airlines` is still about flights.
 */
function longest<T extends { span: Span; categoryIds: readonly CategoryId[] }>(found: T[]): T[] {
  return found.filter((match) => {
    const { span, categoryIds } = match;
    return !found.some(
      (other) =>
        other.span.first <= span.first &&
        other.span.end >= span.end &&
        other.span.end - other.span.first > span.end - span.first &&
        !(other.categoryIds.length === 0 && categoryIds.length > 0 && other.span.end === span.end),
    );
  });
}

/** A perk matches when every typed word begins a word of its name; `lounge` also finds the lounge perks. */
function perksFor(catalog: Catalog, typed: readonly string[]): PerkMatch[] {
  const wanted = typed.filter((word) => word.length >= PERK_WORD);
  if (wanted.length === 0 || wanted.length !== typed.length) return [];
  return Object.values(catalog.cards).flatMap(({ id: templateId, perks }) =>
    perks
      .filter((perk) => {
        const named = words(perk.name);
        if (perk.kind === 'lounge') named.push('lounge');
        return wanted.every((word) => named.some((name) => name.startsWith(word)));
      })
      .map((perk) => ({ templateId, perk })),
  );
}

const PERK_WORD = 4;

export function matchPhrase(text: string, { catalog, aliases, offers }: MatchSources): Match {
  const { phrase, amountCents } = withoutAmount(text);
  const typed = words(phrase);
  const index = indexOf(catalog);
  const typing = isTyping(index, typed);

  const terms = [
    ...index.terms,
    ...(offers ?? []).map((offer) => ({
      words: words(offer.merchant),
      merchant: offer.merchant,
      categoryIds: offer.categoryIds ?? [],
    })),
  ];
  const found = longest(
    terms.flatMap((term) => {
      const spans =
        term.merchant === undefined
          ? spansOf(typed, term.words, typing)
          : nameSpans(index, typed, term.words, typing);
      return spans.map((span) => ({ ...term, span }));
    }),
  );
  // Whole words before half-typed ones, then the longer match, then what was typed first. A category's own keyword
  // before what a merchant is known to sell.
  found.sort(
    (a, b) =>
      Number(a.span.partial) - Number(b.span.partial) ||
      b.span.end - b.span.first - (a.span.end - a.span.first) ||
      a.span.first - b.span.first ||
      Number(a.merchant !== undefined) - Number(b.merchant !== undefined),
  );

  const id = normalizePhrase(phrase);
  const alias = id === '' ? undefined : aliases?.find((a) => a.id === id);
  // A category that the catalog no longer has can't be ranked.
  const saved = (alias?.categoryIds ?? []).filter((c) => catalog.categories[c]);
  const categoryIds = saved.length > 0 ? saved : found.flatMap((match) => [...match.categoryIds]);

  return {
    phrase,
    ...(amountCents === undefined ? {} : { amountCents }),
    categoryIds: narrowest(
      catalog,
      categoryIds.filter((c) => catalog.categories[c]),
    ),
    merchants: [...new Set(found.flatMap((match) => match.merchant ?? []))],
    perks: perksFor(catalog, typed),
    ...(alias && saved.length > 0 ? { alias } : {}),
  };
}
