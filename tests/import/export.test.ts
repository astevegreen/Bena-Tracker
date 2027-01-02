import { describe, expect, it } from 'vitest';
import { backupFile, claimsCsv, claimsCsvFile } from '../../src/import/export.ts';
import { testCatalog } from '../app/session.tsx';
import { claim, fixtureHousehold, JAMIE, NOW } from '../data/fixture.ts';
import { at, backupOf } from './files.ts';

/** Reads the CSV back as a spreadsheet would: quoted fields, doubled quotes, line breaks inside quotes. */
function rows(csv: string): string[][] {
  const text = csv.replace(/^\uFEFF/, '');
  const found: string[][] = [[]];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text.charAt(i);
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') cell += text[++i];
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      at(found, -1).push(cell);
      cell = '';
    } else if (c === '\r' && text[i + 1] === '\n') {
      at(found, -1).push(cell);
      cell = '';
      found.push([]);
      i++;
    } else cell += c;
  }
  return found.slice(0, -1);
}

describe('the claims spreadsheet', () => {
  it('has each claim that stands, in words, oldest first', () => {
    const data = fixtureHousehold();
    data.ledger.push(
      claim({
        eventId: 'pending',
        status: 'pending',
        memberId: JAMIE,
        claimedOn: '2030-03-09',
        amountCents: 4_205,
        originalUpdatedBy: JAMIE,
        externalUrl: 'https://bank.example.com/a,b',
      }),
    );
    const { type: _, amountCents: _a, status: _s, ...target } = claim({ eventId: 'march-claim' });
    data.ledger.push({
      ...target,
      type: 'void',
      eventId: 'void-march-claim',
      voidsEventId: 'march-claim',
    });

    const [header, ...claims] = rows(claimsCsv(data, testCatalog));
    expect(header).toEqual([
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
    ]);
    expect(claims.map((r) => r[0])).toEqual(['2027-05-03', '2030-02-10', '2030-03-09']);
    expect(claims[2]).toEqual([
      '2030-03-09',
      'Example 1',
      'example/everyday',
      'Dining credit',
      'Jamie',
      'March 2030',
      '42.05',
      'Pending',
      'Jamie',
      '',
      'https://bank.example.com/a,b',
    ]);
    expect(claims[0]?.[5]).toBe('From May 3, 2027');
  });

  it.each([
    '=HYPERLINK("https://bad.example.com")',
    '+1',
    '-1',
    '@SUM(A1)',
    '  =1+1',
    '\t=1',
    '\r=1',
    '＝1',
  ])('keeps %j from running as a formula', (notes) => {
    const data = fixtureHousehold();
    data.ledger = [claim({ eventId: 'c', notes })];
    expect(rows(claimsCsv(data, testCatalog))[1]?.[9]).toBe(`'${notes}`);
  });

  it('keeps separators, quotes and line breaks inside their cell', () => {
    const data = fixtureHousehold();
    const notes = 'a "quoted" word; then, a\nnew line';
    data.ledger = [claim({ eventId: 'c', notes })];
    const found = rows(claimsCsv(data, testCatalog));
    expect(found).toHaveLength(2);
    expect(found[1]?.[9]).toBe(notes);
  });

  it('still lists a claim whose card or benefit is gone', () => {
    const data = fixtureHousehold();
    data.ledger = [claim({ eventId: 'c', cardInstanceId: 'gone', periodKey: 'CY2029' })];
    expect(rows(claimsCsv(data, testCatalog))[1]?.slice(1, 6)).toEqual([
      'Removed card',
      '',
      'dining-credit',
      '',
      'CY2029',
    ]);
  });
});

describe('file names', () => {
  it('hold the household’s day and nothing about it', () => {
    // 2030-03-15 17:00 in UTC is the 16th in Auckland.
    const data = fixtureHousehold();
    data.settings.timezone = 'Pacific/Auckland';
    const now = new Date(NOW);
    expect(backupFile(backupOf(data), now).name).toBe('bena-tracker-backup-2030-03-16.json');
    expect(claimsCsvFile(data, testCatalog, now).name).toBe('bena-tracker-claims-2030-03-16.csv');
    expect(claimsCsvFile(data, testCatalog, now).type).toBe('text/csv');
  });

  it('writes the whole backup', async () => {
    expect(JSON.parse(await backupFile(backupOf()).text())).toEqual(backupOf());
  });
});
