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
    expect(button.size.x).toBe(150);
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
