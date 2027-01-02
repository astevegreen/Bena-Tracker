// The made-up household behind the demo: Avery and Jordan.
import type { Capture } from '../../../shared/api/index.ts';
import type { Catalog, IsoDate } from '../../../shared/domain/index.ts';
import { addDays } from '../../../shared/periods/dates.ts';
import type { DemoSeed } from '../seed-type.ts';
import { demoCards } from './cards.ts';
import { AVERY, DEMO_TIMEZONE, JORDAN } from './dates.ts';
import { demoLedger } from './ledger.ts';
import {
  demoAliases,
  demoDiningSpots,
  demoEnrollments,
  demoOffers,
  demoSearches,
  demoVouchers,
} from './wallet.ts';

export { DEMO_TIMEZONE };

/** The same household for the same `today`: nothing here reads the clock. */
export function buildDemoSeed(today: IsoDate, catalog: Catalog): DemoSeed {
  const cards = demoCards(today, catalog);
  return {
    memberId: AVERY,
    diningSearches: demoSearches(today),
    data: {
      settings: {
        id: 'demo-household',
        name: 'Demo household',
        timezone: DEMO_TIMEZONE,
        feeWaived: false,
        homeArea: 'Sampleton',
      },
      members: [
        { id: AVERY, name: 'Avery', order: 0 },
        { id: JORDAN, name: 'Jordan', order: 1 },
      ],
      cards,
      ledger: demoLedger(today, catalog, cards),
      vouchers: demoVouchers(today),
      offers: demoOffers(today),
      diningSpots: demoDiningSpots(today),
      enrollments: demoEnrollments(),
      aliases: demoAliases(today),
      // Nobody has changed anything, so the default layout and settings apply.
      preferences: [],
    },
  };
}

/** Purchases waiting in the inbox, from the days before today. */
export function demoCaptures(today: IsoDate): Capture[] {
  // Early afternoon in the demo's zone.
  const at = (daysAgo: number) => `${addDays(today, -daysAgo)}T19:00:00.000Z`;
  return [
    {
      id: 'demo-capture-1',
      merchant: 'Example Corner Market',
      amountCents: 4_382,
      card: 'Freedom Flex',
      capturedAt: at(1),
    },
    {
      id: 'demo-capture-2',
      merchant: 'Sample Coffee Co',
      amountCents: 675,
      card: 'Platinum Card',
      capturedAt: at(2),
    },
    { id: 'demo-capture-3', merchant: 'Imaginary Rides', amountCents: 1_840, capturedAt: at(3) },
  ];
}
