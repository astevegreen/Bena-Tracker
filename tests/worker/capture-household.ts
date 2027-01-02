// A Worker with two made-up households, and the calls that their members and phones make.
import { expect } from 'vitest';
import {
  type Capture,
  CAPTURE_PATHS,
  type CaptureToken,
  type NewCaptureToken,
} from '../../src/shared/api/index.ts';
import { fakeGoogle } from './google.ts';
import { startTestWorker } from './harness.ts';

/** `cleo` has the same member id as `ana`, in another household. `dora` is in none. */
const MEMBERS = {
  ana: { householdId: 'home', memberId: 'ana' },
  ben: { householdId: 'home', memberId: 'ben' },
  cleo: { householdId: 'elsewhere', memberId: 'ana' },
  dora: null,
};
export type Person = keyof typeof MEMBERS;

export interface Answer {
  status: number;
  text: string;
}

export const refused = (status: number, code: string) => ({
  status,
  text: expect.stringContaining(`"code":"${code}"`) as string,
});
export const DONE: Answer = { status: 204, text: '' };

export async function startCaptureWorker() {
  const google = await fakeGoogle();
  const idTokens = new Map<string, string>();
  for (const [name, entry] of Object.entries(MEMBERS)) {
    const email = `${name}@example.com`;
    if (entry) google.documents.set(`allowlist/${email}`, entry);
    idTokens.set(name, await google.idToken(email));
  }
  const worker = await startTestWorker({
    main: 'tests/worker/capture-entry.ts',
    vars: google.vars,
    outbound: google.outbound,
  });
  /** Every token and answer, to look for what must not be there. */
  const secrets: string[] = [...idTokens.values()];
  const answers: string[] = [];

  async function call(
    method: string,
    path: string,
    bearer?: string,
    body?: string | Uint8Array<ArrayBuffer>,
  ): Promise<Answer> {
    const response = await worker.fetch(path, {
      method,
      headers: bearer === undefined ? {} : { authorization: `Bearer ${bearer}` },
      ...(body !== undefined && { body }),
    });
    const text = await response.text();
    answers.push(text);
    return { status: response.status, text };
  }

  const as = (person: Person, method: string, path: string, body?: unknown) =>
    call(
      method,
      path,
      idTokens.get(person),
      body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    );

  async function read<T>(person: Person, path: string): Promise<T> {
    const { status, text } = await as(person, 'GET', path);
    expect(status, text).toBe(200);
    return JSON.parse(text) as T;
  }

  return {
    google,
    worker,
    secrets,
    answers,
    call,
    as,
    inbox: (person: Person) => read<Capture[]>(person, CAPTURE_PATHS.inbox),
    tokens: (person: Person) => read<CaptureToken[]>(person, CAPTURE_PATHS.tokens),
    async newToken(person: Person, label = 'Phone'): Promise<NewCaptureToken> {
      const { status, text } = await as(person, 'POST', CAPTURE_PATHS.tokens, { label });
      expect(status, text).toBe(200);
      const made = JSON.parse(text) as NewCaptureToken;
      secrets.push(made.token);
      return made;
    },
    /** What a phone sends. */
    post: (token: string | undefined, body: unknown) =>
      call(
        'POST',
        CAPTURE_PATHS.post,
        token,
        typeof body === 'string' || body instanceof Uint8Array
          ? (body as string | Uint8Array<ArrayBuffer>)
          : JSON.stringify(body),
      ),
    resolve: (person: Person, id: string, outcome = 'confirmed') =>
      as(person, 'DELETE', `${CAPTURE_PATHS.inbox}/${id}?outcome=${outcome}`),
    revoke: (person: Person, id: string) => as(person, 'DELETE', `${CAPTURE_PATHS.tokens}/${id}`),
    async sql<T = Record<string, unknown>>(sql: string, ...values: unknown[]): Promise<T[]> {
      const body = JSON.stringify({ sql, values });
      const response = await worker.fetch('/api/test-sql', { method: 'POST', body });
      if (!response.ok) throw new Error(`This SQL failed: ${sql}`);
      return (await response.json()) as T[];
    },
    stop: () => worker.stop(),
  };
}

export type CaptureWorker = Awaited<ReturnType<typeof startCaptureWorker>>;
