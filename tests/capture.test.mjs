import { describe, expect, test } from "bun:test";
import { loadContract, requireApi, siteFixture } from "./helpers/contract.mjs";

const mod = await loadContract("../src/core/components-first.ts");

describe("captura pro modelo novo", () => {
  test("captura uma vez por breakpoint, nao por combinacao", () => {
    const capturePlan = requireApi(mod, "capturePlan", "capture");
    const plan = capturePlan(siteFixture());
    expect(plan.captures.map((c) => c.breakpoint)).toEqual([
      "mobile",
      "tablet",
      "pc",
    ]);
  });

  test("estados do Playground capturados como variantes do componente", () => {
    const capturePlan = requireApi(mod, "capturePlan", "capture");
    const plan = capturePlan(siteFixture());
    expect(plan.componentStates.Playground).toContain("terminal");
    expect(plan.captures.every((c) => !c.state)).toBe(true);
  });

  test("determinismo: captura repetida equivalente ou divergencia nomeada", () => {
    const compareCaptures = requireApi(mod, "compareCaptures", "capture");
    expect(compareCaptures({ a: 1 }, { a: 1 }).ok).toBe(true);
    const bad = compareCaptures({ a: 1 }, { a: 2 });
    expect(bad.ok).toBe(false);
    expect(bad.divergence).toContain("a");
  });

  test("negativo: fonte que nao carrega nao trava a captura sem teto", () => {
    const capturePlan = requireApi(mod, "capturePlan", "capture");
    const plan = capturePlan(siteFixture());
    expect(plan.fontWaitTimeoutMs).toBeGreaterThan(0);
    expect(plan.fontWaitTimeoutMs).toBeLessThanOrEqual(5000);
  });

  test("regressao bad: aba persistida em localStorage nao vaza entre capturas", () => {
    const capturePlan = requireApi(mod, "capturePlan", "capture");
    const plan = capturePlan(siteFixture());
    expect(plan.resetStateBeforeActions).toBe(true);
    expect(plan.freshContextPerCapture).toBe(true);
  });
});

describe("teto por tela da captura Chromium", () => {
  test("regressao: operacao pendurada rejeita com CAPTURE_FAILED nomeado, nao trava 15min", async () => {
    const nitro = await loadContract("../src/builders/nitro.ts");
    const withCaptureTimeout = requireApi(
      nitro,
      "withCaptureTimeout",
      "capture",
    );
    const pendurada = new Promise(() => {});
    await expect(
      withCaptureTimeout(pendurada, 50, "/ (mobile·light·pt-BR)", "evaluate"),
    ).rejects.toThrow(/CAPTURE_FAILED.*mobile.*evaluate.*50ms/);
  });

  test("operacao dentro do teto passa intacta", async () => {
    const nitro = await loadContract("../src/builders/nitro.ts");
    const withCaptureTimeout = requireApi(
      nitro,
      "withCaptureTimeout",
      "capture",
    );
    await expect(
      withCaptureTimeout(Promise.resolve(42), 1000, "/ (wide)", "goto"),
    ).resolves.toBe(42);
  });
});
