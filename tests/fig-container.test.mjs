import { expect, test } from "bun:test";
import { decompress } from "fzstd";
import {
  decodeFigContainer,
  encodeFigContainer,
} from "../src/emit/fig-container.ts";
import { makeFigContainer, rawZstdFrame } from "./fig-test-support.mjs";

const limits = {
  maxContainerBytes: 1024,
  maxChunkBytes: 512,
  maxInflatedBytes: 512,
  maxSchemaBytes: 512,
  maxWindowBytes: 512,
  maxZstdBlocks: 100,
  maxChunks: 4,
};
const data = {
  version: 101,
  schema: new Uint8Array([1, 2, 3]),
  message: new Uint8Array([4, 5, 6, 7]),
  extraChunks: [new Uint8Array([8, 9])],
};
test("escreve envelope determinístico que o leitor independente do contrato aceita", () => {
  const encoded = encodeFigContainer(data, limits);
  expect(encoded.ok).toBe(true);
  expect(decodeFigContainer(encoded.bytes, limits)).toEqual({
    ok: true,
    ...data,
  });
  expect(encodeFigContainer(data, limits)).toEqual(encoded);
});
test("mensagem escrita usa frame Zstandard decodificável por outra implementação", () => {
  const encoded = encodeFigContainer(data, limits);
  expect(encoded.ok).toBe(true);
  const bytes = Buffer.from(encoded.bytes);
  const schemaLength = bytes.readUInt32LE(12);
  const pos = 16 + schemaLength;
  const length = bytes.readUInt32LE(pos);
  const chunk = bytes.subarray(pos + 4, pos + 4 + length);
  expect([...chunk.subarray(0, 4)]).toEqual([0x28, 0xb5, 0x2f, 0xfd]);
  expect(decompress(chunk)).toEqual(data.message);
});
test("escrita limita janela e blocos Zstandard sem retornar bytes", () => {
  const large = { ...data, message: new Uint8Array(140000).fill(42) };
  const roomy = {
    ...limits,
    maxContainerBytes: 200000,
    maxChunkBytes: 200000,
    maxInflatedBytes: 200000,
    maxSchemaBytes: 512,
    maxWindowBytes: 131072,
    maxZstdBlocks: 3,
  };
  const encoded = encodeFigContainer(large, roomy);
  expect(encoded.ok).toBe(true);
  expect(decodeFigContainer(encoded.bytes, roomy)).toEqual({
    ok: true,
    ...large,
  });
  expect(
    encodeFigContainer(large, { ...roomy, maxZstdBlocks: 1 }),
  ).toMatchObject({ ok: false, code: "FIG_ZSTD_BLOCK_LIMIT" });
  expect(
    encodeFigContainer(large, { ...roomy, maxWindowBytes: 512 }),
  ).toMatchObject({ ok: false, code: "FIG_ZSTD_WINDOW_LIMIT" });
});
test("não escreve envelope vazio, versão inválida ou além dos limites", () => {
  expect(
    encodeFigContainer({ ...data, version: 4294967296 }, limits),
  ).toMatchObject({ ok: false, code: "FIG_VERSION_INVALID" });
  expect(
    encodeFigContainer({ ...data, schema: new Uint8Array() }, limits),
  ).toMatchObject({ ok: false, code: "FIG_REQUIRED_DATA_EMPTY" });
  expect(
    encodeFigContainer(data, { ...limits, maxContainerBytes: 12 }),
  ).toMatchObject({ ok: false, code: "FIG_CONTAINER_LIMIT" });
  expect(
    encodeFigContainer(data, { ...limits, maxInflatedBytes: 3 }),
  ).toMatchObject({ ok: false, code: "FIG_INFLATED_LIMIT" });
});
test("lê versão, chunks comprimidos e extras de envelope fig-kiwi", () => {
  expect(decodeFigContainer(makeFigContainer(data), limits)).toEqual({
    ok: true,
    ...data,
  });
});
test("rejeita magic, comprimentos truncados e limites", () => {
  const bytes = makeFigContainer(data);
  const wrong = bytes.slice();
  wrong[0] = 0;
  expect(decodeFigContainer(wrong, limits)).toMatchObject({
    ok: false,
    code: "FIG_INVALID_MAGIC",
  });
  expect(decodeFigContainer(bytes.slice(0, -1), limits)).toMatchObject({
    ok: false,
    code: "FIG_TRUNCATED_CHUNK",
  });
  expect(
    decodeFigContainer(bytes, { ...limits, maxContainerBytes: 8 }),
  ).toMatchObject({ ok: false, code: "FIG_CONTAINER_LIMIT" });
  expect(
    decodeFigContainer(bytes, { ...limits, maxInflatedBytes: 2 }),
  ).toMatchObject({ ok: false, code: "FIG_INFLATED_LIMIT" });
});
test("não descomprime sem limite e rejeita zstd truncado", () => {
  const large = makeFigContainer({
    ...data,
    message: new Uint8Array(400).fill(65),
  });
  expect(
    decodeFigContainer(large, { ...limits, maxInflatedBytes: 100 }),
  ).toMatchObject({ ok: false, code: "FIG_INFLATED_LIMIT" });
  const zstd = makeFigContainer({
    ...data,
    messageChunk: new Uint8Array([0x28, 0xb5, 0x2f, 0xfd]),
  });
  expect(decodeFigContainer(zstd, limits)).toMatchObject({
    ok: false,
    code: "FIG_ZSTD_FRAME_INVALID",
  });
});

test("decodifica mensagem Zstandard no envelope fig-kiwi", () => {
  const encoded = makeFigContainer({
    ...data,
    messageChunk: rawZstdFrame(data.message),
  });
  expect(decodeFigContainer(encoded, limits)).toEqual({ ok: true, ...data });
});
test("não aceita lixo depois de um stream comprimido dentro do chunk", () => {
  const original = Buffer.from(makeFigContainer(data));
  const length = original.readUInt32LE(12);
  const end = 16 + length;
  const forged = Buffer.concat([
    original.subarray(0, end),
    Buffer.from([0x42]),
    original.subarray(end),
  ]);
  forged.writeUInt32LE(length + 1, 12);
  expect(decodeFigContainer(forged, limits)).toMatchObject({
    ok: false,
    code: "FIG_COMPRESSION_INVALID",
  });
});
