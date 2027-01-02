import { afterEach, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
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
import { runObservedViteBuild } from "../src/builders/vite-build-runner.ts";

const directories = [];
afterEach(() => {
  for (const root of directories.splice(0))
    rmSync(root, { recursive: true, force: true });
});
function project() {
  const root = mkdtempSync(join(tmpdir(), "briefing-vite-run-"));
  directories.push(root);
  mkdirSync(join(root, "src"), { recursive: true });
  symlinkSync(
    resolve("labs/tanstack/node_modules"),
    join(root, "node_modules"),
    "dir",
  );
  writeFileSync(join(root, "package.json"), '{"type":"module"}');
  writeFileSync(
    join(root, "index.html"),
    '<script type="module" src="/src/main.js"></script>',
  );
  writeFileSync(
    join(root, "src", "main.js"),
    'import {value} from "./child.js"; console.log(value);',
  );
  writeFileSync(join(root, "src", "child.js"), "export const value = 42;");
  writeFileSync(
    join(root, "vite.config.mjs"),
    `import {defineConfig} from 'vite'; export default defineConfig({logLevel:'silent',build:{outDir:'custom-dist'},define:{__PROJECT_CWD__:JSON.stringify(process.cwd())}})`,
  );
  return root;
}
function files(dir, base = dir) {
  return readdirSync(dir, { withFileTypes: true })
    .flatMap((x) =>
      x.isDirectory()
        ? files(join(dir, x.name), base)
        : [
            [
              join(dir, x.name).slice(base.length),
              readFileSync(join(dir, x.name), "utf8"),
            ],
          ],
    )
    .sort(([a], [b]) => a.localeCompare(b));
}
function nitroFiles(dir, base = dir) {
  return readdirSync(dir, { withFileTypes: true })
    .flatMap((x) => {
      const path = join(dir, x.name);
      if (x.isDirectory()) return nitroFiles(path, base);
      const name = path.slice(base.length);
      let data = readFileSync(path);
      if (name === "/nitro.json") {
        const json = JSON.parse(data.toString("utf8"));
        delete json.date;
        data = Buffer.from(JSON.stringify(json));
      } else if (name === "/server/index.mjs")
        data = Buffer.from(
          data
            .toString("utf8")
            .replace(
              /"mtime": "\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z"/g,
              '"mtime": "<build-mtime>"',
            ),
        );
      return [[name, createHash("sha256").update(data).digest("hex")]];
    })
    .sort(([a], [b]) => a.localeCompare(b));
}
function fakeProject() {
  const root = mkdtempSync(join(tmpdir(), "briefing-vite-fake-"));
  directories.push(root);
  const pkg = join(root, "node_modules", "vite");
  mkdirSync(pkg, { recursive: true });
  writeFileSync(join(root, "package.json"), '{"type":"module"}');
  writeFileSync(
    join(pkg, "package.json"),
    '{"name":"vite","type":"module","exports":"./index.js"}',
  );
  writeFileSync(
    join(pkg, "index.js"),
    `import {writeFileSync} from 'node:fs'; export async function createBuilder(config){return {async buildApp(){config.plugins[0].transform.call({get environment(){throw new Error('private-log')}},'x','/source.js');writeFileSync('normal-build.txt','ok')}}}`,
  );
  return root;
}

test("executa Vite do projeto com config original e preserva artefatos", async () => {
  const root = project();
  const vite = resolve("labs/tanstack/node_modules/vite/bin/vite.js");
  const baseline = spawnSync(process.execPath, [vite, "build"], {
    cwd: root,
    encoding: "utf8",
  });
  expect(baseline.status).toBe(0);
  const before = files(join(root, "custom-dist"));
  const result = await runObservedViteBuild({
    root,
    maxReportBytes: 4 * 1024 * 1024,
  });
  expect(result).toMatchObject({
    ok: true,
    build: "succeeded",
    limitations: ["PROJECT_BUILD_SCRIPT_NOT_OBSERVED"],
  });
  expect(result.viteVersion).toMatch(/^\d+\.\d+\.\d+/);
  expect(result.runtime).toBe("bun");
  expect(files(join(root, "custom-dist"))).toEqual(before);
  expect(result.observation.transforms).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: join(root, "src", "main.js") }),
    ]),
  );
  expect(result.observation.modules).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        id: join(root, "src", "main.js"),
        importedIds: expect.arrayContaining([join(root, "src", "child.js")]),
      }),
    ]),
  );
});

test("falha do observador não interrompe build por padrão, mas failOnError interrompe explicitamente", async () => {
  const root = fakeProject();
  const relaxed = await runObservedViteBuild({ root, maxReportBytes: 100000 });
  expect(relaxed).toMatchObject({
    ok: false,
    code: "VITE_OBSERVATION_INCOMPLETE",
    build: "succeeded",
  });
  expect(readFileSync(join(root, "normal-build.txt"), "utf8")).toBe("ok");
  expect(JSON.stringify(relaxed)).not.toContain("private-log");
  rmSync(join(root, "normal-build.txt"));
  const strict = await runObservedViteBuild({
    root,
    maxReportBytes: 100000,
    failOnError: true,
  });
  expect(strict).toMatchObject({
    ok: false,
    code: "VITE_OBSERVATION_ABORTED_BUILD",
    build: "aborted-by-observer",
  });
  expect(existsSync(join(root, "normal-build.txt"))).toBe(false);
});

test("projeto sem Vite falha antes de tentar build", async () => {
  const root = mkdtempSync(join(tmpdir(), "briefing-no-vite-"));
  directories.push(root);
  writeFileSync(join(root, "package.json"), "{}");
  expect(
    await runObservedViteBuild({ root, maxReportBytes: 100000 }),
  ).toMatchObject({
    ok: false,
    code: "VITE_NOT_INSTALLED",
    build: "not-started",
  });
});

test("limite do relatório não interrompe o build Vite já executado", async () => {
  const root = project();
  const result = await runObservedViteBuild({ root, maxReportBytes: 10 });
  expect(result).toMatchObject({ ok: false, code: "VITE_REPORT_LIMIT" });
  expect(existsSync(join(root, "custom-dist", "index.html"))).toBe(true);
});

test("falha do build do projeto permanece falha e não vira observação aprovada", async () => {
  const root = project();
  writeFileSync(join(root, "src", "main.js"), 'import "./missing.js";');
  expect(
    await runObservedViteBuild({ root, maxReportBytes: 100000 }),
  ).toMatchObject({ ok: false, code: "VITE_BUILD_FAILED", build: "failed" });
});

test("cancelamento termina o worker próprio sem concluir o build", async () => {
  const root = fakeProject(),
    marker = join(root, "worker-pid"),
    controller = new AbortController();
  writeFileSync(
    join(root, "node_modules", "vite", "index.js"),
    `import {writeFileSync} from 'node:fs';export async function createBuilder(){return {async buildApp(){writeFileSync(${JSON.stringify(marker)},String(process.pid));await new Promise(()=>setInterval(()=>{},1000));}}}`,
  );
  const pending = runObservedViteBuild({
    root,
    maxReportBytes: 100000,
    signal: controller.signal,
  });
  try {
    const deadline = Date.now() + 3000;
    while (!existsSync(marker) && Date.now() < deadline)
      await new Promise((resolve) => setTimeout(resolve, 20));
    expect(existsSync(marker)).toBe(true);
    const pid = Number(readFileSync(marker, "utf8"));
    controller.abort();
    expect(await pending).toMatchObject({
      ok: false,
      code: "VITE_BUILD_CANCELLED",
    });
    expect(() => process.kill(pid, 0)).toThrow();
  } finally {
    controller.abort();
    await pending;
  }
});

test("observa Nitro no build Vite com configuração real do projeto", async () => {
  const root = project();
  mkdirSync(join(root, "server", "routes"), { recursive: true });
  writeFileSync(
    join(root, "server", "routes", "ping.ts"),
    'export default () => new Response("pong");',
  );
  writeFileSync(
    join(root, "vite.config.mjs"),
    `import {defineConfig} from 'vite';import {nitro} from 'nitro/vite';export default defineConfig({logLevel:'silent',plugins:[nitro({serverDir:'server'})]});`,
  );
  const vite = resolve("labs/tanstack/node_modules/vite/bin/vite.js");
  const baseline = spawnSync(process.execPath, [vite, "build"], {
    cwd: root,
    encoding: "utf8",
  });
  expect(baseline.status).toBe(0);
  const before = nitroFiles(join(root, ".output"));
  const result = await runObservedViteBuild({
    root,
    maxReportBytes: 4 * 1024 * 1024,
  });
  expect(result).toMatchObject({
    ok: true,
    build: "succeeded",
    observation: {
      nitro: [
        expect.objectContaining({
          stage: "build:before",
          scannedHandlers: expect.arrayContaining([
            expect.objectContaining({ route: "/ping" }),
          ]),
        }),
      ],
    },
  });
  expect(existsSync(join(root, ".output", "server", "index.mjs"))).toBe(true);
  expect(nitroFiles(join(root, ".output"))).toEqual(before);
}, 30000);

test("não divulga nome de erro arbitrário retornado por plugin do projeto", async () => {
  const root = fakeProject();
  writeFileSync(
    join(root, "node_modules", "vite", "index.js"),
    `export async function createBuilder(config){return {async buildApp(){config.plugins[0].transform.call({get environment(){const e=new Error('private');e.name='SENSITIVE-TOKEN';throw e}},'x','/source.js')}}}`,
  );
  const result = await runObservedViteBuild({ root, maxReportBytes: 100000 });
  expect(result).toMatchObject({
    ok: false,
    code: "VITE_OBSERVATION_INCOMPLETE",
    build: "succeeded",
  });
  expect(JSON.stringify(result)).not.toContain("SENSITIVE-TOKEN");
});

test("versão de Vite sem createBuilder é declarada sem executar API incompatível", async () => {
  const root = fakeProject();
  writeFileSync(
    join(root, "node_modules", "vite", "index.js"),
    `import {writeFileSync} from 'node:fs';export function build(){writeFileSync('should-not-run','x')}`,
  );
  const result = await runObservedViteBuild({ root, maxReportBytes: 100000 });
  expect(result).toMatchObject({
    ok: false,
    code: "VITE_BUILDER_UNSUPPORTED",
    build: "not-started",
  });
  expect(existsSync(join(root, "should-not-run"))).toBe(false);
});

test("metadado de versão arbitrário não vaza no resultado", async () => {
  const root = fakeProject();
  writeFileSync(
    join(root, "node_modules", "vite", "index.js"),
    `export const version='SENSITIVE-TOKEN';export async function createBuilder(){return {async buildApp(){}}}`,
  );
  const result = await runObservedViteBuild({ root, maxReportBytes: 100000 });
  expect(result).toMatchObject({ ok: true, viteVersion: null });
  expect(JSON.stringify(result)).not.toContain("SENSITIVE-TOKEN");
});
