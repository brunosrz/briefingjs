// Emissao ponta a ponta bundle -> plano -> .fig: o caminho que o
// build usa nao pode ser pecas soltas (ponte, plano e generatePlanFig
// existiam sem fio entre eles). Alfa sobre token opaco
// (color-mix/opacity do CSS real: --surface a 70%) casa com a
// variavel e vira opacity do paint, nao cor literal reprovada; cor
// constante dos dois temas emite paint literal, nao some da pagina.
import { describe, expect, test } from "bun:test";

function node(tag, extra = {}) {
  return { tag, classes: [], styles: {}, children: [], ...extra };
}

function screen(sizeName, width, themeName, language) {
  const dark = themeName === "dark";
  return {
    route: "/",
    title: "lab",
    size: { name: sizeName, width, height: 800 },
    themeName,
    language,
    root: node("body", {
      styles: {
        "background-color": dark ? "rgb(16, 20, 24)" : "rgb(255, 255, 255)",
        display: "block",
      },
      children: [
        node("header", {
          classes: ["topo"],
          styles: {
            display: "flex",
            "flex-direction": "row",
            // Token opaco --surface com alfa 0.7 nos dois temas.
            "background-color": dark
              ? "color(srgb 0.0627 0.0784 0.0941 / 0.7)"
              : "color(srgb 1 1 1 / 0.7)",
          },
          children: [
            node("h1", {
              classes: ["titulo"],
              text: language === "en" ? "Title" : "Titulo",
              styles: { overflow: "visible" },
            }),
          ],
        }),
        node("p", {
          classes: ["fixo"],
          text: "briefingjs",
          styles: { color: "rgb(251, 191, 36)" },
        }),
      ],
    }),
  };
}

function bundleFixture() {
  const screens = [];
  for (const [size, width] of [
    ["mobile", 420],
    ["tablet", 768],
    ["wide", 1366],
  ]) {
    for (const theme of ["light", "dark"]) {
      for (const language of ["pt-BR", "en"]) {
        screens.push(screen(size, width, theme, language));
      }
    }
  }
  return {
    version: 1,
    generatedAt: "2026-12-28T00:00:00.000Z",
    captureMode: "browser",
    project: {
      folder: "labs/html",
      name: "html",
      framework: "html",
      packageManager: null,
      devScript: null,
    },
    theme: {
      light: { "--surface": "#ffffff" },
      dark: { "--surface": "#101418" },
      libraryVars: [],
    },
    components: [
      {
        id: "topo",
        name: "Topo",
        variants: ["default"],
        occurrences: 12,
        model: node("header", { classes: ["topo"] }),
      },
    ],
    library: [],
    screens,
    analysis: {
      meta: {},
      resources: [],
      css: {
        sheets: 1,
        rules: 10,
        hoverRules: 0,
        reducedMotion: false,
        breakpoints: [640],
        animations: [],
      },
    },
    warnings: [],
  };
}

async function requireGenerateBundleFig() {
  const mod = await import("../src/emit/plan-fig.ts");
  if (typeof mod?.generateBundleFig !== "function") {
    throw new Error(
      "vermelho TDD: contrato ausente emit.generateBundleFig (bundle nao chega ao .fig)",
    );
  }
  return mod.generateBundleFig;
}

describe("emissao ponta a ponta bundle -> .fig componentes-primeiro", () => {
  test("alfa de token liga na variavel com opacity; constante emite paint", async () => {
    const generateBundleFig = await requireGenerateBundleFig();
    const { readFig } = await import("../src/emit/fig-file.ts");
    const result = generateBundleFig(bundleFixture());
    expect(result.failures).toEqual([]);
    expect(result.ok).toBe(true);
    expect(result.bytes.length).toBeGreaterThan(0);

    const { mensagem } = readFig(result.bytes, "Message");
    const pages = mensagem.nodeChanges.filter(
      (entry) => entry.type === "CANVAS" && !entry.internalOnly,
    );
    // 3 paginas de rota + pagina de componentes; tema/idioma nao
    // geram pagina.
    expect(pages.map((entry) => entry.name).sort()).toEqual([
      "components",
      "mobile",
      "pc",
      "tablet",
    ]);
    const paints = mensagem.nodeChanges.flatMap(
      (entry) => entry.fillPaints ?? [],
    );
    // --surface a 70%: paint ligado a variavel, opacity do alfa.
    const alphaPaint = paints.find(
      (paint) => paint.colorVar && Math.abs(paint.opacity - 0.7) < 0.001,
    );
    expect(alphaPaint).toBeDefined();
    // Constante amarela igual nos dois temas: paint literal presente.
    const constantPaint = paints.find(
      (paint) =>
        !paint.colorVar &&
        Math.abs(paint.color.r - 251 / 255) < 0.01 &&
        Math.abs(paint.color.g - 191 / 255) < 0.01,
    );
    expect(constantPaint).toBeDefined();
  });

  test("negativo: cor de tema sem token nao emite e nomeia o gate", async () => {
    const generateBundleFig = await requireGenerateBundleFig();
    const bundle = bundleFixture();
    for (const entry of bundle.screens) {
      entry.root.children[1].styles["background-color"] =
        entry.themeName === "dark" ? "rgb(4, 5, 6)" : "rgb(1, 2, 3)";
    }
    const result = generateBundleFig(bundle);
    expect(result.ok).toBe(false);
    expect(result.bytes).toBeUndefined();
    expect(result.failures.map((failure) => failure.gate)).toContain(
      "variable.color",
    );
    expect(result.limitations.join("\n")).toContain("sem token");
  });
});
