import { useBenefitStates, useCards, useCatalog, useMembers, useToday } from '../../data/hooks.ts';
import { Card, EmptyState, Skeleton } from '../../ui/index.ts';
import { defineWidget } from '../types.ts';
import { CardsSection } from './cards-section.tsx';
import { Five24Section } from './five24-section.tsx';
import { bonusGoals, unlockGoals } from './goals.ts';
import { ProgressSection } from './progress-section.tsx';
import { WaitsSection } from './waits-section.tsx';

const TITLE = 'Eligibility and spend';

function EligibilityMilestones() {
  const catalog = useCatalog();
  const members = useMembers();
  const cards = useCards();
  const today = useToday();
  const states = useBenefitStates();

  const parts = [members, cards, today];
  if (parts.some((part) => part.status === 'error')) {
    return (
      <Card title={TITLE}>
        <EmptyState title="The cards can’t be read" />
      </Card>
    );
  }
  if (members.status !== 'ready' || cards.status !== 'ready' || today.status !== 'ready') {
    return (
      <Card title={TITLE}>
        <Skeleton />
      </Card>
    );
  }

  const people = members.value.toSorted((a, b) => a.order - b.order);
  const shared = { members: people, cards: cards.value, catalog, today: today.value };
  // Without the credits, the bonuses still show.
  const goals =
    states.status === 'loading'
      ? undefined
      : [...bonusGoals(cards.value, today.value), ...unlockGoals(states.value ?? [], today.value)];

  return (
    <div className="grid gap-3">
      <ProgressSection
        goals={goals}
        unlocksUnread={states.status === 'error'}
        today={today.value}
      />
      <Five24Section {...shared} />
      <WaitsSection {...shared} />
      <CardsSection {...shared} />
    </div>
  );
}

export default defineWidget({
  id: 'eligibility_milestones',
  order: 110,
  title: TITLE,
  Component: EligibilityMilestones,
});
