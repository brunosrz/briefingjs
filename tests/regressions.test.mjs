import { describe, expect, test } from "bun:test";
import { planApi, siteFixture } from "./helpers/contract.mjs";

// Regressoes: cada teste simula um defeito que ja aconteceu no modelo
// antigo. Happy = comportamento certo no modelo novo. Bad = o defeito
// antigo replantado tem que reprovar.
const { planGeneration, validateGenerationPlan } = await planApi();

describe("regressoes do modelo antigo", () => {
  test("happy: grafo recebe raster do grafo, grafico recebe o do grafico", () => {
    const plan = planGeneration()(
      siteFixture({
        surfaces: [
          { kind: "graph", raster: "graph.png" },
          { kind: "chart", raster: "chart.png" },
        ],
      }),
    );
    expect(plan.surfaces.find((s) => s.kind === "graph").raster).toBe(
      "graph.png",
    );
    expect(plan.surfaces.find((s) => s.kind === "chart").raster).toBe(
      "chart.png",
    );
  });

  test("bad: raster trocado grafo/grafico reprova", () => {
    const plan = planGeneration()(
      siteFixture({
        surfaces: [
          { kind: "graph", raster: "chart.png" },
          { kind: "chart", raster: "graph.png" },
        ],
      }),
    );
    expect(validateGenerationPlan()(plan).ok).toBe(false);
  });

  test("happy: titulo do hero sem linhas sobrepostas", () => {
    const plan = planGeneration()(
      siteFixture({
        nodes: [
          {
            id: "h1",
            name: "hero/title",
            fills: [{ variable: "color/text" }],
            text: {
              stringKey: "hero.title",
              lines: ["Titulo", "em software util"],
              lineHeight: 1.1,
            },
            layout: { mode: "auto", direction: "column" },
          },
        ],
      }),
    );
    expect(validateGenerationPlan()(plan).ok).toBe(true);
  });

  test("bad: texto com linhas sobrepostas reprova", () => {
    const plan = planGeneration()(siteFixture());
    plan.nodes.push({
      id: "h1",
      name: "hero/title",
      fills: [{ variable: "color/text" }],
      text: {
        stringKey: "hero.title",
        lines: ["a", "b"],
        lineHeight: 0.5,
        overlap: true,
      },
    });
    const verdict = validateGenerationPlan()(plan);
    expect(verdict.failures.map((f) => f.gate)).toContain("text.overlap");
  });

  test("bad: menu de labs aberto sobrepondo conteudo reprova", () => {
    const plan = planGeneration()(siteFixture());
    plan.nodes.push({
      id: "menu",
      name: "labs/menu",
      fills: [{ variable: "color/bg" }],
      overlay: { covers: "hero", openByDefault: true },
    });
    expect(validateGenerationPlan()(plan).ok).toBe(false);
  });

  test("bad: mobile com titulo gigante cortado reprova", () => {
    const plan = planGeneration()(siteFixture());
    plan.page.frames[0].overflow = [{ node: "hero/title", clipped: true }];
    const verdict = validateGenerationPlan()(plan);
    expect(verdict.failures.map((f) => f.gate)).toContain("frame.overflow");
  });

  test("happy: terminal e editor sao variantes, nao paginas nem frames", () => {
    const plan = planGeneration()(siteFixture());
    expect(plan.page.frames.length).toBe(3);
    const playground = plan.components.find((c) => c.name === "PlaygroundTabs");
    expect(playground.variants.map((v) => v.name)).toEqual(
      expect.arrayContaining(["editor", "terminal"]),
    );
  });

  test("bad: handlers achatando subarvore estruturada em texto reprova", () => {
    const plan = planGeneration()(
      siteFixture({
        nodes: [
          {
            id: "card",
            name: "card/root",
            fills: [{ variable: "color/bg" }],
            flattenedFrom: ["img", "a", "h2"],
            text: { value: "meta" },
          },
        ],
      }),
    );
    const verdict = validateGenerationPlan()(plan);
    expect(verdict.failures.map((f) => f.gate)).toContain("node.flattened");
  });
});
