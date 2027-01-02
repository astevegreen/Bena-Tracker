import { describe, expect, it, vi } from 'vitest';
import { createDemoRepository } from '../../src/data/demo/repository.ts';
import type { DemoSeed } from '../../src/data/demo/seed-type.ts';
import { memoryStore, type DemoStore } from '../../src/data/demo/storage.ts';
import type { Voucher } from '../../src/shared/domain/index.ts';
import { eventually as current, observe } from './contract/harness.ts';
import { CARD, JAMIE, NOW, ROBIN, diningSearch, draft, fixtureHousehold } from './fixture.ts';
import { describeRepositoryContract } from './repository-contract.ts';

describeRepositoryContract('demo', {
  create(data, memberId, clock) {
    const store = memoryStore();
    const openAs = (id: string) =>
      createDemoRepository({
        seed: () => ({ data, memberId: id, diningSearches: [] }),
        store,
        now: clock,
      });
    const opened = [openAs(memberId)];
    const [repository] = opened as [ReturnType<typeof openAs>];
    return Promise.resolve({
      repository,
      asMember(id) {
        const other = openAs(id);
        opened.push(other);
        return Promise.resolve(other);
      },
      async destroy() {
        for (const each of opened) await each.close();
      },
    });
  },
});

const seed = (): DemoSeed => ({
  data: fixtureHousehold(),
  memberId: ROBIN,
  diningSearches: [diningSearch()],
});
const demo = (store: DemoStore) => createDemoRepository({ seed, store, now: () => new Date(NOW) });

const broken = (): never => {
  throw new Error('QuotaExceededError');
};

describe('demo storage', () => {
  it('keeps every change for the next visit', async () => {
    const store = memoryStore();
    const first = demo(store);
    await first.settings.patch({ name: 'Renamed' });
    const { event } = first.ledger.append(draft());
    await first.diningSearches.put(diningSearch('search-2'));
    await first.close();

    const second = demo(store);
    expect((await current(second.settings)).name).toBe('Renamed');
    expect(await current(second.ledger.since('2030-03-15'))).toEqual([event]);
    expect(await current(second.diningSearches)).toHaveLength(2);
  });

  it('saves nothing until something changes', async () => {
    const store = memoryStore();
    await demo(store).offers.remove('never there');
    expect(store.read()).toBeNull();
  });

  it.each([
    ['junk', 'not json'],
    ['another shape', '{"schemaVersion":1,"state":{"data":{},"searches":{}}}'],
    ['null', 'null'],
    ['an older version', JSON.stringify({ schemaVersion: 0, state: {} })],
  ])('starts afresh from %s and can save again', async (_, text) => {
    const store = memoryStore(text);
    const repository = demo(store);
    expect(await current(repository.settings)).toEqual(fixtureHousehold().settings);
    await repository.settings.patch({ name: 'Renamed' });
    expect((await current(demo(store).settings)).name).toBe('Renamed');
  });

  it('goes on in memory when storage throws', async () => {
    const repository = demo({
      read: broken,
      write: broken,
      clear: broken,
      subscribe: () => () => undefined,
    });
    await repository.settings.patch({ name: 'Renamed' });
    await repository.offers.remove('offer-1');
    expect((await current(repository.settings)).name).toBe('Renamed');
    expect(await current(repository.offers)).toEqual([]);
    await repository.reset();
    expect(await current(repository.offers)).toHaveLength(1);
  });

  it('keeps changes that did not fit, and saves them with the next that does', async () => {
    const store = memoryStore();
    const write = vi.fn(store.write);
    const repository = demo({ ...store, write });
    await repository.settings.patch({ name: 'Saved' });
    write.mockImplementationOnce(broken);
    await repository.settings.patch({ name: 'Too big' });
    await repository.offers.remove('offer-1');
    expect((await current(repository.settings)).name).toBe('Too big');
    expect((await current(demo(store).settings)).name).toBe('Too big');
  });

  it('reset goes back to the seed, in every session', async () => {
    const store = memoryStore();
    const repository = demo(store);
    const other = demo(store);
    await repository.cards.remove(CARD);
    await repository.diningSearches.remove('search-1');
    const watcher = observe(other.cards);
    expect(watcher.values.at(-1)).toHaveLength(1);
    await repository.reset();
    expect(watcher.values.at(-1)).toEqual(fixtureHousehold().cards);
    expect(await current(repository.cards)).toEqual(fixtureHousehold().cards);
    expect(await current(repository.diningSearches)).toEqual([diningSearch()]);
    expect(store.read()).toBeNull();
  });
});

describe('demo watchers', () => {
  it('are called at once, and only for what changed', () => {
    const store = memoryStore();
    const repository = demo(store);
    const other = demo(store);
    const quiet = [repository, other].flatMap((r) => [
      observe(r.offers),
      observe(r.settings),
      observe(r.ledger.since('2031-01-01')),
      observe(r.preferences),
    ]);
    const vouchers = [observe(repository.vouchers), observe(other.vouchers)];
    void repository.vouchers.patch('voucher-1', { redeemed: true });
    void repository.ledger.append(draft());
    for (const watcher of vouchers) {
      expect(watcher.values.map((all) => all[0]?.redeemed)).toEqual([false, true]);
    }
    for (const watcher of quiet) expect(watcher.values).toHaveLength(1);
    void repository.vouchers.patch('voucher-1', { redeemed: true });
    expect(vouchers[0]?.values).toHaveLength(2);
  });

  it('may unsubscribe, write or fail without breaking the others', async () => {
    vi.useFakeTimers({ toFake: ['queueMicrotask'] });
    try {
      const repository = demo(memoryStore());
      const seen: string[][] = [[], []];
      const name = (order: number) => (all: readonly Voucher[]) =>
        seen[order]?.push(all[0]?.program ?? '');
      repository.vouchers.watch(name(0));
      const stop = repository.vouchers.watch((all) => {
        if (all[0]?.program === 'A') stop();
      });
      repository.vouchers.watch((all) => {
        if (all[0]?.program === 'A') void repository.vouchers.patch('voucher-1', { program: 'B' });
      });
      repository.vouchers.watch((all) => {
        if (all[0]?.program === 'B') throw new Error('a broken widget');
      });
      repository.vouchers.watch(name(1));
      await repository.vouchers.patch('voucher-1', { program: 'A' });
      expect(seen[0]).toEqual(['Example Hotels', 'A', 'B']);
      // Told after the nested write, it gets the newest value and never an older one after it.
      expect(seen[1]).toEqual(['Example Hotels', 'B']);
      expect(() => vi.runAllTicks()).toThrow('a broken widget');
    } finally {
      vi.useRealTimers();
    }
  });

  it('do not see what a caller does to its objects later', async () => {
    const repository = demo(memoryStore());
    const member = { id: JAMIE, name: 'Jamie', order: 5 };
    await repository.members.put(member);
    member.name = 'Changed';
    const backup = await repository.exportBackup();
    backup.data.members.length = 0;
    expect(await current(repository.members)).toContainEqual({
      id: JAMIE,
      name: 'Jamie',
      order: 5,
    });
  });
});

it('rejects a claim whose spend has no card to go to, and keeps neither', async () => {
  const repository = demo(memoryStore());
  const { saved } = repository.ledger.append(
    draft({
      cardInstanceId: 'no-card',
      spend: { cents: 1, signupBonus: false, periodKeys: ['2030'] },
    }),
  );
  await expect(saved).rejects.toThrow();
  expect(await current(repository.ledger.since('2030-03-15'))).toEqual([]);
});
