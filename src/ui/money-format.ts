import type { Cents } from '../shared/domain/primitives.ts';

/** `auto`: cents only when there are some. `always`: rounded to whole dollars. `never`: cents always. */
export type WholeDollars = 'auto' | 'always' | 'never';

const formatter = (digits: number) =>
  new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
const WHOLE = formatter(0);
const EXACT = formatter(2);

export function formatMoney(cents: Cents, whole: WholeDollars = 'auto'): string {
  if (whole === 'always') {
    // Rounds halves away from zero, and never prints "-$0".
    const dollars = Math.sign(cents) * Math.round(Math.abs(cents) / 100);
    return WHOLE.format(dollars || 0);
  }
  const format = whole === 'auto' && cents % 100 === 0 ? WHOLE : EXACT;
  return format.format(cents / 100 || 0);
}

const AMOUNT = /^\$?(\d{1,3}(?:,\d{3})+|\d*)(?:\.(\d{0,2}))?$/;

/** What a person typed, as cents; `null` for anything that isn't a non-negative dollar amount. */
export function parseMoney(text: string): Cents | null {
  const match = AMOUNT.exec(text.trim());
  if (!match) return null;
  const [, dollars = '', fraction = ''] = match;
  if (dollars === '' && fraction === '') return null;
  // Whole numbers only, so no float drift.
  const cents = Number(dollars.replaceAll(',', '')) * 100 + Number(fraction.padEnd(2, '0'));
  return Number.isSafeInteger(cents) ? cents : null;
}
