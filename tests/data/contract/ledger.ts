import { describe, expect, it } from 'vitest';
import { voidIdOf, type HouseholdRepository } from '../../../src/data/repository.ts';
import type { ClaimEvent, LedgerEvent, SpendApplied } from '../../../src/shared/domain/index.ts';
import { foldLedger } from '../../../src/shared/ledger/fold.ts';
import { CARD, JAMIE, NOW, PLAIN_CARD, ROBIN, claim, draft, fixtureHousehold } from '../fixture.ts';
import { cardOf, eventually, expectCounters, ids, observe, type Open } from './harness.ts';

const ALL = '2000-01-01';
const SPEND: SpendApplied = { cents: 2_500, signupBonus: true, periodKeys: ['2030', 'CY2030'] };
const SEEDED = ['february-claim', 'march-claim', 'old-claim'];

const seeded = (eventId: string): ClaimEvent => {
  const event = fixtureHousehold().ledger.find((e) => e.eventId === eventId);
  if (event?.type !== 'claim') throw new Error(`no claim ${eventId}`);
  return event;
};
const expectEvents = (repository: HouseholdRepository, ...expected: string[]) =>
  eventually(repository.ledger.since(ALL), (events) => {
    expect(ids(events)).toEqual(expected.toSorted());
  });

export function ledgerTests(open: Open) {
  describe('logging a claim', () => {
    it('sets the author, the time and an id, and adds the spend', async () => {
      const { repository } = await open();
      const input = draft({ spend: SPEND, notes: 'Dinner' });
      const { event, saved } = repository.ledger.append(input);
      await saved;
      expect(event).toStrictEqual({
        ...input,
        type: 'claim',
        eventId: expect.stringMatching(/./),
        updatedBy: ROBIN,
        updatedAt: NOW,
      });
      const events = await expectEvents(repository, ...SEEDED, event.eventId);
      expect(events.find((e) => e.eventId === event.eventId)).toStrictEqual(event);
      await expectCounters(repository, 102_500, 102_500, 102_500);
    });

    it('leaves the counters alone without spend', async () => {
      const { repository } = await open();
      const { event, saved } = repository.ledger.append(draft());
      await saved;
      await expectEvents(repository, ...SEEDED, event.eventId);
      await expectCounters(repository, 100_000, 100_000, 100_000);
    });

    it('changes nothing for an id that is already there', async () => {
      const { repository } = await open();
      const first = repository.ledger.append(draft({ eventId: 'capture-1', spend: SPEND }));
      await first.saved;
      const again = repository.ledger.append(
        draft({ eventId: 'capture-1', spend: SPEND, amountCents: 9_999 }),
      );
      await again.saved;
      expect(again.event.eventId).toBe('capture-1');
      const events = await expectEvents(repository, ...SEEDED, 'capture-1');
      expect(events.find((e) => e.eventId === 'capture-1')).toStrictEqual(first.event);
      await expectCounters(repository, 102_500, 102_500, 102_500);
    });
  });

  describe('undoing a claim', () => {
    it('appends a void with the day of the claim and subtracts the spend', async () => {
      const { repository, setClock } = await open();
      const logged = repository.ledger.append(
        draft({ claimedOn: '2030-03-14', spend: SPEND, memberId: ROBIN }),
      );
      await logged.saved;
      setClock('2030-03-20T12:00:00.000Z');
      const undone = repository.ledger.void(logged.event);
      await undone.saved;
      expect(undone.event).toStrictEqual({
        type: 'void',
        eventId: voidIdOf(logged.event),
        voidsEventId: logged.event.eventId,
        cardInstanceId: CARD,
        benefitId: 'dining-credit',
        memberId: ROBIN,
        periodKey: '2030-03',
        claimedOn: '2030-03-14',
        updatedBy: ROBIN,
        updatedAt: '2030-03-20T12:00:00.000Z',
      });
      // The claim itself is still there, as it was.
      const events = await expectEvents(
        repository,
        ...SEEDED,
        logged.event.eventId,
        undone.event.eventId,
      );
      expect(events.find((e) => e.eventId === logged.event.eventId)).toStrictEqual(logged.event);
      expect(foldLedger(events).claims.map((c) => c.eventId)).not.toContain(logged.event.eventId);
      await expectCounters(repository, 100_000, 100_000, 100_000);
    });

    it('subtracts once however often it is undone', async () => {
      const { repository } = await open();
      const { event, saved } = repository.ledger.append(draft({ spend: SPEND }));
      await saved;
      await repository.ledger.void(event).saved;
      await repository.ledger.void(event).saved;
      await expectCounters(repository, 100_000, 100_000, 100_000);
    });

    it('subtracts once when two devices undo it', async ({ skip }) => {
      const { repository, asMember } = await open();
      if (!asMember) return skip();
      const other = await asMember(JAMIE);
      const { event, saved } = repository.ledger.append(draft({ spend: SPEND }));
      await saved;
      await expectCounters(other, 102_500, 102_500, 102_500);
      await Promise.allSettled([
        repository.ledger.void(event).saved,
        other.ledger.void(event).saved,
      ]);
      for (const session of [repository, other]) {
        await expectEvents(session, ...SEEDED, event.eventId, voidIdOf(event));
        await expectCounters(session, 100_000, 100_000, 100_000);
      }
    });

    it('leaves alone a counter set from a statement since', async () => {
      const { repository, setClock } = await open();
      const { event, saved } = repository.ledger.append(draft({ spend: SPEND }));
      await saved;
      const year = { kind: 'period' as const, periodKey: '2030' };
      setClock('2030-03-15T17:00:01.000Z');
      await repository.cards.calibrateSpend(CARD, year, 300_000, '2030-03-20');
      await cardOf(repository, (card) => expect(card.spendByPeriod?.['2030']?.cents).toBe(300_000));
      await repository.ledger.void(event).saved;
      await expectCounters(repository, 100_000, 300_000, 100_000);
    });

    it('takes back an older purchase that was logged after the statement', async () => {
      const { repository, setClock } = await open();
      const year = { kind: 'period' as const, periodKey: '2030' };
      await repository.cards.calibrateSpend(CARD, year, 300_000, '2030-03-15');
      setClock('2030-03-15T17:00:01.000Z');
      const { event, saved } = repository.ledger.append(
        draft({ claimedOn: '2030-03-01', spend: SPEND }),
      );
      await saved;
      await expectCounters(repository, 102_500, 302_500, 102_500);
      await repository.ledger.void(event).saved;
      await expectCounters(repository, 100_000, 300_000, 100_000);
    });
  });

  describe('correcting a claim', () => {
    it('swaps the claim and its spend in one step', async () => {
      const { repository } = await open();
      const { event, saved } = repository.ledger.append(draft({ spend: SPEND }));
      await saved;
      const watcher = observe(repository.ledger.since(ALL));
      await watcher.until((events) => expect(ids(events)).toContain(event.eventId));
      const fixed = repository.ledger.replace(
        event,
        draft({ amountCents: 3_000, spend: { ...SPEND, cents: 3_000 } }),
      );
      await fixed.saved;
      await watcher.until((events) => expect(ids(events)).toContain(fixed.event.eventId));
      watcher.stop();
      for (const events of watcher.values) {
        const seen = ids(events);
        expect(seen.includes(voidIdOf(event))).toBe(seen.includes(fixed.event.eventId));
      }
      await expectEvents(
        repository,
        ...SEEDED,
        event.eventId,
        voidIdOf(event),
        fixed.event.eventId,
      );
      await expectCounters(repository, 103_000, 103_000, 103_000);
    });

    it('leaves a counter that was set from a statement since as it is', async () => {
      const { repository, setClock } = await open();
      const { event, saved } = repository.ledger.append(draft({ spend: SPEND }));
      await saved;
      const year = { kind: 'period' as const, periodKey: '2030' };
      setClock('2030-03-15T17:00:01.000Z');
      await repository.cards.calibrateSpend(CARD, year, 300_000, '2030-03-15');
      setClock('2030-03-15T17:00:02.000Z');
      const fixed = repository.ledger.replace(
        event,
        draft({ amountCents: 3_000, spend: { ...SPEND, cents: 3_000 } }),
      );
      await fixed.saved;
      await expectCounters(repository, 103_000, 300_000, 103_000);
      expect(fixed.event.spend?.periodKeys).not.toContain('2030');
      await repository.ledger.void(fixed.event).saved;
      await expectCounters(repository, 100_000, 300_000, 100_000);
    });

    it('refuses to correct a claim that is already undone', async () => {
      const { repository } = await open();
      const { event, saved } = repository.ledger.append(draft({ spend: SPEND }));
      await saved;
      await repository.ledger.void(event).saved;
      await expect(
        repository.ledger.replace(event, draft({ spend: SPEND })).saved,
      ).rejects.toThrow();
      await expectEvents(repository, ...SEEDED, event.eventId, voidIdOf(event));
      await expectCounters(repository, 100_000, 100_000, 100_000);
    });
  });

  describe('reading the ledger', () => {
    it('since includes its first day and nothing before it', async () => {
      const { repository } = await open();
      const since = (from: string) => eventually(repository.ledger.since(from));
      expect(ids(await since('2030-02-10'))).toEqual(['february-claim', 'march-claim']);
      expect(ids(await since('2030-02-11'))).toEqual(['march-claim']);
      expect(await since('2031-01-01')).toEqual([]);
    });

    it('between includes both ends', async () => {
      const { repository } = await open();
      const between = async (from: string, to: string) =>
        ids(await repository.ledger.between(from, to));
      expect(await between('2027-05-03', '2030-02-10')).toEqual(['february-claim', 'old-claim']);
      expect(await between('2027-05-04', '2030-02-09')).toEqual([]);
      expect(await between('2030-03-02', '2030-03-02')).toEqual(['march-claim']);
    });

    it('ofBenefit follows one benefit of one card over all years', async () => {
      const seed = fixtureHousehold();
      // Each differs from the old claim in one thing only.
      seed.ledger.push(
        claim({ eventId: 'other-card', benefitId: 'entry-fee' }),
        claim({ eventId: 'other-benefit', cardInstanceId: PLAIN_CARD }),
      );
      const { repository } = await open(seed);
      const recent = observe(repository.ledger.since('2029-01-01'));
      const benefit = observe(repository.ledger.ofBenefit(PLAIN_CARD, 'entry-fee'));
      await benefit.until((events) => expect(ids(events)).toEqual(['old-claim']));
      const old = seeded('old-claim');
      const undone = repository.ledger.void(old);
      await undone.saved;
      await benefit.until((events) =>
        expect(ids(events)).toEqual(['old-claim', undone.event.eventId]),
      );
      // It has the day of its claim, which is why `since` is not enough.
      await recent.until((events) => expect(ids(events)).not.toContain(undone.event.eventId));
      benefit.stop();
      recent.stop();
    });

    it('never loses or alters an event', async () => {
      const { repository } = await open();
      const { ledger, cards } = repository;
      const first = ledger.append(draft({ spend: SPEND }));
      await first.saved;
      const second = ledger.replace(first.event, draft({ amountCents: 1, status: 'pending' }));
      await second.saved;
      const third = ledger.void(seeded('march-claim'));
      await third.saved;
      await cards.remove(CARD);
      const written: LedgerEvent[] = [first.event, second.event, third.event];
      const expected = [...fixtureHousehold().ledger, ...written];
      const events = await expectEvents(repository, ...ids(expected), voidIdOf(first.event));
      for (const event of expected) {
        expect(events.find((e) => e.eventId === event.eventId)).toStrictEqual(event);
      }
    });
  });
}
