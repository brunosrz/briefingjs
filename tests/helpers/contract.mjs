// Helper TDD: contrato do modelo novo ainda ausente vira vermelho de
// comportamento nomeado, nunca erro de import/setup.
export async function loadContract(path) {
  try {
    return await import(path);
  } catch {
    return null;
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
        name: "Playground",
        variants: playgroundTabs.map((tab) => ({
          name: tab,
          layers: ["playground/root", "playground/tabs", "playground/panel"],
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
