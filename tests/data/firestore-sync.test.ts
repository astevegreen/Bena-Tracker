// What counts as not saved yet: also what the SDK doesn't hold, and what comes in while someone waits.
import { beforeEach, expect, test, vi } from 'vitest';
import type { DocumentReference } from 'firebase/firestore';
import { createSync } from '../../src/data/firestore/sync.ts';

const sdk = vi.hoisted(() => ({
  /** Answers for each wait on what the SDK holds. */
  waits: [] as (() => void)[],
  connected: (() => undefined) as () => void,
}));
vi.mock('firebase/firestore', () => ({
  waitForPendingWrites: () => new Promise<void>((resolve) => sdk.waits.push(resolve)),
  onSnapshot: (_ref: unknown, _options: unknown, next: (snapshot: unknown) => void) => {
    sdk.connected = () => next({ metadata: { fromCache: false } });
    return () => undefined;
  },
}));

const turn = () => new Promise((resolve) => setTimeout(resolve));
const sdkIsDone = async () => {
  for (const done of sdk.waits.splice(0)) done();
  await turn();
};
const open = () => createSync({ firestore: {} } as DocumentReference);
const later = () => {
  let end: () => void = () => undefined;
  const work = new Promise<void>((resolve) => {
    end = resolve;
  });
  return { work, end };
};

beforeEach(() => {
  sdk.waits = [];
});

test('is saving while there is work that the SDK does not know of', async () => {
  const sync = open();
  const seen: string[] = [];
  sync.watch((status) => seen.push(status));
  sdk.connected();
  await sdkIsDone();
  expect(seen.at(-1)).toBe('synced');
  const { work, end } = later();
  void sync.hold(work);
  expect(seen.at(-1)).toBe('saving');
  end();
  await turn();
  expect(seen.at(-1)).toBe('synced');
});

test('settles only when that work and the SDK are both done, whatever came of it', async () => {
  const sync = open();
  const settled = vi.fn();
  const { work, end } = later();
  const refused = sync.hold(work.then(() => Promise.reject(new Error('refused'))));
  void sync.settled().then(settled);
  await sdkIsDone();
  expect(settled).not.toHaveBeenCalled();
  end();
  await expect(refused).rejects.toThrow('refused');
  await turn();
  expect(settled).not.toHaveBeenCalled();
  await sdkIsDone();
  expect(settled).toHaveBeenCalledOnce();
});

test('waits for what was entered meanwhile too', async () => {
  const sync = open();
  await sdkIsDone();
  const settled = vi.fn();
  void sync.settled().then(settled);
  await turn();
  const { work, end } = later();
  void sync.send(() => work);
  await sdkIsDone();
  expect(settled).not.toHaveBeenCalled();
  end();
  await sdkIsDone();
  expect(settled).toHaveBeenCalledOnce();
});
