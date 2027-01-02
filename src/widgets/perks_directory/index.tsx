// The Perks tab's reference: perks, loyalty status and Coverage Check, for the household's open cards.
import { useState } from 'react';
import { useCards, useCatalog, useMembers, useRepository, useToday } from '../../data/hooks.ts';
import { useLive } from '../../data/live.ts';
import { Card, ChipButton, ChipRow, EmptyState, Skeleton } from '../../ui/index.ts';
import { defineWidget } from '../types.ts';
import { useEnrollmentActions } from './actions.ts';
import { useCoverageAi } from './coverage-ai.tsx';
import { CoverageView } from './coverage-view.tsx';
import { loyaltyByPerson } from './enrollment.ts';
import { LoyaltyView } from './loyalty-view.tsx';
import { heldCards } from './perks.ts';
import { PerksView } from './perks-view.tsx';

const TITLE = 'Perks directory';

const VIEWS = { perks: 'Perks', loyalty: 'Loyalty', coverage: 'Coverage Check' } as const;

type View = keyof typeof VIEWS;

function PerksDirectory() {
  const repository = useRepository();
  const catalog = useCatalog();
  const cards = useCards();
  const members = useMembers();
  const enrollments = useLive(repository.enrollments);
  const today = useToday();
  const actions = useEnrollmentActions();
  const coverageAi = useCoverageAi();
  const [view, setView] = useState<View>('perks');

  const parts = [cards, members, enrollments, today];
  if (parts.some((part) => part.status === 'error')) {
    return (
      <Card title={TITLE}>
        <EmptyState title="The perks can’t be read" />
      </Card>
    );
  }
  if (
    cards.status !== 'ready' ||
    members.status !== 'ready' ||
    enrollments.status !== 'ready' ||
    today.status !== 'ready'
  ) {
    return (
      <Card title={TITLE}>
        <Skeleton />
      </Card>
    );
  }

  const held = heldCards(catalog, cards.value, today.value);
  const shared = { members: members.value, records: enrollments.value, actions };

  return (
    <Card title={TITLE}>
      <ChipRow label="Part of the directory">
        {(Object.keys(VIEWS) as View[]).map((id) => (
          <ChipButton key={id} pressed={view === id} onClick={() => setView(id)}>
            {VIEWS[id]}
          </ChipButton>
        ))}
      </ChipRow>
      {/* All three stay mounted, so a search is still there after a look at another part. */}
      <div className="mt-3" hidden={view !== 'perks'}>
        <h3 className="sr-only">{VIEWS.perks}</h3>
        <PerksView held={held} today={today.value} {...shared} />
      </div>
      <div className="mt-3" hidden={view !== 'loyalty'}>
        <h3 className="sr-only">{VIEWS.loyalty}</h3>
        <LoyaltyView
          catalog={catalog}
          people={loyaltyByPerson(catalog, members.value, held, enrollments.value)}
          actions={actions}
        />
      </div>
      <div className="mt-3" hidden={view !== 'coverage'}>
        <h3 className="sr-only">{VIEWS.coverage}</h3>
        <CoverageView catalog={catalog} held={held} {...coverageAi} />
      </div>
    </Card>
  );
}

export default defineWidget({
  id: 'perks_directory',
  order: 90,
  title: TITLE,
  Component: PerksDirectory,
});
