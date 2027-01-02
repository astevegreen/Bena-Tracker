// Lists of items, and the cards with their counters.
import {
  FieldPath,
  deleteDoc,
  doc,
  increment,
  setDoc,
  updateDoc,
  type CollectionReference,
  type DocumentReference,
} from 'firebase/firestore';
import type { CardInstance, CardInstanceId, SpendCounterRef } from '../../shared/domain/index.ts';
import type { CardCollection, Collection } from '../repository.ts';
import { copy, patchEntries, readCard, readItem, toStored, type Decode } from './documents.ts';
import { liveQuery, type LiveOptions } from './live.ts';
import type { Sync } from './sync.ts';

export type FieldChange = [path: FieldPath, value: unknown];

/** `updateDoc` by field paths, as rate ids and phrases can have dots. */
export const updateFields = (
  ref: DocumentReference,
  [[path, value], ...rest]: [FieldChange, ...FieldChange[]],
) => updateDoc(ref, path, value, ...rest.flat());

export const counterPath = (counter: SpendCounterRef, ...inside: string[]) =>
  counter.kind === 'signup_bonus'
    ? new FieldPath('signupBonus', 'spend', ...inside)
    : new FieldPath('spendByPeriod', counter.periodKey, ...inside);

export function createCollection<T extends { id: string }>(
  ref: CollectionReference,
  { send }: Sync,
  options: LiveOptions,
  decode: Decode<T> = readItem,
): Collection<T> {
  return {
    ...liveQuery(ref, decode, options),
    put: (item) => send(() => setDoc(doc(ref, item.id), toStored(item))),
    patch(id, patch) {
      const [first, ...rest] = patchEntries(patch).map(([key, value]): FieldChange => [
        new FieldPath(key),
        value,
      ]);
      return first ? send(() => updateFields(doc(ref, id), [first, ...rest])) : Promise.resolve();
    },
    remove: (id) => send(() => deleteDoc(doc(ref, id))),
  };
}

/** The cards as the last snapshot had them, for writes that depend on one. */
export interface CardMirror {
  /** Resolves with the first snapshot, or when there won't be one. */
  ready: Promise<void>;
  isReady(): boolean;
  /** `null`: there is no such card. `undefined`: not known. */
  get(id: CardInstanceId): CardInstance | null | undefined;
  stop(): void;
}

/** Every screen shows the cards, and equal listeners share one, so this one costs nothing of its own. */
export function mirrorCards(cards: Collection<CardInstance>): CardMirror {
  let known: Map<CardInstanceId, CardInstance> | undefined;
  let settled = false;
  let settle: () => void = () => undefined;
  const ready = new Promise<void>((resolve) => {
    settle = () => {
      settled = true;
      resolve();
    };
  });
  const stop = cards.watch((all) => {
    known = new Map(all.map((card) => [card.id, card]));
    settle();
  }, settle);
  return {
    ready,
    isReady: () => settled,
    get: (id) => (known ? (known.get(id) ?? null) : undefined),
    stop,
  };
}

const NO_BONUS = 'This card has no sign-up bonus.';

export function createCards(
  ref: CollectionReference,
  sync: Sync,
  options: LiveOptions,
  now: () => Date,
): { cards: CardCollection; mirror: CardMirror } {
  const items = createCollection(ref, sync, options, readCard);
  const mirror = mirrorCards(items);

  const change = (id: CardInstanceId, ...changes: [FieldChange, ...FieldChange[]]) =>
    sync.send(() => updateFields(doc(ref, id), changes));
  const hasNoBonus = (id: CardInstanceId) => {
    const card = mirror.get(id);
    return card !== undefined && card !== null && !card.signupBonus;
  };
  const entry = (path: string[], value: unknown): FieldChange => {
    const [[, stored] = ['', value]] = patchEntries({ value });
    return [new FieldPath(...path), stored];
  };

  const cards: CardCollection = {
    ...items,
    setQuarterActivated: (id, quarter, activated) =>
      change(id, entry(['activatedQuarters', quarter], activated)),
    setCapReached: (id, rateId, periodKey, reached) =>
      change(id, entry(['capReached', rateId, periodKey], reached)),
    setRotatingCategories: (id, quarter, categoryIds) =>
      change(id, entry(['rotatingCategories', quarter], categoryIds)),
    setChosenCategories: (id, rateId, categoryIds) =>
      change(id, entry(['chosenCategories', rateId], categoryIds)),
    patchSignupBonus(id, patch) {
      if (hasNoBonus(id)) return Promise.reject(new Error(NO_BONUS));
      const [first, ...rest] = patchEntries(patch).flatMap(([key, value]): FieldChange[] =>
        // Only purchases and statements change the counter.
        key === 'spend' ? [] : [[new FieldPath('signupBonus', key), value]],
      );
      return first ? change(id, first, ...rest) : Promise.resolve();
    },
    calibrateSpend(id, counter, cents, asOf) {
      if (counter.kind === 'signup_bonus' && hasNoBonus(id))
        return Promise.reject(new Error(NO_BONUS));
      return change(id, [counterPath(counter), copy({ cents, asOf, setAt: now().toISOString() })]);
    },
    addSpend(id, counters, cents) {
      const sums = new Increments();
      for (const counter of counters) {
        if (counter.kind === 'signup_bonus' && hasNoBonus(id)) continue;
        sums.add(counter, cents);
      }
      const [first, ...rest] = sums.changes();
      return first ? change(id, first, ...rest) : Promise.resolve();
    },
  };
  return { cards, mirror };
}

/** What one write adds to one card's counters: each counter once, and no sum of zero. */
export class Increments {
  #sums = new Map<string, { counter: SpendCounterRef; cents: number }>();

  add(counter: SpendCounterRef, cents: number): void {
    const key = counter.kind === 'signup_bonus' ? 'bonus' : `period ${counter.periodKey}`;
    const sum = (this.#sums.get(key)?.cents ?? 0) + cents;
    this.#sums.set(key, { counter, cents: sum });
  }

  has(kind: SpendCounterRef['kind']): boolean {
    return this.#nonzero().some(({ counter }) => counter.kind === kind);
  }

  drop(kind: SpendCounterRef['kind']): void {
    for (const [key, { counter }] of this.#sums) if (counter.kind === kind) this.#sums.delete(key);
  }

  changes(): FieldChange[] {
    return this.#nonzero().map(({ counter, cents }) => [
      counterPath(counter, 'cents'),
      increment(cents),
    ]);
  }

  // Not `increment(-0)`, which would turn the counter into a fraction type that the rules refuse.
  #nonzero() {
    return [...this.#sums.values()].filter(({ cents }) => cents !== 0);
  }
}
