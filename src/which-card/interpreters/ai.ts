// Asks the Worker's optional AI which category a phrase is about. Each question counts for the day, so a phrase is
// asked about once, and a day that is used up is not asked about again.
import { isLimit, shownAiStatus, withCutoff } from '../../data/ai.ts';
import type { AiService } from '../../data/service.ts';
import type { PurchaseAnswer } from '../../shared/api/index.ts';
import {
  BASE_CATEGORY,
  normalizePhrase,
  type Catalog,
  type SpendCategory,
} from '../../shared/domain/index.ts';
import { defineInterpreter, type Interpretation } from '../interpreter.ts';
import { isWithin } from '../matcher.ts';

/** For everything, signing in included. Someone at a checkout has chosen a card by then. */
const CUTOFF_MS = 2500;
/** Shorter is a word that someone is still typing. */
const MIN_LENGTH = 3;
/** The most the Worker takes. */
const MAX_LENGTH = 200;

/** Below this even the best category is no help. */
const MIN_PROBABILITY = 0.3;
/** Another category is worth showing when it is at least this likely next to the best one. */
const MIN_SHARE = 0.5;

interface Memory {
  answers: Map<string, Promise<PurchaseAnswer>>;
  usedUpOn?: number;
}

const memories = new WeakMap<AiService, Memory>();

function memoryOf(ai: AiService): Memory {
  const known = memories.get(ai) ?? { answers: new Map() };
  memories.set(ai, known);
  return known;
}

/** The Worker's limits start over at 08:00 UTC. */
const limitDay = () => Math.floor((Date.now() - 8 * 3_600_000) / 86_400_000);

function purchase(ai: AiService, { answers }: Memory, phrase: string): Promise<PurchaseAnswer> {
  const key = normalizePhrase(phrase);
  const known = answers.get(key);
  if (known) return known;
  const asked = ai.interpretPurchase({ phrase });
  answers.set(key, asked);
  asked.catch(() => answers.delete(key));
  return asked;
}

/** The likely categories, without those that a narrower likely one is a part of. */
export function helpful(
  { categories: answered }: PurchaseAnswer,
  offered: readonly SpendCategory[],
): Interpretation | null {
  const categories: Catalog['categories'] = Object.fromEntries(offered.map((c) => [c.id, c]));
  const known = answered
    .filter(({ categoryId }) => Object.hasOwn(categories, categoryId))
    .toSorted((a, b) => b.probability - a.probability);
  const best = known[0];
  if (!best || !(best.probability >= MIN_PROBABILITY)) return null;
  const likely = known.filter(({ probability }) => probability >= best.probability * MIN_SHARE);
  const kept = likely.filter(
    ({ categoryId: id }) =>
      // What every purchase earns is shown anyway.
      (id !== BASE_CATEGORY || id === best.categoryId) &&
      !likely.some(({ categoryId: other }) => other !== id && isWithin({ categories }, other, id)),
  );
  const [first] = kept;
  return first
    ? { categoryIds: kept.map(({ categoryId }) => categoryId), probability: first.probability }
    : null;
}

export default defineInterpreter({
  id: 'ai',
  order: 10,
  async interpret({ phrase, categories, service: { ai }, signal }) {
    if (phrase.length > MAX_LENGTH || normalizePhrase(phrase).length < MIN_LENGTH) return null;
    const memory = memoryOf(ai);
    if (memory.usedUpOn === limitDay()) return null;
    let over = false;
    const ask = async () => {
      const { enabled } = await shownAiStatus(ai);
      // Typing may have gone on meanwhile, or the time may be up.
      if (!enabled || signal.aborted || over) return null;
      return helpful(await purchase(ai, memory, phrase), categories);
    };
    try {
      return await withCutoff(ask(), CUTOFF_MS);
    } catch (error) {
      // Nobody hears about a phrase that is gone, so the next one says it.
      if (isLimit(error) && !signal.aborted) {
        memory.usedUpOn = limitDay();
        throw error;
      }
      return null;
    } finally {
      over = true;
    }
  },
});
