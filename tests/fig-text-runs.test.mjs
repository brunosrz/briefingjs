// Título com span colorido vira um TEXT só com runs (antes cada
// span era um TEXT absoluto e sobrepunha no Figma real), texto de
// uma linha ganha folga + auto-resize e fonte ausente no Figma
// (JetBrains Mono, Segoe WPC) mapeia pra equivalente disponível.
import { describe, expect, test } from "bun:test";
import { gerarFig, resolverFamilia } from "../old/builder/src/fig-bundle.ts";
import { lerFig } from "../old/builder/src/fig.ts";

const no = (tag, extra = {}) => ({ tag, classes: [], estilos: {}, filhos: [], ...extra });

function bundleWith(raiz) {
  return {
    versao: 1,
    geradoEm: new Date().toISOString(),
    projeto: { pasta: ".", nome: "p", framework: "html", gerenciador: null, scriptDev: null },
    captura: "navegador",
    theme: { claro: {}, escuro: {} },
    componentes: [],
    biblioteca: [],
    telas: [
      {
        rota: "/",
        titulo: "t",
        tamanho: { nome: "wide", largura: 1366, altura: 768 },
        raiz,
      },
    ],
    avisos: [],
  };
}

function textNodes(bundle) {
  const { mensagem } = lerFig(gerarFig(bundle), "Message");
  return mensagem.nodeChanges.filter((n) => n.type === "TEXT");
}

describe("text runs", () => {
  test("h1 com span colorido é um TEXT só com characterStyleIDs", () => {
    const raiz = no("body", {
      retangulo: { x: 0, y: 0, largura: 1366, altura: 768 },
      filhos: [
        no("h1", {
          retangulo: { x: 137, y: 175, largura: 556, altura: 345 },
          estilos: { color: "rgb(24, 24, 27)", "font-size": "83px", "line-height": "86px" },
          filhos: [
            no("span", {
              texto: "Transformo ideias complexas em",
              retangulo: { x: 137, y: 161, largura: 508, altura: 285 },
              estilos: { color: "rgb(24, 24, 27)", "font-size": "83px", display: "inline" },
            }),
            no("span", {
              texto: "software útil.",
              retangulo: { x: 137, y: 420, largura: 451, altura: 113 },
              estilos: { color: "rgb(0, 112, 243)", "font-size": "83px", display: "inline" },
            }),
          ],
        }),
      ],
    });
    const texts = textNodes(bundleWith(raiz));
    expect(texts).toHaveLength(1);
    const [title] = texts;
    expect(title.textData.characters).toBe(
      "Transformo ideias complexas em software útil.",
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

  test("botão de uma linha ganha WIDTH_AND_HEIGHT sem alargar a caixa", () => {
    const raiz = no("body", {
      retangulo: { x: 0, y: 0, largura: 1366, altura: 768 },
      filhos: [
        no("span", {
          texto: "Conheça meus projetos",
          retangulo: { x: 10, y: 10, largura: 150, altura: 18 },
          estilos: { "font-size": "13px", "line-height": "18px", "white-space": "nowrap" },
        }),
      ],
    });
    const [button] = textNodes(bundleWith(raiz));
    expect(button.textAutoResize).toBe("WIDTH_AND_HEIGHT");
    expect(button.size.x).toBe(150);
  });

  test("h2 de duas linhas no mobile quebra com HEIGHT, sem auto-width", () => {
    // Real defect: height exactly 2 line-heights and the glyph
    // estimate within 1.3x of the box classified the heading as
    // a padded label; WIDTH_AND_HEIGHT unwrapped it past 420.
    const raiz = no("body", {
      oculto: true,
      retangulo: { x: 0, y: 0, largura: 420, altura: 8227 },
      filhos: [
        no("h2", {
          texto: "Frentes em paralelo, desde 2020.",
          retangulo: { x: 17, y: 3045, largura: 386, altura: 87 },
          estilos: {
            color: "rgb(24, 24, 27)",
            "font-size": "27.2px",
            "line-height": "43.52px",
            "white-space": "normal",
          },
        }),
      ],
    });
    const bundle = bundleWith(raiz);
    bundle.telas[0].tamanho = { nome: "mobile·claro·pt-BR", largura: 420, altura: 840 };
    const { mensagem } = lerFig(gerarFig(bundle), "Message");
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

  test("fonte ausente no Figma mapeia pra equivalente disponível", () => {
    expect(resolverFamilia('"JetBrains Mono", ui-monospace, monospace')).toBe("Roboto Mono");
    expect(resolverFamilia('"Segoe WPC", "Segoe UI", sans-serif')).toBe("Inter");
    expect(resolverFamilia("Inter, sans-serif")).toBe("Inter");
    expect(
      resolverFamilia(
        '-apple-system, BlinkMacSystemFont, "Segoe WPC", "Segoe UI", HelveticaNeue-Light, system-ui, Ubuntu, "Droid Sans", sans-serif',
      ),
    ).toBe("Inter");
  });
});
