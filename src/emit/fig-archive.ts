import CRC32 from "crc-32";
import { type Entry, openPromise } from "yauzl";
import type {
  FigArchiveInspection,
  FigArchiveLimits,
} from "../vtypes/fig-archive.js";
import { decodeFigContainer } from "./fig-container.js";
import { readFigSchema } from "./fig-schema.js";
import { inspectKiwiMessage } from "./kiwi-message.js";

/** Inspect only the canvas envelope; never extract assets or assert Figma compatibility. */
export async function inspectFigArchive(
  path: string,
  limits: FigArchiveLimits,
): Promise<FigArchiveInspection> {
  if (
    ![limits.maxArchiveBytes, limits.maxEntries, limits.maxCanvasBytes].every(
      (value) => Number.isSafeInteger(value) && value > 0,
    )
  )
    return { ok: false, code: "FIG_ARCHIVE_LIMITS_INVALID" };
  if (
    ![
      limits.schema.maxBytes,
      limits.schema.maxDefinitions,
      limits.schema.maxFields,
    ].every((value) => Number.isSafeInteger(value) && value > 0)
  )
    return { ok: false, code: "FIG_SCHEMA_LIMITS_INVALID" };
  let zip: Awaited<ReturnType<typeof openPromise>>;
  try {
    zip = await openPromise(path, {
      lazyEntries: true,
      autoClose: false,
      validateEntrySizes: true,
      strictFileNames: true,
    });
  } catch {
    return { ok: false, code: "FIG_ARCHIVE_INVALID" };
  }
  try {
    if (zip.fileSize > limits.maxArchiveBytes)
      return { ok: false, code: "FIG_ARCHIVE_SIZE_LIMIT" };
    if (zip.entryCount > limits.maxEntries)
      return { ok: false, code: "FIG_ARCHIVE_ENTRY_LIMIT" };
    let canvas: Entry | null = null;
    for await (const entry of zip.eachEntry()) {
      if (entry.fileName !== "canvas.fig") continue;
      if (canvas) return { ok: false, code: "FIG_ARCHIVE_CANVAS_DUPLICATE" };
      canvas = entry;
    }
    if (!canvas) return { ok: false, code: "FIG_ARCHIVE_CANVAS_MISSING" };
    if (canvas.isEncrypted() || !canvas.canDecodeFileData())
      return { ok: false, code: "FIG_ARCHIVE_CANVAS_UNSUPPORTED" };
    if (
      !Number.isSafeInteger(canvas.uncompressedSize) ||
      canvas.uncompressedSize > limits.maxCanvasBytes ||
      canvas.uncompressedSize > limits.container.maxContainerBytes
    )
      return { ok: false, code: "FIG_ARCHIVE_CANVAS_LIMIT" };
    const stream = await zip.openReadStreamPromise(canvas);
    const chunks: Buffer[] = [];
    let size = 0;
    let crc = 0;
    for await (const part of stream) {
      const chunk: unknown = part;
      if (!Buffer.isBuffer(chunk)) {
        stream.destroy();
        return { ok: false, code: "FIG_ARCHIVE_INVALID" };
      }
      size += chunk.byteLength;
      if (
        size > limits.maxCanvasBytes ||
        size > limits.container.maxContainerBytes
      ) {
        stream.destroy();
        return { ok: false, code: "FIG_ARCHIVE_CANVAS_LIMIT" };
      }
      crc = CRC32.buf(chunk, crc);
      chunks.push(chunk);
    }
    if (crc >>> 0 !== canvas.crc32)
      return { ok: false, code: "FIG_ARCHIVE_CRC_MISMATCH" };
    const decoded = decodeFigContainer(Buffer.concat(chunks, size), {
      ...limits.container,
      maxSchemaBytes: Math.min(
        limits.container.maxSchemaBytes,
        limits.schema.maxBytes,
      ),
    });
    if (!decoded.ok) return decoded;
    const schema = readFigSchema(decoded.schema, limits.schema);
    if (!schema.ok) return schema;
    const message = inspectKiwiMessage(
      schema.definitions,
      decoded.message,
      limits.message,
    );
    if (!message.ok) return message;
    return {
      ok: true,
      version: decoded.version,
      schemaBytes: decoded.schema.byteLength,
      messageBytes: decoded.message.byteLength,
      extraChunks: decoded.extraChunks.length,
      schema,
      message,
      limitations: [
        "FIG_SCHEMA_SEMANTICS_UNVERIFIED",
        "FIG_MESSAGE_CONTENT_NOT_INTERPRETED",
      ],
    };
  } catch {
    return { ok: false, code: "FIG_ARCHIVE_INVALID" };
  } finally {
    zip.close();
  }
}
