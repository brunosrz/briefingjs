import { createHash } from "node:crypto";
import CRC32 from "crc-32";
import type {
  FigArchiveWriteInput,
  FigArchiveWriteLimits,
  FigArchiveWriteResult,
} from "../vtypes/fig-archive-write.js";

const MAX_U32 = 0xffffffff;
const MAX_U16 = 0xffff;
const PNG = [137, 80, 78, 71, 13, 10, 26, 10];
interface Entry {
  readonly name: string;
  readonly data: Uint8Array;
  readonly crc: number;
  readonly fingerprint: string;
  readonly offset: number;
}
function hash(data: Uint8Array, algorithm: "sha1" | "sha256"): string {
  return createHash(algorithm).update(data).digest("hex");
}

/** Prepare a ZIP stream; consumers must stage privately and publish only after every gate and the stream succeed. */
export function prepareFigArchive(
  input: FigArchiveWriteInput,
  limits: FigArchiveWriteLimits,
): FigArchiveWriteResult {
  if (
    ![
      limits.maxArchiveBytes,
      limits.maxEntryBytes,
      limits.maxEntries,
      limits.chunkBytes,
    ].every((n) => Number.isSafeInteger(n) && n > 0) ||
    limits.maxEntries > MAX_U16 ||
    limits.chunkBytes > 1024 * 1024
  )
    return { ok: false, code: "FIG_ARCHIVE_LIMITS_INVALID" };
  if (!input.canvas.byteLength)
    return { ok: false, code: "FIG_ARCHIVE_CANVAS_MISSING" };
  if (
    input.thumbnail.byteLength < PNG.length ||
    PNG.some((byte, index) => input.thumbnail[index] !== byte)
  )
    return { ok: false, code: "FIG_ARCHIVE_THUMBNAIL_INVALID" };
  if (
    !input.fileName ||
    input.fileName.includes("\0") ||
    Buffer.byteLength(input.fileName) > 1024 ||
    Buffer.from(input.fileName).toString("utf8") !== input.fileName
  )
    return { ok: false, code: "FIG_ARCHIVE_NAME_INVALID" };
  if (input.images.length > MAX_U16)
    return { ok: false, code: "FIG_ARCHIVE_ENTRY_LIMIT" };
  const images = new Map<string, { data: Uint8Array; fingerprint: string }>();
  for (const image of input.images) {
    if (image.byteLength > limits.maxEntryBytes || image.byteLength > MAX_U32)
      return { ok: false, code: "FIG_ARCHIVE_ENTRY_SIZE_LIMIT" };
    const name = hash(image, "sha1"),
      fingerprint = hash(image, "sha256"),
      existing = images.get(name);
    if (existing && existing.fingerprint !== fingerprint)
      return { ok: false, code: "FIG_ARCHIVE_IMAGE_COLLISION" };
    if (!existing) images.set(name, { data: image, fingerprint });
  }
  const metadata = Buffer.from(
    JSON.stringify({ file_name: input.fileName, version: "1" }),
    "utf8",
  );
  const raw: { name: string; data: Uint8Array }[] = [
    { name: "canvas.fig", data: input.canvas },
    { name: "thumbnail.png", data: input.thumbnail },
    { name: "meta.json", data: metadata },
    ...[...images]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([name, image]) => ({ name: `images/${name}`, data: image.data })),
  ];
  if (raw.length > limits.maxEntries || raw.length > MAX_U16)
    return { ok: false, code: "FIG_ARCHIVE_ENTRY_LIMIT" };
  const entries: Entry[] = [];
  let offset = 0,
    centralSize = 0;
  for (const item of raw) {
    if (
      item.data.byteLength > limits.maxEntryBytes ||
      item.data.byteLength > MAX_U32
    )
      return { ok: false, code: "FIG_ARCHIVE_ENTRY_SIZE_LIMIT" };
    const nameBytes = Buffer.byteLength(item.name);
    const next = offset + 30 + nameBytes + item.data.byteLength;
    centralSize += 46 + nameBytes;
    if (
      next > MAX_U32 ||
      centralSize > MAX_U32 ||
      next + centralSize + 22 > Math.min(MAX_U32, limits.maxArchiveBytes)
    )
      return { ok: false, code: "FIG_ARCHIVE_SIZE_LIMIT" };
    entries.push({
      name: item.name,
      data: item.data,
      crc: CRC32.buf(item.data) >>> 0,
      fingerprint: hash(item.data, "sha256"),
      offset,
    });
    offset = next;
  }
  const size = offset + centralSize + 22;
  async function* chunks(): AsyncGenerator<Uint8Array> {
    for (const entry of entries)
      if (hash(entry.data, "sha256") !== entry.fingerprint)
        throw new Error("FIG_ARCHIVE_SOURCE_CHANGED");
    for (const entry of entries) {
      const name = Buffer.from(entry.name, "utf8");
      const header = Buffer.alloc(30 + name.length);
      header.writeUInt32LE(0x04034b50, 0);
      header.writeUInt16LE(20, 4);
      header.writeUInt16LE(0x0800, 6);
      header.writeUInt16LE(0, 8);
      header.writeUInt16LE(33, 12);
      header.writeUInt32LE(entry.crc, 14);
      header.writeUInt32LE(entry.data.byteLength, 18);
      header.writeUInt32LE(entry.data.byteLength, 22);
      header.writeUInt16LE(name.length, 26);
      name.copy(header, 30);
      yield header;
      const digest = createHash("sha256");
      for (
        let start = 0;
        start < entry.data.byteLength;
        start += limits.chunkBytes
      ) {
        const piece = Uint8Array.from(
          entry.data.subarray(
            start,
            Math.min(start + limits.chunkBytes, entry.data.byteLength),
          ),
        );
        digest.update(piece);
        yield piece;
      }
      if (digest.digest("hex") !== entry.fingerprint)
        throw new Error("FIG_ARCHIVE_SOURCE_CHANGED");
    }
    for (const entry of entries) {
      const name = Buffer.from(entry.name, "utf8");
      const header = Buffer.alloc(46 + name.length);
      header.writeUInt32LE(0x02014b50, 0);
      header.writeUInt16LE(20, 4);
      header.writeUInt16LE(20, 6);
      header.writeUInt16LE(0x0800, 8);
      header.writeUInt16LE(0, 10);
      header.writeUInt16LE(33, 14);
      header.writeUInt32LE(entry.crc, 16);
      header.writeUInt32LE(entry.data.byteLength, 20);
      header.writeUInt32LE(entry.data.byteLength, 24);
      header.writeUInt16LE(name.length, 28);
      header.writeUInt32LE(entry.offset, 42);
      name.copy(header, 46);
      yield header;
    }
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(entries.length, 8);
    end.writeUInt16LE(entries.length, 10);
    end.writeUInt32LE(centralSize, 12);
    end.writeUInt32LE(offset, 16);
    yield end;
  }
  return { ok: true, size, entries: entries.length, chunks: chunks() };
}
