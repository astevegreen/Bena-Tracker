import { useId, type ReactNode } from 'react';
import { cx } from './cx.ts';

export interface CardProps {
  title?: ReactNode;
  /** Beside the title: a button or a link. */
  action?: ReactNode;
  children?: ReactNode;
  className?: string;
}

export function Card({ title, action, children, className }: CardProps) {
  const titleId = useId();
  return (
    <section
      aria-labelledby={title ? titleId : undefined}
      className={cx('rounded-2xl border border-line bg-surface p-4 text-ink', className)}
    >
      {title || action ? (
        <header className={cx('flex min-h-11 items-center gap-3', Boolean(children) && 'mb-2')}>
          {title ? (
            <h2 id={titleId} className="min-w-0 text-lg font-semibold">
              {title}
            </h2>
          ) : null}
          {action ? <div className="ml-auto shrink-0">{action}</div> : null}
        </header>
      ) : null}
      {children}
    </section>
  );
}
