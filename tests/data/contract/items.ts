import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CALENDAR_PREFERENCES,
  DEFAULT_PUSH_PREFERENCES,
  MAX_ALIASES,
  type LearnedAlias,
} from '../../../src/shared/domain/index.ts';
import { CARD, JAMIE, NOW, PLAIN_CARD, ROBIN, diningSearch, fixtureHousehold } from '../fixture.ts';
import {
  byId,
  cardOf,
  counters,
  eventually,
  expectCounters,
  observe,
  type Open,
} from './harness.ts';

export function itemTests(open: Open) {
  describe('items and documents', () => {
    it('starts with the stored household and the signed-in member', async () => {
      const { repository } = await open();
      const seed = fixtureHousehold();
      expect(repository.memberId).toBe(ROBIN);
      expect(repository.householdId).toBe(seed.settings.id);
      expect(await eventually(repository.settings)).toEqual(seed.settings);
      expect(await eventually(repository.vouchers)).toEqual(seed.vouchers);
      expect(await eventually(repository.offers)).toEqual(seed.offers);
      expect(await eventually(repository.diningSpots)).toEqual(seed.diningSpots);
      expect(await eventually(repository.enrollments)).toEqual(seed.enrollments);
      const members = await eventually(repository.members);
      expect(members).toHaveLength(2);
      expect(members).toEqual(expect.arrayContaining(seed.members));
    });

    it('patches only the named keys, and clears with null', async () => {
      const { repository } = await open();
      await repository.vouchers.patch('voucher-1', { redeemed: true, notes: null });
      const [before] = fixtureHousehold().vouchers;
      const { notes: _, ...rest } = before ?? {};
      await eventually(repository.vouchers, (vouchers) => {
        expect(vouchers).toStrictEqual([{ ...rest, redeemed: true }]);
      });

      await repository.settings.patch({ feeWaived: true, homeArea: null });
      await eventually(repository.settings, (settings) => {
        expect(settings).toStrictEqual({
          id: 'household-1',
          name: 'Example household',
          timezone: 'America/New_York',
          feeWaived: true,
        });
      });
    });

    it('rejects a patch of an item that is not there', async () => {
      const { repository } = await open();
      await expect(repository.offers.patch('nothing', { minSpendCents: 1 })).rejects.toThrow();
      expect(await eventually(repository.offers)).toHaveLength(1);
    });

    it('puts a new item, replaces a whole one, and removes one', async () => {
      const { repository } = await open();
      const offer = {
        id: 'offer-2',
        cardInstanceId: CARD,
        merchant: 'Example Shoes',
        minSpendCents: 0,
        rewardCents: 500,
        expiresOn: '2030-06-01',
        status: 'added' as const,
        notes: 'Online only',
      };
      await repository.offers.put(offer);
      await eventually(repository.offers, (offers) => {
        expect(offers).toHaveLength(2);
        expect(byId(offers, 'offer-2')).toStrictEqual(offer);
      });
      const { notes: _, ...shorter } = offer;
      await repository.offers.put(shorter);
      await eventually(repository.offers, (offers) => {
        expect(offers).toHaveLength(2);
        expect(byId(offers, 'offer-2')).toStrictEqual(shorter);
      });
      await repository.offers.remove('offer-1');
      await repository.offers.remove('never-there');
      await eventually(repository.offers, (offers) => {
        expect(offers).toStrictEqual([shorter]);
      });
    });

    it('keeps both of two edits to different keys from two devices', async ({ skip }) => {
      const { repository, asMember } = await open();
      if (!asMember) return skip();
      const other = await asMember(JAMIE);
      await Promise.all([
        repository.vouchers.patch('voucher-1', { redeemed: true }),
        other.vouchers.patch('voucher-1', { notes: 'Booked' }),
      ]);
      for (const session of [repository, other]) {
        await eventually(session.vouchers, (vouchers) => {
          expect(byId(vouchers, 'voucher-1')).toMatchObject({ redeemed: true, notes: 'Booked' });
        });
      }
    });
  });

  describe('cards', () => {
    it('changes one map entry and leaves the others', async () => {
      const { repository } = await open();
      const { cards } = repository;
      await Promise.all([
        cards.setQuarterActivated(CARD, '2030-Q2', true),
        cards.setQuarterActivated(CARD, '2030-Q3', false),
        cards.setCapReached(CARD, 'groceries', '2030-Q1', true),
        cards.setCapReached(CARD, 'groceries', '2030-Q2', true),
        cards.setCapReached(CARD, 'fuel', '2030', true),
        cards.setRotatingCategories(CARD, '2030-Q2', ['fuel']),
        cards.setRotatingCategories(CARD, '2030-Q3', ['dining', 'travel']),
      ]);
      await cardOf(repository, (card) => {
        expect(card).toMatchObject({
          notes: 'In the drawer',
          activatedQuarters: { '2030-Q1': true, '2030-Q2': true, '2030-Q3': false },
          capReached: { groceries: { '2030-Q1': true, '2030-Q2': true }, fuel: { '2030': true } },
          rotatingCategories: { '2030-Q2': ['fuel'], '2030-Q3': ['dining', 'travel'] },
        });
      });
      await cards.setCapReached(CARD, 'groceries', '2030-Q1', false);
      await cards.setRotatingCategories(CARD, '2030-Q2', null);
      await cardOf(repository, (card) => {
        expect(card.capReached?.groceries).toEqual({ '2030-Q1': false, '2030-Q2': true });
        expect(card.rotatingCategories).toStrictEqual({ '2030-Q3': ['dining', 'travel'] });
      });
    });

    it('keeps map entries that two devices set at once', async ({ skip }) => {
      const { repository, asMember } = await open();
      if (!asMember) return skip();
      const other = await asMember(JAMIE);
      await Promise.all([
        repository.cards.setCapReached(CARD, 'groceries', '2030-Q1', true),
        other.cards.setCapReached(CARD, 'groceries', '2030-Q2', true),
        repository.cards.addSpend(CARD, [{ kind: 'signup_bonus' }], 100),
        other.cards.addSpend(CARD, [{ kind: 'signup_bonus' }], 200),
      ]);
      for (const session of [repository, other]) {
        await cardOf(session, (card) => {
          expect(card.capReached?.groceries).toEqual({ '2030-Q1': true, '2030-Q2': true });
          expect(card.signupBonus?.spend.cents).toBe(100_300);
        });
      }
    });

    it("edits the sign-up bonus without touching another device's purchase", async ({ skip }) => {
      const { repository, asMember } = await open();
      const { cards } = repository;
      const patch = { deadline: '2030-07-01', completed: true, reward: null };
      if (!asMember) return skip();
      const other = await asMember(JAMIE);
      await cards.patchSignupBonus(CARD, { reward: 'Example points' });
      await cardOf(repository, (c) => expect(c.signupBonus?.reward).toBe('Example points'));
      await Promise.all([
        other.cards.addSpend(CARD, [{ kind: 'signup_bonus' }], 300),
        cards.patchSignupBonus(CARD, patch),
      ]);
      for (const session of [repository, other]) {
        await cardOf(session, (card) => {
          expect(card.signupBonus).toMatchObject({
            targetCents: 400_000,
            deadline: '2030-07-01',
            completed: true,
            spend: { cents: 100_300 },
          });
          expect(card.signupBonus).not.toHaveProperty('reward');
        });
      }
      await expect(cards.patchSignupBonus(PLAIN_CARD, { completed: true })).rejects.toThrow();
    });

    it('remembers what was picked for each rate, and forgets it', async () => {
      const { repository } = await open();
      const { cards } = repository;
      await cards.setChosenCategories(PLAIN_CARD, 'choice-a', ['dining']);
      await cards.setChosenCategories(PLAIN_CARD, 'choice-b', ['travel']);
      await cards.setChosenCategories(PLAIN_CARD, 'choice-a', null);
      await cardOf(
        repository,
        (card) => expect(card.chosenCategories).toEqual({ 'choice-b': ['travel'] }),
        PLAIN_CARD,
      );
    });

    it('calibrates one counter and remembers the day', async () => {
      const { repository } = await open();
      const { cards } = repository;
      await cards.calibrateSpend(CARD, { kind: 'signup_bonus' }, 150_000, '2030-03-14');
      await cards.calibrateSpend(
        CARD,
        { kind: 'period', periodKey: '2030' },
        160_000,
        '2030-03-15',
      );
      await cards.calibrateSpend(
        PLAIN_CARD,
        { kind: 'period', periodKey: 'CY2029' },
        7,
        '2030-03-15',
      );
      await cardOf(repository, (card) => {
        expect(card.signupBonus).toMatchObject({
          targetCents: 400_000,
          spend: { cents: 150_000, asOf: '2030-03-14', setAt: NOW },
        });
        expect(card.spendByPeriod).toEqual({
          '2030': { cents: 160_000, asOf: '2030-03-15', setAt: NOW },
          CY2030: { cents: 100_000 },
        });
      });
      await cardOf(
        repository,
        (card) =>
          expect(card.spendByPeriod).toEqual({
            CY2029: { cents: 7, asOf: '2030-03-15', setAt: NOW },
          }),
        PLAIN_CARD,
      );
    });

    it('adds spend to the named counters, and a negative amount takes it back', async () => {
      const { repository } = await open();
      const both = [
        { kind: 'signup_bonus' as const },
        { kind: 'period' as const, periodKey: '2030' },
      ];
      await repository.cards.calibrateSpend(CARD, { kind: 'signup_bonus' }, 100_000, '2030-03-01');
      await repository.cards.addSpend(CARD, both, 1_234);
      const card = await expectCounters(repository, 101_234, 101_234, 100_000);
      expect(card.signupBonus?.spend).toMatchObject({ asOf: '2030-03-01', setAt: NOW });
      await repository.cards.addSpend(CARD, both, -1_234);
      await expectCounters(repository, 100_000, 100_000, 100_000);
      // A counter that nobody has used yet starts at zero.
      await repository.cards.addSpend(PLAIN_CARD, [{ kind: 'period', periodKey: '2030' }], 50);
      await cardOf(
        repository,
        (plain) => expect(counters(plain)).toEqual([undefined, 50, undefined]),
        PLAIN_CARD,
      );
    });
  });

  describe('learned phrases', () => {
    const alias = (id: string, over: Partial<LearnedAlias> = {}): LearnedAlias => ({
      id,
      categoryIds: ['dining'],
      source: 'ai',
      lastUsedOn: '2030-03-10',
      ...over,
    });

    it('never replaces a member alias with an ai one', async () => {
      const { repository } = await open();
      const { aliases } = repository;
      await aliases.save(alias('corner shop'));
      await aliases.save(alias('taco stand'));
      await eventually(aliases, (all) => {
        expect(all).toHaveLength(2);
        expect(byId(all, 'corner shop')).toMatchObject({
          source: 'member',
          categoryIds: ['groceries'],
        });
      });
      await aliases.save(alias('taco stand', { source: 'member', categoryIds: ['travel'] }));
      await aliases.remove('corner shop');
      await aliases.remove('never there');
      await eventually(aliases, (all) => {
        expect(all).toEqual([alias('taco stand', { source: 'member', categoryIds: ['travel'] })]);
      });
    });

    it('ignores a phrase without a letter or digit', async () => {
      const { repository } = await open();
      await repository.aliases.save(alias(''));
      await repository.aliases.save(alias('taco stand'));
      await eventually(repository.aliases, (all) => {
        expect(all.map((a) => a.id).toSorted()).toEqual(['corner shop', 'taco stand']);
      });
    });

    it('evicts the phrase unused for longest to stay within the limit', async () => {
      const seed = fixtureHousehold();
      seed.aliases = Array.from({ length: MAX_ALIASES }, (_, i) =>
        alias(`phrase ${String(i).padStart(3, '0')}`, {
          lastUsedOn: i === 7 || i === 9 ? '2029-01-01' : '2030-01-01',
        }),
      );
      const { repository } = await open(seed);
      const { aliases } = repository;
      await eventually(aliases, (all) => expect(all).toHaveLength(MAX_ALIASES));
      await aliases.save(alias('new one'));
      await eventually(aliases, (all) => {
        expect(all).toHaveLength(MAX_ALIASES);
        const phrases = all.map((a) => a.id);
        expect(phrases).toContain('new one');
        expect(phrases).not.toContain('phrase 007');
        expect(phrases).toContain('phrase 009');
      });
      // One that is there already needs no room.
      await aliases.save(alias('new one', { source: 'member' }));
      await eventually(aliases, (all) => {
        expect(byId(all, 'new one').source).toBe('member');
        expect(all.map((a) => a.id)).toContain('phrase 009');
      });
    });

    it('notes a use at most once a day', async () => {
      const { repository } = await open();
      const { aliases } = repository;
      const watcher = observe(aliases);
      await watcher.until((all) => expect(all).toHaveLength(1));
      await aliases.touch('corner shop', '2030-03-15');
      await watcher.until((all) => expect(byId(all, 'corner shop').lastUsedOn).toBe('2030-03-15'));
      const before = watcher.values.length;
      await aliases.touch('corner shop', '2030-03-15');
      await aliases.touch('corner shop', '2030-03-15');
      // A write that does change something, so that an unwanted one before it would show.
      await aliases.save(alias('taco stand'));
      await watcher.until((all) => expect(all).toHaveLength(2));
      expect(watcher.values.slice(before).filter((all) => all.length === 1)).toEqual([]);
      watcher.stop();
    });
  });

  describe("a member's own", () => {
    it('preferences start as the defaults and change for that member only', async ({ skip }) => {
      const { repository, asMember } = await open();
      const defaults = {
        id: ROBIN,
        calendar: DEFAULT_CALENDAR_PREFERENCES,
        push: DEFAULT_PUSH_PREFERENCES,
      };
      expect(await eventually(repository.preferences)).toStrictEqual(defaults);
      await repository.preferences.patch({ themeId: 'dark', push: { weeklyDigest: false } });
      await eventually(repository.preferences, (own) => {
        expect(own).toStrictEqual({ ...defaults, themeId: 'dark', push: { weeklyDigest: false } });
      });
      await repository.preferences.patch({ themeId: null });
      await eventually(repository.preferences, (own) => {
        expect(own).toStrictEqual({ ...defaults, push: { weeklyDigest: false } });
      });
      if (!asMember) return skip();
      const other = await asMember(JAMIE);
      await eventually(other.preferences, (own) => {
        expect(own).toStrictEqual(fixtureHousehold().preferences[0]);
      });
    });

    it('restaurant searches stay out of the backup and away from others', async ({ skip }) => {
      const { repository, asMember } = await open();
      await repository.diningSearches.put(diningSearch());
      await eventually(repository.diningSearches, (searches) => {
        expect(searches).toEqual([diningSearch()]);
      });
      const backup = await repository.exportBackup();
      expect(JSON.stringify(backup)).not.toContain(diningSearch().attributionHtml);
      expect(JSON.stringify(backup)).not.toContain('search-1');
      if (!asMember) return skip();
      const other = await asMember(JAMIE);
      expect(await eventually(other.diningSearches)).toEqual([]);
      await other.diningSearches.put(diningSearch('search-2'));
      await eventually(other.diningSearches, (searches) => expect(searches).toHaveLength(1));
      expect(await eventually(repository.diningSearches)).toEqual([diningSearch()]);
    });
  });
}
