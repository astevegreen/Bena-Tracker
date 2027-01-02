import type { HouseholdData, MemberId, PersonalDiningSearch } from '../../shared/domain/index.ts';

/** What the demo household starts from, and goes back to on a reset. */
export interface DemoSeed {
  data: HouseholdData;
  /** Who is using the demo. */
  memberId: MemberId;
  /** That member's own searches. */
  diningSearches: PersonalDiningSearch[];
}
