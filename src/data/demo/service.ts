// The demo household has no Worker behind it. What can be shown with made-up data works in memory, so every screen
// can be tried; what would need a server or a key says `not_configured`, the same answer as a deployment without
// it, so the app takes a path it has anyway. Nothing here touches the network.
import {
  ServiceError,
  type CalendarSubscription,
  type Capture,
  type CaptureToken,
} from '../../shared/api/index.ts';
import type { HouseholdBackup, IsoDate } from '../../shared/domain/index.ts';
import type { HouseholdService } from '../service.ts';

export interface DemoServiceOptions {
  captures?: Capture[];
  /** What the one weekly backup holds. Absent: there is no backup. */
  snapshot?: () => Promise<HouseholdBackup>;
  now?: () => Date;
}

const SNAPSHOT_ID = 'demo-snapshot';

export function createDemoService(options: DemoServiceOptions = {}): HouseholdService {
  const { snapshot, now = () => new Date() } = options;
  let captures = (options.captures ?? [])
    .map((capture) => ({ ...capture }))
    .sort((a, b) => Date.parse(b.capturedAt) - Date.parse(a.capturedAt));
  let tokens: CaptureToken[] = [];
  let calendar: CalendarSubscription = { active: false };
  let made = 0;
  let taken: Promise<HouseholdBackup> | undefined;

  const today = (): IsoDate => {
    const date = now();
    const two = (part: number) => String(part).padStart(2, '0');
    return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
  };
  // Obviously fake: it must never look like a credential worth copying.
  const fakeToken = () => `demo-not-a-real-token-${++made}`;
  const notConfigured = (what: string) => () =>
    Promise.reject(new ServiceError('not_configured', `The demo has no ${what}.`));

  // Taken once, as a real one would be: the list and the download must agree, whatever changes in between.
  const takeSnapshot = (take: () => Promise<HouseholdBackup>) => {
    taken ??= take().catch((error: unknown) => {
      taken = undefined;
      throw new ServiceError('unavailable', error instanceof Error ? error.message : String(error));
    });
    return taken;
  };

  return {
    captures: {
      list: () => Promise.resolve([...captures]),
      async resolve(id) {
        if (!captures.some((capture) => capture.id === id)) {
          throw new ServiceError('not_found', 'This purchase is no longer in the inbox.');
        }
        captures = captures.filter((capture) => capture.id !== id);
      },
    },
    captureTokens: {
      list: () => Promise.resolve([...tokens]),
      async create(label) {
        const token = fakeToken();
        const info: CaptureToken = { id: `demo-${made}`, label, createdOn: today() };
        tokens = [...tokens, info];
        return { info, token };
      },
      async revoke(id) {
        tokens = tokens.filter((token) => token.id !== id);
      },
    },
    calendar: {
      status: () => Promise.resolve(calendar),
      async create() {
        calendar = { active: true, createdOn: today() };
        return { url: `https://calendar.example.com/${fakeToken()}.ics` };
      },
      async revoke() {
        calendar = { active: false };
      },
    },
    push: {
      publicKey: notConfigured('push messages'),
      register: () => Promise.resolve(),
      unregister: () => Promise.resolve(),
    },
    snapshots: {
      async list() {
        if (!snapshot) return [];
        const backup = await takeSnapshot(snapshot);
        const bytes = new TextEncoder().encode(JSON.stringify(backup)).length;
        return [{ id: SNAPSHOT_ID, takenAt: backup.exportedAt, bytes }];
      },
      async download(id) {
        if (!snapshot || id !== SNAPSHOT_ID) {
          throw new ServiceError('not_found', 'There is no such backup.');
        }
        return takeSnapshot(snapshot);
      },
    },
    ai: {
      status: () => Promise.resolve({ enabled: false, dining: false }),
      interpretPurchase: notConfigured('AI'),
      matchCoverage: notConfigured('AI'),
      discoverDining: notConfigured('AI'),
    },
  };
}
