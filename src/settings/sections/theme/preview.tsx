import { useLayoutEffect, useRef } from 'react';
import { applyTheme } from '../../../theming/apply.ts';
import type { ThemeDefinition } from '../../../theming/tokens.ts';

/** A small picture of the app in one theme's colours. Decoration: the radio beside it carries the name. */
export function Preview({ theme }: { theme: ThemeDefinition }) {
  const box = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (box.current) applyTheme(theme, box.current);
  }, [theme]);

  return (
    <span
      ref={box}
      aria-hidden="true"
      className="block rounded-lg border border-line bg-canvas p-2 text-ink select-none"
    >
      <span className="grid gap-1.5 rounded-md border border-line bg-surface p-2">
        <span className="flex items-center justify-between gap-2 text-sm">
          <span className="font-semibold">Aa</span>
          <span className="text-ink-muted">Aa</span>
          <span className="text-accent-text">Aa</span>
        </span>
        <span className="block h-1.5 overflow-hidden rounded-full bg-sunken">
          <span className="block w-3/5 border-t-[6px] border-accent" />
        </span>
        <span className="flex gap-1.5">
          <span className="h-3 w-8 rounded-full bg-accent" />
          <span className="h-3 w-5 rounded-full bg-positive-soft" />
          <span className="h-3 w-5 rounded-full bg-notice-soft" />
        </span>
      </span>
    </span>
  );
}
