import { describe, expect, test } from "bun:test";
import {
  loadContract,
  planApi,
  requireApi,
  siteFixture,
} from "./helpers/contract.mjs";

const { planGeneration } = await planApi();
const mod = await loadContract("../src/core/components-first.ts");

describe("emissao .fig do modelo novo", () => {
  test("arquivo exportado chama briefingjs.fig", () => {
    const emitPlan = requireApi(mod, "emitPlan", "emit");
    expect(emitPlan(planGeneration()(siteFixture())).figFileName).toBe(
      "briefingjs.fig",
    );
  });

  test("nomes de pastas e arquivos do export so em ingles", () => {
    const emitPlan = requireApi(mod, "emitPlan", "emit");
    const names = emitPlan(planGeneration()(siteFixture())).artifacts;
    for (const name of names) {
      expect(name).not.toMatch(/paleta|relatorio|prova|tema|pagina/);
    }
    expect(names).toContain("palette/");
  });

  test("negativo: falha no meio da emissao nao deixa .fig valido pela metade", () => {
    const emitPlan = requireApi(mod, "emitPlan", "emit");
    const result = emitPlan(planGeneration()(siteFixture()), {
      failAt: "pages",
    });
    expect(result.ok).toBe(false);
    expect(result.figWritten).toBe(false);
  });

  test("negativo: emissao recusa escrever na saida do build do motor", () => {
    const emitPlan = requireApi(mod, "emitPlan", "emit");
    expect(() =>
      emitPlan(planGeneration()(siteFixture()), { outputDir: ".output" }),
    ).toThrow();
  });

  test("regressao bad: paleta/ duplicada ao lado de palette/ nao volta", () => {
    const emitPlan = requireApi(mod, "emitPlan", "emit");
    const names = emitPlan(planGeneration()(siteFixture()), {
      existingArtifacts: [
        "paleta/",
        "prova.txt",
        "relatorio.md",
        "briefing.fig",
      ],
    }).artifacts;
    expect(names).not.toContain("paleta/");
    expect(names).not.toContain("prova.txt");
    expect(names.filter((n) => n === "palette/").length).toBe(1);
  });
});
