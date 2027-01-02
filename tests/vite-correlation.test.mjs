import { describe, expect, test } from "bun:test";
import { correlateViteModules } from "../src/builders/vite-correlation.ts";

const span = { file: "/app/main.tsx", start: 1, end: 5 };
function edge(target, kind = "import") {
  return {
    kind,
    from: "/app/main.tsx",
    target,
    specifier: target,
    origin: span,
    resolution: {
      kind: "resolved",
      engine: "typescript",
      config: "/app/tsconfig.json",
      from: "/app/main.tsx",
      specifier: target,
      path: target,
      external: false,
    },
  };
}
function observation(
  id,
  importedIds,
  dynamicallyImportedIds,
  environment = "client",
) {
  return { id, importedIds, dynamicallyImportedIds, environment };
}

describe("correlação explícita entre fontes e build Vite", () => {
  test("comprova apenas arestas exatas e declara diferenças por ambiente", () => {
    const source = {
      ok: true,
      modules: [],
      stylesheets: [],
      limitations: [],
      edges: [
        edge("/app/Button.tsx"),
        edge("/app/Lazy.tsx", "dynamic-import"),
        edge("/app/Types.ts", "type-import"),
        edge("/app/NotObserved.tsx"),
      ],
    };
    const vite = {
      ok: true,
      transforms: [],
      failures: [],
      modules: [
        observation(
          "/app/main.tsx",
          ["/app/Button.tsx", "\0virtual"],
          ["/app/Lazy.tsx"],
        ),
        observation("/app/main.tsx", ["/app/Button.tsx"], [], "ssr"),
      ],
    };
    const result = correlateViteModules(source, vite);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("Expected correlation");
    expect(result.confirmed).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          target: "/app/Button.tsx",
          environment: "client",
        }),
        expect.objectContaining({
          target: "/app/Lazy.tsx",
          environment: "client",
        }),
        expect.objectContaining({
          target: "/app/Button.tsx",
          environment: "ssr",
        }),
      ]),
    );
    expect(result.unobserved).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          target: "/app/NotObserved.tsx",
          environment: "client",
        }),
        expect.objectContaining({
          target: "/app/Lazy.tsx",
          environment: "ssr",
        }),
      ]),
    );
    expect(result.builderOnly).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ target: "\0virtual", environment: "client" }),
      ]),
    );
    expect(
      result.confirmed.some((item) => item.target === "/app/Types.ts"),
    ).toBe(false);
  });

  test("observação com falhas não é apresentada como correlação completa", () => {
    const result = correlateViteModules(
      { ok: true, modules: [], stylesheets: [], edges: [], limitations: [] },
      {
        ok: false,
        transforms: [],
        modules: [],
        failures: [
          {
            code: "VITE_OBSERVATION_FAILED",
            stage: "transform",
            id: "/x",
            cause: "Error",
          },
        ],
      },
    );
    expect(result).toMatchObject({
      ok: false,
      code: "VITE_OBSERVATION_INCOMPLETE",
    });
  });

  test("módulo de fonte sem arestas não é considerado observado quando Vite não o viu", () => {
    const source = {
      ok: true,
      modules: [{ file: "/app/lone.tsx", analysis: { ok: true } }],
      stylesheets: [],
      edges: [],
      limitations: [],
    };
    const vite = { ok: true, transforms: [], failures: [], modules: [] };
    const result = correlateViteModules(source, vite);
    expect(result).toMatchObject({
      ok: true,
      coverage: "partial",
      modulesUnobserved: ["/app/lone.tsx"],
    });
  });

  test("módulo adicional do builder sem arestas não desaparece do relatório", () => {
    const source = {
      ok: true,
      modules: [],
      stylesheets: [],
      edges: [],
      limitations: [],
    };
    const vite = {
      ok: true,
      transforms: [],
      failures: [],
      modules: [observation("\0virtual-entry", [], [])],
    };
    expect(correlateViteModules(source, vite)).toMatchObject({
      ok: true,
      coverage: "partial",
      modulesBuilderOnly: [
        expect.objectContaining({
          id: "\0virtual-entry",
          environment: "client",
        }),
      ],
    });
  });
});

test("correlação inclui folhas CSS e imports quando Vite os observa", () => {
  const cssEdge = {
    kind: "stylesheet-import",
    from: "/app/main.css",
    target: "/app/base.css",
    specifier: "./base.css",
    origin: { file: "/app/main.css", start: 0, end: 20 },
    resolution: {
      kind: "resolved",
      engine: "builder",
      builder: "fixture",
      from: "/app/main.css",
      specifier: "./base.css",
      path: "/app/base.css",
      external: false,
    },
  };
  const source = {
    ok: true,
    modules: [],
    stylesheets: [{ file: "/app/main.css" }, { file: "/app/base.css" }],
    edges: [cssEdge],
    limitations: [],
  };
  const vite = {
    ok: true,
    failures: [],
    transforms: [],
    modules: [
      observation("/app/main.css", ["/app/base.css"], []),
      observation("/app/base.css", [], []),
    ],
  };
  const result = correlateViteModules(source, vite);
  expect(result).toMatchObject({
    ok: true,
    coverage: "matched",
    confirmed: [
      expect.objectContaining({
        kind: "stylesheet-import",
        target: "/app/base.css",
      }),
    ],
    modulesBuilderOnly: [],
    modulesUnobserved: [],
  });
});
