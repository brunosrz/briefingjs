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
