// The start of a household, the end of a person's access, and a restore that stops halfway.
import { disableNetwork, enableNetwork } from 'firebase/firestore';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readAccess, watchAccess } from '../../src/data/firestore/access.ts';
import { prepareHousehold } from '../../src/data/firestore/first-use.ts';
import {
  SCHEMA_VERSION,
  type HouseholdBackup,
  type LedgerEvent,
} from '../../src/shared/domain/index.ts';
import { eventually, expectCounters, sorted } from '../data/contract/harness.ts';
import {
  CARD,
  JAMIE,
  NOW,
  ROBIN,
  claim,
  emptyHousehold,
  fixtureHousehold,
} from '../data/fixture.ts';
import { addressOf, openHousehold, type Household } from './firestore-adapter-harness.ts';

let household: Household;
afterEach(() => household.destroy());

const AS_ROBIN = { householdId: 'household-1', memberId: ROBIN };
const AS_JAMIE = { householdId: 'household-1', memberId: JAMIE };
const HOME = 'households/household-1';

describe('the first sign-in', () => {
  it('creates whole settings and a member, once, from two devices at the same time', async () => {
    household = await openHousehold();
    await Promise.all([
      prepareHousehold(household.client(ROBIN), AS_ROBIN, {
        displayName: 'Robin Example',
        timeZone: 'America/Denver',
      }),
      prepareHousehold(household.client(JAMIE), AS_JAMIE, {
        displayName: null,
        timeZone: 'America/Chicago',
      }),
    ]);
    const settings = await household.admin.read(HOME);
    expect(settings).toEqual({
      name: expect.stringMatching(/./),
      timezone: expect.stringMatching(/^America\/(Denver|Chicago)$/),
      feeWaived: false,
    });
    expect(await household.admin.read(`${HOME}/members/${ROBIN}`)).toMatchObject({ name: 'Robin' });
    expect(await household.admin.read(`${HOME}/members/${JAMIE}`)).toMatchObject({ name: JAMIE });

    // Later sign-ins change nothing, whatever the device says.
    await household.admin.set(`${HOME}/members/${ROBIN}`, { name: 'Rob', order: 4 });
    await prepareHousehold(household.client(ROBIN), AS_ROBIN, {
      displayName: 'X',
      timeZone: 'UTC',
    });
    expect(await household.admin.read(HOME)).toEqual(settings);
    expect(await household.admin.read(`${HOME}/members/${ROBIN}`)).toEqual({
      name: 'Rob',
      order: 4,
    });
    const { repository } = await household.device(ROBIN);
    expect(await eventually(repository.settings)).toEqual({ id: 'household-1', ...settings });
  });

  it('puts a newcomer after the members who are there, with the device zone', async () => {
    const seed = fixtureHousehold();
    seed.members = [{ id: ROBIN, name: 'Robin', order: 3 }];
    household = await openHousehold(seed);
    await prepareHousehold(household.client(JAMIE), AS_JAMIE, { displayName: '  Jamie ' });
    expect(await household.admin.read(`${HOME}/members/${JAMIE}`)).toEqual({
      name: 'Jamie',
      order: 4,
    });
    expect(await household.admin.read(HOME)).toMatchObject({ name: 'Example household' });
  });
});

describe('access', () => {
  const entry = `allowlist/${addressOf(ROBIN)}`;
  const watch = async () => {
    const device = await household.device(ROBIN);
    const withdrawn = vi.fn();
    const watcher = watchAccess(device.db, 'Robin@Example.com', AS_ROBIN, withdrawn);
    return { ...device, withdrawn, watcher };
  };
  /** Long enough for a listener to have answered. */
  const settled = () => new Promise((resolve) => setTimeout(resolve, 500));

  it('is read whatever way the address is spelled, and only from a whole entry', async () => {
    household = await openHousehold(fixtureHousehold());
    const db = household.client(ROBIN);
    await expect(readAccess(db, addressOf(ROBIN), 'cache')).rejects.toThrow();
    expect(await readAccess(db, 'ROBIN@example.com', 'server')).toEqual(AS_ROBIN);
    await disableNetwork(db);
    expect(await readAccess(db, addressOf(ROBIN), 'cache')).toEqual(AS_ROBIN);
    await expect(readAccess(db, addressOf(ROBIN), 'server')).rejects.toThrow();
    await enableNetwork(db);
    await household.admin.set(entry, { householdId: 'household-1' });
    expect(await readAccess(db, addressOf(ROBIN), 'server')).toBeNull();
    await household.admin.remove(entry);
    expect(await readAccess(db, addressOf(ROBIN), 'server')).toBeNull();
    // Someone else's entry is refused, which is the answer "not invited" too.
    expect(await readAccess(db, addressOf(JAMIE), 'server')).toBeNull();
  });

  it('ends once when the entry is deleted or names another member', async () => {
    household = await openHousehold(fixtureHousehold());
    const { withdrawn } = await watch();
    await settled();
    expect(withdrawn).not.toHaveBeenCalled();
    await household.admin.set(entry, AS_JAMIE);
    await vi.waitFor(() => expect(withdrawn).toHaveBeenCalledOnce());
    await household.admin.remove(entry);
    await settled();
    expect(withdrawn).toHaveBeenCalledOnce();
  });

  it('is not gone because a write was refused, nor without a connection', async () => {
    household = await openHousehold(fixtureHousehold());
    const { withdrawn, watcher, repository, db } = await watch();
    await expect(repository.offers.patch('nothing', { notes: 'x' })).rejects.toThrow();
    watcher.check();
    await settled();
    await disableNetwork(db);
    watcher.check();
    await settled();
    expect(withdrawn).not.toHaveBeenCalled();
    // Found out as soon as there is a connection.
    await household.admin.remove(entry);
    await settled();
    expect(withdrawn).not.toHaveBeenCalled();
    await enableNetwork(db);
    await vi.waitFor(() => expect(withdrawn).toHaveBeenCalledOnce());
  });

  it('tells of a refused listener', async () => {
    household = await openHousehold(fixtureHousehold());
    const { repository, denials } = await household.device(ROBIN);
    await household.admin.remove(entry);
    const errors: Error[] = [];
    const stop = repository.vouchers.watch(
      () => undefined,
      (error) => errors.push(error),
    );
    await vi.waitFor(() => expect(errors).toHaveLength(1));
    expect(denials()).toBeGreaterThan(0);
    stop();
  });
});

describe('a restore', () => {
  const SPEND = { cents: 100, signupBonus: true, periodKeys: ['2030', 'CY2030'] };
  /** 25 claims, five of them undone, one of those under an id that the app never gave. */
  const backup = (): HouseholdBackup => {
    const data = fixtureHousehold();
    const claims = Array.from({ length: 25 }, (_, i) =>
      claim({ eventId: `claim-${i}`, spend: SPEND }),
    );
    const voids = claims.slice(0, 5).map((each, i): LedgerEvent => {
      const { amountCents: _, status: _s, spend: _p, ...rest } = each;
      return {
        ...rest,
        type: 'void',
        eventId: i === 0 ? 'old-style' : `void-${each.eventId}`,
        voidsEventId: each.eventId,
      };
    });
    const orphans = voids
      .slice(0, 1)
      .map((each) => ({ ...each, eventId: 'void-nobody', voidsEventId: 'nobody' }));
    // A void may come before its claim: a backup promises no order.
    data.ledger = [...voids, ...orphans, ...claims];
    const spend = { cents: 2_000 };
    data.cards = data.cards.map((card) =>
      card.id === CARD && card.signupBonus
        ? {
            ...card,
            signupBonus: { ...card.signupBonus, spend },
            spendByPeriod: { '2030': spend, CY2030: spend },
          }
        : card,
    );
    return { schemaVersion: SCHEMA_VERSION, exportedAt: NOW, data };
  };

  it.each([
    [
      'in the ledger',
      (broken: HouseholdBackup) => {
        const last = broken.data.ledger.at(-1);
        if (last?.type === 'claim') last.amountCents = -1;
      },
      20,
    ],
    [
      'before the cards',
      (broken: HouseholdBackup) => {
        for (const card of broken.data.cards) card.renewalDate = 'soon';
      },
      30,
    ],
  ])('that stops %s finishes the second time, and ends the same', async (_, damage, before) => {
    household = await openHousehold(emptyHousehold());
    const { repository } = await household.device(JAMIE);
    const broken = backup();
    damage(broken);
    await expect(repository.restoreBackup(broken)).rejects.toThrow();
    expect((await repository.ledger.between('2000-01-01', '2100-01-01')).length).toBe(before);

    const good = backup();
    const result = await repository.restoreBackup(good);
    expect(result.eventsAdded).toBe(30 - before);
    await expectCounters(repository, 2_000, 2_000, 2_000);
    const once = await repository.exportBackup();
    expect(
      once.data.ledger
        .filter((event) => event.type === 'void')
        .map((e) => e.eventId)
        .toSorted(),
    ).toEqual(['void-claim-0', 'void-claim-1', 'void-claim-2', 'void-claim-3', 'void-claim-4']);
    expect((await repository.restoreBackup(good)).eventsAdded).toBe(0);
    expect(sorted((await repository.exportBackup()).data)).toStrictEqual(sorted(once.data));
  });
});
