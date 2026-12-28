// Geometria do .fig decodificado: o olho do Bruno pegou título
// sobreposto, conteúdo vazando e rodapé cortado com o comparador
// verde porque posição nunca era conferida. Estas mutações provam
// que fig.rect/fig.textOverlap/fig.containment/fig.autoLayout
// reprovam apontando o nó. A segunda rodada do olho (runs do
// título, pill quebrando, carrossel vazando da borda, rodapé
// truncado, frame mobile vazio, menu aberto no frame base, stats
// colapsado, fonte ausente) vive em figLayoutMutations().
import { describe, expect, test } from "bun:test";
import { runFigLayoutMutations } from "../src/compare/compare.ts";
import {
  buildFigNodeMap,
  estimateTextWidthPx,
  estimateWrappedLines,
  figNodesOf,
} from "../src/emit/fig-nodes.ts";

const guid = (localID) => ({ sessionID: 1, localID });
const node = (localID, type, name, parent, x, y, w, h, extra = {}) => ({
  guid: guid(localID),
  type,
  name,
  parentIndex: {
    guid: guid(parent),
    position: String(localID).padStart(4, "0"),
  },
  transform: { m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y },
  size: { x: w, y: h },
  visible: true,
  ...extra,
});

function fixture(mutate) {
  const nodes = [
    node(0, "DOCUMENT", "Document", 0, 0, 0, 0, 0),
    node(1, "CANVAS", "Page 1", 0, 0, 0, 0, 0),
    node(2, "FRAME", "/ · wide·dark·en", 1, 0, 0, 1366, 1200, {
      frameMaskDisabled: false,
      fillPaints: [
        {
          type: "SOLID",
          color: { r: 0.07, g: 0.07, b: 0.08, a: 1 },
          visible: true,
        },
      ],
    }),
    node(3, "FRAME", "body", 2, 0, 0, 1366, 1200, {
      fillPaints: [
        {
          type: "SOLID",
          color: { r: 0.07, g: 0.07, b: 0.08, a: 1 },
          visible: true,
        },
      ],
    }),
    node(4, "TEXT", "h1", 3, 103, 100, 600, 200, {
      textData: { characters: "Title" },
    }),
    node(5, "TEXT", "p", 3, 103, 320, 600, 60, {
      textData: { characters: "Subtitle" },
    }),
    node(6, "FRAME", "footer", 3, 103, 1100, 1160, 80),
  ];
  mutate?.(nodes);
  const leaf = (tag, text, x, y, width, height) => ({
    id: `no:${tag}`,
    tag,
    classes: [],
    text,
    rect: { x, y, width, height },
    children: [],
  });
  const reference = {
    screens: [
      {
        route: "/",
        size: { name: "wide·dark·en", width: 1366, height: 768 },
        root: {
          id: "no:body",
          tag: "body",
          classes: [],
          rect: { x: 0, y: 0, width: 1366, height: 1200 },
          children: [
            leaf("h1", "Title", 103, 100, 600, 200),
            leaf("p", "Subtitle", 103, 320, 600, 60),
            leaf("footer", null, 103, 1100, 1160, 80),
          ],
        },
      },
    ],
    components: [],
  };
  return buildFigNodeMap(figNodesOf({ nodeChanges: nodes }), null, reference);
}

const fields = (findings) =>
  findings.filter((f) => f.severity === "fail").map((f) => f.field);

describe("fig geometry (decoded .fig vs reference)", () => {
  test("faithful geometry passes", () => {
    expect(fields(fixture().findings)).toEqual([]);
  });

  // Handler children (Monaco gutter/code), fused inline runs and
  // raster-chart children are emitter structure, not unmatched
  // noise: on the html lab they were 350 fig nodes without a pair
  // and 428 expected without a fig node, hiding real mismatches.
  const libFixture = (titleText) => {
    const nodes = [
      node(0, "DOCUMENT", "Document", 0, 0, 0, 0, 0),
      node(1, "CANVAS", "Page 1", 0, 0, 0, 0, 0),
      node(2, "FRAME", "/ · wide", 1, 0, 0, 1366, 900, {
        frameMaskDisabled: false,
      }),
      node(3, "FRAME", "body", 2, 0, 0, 1366, 900),
      node(4, "TEXT", "h1", 3, 100, 40, 600, 60, {
        textData: { characters: titleText },
      }),
      node(5, "FRAME", "div.monaco-editor", 3, 100, 140, 600, 210, {
        frameMaskDisabled: false,
      }),
      node(6, "TEXT", "div", 5, 100, 140, 40, 42, {
        textData: { characters: "1\n2" },
        fontName: { family: "Roboto Mono", style: "Regular" },
        fontSize: 12,
        lineHeight: { value: 21, units: "PIXELS" },
      }),
      node(7, "TEXT", "pre.language-typescript", 5, 140, 140, 560, 42, {
        textData: { characters: "const a = 1;\nconst b = 2;" },
        fontName: { family: "Roboto Mono", style: "Regular" },
        fontSize: 13,
        lineHeight: { value: 21, units: "PIXELS" },
      }),
      node(8, "FRAME", "svg#grafo-svg", 3, 100, 400, 600, 300, {
        frameMaskDisabled: false,
        fillPaints: [{ type: "IMAGE", visible: true }],
      }),
    ];
    const reference = {
      screens: [
        {
          route: "/",
          size: { name: "wide", width: 1366, height: 768 },
          root: {
            id: "no:body",
            tag: "body",
            classes: [],
            rect: { x: 0, y: 0, width: 1366, height: 900 },
            children: [
              {
                id: "no:h1",
                tag: "h1",
                classes: [],
                text: "Olá mundo",
                rect: { x: 100, y: 40, width: 600, height: 60 },
                children: [
                  {
                    id: "no:span",
                    tag: "span",
                    classes: [],
                    text: "Olá",
                    rect: { x: 100, y: 40, width: 80, height: 60 },
                    children: [],
                  },
                  {
                    id: "no:strong",
                    tag: "strong",
                    classes: [],
                    text: "mundo",
                    rect: { x: 190, y: 40, width: 140, height: 60 },
                    children: [],
                  },
                ],
              },
              {
                id: "no:monaco",
                tag: "div",
                classes: ["monaco-editor"],
                attributes: {
                  "data-briefing-reconhecido": "monaco",
                  "data-briefing-lib-language": "typescript",
                },
                text: "const a = 1;\nconst b = 2;",
                rect: { x: 100, y: 140, width: 600, height: 210 },
                children: [],
              },
              {
                id: "no:grafo",
                domId: "grafo-svg",
                tag: "svg",
                classes: [],
                attributes: { "data-briefing-reconhecido": "grafo" },
                image: { src: "grafo.png", kind: "png", data: "AAAA" },
                text: "alpha beta",
                rect: { x: 100, y: 400, width: 600, height: 300 },
                children: [
                  {
                    id: "no:caption",
                    tag: "figcaption",
                    classes: [],
                    text: "Grafo",
                    rect: { x: 100, y: 400, width: 200, height: 30 },
                    children: [],
                  },
                ],
              },
            ],
          },
        },
      ],
      components: [],
    };
    return buildFigNodeMap(figNodesOf({ nodeChanges: nodes }), null, reference);
  };

  test("lib handler children, fused runs and raster chart match fully", () => {
    const { nodeMap, findings } = libFixture("Olá mundo");
    expect(nodeMap.unmatchedFig).toEqual([]);
    expect(nodeMap.unmatchedExpected).toEqual([]);
    expect(fields(findings)).toEqual([]);
  });

  test("mutation: fused TEXT missing an inline run fails fig.text", () => {
    const { nodeMap, findings } = libFixture("Olá");
    expect(nodeMap.unmatchedExpected).toEqual([]);
    expect(fields(findings)).toContain("fig.text");
  });

  test("mutation: subtitle moved over the title fails textOverlap and rect", () => {
    const { findings } = fixture((nodes) => {
      nodes[5].transform.m12 = 180;
    });
    expect(fields(findings)).toContain("fig.textOverlap");
    expect(fields(findings)).toContain("fig.rect.y");
  });

  test("mutation: footer below the frame fails containment", () => {
    const { findings } = fixture((nodes) => {
      nodes[6].transform.m12 = 1180;
    });
    expect(fields(findings)).toContain("fig.containment.y");
  });

  test("mutation: card leaking right fails containment", () => {
    const { findings } = fixture((nodes) => {
      nodes[6].transform.m02 = 400;
    });
    expect(fields(findings)).toContain("fig.containment.x");
  });

  test("mutation: auto layout in the .fig fails (relayout on import)", () => {
    const { findings } = fixture((nodes) => {
      nodes[3].stackMode = "VERTICAL";
    });
    expect(fields(findings)).toContain("fig.autoLayout");
  });

  test("mutation: frame height cut to viewport fails size", () => {
    const { findings } = fixture((nodes) => {
      nodes[2].size.y = 768;
    });
    expect(fields(findings)).toContain("fig.size.height");
  });

  test("mutation: all text hidden leaves an empty frame", () => {
    const { findings } = fixture((nodes) => {
      nodes[4].visible = false;
      nodes[5].visible = false;
    });
    expect(fields(findings)).toContain("fig.emptyFrame");
    expect(fields(findings)).toContain("fig.visibility");
  });
});

describe("fig geometry mobile adjustments mirror", () => {
  test("scroll-fit row, edge clamp and label inset expected geometry matches emission", () => {
    // Abas: extensão 464 num wrap de 386 escala pra 97% centrada.
    const scale = (386 * 0.97) / 464;
    const targetLeft = (386 - 464 * scale) / 2;
    const tabNode = (index) =>
      node(
        5 + index,
        "FRAME",
        "button.pg-aba",
        4,
        targetLeft + index * 118 * scale,
        4,
        110 * scale,
        40 * scale,
      );
    const nodes = [
      node(0, "DOCUMENT", "Document", 0, 0, 0, 0, 0),
      node(1, "CANVAS", "Page 1", 0, 0, 0, 0, 0),
      node(2, "FRAME", "/ · mobile", 1, 0, 0, 420, 840, {
        frameMaskDisabled: false,
      }),
      node(3, "FRAME", "body", 2, 0, 0, 420, 840),
      node(4, "FRAME", "div.pg-abas", 3, 17, 100, 386, 48, {
        frameMaskDisabled: false,
      }),
      tabNode(0),
      tabNode(1),
      tabNode(2),
      tabNode(3),
      node(9, "FRAME", "div.carrossel", 3, 0, 280, 420, 120),
      // Seta capturada em x -20, emitida clampada em x 2.
      node(10, "FRAME", "button.carrossel-seta", 9, 2, 20, 48, 48),
      node(11, "FRAME", "div.contato-item", 3, 17, 460, 300, 60),
      // Rótulo capturado colado no pai, emitido com respiro de 2px.
      node(12, "TEXT", "span.contato-marca", 11, 2, 0, 24, 14, {
        textData: { characters: "01" },
        fontName: { family: "Roboto Mono", style: "Regular", postscript: "" },
        fontSize: 9,
        lineHeight: { value: 14, units: "PIXELS" },
        letterSpacing: { value: 0.9, units: "PIXELS" },
        textAutoResize: "WIDTH_AND_HEIGHT",
      }),
    ];
    const reference = {
      screens: [
        {
          route: "/",
          size: { name: "mobile", width: 420, height: 840 },
          root: {
            id: "no:body",
            tag: "body",
            classes: [],
            rect: { x: 0, y: 0, width: 420, height: 840 },
            children: [
              {
                id: "no:div.pg-abas",
                tag: "div",
                classes: ["pg-abas"],
                styles: { "overflow-x": "auto" },
                rect: { x: 17, y: 100, width: 386, height: 48 },
                children: [0, 1, 2, 3].map((index) => ({
                  id: `no:button.pg-aba-${index}`,
                  tag: "button",
                  classes: ["pg-aba"],
                  rect: {
                    x: 17 + index * 118,
                    y: 104,
                    width: 110,
                    height: 40,
                  },
                  children: [],
                })),
              },
              {
                id: "no:div.carrossel",
                tag: "div",
                classes: ["carrossel"],
                rect: { x: 0, y: 280, width: 420, height: 120 },
                children: [
                  {
                    id: "no:button.carrossel-seta",
                    tag: "button",
                    classes: ["carrossel-seta"],
                    styles: { position: "absolute" },
                    rect: { x: -20, y: 300, width: 48, height: 48 },
                    children: [],
                  },
                ],
              },
              {
                id: "no:div.contato-item",
                tag: "div",
                classes: ["contato-item"],
                rect: { x: 17, y: 460, width: 300, height: 60 },
                children: [
                  {
                    id: "no:span.contato-marca",
                    tag: "span",
                    classes: ["contato-marca"],
                    text: "01",
                    styles: {
                      "font-size": "9px",
                      "letter-spacing": "0.9px",
                    },
                    rect: { x: 17, y: 460, width: 24, height: 14 },
                    children: [],
                  },
                ],
              },
            ],
          },
        },
      ],
      components: [],
    };
    const { findings } = buildFigNodeMap(
      figNodesOf({ nodeChanges: nodes }),
      null,
      reference,
    );
    const failures = fields(findings);
    for (const field of [
      "fig.rect.x",
      "fig.rect.y",
      "fig.size.width",
      "fig.size.height",
      "fig.scrollClip",
      "fig.frameLeakX",
      "fig.labelInset",
    ])
      expect(failures).not.toContain(field);
  });
});

describe("fig layout mutations (real-Figma defects)", () => {
  test("every planted defect is caught by its check; faithful passes", () => {
    const results = runFigLayoutMutations();
    expect(results.map((r) => r.id)).toEqual([
      "faithful-passes",
      "text-overflow-pill-wrap",
      "text-overflow-collapsed-stats",
      "merged-runs-title-overlap",
      "clip-bounds-carousel-spill",
      "clip-bounds-ancestor-clips-passes",
      "footer-truncation",
      "empty-frame-hidden-layer",
      "missing-font-jetbrains-mono",
      "missing-font-segoe-wpc",
      "missing-font-roboto-mono-semi-bold",
      "theme-mode-flipped-light-frame",
      "theme-background-bound-light-frame",
      "theme-background-bound-root-light-frame",
      "theme-background-dark-literal-light-frame",
      "theme-background-deep-cover-dark-light-frame",
      "theme-background-dark-canvas-light-frame",
      "theme-background-cover-instance-bound-light-frame",
      "theme-anchor-missing-dark-frame",
      "theme-anchor-flipped-dark-title",
      "frame-leak-x-mobile-content",
      "visibility-menu-open-in-base-frame",
      "visibility-hidden-layer",
      "screen-visibility-hidden-frame",
      "screen-visibility-hidden-root",
      "auto-width-multiline-title",
      "icon-glyph-frame-fallback",
      "icon-glyph-empty-geometry",
      "icon-glyph-rectangle-fallback",
      "icon-glyph-no-paint",
      "icon-glyph-rect-shape-passes",
      "icon-glyph-hidden-shape-passes",
      "icon-glyph-oversized",
      "paint-order-negative-z-on-top",
      "paint-order-positive-z-behind",
      "icon-glyph-stroke-outline-only",
      "pseudo-overlap-run-button",
      "pseudo-outside-frame",
      "scroll-clip-table-topics",
      "label-auto-width-contato-numero",
      "scroll-clip-tabs-row",
      "frame-leak-carousel-arrow",
      "label-inset-contato-numero",
      "chart-geometry-compressed-labels",
      "image-paint-raw-svg",
      "sticky-header-floating",
      "range-without-track",
      "monaco-model-overflow",
      "monaco-long-line-unicode",
      "canvas-blank-bitmap",
      "pill-low-contrast",
      "clone-card-visible",
      "carousel-arrow-half-out",
      "badge-text-growth-overflow",
      "zero-box-editor-text",
    ]);
    for (const result of results) {
      expect(result.caught).toBe(true);
      const failures = result.findings.filter((f) => f.severity === "fail");
      if (result.field) {
        expect(failures.map((f) => f.field)).toContain(result.field);
        // Achado acionável: aponta nó e diz expected × obtido.
        const finding = failures.find((f) => f.field === result.field);
        expect(finding.nodeName).toBeTruthy();
        expect(finding.expected.length).toBeGreaterThan(0);
        expect(finding.obtained.length).toBeGreaterThan(0);
      } else {
        expect(failures).toEqual([]);
      }
    }
  });

  test("faithful fixture fully matches: VECTOR glyph and z-index paint order pair in the DP", () => {
    const faithful = runFigLayoutMutations().find(
      (r) => r.id === "faithful-passes",
    );
    // No failure, and the only limitation is the pre-existing
    // token variables (graph is null in the fixture): the decor
    // (DOM after the terminal, z-index:-1) paired by paint order,
    // and the path paired as VECTOR — nothing expected unmatched.
    expect(faithful.findings.map((f) => f.field)).toEqual(["fig.nodeMap"]);
    expect(faithful.findings[0].obtained).toContain(
      "0 nó(s) expected(s) ausente(s)",
    );
    expect(faithful.findings[0].message).not.toContain("div.decor");
    expect(faithful.findings[0].message).not.toContain('"path"');
  });

  test("commandsBlob decodes through mensagem.blobs into geometry bounds", () => {
    const encode = (commands) => {
      const bytes = [];
      const scratch = new DataView(new ArrayBuffer(4));
      for (const [command, ...coords] of commands) {
        bytes.push(command);
        for (const coord of coords) {
          scratch.setFloat32(0, coord, true);
          bytes.push(
            scratch.getUint8(0),
            scratch.getUint8(1),
            scratch.getUint8(2),
            scratch.getUint8(3),
          );
        }
      }
      return { bytes: Uint8Array.from(bytes) };
    };
    const nodes = figNodesOf({
      nodeChanges: [
        node(24, "VECTOR", "circle", 23, 0, 0, 24, 24, {
          strokeGeometry: [{ windingRule: "NONZERO", commandsBlob: 1 }],
        }),
        node(25, "VECTOR", "path", 23, 0, 0, 24, 24, {
          fillGeometry: [{ windingRule: "NONZERO", commandsBlob: 9 }],
        }),
      ],
      blobs: [
        encode([[1, 0, 0], [2, 1, 1], [0]]),
        // Stroke expanded to an outline: bounds span the glyph.
        encode([
          [1, 2, 12],
          [4, 2, 6, 6, 2, 12, 2],
          [4, 18, 2, 22, 6, 22, 12],
          [0],
        ]),
      ],
    });
    const [circle, dangling] = nodes;
    expect(circle.strokeGeometry).toHaveLength(1);
    expect(circle.strokeGeometry[0].valid).toBe(true);
    expect(circle.strokeGeometry[0].bounds).toEqual({
      x: 2,
      y: 2,
      width: 20,
      height: 10,
    });
    expect(circle.strokeGeometry[0].rectangle).toBe(false);
    // Dangling commandsBlob index: geometry present but invalid.
    expect(dangling.fillGeometry[0].valid).toBe(false);
    expect(dangling.fillGeometry[0].bounds).toBeNull();
  });

  test("text metric estimate: mono advance and greedy wrap", () => {
    // Mono is exactly 0.6em per character.
    expect(
      estimateTextWidthPx("ai-assistant", 11.5, 0, "JetBrains Mono"),
    ).toBeCloseTo(12 * 0.6 * 11.5);
    // Badge box from the real export: 67px wide, text needs 2 lines.
    expect(
      estimateWrappedLines("ai-assistant", 67, 11.5, 0, "JetBrains Mono"),
    ).toBe(2);
    expect(estimateWrappedLines("Open", 90, 14, 0, "Inter")).toBe(1);
    expect(
      estimateWrappedLines("software util.", 451, 83.3, -6.25, "Inter"),
    ).toBe(2);
  });

  test("empty frame: instance content counts, empty symbol does not", () => {
    const build = (symbolTextVisible) => {
      const nodes = [
        node(0, "DOCUMENT", "Document", 0, 0, 0, 0, 0),
        node(1, "CANVAS", "Page 1", 0, 0, 0, 0, 0),
        node(2, "SYMBOL", "Inicio", 1, 0, 0, 420, 800),
        node(3, "TEXT", "h1", 2, 16, 16, 300, 40, {
          textData: { characters: "Title" },
          visible: symbolTextVisible,
        }),
        node(4, "FRAME", "/ · mobile", 1, 0, 0, 420, 800, {
          frameMaskDisabled: false,
        }),
        node(5, "FRAME", "body", 4, 0, 0, 420, 800),
        node(6, "INSTANCE", "Inicio", 5, 0, 0, 420, 800, {
          symbolData: { symbolID: guid(2), symbolOverrides: [] },
        }),
      ];
      const reference = {
        screens: [
          {
            route: "/",
            size: { name: "mobile", width: 420, height: 840 },
            root: {
              id: "no:body",
              tag: "body",
              classes: [],
              rect: { x: 0, y: 0, width: 420, height: 800 },
              children: [],
            },
          },
        ],
        components: [],
      };
      return buildFigNodeMap(
        figNodesOf({ nodeChanges: nodes }),
        null,
        reference,
      );
    };
    expect(fields(build(true).findings)).not.toContain("fig.emptyFrame");
    expect(fields(build(false).findings)).toContain("fig.emptyFrame");
  });
});
