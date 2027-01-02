import type { ComponentType } from 'react';
import type { LayoutTab } from '../shared/domain/index.ts';
import type { IconProps } from '../ui/icon.tsx';
import { ForkIcon } from '../ui/icons/fork.tsx';
import { GridIcon } from '../ui/icons/grid.tsx';
import { ShieldIcon } from '../ui/icons/shield.tsx';
import { SunIcon } from '../ui/icons/sun.tsx';
import { TagIcon } from '../ui/icons/tag.tsx';
import { WalletIcon } from '../ui/icons/wallet.tsx';
import { Link } from './link.tsx';
import { tabPath } from './router.ts';

const ICONS: Readonly<Record<string, ComponentType<IconProps>>> = {
  today: SunIcon,
  credits: WalletIcon,
  offers: TagIcon,
  dining: ForkIcon,
  perks: ShieldIcon,
};

/** At the bottom of a phone's screen, and in the header of a wide one. */
export function TabBar({ tabs, current }: { tabs: readonly LayoutTab[]; current: string }) {
  return (
    <nav
      aria-label="Tabs"
      data-tab-bar=""
      className="fixed inset-x-0 bottom-0 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] md:static md:border-0 md:bg-transparent md:pb-0"
    >
      <ul className="mx-auto flex h-(--bottom-bar) max-w-lg items-stretch md:h-14 md:max-w-none">
        {tabs.map(({ id, label }) => {
          const TabIcon = ICONS[id] ?? GridIcon;
          return (
            <li key={id} className="flex min-w-0 flex-1 md:flex-none">
              <Link
                to={tabPath(id)}
                aria-current={id === current ? 'page' : undefined}
                className="flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-1 text-xs text-ink-muted -outline-offset-2 aria-[current]:font-semibold aria-[current]:text-accent-text md:flex-row md:gap-2 md:px-3 md:text-sm md:aria-[current]:shadow-[inset_0_-2px_0_var(--t-accent)]"
              >
                <TabIcon />
                <span className="max-w-full truncate">{label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
