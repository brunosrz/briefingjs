// Geometria do .fig decodificado: o olho do Bruno pegou título
// sobreposto, conteúdo vazando e rodapé cortado com o comparador
// verde porque posição nunca era conferida. Estas mutações provam
// que fig.rect/fig.textOverlap/fig.containment/fig.autoLayout
// reprovam apontando o nó. A segunda rodada do olho (runs do
// título, pill quebrando, carrossel vazando da borda, rodapé
// truncado, frame mobile vazio, menu aberto no frame base, stats
// colapsado, fonte ausente) vive em figLayoutMutations().
import { describe, expect, test } from "bun:test";
import {
  buildFigNodeMap,
  estimateTextWidthPx,
  estimateWrappedLines,
  figNodesOf,
} from "../src/emit/fig-nodes.ts";
import { runFigLayoutMutations } from "../src/compare/compare.ts";

const guid = (localID) => ({ sessionID: 1, localID });
const node = (localID, type, name, parent, x, y, w, h, extra = {}) => ({
  guid: guid(localID),
  type,
  name,
  parentIndex: { guid: guid(parent), position: String(localID).padStart(4, "0") },
  transform: { m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y },
  size: { x: w, y: h },
  visible: true,
  ...extra,
});

function fixture(mutate) {
  const nodes = [
    node(0, "DOCUMENT", "Document", 0, 0, 0, 0, 0),
    node(1, "CANVAS", "Page 1", 0, 0, 0, 0, 0),
    node(2, "FRAME", "/ · wide·escuro·en", 1, 0, 0, 1366, 1200, {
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
  const leaf = (tag, texto, x, y, largura, altura) => ({
    id: `no:${tag}`,
    tag,
    classes: [],
    texto,
    retangulo: { x, y, largura, altura },
    filhos: [],
  });
  const gabarito = {
    telas: [
      {
        rota: "/",
        tamanho: { nome: "wide·escuro·en", largura: 1366, altura: 768 },
        raiz: {
          id: "no:body",
          tag: "body",
          classes: [],
          retangulo: { x: 0, y: 0, largura: 1366, altura: 1200 },
          filhos: [
            leaf("h1", "Title", 103, 100, 600, 200),
            leaf("p", "Subtitle", 103, 320, 600, 60),
            leaf("footer", null, 103, 1100, 1160, 80),
          ],
        },
      },
    ],
    componentes: [],
  };
  return buildFigNodeMap(figNodesOf({ nodeChanges: nodes }), null, gabarito);
}

const fields = (findings) =>
  findings.filter((f) => f.severity === "fail").map((f) => f.field);

describe("fig geometry (decoded .fig vs gabarito)", () => {
  test("faithful geometry passes", () => {
    expect(fields(fixture().findings)).toEqual([]);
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
      "chart-geometry-compressed-labels",
      "image-paint-raw-svg",
      "scroll-clip-tabs-jogo",
      "frame-leak-carousel-arrow",
      "label-inset-contato-numero",
    ]);
    for (const result of results) {
      expect(result.caught).toBe(true);
      const failures = result.findings.filter((f) => f.severity === "fail");
      if (result.field) {
        expect(failures.map((f) => f.field)).toContain(result.field);
        // Achado acionável: aponta nó e diz esperado × obtido.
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
      "0 nó(s) esperado(s) ausente(s)",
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
        encode([[1, 2, 12], [4, 2, 6, 6, 2, 12, 2], [4, 18, 2, 22, 6, 22, 12], [0]]),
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
    expect(estimateTextWidthPx("ai-assistant", 11.5, 0, "JetBrains Mono"))
      .toBeCloseTo(12 * 0.6 * 11.5);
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
      const gabarito = {
        telas: [
          {
            rota: "/",
            tamanho: { nome: "mobile", largura: 420, altura: 840 },
            raiz: {
              id: "no:body",
              tag: "body",
              classes: [],
              retangulo: { x: 0, y: 0, largura: 420, altura: 800 },
              filhos: [],
            },
          },
        ],
        componentes: [],
      };
      return buildFigNodeMap(figNodesOf({ nodeChanges: nodes }), null, gabarito);
    };
    expect(fields(build(true).findings)).not.toContain("fig.emptyFrame");
    expect(fields(build(false).findings)).toContain("fig.emptyFrame");
  });
});
