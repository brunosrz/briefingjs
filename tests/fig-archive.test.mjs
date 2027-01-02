import { afterEach, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { constants, zstdCompressSync } from "node:zlib";
import { encodeBinarySchema } from "kiwi-schema";
import { inspectFigArchive } from "../src/emit/fig-archive.ts";
import { makeFigContainer, rawZstdFrame } from "./fig-test-support.mjs";

const dirs = [];
afterEach(() => {
  for (const dir of dirs.splice(0))
    rmSync(dir, { recursive: true, force: true });
});
const limits = {
  maxArchiveBytes: 10000,
  maxEntries: 10,
  maxCanvasBytes: 1024,
  schema: { maxBytes: 256, maxDefinitions: 32, maxFields: 64 },
  message: {
    maxBytes: 512,
    maxDepth: 32,
    maxValues: 1000,
    maxArrayLength: 100,
    maxStringBytes: 128,
    maxByteArrayBytes: 256,
    maxNodeRecords: 100,
  },
  container: {
    maxContainerBytes: 1024,
    maxChunkBytes: 512,
    maxInflatedBytes: 512,
    maxSchemaBytes: 256,
    maxWindowBytes: 512,
    maxZstdBlocks: 100,
    maxChunks: 4,
  },
};
function zip(entries) {
  const dir = mkdtempSync(join(tmpdir(), "briefing-fig-"));
  dirs.push(dir);
  const path = join(dir, "sample.fig");
  const script = `import base64,json,sys,zipfile\nitems=json.load(sys.stdin)\nwith zipfile.ZipFile(sys.argv[1], 'w',zipfile.ZIP_DEFLATED) as z:\n for name,data in items: z.writestr(name,base64.b64decode(data))`;
  const proc = spawnSync("python3", ["-c", script, path], {
    input: JSON.stringify(
      entries.map(([name, data]) => [
        name,
        Buffer.from(data).toString("base64"),
      ]),
    ),
  });
  if (proc.status !== 0) throw new Error(proc.stderr.toString());
  return path;
}
function canvas() {
  return makeFigContainer({
    version: 101,
    schema: encodeBinarySchema({
      package: null,
      definitions: [
        { name: "Message", kind: "MESSAGE", line: 0, column: 0, fields: [] },
      ],
    }),
    message: new Uint8Array([0]),
    extraChunks: [],
  });
}

test("inspeciona canvas.fig dentro de ZIP sem extrair imagens", async () => {
  const path = zip([
    ["canvas.fig", canvas()],
    ["images/other", Buffer.from("image")],
  ]);
  expect(await inspectFigArchive(path, limits)).toMatchObject({
    ok: true,
    version: 101,
    schemaBytes: expect.any(Number),
    schema: {
      fieldCount: 0,
      definitions: [{ name: "Message", kind: "MESSAGE", fields: [] }],
    },
    messageBytes: 1,
    message: expect.objectContaining({
      ok: true,
      nodeChangeRecords: 0,
      nodeTypes: [],
    }),
    extraChunks: 0,
    limitations: [
      "FIG_SCHEMA_SEMANTICS_UNVERIFIED",
      "FIG_MESSAGE_CONTENT_NOT_INTERPRETED",
    ],
  });
});
test("rejeita arquivo sem canvas, com canvas duplicado ou acima do limite", async () => {
  expect(
    await inspectFigArchive("/não-precisa-existir", {
      ...limits,
      schema: { ...limits.schema, maxBytes: 0 },
    }),
  ).toMatchObject({ ok: false, code: "FIG_SCHEMA_LIMITS_INVALID" });
  expect(
    await inspectFigArchive(zip([["other", Buffer.from("x")]]), limits),
  ).toMatchObject({ ok: false, code: "FIG_ARCHIVE_CANVAS_MISSING" });
  expect(
    await inspectFigArchive(
      zip([
        ["canvas.fig", canvas()],
        ["canvas.fig", canvas()],
      ]),
      limits,
    ),
  ).toMatchObject({ ok: false, code: "FIG_ARCHIVE_CANVAS_DUPLICATE" });
  expect(
    await inspectFigArchive(zip([["canvas.fig", canvas()]]), {
      ...limits,
      maxCanvasBytes: 4,
    }),
  ).toMatchObject({ ok: false, code: "FIG_ARCHIVE_CANVAS_LIMIT" });
  expect(
    await inspectFigArchive(zip([["canvas.fig", canvas()]]), {
      ...limits,
      schema: { ...limits.schema, maxBytes: 4 },
    }),
  ).toMatchObject({ ok: false, code: "FIG_SCHEMA_BYTES_LIMIT" });
  expect(
    await inspectFigArchive(
      zip([
        ["canvas.fig", canvas()],
        ["meta.json", Buffer.from("{}")],
      ]),
      { ...limits, maxEntries: 1 },
    ),
  ).toMatchObject({ ok: false, code: "FIG_ARCHIVE_ENTRY_LIMIT" });
  expect(
    await inspectFigArchive(zip([["canvas.fig", canvas()]]), {
      ...limits,
      maxArchiveBytes: 20,
    }),
  ).toMatchObject({ ok: false, code: "FIG_ARCHIVE_SIZE_LIMIT" });
});
test("arquivos ZIP inválidos e caminhos inseguros falham sem gerar saída", async () => {
  const path = zip([["../canvas.fig", canvas()]]);
  expect(await inspectFigArchive(path, limits)).toMatchObject({
    ok: false,
    code: "FIG_ARCHIVE_INVALID",
  });
  expect(
    await inspectFigArchive("/caminho/inexistente.fig", limits),
  ).toMatchObject({ ok: false, code: "FIG_ARCHIVE_INVALID" });
});

test("rejeita canvas com CRC incorreto mesmo que a descompressão funcione", async () => {
  const path = zip([["canvas.fig", canvas()]]);
  const archive = readFileSync(path);
  const central = archive.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
  expect(central).toBeGreaterThanOrEqual(0);
  archive[central + 16] ^= 1;
  writeFileSync(path, archive);
  expect(await inspectFigArchive(path, limits)).toMatchObject({
    ok: false,
    code: "FIG_ARCHIVE_CRC_MISMATCH",
  });
});

test("rejeita mensagem inconsistente com o schema mesmo com CRC correto", async () => {
  const bad = makeFigContainer({
    version: 101,
    schema: encodeBinarySchema({
      package: null,
      definitions: [
        { name: "Message", kind: "MESSAGE", line: 0, column: 0, fields: [] },
      ],
    }),
    message: new Uint8Array([1, 0]),
    extraChunks: [],
  });
  expect(
    await inspectFigArchive(zip([["canvas.fig", bad]]), limits),
  ).toMatchObject({ ok: false, code: "KIWI_UNKNOWN_FIELD" });
});

test("CLI inspeciona arquivo .fig sem afirmar que schema ou Figma foram validados", () => {
  const path = zip([["canvas.fig", canvas()]]);
  const result = spawnSync(
    "bun",
    [resolve("src/cli/index.ts"), "inspect-fig", path],
    { encoding: "utf8" },
  );
  expect(result.status).toBe(0);
  expect(JSON.parse(result.stdout)).toMatchObject({
    ok: true,
    version: 101,
    limitations: [
      "FIG_SCHEMA_SEMANTICS_UNVERIFIED",
      "FIG_MESSAGE_CONTENT_NOT_INTERPRETED",
    ],
  });
});

test("CLI percorre mensagem Zstandard em arquivo .fig", () => {
  const schema = encodeBinarySchema({
    package: null,
    definitions: [
      { name: "Message", kind: "MESSAGE", line: 0, column: 0, fields: [] },
    ],
  });
  const message = new Uint8Array([0]);
  const archive = zip([
    [
      "canvas.fig",
      makeFigContainer({
        version: 101,
        schema,
        message,
        messageChunk: rawZstdFrame(message),
        extraChunks: [],
      }),
    ],
  ]);
  const run = spawnSync(
    "bun",
    [resolve("src/cli/index.ts"), "inspect-fig", archive],
    { encoding: "utf8" },
  );
  expect(run.status).toBe(0);
  expect(JSON.parse(run.stdout)).toMatchObject({
    ok: true,
    message: {
      ok: true,
      bytesRead: 1,
      nodeChangesCoverage: "absent-in-schema",
    },
  });
});

test("arquivo com checksum Zstandard inválido falha mesmo com CRC ZIP válido", async () => {
  const schema = encodeBinarySchema({
    package: null,
    definitions: [
      { name: "Message", kind: "MESSAGE", line: 0, column: 0, fields: [] },
    ],
  });
  const message = new Uint8Array([0]);
  const compressed = zstdCompressSync(message, {
    params: { [constants.ZSTD_c_checksumFlag]: 1 },
  });
  const valid = makeFigContainer({
    version: 101,
    schema,
    message,
    messageChunk: compressed,
    extraChunks: [],
  });
  expect(
    await inspectFigArchive(zip([["canvas.fig", valid]]), limits),
  ).toMatchObject({ ok: true });
  const broken = Uint8Array.from(compressed);
  broken[broken.length - 1] ^= 1;
  const invalid = makeFigContainer({
    version: 101,
    schema,
    message,
    messageChunk: broken,
    extraChunks: [],
  });
  expect(
    await inspectFigArchive(zip([["canvas.fig", invalid]]), limits),
  ).toMatchObject({ ok: false, code: "FIG_ZSTD_CHECKSUM_MISMATCH" });
});
