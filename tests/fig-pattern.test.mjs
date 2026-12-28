// Grade de pontinhos (radial-gradient repetido com
// background-size em px: hero::after 24px, grafo/pdf 22px) vira
// filho VECTOR background-pattern com os pontos da grade, pai só
// com o fundo sólido. Antes background-size nem era capturado e o
// gradientPaint esticava um GRADIENT_RADIAL único na caixa
// inteira: borrão gigante no Figma em vez da grade.
import { describe, expect, test } from "bun:test";
import { CSS_PROPERTIES } from "../src/core/css.ts";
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

function subpaths(mensagem, index) {
  const bytes = Buffer.from(mensagem.blobs[index].bytes);
  let i = 0;
  let moves = 0;
  while (i < bytes.length) {
    const command = bytes[i++];
    if (command === 1) moves++;
    const points =
      command === 0 ? 0 : command === 3 ? 2 : command === 4 ? 3 : 1;
    i += points * 8;
  }
  return moves;
}

const guidKey = (guid) => `${guid.sessionID}:${guid.localID}`;

function patternChildOf(mensagem, parentName) {
  const parent = mensagem.nodeChanges.find((n) => n.name === parentName);
  return mensagem.nodeChanges.find(
    (n) =>
      n.name === "background-pattern" &&
      guidKey(n.parentIndex.guid) === guidKey(parent.guid),
  );
}

// Caixa do grafo: 220x154 com passo 22 -> centros em 11+22k:
// 10 colunas x 7 linhas = 70 pontos de raio 1.
const graphBox = () =>
  no("div", {
    classes: ["grafo"],
    rect: { x: 10, y: 10, width: 220, height: 154 },
    styles: {
      display: "block",
      "background-color": "rgb(16, 16, 19)",
      "background-image":
        "radial-gradient(rgba(255, 255, 255, 0.05) 1px, transparent 1.2px)",
      "background-size": "22px 22px",
    },
    children: [
      no("div", {
        classes: ["inner"],
        rect: { x: 30, y: 30, width: 50, height: 20 },
        styles: { display: "block" },
      }),
    ],
  });

// Hero::after: passo 24, ponto 0.65px via color-mix, sem cor de
// fundo própria. 240x120 -> centros em 12+24k: 10 x 5 = 50 pontos.
const heroDots = () =>
  no("div", {
    classes: ["pontos"],
    rect: { x: 10, y: 200, width: 240, height: 120 },
    styles: {
      display: "block",
      "background-image":
        "radial-gradient(color-mix(in srgb, rgb(228, 228, 231) 16%, transparent) 0.65px, transparent 0.65px)",
      "background-size": "24px 24px",
      opacity: "0.35",
      "mask-image": "linear-gradient(to bottom, black, transparent 76%)",
    },
  });

// Brilho radial sem background-size: continua GRADIENT_RADIAL.
const glow = () =>
  no("div", {
    classes: ["brilho"],
    rect: { x: 300, y: 10, width: 200, height: 100 },
    styles: {
      display: "block",
      "background-image":
        "radial-gradient(ellipse at 76% 7%, rgba(51, 153, 255, 0.14), transparent 30rem)",
    },
  });

const rootWith = () =>
  no("body", {
    rect: { x: 0, y: 0, width: 800, height: 600 },
    children: [graphBox(), heroDots(), glow()],
  });

describe("fig pattern", () => {
  test("captura guarda background-size/position/repeat", () => {
    expect(CSS_PROPERTIES).toContain("background-size");
    expect(CSS_PROPERTIES).toContain("background-position");
    expect(CSS_PROPERTIES).toContain("background-repeat");
    expect(CSS_PROPERTIES).toContain("mask-image");
  });

  test("grade vira background-pattern com os pontos, pai sem gradiente esticado", () => {
    const mensagem = decode(bundleWith(rootWith()));
    const grafo = mensagem.nodeChanges.find((n) => n.name === "div.grafo");
    // Pai só com o fundo sólido #101013, nenhum GRADIENT_*.
    expect(grafo.fillPaints).toHaveLength(1);
    expect(grafo.fillPaints[0].type).toBe("SOLID");
    const pattern = patternChildOf(mensagem, "div.grafo");
    expect(pattern).toBeDefined();
    expect(pattern.type).toBe("VECTOR");
    expect(subpaths(mensagem, pattern.fillGeometry[0].commandsBlob)).toBe(70);
    // Cor do ponto preservada (branco 5%).
    expect(pattern.fillPaints[0].type).toBe("SOLID");
    expect(pattern.fillPaints[0].opacity).toBeCloseTo(0.05, 2);
    // Pattern pinta atrás do filho real.
    const inner = mensagem.nodeChanges.find((n) => n.name === "div.inner");
    expect(pattern.parentIndex.position < inner.parentIndex.position).toBe(
      true,
    );

    const pontos = patternChildOf(mensagem, "div.pontos");
    expect(pontos).toBeDefined();
    expect(subpaths(mensagem, pontos.fillGeometry[0].commandsBlob)).toBe(50);
    const hero = mensagem.nodeChanges.find((n) => n.name === "div.pontos");
    expect(
      (hero.fillPaints ?? []).some((paint) =>
        paint.type.startsWith("GRADIENT"),
      ),
    ).toBe(false);
  });

  test("mask-image do hero vira fade GRADIENT_LINEAR nos pontos", () => {
    const mensagem = decode(bundleWith(rootWith()));
    const pontos = patternChildOf(mensagem, "div.pontos");
    expect(pontos).toBeDefined();
    const paint = pontos.fillPaints[0];
    expect(paint.type).toBe("GRADIENT_LINEAR");
    // Topo com o alfa do ponto (color-mix 16%), some em 76% e
    // continua transparente até o fim da caixa.
    expect(paint.stops[0].position).toBe(0);
    expect(paint.stops[0].color.a).toBeCloseTo(0.16, 2);
    expect(paint.stops[1].position).toBeCloseTo(0.76, 2);
    expect(paint.stops[1].color.a).toBe(0);
    expect(paint.stops.at(-1).position).toBe(1);
    expect(paint.stops.at(-1).color.a).toBe(0);
    // Sem máscara (grafo) o fill segue sólido.
    const grafo = patternChildOf(mensagem, "div.grafo");
    expect(grafo.fillPaints[0].type).toBe("SOLID");
  });

  test("auditor reprova fade da máscara removido dos pontos", () => {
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
    expect(ok.findings.filter((f) => f.field === "fig.pattern")).toHaveLength(
      0,
    );
    for (const node of mensagem.nodeChanges) {
      if (node.name === "background-pattern")
        node.fillPaints = [
          {
            type: "SOLID",
            color: { r: 1, g: 1, b: 1, a: 1 },
            opacity: 0.16,
            visible: true,
            blendMode: "NORMAL",
          },
        ];
    }
    const mutated = buildFigNodeMap(figNodesOf(mensagem), null, graph);
    expect(mutated.findings.some((f) => f.field === "fig.pattern")).toBe(true);
  });

  test("brilho radial sem background-size continua gradiente", () => {
    const mensagem = decode(bundleWith(rootWith()));
    const brilho = mensagem.nodeChanges.find((n) => n.name === "div.brilho");
    expect(brilho.fillPaints[0].type).toBe("GRADIENT_RADIAL");
    expect(patternChildOf(mensagem, "div.brilho")).toBeUndefined();
  });

  test("auditor reprova .fig sem o background-pattern prometido", () => {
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
    expect(ok.findings.filter((f) => f.field === "fig.pattern")).toHaveLength(
      0,
    );
    mensagem.nodeChanges = mensagem.nodeChanges.filter(
      (n) => n.name !== "background-pattern",
    );
    const mutated = buildFigNodeMap(figNodesOf(mensagem), null, graph);
    expect(mutated.findings.some((f) => f.field === "fig.pattern")).toBe(true);
  });
});
