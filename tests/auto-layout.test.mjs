// Auto Layout sempre onde a geometria capturada prova que ele
// reproduz o layout (Bruno, 2026-12-29), e fundo da tela no
// fill do proprio frame, nunca retangulo screen-background.
import { describe, expect, test } from "bun:test";

function node(tag, extra = {}) {
  return { tag, classes: [], styles: {}, children: [], ...extra };
}
const rect = (x, y, width, height) => ({ x, y, width, height });

function bundle(rootChildren) {
  return {
    version: 1,
    generatedAt: "2026-12-29T00:00:00.000Z",
    captureMode: "browser",
    project: { folder: "labs/html", name: "html", framework: "html" },
    theme: {
      light: { "--page": "#fafafa" },
      dark: { "--page": "#111113" },
      libraryVars: [],
    },
    components: [],
    library: [],
    screens: [
      {
        route: "/",
        title: "briefingjs",
        size: { name: "wide·dark·pt-BR", width: 800, height: 600 },
        themeName: "dark",
        language: "pt-BR",
        root: node("body", {
          rect: rect(0, 0, 800, 600),
          styles: { display: "block", "background-color": "rgb(17,17,19)" },
          children: rootChildren,
        }),
      },
    ],
    analysis: { meta: {}, resources: [], css: {} },
    warnings: [],
  };
}

async function nodesOf(rootChildren) {
  const { bundleToMessage } = await import("../src/emit/fig-bundle.ts");
  return bundleToMessage(bundle(rootChildren)).nodeChanges;
}

describe("auto layout provado pela geometria", () => {
  test("fundo no frame, sem screen-background", async () => {
    const nodes = await nodesOf([]);
    expect(nodes.some((n) => n.name === "screen-background")).toBe(false);
    const frame = nodes.find((n) => n.type === "FRAME" && n.name.includes("·"));
    expect(frame.fillPaints).toHaveLength(1);
    expect(frame.fillPaints[0].color.r).toBeCloseTo(0x11 / 255, 4);
  });

  test("flex row com padding/gap/alinhamento vira HORIZONTAL", async () => {
    const nodes = await nodesOf([
      node("div", {
        classes: ["row"],
        rect: rect(0, 0, 400, 100),
        styles: {
          display: "flex",
          "flex-direction": "row",
          "justify-content": "flex-start",
          "align-items": "center",
          gap: "20px",
          padding: "10px 16px",
        },
        children: [
          node("div", {
            classes: ["a"],
            rect: rect(16, 30, 100, 40),
            styles: { display: "block" },
          }),
          node("div", {
            classes: ["b"],
            rect: rect(136, 20, 80, 60),
            styles: { display: "block" },
          }),
        ],
      }),
    ]);
    const row = nodes.find((n) => n.name?.includes("row"));
    expect(row.stackMode).toBe("HORIZONTAL");
    expect(row.stackSpacing).toBe(20);
    expect(row.stackHorizontalPadding).toBe(16);
    expect(row.stackVerticalPadding).toBe(10);
    expect(row.stackPaddingRight).toBe(16);
    expect(row.stackPaddingBottom).toBe(10);
    expect(row.stackCounterAlignItems).toBe("CENTER");
    expect(row.stackPrimarySizing).toBe("FIXED");
    expect(row.stackCounterSizing).toBe("FIXED");
  });

  test("flex column e grid de uma coluna viram VERTICAL; grid 2 colunas vira wrap", async () => {
    const nodes = await nodesOf([
      node("div", {
        classes: ["col"],
        rect: rect(0, 0, 300, 200),
        styles: {
          display: "flex",
          "flex-direction": "column",
          gap: "12px",
          padding: "8px",
        },
        children: [
          node("div", {
            classes: ["a"],
            rect: rect(8, 8, 284, 50),
            styles: { display: "block" },
          }),
          node("div", {
            classes: ["b"],
            rect: rect(8, 70, 284, 50),
            styles: { display: "block" },
          }),
        ],
      }),
      node("div", {
        classes: ["grid"],
        rect: rect(0, 220, 320, 160),
        styles: {
          display: "grid",
          "grid-template-columns": "150px 150px",
          gap: "20px",
        },
        children: [0, 1, 2, 3].map((i) =>
          node("div", {
            classes: [`cell-${i}`],
            rect: rect((i % 2) * 170, 220 + Math.floor(i / 2) * 90, 150, 70),
            styles: { display: "block" },
          }),
        ),
      }),
    ]);
    const col = nodes.find((n) => n.name?.includes("col"));
    expect(col.stackMode).toBe("VERTICAL");
    expect(col.stackSpacing).toBe(12);
    const grid = nodes.find((n) => n.name?.includes("grid"));
    expect(grid.stackMode).toBe("HORIZONTAL");
    expect(grid.stackWrap).toBe("WRAP");
    expect(grid.stackSpacing).toBe(20);
    expect(grid.stackCounterSpacing).toBe(20);
  });

  test("block empilhado vira VERTICAL e absoluto sai do fluxo", async () => {
    const nodes = await nodesOf([
      node("section", {
        classes: ["stack"],
        rect: rect(0, 0, 400, 300),
        styles: { display: "block", padding: "24px" },
        children: [
          node("h2", {
            text: "Titulo",
            rect: rect(24, 24, 352, 40),
            styles: { display: "block", "font-size": "32px" },
          }),
          node("p", {
            text: "Texto",
            rect: rect(24, 80, 352, 24),
            styles: { display: "block", "font-size": "16px" },
          }),
          node("div", {
            classes: ["badge"],
            rect: rect(340, 10, 40, 20),
            styles: { display: "block", position: "absolute" },
          }),
        ],
      }),
    ]);
    const stack = nodes.find((n) => n.name?.includes("stack"));
    expect(stack.stackMode).toBe("VERTICAL");
    const badge = nodes.find((n) => n.name?.includes("badge"));
    expect(badge.stackPositioning).toBe("ABSOLUTE");
  });

  test("geometria que auto layout nao reproduz nao liga stackMode", async () => {
    const nodes = await nodesOf([
      node("div", {
        classes: ["overlap"],
        rect: rect(0, 0, 400, 200),
        styles: { display: "flex", gap: "10px" },
        children: [
          node("div", {
            classes: ["a"],
            rect: rect(0, 0, 200, 100),
            styles: { display: "block" },
          }),
          node("div", {
            classes: ["b"],
            rect: rect(50, 50, 200, 100),
            styles: { display: "block" },
          }),
        ],
      }),
    ]);
    const overlap = nodes.find((n) => n.name?.includes("overlap"));
    expect(overlap.stackMode ?? "NONE").toBe("NONE");
  });
});
