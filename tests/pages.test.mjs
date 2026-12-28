import { describe, expect, test } from "bun:test";
import { planApi, siteFixture } from "./helpers/contract.mjs";

const { planGeneration, validateGenerationPlan } = await planApi();

describe("paginas por ultimo, so 3", () => {
  test("ordem de geracao: detect, variaveis, componentes, interacoes, paginas", () => {
    const plan = planGeneration()(siteFixture());
    expect(plan.order).toEqual([
      "detect",
      "variables",
      "components",
      "interactions",
      "pages",
    ]);
  });

  test("so 3 paginas por rota: mobile, tablet, pc", () => {
    const plan = planGeneration()(siteFixture());
    expect(plan.pages.map((p) => p.breakpoint)).toEqual([
      "mobile",
      "tablet",
      "pc",
    ]);
  });

  test("pagina monta instancias, nao copias do Playground", () => {
    const plan = planGeneration()(siteFixture());
    for (const page of plan.pages) {
      expect(page.instances).toContainEqual(
        expect.objectContaining({ component: "Playground" }),
      );
    }
  });

  test.each(["theme", "locale", "state"])(
    "negativo: pagina gerada por %s reprova",
    (axis) => {
      const plan = planGeneration()(siteFixture());
      plan.pages.push({ breakpoint: "pc", axis, instances: [] });
      const verdict = validateGenerationPlan()(plan);
      expect(verdict.ok).toBe(false);
      expect(verdict.failures.map((f) => f.gate)).toContain(
        "pages.only-breakpoints",
      );
    },
  );

  test("regressao bad: 35 telas por combinacao reprova", () => {
    const plan = planGeneration()(siteFixture());
    plan.pages = Array.from({ length: 35 }, (_, i) => ({
      breakpoint: ["mobile", "tablet", "pc"][i % 3],
      instances: [],
    }));
    expect(validateGenerationPlan()(plan).ok).toBe(false);
  });

  test("regressao happy: mesma pagina troca tema, idioma e aba sem pagina nova", () => {
    const plan = planGeneration()(siteFixture());
    expect(plan.pages.length).toBe(3);
    expect(plan.interactions.length).toBeGreaterThanOrEqual(3);
  });
});
