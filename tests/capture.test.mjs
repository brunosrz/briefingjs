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
