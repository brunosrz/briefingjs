import { describe, expect, test } from "bun:test";
import { loadContract, planApi, requireApi } from "./helpers/contract.mjs";

const { planGeneration, validateGenerationPlan } = await planApi();
const mod = await loadContract("../src/core/components-first.ts");

function node(tag, extra = {}) {
  return { tag, classes: [], styles: {}, children: [], ...extra };
}

function screen(sizeName, width, themeName, language, title, state) {
  return {
    route: "/",
    title: "lab",
    size: { name: sizeName, width, height: 800 },
    themeName,
    language,
    ...(state ? { state } : {}),
    root: node("body", {
      children: [
        node("header", {
          classes: ["topo"],
          children: [node("h1", { classes: ["titulo"], text: title })],
        }),
        node("p", { classes: ["fixo"], text: "briefingjs" }),
      ],
    }),
  };
}

// Bundle no formato real da captura antiga: tela por combinacao
// breakpoint x tema x idioma x estado (o modelo aposentado).
function bundleFixture() {
  const screens = [];
  for (const [size, width] of [
    ["mobile", 420],
    ["tablet", 768],
    ["wide", 1366],
  ]) {
    for (const theme of ["light", "dark"]) {
      for (const [language, title] of [
        ["pt-BR", "Titulo"],
        ["en", "Title"],
      ]) {
        screens.push(
          screen(`${size}·${theme}·${language}`, width, theme, language, title),
        );
      }
    }
  }
  screens.push(
    screen(
      "wide·light·pt-BR·playground-editor",
      1366,
      "light",
      "pt-BR",
      "Titulo",
      "playground-editor",
    ),
  );
  return {
    version: 1,
    generatedAt: "2026-12-28T00:00:00.000Z",
    captureMode: "browser",
    project: {
      folder: "labs/html",
      name: "html",
      framework: "html",
      packageManager: null,
      devScript: null,
    },
    theme: {
      light: { "--bg": "#ffffff", "--monaco-x": "#000000" },
      dark: { "--bg": "#101418", "--monaco-x": "#111111" },
      libraryVars: ["--monaco-x"],
    },
    components: [
      {
        id: "playground",
        name: "Playground",
        variants: ["editor", "terminal"],
        occurrences: 35,
        model: node("section", {
          classes: ["playground"],
          children: [node("div", { classes: ["abas"] })],
        }),
      },
      {
        id: "topo",
        name: "Topo",
        occurrences: 35,
        model: node("header", { classes: ["topo"] }),
      },
    ],
    library: [],
    screens,
    analysis: {
      meta: {},
      resources: [],
      css: {
        sheets: 1,
        rules: 10,
        hoverRules: 0,
        reducedMotion: false,
        breakpoints: [640],
        animations: ["fadeIn"],
      },
    },
    warnings: [],
  };
}

describe("ponte bundle real -> plano componentes-primeiro", () => {
  test("35 telas viram breakpoints/temas/idiomas, wide vira pc", () => {
    const siteInputFromBundle = requireApi(
      mod,
      "siteInputFromBundle",
      "components-first",
    );
    const { site } = siteInputFromBundle(bundleFixture());
    expect(site.route).toBe("/");
    expect(site.breakpoints.map((entry) => entry.name)).toEqual([
      "mobile",
      "tablet",
      "pc",
    ]);
    expect(site.themes).toEqual(["light", "dark"]);
    expect(site.locales).toEqual(["pt-BR", "en"]);
    const plan = planGeneration()(site);
    expect(plan.pages.map((page) => page.breakpoint)).toEqual([
      "mobile",
      "tablet",
      "pc",
    ]);
  });

  test("token de biblioteca marcado origin library, fora da paleta", () => {
    const siteInputFromBundle = requireApi(
      mod,
      "siteInputFromBundle",
      "components-first",
    );
    const { site } = siteInputFromBundle(bundleFixture());
    expect(site.tokens).toContainEqual({
      name: "--bg",
      light: "#ffffff",
      dark: "#101418",
      origin: "project",
    });
    expect(site.tokens).toContainEqual({
      name: "--monaco-x",
      light: "#000000",
      dark: "#111111",
      origin: "library",
    });
    const palette = planGeneration()(site).variables.find(
      (collection) => collection.name === "palette",
    );
    expect(palette.variables.map((variable) => variable.name)).toEqual([
      "--bg",
    ]);
  });

  test("string que muda de idioma vira variavel; texto igual nao", () => {
    const siteInputFromBundle = requireApi(
      mod,
      "siteInputFromBundle",
      "components-first",
    );
    const { site } = siteInputFromBundle(bundleFixture());
    expect(site.strings.length).toBe(1);
    expect(site.strings[0].values).toEqual({
      "pt-BR": "Titulo",
      en: "Title",
    });
    expect(site.strings[0].key).toContain("titulo");
  });

  test("componente do bundle vira variante com identidade de camada", () => {
    const siteInputFromBundle = requireApi(
      mod,
      "siteInputFromBundle",
      "components-first",
    );
    const { site } = siteInputFromBundle(bundleFixture());
    const playground = site.components.find(
      (component) => component.name === "Playground",
    );
    expect(playground.variants.map((variant) => variant.name)).toEqual([
      "editor",
      "terminal",
    ]);
    expect(playground.variants[0].layers).toEqual(
      playground.variants[1].layers,
    );
    expect(playground.variants[0].layers.length).toBeGreaterThan(0);
    const topo = site.components.find((component) => component.name === "Topo");
    expect(topo.variants.map((variant) => variant.name)).toEqual(["default"]);
  });

  test("negativo: estado-tela e animacao sem timing sao limitacao nomeada, nao interacao inventada", () => {
    const siteInputFromBundle = requireApi(
      mod,
      "siteInputFromBundle",
      "components-first",
    );
    const { site, limitations } = siteInputFromBundle(bundleFixture());
    expect(site.animations).toEqual([]);
    expect(limitations.join("\n")).toContain("playground-editor");
    expect(limitations.join("\n")).toContain("fadeIn");
    // O gate cobra a interacao que o bundle nao prova: nada verde
    // por omissao.
    const verdict = validateGenerationPlan()(planGeneration()(site));
    expect(verdict.ok).toBe(false);
    expect(verdict.failures.map((failure) => failure.gate)).toEqual([
      "interaction.missing",
    ]);
  });

  test("negativo: rota sem tela no bundle falha nomeando a rota", () => {
    const siteInputFromBundle = requireApi(
      mod,
      "siteInputFromBundle",
      "components-first",
    );
    expect(() => siteInputFromBundle(bundleFixture(), "/nada")).toThrow(
      "/nada",
    );
  });
});
