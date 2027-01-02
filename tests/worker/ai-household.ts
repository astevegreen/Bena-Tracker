// A Worker with made-up members and a stand-in for Gemini, and the calls that the app makes.
import path from 'node:path';
import { readCatalog } from '../../tools/catalog/read.ts';
import type { AllowlistEntry } from '../../worker/lib/household.ts';
import { fakeGemini, GEMINI_KEY, SEARCH_KEY } from './gemini.ts';
import { fakeGoogle } from './google.ts';
import { ROOT, startTestWorker } from './harness.ts';

/** `cleo` has the same member id as `ana`, in another household. `dora` is in none. */
const MEMBERS = {
  ana: { householdId: 'home', memberId: 'ana' },
  ben: { householdId: 'home', memberId: 'ben' },
  cleo: { householdId: 'elsewhere', memberId: 'ana' },
  dora: null,
};
export type Person = keyof typeof MEMBERS;

export const { catalog } = readCatalog(path.join(ROOT, 'catalog'));

/** What every answer of the API looks like to a test. */
export interface Answer {
  status: number;
  body: unknown;
}
export const refused = (status: number, code: string) => ({ status, body: { error: { code } } });

export async function startAiWorker({ key = true, searchKey = false } = {}) {
  const google = await fakeGoogle();
  const gemini = fakeGemini();
  const idTokens = new Map<string, string>();
  for (const [name, entry] of Object.entries(MEMBERS)) {
    const email = `${name}@example.com`;
    if (entry) google.documents.set(`allowlist/${email}`, entry);
    idTokens.set(name, await google.idToken(email));
  }
  let sent = 0;
  const worker = await startTestWorker({
    main: 'tests/worker/ai-entry.ts',
    vars: {
      ...google.vars,
      ...(key && { GEMINI_API_KEY: GEMINI_KEY }),
      ...(searchKey && { GEMINI_SEARCH_API_KEY: SEARCH_KEY }),
    },
    assets: { '/catalog.json': JSON.stringify(catalog) },
    outbound: (request) => {
      sent++;
      return gemini.matches(request) ? gemini.outbound(request) : google.outbound(request);
    },
  });
  const answers: string[] = [];

  async function call(
    person: Person | null,
    method: string,
    address: string,
    body?: unknown,
  ): Promise<Answer> {
    const token = person && idTokens.get(person);
    const response = await worker.fetch(address, {
      method,
      headers: token ? { authorization: `Bearer ${token}` } : {},
      ...(body !== undefined && { body: typeof body === 'string' ? body : JSON.stringify(body) }),
    });
    const text = await response.text();
    answers.push(text);
    return { status: response.status, body: JSON.parse(text) as unknown };
  }

  return {
    google,
    gemini,
    worker,
    /** The text of every answer so far, to look for what must not be there. */
    answers,
    /** How many requests have left the Worker, to anyone. */
    sent: () => sent,
    call,
    ask: (person: Person | null, address: string, question: unknown) =>
      call(person, 'POST', address, question),
    /** Counts one call as if it were `at`, without asking Gemini. */
    count: async (member: AllowlistEntry, at: string, pool = 'decision') =>
      (
        await worker.fetch('/api/test-count', {
          method: 'POST',
          body: JSON.stringify({ pool, member, at }),
        })
      ).status,
    async sql<T = Record<string, unknown>>(sql: string, ...values: unknown[]): Promise<T[]> {
      const body = JSON.stringify({ sql, values });
      const response = await worker.fetch('/api/test-sql', { method: 'POST', body });
      if (!response.ok) throw new Error(`This SQL failed: ${sql}`);
      return (await response.json()) as T[];
    },
    stop: () => worker.stop(),
  };
}

export type AiWorker = Awaited<ReturnType<typeof startAiWorker>>;
