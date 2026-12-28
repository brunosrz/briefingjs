// Borda de um lado só (border-bottom do header .topo, border-top
// do footer, aba ativa do editor): o computed style entrega
// border-width/border-style como lista por lado ("0px 0px 1px" /
// "none none solid") e o emissor lia só o primeiro token —
// border-bottom sumia e border-top virava borda nos 4 lados.
// Sem navegador, o shorthand border-bottom expandia pra
// border-width/style/color genéricos: também 4 lados.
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

const guidKey = (guid) => `${guid.sessionID}:${guid.localID}`;

function sideChildrenOf(mensagem, parentName) {
  const parent = mensagem.nodeChanges.find((n) => n.name === parentName);
  return mensagem.nodeChanges.filter(
    (n) =>
      /^border-(top|right|bottom|left)$/.test(n.name ?? "") &&
      guidKey(n.parentIndex.guid) === guidKey(parent.guid),
  );
}

// Header com border-bottom (computed por lado, como o navegador
// entrega), footer com border-top, card com borda uniforme e aba
// de texto com border-bottom via longhands.
const rootWith = () =>
  no("body", {
    rect: { x: 0, y: 0, width: 800, height: 600 },
    children: [
      no("header", {
        classes: ["topo"],
        rect: { x: 0, y: 0, width: 800, height: 64 },
        styles: {
          display: "block",
          "background-color": "rgb(16, 16, 19)",
          "border-width": "0px 0px 1px",
          "border-style": "none none solid",
          "border-color":
            "rgb(250, 250, 250) rgb(250, 250, 250) rgb(45, 45, 50) rgb(250, 250, 250)",
        },
      }),
      no("footer", {
        classes: ["rodape"],
        rect: { x: 0, y: 500, width: 800, height: 80 },
        styles: {
          display: "block",
          "border-width": "1px 0px 0px",
          "border-style": "solid none none",
          "border-color": "rgb(45, 45, 50)",
        },
      }),
      no("div", {
        classes: ["card"],
        rect: { x: 10, y: 100, width: 200, height: 100 },
        styles: {
          display: "block",
          "border-width": "1px",
          "border-style": "solid",
          "border-color": "rgb(45, 45, 50)",
        },
      }),
      no("button", {
        classes: ["aba"],
        text: "briefing.ts",
        rect: { x: 10, y: 220, width: 120, height: 36 },
        styles: {
          display: "block",
          color: "rgb(250, 250, 250)",
          "font-size": "13px",
          padding: "8px 12px",
          "border-bottom-width": "2px",
          "border-bottom-style": "solid",
          "border-bottom-color": "rgb(51, 153, 255)",
        },
      }),
    ],
  });

describe("fig border sides", () => {
  test("captura guarda longhands de borda por lado", () => {
    for (const side of ["top", "right", "bottom", "left"])
      for (const part of ["width", "style", "color"])
        expect(CSS_PROPERTIES).toContain(`border-${side}-${part}`);
  });

  test("cascata sem navegador expande border-bottom só pro lado", () => {
    const rules = parseCss(
      ".topo { border-bottom: 1px solid #2d2d32; } .card { border: 1px solid #2d2d32; border-bottom: none; }",
    );
    const element = { tag: "header", classes: ["topo"], attributes: {} };
    const styles = computeStyles(element, rules, {}, {}, {});
    expect(styles["border-bottom-width"]).toBe("1px");
    expect(styles["border-bottom-style"]).toBe("solid");
    expect(styles["border-bottom-color"]).toBe("#2d2d32");
    expect(styles["border-width"]).toBeUndefined();
    const card = computeStyles(
      { tag: "div", classes: ["card"], attributes: {} },
      rules,
      {},
      {},
      {},
    );
    expect(card["border-width"]).toBe("1px");
    expect(card["border-bottom-style"]).toBe("none");
    expect(card["border-bottom-width"]).toBe("0px");
  });

  test("border-bottom vira faixa só embaixo, sem stroke nos 4 lados", () => {
    const mensagem = decode(bundleWith(rootWith()));
    const topo = mensagem.nodeChanges.find((n) => n.name === "header.topo");
    expect(topo.strokePaints ?? []).toHaveLength(0);
    const sides = sideChildrenOf(mensagem, "header.topo");
    expect(sides.map((n) => n.name)).toEqual(["border-bottom"]);
    expect(sides[0].size).toEqual({ x: 800, y: 1 });
    expect(sides[0].transform.m02).toBe(0);
    expect(sides[0].transform.m12).toBe(63);
    // Cor do lado (#2d2d32), não o currentColor dos lados sem borda.
    expect(sides[0].fillPaints[0].color.r).toBeCloseTo(45 / 255, 2);
  });

  test("border-top vira faixa só em cima", () => {
    const mensagem = decode(bundleWith(rootWith()));
    const rodape = mensagem.nodeChanges.find((n) => n.name === "footer.rodape");
    expect(rodape.strokePaints ?? []).toHaveLength(0);
    const sides = sideChildrenOf(mensagem, "footer.rodape");
    expect(sides.map((n) => n.name)).toEqual(["border-top"]);
    expect(sides[0].size).toEqual({ x: 800, y: 1 });
    expect(sides[0].transform.m12).toBe(0);
  });

  test("borda uniforme segue stroke do frame, sem faixas", () => {
    const mensagem = decode(bundleWith(rootWith()));
    const card = mensagem.nodeChanges.find((n) => n.name === "div.card");
    expect(card.strokePaints).toHaveLength(1);
    expect(card.strokeWeight).toBe(1);
    expect(sideChildrenOf(mensagem, "div.card")).toHaveLength(0);
  });

  test("aba de texto com border-bottom ganha faixa no wrapper", () => {
    const mensagem = decode(bundleWith(rootWith()));
    const sides = sideChildrenOf(mensagem, "button.aba");
    expect(sides.map((n) => n.name)).toEqual(["border-bottom"]);
    expect(sides[0].size).toEqual({ x: 120, y: 2 });
    expect(sides[0].transform.m12).toBe(34);
    expect(sides[0].fillPaints[0].color.b).toBeCloseTo(1, 2);
  });

  test("painel inativo oculto 0×0 não promete faixa de comprimento zero", () => {
    // No lab html os painéis inativos do playground colapsam pra
    // 0×0 na tela: o emissor pula a faixa sem comprimento e o
    // gate cobrava 490 nós ocultos. O símbolo mantém tamanho
    // real e segue conferido; a caixa colapsada, não.
    const root = no("body", {
      rect: { x: 0, y: 0, width: 800, height: 600 },
      children: [
        no("div", {
          classes: ["pg-topo"],
          hidden: true,
          rect: { x: 0, y: 0, width: 0, height: 0 },
          styles: {
            display: "flex",
            "border-width": "0px 0px 1px",
            "border-style": "none none solid",
            "border-bottom-width": "1px",
            "border-bottom-style": "solid",
            "border-bottom-color": "rgb(43, 43, 49)",
          },
          children: [
            no("span", {
              classes: ["pg-titulo"],
              text: "editor",
              hidden: true,
              rect: { x: 0, y: 0, width: 0, height: 0 },
              styles: { "font-size": "13px" },
            }),
          ],
        }),
        no("p", {
          classes: ["dica"],
          text: "status",
          hidden: true,
          rect: { x: 0, y: 0, width: 0, height: 0 },
          styles: {
            "font-size": "12px",
            "border-top-width": "1px",
            "border-top-style": "solid",
            "border-top-color": "rgb(43, 43, 49)",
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
    expect(ok.findings.filter((f) => f.field === "fig.border")).toHaveLength(0);
  });

  test("auditor reprova .fig sem a faixa de borda prometida", () => {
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
    expect(ok.findings.filter((f) => f.field === "fig.border")).toHaveLength(0);
    mensagem.nodeChanges = mensagem.nodeChanges.filter(
      (n) => !/^border-(top|right|bottom|left)$/.test(n.name ?? ""),
    );
    const mutated = buildFigNodeMap(figNodesOf(mensagem), null, graph);
    expect(mutated.findings.some((f) => f.field === "fig.border")).toBe(true);
  });
});
