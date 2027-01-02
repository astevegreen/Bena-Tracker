// Which waiting purchases are already logged, so that none is logged twice, and which of those are saved, so that
// none leaves the inbox before it is.
import { useEffect } from 'react';
import { useRepository, useSettings } from '../../data/hooks.ts';
import { useLive } from '../../data/live.ts';
import type { SyncStatus } from '../../data/repository.ts';
import type { Watchable } from '../../data/watchable.ts';
import type { Capture } from '../../shared/api/index.ts';
import type { IsoDate, LedgerEvent } from '../../shared/domain/index.ts';
import { dateInZone } from '../../shared/periods/dates.ts';
import { recentLedgerStart } from '../../shared/periods/periods.ts';
import type { Inbox, InboxState } from './store.ts';

const NEVER: Watchable<never> = { watch: () => () => undefined };

/**
 * - `saving`: logged on this device, and the server may still refuse it.
 * - `saved`: it can leave the inbox.
 * - `unknown`: logged as spend, and the app closed before the answer came. Only the member can tell.
 */
export type LoggedState = 'saving' | 'saved' | 'unknown';
/** A capture that isn't in it isn't logged. */
export type Logged = ReadonlyMap<string, LoggedState>;

/** Whether the member still has to decide about it. */
export const isOpen = (logged: Logged, id: string): boolean => {
  const state = logged.get(id);
  return state === undefined || state === 'unknown';
};

/** The day a purchase was made, where the household lives. Never after `today`: a phone's clock can be ahead. */
export function purchaseDay(capture: Capture, timezone: string, today: IsoDate): IsoDate {
  const day = dateInZone(new Date(capture.capturedAt), timezone);
  return day > today ? today : day;
}

/**
 * From a claim in the ledger with the capture's id as its `eventId` (also one since undone or corrected), or from
 * what this device remembers. `null` while the ledger is still loading.
 */
export function useLogged(inbox: Inbox, state: InboxState): Logged | null {
  const { captures: list, marks, writing, confirmed, reads } = state;
  const captures = list ?? [];
  const { ledger, sync } = useRepository();
  const timezone = useSettings().value?.timezone;
  const earliest = captures
    .map((capture) => capture.capturedAt)
    .toSorted()
    .at(0);
  // The day before in any timezone, so that the household's day of the oldest one is covered.
  const from =
    earliest === undefined || timezone === undefined
      ? undefined
      : recentLedgerStart(
          dateInZone(new Date(Date.parse(earliest) - 24 * 60 * 60 * 1000), timezone),
        );
  const events = useLive<readonly LedgerEvent[]>(from === undefined ? NEVER : ledger.since(from));
  const synced = useLive<SyncStatus>(from === undefined ? NEVER : sync).value === 'synced';

  const claimedOn = new Map(
    events.value?.flatMap((e) => (e.type === 'claim' ? [[e.eventId, e.claimedOn] as const] : [])),
  );
  const logged = new Map<string, LoggedState>();
  const unproven: string[] = [];
  for (const { id } of captures) {
    const day = claimedOn.get(id);
    if (writing.has(id)) logged.set(id, 'saving');
    else if (confirmed.has(id) || marks.get(id)) logged.set(id, 'saved');
    else if (day !== undefined) {
      logged.set(id, 'saving');
      unproven.push(`${day} ${id}`);
    } else if (marks.has(id)) logged.set(id, synced ? 'unknown' : 'saving');
  }

  // The ledger shows a claim of this device before the server has it. It is saved when it is still there after the
  // last write was answered. That is asked anew, since a refused one may stay in the live list a moment longer.
  const toProve = synced ? unproven.join('\n') : '';
  useEffect(() => {
    const idsOn = new Map<string, string[]>();
    for (const line of toProve.split('\n').filter(Boolean)) {
      const day = line.slice(0, 10);
      idsOn.set(day, [...(idsOn.get(day) ?? []), line.slice(11)]);
    }
    let active = true;
    for (const [day, ids] of idsOn) {
      ledger.between(day, day).then(
        (found) => {
          if (!active) return;
          const there = new Set(found.map((event) => event.eventId));
          inbox.confirm(ids.filter((id) => there.has(id)));
        },
        // It stays as it is until the next reading of the inbox.
        () => undefined,
      );
    }
    return () => {
      active = false;
    };
  }, [inbox, ledger, toProve, reads]);

  // A ledger that can't be read must not hide the inbox: the write itself then refuses a second claim.
  return captures.length > 0 && events.status === 'loading' ? null : logged;
}
