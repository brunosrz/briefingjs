// Auto Layout sempre onde a geometria capturada prova que ele
// reproduz o layout (Bruno, 2026-12-29), e fundo da tela no
// fill do proprio frame, nunca retangulo screen-background.
import { describe, expect, test } from "bun:test";

function node(tag, extra = {}) {
  return { tag, classes: [], styles: {}, children: [], ...extra };
}
const rect = (x, y, width, height) => ({ x, y, width, height });

function bundle(rootChildren) {
  return {
    version: 1,
    generatedAt: "2026-12-29T00:00:00.000Z",
    captureMode: "browser",
    project: { folder: "labs/html", name: "html", framework: "html" },
    theme: {
      light: { "--page": "#fafafa" },
      dark: { "--page": "#111113" },
      libraryVars: [],
    },
    components: [],
    library: [],
    screens: [
      {
        route: "/",
        title: "briefingjs",
        size: { name: "wide·dark·pt-BR", width: 800, height: 600 },
        themeName: "dark",
        language: "pt-BR",
        root: node("body", {
          rect: rect(0, 0, 800, 600),
          styles: { display: "block", "background-color": "rgb(17,17,19)" },
          children: rootChildren,
        }),
      },
    ],
    analysis: { meta: {}, resources: [], css: {} },
    warnings: [],
  };
}

async function nodesOf(rootChildren) {
  const { bundleToMessage } = await import("../src/emit/fig-bundle.ts");
  return bundleToMessage(bundle(rootChildren)).nodeChanges;
}

describe("auto layout provado pela geometria", () => {
  test("fundo no frame, sem screen-background", async () => {
    const nodes = await nodesOf([]);
    expect(nodes.some((n) => n.name === "screen-background")).toBe(false);
    const frame = nodes.find((n) => n.type === "FRAME" && n.name.includes("·"));
    expect(frame.fillPaints).toHaveLength(1);
    expect(frame.fillPaints[0].color.r).toBeCloseTo(0x11 / 255, 4);
  });

  test("flex row com padding/gap/alinhamento vira HORIZONTAL", async () => {
    const nodes = await nodesOf([
      node("div", {
        classes: ["row"],
        rect: rect(0, 0, 400, 100),
        styles: {
          display: "flex",
          "flex-direction": "row",
          "justify-content": "flex-start",
          "align-items": "center",
          gap: "20px",
          padding: "10px 16px",
        },
        children: [
          node("div", {
            classes: ["a"],
            rect: rect(16, 30, 100, 40),
            styles: { display: "block" },
          }),
          node("div", {
            classes: ["b"],
            rect: rect(136, 20, 80, 60),
            styles: { display: "block" },
          }),
        ],
      }),
    ]);
    const row = nodes.find((n) => n.name?.includes("row"));
    expect(row.stackMode).toBe("HORIZONTAL");
    expect(row.stackSpacing).toBe(20);
    expect(row.stackHorizontalPadding).toBe(16);
    expect(row.stackVerticalPadding).toBe(10);
    expect(row.stackPaddingRight).toBe(16);
    expect(row.stackPaddingBottom).toBe(10);
    expect(row.stackCounterAlignItems).toBe("CENTER");
    expect(row.stackPrimarySizing).toBe("FIXED");
    expect(row.stackCounterSizing).toBe("FIXED");
  });

  test("flex column e grid de uma coluna viram VERTICAL; grid 2 colunas vira wrap", async () => {
    const nodes = await nodesOf([
      node("div", {
        classes: ["col"],
        rect: rect(0, 0, 300, 200),
        styles: {
          display: "flex",
          "flex-direction": "column",
          gap: "12px",
          padding: "8px",
        },
        children: [
          node("div", {
            classes: ["a"],
            rect: rect(8, 8, 284, 50),
            styles: { display: "block" },
          }),
          node("div", {
            classes: ["b"],
            rect: rect(8, 70, 284, 50),
            styles: { display: "block" },
          }),
        ],
      }),
      node("div", {
        classes: ["grid"],
        rect: rect(0, 220, 320, 160),
        styles: {
          display: "grid",
          "grid-template-columns": "150px 150px",
          gap: "20px",
        },
        children: [0, 1, 2, 3].map((i) =>
          node("div", {
            classes: [`cell-${i}`],
            rect: rect((i % 2) * 170, 220 + Math.floor(i / 2) * 90, 150, 70),
            styles: { display: "block" },
          }),
        ),
      }),
    ]);
    const col = nodes.find((n) => n.name?.includes("col"));
    expect(col.stackMode).toBe("VERTICAL");
    expect(col.stackSpacing).toBe(12);
    const grid = nodes.find((n) => n.name?.includes("grid"));
    expect(grid.stackMode).toBe("HORIZONTAL");
    expect(grid.stackWrap).toBe("WRAP");
    expect(grid.stackSpacing).toBe(20);
    expect(grid.stackCounterSpacing).toBe(20);
  });

  test("block empilhado vira VERTICAL e absoluto sai do fluxo", async () => {
    const nodes = await nodesOf([
      node("section", {
        classes: ["stack"],
        rect: rect(0, 0, 400, 300),
        styles: { display: "block", padding: "24px" },
        children: [
          node("h2", {
            text: "Titulo",
            rect: rect(24, 24, 352, 40),
            styles: { display: "block", "font-size": "32px" },
          }),
          node("p", {
            text: "Texto",
            rect: rect(24, 80, 352, 24),
            styles: { display: "block", "font-size": "16px" },
          }),
          node("div", {
            classes: ["badge"],
            rect: rect(340, 10, 40, 20),
            styles: { display: "block", position: "absolute" },
          }),
        ],
      }),
    ]);
    const stack = nodes.find((n) => n.name?.includes("stack"));
    expect(stack.stackMode).toBe("VERTICAL");
    const badge = nodes.find((n) => n.name?.includes("badge"));
    expect(badge.stackPositioning).toBe("ABSOLUTE");
  });

  test("frame da tela envolve o conteudo: VERTICAL hug na altura, largura fixa do breakpoint", async () => {
    const nodes = await nodesOf([]);
    const frame = nodes.find((n) => n.type === "FRAME" && n.name.includes("·"));
    expect(frame.stackMode).toBe("VERTICAL");
    expect(frame.stackPrimarySizing).toBe("RESIZE_TO_FIT");
    expect(frame.stackCounterSizing).toBe("FIXED");
    expect(frame.stackSpacing).toBe(0);
  });

  test("container block: altura hug, largura fill (nao hug por coincidencia)", async () => {
    const nodes = await nodesOf([
      node("section", {
        classes: ["stack"],
        rect: rect(0, 0, 400, 140),
        styles: { display: "block", padding: "24px" },
        children: [
          node("div", {
            classes: ["a"],
            rect: rect(24, 24, 352, 40),
            styles: { display: "block" },
          }),
          node("div", {
            classes: ["b"],
            rect: rect(24, 80, 352, 36),
            styles: { display: "block" },
          }),
        ],
      }),
    ]);
    const stack = nodes.find((n) => n.name?.includes("stack"));
    expect(stack.stackMode).toBe("VERTICAL");
    // Altura = padding + filhos + gap exatos: hug reproduz o tamanho.
    expect(stack.stackPrimarySizing).toBe("RESIZE_TO_FIT");
    // Largura de block e fill: coincidencia geometrica nao vira
    // hug (issue #55 bloco 5), senao redimensionar o pai/EN
    // encolheria a secao pro conteudo.
    expect(stack.stackCounterSizing).toBe("FIXED");
  });

  test("wrap abraça a altura das linhas mas a largura que quebra segue fixa", async () => {
    const nodes = await nodesOf([
      node("div", {
        classes: ["grid"],
        rect: rect(0, 0, 320, 160),
        styles: {
          display: "grid",
          "grid-template-columns": "150px 150px",
          gap: "20px",
        },
        children: [0, 1, 2, 3].map((i) =>
          node("div", {
            classes: [`cell-${i}`],
            rect: rect((i % 2) * 170, Math.floor(i / 2) * 90, 150, 70),
            styles: { display: "block" },
          }),
        ),
      }),
    ]);
    const grid = nodes.find((n) => n.name?.includes("grid"));
    expect(grid.stackWrap).toBe("WRAP");
    expect(grid.stackPrimarySizing).toBe("FIXED");
    expect(grid.stackCounterSizing).toBe("RESIZE_TO_FIT");
  });

  test("folga distribuida (space-between) nao vira hug: encolheria o container", async () => {
    const nodes = await nodesOf([
      node("div", {
        classes: ["bar"],
        rect: rect(0, 0, 400, 48),
        styles: {
          display: "flex",
          "justify-content": "space-between",
          "align-items": "center",
          padding: "0px 16px",
        },
        children: [
          node("div", {
            classes: ["a"],
            rect: rect(16, 14, 80, 20),
            styles: { display: "block" },
          }),
          node("div", {
            classes: ["b"],
            rect: rect(304, 14, 80, 20),
            styles: { display: "block" },
          }),
        ],
      }),
    ]);
    const bar = nodes.find((n) => n.name?.includes("bar"));
    expect(bar.stackMode).toBe("HORIZONTAL");
    expect(bar.stackPrimarySizing).toBe("FIXED");
    expect(bar.stackCounterSizing).toBe("FIXED");
  });

  test("z-index divergente da ordem de fluxo nao vira Auto Layout e pintura CSS se mantem", async () => {
    const nodes = await nodesOf([
      node("section", {
        classes: ["hero"],
        rect: rect(0, 0, 1092, 800),
        styles: {
          display: "grid",
          gap: "32px",
          padding: "64px 0px 80px",
          position: "relative",
        },
        children: [
          node("div", {
            classes: ["glow"],
            rect: rect(-174, 0, 1440, 800),
            styles: { display: "block", position: "absolute", "z-index": "-1" },
          }),
          node("div", {
            classes: ["copy"],
            rect: rect(0, 72, 556, 640),
            styles: { display: "block", position: "relative", "z-index": "1" },
          }),
          node("div", {
            classes: ["visual"],
            rect: rect(588, 187, 504, 410),
            styles: { display: "grid", position: "relative" },
          }),
        ],
      }),
    ]);
    const hero = nodes.find((n) => n.name?.includes("hero"));
    // copy z=1 antes de visual z=auto no DOM: camada do auto
    // layout inverteria a pintura CSS — frame livre.
    expect(hero.stackMode).toBeUndefined();
    const glow = nodes.find((n) => n.name?.includes("glow"));
    const copy = nodes.find((n) => n.name?.includes("copy"));
    const visual = nodes.find((n) => n.name?.includes("visual"));
    expect(glow.parentIndex.position < visual.parentIndex.position).toBe(true);
    expect(visual.parentIndex.position < copy.parentIndex.position).toBe(true);
  });

  test("geometria que auto layout nao reproduz nao liga stackMode", async () => {
    const nodes = await nodesOf([
      node("div", {
        classes: ["overlap"],
        rect: rect(0, 0, 400, 200),
        styles: { display: "flex", gap: "10px" },
        children: [
          node("div", {
            classes: ["a"],
            rect: rect(0, 0, 200, 100),
            styles: { display: "block" },
          }),
          node("div", {
            classes: ["b"],
            rect: rect(50, 50, 200, 100),
            styles: { display: "block" },
          }),
        ],
      }),
    ]);
    const overlap = nodes.find((n) => n.name?.includes("overlap"));
    expect(overlap.stackMode ?? "NONE").toBe("NONE");
  });

  // Bruno, 2026-12-29: codigo/builder diz o que e auto e o que
  // nao e. flex-wrap:wrap em uma linha so continua wrap (a quebra
  // existe no CSS, so nao aconteceu nesta largura).
  test("flex wrap de linha unica liga HORIZONTAL WRAP", async () => {
    const nodes = await nodesOf([
      node("div", {
        classes: ["abas"],
        rect: rect(0, 0, 600, 44),
        styles: {
          display: "flex",
          "flex-wrap": "wrap",
          "align-items": "center",
          gap: "8px 10px",
          padding: "6px 12px",
        },
        children: [
          node("div", {
            classes: ["a"],
            rect: rect(12, 12, 100, 20),
            styles: { display: "block" },
          }),
          node("div", {
            classes: ["b"],
            rect: rect(122, 7, 80, 30),
            styles: { display: "block" },
          }),
          node("div", {
            classes: ["c"],
            rect: rect(212, 12, 60, 20),
            styles: { display: "block" },
          }),
        ],
      }),
    ]);
    const abas = nodes.find((n) => n.name?.includes("abas"));
    expect(abas.stackMode).toBe("HORIZONTAL");
    expect(abas.stackWrap).toBe("WRAP");
    expect(abas.stackSpacing).toBe(10);
    expect(abas.stackCounterSpacing).toBe(8);
  });

  test("wrap agrupa linha por sobreposicao, nao pelo topo igual", async () => {
    const nodes = await nodesOf([
      node("div", {
        classes: ["grade"],
        rect: rect(0, 0, 340, 120),
        styles: {
          display: "flex",
          "flex-wrap": "wrap",
          "align-items": "center",
          gap: "10px",
          padding: "10px",
        },
        children: [
          node("div", {
            classes: ["a"],
            rect: rect(10, 20, 150, 30),
            styles: { display: "block" },
          }),
          node("div", {
            classes: ["b"],
            rect: rect(170, 10, 150, 50),
            styles: { display: "block" },
          }),
          node("div", {
            classes: ["c"],
            rect: rect(10, 75, 150, 30),
            styles: { display: "block" },
          }),
          node("div", {
            classes: ["d"],
            rect: rect(170, 70, 150, 40),
            styles: { display: "block" },
          }),
        ],
      }),
    ]);
    const grade = nodes.find((n) => n.name?.includes("grade"));
    expect(grade.stackMode).toBe("HORIZONTAL");
    expect(grade.stackWrap).toBe("WRAP");
  });

  // Flutuante (controle do PDF): pai em auto layout, filho
  // absoluto com posicao exata e ignorar layout automatico.
  test("flutuante absoluto ignora o auto layout do pai", async () => {
    const nodes = await nodesOf([
      node("div", {
        classes: ["corpo-pdf"],
        rect: rect(0, 0, 800, 560),
        styles: {
          display: "flex",
          "justify-content": "center",
          "align-items": "center",
        },
        children: [
          node("div", {
            classes: ["pagina"],
            rect: rect(86, 26, 628, 508),
            styles: { display: "block" },
          }),
          node("div", {
            classes: ["controles"],
            rect: rect(192, 504, 416, 38),
            styles: {
              display: "flex",
              position: "absolute",
              gap: "6px",
              padding: "6px",
            },
            children: [
              node("button", {
                classes: ["ant"],
                text: "Anterior",
                rect: rect(198, 510, 100, 26),
                styles: { display: "block", padding: "5px 10px" },
              }),
              node("button", {
                classes: ["prox"],
                text: "Proxima",
                rect: rect(304, 510, 100, 26),
                styles: { display: "block", padding: "5px 10px" },
              }),
            ],
          }),
        ],
      }),
    ]);
    const corpo = nodes.find((n) => n.name?.includes("corpo-pdf"));
    expect(corpo.stackMode).toBe("HORIZONTAL");
    const controles = nodes.find((n) => n.name?.includes("controles"));
    expect(controles.stackPositioning).toBe("ABSOLUTE");
    expect(controles.transform.m02).toBe(192);
    expect(controles.transform.m12).toBe(504);
    expect(controles.stackMode).toBe("HORIZONTAL");
  });

  // Box com elementos em posicoes proprias: frame sem auto layout.
  test("box de posicoes proprias fica sem auto layout", async () => {
    const nodes = await nodesOf([
      node("div", {
        classes: ["palco"],
        rect: rect(0, 0, 500, 300),
        styles: { display: "block", position: "relative" },
        children: [
          node("div", {
            classes: ["anel"],
            rect: rect(40, 30, 200, 200),
            styles: { display: "block", position: "absolute" },
          }),
          node("div", {
            classes: ["cartao"],
            rect: rect(180, 90, 240, 140),
            styles: { display: "block", position: "absolute" },
          }),
          node("div", {
            classes: ["selo"],
            rect: rect(400, 20, 60, 60),
            styles: { display: "block", position: "absolute" },
          }),
        ],
      }),
    ]);
    const palco = nodes.find((n) => n.name?.includes("palco"));
    expect(palco.stackMode ?? "NONE").toBe("NONE");
  });

  test("margin auto empurrando pra direita vira grow no anterior", async () => {
    const nodes = await nodesOf([
      node("div", {
        classes: ["topo"],
        rect: rect(0, 0, 800, 44),
        styles: {
          display: "flex",
          "flex-wrap": "wrap",
          "align-items": "center",
          gap: "8px 10px",
          padding: "6px 12px",
        },
        children: [
          node("div", {
            classes: ["pontos"],
            rect: rect(12, 17, 44, 10),
            styles: { display: "block" },
          }),
          node("span", {
            classes: ["titulo"],
            text: "~/playground",
            rect: rect(66, 12, 200, 20),
            styles: { display: "block", "font-size": "14px" },
          }),
          node("span", {
            classes: ["acoes"],
            rect: rect(628, 8, 160, 28),
            styles: { display: "flex", "margin-left": "352px" },
            children: [
              node("button", {
                classes: ["ok"],
                text: "OK",
                rect: rect(628, 8, 160, 28),
                styles: { display: "block", padding: "5px 10px" },
              }),
            ],
          }),
        ],
      }),
    ]);
    const topo = nodes.find((n) => n.name?.includes("topo"));
    expect(topo.stackMode).toBe("HORIZONTAL");
    expect(topo.stackSpacing).toBe(10);
    const titulo = nodes.find((n) => n.name?.includes("titulo"));
    expect(titulo.stackChildPrimaryGrow).toBe(1);
    const acoes = nodes.find((n) => n.name?.includes("acoes"));
    expect(acoes.stackPositioning ?? "AUTO").toBe("AUTO");
  });

  test("tabela e fluxo e margem de block vira padding", async () => {
    const nodes = await nodesOf([
      node("table", {
        classes: ["repos"],
        rect: rect(0, 0, 600, 120),
        styles: { display: "table" },
        children: [
          node("tbody", {
            rect: rect(0, 0, 600, 120),
            styles: { display: "table-row-group" },
            children: [0, 1].map((row) =>
              node("tr", {
                rect: rect(0, row * 60, 600, 60),
                styles: { display: "table-row" },
                children: [0, 1].map((col) =>
                  node("td", {
                    text: `c${row}${col}`,
                    rect: rect(col * 300, row * 60, 300, 60),
                    styles: { display: "table-cell" },
                  }),
                ),
              }),
            ),
          }),
        ],
      }),
      node("section", {
        classes: ["secao"],
        rect: rect(0, 200, 600, 300),
        styles: { display: "block", padding: "0px 32px" },
        children: [
          node("h2", {
            text: "Titulo",
            rect: rect(32, 240, 400, 40),
            styles: { display: "block", "font-size": "32px" },
          }),
          node("p", {
            text: "Texto",
            rect: rect(32, 300, 400, 24),
            styles: { display: "block" },
          }),
          node("p", {
            text: "Outro",
            rect: rect(32, 360, 400, 24),
            styles: { display: "block" },
          }),
        ],
      }),
    ]);
    expect(nodes.find((n) => n.name?.includes("repos")).stackMode).toBe(
      "VERTICAL",
    );
    expect(
      nodes
        .filter((n) => n.name === "tr")
        .every((n) => n.stackMode === "HORIZONTAL"),
    ).toBe(true);
    const secao = nodes.find((n) => n.name?.includes("secao"));
    // margem variavel entre filhos vira wrapper margin em fluxo
    expect(nodes.some((n) => n.name === "margin" && n.stackMode)).toBe(true);
    expect(secao.stackMode).toBe("VERTICAL");
    expect(secao.stackVerticalPadding).toBe(40);
    expect(secao.stackSpacing).toBe(20);
  });
});

describe("wrapper margin em wrap", () => {
  test("respiro contrario na segunda linha mantem y da linha", async () => {
    const item = (cls, y, height) =>
      node("div", {
        classes: [cls],
        rect: rect(0, y, 300, height),
        styles: { display: "block" },
      });
    const nodes = await nodesOf([
      node("form", {
        classes: ["grade"],
        rect: rect(0, 0, 300, 220),
        styles: { display: "grid", gap: "10px" },
        children: [item("a", 0, 100), item("b", 110, 50), item("c", 172, 40)],
      }),
    ]);
    const c = nodes.find((n) => n.name?.includes(".c"));
    const byGuid = new Map(
      nodes.map((n) => [`${n.guid.sessionID}:${n.guid.localID}`, n]),
    );
    let y = 0;
    let current = c;
    while (current?.transform) {
      y += current.transform.m12 ?? 0;
      const parent = current.parentIndex?.guid;
      current = parent
        ? byGuid.get(`${parent.sessionID}:${parent.localID}`)
        : undefined;
      if (current?.name?.includes("grade")) {
        y += current.transform?.m12 ?? 0;
        break;
      }
    }
    expect(y).toBe(172);
  });
});

describe("grid de colunas dentro de pai com borda", () => {
  test("borda nao conta duas vezes e linha unica de grid nao quebra", async () => {
    const nodes = await nodesOf([
      node("div", {
        classes: ["janela"],
        rect: rect(0, 0, 1092, 406),
        styles: {
          display: "block",
          border: "1px solid #2b2b31",
          "border-width": "1px",
          "border-style": "solid",
          "border-color": "#2b2b31",
        },
        children: [
          node("div", {
            classes: ["topo"],
            rect: rect(1, 1, 1090, 44),
            styles: { display: "block" },
          }),
          node("div", {
            classes: ["grade"],
            rect: rect(1, 45, 1090, 360),
            styles: {
              display: "grid",
              "grid-template-columns": "545px 545px",
            },
            children: [
              node("div", {
                classes: ["fonte"],
                rect: rect(1, 45, 545, 360),
                styles: { display: "block" },
              }),
              node("div", {
                classes: ["preview"],
                rect: rect(546, 45, 545, 360),
                styles: { display: "block" },
              }),
            ],
          }),
        ],
      }),
    ]);
    const janela = nodes.find((n) => n.name?.includes("janela"));
    // bordersTakeSpace: o Figma ja recua o conteudo pela borda;
    // padding do stack e so o padding CSS (0), senao a grade
    // encolhe 2px e a segunda coluna cai pra linha de baixo.
    expect(janela.bordersTakeSpace).toBe(true);
    expect(janela.stackHorizontalPadding).toBe(0);
    expect(janela.stackPaddingRight).toBe(0);
    expect(janela.stackVerticalPadding).toBe(0);
    expect(janela.stackPaddingBottom).toBe(0);
    const grade = nodes.find((n) => n.name?.includes("grade"));
    expect(grade.stackMode).toBe("HORIZONTAL");
    // Coluna de grid nao e wrap: item nao refluia pra baixo.
    expect(grade.stackWrap).toBe("NO_WRAP");
    const preview = nodes.find((n) => n.name?.includes("preview"));
    expect(preview.transform.m02).toBe(545);
    expect(preview.transform.m12).toBe(0);
  });
});
