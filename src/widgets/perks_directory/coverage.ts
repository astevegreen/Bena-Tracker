// Plain search over protection rules: which of them a few everyday words are about, and which card they name.
// Nothing here decides what is covered.
import type { CardProtection, Catalog, ProtectionRule } from '../../shared/domain/index.ts';
import type { HeldCard } from './perks.ts';
import { wordsOf } from './words.ts';

export interface RankedRule {
  ruleId: string;
  score: number;
}

/** A way to order the rules for a phrase: the ids that match, best first. */
export type RankRules = (phrase: string, rules: readonly ProtectionRule[]) => RankedRule[];

// Words that say nothing about what happened.
const IGNORED = new Set(
  wordsOf(
    'a an the i me my mine we us our you your it its he she they them this that these those is am are was were be been ' +
      'being have has had do does did can could will would shall should may might must to of on in at for from with ' +
      'by and or but if so as not no than then when what how who where after before while during about into out up ' +
      'down off over just some any all one two get got gets day days hour hours week weeks month months today ' +
      'yesterday card cards pay paid pays cover covered covers coverage something thing',
  ),
);

// Everyday ways to say the same thing. Each group is searched for as its first word.
const SAME = [
  'delay late delayed held',
  'steal stole stolen theft thief robbed',
  'break broke broken crack cracked shatter shattered smashed damage damaged scratch scratched dent dented',
  'lose lost losing missing',
  // After `missing`, which would otherwise take `missed` along: a missed connection isn't a lost one.
  'missed miss',
  'bag bags baggage luggage suitcase',
  'flight flights plane airline',
  'rental rent rented hire',
  'car vehicle',
  'phone iphone cellphone smartphone mobile',
  'sick ill illness hurt injured injury hospital doctor',
  'cancel canceled cancelled cancellation',
  'return returned returns',
  'store shop retailer',
  'price cheaper sale',
  'tire tyre',
  'warranty guarantee',
  // Things in a home that break. `machine` is for a washing machine, where `washing` alone could be a car's.
  'appliance machine washer dryer dishwasher fridge refrigerator freezer oven stove cooktop microwave vacuum toaster ' +
    'blender tv television laptop computer tablet printer camera',
];

const stemmed = (word: string): string => {
  const cut = word.replace(/(?:ing|ed)$/, '');
  if (cut === word || cut.length < 3) return word;
  // `stopped` is `stop`.
  return /([bdgmnprt])\1$/.test(cut) ? cut.slice(0, -1) : cut;
};

const CANONICAL = new Map<string, string>();
for (const group of SAME) {
  const [first = '', ...rest] = wordsOf(group);
  for (const word of [first, ...rest]) {
    CANONICAL.set(word, first);
    CANONICAL.set(stemmed(word), first);
  }
}

const canonical = (word: string): string =>
  CANONICAL.get(word) ?? CANONICAL.get(stemmed(word)) ?? stemmed(word);

/** The words that tell what happened, in one spelling. Numbers are left out. */
export function termsOf(text: string): string[] {
  const kept = wordsOf(text).filter((word) => !IGNORED.has(word) && !/^\d+$/.test(word));
  return [...new Set(kept.map(canonical))];
}

/** What the rules for bought things call any of them. */
const ITEM = canonical('item');

/**
 * What was typed, where a household thing is also an item somebody bought. Not when it was lost: then it neither
 * broke nor was it damaged or stolen, and only where it was lost matters.
 */
function typedTerms(phrase: string): string[] {
  const typed = termsOf(phrase);
  const appliance = canonical('appliance');
  if (!typed.includes(appliance)) return typed;
  if (typed.includes(canonical('lost'))) return typed.filter((term) => term !== appliance);
  return [...new Set([...typed, ITEM])];
}

/** What some rules are about and others aren't. */
const THINGS = ['phone', 'car', 'bag'].map(canonical);

const KEYWORD = 3;
const NAME = 2;
const SUMMARY = 1;
/** For a whole keyword of two words or more, all of them typed. */
const WHOLE = 4;

function weigh(rule: ProtectionRule) {
  const weights = new Map<string, number>();
  const add = (text: string, weight: number) => {
    for (const term of termsOf(text)) weights.set(term, Math.max(weight, weights.get(term) ?? 0));
  };
  add(rule.summary, SUMMARY);
  add(rule.name, NAME);
  for (const keyword of rule.keywords) add(keyword, KEYWORD);
  const named = termsOf(rule.name);
  return {
    id: rule.id,
    weights,
    keywords: rule.keywords.map(termsOf),
    things: THINGS.filter((thing) => named.includes(thing)),
  };
}

/**
 * Ranks the rules by the typed words found in their keywords, name and summary. A word that fewer rules share
 * counts for more. A rule with none of the words is left out. On a tie, a rule about a phone, a car or bags comes
 * after the others when nobody typed that.
 */
export const rankRules: RankRules = (phrase, rules) => {
  const typed = typedTerms(phrase);
  const weighed = rules.map(weigh);
  const shared = new Map<string, number>(
    typed.map((term) => [term, weighed.filter((rule) => rule.weights.has(term)).length]),
  );
  return weighed
    .flatMap(({ id, weights, keywords, things }) => {
      let score = 0;
      for (const term of typed) {
        const weight = weights.get(term);
        if (weight) score += weight / Math.sqrt(shared.get(term) ?? 1);
      }
      for (const keyword of keywords) {
        if (keyword.length > 1 && keyword.every((term) => typed.includes(term))) score += WHOLE;
      }
      const elsewhere = things.some((thing) => !typed.includes(thing));
      return score > 0 ? [{ ruleId: id, score, elsewhere }] : [];
    })
    .toSorted(
      (a, b) =>
        b.score - a.score ||
        Number(a.elsewhere) - Number(b.elsewhere) ||
        a.ruleId.localeCompare(b.ruleId),
    )
    .map(({ ruleId, score }) => ({ ruleId, score }));
};

// Too common in card names for one of them alone to mean a card.
const COMMON = new Set(
  wordsOf(
    'card cash back rewards preferred business plus premium personal travel everyday bank the of one',
  ),
);

export interface NamedCard {
  /** The cards the phrase names: more than one only when they are the same product. */
  held: HeldCard[];
  /** The phrase without the words that named it. */
  rest: string;
}

/** The longest run of the typed words that is also a run of the name's words, as `[first, end)`. */
function longestRun(typed: readonly string[], name: readonly string[]): [number, number] {
  let best: [number, number] = [0, 0];
  for (let from = 0; from < typed.length; from += 1) {
    for (let at = 0; at < name.length; at += 1) {
      let length = 0;
      while (from + length < typed.length && typed[from + length] === name[at + length]) {
        length += 1;
      }
      if (length > best[1] - best[0]) best = [from, from + length];
    }
  }
  return best;
}

/**
 * The held cards that the phrase names by its label or its product's name. One word is enough only when it is
 * distinctive; words that name two different products name none.
 */
export function cardInPhrase(
  phrase: string,
  held: readonly HeldCard[],
  rules: readonly ProtectionRule[],
): NamedCard | undefined {
  const typed = wordsOf(phrase);
  // A word a rule is looked for by, such as `phone`, doesn't name a card by itself.
  const happening = new Set(
    rules.flatMap((rule) => wordsOf([rule.name, ...rule.keywords].join(' '))),
  );
  const found = held.flatMap((one) => {
    const label = wordsOf(one.card.label);
    const product = wordsOf(`${one.template.issuerName} ${one.template.name}`);
    const byLabel = label.length > 0 && longestRun(typed, label);
    const runs: [number, number][] = [];
    if (byLabel && byLabel[1] - byLabel[0] === label.length) runs.push(byLabel);
    const run = longestRun(typed, product);
    const single = typed[run[0]] ?? '';
    const telling =
      run[1] - run[0] > 1 || (!COMMON.has(single) && !happening.has(single) && single.length > 2);
    if (run[1] > run[0] && telling) runs.push(run);
    const [first, end] = runs.toSorted((a, b) => b[1] - b[0] - (a[1] - a[0]))[0] ?? [0, 0];
    return end > first ? [{ one, first, end }] : [];
  });
  const longest = Math.max(0, ...found.map(({ first, end }) => end - first));
  const best = found.filter(({ first, end }) => end - first === longest);
  const [match] = best;
  if (!match || new Set(best.map(({ one }) => one.template.id)).size > 1) return undefined;
  const rest = typed.filter((_, at) => at < match.first || at >= match.end).join(' ');
  return { held: best.map(({ one }) => one), rest };
}

/** What one or more cards say about a rule, in the same words. */
export interface OwnTerms {
  terms: CardProtection;
  on: HeldCard[];
}

export interface Cover {
  rule: ProtectionRule;
  own: OwnTerms[];
}

/** Every rule on these cards once, with each card's own terms. Cards that say exactly the same share an entry. */
export function coversOf(catalog: Catalog, held: readonly HeldCard[]): Cover[] {
  const covers = new Map<string, Map<string, OwnTerms>>();
  for (const one of held) {
    for (const terms of one.template.protections) {
      const own = covers.get(terms.ruleId) ?? new Map<string, OwnTerms>();
      covers.set(terms.ruleId, own);
      const key = JSON.stringify([
        terms.terms,
        terms.limitCents,
        terms.primary,
        terms.claimInfo,
        terms.source?.url,
      ]);
      const same = own.get(key);
      if (same) same.on.push(one);
      else own.set(key, { terms, on: [one] });
    }
  }
  return [...covers].map(([id, own]) => ({
    rule: catalog.protections[id] ?? { id, name: id, summary: '', keywords: [] },
    own: [...own.values()],
  }));
}
