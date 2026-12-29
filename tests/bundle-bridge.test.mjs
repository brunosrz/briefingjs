import { describe, expect, test } from "bun:test";
import { loadContract, planApi, requireApi } from "./helpers/contract.mjs";

const { planGeneration, validateGenerationPlan } = await planApi();
const mod = await loadContract("../src/core/components-first.ts");

function node(tag, extra = {}) {
  return { tag, classes: [], styles: {}, children: [], ...extra };
}

function screen(sizeName, width, themeName, language, title, state) {
  const active = state?.includes("terminal") ? "terminal" : "editor";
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
        node("section", {
          classes: ["playground"],
          children: [
            node("h2", { text: "Playground" }),
            node("div", {
              classes: ["tabs"],
              attributes: { role: "tablist", "aria-label": "Playground" },
              children: ["editor", "terminal"].map((tab) =>
                node("button", {
                  attributes: {
                    role: "tab",
                    "data-value": tab,
                    "aria-selected": String(tab === active),
                  },
                  text: tab,
                }),
              ),
            }),
            ...["editor", "terminal"].map((tab) =>
              node("div", {
                classes: ["tab-painel"],
                attributes: { "data-value": tab },
                ...(tab !== active ? { hidden: true } : {}),
                children: [node("p", { text: `painel ${tab}` })],
              }),
            ),
          ],
        }),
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
      "playground-terminal",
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
    expect(plan.page.frames.map((frame) => frame.breakpoint)).toEqual([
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
      (component) => component.name === "PlaygroundTabs",
    );
    expect(site.components.some((c) => c.name === "PlaygroundPanels")).toBe(
      true,
    );
    expect(site.components.some((c) => c.name === "Playground")).toBe(false);
    expect(playground.variants.map((variant) => variant.name)).toEqual([
      "editor",
      "terminal",
    ]);
    expect(playground.variants[0].layers).toEqual(
      playground.variants[1].layers,
    );
    expect(playground.variants[0].layers.length).toBeGreaterThan(0);
    // header.topo e o Header: nome semantico, nao rotulo da captura.
    const header = site.components.find(
      (component) => component.name === "Header",
    );
    expect(header.variants.map((variant) => variant.name)).toEqual(["default"]);
  });

  test("estado vira eixo barra/painel; sem timing, limitacao nomeada e troca plain", () => {
    const siteInputFromBundle = requireApi(
      mod,
      "siteInputFromBundle",
      "components-first",
    );
    const { site, limitations } = siteInputFromBundle(bundleFixture());
    expect(site.animations).toHaveLength(1);
    expect(site.animations[0].component).toBe("PlaygroundTabs");
    expect(limitations.join("\n")).toContain("Smart Animate nao inventado");
    expect(limitations.join("\n")).toContain("fadeIn");
  });

  // Payload real dos nos: cor que muda entre temas e casa com o par
  // light/dark de um token vira fill ligado a variavel; cor igual nos
  // dois temas e constante (nao e token); cor de tema sem token e
  // limitacao nomeada e o gate variable.color morde.
  function styledBundle() {
    const bundle = bundleFixture();
    bundle.theme.light["--text"] = "#18181b";
    bundle.theme.dark["--text"] = "#fafafa";
    bundle.theme.light["--bg-soft"] = "rgba(255, 255, 255, 0.78)";
    bundle.theme.dark["--bg-soft"] = "rgba(16, 20, 24, 0.78)";
    for (const screen of bundle.screens) {
      const dark = screen.themeName === "dark";
      const body = screen.root;
      const header = body.children[0];
      const title = header.children[0];
      const fixed = body.children[1];
      body.styles = {
        "background-color": dark ? "rgb(16, 20, 24)" : "rgb(255, 255, 255)",
        color: dark ? "rgb(250, 250, 250)" : "rgb(24, 24, 27)",
        display: "block",
      };
      header.styles = {
        display: "flex",
        "flex-direction": "row",
        "background-color": dark
          ? "color(srgb 0.0627 0.0784 0.0941 / 0.78)"
          : "color(srgb 1 1 1 / 0.78)",
      };
      title.styles = {
        color: dark ? "rgb(250, 250, 250)" : "rgb(24, 24, 27)",
        overflow: "visible",
      };
      fixed.styles = {
        color: "rgb(251, 191, 36)",
        "background-color": dark ? "rgb(4, 5, 6)" : "rgb(1, 2, 3)",
      };
    }
    return bundle;
  }

  test("no real: fill de tema ligado a variavel, constante marcada, texto com stringKey", () => {
    const siteInputFromBundle = requireApi(
      mod,
      "siteInputFromBundle",
      "components-first",
    );
    const { site } = siteInputFromBundle(styledBundle());
    expect(site.nodes.length).toBeGreaterThan(0);
    const fills = site.nodes.flatMap((entry) => entry.fills ?? []);
    expect(fills).toContainEqual({
      property: "background-color",
      variable: "--bg",
    });
    expect(fills).toContainEqual({ property: "color", variable: "--text" });
    // color(srgb ...) com alfa casa com o token rgba: parser CSS Color 4.
    expect(fills).toContainEqual({
      property: "background-color",
      variable: "--bg-soft",
    });
    expect(fills).toContainEqual({
      property: "color",
      color: "rgb(251, 191, 36)",
      constant: true,
    });
    const title = site.nodes.find((entry) => entry.name === "titulo");
    expect(title.text.stringKey).toContain("titulo");
    const fixed = site.nodes.find((entry) => entry.name === "fixo");
    expect(fixed.text.value).toBe("briefingjs");
    const header = site.nodes.find((entry) => entry.name === "topo");
    expect(header.layout.mode).toBe("auto");
  });

  test("negativo: cor de tema sem token e limitacao nomeada e gate morde; constante nao", () => {
    const siteInputFromBundle = requireApi(
      mod,
      "siteInputFromBundle",
      "components-first",
    );
    const { site, limitations } = siteInputFromBundle(styledBundle());
    expect(limitations.join("\n")).toContain("sem token");
    const verdict = validateGenerationPlan()(planGeneration()(site));
    const colorFailures = verdict.failures.filter(
      (failure) => failure.gate === "variable.color",
    );
    // So o background sem token reprova; a constante amarela nao.
    expect(colorFailures.length).toBe(1);
    expect(colorFailures[0].node).toContain("fixo");
  });

  // Regressao (CI build-check tanstack, run 52352520804): token
  // com alfa declarado em rgba vira hex de 8 digitos na extracao
  // do tema (#0070f31a / #3399ff1f); o alfa quantiza pra byte
  // (0,102 / 0,122) e a razao capturada/token difere entre temas
  // por ~0,004. Quantizacao nao e outro token: casa na variavel.
  test("token com alfa quantizado em byte hex casa na variavel", () => {
    const siteInputFromBundle = requireApi(
      mod,
      "siteInputFromBundle",
      "components-first",
    );
    const bundle = styledBundle();
    bundle.theme.light["--blue-soft"] = "#0070f31a";
    bundle.theme.dark["--blue-soft"] = "#3399ff1f";
    for (const screen of bundle.screens) {
      const fixed = screen.root.children[1];
      fixed.styles["background-color"] =
        screen.themeName === "dark"
          ? "rgba(51, 153, 255, 0.12)"
          : "rgba(0, 112, 243, 0.1)";
    }
    const { site } = siteInputFromBundle(bundle);
    const fixed = site.nodes.find((entry) => entry.name === "fixo");
    expect(fixed.fills).toContainEqual(
      expect.objectContaining({
        property: "background-color",
        variable: "--blue-soft",
      }),
    );
  });

  // Regressao (bundle real do lab html): paineis irmaos com o mesmo
  // nome de camada (tab-painel/pg-topo/pg-titulo) colidiam no caminho
  // sem indice; o titulo visivel do editor herdava a string do painel
  // oculto do grafo e o gate locale.overflow mordia no no errado.
  test("irmaos com mesmo nome de camada nao trocam stringKey", () => {
    const siteInputFromBundle = requireApi(
      mod,
      "siteInputFromBundle",
      "components-first",
    );
    const bundle = bundleFixture();
    for (const entry of bundle.screens) {
      const panel = (title, hidden) =>
        node("div", {
          classes: ["tab-painel"],
          ...(hidden ? { hidden: true } : {}),
          children: [
            node("div", {
              classes: ["pg-topo"],
              children: [
                node("span", {
                  classes: ["pg-titulo"],
                  text: title,
                  styles: { display: "block", overflow: "hidden" },
                }),
              ],
            }),
          ],
        });
      entry.root.children = [
        panel("~/playground/editor", false),
        panel(
          entry.language === "en" ? "~/playground/graph" : "~/playground/grafo",
          true,
        ),
      ];
    }
    const { site } = siteInputFromBundle(bundle);
    expect(site.strings.length).toBe(1);
    expect(site.strings[0].values).toEqual({
      "pt-BR": "~/playground/grafo",
      en: "~/playground/graph",
    });
    const titles = site.nodes.filter((entry) => entry.name === "pg-titulo");
    expect(titles.length).toBe(1);
    expect(titles[0].text).toEqual({ value: "~/playground/editor" });
    const verdict = validateGenerationPlan()(planGeneration()(site));
    expect(verdict.failures.map((failure) => failure.gate)).not.toContain(
      "locale.overflow",
    );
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
