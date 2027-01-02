import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import { createFileSourceReader } from "../src/parser/file-reader.ts";
import { buildSourceModuleGraph } from "../src/parser/module-graph.ts";
import { createTypeScriptResolver } from "../src/parser/module-resolution.ts";

function fixture() {
  const files = new Map([
    [
      "/project/app.tsx",
      'import { Button as Save } from "./button"; import "./missing"; import type { Settings } from "./types"; export { Button } from "./button"; const lazy = import(path);',
    ],
    [
      "/project/button.tsx",
      'import { App } from "./app"; export function Button() { return <button/>; }',
    ],
    ["/project/types.ts", "export interface Settings { dark: boolean }"],
  ]);
  const targets = new Map([
    ["/project/app.tsx|./button", "/project/button.tsx"],
    ["/project/app.tsx|./types", "/project/types.ts"],
    ["/project/button.tsx|./app", "/project/app.tsx"],
  ]);
  return {
    read(file) {
      const source = files.get(file);
      return source === undefined
        ? { kind: "read-error", file, reason: "not found" }
        : { kind: "source", file, source };
    },
    resolve(from, specifier) {
      const path = targets.get(`${from}|${specifier}`);
      return path
        ? {
            kind: "resolved",
            engine: "typescript",
            config: "/project/tsconfig.json",
            path,
            from,
            specifier,
            external: false,
          }
        : {
            kind: "unresolved",
            engine: "typescript",
            config: "/project/tsconfig.json",
            from,
            specifier,
          };
    },
  };
}

describe("grafo de módulos baseado em fontes", () => {
  test("liga imports e reexports sem perder tipo, ciclos ou referências não resolvidas", () => {
    const result = buildSourceModuleGraph(["/project/app.tsx"], fixture());
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("Expected graph");
    expect(result.modules.map((module) => module.file)).toEqual([
      "/project/app.tsx",
      "/project/button.tsx",
      "/project/types.ts",
    ]);
    expect(result.edges).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: "import",
          from: "/project/app.tsx",
          target: "/project/button.tsx",
        }),
        expect.objectContaining({
          kind: "type-import",
          from: "/project/app.tsx",
          target: "/project/types.ts",
        }),
        expect.objectContaining({
          kind: "reexport",
          from: "/project/app.tsx",
          target: "/project/button.tsx",
        }),
        expect.objectContaining({
          kind: "import",
          from: "/project/button.tsx",
          target: "/project/app.tsx",
        }),
      ]),
    );
    expect(result.limitations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: "MODULE_UNRESOLVED",
          specifier: "./missing",
        }),
        expect.objectContaining({ code: "DYNAMIC_SPECIFIER_UNRESOLVED" }),
      ]),
    );
    expect(buildSourceModuleGraph(["/project/app.tsx"], fixture())).toEqual(
      result,
    );
  });

  test("arquivo de entrada ausente e erro sintático são falhas explícitas", () => {
    expect(buildSourceModuleGraph([], fixture())).toMatchObject({
      ok: false,
      code: "NO_ENTRY",
    });
    expect(
      buildSourceModuleGraph(["/project/absent.tsx"], fixture()),
    ).toMatchObject({
      ok: false,
      code: "SOURCE_READ_FAILED",
      file: "/project/absent.tsx",
    });
    const broken = fixture();
    broken.read = (file) => ({ kind: "source", file, source: "import {" });
    expect(
      buildSourceModuleGraph(["/project/broken.tsx"], broken),
    ).toMatchObject({
      ok: false,
      code: "SOURCE_SYNTAX_ERROR",
      file: "/project/broken.tsx",
    });
  });

  test("preserva resolução fornecida pelo builder sem tratá-la como TypeScript", () => {
    const services = fixture();
    services.resolve = (from, specifier) => ({
      kind: "resolved",
      engine: "builder",
      builder: "vite",
      from,
      specifier,
      path: "/project/button.tsx",
      external: true,
    });
    const result = buildSourceModuleGraph(["/project/app.tsx"], services);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("Expected graph");
    expect(result.edges[0].resolution).toMatchObject({
      engine: "builder",
      builder: "vite",
    });
    expect(result.limitations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: "EXTERNAL_MODULE_NOT_ANALYZED" }),
      ]),
    );
  });

  test("reprova adaptador que devolve origem ou especificador diferente", () => {
    const services = fixture();
    services.resolve = (_from, specifier) => ({
      kind: "unresolved",
      engine: "typescript",
      config: "/project/tsconfig.json",
      from: "/project/other.tsx",
      specifier,
    });
    expect(
      buildSourceModuleGraph(["/project/app.tsx"], services),
    ).toMatchObject({
      ok: false,
      code: "RESOLUTION_IDENTITY_MISMATCH",
    });
  });

  test("reprova leitura que devolve outro arquivo", () => {
    const services = fixture();
    services.read = () => ({
      kind: "source",
      file: "/project/wrong.tsx",
      source: "export {};",
    });
    expect(
      buildSourceModuleGraph(["/project/app.tsx"], services),
    ).toMatchObject({
      ok: false,
      code: "SOURCE_IDENTITY_MISMATCH",
    });
  });

  test("analisa rota real do TanStack e registra o limite de dependências externas", () => {
    const entry = resolve("labs/tanstack/src/routes/index.tsx");
    const page = resolve("labs/tanstack/src/components/pagina.tsx");
    const resolver = createTypeScriptResolver(
      resolve("labs/tanstack/tsconfig.json"),
    );
    expect(resolver.ok).toBe(true);
    if (!resolver.ok) throw new Error("Expected valid lab config");
    const result = buildSourceModuleGraph([entry], {
      read: createFileSourceReader(),
      resolve: resolver.resolve,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("Expected source graph");
    expect(result.modules.map((item) => item.file)).toContain(page);
    expect(result.edges).toContainEqual(
      expect.objectContaining({
        from: entry,
        target: page,
        specifier: "../components/pagina",
        kind: "import",
      }),
    );
    expect(result.limitations.length).toBeGreaterThan(0);
  });
});

test("observador recebe a análise da mesma fonte processada pelo grafo", () => {
  const inputs = fixture();
  const observed = [];
  const result = buildSourceModuleGraph(["/project/app.tsx"], {
    ...inputs,
    onSource(file, source, analysis) {
      observed.push({ file, source, analysis });
    },
  });
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error("Expected graph");
  expect(observed.map((item) => item.file).sort()).toEqual(
    result.modules.map((item) => item.file),
  );
  for (const item of observed) {
    expect(item.analysis).toEqual(
      result.modules.find((module) => module.file === item.file).analysis,
    );
    expect(item.source).toBe(inputs.read(item.file).source);
  }
});

test("grafo acompanha CSS importado e seus @imports sem executar builder", () => {
  const files = new Map([
    ["/app/main.ts", `import './theme.css';`],
    [
      "/app/theme.css",
      `@import './tokens.css' screen; .card { color: var(--fg); }`,
    ],
    ["/app/tokens.css", `:root { --fg: #fff; }`],
  ]);
  const targets = new Map([
    ["/app/main.ts|./theme.css", "/app/theme.css"],
    ["/app/theme.css|./tokens.css", "/app/tokens.css"],
  ]);
  const graph = buildSourceModuleGraph(["/app/main.ts"], {
    read(file) {
      const source = files.get(file);
      return source === undefined
        ? { kind: "read-error", file, reason: "missing" }
        : { kind: "source", file, source };
    },
    resolve(from, specifier) {
      const path = targets.get(`${from}|${specifier}`);
      return path
        ? {
            kind: "resolved",
            from,
            specifier,
            path,
            external: false,
            engine: "builder",
            builder: "fixture",
          }
        : {
            kind: "unresolved",
            from,
            specifier,
            engine: "builder",
            builder: "fixture",
          };
    },
  });
  expect(graph.ok).toBe(true);
  if (!graph.ok) throw new Error("graph");
  expect(graph.stylesheets.map((x) => x.file)).toEqual([
    "/app/theme.css",
    "/app/tokens.css",
  ]);
  expect(graph.edges).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        kind: "stylesheet-import",
        from: "/app/theme.css",
        target: "/app/tokens.css",
      }),
    ]),
  );
  expect(graph.stylesheets[1].analysis.declarations).toEqual([
    expect.objectContaining({ property: "--fg", value: "#fff" }),
  ]);
});

test("CSS inválido alcançável falha sem inventário visual parcial", () => {
  const files = new Map([
    ["/app/main.ts", `import './bad.css'`],
    ["/app/bad.css", "a { color: red;"],
  ]);
  const graph = buildSourceModuleGraph(["/app/main.ts"], {
    read(file) {
      const source = files.get(file);
      return source === undefined
        ? { kind: "read-error", file, reason: "missing" }
        : { kind: "source", file, source };
    },
    resolve(from, specifier) {
      return {
        kind: "resolved",
        from,
        specifier,
        path: "/app/bad.css",
        external: false,
        engine: "builder",
        builder: "fixture",
      };
    },
  });
  expect(graph).toMatchObject({
    ok: false,
    code: "STYLESHEET_SYNTAX_ERROR",
    file: "/app/bad.css",
  });
});

test("import CSS com escape não interpretado vira limitação por origem", () => {
  const files = new Map([
    ["/app/main.ts", `import './theme.css'`],
    ["/app/theme.css", String.raw`@import "./f\6f.css";`],
  ]);
  const graph = buildSourceModuleGraph(["/app/main.ts"], {
    read(file) {
      const source = files.get(file);
      return source === undefined
        ? { kind: "read-error", file, reason: "missing" }
        : { kind: "source", file, source };
    },
    resolve(from, specifier) {
      return {
        kind: "resolved",
        from,
        specifier,
        path: "/app/theme.css",
        external: false,
        engine: "builder",
        builder: "fixture",
      };
    },
  });
  expect(graph.ok).toBe(true);
  if (!graph.ok) throw new Error("graph");
  expect(graph.limitations).toEqual([
    expect.objectContaining({
      code: "STYLESHEET_IMPORT_UNRESOLVED",
      from: "/app/theme.css",
    }),
  ]);
});
