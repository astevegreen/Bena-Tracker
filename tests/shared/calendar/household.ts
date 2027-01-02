// A made-up household for the feed and the weekly message: Robin and Jamie.
import type { ReminderData } from '../../../src/shared/calendar/index.ts';
import type { Voucher } from '../../../src/shared/domain/index.ts';

export const household = (over: Partial<ReminderData> = {}): ReminderData => ({
  settings: {
    id: 'household-1',
    name: 'Example household',
    timezone: 'America/New_York',
    feeWaived: false,
  },
  members: [
    { id: 'robin', name: 'Robin', order: 0 },
    { id: 'jamie', name: 'Jamie', order: 1 },
  ],
  cards: [],
  ledger: [],
  vouchers: [],
  ...over,
});

export const inZone = (timezone: string): Pick<ReminderData, 'settings'> => ({
  settings: { ...household().settings, timezone },
});

export const voucher = (over: Partial<Voucher> = {}): Voucher => ({
  id: 'voucher-1',
  kind: 'free_night',
  program: 'Example Hotels',
  description: 'PRIVATE description',
  issuedOn: '2026-06-01',
  expiresOn: '2027-03-20',
  redeemed: false,
  notes: 'PRIVATE note',
  ...over,
});

/** Midday in New York. */
export const noon = (date: string) => new Date(`${date}T17:00:00Z`);
