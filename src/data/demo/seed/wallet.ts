// The demo household's vouchers, offers, restaurants, enrollments and learned phrases. Every name is invented.
import {
  normalizePhrase,
  type DiningSpot,
  type Enrollment,
  type IsoDate,
  type LearnedAlias,
  type PersonalDiningSearch,
  type TargetedOffer,
  type Voucher,
} from '../../../shared/domain/index.ts';
import { addDays } from '../../../shared/periods/dates.ts';
import { AVERY, instantOn, JORDAN } from './dates.ts';

export function demoVouchers(today: IsoDate): Voucher[] {
  const on = (days: number) => addDays(today, days);
  return [
    {
      id: 'demo-voucher-1',
      kind: 'free_night',
      program: 'Example Hotels',
      description: 'Free night at any Example Hotels property',
      memberId: AVERY,
      issuedOn: on(-355),
      expiresOn: on(10),
      redeemed: false,
    },
    {
      id: 'demo-voucher-2',
      kind: 'travel_credit',
      program: 'Sample Air',
      description: 'Flight credit from a cancelled trip',
      valueCents: 15_000,
      memberId: JORDAN,
      issuedOn: on(-60),
      expiresOn: on(120),
      redeemed: false,
    },
    {
      id: 'demo-voucher-3',
      kind: 'companion',
      program: 'Sample Air',
      description: 'Companion ticket',
      cardInstanceId: 'demo-card-1',
      issuedOn: on(-200),
      expiresOn: on(165),
      redeemed: true,
      redeemedOn: on(-40),
    },
    {
      id: 'demo-voucher-4',
      kind: 'other',
      program: 'Example Hotels',
      description: 'Dining certificate',
      valueCents: 5_000,
      issuedOn: on(-380),
      expiresOn: on(-15),
      redeemed: false,
    },
  ];
}

export function demoOffers(today: IsoDate): TargetedOffer[] {
  const on = (days: number) => addDays(today, days);
  return [
    {
      id: 'demo-offer-1',
      cardInstanceId: 'demo-card-1',
      merchant: 'Example Outfitters',
      minSpendCents: 10_000,
      rewardCents: 2_000,
      expiresOn: on(25),
      status: 'added',
      categoryIds: ['online-shopping'],
    },
    {
      id: 'demo-offer-2',
      cardInstanceId: 'demo-card-2',
      merchant: 'Sample Coffee Co',
      minSpendCents: 1_500,
      rewardCents: 500,
      expiresOn: on(5),
      status: 'redeemed',
      redeemedOn: on(-12),
      categoryIds: ['dining'],
    },
    {
      id: 'demo-offer-3',
      cardInstanceId: 'demo-card-3',
      merchant: 'Imaginary Hardware',
      minSpendCents: 5_000,
      rewardCents: 1_000,
      expiresOn: on(-3),
      status: 'added',
      categoryIds: ['home-improvement'],
    },
  ];
}

export function demoDiningSpots(today: IsoDate): DiningSpot[] {
  const spot = (
    id: number,
    name: string,
    city: string,
    program: string,
    cuisine: string,
    addedBy: string,
  ): DiningSpot => ({
    id: `demo-spot-${id}`,
    name,
    city,
    program,
    cuisine,
    url: `https://example.com/restaurants/${id}`,
    verifiedOn: addDays(today, -7 * id),
    addedBy,
  });
  return [
    spot(1, 'The Pretend Pantry', 'Sampleton', 'resy', 'American', AVERY),
    spot(2, 'Made-Up Noodle Bar', 'Sampleton', 'opentable', 'Noodles', JORDAN),
    spot(3, 'Placeholder Bistro', 'Exampleville', 'resy', 'French', AVERY),
    spot(4, 'The Imaginary Olive', 'Exampleville', 'opentable', 'Mediterranean', JORDAN),
  ];
}

export function demoSearches(today: IsoDate): PersonalDiningSearch[] {
  return [
    {
      id: 'demo-search-1',
      query: { city: 'Sampleton', program: 'resy', wish: 'quiet dinner for two' },
      results: [
        {
          name: 'Nowhere Supper Club',
          summary: 'An invented restaurant with booths and a short seasonal menu.',
          url: 'https://example.com/restaurants/nowhere',
        },
        { name: 'Fictional Fig', summary: 'An invented small-plates room.' },
      ],
      attributionHtml: '<span>Made-up results for the demo</span>',
      searchedAt: instantOn(addDays(today, -3)),
    },
  ];
}

export function demoEnrollments(): Enrollment[] {
  const list: Omit<Enrollment, 'id'>[] = [
    {
      memberId: AVERY,
      cardInstanceId: 'demo-card-1',
      kind: 'loyalty',
      targetId: 'marriott-bonvoy',
      state: 'enrolled',
      tier: 'Gold Elite',
    },
    {
      memberId: AVERY,
      cardInstanceId: 'demo-card-1',
      kind: 'loyalty',
      targetId: 'hilton-honors',
      state: 'needs_enrollment',
    },
    {
      memberId: AVERY,
      cardInstanceId: 'demo-card-1',
      kind: 'benefit',
      targetId: 'resy-credit',
      state: 'enrolled',
    },
    {
      memberId: AVERY,
      cardInstanceId: 'demo-card-1',
      kind: 'benefit',
      targetId: 'equinox-credit',
      state: 'needs_enrollment',
    },
    {
      memberId: JORDAN,
      cardInstanceId: 'demo-card-1',
      kind: 'perk',
      targetId: 'priority-pass',
      state: 'needs_enrollment',
    },
    {
      memberId: AVERY,
      cardInstanceId: 'demo-card-3',
      kind: 'perk',
      targetId: 'dashpass',
      state: 'enrolled',
    },
  ];
  return list.map((enrollment, index) => ({ id: `demo-enrollment-${index + 1}`, ...enrollment }));
}

export function demoAliases(today: IsoDate): LearnedAlias[] {
  const alias = (
    phrase: string,
    categoryId: string,
    source: LearnedAlias['source'],
    daysAgo: number,
  ): LearnedAlias => ({
    id: normalizePhrase(phrase),
    categoryIds: [categoryId],
    source,
    lastUsedOn: addDays(today, -daysAgo),
  });
  return [
    alias('corner bakery', 'dining', 'ai', 4),
    alias('farm stand', 'groceries', 'member', 20),
    alias('ferry ticket', 'transit', 'ai', 45),
  ];
}
