import { describe, expect, test } from "bun:test";
import { planApi, siteFixture } from "./helpers/contract.mjs";

const { planGeneration, validateGenerationPlan } = await planApi();

describe("idioma dentro da pagina com auto-layout", () => {
  test("texto referencia chave de string, nao texto fixo por idioma", () => {
    const plan = planGeneration()(siteFixture());
    const hero = plan.nodes.find((n) => n.id === "hero");
    expect(hero.text.stringKey).toBe("hero.title");
  });

  test("container de texto usa auto-layout que absorve diferenca de tamanho", () => {
    const plan = planGeneration()(siteFixture());
    const hero = plan.nodes.find((n) => n.id === "hero");
    expect(hero.layout.mode).toBe("auto");
  });

  test("negativo: caixa fixa com texto que estoura no outro idioma reprova", () => {
    const fixture = siteFixture({
      nodes: [
        {
          id: "hero",
          name: "hero/root",
          fills: [{ variable: "color/bg" }],
          text: { stringKey: "hero.subtitle" },
          layout: { mode: "fixed", width: 120, height: 20, overflow: "hidden" },
        },
      ],
    });
    const verdict = validateGenerationPlan()(planGeneration()(fixture));
    expect(verdict.ok).toBe(false);
    expect(verdict.failures.map((f) => f.gate)).toContain("locale.overflow");
  });

  test("negativo: string sem traducao num locale reprova nomeando a chave", () => {
    const fixture = siteFixture({
      strings: [{ key: "hero.title", values: { "pt-BR": "Titulo" } }],
    });
    const verdict = validateGenerationPlan()(planGeneration()(fixture));
    expect(verdict.failures.map((f) => f.message).join(" ")).toContain(
      "hero.title",
    );
  });

  test("regressao bad: altura variavel da secao empurrando a pagina reprova", () => {
    const fixture = siteFixture();
    fixture.components[0].variants[1].height = 900;
    const verdict = validateGenerationPlan()(planGeneration()(fixture));
    expect(verdict.failures.map((f) => f.gate)).toContain(
      "layout.section-height",
    );
  });
});
