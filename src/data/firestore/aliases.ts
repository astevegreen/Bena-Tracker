// The learned phrases, all in one document: one read instead of up to 500.
import {
  deleteField,
  getDocFromCache,
  getDocFromServer,
  setDoc,
  type DocumentData,
  type DocumentReference,
} from 'firebase/firestore';
import { MAX_ALIASES, aliasesToEvict, type LearnedAlias } from '../../shared/domain/index.ts';
import type { AliasCollection } from '../repository.ts';
import { copy, readAliases } from './documents.ts';
import { isRefusal, withRetries } from './errors.ts';
import { liveDocument, type LiveOptions } from './live.ts';
import type { Sync } from './sync.ts';

export interface Aliases extends AliasCollection {
  /** Adds a backup's phrases, all in one write. */
  restore(from: readonly LearnedAlias[]): Promise<void>;
}

type Edit = (all: LearnedAlias[]) => LearnedAlias[];

const SOURCES = ['ai', 'member'] as const;

const sameEntry = (entry: unknown, { categoryIds, lastUsedOn }: LearnedAlias) =>
  JSON.stringify([
    (entry as Partial<LearnedAlias>)?.categoryIds,
    (entry as Partial<LearnedAlias>)?.lastUsedOn,
  ]) === JSON.stringify([categoryIds, lastUsedOn]);

/**
 * What to merge into the document so that it holds `wanted`. Only phrases that `data` has are deleted, and `gone`: one
 * that another device has just added stays. That also clears what is no use and still counts towards the limit: half an
 * entry, and a model's answer for a phrase that a member corrected.
 */
export function aliasChanges(
  data: DocumentData | undefined,
  wanted: readonly LearnedAlias[],
  gone: readonly string[] = [],
): DocumentData | undefined {
  const changes = SOURCES.flatMap((source) => {
    const stored = new Map(Object.entries((data?.[source] as object | undefined) ?? {}));
    const kept = new Map(wanted.flatMap((a) => (a.source === source ? [[a.id, a] as const] : [])));
    const entries = [
      ...[...stored.keys(), ...gone].flatMap((id) => (kept.has(id) ? [] : [[id, deleteField()]])),
      ...[...kept].flatMap(([id, alias]) =>
        sameEntry(stored.get(id), alias)
          ? []
          : [[id, copy({ categoryIds: alias.categoryIds, lastUsedOn: alias.lastUsedOn })]],
      ),
    ];
    return entries.length > 0 ? [[source, Object.fromEntries(entries) as DocumentData]] : [];
  });
  return changes.length > 0 ? (Object.fromEntries(changes) as DocumentData) : undefined;
}

const putAlias = (all: LearnedAlias[], alias: LearnedAlias): LearnedAlias[] => {
  const old = all.find((other) => other.id === alias.id);
  if (old?.source === 'member' && alias.source === 'ai') return all;
  return [...all.filter((other) => other !== old), alias];
};

const without = (all: LearnedAlias[], ids: string[]) => {
  const evicted = new Set(ids);
  return all.filter((alias) => !evicted.has(alias.id));
};

const saving =
  (alias: LearnedAlias): Edit =>
  (all) => {
    const next = putAlias(all, alias);
    return next === all ? all : without(next, aliasesToEvict(all, alias));
  };

/** All at once and not one by one: evicting on the way would make a second restore end differently. */
const restoring =
  (from: readonly LearnedAlias[]): Edit =>
  (all) => {
    const merged = from.filter((alias) => alias.id !== '').reduce(putAlias, all);
    // Room for one more than the limit, as the function also counts a phrase that is about to come in.
    const incoming: LearnedAlias = { id: '', categoryIds: [], source: 'ai', lastUsedOn: '' };
    return without(merged, aliasesToEvict(merged, incoming, MAX_ALIASES + 1));
  };

export function createAliases(
  ref: DocumentReference,
  { hold, send }: Sync,
  options: LiveOptions,
): Aliases {
  // One after another, since each edit depends on what the one before left. Not on its answer from the server, which
  // may take days.
  let queue: Promise<unknown> = Promise.resolve();

  const fromServer = async () => (await withRetries(() => getDocFromServer(ref))).data();
  /** What this device has, its own unsent changes included. */
  const nearest = async () => {
    try {
      return (await getDocFromCache(ref)).data();
    } catch {
      // Never loaded here. Without a connection either, the phrase is merged into whatever there is.
      return getDocFromServer(ref).then(
        (snapshot) => snapshot.data(),
        () => undefined,
      );
    }
  };

  function edit(change: Edit, gone: readonly string[] = [], read = nearest): Promise<void> {
    const write = (data: DocumentData | undefined) => {
      const changes = aliasChanges(data, change(readAliases(data)), gone);
      return changes ? send(() => setDoc(ref, changes, { merge: true })) : Promise.resolve();
    };
    const started = queue.then(async () => {
      const answer = write(await read());
      // Inside an object, so that the queue doesn't wait for it.
      return { answer };
    });
    queue = started.catch(() => undefined);
    const saved = started
      .then(({ answer }) => answer)
      .catch(async (error: unknown) => {
        if (!isRefusal(error)) throw error;
        // Another device filled the cache meanwhile: work out again what has to go.
        const data = await fromServer().catch(() => {
          throw error;
        });
        await write(data);
      });
    return hold(saved);
  }

  return {
    ...liveDocument(
      ref,
      (snapshot): readonly LearnedAlias[] => readAliases(snapshot.data()),
      options,
    ),
    save(alias) {
      if (alias.id === '') return Promise.resolve();
      return edit(saving(copy(alias)));
    },
    touch: (id, on) =>
      edit((all) =>
        all.map((alias) =>
          alias.id === id && alias.lastUsedOn < on ? { ...alias, lastUsedOn: on } : alias,
        ),
      ),
    remove: (id) => (id === '' ? Promise.resolve() : edit((all) => without(all, [id]), [id])),
    restore: (from) => edit(restoring(copy(from)), [], fromServer),
  };
}
