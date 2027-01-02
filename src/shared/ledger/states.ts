// What is left of every benefit: the answer the credit widgets, the which-card ranking and the Worker's reminders
// all read.
import type {
  BenefitDefinition,
  CardInstance,
  CardTemplate,
  Catalog,
  Cents,
  ClaimDraft,
  ClaimEvent,
  ClaimTarget,
  IsoDate,
  MemberId,
  PeriodKey,
  SpendApplied,
} from '../domain/index.ts';
import { benefitHolders, templateIdOn } from '../cards/instance.ts';
import { valueInPeriod, versionOn } from '../periods/benefits.ts';
import { addDays, addYears } from '../periods/dates.ts';
import { ONE_TIME_KEY, type PeriodWindow, periodOn, rollingKey } from '../periods/periods.ts';
import { claimGroupKey, type LedgerFold } from './fold.ts';
import { readCounter } from './spend.ts';

/**
 * - `locked`: its spend threshold isn't met
 * - `available`: nothing logged
 * - `partial`: some of the value is left
 * - `pending`: nothing is left, and part of it hasn't posted
 * - `claimed`: used up, or claimed once for a benefit without a dollar value
 */
export type BenefitStatus = 'locked' | 'available' | 'partial' | 'pending' | 'claimed';

export interface BenefitState {
  /** The claim group's key: stable, unique in the list. */
  key: string;
  card: CardInstance;
  template: CardTemplate;
  /** The version in force. */
  benefit: BenefitDefinition;
  /** Whose it is, for a per-person benefit. */
  memberId?: MemberId;
  /**
   * The current period. It ends early, with no reset, when the benefit itself ends and no later version follows.
   * For `multi_year`: once claimed, from the first claim in the window to the day before `everyYears` after the last
   * one; before that, a window opening today with no end. For `one_time`: no end and no reset.
   */
  period: PeriodWindow;
  valueCents: Cents | null;
  /** What has posted. */
  claimedCents: Cents;
  /** What hasn't posted yet. Not part of `claimedCents`. */
  pendingCents: Cents;
  /** Never below 0. `null` with no dollar value. */
  remainingCents: Cents | null;
  status: BenefitStatus;
  /** Present when the benefit has a spend threshold. */
  unlock?: { neededCents: Cents; spentCents: Cents };
  /** The live claims of this period, oldest first. */
  claims: ClaimEvent[];
}

export interface BenefitStateInput {
  cards: readonly CardInstance[];
  catalog: Pick<Catalog, 'cards'>;
  /** Must include all years for `multi_year` and `one_time` benefits (`Ledger.ofBenefit`). */
  ledger: LedgerFold;
  today: IsoDate;
}

/** What an open card offers today, in the template's order: a later version keeps its benefit's place. */
function benefitsInForce(
  card: CardInstance,
  catalog: Pick<Catalog, 'cards'>,
  today: IsoDate,
): { template: CardTemplate; benefits: BenefitDefinition[] } | null {
  const template = card.status === 'open' && catalog.cards[templateIdOn(card, today)];
  if (!template) return null;
  const ids = new Set(template.benefits.map((b) => b.id));
  const benefits = [...ids].flatMap((id) => versionOn(template.benefits, id, today) ?? []);
  return { template, benefits };
}

/**
 * The rolling window that holds `today`, or a fresh one. It is worked out from the days of the claims, not from
 * their keys: two devices that were offline can open the same window under different keys.
 */
function rollingWindow(
  claims: readonly ClaimEvent[],
  everyYears: number,
  today: IsoDate,
): { period: PeriodWindow; claims: ClaimEvent[] } {
  let members: ClaimEvent[] = [];
  let resetsOn = '';
  for (const claim of claims) {
    if (claim.claimedOn >= resetsOn) {
      // The next window starts here. If today comes before it, the window so far is the one to look at.
      if (claim.claimedOn > today) break;
      members = [];
    }
    members.push(claim);
    resetsOn = addYears(claim.claimedOn, everyYears);
  }
  const first = members[0];
  if (!first || today >= resetsOn) {
    return {
      period: { key: rollingKey(today), firstDay: today, lastDay: null, resetsOn: null },
      claims: [],
    };
  }
  // A claim from when the benefit had another frequency has that frequency's key.
  const key = first.periodKey.startsWith('MY') ? first.periodKey : rollingKey(first.claimedOn);
  return {
    period: { key, firstDay: first.claimedOn, lastDay: addDays(resetsOn, -1), resetsOn },
    claims: members,
  };
}

/** Cuts a period short where the version in force ends before it, unless a version like it takes over. */
function endWithVersion(
  period: PeriodWindow,
  benefit: BenefitDefinition,
  versions: readonly BenefitDefinition[],
): PeriodWindow {
  const end = benefit.effectiveTo;
  if (end === undefined || (period.lastDay !== null && end > period.lastDay)) return period;
  const next = versions
    .filter((v) => v.id === benefit.id && v.effectiveFrom !== undefined && v.effectiveFrom > end)
    .toSorted((a, b) => ((a.effectiveFrom ?? '') < (b.effectiveFrom ?? '') ? -1 : 1))[0];
  const goesOn = next?.frequency === benefit.frequency && next.effectiveFrom === addDays(end, 1);
  if (goesOn) return period;
  // After a gap, or in periods of another kind, what is left is lost with this version.
  return { ...period, lastDay: end, resetsOn: next?.effectiveFrom ?? null };
}

function currentPeriod(
  target: Omit<ClaimTarget, 'periodKey'>,
  benefit: BenefitDefinition,
  card: CardInstance,
  ledger: LedgerFold,
  today: IsoDate,
): { period: PeriodWindow; claims: ClaimEvent[] } {
  if (benefit.frequency !== 'multi_year' && benefit.frequency !== 'one_time') {
    const period = periodOn(benefit.frequency, today, card.renewalDate);
    const key = claimGroupKey({ ...target, periodKey: period.key });
    return { period, claims: [...(ledger.groups.get(key)?.claims ?? [])] };
  }
  const claims = ledger.claims.filter(
    (c) =>
      c.cardInstanceId === target.cardInstanceId &&
      c.benefitId === target.benefitId &&
      c.memberId === target.memberId,
  );
  if (benefit.frequency === 'multi_year') {
    return rollingWindow(claims, benefit.everyYears ?? 1, today);
  }
  const first = claims[0]?.claimedOn;
  const firstDay = first !== undefined && first < today ? first : today;
  return { period: { key: ONE_TIME_KEY, firstDay, lastDay: null, resetsOn: null }, claims };
}

function unlockProgress(
  unlock: NonNullable<BenefitDefinition['unlock']>,
  card: CardInstance,
  today: IsoDate,
): { neededCents: Cents; spentCents: Cents } {
  const year = unlock.period === 'calendar_year' ? 'annual' : 'cardmember_year';
  const periodKey = periodOn(year, today, card.renewalDate).key;
  return {
    neededCents: unlock.spendCents,
    spentCents: readCounter(card, { kind: 'period', periodKey })?.cents ?? 0,
  };
}

function statusOf(
  state: Pick<BenefitState, 'unlock' | 'claims' | 'valueCents' | 'claimedCents' | 'remainingCents'>,
): BenefitStatus {
  const { unlock, claims, valueCents, claimedCents, remainingCents } = state;
  if (unlock && unlock.spentCents < unlock.neededCents) return 'locked';
  if (claims.length === 0) return 'available';
  if (remainingCents !== null && remainingCents > 0) return 'partial';
  const posted =
    valueCents === null ? claims.some((c) => c.status === 'claimed') : claimedCents >= valueCents;
  return posted ? 'claimed' : 'pending';
}

const sumCents = (claims: readonly ClaimEvent[], status: ClaimEvent['status']): Cents =>
  claims.reduce((sum, c) => (c.status === status ? sum + c.amountCents : sum), 0);

/**
 * One state per benefit in force today, per open card, per person where it is per person. In card order, then the
 * template's order. A card whose template isn't in the catalog is skipped.
 */
export function benefitStates(input: BenefitStateInput): BenefitState[] {
  const { cards, catalog, ledger, today } = input;
  const states: BenefitState[] = [];
  for (const card of cards) {
    const offer = benefitsInForce(card, catalog, today);
    if (!offer) continue;
    for (const benefit of offer.benefits) {
      const unlock = benefit.unlock && unlockProgress(benefit.unlock, card, today);
      for (const memberId of benefitHolders(benefit, card)) {
        const target = {
          cardInstanceId: card.id,
          benefitId: benefit.id,
          ...(memberId === undefined ? {} : { memberId }),
        };
        const { period, claims } = currentPeriod(target, benefit, card, ledger, today);
        const valueCents = valueInPeriod(benefit, period);
        const claimedCents = sumCents(claims, 'claimed');
        const pendingCents = sumCents(claims, 'pending');
        const state = {
          key: claimGroupKey({ ...target, periodKey: period.key }),
          card,
          template: offer.template,
          benefit,
          ...(memberId === undefined ? {} : { memberId }),
          period: endWithVersion(period, benefit, offer.template.benefits),
          valueCents,
          claimedCents,
          pendingCents,
          remainingCents:
            valueCents === null ? null : Math.max(0, valueCents - claimedCents - pendingCents),
          ...(unlock ? { unlock } : {}),
          claims,
        };
        states.push({ ...state, status: statusOf(state) });
      }
    }
  }
  return states;
}

/** The `multi_year` and `one_time` benefits of open cards: the ones whose older events must be fetched. */
export function longLivedBenefits(
  cards: readonly CardInstance[],
  catalog: Pick<Catalog, 'cards'>,
  today: IsoDate,
): { cardInstanceId: string; benefitId: string }[] {
  return cards.flatMap((card) =>
    (benefitsInForce(card, catalog, today)?.benefits ?? [])
      .filter((b) => b.frequency === 'multi_year' || b.frequency === 'one_time')
      .map((b) => ({ cardInstanceId: card.id, benefitId: b.id })),
  );
}

export interface ClaimInput {
  /** Absent: everything that is left in the state's period. Give it for a day in another one. */
  amountCents?: Cents;
  status?: 'claimed' | 'pending';
  /** The day it was used. The claim lands in the period that day falls in. */
  claimedOn: IsoDate;
  spend?: SpendApplied;
  notes?: string;
  externalUrl?: string;
  eventId?: string;
}

/** The key of the period that `date` falls in, for the benefit in `state`. */
function periodKeyOn(state: BenefitState, date: IsoDate): PeriodKey {
  const { benefit, card, claims, period, template } = state;
  // The day may be before the benefit's last change, when it counted in other periods.
  const { frequency } = versionOn(template.benefits, benefit.id, date) ?? benefit;
  if (frequency === 'one_time') return ONE_TIME_KEY;
  if (frequency !== 'multi_year') return periodOn(frequency, date, card.renewalDate).key;
  const inWindow =
    benefit.frequency === 'multi_year' &&
    claims.length > 0 &&
    period.firstDay <= date &&
    (period.lastDay === null || date <= period.lastDay);
  return inWindow ? period.key : rollingKey(date);
}

/** The ledger entry for using a benefit. */
export function draftClaim(state: BenefitState, input: ClaimInput): ClaimDraft {
  const { claimedOn, spend, notes, externalUrl, eventId } = input;
  return {
    cardInstanceId: state.card.id,
    benefitId: state.benefit.id,
    ...(state.memberId === undefined ? {} : { memberId: state.memberId }),
    periodKey: periodKeyOn(state, claimedOn),
    claimedOn,
    amountCents: input.amountCents ?? state.remainingCents ?? 0,
    status: input.status ?? 'claimed',
    ...(spend === undefined ? {} : { spend }),
    ...(notes === undefined ? {} : { notes }),
    ...(externalUrl === undefined ? {} : { externalUrl }),
    ...(eventId === undefined ? {} : { eventId }),
  };
}
