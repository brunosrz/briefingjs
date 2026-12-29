// Helper TDD: contrato do modelo novo ainda ausente vira vermelho de
// comportamento nomeado, nunca erro de import/setup.
export async function loadContract(path) {
  // Os testes passam caminho relativo a tests/ ("../src/..."), mas
  // import() resolve relativo a este helper (tests/helpers/). Sem
  // normalizar, o import falhava e o vermelho era de setup, nao de
  // comportamento. Erro de import de verdade agora aparece.
  const normalized = path.startsWith("../src/")
    ? `../../${path.slice(3)}`
    : path;
  try {
    return await import(normalized);
  } catch (error) {
    if (
      error?.code === "ERR_MODULE_NOT_FOUND" &&
      /components-first/.test(String(error.message))
    )
      return null;
    throw error;
  }
}

export function requireApi(mod, name, system) {
  if (typeof mod?.[name] !== "function") {
    throw new Error(
      `vermelho TDD: contrato ausente ${system}.${name} (modelo componentes-primeiro ainda nao implementado)`,
    );
  }
  return mod[name];
}

export const playgroundTabs = [
  "editor",
  "terminal",
  "graph",
  "markdown",
  "pdf",
  "game",
];

export function siteFixture(overrides = {}) {
  return {
    route: "/",
    breakpoints: [
      { name: "mobile", width: 390 },
      { name: "tablet", width: 834 },
      { name: "pc", width: 1440 },
    ],
    themes: ["light", "dark"],
    locales: ["pt-BR", "en"],
    tokens: [
      { name: "color/bg", light: "#ffffff", dark: "#101418" },
      { name: "color/text", light: "#101418", dark: "#f5f7fa" },
      { name: "color/accent", light: "#0057ff", dark: "#7aa7ff" },
    ],
    strings: [
      { key: "hero.title", values: { "pt-BR": "Titulo", en: "Title" } },
      {
        key: "hero.subtitle",
        values: { "pt-BR": "Subtitulo bem mais longo", en: "Subtitle" },
      },
    ],
    components: [
      {
        name: "PlaygroundTabs",
        kind: "tab-bar",
        axis: "playground",
        variants: playgroundTabs.map((tab) => ({
          name: tab,
          layers: ["playground/tabs", "playground/tab"],
          height: 44,
        })),
      },
      {
        name: "PlaygroundPanels",
        kind: "tab-panels",
        axis: "playground",
        variants: playgroundTabs.map((tab) => ({
          name: tab,
          layers: ["playground/panel"],
          height: 480,
        })),
      },
      {
        name: "Header",
        variants: [{ name: "default", layers: ["header/root"] }],
      },
    ],
    animations: [
      {
        name: "playground-tab-switch",
        component: "PlaygroundTabs",
        axis: "playground",
        trigger: "click",
        from: "editor",
        to: "terminal",
        durationMs: 240,
        easing: "cubic-bezier(0.2, 0, 0, 1)",
        source: "motion",
      },
    ],
    nodes: [
      {
        id: "hero",
        name: "hero/root",
        fills: [{ variable: "color/bg" }],
        text: { stringKey: "hero.title" },
        layout: { mode: "auto", direction: "column" },
      },
    ],
    ...overrides,
  };
}

export async function planApi() {
  const mod = await loadContract("../../src/core/components-first.ts");
  return {
    mod,
    planGeneration: () => requireApi(mod, "planGeneration", "components-first"),
    validateGenerationPlan: () =>
      requireApi(mod, "validateGenerationPlan", "components-first"),
  };
}
