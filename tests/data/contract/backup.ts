import { describe, expect, it } from 'vitest';
import { SCHEMA_VERSION, type HouseholdBackup } from '../../../src/shared/domain/index.ts';
import { JAMIE, NOW, ROBIN, draft, emptyHousehold, fixtureHousehold } from '../fixture.ts';
import { expectCounters, sorted, type Open } from './harness.ts';

const SPEND = { cents: 2_500, signupBonus: true, periodKeys: ['2030', 'CY2030'] };

/** The fixture household after some use, as Robin exports it. */
async function usedBackup(open: Open): Promise<HouseholdBackup> {
  const { repository } = await open();
  await repository.ledger.append(draft({ eventId: 'kept', spend: SPEND })).saved;
  const undone = repository.ledger.append(draft({ eventId: 'undone', spend: SPEND }));
  await undone.saved;
  await repository.ledger.void(undone.event).saved;
  await repository.preferences.patch({ themeId: 'dark' });
  return repository.exportBackup();
}

export function backupTests(open: Open) {
  describe('backup and restore', () => {
    it('exports the whole household', async () => {
      const { repository } = await open();
      const backup = await repository.exportBackup();
      expect(backup.schemaVersion).toBe(SCHEMA_VERSION);
      expect(backup.exportedAt).toBe(NOW);
      expect(sorted(backup.data)).toStrictEqual(sorted(fixtureHousehold()));
    });

    it('fills an empty household, by another member, with the same counters', async () => {
      const backup = await usedBackup(open);
      const { repository } = await open(emptyHousehold(), JAMIE);
      const result = await repository.restoreBackup(backup);
      expect(result.eventsAdded).toBe(backup.data.ledger.length);
      expect(result.itemsWritten).toBeGreaterThan(0);
      await expectCounters(repository, 102_500, 102_500, 102_500);
      const restored = await repository.exportBackup();
      expect(sorted(restored.data)).toStrictEqual(
        sorted({
          ...backup.data,
          settings: { ...backup.data.settings, id: 'household-2' },
          ledger: backup.data.ledger.map((event) =>
            event.updatedBy === JAMIE
              ? event
              : { ...event, updatedBy: JAMIE, originalUpdatedBy: event.updatedBy },
          ),
          // Nobody can change another member's.
          preferences: backup.data.preferences.filter((own) => own.id === JAMIE),
        }),
      );
    });

    it('remembers the first author through a second restore elsewhere', async () => {
      const first = await open(emptyHousehold(), JAMIE);
      await first.repository.restoreBackup(await usedBackup(open));
      const backup = await first.repository.exportBackup();
      const second = await open(emptyHousehold(), ROBIN);
      await second.repository.restoreBackup(backup);
      const { data } = await second.repository.exportBackup();
      const byEvent = new Map(data.ledger.map((event) => [event.eventId, event]));
      expect(byEvent.get('kept')?.updatedBy).toBe(ROBIN);
      expect(byEvent.get('kept')).not.toHaveProperty('originalUpdatedBy');
      expect(byEvent.get('february-claim')).toMatchObject({
        updatedBy: ROBIN,
        originalUpdatedBy: JAMIE,
      });
    });

    it('restoring twice equals once', async () => {
      const backup = await usedBackup(open);
      const { repository } = await open(emptyHousehold(), JAMIE);
      await repository.restoreBackup(backup);
      const once = await repository.exportBackup();
      expect((await repository.restoreBackup(backup)).eventsAdded).toBe(0);
      const twice = await repository.exportBackup();
      expect(sorted(twice.data)).toStrictEqual(sorted(once.data));
    });

    it('replaces items with the same id and deletes nothing', async () => {
      const { repository } = await open();
      const backup = await repository.exportBackup();
      const added = repository.ledger.append(draft({ spend: SPEND }));
      await added.saved;
      await repository.settings.patch({ name: 'Renamed' });
      await repository.vouchers.patch('voucher-1', { redeemed: true });
      await repository.diningSpots.put({
        id: 'spot-2',
        name: 'Example Diner',
        city: 'Springfield',
        program: 'opentable',
        addedBy: ROBIN,
      });
      expect((await repository.restoreBackup(backup)).eventsAdded).toBe(0);
      const { data } = await repository.exportBackup();
      expect(data.settings.name).toBe('Example household');
      expect(data.vouchers).toEqual(fixtureHousehold().vouchers);
      expect(data.diningSpots).toHaveLength(2);
      expect(data.ledger).toHaveLength(4);
      // The events that were there are as they were, whoever wrote them.
      expect(data.ledger).toEqual(
        expect.arrayContaining([...fixtureHousehold().ledger, added.event]),
      );
      // The claim is still there, so its purchase is too, until it is undone.
      await expectCounters(repository, 102_500, 102_500, 102_500);
      await repository.ledger.void(added.event).saved;
      await expectCounters(repository, 100_000, 100_000, 100_000);
    });

    it('keeps a claim that was undone after the backup undone, with its purchase', async () => {
      const { repository } = await open();
      const logged = repository.ledger.append(draft({ spend: SPEND }));
      await logged.saved;
      const backup = await repository.exportBackup();
      await repository.ledger.void(logged.event).saved;
      await repository.restoreBackup(backup);
      await expectCounters(repository, 100_000, 100_000, 100_000);
      await repository.restoreBackup(backup);
      await expectCounters(repository, 100_000, 100_000, 100_000);
    });

    it('refuses a backup of a version it does not know', async () => {
      const { repository } = await open();
      const backup = await repository.exportBackup();
      await expect(
        repository.restoreBackup({ ...backup, schemaVersion: SCHEMA_VERSION + 1 }),
      ).rejects.toThrow();
    });
  });
}
