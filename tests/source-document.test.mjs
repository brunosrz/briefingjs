import { expect, test } from "bun:test";
import { buildSourceComposition } from "../src/core/source-composition.ts";
import {
  buildSourceComponentInventory,
  buildSourceDocument,
} from "../src/core/source-document.ts";
import { analyzeSource } from "../src/parser/source.ts";

function fixture() {
  const file = "/app/page.tsx";
  const source = `function Leaf({label}) { return <button className="base">{label}</button> }
 function Page(){return <main><h1>Olá</h1><Leaf label="Oi"/><Leaf label="Tchau"/></main>}
 function Root(){return <div/>}`;
  const analysis = analyzeSource(file, source);
  const graph = {
    ok: true,
    modules: [{ file, analysis }],
    stylesheets: [],
    edges: [],
    limitations: [],
  };
  function visual(name) {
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
  }
  const route = {
    framework: "tanstack-router",
    id: "/",
    availability: "static-id",
    parameters: [],
    origin: { file, start: 0, end: 1 },
    component: {
      kind: "reference",
      name: "Page",
      origin: { file, start: 0, end: 1 },
    },
    hooks: [],
    manifest: {
      fullPath: "/",
      origin: { file: "/app/tree.ts", start: 0, end: 1 },
      parent: { file: "/app/root.tsx" },
    },
    visual: visual("Page"),
  };
  const root = {
    framework: "tanstack-router",
    id: "__root__",
    origin: { file: "/app/root.tsx", start: 0, end: 1 },
    component: {
      kind: "reference",
      name: "Root",
      origin: { file, start: 0, end: 1 },
    },
    hooks: [],
    visual: visual("Root"),
  };
  // Layout source identity must resolve from the declaring module.
  root.origin = { file, start: 0, end: 1 };
  route.manifest.parent = { file };
  // Distinct route and layout source files are needed for ancestry; provide an alias module.
  const rootFile = "/app/root.tsx";
  const rootAnalysis = analyzeSource(
    rootFile,
    "import {Outlet} from '@tanstack/react-router'; export function Root(){return <div><Outlet/></div>}",
  );
  graph.modules.push({ file: rootFile, analysis: rootAnalysis });
  graph.edges.push({
    kind: "import",
    from: rootFile,
    target: "/deps/router.d.ts",
    specifier: "@tanstack/react-router",
    origin: { file: rootFile, start: 0, end: 1 },
    resolution: {
      kind: "resolved",
      from: rootFile,
      path: "/deps/router.d.ts",
      specifier: "@tanstack/react-router",
      external: true,
      engine: "typescript-inferred",
      root: "/app",
    },
  });
  const rootFn = rootAnalysis.functions[0],
    rootBinding = rootAnalysis.bindings.find((x) => x.name === "Root");
  root.origin = { file: rootFile, start: 0, end: 1 };
  root.component.origin = root.origin;
  root.visual = {
    kind: "source-function",
    file: rootFile,
    name: "Root",
    origin: rootFn.origin,
    identity: {
      file: rootFile,
      symbol: "Root",
      start: rootBinding.origin.start,
    },
    wrappers: [],
    roots: rootAnalysis.markup
      .filter((x) => x.parent === null)
      .map((x) => x.id),
  };
  route.manifest.parent = { file: rootFile };
  const routes = [route],
    layouts = [root];
  const composition = buildSourceComposition([route, root], graph);
  return { graph, routes, layouts, composition };
}

test("materializa componentes menores primeiro com nós, atributos e usos nas posições da origem", () => {
  const input = fixture();
  const result = buildSourceDocument(input);
  expect(result.ok).toBe(true);
  const leaf = result.components.find((x) => x.definition.name === "Leaf");
  const page = result.components.find((x) => x.definition.name === "Page");
  expect(result.components.indexOf(leaf)).toBeLessThan(
    result.components.indexOf(page),
  );
  expect(leaf.nodes).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        source: expect.objectContaining({
          kind: "element",
          tag: "button",
          attributes: expect.arrayContaining([
            expect.objectContaining({ name: "className", value: "base" }),
          ]),
        }),
      }),
    ]),
  );
  const uses = page.nodes.filter((x) => x.use !== null);
  expect(uses).toHaveLength(2);
  expect(uses.map((x) => x.use.target)).toEqual([
    leaf.definition.id,
    leaf.definition.id,
  ]);
  expect(uses[0].use.id).not.toBe(uses[1].use.id);
  expect(uses[0].source.attributes).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ name: "label", value: "Oi" }),
    ]),
  );
  expect(
    page.nodes.some((x) => x.source.kind === "text" && x.source.raw === "Olá"),
  ).toBe(true);
  expect(result.plan.pages[0].frames).toHaveLength(3);
});

test("rota estruturalmente inválida bloqueia o documento inteiro sem componentes parciais", () => {
  const input = fixture();
  input.routes.push({
    ...input.routes[0],
    id: "/broken",
    visual: { kind: "unresolved", code: "ROUTE_COMPONENT_UNRESOLVED" },
  });
  const result = buildSourceDocument(input);
  expect(result).toMatchObject({ ok: false, code: "SOURCE_PLAN_INVALID" });
  expect(result.components).toBeUndefined();
});

test("resolve componente declarado dentro do escopo da página", () => {
  const input = fixture();
  const module = input.graph.modules.find((x) => x.file === "/app/page.tsx");
  module.analysis = analyzeSource(
    module.file,
    "function Page(){ function Leaf(){return <b>oi</b>} return <main><Leaf/></main> }",
  );
  const page = module.analysis.functions.find((x) => x.name === "Page");
  const binding = module.analysis.bindings.find((x) => x.name === "Page");
  input.routes[0].visual = {
    kind: "source-function",
    file: module.file,
    name: "Page",
    origin: page.origin,
    identity: {
      file: module.file,
      symbol: "Page",
      start: binding.origin.start,
    },
    wrappers: [],
    roots: module.analysis.markup
      .filter(
        (x) =>
          x.functionStart === page.origin.start &&
          x.parent === null &&
          x.returnOrigin !== null,
      )
      .map((x) => x.id),
  };
  input.composition = buildSourceComposition(
    [...input.routes, ...input.layouts],
    input.graph,
  );
  const result = buildSourceDocument(input);
  expect(result.ok).toBe(true);
  expect(result.components.some((x) => x.definition.name === "Leaf")).toBe(
    true,
  );
});

test("inventário conserva referência recursiva finita sem abrir gate de emissão", () => {
  const input = fixture();
  const module = input.graph.modules.find((x) => x.file === "/app/page.tsx");
  module.analysis = analyzeSource(
    module.file,
    "function Page(){return <main>{items.map(item=><Page key={item.id}/>)}</main>}",
  );
  const page = module.analysis.functions.find((x) => x.name === "Page"),
    binding = module.analysis.bindings.find((x) => x.name === "Page");
  input.routes[0].visual = {
    kind: "source-function",
    file: module.file,
    name: "Page",
    origin: page.origin,
    identity: {
      file: module.file,
      symbol: "Page",
      start: binding.origin.start,
    },
    wrappers: [],
    roots: module.analysis.markup
      .filter(
        (x) =>
          x.functionStart === page.origin.start &&
          x.parent === null &&
          x.returnOrigin !== null,
      )
      .map((x) => x.id),
  };
  input.composition = buildSourceComposition(
    [...input.routes, ...input.layouts],
    input.graph,
  );
  const inventory = buildSourceComponentInventory(
    input.composition,
    input.graph,
  );
  expect(inventory.ok).toBe(true);
  expect(inventory.order).toBeNull();
  const pageTree = inventory.components.find(
    (x) => x.definition.name === "Page",
  );
  expect(pageTree.kind).toBe("source");
  expect(
    pageTree.nodes.some(
      (x) =>
        x.use?.owner === pageTree.definition.id &&
        x.use?.target === pageTree.definition.id,
    ),
  ).toBe(true);
  expect(inventory.cycles).toEqual([
    expect.objectContaining({
      components: [pageTree.definition.id],
      uses: [
        expect.objectContaining({
          owner: pageTree.definition.id,
          target: pageTree.definition.id,
        }),
      ],
    }),
  ]);
  expect(buildSourceDocument(input)).toMatchObject({
    ok: false,
    code: "SOURCE_PLAN_INVALID",
  });
});

test("inventário nomeia componente sem JSX sem inventar conteúdo", () => {
  const input = fixture();
  const module = input.graph.modules.find((x) => x.file === "/app/page.tsx");
  module.analysis = analyzeSource(
    module.file,
    "function Child(){return null} function Page(){return <main><Child/></main>}",
  );
  const page = module.analysis.functions.find((x) => x.name === "Page"),
    binding = module.analysis.bindings.find((x) => x.name === "Page");
  input.routes[0].visual = {
    kind: "source-function",
    file: module.file,
    name: "Page",
    origin: page.origin,
    identity: {
      file: module.file,
      symbol: "Page",
      start: binding.origin.start,
    },
    wrappers: [],
    roots: module.analysis.markup
      .filter(
        (x) =>
          x.functionStart === page.origin.start &&
          x.parent === null &&
          x.returnOrigin !== null,
      )
      .map((x) => x.id),
  };
  input.composition = buildSourceComposition(
    [...input.routes, ...input.layouts],
    input.graph,
  );
  const inventory = buildSourceComponentInventory(
    input.composition,
    input.graph,
  );
  expect(inventory.ok).toBe(true);
  expect(inventory.components).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        kind: "unresolved",
        definition: expect.objectContaining({ name: "Child" }),
        code: "SOURCE_MARKUP_MISMATCH",
      }),
    ]),
  );
  expect(buildSourceDocument(input)).toMatchObject({
    ok: false,
    code: "SOURCE_PLAN_INVALID",
  });
});

test("inventário rejeita uso que aponta para componente diferente do JSX real", () => {
  const input = fixture();
  const root = input.composition.components.find((x) => x.name === "Root");
  input.composition = {
    ...input.composition,
    uses: input.composition.uses.map((use, index) =>
      index === 0 ? { ...use, target: root.id } : use,
    ),
  };
  expect(
    buildSourceComponentInventory(input.composition, input.graph),
  ).toMatchObject({ ok: false, code: "SOURCE_USE_MISMATCH" });
});

test("inventário não omite uso local que existe no JSX", () => {
  const input = fixture();
  input.composition = { ...input.composition, uses: [] };
  expect(
    buildSourceComponentInventory(input.composition, input.graph),
  ).toMatchObject({ ok: false, code: "SOURCE_USE_MISMATCH" });
});
