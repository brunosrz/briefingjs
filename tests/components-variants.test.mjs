import { describe, expect, test } from "bun:test";
import { planApi, playgroundTabs, siteFixture } from "./helpers/contract.mjs";

const { planGeneration, validateGenerationPlan } = await planApi();

describe("componentes e variantes primeiro", () => {
  test("Playground e um componente com variante por aba", () => {
    const plan = planGeneration()(siteFixture());
    const playground = plan.components.find((c) => c.name === "Playground");
    expect(playground.variants.map((v) => v.name)).toEqual(playgroundTabs);
    expect(playground.properties).toContainEqual(
      expect.objectContaining({ name: "tab", type: "variant" }),
    );
  });

  test("variante so onde muda estrutura: tema/idioma/breakpoint nao viram variante", () => {
    const plan = planGeneration()(siteFixture());
    for (const component of plan.components) {
      for (const variant of component.variants) {
        expect(variant.name).not.toMatch(
          /light|dark|pt-BR|en|mobile|tablet|pc/,
        );
      }
    }
  });

  test("identidade estavel de camada entre variantes do Playground", () => {
    const plan = planGeneration()(siteFixture());
    const playground = plan.components.find((c) => c.name === "Playground");
    const layerSets = playground.variants.map((v) => v.layers.join("|"));
    expect(new Set(layerSets).size).toBe(1);
  });

  test.each(["monaco", "xterm"])(
    "%s pesado e componente aninhado, instanciado na variante, nao duplicado",
    (kind) => {
      const plan = planGeneration()(siteFixture());
      const nested = plan.components.find((c) => c.kind === kind);
      expect(nested).toBeTruthy();
      expect(nested.nested).toBe(true);
    },
  );

  test("negativo: camada renomeada numa variante reprova identidade", () => {
    const fixture = siteFixture();
    fixture.components[0].variants[1].layers = [
      "playground/root",
      "playground/tabs",
      "playground/painel-renomeado",
    ];
    const verdict = validateGenerationPlan()(planGeneration()(fixture));
    expect(verdict.ok).toBe(false);
    expect(verdict.failures.map((f) => f.gate)).toContain(
      "variant.layer-identity",
    );
  });

  test("negativo: componente sem variante default reprova", () => {
    const fixture = siteFixture({
      components: [{ name: "Orfao", variants: [] }],
    });
    expect(validateGenerationPlan()(planGeneration()(fixture)).ok).toBe(false);
  });

  test("regressao bad: nome generico Li/Div nao e identidade de componente", () => {
    const fixture = siteFixture({
      components: [
        { name: "Div", variants: [{ name: "default", layers: ["div"] }] },
      ],
    });
    const verdict = validateGenerationPlan()(planGeneration()(fixture));
    expect(verdict.failures.map((f) => f.gate)).toContain("component.name");
  });
});
