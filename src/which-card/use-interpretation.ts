import { useEffect, useEffectEvent, useRef, useState } from 'react';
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
 * matcher has a category or a perk for it. While `busy`, the answer on screen is being used: nothing is asked and
 * nothing replaces it until that is over.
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

  const waiting = useRef<(() => void)[]>([]);
  const whenFree = useEffectEvent(() =>
    busy ? new Promise<void>((resolve) => void waiting.current.push(resolve)) : Promise.resolve(),
  );
  useEffect(() => {
    if (!busy) for (const goOn of waiting.current.splice(0)) goOn();
  }, [busy]);
  const tellLimit = useEffectEvent(onLimit);

  useEffect(() => {
    if (phrase === null || today === undefined || interpreters.length === 0) return;
    const controller = new AbortController();
    const { signal } = controller;
    const interpret = async () => {
      await whenFree();
      if (signal.aborted) return;
      const categories = Object.values(catalog.categories);
      const request = { phrase, categories, service, signal };
      const answer = await firstAnswer(interpreters, request, () => tellLimit());
      await whenFree();
      if (!answer || signal.aborted) return;
      const categoryIds = answer.categoryIds.filter((id) => catalog.categories[id]);
      if (categoryIds.length === 0) return;
      setAnswered({ phrase, categoryIds });
      if (answer.probability < SAVE_ALIAS_PROBABILITY) return;
      const id = normalizePhrase(phrase);
      aliases
        .save({ id, categoryIds, source: 'ai', lastUsedOn: today })
        .catch((error: unknown) => console.error('The phrase could not be saved', error));
    };
    const timer = setTimeout(() => void interpret(), INTERPRET_AFTER_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [phrase, catalog, today, interpreters, service, aliases]);

  return answered && answered.phrase === phrase ? answered.categoryIds : [];
}
