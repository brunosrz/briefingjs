import { describe, expect, test } from "bun:test";
import { planApi, siteFixture } from "./helpers/contract.mjs";

const { planGeneration, validateGenerationPlan } = await planApi();

describe("interacoes e animacoes do codigo", () => {
  test("troca de aba vira troca de variante com Smart Animate", () => {
    const plan = planGeneration()(siteFixture());
    const action = plan.interactions.find(
      (i) => i.name === "playground-tab-switch",
    );
    expect(action.type).toBe("change-variant");
    expect(action.animation).toBe("smart-animate");
    expect(action.durationMs).toBe(240);
    expect(action.easing).toContain("cubic-bezier");
  });

  test("action troca mode de tema dentro da mesma pagina", () => {
    const plan = planGeneration()(siteFixture());
    expect(plan.interactions).toContainEqual(
      expect.objectContaining({
        type: "set-variable-mode",
        collection: "palette",
      }),
    );
  });

  test("action troca mode de idioma dentro da mesma pagina", () => {
    const plan = planGeneration()(siteFixture());
    expect(plan.interactions).toContainEqual(
      expect.objectContaining({
        type: "set-variable-mode",
        collection: "locale",
      }),
    );
  });

  test.each([
    ["motion", "spring", "curva aproximada nomeada"],
    ["css-transition", "ease-out", "easing capturado"],
    ["gsap", "power2.out", "easing capturado"],
  ])(
    "animacao %s %s traduz com limitacao declarada quando aproxima",
    (source, easing) => {
      const fixture = siteFixture({
        animations: [
          {
            name: "a",
            trigger: "click",
            from: "editor",
            to: "terminal",
            durationMs: 200,
            easing,
            source,
          },
        ],
      });
      const plan = planGeneration()(fixture);
      const action = plan.interactions.find((i) => i.name === "a");
      expect(action.durationMs).toBe(200);
      if (easing === "spring") expect(action.limitation).toBeTruthy();
    },
  );

  test("sem duracao/easing a troca nasce plain; Smart Animate forjado reprova", () => {
    // Timing decide a animacao, nao a existencia da troca:
    // acoplar os dois matou a aba no .fig sem cssSources
    // (2026-12-29). Plain sem duracao inventada passa; prometer
    // Smart Animate sem timing segue reprovando.
    const fixture = siteFixture({
      animations: [
        { name: "a", trigger: "click", from: "editor", to: "terminal" },
      ],
    });
    const plan = planGeneration()(fixture);
    const changes = plan.interactions.filter(
      (i) => i.type === "change-variant",
    );
    expect(changes.length).toBeGreaterThan(0);
    for (const change of changes) {
      expect(change.animation).toBe("none");
      expect(change.durationMs).toBeUndefined();
    }
    expect(validateGenerationPlan()(plan).ok).toBe(true);
    for (const change of changes) change.animation = "smart-animate";
    const verdict = validateGenerationPlan()(plan);
    expect(verdict.ok).toBe(false);
    expect(verdict.failures.map((f) => f.gate)).toContain("animation.timing");
  });

  // Regressao da segunda prova Figma real (2026-12-28): so a
  // primeira troca (editor->terminal) funcionava; a partir da
  // variante terminal, graph/game nao trocavam porque a animacao
  // do codigo virava uma unica interacao, nao o grafo completo.
  test("animacao de aba expande pro grafo completo de variantes", () => {
    const plan = planGeneration()(siteFixture());
    const changes = plan.interactions.filter(
      (i) => i.type === "change-variant",
    );
    const pairs = new Set(changes.map((i) => `${i.from}->${i.to}`));
    const tabs = ["editor", "terminal", "graph", "markdown", "pdf", "game"];
    for (const from of tabs)
      for (const to of tabs)
        if (from !== to) expect(pairs.has(`${from}->${to}`)).toBe(true);
    expect(changes).toHaveLength(tabs.length * (tabs.length - 1));
    for (const change of changes) {
      expect(change.durationMs).toBe(240);
      expect(change.easing).toContain("cubic-bezier");
      expect(change.animation).toBe("smart-animate");
    }
  });

  test("negativo: grafo de troca incompleto reprova no gate", () => {
    const plan = planGeneration()(siteFixture());
    plan.interactions = plan.interactions.filter(
      (i) => !(i.type === "change-variant" && i.from === "terminal"),
    );
    const verdict = validateGenerationPlan()(plan);
    expect(verdict.ok).toBe(false);
    expect(verdict.failures.map((f) => f.gate)).toContain("interaction.graph");
  });

  test("negativo: troca de variante sem identidade de camada nao promete Smart Animate", () => {
    const fixture = siteFixture();
    fixture.components[0].variants[1].layers = ["outra/arvore"];
    const verdict = validateGenerationPlan()(planGeneration()(fixture));
    expect(verdict.failures.map((f) => f.gate)).toContain(
      "animation.smart-animate",
    );
  });
});
