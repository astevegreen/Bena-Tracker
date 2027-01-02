import type { ComponentPropsWithRef, ReactNode } from 'react';
import { cx } from './cx.ts';

export type ButtonVariant = 'primary' | 'secondary' | 'quiet' | 'danger';
export type ButtonSize = 'md' | 'sm';

export type ButtonProps = ComponentPropsWithRef<'button'> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Takes the whole width. */
  full?: boolean;
};

const VARIANTS: Record<ButtonVariant, string> = {
  primary: 'border-accent bg-accent text-on-accent',
  secondary: 'border-line-strong bg-surface text-ink',
  quiet: 'border-transparent text-accent-text enabled:hover:bg-accent-soft',
  danger: 'border-danger bg-danger-soft text-danger',
};

const SIZES: Record<ButtonSize, string> = {
  md: 'min-h-11 px-4 text-base',
  // Looks 36px tall; the pseudo-element keeps the 44px hit area.
  sm: "relative min-h-9 px-3 text-sm after:absolute after:inset-x-0 after:-inset-y-1 after:content-['']",
};

export function Button({
  variant = 'secondary',
  size = 'md',
  full = false,
  type = 'button',
  className,
  ...props
}: ButtonProps) {
  return (
    <button
      {...props}
      type={type}
      className={cx(
        'inline-flex min-w-11 items-center justify-center gap-2 rounded-xl border font-medium',
        'enabled:cursor-pointer enabled:active:opacity-80 disabled:opacity-50',
        VARIANTS[variant],
        SIZES[size],
        full && 'w-full',
        className,
      )}
    />
  );
}

export type IconButtonProps = Omit<ComponentPropsWithRef<'button'>, 'aria-label' | 'children'> & {
  /** What the button does: its only name. */
  label: string;
  /** The icon. */
  children: ReactNode;
};

export function IconButton({ label, type = 'button', className, ...props }: IconButtonProps) {
  return (
    <button
      {...props}
      type={type}
      aria-label={label}
      className={cx(
        'inline-flex size-11 shrink-0 items-center justify-center rounded-full text-ink-muted',
        'enabled:cursor-pointer enabled:hover:bg-sunken enabled:hover:text-ink disabled:opacity-50',
        className,
      )}
    />
  );
}
