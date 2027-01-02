import type { ComponentPropsWithRef } from 'react';
import { navigate } from './router.ts';

/** A link to another address of this app. It is a real link: it can be opened in a new tab. */
export function Link({
  to,
  replace = false,
  onClick,
  ...props
}: Omit<ComponentPropsWithRef<'a'>, 'href'> & { to: string; replace?: boolean }) {
  return (
    <a
      {...props}
      href={to}
      onClick={(event) => {
        onClick?.(event);
        const elsewhere = event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
        if (event.defaultPrevented || elsewhere || event.button !== 0) return;
        event.preventDefault();
        navigate(to, { replace });
      }}
    />
  );
}
