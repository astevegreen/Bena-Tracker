// Without a connection: everything still works on this device, and what it says about itself is true.
import { disableNetwork, enableNetwork, terminate } from 'firebase/firestore';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  cardOf,
  counters,
  eventually,
  expectCounters,
  ids,
  observe,
} from '../data/contract/harness.ts';
import { CARD, ROBIN, TODAY, draft, fixtureHousehold } from '../data/fixture.ts';
import type { LearnedAlias } from '../../src/shared/domain/index.ts';
import { createFirestoreRepository } from '../../src/data/firestore/repository.ts';
import { openHousehold, type Device, type Household } from './firestore-adapter-harness.ts';

const SPEND = { cents: 2_500, signupBonus: true, periodKeys: ['2030', 'CY2030'] };
const spend = (cents: number) => ({ ...SPEND, cents });

let household: Household;
let robin: Device;
beforeEach(async () => {
  household = await openHousehold(fixtureHousehold());
  robin = await household.device(ROBIN);
});
afterEach(() => household.destroy());

const storedCounters = async () => {
  const card = await household.admin.read(`households/household-1/cards/${CARD}`);
  return counters({ id: CARD, ...card } as never);
};

describe('the ledger', () => {
  it('logs, undoes, corrects, and undoes the correction, and the counters are right after', async () => {
    const { ledger } = robin.repository;
    const recent = observe(ledger.since('2030-01-01'));
    await recent.until((events) => expect(events).toHaveLength(2));
    await disableNetwork(robin.db);

    const undone = ledger.append(draft({ spend: spend(1_000) }));
    const undoing = ledger.void(undone.event);
    await expectCounters(robin.repository, 100_000, 100_000, 100_000);
    const kept = ledger.append(draft({ spend: spend(2_000) }));
    const fixed = ledger.replace(kept.event, draft({ spend: spend(3_000) }));
    await expectCounters(robin.repository, 103_000, 103_000, 103_000);
    // What `useClaims` does to take a correction back: void it, and log the old claim again.
    const back = ledger.replace(fixed.event, draft({ spend: spend(2_000) }));
    await expectCounters(robin.repository, 102_000, 102_000, 102_000);
    const wrong = ledger.append(draft({ spend: spend(500) }));
    const gone = ledger.replace(wrong.event, draft({ spend: spend(600) }));
    const last = ledger.void(gone.event);
    await expectCounters(robin.repository, 102_000, 102_000, 102_000);

    const writes = [undone, undoing, kept, fixed, back, wrong, gone, last];
    await recent.until((events) =>
      expect(ids(events)).toEqual(expect.arrayContaining(writes.map(({ event }) => event.eventId))),
    );
    recent.stop();
    expect(await storedCounters()).toEqual([100_000, 100_000, 100_000]);

    await enableNetwork(robin.db);
    await Promise.all(writes.map(({ saved }) => saved));
    expect(await storedCounters()).toEqual([102_000, 102_000, 102_000]);
    const other = await household.device(ROBIN);
    await expectCounters(other.repository, 102_000, 102_000, 102_000);
  });

  it('answers `between` from this device, with what is not sent yet', async () => {
    const { ledger } = robin.repository;
    await eventually(ledger.since('2030-01-01'));
    await disableNetwork(robin.db);
    const { event, saved } = ledger.append(draft());
    const correction = ledger.replace(event, draft({ amountCents: 1 }));
    expect(ids(await ledger.between(TODAY, TODAY))).toEqual(
      [event.eventId, `void-${event.eventId}`, correction.event.eventId].toSorted(),
    );
    await enableNetwork(robin.db);
    await Promise.all([saved, correction.saved]);
  });

  it('gives the same answer for an id that is on its way', async () => {
    await disableNetwork(robin.db);
    const input = draft({ eventId: 'capture-1', spend: SPEND });
    const first = robin.repository.ledger.append(input);
    const again = robin.repository.ledger.append(input);
    expect(again.event).toBe(first.event);
    const undone = robin.repository.ledger.void(first.event);
    expect(robin.repository.ledger.void(first.event).event).toBe(undone.event);
    await expect(robin.repository.ledger.replace(first.event, draft()).saved).rejects.toThrow();
    await enableNetwork(robin.db);
    await Promise.all([first.saved, again.saved, undone.saved]);
    expect(await storedCounters()).toEqual([100_000, 100_000, 100_000]);
  });
});

describe('everything else', () => {
  it('shows a change at once', async () => {
    const { repository, db } = robin;
    await Promise.all([eventually(repository.offers), eventually(repository.settings)]);
    await disableNetwork(db);
    const writes = [
      repository.offers.remove('offer-1'),
      repository.settings.patch({ name: 'Renamed' }),
      repository.preferences.patch({ themeId: 'dark' }),
      repository.cards.setCapReached(CARD, 'a.b', '2030-Q1', true),
      repository.cards.calibrateSpend(CARD, { kind: 'signup_bonus' }, 5, TODAY),
    ];
    await eventually(repository.offers, (offers) => expect(offers).toEqual([]));
    await eventually(repository.settings, ({ name }) => expect(name).toBe('Renamed'));
    await eventually(repository.preferences, ({ themeId }) => expect(themeId).toBe('dark'));
    await cardOf(repository, (card) => {
      expect(card.capReached).toEqual({ 'a.b': { '2030-Q1': true } });
      expect(card.signupBonus?.spend.cents).toBe(5);
    });
    await enableNetwork(db);
    await Promise.all(writes);
  });

  it('refuses a backup that would have holes', async () => {
    await disableNetwork(robin.db);
    await expect(robin.repository.exportBackup()).rejects.toThrow('needs a connection');
  });
});

describe('sync', () => {
  it('says offline, and synced only when everything has arrived', async () => {
    const { repository, db } = robin;
    const status = observe(repository.sync);
    await status.until((now) => expect(now).toBe('synced'));
    await disableNetwork(db);
    await status.until((now) => expect(now).toBe('offline'));
    const offer = 'households/household-1/offers/offer-1';
    expect(await household.admin.read(offer)).toBeDefined();
    // The server is asked at the moment 'synced' is told. Two promises of this device can't be compared for that: the
    // write's own resolves a few steps after the SDK has already counted it as answered.
    const onServerWhenSynced: Promise<unknown>[] = [];
    const unwatch = repository.sync.watch((now) => {
      if (now === 'synced') onServerWhenSynced.push(household.admin.read(offer));
    });
    // The removal is sent last, behind many other writes, so the server stays without it long after the connection is up
    // again: a 'synced' told too early is caught.
    const ahead = Array.from({ length: 100 }, (_, n) =>
      repository.preferences.patch({ themeId: `theme-${n}` }),
    );
    const removed = repository.offers.remove('offer-1');
    await enableNetwork(db);
    await Promise.all([...ahead, removed]);
    await status.until((now) => expect(now).toBe('synced'));
    expect(onServerWhenSynced).not.toHaveLength(0);
    for (const stored of await Promise.all(onServerWhenSynced)) expect(stored).toBeUndefined();
    unwatch();
    status.stop();
  });

  it('says saving until the server has answered', async () => {
    const status = observe(robin.repository.sync);
    await status.until((now) => expect(now).toBe('synced'));
    const saved = robin.repository.offers.remove('offer-1');
    expect(status.values.at(-1)).toBe('saving');
    await saved;
    await status.until((now) => expect(now).toBe('synced'));
    // A refusal is an answer too: nothing is waiting any more.
    await expect(robin.repository.offers.patch('nothing', { notes: 'x' })).rejects.toThrow();
    await status.until((now) => expect(now).toBe('synced'));
    status.stop();
  });

  it('settles with everything that was entered, also while it waited, and not before', async () => {
    const { repository, db } = robin;
    await disableNetwork(db);
    let settled = false;
    const first = repository.ledger.append(draft({ spend: SPEND }));
    const waiting = repository.settled().then(() => (settled = true));
    // Undone here, so that it is sent with the other, and refused with it if that is.
    const second = repository.ledger.void(first.event);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(settled).toBe(false);
    await enableNetwork(db);
    await waiting;
    for (const { eventId } of [first.event, second.event])
      expect(await household.admin.read(`households/household-1/ledger/${eventId}`)).toBeDefined();
    await Promise.all([first.saved, second.saved]);
  });

  it('counts an entry that was logged before the cards are known', async () => {
    const db = household.client(ROBIN);
    const repository = createFirestoreRepository({ db, uid: `uid-${ROBIN}`, access: robin.access });
    const { event } = repository.ledger.append(draft({ spend: SPEND }));
    await repository.settled();
    expect(
      await household.admin.read(`households/household-1/ledger/${event.eventId}`),
    ).toBeDefined();
  });

  it('counts a phrase before it is written, and a restore between its batches', async () => {
    const { repository } = robin;
    const phrase: LearnedAlias = {
      id: 'night market',
      categoryIds: [],
      source: 'ai',
      lastUsedOn: TODAY,
    };
    void repository.aliases.save(phrase);
    await repository.settled();
    expect(await household.admin.read('households/household-1/aliases/all')).toHaveProperty([
      'ai',
      phrase.id,
    ]);

    const status = observe(repository.sync);
    await status.until((now) => expect(now).toBe('synced'));
    const backup = await repository.exportBackup();
    const from = status.values.length;
    const restored = repository.restoreBackup(backup).then(() => status.values.length);
    // Once, and not again for each batch.
    const said = status.values.slice(from, await restored);
    expect(said.filter((now) => now === 'saving')).toHaveLength(1);
    await status.until((now) => expect(now).toBe('synced'));
    status.stop();
  });

  it('leaves every question without an answer, but not without an end, once it is closed', async () => {
    const { repository } = robin;
    await repository.close();
    await repository.close();
    await terminate(robin.db);
    const errors: Error[] = [];
    repository.vouchers.watch(
      () => undefined,
      (error) => errors.push(error),
    )();
    expect(errors).toHaveLength(1);
    await expect(repository.offers.remove('offer-1')).rejects.toThrow();
  });
});
