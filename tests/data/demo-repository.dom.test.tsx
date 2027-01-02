import { afterEach, expect, it, vi } from 'vitest';
import { createDemoRepository } from '../../src/data/demo/repository.ts';
import { localStorageStore } from '../../src/data/demo/storage.ts';
import { eventually, observe } from './contract/harness.ts';
import { ROBIN, fixtureHousehold } from './fixture.ts';

const KEY = 'demo-test';
const open = () =>
  createDemoRepository({
    seed: () => ({ data: fixtureHousehold(), memberId: ROBIN, diningSearches: [] }),
    store: localStorageStore(KEY),
  });

afterEach(() => {
  vi.restoreAllMocks();
});

it('keeps the demo in localStorage', async () => {
  await open().settings.patch({ name: 'Renamed' });
  expect(localStorage.getItem(KEY)).toContain('Renamed');
  expect((await eventually(open().settings)).name).toBe('Renamed');
});

it("takes over another tab's change, and its clearing of everything", async () => {
  const first = open();
  const watcher = observe(first.settings);
  // jsdom, like a browser, sends the event to other windows only.
  await open().settings.patch({ name: 'Other tab' });
  window.dispatchEvent(new StorageEvent('storage', { key: 'something-else' }));
  expect(watcher.values).toHaveLength(1);
  window.dispatchEvent(new StorageEvent('storage', { key: KEY }));
  expect(watcher.values.at(-1)?.name).toBe('Other tab');
  localStorage.clear();
  window.dispatchEvent(new StorageEvent('storage', { key: null }));
  expect(watcher.values.at(-1)).toEqual(fixtureHousehold().settings);

  await first.close();
  localStorage.setItem(KEY, 'changed');
  window.dispatchEvent(new StorageEvent('storage', { key: KEY }));
  expect(watcher.values).toHaveLength(3);
});

it('does not overwrite what another tab saved before its event arrived', async () => {
  const first = open();
  await open().settings.patch({ name: 'Other tab' });
  await first.offers.remove('offer-1');
  expect((await eventually(open().settings)).name).toBe('Other tab');
});

it('works where localStorage is blocked', async () => {
  vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
    throw new DOMException('blocked', 'SecurityError');
  });
  const repository = open();
  await repository.settings.patch({ name: 'Renamed' });
  expect((await eventually(repository.settings)).name).toBe('Renamed');
});
