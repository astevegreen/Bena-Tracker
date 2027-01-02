// Signing in with Google, with a fake Firebase behind it: what each answer leads to, and what is left on the device.
import '../ui/helpers.ts';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { App } from '../../src/app/app.tsx';
import google from '../../src/auth/methods/google/index.ts';
import { readMarker, writeMarker, type Marker } from '../../src/auth/methods/google/marker.ts';
import type { Session } from '../../src/auth/types.ts';
import {
  PROJECT,
  answerConfig,
  changeUser,
  fake,
  firebaseError,
  person,
  resetFake,
} from './google-fake.ts';

vi.mock('firebase/app', async () => (await import('./google-fake.ts')).appModule());
vi.mock('firebase/auth', async () => (await import('./google-fake.ts')).authModule());
vi.mock('firebase/firestore', async () => (await import('./google-fake.ts')).firestoreModule());
vi.mock('../../src/data/firestore/store.ts', async () =>
  (await import('./google-fake.ts')).storeModule(),
);
vi.mock('../../src/data/firestore/access.ts', async () =>
  (await import('./google-fake.ts')).accessModule(),
);
vi.mock('../../src/data/firestore/first-use.ts', async () =>
  (await import('./google-fake.ts')).firstUseModule(),
);
vi.mock('../../src/data/firestore/repository.ts', async () =>
  (await import('./google-fake.ts')).repositoryModule(),
);

const CONFIG = { apiKey: 'key-1', projectId: 'example-project', appId: 'app-1' };
const SIGNED_IN: Marker = { state: 'open', config: CONFIG, uid: 'uid-robin' };
const AT_HOME = new URL('https://app.example.com/');

let alert: ReturnType<typeof vi.spyOn>;
let request: ReturnType<typeof answerConfig>;
const media = new Set<string>();
const sessions: Session[] = [];

beforeEach(() => {
  resetFake();
  localStorage.clear();
  sessionStorage.clear();
  media.clear();
  history.replaceState(null, '', '/');
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  alert = vi.spyOn(window, 'alert').mockImplementation(() => undefined);
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: media.has(query),
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  request = answerConfig(() => Response.json(PROJECT));
});
afterEach(async () => {
  await Promise.all(sessions.splice(0).map((session) => session.repository.close()));
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const opened = async (session: Promise<Session | null>) => {
  const got = await session;
  if (!got) throw new Error('no session');
  sessions.push(got);
  return got;
};
const ends = (session: Session) => {
  const ended = vi.fn();
  session.onEnd?.(ended);
  return ended;
};
/** On this device since an earlier visit. */
const signedInBefore = () => {
  writeMarker(SIGNED_IN);
  fake.user = person();
  fake.cached.add('robin@example.com');
};

describe('a tap on the button', () => {
  test('opens the household of someone who is invited', async () => {
    const session = await opened(google.signIn());
    expect(session.kind).toBe('household');
    expect(fake.log).toEqual(['popup', 'opened empty', 'prepared']);
    // Google's pages come from the app's own address, whatever the project says.
    expect(fake.options).toEqual([{ ...CONFIG, authDomain: location.host }]);
    expect(readMarker()).toEqual(SIGNED_IN);
    expect(alert).not.toHaveBeenCalled();
  });

  test('sends their token with what the Worker is asked', async () => {
    const session = await opened(google.signIn());
    request.mockImplementation(() => Promise.resolve(Response.json([])));
    await session.service.captures.list();
    const [, init] = request.mock.calls.at(-1) ?? [];
    expect(init?.headers).toMatchObject({ Authorization: 'Bearer token-robin' });
  });

  test('turns away an address that is not invited, and keeps nothing', async () => {
    fake.google = () => person({ uid: 'uid-sam', email: 'sam@example.com' });
    expect(await google.signIn()).toBeNull();
    expect(alert).toHaveBeenCalledWith(expect.stringContaining('sam@example.com isn’t invited'));
    expect(fake.user).toBeNull();
    expect(fake.cached.size).toBe(0);
    expect(fake.log).not.toContain('prepared');
    expect(readMarker()).toBeNull();
  });

  test.each([
    ['an address that Google has not confirmed', { emailVerified: false }, 'confirmed'],
    ['an account without an address', { email: null }, 'no address'],
  ])('turns away %s before asking for anything', async (_, over, words) => {
    fake.google = () => person(over);
    expect(await google.signIn()).toBeNull();
    expect(alert).toHaveBeenCalledWith(expect.stringContaining(words));
    expect(fake.user).toBeNull();
    expect(fake.log).toEqual(['popup', 'signed out']);
  });

  test.each(['popup-closed-by-user', 'cancelled-popup-request', 'user-cancelled'])(
    'is no error when they change their mind: %s',
    async (reason) => {
      fake.google = () => {
        throw firebaseError(`auth/${reason}`);
      };
      expect(await google.signIn()).toBeNull();
      expect(alert).not.toHaveBeenCalled();
      expect(readMarker()).toBeNull();
    },
  );

  test.each([
    ['says so', () => Response.json({ error: { code: 'not_configured' } }, { status: 501 })],
    ['has no Worker', () => new Response('<!doctype html>')],
    ['gives half of it', () => Response.json({ apiKey: 'key-1' })],
  ])('says that sign-in is not set up when the deployment %s', async (_, answer) => {
    request.mockImplementation(() => Promise.resolve(answer()));
    expect(await google.signIn()).toBeNull();
    expect(alert).toHaveBeenCalledWith(expect.stringContaining('isn’t set up'));
    expect(fake.options).toEqual([]);
  });

  test('fails, and can go on without asking again, when the connection breaks halfway', async () => {
    fake.online = false;
    await expect(google.signIn()).rejects.toThrow('offline');
    expect(fake.user).not.toBeNull();
    expect(readMarker()).toBeNull();
    fake.online = true;
    await opened(google.signIn());
    expect(fake.log.filter((step) => step === 'popup')).toHaveLength(1);
  });

  test('keeps the copy of the same person, and deletes anybody else’s', async () => {
    writeMarker(SIGNED_IN);
    const own = await opened(google.signIn());
    expect(fake.log).toContain('opened');
    await own.repository.close();

    fake.log = [];
    fake.user = null;
    fake.invited.set('jamie@example.com', { householdId: 'household-1', memberId: 'jamie' });
    fake.google = () => person({ uid: 'uid-jamie', email: 'jamie@example.com' });
    await opened(google.signIn());
    expect(fake.log).toContain('opened empty');
  });
});

describe('a window or a page', () => {
  test.each(['(pointer: coarse)', '(display-mode: standalone)'])(
    'goes to Google’s page with %s, and comes back signed in',
    async (query) => {
      media.add(query);
      void google.signIn();
      await vi.waitFor(() => expect(fake.log).toEqual(['redirect']));
      expect(readMarker()).toEqual({ state: 'redirecting', config: CONFIG });

      fake.redirected = person();
      await opened(google.resume(AT_HOME));
      expect(readMarker()).toEqual(SIGNED_IN);
      expect(fake.log).toContain('prepared');
    },
  );

  test('comes back from Google’s page without signing in', async () => {
    writeMarker({ state: 'redirecting', config: CONFIG });
    expect(await google.resume(AT_HOME)).toBeNull();
    expect(readMarker()).toBeNull();
    expect(alert).not.toHaveBeenCalled();
  });

  test('says so too when that page brings back someone who is not invited', async () => {
    writeMarker({ state: 'redirecting', config: CONFIG });
    fake.redirected = person({ email: 'sam@example.com' });
    expect(await google.resume(AT_HOME)).toBeNull();
    expect(alert).toHaveBeenCalledOnce();
    expect(readMarker()).toBeNull();
  });

  test('lets them tap again when the browser kept the page', async () => {
    media.add('(pointer: coarse)');
    const first = google.signIn();
    await vi.waitFor(() => expect(fake.log).toEqual(['redirect']));
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    expect(await first).toBeNull();
    expect(readMarker()).toBeNull();
  });

  test('goes to the page when the window is blocked, but not without storage', async () => {
    fake.google = () => {
      throw firebaseError('auth/popup-blocked');
    };
    void google.signIn();
    await vi.waitFor(() => expect(fake.log).toEqual(['popup', 'redirect']));

    fake.log = [];
    fake.storage = false;
    media.add('(pointer: coarse)');
    await expect(google.signIn()).rejects.toThrow('popup-blocked');
    expect(fake.log).toEqual(['popup']);
  });
});

describe('the next start', () => {
  test('goes on without a connection, without a request and without a word', async () => {
    signedInBefore();
    fake.online = false;
    const session = await opened(google.resume(AT_HOME));
    expect(session.kind).toBe('household');
    expect(request).not.toHaveBeenCalled();
    expect(alert).not.toHaveBeenCalled();
    expect(fake.log).toEqual(['opened']);
  });

  test('asks the server when the device does not know who is invited', async () => {
    signedInBefore();
    fake.cached.clear();
    await opened(google.resume(AT_HOME));
    fake.cached.clear();
    fake.online = false;
    await expect(google.resume(AT_HOME)).rejects.toThrow('offline');
    // Nothing is forgotten for want of a connection.
    expect(readMarker()).toEqual(SIGNED_IN);
    expect(fake.log).not.toContain('cleared');
  });

  test('ends, and deletes the copy, when they are not invited any more', async () => {
    signedInBefore();
    fake.cached.clear();
    fake.invited.clear();
    expect(await google.resume(AT_HOME)).toBeNull();
    expect(fake.log).toEqual(['opened', 'signed out', 'cleared']);
    expect(readMarker()).toBeNull();
  });

  test('keeps the copy for the same person when Google ended the sign-in', async () => {
    signedInBefore();
    fake.user = null;
    expect(await google.resume(AT_HOME)).toBeNull();
    expect(readMarker()).toEqual(SIGNED_IN);
    expect(fake.log).toEqual([]);
  });

  test('finishes a sign-out that was cut short', async () => {
    writeMarker({ state: 'leaving', config: CONFIG });
    fake.user = person();
    expect(await google.resume(AT_HOME)).toBeNull();
    expect(fake.log).toEqual(['signed out', 'opened', 'cleared']);
    expect(readMarker()).toBeNull();
  });
});

describe('the end', () => {
  test('signing out deletes the copy', async () => {
    const session = await opened(google.signIn());
    const ended = ends(session);
    await session.signOut();
    expect(fake.log.slice(-3)).toEqual(['closed', 'cleared', 'signed out']);
    expect(readMarker()).toBeNull();
    // The app leaves by itself after its own sign-out.
    expect(ended).not.toHaveBeenCalled();
  });

  test('signing out asks first when there are entries that were not sent', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const session = await opened(google.signIn());
    fake.unsent = true;
    const stayed = expect(session.signOut()).rejects.toThrow('Stayed signed in');
    await vi.advanceTimersByTimeAsync(4_000);
    await stayed;
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('haven’t been sent'));
    expect(readMarker()).toEqual(SIGNED_IN);
    expect(fake.log).not.toContain('closed');

    confirm.mockReturnValue(true);
    const left = session.signOut();
    await vi.advanceTimersByTimeAsync(4_000);
    await left;
    expect(fake.log).toContain('cleared');
    vi.useRealTimers();
  });

  test('access withdrawn while open ends the session and deletes the copy, once', async () => {
    const session = await opened(google.signIn());
    const ended = ends(session);
    fake.withdrawn?.();
    await vi.waitFor(() => expect(ended).toHaveBeenCalledOnce());
    expect(fake.log).toEqual(expect.arrayContaining(['closed', 'cleared', 'signed out']));
    expect(readMarker()).toBeNull();
    // Someone who listens late hears it too.
    const late = ends(session);
    await vi.waitFor(() => expect(late).toHaveBeenCalledOnce());
  });

  test('a sign-out in one tab ends the others, which delete nothing', async () => {
    const session = await opened(google.signIn());
    const ended = ends(session);
    const other = new BroadcastChannel('bena:google');
    other.postMessage('leave');
    await vi.waitFor(() => expect(ended).toHaveBeenCalledOnce());
    expect(fake.log).toContain('closed');
    expect(fake.log).not.toContain('cleared');
    expect(fake.log).not.toContain('signed out');
    other.close();
  });

  test.each([
    ['nobody', null],
    ['someone else', person({ uid: 'uid-jamie' })],
  ])('ends when the browser suddenly has %s signed in', async (_, now) => {
    const session = await opened(google.signIn());
    const ended = ends(session);
    changeUser(now);
    await vi.waitFor(() => expect(ended).toHaveBeenCalledOnce());
    expect(fake.log).not.toContain('cleared');
  });
});

describe('in the app', () => {
  const button = (name: string) => screen.findByRole('button', { name });

  test('from the button to the household, and out again when access is withdrawn', async () => {
    render(<App methods={[google]} />);
    const signIn = await button('Sign in with Google');
    act(() => void fireEvent.click(signIn));
    await waitFor(() => expect(screen.queryByText('Sign in with Google')).toBeNull());
    await waitFor(() => expect(screen.getByRole('navigation')).toBeDefined());
    act(() => fake.withdrawn?.());
    await button('Sign in with Google');
  });
});
