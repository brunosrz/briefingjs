import { afterEach, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { nitro } from "../labs/tanstack/node_modules/nitro/dist/vite.mjs";
import { createBuilder } from "../labs/tanstack/node_modules/vite/dist/node/index.js";
import { createViteObserver } from "../src/builders/vite-observer.ts";

const directories = [];
afterEach(() => {
  for (const directory of directories.splice(0))
    rmSync(directory, { recursive: true, force: true });
});

function files(dir, base = dir) {
  return readdirSync(dir, { withFileTypes: true })
    .flatMap((entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) return files(path, base);
      const name = path.slice(base.length);
      let content = readFileSync(path);
      // Nitro registra horários de build e mtime dos assets em cada execução.
      if (name === "/nitro.json") {
        const metadata = JSON.parse(content.toString("utf8"));
        delete metadata.date;
        content = Buffer.from(JSON.stringify(metadata));
      } else if (name === "/server/index.mjs") {
        content = Buffer.from(
          content
            .toString("utf8")
            .replace(
              /"mtime": "\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z"/g,
              '"mtime": "<build-mtime>"',
            ),
        );
      }
      return [[name, createHash("sha256").update(content).digest("hex")]];
    })
    .sort(([a], [b]) => a.localeCompare(b));
}

test("Nitro registra a fase de build na mesma execução Vite instrumentada", async () => {
  const root = mkdtempSync(join(tmpdir(), "briefingjs-nitro-"));
  directories.push(root);
  mkdirSync(join(root, "src"), { recursive: true });
  mkdirSync(join(root, "server", "routes"), { recursive: true });
  symlinkSync(
    resolve("labs/tanstack/node_modules"),
    join(root, "node_modules"),
    "dir",
  );
  writeFileSync(
    join(root, "index.html"),
    '<script type="module" src="/src/main.js"></script>',
  );
  writeFileSync(join(root, "src", "main.js"), 'console.log("ok");');
  writeFileSync(
    join(root, "server", "routes", "ping.ts"),
    'export default () => new Response("pong");',
  );
  const observer = createViteObserver();
  const normal = await createBuilder({
    root,
    configFile: false,
    logLevel: "silent",
    plugins: [nitro({ serverDir: "server" })],
  });
  await normal.buildApp();
  const baseline = files(join(root, ".output"));
  const normalAgain = await createBuilder({
    root,
    configFile: false,
    logLevel: "silent",
    plugins: [nitro({ serverDir: "server" })],
  });
  await normalAgain.buildApp();
  expect(files(join(root, ".output"))).toEqual(baseline);
  const builder = await createBuilder({
    root,
    configFile: false,
    logLevel: "silent",
    plugins: [nitro({ serverDir: "server" }), observer.plugin],
  });
  await builder.buildApp();
  expect(files(join(root, ".output"))).toEqual(baseline);
  const result = observer.snapshot();
  expect(result.ok).toBe(true);
  expect(result.nitro).toHaveLength(1);
  expect(resolve(result.nitro[0].rootDir)).toBe(root);
  expect(result.nitro[0].stage).toBe("build:before");
  expect(result.nitro[0].scannedHandlers).toContainEqual({
    route: "/ping",
    handler: join(root, "server", "routes", "ping.ts"),
  });
}, 60_000);

test("registro Nitro repetido no mesmo contexto não duplica hooks", () => {
  const callbacks = [];
  const context = {
    options: { rootDir: "/app", handlers: [] },
    scannedHandlers: [],
    hooks: {
      hook(_name, callback) {
        callbacks.push(callback);
      },
    },
  };
  const observer = createViteObserver();
  observer.plugin.nitro.setup(context);
  observer.plugin.nitro.setup(context);
  expect(callbacks).toHaveLength(1);
  callbacks[0](context);
  expect(observer.snapshot().nitro).toHaveLength(1);
});
