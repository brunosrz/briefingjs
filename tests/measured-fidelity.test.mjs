// Fidelidade medida (Bruno, 2026-12-28; metodo BuilderIO figma-html
// MIT estudado em repos/builderio, lib no commit 7fece25):
// captura grava rect+computed completo e emissao usa o medido sem
// reinterpretar. Defeitos da prova real: titulo hero menor branco
// solido vs gradiente+glow, orbes solidos, terminal reto/opaco,
// larguras 420/768/1366.
import { describe, expect, test } from "bun:test";

function node(tag, extra = {}) {
  return { tag, classes: [], styles: {}, children: [], ...extra };
}
const rect = (x, y, width, height) => ({ x, y, width, height });

function bundle() {
  const hero = node("h1", {
    classes: ["hero-title"],
    text: "Transformo ideias\ncomplexas em\nsoftware útil.",
    // Caixa real do h1 no lab: max-width 800px (geral.css .hero h1).
    rect: rect(137, 175, 800, 345),
    styles: {
      display: "block",
      color: "rgba(0, 0, 0, 0)",
      "background-image":
        "linear-gradient(180deg, rgb(250, 250, 250) 0%, rgb(161, 161, 170) 100%)",
      "background-clip": "text",
      "-webkit-background-clip": "text",
      "-webkit-text-fill-color": "rgba(0, 0, 0, 0)",
      "text-shadow": "rgba(51, 153, 255, 0.45) 0px 0px 60px",
      "font-family": "Inter, sans-serif",
      "font-size": "83.326px",
      "font-weight": "600",
      "line-height": "86.2424px",
      "letter-spacing": "-6.24945px",
    },
  });
  const orb = node("div", {
    classes: ["orb"],
    rect: rect(900, 100, 420, 420),
    styles: {
      display: "block",
      "background-image":
        "radial-gradient(circle, rgba(51, 153, 255, 0.35) 0%, rgba(51, 153, 255, 0) 70%)",
      "border-radius": "50%",
      filter: "blur(60px)",
      opacity: "0.8",
    },
  });
  const terminal = node("div", {
    classes: ["hero-terminal"],
    rect: rect(764, 338, 427, 221),
    styles: {
      display: "block",
      "background-color": "rgba(20, 20, 23, 0.92)",
      color: "rgb(250, 250, 250)",
      transform: "matrix(0.999391, -0.0348995, 0.0348995, 0.999391, 0, 0)",
      "box-shadow": "rgba(51, 153, 255, 0.08) 0px 0px 55px 0px",
    },
    children: [
      node("p", {
        text: "$ whoami",
        rect: rect(790, 380, 200, 20),
        styles: { color: "rgb(250, 250, 250)", "font-size": "13px" },
      }),
    ],
  });
  const root = node("body", {
    rect: rect(0, 0, 1440, 1200),
    styles: { display: "block", "background-color": "rgb(17, 17, 19)" },
    children: [hero, orb, terminal],
  });
  return {
    version: 1,
    generatedAt: "2026-12-28T00:00:00.000Z",
    captureMode: "browser",
    project: { folder: "labs/html", name: "html", framework: "html" },
    theme: { light: {}, dark: {}, libraryVars: [] },
    components: [],
    library: [],
    screens: [
      {
        route: "/",
        title: "Bruno Soares",
        size: { name: "wide·dark·pt-BR", width: 1440, height: 900 },
        themeName: "dark",
        language: "pt-BR",
        root,
      },
    ],
    analysis: { meta: {}, resources: [], css: {} },
    warnings: [],
  };
}

describe("fidelidade medida", () => {
  test("captura grava clip de texto, fill transparente, glow e origem", async () => {
    const { CSS_PROPERTIES } = await import("../src/core/css.ts");
    for (const prop of [
      "background-clip",
      "-webkit-background-clip",
      "-webkit-text-fill-color",
      "text-shadow",
      "transform-origin",
    ])
      expect(CSS_PROPERTIES).toContain(prop);
  });

  test("larguras padrao 390/834/1440", async () => {
    const { DEFAULT_BREAKPOINTS } = await import("../src/core/contracts.ts");
    expect(DEFAULT_BREAKPOINTS.map((frame) => frame.width)).toEqual([
      390, 834, 1440,
    ]);
  });

  test("titulo hero gradiente no tamanho medido com glow", async () => {
    const { bundleToMessage } = await import("../src/emit/fig-bundle.ts");
    const nodes = bundleToMessage(bundle()).nodeChanges;
    const hero = nodes.find(
      (entry) =>
        entry.type === "TEXT" &&
        (entry.textData?.characters ?? "").includes("Transformo"),
    );
    expect(hero).toBeDefined();
    // Medido manda: sem encolher fonte por estimativa de glifo.
    expect(hero.fontSize).toBeCloseTo(83.326, 2);
    const paints = hero.fillPaints ?? [];
    expect(paints.some((paint) => paint.type === "GRADIENT_LINEAR")).toBe(true);
    const glow = (hero.effects ?? []).find(
      (effect) => effect.type === "DROP_SHADOW",
    );
    expect(glow?.radius).toBe(60);
    expect(glow?.color.b).toBeGreaterThan(0.9);
  });

  test("orbe radial translucido com blur, nao circulo solido", async () => {
    const { bundleToMessage } = await import("../src/emit/fig-bundle.ts");
    const nodes = bundleToMessage(bundle()).nodeChanges;
    const orb = nodes.find((entry) => entry.name?.includes("orb"));
    expect(orb).toBeDefined();
    expect(
      (orb.fillPaints ?? []).some((paint) => paint.type === "GRADIENT_RADIAL"),
    ).toBe(true);
    expect(
      (orb.effects ?? []).some(
        (effect) => effect.type === "FOREGROUND_BLUR" && effect.radius === 60,
      ),
    ).toBe(true);
    expect(orb.opacity).toBeCloseTo(0.8, 5);
  });

  test("terminal inclinado e translucido pelo medido", async () => {
    const { bundleToMessage } = await import("../src/emit/fig-bundle.ts");
    const nodes = bundleToMessage(bundle()).nodeChanges;
    const terminal = nodes.find((entry) =>
      entry.name?.includes("hero-terminal"),
    );
    expect(terminal).toBeDefined();
    expect(Math.abs(terminal.transform.m10)).toBeGreaterThan(0.03);
    const paint = (terminal.fillPaints ?? []).find(
      (entry) => entry.type === "SOLID",
    );
    expect(paint.opacity).toBeCloseTo(0.92, 2);
  });
});

describe("hero real medido (bundle wide dark)", () => {
  function realBundle() {
    const b = bundle();
    const root = b.screens[0].root;
    root.children = [
      node("::before", {
        rect: rect(0, 73, 1440, 800),
        styles: {
          display: "block",
          "background-color": "rgba(0, 0, 0, 0)",
          "background-image":
            "radial-gradient(at 76% 7%, rgba(51, 153, 255, 0.14), rgba(0, 0, 0, 0) 480px), radial-gradient(at 6% 35%, rgba(51, 153, 255, 0.07), rgba(0, 0, 0, 0) 544px)",
        },
      }),
      node("h1", {
        text: "Transformo\nideias\ncomplexas em\nsoftware útil.",
        rect: rect(174, 182.546875, 556.5, 363.625),
        styles: {
          display: "block",
          color: "rgb(250, 250, 250)",
          "font-family": "Inter, ui-sans-serif, system-ui, sans-serif",
          "font-size": "87.84px",
          "font-weight": "600",
          "line-height": "90.9144px",
          "letter-spacing": "-6.588px",
        },
      }),
      node("a", {
        classes: ["nav-contato"],
        text: "Contato ↗",
        rect: rect(811.109375, 17, 94.828125, 38),
        styles: {
          display: "flex",
          color: "rgb(255, 255, 255)",
          "background-color": "rgb(51, 153, 255)",
          "font-family": "Inter, sans-serif",
          "font-size": "12.32px",
          "font-weight": "500",
          "line-height": "19.712px",
          "white-space": "nowrap",
          padding: "0px 13.6px",
        },
      }),
    ];
    return b;
  }

  test("titulo real nao encolhe: caixa medida manda sobre estimativa", async () => {
    const { bundleToMessage } = await import("../src/emit/fig-bundle.ts");
    const nodes = bundleToMessage(realBundle()).nodeChanges;
    const hero = nodes.find(
      (e) =>
        e.type === "TEXT" &&
        (e.textData?.characters ?? "").includes("Transformo"),
    );
    expect(hero.fontSize).toBeCloseTo(87.84, 2);
  });

  test("glow ::before: duas camadas radiais no centro/raio medidos", async () => {
    const { bundleToMessage } = await import("../src/emit/fig-bundle.ts");
    const nodes = bundleToMessage(realBundle()).nodeChanges;
    const glow = nodes.find((e) => (e.name ?? "").includes("::before"));
    const radials = (glow.fillPaints ?? []).filter(
      (p) => p.type === "GRADIENT_RADIAL",
    );
    expect(radials.length).toBe(2);
    // Centro 76%/7% e raio 480px numa caixa 1440x800: transform
    // nao pode ser identidade (centro da caixa, raio da caixa).
    const t = radials[0].transform;
    expect(Math.abs(t.m00 - 1) + Math.abs(t.m11 - 1)).toBeGreaterThan(0.1);
    // Raio 480px em caixa 1440: m00 = 2*480/1440, centro 76%.
    expect(t.m00).toBeCloseTo((2 * 480) / 1440, 3);
    expect(t.m02 + t.m00 / 2).toBeCloseTo(0.76, 3);
    expect(t.m12 + t.m11 / 2).toBeCloseTo(0.07, 3);
    expect(radials[0].stops[0].color.a).toBeCloseTo(0.14, 2);
  });

  test("CTA header nowrap nao quebra nem encolhe", async () => {
    const { bundleToMessage } = await import("../src/emit/fig-bundle.ts");
    const nodes = bundleToMessage(realBundle()).nodeChanges;
    const cta = nodes.find(
      (e) =>
        e.type === "TEXT" && (e.textData?.characters ?? "").includes("Contato"),
    );
    expect(cta.fontSize).toBeCloseTo(12.32, 2);
    expect(cta.textData.characters).not.toContain("\n");
  });
});

describe("rotulo e estimativa (matriz hero real)", () => {
  test("semi bold nao vira bold na estimativa", async () => {
    const { estimateTextWidthPx } = await import("../src/emit/fig-nodes.ts");
    const semi = estimateTextWidthPx(
      "software útil.",
      87.84,
      -6.588,
      "Inter",
      "Semi Bold",
    );
    const bold = estimateTextWidthPx(
      "software útil.",
      87.84,
      -6.588,
      "Inter",
      "Bold",
    );
    expect(semi).toBeLessThan(bold);
    // Medido no Chromium: 475,1px. Estimativa nao pode inflar >10%.
    expect(semi).toBeLessThan(475.1 * 1.1);
  });

  test("rotulo de uma linha nao encolhe: auto-width absorve metrica", async () => {
    const { bundleToMessage } = await import("../src/emit/fig-bundle.ts");
    const b = bundle();
    b.screens[0].root.children = [
      node("a", {
        text: "Trajetória",
        rect: rect(648.46875, 17, 79, 38),
        styles: {
          display: "flex",
          color: "rgb(161, 161, 170)",
          "font-family": "Inter, sans-serif",
          "font-size": "12.32px",
          "font-weight": "500",
          "line-height": "19.712px",
          padding: "0px 11.2px",
        },
      }),
    ];
    const nodes = bundleToMessage(b).nodeChanges;
    const label = nodes.find(
      (e) =>
        e.type === "TEXT" &&
        (e.textData?.characters ?? "").includes("Trajetória"),
    );
    expect(label.fontSize).toBeCloseTo(12.32, 2);
  });
});
