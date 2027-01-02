// Whether this deployment has AI, and how a screen asks it something. It is always optional: whatever goes wrong here,
// the screen goes on as if there were none. Nothing asks again by itself, since every question counts for the day.
import { useEffect, useRef, useState } from 'react';
import { ServiceError, type AiStatus } from '../shared/api/index.ts';
import { useService } from './hooks.ts';
import type { AiService } from './service.ts';

const NO_AI: AiStatus = { enabled: false, dining: false };

const statuses = new WeakMap<AiService, Promise<AiStatus>>();

/** Asked once, by whoever needs it first. No answer means no AI, and the next one to ask tries again. */
export function aiStatus(ai: AiService): Promise<AiStatus> {
  const known = statuses.get(ai);
  if (known) return known;
  const asked = ai
    .status()
    .then(({ enabled, dining }) =>
      enabled || dining ? { enabled: enabled === true, dining: dining === true } : NO_AI,
    )
    .catch(() => {
      statuses.delete(ai);
      return NO_AI;
    });
  statuses.set(ai, asked);
  return asked;
}

/** Both false until the Worker says otherwise. */
export function useAiStatus(): AiStatus {
  const { ai } = useService();
  const [status, setStatus] = useState(NO_AI);
  useEffect(() => {
    let current = true;
    const ask = () => {
      void aiStatus(ai).then((answer) => {
        if (current) setStatus(answer);
      });
    };
    ask();
    window.addEventListener('online', ask);
    return () => {
      current = false;
      window.removeEventListener('online', ask);
    };
  }, [ai]);
  return status;
}

/** Gives up on `work` after `ms`, whatever it is waiting for: the network, a new sign-in token or Google. */
export function withCutoff<T>(work: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new ServiceError('unavailable', 'No answer in time.')),
      ms,
    );
    work.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

export const isLimit = (error: unknown): boolean =>
  error instanceof ServiceError && error.code === 'limit_reached';

/** Why there is no answer, in words for the screen. What still works is the screen's to say. */
function whyNot(error: unknown): string {
  const code = error instanceof ServiceError ? error.code : undefined;
  if (code === 'limit_reached')
    return 'Today’s AI answers are used up. There are new ones tomorrow.';
  if (code === 'offline') return 'AI can’t be reached: there is no connection.';
  if (code === 'invalid') return 'AI can’t use these words. Try a few plain ones.';
  return 'AI gave no answer this time.';
}

export type AiAsked<Question, Answer> =
  | { status: 'asking'; question: Question }
  | { status: 'answered'; question: Question; answer: Answer }
  | { status: 'failed'; question: Question; reason: string };

/** One question at a time, sent only when `ask` is called. A newer question, or leaving, drops the older answer. */
export function useAiQuestion<Question, Answer>(
  send: (ai: AiService, question: Question) => Promise<Answer>,
  cutoffMs: number,
): { asked: AiAsked<Question, Answer> | null; ask: (question: Question) => void } {
  const { ai } = useService();
  const [asked, setAsked] = useState<AiAsked<Question, Answer> | null>(null);
  const latest = useRef<symbol>(null);
  useEffect(
    () => () => {
      latest.current = null;
    },
    [],
  );
  const ask = (question: Question) => {
    const mine = Symbol('question');
    latest.current = mine;
    setAsked({ status: 'asking', question });
    withCutoff(send(ai, question), cutoffMs).then(
      (answer) => {
        if (latest.current === mine) setAsked({ status: 'answered', question, answer });
      },
      (error: unknown) => {
        if (latest.current === mine)
          setAsked({ status: 'failed', question, reason: whyNot(error) });
      },
    );
  };
  return { asked, ask };
}
