import { describe, expect, test } from "bun:test";
import { loadContract } from "./helpers/contract.mjs";

const { detectComponents } = await loadContract("../src/core/components.ts");

function node(tag, extra = {}) {
  return { tag, classes: [], styles: {}, children: [], ...extra };
}
const rect = (x, y, width, height) => ({ x, y, width, height });

// Widget generico qualquer: secao com heading, barra role=tablist e
// paineis irmaos cuja visibilidade gira entre estados. Nenhum nome
// de site: a deteccao tem que nascer da semantica + diff de estado.
function widgetScreen({
  themeName = "dark",
  language = "en",
  state,
  active = "one",
  sizeName = "wide",
  width = 800,
  panelWidth = 320,
} = {}) {
  const tab = (value, label) =>
    node("button", {
      attributes: {
        role: "tab",
        "aria-selected": String(active === value),
        "data-value": value,
      },
      classes: active === value ? ["is-active"] : [],
      text: label,
      rect: rect(value === "one" ? 0 : 80, 40, 80, 32),
      children: [node("span", { text: label })],
    });
  const panel = (value, body) =>
    node("div", {
      attributes: { role: "tabpanel", "data-value": value },
      hidden: active !== value,
      rect: rect(0, 80, panelWidth, 120),
      children: [
        node("h3", { text: body }),
        node("p", { text: `${body} body` }),
        node("span", { text: "extra" }),
      ],
    });
  return {
    route: "/",
    title: "generic",
    size: { name: sizeName, width, height: 600 },
    themeName,
    language,
    ...(state ? { state } : {}),
    root: node("body", {
      children: [
        node("main", {
          children: [
            node("section", {
              classes: ["widget-section"],
              children: [
                node("p", { text: "EYEBROW" }),
                node("h2", { text: "Widget heading" }),
                node("div", {
                  attributes: { role: "tablist", "aria-label": "Widget" },
                  classes: ["tab-bar"],
                  rect: rect(0, 40, 160, 32),
                  children: [tab("one", "One"), tab("two", "Two")],
                }),
                panel("one", "First"),
                panel("two", "Second"),
              ],
            }),
          ],
        }),
      ],
    }),
  };
}

describe("issue 55 bloco 1: sinal de estado generico", () => {
  test("diff de estado gera barra e painel separados, mesmo eixo, heading fora", () => {
    const components = detectComponents([
      widgetScreen(),
      widgetScreen({ state: "two", active: "two" }),
    ]);
    const stateful = components.filter((c) => c.stateAxis);
    expect(stateful).toHaveLength(2);
    const kinds = stateful.map((c) => c.componentKind).sort();
    expect(kinds).toEqual(["tab-bar", "tab-panels"]);
    expect(new Set(stateful.map((c) => c.stateAxis)).size).toBe(1);
    for (const component of stateful) {
      expect(component.variantModels.map((v) => v.name)).toEqual([
        "one",
        "two",
      ]);
      const text = JSON.stringify(component.variantModels.map((v) => v.model));
      expect(text).not.toContain("Widget heading");
      expect(text).not.toContain("EYEBROW");
    }
    const panels = stateful.find((c) => c.componentKind === "tab-panels");
    expect(JSON.stringify(panels.variantModels[1].model)).toContain("Second");
    expect(JSON.stringify(panels.variantModels[1].model)).not.toContain(
      "First",
    );
    // Secao nunca vira variante/componente de estado.
    expect(components.some((c) => c.name === "WidgetSection")).toBe(false);
  });

  test("tema, idioma ou breakpoint diferentes nao geram variante", () => {
    for (const screens of [
      [widgetScreen(), widgetScreen({ themeName: "light", active: "two" })],
      [widgetScreen(), widgetScreen({ language: "pt-BR", active: "two" })],
    ]) {
      const components = detectComponents(screens);
      expect(components.filter((c) => c.stateAxis)).toHaveLength(0);
    }
    const narrow = widgetScreen({ active: "two" });
    narrow.size = { name: "narrow", width: 390, height: 600 };
    expect(
      detectComponents([widgetScreen(), narrow]).filter((c) => c.stateAxis),
    ).toHaveLength(0);
  });

  test("breakpoints com geometria diferente geram sets proprios clicaveis", () => {
    const narrow = { sizeName: "mobile", width: 390, panelWidth: 200 };
    const components = detectComponents([
      widgetScreen(),
      widgetScreen({ state: "two", active: "two" }),
      widgetScreen(narrow),
      widgetScreen({ ...narrow, state: "two", active: "two" }),
    ]).filter((c) => c.stateAxis);
    // Barra+painel por breakpoint: simbolo pc nao instancia no
    // mobile (tamanho difere) e o painel nascia inline morto.
    expect(components).toHaveLength(4);
    expect(new Set(components.map((c) => c.stateAxis)).size).toBe(2);
    expect(new Set(components.map((c) => c.name)).size).toBe(4);
    const widths = components
      .filter((c) => c.componentKind === "tab-panels")
      .map((c) => c.variantModels[0].model.rect.width)
      .sort((a, b) => a - b);
    expect(widths).toEqual([200, 320]);
  });

  test("sem diff nao inventa variante", () => {
    const components = detectComponents([
      widgetScreen(),
      widgetScreen({ state: "same" }),
    ]);
    expect(components.filter((c) => c.stateAxis)).toHaveLength(0);
  });
});

describe("issue 55 bloco 2: menor-primeiro com teto", () => {
  test("fragmento que so existe dentro do pai nao explode em componente", () => {
    const card = (title) =>
      node("article", {
        classes: ["product-card"],
        children: [
          node("h3", { text: title }),
          node("div", {
            classes: ["card-inner"],
            children: [
              node("span", { text: "a" }),
              node("span", { text: "b" }),
              node("span", { text: "c" }),
            ],
          }),
        ],
      });
    const screen = {
      route: "/",
      title: "generic",
      size: { name: "wide", width: 800, height: 600 },
      themeName: "dark",
      language: "en",
      root: node("body", {
        children: [
          node("main", { children: [card("A"), card("B"), card("C")] }),
        ],
      }),
    };
    const components = detectComponents([screen]);
    // Card repete na mesma tela: componente. Inner so existe dentro
    // do card, mesmo conjunto de ocorrencias: parte do pai.
    expect(components.map((c) => c.name)).toContain("ProductCard");
    expect(components.map((c) => c.name)).not.toContain("CardInner");
    expect(components.length).toBeLessThanOrEqual(2);
  });
});

describe("issue 55 bloco 2: contagem por tela", () => {
  test("ocorrencia e por tela, nao pooled entre telas", () => {
    const header = () =>
      node("header", {
        children: [
          node("nav", {
            children: [node("a", { text: "x" }), node("a", { text: "y" })],
          }),
        ],
      });
    const mk = (themeName) => ({
      route: "/",
      title: "g",
      size: { name: "wide", width: 800, height: 600 },
      themeName,
      language: "en",
      root: node("body", {
        children: [
          header(),
          node("main", { children: [node("p", { text: "hi" })] }),
        ],
      }),
    });
    const components = detectComponents([mk("dark"), mk("light"), mk("dark")]);
    const found = components.find((c) => c.name === "Header");
    expect(found.occurrences).toBe(3);
    expect(found.occurrencesPerScreen).toBe(1);
    expect(components.length).toBeLessThanOrEqual(3);
  });
});

describe("estado aninhado: tablist sem tabpanel, conteudo troca no mesmo no", () => {
  const screen = (active, state, language = "en", filesLabel = "Files") => {
    const fileTab = (value) =>
      node("button", {
        attributes: {
          role: "tab",
          "aria-selected": String(active === value),
          "data-file": value,
        },
        text: `${value}.txt`,
        rect: rect(value === "alpha" ? 0 : 90, 120, 90, 28),
        children: [node("span", { text: `${value}.txt` })],
      });
    const outerPanel = (value) =>
      node("div", {
        attributes: { role: "tabpanel", "data-value": value },
        hidden: value !== "editor",
        rect: rect(0, 80, 400, 240),
        children:
          value === "editor"
            ? [
                node("div", {
                  text: "window title",
                  rect: rect(0, 80, 400, 32),
                }),
                node("div", {
                  attributes: { role: "tablist", "aria-label": filesLabel },
                  rect: rect(0, 120, 270, 28),
                  children: [
                    fileTab("alpha"),
                    fileTab("beta"),
                    fileTab("gamma"),
                  ],
                }),
                node("div", {
                  classes: ["content-region"],
                  rect: rect(0, 156, 400, 160),
                  children: [
                    node("pre", { text: `code ${active}` }),
                    node("p", { text: `output ${active}` }),
                  ],
                }),
              ]
            : [node("p", { text: "other panel" })],
      });
    return {
      route: "/",
      title: "generic",
      size: { name: "wide", width: 800, height: 600 },
      themeName: "dark",
      language,
      ...(state ? { state } : {}),
      root: node("body", {
        children: [
          node("main", {
            children: [
              node("section", {
                children: [
                  node("h2", { text: "Outer heading" }),
                  node("div", {
                    attributes: { role: "tablist", "aria-label": "Outer" },
                    rect: rect(0, 40, 160, 32),
                    children: ["editor", "other"].map((value) =>
                      node("button", {
                        attributes: {
                          role: "tab",
                          "aria-selected": String(value === "editor"),
                          "data-value": value,
                        },
                        text: value,
                        rect: rect(value === "editor" ? 0 : 80, 40, 80, 32),
                        children: [node("span", { text: value })],
                      }),
                    ),
                  }),
                  outerPanel("editor"),
                  outerPanel("other"),
                  // Coincidencia de data-* em outro widget visivel:
                  // varios visiveis nao sao painel da aba aninhada.
                  node("div", {
                    attributes: { "data-value": "alpha" },
                    text: "graph node alpha",
                  }),
                  node("div", {
                    attributes: { "data-value": "beta" },
                    text: "graph node beta",
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
    };
  };

  test("gera barra e conteudo aninhados com todas as variantes capturadas", () => {
    const components = detectComponents([
      screen("alpha"),
      screen("beta", "file-beta"),
      screen("gamma", "file-gamma"),
      // Estado externo: painel editor oculto, selecao interna
      // continua alpha; nao pode apagar o eixo aninhado.
      (() => {
        const s = screen("alpha", "outer-other");
        const section = s.root.children[0].children[0];
        section.children[1].children[0].attributes["aria-selected"] = "false";
        section.children[1].children[1].attributes["aria-selected"] = "true";
        section.children[2].hidden = true;
        section.children[3].hidden = false;
        return s;
      })(),
      // Mesmo widget em outro idioma: label traduzido nao
      // duplica o eixo.
      screen("alpha", undefined, "pt-BR", "Arquivos"),
      screen("beta", "file-beta", "pt-BR", "Arquivos"),
      screen("gamma", "file-gamma", "pt-BR", "Arquivos"),
    ]);
    const nested = components.filter((c) => c.stateAxis === "files");
    expect(nested.map((c) => c.componentKind).sort()).toEqual([
      "tab-bar",
      "tab-panels",
    ]);
    for (const component of nested) {
      expect(component.variantModels.map((v) => v.name)).toEqual([
        "alpha",
        "beta",
        "gamma",
      ]);
    }
    const panels = nested.find((c) => c.componentKind === "tab-panels");
    expect(JSON.stringify(panels.variantModels[1].model)).toContain(
      "code beta",
    );
    expect(JSON.stringify(panels.variantModels[1].model)).not.toContain(
      "window title",
    );
    expect(JSON.stringify(panels.variantModels[1].model)).not.toContain(
      "Outer heading",
    );
  });

  test("valor de aba sem estado capturado nao inventa variante", () => {
    const components = detectComponents([
      screen("alpha"),
      screen("beta", "file-beta"),
    ]);
    const nested = components.filter((c) => c.stateAxis === "files");
    expect(nested).toHaveLength(2);
    for (const component of nested) {
      expect(component.variantModels.map((v) => v.name)).toEqual([
        "alpha",
        "beta",
      ]);
    }
  });
});
