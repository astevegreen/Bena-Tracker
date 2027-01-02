// A made-up household behind the real Worker, for the calendar feed and the weekly message: Robin and Jamie, one card
// with a monthly credit, and a credit that resets when the card renews.
import type { Catalog } from '../../src/shared/domain/index.ts';
import { type FakeGoogle, fakeGoogle } from './google.ts';
import { startTestWorker, type TestWorker } from './harness.ts';

/** A Monday, 04:00 in New York: the weekly day. The run is at 09:00 UTC. */
export const MONDAY = new Date('2030-03-04T09:00:00Z');
export const days = (from: Date, count: number) => new Date(from.getTime() + count * 86_400_000);

const catalog = {
  cards: {
    'example/card': {
      id: 'example/card',
      benefits: [
        {
          id: 'dining',
          name: 'Dining credit',
          category: 'dining',
          frequency: 'monthly',
          valueCents: 1000,
        },
        {
          id: 'hotel',
          name: 'Hotel credit',
          category: 'lodging',
          frequency: 'cardmember_year',
          valueCents: 5000,
        },
      ],
    },
  },
} as unknown as Catalog;

export interface Setup {
  google: FakeGoogle;
  worker: TestWorker;
  /** What the Worker asked Firestore since the last `reset`. */
  firestoreRequests(): string[];
  sql(query: string, ...values: unknown[]): Promise<Record<string, unknown>[]>;
  /** A request by a signed-in person. */
  as(email: string, method: string, path: string, body?: unknown): Promise<Response>;
  /** Empties the database and brings the household back. */
  reset(): Promise<void>;
}

export const ROBIN = 'robin@example.com';
export const JAMIE = 'jamie@example.com';
/** Of another household. */
export const CASEY = 'casey@example.com';

/** Its first dates after MONDAY: the credit resets on 1 April, and the card renews on 15 March. */
export function addHousehold(google: FakeGoogle, id: string, people: Record<string, string>) {
  const home = `households/${id}`;
  const settings = { name: 'Example', timezone: 'America/New_York', feeWaived: false };
  google.documents.set(home, settings);
  Object.entries(people).forEach(([email, memberId], order) => {
    google.documents.set(`allowlist/${email}`, { householdId: id, memberId });
    google.documents.set(`${home}/members/${memberId}`, { name: memberId, order });
  });
  const [cardholderId] = Object.values(people);
  google.documents.set(`${home}/cards/card-1`, {
    templateId: 'example/card',
    label: 'EXAMPLE 1',
    cardholderId,
    carriedBy: [cardholderId],
    isAuthorizedUser: false,
    openDate: '2028-03-15',
    renewalDate: '2029-03-15',
    status: 'open',
  });
}

export async function startSetup(
  options: {
    vars?: Record<string, string>;
    /** Answers what goes to a push service. */
    push?: (request: Request) => Promise<Response>;
  } = {},
): Promise<Setup> {
  const google = await fakeGoogle();
  const worker = await startTestWorker({
    main: 'tests/worker/calendar-entry.ts',
    vars: { ...google.vars, ...options.vars },
    assets: { '/catalog.json': JSON.stringify(catalog) },
    outbound: (request) => {
      const isGoogle = /^https:\/\/(www|oauth2|firestore)\.googleapis\.com\//.test(request.url);
      if (isGoogle || !options.push) return google.outbound(request);
      return options.push(request);
    },
  });
  const sql: Setup['sql'] = async (...query) => {
    const init = { method: 'POST', body: JSON.stringify(query) };
    const response = await worker.fetch('/api/test-only/sql', init);
    if (!response.ok) throw new Error(`${query[0]}: ${response.status}`);
    return (await response.json()) as Record<string, unknown>[];
  };
  return {
    google,
    worker,
    sql,
    firestoreRequests: () =>
      google.requests.filter((url) => url.startsWith('https://firestore.googleapis.com/')),
    async as(email, method, path, body) {
      const authorization = `Bearer ${await google.idToken(email)}`;
      return await worker.fetch(path, {
        method,
        headers: { authorization },
        ...(body !== undefined && { body: JSON.stringify(body) }),
      });
    },
    async reset() {
      await sql('DELETE FROM calendar_feeds');
      await sql('DELETE FROM push_devices');
      google.documents.clear();
      addHousehold(google, 'home', { [ROBIN]: 'robin', [JAMIE]: 'jamie' });
      google.firestoreStatus = 200;
      google.requests.length = 0;
    },
  };
}
