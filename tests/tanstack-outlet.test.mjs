import { expect, test } from "bun:test";
import { buildSourceComposition } from "../src/core/source-composition.ts";
import { buildSourceComponentInventory } from "../src/core/source-document.ts";
import { buildSourceModuleGraph } from "../src/parser/module-graph.ts";

function fixture(source) {
  const file = "/app/root.tsx";
  const graph = buildSourceModuleGraph([file], {
    read(path) {
      return path === file
        ? { kind: "source", file, source }
        : { kind: "read-error", file: path, reason: "missing" };
    },
    resolve(from, specifier) {
      return {
        kind: "resolved",
        from,
        specifier,
        path: `/deps/${specifier}/index.d.ts`,
        external: true,
        engine: "typescript-inferred",
        root: "/app",
      };
    },
  });
  const analysis = graph.modules[0].analysis,
    fn = analysis.functions.find((x) => x.name === "Root"),
    binding = analysis.bindings.find((x) => x.name === "Root");
  const visual = {
    kind: "source-function",
    file,
    name: "Root",
    origin: fn.origin,
    identity: { file, symbol: "Root", start: binding.origin.start },
    wrappers: [],
    roots: [],
  };
  return { graph, composition: buildSourceComposition([{ visual }], graph) };
}
test("Outlet do TanStack é ponto de encaixe rastreável sem virar componente visual", () => {
  for (const source of [
    `import {Outlet as RouteChild} from '@tanstack/react-router'; function Root(){return <main><RouteChild/></main>}`,
    `import * as Router from '@tanstack/react-router'; function Root(){return <main><Router.Outlet key="x"/></main>}`,
  ]) {
    const { graph, composition } = fixture(source);
    expect(composition.externalReferences).toEqual([]);
    expect(composition.routeSlots).toEqual([
      expect.objectContaining({ kind: "tanstack-outlet", placement: "direct" }),
    ]);
    const doc = buildSourceComponentInventory(composition, graph);
    expect(doc.ok).toBe(true);
    expect(doc.components[0].nodes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          routeSlot: expect.objectContaining({ kind: "tanstack-outlet" }),
          external: null,
          use: null,
        }),
      ]),
    );
  }
});
test("Outlet homônimo, com props ou uso condicionado não vira encaixe direto", () => {
  for (const source of [
    `import {Outlet} from 'other'; function Root(){return <main><Outlet/></main>}`,
    `import {Outlet} from '@tanstack/react-router'; function Root(){return <main><Outlet {...props}/></main>}`,
    `import {Outlet} from '@tanstack/react-router'; function Root(){return <main>{flag && <Outlet/>}</main>}`,
    `import {Outlet} from '@tanstack/react-router'; function Root(){return <Wrapper><Outlet/></Wrapper>}`,
  ]) {
    const { composition } = fixture(source);
    expect(
      composition.routeSlots.filter((x) => x.placement === "direct"),
    ).toHaveLength(0);
  }
});
test("o inventário rejeita ponto de encaixe omitido ou inventado", () => {
  const { graph, composition } = fixture(
    `import {Outlet} from '@tanstack/react-router'; function Root(){return <main><Outlet/></main>}`,
  );
  const [slot] = composition.routeSlots;
  for (const slots of [
    [],
    [{ ...slot, placement: "unresolved" }],
    [slot, slot],
  ])
    expect(
      buildSourceComponentInventory(
        { ...composition, routeSlots: slots },
        graph,
      ),
    ).toMatchObject({ ok: false, code: "SOURCE_ROUTE_SLOT_MISMATCH" });
});
