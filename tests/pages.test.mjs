import { describe, expect, test } from "bun:test";
import { planApi, siteFixture } from "./helpers/contract.mjs";

const { planGeneration, validateGenerationPlan } = await planApi();

describe("pagina unica por ultimo, 3 frames nela", () => {
  test("ordem de geracao: detect, variaveis, componentes, interacoes, pagina", () => {
    const plan = planGeneration()(siteFixture());
    expect(plan.order).toEqual([
      "detect",
      "variables",
      "components",
      "interactions",
      "page",
    ]);
  });

  test("uma pagina so, com frames mobile, tablet e pc nela", () => {
    const plan = planGeneration()(siteFixture());
    expect(plan.pages).toBeUndefined();
    expect(plan.page.name).toBeTruthy();
    expect(plan.page.frames.map((frame) => frame.breakpoint)).toEqual([
      "mobile",
      "tablet",
      "pc",
    ]);
  });

  test("frame monta instancias, nao copias do Playground", () => {
    const plan = planGeneration()(siteFixture());
    for (const frame of plan.page.frames) {
      expect(frame.instances).toContainEqual(
        expect.objectContaining({ component: "PlaygroundTabs" }),
      );
    }
  });

  test.each(["theme", "locale", "state"])(
    "negativo: frame gerado por %s reprova",
    (axis) => {
      const plan = planGeneration()(siteFixture());
      plan.page.frames.push({ breakpoint: "pc", axis, instances: [] });
      const verdict = validateGenerationPlan()(plan);
      expect(verdict.ok).toBe(false);
      expect(verdict.failures.map((f) => f.gate)).toContain(
        "page.single-frames",
      );
    },
  );

  test("negativo: segunda pagina no plano reprova", () => {
    const plan = planGeneration()(siteFixture());
    plan.pages = [{ breakpoint: "pc", instances: [] }];
    const verdict = validateGenerationPlan()(plan);
    expect(verdict.ok).toBe(false);
    expect(verdict.failures.map((f) => f.gate)).toContain("page.single");
  });

  test("regressao bad: 35 telas por combinacao reprova", () => {
    const plan = planGeneration()(siteFixture());
    plan.page.frames = Array.from({ length: 35 }, (_, i) => ({
      breakpoint: ["mobile", "tablet", "pc"][i % 3],
      instances: [],
    }));
    expect(validateGenerationPlan()(plan).ok).toBe(false);
  });

  test("regressao happy: mesma pagina troca tema, idioma e aba sem pagina nova", () => {
    const plan = planGeneration()(siteFixture());
    expect(plan.page.frames.length).toBe(3);
    expect(plan.interactions.length).toBeGreaterThanOrEqual(3);
  });
});
