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
    expect(plan.componentStates.PlaygroundTabs).toContain("terminal");
    expect(plan.componentStates.PlaygroundPanels).toContain("terminal");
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

  test("regressao: pseudo flex-end (flow-end) nasce na base, nao no topo", async () => {
    // Chromium serializa align-items:flex-end como "flow-end" no
    // computed style. A captura so aceitava flex-end/end, entao o
    // ponto do monograma (circulo azul solido) nascia no topo do
    // pai, visivel ao lado do terminal, em vez da base atras dele.
    const browser = await loadContract("../src/capture/browser.ts");
    let capturer;
    try {
      capturer = await browser.PlaywrightCapturer.open();
    } catch {
      return; // sem navegador neste ambiente: build-check cobre
    }
    try {
      const html = `<!doctype html><style>
        .mono{display:flex;align-items:flex-end;width:274px;height:333px;
          font-size:400px;line-height:.8}
        .mono::after{content:"";width:50px;height:50px;border-radius:50%;
          background:rgb(51,153,255);margin:0 0 37px 10px}
      </style><div class="mono">b</div>`;
      const capture = await capturer.capture(
        `data:text/html,${encodeURIComponent(html)}`,
        { width: 800, height: 600 },
      );
      const find = (node, tag) =>
        node.tag === tag
          ? node
          : (node.children ?? []).map((c) => find(c, tag)).find(Boolean);
      const mono = find(capture.root, "div");
      const dot = find(capture.root, "::after");
      expect(dot).toBeDefined();
      // Base do pai menos altura e margem inferior do ponto.
      expect(dot.rect.y).toBeCloseTo(
        mono.rect.y + mono.rect.height - 50 - 37,
        0,
      );
    } finally {
      await capturer.close();
    }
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
