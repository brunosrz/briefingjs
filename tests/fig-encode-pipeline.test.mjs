import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inflateRawSync } from "node:zlib";
import { decompress } from "fzstd";
import { compileSchema, encodeBinarySchema, parseSchema } from "kiwi-schema";
import { inspectFigArchive } from "../src/emit/fig-archive.ts";
import { prepareFigArchive } from "../src/emit/fig-archive-write.ts";
import { encodeFigContainer } from "../src/emit/fig-container.ts";
import { readFigSchema } from "../src/emit/fig-schema.ts";
import { encodeKiwiMessage } from "../src/emit/kiwi-encode.ts";

const schema = parseSchema(
  "enum NodeType { DOCUMENT = 1; CANVAS = 2; } struct GUID { uint sessionID; uint localID; } message NodeChange { GUID guid = 1; NodeType type = 2; string name = 3; } message Message { NodeChange[] nodeChanges = 1; }",
);
const definition = encodeBinarySchema(schema);
const fields = (entries) => ({ kind: "fields", entries });
const num = (value) => ({ kind: "number", value });
const value = fields([
  [
    "nodeChanges",
    {
      kind: "array",
      values: [
        fields([
          [
            "guid",
            fields([
              ["sessionID", num(0)],
              ["localID", num(1)],
            ]),
          ],
          ["type", { kind: "enum", value: "CANVAS" }],
          ["name", { kind: "string", value: "Teste" }],
        ]),
      ],
    },
  ],
]);
const limits = {
  maxContainerBytes: 10240,
  maxChunkBytes: 8192,
  maxInflatedBytes: 8192,
  maxSchemaBytes: 4096,
  maxWindowBytes: 4096,
  maxZstdBlocks: 10,
  maxChunks: 2,
};

test("schema e mensagem sintética percorrem encoder e leitor Kiwi independente", () => {
  const parsed = readFigSchema(definition, {
    maxBytes: 4096,
    maxDefinitions: 100,
    maxFields: 100,
  });
  expect(parsed.ok).toBe(true);
  const message = encodeKiwiMessage(parsed.definitions, value, {
    maxBytes: 4096,
    maxDepth: 20,
    maxValues: 100,
    maxArrayLength: 50,
    maxStringBytes: 500,
  });
  expect(message.ok).toBe(true);
  const result = encodeFigContainer(
    {
      version: 101,
      schema: definition,
      message: message.bytes,
      extraChunks: [],
    },
    limits,
  );
  expect(result.ok).toBe(true);
  const buf = Buffer.from(result.bytes);
  const schemaLength = buf.readUInt32LE(12);
  const afterSchema = 16 + schemaLength;
  const msgLength = buf.readUInt32LE(afterSchema);
  expect(inflateRawSync(buf.subarray(16, afterSchema))).toEqual(
    Buffer.from(definition),
  );
  const decoded = compileSchema(schema).decodeMessage(
    decompress(buf.subarray(afterSchema + 4, afterSchema + 4 + msgLength)),
  );
  expect(decoded).toEqual({
    nodeChanges: [
      { guid: { sessionID: 0, localID: 1 }, type: "CANVAS", name: "Teste" },
    ],
  });
});

test("mensagem sintética percorre escrita ZIP e inspeção independente do canvas", async () => {
  const parsed = readFigSchema(definition, {
    maxBytes: 4096,
    maxDefinitions: 100,
    maxFields: 100,
  });
  const message = encodeKiwiMessage(parsed.definitions, value, {
    maxBytes: 4096,
    maxDepth: 20,
    maxValues: 100,
    maxArrayLength: 50,
    maxStringBytes: 500,
  });
  const canvas = encodeFigContainer(
    {
      version: 101,
      schema: definition,
      message: message.bytes,
      extraChunks: [],
    },
    limits,
  );
  const thumb = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aNQAAAABJRU5ErkJggg==",
    "base64",
  );
  const archive = prepareFigArchive(
    { canvas: canvas.bytes, thumbnail: thumb, fileName: "Teste", images: [] },
    {
      maxArchiveBytes: 16384,
      maxEntryBytes: 8192,
      maxEntries: 5,
      chunkBytes: 256,
    },
  );
  expect(archive.ok).toBe(true);
  const chunks = [];
  for await (const chunk of archive.chunks) chunks.push(chunk);
  const dir = mkdtempSync(join(tmpdir(), "briefing-fig-pipeline-"));
  try {
    const path = join(dir, "out.fig");
    writeFileSync(path, Buffer.concat(chunks));
    expect(
      await inspectFigArchive(path, {
        maxArchiveBytes: 16384,
        maxEntries: 5,
        maxCanvasBytes: 8192,
        container: limits,
        schema: { maxBytes: 4096, maxDefinitions: 100, maxFields: 100 },
        message: {
          maxBytes: 4096,
          maxDepth: 20,
          maxValues: 100,
          maxArrayLength: 50,
          maxStringBytes: 500,
          maxByteArrayBytes: 500,
          maxNodeRecords: 50,
        },
      }),
    ).toMatchObject({
      ok: true,
      message: {
        nodeChangesCoverage: "present",
        nodeChangeRecords: 1,
        nodeTypes: [{ name: "CANVAS", count: 1 }],
      },
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
