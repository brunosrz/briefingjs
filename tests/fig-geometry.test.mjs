// Geometria do .fig decodificado: o olho do Bruno pegou título
// sobreposto, conteúdo vazando e rodapé cortado com o comparador
// verde porque posição nunca era conferida. Estas mutações provam
// que fig.rect/fig.textOverlap/fig.containment/fig.autoLayout
// reprovam apontando o nó.
import { describe, expect, test } from "bun:test";
import { buildFigNodeMap, figNodesOf } from "../src/emit/fig-nodes.ts";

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
    }),
    node(3, "FRAME", "body", 2, 0, 0, 1366, 1200),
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
});
