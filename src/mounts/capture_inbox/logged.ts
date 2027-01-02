// Which waiting purchases are already logged, so that none is logged twice.
import { useRepository, useSettings } from '../../data/hooks.ts';
import { useLive } from '../../data/live.ts';
import type { Watchable } from '../../data/watchable.ts';
import type { Capture } from '../../shared/api/index.ts';
import type { IsoDate, LedgerEvent } from '../../shared/domain/index.ts';
import { dateInZone } from '../../shared/periods/dates.ts';
import { recentLedgerStart } from '../../shared/periods/periods.ts';

const NEVER: Watchable<readonly LedgerEvent[]> = { watch: () => () => undefined };

/** The day a purchase was made, where the household lives. Never after `today`: a phone's clock can be ahead. */
export function purchaseDay(capture: Capture, timezone: string, today: IsoDate): IsoDate {
  const day = dateInZone(new Date(capture.capturedAt), timezone);
  return day > today ? today : day;
}

/**
 * The ids of the captures that are logged: a claim in the ledger with that `eventId` (also one since undone or
 * corrected), or a mark of this device. `null` while the ledger is still loading.
 */
export function useLoggedIds(
  captures: readonly Capture[],
  marked: ReadonlySet<string>,
): ReadonlySet<string> | null {
  const { ledger } = useRepository();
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
  const events = useLive(from === undefined ? NEVER : ledger.since(from));
  if (captures.length === 0) return marked;
  // A ledger that can't be read must not hide the inbox: the write itself then refuses a second claim.
  if (events.status === 'loading') return null;
  const ids = new Set(events.value?.flatMap((e) => (e.type === 'claim' ? [e.eventId] : [])));
  return new Set(captures.map(({ id }) => id).filter((id) => ids.has(id) || marked.has(id)));
}
