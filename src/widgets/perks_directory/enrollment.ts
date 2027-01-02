// Finding what is recorded about one person and one thing, and the loyalty programmes of each person.
import { newId } from '../../data/repository.ts';
import type {
  CardInstanceId,
  CardLoyalty,
  Catalog,
  Enrollment,
  LoyaltyProgram,
  Member,
  MemberId,
} from '../../shared/domain/index.ts';
import type { HeldCard } from './perks.ts';

export interface EnrollmentKey {
  memberId: MemberId;
  kind: Enrollment['kind'];
  targetId: string;
  /** The cards the thing can come from. A loyalty programme is one membership, whichever card gives it. */
  cardIds: readonly CardInstanceId[];
}

/**
 * The records about one thing, the most telling first: `enrolled` before not, then in the order of the cards. A
 * loyalty record without a card, or from a card no longer held, counts too.
 */
export function findEnrollments(
  records: readonly Enrollment[],
  { memberId, kind, targetId, cardIds }: EnrollmentKey,
): Enrollment[] {
  const rank = (record: Enrollment) => {
    const at = record.cardInstanceId ? cardIds.indexOf(record.cardInstanceId) : -1;
    return (record.state === 'enrolled' ? 0 : 1000) + (at < 0 ? 999 : at);
  };
  return records
    .filter(
      (record) =>
        record.memberId === memberId &&
        record.kind === kind &&
        record.targetId === targetId &&
        (kind === 'loyalty' ||
          (record.cardInstanceId !== undefined && cardIds.includes(record.cardInstanceId))),
    )
    .toSorted((a, b) => rank(a) - rank(b) || a.id.localeCompare(b.id));
}

/** A record for something that none is there for yet. */
export function newEnrollment(
  { memberId, kind, targetId, cardIds }: EnrollmentKey,
  fields: Pick<Enrollment, 'state' | 'tier' | 'expiresOn' | 'notes'>,
): Enrollment {
  const [cardInstanceId] = cardIds;
  return {
    id: newId(),
    memberId,
    kind,
    targetId,
    ...(cardInstanceId ? { cardInstanceId } : {}),
    ...fields,
  };
}

export interface CardStatus {
  held: HeldCard;
  status: CardLoyalty;
}

/** One person's standing in one programme. */
export interface Membership {
  program: LoyaltyProgram;
  /** The person's cards that give status in it; empty when it was joined without one. */
  from: CardStatus[];
  key: EnrollmentKey;
  /** The record that says how things stand, or `undefined` when nothing is recorded. */
  record: Enrollment | undefined;
  /** Every record about it: a change of state goes to all, so that none contradicts the others. */
  records: Enrollment[];
}

export interface PersonLoyalty {
  member: Member;
  memberships: Membership[];
}

/** The tiers the person's cards give, without repeats. */
export const cardTiers = (membership: Membership): string[] => [
  ...new Set(membership.from.map(({ status }) => status.tier)),
];

/**
 * For each person, the programmes their own cards give status in and the ones recorded for them. A record that
 * only says "needs enrollment" for a card that is gone has nothing to act on, and is left out.
 */
export function loyaltyByPerson(
  catalog: Catalog,
  members: readonly Member[],
  held: readonly HeldCard[],
  records: readonly Enrollment[],
): PersonLoyalty[] {
  const heldIds = new Set(held.map(({ card }) => card.id));
  return members
    .toSorted((a, b) => a.order - b.order)
    .map((member) => {
      const given = new Map<string, CardStatus[]>();
      for (const one of held) {
        if (one.card.cardholderId !== member.id) continue;
        for (const status of one.template.loyalty) {
          given.set(status.programId, [
            ...(given.get(status.programId) ?? []),
            { held: one, status },
          ]);
        }
      }
      const recorded = records
        .filter(
          (record) =>
            record.kind === 'loyalty' &&
            record.memberId === member.id &&
            (record.state === 'enrolled' ||
              !record.cardInstanceId ||
              heldIds.has(record.cardInstanceId)),
        )
        .map((record) => record.targetId);
      const memberships = [...new Set([...given.keys(), ...recorded])].flatMap((programId) => {
        const program = catalog.loyalty[programId];
        if (!program) return [];
        const from = given.get(programId) ?? [];
        const key: EnrollmentKey = {
          memberId: member.id,
          kind: 'loyalty',
          targetId: programId,
          cardIds: from.map(({ held: { card } }) => card.id),
        };
        const found = findEnrollments(records, key);
        return [{ program, from, key, record: found[0], records: found }];
      });
      return {
        member,
        memberships: memberships.toSorted((a, b) => a.program.name.localeCompare(b.program.name)),
      };
    });
}
