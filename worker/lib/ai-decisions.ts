// The two questions for Google's decision model, which answers with probabilities and never with text:
// https://aistudio.google.com/docs/decisions-api
//
// An answer is read by the ids that were asked about and by nothing else, so whatever the model or the member's text
// makes of it, only an id from the catalog can come back. The worst a hostile text can do is change its own ranking.
import type { CoverageAnswer, PurchaseAnswer } from '../../src/shared/api/index.ts';
import {
  BASE_CATEGORY,
  type Catalog,
  type ProtectionRule,
  type SpendCategory,
} from '../../src/shared/domain/index.ts';
import { askGemini, noAnswer } from './ai-google.ts';
import { isRecord } from './ai-input.ts';

const MODEL = 'gemini-decision-2';

/** Someone stands at a checkout. The app shows its own answer meanwhile, and a later one would only be in the way. */
const PURCHASE_TIMEOUT_MS = 1500;
const COVERAGE_TIMEOUT_MS = 4000;

/** An option the model always gets, because it has to pick one: for text that is no purchase. Never answered. */
const NO_PURCHASE = 'no-purchase';
const MAX_CATEGORIES = 5;
/** Below this a category is noise. */
const MIN_PROBABILITY = 0.05;

export async function rankCategories(
  key: string,
  phrase: string,
  categories: Catalog['categories'],
): Promise<PurchaseAnswer> {
  const criteria = {
    ...Object.fromEntries(
      Object.values(categories).map((category) => [category.id, describe(category, categories)]),
    ),
    [NO_PURCHASE]: 'The text names nothing that someone could pay for.',
  };
  const answers = await decide(
    key,
    phrase,
    {
      category: {
        type: 'choice',
        instructions:
          'The input is what a shopper typed about something they are about to pay for with a credit card. Which spending category would the card issuer put the purchase in? Pick the narrowest one that fits.',
        criteria,
      },
    },
    PURCHASE_TIMEOUT_MS,
  );
  const probabilities = isRecord(answers.category) ? answers.category.probabilities : undefined;
  if (!isRecord(probabilities)) throw noAnswer();
  const ranked = rank(Object.keys(criteria), (id) => probabilities[id]);
  if (ranked.length === 0) throw noAnswer();
  return {
    categories: ranked
      .filter(({ id, probability }) => id !== NO_PURCHASE && probability >= MIN_PROBABILITY)
      .slice(0, MAX_CATEGORIES)
      .map(({ id, probability }) => ({ categoryId: id, probability })),
  };
}

/**
 * Each protection is a question of its own, because one event can concern several, such as a late flight and a late
 * bag. It asks what the situation is about, never whether it is covered: only the card's terms decide that.
 */
export async function rankRules(
  key: string,
  scenario: string,
  rules: readonly ProtectionRule[],
): Promise<CoverageAnswer> {
  const questions = Object.fromEntries(
    rules.map((rule, index) => [
      // The model never sees these names.
      `rule-${index}`,
      {
        type: 'noul',
        instructions: `The input describes something that happened to a credit card holder. Is it the kind of event that this card protection is about? ${rule.name}: ${rule.summary}${alsoSaid(rule.keywords)}`,
      },
    ]),
  );
  const answers = await decide(key, scenario, questions, COVERAGE_TIMEOUT_MS);
  const ranked = rank(
    rules.map((rule) => rule.id),
    (_id, index) => {
      const answer = answers[`rule-${index}`];
      return isRecord(answer) ? answer.noul : undefined;
    },
  );
  if (ranked.length === 0) throw noAnswer();
  return { rules: ranked.map(({ id, probability }) => ({ ruleId: id, probability })) };
}

async function decide(
  key: string,
  input: string,
  questions: Record<string, unknown>,
  timeoutMs: number,
): Promise<Record<string, unknown>> {
  const answer = await askGemini(key, 'decisions', { model: MODEL, input, questions }, timeoutMs);
  if (!isRecord(answer) || !isRecord(answer.answers)) throw noAnswer();
  return answer.answers;
}

/** Most likely first, and in the given order when equal. An id without a real probability is left out. */
function rank(
  ids: readonly string[],
  probabilityOf: (id: string, index: number) => unknown,
): { id: string; probability: number }[] {
  return ids
    .flatMap((id, index) => {
      const probability = probabilityOf(id, index);
      const real = typeof probability === 'number' && probability >= 0 && probability <= 1;
      return real ? [{ id, probability }] : [];
    })
    .sort((a, b) => b.probability - a.probability);
}

function describe(category: SpendCategory, all: Catalog['categories']): string {
  const parent = category.parentId === undefined ? undefined : all[category.parentId];
  const broader = Object.values(all).some((other) => other.parentId === category.id);
  return [
    category.name,
    parent && `, a part of ${parent.name}`,
    broader && ', when no narrower category fits',
    category.id === BASE_CATEGORY && ', when no other category fits',
    '.',
    alsoSaid(category.keywords),
  ]
    .filter(Boolean)
    .join('');
}

const alsoSaid = (keywords: readonly string[]) =>
  keywords.length > 0 ? ` Such as: ${keywords.join(', ')}.` : '';
