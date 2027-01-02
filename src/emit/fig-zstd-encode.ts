import type { FigZstdEncodeLimits, FigZstdResult } from "../vtypes/fig-zstd.js";

const MAX_BLOCK = 128 * 1024;
const MAX_WINDOW = 32 * 1024 * 1024;

/** A deterministic standards-compliant Zstandard frame with raw blocks, independent of native runtimes. */
export function encodeFigZstdRaw(
  data: Uint8Array,
  limits: FigZstdEncodeLimits,
): FigZstdResult {
  if (
    ![
      limits.maxOutputBytes,
      limits.maxWindowBytes,
      limits.maxBlocks,
      limits.maxEncodedBytes,
    ].every((n) => Number.isSafeInteger(n) && n > 0)
  )
    return { ok: false, code: "FIG_ZSTD_LIMITS_INVALID" };
  if (data.byteLength > limits.maxOutputBytes || data.byteLength > 0xffffffff)
    return { ok: false, code: "FIG_INFLATED_LIMIT" };
  const maxWindow = Math.min(limits.maxWindowBytes, MAX_WINDOW);
  const single = data.byteLength <= maxWindow;
  if (!single && maxWindow < 1024)
    return { ok: false, code: "FIG_ZSTD_WINDOW_LIMIT" };
  const window = single
    ? data.byteLength
    : 2 ** Math.floor(Math.log2(maxWindow));
  const blockSize = single ? MAX_BLOCK : Math.min(MAX_BLOCK, window);
  const blocks = Math.max(1, Math.ceil(data.byteLength / blockSize));
  if (blocks > limits.maxBlocks)
    return { ok: false, code: "FIG_ZSTD_BLOCK_LIMIT" };
  const contentBytes = single
    ? data.byteLength < 256
      ? 1
      : data.byteLength < 65792
        ? 2
        : 4
    : 4;
  const header = 5 + (single ? 0 : 1) + contentBytes;
  const length = header + blocks * 3 + data.byteLength;
  if (!Number.isSafeInteger(length) || length > limits.maxEncodedBytes)
    return { ok: false, code: "FIG_ZSTD_ENCODED_LIMIT" };
  const out = Buffer.alloc(length);
  out.set([0x28, 0xb5, 0x2f, 0xfd], 0);
  out[4] = single
    ? contentBytes === 1
      ? 0x20
      : contentBytes === 2
        ? 0x60
        : 0xa0
    : 0x80;
  let offset = 5;
  if (!single) {
    out[offset] = (Math.log2(window) - 10) << 3;
    offset++;
  }
  if (contentBytes === 1) out.writeUInt8(data.byteLength, offset);
  else if (contentBytes === 2) out.writeUInt16LE(data.byteLength - 256, offset);
  else out.writeUInt32LE(data.byteLength, offset);
  offset += contentBytes;
  let consumed = 0;
  for (let index = 0; index < blocks; index++) {
    const size = Math.min(blockSize, data.byteLength - consumed);
    out.writeUIntLE((size << 3) | (index === blocks - 1 ? 1 : 0), offset, 3);
    offset += 3;
    out.set(data.subarray(consumed, consumed + size), offset);
    offset += size;
    consumed += size;
  }
  return { ok: true, bytes: out };
}
