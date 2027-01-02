// One purchase that a phone reported: pick the card, then what to log it as. The rows and the form are the Which
// Card helper's, so a purchase is logged the same way from either.
import { useState, type Ref } from 'react';
import { useCards, useCatalog, useMembers, useRepository } from '../../data/hooks.ts';
import { useLive } from '../../data/live.ts';
import type { CardInstance, CardInstanceId, Cents, IsoDate } from '../../shared/domain/index.ts';
import { EmptyState, Field, Select, Skeleton } from '../../ui/index.ts';
import { matchPhrase } from '../../which-card/matcher.ts';
import { templateOf } from '../../which-card/rates.ts';
import type { Suggestion, WhichCardContext } from '../../which-card/types.ts';
import type { Logging } from '../../which-card/use-logging.ts';
import { SuggestionRow, type RowContext } from '../../which-card/view/suggestion-row.tsx';
import { matchCard, purchaseOptions } from './options.ts';
import { useStatesOn } from './states-on.ts';

export interface Purchase {
  /** Empty when the phone didn't say. */
  merchant: string;
  amountCents: Cents | undefined;
  /** The phone's name for the card. */
  cardHint: string | undefined;
  /** The day it was made. */
  day: IsoDate;
}

export interface PurchaseReviewProps {
  purchase: Purchase;
  /** `null` while nothing can be written yet. */
  logging: Logging | null;
  onLogged: () => void;
  cardRef?: Ref<HTMLSelectElement> | undefined;
}

const NO_ALIASES: readonly never[] = [];

export function PurchaseReview({ purchase, logging, onLogged, cardRef }: PurchaseReviewProps) {
  const { merchant, amountCents, cardHint, day } = purchase;
  const repository = useRepository();
  const catalog = useCatalog();
  const { memberId } = repository;
  const cards = useCards();
  const members = useMembers().value ?? [];
  const offers = useLive(repository.offers);
  const aliases = useLive(repository.aliases).value ?? NO_ALIASES;
  /** `null`: whatever the phone's name points to. */
  const [picked, setPicked] = useState<CardInstanceId | null>(null);
  const [openKey, setOpenKey] = useState<string | null>(null);

  const carried = (card: CardInstance) => Number(card.carriedBy.includes(memberId));
  const open = (cards.value ?? [])
    .filter((card) => card.status === 'open')
    .toSorted((a, b) => carried(b) - carried(a) || a.label.localeCompare(b.label));
  const cardId = picked ?? matchCard(cardHint, open, catalog, day, memberId) ?? '';
  const card = open.find((c) => c.id === cardId);
  const states = useStatesOn(card, day);
  const productOf = (c: CardInstance) => templateOf(c, catalog, day)?.name;

  if (cards.status === 'loading') return <Skeleton />;
  if (cards.status === 'error') return <EmptyState title="The cards can’t be read" />;
  if (open.length === 0) return <EmptyState title="There is no open card to log it on" />;

  const rowContext: RowContext = {
    memberId,
    members,
    productOf,
    typedCents: amountCents,
    logging,
    openKey,
    setOpenKey,
    onLogged,
  };

  return (
    <div className="grid gap-3">
      <Field label="Card" hint={cardHint ? `The phone calls it “${cardHint}”.` : null}>
        <Select
          ref={cardRef}
          value={cardId}
          onChange={(event) => {
            setPicked(event.target.value);
            setOpenKey(null);
          }}
        >
          <option value="">Choose a card</option>
          {open.map((c) => (
            <option key={c.id} value={c.id}>
              {[c.label, productOf(c)].filter(Boolean).join(' · ')}
            </option>
          ))}
        </Select>
      </Field>
      {!card ? (
        <p className="text-sm text-ink-muted">Choose the card to see what this can be logged as.</p>
      ) : states.status === 'error' || offers.status === 'error' ? (
        <EmptyState title="The card’s credits can’t be read" />
      ) : states.status === 'loading' || offers.status === 'loading' ? (
        <Skeleton />
      ) : (
        <Options
          context={contextFor(card, states.value, offers.value)}
          card={card}
          rows={rowContext}
        />
      )}
    </div>
  );

  function contextFor(
    chosen: CardInstance,
    benefitStates: WhichCardContext['benefitStates'],
    offerList: WhichCardContext['offers'],
  ): WhichCardContext {
    const match = matchPhrase(merchant, { catalog, aliases, offers: offerList });
    return {
      query: {
        phrase: match.phrase,
        categoryIds: match.categoryIds,
        ...(amountCents !== undefined && { amountCents }),
      },
      today: day,
      memberId,
      cards: [chosen],
      catalog,
      benefitStates,
      offers: offerList,
    };
  }
}

function Options({
  context,
  card,
  rows,
}: {
  context: WhichCardContext;
  card: CardInstance;
  rows: RowContext;
}) {
  const { matching, others, plain } = purchaseOptions(context, card);
  const list = (suggestions: readonly Suggestion[]) => (
    <ul className="divide-y divide-line">
      {suggestions.map((suggestion) => (
        <SuggestionRow key={suggestion.key} suggestion={suggestion} context={rows} />
      ))}
    </ul>
  );
  return (
    <div>
      {matching.length > 0 ? (
        <section>
          <h2 className="font-semibold">Fits this purchase</h2>
          {list(matching)}
        </section>
      ) : null}
      <section aria-label="Without a credit" className="border-y border-line">
        {list([plain])}
      </section>
      {others.length > 0 ? (
        <section>
          <h2 className="mt-2 font-semibold">
            {matching.length > 0 ? 'Other credits and offers' : 'Credits and offers on this card'}
          </h2>
          {list(others)}
        </section>
      ) : null}
    </div>
  );
}
