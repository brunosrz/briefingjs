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
import { closeSync, openSync, readFileSync, writeSync } from "node:fs";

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

import type { JsonStreamObject, JsonStreamValue } from "../vtypes/json.js";

export {
  asJsonStreamValue,
  type JsonStreamCheck,
  type JsonStreamObject,
  type JsonStreamToJson,
  type JsonStreamValue,
} from "../vtypes/json.js";

type JsonContainer = object;

function isRecord(value: JsonStreamValue): value is JsonStreamObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toJsonOf(
  value: JsonStreamValue,
): ((key: string) => JsonStreamValue) | null {
  if (typeof value !== "object" || value === null) return null;
  const candidate: JsonStreamValue | undefined = (value as JsonStreamObject)
    .toJSON;
  return typeof candidate === "function"
    ? (candidate as (key: string) => JsonStreamValue)
    : null;
}

/**
 * Resolve o toJSON com a chave da posição ("" na raiz, nome do campo
 * em objeto, índice em array). Fonte já ancestral — direto ou via
 * toJSON que devolve a si mesmo ou um descendente que volta nela —
 * é circular: TypeError nomeado, nunca recursão até RangeError.
 * Devolve null pra omitido (undefined/função/symbol após o toJSON).
 */
const OMIT = Symbol("omit");

function resolveValue(
  value: JsonStreamValue,
  key: string,
  ancestors: Set<JsonContainer>,
): JsonStreamValue | typeof OMIT {
  if (value === undefined) return OMIT;
  const toJson = toJsonOf(value);
  if (toJson === null) return value;
  const source: JsonContainer = value as JsonContainer;
  if (ancestors.has(source))
    throw new TypeError("Converting circular structure to JSON");
  ancestors.add(source);
  try {
    const resolved = toJson.call(value, key);
    if (resolved === undefined) return OMIT;
    // O resultado pode ele mesmo ter toJSON (ex.: Date dentro de
    // objeto devolvido): resolve em cadeia, com a mesma chave e a
    // fonte original ainda ancestral, então voltar nela é circular.
    return resolveValue(resolved, key, ancestors);
  } finally {
    ancestors.delete(source);
  }
}

function writeValue(
  writer: ChunkWriter,
  rawValue: JsonStreamValue,
  key: string,
  depth: number,
  ancestors: Set<JsonContainer>,
): boolean {
  // false = omitido: o pai decide (objeto omite, array escreve null).
  // A resolução vem antes de qualquer byte do campo, então toJSON
  // que devolve undefined não deixa chave pendurada no arquivo.
  const value = resolveValue(rawValue, key, ancestors);
  if (value === OMIT) return false;
  return writeResolved(writer, value, rawValue, depth, ancestors);
}

function writeResolved(
  writer: ChunkWriter,
  value: JsonStreamValue,
  rawValue: JsonStreamValue,
  depth: number,
  ancestors: Set<JsonContainer>,
): boolean {
  if (value === null || typeof value === "boolean") {
    writer.write(String(value));
    return true;
  }
  if (typeof value === "number") {
    writer.write(Number.isFinite(value) ? String(value) : "null");
    return true;
  }
  if (typeof value === "string") {
    writer.write(JSON.stringify(value));
    return true;
  }
  if (value === undefined) return false;
  const container: JsonContainer = value;
  if (ancestors.has(container))
    throw new TypeError("Converting circular structure to JSON");
  ancestors.add(container);
  // A fonte do toJSON segue ancestral enquanto o resultado é
  // escrito: descendente que volta nela é circular, mesmo que o
  // objeto devolvido seja novo a cada chamada.
  const source =
    typeof rawValue === "object" && rawValue !== null ? rawValue : null;
  if (source !== null && source !== container) ancestors.add(source);
  try {
    const indent = "  ".repeat(depth + 1);
    const closing = "  ".repeat(depth);
    if (Array.isArray(value)) {
      if (value.length === 0) {
        writer.write("[]");
        return true;
      }
      writer.write("[\n");
      // Índice a índice, não forEach: buraco de array esparso é
      // posição com null, igual ao JSON.stringify.
      for (let index = 0; index < value.length; index += 1) {
        if (index > 0) writer.write(",\n");
        writer.write(indent);
        if (
          !writeValue(writer, value[index], String(index), depth + 1, ancestors)
        )
          writer.write("null");
      }
      writer.write(`\n${closing}]`);
      return true;
    }
    if (isRecord(value)) {
      // Resolve cada campo antes de escrever a chave: campo cujo
      // toJSON devolve undefined some inteiro, sem vírgula sobrando.
      const entries: [string, JsonStreamValue, JsonStreamValue][] = [];
      for (const [field, item] of Object.entries(value)) {
        if (item === undefined) continue;
        const resolved = resolveValue(item, field, ancestors);
        if (resolved === OMIT) continue;
        entries.push([field, resolved, item]);
      }
      if (entries.length === 0) {
        writer.write("{}");
        return true;
      }
      writer.write("{\n");
      entries.forEach(([field, resolved, item], index) => {
        if (index > 0) writer.write(",\n");
        writer.write(`${indent}${JSON.stringify(field)}: `);
        writeResolved(writer, resolved, item, depth + 1, ancestors);
      });
      writer.write(`\n${closing}}`);
      return true;
    }
    return false;
  } finally {
    ancestors.delete(container);
    if (source !== null && source !== container) ancestors.delete(source);
  }
}

/** Grava `value` como JSON pretty (2 espaços) + "\n", em streaming. */
export function writeJsonFileSync(
  path: string,
  value: JsonStreamValue,
): JsonFileResult {
  const fd = openSync(path, "w");
  try {
    const writer = new ChunkWriter(fd);
    if (!writeValue(writer, value, "", 0, new Set())) writer.write("null");
    writer.write("\n");
    return writer.finish();
  } finally {
    closeSync(fd);
  }
}

/**
 * Leitura de JSON grande sem materializar o arquivo como string:
 * reference/bundle com dezenas de telas passa de 512 MB e
 * readFileSync utf8 + JSON.parse estoura o limite de string do
 * Node. Parser sobre o Buffer, token a token; string individual
 * (base64 de imagem) segue sendo string, o arquivo nao.
 */
export function readJsonFileSync(path: string): JsonStreamValue {
  const bytes = readFileSync(path);
  let index = 0;
  const fail = (message: string): never => {
    throw new SyntaxError(`${message} em ${path} @${index}`);
  };
  const skipWhitespace = (): void => {
    while (
      index < bytes.length &&
      (bytes[index] === 0x20 ||
        bytes[index] === 0x0a ||
        bytes[index] === 0x0d ||
        bytes[index] === 0x09)
    )
      index++;
  };
  const parseString = (): string => {
    // bytes[index] === '"'
    const start = index;
    index++;
    let escaped = false;
    while (index < bytes.length) {
      const byte = bytes[index] as number;
      if (byte === 0x5c) {
        escaped = true;
        index += 2;
        continue;
      }
      if (byte === 0x22) {
        index++;
        const raw = bytes.toString("utf8", start, index);
        return escaped ? (JSON.parse(raw) as string) : raw.slice(1, -1);
      }
      index++;
    }
    return fail("string nao terminada");
  };
  const parseValue = (): JsonStreamValue => {
    skipWhitespace();
    const byte = bytes[index];
    if (byte === 0x7b) {
      index++;
      const object: Record<string, JsonStreamValue> = {};
      skipWhitespace();
      if (bytes[index] === 0x7d) {
        index++;
        return object;
      }
      for (;;) {
        skipWhitespace();
        if (bytes[index] !== 0x22) fail("chave de objeto esperada");
        const key = parseString();
        skipWhitespace();
        if (bytes[index] !== 0x3a) fail("':' esperado");
        index++;
        object[key] = parseValue();
        skipWhitespace();
        if (bytes[index] === 0x2c) {
          index++;
          continue;
        }
        if (bytes[index] === 0x7d) {
          index++;
          return object;
        }
        fail("',' ou '}' esperado");
      }
    }
    if (byte === 0x5b) {
      index++;
      const array: JsonStreamValue[] = [];
      skipWhitespace();
      if (bytes[index] === 0x5d) {
        index++;
        return array;
      }
      for (;;) {
        array.push(parseValue());
        skipWhitespace();
        if (bytes[index] === 0x2c) {
          index++;
          continue;
        }
        if (bytes[index] === 0x5d) {
          index++;
          return array;
        }
        fail("',' ou ']' esperado");
      }
    }
    if (byte === 0x22) return parseString();
    const start = index;
    while (
      index < bytes.length &&
      ![0x2c, 0x5d, 0x7d, 0x20, 0x0a, 0x0d, 0x09].includes(
        bytes[index] as number,
      )
    )
      index++;
    const token = bytes.toString("utf8", start, index);
    if (token === "true") return true;
    if (token === "false") return false;
    if (token === "null") return null;
    const number = Number(token);
    if (token !== "" && Number.isFinite(number)) return number;
    return fail(`token invalido "${token.slice(0, 40)}"`);
  };
  const value = parseValue();
  skipWhitespace();
  if (index < bytes.length) fail("conteudo apos o valor raiz");
  return value;
}
