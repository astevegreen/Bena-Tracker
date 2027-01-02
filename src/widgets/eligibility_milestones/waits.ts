// What an issuer's new-cardmember bonus rules mean for each person, as far as the household's own records show.
// The records hold no day a bonus was paid, so a wait is counted from its spend deadline: the latest day the spend
// can have been made. Nothing here is a promise that an application will be accepted.
import type {
  BonusEligibility,
  CardInstance,
  CardTemplate,
  CardTemplateId,
  Catalog,
  IsoDate,
  MemberId,
} from '../../shared/domain/index.ts';
import { templateIdOn } from '../../shared/cards/instance.ts';
import { addMonths } from '../../shared/periods/dates.ts';

/**
 * - `waiting`: a bonus is recorded and the months haven't passed
 * - `lifetime`: a bonus is recorded on a product that pays one once
 * - `earning`: a bonus on it is still being earned, so the wait hasn't started
 * - `ended`: the recorded bonus is older than its months, which some terms don't go by
 * - `unrecorded`: held, with no bonus recorded, so there is no date to work from
 * - `words`: the rule is only words
 */
export type WaitStatus = 'waiting' | 'lifetime' | 'earning' | 'ended' | 'unrecorded' | 'words';

export interface BonusWait {
  /** The product the rule is about. */
  template: CardTemplate;
  status: WaitStatus;
  /** With `waiting` and `ended`: the first day after the wait. */
  until?: IsoDate;
  /** An account of the product, or of one that shares its rule, is open now. */
  holdsNow: boolean;
  /** The issuer's terms in the catalog's words. */
  note?: string;
}

const ORDER: Record<WaitStatus, number> = {
  waiting: 0,
  lifetime: 1,
  earning: 2,
  unrecorded: 3,
  ended: 4,
  words: 5,
};

const productsOf = (card: CardInstance): CardTemplateId[] => [
  ...(card.previousTemplates ?? []).map((past) => past.templateId),
  card.templateId,
];

/** The bonus on an account, when it was for one of `products`. */
function bonusFor(card: CardInstance, products: ReadonlySet<CardTemplateId>) {
  const bonus = card.signupBonus;
  // The product the account was while the bonus was being earned.
  return bonus && products.has(templateIdOn(card, bonus.deadline)) ? bonus : null;
}

function waitFor(
  rule: BonusEligibility,
  accounts: readonly CardInstance[],
  products: ReadonlySet<CardTemplateId>,
  today: IsoDate,
): Pick<BonusWait, 'status' | 'until'> {
  const bonuses = accounts.flatMap((card) => bonusFor(card, products) ?? []);
  const earned = bonuses.filter(
    (bonus) => bonus.completed || bonus.spend.cents >= bonus.targetCents,
  );
  const earning = bonuses.some((bonus) => !earned.includes(bonus) && today <= bonus.deadline);
  const months = rule.cooldownMonths;
  if (!rule.oncePerLifetime && months === undefined) return { status: 'words' };
  if (rule.oncePerLifetime && earned.length > 0) return { status: 'lifetime' };
  if (earning) return { status: 'earning' };
  const latest = earned
    .map((bonus) => bonus.deadline)
    .toSorted()
    .at(-1);
  if (latest === undefined || months === undefined) return { status: 'unrecorded' };
  const until = addMonths(latest, months);
  return { status: today < until ? 'waiting' : 'ended', until };
}

/**
 * One entry for each product whose rule the person's records bear on: products they hold or held themselves, and
 * ones that share a rule with those. An account they are an authorized user on earns no bonus of theirs.
 */
export function bonusWaits(
  cards: readonly CardInstance[],
  catalog: Pick<Catalog, 'cards'>,
  memberId: MemberId,
  today: IsoDate,
): BonusWait[] {
  const own = cards.filter((card) => card.cardholderId === memberId && !card.isAuthorizedUser);
  const waits = Object.values(catalog.cards).flatMap((template): BonusWait[] => {
    const rule = template.bonusEligibility;
    if (!rule) return [];
    const products = new Set([template.id, ...(rule.familyTemplateIds ?? [])]);
    const accounts = own.filter((card) => productsOf(card).some((id) => products.has(id)));
    if (accounts.length === 0) return [];
    return [
      {
        template,
        ...waitFor(rule, accounts, products, today),
        holdsNow: accounts.some(
          (card) => card.status === 'open' && products.has(templateIdOn(card, today)),
        ),
        ...(rule.note === undefined ? {} : { note: rule.note }),
      },
    ];
  });
  return waits.toSorted(
    (a, b) =>
      ORDER[a.status] - ORDER[b.status] ||
      (a.until ?? '').localeCompare(b.until ?? '') ||
      a.template.name.localeCompare(b.template.name),
  );
}
