// A household whose server answers only when the test says so. Until then this device shows its own writes, and a
// refused one is gone again, as with the real backend.
import type { Ledger, SyncStatus } from '../../../src/data/repository.ts';
import type { Watchable } from '../../../src/data/watchable.ts';
import type { ClaimEvent, LedgerEvent } from '../../../src/shared/domain/index.ts';
import type { TestSession } from '../../app/session.tsx';
import { claim } from '../../data/fixture.ts';

interface Write {
  event?: ClaimEvent;
  apply: () => unknown;
  resolve: () => void;
  reject: (error: Error) => void;
}

export interface HeldWrites {
  /** The server takes everything that waits. */
  accept(): void;
  /** The server refuses everything that waits. */
  refuse(): void;
  setSync(status: SyncStatus): void;
}

/** `pending`: a claim that an earlier visit left waiting. */
export function holdWrites(
  session: TestSession,
  pending?: Parameters<typeof claim>[0],
): HeldWrites {
  const { repository } = session;
  const { ledger, cards } = repository;
  const listeners = new Set<() => void>();
  let writes: Write[] = [];
  let sync: SyncStatus = 'offline';
  const tell = () => {
    for (const listener of [...listeners]) listener();
  };
  const hold = (apply: Write['apply'], event?: ClaimEvent) => {
    const saved = new Promise<void>((resolve, reject) => {
      writes.push({ apply, resolve, reject, ...(event && { event }) });
    });
    sync = 'saving';
    tell();
    return saved;
  };
  const waiting = () => writes.flatMap(({ event }) => event ?? []);

  const since = (from: string): Watchable<readonly LedgerEvent[]> => ({
    watch(onValue) {
      let stored: readonly LedgerEvent[] = [];
      const send = () => onValue([...stored, ...waiting()]);
      const stop = ledger.since(from).watch((events) => {
        stored = events;
        send();
      });
      listeners.add(send);
      return () => {
        listeners.delete(send);
        stop();
      };
    },
  });
  const asked = new Map<string, Watchable<readonly LedgerEvent[]>>();
  const held: Partial<Ledger> = {
    since: (from) => {
      const same = asked.get(from) ?? since(from);
      asked.set(from, same);
      return same;
    },
    between: async (from, to) => [
      ...(await ledger.between(from, to)),
      ...waiting().filter(({ claimedOn }) => claimedOn >= from && claimedOn <= to),
    ],
    append: (draft) => {
      const event = claim({ ...draft, eventId: draft.eventId ?? 'no-id' });
      return { event, saved: hold(() => ledger.append(draft), event) };
    },
  };
  Object.assign(repository, {
    ledger: { ...ledger, ...held },
    cards: {
      ...cards,
      addSpend: (...args: Parameters<typeof cards.addSpend>) => hold(() => cards.addSpend(...args)),
    },
    sync: {
      watch(onValue: (status: SyncStatus) => void) {
        const send = () => onValue(sync);
        listeners.add(send);
        send();
        return () => listeners.delete(send);
      },
    },
  });

  if (pending) {
    const event = claim(pending);
    const { type: _type, updatedBy: _by, updatedAt: _at, ...draft } = event;
    hold(() => ledger.append(draft), event).catch(() => undefined);
    sync = 'offline';
  }

  const answer = (each: (write: Write) => void) => {
    const answered = writes;
    writes = [];
    sync = 'synced';
    answered.forEach(each);
    tell();
  };
  return {
    accept: () =>
      answer((write) => {
        write.apply();
        write.resolve();
      }),
    refuse: () => answer((write) => write.reject(new Error('The server refused it.'))),
    setSync(status) {
      sync = status;
      tell();
    },
  };
}
