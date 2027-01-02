// Where each person stands with loyalty programmes. Membership numbers are never asked for.
import { useState } from 'react';
import type { Catalog, Enrollment, Member } from '../../shared/domain/index.ts';
import { Button, Chip, EmptyState } from '../../ui/index.ts';
import type { EnrollmentActions } from './actions.ts';
import { cardTiers, type Membership, type PersonLoyalty } from './enrollment.ts';
import { MembershipSheet, type SheetTarget } from './membership-sheet.tsx';
import { formatDay, OutsideLink } from './parts.tsx';
import { StateChip } from './sign-up.tsx';

export interface LoyaltyViewProps {
  catalog: Catalog;
  people: readonly PersonLoyalty[];
  actions: EnrollmentActions;
}

function Standing({
  membership,
  member,
  actions,
  onEdit,
}: {
  membership: Membership;
  member: Member;
  actions: EnrollmentActions;
  onEdit: () => void;
}) {
  const { program, from, key, record, records } = membership;
  const state: Enrollment['state'] | undefined = record?.state;
  const enrolled = state === 'enrolled';
  const tier = record?.tier ?? cardTiers(membership).join(' or ');
  const subject = `${program.name} · ${member.name}`;
  const signUps = from.filter(({ status }) => status.enrollment?.required);
  return (
    <li className="grid gap-1 py-3 wrap-break-word">
      <div className="flex flex-wrap items-center gap-2">
        <h5 className="font-medium">{program.name}</h5>
        {tier ? <Chip tone="accent">{tier}</Chip> : null}
        <StateChip state={state} />
      </div>
      {from.length > 0 ? (
        <p className="text-sm text-ink-muted">
          {from.map(({ held, status }) => `${status.tier} with ${held.card.label}`).join('; ')}
        </p>
      ) : (
        <p className="text-sm text-ink-muted">Not through a card held now.</p>
      )}
      {record?.expiresOn ? <p className="text-sm">Expires {formatDay(record.expiresOn)}</p> : null}
      {record?.notes ? <p className="text-sm text-ink-muted">{record.notes}</p> : null}
      {from.map(({ held, status }) =>
        status.note ? (
          <p key={held.card.id} className="text-sm text-ink-muted">
            {status.note}
          </p>
        ) : null,
      )}
      {!enrolled && signUps.length > 0 ? (
        <div className="text-sm">
          {[...new Set(signUps.map(({ status }) => status.enrollment?.instructions))].map((text) =>
            text ? <p key={text}>{text}</p> : null,
          )}
          {[...new Set(signUps.map(({ status }) => status.enrollment?.url))].map((url) =>
            url ? (
              <OutsideLink key={url} href={url}>
                How to enroll in {program.name}
              </OutsideLink>
            ) : null,
          )}
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <OutsideLink href={program.url}>{program.name} site</OutsideLink>
        <Button
          variant="quiet"
          size="sm"
          className="ml-auto"
          aria-label={`Edit ${program.name} for ${member.name}`}
          onClick={onEdit}
        >
          Edit
        </Button>
        <Button
          size="sm"
          variant={enrolled ? 'quiet' : 'secondary'}
          aria-label={`Mark ${member.name} ${enrolled ? 'not ' : ''}enrolled in ${program.name}`}
          onClick={() =>
            actions.mark(key, records, enrolled ? 'needs_enrollment' : 'enrolled', subject)
          }
        >
          {enrolled ? 'Mark not enrolled' : 'Mark enrolled'}
        </Button>
      </div>
    </li>
  );
}

export function LoyaltyView({ catalog, people, actions }: LoyaltyViewProps) {
  // Ids only: the sheet reads the memberships as they are now.
  const [sheet, setSheet] = useState<{ memberId: string; programId?: string } | null>(null);
  const person = people.find(({ member }) => member.id === sheet?.memberId);
  const target: SheetTarget | undefined = person && {
    ...person,
    editing: person.memberships.find(({ program }) => program.id === sheet?.programId),
  };

  if (people.length === 0) {
    return <EmptyState title="No household members yet" />;
  }

  return (
    <div className="grid gap-4">
      {people.map(({ member, memberships }) => (
        <section key={member.id} aria-label={`Loyalty status of ${member.name}`}>
          <div className="flex min-h-11 items-center gap-3">
            <h4 className="min-w-0 font-semibold wrap-break-word">{member.name}</h4>
            <Button
              size="sm"
              className="ml-auto"
              aria-label={`Add a program for ${member.name}`}
              onClick={() => setSheet({ memberId: member.id })}
            >
              Add program
            </Button>
          </div>
          {memberships.length > 0 ? (
            <ul className="divide-y divide-line">
              {memberships.map((membership) => (
                <Standing
                  key={membership.program.id}
                  membership={membership}
                  member={member}
                  actions={actions}
                  onEdit={() => setSheet({ memberId: member.id, programId: membership.program.id })}
                />
              ))}
            </ul>
          ) : (
            <p className="text-sm text-ink-muted">No programs from cards, and none added.</p>
          )}
        </section>
      ))}
      {target ? (
        <MembershipSheet
          catalog={catalog}
          target={target}
          actions={actions}
          onClose={() => setSheet(null)}
        />
      ) : null}
    </div>
  );
}
