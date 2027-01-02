import { expect, test } from "bun:test";
import { buildSourceComposition } from "../src/core/source-composition.ts";
import { buildSourceComponentInventory } from "../src/core/source-document.ts";
import { buildSourceModuleGraph } from "../src/parser/module-graph.ts";

function fixture() {
  const file = "/app/page.tsx";
  const source = `import * as Dialog from '@radix-ui/react-dialog';
function Page(){return <Dialog.Root><Dialog.Trigger asChild><button>Open</button></Dialog.Trigger><Dialog.Portal><Dialog.Content /></Dialog.Portal></Dialog.Root>}`;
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
        path: "/deps/radix/index.d.ts",
        external: true,
        engine: "typescript-inferred",
        root: "/app",
      };
    },
  });
  if (!graph.ok) throw new Error("graph");
  const analysis = graph.modules[0].analysis;
  const fn = analysis.functions.find((item) => item.name === "Page");
  const binding = analysis.bindings.find((item) => item.name === "Page");
  const visual = {
    kind: "source-function",
    file,
    name: "Page",
    origin: fn.origin,
    identity: { file, symbol: "Page", start: binding.origin.start },
    wrappers: [],
    roots: [],
  };
  const composition = buildSourceComposition([{ visual }], graph);
  return { graph, composition };
}

test("vincula cada primitivo externo ao nó JSX exato com atributos e hierarquia", () => {
  const { graph, composition } = fixture();
  const result = buildSourceComponentInventory(composition, graph);
  expect(result.ok).toBe(true);
  const nodes = result.components[0].nodes;
  const trigger = nodes.find((node) => node.source.tag === "Dialog.Trigger");
  const portal = nodes.find((node) => node.source.tag === "Dialog.Portal");
  expect(trigger.external).toMatchObject({
    specifier: "@radix-ui/react-dialog",
    exported: "Trigger",
  });
  expect(trigger.source.attributes).toContainEqual(
    expect.objectContaining({ kind: "boolean", name: "asChild" }),
  );
  expect(portal.external).toMatchObject({ exported: "Portal" });
  expect(
    nodes.find((node) => node.source.tag === "Dialog.Content").source.parent,
  ).toBe(portal.source.id);
  expect(
    nodes.find((node) => node.source.tag === "button").external,
  ).toBeNull();
});

test("reprova referência externa ausente, duplicada ou adulterada", () => {
  const { graph, composition } = fixture();
  const [first, ...rest] = composition.externalReferences;
  for (const refs of [
    rest,
    [first, first, ...rest],
    [{ ...first, exported: "Invented" }, ...rest],
  ]) {
    expect(
      buildSourceComponentInventory(
        { ...composition, externalReferences: refs },
        graph,
      ),
    ).toMatchObject({ ok: false, code: "SOURCE_EXTERNAL_REFERENCE_MISMATCH" });
  }
});
