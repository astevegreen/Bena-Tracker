import { useEffect, useEffectEvent, useState } from 'react';
import { isLimit } from '../data/ai.ts';
import { useRepository, useService } from '../data/hooks.ts';
import { SAVE_ALIAS_PROBABILITY } from '../shared/api/ai.ts';
import {
  normalizePhrase,
  type Catalog,
  type CategoryId,
  type IsoDate,
} from '../shared/domain/index.ts';
import type { Interpretation, Interpreter } from './interpreter.ts';

/** How long typing has to rest before a phrase is sent anywhere. */
export const INTERPRET_AFTER_MS = 400;

async function firstAnswer(
  interpreters: readonly Interpreter[],
  request: Parameters<Interpreter['interpret']>[0],
  onLimit: () => void,
): Promise<Interpretation | null> {
  for (const interpreter of interpreters) {
    if (request.signal.aborted) return null;
    try {
      const answer = await interpreter.interpret(request);
      if (answer && answer.categoryIds.length > 0) return answer;
    } catch (error) {
      if (request.signal.aborted) return null;
      if (isLimit(error)) onLimit();
      else console.error(`Interpreter ${interpreter.id} failed`, error);
    }
  }
  return null;
}

/**
 * What the interpreters make of `phrase`, once they have answered; empty until then. `null` asks nothing: the local
 * matcher has a category or a perk for it. While `busy`, the answer on screen is being used: it isn't replaced, and
 * nothing is asked.
 */
export function useInterpretation(
  phrase: string | null,
  catalog: Catalog,
  today: IsoDate | undefined,
  interpreters: readonly Interpreter[],
  { busy, onLimit }: { busy: boolean; onLimit: () => void },
): CategoryId[] {
  const service = useService();
  const { aliases } = useRepository();
  const [answered, setAnswered] = useState<{ phrase: string; categoryIds: CategoryId[] }>();

  const isBusy = useEffectEvent(() => busy);
  const tellLimit = useEffectEvent(onLimit);

  useEffect(() => {
    if (phrase === null || today === undefined || interpreters.length === 0) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(() => {
      if (isBusy()) return;
      const categories = Object.values(catalog.categories);
      const request = { phrase, categories, service, signal };
      void firstAnswer(interpreters, request, () => tellLimit()).then((answer) => {
        if (!answer || signal.aborted || isBusy()) return;
        const categoryIds = answer.categoryIds.filter((id) => catalog.categories[id]);
        if (categoryIds.length === 0) return;
        setAnswered({ phrase, categoryIds });
        if (answer.probability < SAVE_ALIAS_PROBABILITY) return;
        const id = normalizePhrase(phrase);
        aliases
          .save({ id, categoryIds, source: 'ai', lastUsedOn: today })
          .catch((error: unknown) => console.error('The phrase could not be saved', error));
      });
    }, INTERPRET_AFTER_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [phrase, catalog, today, interpreters, service, aliases]);

  return answered && answered.phrase === phrase ? answered.categoryIds : [];
}
