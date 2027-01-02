// The one reading of the ledger, used by the app and the Worker. It depends only on which events there are: not on
// their order, and not on how often one arrives.
import type { Cents, ClaimEvent, ClaimTarget, EventId, LedgerEvent } from '../domain/index.ts';

/** Events with the same key add up. Two targets have the same key exactly when all four fields match. */
export function claimGroupKey(target: ClaimTarget): string {
  // JSON, because an id may hold whatever character would otherwise separate them.
  return JSON.stringify([
    target.cardInstanceId,
    target.benefitId,
    target.memberId ?? null,
    target.periodKey,
  ]);
}

export interface ClaimGroup extends ClaimTarget {
  key: string;
  /** What has posted. */
  claimedCents: Cents;
  /** What hasn't posted yet. Not part of `claimedCents`. */
  pendingCents: Cents;
  /** Oldest first: by day, then time written, then id. Never empty. */
  claims: ClaimEvent[];
}

export interface LedgerFold {
  /** Claims that no void cancels, in the same order. */
  claims: ClaimEvent[];
  voidedIds: ReadonlySet<EventId>;
  groups: ReadonlyMap<string, ClaimGroup>;
}

/** JSON with every object's keys sorted, so equal events give equal text. */
function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, inner: unknown) =>
    typeof inner === 'object' && inner !== null && !Array.isArray(inner)
      ? Object.fromEntries(Object.entries(inner).toSorted(([a], [b]) => compare(a, b)))
      : inner,
  );
}

// Plain code-unit order: `localeCompare` can differ between devices.
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

const byAge = (a: ClaimEvent, b: ClaimEvent) =>
  compare(a.claimedOn, b.claimedOn) ||
  compare(a.updatedAt, b.updatedAt) ||
  compare(a.eventId, b.eventId);

/**
 * Rules: one event per id (if two differ, the one whose canonical JSON sorts first, so every device picks the same);
 * a void cancels the claim it names, wherever it is in the list; a void of a void, or of an unknown id, does nothing.
 */
export function foldLedger(events: Iterable<LedgerEvent>): LedgerFold {
  const byId = new Map<EventId, LedgerEvent>();
  for (const event of events) {
    const other = byId.get(event.eventId);
    if (!other || compare(canonicalJson(event), canonicalJson(other)) < 0) {
      byId.set(event.eventId, event);
    }
  }

  const claims: ClaimEvent[] = [];
  const named = new Set<EventId>();
  for (const event of byId.values()) {
    if (event.type === 'claim') claims.push(event);
    else named.add(event.voidsEventId);
  }
  // Sorted before anything is built from them, so the set and the map list their entries in one order too.
  claims.sort(byAge);

  const live: ClaimEvent[] = [];
  const voidedIds = new Set<EventId>();
  const groups = new Map<string, ClaimGroup>();
  for (const claim of claims) {
    if (named.has(claim.eventId)) {
      voidedIds.add(claim.eventId);
      continue;
    }
    live.push(claim);
    const key = claimGroupKey(claim);
    let group = groups.get(key);
    if (!group) {
      group = {
        key,
        cardInstanceId: claim.cardInstanceId,
        benefitId: claim.benefitId,
        ...(claim.memberId === undefined ? {} : { memberId: claim.memberId }),
        periodKey: claim.periodKey,
        claimedCents: 0,
        pendingCents: 0,
        claims: [],
      };
      groups.set(key, group);
    }
    group.claims.push(claim);
    if (claim.status === 'pending') group.pendingCents += claim.amountCents;
    else group.claimedCents += claim.amountCents;
  }
  return { claims: live, voidedIds, groups };
}
