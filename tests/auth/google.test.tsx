// Signing in with Google, with a fake Firebase behind it: what each answer leads to, and what is left on the device.
import '../ui/helpers.ts';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { App } from '../../src/app/app.tsx';
import google from '../../src/auth/methods/google/index.ts';
import {
  readMarker,
  readRedirect,
  writeMarker,
  writeRedirect,
  type Marker,
} from '../../src/auth/methods/google/marker.ts';
import { onNobodySignedIn, SessionNotice, type Session } from '../../src/auth/types.ts';
import {
  PROJECT,
  answerConfig,
  changeUser,
  fake,
  fakeLocks,
  firebaseError,
  person,
  resetFake,
} from './google-fake.ts';

vi.mock('firebase/app', async () => (await import('./google-fake.ts')).appModule());
vi.mock('firebase/auth', async () => (await import('./google-fake.ts')).authModule());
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
const SIGNED_IN: Marker = { config: CONFIG, uid: 'uid-robin' };
/** Someone left, and their copy may still be there. */
const STALE: Marker = { config: CONFIG, stale: true };
const AT_HOME = new URL('https://app.example.com/');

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
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: media.has(query),
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  request = answerConfig(() => Response.json(PROJECT));
  Object.defineProperty(navigator, 'locks', { value: fakeLocks(), configurable: true });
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
/** That it ends with these words for the person. They name nobody, since they can end up in a log. */
const tells = async (attempt: Promise<unknown>, words: string) => {
  const error = await attempt.then(
    () => null,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(SessionNotice);
  expect(String(error)).toContain(words);
  expect(String(error)).not.toContain('@');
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
    expect(fake.log).toEqual(['popup', 'prepared', 'opened empty']);
    // Google's pages come from the app's own address, whatever the project says.
    expect(fake.options).toEqual([{ ...CONFIG, authDomain: location.host }]);
    expect(readMarker()).toEqual(SIGNED_IN);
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
    await tells(google.signIn(), 'isn’t invited');
    expect(fake.user).toBeNull();
    expect(fake.cached.size).toBe(0);
    expect(fake.log).not.toContain('prepared');
    expect(readMarker()).toBeNull();
  });

  test.each([
    ['an address that Google has not confirmed', { emailVerified: false }],
    ['an account without an address', { email: null }],
  ])('turns away %s before asking for anything', async (_, over) => {
    fake.google = () => person(over);
    await tells(google.signIn(), 'hasn’t confirmed');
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
      expect(readMarker()).toBeNull();
    },
  );

  test.each([
    ['says so', () => Response.json({ error: { code: 'not_configured' } }, { status: 501 })],
    ['has no Worker', () => new Response('<!doctype html>')],
    ['gives half of it', () => Response.json({ apiKey: 'key-1' })],
  ])('says that sign-in is not set up when the deployment %s', async (_, answer) => {
    request.mockImplementation(() => Promise.resolve(answer()));
    await tells(google.signIn(), 'isn’t set up');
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

describe('what is on the device already', () => {
  const notInvited = () => person({ uid: 'uid-sam', email: 'sam@example.com' });

  test('stays for its owner when an account that is not invited tries', async () => {
    signedInBefore();
    fake.user = null;
    fake.google = notInvited;
    await tells(google.signIn(), 'isn’t invited');
    expect(fake.log).toEqual(['popup', 'signed out']);
    expect(readMarker()).toEqual(SIGNED_IN);
    expect(fake.cached.size).toBe(1);
  });

  test('stays when the connection breaks before the server has answered', async () => {
    signedInBefore();
    fake.user = null;
    fake.google = notInvited;
    fake.online = false;
    await expect(google.signIn()).rejects.toThrow('offline');
    expect(readMarker()).toEqual(SIGNED_IN);
    expect(fake.cached.size).toBe(1);
  });

  test('goes when its owner is not invited any more', async () => {
    writeMarker(SIGNED_IN);
    fake.invited.clear();
    await tells(google.signIn(), 'isn’t invited');
    expect(fake.log).toEqual(['popup', 'signed out', 'opened', 'cleared']);
    expect(readMarker()).toBeNull();
  });

  test('is not touched by a tab that starts while another signs in', async () => {
    writeMarker(STALE);
    let answer: () => void = () => undefined;
    fake.slow = new Promise((resolve) => {
      answer = resolve;
    });
    const signingIn = google.signIn();
    await vi.waitFor(() => expect(fake.user).not.toBeNull());
    expect(await google.resume(AT_HOME)).toBeNull();
    expect(fake.user).not.toBeNull();
    answer();
    const ended = ends(await opened(signingIn));
    expect(readMarker()).toEqual(SIGNED_IN);
    expect(ended).not.toHaveBeenCalled();
  });

  test('is not used by a tab of the same person while the first one deletes it', async () => {
    let cleared: (value: boolean) => void = () => undefined;
    fake.clears = new Promise((resolve) => {
      cleared = resolve;
    });
    const signingIn = google.signIn();
    await vi.waitFor(() => expect(readMarker()).toEqual({ ...SIGNED_IN, stale: true }));
    await opened(google.resume(AT_HOME));
    expect(fake.log).toEqual(['popup', 'prepared', 'opened in memory']);
    cleared(true);
    await opened(signingIn);
    expect(readMarker()).toEqual(SIGNED_IN);
  });

  test('does not make a sign-out that was cut short go on as a sign-in', async () => {
    writeMarker(STALE);
    fake.user = person();
    await opened(google.signIn());
    expect(fake.log.slice(0, 2)).toEqual(['signed out', 'popup']);
  });
});

describe('a window or a page', () => {
  test.each(['(pointer: coarse)', '(display-mode: standalone)'])(
    'goes to Google’s page with %s, and comes back signed in',
    async (query) => {
      media.add(query);
      void google.signIn();
      await vi.waitFor(() => expect(fake.log).toEqual(['redirect']));
      expect(readRedirect()).toEqual(CONFIG);
      expect(readMarker()).toBeNull();

      fake.redirected = person();
      await opened(google.resume(AT_HOME));
      expect(readMarker()).toEqual(SIGNED_IN);
      expect(readRedirect()).toBeNull();
      expect(fake.log).toContain('prepared');
    },
  );

  test('comes back from Google’s page without signing in', async () => {
    writeRedirect(CONFIG);
    expect(await google.resume(AT_HOME)).toBeNull();
    expect(readRedirect()).toBeNull();
  });

  test('does not lose sight of a copy to delete on the way', async () => {
    media.add('(pointer: coarse)');
    fake.clears = false;
    writeMarker(STALE);
    void google.signIn();
    await vi.waitFor(() => expect(fake.log).toEqual(['redirect']));
    expect(await google.resume(AT_HOME)).toBeNull();
    expect(readMarker()).toEqual(STALE);
  });

  test('deletes an old copy also when it comes back without signing in', async () => {
    writeMarker(STALE);
    writeRedirect(CONFIG);
    expect(await google.resume(AT_HOME)).toBeNull();
    expect(readMarker()).toBeNull();
  });

  test('leaves the answer to the tab that asked', async () => {
    media.add('(pointer: coarse)');
    void google.signIn();
    await vi.waitFor(() => expect(fake.log).toEqual(['redirect']));
    fake.redirected = person();
    // Another tab has its own session storage.
    const asked = sessionStorage.getItem('bena:google:redirect') ?? '';
    sessionStorage.clear();
    expect(await google.resume(AT_HOME)).toBeNull();
    expect(fake.user).toBeNull();
    sessionStorage.setItem('bena:google:redirect', asked);
    await opened(google.resume(AT_HOME));
  });

  test('forgets that it asked when Google’s page can’t be reached', async () => {
    media.add('(pointer: coarse)');
    fake.unreachable = true;
    await expect(google.signIn()).rejects.toThrow('network-request-failed');
    expect(readRedirect()).toBeNull();
  });

  test('says so too when that page brings back someone who is not invited', async () => {
    writeRedirect(CONFIG);
    fake.redirected = person({ email: 'sam@example.com' });
    await tells(google.resume(AT_HOME), 'isn’t invited');
    expect(readMarker()).toBeNull();
  });

  test('says that it didn’t work when the connection breaks after that page', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    writeRedirect(CONFIG);
    fake.redirected = person();
    fake.online = false;
    await tells(google.resume(AT_HOME), 'didn’t work');
    expect(error).toHaveBeenCalledOnce();
  });

  test('lets them tap again when the browser kept the page', async () => {
    media.add('(pointer: coarse)');
    const first = google.signIn();
    await vi.waitFor(() => expect(fake.log).toEqual(['redirect']));
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    expect(await first).toBeNull();
    expect(readRedirect()).toBeNull();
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
    await tells(google.resume(AT_HOME), 'isn’t invited');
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
    writeMarker(STALE);
    fake.user = person();
    expect(await google.resume(AT_HOME)).toBeNull();
    expect(fake.log).toEqual(['signed out', 'opened', 'cleared']);
    expect(readMarker()).toBeNull();
  });
});

describe('a copy that can’t be deleted', () => {
  test('stays marked after a sign-out, until a later start deletes it', async () => {
    const session = await opened(google.signIn());
    fake.clears = false;
    await session.signOut();
    expect(readMarker()).toEqual(STALE);
    expect(await google.resume(AT_HOME)).toBeNull();
    expect(readMarker()).toEqual(STALE);
    fake.clears = true;
    expect(await google.resume(AT_HOME)).toBeNull();
    expect(readMarker()).toBeNull();
    expect(fake.cached.size).toBe(0);
  });

  test('never opens for the next person, who deletes it as soon as that works', async () => {
    signedInBefore();
    fake.clears = false;
    fake.user = null;
    fake.invited.set('jamie@example.com', { householdId: 'household-1', memberId: 'jamie' });
    const jamie = person({ uid: 'uid-jamie', email: 'jamie@example.com' });
    fake.google = () => jamie;
    await opened(google.signIn());
    expect(fake.log).toContain('opened empty');
    expect(readMarker()).toEqual({ config: CONFIG, uid: 'uid-jamie', stale: true });

    for (const clears of [false, true]) {
      fake.clears = clears;
      fake.log = [];
      await opened(google.resume(AT_HOME));
      expect(fake.log).toEqual(['opened empty']);
    }
    expect(readMarker()).toEqual({ config: CONFIG, uid: 'uid-jamie' });
    await opened(google.resume(AT_HOME));
    expect(fake.log).toEqual(['opened empty', 'opened']);
  });

  test('goes at a later start also when Google has ended the next person’s sign-in', async () => {
    writeMarker({ ...SIGNED_IN, stale: true });
    fake.cached.add('jamie@example.com');
    expect(await google.resume(AT_HOME)).toBeNull();
    expect(fake.cached.size).toBe(0);
    expect(readMarker()).toEqual(SIGNED_IN);
  });

  test('does not take the mark of someone who signed in from another tab meanwhile', async () => {
    const session = await opened(google.signIn());
    let cleared: (value: boolean) => void = () => undefined;
    fake.clears = new Promise((resolve) => {
      cleared = resolve;
    });
    const leaving = session.signOut();
    await vi.waitFor(() => expect(readMarker()).toEqual(STALE));
    writeMarker({ config: CONFIG, uid: 'uid-jamie' });
    cleared(true);
    await leaving;
    expect(readMarker()).toEqual({ config: CONFIG, uid: 'uid-jamie' });
  });
});

describe('the end', () => {
  test('signing out deletes the copy', async () => {
    const session = await opened(google.signIn());
    const ended = ends(session);
    await session.signOut();
    // The last two at the same time, and only once the repository has let go.
    expect(fake.log.at(-3)).toBe('closed');
    expect(fake.log.slice(-2).toSorted()).toEqual(['cleared', 'signed out']);
    expect(readMarker()).toBeNull();
    // The app leaves by itself after its own sign-out.
    expect(ended).not.toHaveBeenCalled();
  });

  test('signing out asks first when there are entries that were not sent', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const session = await opened(google.signIn());
    fake.unsent = true;
    const stayed = tells(session.signOut(), 'still signed in');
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
    for (const listener of [ended, late])
      expect(String(listener.mock.calls[0]?.[0])).toContain('access has ended');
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
    // The first household also loads the rest of the app's code, which can take seconds on a busy computer.
    const navigation = screen.findByRole('navigation', undefined, { timeout: 20_000 });
    expect(await navigation).toBeDefined();
    expect(screen.queryByText('Sign in with Google')).toBeNull();
    act(() => fake.withdrawn?.());
    await button('Sign in with Google');
    expect(screen.getByRole('alert').textContent).toContain('access has ended');
  }, 30_000);
});

describe('whether anybody is signed in on this device', () => {
  const heard = vi.fn();
  // What `beforeEach` returns runs after the test.
  beforeEach(() => {
    heard.mockClear();
    return onNobodySignedIn(heard);
  });

  test.each<[string, () => void]>([
    ['nothing is remembered', () => undefined],
    ['a sign-out is still unfinished', () => writeMarker({ config: CONFIG })],
    ['Google has ended the sign-in', () => writeMarker(SIGNED_IN)],
  ])('says nobody when %s', async (_, arrange) => {
    arrange();
    expect(await google.resume(AT_HOME)).toBeNull();
    expect(heard).toHaveBeenCalled();
  });

  test('says nobody when the person is not invited any more', async () => {
    signedInBefore();
    fake.cached.clear();
    fake.invited.clear();
    await tells(google.resume(AT_HOME), 'isn’t invited');
    expect(heard).toHaveBeenCalled();
  });

  test('says nobody once they have signed out', async () => {
    const session = await opened(google.signIn());
    expect(heard).not.toHaveBeenCalled();
    await session.signOut();
    expect(heard).toHaveBeenCalled();
  });

  test('says nobody when a tap finds that the remembered person is not invited', async () => {
    writeMarker(SIGNED_IN);
    fake.invited.clear();
    await tells(google.signIn(), 'isn’t invited');
    expect(heard).toHaveBeenCalled();
  });

  test('says nothing when the household opens', async () => {
    signedInBefore();
    await opened(google.resume(AT_HOME));
    expect(heard).not.toHaveBeenCalled();
  });

  test('says nothing when the start fails', async () => {
    signedInBefore();
    fake.cached.clear();
    fake.online = false;
    await expect(google.resume(AT_HOME)).rejects.toThrow('offline');
    expect(heard).not.toHaveBeenCalled();
  });
});
