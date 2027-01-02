import { expect, test } from "bun:test";
import { buildSourceComposition } from "../src/core/source-composition.ts";
import { buildSourceComponentInventory } from "../src/core/source-document.ts";
import { buildSourceModuleGraph } from "../src/parser/module-graph.ts";

function fixture(source) {
  const file = "/app/page.tsx";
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
    fn = analysis.functions.find((x) => x.name === "Page"),
    binding = analysis.bindings.find((x) => x.name === "Page");
  const visual = {
    kind: "source-function",
    file,
    name: "Page",
    origin: fn.origin,
    identity: { file, symbol: "Page", start: binding.origin.start },
    wrappers: [],
    roots: [],
  };
  return { graph, composition: buildSourceComposition([{ visual }], graph) };
}
test("Fragment do React preserva filhos e key sem virar componente ou nó visual", () => {
  for (const source of [
    `import {Fragment as Group} from 'react'; function Page(){return <Group key="k"><h1>A</h1><button>B</button></Group>}`,
    `import * as React from 'react'; function Page(){return <React.Fragment><h1>A</h1><button>B</button></React.Fragment>}`,
    `import React from 'react'; function Page(){return <React.Fragment><h1>A</h1><button>B</button></React.Fragment>}`,
  ]) {
    const { graph, composition } = fixture(source);
    expect(composition.externalReferences).toEqual([]);
    expect(composition.limitations).toEqual([]);
    const inventory = buildSourceComponentInventory(composition, graph);
    expect(inventory.ok).toBe(true);
    const nodes = inventory.components[0].nodes,
      fragment = nodes.find((x) => x.transparent?.kind === "react-fragment");
    expect(fragment.source.kind).toBe("element");
    expect(fragment.use).toBeNull();
    expect(fragment.external).toBeNull();
    expect(
      nodes.filter(
        (x) =>
          x.source.parent === fragment.source.id && x.source.kind === "element",
      ),
    ).toHaveLength(2);
  }
});
test("não trata Fragment de outra biblioteca, com spread ou wrappers como agrupamento comprovado", () => {
  for (const source of [
    `import {Fragment} from 'other'; function Page(){return <Fragment><p/></Fragment>}`,
    `import {Fragment} from 'react'; function Page(){return <Fragment {...props}><p/></Fragment>}`,
    `import {Fragment} from 'react'; function Page(){return <Fragment ref={value}><p/></Fragment>}`,
    `import {Fragment} from 'react'; function Page(){return <Fragment key="a" key="b"><p/></Fragment>}`,
  ]) {
    const { graph, composition } = fixture(source);
    expect(composition.externalReferences).toHaveLength(1);
    expect(composition.limitations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: "COMPONENT_LIBRARY_UNSUPPORTED" }),
      ]),
    );
    const inventory = buildSourceComponentInventory(composition, graph);
    expect(inventory.ok).toBe(true);
    expect(
      inventory.components[0].nodes.some(
        (x) => x.transparent?.kind === "react-fragment",
      ),
    ).toBe(false);
  }
});

test("componente local homônimo continua como definição e uso próprios", () => {
  const source = `function Fragment({children}){return <section>{children}</section>} function Page(){return <Fragment><p/></Fragment>}`;
  const { graph, composition } = fixture(source);
  expect(composition.components.map((x) => x.name).sort()).toEqual([
    "Fragment",
    "Page",
  ]);
  expect(composition.uses).toHaveLength(1);
  const inventory = buildSourceComponentInventory(composition, graph);
  const page = inventory.components.find((x) => x.definition.name === "Page");
  expect(page.nodes.find((x) => x.source.tag === "Fragment")).toMatchObject({
    transparent: null,
    use: expect.objectContaining({
      target: composition.components.find((x) => x.name === "Fragment").id,
    }),
  });
});
test("fragmento JSX implícito também preserva grupo lógico e filhos", () => {
  const { graph, composition } = fixture(
    "function Page(){return <><h1>A</h1><p>B</p></>}",
  );
  const inventory = buildSourceComponentInventory(composition, graph);
  const nodes = inventory.components[0].nodes;
  const group = nodes.find((x) => x.transparent?.kind === "jsx-fragment");
  expect(
    nodes.filter(
      (x) => x.source.parent === group.source.id && x.source.kind === "element",
    ),
  ).toHaveLength(2);
});
