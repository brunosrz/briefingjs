// Gates da issue #4 na área theme/componente/.fig:
// nome semântico (nunca Li/Link/Div/Campo/Svg/H2), theme sem
// contaminação de biblioteca e paints ligados a variável relidos
// do .fig emitido. Roda com bun test (imports TS diretos).
import { describe, expect, test } from "bun:test";
import { detectComponents, isGenericName } from "../src/core/components.ts";
import { extractTheme, parseCss } from "../src/core/css.ts";
import { bundleToGraph } from "../src/core/graph.ts";
import { buildTheme } from "../src/core/theme.ts";
import { inspectFigPaints } from "../src/emit/emit.ts";
import { generateFig } from "../src/emit/fig-bundle.ts";
import { readFig } from "../src/emit/fig-file.ts";

const no = (tag, extra = {}) => ({
  tag,
  classes: [],
  styles: {},
  children: [],
  ...extra,
});
const screen = (root) => [
  {
    route: "/",
    title: "t",
    size: { name: "wide", width: 1366, height: 768 },
    root,
  },
];

describe("component semântico", () => {
  test("li repetido sem classe ganha name da seção ancestral, não Li", () => {
    const item = (text) =>
      no("li", {
        children: [no("a", { text, children: [no("span", { text: "→" })] })],
      });
    const root = no("body", {
      children: [
        no("section", {
          id: "projetos",
          children: [
            no("h2", { text: "Projetos" }),
            no("ul", { children: [item("Alpha"), item("Beta")] }),
          ],
        }),
      ],
    });
    const components = detectComponents(screen(root));
    expect(components.length).toBeGreaterThan(0);
    for (const c of components) {
      expect(isGenericName(c.name)).toBe(false);
      expect(c.nameProvenance).toBeTruthy();
    }
    expect(components.some((c) => c.name.startsWith("Projetos"))).toBe(true);
  });

  test("data-component, aria-label e classe semântica mandam no name", () => {
    const card = (title) =>
      no("div", {
        attributes: { "data-component": "CardProduto" },
        children: [no("h3", { text: title }), no("p", { text: "desc" })],
      });
    const link = (text) =>
      no("a", {
        classes: ["nav-link", "flex", "px-4"],
        children: [no("span", { text }), no("svg", { children: [no("path")] })],
      });
    const root = no("body", {
      children: [
        card("Um"),
        card("Dois"),
        no("nav", { children: [link("Início"), link("Sobre")] }),
      ],
    });
    const nomes = detectComponents(screen(root)).map((c) => c.name);
    expect(nomes).toContain("CardProduto");
    expect(nomes.some((n) => n.startsWith("NavLink"))).toBe(true);
    for (const n of nomes) expect(isGenericName(n)).toBe(false);
  });

  test("svg/h2/field repetidos sem marcador caem no fallback descritivo único", () => {
    const field = () =>
      no("label", { children: [no("span", { text: "Nome" }), no("input")] });
    const root = no("body", {
      children: [no("form", { children: [field(), field()] })],
    });
    const components = detectComponents(screen(root));
    for (const c of components) {
      expect(isGenericName(c.name)).toBe(false);
      expect(c.name).not.toBe("Campo");
    }
  });

  test("grafo renomeia component genérico de bundle antigo", () => {
    const model = no("li", {
      children: [
        no("a", { text: "Alpha", children: [no("span", { text: "x" })] }),
      ],
    });
    const bundle = {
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
      theme: { light: { "--bg": "#fff" }, dark: { "--bg": "#000" } },
      components: [{ id: "component-1", name: "Li", occurrences: 2, model }],
      library: [],
      screens: screen(no("body", { children: [model] })),
      warnings: [],
    };
    const graph = bundleToGraph(bundle);
    const comp = graph.entities.find((e) => e.kind === "component");
    expect(comp.name).not.toBe("Li");
    expect(isGenericName(comp.name)).toBe(false);
    expect(comp.payload.nameProvenance).toBeTruthy();
    expect(comp.payload.nomeOriginalGenerico).toBe("Li");
  });
});

describe("theme sem contaminação", () => {
  test("extractTheme separa @layer theme/properties e --tw-* do project", () => {
    const css = `
      @layer theme { :root, :host { --color-red-500: oklch(0.6 0.2 25); --font-sans: -apple-system, sans-serif; } }
      @layer properties { *, :before { --tw-rotate-x: initial; } }
      :root { --page: #111113; --text: #fafafa; --font-sans: "Inter", sans-serif; }
      html[data-tema="claro"] { --page: #fafafa; --text: #18181b; }
    `;
    const theme = extractTheme(parseCss(css));
    expect(Object.keys(theme.dark).sort()).toEqual([
      "--font-sans",
      "--page",
      "--text",
    ]);
    expect(theme.dark["--font-sans"]).toContain("Inter");
    expect(theme.light["--page"]).toBe("#fafafa");
    expect(theme.libraryVars).toEqual(["--color-red-500", "--tw-rotate-x"]);
    expect(theme.origins["--font-sans"]).toContain(
      "sobrescreve default de library",
    );
  });

  test("buildTheme com library separada passa; dentro do theme reprova", () => {
    const bundle = (theme) => ({
      theme,
      screens: [
        {
          root: no("body", {
            styles: { "background-color": "var(--page)", color: "var(--text)" },
          }),
        },
      ],
    });
    const separado = buildTheme(
      bundle({
        light: { "--page": "#fafafa", "--text": "#18181b" },
        dark: { "--page": "#111113", "--text": "#fafafa" },
        origins: { "--page": ":root sem layer", "--text": ":root sem layer" },
        libraryVars: ["--color-red-500", "--tw-rotate-x"],
      }),
    );
    expect(separado.counts.project).toBe(2);
    expect(separado.counts.library).toBe(0);
    expect(separado.counts.librarySeparated).toBe(2);
    expect(separado.sanity.ok).toBe(true);

    const contaminado = buildTheme(
      bundle({
        light: { "--page": "#fafafa", "--tw-rotate-x": "0" },
        dark: { "--page": "#111113", "--tw-rotate-x": "0" },
      }),
    );
    expect(contaminado.counts.library).toBe(1);
    expect(contaminado.sanity.ok).toBe(false);
  });

  test("count bate com o CSS fonte do lab (13 vars, sem Tailwind)", () => {
    const fonte = `:root{--page:#111113;--surface:#18181b;--text:#fafafa;--blue:#3399ff}
      html[data-tema="claro"]{--page:#fafafa;--surface:#fff;--text:#18181b;--blue:#0070f3}
      @layer theme{:root{--color-zinc-900:#18181b;--font-sans:-apple-system}}`;
    const theme = buildTheme(
      {
        theme: {
          light: { "--page": "#fafafa" },
          dark: { "--page": "#111113" },
        },
        screens: [],
      },
      [{ path: "src/geral.css", css: fonte }],
    );
    expect(theme.counts.declaredProject).toBe(4);
    expect(theme.counts.project).toBe(4);
  });
});

describe("paints ligados a variável no .fig", () => {
  const bundle = {
    version: 1,
    generatedAt: new Date().toISOString(),
    project: {
      folder: ".",
      name: "probe",
      framework: "html",
      packageManager: null,
      devScript: null,
    },
    captureMode: "browser",
    theme: {
      light: { "--page": "#fafafa", "--text": "#18181b", "--line": "#e4e4e7" },
      dark: { "--page": "#111113", "--text": "#fafafa", "--line": "#29292e" },
      defaultMode: "dark",
      origins: { "--page": ":root", "--text": ":root", "--line": ":root" },
      libraryVars: ["--color-red-500"],
    },
    components: [],
    library: [],
    screens: [
      {
        route: "/",
        title: "Probe",
        themeName: "light",
        size: { name: "wide", width: 1366, height: 768 },
        root: no("body", {
          styles: { "background-color": "rgb(250, 250, 250)" },
          rect: { x: 0, y: 0, width: 1366, height: 768 },
          children: [
            no("div", {
              classes: ["card"],
              text: "Ola",
              styles: {
                "background-color": "var(--page)",
                color: "rgb(24, 24, 27)",
                "border-color": "rgb(228, 228, 231)",
                "border-width": "1px",
                "border-style": "solid",
              },
              rect: { x: 40, y: 40, width: 320, height: 200 },
            }),
            no("p", {
              text: "literal sem token",
              styles: { color: "#ff0000" },
              rect: { x: 40, y: 260, width: 320, height: 24 },
            }),
          ],
        }),
      },
    ],
    warnings: [],
  };

  test("relendo o .fig: colorVar aponta pro VARIABLE certo, modes Claro/Escuro", async () => {
    const bytes = generateFig(bundle);
    const paints = await inspectFigPaints(bytes);
    expect(paints.error).toBeNull();
    expect(paints.variables).toBe(3);
    expect(paints.modes).toEqual(["Claro", "Escuro"]);
    // Fundo do frame e do root são literais do tema da tela
    // (tablet claro renderizou preto no Figma real com o fundo
    // ligado em --page, mode Claro e literal claro); texto
    // rgb=--text e borda rgb=--line seguem ligados, e o
    // #ff0000 literal fica sem vínculo.
    expect(paints.boundToVariable).toBeGreaterThanOrEqual(2);
    expect(paints.literal).toBeGreaterThanOrEqual(3);

    const { mensagem } = readFig(bytes, "Message");
    const nodes = mensagem.nodeChanges;
    const variaveis = new Map(
      nodes.filter((n) => n.type === "VARIABLE").map((n) => [n.name, n]),
    );
    expect([...variaveis.keys()].sort()).toEqual(["line", "page", "text"]);
    // Regressões do Figma real (2026-12-26), em duas rodadas:
    // 1) vínculo com dataType/resolvedDataType trocados recusou a
    //    importação ("Internal error during import");
    // 2) key/assetRef de publicação nos nós e no alias fizeram o
    //    arquivo importar SEM variáveis locais — painel "Nenhuma
    //    variável foi criada neste arquivo", frames claro escuros.
    // Variável local é só guid: sem key, sem assetRef, morando na
    // página interna, com coleção e modes que os valores cobrem.
    const colecao = nodes.find((n) => n.type === "VARIABLE_SET");
    const interna = nodes.find((n) => n.name === "Internal Only Canvas");
    expect(interna.type).toBe("CANVAS");
    expect(interna.internalOnly).toBe(true);
    expect(interna.visible).toBe(false);
    expect(colecao.key).toBeUndefined();
    expect(colecao.parentIndex.guid).toEqual(interna.guid);
    const modes = colecao.variableSetModes;
    expect(modes.map((m) => m.name)).toEqual(["Claro", "Escuro"]);
    for (const variavel of variaveis.values()) {
      expect(variavel.key).toBeUndefined();
      expect(variavel.parentIndex.guid).toEqual(interna.guid);
      expect(variavel.variableSetID).toEqual({ guid: colecao.guid });
      expect(variavel.variableDataValues.entries.map((e) => e.modeID)).toEqual(
        modes.map((m) => m.id),
      );
    }
    const aliases = [];
    for (const n of nodes)
      for (const field of ["fillPaints", "strokePaints"])
        for (const paint of n[field] ?? []) {
          if (paint.colorVar) aliases.push(paint.colorVar);
          for (const stop of paint.stopsVar ?? [])
            if (stop.colorVar) aliases.push(stop.colorVar);
        }
    expect(aliases.length).toBeGreaterThanOrEqual(paints.boundToVariable);
    const porGuid = new Map(
      [...variaveis.values()].map((v) => [JSON.stringify(v.guid), v]),
    );
    for (const alias of aliases) {
      expect(alias.dataType).toBe("ALIAS");
      expect(alias.resolvedDataType).toBe("COLOR");
      expect(alias.value.alias.assetRef).toBeUndefined();
      expect(porGuid.get(JSON.stringify(alias.value.alias.guid))).toBeDefined();
    }
    // Frame claro: mode explícito Claro na coleção e fundo
    // literal claro (#fafafa) SEM colorVar — fundo ligado em
    // --page renderizou preto no tablet claro do Figma real
    // mesmo com mode e literal certos.
    const frame = nodes.find((n) => n.type === "FRAME");
    expect(frame.variableModeBySetMap.entries).toEqual([
      { variableSetID: { guid: colecao.guid }, variableModeID: modes[0].id },
    ]);
    expect(frame.fillPaints[0].color.r).toBeCloseTo(250 / 255, 3);
    expect(frame.fillPaints[0].colorVar).toBeUndefined();
    // Valores por mode na variável: page claro #fafafa / escuro #111113.
    const page = nodes.find((n) => n.type === "VARIABLE" && n.name === "page");
    const valores = page.variableDataValues.entries.map(
      (e) => e.variableData.value.colorValue,
    );
    expect(valores[0].r).toBeCloseTo(250 / 255, 3);
    expect(valores[1].r).toBeCloseTo(17 / 255, 3);
  });
});

describe("background do frame no Figma real (flagra do Bruno)", () => {
  // Computed style de verdade: fill/stroke existem em todo HTML
  // (fill preto e stroke-width 1px são padrão), border-color sem
  // borda repete currentColor. Nada disso pode virar paint.
  const bundleTema = (themeName, background, text) => ({
    version: 1,
    generatedAt: new Date().toISOString(),
    project: {
      folder: ".",
      name: "probe",
      framework: "html",
      packageManager: null,
      devScript: null,
    },
    captureMode: "browser",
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
      defaultMode: "dark",
    },
    components: [],
    library: [],
    screens: [
      {
        route: "/",
        title: "Probe",
        themeName,
        size: { name: `wide·${themeName}`, width: 1366, height: 768 },
        root: no("body", {
          styles: {
            "background-color": background,
            color: text,
            fill: "rgb(0, 0, 0)",
            stroke: "none",
            "stroke-width": "1px",
            "border-width": "0px",
            "border-style": "none",
            "border-color": text,
          },
          rect: { x: 0, y: 0, width: 1366, height: 768 },
          children: [
            no("section", {
              classes: ["hero"],
              styles: {
                "background-color": "rgba(0, 0, 0, 0)",
                color: text,
                fill: "rgb(0, 0, 0)",
                "stroke-width": "1px",
                "border-width": "0px",
                "border-style": "none",
              },
              rect: { x: 0, y: 0, width: 1366, height: 800 },
              children: [no("p", { text: "Ola", styles: { color: text } })],
            }),
            no("svg", {
              styles: {
                fill: "rgb(0, 0, 0)",
                stroke: text,
                "stroke-width": "2px",
              },
              rect: { x: 0, y: 820, width: 24, height: 24 },
              children: [
                no("path", {
                  attributes: { d: "M0 0 L24 24" },
                  styles: {
                    fill: "rgb(0, 0, 0)",
                    stroke: text,
                    "stroke-width": "2px",
                  },
                  rect: { x: 0, y: 820, width: 24, height: 24 },
                }),
              ],
            }),
          ],
        }),
      },
    ],
    warnings: [],
  });

  for (const [themeName, background, text, expected] of [
    ["light", "rgb(250, 250, 250)", "rgb(24, 24, 27)", 250 / 255],
    ["dark", "rgb(17, 17, 19)", "rgb(250, 250, 250)", 17 / 255],
  ]) {
    test(`body ${themeName}: background literal do themeName, sem preto fixo nem borda inventada`, () => {
      const { mensagem } = readFig(
        generateFig(bundleTema(themeName, background, text)),
        "Message",
      );
      const nodes = mensagem.nodeChanges;
      const body = nodes.find((n) => n.name === "body");
      const frame = nodes.find(
        (n) => n.type === "FRAME" && n.name.includes(themeName),
      );
      // Fundo visível do tema capturado como literal, sem
      // colorVar: frame+root são a pilha de fundo da tela e o
      // tablet claro renderizou preto no Figma real com esse
      // fundo ligado em --page (mode Claro, literal claro).
      expect(body.fillPaints).toHaveLength(1);
      expect(body.fillPaints[0].color.r).toBeCloseTo(expected, 3);
      expect(body.fillPaints[0].opacity).toBe(1);
      expect(body.fillPaints[0].colorVar).toBeUndefined();
      expect(frame.fillPaints[0].color.r).toBeCloseTo(expected, 3);
      expect(frame.fillPaints[0].colorVar).toBeUndefined();
      expect(body.strokePaints).toEqual([]);
      // Section transparente full-frame: nenhum paint, nunca preto.
      const hero = nodes.find((n) => n.name === "section.hero");
      expect(hero.fillPaints).toEqual([]);
      expect(hero.strokePaints).toEqual([]);
      // Nenhum nó full-frame com fill literal preto opaco.
      for (const n of nodes) {
        if ((n.size?.x ?? 0) < 1366) continue;
        for (const paint of n.fillPaints ?? []) {
          const pretoLiteral =
            paint.type === "SOLID" &&
            !paint.colorVar &&
            paint.color.r === 0 &&
            paint.color.g === 0 &&
            paint.color.b === 0 &&
            paint.opacity === 1;
          expect(pretoLiteral).toBe(false);
        }
      }
      // SVG continua com fill/stroke próprios.
      const svg = nodes.find((n) => n.name === "svg");
      expect(svg.fillPaints).toEqual([]);
      const path = nodes.find((n) => n.name === "path");
      expect(path.strokePaints).toHaveLength(1);
      expect(path.strokeWeight).toBe(2);
    });
  }
});

describe("themeName invertido no Figma real (flagra do Bruno)", () => {
  // Valores reais do lab html: #fafafa é --page no claro e --text
  // no escuro; #18181b é --text no claro e --surface no escuro;
  // card claro #ffffff só existe como --surface claro. Modelo de
  // componente capturado na tela CLARA, tema padrão escuro: emitir
  // o símbolo assumindo o padrão ligava o título em surface
  // (branco no claro, preto no escuro) e deixava o card literal.
  const theme = {
    light: {
      "--page": "#fafafa",
      "--surface": "#ffffff",
      "--text": "#18181b",
      "--muted": "#52525b",
      "--line": "#e4e4e7",
      "--blue": "#0070f3",
    },
    dark: {
      "--page": "#111113",
      "--surface": "#18181b",
      "--text": "#fafafa",
      "--muted": "#a1a1aa",
      "--line": "#29292e",
      "--blue": "#3399ff",
    },
    defaultMode: "dark",
  };
  const modeloClaro = no("section", {
    classes: ["hero"],
    styles: {
      "background-color": "rgba(0, 0, 0, 0)",
      color: "rgb(24, 24, 27)",
    },
    rect: { x: 0, y: 0, width: 1366, height: 600 },
    children: [
      no("h1", {
        text: "Transformo ideias complexas",
        styles: { color: "rgb(24, 24, 27)" },
        rect: { x: 40, y: 40, width: 800, height: 60 },
      }),
      no("article", {
        classes: ["card"],
        styles: {
          "background-color": "rgb(255, 255, 255)",
          color: "rgb(24, 24, 27)",
          "border-color": "rgb(228, 228, 231)",
          "border-width": "1px",
          "border-style": "solid",
        },
        rect: { x: 40, y: 140, width: 320, height: 200 },
        children: [
          no("p", {
            text: "Descricao do card",
            styles: { color: "rgb(82, 82, 91)" },
            rect: { x: 60, y: 160, width: 280, height: 24 },
          }),
          no("input", {
            styles: {
              "background-color": "rgb(250, 250, 250)",
              color: "rgb(24, 24, 27)",
            },
            rect: { x: 60, y: 200, width: 280, height: 40 },
          }),
        ],
      }),
    ],
  });
  const bundle = (component) => ({
    version: 1,
    generatedAt: new Date().toISOString(),
    project: {
      folder: ".",
      name: "probe",
      framework: "html",
      packageManager: null,
      devScript: null,
    },
    captureMode: "browser",
    theme,
    library: [],
    warnings: [],
    components: [component],
    screens: [
      {
        route: "/",
        title: "Probe",
        themeName: "light",
        size: { name: "wide·light", width: 1366, height: 768 },
        root: no("body", {
          styles: {
            "background-color": "rgb(250, 250, 250)",
            color: "rgb(24, 24, 27)",
          },
          rect: { x: 0, y: 0, width: 1366, height: 768 },
          children: [{ ...modeloClaro, component: "component-1" }],
        }),
      },
    ],
  });
  const variavelDe = (nodes, paint) => {
    const guid = paint?.colorVar?.value?.alias?.guid;
    return nodes.find(
      (n) =>
        n.type === "VARIABLE" &&
        JSON.stringify(n.guid) === JSON.stringify(guid),
    )?.name;
  };

  for (const [label, component] of [
    [
      "com modelTheme da captureMode",
      {
        id: "component-1",
        name: "Inicio",
        occurrences: 2,
        modelTheme: "light",
        model: modeloClaro,
      },
    ],
    [
      "bundle antigo sem modelTheme (infere pelas cores)",
      { id: "component-1", name: "Inicio", occurrences: 2, model: modeloClaro },
    ],
  ]) {
    test(`model light ${label}: title em text, card em surface, input em page`, async () => {
      const bytes = generateFig(bundle(component));
      const { mensagem } = readFig(bytes, "Message");
      const nodes = mensagem.nodeChanges;
      const title = nodes.find(
        (n) =>
          n.type === "TEXT" &&
          n.textData?.characters?.includes("Transformo ideias"),
      );
      expect(variavelDe(nodes, title.fillPaints[0])).toBe("text");
      const card = nodes.find((n) => n.name === "article.card");
      expect(variavelDe(nodes, card.fillPaints[0])).toBe("surface");
      expect(variavelDe(nodes, card.strokePaints[0])).toBe("line");
      const description = nodes.find(
        (n) =>
          n.type === "TEXT" &&
          n.textData?.characters?.includes("Descricao do card"),
      );
      expect(variavelDe(nodes, description.fillPaints[0])).toBe("muted");
      const input = nodes.find((n) => n.name === "input");
      expect(variavelDe(nodes, input.fillPaints[0])).toBe("page");
      const paints = await inspectFigPaints(bytes);
      expect(paints.contrastFailures).toEqual([]);
    });
  }

  test("comparador pega text invisivel por mode no .fig decodificado", async () => {
    // Theme quebrado de propósito: --page claro igual ao --text.
    const quebrado = bundle({
      id: "component-1",
      name: "Inicio",
      occurrences: 2,
      modelTheme: "light",
      model: modeloClaro,
    });
    quebrado.theme = {
      ...theme,
      light: { ...theme.light, "--page": "#18181b" },
    };
    const paints = await inspectFigPaints(generateFig(quebrado));
    expect(paints.contrastFailures.length).toBeGreaterThan(0);
    expect(paints.contrastFailures.some((f) => f.mode === "Claro")).toBe(true);
  });
});

describe("text com background proprio (botao primario)", () => {
  test("branco sobre azul nao vira branco sobre branco: frame de background + text filho", async () => {
    const bundle = {
      version: 1,
      generatedAt: new Date().toISOString(),
      project: {
        folder: ".",
        name: "probe",
        framework: "html",
        packageManager: null,
        devScript: null,
      },
      captureMode: "browser",
      theme: {
        light: {
          "--page": "#fafafa",
          "--text": "#18181b",
          "--blue": "#0070f3",
        },
        dark: { "--page": "#111113", "--text": "#fafafa", "--blue": "#3399ff" },
        defaultMode: "dark",
      },
      components: [],
      library: [],
      warnings: [],
      screens: [
        {
          route: "/",
          title: "Probe",
          themeName: "light",
          size: { name: "wide·light", width: 1366, height: 768 },
          root: no("body", {
            styles: {
              "background-color": "rgb(250, 250, 250)",
              color: "rgb(24, 24, 27)",
            },
            rect: { x: 0, y: 0, width: 1366, height: 768 },
            children: [
              no("a", {
                classes: ["btn", "btn-primario"],
                text: "Meu GitHub",
                styles: {
                  color: "rgb(255, 255, 255)",
                  "background-color": "rgb(0, 112, 243)",
                  "border-color": "rgb(0, 112, 243)",
                  "border-width": "1px",
                  "border-style": "solid",
                  "border-radius": "10px",
                  padding: "10px 18px",
                },
                rect: { x: 40, y: 40, width: 160, height: 44 },
              }),
            ],
          }),
        },
      ],
    };
    const bytes = generateFig(bundle);
    const { mensagem } = readFig(bytes, "Message");
    const nodes = mensagem.nodeChanges;
    const text = nodes.find(
      (n) => n.type === "TEXT" && n.textData?.characters === "Meu GitHub",
    );
    const pai = nodes.find(
      (n) => JSON.stringify(n.guid) === JSON.stringify(text.parentIndex.guid),
    );
    expect(pai.type).toBe("FRAME");
    expect(pai.name).toBe("a.btn.btn-primario");
    const blue = nodes.find((n) => n.type === "VARIABLE" && n.name === "blue");
    expect(pai.fillPaints[0].colorVar.value.alias.guid).toEqual(blue.guid);
    const paints = await inspectFigPaints(bytes);
    expect(paints.contrastFailures).toEqual([]);
  });
});
