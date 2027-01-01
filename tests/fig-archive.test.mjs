import { afterEach, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { inspectFigArchive } from "../src/emit/fig-archive.ts";
import { makeFigContainer } from "./fig-test-support.mjs";

const dirs = [];
afterEach(() => {
  for (const dir of dirs.splice(0))
    rmSync(dir, { recursive: true, force: true });
});
const limits = {
  maxArchiveBytes: 10000,
  maxEntries: 10,
  maxCanvasBytes: 1024,
  container: {
    maxContainerBytes: 1024,
    maxChunkBytes: 512,
    maxInflatedBytes: 512,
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
    schema: new Uint8Array([1, 2, 3]),
    message: new Uint8Array([4, 5]),
    extraChunks: [],
  });
}

test("inspeciona canvas.fig dentro de ZIP sem extrair imagens", async () => {
  const path = zip([
    ["canvas.fig", canvas()],
    ["images/other", Buffer.from("image")],
  ]);
  expect(await inspectFigArchive(path, limits)).toEqual({
    ok: true,
    version: 101,
    schemaBytes: 3,
    messageBytes: 2,
    extraChunks: 0,
    limitations: ["FIG_ARCHIVE_CRC_UNCHECKED", "FIG_SCHEMA_NOT_DECODED"],
  });
});
test("rejeita arquivo sem canvas, com canvas duplicado ou acima do limite", async () => {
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
    limitations: ["FIG_ARCHIVE_CRC_UNCHECKED", "FIG_SCHEMA_NOT_DECODED"],
  });
});
