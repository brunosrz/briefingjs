// stroke-dasharray (arestas do grafo: depende 5 4, relaciona
// 2 4) e border dashed/dotted viram dashPattern do .fig, com o
// tracejado também recortado na geometria do stroke-only (que
// vira fillGeometry sem stroke): antes a captura nem guardava a
// propriedade e a aresta saía sólida no Figma sem divergência.
import { describe, expect, test } from "bun:test";
import { generateFig } from "../src/emit/fig-bundle.ts";
import { readFig } from "../src/emit/fig-file.ts";
import { buildFigNodeMap, figNodesOf } from "../src/emit/fig-nodes.ts";

const no = (tag, extra = {}) => ({
  tag,
  classes: [],
  styles: {},
  children: [],
  ...extra,
});

function bundleWith(root) {
  return {
    version: 1,
    generatedAt: new Date().toISOString(),
    project: {
      folder: ".",
      name: "p",
      framework: "html",
      packageManager: null,
      devScript: null,
    },
    captureMode: "browser",
    theme: { light: {}, dark: {} },
    components: [],
    library: [],
    screens: [
      {
        route: "/",
        title: "t",
        size: { name: "wide", width: 800, height: 600 },
        root,
      },
    ],
    warnings: [],
  };
}

function decode(bundle) {
  return readFig(generateFig(bundle), "Message").mensagem;
}

function subpaths(mensagem, index) {
  const bytes = Buffer.from(mensagem.blobs[index].bytes);
  let i = 0;
  let moves = 0;
  while (i < bytes.length) {
    const command = bytes[i++];
    if (command === 1) moves++;
    const points =
      command === 0 ? 0 : command === 3 ? 2 : command === 4 ? 3 : 1;
    i += points * 8;
  }
  return moves;
}

const edge = (classes, dash) =>
  no("line", {
    classes,
    attributes: { x1: "0", y1: "5", x2: "90", y2: "5" },
    rect: { x: 10, y: 14, width: 90, height: 2 },
    styles: {
      fill: "none",
      stroke: "rgba(251, 191, 36, 0.75)",
      "stroke-width": "1px",
      ...(dash ? { "stroke-dasharray": dash } : {}),
    },
  });

const graphRoot = () =>
  no("body", {
    rect: { x: 0, y: 0, width: 800, height: 600 },
    children: [
      no("svg", {
        attributes: { viewBox: "0 0 100 10" },
        rect: { x: 10, y: 10, width: 100, height: 10 },
        children: [
          edge(["depende"], "5px, 4px"),
          edge(["relaciona"], "2 4"),
          edge(["solida"], null),
        ],
      }),
      no("div", {
        classes: ["card"],
        rect: { x: 10, y: 40, width: 200, height: 100 },
        styles: {
          display: "block",
          "border-width": "2px",
          "border-style": "dashed",
          "border-color": "rgb(51, 153, 255)",
        },
      }),
    ],
  });

describe("fig dash", () => {
  test("aresta tracejada ganha dashPattern e geometria recortada", () => {
    const mensagem = decode(bundleWith(graphRoot()));
    const byName = new Map(
      mensagem.nodeChanges.filter((n) => n.name).map((n) => [n.name, n]),
    );
    const depende = byName.get("line.depende");
    expect(depende.dashPattern[0]).toBeCloseTo(5, 0);
    expect(depende.dashPattern[1]).toBeCloseTo(4, 0);
    // 90px com dash 5/gap 4: vários segmentos, não um contorno só.
    expect(
      subpaths(mensagem, depende.fillGeometry[0].commandsBlob),
    ).toBeGreaterThan(5);
    expect(byName.get("line.relaciona").dashPattern[0]).toBeCloseTo(2, 0);
    expect(byName.get("line.relaciona").dashPattern[1]).toBeCloseTo(4, 0);
    expect(byName.get("line.solida").dashPattern ?? []).toEqual([]);
    expect(
      subpaths(
        mensagem,
        byName.get("line.solida").fillGeometry[0].commandsBlob,
      ),
    ).toBe(1);
  });

  test("border dashed vira dashPattern no stroke do frame", () => {
    const mensagem = decode(bundleWith(graphRoot()));
    const card = mensagem.nodeChanges.find((n) => n.name === "div.card");
    expect(card.strokePaints).toHaveLength(1);
    expect(card.dashPattern.length).toBeGreaterThanOrEqual(2);
    expect(card.dashPattern[0]).toBeGreaterThan(0);
  });

  test("auditor reprova .fig sem o dashPattern do estilo capturado", () => {
    const root = graphRoot();
    const mensagem = decode(bundleWith(root));
    const graph = {
      screens: [
        {
          route: "/",
          size: { name: "wide", width: 800, height: 600 },
          root,
        },
      ],
      components: [],
      entities: [],
    };
    const ok = buildFigNodeMap(figNodesOf(mensagem), null, graph);
    expect(ok.findings.filter((f) => f.field === "fig.dash")).toHaveLength(0);
    for (const node of mensagem.nodeChanges ?? [])
      if (node.name === "line.depende") delete node.dashPattern;
    const mutated = buildFigNodeMap(figNodesOf(mensagem), null, graph);
    expect(mutated.findings.some((f) => f.field === "fig.dash")).toBe(true);
  });
});
