import { useLayoutEffect, useRef } from 'react';
import type { BenefitState } from '../shared/ledger/states.ts';
import { benefitKey } from './benefits.ts';
import { CreditRow } from './credit-row.tsx';
import { useCreditSheet } from './use-credit-sheet.tsx';

export interface CreditListProps {
  /** In the order to show. A credit that leaves the list while its sheet is open keeps the sheet. */
  states: readonly BenefitState[];
  /** The list's accessible name. */
  label: string;
  /** Tiles, two or three to a row where there is room for them, instead of lines. */
  grid?: boolean | undefined;
  /** What a heading above already says, such as `Resets Apr 1`: rows that say the same leave it out. */
  reset?: string | undefined;
}

/** Credits with one-tap check-off, and the sheets that a tap on a row opens. */
export function CreditList({ states, label, grid = false, reset }: CreditListProps) {
  const { open, isOpen, sheet } = useCreditSheet();
  const list = useRef<HTMLUListElement>(null);
  /** The row that focus was last in. */
  const last = useRef<{ key: string; index: number } | null>(null);

  // A row that leaves with the focus in it, as a used credit may, hands it to the row that takes its place.
  useLayoutEffect(() => {
    if (isOpen || !last.current || document.activeElement !== document.body) return;
    const { key, index } = last.current;
    last.current = null;
    if (states.some((state) => benefitKey(state) === key)) return;
    const rows = list.current?.children ?? [];
    const next = rows[Math.min(index, rows.length - 1)]?.querySelector('button') ?? list.current;
    next?.focus({ preventScroll: true });
  }, [states, isOpen]);

  return (
    <div className="@container">
      <ul
        ref={list}
        // Safari drops the list role of a list without bullets.
        role="list"
        aria-label={label}
        tabIndex={-1}
        onFocus={(event) => {
          const rows = [...event.currentTarget.children];
          const index = rows.findIndex((row) => row.contains(event.target));
          const state = states[index];
          last.current = state ? { key: benefitKey(state), index } : null;
        }}
        onBlur={(event) => {
          const to = event.relatedTarget;
          // From a sheet, focus comes back here.
          if (to?.closest('dialog') || event.currentTarget.contains(to)) return;
          last.current = null;
        }}
        className={
          grid
            ? 'grid gap-2 outline-none @lg:grid-cols-2 @3xl:grid-cols-3'
            : 'divide-y divide-line outline-none'
        }
      >
        {states.map((state) => (
          <li
            key={benefitKey(state)}
            className={grid ? 'rounded-xl border border-line py-1 pr-1 pl-3' : 'py-1.5'}
          >
            <CreditRow state={state} onOpen={open} reset={reset} />
          </li>
        ))}
      </ul>
      {sheet}
    </div>
  );
}
