import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { CALENDAR_PATHS, PUSH_PATHS } from '../../src/shared/api/index.ts';
import {
  addHousehold,
  CASEY,
  days,
  JAMIE,
  MONDAY,
  ROBIN,
  type Setup,
  startSetup,
} from './calendar-household.ts';
import { type Browser, PushService, vapidVars } from './push-devices.ts';

/** On both, the reset of 1 April is at most two weeks away, so there is something to tell. */
const DAY = days(MONDAY, 14);
const NEXT_WEEK = days(DAY, 7);

let setup: Setup;
let service: PushService;

beforeAll(async () => {
  setup = await startSetup({ vars: vapidVars(), push: (request) => service.answer(request) });
});
beforeEach(async () => {
  service = new PushService();
  await setup.reset();
});
afterAll(async () => {
  await setup?.worker.stop();
});

async function device(email: string, status = 201): Promise<Browser> {
  const browser = service.subscribe();
  browser.status = status;
  const { subscription } = browser;
  const response = await setup.as(email, 'POST', PUSH_PATHS.subscriptions, subscription);
  expect(response.status).toBe(204);
  return browser;
}
const run = async (at = DAY) => {
  setup.google.requests.length = 0;
  await setup.worker.scheduled(at);
};
const counts = (...browsers: Browser[]) => browsers.map((browser) => browser.messages.length);
const inZone = (timezone: string, household = 'home') => {
  const path = `households/${household}`;
  setup.google.documents.set(path, { ...setup.google.documents.get(path), timezone });
};

test('the browser can read the message', async () => {
  const phone = await device(ROBIN);
  await run();
  expect(phone.messages).toEqual([
    {
      title: '1 benefit resets by Apr 1',
      body: 'Dining credit, EXAMPLE 1 (robin): resets Apr 1',
      url: '/',
      tag: 'weekly-digest',
    },
  ]);
  expect(phone.headers[0]?.get('topic')).toBe('digest');
});

describe('nobody is told', () => {
  test('without a device, and then nothing is read', async () => {
    await run();
    expect(setup.google.requests).toEqual([]);
  });

  test('on another day, and then nothing is read', async () => {
    const phone = await device(ROBIN);
    for (const day of [2, 3, 4, 5, 6]) {
      await run(days(DAY, day));
      expect(setup.google.requests).toEqual([]);
    }
    await run(days(DAY, 1));
    expect(counts(phone)).toEqual([0]);
  });

  test('when they turned it off', async () => {
    setup.google.documents.set('households/home/preferences/robin', {
      push: { weeklyDigest: false },
    });
    const robins = await device(ROBIN);
    const jamies = await device(JAMIE);
    await run();
    expect(counts(robins, jamies)).toEqual([0, 1]);
  });

  test('when there is nothing to tell', async () => {
    const phone = await device(ROBIN);
    setup.google.documents.delete('households/home/cards/card-1');
    await run();
    expect(counts(phone)).toEqual([0]);
  });

  test('after they left the household, and their device is forgotten', async () => {
    const robins = await device(ROBIN);
    const jamies = await device(JAMIE);
    setup.google.documents.delete(`allowlist/${JAMIE}`);
    await run();
    expect(counts(robins, jamies)).toEqual([1, 0]);
    expect(await setup.sql('SELECT member_id FROM push_devices')).toEqual([{ member_id: 'robin' }]);
  });

  test('when the allowlist can not be read, and every device is kept', async () => {
    const phone = await device(ROBIN);
    setup.google.documents.delete(`allowlist/${ROBIN}`);
    setup.google.firestoreStatus = 500;
    await expect(run()).rejects.toThrow();
    expect(counts(phone)).toEqual([0]);
    expect(await setup.sql('SELECT member_id FROM push_devices')).toHaveLength(1);
  });
});

describe("the day is the household's own", () => {
  test('behind UTC, the run of Tuesday is still Monday', async () => {
    inZone('Pacific/Honolulu');
    const phone = await device(ROBIN);
    await run(DAY);
    expect(counts(phone)).toEqual([0]);
    await run(days(DAY, 1));
    expect(counts(phone)).toEqual([1]);
  });

  test('ahead of UTC, it is the same Monday until midnight', async () => {
    inZone('Pacific/Kiritimati');
    const phone = await device(ROBIN);
    await run(DAY);
    expect(counts(phone)).toEqual([1]);
    await run(days(DAY, 1));
    expect(counts(phone)).toEqual([1]);
  });
});

describe('once a week', () => {
  test('a repeated run sends nothing again, and the next week does', async () => {
    const phone = await device(ROBIN);
    await run();
    await run();
    // An app registers again when it starts.
    await setup.as(ROBIN, 'POST', PUSH_PATHS.subscriptions, phone.subscription);
    await run();
    expect(counts(phone)).toEqual([1]);
    await run(NEXT_WEEK);
    expect(counts(phone)).toEqual([2]);
  });

  test('a repeated run reaches the devices that the first one did not', async () => {
    const first = await device(ROBIN);
    await run();
    const second = await device(JAMIE);
    await run();
    expect(counts(first, second)).toEqual([1, 1]);
  });

  test('the day is written down before the message goes out', async () => {
    await device(ROBIN);
    const seen: unknown[] = [];
    service.before = async () => {
      seen.push(...(await setup.sql('SELECT digest_on FROM push_devices')));
    };
    await run();
    expect(seen).toEqual([{ digest_on: '2030-03-18' }]);
  });

  test('a shared device that changed hands gets the new member’s message', async () => {
    const tablet = await device(ROBIN);
    await run();
    await setup.as(JAMIE, 'POST', PUSH_PATHS.subscriptions, tablet.subscription);
    await run();
    expect(counts(tablet)).toEqual([2]);
  });

  test('a run sends to 25 devices at most, and the rest go first next time', async () => {
    const people = Object.fromEntries(
      Array.from({ length: 6 }, (_, n) => [`person${n}@example.com`, `person${n}`]),
    );
    addHousehold(setup.google, 'home', people);
    const browsers: Browser[] = [];
    for (const email of Object.keys(people))
      for (let n = 0; n < 5; n++) browsers.push(await device(email));
    await run();
    const missed = browsers.filter((browser) => browser.messages.length === 0);
    expect(missed).toHaveLength(5);
    // With the sign-in to Google and everything that was read.
    expect(setup.google.requests.length + 25).toBeLessThanOrEqual(40);
    await run(NEXT_WEEK);
    expect(counts(...missed)).toEqual([1, 1, 1, 1, 1]);
  });
});

describe('a device that does not take it', () => {
  const left = () => setup.sql('SELECT endpoint, digest_on FROM push_devices');

  test.each([404, 410])(
    'is forgotten when it is gone (%i), and the others get theirs',
    async (s) => {
      const gone = await device(ROBIN, s);
      const good = await device(ROBIN);
      await run();
      expect(counts(gone, good)).toEqual([0, 1]);
      expect(await left()).toMatchObject([{ endpoint: good.subscription.endpoint }]);
    },
  );

  test('stays when another member registered it meanwhile', async () => {
    const tablet = await device(ROBIN, 410);
    service.before = async () => {
      await setup.as(JAMIE, 'POST', PUSH_PATHS.subscriptions, tablet.subscription);
    };
    await run();
    expect(await setup.sql('SELECT member_id FROM push_devices')).toEqual([{ member_id: 'jamie' }]);
  });

  test('is kept when it failed, and a repeated run tries it again', async () => {
    const phone = await device(ROBIN, 503);
    await run();
    expect(await left()).toEqual([{ endpoint: phone.subscription.endpoint, digest_on: null }]);
    expect(setup.worker.logs()).toContain('not delivered, by status: 503');
    phone.status = 201;
    await run();
    expect(counts(phone)).toEqual([1]);
  });

  // As after a broken connection: the push service may have the message. Here, a key that can't be used.
  test('is not tried again without an answer', async () => {
    const phone = await device(ROBIN);
    const { p256dh } = phone.subscription.keys;
    await setup.sql('UPDATE push_devices SET p256dh = ?', 'AAAA');
    await run();
    expect(setup.worker.logs()).toContain('not delivered, by status: 0');
    await setup.sql('UPDATE push_devices SET p256dh = ?', p256dh);
    await run();
    expect(counts(phone)).toEqual([0]);
    expect(await left()).toMatchObject([{ digest_on: '2030-03-18' }]);
  });
});

test('a household that fails does not stop the other', async () => {
  addHousehold(setup.google, 'away', { [CASEY]: 'casey' });
  inZone('Nowhere/Made-up', 'away');
  const caseys = await device(CASEY);
  const robins = await device(ROBIN);
  await expect(run()).rejects.toThrow();
  expect(counts(caseys, robins)).toEqual([0, 1]);
  expect(setup.worker.logs()).toContain('digest failed');
  expect(setup.worker.logs()).not.toContain('Made-up');
});

test('with a calendar feed too, the household is read once for both', async () => {
  await device(ROBIN);
  await run();
  const alone = setup.firestoreRequests().length;
  await setup.as(ROBIN, 'POST', CALENDAR_PATHS.subscription);
  await run(NEXT_WEEK);
  expect(setup.firestoreRequests()).toHaveLength(alone);
  const [feed] = await setup.sql('SELECT body FROM calendar_feeds');
  expect(feed?.body).toContain('BEGIN:VEVENT');
});

test('no endpoint was logged', () => {
  expect(setup.worker.logs()).not.toContain('fcm.googleapis.com');
});
