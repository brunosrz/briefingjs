import { Decompress } from "fzstd";
import XXH from "xxhashjs";
import type {
  FigZstdError,
  FigZstdLimits,
  FigZstdResult,
} from "../vtypes/fig-zstd.js";

const MAX_SUPPORTED_WINDOW = 32 * 1024 * 1024;
const MAX_BLOCK_BYTES = 128 * 1024;
class OutputLimit extends Error {}
type FrameInspection =
  | {
      readonly ok: true;
      readonly contentSize: number | null;
      readonly checksum: number | null;
    }
  | { readonly ok: false; readonly code: FigZstdError };

/** Validate a single frame before the decoder can allocate its window. */
function inspectFrame(
  data: Uint8Array,
  limits: FigZstdLimits,
): FrameInspection {
  if (
    data.length < 5 ||
    data[0] !== 0x28 ||
    data[1] !== 0xb5 ||
    data[2] !== 0x2f ||
    data[3] !== 0xfd
  )
    return { ok: false, code: "FIG_ZSTD_FRAME_INVALID" };
  const descriptor = data[4];
  if (descriptor === undefined || (descriptor & 8) !== 0)
    return { ok: false, code: "FIG_ZSTD_FRAME_INVALID" };
  const hasChecksum = (descriptor & 4) !== 0;
  if ((descriptor & 3) !== 0)
    return { ok: false, code: "FIG_ZSTD_DICTIONARY_UNSUPPORTED" };
  const single = (descriptor & 0x20) !== 0;
  const sizeFlag = descriptor >>> 6;
  let offset = 5;
  let window: bigint | null = null;
  if (!single) {
    const wd = data[offset++];
    if (wd === undefined) return { ok: false, code: "FIG_ZSTD_FRAME_INVALID" };
    const base = 1n << BigInt(10 + (wd >>> 3));
    window = base + (base >> 3n) * BigInt(wd & 7);
  }
  const sizeBytes =
    sizeFlag === 0
      ? single
        ? 1
        : 0
      : sizeFlag === 1
        ? 2
        : sizeFlag === 2
          ? 4
          : 8;
  if (offset + sizeBytes > data.length)
    return { ok: false, code: "FIG_ZSTD_FRAME_INVALID" };
  let content: bigint | null = sizeBytes ? 0n : null;
  for (let i = 0; i < sizeBytes; i++) {
    const byte = data[offset + i];
    if (byte === undefined)
      return { ok: false, code: "FIG_ZSTD_FRAME_INVALID" };
    if (content !== null) content |= BigInt(byte) << BigInt(8 * i);
  }
  offset += sizeBytes;
  if (content !== null && sizeBytes === 2) content += 256n;
  if (single) window = content;
  if (window === null) return { ok: false, code: "FIG_ZSTD_FRAME_INVALID" };
  if (window > BigInt(Math.min(limits.maxWindowBytes, MAX_SUPPORTED_WINDOW)))
    return { ok: false, code: "FIG_ZSTD_WINDOW_LIMIT" };
  if (content !== null && content > BigInt(limits.maxOutputBytes))
    return { ok: false, code: "FIG_INFLATED_LIMIT" };
  let last = false;
  let blocks = 0;
  while (!last) {
    blocks++;
    if (blocks > limits.maxBlocks)
      return { ok: false, code: "FIG_ZSTD_BLOCK_LIMIT" };
    if (offset + 3 > data.length)
      return { ok: false, code: "FIG_ZSTD_FRAME_INVALID" };
    const b0 = data[offset],
      b1 = data[offset + 1],
      b2 = data[offset + 2];
    if (b0 === undefined || b1 === undefined || b2 === undefined)
      return { ok: false, code: "FIG_ZSTD_FRAME_INVALID" };
    const header = b0 | (b1 << 8) | (b2 << 16);
    offset += 3;
    last = (header & 1) !== 0;
    const type = (header >>> 1) & 3;
    const length = header >>> 3;
    if (type === 3 || length > MAX_BLOCK_BYTES)
      return { ok: false, code: "FIG_ZSTD_FRAME_INVALID" };
    const stored = type === 1 ? 1 : length;
    if (stored > data.length - offset)
      return { ok: false, code: "FIG_ZSTD_FRAME_INVALID" };
    offset += stored;
  }
  let checksum: number | null = null;
  if (hasChecksum) {
    if (offset + 4 > data.length)
      return { ok: false, code: "FIG_ZSTD_FRAME_INVALID" };
    const a = data[offset],
      b = data[offset + 1],
      c = data[offset + 2],
      d = data[offset + 3];
    if (
      a === undefined ||
      b === undefined ||
      c === undefined ||
      d === undefined
    )
      return { ok: false, code: "FIG_ZSTD_FRAME_INVALID" };
    checksum = (a | (b << 8) | (c << 16) | (d << 24)) >>> 0;
    offset += 4;
  }
  if (offset !== data.length)
    return { ok: false, code: "FIG_ZSTD_TRAILING_DATA" };
  return {
    ok: true,
    contentSize: content === null ? null : Number(content),
    checksum,
  };
}

/** Decode bounded single-frame Zstandard without invoking a native process. */
export function decompressFigZstd(
  data: Uint8Array,
  limits: FigZstdLimits,
): FigZstdResult {
  if (
    ![limits.maxOutputBytes, limits.maxWindowBytes, limits.maxBlocks].every(
      (v) => Number.isSafeInteger(v) && v > 0,
    )
  )
    return { ok: false, code: "FIG_ZSTD_LIMITS_INVALID" };
  const frame = inspectFrame(data, limits);
  if (!frame.ok) return frame;
  try {
    const chunks: Uint8Array[] = [];
    const expected =
      frame.contentSize === null ? null : new Uint8Array(frame.contentSize);
    const hash = frame.checksum === null ? null : XXH.h64(0);
    let total = 0;
    const decoder = new Decompress((chunk) => {
      total += chunk.length;
      if (total > limits.maxOutputBytes) throw new OutputLimit();
      if (frame.contentSize !== null && total > frame.contentSize)
        throw new Error("FIG_ZSTD_CONTENT_SIZE_MISMATCH");
      if (hash && chunk.length)
        hash.update(
          Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength),
        );
      if (expected) expected.set(chunk, total - chunk.length);
      else if (chunk.length) chunks.push(Uint8Array.from(chunk));
    });
    decoder.push(data, true);
    if (frame.contentSize !== null && total !== frame.contentSize)
      return { ok: false, code: "FIG_COMPRESSION_INVALID" };
    if (
      hash &&
      frame.checksum !== null &&
      Number.parseInt(hash.digest().toString(16).slice(-8), 16) >>> 0 !==
        frame.checksum
    )
      return { ok: false, code: "FIG_ZSTD_CHECKSUM_MISMATCH" };
    if (expected) return { ok: true, bytes: expected };
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    return { ok: true, bytes };
  } catch (error) {
    return {
      ok: false,
      code:
        error instanceof OutputLimit
          ? "FIG_INFLATED_LIMIT"
          : "FIG_COMPRESSION_INVALID",
    };
  }
}
