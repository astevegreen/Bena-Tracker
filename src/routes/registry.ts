import { collect } from '../registry/collect.ts';
import type { RouteDefinition } from './types.ts';

export const routes = collect(
  'route',
  import.meta.glob<RouteDefinition>('./*/index.tsx', { eager: true, import: 'default' }),
);

/** The route with the longest path that `pathname` is, or is below. */
export function matchRoute(
  pathname: string,
  available: readonly RouteDefinition[] = routes,
): { route: RouteDefinition; rest: string } | null {
  const [route] = available
    .filter((r) => pathname === r.path || pathname.startsWith(`${r.path}/`))
    .toSorted((a, b) => b.path.length - a.path.length);
  return route ? { route, rest: pathname.slice(route.path.length + 1) } : null;
}
