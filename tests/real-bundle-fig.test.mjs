// Export REAL fiel (Bruno, 2026-12-28 12:53): a prova sintetica nao
// e o site. O .fig do bundle tem que mostrar o mesmo site capturado
// (hero escuro, header, terminal, titulo real), numa pagina unica
// com componentes nomeados de verdade e frames mobile/tablet/pc com
// o conteudo capturado — nunca caixas genericas empilhadas.
import { describe, expect, test } from "bun:test";

function node(tag, extra = {}) {
  return { tag, classes: [], styles: {}, children: [], ...extra };
}

function rect(x, y, width, height) {
  return { x, y, width, height };
}

function siteScreen(sizeName, width, themeName, language, state) {
  const dark = themeName === "dark";
  const page = dark ? "rgb(17, 17, 19)" : "rgb(250, 250, 250)";
  const text = dark ? "rgb(250, 250, 250)" : "rgb(24, 24, 27)";
  const tabs = ["editor", "terminal", "grafo", "markdown", "pdf", "jogo"].map(
    (tab, index) =>
      node("button", {
        attributes: {
          role: "tab",
          "data-value": tab,
          "aria-selected": String(
            tab === (state?.includes("terminal") ? "terminal" : "editor"),
          ),
        },
        text: tab,
        rect: rect(137 + index * 80, 3619, 76, 36),
        styles: {
          display: "block",
          color: text,
          "font-family": '"JetBrains Mono", monospace',
          "font-size": "12.48px",
          // Timing do codigo CSS (.playground .tabs button).
          "transition-duration": "0.18s",
          "transition-timing-function": "ease",
        },
      }),
  );
  return {
    route: "/",
    title: "Bruno Soares",
    size: { name: sizeName, width, height: 900 },
    themeName,
    language,
    ...(state ? { state } : {}),
    root: node("body", {
      classes: ["underline-links"],
      rect: rect(0, 0, width, 5000),
      styles: { "background-color": page, color: text, display: "block" },
      children: [
        node("header", {
          classes: ["topo"],
          component: "component-4",
          rect: rect(0, 0, width, 73),
          styles: {
            display: "flex",
            "background-color": dark
              ? "color(srgb 0.0941 0.0941 0.1059 / 0.7)"
              : "color(srgb 1 1 1 / 0.7)",
            color: text,
          },
          children: [
            node("a", {
              classes: ["logo"],
              text: "brunosrz",
              rect: rect(103, 24, 92, 24),
              styles: {
                color: text,
                "font-family": "Inter, sans-serif",
                "font-size": "17px",
                "font-weight": "650",
              },
            }),
            node("nav", {
              id: "navegacao",
              classes: ["topo-nav"],
              rect: rect(476, 17, 393, 38),
              styles: { display: "flex", color: text },
              children: ["Sobre", "Projetos", "Trajetória", "Labs"].map(
                (label, index) =>
                  node("a", {
                    text: label,
                    rect: rect(476 + index * 90, 25, 70, 22),
                    styles: {
                      color: text,
                      "font-family": "Inter, sans-serif",
                      "font-size": "14px",
                    },
                  }),
              ),
            }),
          ],
        }),
        node("main", {
          id: "inicio",
          component: "component-2",
          rect: rect(83, 73, Math.min(1200, width - 40), 4883),
          styles: { display: "block", color: text },
          children: [
            node("section", {
              classes: ["hero"],
              rect: rect(137, 73, Math.min(1092, width - 60), 766),
              styles: { display: "block", color: text },
              children: [
                node("h1", {
                  classes: ["revela", "visivel"],
                  text: "Transformo\nideias\ncomplexas em\nsoftware útil.",
                  rect: rect(137, 200, 556, 345),
                  styles: {
                    color: text,
                    "font-family": "Inter, sans-serif",
                    "font-size": "72px",
                    "font-weight": "650",
                    "line-height": "1.02",
                  },
                }),
                node("div", {
                  classes: ["hero-visual"],
                  rect: rect(725, 243, 503, 410),
                  styles: {
                    display: "block",
                    "background-color": dark
                      ? "rgb(24, 24, 27)"
                      : "rgb(255, 255, 255)",
                    color: text,
                  },
                  children: [
                    node("p", {
                      text: "~/brunosrz/portfolio",
                      rect: rect(760, 260, 220, 20),
                      styles: {
                        color: text,
                        "font-family": '"JetBrains Mono", monospace',
                        "font-size": "13px",
                      },
                    }),
                    node("p", {
                      text: "$ whoami",
                      rect: rect(760, 300, 220, 20),
                      styles: {
                        color: text,
                        "font-family": '"JetBrains Mono", monospace',
                        "font-size": "13px",
                      },
                    }),
                  ],
                }),
              ],
            }),
            node("section", {
              id: "playground",
              classes: ["secao", "playground"],
              rect: rect(137, 3354, Math.min(1092, width - 60), 828),
              styles: { display: "block", color: text },
              children: [
                node("h2", {
                  text: "Playground",
                  rect: rect(137, 3457, 400, 61),
                  styles: {
                    color: text,
                    "font-family": "Inter, sans-serif",
                    "font-size": "44px",
                  },
                }),
                node("div", {
                  classes: ["tabs"],
                  attributes: { role: "tablist", "aria-label": "Playground" },
                  rect: rect(137, 3619, 500, 44),
                  styles: { display: "flex", color: text },
                  children: tabs,
                }),
                ...[
                  "editor",
                  "terminal",
                  "grafo",
                  "markdown",
                  "pdf",
                  "jogo",
                ].map((tab) =>
                  node("div", {
                    classes: ["tab-painel", "pg-janela"],
                    attributes: { "data-value": tab },
                    ...(tab !==
                    (state?.includes("terminal") ? "terminal" : "editor")
                      ? { hidden: true }
                      : {}),
                    rect: rect(137, 3677, Math.min(1092, width - 60), 448),
                    styles: {
                      display: "block",
                      "background-color": "rgb(21, 21, 24)",
                      color: "rgb(250, 250, 250)",
                    },
                    children: [
                      node("div", {
                        classes: ["monaco-editor", dark ? "vs-dark" : "vs"],
                        rect: rect(150, 3700, 800, 380),
                        styles: {
                          display: "block",
                          // Tema da biblioteca Monaco, nao token do
                          // projeto: nao pode bloquear a emissao fiel.
                          color: dark ? "rgb(212, 212, 216)" : "rgb(0, 0, 0)",
                          "background-color": dark
                            ? "rgb(16, 16, 19)"
                            : "rgb(255, 255, 254)",
                        },
                        children: [
                          node("p", {
                            text: "const briefingjs = true;",
                            rect: rect(170, 3720, 400, 20),
                            styles: {
                              color: dark
                                ? "rgb(212, 212, 216)"
                                : "rgb(0, 0, 0)",
                              "font-family": '"JetBrains Mono", monospace',
                              "font-size": "13px",
                            },
                          }),
                        ],
                      }),
                    ],
                  }),
                ),
              ],
            }),
          ],
        }),
        node("footer", {
          component: "component-6",
          rect: rect(0, 4956, width, 71),
          styles: { display: "block", color: text },
          children: [
            node("a", {
              classes: ["logo", "rodape-logo"],
              text: "brunosrz",
              rect: rect(103, 4981, 83, 22),
              styles: { color: text, "font-size": "15px" },
            }),
            node("span", {
              classes: ["rodape-status"],
              text: "Aberto a novos desafios",
              rect: rect(531, 4982, 239, 18),
              styles: { color: text, "font-size": "13px" },
            }),
            node("span", {
              text: "© 2026",
              rect: rect(width - 140, 4983, 60, 18),
              styles: { color: text, "font-size": "13px" },
            }),
          ],
        }),
      ],
    }),
  };
}

function realBundle() {
  const screens = [];
  for (const [size, width] of [
    ["mobile", 420],
    ["tablet", 768],
    ["wide", 1366],
  ]) {
    for (const theme of ["light", "dark"]) {
      for (const language of ["pt-BR", "en"]) {
        screens.push(siteScreen(size, width, theme, language));
      }
    }
  }
  screens.push(
    siteScreen("wide", 1366, "dark", "pt-BR", "playground-terminal"),
  );
  const wide = screens.find(
    (screen) => screen.size.name === "wide" && screen.themeName === "dark",
  );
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
      light: {
        "--page": "#fafafa",
        "--surface": "#ffffff",
        "--text": "#18181b",
      },
      dark: {
        "--page": "#111113",
        "--surface": "#18181b",
        "--text": "#fafafa",
      },
      libraryVars: [],
    },
    // Nomes lixo que a deteccao antiga gravou no bundle real.
    components: [
      {
        id: "component-2",
        name: "Inicio2",
        variants: ["controles-visiveis", "vs-dark"],
        occurrences: 31,
        model: wide.root.children[1],
      },
      {
        id: "component-4",
        name: "Topo",
        occurrences: 29,
        model: wide.root.children[0],
      },
      {
        id: "component-6",
        name: "RodapeComBloco6",
        occurrences: 35,
        model: wide.root.children[2],
      },
      {
        id: "component-8",
        name: "MonacoAriaContainer",
        occurrences: 35,
        model: node("div", {
          classes: ["monaco-aria-container"],
          rect: rect(-15985, -1, 1, 1),
        }),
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
        reducedMotion: true,
        breakpoints: [640],
        animations: ["piscar"],
      },
    },
    warnings: [],
  };
}

describe("export real fiel do bundle", () => {
  test("pagina unica com o site capturado, nao prova sintetica", async () => {
    const { generateBundleFig } = await import("../src/emit/plan-fig.ts");
    const { readFig } = await import("../src/emit/fig-file.ts");
    const result = generateBundleFig(realBundle());
    expect(result.failures).toEqual([]);
    expect(result.ok).toBe(true);

    const { mensagem } = readFig(result.bytes, "Message");
    const nodes = mensagem.nodeChanges;
    const pages = nodes.filter(
      (entry) => entry.type === "CANVAS" && !entry.internalOnly,
    );
    expect(pages).toHaveLength(1);
    expect(pages[0].name).toBe("briefingjs");

    const texts = nodes
      .filter((entry) => entry.type === "TEXT")
      .map((entry) => entry.textData?.characters ?? "");
    // O site de verdade, nao rotulo de prova.
    expect(texts.some((text) => text.includes("Transformo"))).toBe(true);
    expect(texts.some((text) => text.includes("software útil"))).toBe(true);
    expect(texts).toContain("brunosrz");
    expect(texts).toContain("~/brunosrz/portfolio");
    expect(texts).toContain("$ whoami");
    expect(texts.some((text) => text.includes("synthetic"))).toBe(false);
    expect(texts.some((text) => text.startsWith("theme:"))).toBe(false);

    // Hero com geometria/fonte capturadas, nao caixa de 120px.
    const hero = nodes.find(
      (entry) =>
        entry.type === "TEXT" &&
        (entry.textData?.characters ?? "").includes("Transformo"),
    );
    expect(hero.fontSize).toBeGreaterThan(40);
    expect(hero.size.x).toBeGreaterThan(300);

    // Frames reais mobile/tablet/pc com fundo escuro do site.
    const frames = nodes.filter(
      (entry) =>
        entry.type === "FRAME" && /mobile|tablet|pc/.test(entry.name ?? ""),
    );
    expect(frames.map((frame) => frame.name).join(" ")).toContain("mobile");
    expect(frames.map((frame) => frame.name).join(" ")).toContain("tablet");
    expect(frames.map((frame) => frame.name).join(" ")).toContain("pc");
    const pc = frames.find((frame) => frame.name.includes("pc"));
    const pcFill = (pc.fillPaints ?? []).find(
      (paint) => paint.type === "SOLID",
    );
    expect(pcFill.color.r).toBeLessThan(0.15);
    expect(pc.size.y).toBeGreaterThan(1000);

    // Componentes nomeados de verdade; lixo fora.
    const symbols = nodes
      .filter((entry) => entry.type === "SYMBOL")
      .map((entry) => entry.name);
    expect(symbols).toContain("Header");
    expect(symbols).toContain("Footer");
    expect(symbols).toContain("tab=editor");
    expect(
      nodes.some((e) => e.isStateGroup && e.name === "PlaygroundTabs"),
    ).toBe(true);
    expect(
      nodes.some((e) => e.isStateGroup && e.name === "PlaygroundPanels"),
    ).toBe(true);
    expect(symbols.join(" ")).not.toContain("Inicio");
    expect(symbols.join(" ")).not.toContain("RodapeComBloco");
    expect(symbols.join(" ")).not.toContain("MonacoAriaContainer");

    // Conteudo real da arvore capturada (fixture enxuta; bundle
    // real do lab passa de dez mil nos).
    expect(nodes.length).toBeGreaterThan(100);
  });

  test("deteccao nao transforma main nem aria-container em componente", async () => {
    const { detectComponents } = await import("../src/core/components.ts");
    const bundle = realBundle();
    const components = detectComponents(
      bundle.screens.filter((screen) => !screen.state),
    );
    const names = components.map((component) => component.name);
    expect(names.join(" ")).not.toContain("Inicio");
    expect(names).toContain("Header");
    expect(names).toContain("Footer");
  });
});
