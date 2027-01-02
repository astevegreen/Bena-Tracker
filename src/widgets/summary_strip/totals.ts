// The sums behind the summary. Periods and what is left of a credit come in already worked out, in `states`.
import { isFeeWaived, templateIdOn } from '../../shared/cards/instance.ts';
import type {
  CardInstance,
  Catalog,
  Cents,
  HouseholdSettings,
  IsoDate,
  MemberId,
  Voucher,
} from '../../shared/domain/index.ts';
import type { BenefitState } from '../../shared/ledger/states.ts';

export interface TotalsInput {
  states: readonly BenefitState[];
  cards: readonly CardInstance[];
  vouchers: readonly Voucher[];
  settings: Pick<HouseholdSettings, 'feeWaived'>;
  catalog: Pick<Catalog, 'cards'>;
  today: IsoDate;
  /** One person's share. Absent: the whole household. */
  memberId?: MemberId;
}

export interface Totals {
  /** Posted, on card credits, in each credit's current period. */
  claimedCents: Cents;
  /** Logged and not yet posted. In neither of the other two. */
  pendingCents: Cents;
  /** What is left on unlocked card credits, plus `voucherCents`. */
  availableCents: Cents;
  /** Active vouchers that have a dollar value. */
  voucherCents: Cents;
  /** Active vouchers without one: counted, never summed. */
  otherVoucherCount: number;
  /** Annual fees of the open cards that pay one: waived cards are left out altogether. */
  feeCents: Cents;
  feeCardCount: number;
}

/** Not redeemed, and today is not past its last usable day. */
const isActive = (voucher: Voucher, today: IsoDate) =>
  !voucher.redeemed && voucher.expiresOn >= today;

export function summaryTotals(input: TotalsInput): Totals {
  const { states, cards, vouchers, settings, catalog, today, memberId } = input;
  const mine = (owner: MemberId | undefined) => memberId === undefined || owner === memberId;
  const totals: Totals = {
    claimedCents: 0,
    pendingCents: 0,
    availableCents: 0,
    voucherCents: 0,
    otherVoucherCount: 0,
    feeCents: 0,
    feeCardCount: 0,
  };

  for (const state of states) {
    // A per-person credit is that person's; a shared one is the cardholder's.
    if (!mine(state.memberId ?? state.card.cardholderId)) continue;
    // A credit without a dollar value has 0 claimed and `null` left, so it adds nothing.
    totals.claimedCents += state.claimedCents;
    totals.pendingCents += state.pendingCents;
    if (state.status !== 'locked') totals.availableCents += state.remainingCents ?? 0;
  }

  for (const voucher of vouchers) {
    const owner =
      voucher.memberId ?? cards.find((card) => card.id === voucher.cardInstanceId)?.cardholderId;
    if (!isActive(voucher, today) || !mine(owner)) continue;
    if (voucher.valueCents === undefined) totals.otherVoucherCount += 1;
    else totals.voucherCents += voucher.valueCents;
  }
  totals.availableCents += totals.voucherCents;

  for (const card of cards) {
    // An authorized user's account, and its fee, belong to someone outside the household.
    if (card.status !== 'open' || card.isAuthorizedUser) continue;
    if (!mine(card.cardholderId) || isFeeWaived(card, settings)) continue;
    const fee = catalog.cards[templateIdOn(card, today)]?.annualFeeCents ?? 0;
    if (fee === 0) continue;
    totals.feeCents += fee;
    totals.feeCardCount += 1;
  }

  return totals;
}
