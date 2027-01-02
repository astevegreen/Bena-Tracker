// The purchases that this device logged as spend. Nothing in the household's record carries their ids, so the device
// remembers them, for each household and member apart.
import type { HouseholdRepository } from '../../data/repository.ts';

/** By the id of the capture: whether the write is known to be saved. */
export type Marks = ReadonlyMap<string, boolean>;

/** From before the key named its owner: it may hold somebody else's. */
const OLD_KEY = 'bena:captures-logged';
const KEPT = 500;

export const marksKey = ({
  householdId,
  memberId,
}: Pick<HouseholdRepository, 'householdId' | 'memberId'>) =>
  `${OLD_KEY}:${householdId}/${memberId}`;

export function dropOldMarks(): void {
  try {
    localStorage.removeItem(OLD_KEY);
  } catch {
    // Without storage there are none.
  }
}

export function readMarks(key: string): Marks {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
    if (!Array.isArray(stored)) return new Map();
    return new Map(
      stored.flatMap((mark: { id?: unknown; saved?: unknown } | null) =>
        typeof mark?.id === 'string' ? [[mark.id, mark.saved === true] as const] : [],
      ),
    );
  } catch {
    return new Map();
  }
}

/** `marks` with one more, the newest, or with one less. */
export function changed(marks: Marks, id: string, saved: boolean | null): Marks {
  const next = new Map(marks);
  next.delete(id);
  if (saved !== null) next.set(id, saved);
  return next;
}

export function storeMark(key: string, id: string, saved: boolean | null): void {
  try {
    // From the store and not from memory: another tab may have added its own.
    const kept = [...changed(readMarks(key), id, saved)].slice(-KEPT);
    localStorage.setItem(key, JSON.stringify(kept.map(([of, is]) => ({ id: of, saved: is }))));
  } catch {
    // Without storage it is remembered until the page closes.
  }
}
