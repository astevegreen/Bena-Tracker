import { useEffect, useRef, type ReactNode } from 'react';
import { usePreferences } from '../data/hooks.ts';
import { matchRoute } from '../routes/registry.ts';
import type { RouteDefinition } from '../routes/types.ts';
import { DEFAULT_LAYOUT, type LayoutTab } from '../shared/domain/index.ts';
import { setPageTheme } from '../theming/apply.ts';
import { Button, Card, EmptyState, IconButton, Skeleton } from '../ui/index.ts';
import { ChevronLeftIcon } from '../ui/icons/chevron-left.tsx';
import { GearIcon } from '../ui/icons/gear.tsx';
import { widgetsOnTab } from '../widgets/registry.ts';
import { Contain } from './contain.tsx';
import { Link } from './link.tsx';
import { MountSlot } from './mount-slot.tsx';
import { goBack, tabIdOf, useAddress } from './router.ts';
import { TabBar } from './tab-bar.tsx';

const failure = (title: string) => (retry: () => void) => (
  <Card>
    <EmptyState title={title} action={<Button onClick={retry}>Try again</Button>}>
      The rest of the app still works.
    </EmptyState>
  </Card>
);

const placeholder = (
  <Card>
    <Skeleton />
  </Card>
);

/** The signed-in app: the header, the tabs, and the tab or route that the address names. */
export function Shell() {
  const { pathname } = useAddress();
  const { value: preferences, status } = usePreferences();
  const themeId = preferences?.themeId;

  useEffect(() => {
    if (status === 'ready') setPageTheme(themeId);
  }, [status, themeId]);

  const saved = preferences?.layout;
  const layout = saved && saved.tabs.length > 0 ? saved : DEFAULT_LAYOUT;
  const match = matchRoute(pathname);
  // An address that names nothing opens the first tab.
  const tab = layout.tabs.find((t) => t.id === tabIdOf(pathname)) ?? layout.tabs[0];

  if (match) return <RouteScreen {...match} />;
  if (!tab) return null;
  return (
    <Screen
      title={tab.label}
      tabId={tab.id}
      action={
        <Link
          to="/settings"
          aria-label="Settings"
          className="inline-flex size-11 items-center justify-center rounded-full text-ink-muted hover:bg-sunken hover:text-ink"
        >
          <GearIcon />
        </Link>
      }
      tabs={<TabBar tabs={layout.tabs} current={tab.id} />}
    >
      {/* The layout decides which widgets, so wait for it rather than show the default ones first. */}
      {status === 'loading' ? placeholder : <Widgets tab={tab} layoutTabs={layout.tabs} />}
    </Screen>
  );
}

function Widgets({ tab, layoutTabs }: { tab: LayoutTab; layoutTabs: LayoutTab[] }) {
  const shown = widgetsOnTab({ tabs: layoutTabs }, tab.id);
  if (shown.length === 0) {
    return <EmptyState title={`Nothing in ${tab.label} yet`} />;
  }
  return (
    <div className="grid items-start gap-3 lg:grid-cols-2">
      {shown.map(({ id, title, wide, Component }) => (
        <div key={id} data-widget={id} className={wide ? 'min-w-0 lg:col-span-2' : 'min-w-0'}>
          <Contain
            name={`Widget ${id}`}
            loading={placeholder}
            failed={failure(`${title} can’t be shown`)}
          >
            <Component />
          </Contain>
        </div>
      ))}
    </div>
  );
}

function RouteScreen({ route, rest }: { route: RouteDefinition; rest: string }) {
  const parent = rest === '' ? '/' : `${route.path}/${rest}`.replace(/\/[^/]*$/, '');
  return (
    <Screen
      title={route.title}
      tabId={null}
      back={
        <IconButton label="Back" onClick={() => goBack(parent)}>
          <ChevronLeftIcon />
        </IconButton>
      }
    >
      <Contain
        key={route.id}
        name={`Route ${route.id}`}
        loading={placeholder}
        failed={failure(`${route.title} can’t be shown`)}
      >
        <route.Component rest={rest} />
      </Contain>
    </Screen>
  );
}

function Screen({
  title,
  tabId,
  back,
  action,
  tabs,
  children,
}: {
  title: string;
  tabId: string | null;
  back?: ReactNode;
  action?: ReactNode;
  tabs?: ReactNode;
  children: ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    // The link that led here may be gone with the old screen: then the new one starts at its heading.
    if (document.activeElement === document.body) heading.current?.focus({ preventScroll: true });
  }, [title]);

  return (
    <>
      <title>{`${title} · Bena-Tracker`}</title>
      <header className="sticky top-0 z-10 border-b border-line bg-canvas pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex min-h-14 w-full max-w-5xl items-center gap-2 px-4">
          {back ? <div className="-ml-3">{back}</div> : null}
          <h1
            ref={heading}
            tabIndex={-1}
            className="min-w-0 flex-1 truncate text-xl font-semibold outline-none"
          >
            {title}
          </h1>
          {tabs}
          {action ? <div className="-mr-2.5">{action}</div> : null}
        </div>
      </header>
      <main className="mx-auto flex w-full max-w-5xl flex-col gap-3 px-4 pt-3 pb-[calc(var(--bottom-bar,0px)+env(safe-area-inset-bottom)+1.5rem)]">
        <MountSlot slot="content-top" tabId={tabId} />
        {children}
      </main>
    </>
  );
}
