// "When a write is refused" in docs/firestore-layout.md: a retry never counts twice, and a real refusal is undone.
import { disableNetwork, enableNetwork } from 'firebase/firestore';
import { afterEach, describe, expect, it } from 'vitest';
import { voidIdOf } from '../../src/data/repository.ts';
import { MAX_ALIASES, type HouseholdData } from '../../src/shared/domain/index.ts';
import { cardOf, eventually, expectCounters, ids } from '../data/contract/harness.ts';
import { CARD, JAMIE, PLAIN_CARD, ROBIN, draft, fixtureHousehold } from '../data/fixture.ts';
import { openHousehold, type Device, type Household } from './firestore-adapter-harness.ts';

const ALL = '2000-01-01';
const SPEND = { cents: 2_500, signupBonus: true, periodKeys: ['2030', 'CY2030'] };
const BEFORE = [100_000, 100_000, 100_000];
const AFTER = [102_500, 102_500, 102_500];

let household: Household;
afterEach(() => household.destroy());

async function twoDevices(seed: HouseholdData = fixtureHousehold()): Promise<[Device, Device]> {
  household = await openHousehold(seed);
  return Promise.all([household.device(ROBIN), household.device(JAMIE)]);
}
const event = (id: string) => household.admin.read(`households/${household.id}/ledger/${id}`);
const expectEverywhere = async (devices: Device[], counters: number[]) => {
  for (const { repository } of devices) await expectCounters(repository, ...counters);
};
const outcome = (saved: Promise<void>) =>
  saved.then(
    () => 'saved',
    () => 'refused',
  );

describe('an event that had already arrived', () => {
  it('is saved, and counted once, when it is logged again from a device that does not know it', async () => {
    const [robin, jamie] = await twoDevices();
    const input = draft({ eventId: 'capture-1', spend: SPEND });
    await robin.repository.ledger.append(input).saved;
    await jamie.repository.ledger.append({ ...input, amountCents: 9_999 }).saved;
    await expectEverywhere([robin, jamie], AFTER);
    expect(await event('capture-1')).toMatchObject({ amountCents: 2_500, updatedBy: ROBIN });
  });

  it('is counted once when both devices log it offline, and can be undone', async () => {
    const [robin, jamie] = await twoDevices();
    const input = draft({ eventId: 'capture-1', spend: SPEND });
    await Promise.all([robin, jamie].map(({ db }) => disableNetwork(db)));
    const first = robin.repository.ledger.append(input);
    const second = jamie.repository.ledger.append(input);
    const undone = jamie.repository.ledger.void(second.event);
    await enableNetwork(robin.db);
    await first.saved;
    await enableNetwork(jamie.db);
    await Promise.all([second.saved, undone.saved]);
    await expectEverywhere([robin, jamie], BEFORE);
  });

  it('counts a correction once, also when it is sent again', async () => {
    const [robin, jamie] = await twoDevices();
    const logged = robin.repository.ledger.append(draft({ spend: SPEND }));
    await logged.saved;
    await expectCounters(jamie.repository, ...AFTER);
    const fixed = draft({ eventId: 'fixed', spend: { ...SPEND, cents: 3_000 } });
    await robin.repository.ledger.replace(logged.event, fixed).saved;
    await jamie.repository.ledger.replace(logged.event, fixed).saved;
    await expectEverywhere([robin, jamie], [103_000, 103_000, 103_000]);
  });
});

describe('two devices and one claim', () => {
  it('subtracts once when both undo it offline', async () => {
    const [robin, jamie] = await twoDevices();
    const { event: logged, saved } = robin.repository.ledger.append(draft({ spend: SPEND }));
    await saved;
    await expectCounters(jamie.repository, ...AFTER);
    await Promise.all([robin, jamie].map(({ db }) => disableNetwork(db)));
    const both = [robin, jamie].map(({ repository }) => repository.ledger.void(logged).saved);
    await Promise.all([robin, jamie].map(({ db }) => enableNetwork(db)));
    expect(await Promise.all(both.map(outcome))).toEqual(['saved', 'saved']);
    await expectEverywhere([robin, jamie], BEFORE);
  });

  it('keeps one of two corrections, and the other device sees its own disappear', async () => {
    const [robin, jamie] = await twoDevices();
    const { event: logged, saved } = robin.repository.ledger.append(draft({ spend: SPEND }));
    await saved;
    await expectCounters(jamie.repository, ...AFTER);
    await disableNetwork(jamie.db);
    const late = jamie.repository.ledger.replace(
      logged,
      draft({ eventId: 'late', spend: { ...SPEND, cents: 9_000 } }),
    );
    await expectCounters(jamie.repository, 109_000, 109_000, 109_000);
    const first = robin.repository.ledger.replace(
      logged,
      draft({ eventId: 'first', spend: { ...SPEND, cents: 3_000 } }),
    );
    await first.saved;
    const refused = expect(late.saved).rejects.toThrow();
    await enableNetwork(jamie.db);
    await refused;
    await expectEverywhere([robin, jamie], [103_000, 103_000, 103_000]);
    await eventually(jamie.repository.ledger.since(ALL), (events) => {
      expect(ids(events)).toContain('first');
      expect(ids(events)).not.toContain('late');
    });
  });
});

describe('a card that changed meanwhile', () => {
  it('refuses a claim with a purchase on a card that was deleted', async () => {
    const [robin, jamie] = await twoDevices();
    await disableNetwork(robin.db);
    const { event: logged, saved } = robin.repository.ledger.append(draft({ spend: SPEND }));
    const refused = expect(saved).rejects.toThrow();
    await jamie.repository.cards.remove(CARD);
    await enableNetwork(robin.db);
    await refused;
    expect(await event(logged.eventId)).toBeUndefined();
    await eventually(robin.repository.cards, (cards) => {
      expect(cards.map((card) => card.id)).toEqual([PLAIN_CARD]);
    });
  });

  it('logs a claim without a purchase, and undoes an old one, without the card', async () => {
    const [robin, jamie] = await twoDevices();
    const old = robin.repository.ledger.append(draft({ spend: SPEND }));
    await old.saved;
    await disableNetwork(robin.db);
    const undone = robin.repository.ledger.void(old.event);
    const plain = robin.repository.ledger.append(draft());
    await jamie.repository.cards.remove(CARD);
    await enableNetwork(robin.db);
    await Promise.all([undone.saved, plain.saved]);
    expect(await event(voidIdOf(old.event))).toBeDefined();
    expect(await event(plain.event.eventId)).toBeDefined();
    expect(await household.admin.read(`households/household-1/cards/${CARD}`)).toBeUndefined();
  });

  it('logs without the bonus that was removed, and undoing that in the same breath works too', async () => {
    const [robin, jamie] = await twoDevices();
    await disableNetwork(robin.db);
    const kept = robin.repository.ledger.append(draft({ spend: SPEND }));
    const undone = robin.repository.ledger.append(draft({ spend: SPEND }));
    const back = robin.repository.ledger.void(undone.event);
    await jamie.repository.cards.patch(CARD, { signupBonus: null });
    await enableNetwork(robin.db);
    await Promise.all([kept.saved, undone.saved, back.saved]);
    for (const { repository } of [robin, jamie]) {
      await cardOf(repository, (card) => {
        expect(card).not.toHaveProperty('signupBonus');
        expect(card.spendByPeriod).toEqual({
          '2030': { cents: 102_500 },
          CY2030: { cents: 102_500 },
        });
      });
    }
  });

  it('rejects a change of a card or a bonus that is gone', async () => {
    const [robin, jamie] = await twoDevices();
    await disableNetwork(robin.db);
    const refused = expect(
      robin.repository.cards.patchSignupBonus(CARD, { completed: true }),
    ).rejects.toThrow();
    await jamie.repository.cards.remove(CARD);
    await enableNetwork(robin.db);
    await refused;
    await expect(robin.repository.cards.patch(CARD, { label: 'Gone' })).rejects.toThrow();
    await expect(
      robin.repository.cards.addSpend(CARD, [{ kind: 'period', periodKey: '2030' }], 5),
    ).rejects.toThrow();
    expect(await household.admin.read(`households/household-1/cards/${CARD}`)).toBeUndefined();
  });
});

describe('what the rules refuse for its content', () => {
  it('rejects, and watchers see the old value again', async () => {
    const [robin] = await twoDevices();
    const bad = robin.repository.ledger.append(draft({ amountCents: -1, spend: SPEND }));
    await expect(bad.saved).rejects.toThrow();
    await expectCounters(robin.repository, ...BEFORE);
    await eventually(robin.repository.ledger.since(ALL), (events) => {
      expect(ids(events)).not.toContain(bad.event.eventId);
    });
    await expect(
      robin.repository.vouchers.patch('voucher-1', { valueCents: 0.5 }),
    ).rejects.toThrow();
    await eventually(robin.repository.vouchers, ([voucher]) => {
      expect(voucher).toEqual(fixtureHousehold().vouchers[0]);
    });
  });

  it('a purchase of nothing leaves the counters whole numbers', async () => {
    const [robin] = await twoDevices();
    const free = robin.repository.ledger.append(draft({ spend: { ...SPEND, cents: 0 } }));
    await free.saved;
    await robin.repository.ledger.void(free.event).saved;
    await robin.repository.cards.addSpend(CARD, [{ kind: 'signup_bonus' }], 0);
    await expectCounters(robin.repository, ...BEFORE);
  });
});

describe('the phrases, one document for all devices', () => {
  const phrase = (id: string, lastUsedOn = '2030-03-10') => ({
    id,
    categoryIds: ['dining'],
    source: 'ai' as const,
    lastUsedOn,
  });
  const stored = async () => {
    const { ai = {}, member = {} } = (await household.admin.read(
      `households/household-1/aliases/all`,
    )) as { ai?: object; member?: object };
    return [...Object.keys(ai), ...Object.keys(member)];
  };

  it('stays within the limit when two devices fill it at once', async () => {
    const seed = fixtureHousehold();
    seed.aliases = Array.from({ length: MAX_ALIASES }, (_, i) =>
      phrase(`phrase ${String(i).padStart(3, '0')}`, '2030-01-01'),
    );
    const [robin, jamie] = await twoDevices(seed);
    for (const { repository, db } of [robin, jamie]) {
      await eventually(repository.aliases, (all) => expect(all).toHaveLength(MAX_ALIASES));
      await disableNetwork(db);
    }
    const saves = [
      robin.repository.aliases.save(phrase('from robin')),
      jamie.repository.aliases.save(phrase('from jamie')),
    ];
    await eventually(robin.repository.aliases, (all) => {
      expect(all.map((alias) => alias.id)).toContain('from robin');
    });
    await enableNetwork(robin.db);
    await saves[0];
    await enableNetwork(jamie.db);
    await saves[1];
    const phrases = await stored();
    expect(phrases).toHaveLength(MAX_ALIASES);
    expect(phrases).toEqual(expect.arrayContaining(['from robin', 'from jamie', 'phrase 002']));
    expect(phrases).not.toContain('phrase 001');
  });

  it('clears half an entry, and an answer that a member has corrected', async () => {
    const [robin] = await twoDevices();
    await household.admin.set('households/household-1/aliases/all', {
      ai: {
        'corner shop': { categoryIds: ['travel'], lastUsedOn: '2030-03-09' },
        half: { lastUsedOn: 'x' },
      },
      member: { 'corner shop': { categoryIds: ['groceries'], lastUsedOn: '2030-03-01' } },
    });
    await eventually(robin.repository.aliases, (all) => {
      expect(all).toEqual([
        {
          id: 'corner shop',
          categoryIds: ['groceries'],
          source: 'member',
          lastUsedOn: '2030-03-01',
        },
      ]);
    });
    await robin.repository.aliases.save(phrase('taco stand'));
    expect((await stored()).toSorted()).toEqual(['corner shop', 'taco stand']);
  });

  it('takes several offline changes in order', async () => {
    const [robin] = await twoDevices();
    await eventually(robin.repository.aliases);
    await disableNetwork(robin.db);
    const { aliases } = robin.repository;
    const all = [
      aliases.save(phrase('a.b/c')),
      aliases.touch('a.b/c', '2030-03-15'),
      aliases.save(phrase('gone')),
      aliases.remove('gone'),
      aliases.touch('corner shop', '2030-03-15'),
    ];
    await eventually(aliases, (now) => {
      expect(now.map((alias) => [alias.id, alias.lastUsedOn]).toSorted()).toEqual([
        ['a.b/c', '2030-03-15'],
        ['corner shop', '2030-03-15'],
      ]);
    });
    await enableNetwork(robin.db);
    await Promise.all(all);
    expect((await stored()).toSorted()).toEqual(['a.b/c', 'corner shop']);
  });
});
