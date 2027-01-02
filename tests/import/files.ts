// Made-up backup files for the tests.
import { SCHEMA_VERSION, type HouseholdData } from '../../src/shared/domain/index.ts';
import { fixtureHousehold, NOW } from '../data/fixture.ts';

export const backupOf = (data: HouseholdData = fixtureHousehold()) => ({
  schemaVersion: SCHEMA_VERSION,
  exportedAt: NOW,
  data,
});

/** A hand-written file with only some parts: the example in `src/import/README.md`. */
export const partialFile = () => ({
  schemaVersion: 1,
  exportedAt: '2030-01-01T00:00:00.000Z',
  partial: true,
  data: {
    cards: [
      {
        id: 'avery-everyday',
        templateId: 'example/everyday',
        label: 'Everyday 1',
        cardholderId: 'avery',
        carriedBy: ['avery'],
        isAuthorizedUser: false,
        openDate: '2028-04-01',
        renewalDate: '2029-04-01',
        status: 'open',
      },
    ],
    ledger: [
      {
        type: 'claim',
        eventId: 'import-entry-fee-1',
        cardInstanceId: 'avery-everyday',
        benefitId: 'entry-fee',
        periodKey: 'MY2028-06-15',
        claimedOn: '2028-06-15',
        amountCents: 10_000,
        status: 'claimed',
        updatedBy: 'avery',
        updatedAt: '2028-06-15T12:00:00.000Z',
      },
    ],
    vouchers: [
      {
        id: 'import-night-1',
        kind: 'free_night',
        program: 'Example Hotels',
        description: 'One night',
        issuedOn: '2029-05-01',
        expiresOn: '2030-05-01',
        redeemed: false,
      },
    ],
    diningSpots: [
      {
        id: 'import-spot-1',
        name: 'Example Bistro',
        city: 'Sampleton',
        program: 'resy',
        addedBy: 'avery',
      },
    ],
  },
});

/** The fixture household's people, as the partial file names them. */
export const importTarget = (): HouseholdData => ({
  ...fixtureHousehold(),
  members: [{ id: 'avery', name: 'Avery', order: 0 }],
  cards: [],
  ledger: [],
  vouchers: [],
  offers: [],
  diningSpots: [],
  enrollments: [],
  aliases: [],
  preferences: [],
});

/** The item that a test knows is there. */
export function at<T>(items: readonly T[] | undefined, index: number): T {
  const item = items?.at(index);
  if (item === undefined) throw new Error(`There is no item ${index}.`);
  return item;
}
