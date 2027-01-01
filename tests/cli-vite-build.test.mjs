import { afterEach, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const dirs = [];
afterEach(() => {
  for (const root of dirs.splice(0))
    rmSync(root, { recursive: true, force: true });
});
function fixture() {
  const root = mkdtempSync(join(tmpdir(), "briefing-cli-vite-"));
  dirs.push(root);
  mkdirSync(join(root, "src"), { recursive: true });
  symlinkSync(
    resolve("labs/tanstack/node_modules"),
    join(root, "node_modules"),
    "dir",
  );
  writeFileSync(
    join(root, "package.json"),
    '{"type":"module","devDependencies":{"vite":"8.4.6"}}',
  );
  writeFileSync(
    join(root, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        allowJs: true,
        module: "ESNext",
        moduleResolution: "Bundler",
      },
      include: ["src"],
    }),
  );
  writeFileSync(
    join(root, "index.html"),
    '<script type="module" src="/src/main.js"></script>',
  );
  writeFileSync(
    join(root, "src", "main.js"),
    'import {x} from "./child.js"; console.log(x);',
  );
  writeFileSync(join(root, "src", "child.js"), "export const x=1;");
  writeFileSync(
    join(root, "vite.config.mjs"),
    `import {defineConfig} from 'vite';export default defineConfig({logLevel:'silent',build:{outDir:'custom-dist'}});`,
  );
  return root;
}
function cli(...args) {
  return spawnSync(process.execPath, [resolve("src/cli/index.ts"), ...args], {
    encoding: "utf8",
    maxBuffer: 8 * 1024 * 1024,
  });
}

test("inspect só executa Vite quando solicitado e correlaciona fontes observadas", () => {
  const root = fixture();
  const plain = cli("inspect", root, "--entry", "src/main.js");
  expect(plain.status).toBe(0);
  expect(existsSync(join(root, "custom-dist"))).toBe(false);
  const observed = cli(
    "inspect",
    root,
    "--entry",
    "src/main.js",
    "--observe-vite-build",
  );
  expect(observed.status).toBe(0);
  const data = JSON.parse(observed.stdout);
  expect(data.limitations).not.toEqual(
    expect.arrayContaining([
      expect.objectContaining({ code: "BUILDER_NOT_OBSERVED" }),
    ]),
  );
  expect(data.viteBuild).toMatchObject({
    ok: true,
    build: "succeeded",
    limitations: expect.arrayContaining([
      "PROJECT_BUILD_SCRIPT_NOT_OBSERVED",
      "VITE_SOURCE_CONTENT_NOT_PROVEN",
    ]),
  });
  expect(data.viteCorrelation.ok).toBe(true);
  expect(data.viteCorrelation.confirmed).toBeGreaterThan(0);
  expect(existsSync(join(root, "custom-dist", "index.html"))).toBe(true);
});

test("build Vite inválido é reportado sem afirmar sucesso", () => {
  const root = fixture();
  writeFileSync(join(root, "src", "main.js"), 'import "./missing.js";');
  const result = cli(
    "inspect",
    root,
    "--observe-vite-build",
    "--entry",
    "src/main.js",
  );
  expect(result.status).not.toBe(0);
  expect(JSON.parse(result.stdout).viteBuild).toMatchObject({
    ok: false,
    code: "VITE_BUILD_FAILED",
    build: "failed",
  });
});

test("fonte alterada durante build não recebe correlação como se fosse a mesma revisão", () => {
  const root = fixture();
  writeFileSync(
    join(root, "vite.config.mjs"),
    `import {defineConfig} from 'vite';import {appendFileSync} from 'node:fs';export default defineConfig({logLevel:'silent',plugins:[{name:'change-source',closeBundle(){appendFileSync('src/main.js','\\n// changed during build');}}],build:{outDir:'custom-dist'}});`,
  );
  const result = cli(
    "inspect",
    root,
    "--entry",
    "src/main.js",
    "--observe-vite-build",
  );
  expect(result.status).toBe(0);
  const data = JSON.parse(result.stdout);
  expect(data.viteBuild).toMatchObject({ ok: true, build: "succeeded" });
  expect(data.viteCorrelation).toEqual({
    ok: false,
    code: "SOURCE_CHANGED_DURING_BUILD",
  });
});

test("rejeita flags repetidas ou failOnError sem observação", () => {
  const root = fixture();
  expect(
    cli("inspect", root, "--entry", "src/main.js", "--entry", "src/child.js")
      .status,
  ).not.toBe(0);
  expect(cli("inspect", root, "--fail-on-error").status).not.toBe(0);
});

test("falha do observador mantém build normal por padrão e só bloqueia com failOnError", () => {
  const root = mkdtempSync(join(tmpdir(), "briefing-cli-vite-fail-"));
  dirs.push(root);
  mkdirSync(join(root, "node_modules", "vite"), { recursive: true });
  mkdirSync(join(root, "src"), { recursive: true });
  writeFileSync(join(root, "package.json"), '{"type":"module"}');
  writeFileSync(
    join(root, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        allowJs: true,
        module: "ESNext",
        moduleResolution: "Bundler",
      },
      include: ["src"],
    }),
  );
  writeFileSync(join(root, "src", "main.js"), "console.log(1);");
  writeFileSync(
    join(root, "node_modules", "vite", "package.json"),
    '{"name":"vite","type":"module","exports":"./index.js"}',
  );
  writeFileSync(
    join(root, "node_modules", "vite", "index.js"),
    `import {writeFileSync} from 'node:fs';export async function createBuilder(config){return {async buildApp(){config.plugins[0].transform.call({get environment(){throw new Error('private')}},'x','/source.js');writeFileSync('normal-build.txt','ok')}}}`,
  );
  const relaxed = cli(
    "inspect",
    root,
    "--entry",
    "src/main.js",
    "--observe-vite-build",
  );
  expect(relaxed.status).toBe(0);
  expect(JSON.parse(relaxed.stdout).viteBuild).toMatchObject({
    ok: false,
    code: "VITE_OBSERVATION_INCOMPLETE",
    build: "succeeded",
  });
  expect(existsSync(join(root, "normal-build.txt"))).toBe(true);
  rmSync(join(root, "normal-build.txt"));
  const strict = cli(
    "inspect",
    root,
    "--entry",
    "src/main.js",
    "--observe-vite-build",
    "--fail-on-error",
  );
  expect(strict.status).not.toBe(0);
  expect(JSON.parse(strict.stdout).viteBuild).toMatchObject({
    ok: false,
    code: "VITE_OBSERVATION_ABORTED_BUILD",
    build: "aborted-by-observer",
  });
  expect(existsSync(join(root, "normal-build.txt"))).toBe(false);
});

if (process.platform !== "win32")
  test("cancelar CLI encerra worker de build iniciado pelo briefingjs", async () => {
    const { spawn } = await import("node:child_process");
    const root = mkdtempSync(join(tmpdir(), "briefing-cli-cancel-"));
    dirs.push(root);
    mkdirSync(join(root, "node_modules", "vite"), { recursive: true });
    mkdirSync(join(root, "src"), { recursive: true });
    writeFileSync(join(root, "package.json"), '{"type":"module"}');
    writeFileSync(
      join(root, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: {
          allowJs: true,
          module: "ESNext",
          moduleResolution: "Bundler",
        },
        include: ["src"],
      }),
    );
    writeFileSync(join(root, "src", "main.js"), "console.log(1);");
    writeFileSync(
      join(root, "node_modules", "vite", "package.json"),
      '{"name":"vite","type":"module","exports":"./index.js"}',
    );
    const marker = join(root, "worker-pid");
    writeFileSync(
      join(root, "node_modules", "vite", "index.js"),
      `import {writeFileSync} from 'node:fs';export async function createBuilder(){return {async buildApp(){writeFileSync(${JSON.stringify(marker)},String(process.pid));await new Promise(()=>setInterval(()=>{},1000));}}}`,
    );
    const child = spawn(
      process.execPath,
      [
        resolve("src/cli/index.ts"),
        "inspect",
        root,
        "--entry",
        "src/main.js",
        "--observe-vite-build",
      ],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    let output = "";
    child.stdout.on("data", (data) => {
      output += data.toString();
    });
    let pid;
    try {
      const deadline = Date.now() + 4000;
      while (!existsSync(marker) && Date.now() < deadline)
        await new Promise((resolve) => setTimeout(resolve, 20));
      expect(existsSync(marker)).toBe(true);
      pid = Number(readFileSync(marker, "utf8"));
      const exited = new Promise((resolve) =>
        child.once("exit", (code, signal) => resolve({ code, signal })),
      );
      child.kill("SIGINT");
      const ended = await exited;
      expect(ended.code).not.toBe(0);
      expect(JSON.parse(output).viteBuild).toMatchObject({
        ok: false,
        code: "VITE_BUILD_CANCELLED",
      });
      expect(() => process.kill(pid, 0)).toThrow();
    } finally {
      if (!pid && existsSync(marker))
        pid = Number(readFileSync(marker, "utf8"));
      if (child.exitCode === null) child.kill("SIGKILL");
      if (pid)
        try {
          process.kill(-pid, "SIGKILL");
        } catch {}
    }
  }, 10000);

test("analisa Vite JavaScript sem tsconfig e declara resolução inferida", () => {
  const root = fixture();
  rmSync(join(root, "tsconfig.json"));
  const plain = cli("inspect", root);
  expect(plain.status).toBe(0);
  expect(JSON.parse(plain.stdout).limitations).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ code: "SOURCE_RESOLUTION_INFERRED" }),
    ]),
  );
  const built = cli("inspect", root, "--observe-vite-build");
  expect(built.status).toBe(0);
  const data = JSON.parse(built.stdout);
  expect(data.viteBuild).toMatchObject({ ok: true, build: "succeeded" });
  expect(data.viteCorrelation.ok).toBe(true);
});

test("prefere jsconfig declarado à resolução inferida em projeto JavaScript", () => {
  const root = fixture();
  rmSync(join(root, "tsconfig.json"));
  writeFileSync(
    join(root, "jsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        baseUrl: ".",
        paths: { "@/*": ["src/*"] },
        module: "ESNext",
        moduleResolution: "Bundler",
      },
    }),
  );
  writeFileSync(
    join(root, "src", "main.js"),
    'import {x} from "@/child.js"; console.log(x);',
  );
  const result = cli("inspect", root, "--entry", "src/main.js");
  expect(result.status).toBe(0);
  const data = JSON.parse(result.stdout);
  expect(data.modules).toBe(2);
  expect(data.limitations).not.toEqual(
    expect.arrayContaining([
      expect.objectContaining({ code: "SOURCE_RESOLUTION_INFERRED" }),
    ]),
  );
});
