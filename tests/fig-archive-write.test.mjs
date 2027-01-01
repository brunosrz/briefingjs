import { afterEach, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { prepareFigArchive } from "../src/emit/fig-archive-write.ts";

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aNQAAAABJRU5ErkJggg==",
  "base64",
);
const limits = {
  maxArchiveBytes: 1000000,
  maxEntryBytes: 500000,
  maxEntries: 100,
  chunkBytes: 1024,
};
const canvas = () => Buffer.from("fig-kiwi exemplar");
const input = () => ({
  canvas: canvas(),
  thumbnail: png,
  fileName: "Projeto Olá",
  images: [Buffer.from("image")],
});
const dirs = [];
afterEach(() => {
  for (const dir of dirs.splice(0))
    rmSync(dir, { recursive: true, force: true });
});
async function collect(result) {
  const pieces = [];
  for await (const chunk of result.chunks) pieces.push(chunk);
  return Buffer.concat(pieces);
}

test("empacota entradas e assets endereçados em ZIP legível por implementação independente", async () => {
  const data = input(),
    result = prepareFigArchive(data, limits);
  expect(result.ok).toBe(true);
  const bytes = await collect(result);
  expect(bytes.length).toBe(result.size);
  const again = prepareFigArchive(data, limits);
  expect(await collect(again)).toEqual(bytes);
  const dir = mkdtempSync(join(tmpdir(), "briefingjs-zip-"));
  dirs.push(dir);
  const file = join(dir, "output.fig");
  writeFileSync(file, bytes);
  const program = `import json,sys,zipfile\nwith zipfile.ZipFile(sys.argv[1]) as z:\n assert z.testzip() is None\n print(json.dumps({'names':z.namelist(),'meta':json.loads(z.read('meta.json')),'canvas':z.read('canvas.fig').decode()}))`;
  const child = spawnSync("python3", ["-c", program, file], {
    encoding: "utf8",
  });
  expect(child.status).toBe(0);
  const decoded = JSON.parse(child.stdout);
  const hash = createHash("sha1").update(data.images[0]).digest("hex");
  expect(decoded.names).toEqual([
    "canvas.fig",
    "thumbnail.png",
    "meta.json",
    `images/${hash}`,
  ]);
  expect(decoded.meta).toEqual({ file_name: "Projeto Olá", version: "1" });
  expect(decoded.canvas).toBe("fig-kiwi exemplar");
});

test("rejeita inputs ou limites inválidos sem criar fluxo", () => {
  expect(
    prepareFigArchive({ ...input(), thumbnail: Buffer.from("wrong") }, limits),
  ).toMatchObject({ ok: false, code: "FIG_ARCHIVE_THUMBNAIL_INVALID" });
  expect(prepareFigArchive({ ...input(), fileName: "" }, limits)).toMatchObject(
    { ok: false, code: "FIG_ARCHIVE_NAME_INVALID" },
  );
  expect(
    prepareFigArchive(input(), { ...limits, maxArchiveBytes: 20 }),
  ).toMatchObject({ ok: false, code: "FIG_ARCHIVE_SIZE_LIMIT" });
  expect(
    prepareFigArchive(input(), { ...limits, maxEntries: 2 }),
  ).toMatchObject({ ok: false, code: "FIG_ARCHIVE_ENTRY_LIMIT" });
  expect(
    prepareFigArchive(input(), { ...limits, chunkBytes: 0 }),
  ).toMatchObject({ ok: false, code: "FIG_ARCHIVE_LIMITS_INVALID" });
});

test("detecta mutação da entrada durante streaming antes de concluir diretório ZIP", async () => {
  const data = input(),
    result = prepareFigArchive(data, limits);
  expect(result.ok).toBe(true);
  const iterator = result.chunks;
  expect((await iterator.next()).done).toBe(false);
  data.canvas[0] ^= 1;
  await expect(
    (async () => {
      for await (const _ of iterator) {
      }
    })(),
  ).rejects.toThrow("FIG_ARCHIVE_SOURCE_CHANGED");
});

test("alteração antes do início falha antes de produzir o primeiro chunk", async () => {
  const data = input(),
    result = prepareFigArchive(data, limits);
  data.canvas[0] ^= 1;
  await expect(result.chunks.next()).rejects.toThrow(
    "FIG_ARCHIVE_SOURCE_CHANGED",
  );
});

test("emite payload em blocos limitados e deduplica assets idênticos", async () => {
  const data = {
    ...input(),
    canvas: Buffer.alloc(16000, 7),
    images: [Buffer.from("same"), Buffer.from("same")],
  };
  const result = prepareFigArchive(data, limits);
  expect(result.ok).toBe(true);
  const chunks = [];
  for await (const chunk of result.chunks) chunks.push(chunk);
  expect(Math.max(...chunks.map((x) => x.byteLength))).toBeLessThanOrEqual(
    1024,
  );
  expect(result.entries).toBe(4);
});
