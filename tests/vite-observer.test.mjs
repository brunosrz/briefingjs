import { afterEach, describe, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "../labs/tanstack/node_modules/vite/dist/node/index.js";
import { correlateViteModules } from "../src/builders/vite-correlation.ts";
import { createViteObserver } from "../src/builders/vite-observer.ts";
import { createFileSourceReader } from "../src/parser/file-reader.ts";
import { buildSourceModuleGraph } from "../src/parser/module-graph.ts";
import { createTypeScriptResolver } from "../src/parser/module-resolution.ts";

const directories = [];
afterEach(() => {
  for (const path of directories.splice(0))
    rmSync(path, { recursive: true, force: true });
});

function project() {
  const root = mkdtempSync(join(tmpdir(), "briefingjs-vite-"));
  directories.push(root);
  mkdirSync(join(root, "src"), { recursive: true });
  writeFileSync(
    join(root, "index.html"),
    '<script type="module" src="/src/main.js"></script>',
  );
  writeFileSync(
    join(root, "src", "main.js"),
    'import { value } from "./child.js"; console.log(value);',
  );
  writeFileSync(join(root, "src", "child.js"), "export const value = 42;");
  return root;
}
function list(dir, base = dir) {
  return readdirSync(dir, { withFileTypes: true })
    .flatMap((item) => {
      const path = join(dir, item.name);
      return item.isDirectory()
        ? list(path, base)
        : [[path.slice(base.length), readFileSync(path, "utf8")]];
    })
    .sort(([a], [b]) => a.localeCompare(b));
}
async function buildProject(root, output, plugins = []) {
  return build({
    root,
    configFile: false,
    logLevel: "silent",
    plugins,
    build: { outDir: output, emptyOutDir: true },
  });
}

describe("observação não invasiva de build Vite", () => {
  test("registra módulos e arestas reais sem alterar artefatos", async () => {
    const root = project();
    const normal = join(root, "normal");
    const analyzed = join(root, "analyzed");
    await buildProject(root, normal);
    const observer = createViteObserver();
    await buildProject(root, analyzed, [observer.plugin]);
    expect(list(analyzed)).toEqual(list(normal));
    const result = observer.snapshot();
    expect(result.ok).toBe(true);
    const main = join(root, "src", "main.js");
    const child = join(root, "src", "child.js");
    expect(result.transforms).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: main,
          hash: expect.stringMatching(/^[a-f0-9]{64}$/),
        }),
        expect.objectContaining({
          id: child,
          hash: expect.stringMatching(/^[a-f0-9]{64}$/),
        }),
      ]),
    );
    expect(result.modules).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: main,
          importedIds: expect.arrayContaining([child]),
        }),
      ]),
    );
  });

  test("snapshot anterior não é alterado quando outra observação ocorre", () => {
    const observer = createViteObserver();
    const first = observer.snapshot();
    observer.plugin.transform("export const a = 1", "/entry.js");
    expect(first.transforms).toHaveLength(0);
    expect(observer.snapshot().transforms).toHaveLength(1);
  });

  test("correlaciona import da fonte com módulo observado no build real", async () => {
    const root = project();
    const main = join(root, "src", "main.js");
    const child = join(root, "src", "child.js");
    const config = join(root, "tsconfig.json");
    writeFileSync(
      config,
      JSON.stringify({
        compilerOptions: {
          allowJs: true,
          module: "ESNext",
          moduleResolution: "Bundler",
        },
        include: ["src"],
      }),
    );
    const resolver = createTypeScriptResolver(config);
    expect(resolver.ok).toBe(true);
    if (!resolver.ok) throw new Error("Expected valid config");
    const source = buildSourceModuleGraph([main], {
      read: createFileSourceReader(),
      resolve: resolver.resolve,
    });
    expect(source.ok).toBe(true);
    if (!source.ok) throw new Error("Expected source graph");
    const observer = createViteObserver();
    await buildProject(root, join(root, "analyzed"), [observer.plugin]);
    const result = correlateViteModules(source, observer.snapshot());
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("Expected correlation");
    expect(result.confirmed).toContainEqual(
      expect.objectContaining({
        from: main,
        target: child,
        kind: "import",
      }),
    );
  });

  test("falha de observação é declarada e só interrompe build com failOnError", () => {
    const context = {
      get environment() {
        throw new Error("test-failure");
      },
    };
    const isolated = createViteObserver();
    expect(
      isolated.plugin.transform.call(context, "code", "/entry.js"),
    ).toBeNull();
    expect(isolated.snapshot()).toMatchObject({
      ok: false,
      failures: [
        expect.objectContaining({
          code: "VITE_OBSERVATION_FAILED",
          stage: "transform",
          id: "/entry.js",
        }),
      ],
    });
    const strict = createViteObserver({ failOnError: true });
    expect(() =>
      strict.plugin.transform.call(context, "code", "/entry.js"),
    ).toThrow("test-failure");
  });

  test("falha ao obter ID do módulo não escapa do modo isolado", () => {
    const observer = createViteObserver();
    const info = {
      get id() {
        throw new Error("id-unavailable");
      },
      importedIds: [],
      dynamicallyImportedIds: [],
    };
    expect(() => observer.plugin.moduleParsed.call({}, info)).not.toThrow();
    expect(observer.snapshot()).toMatchObject({
      ok: false,
      failures: [
        expect.objectContaining({ stage: "moduleParsed", id: "<unavailable>" }),
      ],
    });
  });
  test("erro com propriedade name que lança não derruba o build isolado", () => {
    const observer = createViteObserver();
    const error = new Error("private");
    Object.defineProperty(error, "name", {
      get() {
        throw new Error("secret");
      },
    });
    const context = {
      get environment() {
        throw error;
      },
    };
    expect(() =>
      observer.plugin.transform.call(context, "source", "/module.js"),
    ).not.toThrow();
    expect(observer.snapshot().failures).toEqual([
      expect.objectContaining({ cause: "OtherError" }),
    ]);
  });
});

test("CSS observado não altera build Vite e grafo de fonte mantém seus tokens", async () => {
  const root = project();
  const main = join(root, "src", "main.js");
  const sheet = join(root, "src", "theme.css");
  const tokens = join(root, "src", "tokens.css");
  writeFileSync(main, `import './theme.css'; console.log('ok');`);
  writeFileSync(sheet, `@import './tokens.css'; .item { color: var(--fg); }`);
  writeFileSync(tokens, `:root { --fg: #123456; }`);
  const config = join(root, "tsconfig.json");
  writeFileSync(
    config,
    JSON.stringify({
      compilerOptions: {
        allowJs: true,
        module: "ESNext",
        moduleResolution: "Bundler",
      },
      include: ["src"],
    }),
  );
  const resolver = createTypeScriptResolver(config);
  if (!resolver.ok) throw new Error("config");
  const graph = buildSourceModuleGraph([main], {
    read: createFileSourceReader(),
    resolve: resolver.resolve,
  });
  expect(graph.ok).toBe(true);
  if (!graph.ok) throw new Error("graph");
  expect(graph.stylesheets.map((x) => x.file)).toEqual([sheet, tokens]);
  const normal = join(root, "normal");
  const observed = join(root, "observed");
  await buildProject(root, normal);
  const observer = createViteObserver();
  await buildProject(root, observed, [observer.plugin]);
  expect(list(observed)).toEqual(list(normal));
  expect(observer.snapshot().transforms).toEqual(
    expect.arrayContaining([expect.objectContaining({ id: sheet })]),
  );
  const correlation = correlateViteModules(graph, observer.snapshot());
  expect(correlation.ok).toBe(true);
});
