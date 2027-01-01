import { inflateRawSync } from "node:zlib";
import type {
  FigContainerDecodeResult,
  FigContainerError,
  FigContainerLimits,
} from "../vtypes/fig-container.js";
import { decompressFigZstd } from "./fig-zstd.js";

const MAGIC = Buffer.from("fig-kiwi", "ascii");
const HEADER_BYTES = 12;
const CHUNK_LENGTH_BYTES = 4;
const ZSTD_MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd]);
function validLimits(limits: FigContainerLimits): boolean {
  return [
    limits.maxContainerBytes,
    limits.maxChunkBytes,
    limits.maxInflatedBytes,
    limits.maxSchemaBytes,
    limits.maxWindowBytes,
    limits.maxZstdBlocks,
    limits.maxChunks,
  ].every((value) => Number.isSafeInteger(value) && value > 0);
}
function decompress(
  chunk: Uint8Array,
  limit: number,
):
  | { readonly ok: true; readonly bytes: Uint8Array }
  | { readonly ok: false; readonly code: FigContainerError } {
  if (limit <= 0) return { ok: false, code: "FIG_INFLATED_LIMIT" };
  try {
    const result: unknown = inflateRawSync(chunk, {
      maxOutputLength: limit,
      info: true,
    });
    if (
      typeof result !== "object" ||
      result === null ||
      !("engine" in result) ||
      typeof result.engine !== "object" ||
      result.engine === null ||
      !("bytesWritten" in result.engine) ||
      !("buffer" in result) ||
      !Buffer.isBuffer(result.buffer)
    )
      return { ok: false, code: "FIG_COMPRESSION_INVALID" };
    if (result.engine.bytesWritten !== chunk.byteLength)
      return { ok: false, code: "FIG_COMPRESSION_INVALID" };
    return { ok: true, bytes: result.buffer };
  } catch (error) {
    if (
      error instanceof Error &&
      "code" in error &&
      (error.code === "ERR_BUFFER_TOO_LARGE" ||
        error.code === "ERR_OUT_OF_RANGE")
    )
      return { ok: false, code: "FIG_INFLATED_LIMIT" };
    return { ok: false, code: "FIG_COMPRESSION_INVALID" };
  }
}

/** Decode the raw canvas.fig envelope, not a ZIP archive or a validated Figma document. */
export function decodeFigContainer(
  input: Uint8Array,
  limits: FigContainerLimits,
): FigContainerDecodeResult {
  if (!validLimits(limits)) return { ok: false, code: "FIG_LIMITS_INVALID" };
  if (input.byteLength > limits.maxContainerBytes)
    return { ok: false, code: "FIG_CONTAINER_LIMIT" };
  if (input.byteLength < HEADER_BYTES)
    return { ok: false, code: "FIG_TRUNCATED_HEADER" };
  const bytes = Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  if (!bytes.subarray(0, MAGIC.length).equals(MAGIC))
    return { ok: false, code: "FIG_INVALID_MAGIC" };
  const version = bytes.readUInt32LE(8);
  const chunks: Uint8Array[] = [];
  let offset = HEADER_BYTES;
  while (offset < bytes.length) {
    if (chunks.length >= limits.maxChunks)
      return { ok: false, code: "FIG_TOO_MANY_CHUNKS" };
    if (bytes.length - offset < CHUNK_LENGTH_BYTES)
      return { ok: false, code: "FIG_TRUNCATED_CHUNK" };
    const length = bytes.readUInt32LE(offset);
    offset += CHUNK_LENGTH_BYTES;
    if (length > limits.maxChunkBytes)
      return { ok: false, code: "FIG_CHUNK_LIMIT" };
    if (length > bytes.length - offset)
      return { ok: false, code: "FIG_TRUNCATED_CHUNK" };
    chunks.push(bytes.subarray(offset, offset + length));
    offset += length;
  }
  const schemaChunk = chunks[0];
  const messageChunk = chunks[1];
  if (!schemaChunk || !messageChunk)
    return { ok: false, code: "FIG_REQUIRED_CHUNKS_MISSING" };
  const schema = decompress(
    schemaChunk,
    Math.min(limits.maxSchemaBytes, limits.maxInflatedBytes),
  );
  if (!schema.ok)
    return schema.code === "FIG_INFLATED_LIMIT" &&
      limits.maxSchemaBytes < limits.maxInflatedBytes
      ? { ok: false, code: "FIG_SCHEMA_BYTES_LIMIT" }
      : schema;
  const remaining = limits.maxInflatedBytes - schema.bytes.byteLength;
  if (remaining <= 0) return { ok: false, code: "FIG_INFLATED_LIMIT" };
  const isZstd =
    messageChunk.byteLength >= 4 &&
    Buffer.from(messageChunk.subarray(0, 4)).equals(ZSTD_MAGIC);
  const message = isZstd
    ? decompressFigZstd(messageChunk, {
        maxOutputBytes: remaining,
        maxWindowBytes: limits.maxWindowBytes,
        maxBlocks: limits.maxZstdBlocks,
      })
    : decompress(messageChunk, remaining);
  if (!message.ok) return message;
  if (!schema.bytes.byteLength || !message.bytes.byteLength)
    return { ok: false, code: "FIG_REQUIRED_DATA_EMPTY" };
  return {
    ok: true,
    version,
    schema: schema.bytes,
    message: message.bytes,
    extraChunks: chunks.slice(2).map((chunk) => Uint8Array.from(chunk)),
  };
}
