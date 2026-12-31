import { expect, test } from "bun:test";
import { componentId, useId } from "../src/core/identities.ts";
import { planSourcePages } from "../src/core/source-page-plan.ts";
import { analyzeSource } from "../src/parser/source.ts";

const span = (file, start = 0) => ({ file, start, end: start + 1 });
const sources = new Map([
  ["/app/root.tsx", "function Root(){ return <div/>; }"],
  ["/app/page.tsx", "function Page(){ return <main/>; }"],
]);
const modules = [...sources].map(([file, source]) => ({
  file,
  analysis: analyzeSource(file, source),
}));
const graph = {
  ok: true,
  modules,
  stylesheets: [],
  edges: [],
  limitations: [],
};
const visual = (file, name) => {
  const analysis = modules.find((x) => x.file === file).analysis;
  const fn = analysis.functions.find((x) => x.name === name);
  const binding = analysis.bindings.find((x) => x.name === name);
  return {
    kind: "source-function",
    file,
    name,
    origin: fn.origin,
    identity: { file, symbol: name, start: binding.origin.start },
    wrappers: [],
    roots: analysis.markup
      .filter(
        (x) =>
          x.functionStart === fn.origin.start &&
          x.parent === null &&
          x.returnOrigin !== null,
      )
      .map((x) => x.id),
  };
};
const layout = {
  framework: "tanstack-router",
  id: "__root__",
  origin: span("/app/root.tsx"),
  component: { kind: "reference", name: "Root", origin: span("/app/root.tsx") },
  hooks: ["beforeLoad"],
  visual: visual("/app/root.tsx", "Root"),
};
function route(id, path, view = visual("/app/page.tsx", "Page")) {
  return {
    framework: "tanstack-router",
    id,
    availability: id.includes("$") ? "parameterized" : "static-id",
    parameters: id.includes("$") ? ["id"] : [],
    origin: span("/app/page.tsx"),
    component: {
      kind: "reference",
      name: "Page",
      origin: span("/app/page.tsx"),
    },
    hooks: [],
    manifest: {
      fullPath: path,
      origin: span("/app/tree.ts"),
      parent: { file: "/app/root.tsx" },
    },
    visual: view,
  };
}
function composition() {
  const components = [
    layout.visual.identity,
    visual("/app/page.tsx", "Page").identity,
  ].map((origin) => ({
    id: componentId(origin.file, origin.symbol, origin.start),
    name: origin.symbol,
    origin,
  }));
  return {
    components,
    uses: [],
    order: components.map((x) => x.id),
    externalReferences: [],
    limitations: [],
  };
}
function plan(input) {
  return planSourcePages({ ...input, graph });
}

test("planeja três frames por rota concreta e declara padrões dinâmicos", () => {
  const result = plan({
    routes: [route("/", "/"), route("/items/$id", "/items/$id")],
    layouts: [layout],
    composition: composition(),
  });
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error("plan");
  expect(result.pages).toEqual([
    expect.objectContaining({
      path: "/",
      frames: [
        expect.objectContaining({ width: 390, measurement: "unmeasured" }),
        expect.objectContaining({ width: 834, measurement: "unmeasured" }),
        expect.objectContaining({ width: 1440, measurement: "unmeasured" }),
      ],
    }),
  ]);
  expect(result.dynamicPatterns).toEqual([
    expect.objectContaining({ id: "/items/$id", path: "/items/$id" }),
  ]);
});

test("qualquer rota concreta sem componente bloqueia o plano inteiro", () => {
  const missing = { kind: "unresolved", code: "ROUTE_COMPONENT_UNRESOLVED" };
  const result = plan({
    routes: [route("/", "/"), route("/broken", "/broken", missing)],
    layouts: [layout],
    composition: composition(),
  });
  expect(result).toMatchObject({
    ok: false,
    diagnostics: expect.arrayContaining([
      expect.objectContaining({
        code: "ROUTE_COMPONENT_UNRESOLVED",
        route: "/broken",
      }),
    ]),
  });
  expect(result.pages).toBeUndefined();
});

test("caminho desconhecido ou componentes não resolvidos não viram plano completo", () => {
  const unknown = { ...route("/", "/"), manifest: null };
  expect(
    plan({ routes: [unknown], layouts: [layout], composition: composition() }),
  ).toMatchObject({
    ok: false,
    diagnostics: expect.arrayContaining([
      expect.objectContaining({ code: "ROUTE_URL_UNRESOLVED" }),
    ]),
  });
  const incomplete = {
    ...composition(),
    order: null,
    limitations: [
      { code: "COMPONENT_COMPOSITION_CYCLE", tag: null, origin: null },
    ],
  };
  expect(
    plan({
      routes: [route("/", "/")],
      layouts: [layout],
      composition: incomplete,
    }),
  ).toMatchObject({
    ok: false,
    diagnostics: expect.arrayContaining([
      expect.objectContaining({ code: "COMPONENT_GRAPH_INCOMPLETE" }),
    ]),
  });
});

test("layout pai não reconhecido bloqueia a rota em vez de descartar seu guard", () => {
  const result = plan({
    routes: [route("/", "/")],
    layouts: [],
    composition: composition(),
  });
  expect(result).toMatchObject({
    ok: false,
    diagnostics: expect.arrayContaining([
      expect.objectContaining({ code: "ROUTE_PARENT_UNRESOLVED", route: "/" }),
    ]),
  });
});

test("raiz JSX inventada reprova o plano em vez de gerar página", () => {
  const forged = { ...visual("/app/page.tsx", "Page"), roots: ["invented"] };
  const result = plan({
    routes: [route("/", "/", forged)],
    layouts: [layout],
    composition: composition(),
  });
  expect(result).toMatchObject({
    ok: false,
    diagnostics: expect.arrayContaining([
      expect.objectContaining({ code: "ROUTE_MARKUP_ID_MISMATCH", route: "/" }),
    ]),
  });
});

test("rota não aceita outra função válida como se fosse seu componente", () => {
  const forged = visual("/app/root.tsx", "Root");
  const result = plan({
    routes: [route("/", "/", forged)],
    layouts: [layout],
    composition: composition(),
  });
  expect(result).toMatchObject({
    ok: false,
    diagnostics: expect.arrayContaining([
      expect.objectContaining({
        code: "ROUTE_COMPONENT_ID_MISMATCH",
        route: "/",
      }),
    ]),
  });
});

test("componente inventado com ID válido reprova a validação contra o código", () => {
  const fake = { file: "/app/page.tsx", symbol: "InventedHeader", start: 999 };
  const extra = {
    id: componentId(fake.file, fake.symbol, fake.start),
    name: fake.symbol,
    origin: fake,
  };
  const base = composition();
  const result = plan({
    routes: [route("/", "/")],
    layouts: [layout],
    composition: {
      ...base,
      components: [...base.components, extra],
      order: [...base.order, extra.id],
    },
  });
  expect(result).toMatchObject({
    ok: false,
    diagnostics: expect.arrayContaining([
      expect.objectContaining({ code: "COMPONENT_SOURCE_MISMATCH" }),
    ]),
  });
});

test("uso inventado com IDs válidos reprova associação ao JSX de origem", () => {
  const base = composition();
  const page = base.components.find((x) => x.name === "Page");
  const target = base.components.find((x) => x.name === "Root");
  const origin = { file: "/app/page.tsx", symbol: "Root", start: 999 };
  const edge = {
    id: useId(origin.file, origin.symbol, origin.start, page.id),
    owner: page.id,
    target: target.id,
    origin,
  };
  const result = plan({
    routes: [route("/", "/")],
    layouts: [layout],
    composition: { ...base, uses: [edge] },
  });
  expect(result).toMatchObject({
    ok: false,
    diagnostics: expect.arrayContaining([
      expect.objectContaining({ code: "COMPONENT_USE_SOURCE_MISMATCH" }),
    ]),
  });
});

test("não aceita omitir os componentes extraídos da fonte", () => {
  const base = composition();
  const result = plan({
    routes: [route("/", "/")],
    layouts: [layout],
    composition: {
      ...base,
      components: base.components.filter((x) => x.name !== "Root"),
      order: base.order.filter(
        (id) => id !== base.components.find((x) => x.name === "Root").id,
      ),
    },
  });
  expect(result).toMatchObject({
    ok: false,
    diagnostics: expect.arrayContaining([
      expect.objectContaining({ code: "COMPONENT_SOURCE_MISMATCH" }),
    ]),
  });
});

test("informa a origem e o símbolo de cada limitação estrutural", () => {
  const brokenSources = new Map(sources);
  brokenSources.set(
    "/app/page.tsx",
    "function Page(){ return <UnknownControl/>; }",
  );
  const brokenModules = [...brokenSources].map(([file, source]) => ({
    file,
    analysis: analyzeSource(file, source),
  }));
  const brokenGraph = { ...graph, modules: brokenModules };
  const pageAnalysis = brokenModules.find(
    (item) => item.file === "/app/page.tsx",
  ).analysis;
  const fn = pageAnalysis.functions.find((item) => item.name === "Page");
  const pageVisual = {
    ...visual("/app/page.tsx", "Page"),
    origin: fn.origin,
    roots: pageAnalysis.markup
      .filter(
        (item) =>
          item.functionStart === fn.origin.start &&
          item.parent === null &&
          item.returnOrigin !== null,
      )
      .map((item) => item.id),
  };
  const result = planSourcePages({
    graph: brokenGraph,
    routes: [route("/", "/", pageVisual)],
    layouts: [layout],
    composition: composition(),
  });
  expect(result).toMatchObject({
    ok: false,
    diagnostics: expect.arrayContaining([
      expect.objectContaining({
        code: "COMPONENT_REFERENCE_UNRESOLVED",
        subject: "UnknownControl",
        origin: expect.objectContaining({ file: "/app/page.tsx" }),
      }),
    ]),
  });
});
