// One call to the Gemini API. It is never repeated: each try would count against Google's limits.
import { ServiceError } from '../../src/shared/api/index.ts';
import { parseJson, readText } from './ai-input.ts';

const API = 'https://generativelanguage.googleapis.com/v1beta/';
const HEADERS = {
  decisions: {},
  // The version whose answers ai-dining.ts reads.
  interactions: { 'api-revision': '2026-05-20' },
};
/** Many times the longest answer to expect. Reading more would only cost CPU. */
const MAX_ANSWER_BYTES = 256 * 1024;

/** The one failure a member sees, whatever Google did: the app goes on without AI in every case. */
class NoAnswer extends ServiceError {
  /** Whether Google said no, and so charged nothing. Otherwise it may have done all the work. */
  readonly refused: boolean;

  constructor(refused: boolean) {
    super('unavailable', 'The AI gave no usable answer.');
    this.refused = refused;
  }
}

export const noAnswer = ({ refused = false } = {}) => new NoAnswer(refused);
export const wasRefused = (error: unknown) => error instanceof NoAnswer && error.refused;

/**
 * The JSON of a successful answer, still unchecked. Anything else throws `unavailable`, within `timeoutMs`: an error,
 * a refusal, a limit at Google, or no answer in time. Only the status is logged, because an error's text can repeat
 * the question or name the project of the key.
 */
export async function askGemini(
  key: string,
  method: keyof typeof HEADERS,
  body: unknown,
  timeoutMs: number,
): Promise<unknown> {
  let response: Response;
  let text: string | null;
  try {
    response = await fetch(API + method, {
      method: 'POST',
      // In a header, never in the address: addresses end up in logs.
      headers: {
        'content-type': 'application/json',
        'x-goog-api-key': key,
        ...HEADERS[method],
      },
      body: JSON.stringify(body),
      // The key must not follow a redirect to another host.
      redirect: 'manual',
      // Also ends the reading of an answer that stalls halfway.
      signal: AbortSignal.timeout(timeoutMs),
    });
    text = response.ok ? await readText(response.body ?? [], MAX_ANSWER_BYTES) : null;
  } catch {
    console.warn(`Gemini ${method}: no answer within ${timeoutMs} ms, or no connection`);
    throw noAnswer();
  }
  if (!response.ok) {
    console.warn(`Gemini ${method} answered ${response.status}`);
    await response.body?.cancel().catch(() => undefined);
    throw noAnswer({ refused: true });
  }
  const answer = text === null ? undefined : parseJson(text);
  if (answer === undefined) {
    console.warn(`Gemini ${method}: the answer was too long or not JSON`);
    throw noAnswer();
  }
  return answer;
}
