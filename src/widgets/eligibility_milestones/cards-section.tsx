// The household's cards, each opening the editor.
import { useRef, useState } from 'react';
import { CardEditor } from '../../card-editor/index.ts';
import { productName, productOn } from '../../card-editor/products.ts';
import { formatDay } from '../../ledger-ui/text.ts';
import type { CardInstance, Catalog, IsoDate, Member } from '../../shared/domain/index.ts';
import { Button, Card, EmptyState } from '../../ui/index.ts';

interface ListProps {
  cards: readonly CardInstance[];
  members: readonly Member[];
  catalog: Catalog;
  today: IsoDate;
  onOpen: (id: string) => void;
}

function CardList({ cards, members, catalog, today, onOpen }: ListProps) {
  return (
    <ul className="divide-y divide-line">
      {cards.map((card) => {
        const holder = members.find((member) => member.id === card.cardholderId)?.name;
        const closed = card.status === 'closed';
        const bonusOver =
          !closed &&
          card.signupBonus !== undefined &&
          !card.signupBonus.completed &&
          today > card.signupBonus.deadline;
        return (
          <li key={card.id}>
            <button
              type="button"
              onClick={() => onOpen(card.id)}
              className="flex min-h-11 w-full cursor-pointer items-center gap-3 py-2 text-left"
            >
              <span className="min-w-0 flex-1 wrap-break-word">
                <span className="block font-medium">{card.label}</span>
                <span className="block text-sm text-ink-muted">
                  {[productName(productOn(card, catalog, today)), holder]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
                {closed ? (
                  <span className="block text-sm text-ink-muted">
                    {card.closedOn ? `Closed ${formatDay(card.closedOn, today)}` : 'Closed'}
                  </span>
                ) : null}
                {bonusOver ? (
                  <span className="block text-sm text-ink-muted">Bonus deadline has passed</span>
                ) : null}
              </span>
              <span className="text-sm text-accent-text">Edit</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

const byLabel = (a: CardInstance, b: CardInstance) => a.label.localeCompare(b.label);

export function CardsSection({ cards, ...rest }: Omit<ListProps, 'onOpen'>) {
  // `null`: adding one. `undefined`: closed.
  const [editing, setEditing] = useState<string | null | undefined>(undefined);
  const addButton = useRef<HTMLButtonElement>(null);
  const open = cards.filter((card) => card.status === 'open').toSorted(byLabel);
  const closed = cards.filter((card) => card.status === 'closed').toSorted(byLabel);

  const close = () => {
    setEditing(undefined);
    // The row that opened it may have moved to the other list or gone.
    setTimeout(() => {
      if (document.activeElement === document.body) addButton.current?.focus();
    });
  };

  return (
    <Card
      title="Cards"
      action={
        <Button ref={addButton} size="sm" onClick={() => setEditing(null)}>
          Add card
        </Button>
      }
    >
      {cards.length === 0 ? (
        <EmptyState title="No cards yet">Add a card to track its credits and bonus.</EmptyState>
      ) : null}
      <CardList cards={open} {...rest} onOpen={setEditing} />
      {closed.length > 0 ? (
        <details className="border-t border-line">
          <summary className="min-h-11 cursor-pointer content-center text-ink-muted">
            Closed ({closed.length})
          </summary>
          <CardList cards={closed} {...rest} onOpen={setEditing} />
        </details>
      ) : null}
      {editing !== undefined ? (
        <CardEditor key={editing ?? 'new'} cardId={editing} onClose={close} />
      ) : null}
    </Card>
  );
}
