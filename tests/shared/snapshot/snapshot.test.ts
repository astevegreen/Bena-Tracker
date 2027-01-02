import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { SCHEMA_VERSION } from '../../../src/shared/domain/index.ts';
import {
  buildBackup,
  packSnapshot,
  SnapshotDamagedError,
  snapshotsToDelete,
  unpackSnapshot,
  unpackSnapshotJson,
} from '../../../src/shared/snapshot/index.ts';
import { card, claim, seeded } from '../ledger/fixtures.ts';
import { household, noon, voucher } from '../calendar/household.ts';

const NOW = noon('2027-03-10');
const HEADER = 20;

function backup(claims = 200) {
  const random = seeded(7);
  return buildBackup(
    {
      ...household({ cards: [card({ notes: 'Zoë’s 漢字 🎫' })], vouchers: [voucher()] }),
      ledger: Array.from({ length: claims }, (_, i) =>
        claim(`event-${i}-${random()}`, { amountCents: Math.floor(random() * 10_000) }),
      ),
      offers: [],
      diningSpots: [],
      enrollments: [],
      aliases: [],
      preferences: [],
    },
    NOW,
  );
}

const packed = async (maxPartBytes = 1_000) => (await packSnapshot(backup(), maxPartBytes)).parts;

/** It must reject, with this message, and so return nothing. */
const expectRefused = (parts: Uint8Array[], message: RegExp) =>
  expect(unpackSnapshotJson(parts)).rejects.toThrow(
    expect.objectContaining({
      name: 'SnapshotDamagedError',
      message: expect.stringMatching(message),
    }),
  );

describe('a snapshot', () => {
  it('is a backup of this version, taken now', () => {
    expect(backup()).toMatchObject({
      schemaVersion: SCHEMA_VERSION,
      exportedAt: '2027-03-10T17:00:00.000Z',
    });
  });

  it.each([HEADER + 1, 100, 1_000, 1_000_000])('comes back from parts of %i bytes', async (max) => {
    const original = backup(max < 100 ? 5 : 200);
    const { parts, bytes } = await packSnapshot(original, max);
    expect(parts.every((part) => part.length <= max)).toBe(true);
    expect(parts.length > 1).toBe(max < 1_000_000);
    expect(await unpackSnapshot(parts)).toEqual(original);
    const json = await unpackSnapshotJson(parts);
    expect(json).toBe(JSON.stringify(original));
    expect(bytes).toBe(new TextEncoder().encode(json).length);
  });

  it('works for an empty household', async () => {
    const empty = { ...backup(0), data: { ...backup(0).data, cards: [], vouchers: [] } };
    const { parts } = await packSnapshot(empty, 1_000_000);
    expect(parts).toHaveLength(1);
    expect(await unpackSnapshot(parts)).toEqual(empty);
  });

  it('is plain gzip behind each header, so it can be read without this code', async () => {
    const parts = await packed();
    const file = Buffer.concat(parts.map((part) => part.subarray(HEADER)));
    expect(JSON.parse(gunzipSync(file).toString())).toEqual(backup());
  });

  it('reads parts that are views into a larger buffer', async () => {
    const parts = (await packed()).map((part) => {
      const buffer = new Uint8Array(part.length + 7);
      buffer.set(part, 7);
      return buffer.subarray(7);
    });
    expect(await unpackSnapshot(parts)).toEqual(backup());
  });

  it('refuses a part size with no room for content', async () => {
    for (const size of [HEADER, 0, -1, Number.NaN]) {
      await expect(packSnapshot(backup(), size)).rejects.toThrow(RangeError);
    }
  });
});

describe('a broken snapshot', () => {
  it('is refused with a part missing, doubled or out of order', async () => {
    const parts = await packed();
    expect(parts.length).toBeGreaterThan(3);
    await expectRefused([], /no parts/);
    for (const at of parts.keys()) await expectRefused(parts.toSpliced(at, 1), /instead of/);
    await expectRefused([...parts, ...parts.slice(-1)], /instead of/);
    await expectRefused(parts.toReversed(), /Part 1 .*out of order/);
    await expectRefused(parts.with(1, parts[0] as Uint8Array), /Part 2 .*out of order/);
  });

  it('is refused with a part of another snapshot', async () => {
    const parts = await packed();
    const other = (await packSnapshot({ ...backup(), exportedAt: 'later' }, 1_000)).parts;
    expect(other).toHaveLength(parts.length);
    for (const at of parts.keys()) {
      await expectRefused(parts.with(at, other[at] as Uint8Array), /belongs to another|damaged/);
    }
  });

  it('is refused when a part is cut short, empty or something else', async () => {
    const parts = await packed();
    for (const [at, part] of parts.entries()) {
      await expectRefused(parts.with(at, part.subarray(0, -1)), /damaged/);
      await expectRefused(parts.with(at, part.subarray(0, HEADER)), /isn't a snapshot part/);
      await expectRefused(parts.with(at, new Uint8Array(500)), /isn't a snapshot part/);
    }
  });

  it('never gives back anything but the original when a byte changes', async () => {
    const original = JSON.stringify(backup(20));
    const { parts } = await packSnapshot(backup(20), 400);
    const damaged = parts.flatMap((part, at) =>
      Array.from(part, (value, byte) => {
        const changed = part.slice();
        changed[byte] = value ^ 0x10;
        return parts.with(at, changed);
      }),
    );
    // All at once: one after another, hundreds of trips to the decompressor take seconds on a busy computer.
    const results = await Promise.all(
      damaged.map((file) => unpackSnapshotJson(file).catch((error: unknown) => error)),
    );
    let refused = 0;
    for (const result of results) {
      if (result instanceof SnapshotDamagedError) refused += 1;
      // Gzip's own header has a few bytes that say nothing about the content, such as the system it was made on.
      else expect(result).toBe(original);
    }
    const total = parts.reduce((sum, part) => sum + part.length, 0);
    expect(refused).toBeGreaterThan(total - 10);
  });
});

describe('snapshotsToDelete', () => {
  const taken = (day: number) => ({
    id: `s${day}`,
    takenAt: `2027-03-${String(day).padStart(2, '0')}T08:00:00.000Z`,
  });
  const days = (count: number) => Array.from({ length: count }, (_, i) => taken(i + 1));

  it('keeps the newest eight, whatever the order', () => {
    expect(snapshotsToDelete([])).toEqual([]);
    expect(snapshotsToDelete(days(8))).toEqual([]);
    expect(snapshotsToDelete(days(10))).toEqual(['s2', 's1']);
    expect(snapshotsToDelete(days(10).toReversed())).toEqual(['s2', 's1']);
  });

  it('keeps as many as asked, and picks the same of two taken at once', () => {
    expect(snapshotsToDelete(days(3), 1)).toEqual(['s2', 's1']);
    const twins = [
      { ...taken(1), id: 'a' },
      { ...taken(1), id: 'b' },
    ];
    expect(snapshotsToDelete(twins, 1)).toEqual(['a']);
    expect(snapshotsToDelete(twins.toReversed(), 1)).toEqual(['a']);
  });
});
