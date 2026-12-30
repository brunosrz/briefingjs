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
    // fillPaints bottom->top: camada CSS 1 (76%) e a ultima.
    const t = radials.at(-1).transform;
    expect(Math.abs(t.m00 - 1) + Math.abs(t.m11 - 1)).toBeGreaterThan(0.1);
    // Transform inverso (caixa -> gradiente): centro CSS cai em
    // (0.5,0.5) e centro+raio na borda. Raio 480 em 1440: m00=1.5.
    expect(t.m00).toBeCloseTo(1440 / (2 * 480), 3);
    expect((0.5 - t.m02) / t.m00).toBeCloseTo(0.76, 3);
    expect(t.m00 * 0.76 + t.m02).toBeCloseTo(0.5, 3);
    expect((0.5 - t.m12) / t.m11).toBeCloseTo(0.07, 3);
    expect(radials.at(-1).stops[0].color.a).toBeCloseTo(0.14, 2);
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

describe("defeitos reimportacao hero", () => {
  test("glow translucido nao liga token opaco no stop", async () => {
    const { bundleToMessage } = await import("../src/emit/fig-bundle.ts");
    const b = bundle();
    b.theme = {
      light: { "--blue": "#0070f3" },
      dark: { "--blue": "#3399ff" },
      default: "dark",
      libraryVars: [],
    };
    b.screens[0].root.children = [
      node("::before", {
        rect: rect(0, 73, 1440, 800),
        styles: {
          display: "block",
          "background-color": "rgba(0, 0, 0, 0)",
          "background-image":
            "radial-gradient(at 76% 7%, rgba(51, 153, 255, 0.14), rgba(0, 0, 0, 0) 480px)",
        },
      }),
    ];
    const nodes = bundleToMessage(b).nodeChanges;
    const glow = nodes.find((e) => (e.name ?? "").includes("::before"));
    const radial = (glow.fillPaints ?? []).find(
      (p) => p.type === "GRADIENT_RADIAL",
    );
    expect(radial.stops[0].color.a).toBeCloseTo(0.14, 2);
    // colorVar pro token opaco --blue resolvia o stop solido no
    // Figma real: circulo azul marcado sob o terminal. Agora
    // liga variavel derivada token+alfa (blue/14), nunca a opaca.
    const alphaVar = nodes.find(
      (e) => e.type === "VARIABLE" && e.name === "blue/14",
    );
    expect(alphaVar).toBeDefined();
    for (const stop of radial.stopsVar ?? [])
      if (stop.color.a > 0 && stop.color.a < 1)
        expect(stop.colorVar?.value?.alias?.guid).toEqual(alphaVar.guid);
  });

  test("pontinhos terminal: tres centros radiais medidos", async () => {
    const { bundleToMessage } = await import("../src/emit/fig-bundle.ts");
    const b = bundle();
    b.screens[0].root.children = [
      node("span", {
        classes: ["terminal-dots"],
        rect: rect(100, 100, 44, 8),
        styles: {
          display: "block",
          "background-image":
            "radial-gradient(circle at 3.5px 50%, rgb(248, 113, 113) 3.5px, rgba(0, 0, 0, 0) 4px), radial-gradient(circle at 15.5px 50%, rgb(251, 191, 36) 3.5px, rgba(0, 0, 0, 0) 4px), radial-gradient(circle at 27.5px 50%, rgb(74, 222, 128) 3.5px, rgba(0, 0, 0, 0) 4px)",
        },
      }),
    ];
    const nodes = bundleToMessage(b).nodeChanges;
    const dots = nodes.find((e) => (e.name ?? "").includes("terminal-dots"));
    const radials = (dots.fillPaints ?? []).filter(
      (p) => p.type === "GRADIENT_RADIAL",
    );
    expect(radials.length).toBe(3);
    const centers = radials.map(
      (p) => (0.5 - p.transform.m02) / p.transform.m00,
    );
    // Ordem bottom->top: verde (ultima CSS) embaixo, vermelho em cima.
    expect(centers[0]).toBeCloseTo(27.5 / 44, 3);
    expect(centers[1]).toBeCloseTo(15.5 / 44, 3);
    expect(centers[2]).toBeCloseTo(3.5 / 44, 3);
    for (const p of radials)
      expect(p.transform.m12 + p.transform.m11 / 2).toBeCloseTo(0.5, 3);
  });

  test("icone sol lucide: vetor com glifo pintado", async () => {
    const { bundleToMessage } = await import("../src/emit/fig-bundle.ts");
    const b = bundle();
    const shape = (tag, attributes, r) =>
      node(tag, {
        attributes,
        rect: r,
        styles: {
          display: "inline",
          stroke: "rgb(250, 250, 250)",
          "stroke-width": "2px",
          "stroke-linecap": "round",
          "stroke-linejoin": "round",
          "background-color": "rgba(0, 0, 0, 0)",
        },
      });
    b.screens[0].root.children = [
      node("svg", {
        attributes: { viewBox: "0 0 24 24", width: "15", height: "15" },
        rect: rect(100, 100, 15, 15),
        styles: {
          display: "block",
          stroke: "rgb(250, 250, 250)",
          "stroke-width": "2px",
          "background-color": "rgba(0, 0, 0, 0)",
          overflow: "hidden",
        },
        children: [
          shape("circle", { cx: "12", cy: "12", r: "4" }, rect(105, 105, 5, 5)),
          shape(
            "path",
            {
              d: "M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41",
            },
            rect(100.6, 100.6, 12.5, 12.5),
          ),
        ],
      }),
    ];
    const message = bundleToMessage(b);
    const nodes = message.nodeChanges;
    const vectors = nodes.filter((e) => e.type === "VECTOR");
    expect(vectors.length).toBe(2);
    for (const v of vectors) {
      expect(v.visible).not.toBe(false);
      expect((v.fillGeometry ?? []).length).toBeGreaterThan(0);
      // VECTOR real sempre carrega vectorData (a fonte da
      // geometria); fillGeometry e cache derivado. Inline o
      // Figma renderiza o cache (sol visivel no tablet), mas a
      // instancia deriva o conteudo do simbolo da fonte: sem
      // vectorData o sol nascia vazio no pc, com nos identicos
      // aos do tablet. Rede valida: cabecalho contando
      // vertices/segmentos/regioes e normalizedSize = size.
      expect(v.vectorData).toBeDefined();
      expect(v.vectorData.normalizedSize.x).toBeCloseTo(v.size.x, 3);
      expect(v.vectorData.normalizedSize.y).toBeCloseTo(v.size.y, 3);
      const blob = message.blobs[v.vectorData.vectorNetworkBlob];
      const bytes = Uint8Array.from(Object.values(blob.bytes));
      const view = new DataView(bytes.buffer);
      const vertices = view.getUint32(0, true);
      const segments = view.getUint32(4, true);
      const regions = view.getUint32(8, true);
      expect(vertices).toBeGreaterThan(2);
      expect(segments).toBeGreaterThan(2);
      expect(regions).toBeGreaterThan(0);
      let offset = 12 + vertices * 12 + segments * 28;
      for (let r = 0; r < regions; r++) {
        const loops = view.getUint32(offset + 4, true);
        offset += 8;
        for (let l = 0; l < loops; l++) {
          const count = view.getUint32(offset, true);
          offset += 4;
          for (let s = 0; s < count; s++) {
            const index = view.getInt32(offset, true);
            offset += 4;
            expect(Math.abs(index)).toBeLessThan(segments);
          }
        }
      }
      expect(offset).toBe(bytes.length);
      expect(
        (v.fillPaints ?? []).some((p) => p.type === "SOLID" && p.color.r > 0.9),
      ).toBe(true);
      expect(v.size.x).toBeGreaterThan(0);
      expect(v.size.y).toBeGreaterThan(0);
    }
  });

  test("titulo tablet: 3 linhas com margem de glifo", async () => {
    const { bundleToMessage } = await import("../src/emit/fig-bundle.ts");
    const b = bundle();
    const span = (text, color, r) =>
      node("span", {
        text,
        rect: r,
        styles: {
          display: "inline",
          color,
          "font-family": "Inter, sans-serif",
          "font-size": "70.056px",
          "font-weight": "600",
          "line-height": "72.508px",
          "letter-spacing": "-5.2542px",
          "background-color": "rgba(0, 0, 0, 0)",
        },
      });
    b.screens[0].size = { name: "tablet·dark·pt-BR", width: 834, height: 1112 };
    b.screens[0].root.children = [
      node("h1", {
        rect: rect(33, 207, 700, 217.5),
        styles: {
          display: "block",
          color: "rgb(250, 250, 250)",
          "font-family": "Inter, sans-serif",
          "font-size": "70.056px",
          "font-weight": "600",
          "line-height": "72.508px",
          "letter-spacing": "-5.2542px",
        },
        children: [
          span(
            "Transformo ideias\ncomplexas em",
            "rgb(250, 250, 250)",
            rect(33, 195, 525.7, 168.5),
          ),
          span(
            "software\nútil.",
            "rgb(51, 153, 255)",
            rect(33, 267, 699, 168.5),
          ),
        ],
      }),
    ];
    const nodes = bundleToMessage(b).nodeChanges;
    const hero = nodes.find(
      (e) =>
        e.type === "TEXT" &&
        (e.textData?.characters ?? "").includes("Transformo"),
    );
    expect(hero.textData.characters.split("\n").length).toBe(3);
    // Linha do meio estimada em 693px numa caixa de 700: margem
    // de 3% (fonte 68,63) ainda requebrou no Figma real pra 4a
    // linha "util." sobre o paragrafo — a metrica real e >3,1%
    // mais larga que a estimativa. Margem de 8% (alvo 92%).
    expect(hero.fontSize).toBeLessThan(66);
    expect(hero.fontSize).toBeGreaterThan(63);
    // O encolhimento tem que alcancar os runs: characterStyleIDs
    // apontam pra styleOverrideTable e o Figma renderiza o
    // fontSize do override, nao o do no. Override sem encolher
    // (70,06 com no em 65,10) requebrava "util." pra 4a linha
    // sobre o paragrafo mesmo com a margem de 8%.
    const table = hero.textData.styleOverrideTable ?? [];
    expect(table.length).toBeGreaterThan(0);
    for (const entry of table)
      expect(entry.fontSize).toBeCloseTo(hero.fontSize, 3);
  });
});

describe("modelo dark do componente", () => {
  test("simbolo Header nasce escuro: sol com paint claro", async () => {
    const { generateSinglePageFig } = await import("../src/emit/fig-bundle.ts");
    const { readFig } = await import("../src/emit/fig-file.ts");
    const sun = (stroke) =>
      node("svg", {
        attributes: { viewBox: "0 0 24 24" },
        rect: rect(100, 20, 15, 15),
        styles: { display: "block", stroke, "stroke-width": "2px" },
        children: [
          node("circle", {
            attributes: { cx: "12", cy: "12", r: "4" },
            rect: rect(105, 25, 5, 5),
            styles: { stroke, "stroke-width": "2px" },
          }),
        ],
      });
    const header = (stroke, bg) =>
      node("header", {
        classes: ["topo"],
        rect: rect(0, 0, 1440, 73),
        styles: { display: "block", "background-color": bg },
        children: [sun(stroke)],
      });
    const b = bundle();
    b.theme = {
      light: { "--text": "#18181b", "--page": "#fafafa" },
      dark: { "--text": "#fafafa", "--page": "#111113" },
      default: "dark",
      libraryVars: [],
    };
    b.components = [
      {
        id: "header",
        name: "Header",
        occurrences: 3,
        modelTheme: "light",
        model: header("rgb(24, 24, 27)", "rgb(250, 250, 250)"),
      },
    ];
    b.screens = ["mobile", "tablet", "wide"].map((name, i) => ({
      route: "/",
      title: "Bruno",
      size: {
        name: `${name}·dark·pt-BR`,
        width: [390, 834, 1440][i],
        height: 900,
      },
      themeName: "dark",
      language: "pt-BR",
      root: node("body", {
        rect: rect(0, 0, [390, 834, 1440][i], 900),
        styles: { display: "block", "background-color": "rgb(17, 17, 19)" },
        children: [header("rgb(250, 250, 250)", "rgb(17, 17, 19)")],
      }),
    }));
    const { mensagem } = readFig(generateSinglePageFig(b).bytes, "Message");
    const nodes = mensagem.nodeChanges;
    const symbol = nodes.find(
      (e) => e.type === "SYMBOL" && e.name === "Header",
    );
    expect(symbol).toBeDefined();
    const key = (g) => `${g.sessionID}:${g.localID}`;
    const descendants = [];
    const walk = (n) => {
      descendants.push(n);
      for (const c of nodes.filter(
        (x) => x.parentIndex && key(x.parentIndex.guid) === key(n.guid),
      ))
        walk(c);
    };
    walk(symbol);
    const circle = descendants.find((e) => e.name === "circle");
    expect(circle.fillPaints[0].color.r).toBeGreaterThan(0.9);
    // Pagina unica clicavel: ancora explicita de mode vence a
    // action set-variable-mode, entao nenhum no ancora. O sol
    // nao some porque Escuro e o primeiro mode da colecao Theme
    // (inicial no Auto, site abre escuro) e o modelo do simbolo
    // nasce da tela escura com paint claro.
    for (const entry of descendants) {
      expect(entry.variableModeBySetMap).toBeUndefined();
    }
    const theme = nodes.find(
      (e) => e.type === "VARIABLE_SET" && e.name === "Theme",
    );
    expect(theme.variableSetModes.map((mode) => mode.name)).toEqual([
      "Escuro",
      "Claro",
    ]);
  });
});
