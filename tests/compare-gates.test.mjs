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
