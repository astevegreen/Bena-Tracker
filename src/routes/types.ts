import type { ComponentType } from 'react';
import type { RegistryItem } from '../registry/collect.ts';

export interface RouteProps {
  /** What follows the route's path: `household` for `/settings/household`, or an empty string. */
  rest: string;
}

/**
 * A screen outside the tabs, in `src/routes/<id>/index.tsx` as the default export. It is shown only when someone is
 * signed in; until then its address is kept, and it opens right after.
 */
export interface RouteDefinition extends RegistryItem {
  /** Starts with a slash. It also gets every address below it. */
  path: string;
  /** The heading above it. */
  title: string;
  Component: ComponentType<RouteProps>;
}

export const defineRoute = (route: RouteDefinition): RouteDefinition => route;
