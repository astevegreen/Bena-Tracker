import '../../../ui/helpers.ts';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createDemoService } from '../../../../src/data/demo/service.ts';
import type { CaptureTokenService } from '../../../../src/data/service.ts';
import { ServiceError, type CaptureToken } from '../../../../src/shared/api/index.ts';
import { catalogMock, freezeToday, openApp, testSession } from '../../../app/session.tsx';
import {
  capture,
  expectNoAxeViolations,
  offline,
  sheet,
  tap,
  type,
} from '../../../mounts/capture_inbox/inbox.tsx';
import { IN_TOAST } from '../../../ui/in-toast.ts';

vi.mock('../../../../src/catalog/index.ts', () => catalogMock());

beforeEach(() => {
  freezeToday();
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const NAME = 'Name for a new token';
const LIMITS = 'A name has up to 60 characters, and you can have 10 tokens.';

function session(
  over: Partial<CaptureTokenService> = {},
  kind: 'demo' | 'household' = 'household',
  captures = [capture({ id: 'cap-1' })],
) {
  const demo = createDemoService({ captures });
  const captureTokens = { ...demo.captureTokens, ...over };
  return testSession(undefined, { kind, service: { ...demo, captureTokens } });
}

const open = async (current = session()) => {
  openApp('/settings/capture', current);
  await screen.findByRole('heading', { level: 2, name: 'Phone capture' });
};
const ready = () => screen.findByRole('textbox', { name: NAME });

const tokens = (count: number): CaptureToken[] =>
  Array.from({ length: count }, (_, i) => ({
    id: `t${i}`,
    label: `Phone ${i}`,
    createdOn: '2030-03-01',
  }));

test('says where to send, states both limits, and points to the help', async () => {
  await open();
  await ready();
  expect(screen.getByText(LIMITS)).toBeDefined();
  expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Address to send to' }).value).toBe(
    `${location.origin}/api/capture`,
  );
  expect(screen.getByText(/The question mark above has the steps/)).toBeDefined();
  expect(screen.getByText('You have no token yet.')).toBeDefined();
  await expectNoAxeViolations();
});

test('a new token is shown once, and copied', async () => {
  const writeText = vi.fn(() => Promise.resolve());
  vi.stubGlobal('navigator', Object.assign(navigator, { clipboard: { writeText } }));
  await open();
  await ready();
  await type(NAME, '  My   phone ');
  await tap('Make token');

  const secret = screen.getByRole<HTMLInputElement>('textbox', { name: 'New token' });
  expect(secret.value).toBe('demo-not-a-real-token-1');
  expect(document.activeElement).toBe(secret);
  expect(screen.getByText('My phone')).toBeDefined();
  expect(screen.getByText('Made Mar 15, 2030 · not used yet')).toBeDefined();
  await tap('Copy new token');
  expect(writeText).toHaveBeenCalledWith('demo-not-a-real-token-1');
  await expectNoAxeViolations();

  await tap('Done, I have copied it');
  expect(screen.queryByRole('textbox', { name: 'New token' })).toBeNull();
  expect(document.body.textContent).not.toContain('demo-not-a-real-token-1');
});

test('a token that can’t be copied is selected instead', async () => {
  const writeText = vi.fn(() => Promise.reject(new Error('denied')));
  vi.stubGlobal('navigator', Object.assign(navigator, { clipboard: { writeText } }));
  await open();
  await ready();
  await type(NAME, 'My phone');
  await tap('Make token');
  await tap('Copy new token');
  expect(
    screen.getByText('It couldn’t be copied. Select it and copy it yourself.', IN_TOAST),
  ).toBeDefined();
});

test.each([
  ['', 'Enter a name, such as the phone’s.'],
  ['x'.repeat(61), 'Use 60 characters or fewer.'],
])('the name %j is refused before it is sent', async (name, message) => {
  const create = vi.fn();
  await open(session({ create }));
  await ready();
  await type(NAME, name);
  await tap('Make token');
  expect(screen.getByText(message)).toBeDefined();
  expect(document.activeElement).toBe(screen.getByRole('textbox', { name: NAME }));
  expect(create).not.toHaveBeenCalled();
});

test('with all ten tokens there is no form, and the limits are still said', async () => {
  await open(session({ list: () => Promise.resolve(tokens(10)) }));
  await screen.findByText(/You have 10 tokens, the most there can be/);
  expect(screen.queryByRole('textbox', { name: NAME })).toBeNull();
  expect(document.body.textContent).toContain(LIMITS);
});

test('the server’s limit and a lost connection are said at the field', async () => {
  const create = vi
    .fn()
    .mockRejectedValueOnce(new ServiceError('limit_reached', 'Too many.'))
    .mockImplementationOnce(offline);
  await open(session({ create }));
  await ready();
  await type(NAME, 'Phone');
  await tap('Make token');
  expect(screen.getByText('You have 10 tokens already. Revoke one first.')).toBeDefined();
  await tap('Make token');
  expect(screen.getByText(/Making a token needs a connection/)).toBeDefined();
});

test('revoking asks first', async () => {
  const revoke = vi.fn(() => Promise.resolve());
  await open(session({ list: () => Promise.resolve(tokens(1)), revoke }));
  await screen.findByText('Phone 0');
  await tap('Revoke Phone 0');
  expect(sheet().getByText(/can’t send purchases any more/)).toBeDefined();
  expect(document.activeElement?.textContent).toBe('Keep it');
  await expectNoAxeViolations();
  await tap('Keep it');
  expect(revoke).not.toHaveBeenCalled();

  await tap('Revoke Phone 0');
  await tap('Revoke');
  expect(revoke).toHaveBeenCalledWith('t0');
  expect(screen.queryByText('Phone 0')).toBeNull();
  await waitFor(() => expect(document.activeElement?.textContent).toBe('Your tokens'));
});

test('a token that can’t be revoked stays', async () => {
  await open(session({ list: () => Promise.resolve(tokens(1)), revoke: offline }));
  await screen.findByText('Phone 0');
  await tap('Revoke Phone 0');
  await tap('Revoke');
  expect(screen.getByText(/Revoking a token needs a connection/, IN_TOAST)).toBeDefined();
  expect(screen.getByRole('dialog')).toBeDefined();
});

test('the inbox opens from here', async () => {
  await open();
  await tap(/^Open the inbox/);
  expect(await screen.findByRole('dialog')).toBeDefined();
  await screen.findByText('Corner Market');
  await act(async () => {
    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
  });
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('the demo says its tokens are made up', async () => {
  await open(session({}, 'demo'));
  await ready();
  expect(screen.getByText(/This is the demo/)).toBeDefined();
  expect(screen.queryByRole('textbox', { name: 'Address to send to' })).toBeNull();
});

test('without a configured server it explains', async () => {
  const list = () => Promise.reject(new ServiceError('not_configured', 'No database.'));
  await open(session({ list }));
  await screen.findByText(/Quick capture isn’t set up on this copy of the app/);
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  expect(screen.queryByRole('textbox', { name: NAME })).toBeNull();
});

test('without a connection it says so and tries again', async () => {
  const list = vi.fn(() => Promise.resolve(tokens(1))).mockImplementationOnce(offline);
  await open(session({ list }));
  await screen.findByText(/The list of tokens needs a connection/);
  await tap('Try again');
  await screen.findByText('Phone 0');
});

test('the question mark opens short steps for the phone at hand, and for the other', async () => {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Linux; Android 16)');
  await open();
  await ready();
  await tap('Help: Phone capture');

  expect(sheet().getByText('MacroDroid')).toBeDefined();
  // The title on a line of its own, as the server reads it.
  const body = sheet().getByRole<HTMLTextAreaElement>('textbox', {
    name: 'Content to paste',
  }).value;
  expect(body).toBe('{not_title}\n{notification}');
  // Without a clipboard, both lines are selected.
  const writeText = vi.fn(() => Promise.reject(new Error('denied')));
  vi.stubGlobal('navigator', Object.assign(navigator, { clipboard: { writeText } }));
  await tap('Copy content to paste');
  const box = sheet().getByRole<HTMLTextAreaElement>('textbox', { name: 'Content to paste' });
  expect([box.selectionStart, box.selectionEnd]).toEqual([0, body.length]);
  expect(
    sheet()
      .getByRole('link', { name: /Full guide/ })
      .getAttribute('href'),
  ).toContain('docs/phone-capture.md');
  expect(sheet().getByRole('textbox', { name: 'Address to send to' })).toBeDefined();
  await expectNoAxeViolations();

  await tap('iPhone');
  expect(sheet().queryByText('MacroDroid')).toBeNull();
  expect(sheet().getByText('Shortcuts')).toBeDefined();
  await tap('Close');
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('an iPhone sees its own steps first', async () => {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (iPhone)');
  await open();
  await tap('Help: Phone capture');
  expect(sheet().getByText('Shortcuts')).toBeDefined();
});

test('the calendar has help too', async () => {
  openApp('/settings/notifications', session());
  await screen.findByRole('heading', { level: 2, name: 'Calendar' });
  await tap('Help: Calendar');
  expect(sheet().getByText(/Send Google Calendar link/)).toBeDefined();
  await expectNoAxeViolations();
});
