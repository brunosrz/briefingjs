import { expect, test } from "bun:test";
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
