// Título com span colorido vira um TEXT só com runs (antes cada
// span era um TEXT absoluto e sobrepunha no Figma real), texto de
// uma linha ganha folga + auto-resize e fonte ausente no Figma
// (JetBrains Mono, Segoe WPC) mapeia pra equivalente disponível.
import { describe, expect, test } from "bun:test";
import { generateFig, resolveFamily } from "../src/emit/fig-bundle.ts";
import { readFig } from "../src/emit/fig-file.ts";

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
        size: { name: "wide", width: 1366, height: 768 },
        root,
      },
    ],
    warnings: [],
  };
}

function textNodes(bundle) {
  const { mensagem } = readFig(generateFig(bundle), "Message");
  return mensagem.nodeChanges.filter((n) => n.type === "TEXT");
}

describe("text runs", () => {
  test("h1 com span colorido é um TEXT só com characterStyleIDs", () => {
    const root = no("body", {
      rect: { x: 0, y: 0, width: 1366, height: 768 },
      children: [
        no("h1", {
          rect: { x: 137, y: 175, width: 556, height: 345 },
          styles: {
            color: "rgb(24, 24, 27)",
            "font-size": "83px",
            "line-height": "86px",
          },
          children: [
            no("span", {
              text: "Transformo ideias complexas em",
              rect: { x: 137, y: 161, width: 508, height: 285 },
              styles: {
                color: "rgb(24, 24, 27)",
                "font-size": "83px",
                display: "inline",
              },
            }),
            no("span", {
              text: "software útil.",
              rect: { x: 137, y: 420, width: 451, height: 113 },
              styles: {
                color: "rgb(0, 112, 243)",
                "font-size": "83px",
                display: "inline",
              },
            }),
          ],
        }),
      ],
    });
    const texts = textNodes(bundleWith(root));
    expect(texts).toHaveLength(1);
    const [title] = texts;
    // Quebras capturadas (345px ÷ 86px = 4 linhas) explícitas:
    // sem elas o Figma requebra com a métrica dele e inventa
    // linha sobre o parágrafo seguinte. Espaço↔\n preserva os
    // offsets dos runs coloridos.
    expect(title.textData.characters).toBe(
      "Transformo\nideias\ncomplexas em\nsoftware útil.",
    );
    expect(title.textAutoResize).toBe("HEIGHT");
    const ids = title.textData.characterStyleIDs;
    expect(ids).toHaveLength(title.textData.characters.length);
    expect(ids[0]).toBe(0);
    expect(ids.at(-1)).toBe(1);
    const table = title.textData.styleOverrideTable;
    expect(table).toHaveLength(1);
    expect(table[0].styleID).toBe(1);
    expect(table[0].fillPaints[0].color.b).toBeGreaterThan(0.9);
  });

  test("botão de uma linha ganha WIDTH_AND_HEIGHT com caixa inicial cabendo o glifo", () => {
    const root = no("body", {
      rect: { x: 0, y: 0, width: 1366, height: 768 },
      children: [
        no("span", {
          text: "Conheça meus projetos",
          rect: { x: 10, y: 10, width: 150, height: 18 },
          styles: {
            "font-size": "13px",
            "line-height": "18px",
            "white-space": "nowrap",
          },
        }),
      ],
    });
    const [button] = textNodes(bundleWith(root));
    expect(button.textAutoResize).toBe("WIDTH_AND_HEIGHT");
    expect(button.size.x).toBeGreaterThanOrEqual(150);
  });

  test("h2 de duas linhas no mobile quebra com HEIGHT, sem auto-width", () => {
    // Real defect: height exactly 2 line-heights and the glyph
    // estimate within 1.3x of the box classified the heading as
    // a padded label; WIDTH_AND_HEIGHT unwrapped it past 420.
    const root = no("body", {
      hidden: true,
      rect: { x: 0, y: 0, width: 420, height: 8227 },
      children: [
        no("h2", {
          text: "Frentes em paralelo, desde 2020.",
          rect: { x: 17, y: 3045, width: 386, height: 87 },
          styles: {
            color: "rgb(24, 24, 27)",
            "font-size": "27.2px",
            "line-height": "43.52px",
            "white-space": "normal",
          },
        }),
      ],
    });
    const bundle = bundleWith(root);
    bundle.screens[0].size = {
      name: "mobile·light·pt-BR",
      width: 420,
      height: 840,
    };
    const { mensagem } = readFig(generateFig(bundle), "Message");
    const frame = mensagem.nodeChanges.find(
      (n) => n.type === "FRAME" && n.name.includes("mobile"),
    );
    const body = mensagem.nodeChanges.find((n) => n.name === "body");
    const [title] = mensagem.nodeChanges.filter((n) => n.type === "TEXT");
    expect(frame.visible).toBe(true);
    // Root marked hidden in the capture still ships visible:
    // the base screen never ships hidden.
    expect(body.visible).toBe(true);
    expect(title.textAutoResize).toBe("HEIGHT");
    expect(title.size.x).toBeLessThanOrEqual(386);
  });

  test("quebra capturada com \\n sobrevive à emissão HEIGHT", () => {
    const root = no("body", {
      rect: { x: 0, y: 0, width: 1366, height: 768 },
      children: [
        no("h1", {
          text: "Transformo\nideias\ncomplexas em\nsoftware útil.",
          rect: { x: 137, y: 175, width: 556, height: 345 },
          styles: { "font-size": "83px", "line-height": "86px" },
        }),
      ],
    });
    const [title] = textNodes(bundleWith(root));
    expect(title.textData.characters).toBe(
      "Transformo\nideias\ncomplexas em\nsoftware útil.",
    );
    expect(title.textAutoResize).toBe("HEIGHT");
  });

  test("quebra capturada além da altura da caixa rebalanceia pras linhas da caixa", () => {
    // CI (fonte fallback mais larga): captura traz 6 quebras pro
    // h1 wide, mas a caixa comporta 5 linhas (431px ÷ 86px);
    // emitir as 6 fazia o HEIGHT crescer sobre o bloco seguinte
    // e o auditor fig-decodificado reprovar textOverflow.
    const root = no("body", {
      rect: { x: 0, y: 0, width: 1366, height: 768 },
      children: [
        no("h1", {
          classes: ["revela", "visivel"],
          rect: { x: 137, y: 175, width: 557, height: 431 },
          styles: {
            color: "rgb(24, 24, 27)",
            "font-size": "83.326px",
            "line-height": "86.2424px",
            "letter-spacing": "-6.24945px",
            "font-weight": "600",
          },
          children: [
            no("span", {
              text: "Transformo\nideias\ncomplexas\nem",
              rect: { x: 137, y: 161, width: 508, height: 345 },
              styles: {
                color: "rgb(24, 24, 27)",
                "font-size": "83.326px",
                display: "inline",
              },
            }),
            no("span", {
              text: "software\nútil.",
              rect: { x: 137, y: 420, width: 451, height: 172 },
              styles: {
                color: "rgb(0, 112, 243)",
                "font-size": "83.326px",
                display: "inline",
              },
            }),
          ],
        }),
        no("h2", {
          classes: ["contato-titulo"],
          text: "Have an\ninteresting\nproblem\nto\nsolve?",
          rect: { x: 17, y: 6566, width: 386, height: 158 },
          styles: {
            "font-size": "41.6px",
            "line-height": "39.52px",
            "letter-spacing": "-0.832px",
            "font-weight": "700",
          },
        }),
      ],
    });
    const texts = textNodes(bundleWith(root));
    const title = texts.find((n) => n.name.includes("h1"));
    const contact = texts.find((n) => n.name.includes("h2"));
    // 5 linhas na caixa de 5, offsets dos runs preservados.
    expect(title.textData.characters.split("\n")).toHaveLength(5);
    expect(title.textData.characterStyleIDs).toHaveLength(
      title.textData.characters.length,
    );
    expect(title.textData.characterStyleIDs.at(-1)).not.toBe(0);
    // h2 en mobile do CI: 5 quebras numa caixa de 4 linhas
    // (158px ÷ 39,52px) viram 4 que cabem na largura.
    expect(contact.textData.characters).toBe(
      "Have an\ninteresting\nproblem\nto solve?",
    );
  });

  test("rebalance mede tracking emitido (escalado), não o capturado", () => {
    // Lab html tablet·en: h2.contato-titulo 576×79, fonte 41,6px
    // encolhida pra 38,27 (display ≥32px × 0,92) e tracking
    // emitido -0,765px (capturado -0,832 × 0,92). Medindo a linha
    // capturada com o tracking capturado, ela "cabia" por 0,07px
    // (575,93 ≤ 576) e o rebalance não disparava; com o tracking
    // que vai no .fig ela estima 578px, o Figma quebra pra 3
    // linhas e o auditor fig-decodificado reprova textOverflow.
    const root = no("body", {
      rect: { x: 0, y: 0, width: 768, height: 1024 },
      children: [
        no("h2", {
          classes: ["contato-titulo"],
          rect: { x: 30.7, y: 5674, width: 576, height: 79 },
          styles: {
            color: "rgb(24, 24, 27)",
            "font-family": "Inter, ui-sans-serif, system-ui, sans-serif",
            "font-size": "41.6px",
            "line-height": "39.52px",
            "letter-spacing": "-0.832px",
            "font-weight": "700",
          },
          children: [
            no("span", {
              text: "Have an interesting problem",
              rect: { x: 30.7, y: 5665, width: 572.5, height: 56 },
              styles: {
                color: "rgb(24, 24, 27)",
                "font-size": "41.6px",
                display: "inline",
              },
            }),
            no("span", {
              text: "to solve?",
              rect: { x: 30.7, y: 5704.6, width: 174.3, height: 56 },
              styles: {
                color: "rgb(0, 112, 243)",
                "font-size": "41.6px",
                display: "inline",
              },
            }),
          ],
        }),
      ],
    });
    const [title] = textNodes(bundleWith(root));
    expect(title.fontSize).toBeCloseTo(38.27, 1);
    expect(title.letterSpacing.value).toBeCloseTo(-0.765, 2);
    // 2 linhas que cabem na caixa, offsets dos runs preservados.
    expect(title.textData.characters).toBe(
      "Have an interesting\nproblem to solve?",
    );
    expect(title.textData.characterStyleIDs).toHaveLength(
      title.textData.characters.length,
    );
  });

  test("status mono com padding rebalanceia pra largura de conteúdo", () => {
    // CI da stack #14→#20: p#grafo-status 1090×57 com padding
    // 9px 14px vira TEXT inset 1062×39 (2 linhas de 19px), mas a
    // quebra capturada deixava 148 chars mono na 1ª linha
    // (148×7,2=1065,6px > 1062) e o auditor estimava 3 linhas.
    // Métrica na caixa cheia (1090, 57÷19=3 linhas) não via o
    // estouro: quem manda é a caixa de conteúdo.
    const root = no("body", {
      rect: { x: 0, y: 0, width: 1366, height: 768 },
      children: [
        no("p", {
          id: "grafo-status",
          classes: ["dica", "pg-status"],
          text: "Gerado em 2026-12-26 dos clones locais (tools/gerar-grafo.py). Todos os nós na mesma tela: clique e a câmera dá zoom nele e nos vizinhos; arraste um\nnó ou o fundo, roda dá zoom, Esc volta.",
          rect: { x: 137, y: 600, width: 1090, height: 57 },
          styles: {
            color: "rgb(154, 154, 163)",
            "background-color": "rgba(255, 255, 255, 0.014)",
            padding: "9px 14px",
            "font-family": '"JetBrains Mono", monospace',
            "font-size": "12px",
            "line-height": "19px",
          },
        }),
      ],
    });
    const [status] = textNodes(bundleWith(root));
    expect(status.size.x).toBe(1062);
    expect(status.size.y).toBe(39);
    const lines = status.textData.characters.split("\n");
    expect(lines).toHaveLength(2);
    for (const line of lines)
      expect(line.length * 12 * 0.6).toBeLessThanOrEqual(1062);
    // Rebalance resolve sem encolher a fonte capturada.
    expect(status.fontSize).toBe(12);
  });

  test("gráfico reconhecido com raster não emite barras filhas fantasma", () => {
    const root = no("body", {
      rect: { x: 0, y: 0, width: 1366, height: 768 },
      children: [
        no("svg", {
          id: "grafico-svg",
          attributes: { "data-briefing-reconhecido": "grafico" },
          image: { src: "grafico.png", data: "QUJD", width: 386, height: 241 },
          rect: { x: 21, y: 36, width: 386, height: 241 },
          children: [
            no("div", {
              rect: { x: 31, y: 52, width: 34, height: 140 },
              styles: { "background-color": "rgb(0, 112, 243)" },
              children: [
                no("span", {
                  text: "TypeScript",
                  rect: { x: 31, y: 192, width: 55, height: 14 },
                }),
              ],
            }),
          ],
        }),
      ],
    });
    const { mensagem } = readFig(generateFig(bundleWith(root)), "Message");
    const chart = mensagem.nodeChanges.find((n) =>
      n.name.includes("grafico-svg"),
    );
    expect(chart.fillPaints[0].type).toBe("IMAGE");
    const children = mensagem.nodeChanges.filter(
      (n) => JSON.stringify(n.parentIndex?.guid) === JSON.stringify(chart.guid),
    );
    expect(children).toHaveLength(0);
    expect(
      mensagem.nodeChanges.some((n) => n.textData?.characters === "TypeScript"),
    ).toBe(false);
  });

  test("menu oculto no símbolo nasce oculto com geometria real", () => {
    const item = (text) =>
      no("a", {
        classes: ["labs-item"],
        text,
        rect: { x: 0, y: 0, width: 0, height: 0 },
        hidden: true,
        styles: {
          display: "block",
          padding: "8px 12px",
          "font-size": "13.6px",
          "line-height": "21.76px",
        },
      });
    const header = (menuHidden) =>
      no("header", {
        classes: ["topo"],
        component: "topo",
        rect: { x: 0, y: 0, width: 1366, height: 73 },
        children: [
          no("div", {
            id: "labs-menu",
            classes: ["labs-menu"],
            hidden: menuHidden,
            rect: menuHidden
              ? { x: 0, y: 0, width: 0, height: 0 }
              : { x: 694, y: 63, width: 180, height: 130 },
            styles: {
              display: menuHidden ? "none" : "block",
              position: "absolute",
              "min-width": "180px",
              padding: "6px",
            },
            children: [item("TanStack"), item("HTML"), item("Remix")],
          }),
        ],
      });
    const bundle = bundleWith(
      no("body", {
        rect: { x: 0, y: 0, width: 1366, height: 768 },
        children: [header(true)],
      }),
    );
    bundle.components = [{ id: "topo", name: "Topo", model: header(true) }];
    const { mensagem } = readFig(generateFig(bundle), "Message");
    const menu = mensagem.nodeChanges.find((n) => n.name.includes("labs-menu"));
    expect(menu.visible).toBe(false);
    // Caixa real do menu aberto, não o colapso 180×14 do rect 0×0.
    expect(menu.size.x).toBeGreaterThanOrEqual(180);
    expect(menu.size.y).toBeGreaterThan(90);
    const items = mensagem.nodeChanges.filter(
      (n) => JSON.stringify(n.parentIndex?.guid) === JSON.stringify(menu.guid),
    );
    expect(items.length).toBeGreaterThanOrEqual(3);
    const ys = items.map((n) => n.transform.m12);
    expect(new Set(ys).size).toBe(ys.length);
  });

  test("fonte ausente no Figma mapeia pra equivalente disponível", () => {
    expect(resolveFamily('"JetBrains Mono", ui-monospace, monospace')).toBe(
      "Roboto Mono",
    );
    expect(resolveFamily('"Segoe WPC", "Segoe UI", sans-serif')).toBe("Inter");
    expect(resolveFamily("Inter, sans-serif")).toBe("Inter");
    expect(
      resolveFamily(
        '-apple-system, BlinkMacSystemFont, "Segoe WPC", "Segoe UI", HelveticaNeue-Light, system-ui, Ubuntu, "Droid Sans", sans-serif',
      ),
    ).toBe("Inter");
  });
});
