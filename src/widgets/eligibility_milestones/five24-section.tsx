import { productName } from '../../card-editor/products.ts';
import { formatDay } from '../../ledger-ui/text.ts';
import { templateIdOn } from '../../shared/cards/instance.ts';
import type { CardInstance, Catalog, IsoDate, Member } from '../../shared/domain/index.ts';
import { Card, Chip } from '../../ui/index.ts';
import { five24, LIMIT, type Five24, type RecentCard } from './five24.ts';

interface RowProps {
  entry: RecentCard;
  catalog: Catalog;
  today: IsoDate;
  counted: boolean;
}

function RecentRow({ entry, catalog, today, counted }: RowProps) {
  const { card, dropsOn, asAuthorizedUser, unknownProduct } = entry;
  const template = catalog.cards[templateIdOn(card, card.openDate)];
  return (
    <li className="py-2 wrap-break-word">
      <p className="font-medium">
        {card.label}
        {card.status === 'closed' ? <span className="text-ink-muted"> (closed)</span> : null}
      </p>
      <p className="text-sm text-ink-muted">
        {unknownProduct ? 'Card not in the catalog, counted to be safe' : productName(template)}
        {asAuthorizedUser ? ' · authorized user' : ''}
      </p>
      <p className="text-sm">
        Opened {formatDay(card.openDate, today)} ·{' '}
        {counted ? `counts until ${formatDay(dropsOn, today)}` : 'not counted'}
      </p>
    </li>
  );
}

function summary({ notCounted, nextDrop, underLimitOn }: Five24, today: IsoDate): string {
  if (underLimitOn) return `Under ${LIMIT} from ${formatDay(underLimitOn, today)}`;
  if (nextDrop) return `Next one stops counting ${formatDay(nextDrop, today)}`;
  const what = notCounted.length > 0 ? 'that counts was opened' : 'opened';
  return `Nothing ${what} in the last 24 months`;
}

function MemberCount({
  member,
  result,
  catalog,
  today,
}: {
  member: Member;
  result: Five24;
  catalog: Catalog;
  today: IsoDate;
}) {
  const { counted, notCounted, asAuthorizedUser } = result;
  const listed = counted.length + notCounted.length;
  return (
    <li className="grid gap-1 py-3">
      <div className="flex items-center gap-2">
        <h3 className="min-w-0 flex-1 truncate font-medium">{member.name}</h3>
        <Chip tone={counted.length >= LIMIT ? 'notice' : 'neutral'}>
          {counted.length} of {LIMIT}
        </Chip>
      </div>
      <p className="text-sm">{summary(result, today)}</p>
      {asAuthorizedUser > 0 ? (
        <p className="text-sm text-ink-muted">
          {asAuthorizedUser} as authorized user; without {asAuthorizedUser === 1 ? 'it' : 'them'},{' '}
          {counted.length - asAuthorizedUser}.
        </p>
      ) : null}
      {listed > 0 ? (
        <details>
          <summary className="min-h-11 cursor-pointer content-center text-accent-text">
            Which cards ({listed})
          </summary>
          <ul className="divide-y divide-line">
            {counted.map((entry) => (
              <RecentRow key={entry.card.id} {...{ entry, catalog, today }} counted />
            ))}
            {notCounted.map((entry) => (
              <RecentRow key={entry.card.id} {...{ entry, catalog, today }} counted={false} />
            ))}
          </ul>
        </details>
      ) : null}
    </li>
  );
}

export function Five24Section({
  members,
  cards,
  catalog,
  today,
}: {
  members: readonly Member[];
  cards: readonly CardInstance[];
  catalog: Catalog;
  today: IsoDate;
}) {
  return (
    <Card title="Chase 5/24">
      <p className="text-sm text-ink-muted">
        Cards opened in the last 24 months, from these records. A card counts until the first of the
        month after it turns two, closed or not. Most business cards don’t count.
      </p>
      <ul className="divide-y divide-line">
        {members.map((member) => (
          <MemberCount
            key={member.id}
            member={member}
            result={five24(cards, catalog, member.id, today)}
            catalog={catalog}
            today={today}
          />
        ))}
      </ul>
    </Card>
  );
}
