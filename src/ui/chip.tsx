import type { ComponentPropsWithRef, ReactNode } from 'react';
import { cx } from './cx.ts';

export type ChipTone = 'neutral' | 'accent' | 'positive' | 'notice';

const TONES: Record<ChipTone, string> = {
  neutral: 'bg-sunken text-ink',
  accent: 'bg-accent-soft text-accent-text',
  positive: 'bg-positive-soft text-positive',
  notice: 'bg-notice-soft text-notice',
};

export interface ChipProps {
  tone?: ChipTone;
  children: ReactNode;
}

export function Chip({ tone = 'neutral', children }: ChipProps) {
  return (
    <span
      className={cx(
        'inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-sm',
        TONES[tone],
      )}
    >
      {children}
    </span>
  );
}

export type ChipButtonProps = Omit<ComponentPropsWithRef<'button'>, 'aria-pressed'> & {
  pressed: boolean;
};

export function ChipButton({ pressed, type = 'button', className, ...props }: ChipButtonProps) {
  return (
    <button
      {...props}
      type={type}
      aria-pressed={pressed}
      className={cx(
        'relative inline-flex min-h-9 min-w-11 shrink-0 items-center justify-center gap-1',
        'rounded-full border px-3.5 text-sm font-medium whitespace-nowrap',
        "after:absolute after:inset-x-0 after:-inset-y-1 after:content-['']",
        'enabled:cursor-pointer disabled:opacity-50',
        pressed
          ? 'border-accent bg-accent text-on-accent'
          : 'border-line-strong bg-surface text-ink',
        className,
      )}
    />
  );
}

export interface ChipRowProps {
  /** The group's accessible name. */
  label: string;
  /** One line that scrolls sideways, instead of wrapping. */
  scroll?: boolean;
  children: ReactNode;
}

export function ChipRow({ label, scroll = false, children }: ChipRowProps) {
  return (
    <div
      role="group"
      aria-label={label}
      // The padding keeps hit areas and focus rings from being clipped by the scroll box.
      className={cx('flex gap-2 py-1', scroll ? '-mx-1 overflow-x-auto px-1' : 'flex-wrap')}
    >
      {children}
    </div>
  );
}
