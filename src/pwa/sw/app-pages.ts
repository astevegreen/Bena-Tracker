import { NavigationRoute } from 'workbox-routing';

/** Every address a person can open is the same page, except the Worker's own. */
export const appPages = (page: ConstructorParameters<typeof NavigationRoute>[0]): NavigationRoute =>
  new NavigationRoute(page, { denylist: [/^\/api\//, /^\/__\//] });
