import { expect, test } from "bun:test";
import { componentId } from "../src/core/identities.ts";
import { mergeRadixGraph } from "../src/libs/radix-components.ts";

const file = "/app/page.tsx",
  owner = componentId(file, "Page", 1);
const ref = (tag, exported, start) => ({
  owner,
  tag,
  origin: { file, start, end: start + 1 },
  specifier: "@radix-ui/react-dialog",
  exported,
  aliases: [],
  members: [],
  wrappers: [],
});
const project = (refs) => ({
  components: [
    { id: owner, name: "Page", origin: { file, symbol: "Page", start: 1 } },
  ],
  uses: [],
  externalReferences: refs,
  order: [owner],
  limitations: [],
});
const evidence = (name, uses) => ({
  name,
  exported: name,
  specifier: "@radix-ui/react-dialog",
  definition: { file: "/pkg/index.mjs", symbol: "Dialog", start: 10 },
  origin: { file: "/pkg/index.mjs", start: 50, end: 60 },
  packageRoot: "/pkg",
  version: "1",
  entry: "/pkg/index.mjs",
  uses,
});
test("liga aliases de uma definição Radix às ocorrências no grafo compartilhado", () => {
  const a = ref("Dialog.Root", "Root", 5),
    b = ref("Dialog.Dialog", "Dialog", 10);
  const result = mergeRadixGraph(project([a, b]), {
    exports: [evidence("Root", [a]), evidence("Dialog", [b])],
    limitations: [],
  });
  expect(result.ok).toBe(true);
  expect(result.components).toHaveLength(2);
  expect(result.uses).toHaveLength(2);
  expect(result.uses[0].target).toBe(result.uses[1].target);
  expect(result.order).toEqual([result.uses[0].target, owner]);
  expect(result.coverage).toBe("library-inventory-only");
  expect(result.remainingExternalReferences).toEqual([]);
});
test("rejeita ocorrência inventada e preserva desconhecidos como não resolvidos", () => {
  const a = ref("Dialog.Root", "Root", 5),
    b = ref("Dialog.Trigger", "Trigger", 10);
  expect(
    mergeRadixGraph(project([a]), {
      exports: [
        evidence("Root", [{ ...a, origin: { ...a.origin, start: 99 } }]),
      ],
      limitations: [],
    }),
  ).toMatchObject({ ok: false, code: "RADIX_REFERENCE_MISMATCH" });
  const result = mergeRadixGraph(project([a, b]), {
    exports: [evidence("Root", [a])],
    limitations: [],
  });
  expect(result.ok).toBe(true);
  expect(result.remainingExternalReferences).toEqual([b]);
});

test("conserva componentes de biblioteca e o ciclo real sem declarar ordem de emissão", () => {
  const a = ref("Dialog.Root", "Root", 5),
    input = project([a]);
  const { useId } = require("../src/core/identities.ts");
  input.uses = [
    {
      id: useId(file, "Page", 20, owner),
      owner,
      target: owner,
      origin: { file, symbol: "Page", start: 20 },
    },
  ];
  const result = mergeRadixGraph(input, {
    exports: [evidence("Root", [a])],
    limitations: [],
  });
  expect(result).toMatchObject({
    ok: true,
    coverage: "library-inventory-only",
    order: null,
    cycles: [expect.objectContaining({ components: [owner] })],
  });
  expect(result.components).toHaveLength(2);
  expect(result.uses).toHaveLength(2);
});

test("mantém definições de outras bibliotecas no mesmo grafo e rejeita pacote divergente", () => {
  const a = ref("Dialog.Root", "Root", 5),
    input = project([a]);
  const symbol = { file: "/other/icon.mjs", symbol: "Icon", start: 2 };
  const other = componentId(symbol.file, symbol.symbol, symbol.start);
  input.components.push({ id: other, name: "Icon", origin: symbol });
  const result = mergeRadixGraph(input, {
    exports: [evidence("Root", [a])],
    limitations: [],
  });
  expect(result.ok).toBe(true);
  expect(result.components.map((x) => x.id)).toContain(other);
  expect(
    mergeRadixGraph(input, {
      exports: [
        { ...evidence("Root", [a]), specifier: "@radix-ui/react-tooltip" },
      ],
      limitations: [],
    }),
  ).toMatchObject({ ok: false, code: "RADIX_REFERENCE_MISMATCH" });
});
