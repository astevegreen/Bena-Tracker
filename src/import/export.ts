// The files an export writes. Names carry a date and nothing about the household.
import { formatDay, periodText } from '../ledger-ui/text.ts';
import { templateIdOn } from '../shared/cards/instance.ts';
import type {
  BenefitId,
  Catalog,
  CardInstance,
  ClaimEvent,
  HouseholdBackup,
  HouseholdData,
  IsoDate,
  MemberId,
} from '../shared/domain/index.ts';
import { foldLedger } from '../shared/ledger/fold.ts';
import { versionOn } from '../shared/periods/benefits.ts';
import { dateInZone } from '../shared/periods/dates.ts';

/** Today in the household's zone. */
const dayOf = (data: HouseholdData, now: Date): IsoDate => dateInZone(now, data.settings.timezone);

export function backupFile(backup: HouseholdBackup, now: Date = new Date()): File {
  return new File(
    [JSON.stringify(backup, null, 2)],
    `bena-tracker-backup-${dayOf(backup.data, now)}.json`,
    { type: 'application/json' },
  );
}

export function claimsCsvFile(
  data: HouseholdData,
  catalog: Pick<Catalog, 'cards'>,
  now: Date = new Date(),
): File {
  return new File([claimsCsv(data, catalog)], `bena-tracker-claims-${dayOf(data, now)}.csv`, {
    type: 'text/csv',
  });
}

const HEADER = [
  'Date used',
  'Card',
  'Card product',
  'Benefit',
  'For',
  'Period',
  'Amount (USD)',
  'Status',
  'Logged by',
  'Notes',
  'Link',
];

/** Every claim that wasn't undone, oldest first, in words. */
export function claimsCsv(data: HouseholdData, catalog: Pick<Catalog, 'cards'>): string {
  const cards = new Map(data.cards.map((card) => [card.id, card]));
  const names = new Map(data.members.map((member) => [member.id, member.name]));
  const person = (id: MemberId) => names.get(id) ?? 'Unknown';

  const rows = foldLedger(data.ledger).claims.map((claim) => {
    const card = cards.get(claim.cardInstanceId);
    const { product, benefit } = describeBenefit(catalog, card, claim.benefitId, claim.claimedOn);
    return [
      text(claim.claimedOn),
      text(card?.label ?? 'Removed card'),
      text(product),
      text(benefit),
      text(claim.memberId === undefined ? '' : person(claim.memberId)),
      text(periodName(claim, card)),
      (claim.amountCents / 100).toFixed(2),
      text(claim.status === 'pending' ? 'Pending' : 'Claimed'),
      text(person(claim.originalUpdatedBy ?? claim.updatedBy)),
      text(claim.notes ?? ''),
      text(claim.externalUrl ?? ''),
    ];
  });
  // The mark tells a spreadsheet that the text is UTF-8.
  return `\uFEFF${[HEADER.map(text), ...rows].map((cells) => cells.join(',')).join('\r\n')}\r\n`;
}

/**
 * One cell. A spreadsheet runs a cell that starts like a formula, quoted or not, so such a text gets an apostrophe
 * in front. Every text is quoted, so that no separator or line break in it can start a cell of its own.
 */
function text(value: string): string {
  const safe = /^(?:[\t\r\n]|\s*[=+\-@＝＋－＠])/.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
}

function describeBenefit(
  catalog: Pick<Catalog, 'cards'>,
  card: CardInstance | undefined,
  benefitId: BenefitId,
  date: IsoDate,
) {
  const template = card && catalog.cards[templateIdOn(card, date)];
  const benefits = template?.benefits ?? [];
  const benefit = versionOn(benefits, benefitId, date) ?? benefits.find((b) => b.id === benefitId);
  return { product: template?.name ?? '', benefit: benefit?.name ?? benefitId };
}

function periodName({ periodKey }: ClaimEvent, card: CardInstance | undefined): string {
  // A card year starts on the card's renewal day.
  if (periodKey.startsWith('CY') && !card) return periodKey;
  if (periodKey.startsWith('MY')) return `From ${formatDay(periodKey.slice(2))}`;
  return periodText(periodKey, card?.renewalDate ?? '2000-01-01');
}
