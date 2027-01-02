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

interface Look {
  variant?: ButtonVariant | undefined;
  size?: ButtonSize | undefined;
  /** Takes the whole width. */
  full?: boolean | undefined;
  className?: string | undefined;
}

const look = ({ variant = 'secondary', size = 'md', full = false, className }: Look) =>
  cx(
    'inline-flex min-w-11 items-center justify-center gap-2 rounded-xl border font-medium',
    VARIANTS[variant],
    SIZES[size],
    full && 'w-full',
    className,
  );

export function Button({ variant, size, full, type = 'button', className, ...props }: ButtonProps) {
  return (
    <button
      {...props}
      type={type}
      className={cx(
        look({ variant, size, full, className }),
        'enabled:cursor-pointer enabled:active:opacity-80 disabled:opacity-50',
      )}
    />
  );
}

export type ButtonLinkProps = ComponentPropsWithRef<'a'> & Look & { href: string };

/** A link out of the app that looks like a button. */
export function ButtonLink({ variant, size, full, className, ...props }: ButtonLinkProps) {
  return (
    <a {...props} className={cx(look({ variant, size, full, className }), 'active:opacity-80')} />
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
