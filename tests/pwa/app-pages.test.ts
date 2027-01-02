import { expect, test, vi } from 'vitest';
import { appPages } from '../../src/pwa/sw/app-pages.ts';

// Workbox expects a worker's global as soon as it loads.
vi.hoisted(() => vi.stubGlobal('self', globalThis));

test.each([
  ['/', true],
  ['/tab/dining', true],
  ['/settings/household?demo=1', true],
  ['/apiary', true],
  ['/api/calendar/some-token.ics', false],
  ['/__/auth/handler', false],
])('opening %s without a connection shows the app: %s', (address, shown) => {
  const url = new URL(address, 'https://app.example.com');
  const request = { mode: 'navigate' } as Request;
  const route = appPages(() => Promise.resolve(new Response()));
  expect(Boolean(route.match({ url, request, event: {} as never, sameOrigin: true }))).toBe(shown);
});
