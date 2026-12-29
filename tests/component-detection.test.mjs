import { describe, expect, test } from "bun:test";
import { loadContract } from "./helpers/contract.mjs";

const { annotateConstantColors, detectComponents } = await loadContract(
  "../src/core/components.ts",
);

function node(tag, extra = {}) {
  return { tag, classes: [], styles: {}, children: [], ...extra };
}

function screen(themeName) {
  return {
    route: "/",
    title: "lab",
    size: { name: "wide", width: 1366, height: 800 },
    themeName,
    language: "pt-BR",
    root: node("body", {
      children: [
        node("header", {
          classes: ["topo"],
          children: [
            node("nav", {
              children: [
                node("a", { text: "Sobre" }),
                node("a", { text: "Labs" }),
              ],
            }),
          ],
        }),
        node("main", {
          id: "inicio",
          children: [
            node("section", {
              id: "playground",
              children: [
                node("h2", { text: "Playground" }),
                node("div", {
                  classes: ["abas"],
                  children: [
                    node("button", { text: "editor" }),
                    node("button", { text: "terminal" }),
                  ],
                }),
              ],
            }),
            node("section", {
              id: "projetos",
              children: [
                node("h2", { text: "Projetos" }),
                node("article", {
                  classes: ["projeto-card"],
                  children: [
                    node("h3", { text: "Vectora" }),
                    node("p", { text: "x" }),
                  ],
                }),
              ],
            }),
          ],
        }),
        node("footer", {
          children: [
            node("div", {
              children: [
                node("span", { text: "brunosrz" }),
                node("span", { text: "2026" }),
              ],
            }),
          ],
        }),
      ],
    }),
  };
}

describe("detecção de componentes no bundle real", () => {
  test("main é região da página, não componente: seções viram componentes nomeados", () => {
    const components = detectComponents([screen("light"), screen("dark")]);
    const names = components.map((component) => component.name);
    // Bundle real 2026-12-28: Inicio/Inicio2/Inicio3 engoliam a página
    // inteira e Playground/Projetos nunca viravam componente.
    expect(names).not.toContain("Inicio");
    expect(names.some((name) => /^Inicio\d+$/.test(name))).toBe(false);
    expect(names).toContain("Playground");
    expect(names).toContain("Projetos");
    expect(names).toContain("Header");
  });

  test("mesma identidade em estado/tema distinto é um componente só, não Playground2/Topo2", () => {
    const state = screen("dark");
    // Estado de aba muda a estrutura capturada do Playground e o
    // tema muda a do header: assinatura difere, identidade não.
    state.root.children[1].children[0].children.push(
      node("div", {
        classes: ["saida"],
        children: [node("span", { text: "ok" })],
      }),
    );
    state.root.children[0].children.push(
      node("button", { classes: ["tema"], text: "tema" }),
    );
    const components = detectComponents([
      screen("light"),
      screen("light"),
      state,
      structuredClone(state),
    ]);
    const names = components.map((component) => component.name);
    expect(names.filter((name) => name.startsWith("Playground"))).toEqual([
      "Playground",
    ]);
    expect(names.filter((name) => name.startsWith("Header"))).toEqual([
      "Header",
    ]);
    const playground = components.find(
      (component) => component.name === "Playground",
    );
    expect(playground.occurrences).toBe(4);
  });

  test("landmark sem marcador nomeia pelo papel, sem ComBloco nem índice", () => {
    const components = detectComponents([screen("light"), screen("dark")]);
    const names = components.map((component) => component.name);
    // Bundle real: RodapeComBloco6 — forma dos filhos + índice do grupo
    // não é identidade; footer repetido é o rodapé da página.
    expect(names).toContain("Footer");
    expect(names.some((name) => /ComBloco\d*$/.test(name))).toBe(false);
  });
});

describe("constância de cor estado dark × base light", () => {
  test("miolo inicializado só no estado dark herda a constância da janela", () => {
    const panel = (children) =>
      node("div", {
        classes: ["tab-painel", "pg-janela"],
        attributes: { "data-painel": "grafo" },
        styles: {
          color: "rgb(250, 250, 250)",
          "background-color": "rgb(21, 21, 24)",
        },
        children,
      });
    const page = (themeName, state, panelChildren, titleColor) => ({
      route: "/",
      title: "lab",
      size: { name: "wide", width: 1366, height: 800 },
      themeName,
      language: "pt-BR",
      ...(state ? { state } : {}),
      root: node("body", {
        children: [
          node("h1", { text: "Titulo", styles: { color: titleColor } }),
          panel(panelChildren),
        ],
      }),
    });
    const shell = [
      node("span", {
        id: "grafo-meta",
        text: "dados reais",
        styles: { color: "rgb(154, 154, 163)" },
      }),
    ];
    const initialized = [
      ...structuredClone(shell),
      node("button", {
        text: "Vectora",
        styles: { color: "rgb(250, 250, 250)" },
      }),
      // Mesma cor da janela, origem diferente: card claro com cor
      // propria escura quebra a heranca; badge branco dentro dele
      // e declaracao propria (token), nao heranca da janela.
      node("div", {
        classes: ["card-claro"],
        styles: { color: "rgb(24, 24, 27)" },
        children: [
          node("span", {
            text: "badge",
            styles: { color: "rgb(250, 250, 250)" },
          }),
        ],
      }),
    ];
    const light = page(
      "light",
      undefined,
      structuredClone(shell),
      "rgb(24, 24, 27)",
    );
    const darkState = page(
      "dark",
      "playground-grafo",
      initialized,
      "rgb(250, 250, 250)",
    );
    annotateConstantColors([light, darkState]);
    const statePanel = darkState.root.children[1];
    // Janela escura nos dois temas: cor do painel e do miolo que
    // so existe inicializado sao constantes, nunca token de texto
    // (ligar em text invertia pra escuro no Claro, 956 falhas).
    expect(statePanel.constantColors).toContain("color");
    expect(statePanel.children[0].constantColors).toContain("color");
    expect(statePanel.children[1].constantColors).toContain("color");
    const badge = statePanel.children[2].children[0];
    expect(badge.constantColors ?? []).not.toContain("color");
    // Titulo fora da janela muda com o tema: nao e constante.
    expect(darkState.root.children[0].constantColors ?? []).not.toContain(
      "color",
    );
  });

  test("painel ausente na base do outro tema herda a constancia provada do painel irmao de mesmo contexto", () => {
    // TanStack/Radix: so o painel ativo existe no DOM. A base
    // light so tem o editor; o estado dark do grafo nao tem casca
    // pra parear, e o miolo ligava no token de texto e sumia no
    // Claro (22 color-token-theme no build-check 52401823317).
    // A prova existe na base: o painel editor, mesmo contexto
    // estrutural (tag+classes dos ancestrais e do no), tem cor e
    // fundo iguais nos dois temas. O painel do estado, com os
    // mesmos valores literais nesse contexto, e constante; o
    // miolo herda pela cadeia, e quem tem cor propria diferente
    // (previa markdown com token de tema, badge em outro
    // contexto) nao herda nada.
    const WHITE = "rgb(250, 250, 250)";
    const MUTED = "rgb(154, 154, 163)";
    const panel = (tab, children) =>
      node("div", {
        id: `radix-content-${tab}`,
        classes: ["tab-painel", "pg-janela"],
        attributes: { "data-painel": tab },
        styles: { color: WHITE, "background-color": "rgb(21, 21, 24)" },
        children,
      });
    const topo = () =>
      node("div", {
        classes: ["pg-topo"],
        children: [
          node("span", {
            classes: ["pg-titulo"],
            text: "~/playground",
            styles: { color: MUTED },
          }),
          node("span", {
            classes: ["badge"],
            text: "ao vivo",
            styles: { color: WHITE },
          }),
        ],
      });
    const page = (themeName, state, panelNode, titleColor) => ({
      route: "/",
      title: "lab",
      size: { name: "wide", width: 1366, height: 800 },
      themeName,
      language: "pt-BR",
      ...(state ? { state } : {}),
      root: node("body", {
        children: [
          node("h1", { text: "Titulo", styles: { color: titleColor } }),
          node("section", {
            id: "playground",
            classes: ["playground"],
            children: [node("div", { children: [panelNode] })],
          }),
        ],
      }),
    });
    const editorPanel = () =>
      panel("editor", [
        topo(),
        node("p", { text: "codigo", styles: { color: WHITE } }),
      ]);
    const grafoPanel = panel("grafo", [
      topo(),
      node("button", { text: "Vectora", styles: { color: WHITE } }),
      node("h3", { text: "brunosrz", styles: { color: WHITE } }),
      // Previa com cor propria de token: dentro da janela
      // constante, mas a cor dela troca com o tema no site real
      // (var(--muted)/var(--text) computados) — nao e constante,
      // e o titulo branco dentro dela tambem nao herda a janela.
      node("div", {
        classes: ["markdown-saida"],
        styles: { color: "rgb(161, 161, 170)" },
        children: [node("h3", { text: "Previa", styles: { color: WHITE } })],
      }),
      // Mesma tag+classe+cor do badge provado constante no topo,
      // mas em outro contexto ancestral (card claro): contexto
      // diferente nao transfere constancia.
      node("div", {
        classes: ["card-claro"],
        styles: { color: "rgb(24, 24, 27)" },
        children: [
          node("span", {
            classes: ["badge"],
            text: "badge",
            styles: { color: WHITE },
          }),
        ],
      }),
    ]);
    const light = page("light", undefined, editorPanel(), "rgb(24, 24, 27)");
    const dark = page("dark", undefined, editorPanel(), WHITE);
    const darkState = page("dark", "playground-grafo", grafoPanel, WHITE);
    annotateConstantColors([light, dark, darkState]);
    const statePanel = darkState.root.children[1].children[0].children[0];
    expect(statePanel.constantColors).toContain("color");
    expect(statePanel.constantColors).toContain("background-color");
    // Miolo na cadeia da janela e titulo do topo provado pelo
    // painel irmao no mesmo contexto: constantes.
    expect(statePanel.children[1].constantColors).toContain("color");
    expect(statePanel.children[2].constantColors).toContain("color");
    expect(statePanel.children[0].children[0].constantColors).toContain(
      "color",
    );
    // Negativos: cor propria de token e badge fora do contexto.
    const preview = statePanel.children[3];
    expect(preview.constantColors ?? []).not.toContain("color");
    expect(preview.children[0].constantColors ?? []).not.toContain("color");
    const badge = statePanel.children[4].children[0];
    expect(badge.constantColors ?? []).not.toContain("color");
    expect(darkState.root.children[0].constantColors ?? []).not.toContain(
      "color",
    );
  });

  test("sem prova no painel irmao, painel ausente na base nao vira constante", () => {
    // Mesmo desenho, mas o painel da base muda de cor com o
    // tema: nao ha constancia provada pra transferir, e o
    // painel do estado continua ligando no token.
    const panel = (tab, color, children) =>
      node("div", {
        id: `radix-content-${tab}`,
        classes: ["tab-painel", "pg-janela"],
        attributes: { "data-painel": tab },
        styles: { color, "background-color": "rgb(21, 21, 24)" },
        children,
      });
    const page = (themeName, state, panelNode) => ({
      route: "/",
      title: "lab",
      size: { name: "wide", width: 1366, height: 800 },
      themeName,
      language: "pt-BR",
      ...(state ? { state } : {}),
      root: node("body", {
        children: [
          node("section", {
            classes: ["playground"],
            children: [node("div", { children: [panelNode] })],
          }),
        ],
      }),
    });
    const light = page(
      "light",
      undefined,
      panel("editor", "rgb(24, 24, 27)", []),
    );
    const dark = page(
      "dark",
      undefined,
      panel("editor", "rgb(250, 250, 250)", []),
    );
    const darkState = page(
      "dark",
      "playground-grafo",
      panel("grafo", "rgb(24, 24, 27)", [
        node("button", {
          text: "Vectora",
          styles: { color: "rgb(24, 24, 27)" },
        }),
      ]),
    );
    annotateConstantColors([light, dark, darkState]);
    const statePanel = darkState.root.children[0].children[0].children[0];
    // Fundo igual nos dois temas no painel irmao: transfere.
    expect(statePanel.constantColors).toContain("background-color");
    // Cor do painel irmao troca com o tema: nao transfere, e o
    // miolo na cor dele nao herda constancia nenhuma.
    expect(statePanel.constantColors ?? []).not.toContain("color");
    expect(statePanel.children[0].constantColors ?? []).not.toContain("color");
  });

  test("prova virando o tema no estado marca controle de cor propria e veta testemunha", () => {
    // Build-check 52405010452 (tanstack): sobraram 5
    // color-token-theme — botoes do grafo (zoom menos/mais,
    // centralizar) e outputs do jogo (comidas/volume). Eles tem
    // cor propria branca dentro de pai muted: a cadeia de
    // heranca quebra no pai e nao ha testemunha de mesmo
    // contexto na base light (o painel nao esta montado la).
    // Computado sozinho nao distingue literal #fafafa de
    // var(--text) no escuro; a prova e virar o tema na mesma
    // pagina do estado e reler as cores (tela de prova, fora do
    // bundle): literal fica branco no claro, token inverte.
    const WHITE = "rgb(250, 250, 250)";
    const MUTED = "rgb(161, 161, 170)";
    const DARK = "rgb(24, 24, 27)";
    const panel = (tab, children) =>
      node("div", {
        id: `radix-content-${tab}`,
        classes: ["tab-painel", "pg-janela"],
        attributes: { "data-painel": tab },
        styles: { color: WHITE, "background-color": "rgb(21, 21, 24)" },
        children,
      });
    const topo = (tituloColor) =>
      node("div", {
        classes: ["pg-topo"],
        children: [
          node("span", {
            classes: ["pg-titulo"],
            text: "~/playground",
            styles: { color: tituloColor },
          }),
        ],
      });
    const grafoChildren = (previewTitleColor, tituloColor) => [
      topo(tituloColor),
      node("div", {
        classes: ["grafo-barra"],
        children: [
          node("span", {
            classes: ["grafo-zoom"],
            styles: { color: MUTED },
            children: [
              node("button", {
                id: "grafo-zoom-menos",
                text: "−",
                styles: { color: WHITE },
              }),
              node("button", {
                id: "grafo-centralizar",
                text: "Ver tudo",
                styles: { color: WHITE },
              }),
            ],
          }),
        ],
      }),
      node("label", {
        classes: ["jogo-opcao"],
        styles: { color: MUTED },
        children: [
          node("output", {
            id: "jogo-comidas-valor",
            text: "2",
            styles: { color: WHITE },
          }),
        ],
      }),
      // Previa markdown: fundo e titulo de token trocam no claro.
      node("div", {
        classes: ["markdown-saida"],
        styles: { color: MUTED },
        children: [
          node("h3", { text: "Previa", styles: { color: previewTitleColor } }),
        ],
      }),
    ];
    const page = (themeName, state, panelNode, titleColor) => ({
      route: "/",
      title: "lab",
      size: { name: "wide", width: 1366, height: 800 },
      themeName,
      language: "pt-BR",
      ...(state ? { state } : {}),
      root: node("body", {
        children: [
          node("h1", { text: "Titulo", styles: { color: titleColor } }),
          node("section", {
            id: "playground",
            classes: ["playground"],
            children: [node("div", { children: [panelNode] })],
          }),
        ],
      }),
    });
    const editorPanel = () => panel("editor", [topo("rgb(154, 154, 163)")]);
    const light = page("light", undefined, editorPanel(), DARK);
    const dark = page("dark", undefined, editorPanel(), WHITE);
    const darkState = page(
      "dark",
      "playground-grafo",
      panel("grafo", grafoChildren(WHITE, "rgb(154, 154, 163)")),
      WHITE,
    );
    // Tela de prova: mesmo estado apos virar pra claro na mesma
    // pagina. Botao/output literais seguem brancos; titulo da
    // previa (var(--text)) inverte; pg-titulo tambem inverte,
    // mesmo com testemunha constante de mesmo contexto na base
    // — prova direta veta a transferencia.
    const proofLight = page(
      "light",
      "playground-grafo",
      panel("grafo", grafoChildren(DARK, DARK)),
      DARK,
    );
    annotateConstantColors([light, dark, darkState], [proofLight]);
    const statePanel = darkState.root.children[1].children[0].children[0];
    const zoom = statePanel.children[1].children[0];
    expect(zoom.constantColors).toContain("color");
    expect(zoom.children[0].constantColors).toContain("color");
    expect(zoom.children[1].constantColors).toContain("color");
    const opcao = statePanel.children[2];
    expect(opcao.constantColors).toContain("color");
    expect(opcao.children[0].constantColors).toContain("color");
    // Negativos: token inverte na prova, nao vira constante; e
    // testemunha nao sobrescreve a prova direta.
    const preview = statePanel.children[3];
    expect(preview.children[0].constantColors ?? []).not.toContain("color");
    const titulo = statePanel.children[0].children[0];
    expect(titulo.constantColors ?? []).not.toContain("color");
    expect(darkState.root.children[0].constantColors ?? []).not.toContain(
      "color",
    );
  });
});

describe("issue 55: mestre na mediana visivel", () => {
  const card = (width, extra = {}) =>
    node("article", {
      classes: ["produto-card"],
      rect: { x: 0, y: 0, width, height: 80 },
      children: [node("h3", { text: "Titulo" }), node("p", { text: "x" })],
      ...extra,
    });
  const page = (themeName, cards, state) => ({
    route: "/",
    title: "lab",
    size: { name: "wide", width: 1366, height: 800 },
    themeName,
    language: "pt-BR",
    ...(state ? { state } : {}),
    root: node("body", { children: [node("main", { children: cards })] }),
  });
  const masterOf = (screens) =>
    detectComponents(screens).find((c) =>
      c.model.classes.includes("produto-card"),
    );

  test("largo nao vence: mestre dark/base na mediana das visiveis", () => {
    const master = masterOf([
      page("dark", [card(100), card(200)]),
      page("dark", [card(900)]),
      page("light", [card(200)]),
    ]);
    expect(master.model.rect.width).toBe(200);
    expect(master.modelTheme).toBe("dark");
    expect(master.model.hidden).not.toBe(true);
  });

  test("oculto na base, visivel no estado: mestre do estado na mediana", () => {
    const hidden = card(0, { hidden: true });
    hidden.rect = { x: 0, y: 0, width: 0, height: 0 };
    const master = masterOf([
      page("dark", [hidden, card(0, { hidden: true })]),
      page("dark", [card(300), card(500)], "aberto"),
      page("dark", [card(900)], "aberto"),
    ]);
    expect(master.model.rect.width).toBe(500);
    expect(master.model.hidden).not.toBe(true);
    expect(master.modelTheme).toBe("dark");
  });
});

describe("issue 55: teto anti-fragmentacao entre stacks", () => {
  const page = (themeName, children, state) => ({
    route: "/",
    title: "lab",
    size: { name: "wide", width: 1366, height: 800 },
    themeName,
    language: "pt-BR",
    ...(state ? { state } : {}),
    root: node("body", { children: [node("main", { children })] }),
  });

  test("svg icone repetido nao vira componente", () => {
    const icon = () =>
      node("svg", {
        classes: ["lucide", "lucide-arrow-right"],
        rect: { x: 0, y: 0, width: 16, height: 16 },
        children: [node("path"), node("path")],
      });
    const components = detectComponents([
      page("dark", [icon(), icon(), icon()]),
      page("light", [icon(), icon(), icon()]),
    ]);
    expect(components.some((c) => c.model.tag === "svg")).toBe(false);
  });

  test("fragmento singleton dentro de pai com assinatura variavel nao explode", () => {
    const section = (extra) =>
      node("section", {
        classes: ["contato"],
        rect: { x: 0, y: 0, width: 800, height: 400 },
        children: [
          node("div", {
            classes: ["contato-info"],
            rect: { x: 0, y: 0, width: 400, height: 200 },
            children: [
              node("h2", { text: "Contato" }),
              node("p", { text: "x" }),
            ],
          }),
          ...(extra
            ? [
                node("div", {
                  classes: ["extra"],
                  children: [
                    node("span", { text: "y" }),
                    node("span", { text: "z" }),
                  ],
                }),
              ]
            : []),
        ],
      });
    const components = detectComponents([
      page("dark", [section(false)]),
      page("dark", [section(true)], "aberto"),
      page("light", [section(false)]),
    ]);
    expect(
      components.some((c) => c.model.classes.includes("contato-info")),
    ).toBe(false);
  });
});
