import '../../ui/helpers.ts';
import { act, fireEvent, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { SessionProvider } from '../../../src/data/session-context.tsx';
import { ServiceError, type AiStatus, type DiningAnswer } from '../../../src/shared/api/index.ts';
import { ToastProvider } from '../../../src/ui/index.ts';
import widget from '../../../src/widgets/dining_directory/index.tsx';
import { freezeToday, testCatalog, testSession } from '../../app/session.tsx';
import { aiService, later, ON } from '../../data/ai-service.ts';

beforeEach(() => {
  freezeToday();
});
afterEach(() => {
  vi.useRealTimers();
});

const SUGGESTIONS =
  '<style>.chip{color:#111}</style><div class="chip"><a href="https://www.google.com/search?q=noodles">noodles</a></div>';
const answer = (results: DiningAnswer['results']): DiningAnswer => ({
  results,
  attributionHtml: SUGGESTIONS,
});
const NOODLES = {
  name: 'Noodle Hall',
  summary: 'Hand-pulled.',
  url: 'https://noodles.example.com/',
};

const OPEN = 'Explore ideas with AI';
const SEARCH = 'Search with AI';

const tap = (name: string) =>
  act(async () => {
    fireEvent.click(screen.getByRole('button', { name }));
  });
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const frame = () => screen.queryByTitle('Google Search suggestions');

async function open(
  discoverDining: () => Promise<DiningAnswer> = () => Promise.resolve(answer([NOODLES])),
  status: AiStatus = ON,
) {
  const { service, ai } = aiService(status, { discoverDining });
  const session = testSession(undefined, { service });
  const put = vi.spyOn(session.repository.diningSearches, 'put');
  const view = render(
    <ToastProvider>
      <SessionProvider value={{ session, catalog: testCatalog, signOut: session.signOut }}>
        <widget.Component />
      </SessionProvider>
    </ToastProvider>,
  );
  await act(async () => undefined);
  return { ai, put, view };
}

test('without the dining key there is no trace of it, even when the other AI is on', async () => {
  await open(undefined, { enabled: true, dining: false });
  expect(screen.getByRole('button', { name: 'Add spot' })).toBeDefined();
  expect(screen.queryByRole('button', { name: OPEN })).toBeNull();
  expect(document.body.textContent).not.toMatch(/\bAI\b/);
});

test('it asks only on request, shows the ideas with Google’s suggestions, and saves nothing', async () => {
  const { ai, put, view } = await open();
  expect(screen.queryByRole('button', { name: SEARCH })).toBeNull();
  await tap(OPEN);
  expect(screen.getByText(/goes to Google\. Leave out anything private/)).toBeDefined();
  expect(screen.getByLabelText<HTMLInputElement>('City to search').value).toBe('Springfield');
  type('City to search', ' Chicago ');
  type('Booking programme', 'Resy');
  type('What you’d like (optional)', 'noodles');
  expect(ai.discoverDining).not.toHaveBeenCalled();
  const button = screen.getByRole('button', { name: SEARCH });
  button.focus();
  await tap(SEARCH);
  expect(ai.discoverDining.mock.calls).toEqual([
    [{ city: 'Chicago', program: 'Resy', wish: 'noodles' }],
  ]);

  expect(screen.getByText('1 idea for Chicago')).toBeDefined();
  expect(screen.getByRole('heading', { name: 'Noodle Hall' })).toBeDefined();
  const link = screen.getByRole('link', { name: 'Open the link for Noodle Hall' });
  expect(link.getAttribute('href')).toBe(NOODLES.url);
  expect(link.getAttribute('rel')).toBe('noreferrer');
  expect(document.activeElement).toBe(button);

  // Unchanged, in a frame that can run nothing and is not of this origin.
  expect(frame()?.getAttribute('srcdoc')).toContain(`<body style="margin:0">${SUGGESTIONS}</body>`);
  expect(frame()?.getAttribute('sandbox')).toBe('allow-popups allow-popups-to-escape-sandbox');
  // Right below the ideas.
  expect(screen.getByRole('list', { name: 'Ideas from AI' }).nextElementSibling).toBe(frame());

  expect(put).not.toHaveBeenCalled();
  expect(screen.getAllByRole('button', { name: /add/i })).toHaveLength(1);
  await tap('Add spot');
  expect(screen.getByLabelText<HTMLInputElement>('Restaurant').value).toBe('');
  expect(screen.getByLabelText<HTMLInputElement>('City', { selector: 'dialog *' }).value).toBe(
    'Springfield',
  );
  view.unmount();
  expect(put).not.toHaveBeenCalled();
});

test('axe finds nothing in the open form with ideas', async () => {
  await open();
  await tap(OPEN);
  await tap(SEARCH);
  const { violations } = await axe.run(document.body, {
    iframes: false,
    rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
  });
  expect(violations).toEqual([]);
});

test('hostile text is text, and only a web address becomes a link', async () => {
  const name = '<img src=x onerror=alert(1)>';
  const { view } = await open(() =>
    Promise.resolve(
      answer([
        { name, summary: '<script>alert(1)</script> [tap](javascript:alert(1))' },
        { name: 'Two', summary: '', url: 'javascript:alert(1)' },
        { name: 'Three', summary: '', url: 'http://plain.example.com/' },
      ]),
    ),
  );
  await tap(OPEN);
  await tap(SEARCH);
  expect(screen.getByRole('heading', { name })).toBeDefined();
  expect(view.container.querySelector('img, script')).toBeNull();
  expect(screen.queryByRole('link', { name: /Open the link for (Two|Three)/ })).toBeNull();
});

test('a city is needed, and the field takes the focus', async () => {
  const { ai } = await open();
  await tap(OPEN);
  for (const [value, words] of [
    [' ', 'Enter a city.'],
    ['x'.repeat(81), 'Enter only the city.'],
  ] as const) {
    type('City to search', value);
    await tap(SEARCH);
    expect(screen.getByText(words)).toBeDefined();
    expect(document.activeElement).toBe(screen.getByLabelText('City to search'));
  }
  expect(ai.discoverDining).not.toHaveBeenCalled();
});

test('a second tap while it searches asks nothing more', async () => {
  const slow = later<DiningAnswer>();
  const { ai } = await open(() => slow.promise);
  await tap(OPEN);
  await tap(SEARCH);
  expect(screen.getByText(/Searching/)).toBeDefined();
  await tap(SEARCH);
  expect(ai.discoverDining).toHaveBeenCalledTimes(1);
  // Typing meanwhile doesn't rename the question.
  type('City to search', 'Denver');
  await act(async () => slow.resolve(answer([])));
  expect(screen.getByText('0 ideas for Springfield')).toBeDefined();
  expect(frame()).not.toBeNull();
});

test.each([
  ['limit_reached', /used up/],
  ['offline', /no connection/],
  ['unavailable', /no answer/],
] as const)('%s is said once, and the rest of the screen stays', async (code, words) => {
  const { ai } = await open(() => Promise.reject(new ServiceError(code, 'x')));
  await tap(OPEN);
  await tap(SEARCH);
  expect(screen.getAllByText(words)).toHaveLength(1);
  expect(frame()).toBeNull();
  expect(screen.getByRole('link', { name: /Google Maps/ })).toBeDefined();
  expect(ai.discoverDining).toHaveBeenCalledTimes(1);
});
