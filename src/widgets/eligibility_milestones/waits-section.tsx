import { productName } from '../../card-editor/products.ts';
import { formatDay } from '../../ledger-ui/text.ts';
import type { CardInstance, Catalog, IsoDate, Member } from '../../shared/domain/index.ts';
import { Card, EmptyState } from '../../ui/index.ts';
import { bonusWaits, type BonusWait } from './waits.ts';

function statusText({ status, until }: BonusWait, today: IsoDate): string | null {
  const day = until ? formatDay(until, today) : '';
  switch (status) {
    case 'waiting':
      return `The records suggest a wait until ${day}.`;
    case 'lifetime':
      return 'A bonus is on record, and this card pays one once.';
    case 'earning':
      return 'A bonus is still being earned; the wait starts after it.';
    case 'unrecorded':
      return 'No bonus is on record, so no date can be worked out.';
    case 'ended':
      return `The records suggest the wait ended ${day}.`;
    case 'words':
      return null;
  }
}

function WaitRow({ wait, today }: { wait: BonusWait; today: IsoDate }) {
  const text = statusText(wait, today);
  return (
    <li className="py-2 wrap-break-word">
      <p className="font-medium">
        {productName(wait.template)}
        {wait.holdsNow ? <span className="text-sm text-ink-muted"> · open now</span> : null}
      </p>
      {text ? <p className="text-sm">{text}</p> : null}
      {wait.note ? <p className="text-sm text-ink-muted">{wait.note}</p> : null}
    </li>
  );
}

const PROMINENT = new Set<BonusWait['status']>(['waiting', 'lifetime', 'earning']);

function MemberWaits({
  member,
  waits,
  today,
}: {
  member: Member;
  waits: readonly BonusWait[];
  today: IsoDate;
}) {
  const shown = waits.filter((wait) => PROMINENT.has(wait.status));
  const folded = waits.filter((wait) => !PROMINENT.has(wait.status));
  return (
    <li className="grid gap-1 py-3">
      <h3 className="font-medium">{member.name}</h3>
      {shown.length > 0 ? (
        <ul className="divide-y divide-line">
          {shown.map((wait) => (
            <WaitRow key={wait.template.id} wait={wait} today={today} />
          ))}
        </ul>
      ) : (
        <p className="text-sm">No wait on record.</p>
      )}
      {folded.length > 0 ? (
        <details>
          <summary className="min-h-11 cursor-pointer content-center text-accent-text">
            Other rules ({folded.length})
          </summary>
          <ul className="divide-y divide-line">
            {folded.map((wait) => (
              <WaitRow key={wait.template.id} wait={wait} today={today} />
            ))}
          </ul>
        </details>
      ) : null}
    </li>
  );
}

export function WaitsSection({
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
  const byMember = members.map((member) => ({
    member,
    waits: bonusWaits(cards, catalog, member.id, today),
  }));
  return (
    <Card title="Bonus waiting periods">
      {byMember.every(({ waits }) => waits.length === 0) ? (
        <EmptyState title="No bonus rules apply to these cards" />
      ) : (
        <>
          <p className="text-sm text-ink-muted">
            From the issuers’ rules and these records, not a promise. The issuer decides each
            application.
          </p>
          <ul className="divide-y divide-line">
            {byMember.map(({ member, waits }) => (
              <MemberWaits key={member.id} member={member} waits={waits} today={today} />
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}
