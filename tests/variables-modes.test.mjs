import { describe, expect, test } from "bun:test";
import { planApi, siteFixture } from "./helpers/contract.mjs";

const { planGeneration, validateGenerationPlan } = await planApi();

describe("variaveis e modes: paleta ligada em todo no", () => {
  test("paleta vira colecao de variaveis com modes light/dark", () => {
    const plan = planGeneration()(siteFixture());
    const collection = plan.variables.find((c) => c.name === "palette");
    expect(collection.modes).toEqual(["light", "dark"]);
    expect(collection.variables.map((v) => v.name)).toContain("color/bg");
    expect(collection.variables[0].values).toEqual({
      light: "#ffffff",
      dark: "#101418",
    });
  });

  test("strings de idioma viram variavel de texto com mode por locale", () => {
    const plan = planGeneration()(siteFixture());
    const collection = plan.variables.find((c) => c.name === "locale");
    expect(collection.modes).toEqual(["pt-BR", "en"]);
    expect(collection.variables.map((v) => v.name)).toContain("hero.title");
  });

  test("todo paint de no referencia variavel, sem cor literal solta", () => {
    const plan = planGeneration()(siteFixture());
    for (const node of plan.nodes) {
      for (const fill of node.fills ?? []) {
        expect(fill.variable).toBeTruthy();
        expect(fill.color).toBeUndefined();
      }
    }
  });

  test("negativo: cor literal fora de variavel reprova no gate", () => {
    const plan = planGeneration()(
      siteFixture({
        nodes: [{ id: "x", name: "x/root", fills: [{ color: "#ff0000" }] }],
      }),
    );
    const verdict = validateGenerationPlan()(plan);
    expect(verdict.ok).toBe(false);
    expect(verdict.failures.map((f) => f.gate)).toContain("variable.color");
  });

  test("negativo: token sem valor num mode reprova", () => {
    const plan = planGeneration()(
      siteFixture({ tokens: [{ name: "color/bg", light: "#fff" }] }),
    );
    expect(validateGenerationPlan()(plan).ok).toBe(false);
  });

  test("regressao bad: token de biblioteca nao contamina a paleta do projeto", () => {
    const plan = planGeneration()(
      siteFixture({
        tokens: [
          { name: "color/bg", light: "#fff", dark: "#000", origin: "project" },
          {
            name: "lib/primary",
            light: "#00f",
            dark: "#00f",
            origin: "library",
          },
        ],
      }),
    );
    const palette = plan.variables.find((c) => c.name === "palette");
    expect(palette.variables.map((v) => v.name)).toEqual(["color/bg"]);
  });
});
