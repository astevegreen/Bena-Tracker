// How many recently opened cards each person's records hold, the figure behind Chase's 5/24 rule.
//
// The issuer publishes no rule, so this is the cautious reading of what applicants report: a card counts from the
// day it was opened through the end of the month of its second anniversary, and stops counting on the 1st of the
// month after. A card opened on 15 March 2025 counts on 31 March 2027 and not on 1 April 2027. Reading it this way
// never says a count is lower earlier than it may be.
//
// An account counts once, by the day and the product it was opened as, however often the product changed since.
// Closed cards count like open ones.
import type { CardInstance, Catalog, IsoDate, MemberId } from '../../shared/domain/index.ts';
import { templateIdOn } from '../../shared/cards/instance.ts';
import { addMonths } from '../../shared/periods/dates.ts';

export const LIMIT = 5;

/** The first day a card opened on `openDate` no longer counts. */
export const dropsOn = (openDate: IsoDate): IsoDate => addMonths(`${openDate.slice(0, 7)}-01`, 25);

export interface RecentCard {
  card: CardInstance;
  /** The first day it no longer counts. */
  dropsOn: IsoDate;
  /** The person is an authorized user on it, not its holder. */
  asAuthorizedUser: boolean;
  /** Its product isn't in the catalog, so it is counted to be on the cautious side. */
  unknownProduct: boolean;
}

export interface Five24 {
  /** What counts today, the first to stop counting first. */
  counted: RecentCard[];
  /** Opened as recently, but a product whose accounts don't count, such as most business cards. */
  notCounted: RecentCard[];
  /** How many of `counted` the person is only an authorized user on. */
  asAuthorizedUser: number;
  /** When the count next goes down. `null` with nothing counted. */
  nextDrop: IsoDate | null;
  /** The first day the count is below `LIMIT`. `null`: it already is. */
  underLimitOn: IsoDate | null;
}

/**
 * Whether the account is on this person's credit report: their own, or one they were added to. Someone who only
 * carries a card isn't counted, as the record doesn't say they were added to the account.
 */
function relation(card: CardInstance, memberId: MemberId): 'holder' | 'authorized_user' | null {
  if (card.cardholderId === memberId) return card.isAuthorizedUser ? 'authorized_user' : 'holder';
  return card.perCardholderMemberIds?.includes(memberId) ? 'authorized_user' : null;
}

export function five24(
  cards: readonly CardInstance[],
  catalog: Pick<Catalog, 'cards'>,
  memberId: MemberId,
  today: IsoDate,
): Five24 {
  const recent = cards.flatMap((card): (RecentCard & { counts: boolean })[] => {
    const as = relation(card, memberId);
    if (!as || card.openDate > today) return [];
    const ends = dropsOn(card.openDate);
    if (today >= ends) return [];
    const template = catalog.cards[templateIdOn(card, card.openDate)];
    return [
      {
        card,
        dropsOn: ends,
        asAuthorizedUser: as === 'authorized_user',
        unknownProduct: !template,
        counts: template?.countsToward524 ?? true,
      },
    ];
  });
  const sorted = recent.toSorted(
    (a, b) => a.dropsOn.localeCompare(b.dropsOn) || a.card.label.localeCompare(b.card.label),
  );
  const counted = sorted.filter((entry) => entry.counts);
  return {
    counted,
    notCounted: sorted.filter((entry) => !entry.counts),
    asAuthorizedUser: counted.filter((entry) => entry.asAuthorizedUser).length,
    nextDrop: counted[0]?.dropsOn ?? null,
    // With `n` counted, `n - LIMIT + 1` of them have to stop counting.
    underLimitOn: counted[counted.length - LIMIT]?.dropsOn ?? null,
  };
}
