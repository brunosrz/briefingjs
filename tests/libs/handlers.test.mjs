// Lib handlers beyond Monaco/xterm: chart, graph, pdf, markdown,
// carousel, canvas. Fixtures faithful to labs html/tanstack
// collapsed capture nodes (role + lib state in attributes).
import { describe, expect, test } from "bun:test";
import {
  applyLibHandlers,
  canvasHandler,
  carouselHandler,
  graphHandler,
  handlerFor,
  LIB_HANDLERS,
  markdownHandler,
  pdfHandler,
  rechartsHandler,
} from "../../src/libs/index.ts";

const node = (extra = {}) => ({
  tag: "div",
  classes: [],
  styles: {},
  children: [],
  ...extra,
});
const text = (tag, value, classes = []) => node({ tag, classes, text: value });

describe("registry", () => {
  test("priorities declared and sorted, original eight in declared order", () => {
    const kinds = LIB_HANDLERS.map((handler) => handler.kind);
    expect(
      kinds.filter((kind) =>
        [
          "monaco",
          "xterm",
          "recharts",
          "graph",
          "pdf",
          "markdown",
          "carousel",
          "canvas",
        ].includes(kind),
      ),
    ).toEqual([
      "monaco",
      "xterm",
      "recharts",
      "graph",
      "pdf",
      "markdown",
      "carousel",
      "canvas",
    ]);
    const priorities = LIB_HANDLERS.map((handler) => handler.priority);
    expect([...priorities].sort((a, b) => a - b)).toEqual(priorities);
  });
});

describe("recharts handler", () => {
  const chart = () =>
    node({
      tag: "svg",
      classes: ["recharts-wrapper"],
      attributes: {
        "data-briefing-reconhecido": "grafico",
        "aria-label": "Gráfico de repos públicos por linguagem principal",
        "data-briefing-lib-series": JSON.stringify([
          { label: "TypeScript", value: 8 },
          { label: "Python", value: 6 },
        ]),
      },
      text: "6 8 Python TypeScript",
    });

  test("detect/extract series with values", () => {
    expect(rechartsHandler.detect(chart())).toBe(true);
    expect(rechartsHandler.extract(chart())).toEqual({
      kind: "recharts",
      title: "Gráfico de repos públicos por linguagem principal",
      series: [
        { label: "TypeScript", value: 8 },
        { label: "Python", value: 6 },
      ],
      maxValue: 8,
    });
  });

  test("emit bars with selectable label/value", () => {
    const emitted = applyLibHandlers(chart());
    expect(emitted.attributes["data-briefing-lib"]).toBe("recharts");
    const texts = JSON.stringify(emitted);
    expect(texts).toContain("TypeScript");
    expect(texts).toContain('"8"');
    expect(applyLibHandlers(emitted)).toBe(emitted);
  });
});

describe("graph handler", () => {
  const graph = () =>
    node({
      tag: "svg",
      id: "grafo-svg",
      attributes: {
        "data-briefing-reconhecido": "grafo",
        "aria-label": "Grafo do ecossistema de projetos",
        "data-briefing-lib-node-count": "934",
        "data-briefing-lib-edge-count": "1200",
        "data-briefing-lib-labels": JSON.stringify(["brunosrz", "briefingjs"]),
        "data-briefing-lib-focused": "briefingjs",
        "data-briefing-lib-zoom": "1.5",
      },
      text: "briefingjs brunosrz",
    });

  test("detect/extract counts focus zoom", () => {
    expect(graphHandler.extract(graph())).toEqual({
      kind: "graph",
      title: "Grafo do ecossistema de projetos",
      nodeCount: 934,
      edgeCount: 1200,
      labels: ["brunosrz", "briefingjs"],
      focusedLabel: "briefingjs",
      zoom: 1.5,
    });
    const emitted = applyLibHandlers(graph());
    expect(JSON.stringify(emitted)).toContain("934 nós");
    expect(JSON.stringify(emitted)).toContain("foco: briefingjs");
  });

  test("grafo não é gráfico e gráfico não é grafo", () => {
    expect(rechartsHandler.detect(graph())).toBe(false);
    const chart = node({
      tag: "svg",
      classes: ["recharts-wrapper"],
      attributes: { "data-briefing-reconhecido": "grafico" },
      text: "8 TypeScript",
    });
    expect(graphHandler.detect(chart)).toBe(false);
    expect(applyLibHandlers(graph()).attributes["data-briefing-lib"]).toBe(
      "graph",
    );
    expect(applyLibHandlers(chart).attributes["data-briefing-lib"]).toBe(
      "recharts",
    );
  });
});

describe("pdf handler", () => {
  test("pdfjs canvas container page/zoom/text", () => {
    const pdf = node({
      classes: ["pdf-corpo"],
      attributes: {
        "data-briefing-reconhecido": "pdf",
        "data-briefing-lib-page": "2",
        "data-briefing-lib-total-pages": "3",
        "data-briefing-lib-zoom": "1.25",
      },
      text: "Relatório técnico do briefing",
    });
    expect(pdfHandler.detect(pdf)).toBe(true);
    expect(pdfHandler.extract(pdf).page).toBe(2);
    const emitted = applyLibHandlers(pdf);
    expect(JSON.stringify(emitted)).toContain("página 2 / 3");
    expect(JSON.stringify(emitted)).toContain("Relatório técnico");
  });
});

describe("markdown handler", () => {
  const markdown = () =>
    node({
      classes: ["markdown-saida"],
      children: [
        text("h1", "briefing"),
        text("p", "Código ⇄ Figma, sem redesenhar."),
        node({
          tag: "ul",
          children: [text("li", "Plugin pro Figma"), text("li", "Builder")],
        }),
        text("blockquote", "Promessa não é entrega"),
      ],
    });

  test("typed blocks with hierarchy", () => {
    expect(markdownHandler.extract(markdown()).blocks).toEqual([
      { block: "heading", level: 1, text: "briefing" },
      { block: "paragraph", level: 0, text: "Código ⇄ Figma, sem redesenhar." },
      { block: "list-item", level: 0, text: "Plugin pro Figma" },
      { block: "list-item", level: 0, text: "Builder" },
      { block: "quote", level: 0, text: "Promessa não é entrega" },
    ]);
    const emitted = applyLibHandlers(markdown());
    expect(emitted.children[0].tag).toBe("h1");
    // Hierarquia capturada preservada na emissão (ul/li/blockquote
    // com geometria real casam com o grafo; bloco sintético não).
    expect(emitted.children.map((child) => child.tag)).toEqual([
      "h1",
      "p",
      "ul",
      "blockquote",
    ]);
    expect(JSON.stringify(emitted)).toContain("Plugin pro Figma");
  });
});

describe("carousel handler", () => {
  const carousel = () =>
    node({
      id: "carrossel-trilho",
      classes: ["carrossel-trilho"],
      attributes: { "data-briefing-lib-active-index": "1" },
      children: [
        node({
          tag: "article",
          classes: ["carrossel-item"],
          children: [text("h3", "Vectora"), text("p", "Motor")],
        }),
        node({
          tag: "article",
          classes: ["carrossel-item"],
          children: [text("h3", "briefingjs"), text("p", "Código ⇄ Figma")],
        }),
      ],
    });

  test("slides and active index, originals preserved", () => {
    const state = carouselHandler.extract(carousel());
    expect(state.activeIndex).toBe(1);
    expect(state.slides.map((slide) => slide.title)).toEqual([
      "Vectora",
      "briefingjs",
    ]);
    const emitted = applyLibHandlers(carousel());
    expect(emitted.children).toHaveLength(3);
    expect(emitted.children[1].classes).toContain("lib-carousel-active");
    expect(JSON.stringify(emitted)).toContain("2 / 2");
  });
});

describe("canvas handler", () => {
  test("bitmap kept, score as text, claimed after pdf", () => {
    const canvas = node({
      tag: "canvas",
      attributes: {
        "data-briefing-reconhecido": "canvas",
        "data-briefing-lib-score": "12",
        "aria-label": "Cobrinha",
      },
      image: {
        src: "canvas:x",
        kind: "png",
        width: 320,
        height: 320,
        data: "AA==",
      },
    });
    expect(handlerFor(canvas).kind).toBe("canvas");
    expect(canvasHandler.extract(canvas)).toEqual({
      kind: "canvas",
      label: "Cobrinha",
      width: 320,
      height: 320,
      score: 12,
      phase: null,
      hasBitmap: true,
    });
    const emitted = applyLibHandlers(canvas);
    expect(emitted.children[0].image.data).toBe("AA==");
    expect(JSON.stringify(emitted)).toContain("pontos: 12");
  });
});
