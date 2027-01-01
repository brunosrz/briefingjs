import { expect, test } from "bun:test";
import { bindRouteSources } from "../src/core/route-source-binding.ts";
import { buildSourceComposition } from "../src/core/source-composition.ts";
import { analyzeTanStackRoutes } from "../src/frameworks/tanstack-routes.ts";
import { buildSourceModuleGraph } from "../src/parser/module-graph.ts";

function fixture(files, targets) {
  const graph = buildSourceModuleGraph(["/app/route.tsx"], {
    read(file) {
      return files[file] === undefined
        ? { kind: "read-error", file, reason: "missing" }
        : { kind: "source", file, source: files[file] };
    },
    resolve(from, specifier) {
      const path = targets[`${from}|${specifier}`];
      return path
        ? {
            kind: "resolved",
            from,
            specifier,
            path,
            external: false,
            engine: "builder",
            builder: "test",
          }
        : {
            kind: "unresolved",
            from,
            specifier,
            engine: "builder",
            builder: "test",
          };
    },
  });
  if (!graph.ok) throw new Error("graph");
  const routes = analyzeTanStackRoutes(
    "/app/route.tsx",
    files["/app/route.tsx"],
  );
  if (!routes.ok) throw new Error("routes");
  return {
    graph,
    roots: bindRouteSources(routes.routes, graph, routes.limitations),
  };
}

test("compõe componentes menores antes dos maiores seguindo imports reais e usos", () => {
  const files = {
    "/app/route.tsx": `import { createFileRoute } from '@tanstack/react-router'; import { Card } from './card'; export const Route = createFileRoute('/')({component:Page}); function Page(){return <main><Card/><Card/></main>}`,
    "/app/card.tsx": `import { Button as Save } from './button'; export function Card(){return <article><Save/></article>}`,
    "/app/button.tsx": `export function Button(){return <button>OK</button>} export function Unused(){return <div/>}`,
  };
  const { graph, roots } = fixture(files, {
    "/app/route.tsx|./card": "/app/card.tsx",
    "/app/card.tsx|./button": "/app/button.tsx",
  });
  const composition = buildSourceComposition(roots, graph);
  expect(composition.order).not.toBeNull();
  const names = composition.order.map(
    (id) => composition.components.find((c) => c.id === id).name,
  );
  expect(names).toEqual(["Button", "Card", "Page"]);
  expect(composition.uses).toHaveLength(3);
  expect(composition.components.some((c) => c.name === "Unused")).toBe(false);
  expect(composition.limitations).toEqual([]);
});

test("referência externa não vira componente inventado e preserva origem", () => {
  const files = {
    "/app/route.tsx": `import { createFileRoute } from '@tanstack/react-router'; import * as Tabs from '@radix-ui/react-tabs'; export const Route=createFileRoute('/')({component:Page}); function Page(){return <Tabs.Root/>}`,
  };
  const { graph, roots } = fixture(files, {});
  const composition = buildSourceComposition(roots, graph);
  expect(composition.components.map((c) => c.name)).toEqual(["Page"]);
  expect(composition.limitations).toEqual([
    expect.objectContaining({
      code: "COMPONENT_REFERENCE_UNRESOLVED",
      tag: "Tabs.Root",
      origin: expect.objectContaining({ file: "/app/route.tsx" }),
    }),
  ]);
});

test("componente recursivo deixa ciclo explícito sem ordem falsa", () => {
  const files = {
    "/app/route.tsx": `import { createFileRoute } from '@tanstack/react-router'; export const Route=createFileRoute('/')({component:Page}); function Page(){return <Page/>}`,
  };
  const { graph, roots } = fixture(files, {});
  const composition = buildSourceComposition(roots, graph);
  expect(composition.order).toBeNull();
  expect(composition.limitations).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ code: "COMPONENT_COMPOSITION_CYCLE" }),
    ]),
  );
  expect(composition.limitations).toContainEqual(
    expect.objectContaining({
      code: "COMPONENT_COMPOSITION_CYCLE",
      tag: "Page",
      origin: expect.objectContaining({
        file: "/app/route.tsx",
        start: files["/app/route.tsx"].indexOf("<Page/>"),
      }),
    }),
  );
});

test("duas definições memo da mesma função mantêm componentes e usos distintos", () => {
  const files = {
    "/app/route.tsx": `import { createFileRoute } from '@tanstack/react-router'; import { memo } from 'react';
    function Icon(){return <i/>} function Render(){return <Icon/>}
    const One=memo(Render); const Two=memo(Render);
    export const Route=createFileRoute('/')({component:Page}); function Page(){return <><One/><Two/></>}`,
  };
  const { graph, roots } = fixture(files, {});
  const result = buildSourceComposition(roots, graph);
  expect(result.order).not.toBeNull();
  expect(result.components.map((x) => x.name).sort()).toEqual([
    "Icon",
    "One",
    "Page",
    "Two",
  ]);
  expect(result.uses).toHaveLength(4);
  expect(new Set(result.uses.map((x) => x.id)).size).toBe(4);
});

test("referência Radix e alias do projeto são inventariados como limite explícito", () => {
  const files = {
    "/app/route.tsx": `import { createFileRoute } from '@tanstack/react-router'; import { Sheet } from './sheet'; export const Route = createFileRoute('/')({component:Page}); function Page(){return <Sheet/>}`,
    "/app/sheet.tsx": `import * as Dialog from '@radix-ui/react-dialog'; export const Sheet = Dialog.Root;`,
  };
  const graph = buildSourceModuleGraph(["/app/route.tsx"], {
    read(file) {
      return files[file] === undefined
        ? { kind: "read-error", file, reason: "missing" }
        : { kind: "source", file, source: files[file] };
    },
    resolve(from, specifier) {
      const external = specifier === "@radix-ui/react-dialog";
      const path = external
        ? "/deps/radix/index.d.ts"
        : specifier === "./sheet"
          ? "/app/sheet.tsx"
          : null;
      return path
        ? {
            kind: "resolved",
            from,
            specifier,
            path,
            external,
            engine: "builder",
            builder: "test",
          }
        : {
            kind: "unresolved",
            from,
            specifier,
            engine: "builder",
            builder: "test",
          };
    },
  });
  if (!graph.ok) throw new Error("graph");
  const route = analyzeTanStackRoutes(
    "/app/route.tsx",
    files["/app/route.tsx"],
  );
  if (!route.ok) throw new Error("route");
  const result = buildSourceComposition(
    bindRouteSources(route.routes, graph),
    graph,
  );
  expect(result.externalReferences).toEqual([
    expect.objectContaining({
      tag: "Sheet",
      specifier: "@radix-ui/react-dialog",
      exported: "Root",
      aliases: [expect.objectContaining({ symbol: "Sheet" })],
    }),
  ]);
  expect(result.limitations).toEqual([
    expect.objectContaining({
      code: "COMPONENT_LIBRARY_UNSUPPORTED",
      tag: "Sheet",
    }),
  ]);
});
