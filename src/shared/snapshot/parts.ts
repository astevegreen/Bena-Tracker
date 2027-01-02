// A compressed snapshot in parts that fit in one database row each. Every part says which one it is, of how many, and
// of which snapshot, so a wrong set is refused before anything is read from it.
import { joinBytes } from './gzip.ts';

/** The stored parts don't make up a whole snapshot. Nothing of it was returned. */
export class SnapshotDamagedError extends Error {
  override name = 'SnapshotDamagedError';
}

/** `BTS1`: this layout, version 1. */
const MAGIC = 0x42545331;
/** Magic, index and count, four bytes each, then the fingerprint. */
const HEADER_BYTES = 20;
/** A gzip file ends with the checksum and the size of what is in it. */
const FINGERPRINT_BYTES = 8;

const viewOf = (bytes: Uint8Array) =>
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

/** Parts of at most `maxPartBytes` each, header included. */
export function splitParts(file: Uint8Array, maxPartBytes: number): Uint8Array[] {
  const room = Math.floor(maxPartBytes) - HEADER_BYTES;
  if (!(room > 0)) throw new RangeError(`A part needs more than ${HEADER_BYTES} bytes.`);
  const fingerprint = file.subarray(-FINGERPRINT_BYTES);
  const count = Math.ceil(file.length / room);
  return Array.from({ length: count }, (_, index) => {
    const content = file.subarray(index * room, (index + 1) * room);
    const part = new Uint8Array(HEADER_BYTES + content.length);
    const view = viewOf(part);
    view.setUint32(0, MAGIC);
    view.setUint32(4, index);
    view.setUint32(8, count);
    part.set(fingerprint, 12);
    part.set(content, HEADER_BYTES);
    return part;
  });
}

/** The file again, from all its parts in order. Damage inside a part shows only when the file is unzipped. */
export function joinParts(parts: readonly Uint8Array[]): Uint8Array {
  if (parts.length === 0) throw new SnapshotDamagedError('The snapshot has no parts.');
  parts.forEach((part, at) => {
    const which = `Part ${at + 1} of the snapshot`;
    if (part.length <= HEADER_BYTES || viewOf(part).getUint32(0) !== MAGIC) {
      throw new SnapshotDamagedError(`${which} isn't a snapshot part.`);
    }
    const index = viewOf(part).getUint32(4);
    const count = viewOf(part).getUint32(8);
    if (count !== parts.length) {
      throw new SnapshotDamagedError(`The snapshot has ${parts.length} parts instead of ${count}.`);
    }
    if (index !== at) {
      throw new SnapshotDamagedError(`${which} is out of order: it is number ${index + 1}.`);
    }
  });
  const file = joinBytes(parts.map((part) => part.subarray(HEADER_BYTES)));
  const fingerprint = file.subarray(-FINGERPRINT_BYTES);
  parts.forEach((part, at) => {
    const own = part.subarray(12, HEADER_BYTES);
    if (fingerprint.length !== own.length || own.some((byte, i) => byte !== fingerprint[i])) {
      throw new SnapshotDamagedError(
        `Part ${at + 1} of the snapshot is damaged or belongs to another one.`,
      );
    }
  });
  return file;
}
