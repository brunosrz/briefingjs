// Regressão: o bin global instalado é symlink para
// dist/src/cli/index.js. A guarda de entrada comparava argv[1]
// sem resolver o symlink e o bin saía 0 sem executar nada; e
// imports .ts no src quebravam a emissão sob Node compilado.
// Este teste compila, linka como o npm faz e emite de verdade.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

const root = resolve(import.meta.dirname, "..");

test("bin compilado via symlink executa e emite .fig", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "briefingjs-bin-"));
  const dist = join(tmp, "dist");
  execFileSync(
    join(root, "node_modules/.bin/tsc"),
    ["-p", "tsconfig.json", "--outDir", dist],
    {
      cwd: root,
      stdio: "pipe",
    },
  );
  const bin = join(tmp, "briefingjs");
  symlinkSync(join(dist, "src/cli/index.js"), bin);
  chmodSync(join(dist, "src/cli/index.js"), 0o755); // npm faz isso no install

  const ajuda = spawnSync(bin, ["--help"], { encoding: "utf8" });
  assert.equal(ajuda.status, 0, ajuda.stderr);
  assert.match(ajuda.stdout, /briefingjs init/);

  const { emitAll } = await import(
    pathToFileURL(join(dist, "src/emit/emit.js")).href
  );
  const bundle = {
    version: 1,
    generatedAt: new Date().toISOString(),
    project: {
      folder: ".",
      name: "probe",
      framework: "html",
      packageManager: null,
      devScript: null,
    },
    captureMode: "browser",
    theme: {
      light: { "--bg": "#ffffff" },
      dark: { "--bg": "#000000" },
      defaultMode: "light",
    },
    components: [],
    library: [],
    screens: [
      {
        route: "/",
        title: "Probe",
        size: { name: "wide", width: 1366, height: 768 },
        root: {
          tag: "body",
          classes: [],
          styles: { "background-color": "var(--bg)" },
          rect: { x: 0, y: 0, width: 1366, height: 768 },
          children: [
            {
              tag: "div",
              classes: ["card"],
              text: "Ola",
              styles: { "background-color": "#ff0000" },
              rect: { x: 40, y: 40, width: 320, height: 200 },
              children: [],
            },
          ],
        },
      },
    ],
    warnings: [],
  };
  const output = join(tmp, "figma");
  await emitAll(bundle, { nodes: [] }, null, output);
  assert.ok(
    existsSync(join(output, "briefingjs.fig")),
    ".fig emitido pelo dist",
  );
  assert.ok(existsSync(join(output, "proof.txt")), "prova emitida pelo dist");
});
