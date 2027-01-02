import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compileSchema, encodeBinarySchema, parseSchema } from "kiwi-schema";
import { prepareFigArchive } from "../src/emit/fig-archive-write.ts";
import { makeFigContainer } from "./fig-test-support.mjs";

const source = (id) =>
  `enum NodeType { CANVAS = 2; } struct GUID { uint sessionID; uint localID; } message NodeChange { GUID guid = 1; NodeType type = ${id === 2 ? 3 : 2}; string name = ${id}; } message Message { NodeChange[] nodeChanges = 1; }`;
async function fixture(dir, name, id) {
  const schema = parseSchema(source(id)),
    bytes = encodeBinarySchema(schema),
    message = compileSchema(schema).encodeMessage({ nodeChanges: [] });
  const canvas = makeFigContainer({
    version: 101,
    schema: bytes,
    message,
    extraChunks: [],
  });
  const thumbnail = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aNQAAAABJRU5ErkJggg==",
    "base64",
  );
  const result = prepareFigArchive(
    { canvas, thumbnail, fileName: "Fixture", images: [] },
    {
      maxArchiveBytes: 32768,
      maxEntryBytes: 16384,
      maxEntries: 5,
      chunkBytes: 1024,
    },
  );
  if (!result.ok) throw Error(result.code);
  const chunks = [];
  for await (const c of result.chunks) chunks.push(c);
  const path = join(dir, name);
  writeFileSync(path, Buffer.concat(chunks));
  return path;
}
const run = (...args) =>
  spawnSync("bun", ["tools/fig-schema.mjs", ...args], { encoding: "utf8" });
test("inspeciona o schema da emissão e compara campos com outra emissão", async () => {
  const dir = mkdtempSync(join(tmpdir(), "briefing-schema-"));
  try {
    const first = await fixture(dir, "first.fig", 3),
      same = await fixture(dir, "same.fig", 3),
      changed = await fixture(dir, "changed.fig", 2);
    const show = run(first, "NodeChange");
    expect(show.status).toBe(0);
    const displayed = JSON.parse(show.stdout);
    expect(displayed.definitions).toEqual([
      expect.objectContaining({
        name: "NodeChange",
        fields: expect.arrayContaining([
          expect.objectContaining({ name: "name", value: 3 }),
        ]),
      }),
    ]);
    const equal = run(first, "NodeChange", "--compare", same);
    expect(equal.status).toBe(0);
    expect(JSON.parse(equal.stdout).differences).toEqual([]);
    const diff = run(first, "NodeChange", "--compare", changed);
    expect(diff.status).toBe(1);
    expect(JSON.parse(diff.stdout).differences).toContainEqual(
      expect.objectContaining({
        definition: "NodeChange",
        field: "name",
        kind: "field-changed",
      }),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
test("recusa arquivo inválido e definição inexistente com erro nomeado", async () => {
  const dir = mkdtempSync(join(tmpdir(), "briefing-schema-"));
  try {
    const file = await fixture(dir, "first.fig", 3);
    expect(run(file, "NoSuchDefinition").stderr).toContain(
      "FIG_SCHEMA_DEFINITION_MISSING",
    );
    expect(run(join(dir, "missing.fig")).stderr).toContain(
      "FIG_ARCHIVE_INVALID",
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
