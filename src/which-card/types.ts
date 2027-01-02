// How a reason to use one card over another is found: each kind of reason is a source, and a source is one file.
import type { RegistryItem } from '../registry/collect.ts';
import type {
  CardInstance,
  Catalog,
  CategoryId,
  Cents,
  CurrencyId,
  IsoDate,
  MemberId,
  TargetedOffer,
} from '../shared/domain/index.ts';
import type { BenefitState } from '../shared/ledger/states.ts';

/** What is being bought, once the phrase or the chips have been matched. */
export interface PurchaseQuery {
  /** What was typed; empty when a chip was tapped. */
  phrase: string;
  /** Matched categories, most likely first, without the broader ones they belong to. */
  categoryIds: readonly CategoryId[];
  amountCents?: Cents;
}

export interface WhichCardContext {
  query: PurchaseQuery;
  today: IsoDate;
  /** The signed-in member: the cards they carry come first within a source. */
  memberId: MemberId;
  /** Open cards only. */
  cards: readonly CardInstance[];
  catalog: Catalog;
  benefitStates: readonly BenefitState[];
  offers: readonly TargetedOffer[];
}

/** One reason to use one card. */
export interface Suggestion {
  /** Unique in the answer. */
  key: string;
  card: CardInstance;
  /** The fact, such as `$50 credit, resets 1 July`. */
  title: string;
  detail?: string;
  /** In dollars, when it has one: larger first within a source. Never an estimate of what points are worth. */
  valueCents?: Cents;
  /** What `Use & Log` logs besides the spend. */
  benefit?: BenefitState;
  offer?: TargetedOffer;
  /** The earning rate behind it: what a chip that switches on a rotating rate, or marks a cap, is about. */
  rateId?: string;
  /** What that rate earns. Only suggestions in the same currency can be compared. */
  currencyId?: CurrencyId;
  /** Another card earns more in the same currency: shown only with all the cards. */
  outranked?: boolean;
}

/**
 * `src/which-card/sources/<id>.ts`, as the default export. `order` ranks the sources: every suggestion of a lower
 * one comes before those of a higher one. Pure, offline, and fast enough to run on every key press.
 */
export interface WhichCardSource extends RegistryItem {
  suggest(context: WhichCardContext): Suggestion[];
}

export const defineWhichCardSource = (source: WhichCardSource): WhichCardSource => source;
