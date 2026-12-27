// Ícone SVG é VECTOR com geometria de verdade (antes path/circle
// viravam FRAME e o stroke virava borda do frame: quadradinho
// vazio no Figma real), anel decorativo z-index -1 pinta atrás e
// link de menu com padding/centralização flex inseta o texto.
import { describe, expect, test } from "bun:test";
import { gerarFig } from "../old/builder/src/fig-bundle.ts";
import { lerFig } from "../old/builder/src/fig.ts";

const no = (tag, extra = {}) => ({
  tag,
  classes: [],
  estilos: {},
  filhos: [],
  ...extra,
});

function bundleWith(raiz, tamanho = { nome: "wide", largura: 1366, altura: 768 }) {
  return {
    versao: 1,
    geradoEm: new Date().toISOString(),
    projeto: {
      pasta: ".",
      nome: "p",
      framework: "html",
      gerenciador: null,
      scriptDev: null,
    },
    captura: "navegador",
    theme: { claro: {}, escuro: {} },
    componentes: [],
    biblioteca: [],
    telas: [
      {
        rota: "/",
        titulo: "t",
        tamanho,
        raiz,
      },
    ],
    avisos: [],
  };
}

function decode(bundle) {
  return lerFig(gerarFig(bundle), "Message").mensagem;
}

function blobBounds(mensagem, index) {
  const entry = mensagem.blobs[index];
  const bytes = Buffer.from(entry.bytes ?? entry);
  let i = 0;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let commands = 0;
  while (i < bytes.length) {
    const command = bytes[i++];
    commands++;
    const points =
      command === 0 ? 0 : command === 3 ? 2 : command === 4 ? 3 : 1;
    for (let k = 0; k < points; k++) {
      const x = bytes.readFloatLE(i);
      const y = bytes.readFloatLE(i + 4);
      i += 8;
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
  }
  return { commands, minX, minY, maxX, maxY };
}

describe("fig icons", () => {
  test("lucide path/circle viram VECTOR com stroke expandido na caixa", () => {
    const raiz = no("body", {
      retangulo: { x: 0, y: 0, largura: 1366, altura: 768 },
      filhos: [
        no("svg", {
          atributos: { viewBox: "0 0 24 24" },
          retangulo: { x: 103, y: 26, largura: 20, altura: 20 },
          estilos: { color: "rgb(24, 24, 27)" },
          filhos: [
            no("path", {
              atributos: { d: "M4 20V4h7a5 5 0 0 1 0 10H4" },
              retangulo: { x: 106.33, y: 29.33, largura: 9.17, altura: 13.33 },
              estilos: {
                fill: "none",
                stroke: "rgb(24, 24, 27)",
                "stroke-width": "2px",
                "stroke-linecap": "round",
                "stroke-linejoin": "round",
              },
            }),
            // Sparkles: ".5.5" arc radii glued — tokenizer must
            // split them or the glyph geometry comes out empty.
            no("path", {
              atributos: {
                d: "M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z",
              },
              retangulo: { x: 104.17, y: 27.17, largura: 17.67, altura: 17.67 },
              estilos: {
                fill: "none",
                stroke: "rgb(251, 191, 36)",
                "stroke-width": "2px",
                "stroke-linecap": "round",
                "stroke-linejoin": "round",
              },
            }),
            no("circle", {
              atributos: { cx: "12", cy: "12", r: "4" },
              retangulo: { x: 109.67, y: 32.67, largura: 6.67, altura: 6.67 },
              estilos: {
                fill: "none",
                stroke: "rgb(24, 24, 27)",
                "stroke-width": "2px",
              },
            }),
          ],
        }),
      ],
    });
    const mensagem = decode(bundleWith(raiz));
    const shapes = mensagem.nodeChanges.filter((n) =>
      ["path", "circle"].includes(n.name),
    );
    expect(shapes).toHaveLength(3);
    for (const shape of shapes) {
      expect(shape.type).toBe("VECTOR");
      // Outline expandido do stroke vira fillGeometry pintado com
      // a cor do stroke: strokeGeometry + stroke paint renderizava
      // quadrado vazio no Figma real (botão de tema).
      expect(shape.fillPaints).toHaveLength(1);
      expect(shape.strokePaints).toHaveLength(0);
      expect(shape.fillGeometry).toHaveLength(1);
      const bounds = blobBounds(mensagem, shape.fillGeometry[0].commandsBlob);
      expect(bounds.commands).toBeGreaterThan(10);
      // Glifo centrado na caixa do nó, não em coordenadas viewBox
      // cruas deslocadas pra fora.
      expect(bounds.minX).toBeGreaterThan(-2);
      expect(bounds.minY).toBeGreaterThan(-2);
      expect(bounds.maxX).toBeLessThan(shape.size.x + 2);
      expect(bounds.maxY).toBeLessThan(shape.size.y + 2);
      expect(bounds.maxX - bounds.minX).toBeGreaterThan(shape.size.x * 0.8);
    }
  });

  test("anel z-index -1 pinta atrás do cartão e projeta matrix3d", () => {
    const raiz = no("body", {
      retangulo: { x: 0, y: 0, largura: 1366, altura: 768 },
      filhos: [
        no("div", {
          classes: ["hero-visual"],
          retangulo: { x: 725, y: 243, largura: 503, altura: 410 },
          filhos: [
            no("div", {
              classes: ["hero-terminal"],
              retangulo: { x: 763, y: 337, largura: 427, altura: 221 },
              estilos: {
                position: "absolute",
                "background-color": "rgba(20, 20, 23, 0.92)",
              },
            }),
            no("::after", {
              retangulo: { x: 841, y: 312, largura: 270, altura: 270 },
              estilos: {
                position: "absolute",
                "z-index": "-1",
                "border-width": "1px",
                "border-style": "solid",
                "border-color":
                  "color(srgb 0.0941176 0.0941176 0.105882 / 0.14)",
                "border-radius": "50%",
                transform:
                  "matrix3d(0.882948, 0.190951, 0.428884, 0, -0.469472, 0.359127, 0.806613, 0, 0, -0.913545, 0.406737, 0, 0, 0, 0, 1)",
              },
            }),
          ],
        }),
      ],
    });
    const mensagem = decode(bundleWith(raiz));
    const ring = mensagem.nodeChanges.find((n) => n.name === "::after");
    const terminal = mensagem.nodeChanges.find(
      (n) => n.name === "div.hero-terminal",
    );
    expect(ring.parentIndex.position < terminal.parentIndex.position).toBe(
      true,
    );
    // Elipse fina projetada, não círculo cheio: m11 bem menor que 1.
    expect(ring.transform.m11).toBeCloseTo(0.359, 2);
    expect(ring.transform.m01).toBeCloseTo(-0.469, 2);
    // Borda color(srgb … / alfa) parseada.
    expect(ring.strokePaints).toHaveLength(1);
    expect(ring.strokePaints[0].opacity).toBeCloseTo(0.14, 2);
    expect(ring.fillPaints).toHaveLength(0);
  });

  test("link de menu flex-center inseta texto na altura do span vizinho", () => {
    const raiz = no("body", {
      retangulo: { x: 0, y: 0, largura: 1366, altura: 768 },
      filhos: [
        no("a", {
          texto: "Sobre",
          retangulo: { x: 476, y: 17, largura: 56.3, altura: 38 },
          estilos: {
            display: "flex",
            "align-items": "center",
            padding: "0px 11.2px",
            "padding-left": "11.2px",
            "padding-right": "11.2px",
            color: "rgb(24, 24, 27)",
            "font-size": "12.32px",
            "line-height": "19.712px",
          },
        }),
      ],
    });
    const mensagem = decode(bundleWith(raiz));
    const text = mensagem.nodeChanges.find((n) => n.type === "TEXT");
    expect(text.textData.characters).toBe("Sobre");
    expect(text.transform.m02).toBeCloseTo(11.2, 1);
    // (38 - 19.712) / 2: mesma linha do span de Labs/Contato.
    expect(text.transform.m12).toBeCloseTo(9.14, 1);
    // Caixa inset pelo padding não quebra label de uma linha.
    expect(text.textAutoResize).toBe("WIDTH_AND_HEIGHT");
  });

  test("seta do carrossel grid-center centra o glifo na caixa", () => {
    const raiz = no("body", {
      retangulo: { x: 0, y: 0, largura: 420, altura: 840 },
      filhos: [
        no("button", {
          classes: ["carrossel-seta", "esq"],
          texto: "‹",
          retangulo: { x: -7, y: 100, largura: 48, altura: 48 },
          estilos: {
            display: "grid",
            "place-items": "center",
            "background-color": "rgba(255, 255, 255, 0.16)",
            color: "rgb(0, 112, 243)",
            "font-size": "44px",
            "line-height": "44px",
            padding: "0px 0px 4px",
            "padding-bottom": "4px",
          },
        }),
      ],
    });
    const mensagem = decode(bundleWith(raiz));
    const text = mensagem.nodeChanges.find(
      (n) => n.type === "TEXT" && n.textData.characters === "‹",
    );
    // Glifo centrado, não no canto superior esquerdo sobre o card.
    expect(text.transform.m02).toBeGreaterThan(5);
  });

  test("texto direto depois do ::before não fica sob o pseudo", () => {
    const raiz = no("body", {
      retangulo: { x: 0, y: 0, largura: 420, altura: 840 },
      filhos: [
        no("button", {
          classes: ["pg-acao"],
          texto: "Rodar",
          retangulo: { x: 315, y: 100, largura: 75, altura: 28 },
          estilos: {
            display: "inline-flex",
            "align-items": "center",
            gap: "7px",
            "column-gap": "7px",
            padding: "6px 12px",
            "padding-left": "12px",
            "padding-right": "12px",
            "padding-top": "6px",
            "padding-bottom": "6px",
            "background-color": "rgba(51, 153, 255, 0.1)",
            color: "rgb(143, 199, 255)",
            "font-size": "12px",
            "line-height": "16px",
          },
          filhos: [
            no("::before", {
              texto: "▶",
              retangulo: { x: 327, y: 108, largura: 6, altura: 11 },
              estilos: { "font-size": "9px", color: "rgb(143, 199, 255)" },
              atributos: { "data-pseudo": "before" },
            }),
          ],
        }),
      ],
    });
    const mensagem = decode(bundleWith(raiz));
    const pseudo = mensagem.nodeChanges.find((n) => n.name === "::before");
    const text = mensagem.nodeChanges.find(
      (n) => n.type === "TEXT" && n.textData.characters === "Rodar",
    );
    // ▶ em x=12 relativo, texto depois dele + gap, sem sobrepor.
    expect(text.transform.m02).toBeGreaterThan(
      pseudo.transform.m02 + pseudo.size.x,
    );
  });

  test("gráfico reconhecido com bitmap não emite rótulos comprimidos", () => {
    const png =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=";
    const raiz = no("body", {
      retangulo: { x: 0, y: 0, largura: 420, altura: 840 },
      filhos: [
        no("svg", {
          id: "grafico-svg",
          atributos: {
            viewBox: "0 0 320 200",
            "data-briefing-reconhecido": "grafico",
          },
          texto: "1 2 2 3 6 8 C++ GDScript HTML Python Rust TypeScript",
          retangulo: { x: 38, y: 100, largura: 344, altura: 215 },
          imagem: {
            src: "chart:grafico:1",
            tipo: "png",
            largura: 688,
            altura: 430,
            dados: png,
          },
        }),
      ],
    });
    const mensagem = decode(bundleWith(raiz));
    const chart = mensagem.nodeChanges.find((n) =>
      n.name.includes("grafico-svg"),
    );
    expect(chart.fillPaints[0].type).toBe("IMAGE");
    const compressed = mensagem.nodeChanges.find(
      (n) =>
        n.type === "TEXT" &&
        n.textData.characters.includes("GDScript"),
    );
    expect(compressed).toBeUndefined();
  });

  test("tabela larga no wrap com scroll escala pra caber no mobile", () => {
    const raiz = no("body", {
      retangulo: { x: 0, y: 0, largura: 420, altura: 840 },
      filhos: [
        no("div", {
          classes: ["tabela-wrap"],
          retangulo: { x: 17, y: 100, largura: 386, altura: 358 },
          estilos: { overflow: "auto", "overflow-x": "auto" },
          filhos: [
            no("table", {
              id: "tabela-repos",
              retangulo: { x: 18, y: 101, largura: 594, altura: 356 },
              filhos: [
                no("tr", {
                  retangulo: { x: 18, y: 101, largura: 594, altura: 52 },
                  filhos: [
                    no("th", {
                      texto: "Topics",
                      retangulo: { x: 356, y: 101, largura: 256, altura: 52 },
                      estilos: {
                        "font-size": "14px",
                        "line-height": "20px",
                        color: "rgb(24, 24, 27)",
                      },
                    }),
                  ],
                }),
              ],
            }),
          ],
        }),
      ],
    });
    const mensagem = decode(bundleWith(raiz));
    const table = mensagem.nodeChanges.find((n) =>
      n.name.includes("tabela-repos"),
    );
    // Escala pra caber com respiro: não encosta na borda do wrap.
    expect(table.size.x).toBeCloseTo(374, 0);
    expect(table.size.x).toBeLessThan(386 - 8);
    const topics = mensagem.nodeChanges.find(
      (n) => n.type === "TEXT" && n.textData.characters === "Topics",
    );
    // Coluna Topics dentro do wrap, fonte escalada junto.
    expect(topics.fontSize).toBeLessThan(14);
  });

  test("número com letter-spacing nasce auto-width", () => {
    const raiz = no("body", {
      retangulo: { x: 0, y: 0, largura: 420, altura: 840 },
      filhos: [
        no("span", {
          classes: ["contato-marca"],
          texto: "01",
          retangulo: { x: 17, y: 100, largura: 24, altura: 14 },
          estilos: {
            "font-family": "JetBrains Mono, monospace",
            "font-size": "9px",
            "line-height": "14.4px",
            "letter-spacing": "0.9px",
            color: "rgb(113, 113, 122)",
          },
        }),
      ],
    });
    const mensagem = decode(bundleWith(raiz));
    const text = mensagem.nodeChanges.find(
      (n) => n.type === "TEXT" && n.textData.characters === "01",
    );
    expect(text.textAutoResize).toBe("WIDTH_AND_HEIGHT");
  });

  test("mobile: abas escalam pra caber, seta entra no frame, número ganha respiro", () => {
    const tab = (texto, x, largura) =>
      no("button", {
        texto,
        retangulo: { x, y: 105, largura, altura: 34 },
        estilos: {
          "font-size": "12.48px",
          "line-height": "20px",
          color: "rgb(24, 24, 27)",
          padding: "7px 13px",
        },
      });
    const raiz = no("body", {
      retangulo: { x: 0, y: 0, largura: 420, altura: 2000 },
      filhos: [
        no("div", {
          classes: ["tabs"],
          retangulo: { x: 17, y: 100, largura: 386, altura: 44 },
          estilos: { "overflow-x": "auto", padding: "4px" },
          filhos: [
            tab("Editor", 22, 70), tab("Terminal", 94, 85),
            tab("Grafo", 181, 63), tab("Markdown", 246, 85),
            tab("PDF", 333, 48), tab("Jogo", 383, 56),
          ],
        }),
        no("button", {
          classes: ["carrossel-seta", "esq"],
          texto: "‹",
          retangulo: { x: -7, y: 300, largura: 48, altura: 48 },
          estilos: {
            position: "absolute",
            "font-size": "44px",
            "line-height": "44px",
            color: "rgb(0, 112, 243)",
          },
        }),
        no("div", {
          classes: ["contato-item"],
          retangulo: { x: 17, y: 500, largura: 386, altura: 60 },
          filhos: [
            no("span", {
              classes: ["contato-marca"],
              texto: "01",
              retangulo: { x: 17, y: 520, largura: 24, altura: 14 },
              estilos: {
                "font-family": "JetBrains Mono, monospace",
                "font-size": "9px",
                "line-height": "14.4px",
                "letter-spacing": "0.9px",
                color: "rgb(113, 113, 122)",
              },
            }),
          ],
        }),
      ],
    });
    const mensagem = decode(
      bundleWith(raiz, { nome: "mobile", largura: 420, altura: 840 }),
    );
    const byGuid = new Map(
      mensagem.nodeChanges.map((n) => [
        `${n.guid.sessionID}:${n.guid.localID}`,
        n,
      ]),
    );
    const absX = (node) => {
      let x = node.transform.m02;
      let parent = byGuid.get(
        `${node.parentIndex.guid.sessionID}:${node.parentIndex.guid.localID}`,
      );
      while (parent && parent.type !== "CANVAS") {
        x += parent.transform.m02;
        parent = byGuid.get(
          `${parent.parentIndex.guid.sessionID}:${parent.parentIndex.guid.localID}`,
        );
      }
      return x;
    };
    const frame = mensagem.nodeChanges.find(
      (n) => n.type === "FRAME" && n.name.includes("mobile"),
    );
    const frameX = absX(frame);
    const jogo = mensagem.nodeChanges.find(
      (n) => n.type === "TEXT" && n.textData.characters === "Jogo",
    );
    // Aba Jogo inteira dentro do wrap (17..403), com respiro.
    expect(absX(jogo) - frameX + jogo.size.x).toBeLessThan(403 - 2);
    expect(jogo.fontSize).toBeLessThan(12.48);
    const seta = mensagem.nodeChanges.find((n) =>
      n.name.includes("carrossel-seta"),
    );
    expect(absX(seta) - frameX).toBeGreaterThanOrEqual(2);
    const numero = mensagem.nodeChanges.find(
      (n) => n.type === "TEXT" && n.textData.characters === "01",
    );
    expect(numero.transform.m02).toBe(2);
  });
});
