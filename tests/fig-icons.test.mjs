// Ícone SVG é VECTOR com geometria de verdade (antes path/circle
// viravam FRAME e o stroke virava borda do frame: quadradinho
// vazio no Figma real), anel decorativo z-index -1 pinta atrás e
// link de menu com padding/centralização flex inseta o texto.
import { describe, expect, test } from "bun:test";
import { generateFig } from "../src/emit/fig-bundle.ts";
import { readFig } from "../src/emit/fig-file.ts";

const no = (tag, extra = {}) => ({
  tag,
  classes: [],
  styles: {},
  children: [],
  ...extra,
});

function bundleWith(root, width = 1366, height = 768) {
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
        size: { name: "wide", width, height },
        root,
      },
    ],
    warnings: [],
  };
}

function decode(bundle) {
  return readFig(generateFig(bundle), "Message").mensagem;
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
    const root = no("body", {
      rect: { x: 0, y: 0, width: 1366, height: 768 },
      children: [
        no("svg", {
          attributes: { viewBox: "0 0 24 24" },
          rect: { x: 103, y: 26, width: 20, height: 20 },
          styles: { color: "rgb(24, 24, 27)" },
          children: [
            no("path", {
              attributes: { d: "M4 20V4h7a5 5 0 0 1 0 10H4" },
              rect: { x: 106.33, y: 29.33, width: 9.17, height: 13.33 },
              styles: {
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
              attributes: {
                d: "M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z",
              },
              rect: { x: 104.17, y: 27.17, width: 17.67, height: 17.67 },
              styles: {
                fill: "none",
                stroke: "rgb(251, 191, 36)",
                "stroke-width": "2px",
                "stroke-linecap": "round",
                "stroke-linejoin": "round",
              },
            }),
            no("circle", {
              attributes: { cx: "12", cy: "12", r: "4" },
              rect: { x: 109.67, y: 32.67, width: 6.67, height: 6.67 },
              styles: {
                fill: "none",
                stroke: "rgb(24, 24, 27)",
                "stroke-width": "2px",
              },
            }),
          ],
        }),
      ],
    });
    const mensagem = decode(bundleWith(root));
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
    const root = no("body", {
      rect: { x: 0, y: 0, width: 1366, height: 768 },
      children: [
        no("div", {
          classes: ["hero-visual"],
          rect: { x: 725, y: 243, width: 503, height: 410 },
          children: [
            no("div", {
              classes: ["hero-terminal"],
              rect: { x: 763, y: 337, width: 427, height: 221 },
              styles: {
                position: "absolute",
                "background-color": "rgba(20, 20, 23, 0.92)",
              },
            }),
            no("::after", {
              rect: { x: 841, y: 312, width: 270, height: 270 },
              styles: {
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
    const mensagem = decode(bundleWith(root));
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

  test("link de menu flex-center inseta text na height do span vizinho", () => {
    const root = no("body", {
      rect: { x: 0, y: 0, width: 1366, height: 768 },
      children: [
        no("a", {
          text: "Sobre",
          rect: { x: 476, y: 17, width: 56.3, height: 38 },
          styles: {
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
    const mensagem = decode(bundleWith(root));
    const text = mensagem.nodeChanges.find((n) => n.type === "TEXT");
    expect(text.textData.characters).toBe("Sobre");
    expect(text.transform.m02).toBeCloseTo(11.2, 1);
    // (38 - 19.712) / 2: mesma linha do span de Labs/Contato.
    expect(text.transform.m12).toBeCloseTo(9.14, 1);
    // Caixa inset pelo padding não quebra label de uma linha.
    expect(text.textAutoResize).toBe("WIDTH_AND_HEIGHT");
  });

  test("seta do carrossel grid-center centra o glifo na caixa", () => {
    const root = no("body", {
      rect: { x: 0, y: 0, width: 420, height: 840 },
      children: [
        no("button", {
          classes: ["carrossel-seta", "esq"],
          text: "‹",
          rect: { x: -7, y: 100, width: 48, height: 48 },
          styles: {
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
    const mensagem = decode(bundleWith(root));
    const text = mensagem.nodeChanges.find(
      (n) => n.type === "TEXT" && n.textData.characters === "‹",
    );
    // Glifo centrado, não no canto superior esquerdo sobre o card.
    expect(text.transform.m02).toBeGreaterThan(5);
  });

  test("text direto depois do ::before não fica sob o pseudo", () => {
    const root = no("body", {
      rect: { x: 0, y: 0, width: 420, height: 840 },
      children: [
        no("button", {
          classes: ["pg-acao"],
          text: "Rodar",
          rect: { x: 315, y: 100, width: 75, height: 28 },
          styles: {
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
          children: [
            no("::before", {
              text: "▶",
              rect: { x: 327, y: 108, width: 6, height: 11 },
              styles: { "font-size": "9px", color: "rgb(143, 199, 255)" },
              attributes: { "data-pseudo": "before" },
            }),
          ],
        }),
      ],
    });
    const mensagem = decode(bundleWith(root));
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
    const root = no("body", {
      rect: { x: 0, y: 0, width: 420, height: 840 },
      children: [
        no("svg", {
          id: "grafico-svg",
          attributes: {
            viewBox: "0 0 320 200",
            "data-briefing-reconhecido": "grafico",
          },
          text: "1 2 2 3 6 8 C++ GDScript HTML Python Rust TypeScript",
          rect: { x: 38, y: 100, width: 344, height: 215 },
          image: {
            src: "chart:grafico:1",
            kind: "png",
            width: 688,
            height: 430,
            data: png,
          },
        }),
      ],
    });
    const mensagem = decode(bundleWith(root));
    const chart = mensagem.nodeChanges.find((n) =>
      n.name.includes("grafico-svg"),
    );
    expect(chart.fillPaints[0].type).toBe("IMAGE");
    const compressed = mensagem.nodeChanges.find(
      (n) => n.type === "TEXT" && n.textData.characters.includes("GDScript"),
    );
    expect(compressed).toBeUndefined();
  });

  test("tabela larga no wrap com scroll escala pra caber no mobile", () => {
    const root = no("body", {
      rect: { x: 0, y: 0, width: 420, height: 840 },
      children: [
        no("div", {
          classes: ["tabela-wrap"],
          rect: { x: 17, y: 100, width: 386, height: 358 },
          styles: { overflow: "auto", "overflow-x": "auto" },
          children: [
            no("table", {
              id: "tabela-repos",
              rect: { x: 18, y: 101, width: 594, height: 356 },
              children: [
                no("tr", {
                  rect: { x: 18, y: 101, width: 594, height: 52 },
                  children: [
                    no("th", {
                      text: "Topics",
                      rect: { x: 356, y: 101, width: 256, height: 52 },
                      styles: {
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
    const mensagem = decode(bundleWith(root));
    const table = mensagem.nodeChanges.find((n) =>
      n.name.includes("tabela-repos"),
    );
    // Cabe na largura interna com respiro de ~3%, centrada:
    // 386 * 0,97 de largura, metade do respiro de cada lado.
    expect(table.size.x).toBeCloseTo(386 * 0.97, 0);
    expect(table.transform.m02).toBeCloseTo((386 * 0.03) / 2, 0);
    expect(table.transform.m02 + table.size.x).toBeLessThan(386);
    const topics = mensagem.nodeChanges.find(
      (n) => n.type === "TEXT" && n.textData.characters === "Topics",
    );
    // Coluna Topics dentro do wrap, fonte escalada junto.
    expect(topics.fontSize).toBeLessThan(14);
  });

  test("número com letter-spacing nasce auto-width", () => {
    const root = no("body", {
      rect: { x: 0, y: 0, width: 420, height: 840 },
      children: [
        no("span", {
          classes: ["contato-marca"],
          text: "01",
          rect: { x: 17, y: 100, width: 24, height: 14 },
          styles: {
            "font-family": "JetBrains Mono, monospace",
            "font-size": "9px",
            "line-height": "14.4px",
            "letter-spacing": "0.9px",
            color: "rgb(113, 113, 122)",
          },
        }),
      ],
    });
    const mensagem = decode(bundleWith(root));
    const text = mensagem.nodeChanges.find(
      (n) => n.type === "TEXT" && n.textData.characters === "01",
    );
    expect(text.textAutoResize).toBe("WIDTH_AND_HEIGHT");
  });

  test("linha de abas larga no wrap com scroll escala pra caber com respiro", () => {
    const tab = (text, x) =>
      no("button", {
        classes: ["pg-aba"],
        text,
        rect: { x, y: 104, width: 110, height: 40 },
        styles: { "font-size": "14px", "line-height": "20px" },
      });
    const root = no("body", {
      rect: { x: 0, y: 0, width: 420, height: 840 },
      children: [
        no("div", {
          classes: ["pg-abas"],
          rect: { x: 17, y: 100, width: 386, height: 48 },
          styles: { overflow: "auto", "overflow-x": "auto" },
          children: [
            tab("HTML", 17),
            tab("CSS", 135),
            tab("JS", 253),
            tab("Jogo", 371),
          ],
        }),
      ],
    });
    const mensagem = decode(bundleWith(root, 420, 840));
    const tabs = mensagem.nodeChanges.filter((n) => n.name === "button.pg-aba");
    expect(tabs).toHaveLength(4);
    // Extensão 464px escala pra 97% dos 386 internos, centrada:
    // primeira aba com respiro à esquerda, Jogo inteira dentro.
    expect(tabs[0].transform.m02).toBeCloseTo((386 * 0.03) / 2, 0);
    const last = tabs[3];
    expect(last.transform.m02 + last.size.x).toBeCloseTo(
      386 - (386 * 0.03) / 2,
      0,
    );
    expect(last.size.x).toBeLessThan(110);
  });

  test("trilha longa de carrossel no wrap com scroll mantém o corte", () => {
    const card = (x) =>
      no("article", {
        classes: ["card"],
        rect: { x, y: 100, width: 200, height: 180 },
      });
    const root = no("body", {
      rect: { x: 0, y: 0, width: 420, height: 840 },
      children: [
        no("div", {
          classes: ["carrossel-trilha"],
          rect: { x: 17, y: 100, width: 386, height: 180 },
          styles: { overflow: "auto", "overflow-x": "auto" },
          children: [card(17), card(233), card(449), card(665)],
        }),
      ],
    });
    const mensagem = decode(bundleWith(root, 420, 840));
    const cards = mensagem.nodeChanges.filter((n) => n.name === "article.card");
    expect(cards).toHaveLength(4);
    // Escala necessária abaixo de 0,75: item não encolhe, a
    // trilha segue cortada como no navegador.
    expect(cards[0].size.x).toBeCloseTo(200, 0);
    expect(cards[3].transform.m02 + cards[3].size.x).toBeGreaterThan(386);
  });

  test("seta absoluta meio fora do frame entra com respiro de 2px", () => {
    const arrow = (classes, x) =>
      no("button", {
        classes,
        rect: { x, y: 100, width: 48, height: 48 },
        styles: { position: "absolute" },
      });
    const root = no("body", {
      rect: { x: 0, y: 0, width: 420, height: 840 },
      children: [
        no("div", {
          classes: ["carrossel"],
          rect: { x: 0, y: 80, width: 420, height: 200 },
          children: [
            arrow(["carrossel-seta", "esq"], -20),
            arrow(["carrossel-seta", "dir"], 392),
            // Mais da metade fora: vazamento por desenho, fica.
            arrow(["carrossel-seta", "longe"], -30),
          ],
        }),
        no("div", {
          classes: ["carrossel-clip"],
          rect: { x: 0, y: 320, width: 420, height: 200 },
          styles: { overflow: "hidden" },
          children: [arrow(["carrossel-seta", "clipada"], -20)],
        }),
      ],
    });
    const mensagem = decode(bundleWith(root, 420, 840));
    const byClass = (name) =>
      mensagem.nodeChanges.find((n) => n.name.includes(name));
    expect(byClass("esq").transform.m02).toBeCloseTo(2, 0);
    expect(byClass("dir").transform.m02).toBeCloseTo(420 - 2 - 48, 0);
    expect(byClass("longe").transform.m02).toBeCloseTo(-30, 0);
    // Pai que clipa: clamp não desclipa, posição capturada fica.
    expect(byClass("clipada").transform.m02).toBeCloseTo(-20, 0);
  });

  test("rótulo curto com letter-spacing colado no pai ganha respiro de 2px", () => {
    const label = (text, x) =>
      no("span", {
        classes: ["contato-marca"],
        text,
        rect: { x, y: 100, width: 24, height: 14 },
        styles: {
          "font-size": "9px",
          "line-height": "14.4px",
          "letter-spacing": "0.9px",
        },
      });
    const root = no("body", {
      rect: { x: 0, y: 0, width: 420, height: 840 },
      children: [
        no("div", {
          classes: ["contato-item"],
          rect: { x: 17, y: 100, width: 300, height: 60 },
          children: [label("01", 17)],
        }),
        no("div", {
          classes: ["contato-item", "com-padding"],
          rect: { x: 17, y: 180, width: 300, height: 60 },
          styles: { "padding-left": "16px" },
          children: [label("02", 33)],
        }),
      ],
    });
    const mensagem = decode(bundleWith(root, 420, 840));
    const textOf = (characters) =>
      mensagem.nodeChanges.find(
        (n) => n.type === "TEXT" && n.textData.characters === characters,
      );
    // Colado na borda do pai: +2px. Já inset pelo padding: fica.
    expect(textOf("01").transform.m02).toBeCloseTo(2, 0);
    expect(textOf("02").transform.m02).toBeCloseTo(16, 0);
  });

  test("slider range desenha trilho, preenchimento e thumb sem valor em texto", () => {
    const root = no("body", {
      rect: { x: 0, y: 0, width: 420, height: 840 },
      children: [
        no("input", {
          attributes: { type: "range", min: "0", max: "100", value: "50" },
          text: "50",
          rect: { x: 17, y: 100, width: 200, height: 24 },
          styles: { "accent-color": "rgb(37, 99, 235)" },
        }),
      ],
    });
    const mensagem = decode(bundleWith(root, 420, 840));
    const names = mensagem.nodeChanges.map((n) => n.name);
    expect(names).toContain("range-track");
    expect(names).toContain("range-fill");
    expect(names).toContain("range-thumb");
    const thumb = mensagem.nodeChanges.find((n) => n.name === "range-thumb");
    expect(thumb.transform.m02).toBeCloseTo(92, 0);
    expect(
      mensagem.nodeChanges.some(
        (n) => n.type === "TEXT" && n.textData.characters === "50",
      ),
    ).toBe(false);
  });

  test("monaco reconhecido emite só o viewport em mono", () => {
    const model = Array.from({ length: 60 }, (_, i) => `linha ${i}`).join("\n");
    const root = no("body", {
      rect: { x: 0, y: 0, width: 420, height: 840 },
      children: [
        no("div", {
          classes: ["monaco-editor"],
          attributes: { "data-briefing-reconhecido": "monaco" },
          text: model,
          rect: { x: 17, y: 100, width: 384, height: 320 },
          styles: { "font-size": "16px" },
        }),
      ],
    });
    const mensagem = decode(bundleWith(root, 420, 840));
    // Handler do head expande gutter + código: os dois cortam no
    // viewport, e o código é o TEXT mono de 13px.
    const texts = mensagem.nodeChanges.filter((n) => n.type === "TEXT");
    expect(texts.length).toBeGreaterThanOrEqual(1);
    for (const text of texts)
      expect(text.textData.characters.split("\n").length).toBeLessThanOrEqual(
        15,
      );
    const code = texts.find((n) => n.name.startsWith("pre."));
    expect(code.fontName.family).toContain("Mono");
    expect(code.fontSize).toBe(13);
  });

  test("mono peso 600 não emite Roboto Mono Semi Bold ausente", () => {
    const root = no("body", {
      rect: { x: 0, y: 0, width: 420, height: 840 },
      children: [
        no("code", {
          text: "const x = 1;",
          rect: { x: 17, y: 100, width: 384, height: 32 },
          styles: {
            "font-family": "monospace",
            "font-size": "16px",
            "font-weight": "600",
          },
        }),
      ],
    });
    const mensagem = decode(bundleWith(root, 420, 840));
    for (const node of mensagem.nodeChanges)
      if (node.fontName?.family === "Roboto Mono")
        expect(node.fontName.style).not.toBe("Semi Bold");
  });
});
