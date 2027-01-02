// What would be left pointing at nobody if a person were removed. Someone who is named anywhere stays: their
// claims can't be edited, and their cards and counts would lose their owner.
import type { HouseholdData, MemberId } from '../../../shared/domain/index.ts';

const count = (records: readonly (readonly (string | undefined)[])[], id: MemberId) =>
  records.filter((people) => people.includes(id)).length;

/** One phrase per kind of record that names them, such as `2 cards`. Empty: nothing does. */
export function referencesTo(data: HouseholdData, id: MemberId): string[] {
  const kinds: [one: string, many: string, number][] = [
    [
      'card',
      'cards',
      count(
        data.cards.map((c) => [
          c.cardholderId,
          ...c.carriedBy,
          ...(c.perCardholderMemberIds ?? []),
        ]),
        id,
      ),
    ],
    [
      'log entry',
      'log entries',
      count(
        data.ledger.map((e) => [e.memberId, e.updatedBy, e.originalUpdatedBy]),
        id,
      ),
    ],
    [
      'voucher',
      'vouchers',
      count(
        data.vouchers.map((v) => [v.memberId]),
        id,
      ),
    ],
    [
      'restaurant',
      'restaurants',
      count(
        data.diningSpots.map((s) => [s.addedBy]),
        id,
      ),
    ],
    [
      'enrollment',
      'enrollments',
      count(
        data.enrollments.map((e) => [e.memberId]),
        id,
      ),
    ],
    // Only someone who has signed in has settings of their own.
    [
      'set of personal settings',
      'sets of personal settings',
      count(
        data.preferences.map((p) => [p.id]),
        id,
      ),
    ],
  ];
  return kinds.filter(([, , n]) => n > 0).map(([one, many, n]) => `${n} ${n === 1 ? one : many}`);
}
