import { describe, expect, test } from "bun:test";
import { planApi, siteFixture } from "./helpers/contract.mjs";

const { planGeneration, validateGenerationPlan } = await planApi();

describe("comparador e gates com mutacao", () => {
  test("plano fiel passa em todos os gates", () => {
    expect(validateGenerationPlan()(planGeneration()(siteFixture())).ok).toBe(
      true,
    );
  });

  test.each([
    [
      "variable.color",
      (p) => p.nodes.push({ id: "m", name: "m", fills: [{ color: "#f00" }] }),
    ],
    [
      "page.single-frames",
      (p) =>
        p.page.frames.push({ breakpoint: "pc", axis: "theme", instances: [] }),
    ],
    [
      "variant.layer-identity",
      (p) => {
        p.components[0].variants[0].layers = ["renomeada"];
      },
    ],
    [
      "interaction.missing",
      (p) => {
        p.interactions = [];
      },
    ],
    [
      "component.instance",
      (p) => {
        p.page.frames[0].instances = [];
      },
    ],
  ])("mutacao plantada %s e capturada pelo gate certo", (gate, mutate) => {
    const plan = planGeneration()(siteFixture());
    mutate(plan);
    const verdict = validateGenerationPlan()(plan);
    expect(verdict.ok).toBe(false);
    expect(verdict.failures.map((f) => f.gate)).toContain(gate);
  });

  test("negativo: gate nao afrouxa tolerancia pra passar", () => {
    const plan = planGeneration()(siteFixture());
    plan.tolerances = { geometryPx: 999 };
    expect(validateGenerationPlan()(plan).ok).toBe(false);
  });

  test("relatorio de divergencia nomeia no, esperado, obtido e onde corrigir", () => {
    const plan = planGeneration()(siteFixture());
    plan.nodes.push({ id: "m", name: "m/root", fills: [{ color: "#f00" }] });
    const failure = validateGenerationPlan()(plan).failures[0];
    expect(failure.node).toBeTruthy();
    expect(failure.expected).toBeTruthy();
    expect(failure.actual).toBeTruthy();
    expect(failure.fix).toBeTruthy();
  });
});

import { loadContract } from "./helpers/contract.mjs";

const compareApi = await loadContract("../src/compare/compare.ts");

function landmarkGraph(name, nameProvenance) {
  const master = {
    id: "master-1",
    name,
    kind: "component-master",
    tag: name === "Header" ? "header" : "footer",
    component: { name, masterId: null, isMaster: true },
    ...(nameProvenance ? { payload: { nameProvenance } } : {}),
  };
  const instance = {
    id: "instance-1",
    name,
    kind: "instance",
    tag: master.tag,
    component: { name, masterId: "master-1", isMaster: false },
  };
  return { nodes: [master, instance] };
}

describe("gate de nome generico x landmark com proveniencia", () => {
  test.each([
    ["Header", "landmark <header>"],
    ["Footer", "landmark <footer>"],
  ])("%s com proveniencia %s nao e nome generico", (name, provenance) => {
    const graph = landmarkGraph(name, provenance);
    const { findings } = compareApi.compareGraphs(graph, graph);
    expect(findings.filter((f) => f.field === "component.name")).toEqual([]);
    const bundle = {
      screens: [],
      components: [{ id: "c1", name, nameProvenance: provenance }],
    };
    expect(
      compareApi.validate(bundle).filter((e) => e.includes("generico")),
    ).toEqual([]);
  });

  test.each([
    ["Header", undefined],
    ["Footer", undefined],
    ["Header", "landmark <footer>"],
    ["Li", "landmark <header>"],
  ])(
    "negativo: %s com proveniencia %s continua reprovando",
    (name, provenance) => {
      const graph = landmarkGraph(name, provenance);
      const { findings } = compareApi.compareGraphs(graph, graph);
      expect(findings.some((f) => f.field === "component.name")).toBe(true);
      const bundle = {
        screens: [],
        components: [
          {
            id: "c1",
            name,
            ...(provenance ? { nameProvenance: provenance } : {}),
          },
        ],
      };
      expect(
        compareApi.validate(bundle).some((e) => e.includes("generico")),
      ).toBe(true);
    },
  );
});

describe("equivalencia entre stacks por variante", () => {
  const screen = (state, themeName, footerY) => ({
    route: "/",
    size: { name: "wide", width: 1440, height: 900 },
    themeName,
    language: "pt-BR",
    state,
    root: {
      tag: "body",
      rect: { x: 0, y: 0, width: 1440, height: footerY + 100 },
      children: [
        {
          tag: "footer",
          classes: ["rodape"],
          text: "rodape",
          rect: { x: 0, y: footerY, width: 1440, height: 100 },
          children: [],
        },
      ],
    },
  });
  test("estado/tema diferentes nao casam entre si", () => {
    // Mesmo rodape em alturas diferentes por estado (painel mais
    // alto empurra o rodape): equivalencia e por variante, entao
    // grafo casa com grafo e editor com editor, sem falha de y.
    const bundle = {
      screens: [
        screen("playground-editor", "dark", 1000),
        screen("playground-grafo", "dark", 1600),
        screen("playground-editor", "light", 1000),
        screen("playground-grafo", "light", 1600),
      ],
    };
    // Ordem de captura invertida na outra stack: sem variante na
    // chave, o casamento guloso cruza editor com grafo.
    const invertido = { screens: [...bundle.screens].reverse() };
    const report = compareApi.compareStacks(bundle, invertido);
    expect(report.findings.filter((f) => f.severity === "fail")).toEqual([]);
    expect(report.screens.matched).toBe(4);
  });
});

describe("equivalencia: duplicados casam por ordem, nao por proximidade", () => {
  test("deslocamento sistematico maior que o espacamento nao cruza pares", () => {
    // Paradas da trajetoria: 5 spans identicos (mesma classe, sem
    // texto) espacados ~108px; conteudo mais alto numa stack
    // desloca a secao inteira +162px. Parear por proximidade
    // absoluta cruzava web x briefingjs e inventava falha de
    // cor/opacity/x; a ordem no grupo e a identidade do repetido.
    const trilhas = (dy) => ({
      screens: [
        {
          route: "/",
          size: { name: "mobile", width: 390, height: 844 },
          themeName: "light",
          language: "pt-BR",
          root: {
            tag: "body",
            rect: { x: 0, y: 0, width: 390, height: 5000 },
            children: [
              {
                tag: "section",
                classes: ["secao"],
                attributes: { id: "trajetoria" },
                rect: { x: 0, y: 3000 + dy, width: 390, height: 600 },
                children: [45, 0, 0, 68, 92].map((inicio, i) => ({
                  tag: "span",
                  classes: ["parada-trilha"],
                  styles: {
                    color: i === 0 ? "rgb(24, 24, 27)" : "rgb(82, 82, 91)",
                    opacity: i === 0 ? "1" : "0.55",
                  },
                  rect: {
                    x: 33 + (324 * inicio) / 100,
                    y: 3100 + dy + i * 108,
                    width: 324 - (324 * inicio) / 100,
                    height: 6,
                  },
                  children: [],
                })),
              },
            ],
          },
        },
      ],
    });
    const report = compareApi.compareStacks(trilhas(162), trilhas(0));
    const fields = report.findings
      .filter((f) => f.severity === "fail")
      .map((f) => f.field);
    expect(fields).not.toContain("style.color");
    expect(fields).not.toContain("style.opacity");
    expect(fields).not.toContain("rect.x");
    expect(fields).not.toContain("rect.width");
    // O deslocamento real continua reprovando em rect.y.
    expect(fields).toContain("rect.y");
  });
});

describe("substituição nomeada de painel no comparador estrutural", () => {
  test("texto inicializado diverge da casca: limitação nomeada, sem nome reprova", async () => {
    const { loadContract } = await import("./helpers/contract.mjs");
    const { buildFigNodeMap } = await loadContract("../src/emit/fig-nodes.ts");
    const figNode = (guid, type, name, parentGuid, extra = {}) => ({
      guid,
      type,
      name,
      parentGuid,
      position: "!",
      width: 100,
      height: 20,
      x: 0,
      y: 0,
      visible: true,
      clipsContent: false,
      stackMode: null,
      text: null,
      fontFamily: null,
      fontStyle: null,
      runFontFamilies: [],
      runFonts: [],
      fontSize: null,
      lineHeightPx: null,
      letterSpacingPx: null,
      fillGeometry: [],
      strokeGeometry: [],
      raw: {},
      ...extra,
    });
    const nodes = [
      figNode("1:1", "CANVAS", "briefingjs", null),
      figNode("1:2", "FRAME", "Playground", "1:1", {
        raw: { isStateGroup: true },
      }),
      figNode("1:3", "SYMBOL", "tab=grafo", "1:2"),
      figNode("1:4", "FRAME", "div.tab-painel.pg-janela", "1:3"),
      figNode("1:5", "TEXT", "span#grafo-meta.pg-meta", "1:4", {
        text: "934 nós · 999 ligações · dados reais",
      }),
    ];
    const captureNode = (tag, extra = {}) => ({
      tag,
      classes: [],
      styles: {},
      children: [],
      rect: { x: 0, y: 0, width: 100, height: 20 },
      ...extra,
    });
    const reference = {
      components: [
        {
          id: "component:playground",
          name: "Playground",
          model: captureNode("section", {
            id: "playground",
            classes: ["playground"],
            children: [
              captureNode("div", {
                classes: ["tab-painel", "pg-janela"],
                attributes: { "data-painel": "grafo" },
                children: [
                  captureNode("span", {
                    id: "grafo-meta",
                    classes: ["pg-meta"],
                    text: "dados reais dos repos",
                  }),
                ],
              }),
            ],
          }),
        },
      ],
    };
    const named = buildFigNodeMap(nodes, {}, reference, undefined, {
      substitutedPanels: ["grafo"],
    });
    const textFinding = named.findings.find((f) => f.field === "fig.text");
    expect(textFinding?.severity).toBe("limitation");
    expect(textFinding?.message).toContain("substitu");
    // Emissao real: so a variante inicial (tab=editor) e conferida
    // contra o modelo, e ela contem TODOS os paineis (ocultos
    // exceto o dela). O painel substituido do grafo mora dentro
    // do clone tab=editor — vetar pela variante fazia os 9
    // texto/nome do lab html reprovarem mesmo nomeados. A
    // identidade e o painel nomeado (data-painel), nao a variante
    // que contem o clone conferido.
    const editorVariant = nodes.map((node) =>
      node.name === "tab=grafo" ? { ...node, name: "tab=editor" } : node,
    );
    const inEditor = buildFigNodeMap(editorVariant, {}, reference, undefined, {
      substitutedPanels: ["grafo"],
    });
    expect(
      inEditor.findings.find((f) => f.field === "fig.text")?.severity,
    ).toBe("limitation");
    const unnamed = buildFigNodeMap(nodes, {}, reference);
    expect(unnamed.findings.find((f) => f.field === "fig.text")?.severity).toBe(
      "fail",
    );
    // Aba nomeada errada nao e passe livre: substituido foi o
    // editor, divergencia no painel do grafo reprova.
    const wrongTab = buildFigNodeMap(nodes, {}, reference, undefined, {
      substitutedPanels: ["editor"],
    });
    expect(
      wrongTab.findings.find((f) => f.field === "fig.text")?.severity,
    ).toBe("fail");
  });
});

describe("delta intencional tipado de altura uniforme no comparador", () => {
  // Cascata real do GHA (lab html, wide): variante uniforme faz a
  // instancia Playground 828 -> 1060 (+232), empurra Contato e
  // descendentes +232 e estica main/body/frame +232. O comparador
  // cobrava o reference puro e reprovava a cascata inteira
  // (74 tanstack / 77 html). Delta tipado declarado pela emissao
  // (como substitutedPanels) muda o expected SO na cascata
  // estrutural: instancia e ancestrais ganham altura, irmaos
  // abaixo e descendentes ganham y. Delta errado, ausente ou de
  // outro breakpoint reprova igual — gate nao afrouxa.
  const figNode = (guid, type, name, parentGuid, extra = {}) => ({
    guid,
    type,
    name,
    parentGuid,
    position: "!",
    width: 100,
    height: 20,
    x: 0,
    y: 0,
    visible: true,
    clipsContent: false,
    stackMode: null,
    text: null,
    fontFamily: null,
    fontStyle: null,
    runFontFamilies: [],
    runFonts: [],
    fontSize: null,
    lineHeightPx: null,
    letterSpacingPx: null,
    fillGeometry: [],
    strokeGeometry: [],
    raw: {},
    ...extra,
  });
  const captureNode = (tag, extra = {}) => ({
    tag,
    classes: [],
    styles: {},
    children: [],
    ...extra,
  });
  const reference = {
    screens: [
      {
        route: "/",
        size: { name: "wide·dark·pt-BR", width: 1440, height: 900 },
        root: captureNode("body", {
          classes: ["underline-links"],
          rect: { x: 0, y: 0, width: 1440, height: 5407 },
          children: [
            captureNode("main", {
              id: "inicio",
              rect: { x: 0, y: 0, width: 1440, height: 5263 },
              children: [
                captureNode("section", {
                  classes: ["hero"],
                  rect: { x: 0, y: 0, width: 1440, height: 1000 },
                }),
                captureNode("section", {
                  id: "playground",
                  classes: ["playground"],
                  component: { name: "Playground" },
                  rect: { x: 32, y: 1000, width: 1376, height: 828 },
                }),
                captureNode("section", {
                  classes: ["contato"],
                  rect: { x: 0, y: 4464, width: 1440, height: 600 },
                  children: [
                    captureNode("p", {
                      classes: ["eyebrow"],
                      text: "contato",
                      rect: { x: 32, y: 4526, width: 100, height: 20 },
                    }),
                  ],
                }),
              ],
            }),
            captureNode("footer", {
              classes: ["rodape"],
              rect: { x: 0, y: 5263, width: 1440, height: 144 },
            }),
          ],
        }),
      },
    ],
  };
  const figTree = (heroShift = 0) => [
    figNode("1:1", "CANVAS", "briefingjs", null),
    figNode("1:2", "FRAME", "/ pc", "1:1", { width: 1440, height: 5639 }),
    figNode("1:3", "FRAME", "body.underline-links", "1:2", {
      width: 1440,
      height: 5639,
    }),
    figNode("1:4", "FRAME", "main#inicio", "1:3", {
      width: 1440,
      height: 5495,
    }),
    figNode("1:5", "FRAME", "section.hero", "1:4", {
      position: "!",
      width: 1440,
      height: 1000,
      y: heroShift,
    }),
    figNode("1:6", "INSTANCE", "Playground", "1:4", {
      position: '"',
      x: 32,
      y: 1000,
      width: 1376,
      height: 1060,
    }),
    figNode("1:7", "FRAME", "section.contato", "1:4", {
      position: "#",
      y: 4696,
      width: 1440,
      height: 600,
    }),
    figNode("1:8", "TEXT", "p.eyebrow", "1:7", {
      x: 32,
      y: 62,
      width: 100,
      height: 20,
      text: "contato",
    }),
    figNode("1:9", "FRAME", "footer.rodape", "1:3", {
      position: '"',
      y: 5495,
      width: 1440,
      height: 144,
    }),
  ];
  const geometryFails = (result) =>
    result.findings.filter(
      (f) =>
        f.severity === "fail" &&
        (f.field === "fig.size.height" || f.field === "fig.rect.y"),
    );
  const delta = (deltaPx, breakpoint = "pc") => [
    {
      kind: "uniform-variant-height",
      componentName: "Playground",
      breakpoint,
      deltaPx,
    },
  ];

  test("delta exato: cascata confere contra reference+delta", async () => {
    const { buildFigNodeMap } = await loadContract("../src/emit/fig-nodes.ts");
    const result = buildFigNodeMap(figTree(), {}, reference, undefined, {
      intentionalDeltas: delta(232),
    });
    expect(geometryFails(result)).toEqual([]);
  });

  test("negativo: sem delta, delta errado e breakpoint errado reprovam", async () => {
    const { buildFigNodeMap } = await loadContract("../src/emit/fig-nodes.ts");
    for (const opts of [
      {},
      { intentionalDeltas: delta(100) },
      { intentionalDeltas: delta(232, "mobile") },
      {
        intentionalDeltas: [
          {
            kind: "uniform-variant-height",
            componentName: "Outro",
            breakpoint: "pc",
            deltaPx: 232,
          },
        ],
      },
    ]) {
      const result = buildFigNodeMap(figTree(), {}, reference, undefined, opts);
      expect(geometryFails(result).length).toBeGreaterThan(0);
    }
  });

  test("delta composto: instancia do estado confere nome, altura e y exatos", async () => {
    // Composto barra+painel (PlaygroundState) substitui o par na
    // pagina: contra o expected do painel, nome e o do estado,
    // altura ganha barra+gap e y sobe o mesmo tanto. Delta
    // tipado exato confere; sem delta ou com delta errado, a
    // mesma geometria reprova.
    const { buildFigNodeMap } = await loadContract("../src/emit/fig-nodes.ts");
    const tree = figTree().map((node) =>
      node.guid === "1:6"
        ? { ...node, name: "PlaygroundState", y: 929, height: 899 }
        : node.guid === "1:2" || node.guid === "1:3"
          ? { ...node, height: 5407 }
          : node.guid === "1:4"
            ? { ...node, height: 5263 }
            : node.guid === "1:7"
              ? { ...node, y: 4464 }
              : node.guid === "1:9"
                ? { ...node, y: 5263 }
                : node,
    );
    const composed = (deltaPx, yDeltaPx) => [
      {
        kind: "composed-state",
        componentName: "Playground",
        stateName: "PlaygroundState",
        breakpoint: "pc",
        deltaPx,
        yDeltaPx,
      },
    ];
    const ok = buildFigNodeMap(tree, {}, reference, undefined, {
      intentionalDeltas: composed(71, -71),
    });
    expect(
      ok.findings.filter(
        (f) =>
          f.severity === "fail" &&
          ["fig.name", "fig.size.height", "fig.rect.y"].includes(f.field),
      ),
    ).toEqual([]);
    for (const opts of [
      {},
      { intentionalDeltas: composed(10, -71) },
      { intentionalDeltas: composed(71, 0) },
    ]) {
      const result = buildFigNodeMap(tree, {}, reference, undefined, opts);
      expect(
        result.findings.some(
          (f) => f.severity === "fail" && f.field.startsWith("fig."),
        ),
      ).toBe(true);
    }
  });

  test("negativo: no antes do Playground nao ganha o delta", async () => {
    const { buildFigNodeMap } = await loadContract("../src/emit/fig-nodes.ts");
    const result = buildFigNodeMap(figTree(232), {}, reference, undefined, {
      intentionalDeltas: delta(232),
    });
    expect(
      geometryFails(result).some((f) => f.nodeName === "section.hero"),
    ).toBe(true);
  });
});
