import { beforeAll, describe, expect, it } from 'vitest';
import { loadCatalog } from '../../src/catalog/index.ts';
import { buildDemoSeed, DEMO_TIMEZONE, demoCaptures } from '../../src/data/demo/seed/index.ts';
import type { DemoSeed } from '../../src/data/demo/seed-type.ts';
import { templateIdOn } from '../../src/shared/cards/instance.ts';
import {
  normalizePhrase,
  type BenefitDefinition,
  type Catalog,
  type ClaimEvent,
  type Frequency,
  type IsoDate,
} from '../../src/shared/domain/index.ts';
import { foldLedger } from '../../src/shared/ledger/fold.ts';
import { benefitStates } from '../../src/shared/ledger/states.ts';
import { versionOn } from '../../src/shared/periods/benefits.ts';
import { addDays, daysBetween, isIsoDate } from '../../src/shared/periods/dates.ts';
import { periodOn, quarterKey } from '../../src/shared/periods/periods.ts';

let catalog: Catalog;
beforeAll(async () => {
  catalog = await loadCatalog();
});

const TODAYS = [
  '2027-01-01',
  '2027-01-02',
  '2027-03-31',
  '2027-07-01',
  '2027-08-16',
  '2027-12-31',
  '2028-02-29',
];

const unique = (values: string[]) => expect(new Set(values).size).toBe(values.length);

/** Every string that looks like a day or an instant, but for schedules that lie ahead. */
function pastValues(value: unknown, key = ''): string[] {
  if (typeof value === 'string') {
    const ahead = ['renewalDate', 'deadline', 'expiresOn'].includes(key);
    return !ahead && /^\d{4}-\d{2}-\d{2}/.test(value) ? [value] : [];
  }
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([k, v]) => pastValues(v, Array.isArray(value) ? key : k));
}

describe.each(TODAYS)('the demo household on %s', (today: IsoDate) => {
  let seed: DemoSeed;
  beforeAll(() => {
    seed = buildDemoSeed(today, catalog);
  });

  const cardOf = (id: string) => {
    const card = seed.data.cards.find((c) => c.id === id);
    if (!card) throw new Error(`no card ${id}`);
    return card;
  };
  const claims = () => seed.data.ledger.filter((e): e is ClaimEvent => e.type === 'claim');
  const benefitOf = (claim: ClaimEvent): BenefitDefinition => {
    const template = catalog.cards[templateIdOn(cardOf(claim.cardInstanceId), claim.claimedOn)];
    const benefit = versionOn(template?.benefits ?? [], claim.benefitId, claim.claimedOn);
    if (!benefit) throw new Error(`no benefit ${claim.benefitId}`);
    return benefit;
  };

  it('is the same every time', () => {
    expect(buildDemoSeed(today, catalog)).toEqual(seed);
  });

  it('has unique ids', () => {
    const { data } = seed;
    unique(data.ledger.map((e) => e.eventId));
    for (const list of [
      data.members,
      data.cards,
      data.vouchers,
      data.offers,
      data.diningSpots,
      data.enrollments,
      data.aliases,
      seed.diningSearches,
      demoCaptures(today),
    ]) {
      unique(list.map((item) => item.id));
    }
  });

  it('dates nothing that happened in the future', () => {
    const days = pastValues({ ...seed, captures: demoCaptures(today) });
    for (const value of days) expect(value.slice(0, 10) <= today, value).toBe(true);
    for (const value of days) expect(isIsoDate(value.slice(0, 10)), value).toBe(true);
  });

  it('refers only to members, cards and catalog entries that exist', () => {
    const { data } = seed;
    const members = data.members.map((m) => m.id);
    expect(members).toContain(seed.memberId);
    expect(data.settings.timezone).toBe(DEMO_TIMEZONE);
    for (const card of data.cards) {
      const template = catalog.cards[card.templateId];
      expect(template, card.templateId).toBeDefined();
      for (const id of [card.cardholderId, ...card.carriedBy]) expect(members).toContain(id);
      for (const id of card.perCardholderMemberIds ?? []) expect(members).toContain(id);
      for (const id of Object.keys(card.capReached ?? {})) {
        const rates = [...(template?.earningRates ?? []), template?.rotating];
        expect(rates.map((r) => r?.id)).toContain(id);
      }
      for (const ids of Object.values(card.rotatingCategories ?? {})) {
        for (const id of ids) expect(catalog.categories[id], id).toBeDefined();
      }
    }
    for (const event of data.ledger) {
      expect(members).toContain(event.updatedBy);
      cardOf(event.cardInstanceId);
    }
    for (const claim of claims()) {
      const benefit = benefitOf(claim);
      expect(claim.memberId !== undefined).toBe(benefit.perCardholder === true);
    }
    for (const item of [...data.offers, ...data.enrollments, ...data.vouchers]) {
      if (item.cardInstanceId) cardOf(item.cardInstanceId);
    }
    for (const item of [...data.offers, ...data.aliases]) {
      for (const id of item.categoryIds ?? []) expect(catalog.categories[id], id).toBeDefined();
    }
    for (const spot of data.diningSpots) expect(members).toContain(spot.addedBy);
    for (const e of data.enrollments) {
      expect(members).toContain(e.memberId);
      const template = catalog.cards[cardOf(e.cardInstanceId ?? '').templateId];
      const targets = {
        loyalty: template?.loyalty.map((l) => l.programId),
        perk: template?.perks.map((p) => p.id),
        benefit: template?.benefits.map((b) => b.id),
      };
      expect(targets[e.kind]).toContain(e.targetId);
    }
    for (const alias of data.aliases) expect(alias.id).toBe(normalizePhrase(alias.id));
  });

  it('has the cards that show how a household differs', () => {
    const { cards } = seed.data;
    expect(cards.length).toBeGreaterThanOrEqual(5);
    expect(new Set(cards.map((c) => c.templateId)).size).toBe(3);
    expect(new Set(cards.map((c) => c.carriedBy.join())).size).toBeGreaterThanOrEqual(4);
    expect(cards.some((c) => c.isAuthorizedUser)).toBe(true);
    expect(cards.some((c) => c.feeWaived === true)).toBe(true);
    expect(cards.some((c) => c.status === 'closed' && c.closedOn)).toBe(true);
    expect(cards.every((c) => c.openDate <= today)).toBe(true);
    expect(seed.data.preferences.every((p) => p.layout === undefined)).toBe(true);
  });

  it('has claims of every kind in this period and the last', () => {
    const voided = new Set(
      seed.data.ledger.flatMap((e) => (e.type === 'void' ? [e.voidsEventId] : [])),
    );
    const seen = new Set<string>();
    for (const claim of claims()) {
      const benefit = benefitOf(claim);
      const { frequency } = benefit;
      if (frequency === 'multi_year' || frequency === 'one_time') continue;
      const { renewalDate } = cardOf(claim.cardInstanceId);
      const now = periodOn(frequency, today, renewalDate);
      const before = periodOn(frequency, addDays(now.firstDay, -1), renewalDate);
      const when = claim.periodKey === now.key ? 'this' : 'last';
      expect(claim.periodKey).toBe(when === 'this' ? now.key : before.key);
      const value = benefit.monthlyValueCents ? 0 : (benefit.valueCents ?? 0);
      if (voided.has(claim.eventId)) seen.add(`${when} voided`);
      else if (claim.status === 'pending') seen.add(`${when} pending`);
      else seen.add(`${when} ${claim.amountCents < value ? 'partial' : 'claimed'}`);
    }
    const wanted = ['this', 'last'].flatMap((when) =>
      ['claimed', 'partial', 'pending', 'voided'].map((kind) => `${when} ${kind}`),
    );
    expect([...seen].toSorted()).toEqual(wanted.toSorted());
  });

  it('claims credits of every frequency the three cards have', () => {
    const inCatalog = new Set(
      Object.values(catalog.cards).flatMap((c) => c.benefits.map((b) => b.frequency)),
    );
    const claimed = new Set<Frequency>(claims().map((c) => benefitOf(c).frequency));
    expect([...claimed].toSorted()).toEqual([...inCatalog].toSorted());
  });

  it('has a per-person benefit claimed by each person', () => {
    const by = claims()
      .filter((c) => c.memberId !== undefined)
      .map((c) => c.memberId);
    expect(new Set(by)).toEqual(new Set(seed.data.members.map((m) => m.id)));
  });

  it('shows open benefits in several states', () => {
    const states = benefitStates({
      cards: seed.data.cards,
      catalog,
      ledger: foldLedger(seed.data.ledger),
      today,
    });
    const statuses = new Set(states.map((s) => s.status));
    for (const status of ['available', 'partial', 'pending', 'claimed'] as const) {
      expect(statuses).toContain(status);
    }
  });

  it('has a sign-up bonus in progress, one completed, and counters with and without a day', () => {
    const bonuses = seed.data.cards.flatMap((c) => c.signupBonus ?? []);
    const open = bonuses.filter((b) => !b.completed);
    expect(open.some((b) => b.spend.cents > 0 && b.spend.cents < b.targetCents)).toBe(true);
    expect(open.every((b) => b.deadline >= today)).toBe(true);
    expect(bonuses.some((b) => b.completed && b.spend.cents >= b.targetCents)).toBe(true);
    const counters = [
      ...bonuses.map((b) => b.spend),
      ...seed.data.cards.flatMap((c) => Object.values(c.spendByPeriod ?? {})),
    ];
    expect(counters.some((c) => c.asOf !== undefined)).toBe(true);
    expect(counters.some((c) => c.asOf === undefined)).toBe(true);
    for (const c of counters) expect(c.setAt === undefined).toBe(c.asOf === undefined);
  });

  it('has rotating quarters switched on and off, and a reached cap', () => {
    const quarter = quarterKey(today);
    const states = seed.data.cards.map((c) => c.activatedQuarters?.[quarter]);
    expect(states).toContain(true);
    expect(states).toContain(false);
    const reached = seed.data.cards.flatMap((c) =>
      Object.values(c.capReached ?? {}).flatMap((periods) => Object.values(periods)),
    );
    expect(reached).toContain(true);
  });

  it('has vouchers and offers in every state', () => {
    const { vouchers, offers } = seed.data;
    expect(vouchers.some((v) => v.valueCents !== undefined)).toBe(true);
    expect(vouchers.some((v) => v.valueCents === undefined)).toBe(true);
    expect(
      vouchers.some((v) => {
        const left = daysBetween(today, v.expiresOn);
        return !v.redeemed && left >= 0 && left <= 14;
      }),
    ).toBe(true);
    expect(vouchers.some((v) => v.redeemed && v.redeemedOn)).toBe(true);
    expect(vouchers.some((v) => !v.redeemed && v.expiresOn < today)).toBe(true);
    expect(offers.some((o) => o.status === 'added' && o.expiresOn >= today)).toBe(true);
    expect(offers.some((o) => o.status === 'redeemed' && o.redeemedOn)).toBe(true);
    expect(offers.some((o) => o.status === 'added' && o.expiresOn < today)).toBe(true);
  });

  it('has restaurants, enrollments, phrases and inbox purchases', () => {
    const { data } = seed;
    expect(new Set(data.diningSpots.map((s) => s.city)).size).toBe(2);
    expect(data.diningSpots.every((s) => s.verifiedOn)).toBe(true);
    const states = data.enrollments.filter((e) => e.kind === 'loyalty').map((e) => e.state);
    expect(new Set(states).size).toBe(2);
    expect(data.aliases.length).toBeGreaterThan(0);
    expect(demoCaptures(today).length).toBeGreaterThan(0);
  });
});
