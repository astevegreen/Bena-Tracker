import { useState } from 'react';
import {
  useBenefitStates,
  useCards,
  useCatalog,
  useMembers,
  useRepository,
  useSettings,
  useToday,
} from '../../data/hooks.ts';
import { useLive } from '../../data/live.ts';
import type { MemberId } from '../../shared/domain/index.ts';
import { Card, Chip, ChipButton, ChipRow, EmptyState, Money, Skeleton } from '../../ui/index.ts';
import { defineWidget } from '../types.ts';
import { summaryTotals, type Totals } from './totals.ts';

const TITLE = 'Summary';

function SummaryStrip() {
  const states = useBenefitStates();
  const cards = useCards();
  const vouchers = useLive(useRepository().vouchers);
  const settings = useSettings();
  const members = useMembers();
  const today = useToday();
  const catalog = useCatalog();
  const [picked, setPicked] = useState<MemberId>();

  const parts = [states, cards, vouchers, settings, members, today];
  if (parts.some((part) => part.status === 'error')) {
    return (
      <Card title={TITLE}>
        <EmptyState title="The totals can’t be read" />
      </Card>
    );
  }
  if (
    states.status !== 'ready' ||
    cards.status !== 'ready' ||
    vouchers.status !== 'ready' ||
    settings.status !== 'ready' ||
    members.status !== 'ready' ||
    today.status !== 'ready'
  ) {
    return (
      <Card title={TITLE}>
        <Skeleton />
      </Card>
    );
  }
  if (vouchers.value.length === 0 && !cards.value.some((card) => card.status === 'open')) {
    return (
      <Card title={TITLE}>
        <EmptyState title="No cards or vouchers yet" />
      </Card>
    );
  }

  const people = members.value.toSorted((a, b) => a.order - b.order);
  // Someone who has since been removed can't stay picked.
  const memberId = people.find((person) => person.id === picked)?.id;
  const totals = summaryTotals({
    states: states.value,
    cards: cards.value,
    vouchers: vouchers.value,
    settings: settings.value,
    catalog,
    today: today.value,
    ...(memberId === undefined ? {} : { memberId }),
  });

  return (
    <Card title={TITLE}>
      {people.length > 1 ? (
        <ChipRow label="Whose totals" scroll>
          <ChipButton pressed={memberId === undefined} onClick={() => setPicked(undefined)}>
            All
          </ChipButton>
          {people.map((person) => (
            <ChipButton
              key={person.id}
              pressed={memberId === person.id}
              onClick={() => setPicked(person.id)}
            >
              {person.name}
            </ChipButton>
          ))}
        </ChipRow>
      ) : null}
      <Figures totals={totals} />
    </Card>
  );
}

function Figures({ totals }: { totals: Totals }) {
  const { claimedCents, pendingCents, availableCents, voucherCents } = totals;
  const { otherVoucherCount, feeCents, feeCardCount } = totals;
  return (
    <div className="grid gap-2 pt-2">
      <dl className="grid grid-cols-2 gap-3">
        <div className="min-w-0">
          <dt className="text-sm text-ink-muted">Claimed</dt>
          <dd className="text-2xl font-semibold">
            <Money cents={claimedCents} />
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-sm text-ink-muted">Available now</dt>
          <dd className="text-2xl font-semibold">
            <Money cents={availableCents} />
          </dd>
        </div>
      </dl>
      <p className="text-sm text-ink-muted">
        Card credits count in their current period, such as this month, quarter or year.
        {voucherCents > 0 ? (
          <>
            {' '}
            Available now includes <Money cents={voucherCents} /> in vouchers.
          </>
        ) : null}
      </p>
      {pendingCents > 0 ? (
        <p className="text-sm">
          Pending, not yet posted: <Money cents={pendingCents} />
        </p>
      ) : null}
      {otherVoucherCount > 0 ? (
        <p>
          <Chip>
            {otherVoucherCount} active {otherVoucherCount === 1 ? 'voucher' : 'vouchers'} without a
            dollar value
          </Chip>
        </p>
      ) : null}
      {feeCardCount > 0 ? (
        <p className="text-sm text-ink-muted">
          Annual fees: <Money cents={feeCents} /> on {feeCardCount}{' '}
          {feeCardCount === 1 ? 'card' : 'cards'}
        </p>
      ) : null}
    </div>
  );
}

export default defineWidget({
  id: 'summary_strip',
  order: 10,
  title: TITLE,
  wide: true,
  Component: SummaryStrip,
});
