// What restoring a checked file would do to the household as it is now, worked out before anything is written. A
// restore adds and replaces, and deletes nothing. This follows `restoreBackup` in src/data/repository.ts.
import {
  MAX_ALIASES,
  SCHEMA_VERSION,
  type HouseholdBackup,
  type HouseholdData,
  type HouseholdSettings,
  type LedgerEvent,
  type MemberId,
} from '../shared/domain/index.ts';
import { restoredSpend } from '../shared/ledger/spend.ts';
import { sameTarget, type CheckedBackup } from './check.ts';

export interface RestoreRow {
  label: string;
  added: number;
  replaced: number;
  unchanged: number;
}

export interface RestorePlan {
  /** Each stops the restore. */
  problems: string[];
  /** Worth knowing before confirming. */
  warnings: string[];
  /** One per kind of record that the file has. */
  rows: RestoreRow[];
  ledger: { newClaims: number; newUndos: number; alreadyHere: number };
  /** The household settings that would change. */
  settingsChanges: string[];
  changesNothing: boolean;
  /** What to hand to `restoreBackup`. */
  backup: HouseholdBackup;
}

const SETTING_NAMES: Record<Exclude<keyof HouseholdSettings, 'id'>, string> = {
  name: 'Household name',
  timezone: 'Time zone',
  feeWaived: 'Fee-waived mode',
  homeArea: 'Home area',
};

export function planRestore(
  current: HouseholdData,
  checked: CheckedBackup,
  memberId: MemberId,
): RestorePlan {
  const problems: string[] = [];
  const warnings: string[] = [];

  const settings: HouseholdSettings = checked.partial
    ? { ...current.settings, ...checked.data.settings, id: current.settings.id }
    : { ...checked.data.settings, id: current.settings.id };
  const settingsChanges = (Object.keys(SETTING_NAMES) as (keyof typeof SETTING_NAMES)[])
    .filter((key) => settings[key] !== current.settings[key])
    .map((key) => SETTING_NAMES[key]);

  const { events, counts, orphans, mismatched, differing } = planLedger(
    current.ledger,
    checked.data.ledger ?? [],
  );
  if (mismatched > 0) {
    problems.push(
      `${plural(mismatched, 'undo entry', 'undo entries')} in the file don’t match the claim they name here.`,
    );
  }
  if (orphans > 0) {
    warnings.push(
      `${plural(orphans, 'undo entry', 'undo entries')} name a claim that is neither in the file nor here, and will be left out.`,
    );
  }
  if (differing > 0) {
    warnings.push(
      `${plural(differing, 'log entry', 'log entries')} in the file differ from the one here with the same id. The log can’t be edited, so the one here is kept.`,
    );
  }

  const data: HouseholdData = {
    settings,
    members: checked.data.members ?? [],
    cards: checked.data.cards ?? [],
    ledger: events,
    vouchers: checked.data.vouchers ?? [],
    offers: checked.data.offers ?? [],
    diningSpots: checked.data.diningSpots ?? [],
    enrollments: checked.data.enrollments ?? [],
    aliases: checked.data.aliases ?? [],
    // Each person's own settings are theirs alone.
    preferences: (checked.data.preferences ?? []).filter((p) => p.id === memberId),
  };

  // The cards as they will be stored: their counters brought up to date with what was logged here since.
  const known = new Set(current.ledger.map((event) => event.eventId));
  const merged = [...current.ledger, ...events.filter((event) => !known.has(event.eventId))];
  const cardsAfter = data.cards.map((card) => restoredSpend(card, events, merged));
  // A hand-written file often has a card without its log. Its counters may already hold what was logged here.
  const topped = cardsAfter.filter(
    (card, i) => canonical(card) !== canonical(data.cards[i]),
  ).length;
  if (checked.partial && topped > 0) {
    warnings.push(
      `Spend logged here will be added to the counters the file gives for ${plural(topped, 'card')}. If the file’s figures already include it, add those claims to the file, or take the counters out.`,
    );
  }

  const rows = [
    row('People', current.members, data.members),
    row('Cards', current.cards, cardsAfter),
    row('Vouchers', current.vouchers, data.vouchers),
    row('Offers', current.offers, data.offers),
    row('Restaurants', current.diningSpots, data.diningSpots),
    row('Enrollments', current.enrollments, data.enrollments),
    row(
      'Learned phrases',
      current.aliases,
      data.aliases,
      (here, incoming) =>
        // A member's correction is never replaced by a model's answer.
        here.source === 'member' && incoming.source === 'ai',
    ),
    row('Your personal settings', current.preferences, data.preferences),
  ].filter((r) => r.added + r.replaced + r.unchanged > 0);

  const phrases = new Set([...current.aliases, ...data.aliases].map((alias) => alias.id)).size;
  if (phrases > MAX_ALIASES) {
    warnings.push(
      `A household keeps ${MAX_ALIASES} learned phrases, so the ${plural(phrases - MAX_ALIASES, 'one')} used longest ago will be dropped.`,
    );
  }

  const dangling = danglingReferences(current, data);
  // A hand-written file with a mistyped id would put entries in the log that can never be removed.
  (checked.partial ? problems : warnings).push(...dangling);

  for (const name of sameNames(current, data)) {
    warnings.push(
      `The file has a person named ${name} who is a different record from the ${name} here. Both will be listed.`,
    );
  }

  return {
    problems,
    warnings,
    rows,
    ledger: counts,
    settingsChanges,
    changesNothing:
      settingsChanges.length === 0 &&
      counts.newClaims + counts.newUndos === 0 &&
      rows.every((r) => r.added + r.replaced === 0),
    backup: { schemaVersion: SCHEMA_VERSION, exportedAt: checked.exportedAt, data },
  };
}

export const plural = (count: number, one: string, many = `${one}s`): string =>
  `${count} ${count === 1 ? one : many}`;

function planLedger(here: readonly LedgerEvent[], file: readonly LedgerEvent[]) {
  const byId = new Map(here.map((event) => [event.eventId, event]));
  const claims = new Map(
    [...file, ...here].flatMap((e) => (e.type === 'claim' ? [[e.eventId, e] as const] : [])),
  );
  const undoneHere = new Map(
    here.flatMap((e) => (e.type === 'void' ? [[e.voidsEventId, e.eventId] as const] : [])),
  );
  const events: LedgerEvent[] = [];
  const counts = { newClaims: 0, newUndos: 0, alreadyHere: 0 };
  let orphans = 0;
  let mismatched = 0;
  let differing = 0;
  for (const event of file) {
    if (event.type === 'claim') {
      events.push(event);
      const existing = byId.get(event.eventId);
      if (!existing) counts.newClaims++;
      else {
        counts.alreadyHere++;
        if (canonical(withoutAuthor(existing)) !== canonical(withoutAuthor(event))) differing++;
      }
      continue;
    }
    const undone = claims.get(event.voidsEventId);
    const undoHere = undoneHere.get(event.voidsEventId);
    if (!undone) orphans++;
    else if (!sameTarget(undone, event)) mismatched++;
    else if (undoHere !== undefined) {
      counts.alreadyHere++;
      // Under the id it has here, so it isn't added twice. It stays in the file's list, which says which of
      // its claims the file's counters leave out.
      events.push({ ...event, eventId: undoHere });
    } else {
      counts.newUndos++;
      events.push(event);
    }
  }
  return { events, counts, orphans, mismatched, differing };
}

/** A restore writes whoever restores as the author, so authors don't make two entries differ. */
function withoutAuthor(event: LedgerEvent) {
  const { updatedBy: _, originalUpdatedBy: _first, ...rest } = event;
  return rest;
}

/** Equal records give equal text, whatever the order of their keys. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, inner: unknown) =>
    typeof inner === 'object' && inner !== null && !Array.isArray(inner)
      ? Object.fromEntries(Object.entries(inner).toSorted(([a], [b]) => (a < b ? -1 : 1)))
      : inner,
  );
}

function row<T extends { id: string }>(
  label: string,
  here: readonly T[],
  file: readonly T[],
  keepsOwn: (here: T, incoming: T) => boolean = () => false,
): RestoreRow {
  const byId = new Map(here.map((item) => [item.id, item]));
  const counts = { label, added: 0, replaced: 0, unchanged: 0 };
  for (const item of file) {
    const existing = byId.get(item.id);
    if (!existing) counts.added++;
    else if (keepsOwn(existing, item) || canonical(existing) === canonical(item))
      counts.unchanged++;
    else counts.replaced++;
  }
  return counts;
}

/** Records that point at a card or a person that neither the file nor the household has. */
function danglingReferences(current: HouseholdData, file: HouseholdData): string[] {
  const cards = new Set([...current.cards, ...file.cards].map((card) => card.id));
  const members = new Set([...current.members, ...file.members].map((member) => member.id));
  // What is here already is no news: only what the file would add.
  const here = new Set(current.ledger.map((event) => event.eventId));
  const newEvents = file.ledger.filter((event) => !here.has(event.eventId));

  const found: string[] = [];
  const check = (
    one: string,
    many: string,
    records: readonly { cards?: (string | undefined)[]; members?: (string | undefined)[] }[],
  ) => {
    const lost = (ids: (string | undefined)[] | undefined, known: Set<string>) =>
      ids?.some((id) => id !== undefined && !known.has(id)) === true;
    const noCard = records.filter((r) => lost(r.cards, cards)).length;
    const noPerson = records.filter((r) => lost(r.members, members)).length;
    const name = (count: number) => (count === 1 ? `1 ${one} names` : `${count} ${many} name`);
    if (noCard > 0) found.push(`${name(noCard)} a card that is neither in the file nor here.`);
    if (noPerson > 0) found.push(`${name(noPerson)} a person who is neither in the file nor here.`);
  };

  check(
    'card',
    'cards',
    file.cards.map((c) => ({
      members: [c.cardholderId, ...c.carriedBy, ...(c.perCardholderMemberIds ?? [])],
    })),
  );
  check(
    'log entry',
    'log entries',
    newEvents.map((e) => ({
      cards: [e.cardInstanceId],
      members: [e.memberId, e.updatedBy, e.originalUpdatedBy],
    })),
  );
  check(
    'voucher',
    'vouchers',
    file.vouchers.map((v) => ({ cards: [v.cardInstanceId], members: [v.memberId] })),
  );
  check(
    'offer',
    'offers',
    file.offers.map((o) => ({ cards: [o.cardInstanceId] })),
  );
  check(
    'restaurant',
    'restaurants',
    file.diningSpots.map((s) => ({ members: [s.addedBy] })),
  );
  check(
    'enrollment',
    'enrollments',
    file.enrollments.map((e) => ({ cards: [e.cardInstanceId], members: [e.memberId] })),
  );
  return found;
}

/** Names that would be listed twice: a new record with the name of one that is here. */
function sameNames(current: HouseholdData, file: HouseholdData): string[] {
  const ids = new Set(current.members.map((member) => member.id));
  const names = new Set(current.members.map((member) => member.name.trim().toLowerCase()));
  return file.members
    .filter((member) => !ids.has(member.id) && names.has(member.name.trim().toLowerCase()))
    .map((member) => member.name);
}
