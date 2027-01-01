import { expect, test } from "bun:test";
import { componentId } from "../src/core/identities.ts";
import {
  buildLucideComponents,
  mergeLucideGraph,
} from "../src/libs/lucide-components.ts";

const owner = componentId("/app/page.tsx", "Page", 2);
const span = (file, start) => ({ file, start, end: start + 1 });
const ref = (tag, exported, start) => ({
  owner,
  tag,
  origin: span("/app/page.tsx", start),
  specifier: "lucide-react",
  exported,
  aliases: [],
  members: [],
  wrappers: [],
});
const icon = {
  name: "loader-circle",
  size: 24,
  component: {
    file: "/pkg/icons/loader-circle.mjs",
    symbol: "LoaderCircle",
    start: 100,
  },
  origin: span("/pkg/icons/loader-circle.mjs", 20),
  nodes: [],
};
const evidence = (exported, uses) => ({
  exported,
  packageRoot: "/pkg",
  version: "1",
  entry: "/pkg/index.mjs",
  icon,
  uses,
});

test("aliases da mesma definição formam um componente e cada uso preserva seu proprietário", () => {
  const first = ref("Loader2", "Loader2", 10),
    second = ref("LoaderCircle", "LoaderCircle", 20);
  const result = buildLucideComponents([first, second], {
    icons: [evidence("Loader2", [first]), evidence("LoaderCircle", [second])],
    limitations: [],
  });
  expect(result.ok).toBe(true);
  expect(result.components).toHaveLength(1);
  expect(result.components[0].definition.origin).toEqual(icon.component);
  expect(result.uses).toHaveLength(2);
  expect(result.uses.map((x) => x.owner)).toEqual([owner, owner]);
  expect(new Set(result.uses.map((x) => x.target)).size).toBe(1);
  expect(result.unresolved).toEqual([]);
});

test("ícones homônimos de pacotes distintos mantêm definições separadas", () => {
  const first = ref("Search", "Search", 10),
    second = ref("Other", "Search", 20);
  const other = {
    ...icon,
    component: { ...icon.component, file: "/other/icon.mjs" },
    origin: span("/other/icon.mjs", 20),
  };
  const result = buildLucideComponents([first, second], {
    icons: [
      evidence("Search", [first]),
      { ...evidence("Search", [second]), packageRoot: "/other", icon: other },
    ],
    limitations: [],
  });
  expect(result.ok).toBe(true);
  expect(result.components).toHaveLength(2);
  expect(result.uses[0].target).not.toBe(result.uses[1].target);
});

test("evidência inventada ou referência duplicada falha e não gera grafo", () => {
  const actual = ref("Search", "Search", 10),
    invented = ref("Search", "Search", 20);
  expect(
    buildLucideComponents([actual], {
      icons: [evidence("Search", [invented])],
      limitations: [],
    }),
  ).toMatchObject({ ok: false, code: "LUCIDE_REFERENCE_MISMATCH" });
  expect(
    buildLucideComponents([actual, actual], { icons: [], limitations: [] }),
  ).toMatchObject({ ok: false, code: "LUCIDE_REFERENCE_MISMATCH" });
  expect(
    buildLucideComponents([actual], {
      icons: [evidence("Search", [])],
      limitations: [],
    }),
  ).toMatchObject({ ok: false, code: "LUCIDE_REFERENCE_MISMATCH" });
});

test("referência ainda sem leitura continua explícita, sem inventar definição", () => {
  const missing = ref("Search", "Search", 10);
  expect(
    buildLucideComponents([missing], { icons: [], limitations: [] }),
  ).toMatchObject({
    ok: true,
    components: [],
    uses: [],
    unresolved: [missing],
  });
});

test("integra definição Lucide ao grafo do projeto e rejeita proprietário inexistente", () => {
  const source = ref("Search", "Search", 10);
  const project = {
    components: [
      {
        id: owner,
        name: "Page",
        origin: { file: "/app/page.tsx", symbol: "Page", start: 2 },
      },
    ],
    uses: [],
    externalReferences: [source],
    order: [owner],
    limitations: [],
  };
  const inventory = { icons: [evidence("Search", [source])], limitations: [] };
  const result = mergeLucideGraph(project, inventory);
  expect(result.ok).toBe(true);
  expect(result.coverage).toBe("library-inventory-only");
  expect(result.components).toHaveLength(2);
  expect(result.uses).toHaveLength(1);
  expect(result.order).toEqual([result.uses[0].target, owner]);
  expect(
    mergeLucideGraph({ ...project, components: [] }, inventory),
  ).toMatchObject({
    ok: false,
    code: "LUCIDE_GRAPH_INVALID",
    graph: expect.objectContaining({ code: "UNKNOWN_OWNER" }),
  });
});
