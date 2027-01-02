// The preview, and the restore it describes, against the demo adapter.
import { beforeAll, describe, expect, it } from 'vitest';
import { loadCatalog } from '../../src/catalog/index.ts';
import { buildDemoSeed } from '../../src/data/demo/seed/index.ts';
import { createDemoRepository } from '../../src/data/demo/repository.ts';
import { memoryStore } from '../../src/data/demo/storage.ts';
import { checkBackup, readBackupText, type CheckedBackup } from '../../src/import/check.ts';
import { backupFile } from '../../src/import/export.ts';
import { planRestore } from '../../src/import/plan.ts';
import type { HouseholdData } from '../../src/shared/domain/index.ts';
import { CARD, claim, draft, emptyHousehold, fixtureHousehold, ROBIN } from '../data/fixture.ts';
import { at, backupOf, importTarget, partialFile } from './files.ts';

const repositoryOf = (data: HouseholdData, memberId = ROBIN) =>
  createDemoRepository({
    seed: () => ({ data: structuredClone(data), memberId, diningSearches: [] }),
    store: memoryStore(),
    now: () => new Date('2030-03-15T17:00:00.000Z'),
  });

const checked = (value: unknown): CheckedBackup => {
  const result = checkBackup(value);
  if (!result.ok) throw new Error(result.problems.join('\n'));
  return result.backup;
};

const row = (label: string, added: number, replaced: number, unchanged: number) => ({
  label,
  added,
  replaced,
  unchanged,
});

const plan = (current: HouseholdData, file: unknown, memberId = ROBIN) =>
  planRestore(current, checked(file), memberId);

// The first load compiles every card file, which takes seconds on a busy computer: setup, not what a test times.
let catalog: Awaited<ReturnType<typeof loadCatalog>>;
beforeAll(async () => {
  catalog = await loadCatalog();
}, 60_000);

describe('the preview', () => {
  it('finds nothing to do for the household’s own backup', () => {
    const result = plan(fixtureHousehold(), backupOf());
    expect(result).toMatchObject({
      problems: [],
      warnings: [],
      changesNothing: true,
      settingsChanges: [],
      ledger: { newClaims: 0, newUndos: 0, alreadyHere: 3 },
    });
    expect(result.rows).toContainEqual(row('Cards', 0, 0, 2));
  });

  it('counts what is new, replaced and unchanged', () => {
    const file = structuredClone(fixtureHousehold());
    file.settings.timezone = 'America/Denver';
    delete file.settings.homeArea;
    at(file.cards, 1).label = 'Renamed';
    file.vouchers.push({ ...at(file.vouchers, 0), id: 'voucher-2' });
    file.ledger.push(claim({ eventId: 'new-claim', periodKey: '2030-01' }));
    const result = plan(fixtureHousehold(), backupOf(file));
    expect(result.settingsChanges).toEqual(['Time zone', 'Home area']);
    expect(result.rows).toContainEqual(row('Cards', 0, 1, 1));
    expect(result.rows).toContainEqual(row('Vouchers', 1, 0, 1));
    expect(result.ledger).toEqual({ newClaims: 1, newUndos: 0, alreadyHere: 3 });
    expect(result.changesNothing).toBe(false);
    // The household keeps its own identity.
    expect(plan(emptyHousehold(), backupOf(file)).backup.data.settings.id).toBe('household-2');
  });

  it('says that a log entry which differs is kept as it is here', () => {
    const file = structuredClone(fixtureHousehold());
    Object.assign(at(file.ledger, 2), { amountCents: 1 });
    expect(plan(fixtureHousehold(), backupOf(file)).warnings).toEqual([
      expect.stringContaining('the one here is kept'),
    ]);
  });

  it('warns of records that point nowhere, and of a second person with the same name', () => {
    const file = structuredClone(fixtureHousehold());
    file.members.push({ id: 'robin-2', name: 'Robin', order: 2 });
    at(file.offers, 0).cardInstanceId = 'gone';
    at(file.vouchers, 0).memberId = 'nobody';
    const { warnings, problems } = plan(fixtureHousehold(), backupOf(file));
    expect(problems).toEqual([]);
    expect(warnings).toEqual([
      '1 voucher names a person who is neither in the file nor here.',
      '1 offer names a card that is neither in the file nor here.',
      expect.stringContaining('a person named Robin'),
    ]);
  });

  it('stops a partial file that points nowhere, since the log can’t be edited', () => {
    const file = partialFile();
    at(file.data.ledger, 0).cardInstanceId = 'avery-everydy';
    expect(plan(importTarget(), file, 'avery').problems).toEqual([
      '1 log entry names a card that is neither in the file nor here.',
    ]);
  });

  it('stops a partial file whose log names an author who is nowhere', () => {
    const file = partialFile();
    at(file.data.ledger, 0).updatedBy = 'avry';
    expect(plan(importTarget(), file, 'avery').problems).toEqual([
      '1 log entry names a person who is neither in the file nor here.',
    ]);
  });

  it('warns when a partial file’s card would gain the spend that was logged here', () => {
    const current = fixtureHousehold();
    const spent = claim({
      eventId: 'spent',
      spend: { cents: 500, signupBonus: false, periodKeys: ['2030'] },
    });
    current.ledger.push(spent);
    const card = { ...at(current.cards, 0), spendByPeriod: { '2030': { cents: 500 } } };
    current.cards[0] = card;
    const file = { ...backupOf(), partial: true, data: { cards: [card] } };
    expect(plan(current, file).warnings).toEqual([
      expect.stringContaining('will be added to the counters the file gives for 1 card'),
    ]);
    // With the claim in the file, the counters are taken as they are.
    const whole = { ...file, data: { cards: [card], ledger: [spent] } };
    expect(plan(current, whole)).toMatchObject({ warnings: [], changesNothing: true });
  });

  it('warns that the oldest learned phrases give way past the limit', () => {
    const phrase = (i: number) => ({
      id: `phrase ${i}`,
      categoryIds: [],
      source: 'ai' as const,
      lastUsedOn: '2030-01-01',
    });
    const current = {
      ...fixtureHousehold(),
      aliases: Array.from({ length: 500 }, (_, i) => phrase(i)),
    };
    const file = { ...backupOf(), partial: true, data: { aliases: [phrase(500), phrase(501)] } };
    expect(plan(current, file).warnings).toEqual([
      expect.stringContaining('the 2 ones used longest ago will be dropped'),
    ]);
  });

  it('leaves out an undo of a claim that is nowhere', () => {
    const file = structuredClone(fixtureHousehold());
    const { type: _, amountCents: _a, status: _s, ...target } = claim({ eventId: 'x' });
    file.ledger.push({ ...target, type: 'void', eventId: 'void-nope', voidsEventId: 'nope' });
    const result = plan(fixtureHousehold(), backupOf(file));
    expect(result.warnings).toEqual([expect.stringContaining('will be left out')]);
    expect(result.backup.data.ledger).toHaveLength(3);
  });

  it('refuses an undo that doesn’t match the claim it names here', () => {
    const file = { ...backupOf(), partial: true, data: { ledger: [] as unknown[] } };
    const { type: _, amountCents: _a, status: _s, ...target } = claim({ eventId: 'x' });
    file.data.ledger.push({
      ...target,
      type: 'void',
      eventId: 'void-march-claim',
      voidsEventId: 'march-claim',
      periodKey: '2030-04',
    });
    expect(plan(fixtureHousehold(), file).problems).toEqual([
      expect.stringContaining('don’t match'),
    ]);
  });

  it('counts only the person’s own settings', () => {
    const file = structuredClone(fixtureHousehold());
    file.preferences = [{ id: 'jamie', calendar: anyCalendar, push: { weeklyDigest: false } }];
    const result = plan(fixtureHousehold(), backupOf(file));
    expect(result.backup.data.preferences).toEqual([]);
    expect(result.rows.map((r) => r.label)).not.toContain('Your personal settings');
  });
});

const anyCalendar = {
  includeResets: true,
  includeVouchers: true,
  includeRenewals: false,
  includeSignupDeadlines: false,
};

describe('restoring what was planned', () => {
  /** What an export holds, without the moment and the authors, which a restore rewrites. */
  const exported = async (repository: ReturnType<typeof repositoryOf>) => {
    const text = await backupFile(await repository.exportBackup()).text();
    const result = readBackupText(text);
    if (!result.ok) throw new Error(result.problems.join('\n'));
    return result.backup.data as HouseholdData;
  };
  const byId = (data: HouseholdData) => ({
    ...data,
    members: data.members.toSorted((a, b) => a.id.localeCompare(b.id)),
    ledger: data.ledger
      .map(({ originalUpdatedBy, ...event }) => ({
        ...event,
        updatedBy: originalUpdatedBy ?? event.updatedBy,
      }))
      .toSorted((a, b) => a.eventId.localeCompare(b.eventId)),
  });

  const restoreInto = async (target: HouseholdData, file: unknown, memberId = ROBIN) => {
    const repository = repositoryOf(target, memberId);
    const current = await repository.exportBackup();
    const planned = planRestore(current.data, checked(file), memberId);
    expect(planned.problems).toEqual([]);
    await repository.restoreBackup(planned.backup);
    return repository;
  };

  it('round trips: export, restore into an empty household, export again, equal', async () => {
    const source = repositoryOf(fixtureHousehold());
    // An undone claim too, with its purchase.
    const { event } = source.ledger.append(
      draft({ spend: { cents: 5_000, signupBonus: true, periodKeys: ['2030'] } }),
    );
    await source.ledger.void(event).saved;
    await source.ledger.append(draft({ periodKey: '2030-04' })).saved;
    const first = await exported(source);

    const empty = { ...emptyHousehold(), members: [] };
    const second = await exported(await restoreInto(empty, backupOf(first)));

    // The household keeps its own id, and only the restorer's own preferences come over.
    expect(byId(second)).toEqual(
      byId({
        ...first,
        settings: { ...first.settings, id: 'household-2' },
        preferences: first.preferences.filter((p) => p.id === ROBIN),
      }),
    );
  });

  it('round trips the demo household, whose sample undos have ids of their own', async () => {
    const seed = buildDemoSeed('2027-03-15', catalog);
    const source = repositoryOf(seed.data, seed.memberId);
    const first = await exported(source);
    const empty = { ...emptyHousehold(), members: [] };
    const restored = await restoreInto(empty, backupOf(first), seed.memberId);
    const second = await exported(restored);
    expect(byId(second)).toEqual(
      byId({ ...first, settings: { ...first.settings, id: 'household-2' } }),
    );

    // Its own export changes nothing in either: no undo is added a second time.
    for (const repository of [source, restored]) {
      const now = (await repository.exportBackup()).data;
      const again = planRestore(now, checked(await source.exportBackup()), seed.memberId);
      expect(again).toMatchObject({ changesNothing: true, ledger: { newUndos: 0 } });
    }
  });

  it('brings in a partial file once, however often it is restored', async () => {
    const repository = await restoreInto(importTarget(), partialFile(), 'avery');
    const once = await exported(repository);
    expect(once.cards).toHaveLength(1);
    expect(once.vouchers).toHaveLength(1);
    expect(once.diningSpots).toHaveLength(1);
    expect(once.ledger).toHaveLength(1);
    expect(once.settings).toEqual(importTarget().settings);

    const again = planRestore(once, checked(partialFile()), 'avery');
    expect(again.changesNothing).toBe(true);
    await repository.restoreBackup(again.backup);
    expect(await exported(repository)).toEqual(once);
  });

  it('keeps what was logged since the file was made, counters included', async () => {
    const repository = repositoryOf(fixtureHousehold());
    const old = await repository.exportBackup();
    await repository.ledger.append(
      draft({ spend: { cents: 5_000, signupBonus: true, periodKeys: ['2030'] } }),
    ).saved;
    const current = (await repository.exportBackup()).data;
    const planned = planRestore(current, checked(old), ROBIN);
    // The card as it will be stored has the new purchase, so nothing about it changes.
    expect(planned.changesNothing).toBe(true);
    await repository.restoreBackup(planned.backup);
    const after = (await repository.exportBackup()).data;
    expect(after.cards.find((c) => c.id === CARD)?.signupBonus?.spend.cents).toBe(105_000);
  });
});
