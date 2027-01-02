import { describe, expect, test } from "bun:test";
import { buildComponentGraph } from "../src/core/component-graph.ts";
import { componentId, useId } from "../src/core/identities.ts";

const definition = (name) => ({
  id: componentId("src/example.tsx", name, 0),
  name,
  origin: { file: "src/example.tsx", symbol: name, start: 0 },
});
const use = (owner, target, label) => ({
  id: useId("src/example.tsx", label, 0, owner.id),
  owner: owner.id,
  target: target.id,
  origin: { file: "src/example.tsx", symbol: label, start: 0 },
});

describe("identidade e composição reconhecidas no código", () => {
  test("primitivos precedem componentes maiores, com usos separados", () => {
    const icon = definition("Icon");
    const button = definition("Button");
    const panel = definition("Panel");
    const first = use(button, icon, "button-icon");
    const second = use(panel, button, "panel-button");
    const third = use(panel, button, "panel-button-2");
    const input = {
      components: [panel, button, icon],
      uses: [third, first, second],
    };
    const result = buildComponentGraph(input);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("Expected valid graph");
    expect(result.order).toEqual([icon.id, button.id, panel.id]);
    expect(result.usesByComponent.get(button.id)).toEqual([second, third]);
    const reordered = buildComponentGraph({
      components: [...input.components].reverse(),
      uses: [...input.uses].reverse(),
    });
    expect(reordered).toEqual(result);
  });

  test("não permite uso de componente inventado", () => {
    const button = definition("Button");
    const absent = definition("InventedHeader");
    expect(
      buildComponentGraph({
        components: [button],
        uses: [use(button, absent, "missing")],
      }),
    ).toMatchObject({ ok: false, code: "UNKNOWN_TARGET" });
  });

  test("não permite proprietário ausente ou identificadores duplicados", () => {
    const button = definition("Button");
    const absent = definition("Absent");
    expect(
      buildComponentGraph({
        components: [button],
        uses: [use(absent, button, "u")],
      }),
    ).toMatchObject({ ok: false, code: "UNKNOWN_OWNER" });
    expect(
      buildComponentGraph({ components: [button, button], uses: [] }),
    ).toMatchObject({ ok: false, code: "DUPLICATE_COMPONENT" });
    const edge = use(button, button, "duplicate");
    expect(
      buildComponentGraph({ components: [button], uses: [edge, edge] }),
    ).toMatchObject({ ok: false, code: "DUPLICATE_USE" });
  });

  test("rejeita identidade de componente ou uso que não corresponde à proveniência", () => {
    const button = definition("Button");
    const icon = definition("Icon");
    const edge = use(button, icon, "icon-use");
    expect(
      buildComponentGraph({
        components: [
          { ...button, origin: { ...button.origin, symbol: "Forged" } },
        ],
        uses: [],
      }),
    ).toMatchObject({ ok: false, code: "COMPONENT_ID_MISMATCH" });
    expect(
      buildComponentGraph({
        components: [button, icon],
        uses: [{ ...edge, origin: { ...edge.origin, start: 42 } }],
      }),
    ).toMatchObject({ ok: false, code: "USE_ID_MISMATCH" });
  });

  test("ciclo de composição é falha nomeada, sem apagar componentes", () => {
    const a = definition("A");
    const b = definition("B");
    const result = buildComponentGraph({
      components: [a, b],
      uses: [use(a, b, "ab"), use(b, a, "ba")],
    });
    expect(result).toMatchObject({ ok: false, code: "COMPOSITION_CYCLE" });
  });

  test("lista também as definições bloqueadas por um ciclo sem chamá-las de participantes", () => {
    const a = definition("A");
    const b = definition("B");
    const parent = definition("Parent");
    const result = buildComponentGraph({
      components: [parent, a, b],
      uses: [use(a, b, "ab"), use(b, a, "ba"), use(parent, a, "parent-a")],
    });
    expect(result).toMatchObject({
      ok: false,
      code: "COMPOSITION_CYCLE",
      blockedComponents: expect.arrayContaining([a.id, b.id, parent.id]),
    });
  });

  test("separa ciclos reais dos componentes bloqueados e preserva usos recursivos", () => {
    const a = definition("A"),
      b = definition("B"),
      parent = definition("Parent"),
      self = definition("Self"),
      leaf = definition("Leaf");
    const ab = use(a, b, "ab"),
      ba = use(b, a, "ba"),
      recurse = use(self, self, "self"),
      parentA = use(parent, a, "parent-a");
    const input = {
      components: [parent, b, a, self, leaf],
      uses: [ba, recurse, parentA, ab],
    };
    const result = buildComponentGraph(input);
    expect(result).toMatchObject({
      ok: false,
      code: "COMPOSITION_CYCLE",
      blockedComponents: expect.arrayContaining([
        a.id,
        b.id,
        parent.id,
        self.id,
      ]),
    });
    const cycleSets = result.cycles.map((c) => new Set(c.components));
    expect(cycleSets).toContainEqual(new Set([a.id, b.id]));
    expect(cycleSets).toContainEqual(new Set([self.id]));
    expect(
      result.cycles
        .flatMap((c) => c.uses)
        .map((u) => u.id)
        .sort(),
    ).toEqual([ab.id, ba.id, recurse.id].sort());
    expect(result.cycles.flatMap((c) => c.components)).not.toContain(parent.id);
    expect(result.cycles.flatMap((c) => c.components)).not.toContain(leaf.id);
    expect(
      buildComponentGraph({
        components: [...input.components].reverse(),
        uses: [...input.uses].reverse(),
      }),
    ).toEqual(result);
  });

  test("grupos cíclicos correspondem ao alcance mútuo em grafos variados", () => {
    let seed = 12345;
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed;
    };
    for (let sample = 0; sample < 80; sample++) {
      const nodes = Array.from({ length: 7 }, (_, i) => definition(`N${i}`));
      const edges = [];
      const reach = nodes.map(() => nodes.map(() => false));
      for (let i = 0; i < nodes.length; i++)
        for (let j = 0; j < nodes.length; j++)
          if (random() >>> 24 < 43) {
            edges.push(use(nodes[i], nodes[j], `edge-${i}-${j}`));
            reach[i][j] = true;
          }
      for (let k = 0; k < nodes.length; k++)
        for (let i = 0; i < nodes.length; i++)
          for (let j = 0; j < nodes.length; j++)
            reach[i][j] ||= reach[i][k] && reach[k][j];
      const groups = [];
      const visited = new Set();
      for (let i = 0; i < nodes.length; i++)
        if (reach[i][i] && !visited.has(i)) {
          const group = [];
          for (let j = 0; j < nodes.length; j++)
            if (reach[i][j] && reach[j][i]) {
              group.push(nodes[j].id);
              visited.add(j);
            }
          groups.push(group.sort());
        }
      groups.sort((a, b) => a[0].localeCompare(b[0]));
      const result = buildComponentGraph({ components: nodes, uses: edges });
      if (groups.length)
        expect(result.cycles.map((c) => c.components)).toEqual(groups);
      else expect(result.ok).toBe(true);
    }
  });

  test("identidades respeitam fronteiras entre caminho e símbolo", () => {
    expect(componentId("a:b", "c", 0)).not.toBe(componentId("a", "b:c", 0));
    expect(componentId("a", "b", 0)).toBe(componentId("a", "b", 0));
  });

  test("usos do mesmo símbolo no mesmo arquivo possuem identidades distintas por posição", () => {
    expect(
      useId(
        "src/page.tsx",
        "Button",
        12,
        componentId("src/page.tsx", "Page", 0),
      ),
    ).not.toBe(
      useId(
        "src/page.tsx",
        "Button",
        98,
        componentId("src/page.tsx", "Page", 0),
      ),
    );
    expect(
      useId(
        "src/page.tsx",
        "Button",
        12,
        componentId("src/page.tsx", "Page", 0),
      ),
    ).toBe(
      useId(
        "src/page.tsx",
        "Button",
        12,
        componentId("src/page.tsx", "Page", 0),
      ),
    );
    expect(() =>
      useId(
        "src/page.tsx",
        "Button",
        -1,
        componentId("src/page.tsx", "Page", 0),
      ),
    ).toThrow("IDENTITY_SOURCE_POSITION_INVALID");
  });

  test("definições homônimas em escopos distintos preservam posições de origem", () => {
    expect(componentId("src/page.tsx", "Button", 10)).not.toBe(
      componentId("src/page.tsx", "Button", 50),
    );
    expect(() => componentId("src/page.tsx", "Button", -1)).toThrow(
      "IDENTITY_SOURCE_POSITION_INVALID",
    );
  });
});

test("mesma origem JSX usada por componentes distintos tem identidades de uso distintas", () => {
  const a = definition("A");
  const b = definition("B");
  const target = definition("Child");
  const first = {
    id: useId("src/shared.tsx", "Child", 42, a.id),
    owner: a.id,
    target: target.id,
    origin: { file: "src/shared.tsx", symbol: "Child", start: 42 },
  };
  const second = {
    id: useId("src/shared.tsx", "Child", 42, b.id),
    owner: b.id,
    target: target.id,
    origin: { file: "src/shared.tsx", symbol: "Child", start: 42 },
  };
  expect(first.id).not.toBe(second.id);
  expect(
    buildComponentGraph({ components: [a, b, target], uses: [first, second] })
      .ok,
  ).toBe(true);
});
