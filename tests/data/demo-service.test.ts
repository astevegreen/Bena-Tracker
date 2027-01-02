import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createDemoService } from '../../src/data/demo/service.ts';
import type { Capture } from '../../src/shared/api/index.ts';
import { NOW, fixtureHousehold } from './fixture.ts';

const capture = (id: string, capturedAt: string): Capture => ({
  id,
  merchant: 'Example Cafe',
  amountCents: 1_250,
  capturedAt,
});
const now = () => new Date(NOW);

const network = vi.fn();
beforeEach(() => {
  vi.stubGlobal('fetch', network);
});
afterEach(() => {
  expect(network).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});

it('lists captures newest first and resolves them', async () => {
  const { captures } = createDemoService({
    captures: [capture('a', '2030-03-01T10:00:00.000Z'), capture('b', '2030-03-02T10:00:00.000Z')],
  });
  expect((await captures.list()).map((c) => c.id)).toEqual(['b', 'a']);
  await captures.resolve('b', 'confirmed');
  expect((await captures.list()).map((c) => c.id)).toEqual(['a']);
  await expect(captures.resolve('b', 'dismissed')).rejects.toMatchObject({ code: 'not_found' });
});

it('makes and revokes obviously fake capture tokens', async () => {
  const { captureTokens } = createDemoService({ now });
  const first = await captureTokens.create('Phone');
  const second = await captureTokens.create('Tablet');
  expect(first.token).toMatch(/^demo-/);
  expect(second.token).not.toBe(first.token);
  expect(first.info.createdOn).toMatch(/^2030-03-1[456]$/);
  expect(await captureTokens.list()).toEqual([first.info, second.info]);
  await captureTokens.revoke(first.info.id);
  expect(await captureTokens.list()).toEqual([second.info]);
});

it('gives a calendar address that leads nowhere', async () => {
  const { calendar } = createDemoService({ now });
  expect(await calendar.status()).toEqual({ active: false });
  const { url } = await calendar.create();
  expect(url).toMatch(/^https:\/\/calendar\.example\.com\//);
  expect((await calendar.create()).url).not.toBe(url);
  expect(await calendar.status()).toMatchObject({ active: true });
  await calendar.revoke();
  expect(await calendar.status()).toEqual({ active: false });
});

it('has one backup that the list and the download agree on', async () => {
  const backup = { schemaVersion: 1, exportedAt: NOW, data: fixtureHousehold() };
  const snapshot = vi.fn(() => Promise.resolve(backup));
  const { snapshots } = createDemoService({ snapshot });
  const [info, ...more] = await snapshots.list();
  expect(more).toEqual([]);
  expect(info).toMatchObject({ takenAt: NOW, bytes: Buffer.byteLength(JSON.stringify(backup)) });
  expect(await snapshots.download(info?.id ?? '')).toEqual(backup);
  expect(snapshot).toHaveBeenCalledTimes(1);
  await expect(snapshots.download('other')).rejects.toMatchObject({ code: 'not_found' });
  expect(await createDemoService().snapshots.list()).toEqual([]);
});

it('says not_configured for what needs a server or a key', async () => {
  const { push, ai } = createDemoService();
  const notConfigured = { name: 'ServiceError', code: 'not_configured' };
  await expect(push.publicKey()).rejects.toMatchObject(notConfigured);
  await push.register({ endpoint: 'https://push.example.com/1', keys: { p256dh: 'p', auth: 'a' } });
  await push.unregister('https://push.example.com/1');
  expect(await ai.status()).toEqual({ enabled: false, dining: false });
  await expect(ai.interpretPurchase({ phrase: 'tacos' })).rejects.toMatchObject(notConfigured);
  await expect(ai.matchCoverage({ scenario: 'lost bag', ruleIds: [] })).rejects.toMatchObject(
    notConfigured,
  );
  await expect(ai.discoverDining({ city: 'Springfield' })).rejects.toMatchObject(notConfigured);
});
