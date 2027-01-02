// The claims ledger: an event and its counters in one batch, and what to do when the server refuses one.
import {
  doc,
  getDocFromServer,
  getDocs,
  query,
  where,
  writeBatch,
  type CollectionReference,
  type QueryConstraint,
} from 'firebase/firestore';
import type {
  CardInstance,
  CardInstanceId,
  ClaimDraft,
  ClaimEvent,
  EventId,
  LedgerEvent,
  MemberId,
  SpendApplied,
  SpendCounterRef,
  VoidEvent,
} from '../../shared/domain/index.ts';
import { correctedSpend, spendToReverse } from '../../shared/ledger/spend.ts';
import { newId, voidIdOf, type Ledger, type Logged } from '../repository.ts';
import type { Watchable } from '../watchable.ts';
import { Increments, type CardMirror } from './collections.ts';
import { copy, eventToStored, readCard, readEvent } from './documents.ts';
import { isRefusal, withRetries } from './errors.ts';
import { liveQuery, type LiveOptions } from './live.ts';
import type { Sync } from './sync.ts';

interface CardChange {
  /** A card of this id must be there: a claim's purchase can't be dropped without a word. */
  required: boolean;
  sums: Increments;
}

/** One atomic write. */
interface Entry {
  claim?: ClaimEvent;
  void?: VoidEvent;
  cards: Map<CardInstanceId, CardChange>;
  /** An earlier write of this session that has to arrive first. */
  after?: Promise<void> | undefined;
}

export interface LedgerOptions {
  events: CollectionReference;
  cards: CollectionReference;
  mirror: CardMirror;
  memberId: MemberId;
  now: () => Date;
  sync: Sync;
  live: LiveOptions;
}

/** A write is tried again after each thing that the server turned out to have differently, and that is two at most. */
const MAX_TRIES = 4;

const refsOf = (spend: SpendApplied): SpendCounterRef[] => [
  ...spend.periodKeys.map((periodKey) => ({ kind: 'period' as const, periodKey })),
  ...(spend.signupBonus ? [{ kind: 'signup_bonus' as const }] : []),
];

const eventsOf = (entry: Entry): LedgerEvent[] =>
  [entry.void, entry.claim].filter((event) => event !== undefined);

export function createLedger(options: LedgerOptions): Ledger {
  const { events, cards, mirror, memberId, now, sync, live } = options;
  // What the ledger has for certain, and what this session has sent without an answer yet. An id that is in either is
  // never written again: the server would refuse it, but until then this device would count the purchase twice.
  const stored = new Map<EventId, LedgerEvent>();
  const sent = new Map<EventId, Logged>();
  const onStored = (event: LedgerEvent) => stored.set(event.eventId, event);

  const known = (id: EventId): Logged | undefined => {
    const event = stored.get(id);
    return sent.get(id) ?? (event && { event, saved: Promise.resolve() });
  };

  function batchOf(entry: Entry) {
    const batch = writeBatch(events.firestore);
    for (const event of eventsOf(entry))
      batch.set(doc(events, event.eventId), eventToStored(event));
    for (const [id, { sums }] of entry.cards) {
      const [first, ...rest] = sums.changes();
      if (first) batch.update(doc(cards, id), ...first, ...rest.flat());
    }
    return batch;
  }

  /** `true` when this call wrote it, `false` when an earlier try had arrived. */
  async function write(entry: Entry): Promise<boolean> {
    for (let attempt = 1; ; attempt++) {
      try {
        await sync.send(() => batchOf(entry).commit());
        return true;
      } catch (error) {
        if (!isRefusal(error) || attempt === MAX_TRIES) throw error;
        // Whatever goes wrong while finding out, the refusal is what happened.
        const next = await afterRefusal(entry).catch(() => 'refused' as const);
        if (next === 'arrived') return false;
        if (next === 'refused') throw error;
      }
    }
  }

  /** "When a write is refused" in docs/firestore-layout.md. `again`: `entry` has been changed to what can be written. */
  async function afterRefusal(entry: Entry): Promise<'arrived' | 'refused' | 'again'> {
    const there = await Promise.all(
      eventsOf(entry).map((event) => exists(doc(events, event.eventId))),
    );
    if (there.every(Boolean)) return 'arrived';
    // Somebody else undid or corrected the claim first, or the correction's id is taken.
    if (there.some(Boolean)) return 'refused';

    if (entry.after) {
      // Refused along with the claim that it undoes. That one may be on its way again.
      await entry.after;
      entry.after = undefined;
      return 'again';
    }

    let changed = false;
    for (const [id, { required, sums }] of entry.cards) {
      if (sums.changes().length === 0) continue;
      const snapshot = await withRetries(() => getDocFromServer(doc(cards, id)));
      if (!snapshot.exists()) {
        if (required) return 'refused';
        entry.cards.delete(id);
        changed = true;
      } else if (sums.has('signup_bonus') && !readCard(id, snapshot.data()).signupBonus) {
        sums.drop('signup_bonus');
        changed = true;
      }
    }
    return changed ? 'again' : 'refused';
  }

  const exists = async (ref: ReturnType<typeof doc>) =>
    (await withRetries(() => getDocFromServer(ref))).exists();

  /**
   * `plan` runs once the cards are known, which they nearly always are: then the write is made before this returns.
   * `events` are the ones that it writes.
   */
  function log(written: LedgerEvent[], plan: () => Entry): Promise<void> {
    let entry: Entry | undefined;
    const start = () => write((entry = plan()));
    const wrote = sync.hold(mirror.isReady() ? start() : mirror.ready.then(start));
    const saved = wrote.then(() => undefined);
    for (const event of written) sent.set(event.eventId, { event, saved });
    const answered = (ours: boolean) => {
      for (const { eventId } of written) sent.delete(eventId);
      if (ours && entry) for (const event of eventsOf(entry)) onStored(event);
    };
    wrote.then(answered, () => answered(false));
    return saved;
  }

  const claimFrom = (draft: ClaimDraft): ClaimEvent => ({
    ...copy(draft),
    type: 'claim',
    eventId: draft.eventId ?? newId(),
    updatedBy: memberId,
    updatedAt: now().toISOString(),
  });
  const voidOf = (claim: ClaimEvent): VoidEvent => ({
    type: 'void',
    eventId: voidIdOf(claim),
    voidsEventId: claim.eventId,
    cardInstanceId: claim.cardInstanceId,
    benefitId: claim.benefitId,
    ...(claim.memberId !== undefined && { memberId: claim.memberId }),
    periodKey: claim.periodKey,
    claimedOn: claim.claimedOn,
    updatedBy: memberId,
    updatedAt: now().toISOString(),
  });
  /** The ledger's own copy when this device has it: a form may hand over a claim that it changed. */
  const original = (claim: ClaimEvent): ClaimEvent => {
    const event = known(claim.eventId)?.event;
    return event?.type === 'claim' ? event : claim;
  };

  const changeFor = (entry: Entry, id: CardInstanceId): CardChange => {
    const change = entry.cards.get(id) ?? { required: false, sums: new Increments() };
    entry.cards.set(id, change);
    return change;
  };
  const addSpend = (entry: Entry, { cardInstanceId, spend }: ClaimEvent) => {
    if (!spend) return;
    const change = changeFor(entry, cardInstanceId);
    change.required = true;
    const card = mirror.get(cardInstanceId);
    for (const ref of refsOf(spend)) {
      if (ref.kind === 'signup_bonus' && card && !card.signupBonus) continue;
      change.sums.add(ref, spend.cents);
    }
  };
  const reverseSpend = (entry: Entry, claim: ClaimEvent) => {
    const { cardInstanceId, spend } = claim;
    const card = mirror.get(cardInstanceId);
    if (!spend || card === null) return;
    const { sums } = changeFor(entry, cardInstanceId);
    for (const ref of card ? spendToReverse(claim, card) : refsOf(spend))
      sums.add(ref, -spend.cents);
  };
  const correct = (claim: ClaimEvent, old: ClaimEvent): ClaimEvent => {
    const card: CardInstance | null | undefined = mirror.get(claim.cardInstanceId);
    return claim.spend && card && old.cardInstanceId === card.id
      ? { ...claim, spend: correctedSpend(old, card, claim.spend) }
      : claim;
  };

  // One object per question, for `useLive`.
  const questions = new Map<string, Watchable<readonly LedgerEvent[]>>();
  const ask = (...constraints: [key: string, ...QueryConstraint[]]) => {
    const [key, ...filters] = constraints;
    const same = questions.get(key);
    if (same) return same;
    const watchable = liveQuery(query(events, ...filters), readEvent, { ...live, onStored });
    questions.set(key, watchable);
    return watchable;
  };

  return {
    since: (from) => ask(JSON.stringify(['since', from]), where('claimedOn', '>=', from)),
    ofBenefit: (cardInstanceId, benefitId) =>
      ask(
        JSON.stringify(['benefit', cardInstanceId, benefitId]),
        where('cardInstanceId', '==', cardInstanceId),
        where('benefitId', '==', benefitId),
      ),
    // From the server with what is not sent yet, and without a connection from this device's cache.
    async between(from, to) {
      const found = await getDocs(
        query(events, where('claimedOn', '>=', from), where('claimedOn', '<=', to)),
      );
      return found.docs.map((each) => {
        const event = readEvent(each.id, each.data());
        if (!each.metadata.hasPendingWrites) onStored(event);
        return event;
      });
    },
    append(draft) {
      const claim = claimFrom(draft);
      const same = known(claim.eventId);
      if (same)
        return { event: same.event.type === 'claim' ? same.event : claim, saved: same.saved };
      const saved = log([claim], () => {
        const entry: Entry = { claim, cards: new Map() };
        addSpend(entry, claim);
        return entry;
      });
      return { event: claim, saved };
    },
    void(claim) {
      const same = known(voidIdOf(claim));
      if (same) return same;
      const old = original(claim);
      const event = voidOf(old);
      const after = sent.get(old.eventId)?.saved;
      const saved = log([event], () => {
        const entry: Entry = { void: event, cards: new Map(), after };
        reverseSpend(entry, old);
        return entry;
      });
      return { event, saved };
    },
    replace(claim, draft) {
      const old = original(claim);
      const event = correct(claimFrom(draft), old);
      const undone = known(voidIdOf(old));
      const logged = known(event.eventId);
      // The same correction again, as in a retry.
      if (undone && logged?.event.type === 'claim')
        return { event: logged.event, saved: logged.saved };
      if (undone) return refuse(event, 'This claim was already undone or corrected.');
      if (logged) return refuse(event, 'The correction needs an id of its own.');
      const voided = voidOf(old);
      const after = sent.get(old.eventId)?.saved;
      const saved = log([voided, event], () => {
        const corrected = correct(event, old);
        const entry: Entry = { void: voided, claim: corrected, cards: new Map(), after };
        reverseSpend(entry, old);
        addSpend(entry, corrected);
        return entry;
      });
      return { event, saved };
    },
  };
}

const refuse = (event: ClaimEvent, reason: string): Logged<ClaimEvent> => ({
  event,
  saved: Promise.reject(new Error(reason)),
});
