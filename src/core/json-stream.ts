// Escrita de JSON grande em streaming: bundle/graph/reference de
// 47 telas passam de 100 MB cada; JSON.stringify bonito materializa
// a string inteira (e quem retém os artefatos segura todas ao mesmo
// tempo — OOM local após a captura, mascarado na CI por heap maior).
// Aqui o valor é serializado em pedaços direto pro arquivo, com
// hash e contagem de bytes no caminho, sem string gigante viva.
// Saída idêntica a `${JSON.stringify(value, null, 2)}\n` pra dado
// plano (objeto/array/string/number/boolean/null, undefined omitido
// em objeto e null em array, toJSON honrado).

import { createHash } from "node:crypto";
import { closeSync, openSync, writeSync } from "node:fs";

export interface JsonFileResult {
  bytes: number;
  sha256: string;
}

const CHUNK_LIMIT = 64 * 1024;

class ChunkWriter {
  private buffer = "";
  bytes = 0;
  private readonly hash = createHash("sha256");

  constructor(private readonly fd: number) {}

  write(text: string): void {
    this.buffer += text;
    if (this.buffer.length >= CHUNK_LIMIT) this.flush();
  }

  private flush(): void {
    if (this.buffer === "") return;
    const chunk = Buffer.from(this.buffer, "utf8");
    writeSync(this.fd, chunk);
    this.hash.update(chunk);
    this.bytes += chunk.length;
    this.buffer = "";
  }

  finish(): JsonFileResult {
    this.flush();
    return { bytes: this.bytes, sha256: this.hash.digest("hex") };
  }
}

/** Valor serializável em streaming (domínio, sem tipagem crua). */
export type JsonStreamValue =
  | string
  | number
  | boolean
  | null
  | undefined
  | JsonStreamValue[]
  | { [field: string]: JsonStreamValue };

type JsonStreamObject = { [field: string]: JsonStreamValue };

function isRecord(value: unknown): value is JsonStreamObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function writeValue(
  writer: ChunkWriter,
  value: unknown,
  depth: number,
  seen: Set<JsonStreamValue[] | JsonStreamObject>,
): boolean {
  // false = undefined/função/symbol: omitido em objeto, null em array.
  if (
    value === undefined ||
    typeof value === "function" ||
    typeof value === "symbol"
  )
    return false;
  if (value === null || typeof value === "boolean") {
    writer.write(String(value));
    return true;
  }
  if (typeof value === "number") {
    writer.write(Number.isFinite(value) ? String(value) : "null");
    return true;
  }
  if (typeof value === "bigint")
    throw new TypeError("Do not know how to serialize a BigInt");
  if (typeof value === "string") {
    writer.write(JSON.stringify(value));
    return true;
  }
  if (typeof value === "object") {
    const toJson = (value as { toJSON?: unknown }).toJSON;
    if (typeof toJson === "function") {
      return writeValue(
        writer,
        (toJson as (key: string) => unknown).call(value, ""),
        depth,
        seen,
      );
    }
    const container: JsonStreamValue[] | JsonStreamObject = Array.isArray(value)
      ? (value as JsonStreamValue[])
      : isRecord(value)
        ? value
        : {};
    if (seen.has(container))
      throw new TypeError("Converting circular structure to JSON");
    seen.add(container);
    try {
      const indent = "  ".repeat(depth + 1);
      const closing = "  ".repeat(depth);
      if (Array.isArray(value)) {
        if (value.length === 0) {
          writer.write("[]");
          return true;
        }
        writer.write("[\n");
        value.forEach((item, index) => {
          if (index > 0) writer.write(",\n");
          writer.write(indent);
          if (!writeValue(writer, item, depth + 1, seen)) writer.write("null");
        });
        writer.write(`\n${closing}]`);
        return true;
      }
      if (isRecord(value)) {
        const entries = Object.entries(value).filter(
          ([, item]) =>
            item !== undefined &&
            typeof item !== "function" &&
            typeof item !== "symbol",
        );
        if (entries.length === 0) {
          writer.write("{}");
          return true;
        }
        writer.write("{\n");
        entries.forEach(([key, item], index) => {
          if (index > 0) writer.write(",\n");
          writer.write(`${indent}${JSON.stringify(key)}: `);
          writeValue(writer, item, depth + 1, seen);
        });
        writer.write(`\n${closing}}`);
        return true;
      }
    } finally {
      seen.delete(container);
    }
  }
  return false;
}

/** Grava `value` como JSON pretty (2 espaços) + "\n", em streaming. */
export function writeJsonFileSync(
  path: string,
  value: unknown,
): JsonFileResult {
  const fd = openSync(path, "w");
  try {
    const writer = new ChunkWriter(fd);
    if (!writeValue(writer, value, 0, new Set())) writer.write("null");
    writer.write("\n");
    return writer.finish();
  } finally {
    closeSync(fd);
  }
}
