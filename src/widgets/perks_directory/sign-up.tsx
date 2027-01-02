// Who has signed up for a perk or a credit on one card, and the tap that records it.
import type { Enrollment, Member } from '../../shared/domain/index.ts';
import { Button, Chip } from '../../ui/index.ts';
import type { EnrollmentActions } from './actions.ts';
import { findEnrollments, type EnrollmentKey } from './enrollment.ts';
import { nameOf, OutsideLink } from './parts.tsx';
import type { SignUp } from './perks.ts';

export const STATES: Record<Enrollment['state'], string> = {
  enrolled: 'Enrolled',
  needs_enrollment: 'Needs enrollment',
};

export function StateChip({ state }: { state: Enrollment['state'] | undefined }) {
  return (
    <Chip tone={state === 'enrolled' ? 'positive' : 'neutral'}>
      {state ? STATES[state] : 'Not recorded'}
    </Chip>
  );
}

export interface SignUpRowsProps {
  signUp: SignUp;
  members: readonly Member[];
  records: readonly Enrollment[];
  actions: EnrollmentActions;
}

export function SignUpRows({ signUp, members, records, actions }: SignUpRowsProps) {
  const { card } = signUp.held;
  // Someone recorded earlier stays listed, whoever the card would name today.
  const recorded = records
    .filter(
      (record) =>
        record.kind === signUp.kind &&
        record.targetId === signUp.targetId &&
        record.cardInstanceId === card.id,
    )
    .map((record) => record.memberId);
  const people = [...new Set([...signUp.members, ...recorded])];

  return (
    <div className="grid gap-1">
      <p className="text-sm text-ink-muted">
        Needs enrollment on {card.label}.{' '}
        {signUp.info.instructions ?? 'Sign up with the card issuer.'}
      </p>
      {signUp.info.url ? (
        <OutsideLink href={signUp.info.url}>How to enroll in {signUp.name}</OutsideLink>
      ) : null}
      <ul className="grid gap-1">
        {people.map((memberId) => {
          const key: EnrollmentKey = {
            memberId,
            kind: signUp.kind,
            targetId: signUp.targetId,
            cardIds: [card.id],
          };
          const found = findEnrollments(records, key);
          const state = found[0]?.state;
          const person = nameOf(members, memberId);
          const subject = `${signUp.name} · ${person}`;
          const enrolled = state === 'enrolled';
          return (
            <li key={memberId} className="flex flex-wrap items-center gap-2">
              <span className="min-w-0 wrap-break-word">{person}</span>
              <StateChip state={state} />
              <Button
                size="sm"
                variant={enrolled ? 'quiet' : 'secondary'}
                className="ml-auto"
                aria-label={`Mark ${person} ${enrolled ? 'not ' : ''}enrolled in ${signUp.name} on ${card.label}`}
                onClick={() =>
                  actions.mark(key, found, enrolled ? 'needs_enrollment' : 'enrolled', subject)
                }
              >
                {enrolled ? 'Mark not enrolled' : 'Mark enrolled'}
              </Button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
