import { expect, test } from "bun:test";
import { constants, zstdCompressSync } from "node:zlib";
import { decompressFigZstd } from "../src/emit/fig-zstd.ts";

function rawFrame(payload) {
  if (payload.length > 255) throw new Error("fixture too large");
  const header = Buffer.from([0x28, 0xb5, 0x2f, 0xfd, 0x20, payload.length]);
  const block = Buffer.alloc(3);
  block.writeUIntLE((payload.length << 3) | 1, 0, 3);
  return new Uint8Array(Buffer.concat([header, block, Buffer.from(payload)]));
}
const limits = { maxOutputBytes: 1024, maxWindowBytes: 1024, maxBlocks: 100 };
test("decodifica frame Zstandard sem checksum e respeita conteúdo", () => {
  const data = new Uint8Array([1, 2, 3, 4, 5]);
  expect(decompressFigZstd(rawFrame(data), limits)).toEqual({
    ok: true,
    bytes: data,
  });
});

test("decodifica frames comprimidos multibloco gerados por implementação independente", () => {
  let state = 17;
  const data = Uint8Array.from({ length: 300000 }, () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state >>> 24;
  });
  const compressed = zstdCompressSync(data);
  expect(
    decompressFigZstd(compressed, {
      maxOutputBytes: 400000,
      maxWindowBytes: 400000,
      maxBlocks: 100,
    }),
  ).toEqual({ ok: true, bytes: data });
});
test("rejeita janela, saída e quantidade de bytes acima dos limites", () => {
  const frame = rawFrame(new Uint8Array(10).fill(7));
  expect(
    decompressFigZstd(frame, { ...limits, maxOutputBytes: 5 }),
  ).toMatchObject({ ok: false, code: "FIG_INFLATED_LIMIT" });
  expect(
    decompressFigZstd(frame, { ...limits, maxWindowBytes: 5 }),
  ).toMatchObject({ ok: false, code: "FIG_ZSTD_WINDOW_LIMIT" });
  const oversizedWindow = new Uint8Array([
    0x28, 0xb5, 0x2f, 0xfd, 0x00, 0xf8, 0x01, 0x00, 0x00,
  ]);
  expect(decompressFigZstd(oversizedWindow, limits)).toMatchObject({
    ok: false,
    code: "FIG_ZSTD_WINDOW_LIMIT",
  });
});
test("rejeita dados extras, checksum truncado, dicionário e frames truncados", () => {
  const frame = rawFrame(new Uint8Array([1, 2]));
  expect(
    decompressFigZstd(new Uint8Array([...frame, 1]), limits),
  ).toMatchObject({ ok: false, code: "FIG_ZSTD_TRAILING_DATA" });
  const checksum = frame.slice();
  checksum[4] |= 4;
  expect(decompressFigZstd(checksum, limits)).toMatchObject({
    ok: false,
    code: "FIG_ZSTD_FRAME_INVALID",
  });
  const dictionary = frame.slice();
  dictionary[4] |= 1;
  expect(decompressFigZstd(dictionary, limits)).toMatchObject({
    ok: false,
    code: "FIG_ZSTD_DICTIONARY_UNSUPPORTED",
  });
  expect(decompressFigZstd(frame.slice(0, -1), limits)).toMatchObject({
    ok: false,
    code: "FIG_ZSTD_FRAME_INVALID",
  });
});

test("limita saída quando frame não declara tamanho", () => {
  const frame = new Uint8Array([
    0x28, 0xb5, 0x2f, 0xfd, 0x00, 0x00, 0x51, 0x00, 0x00, 1, 2, 3, 4, 5, 6, 7,
    8, 9, 10,
  ]);
  expect(
    decompressFigZstd(frame, {
      maxOutputBytes: 5,
      maxWindowBytes: 1024,
      maxBlocks: 100,
    }),
  ).toMatchObject({ ok: false, code: "FIG_INFLATED_LIMIT" });
});

test("tamanho declarado incompatível é corrupção, não estouro do limite configurado", () => {
  const frame = rawFrame(new Uint8Array([1, 2]));
  frame[5] = 1;
  expect(decompressFigZstd(frame, limits)).toMatchObject({
    ok: false,
    code: "FIG_COMPRESSION_INVALID",
  });
});

test("limita quantidade de blocos mesmo quando não há saída", () => {
  const frame = new Uint8Array([
    0x28, 0xb5, 0x2f, 0xfd, 0x20, 0x00, 0, 0, 0, 0, 0, 0, 1, 0, 0,
  ]);
  expect(decompressFigZstd(frame, { ...limits, maxBlocks: 2 })).toMatchObject({
    ok: false,
    code: "FIG_ZSTD_BLOCK_LIMIT",
  });
});

test("valida checksum XXH64 de conteúdo e rejeita alteração no checksum", () => {
  const bytes = new TextEncoder().encode("hello");
  const raw = rawFrame(bytes);
  raw[4] |= 4;
  const valid = new Uint8Array([...raw, 0xa3, 0x6d, 0x9f, 0x88]);
  expect(decompressFigZstd(valid, limits)).toEqual({ ok: true, bytes });
  const corrupted = valid.slice();
  corrupted[corrupted.length - 1] ^= 1;
  expect(decompressFigZstd(corrupted, limits)).toMatchObject({
    ok: false,
    code: "FIG_ZSTD_CHECKSUM_MISMATCH",
  });
});

test("checksum incremental funciona em múltiplos blocos de outra implementação", () => {
  let state = 197;
  const bytes = Uint8Array.from({ length: 300000 }, () => {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;
    return state >>> 24;
  });
  const encoded = zstdCompressSync(bytes, {
    params: { [constants.ZSTD_c_checksumFlag]: 1 },
  });
  expect(
    decompressFigZstd(encoded, {
      maxOutputBytes: 400000,
      maxWindowBytes: 400000,
      maxBlocks: 100,
    }),
  ).toEqual({ ok: true, bytes });
});

test("valida checksum de mensagem vazia sem inventar byte", () => {
  const raw = rawFrame(new Uint8Array());
  raw[4] |= 4;
  const encoded = new Uint8Array([...raw, 0x99, 0xe9, 0xd8, 0x51]);
  expect(decompressFigZstd(encoded, limits)).toEqual({
    ok: true,
    bytes: new Uint8Array(),
  });
});
