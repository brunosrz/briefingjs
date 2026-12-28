// box-shadow/backdrop-filter/filter blur viram effects do .fig
// (DROP_SHADOW/INNER_SHADOW/BACKGROUND_BLUR/FOREGROUND_BLUR):
// antes a captura guardava o estilo, o emissor não escrevia
// effect nenhum e sombra/vidro sumiam no Figma sem divergência.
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

function nodesByName(bundle) {
  const mensagem = readFig(generateFig(bundle), "Message").mensagem;
  const byName = new Map();
  for (const node of mensagem.nodeChanges ?? [])
    if (node.name) byName.set(node.name, node);
  return byName;
}

const card = (styles) =>
  no("body", {
    rect: { x: 0, y: 0, width: 800, height: 600 },
    children: [
      no("div", {
        classes: ["card"],
        rect: { x: 10, y: 10, width: 200, height: 100 },
        styles: { display: "block", ...styles },
      }),
    ],
  });

describe("fig effects", () => {
  test("box-shadow computado (cor primeiro, múltiplo, inset) vira DROP+INNER", () => {
    const byName = nodesByName(
      bundleWith(
        card({
          "box-shadow":
            "rgba(0, 0, 0, 0.28) 0px 24px 70px 0px, rgba(255, 255, 255, 0.016) 0px 0px 0px 1px inset",
        }),
      ),
    );
    const effects = byName.get("div.card")?.effects ?? [];
    expect(effects).toHaveLength(2);
    expect(effects[0]).toMatchObject({
      type: "DROP_SHADOW",
      offset: { x: 0, y: 24 },
      radius: 70,
      spread: 0,
      visible: true,
    });
    expect(effects[0].color.a).toBeCloseTo(0.28);
    expect(effects[1]).toMatchObject({
      type: "INNER_SHADOW",
      offset: { x: 0, y: 0 },
      radius: 0,
      spread: 1,
    });
  });

  test("box-shadow autoral (comprimentos primeiro, color(srgb)) e none", () => {
    const byName = nodesByName(
      bundleWith(
        card({
          "box-shadow":
            "0 0 0 3px color(srgb 0.466667 0.839216 0.635294 / 0.18)",
        }),
      ),
    );
    const effects = byName.get("div.card")?.effects ?? [];
    expect(effects).toHaveLength(1);
    expect(effects[0]).toMatchObject({
      type: "DROP_SHADOW",
      radius: 0,
      spread: 3,
    });
    expect(effects[0].color.g).toBeCloseTo(0.839216);
    const none = nodesByName(bundleWith(card({ "box-shadow": "none" })));
    expect(none.get("div.card")?.effects ?? []).toHaveLength(0);
  });

  test("backdrop-filter blur vira BACKGROUND_BLUR e filter blur FOREGROUND_BLUR", () => {
    const byName = nodesByName(
      bundleWith(
        card({
          "backdrop-filter": "blur(16px)",
          filter: "blur(2px)",
        }),
      ),
    );
    const effects = byName.get("div.card")?.effects ?? [];
    expect(effects).toContainEqual(
      expect.objectContaining({ type: "BACKGROUND_BLUR", radius: 16 }),
    );
    expect(effects).toContainEqual(
      expect.objectContaining({ type: "FOREGROUND_BLUR", radius: 2 }),
    );
  });

  test("auditor reprova .fig sem os effects do estilo capturado", () => {
    const root = card({
      "box-shadow": "rgba(0, 0, 0, 0.35) 0px 18px 50px 0px",
      "backdrop-filter": "blur(6px)",
    });
    const bundle = bundleWith(root);
    const mensagem = readFig(generateFig(bundle), "Message").mensagem;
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
    expect(ok.findings.filter((f) => f.field === "fig.effects")).toHaveLength(
      0,
    );
    // Mutação: apaga os effects do nó emitido, gate tem que reprovar.
    for (const node of mensagem.nodeChanges ?? [])
      if (node.name === "div.card") delete node.effects;
    const mutated = buildFigNodeMap(figNodesOf(mensagem), null, graph);
    expect(mutated.findings.some((f) => f.field === "fig.effects")).toBe(true);
  });
});
