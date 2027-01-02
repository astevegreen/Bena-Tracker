import { Link } from '../../app/link.tsx';
import { Module } from '../../app/module.tsx';
import { settingsSections } from '../../settings/registry.ts';
import { SETTINGS_PAGES } from '../../settings/types.ts';
import { Card } from '../../ui/index.ts';
import { ChevronRightIcon } from '../../ui/icons/chevron-right.tsx';
import { defineRoute, type RouteProps } from '../types.ts';

const pages = SETTINGS_PAGES.map((page) => ({
  ...page,
  sections: settingsSections.filter((section) => section.page === page.id),
})).filter((page) => page.sections.length > 0);

function Settings({ rest }: RouteProps) {
  const page = pages.find((p) => p.id === rest);
  if (!page) {
    return (
      <nav aria-label="Settings pages">
        <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
          {pages.map(({ id, title }) => (
            <li key={id}>
              <Link
                to={`/settings/${id}`}
                className="flex min-h-13 items-center gap-3 px-4 py-2 -outline-offset-2 hover:bg-sunken"
              >
                <span className="min-w-0 flex-1">{title}</span>
                <ChevronRightIcon className="shrink-0 text-ink-muted" />
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    );
  }
  return (
    <>
      <p className="text-ink-muted">{page.title}</p>
      {page.sections.map(({ id, title, Component }) => (
        <Module key={id} name={`Settings section ${id}`} title={title}>
          <Card title={title}>
            <Component />
          </Card>
        </Module>
      ))}
    </>
  );
}

export default defineRoute({
  id: 'settings',
  order: 10,
  path: '/settings',
  title: 'Settings',
  Component: Settings,
});
