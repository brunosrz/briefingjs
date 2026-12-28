// Contêiner .fig: um ZIP sem compressão das entradas, com o
// conteúdo de verdade em `canvas.fig`. Dentro dele: o magic
// "fig-kiwi", a versão em u32 little-endian e chunks prefixados
// pelo tamanho — o primeiro é o schema Kiwi comprimido, o segundo
// é a mensagem comprimida. Arquivo antigo comprime com deflate
// cru; arquivo novo, com zstd. A escrita usa deflate cru.

import * as zlib from "node:zlib";
import {
  decodeMessage,
  decodeSchema,
  encodeMessage,
  encodeSchema,
  type KiwiSchema,
  type KiwiValue,
} from "./kiwi.js";

export interface FigFile {
  mensagem: unknown;
  entries?: Map<string, Uint8Array>;
  /**
   * Schema kiwi embutido no arquivo, decodificado. E o caminho de
   * descoberta do formato: ler um .fig qualquer expoe nome, kind e
   * id de todos os campos, mesmo os que esta emissao nao escreve —
   * schema incompleto se resolve lendo schema, nao esperando login.
   */
  schema: KiwiSchema;
}

const CANVAS_ENTRY = "canvas.fig";
const CANVAS_MAGIC = "fig-kiwi";
const CANVAS_HEADER_BYTES = 12; // magic (8) + versão u32 (4)

// Assinaturas dos registros do ZIP.
const ZIP_LOCAL_SIGNATURE = 0x04034b50;
const ZIP_CENTRAL_SIGNATURE = 0x02014b50;
const ZIP_END_SIGNATURE = 0x06054b50;
const ZIP_METHOD_DEFLATE = 8;
const ZIP_VERSION = 20;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function concatParts(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const joined = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    joined.set(part, offset);
    offset += part.length;
  }
  return joined;
}

function viewOf(data: Uint8Array): DataView {
  return new DataView(data.buffer, data.byteOffset, data.byteLength);
}

/**
 * Descomprime um chunk do canvas. Tenta deflate cru primeiro;
 * falhando, cai para zstd quando o Node expõe a função.
 */
function inflateChunk(chunk: Uint8Array): Uint8Array {
  try {
    return zlib.inflateRawSync(chunk);
  } catch {
    const zstd = (
      zlib as {
        zstdDecompressSync?: (data: Uint8Array) => Uint8Array;
      }
    ).zstdDecompressSync;
    if (zstd) return zstd(chunk);
    throw new Error(
      "chunk .fig não é deflate e este Node não tem zstdDecompressSync",
    );
  }
}

/**
 * Lê as entradas do ZIP pelo diretório central, no fim do arquivo.
 * É o único caminho que funciona no .fig real: lá o header local
 * grava tamanhos zerados e os dados vêm seguidos de um descritor,
 * então os tamanhos confiáveis são os do diretório central.
 */
function unzipEntries(data: Uint8Array): Map<string, Uint8Array> {
  const view = viewOf(data);

  // O registro final tem 22 bytes mais um comentário opcional de
  // até 65535; a busca anda para trás dentro dessa janela.
  let endRecord = -1;
  const earliest = Math.max(0, data.length - 65557);
  for (let at = data.length - 22; at >= earliest; at--) {
    if (view.getUint32(at, true) === ZIP_END_SIGNATURE) {
      endRecord = at;
      break;
    }
  }
  if (endRecord < 0) throw new Error(".fig: ZIP sem diretório central");

  const entryCount = view.getUint16(endRecord + 10, true);
  let cursor = view.getUint32(endRecord + 16, true);
  const entries = new Map<string, Uint8Array>();

  for (let index = 0; index < entryCount; index++) {
    if (view.getUint32(cursor, true) !== ZIP_CENTRAL_SIGNATURE) break;
    const method = view.getUint16(cursor + 10, true);
    const storedSize = view.getUint32(cursor + 20, true);
    const nameSize = view.getUint16(cursor + 28, true);
    const extraSize = view.getUint16(cursor + 30, true);
    const commentSize = view.getUint16(cursor + 32, true);
    const localOffset = view.getUint32(cursor + 42, true);
    const name = textDecoder.decode(
      data.subarray(cursor + 46, cursor + 46 + nameSize),
    );

    // Os dados ficam depois do header local, cujo nome e extra
    // podem ter tamanhos próprios: pula os dois para achar o início.
    const localNameSize = view.getUint16(localOffset + 26, true);
    const localExtraSize = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localNameSize + localExtraSize;
    const stored = data.subarray(dataStart, dataStart + storedSize);

    if (!name.endsWith("/")) {
      entries.set(
        name,
        method === ZIP_METHOD_DEFLATE ? zlib.inflateRawSync(stored) : stored,
      );
    }
    cursor += 46 + nameSize + extraSize + commentSize;
  }

  if (entries.size === 0) throw new Error(".fig: ZIP sem entries legíveis");
  return entries;
}

// Tabela do CRC-32 do ZIP (polinômio refletido 0xEDB88320), montada
// uma vez: cada entrada guarda o CRC dos dados sem compressão.
const CRC_TABLE: Uint32Array = (() => {
  const table = new Uint32Array(256);
  for (let value = 0; value < 256; value++) {
    let crc = value;
    for (let bit = 0; bit < 8; bit++)
      crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
    table[value] = crc >>> 0;
  }
  return table;
})();

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of data)
    crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function localHeader(nameSize: number, crc: number, size: number): Uint8Array {
  const header = new DataView(new ArrayBuffer(30));
  header.setUint32(0, ZIP_LOCAL_SIGNATURE, true);
  header.setUint16(4, ZIP_VERSION, true);
  header.setUint32(14, crc, true);
  header.setUint32(18, size, true);
  header.setUint32(22, size, true);
  header.setUint16(26, nameSize, true);
  return new Uint8Array(header.buffer);
}

function centralHeader(
  nameSize: number,
  crc: number,
  size: number,
  localOffset: number,
): Uint8Array {
  const header = new DataView(new ArrayBuffer(46));
  header.setUint32(0, ZIP_CENTRAL_SIGNATURE, true);
  header.setUint16(4, ZIP_VERSION, true);
  header.setUint16(6, ZIP_VERSION, true);
  header.setUint32(16, crc, true);
  header.setUint32(20, size, true);
  header.setUint32(24, size, true);
  header.setUint16(28, nameSize, true);
  header.setUint32(42, localOffset, true);
  return new Uint8Array(header.buffer);
}

/** Monta o ZIP gravando cada entrada como está (método STORE). */
function zipEntries(entries: Map<string, Uint8Array>): Uint8Array {
  const body: Uint8Array[] = [];
  const directory: Uint8Array[] = [];
  let offset = 0;

  for (const [name, data] of entries) {
    const nameBytes = textEncoder.encode(name);
    const crc = crc32(data);
    body.push(localHeader(nameBytes.length, crc, data.length), nameBytes, data);
    directory.push(
      centralHeader(nameBytes.length, crc, data.length, offset),
      nameBytes,
    );
    offset += 30 + nameBytes.length + data.length;
  }

  const directorySize = directory.reduce((sum, part) => sum + part.length, 0);
  const endRecord = new DataView(new ArrayBuffer(22));
  endRecord.setUint32(0, ZIP_END_SIGNATURE, true);
  endRecord.setUint16(8, entries.size, true);
  endRecord.setUint16(10, entries.size, true);
  endRecord.setUint32(12, directorySize, true);
  endRecord.setUint32(16, offset, true);

  return concatParts([...body, ...directory, new Uint8Array(endRecord.buffer)]);
}

/**
 * Lê um .fig: devolve as entradas do ZIP e a mensagem do canvas.
 * Com `rootType`, a mensagem vem decodificada contra essa
 * definição do schema embutido; sem ele, vem nos bytes crus do
 * chunk já descomprimido.
 */
export function readFig(data: Uint8Array, rootType?: string): FigFile {
  const entries = unzipEntries(data);
  const canvas = entries.get(CANVAS_ENTRY);
  if (!canvas) throw new Error(".fig: sem canvas.fig");

  const magic = textDecoder.decode(canvas.subarray(0, 8));
  if (magic !== CANVAS_MAGIC)
    throw new Error(`.fig: magic inexpected ${magic}`);

  const view = viewOf(canvas);
  // A versão é lida para validar o cabeçalho inteiro; o contrato
  // de leitura não a expõe, quem escreve informa a sua.
  view.getUint32(8, true);

  const chunks: Uint8Array[] = [];
  let cursor = CANVAS_HEADER_BYTES;
  while (cursor + 4 <= canvas.length) {
    const chunkSize = view.getUint32(cursor, true);
    cursor += 4;
    chunks.push(inflateChunk(canvas.subarray(cursor, cursor + chunkSize)));
    cursor += chunkSize;
  }
  const [schemaChunk, messageChunk] = chunks;
  if (!schemaChunk || !messageChunk)
    throw new Error(".fig: chunks insuficientes");

  // O schema é decodificado mesmo sem tipo raiz: chunk de schema
  // corrompido é erro de leitura, não detalhe ignorável.
  const schema = decodeSchema(schemaChunk);
  const mensagem = rootType
    ? decodeMessage(schema, rootType, messageChunk)
    : messageChunk;
  return { mensagem, entries, schema };
}

// PNG 1x1 mínimo que acompanha o arquivo como thumbnail.
const THUMBNAIL_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=";

function buildCanvas(
  schemaChunk: Uint8Array,
  messageChunk: Uint8Array,
  version: number,
): Uint8Array {
  const canvas = new Uint8Array(
    CANVAS_HEADER_BYTES + 4 + schemaChunk.length + 4 + messageChunk.length,
  );
  canvas.set(textEncoder.encode(CANVAS_MAGIC), 0);
  const view = viewOf(canvas);
  view.setUint32(8, version, true);
  view.setUint32(CANVAS_HEADER_BYTES, schemaChunk.length, true);
  canvas.set(schemaChunk, CANVAS_HEADER_BYTES + 4);
  const messageAt = CANVAS_HEADER_BYTES + 4 + schemaChunk.length;
  view.setUint32(messageAt, messageChunk.length, true);
  canvas.set(messageChunk, messageAt + 4);
  return canvas;
}

function buildMeta(fileName: string): Uint8Array {
  const meta = {
    client_meta: {
      background_color: {
        r: 0.11764705926179886,
        g: 0.11764705926179886,
        b: 0.11764705926179886,
        a: 1,
      },
      thumbnail_size: { width: 1, height: 1 },
    },
    file_name: fileName,
  };
  return textEncoder.encode(JSON.stringify(meta));
}

/**
 * Escreve um .fig completo: canvas com schema e mensagem
 * comprimidos em deflate cru, thumbnail e meta.json. Entradas
 * extras entram depois e substituem uma de mesmo nome no lugar
 * dela, sem mudar a ordem das demais.
 */
export function writeFig(
  schema: KiwiSchema,
  rootType: string,
  message: KiwiValue,
  version = 101,
  extras?: Map<string, Uint8Array>,
  fileName = "briefingjs",
): Uint8Array {
  const canvas = buildCanvas(
    zlib.deflateRawSync(encodeSchema(schema)),
    zlib.deflateRawSync(encodeMessage(schema, rootType, message)),
    version,
  );
  const entries = new Map<string, Uint8Array>([
    [CANVAS_ENTRY, canvas],
    [
      "thumbnail.png",
      new Uint8Array(Buffer.from(THUMBNAIL_PNG_BASE64, "base64")),
    ],
    ["meta.json", buildMeta(fileName)],
  ]);
  if (extras) for (const [name, data] of extras) entries.set(name, data);
  return zipEntries(entries);
}
