import type { Cents } from '../shared/domain/primitives.ts';
import { cx } from './cx.ts';
import { formatMoney, type WholeDollars } from './money-format.ts';

export interface MoneyProps {
  cents: Cents;
  whole?: WholeDollars;
  className?: string;
}

export function Money({ cents, whole = 'auto', className }: MoneyProps) {
  return <span className={cx('tabular-nums', className)}>{formatMoney(cents, whole)}</span>;
}
