// Contêiner .fig: ZIP (STORE) com canvas.fig dentro — magic
// "fig-kiwi", versão u32 LE e chunks com tamanho prefixado:
// chunk 0 = schema kiwi comprimido, chunk 1 = mensagem comprimida
// (deflate raw nos arquivos antigos, zstd nos novos).

import { createRequire } from "node:module";
import { deflateRawSync, inflateRawSync } from "node:zlib";
import {
  codificarMensagem,
  codificarSchema,
  decodificarMensagem,
  decodificarSchema,
  type SchemaKiwi,
  type ValorKiwi,
} from "./kiwi.js";

export interface ArquivoFig {
  versao: number;
  schema: SchemaKiwi;
  // Mensagem bruta decodificada contra a definição raiz pedida,
  // ou os bytes quando a raiz não é conhecida.
  mensagem: ValorKiwi | Uint8Array;
  entradas: Map<string, Uint8Array>;
}

function descomprimir(dados: Uint8Array): Uint8Array {
  try {
    return inflateRawSync(dados);
  } catch {
    // zstd (arquivos novos): Node recente expõe em zlib.
    const zlib = createRequire(import.meta.url)("node:zlib") as Record<
      string,
      unknown
    >;
    const zstd = zlib.zstdDecompressSync as
      | ((d: Uint8Array) => Uint8Array)
      | undefined;
    if (zstd) return zstd(dados);
    throw new Error(
      "chunk .fig não é deflate e este Node não tem zstdDecompressSync",
    );
  }
}

function lerZip(dados: Uint8Array): Map<string, Uint8Array> {
  // Pelo diretório central (EOCD no fim): o .fig real grava os
  // tamanhos zerados no header local com data descriptor depois
  // dos dados (flag bit 3) — ler sequencial não funciona nele.
  const view = new DataView(dados.buffer, dados.byteOffset, dados.byteLength);
  let eocd = -1;
  for (let i = dados.length - 22; i >= Math.max(0, dados.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error(".fig: ZIP sem diretório central");
  const total = view.getUint16(eocd + 10, true);
  let pos = view.getUint32(eocd + 16, true);
  const entradas = new Map<string, Uint8Array>();
  for (let i = 0; i < total; i++) {
    if (view.getUint32(pos, true) !== 0x02014b50) break;
    const metodo = view.getUint16(pos + 10, true);
    const tamanhoComprimido = view.getUint32(pos + 20, true);
    const nomeLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const comentarioLen = view.getUint16(pos + 32, true);
    const offsetLocal = view.getUint32(pos + 42, true);
    const nome = new TextDecoder().decode(
      dados.subarray(pos + 46, pos + 46 + nomeLen),
    );
    const nomeLocalLen = view.getUint16(offsetLocal + 26, true);
    const extraLocalLen = view.getUint16(offsetLocal + 28, true);
    const inicio = offsetLocal + 30 + nomeLocalLen + extraLocalLen;
    const bruto = dados.subarray(inicio, inicio + tamanhoComprimido);
    if (!nome.endsWith("/"))
      entradas.set(nome, metodo === 8 ? inflateRawSync(bruto) : bruto);
    pos += 46 + nomeLen + extraLen + comentarioLen;
  }
  if (!entradas.size) throw new Error(".fig: ZIP sem entradas legíveis");
  return entradas;
}

const CRC_TABELA = (() => {
  const tabela = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    tabela[n] = c >>> 0;
  }
  return tabela;
})();

function crc32(dados: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of dados) c = (CRC_TABELA[(c ^ b) & 0xff] ?? 0) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function escreverZip(entradas: Map<string, Uint8Array>): Uint8Array {
  const partes: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const [nome, dados] of entradas) {
    const nomeBytes = new TextEncoder().encode(nome);
    const crc = crc32(dados);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, dados.length, true);
    local.setUint32(22, dados.length, true);
    local.setUint16(26, nomeBytes.length, true);
    partes.push(new Uint8Array(local.buffer), nomeBytes, dados);

    const dir = new DataView(new ArrayBuffer(46));
    dir.setUint32(0, 0x02014b50, true);
    dir.setUint16(4, 20, true);
    dir.setUint16(6, 20, true);
    dir.setUint32(16, crc, true);
    dir.setUint32(20, dados.length, true);
    dir.setUint32(24, dados.length, true);
    dir.setUint16(28, nomeBytes.length, true);
    dir.setUint32(42, offset, true);
    central.push(new Uint8Array(dir.buffer), nomeBytes);
    offset += 30 + nomeBytes.length + dados.length;
  }
  const tamanhoCentral = central.reduce((s, p) => s + p.length, 0);
  const fim = new DataView(new ArrayBuffer(22));
  fim.setUint32(0, 0x06054b50, true);
  fim.setUint16(8, entradas.size, true);
  fim.setUint16(10, entradas.size, true);
  fim.setUint32(12, tamanhoCentral, true);
  fim.setUint32(16, offset, true);
  const todas = [...partes, ...central, new Uint8Array(fim.buffer)];
  const total = todas.reduce((s, p) => s + p.length, 0);
  const saida = new Uint8Array(total);
  let pos = 0;
  for (const parte of todas) {
    saida.set(parte, pos);
    pos += parte.length;
  }
  return saida;
}

export function lerFig(dados: Uint8Array, tipoRaiz?: string): ArquivoFig {
  const entradas = lerZip(dados);
  const canvas = entradas.get("canvas.fig");
  if (!canvas) throw new Error(".fig: sem canvas.fig");
  const magic = new TextDecoder().decode(canvas.subarray(0, 8));
  if (magic !== "fig-kiwi") throw new Error(`.fig: magic inesperado ${magic}`);
  const view = new DataView(
    canvas.buffer,
    canvas.byteOffset,
    canvas.byteLength,
  );
  const versao = view.getUint32(8, true);
  let pos = 12;
  const chunks: Uint8Array[] = [];
  while (pos + 4 <= canvas.length) {
    const tamanho = view.getUint32(pos, true);
    pos += 4;
    chunks.push(descomprimir(canvas.subarray(pos, pos + tamanho)));
    pos += tamanho;
  }
  if (chunks.length < 2) throw new Error(".fig: chunks insuficientes");
  const [chunkSchema, chunkMensagem] = chunks;
  if (!chunkSchema || !chunkMensagem)
    throw new Error(".fig: chunks insuficientes");
  const schema = decodificarSchema(chunkSchema);
  const mensagem = tipoRaiz
    ? decodificarMensagem(schema, tipoRaiz, chunkMensagem)
    : chunkMensagem;
  return { versao, schema, mensagem, entradas };
}

export function escreverFig(
  schema: SchemaKiwi,
  tipoRaiz: string,
  mensagem: ValorKiwi,
  versao = 101,
  extras?: Map<string, Uint8Array>,
  nomeArquivo = "briefing",
): Uint8Array {
  const schemaBytes = deflateRawSync(codificarSchema(schema));
  const mensagemBytes = deflateRawSync(
    codificarMensagem(schema, tipoRaiz, mensagem),
  );
  const canvas = new Uint8Array(
    12 + 4 + schemaBytes.length + 4 + mensagemBytes.length,
  );
  canvas.set(new TextEncoder().encode("fig-kiwi"), 0);
  const view = new DataView(canvas.buffer);
  view.setUint32(8, versao, true);
  view.setUint32(12, schemaBytes.length, true);
  canvas.set(schemaBytes, 16);
  const pos2 = 16 + schemaBytes.length;
  view.setUint32(pos2, mensagemBytes.length, true);
  canvas.set(mensagemBytes, pos2 + 4);
  const meta = JSON.stringify({
    client_meta: {
      background_color: {
        r: 0.11764705926179886,
        g: 0.11764705926179886,
        b: 0.11764705926179886,
        a: 1,
      },
      thumbnail_size: { width: 1, height: 1 },
    },
    file_name: nomeArquivo,
  });
  const entradas = new Map<string, Uint8Array>([
    ["canvas.fig", canvas],
    // thumbnail 1x1 PNG mínimo
    [
      "thumbnail.png",
      Uint8Array.from(
        atob(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=",
        ),
        (c) => c.charCodeAt(0),
      ),
    ],
    ["meta.json", new TextEncoder().encode(meta)],
  ]);
  if (extras) for (const [k, v] of extras) entradas.set(k, v);
  return escreverZip(entradas);
}
