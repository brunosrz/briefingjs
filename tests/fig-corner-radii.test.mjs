// Raio por canto (aba do editor `border-radius: 7px 7px 0 0`,
// blockquote `0 8px 8px 0` nos labs html/tanstack): o emissor lia
// só o primeiro token do shorthand e arredondava os 4 cantos —
// aba ganhava canto redondo embaixo e blockquote à esquerda.
// Longhand border-<canto>-radius nem era capturado.
import { describe, expect, test } from "bun:test";
import { CSS_PROPERTIES, computeStyles, parseCss } from "../src/core/css.ts";
import { generateFig } from "../src/emit/fig-bundle.ts";
import { readFig } from "../src/emit/fig-file.ts";
import { buildFigNodeMap, figNodesOf } from "../src/emit/fig-nodes.ts";

const no = (tag, extra = {}) => ({
  tag,
  classes: [],
  styles: {},
  children: [],
  ...extra,
});

function bundleWith(root) {
  return {
    version: 1,
    generatedAt: new Date().toISOString(),
    project: {
      folder: ".",
      name: "p",
      framework: "html",
      packageManager: null,
      devScript: null,
    },
    captureMode: "browser",
    theme: { light: {}, dark: {} },
    components: [],
    library: [],
    screens: [
      {
        route: "/",
        title: "t",
        size: { name: "wide", width: 800, height: 600 },
        root,
      },
    ],
    warnings: [],
  };
}

function decode(bundle) {
  return readFig(generateFig(bundle), "Message").mensagem;
}

const rootWith = () =>
  no("body", {
    rect: { x: 0, y: 0, width: 800, height: 600 },
    children: [
      no("button", {
        classes: ["aba"],
        rect: { x: 10, y: 10, width: 120, height: 36 },
        styles: {
          display: "block",
          "background-color": "rgb(16, 16, 19)",
          "border-radius": "7px 7px 0px 0px",
        },
      }),
      no("blockquote", {
        classes: ["citacao"],
        rect: { x: 10, y: 60, width: 400, height: 60 },
        styles: {
          display: "block",
          "background-color": "rgb(20, 30, 50)",
          "border-radius": "0px 8px 8px 0px",
        },
      }),
      no("div", {
        classes: ["card"],
        rect: { x: 10, y: 140, width: 200, height: 100 },
        styles: {
          display: "block",
          "background-color": "rgb(24, 24, 27)",
          "border-radius": "12px",
        },
      }),
      no("span", {
        classes: ["pilula"],
        rect: { x: 10, y: 260, width: 90, height: 28 },
        styles: {
          display: "block",
          "background-color": "rgb(24, 24, 27)",
          "border-radius": "999px",
        },
      }),
      no("div", {
        classes: ["longhand"],
        rect: { x: 10, y: 310, width: 200, height: 80 },
        styles: {
          display: "block",
          "background-color": "rgb(24, 24, 27)",
          "border-top-left-radius": "16px",
          "border-bottom-right-radius": "4px",
        },
      }),
    ],
  });

const cornersOf = (node) => [
  node.rectangleTopLeftCornerRadius ?? node.cornerRadius ?? 0,
  node.rectangleTopRightCornerRadius ?? node.cornerRadius ?? 0,
  node.rectangleBottomRightCornerRadius ?? node.cornerRadius ?? 0,
  node.rectangleBottomLeftCornerRadius ?? node.cornerRadius ?? 0,
];

describe("fig corner radii", () => {
  test("captura guarda longhands de raio por canto", () => {
    for (const corner of [
      "top-left",
      "top-right",
      "bottom-right",
      "bottom-left",
    ])
      expect(CSS_PROPERTIES).toContain(`border-${corner}-radius`);
  });

  test("cascata sem navegador guarda longhand de canto", () => {
    const rules = parseCss(
      ".aba { border-radius: 7px 7px 0 0; border-top-left-radius: 9px; }",
    );
    const styles = computeStyles(
      { tag: "button", classes: ["aba"], attributes: {} },
      rules,
      {},
      {},
      {},
    );
    expect(styles["border-radius"]).toBe("7px 7px 0 0");
    expect(styles["border-top-left-radius"]).toBe("9px");
  });

  test("aba arredonda só em cima, blockquote só à direita", () => {
    const mensagem = decode(bundleWith(rootWith()));
    const aba = mensagem.nodeChanges.find((n) => n.name === "button.aba");
    expect(cornersOf(aba)).toEqual([7, 7, 0, 0]);
    const citacao = mensagem.nodeChanges.find(
      (n) => n.name === "blockquote.citacao",
    );
    expect(cornersOf(citacao)).toEqual([0, 8, 8, 0]);
  });

  test("uniforme segue igual e pílula clampa na metade da altura", () => {
    const mensagem = decode(bundleWith(rootWith()));
    const card = mensagem.nodeChanges.find((n) => n.name === "div.card");
    expect(cornersOf(card)).toEqual([12, 12, 12, 12]);
    const pilula = mensagem.nodeChanges.find((n) => n.name === "span.pilula");
    expect(cornersOf(pilula)).toEqual([14, 14, 14, 14]);
  });

  test("longhand por canto vence o shorthand ausente", () => {
    const mensagem = decode(bundleWith(rootWith()));
    const node = mensagem.nodeChanges.find((n) => n.name === "div.longhand");
    expect(cornersOf(node)).toEqual([16, 0, 4, 0]);
  });

  test("auditor reprova canto arredondado que o CSS não promete", () => {
    const root = rootWith();
    const mensagem = decode(bundleWith(root));
    const graph = {
      screens: [
        {
          route: "/",
          size: { name: "wide", width: 800, height: 600 },
          root,
        },
      ],
      components: [],
      entities: [],
    };
    const ok = buildFigNodeMap(figNodesOf(mensagem), null, graph);
    expect(ok.findings.filter((f) => f.field === "fig.radius")).toHaveLength(0);
    const aba = mensagem.nodeChanges.find((n) => n.name === "button.aba");
    aba.rectangleBottomLeftCornerRadius = 7;
    aba.rectangleBottomRightCornerRadius = 7;
    const mutated = buildFigNodeMap(figNodesOf(mensagem), null, graph);
    expect(
      mutated.findings.filter((f) => f.field === "fig.radius").length,
    ).toBeGreaterThan(0);
  });

  test("modelo colapsado 0×0 promete o raio do símbolo, não zero", () => {
    // Modelo do componente no grafo tem rect 0×0 e o símbolo sai
    // com tamanho real: clamp pela promessa colapsada prometia
    // 0/0/0/0 e reprovava 99 nós do lab html e 10 do tanstack no
    // CI do PR #45. A promessa sai sem clamp e o gate clampa
    // pela caixa emitida (pílula 999px vira metade da altura).
    const root = rootWith();
    const mensagem = decode(bundleWith(root));
    const collapsedRoot = structuredClone(root);
    for (const child of collapsedRoot.children)
      child.rect = { x: 0, y: 0, width: 0, height: 0 };
    const graph = {
      screens: [
        {
          route: "/",
          size: { name: "wide", width: 800, height: 600 },
          root: collapsedRoot,
        },
      ],
      components: [],
      entities: [],
    };
    const ok = buildFigNodeMap(figNodesOf(mensagem), null, graph);
    expect(ok.findings.filter((f) => f.field === "fig.radius")).toHaveLength(0);
    const aba = mensagem.nodeChanges.find((n) => n.name === "button.aba");
    aba.rectangleBottomLeftCornerRadius = 7;
    aba.rectangleBottomRightCornerRadius = 7;
    const mutated = buildFigNodeMap(figNodesOf(mensagem), null, graph);
    expect(
      mutated.findings.filter((f) => f.field === "fig.radius").length,
    ).toBeGreaterThan(0);
  });

  test("painel inativo colapsado dos dois lados não promete raio", () => {
    const root = no("body", {
      rect: { x: 0, y: 0, width: 800, height: 600 },
      children: [
        no("div", {
          classes: ["tab-painel"],
          hidden: true,
          rect: { x: 0, y: 0, width: 0, height: 0 },
          styles: {
            display: "block",
            "background-color": "rgb(24, 24, 27)",
            "border-radius": "16px",
          },
        }),
      ],
    });
    const mensagem = decode(bundleWith(root));
    const graph = {
      screens: [
        {
          route: "/",
          size: { name: "wide", width: 800, height: 600 },
          root,
        },
      ],
      components: [],
      entities: [],
    };
    const ok = buildFigNodeMap(figNodesOf(mensagem), null, graph);
    expect(ok.findings.filter((f) => f.field === "fig.radius")).toHaveLength(0);
  });
});
