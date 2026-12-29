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
      rect: rect(0, 80, 320, 120),
      children: [
        node("h3", { text: body }),
        node("p", { text: `${body} body` }),
        node("span", { text: "extra" }),
      ],
    });
  return {
    route: "/",
    title: "generic",
    size: { name: "wide", width: 800, height: 600 },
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
