// What "implements `HouseholdRepository`" means: every adapter runs this suite unchanged. It never assumes that a
// watcher is called at once, since a real backend's listeners are not.
import { afterEach, describe, expect, it } from 'vitest';
import { backupTests } from './contract/backup.ts';
import {
  byId,
  eventually,
  observe,
  type Open,
  type RepositoryHarness,
} from './contract/harness.ts';
import { itemTests } from './contract/items.ts';
import { ledgerTests } from './contract/ledger.ts';
import { CARD, NOW, ROBIN, fixtureHousehold } from './fixture.ts';

export type { RepositoryHarness } from './contract/harness.ts';

export function describeRepositoryContract(name: string, harness: RepositoryHarness) {
  describe(`${name}: repository contract`, () => {
    const cleanups: (() => Promise<void>)[] = [];
    afterEach(async () => {
      for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
    });
    const open: Open = async (seed = fixtureHousehold(), memberId = ROBIN) => {
      let instant = NOW;
      const created = await harness.create(seed, memberId, () => new Date(instant));
      cleanups.push(() => created.destroy());
      return {
        ...created,
        setClock(next) {
          instant = next;
        },
      };
    };

    describe('watching', () => {
      it('gives the same object for the same question', async () => {
        const { repository } = await open();
        const { ledger } = repository;
        expect(ledger.since('2030-01-01')).toBe(ledger.since('2030-01-01'));
        expect(ledger.since('2030-01-01')).not.toBe(ledger.since('2029-01-01'));
        expect(ledger.ofBenefit(CARD, 'a')).toBe(ledger.ofBenefit(CARD, 'a'));
        expect(ledger.ofBenefit(CARD, 'a')).not.toBe(ledger.ofBenefit(CARD, 'b'));
        for (const key of ['settings', 'cards', 'aliases', 'preferences', 'sync'] as const) {
          expect(repository[key]).toBe(repository[key]);
        }
      });

      it('gives a new value after a change and never touches the old one', async () => {
        const { repository } = await open();
        const watcher = observe(repository.vouchers);
        const before = await watcher.until((all) => expect(all).toHaveLength(1));
        await repository.vouchers.patch('voucher-1', { redeemed: true });
        const after = await watcher.until((all) =>
          expect(byId(all, 'voucher-1').redeemed).toBe(true),
        );
        expect(after).not.toBe(before);
        expect(before).toEqual(fixtureHousehold().vouchers);
        watcher.stop();
      });

      it('stops after unsubscribing, and others go on', async () => {
        const { repository } = await open();
        const stopped = observe(repository.offers);
        const other = observe(repository.offers);
        await stopped.until((all) => expect(all).toHaveLength(1));
        stopped.stop();
        const count = stopped.values.length;
        await repository.offers.remove('offer-1');
        await other.until((all) => expect(all).toEqual([]));
        expect(stopped.values).toHaveLength(count);
        other.stop();
      });

      it('reports whether everything is saved', async () => {
        const { repository } = await open();
        await repository.offers.remove('offer-1');
        await eventually(repository.sync, (status) => expect(status).toBe('synced'));
      });
    });

    itemTests(open);
    ledgerTests(open);
    backupTests(open);
  });
}
