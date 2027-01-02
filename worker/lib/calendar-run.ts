// What the calendar job and the weekly message both need in a daily run, worked out once for both: a run has 10 ms of
// CPU. Everything is kept by the run's own `JobInput`, so nothing outlives the run.
import { readReminders, type Reminders } from '../../src/shared/calendar/index.ts';
import type { Catalog, HouseholdId, MemberId } from '../../src/shared/domain/index.ts';
import type { JobInput } from '../types.ts';
import { loadCatalog } from './catalog.ts';
import { listAllowlist, type StoredHousehold } from './household.ts';

const members = new WeakMap<JobInput, ReadonlySet<string>>();
const catalogs = new WeakMap<JobInput, Catalog>();
const reminders = new WeakMap<JobInput, Map<HouseholdId, Reminders>>();

/** One member of one household, as a key. Neither id can hold a slash. */
export const memberKey = (householdId: HouseholdId, memberId: MemberId): string =>
  `${householdId}/${memberId}`;

/**
 * The `memberKey` of everyone who may sign in now. Ask this, and not the household's list of members: that one can
 * keep a person for the sake of old entries after they lost access.
 *
 * Throws when the list can't be read. Someone who is missing from it may only have an entry with a typing mistake, so
 * do nothing to them that they can't easily put right.
 */
export async function currentMembers(input: JobInput): Promise<ReadonlySet<string>> {
  const known = members.get(input);
  if (known) return known;
  const entries = await listAllowlist(input.env);
  const read = new Set(entries.map((entry) => memberKey(entry.householdId, entry.memberId)));
  members.set(input, read);
  return read;
}

/** A household's reminders for the day of this run. */
export async function remindersFor(
  input: JobInput,
  household: StoredHousehold,
): Promise<Reminders> {
  const known = reminders.get(input) ?? new Map<HouseholdId, Reminders>();
  reminders.set(input, known);
  let made = known.get(household.id);
  if (!made) {
    const catalog = catalogs.get(input) ?? (await loadCatalog(input.env));
    catalogs.set(input, catalog);
    made = readReminders(household.data, catalog, input.now);
    known.set(household.id, made);
  }
  return made;
}

/**
 * The same failure without its text, for the log. An error from working on a household's data can quote it, such as a
 * date that doesn't exist. The kind of error and the lines of code are left.
 */
export function withoutText(error: unknown): Error {
  const known = error instanceof Error ? error : new Error();
  const safe = new Error(known.name);
  safe.stack = [known.name, ...(known.stack?.match(/^ +at .*$/gm) ?? [])].join('\n');
  return safe;
}
