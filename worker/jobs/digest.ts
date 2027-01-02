import type { PushMessage } from '../../src/shared/api/index.ts';
import { DEFAULT_PUSH_PREFERENCES, type IsoDate } from '../../src/shared/domain/index.ts';
import { weeklyDigest } from '../../src/shared/digest/index.ts';
import type { Env } from '../env.ts';
import { currentMembers, memberKey, remindersFor, withoutText } from '../lib/calendar-run.ts';
import type { StoredHousehold } from '../lib/household.ts';
import { sendPush, vapidPublicKey } from '../lib/web-push.ts';
import { isWeeklyDay, WEEKLY_DAYS } from '../lib/weekly.ts';
import type { JobInput, WorkerJob } from '../types.ts';

/**
 * Of the 50 outgoing requests of a run, reading one household takes 13 with the sign-in to Google and both readings
 * of the allowlist. This leaves room for a second household. Devices beyond it come first the week after.
 */
const MAX_SENDS = 25;

/** Shorter than a week: a phone that was off that long gets the next message, not both. */
const KEEP_SECONDS = 3 * 86_400;

interface Device {
  endpoint: string;
  household_id: string;
  member_id: string;
  p256dh: string;
  auth: string;
  digest_on: IsoDate | null;
}

interface Due {
  message: PushMessage;
  /** The household's weekly day, which stands for the week. */
  day: IsoDate;
}

/**
 * Once a week, tells subscribed devices what resets or expires soon.
 *
 * Each device gets a week's message at most once: the day is written down just before its own message is sent, so a
 * repeated run passes it over. A run that is cut off loses the message of that one device; the ones it didn't reach
 * go first next time, and the order among the others is by chance, so that no device is always the one cut off.
 */
export const digestJob: WorkerJob = {
  id: 'digest',
  async run(input) {
    const { env } = input;
    if (!isWeeklyDaySomewhere(input.now)) return;
    // Throws when push is not set up, and the job is then skipped.
    vapidPublicKey(env);
    const { results } = await env.DB.prepare(
      `SELECT endpoint, household_id, member_id, p256dh, auth, digest_on FROM push_devices
       ORDER BY digest_on, random()`,
    ).all<Device>();
    if (results.length === 0) return;
    const devices = await dropRemovedMembers(input, results);
    if (devices.length === 0) return;

    const failures: unknown[] = [];
    const due = new Map<string, Due>();
    for (const household of await input.households()) {
      const readers = devices.filter((d) => d.household_id === household.id);
      try {
        for (const [memberId, message] of await messagesFor(input, household, readers))
          due.set(memberKey(household.id, memberId), message);
      } catch (error) {
        failures.push(withoutText(error));
      }
    }
    await sendAll(env, devices, due);
    if (failures.length > 0) throw new AggregateError(failures, 'Some weekly messages failed');
  },
};

/** Whether it is the day in any timezone, by arithmetic alone. On most days it isn't, and nothing needs reading. */
const isWeeklyDaySomewhere = (now: Date): boolean =>
  [-12, 0, 14].some(
    (hours) => new Date(now.getTime() + hours * 3_600_000).getUTCDay() === WEEKLY_DAYS.digest,
  );

/** After a typing mistake in the allowlist too, since the app registers a device again by itself when it opens. */
async function dropRemovedMembers(input: JobInput, devices: readonly Device[]): Promise<Device[]> {
  const members = await currentMembers(input);
  const isMember = (d: Device) => members.has(memberKey(d.household_id, d.member_id));
  await deleteDevices(
    input.env,
    devices.filter((device) => !isMember(device)),
  );
  return devices.filter(isMember);
}

/** One that another member has registered since this run read the list is theirs, and stays. */
async function deleteDevices(env: Env, devices: readonly Device[]): Promise<void> {
  if (devices.length === 0) return;
  const statement = env.DB.prepare(
    'DELETE FROM push_devices WHERE endpoint = ? AND household_id = ? AND member_id = ?',
  );
  await env.DB.batch(devices.map((d) => statement.bind(d.endpoint, d.household_id, d.member_id)));
}

/** What to tell each member with a device, if it is the household's day and there is something to tell. */
async function messagesFor(
  input: JobInput,
  household: StoredHousehold,
  devices: readonly Device[],
): Promise<Map<string, Due>> {
  const { preferences, settings } = household.data;
  const preferencesOf = (memberId: string) =>
    preferences.find(({ id }) => id === memberId)?.push ?? DEFAULT_PUSH_PREFERENCES;
  const readers = [...new Set(devices.map((device) => device.member_id))].filter(
    (memberId) => preferencesOf(memberId).weeklyDigest,
  );
  const messages = new Map<string, Due>();
  if (readers.length === 0 || !isWeeklyDay('digest', input.now, settings.timezone)) return messages;
  const reminders = await remindersFor(input, household);
  for (const memberId of readers) {
    const message = weeklyDigest(reminders, memberId, preferencesOf(memberId));
    if (message) messages.set(memberId, { message, day: reminders.today });
  }
  return messages;
}

async function sendAll(
  env: Env,
  devices: readonly Device[],
  due: ReadonlyMap<string, Due>,
): Promise<void> {
  const waiting = devices.flatMap((device) => {
    const own = due.get(memberKey(device.household_id, device.member_id));
    return own && own.day !== device.digest_on ? [{ device, ...own }] : [];
  });
  const gone: Device[] = [];
  const refused: Device[] = [];
  const statuses: number[] = [];
  for (const { device, message, day } of waiting.slice(0, MAX_SENDS)) {
    if (!(await claim(env, device, day))) continue;
    const { endpoint, p256dh, auth } = device;
    const { outcome, status } = await sendPush(env, { endpoint, keys: { p256dh, auth } }, message, {
      ttlSeconds: KEEP_SECONDS,
      topic: 'digest',
    });
    if (outcome === 'gone') gone.push(device);
    if (outcome !== 'failed') continue;
    statuses.push(status);
    // An answer means that it didn't arrive. Without one it may have.
    if (status !== 0) refused.push(device);
  }
  if (statuses.length > 0)
    console.warn(`Weekly messages not delivered, by status: ${statuses.join(', ')}`);
  await deleteDevices(env, gone);
  await release(env, refused);
}

/** Writes the day down, and says whether this run was the one to do it. */
async function claim(env: Env, device: Device, day: IsoDate): Promise<boolean> {
  const { meta } = await env.DB.prepare(
    `UPDATE push_devices SET digest_on = ?1
     WHERE endpoint = ?2 AND household_id = ?3 AND member_id = ?4 AND digest_on IS NOT ?1`,
  )
    .bind(day, device.endpoint, device.household_id, device.member_id)
    .run();
  return meta.changes > 0;
}

/** Takes the day back, so that a repeated run tries these again, and the next week's starts with them. */
async function release(env: Env, devices: readonly Device[]): Promise<void> {
  if (devices.length === 0) return;
  const statement = env.DB.prepare(
    'UPDATE push_devices SET digest_on = ? WHERE endpoint = ? AND household_id = ? AND member_id = ?',
  );
  await env.DB.batch(
    devices.map((d) => statement.bind(d.digest_on, d.endpoint, d.household_id, d.member_id)),
  );
}
