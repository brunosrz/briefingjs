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
