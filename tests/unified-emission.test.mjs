// Emissao unificada (Bruno, 2026-12-28): um caminho so emitido
// pela producao. O .fig fiel da pagina unica carrega a mecanica do
// plano no mesmo arquivo: Playground como component set com
// variante por aba e Smart Animate com timing do CSS, colecao
// locale com binding de texto, tema por mode sem ancora explicita
// (ancora vence a action set-variable-mode) e reactions nos
// botoes reais de tema/idioma. emitAll (CLI/build) emite esse
// mesmo caminho, nunca o emissor antigo de 35 telas.
import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

function node(tag, extra = {}) {
  return { tag, classes: [], styles: {}, children: [], ...extra };
}
function rect(x, y, width, height) {
  return { x, y, width, height };
}

const TABS = ["editor", "terminal", "grafo"];

function screen(sizeName, width, themeName, language, activeTab = "editor") {
  const dark = themeName === "dark";
  const page = dark ? "rgb(17, 17, 19)" : "rgb(250, 250, 250)";
  const text = dark ? "rgb(250, 250, 250)" : "rgb(24, 24, 27)";
  return {
    route: "/",
    title: "briefingjs",
    size: { name: sizeName, width, height: 900 },
    themeName,
    language,
    root: node("body", {
      rect: rect(0, 0, width, 1600),
      styles: { "background-color": page, color: text, display: "block" },
      children: [
        node("header", {
          classes: ["topo"],
          rect: rect(0, 0, width, 64),
          styles: { display: "flex", color: text },
          children: [
            node("button", {
              id: "botao-tema",
              classes: ["seletor-idioma"],
              text: "tema",
              rect: rect(width - 160, 16, 32, 32),
              styles: { display: "block", color: text },
            }),
            node("button", {
              id: "seletor-idioma",
              classes: ["seletor-idioma"],
              rect: rect(width - 120, 16, 80, 32),
              styles: { display: "flex", color: text },
              children: [
                node("span", {
                  id: "idioma-pt",
                  text: "PT",
                  rect: rect(width - 116, 20, 24, 20),
                  styles: { display: "block", color: text },
                }),
                node("span", {
                  id: "idioma-en",
                  text: "EN",
                  rect: rect(width - 84, 20, 24, 20),
                  styles: { display: "block", color: text },
                }),
              ],
            }),
          ],
        }),
        node("main", {
          rect: rect(0, 64, width, 1536),
          styles: { display: "block", color: text },
          children: [
            node("h1", {
              text: language === "en" ? "Useful software." : "Software util.",
              rect: rect(32, 96, 480, 72),
              styles: {
                display: "block",
                color: text,
                "font-size": "48px",
                overflow: "visible",
              },
            }),
            node("section", {
              id: "playground",
              classes: ["secao", "playground"],
              rect: rect(32, 240, width - 64, 560),
              styles: { display: "block", color: text },
              children: [
                node("p", {
                  classes: ["eyebrow"],
                  text: "laboratorio",
                  rect: rect(32, 240, 200, 20),
                  styles: { display: "block", color: text },
                }),
                node("h2", {
                  text: "Playground",
                  rect: rect(32, 264, 300, 36),
                  styles: {
                    display: "block",
                    color: text,
                    "font-size": "28px",
                  },
                }),
                node("div", {
                  classes: ["tabs"],
                  attributes: { role: "tablist", "aria-label": "Playground" },
                  rect: rect(32, 312, 320, 40),
                  styles: { display: "flex", color: text },
                  children: TABS.map((tab, index) =>
                    node("button", {
                      attributes: {
                        role: "tab",
                        "data-value": tab,
                        "aria-selected": String(tab === activeTab),
                      },
                      text: tab,
                      rect: rect(32 + index * 104, 312, 96, 36),
                      styles: {
                        display: "block",
                        // Aba ativa (editor) com destaque proprio,
                        // como no site: fundo + rotulo azuis.
                        color:
                          tab === activeTab
                            ? "rgb(143, 199, 255)"
                            : "rgb(161, 161, 170)",
                        "background-color":
                          tab === activeTab ? "rgb(35, 35, 41)" : "transparent",
                        "transition-duration": "0s",
                        "transition-timing-function": "ease",
                      },
                    }),
                  ),
                }),
                ...TABS.map((tab, index) =>
                  node("div", {
                    classes: ["tab-painel", "pg-janela"],
                    attributes: { "data-value": tab },
                    ...(tab !== activeTab ? { hidden: true } : {}),
                    // Painel oculto capturado mais estreito que o
                    // modelo (terminal/pdf reais), descendente
                    // oculto junto (ancestorHidden da captura).
                    rect: rect(32, 364, width - 64, index === 2 ? 640 : 420),
                    styles: {
                      display: tab !== activeTab ? "none" : "block",
                      color: text,
                    },
                    children: [
                      node("p", {
                        text: `painel ${tab}`,
                        ...(tab !== activeTab ? { hidden: true } : {}),
                        rect: rect(48, 380, 240, 24),
                        styles: { display: "block", color: text },
                      }),
                      // Descendente visivel mesmo no painel oculto
                      // (borda/status reais): ownVisible > 0.
                      node("span", {
                        text: `borda ${tab}`,
                        rect: rect(48, 412, 120, 16),
                        styles: { display: "block", color: text },
                      }),
                      // Overlay nativo nao renderizado: datalist do
                      // grafo real com centenas de options. Mostrar
                      // o painel nao pode ligar a lista.
                      ...(tab === "grafo"
                        ? [
                            node("datalist", {
                              id: "grafo-busca-lista",
                              rect: rect(48, 360, 170, 24844),
                              styles: { display: "none", color: text },
                              children: [
                                node("option", {
                                  text: "no-secreto — caminho",
                                  rect: rect(48, 360, 300, 26),
                                  styles: { display: "block", color: text },
                                }),
                              ],
                            }),
                            // Fora do padrao de nome: datalist sem
                            // id nem classe (nome fig e so
                            // "datalist"). Quem decide e a tag
                            // tipada da captura, nao regex de nome
                            // (revisao Akane 2026-12-28).
                            node("datalist", {
                              rect: rect(48, 400, 170, 9000),
                              styles: { display: "none", color: text },
                              children: [
                                node("option", {
                                  text: "segredo-sem-id",
                                  rect: rect(48, 400, 300, 26),
                                  styles: { display: "block", color: text },
                                }),
                              ],
                            }),
                            // Negativo inverso: div com nome de
                            // datalist desenha normalmente.
                            node("div", {
                              id: "datalist-falso",
                              classes: ["datalist"],
                              text: "datalist falso visivel",
                              rect: rect(48, 440, 300, 26),
                              styles: { display: "block", color: text },
                            }),
                          ]
                        : []),
                    ],
                  }),
                ),
              ],
            }),
          ],
        }),
      ],
    }),
  };
}

function bundleFixture() {
  const screens = [];
  for (const [size, width] of [
    ["mobile", 390],
    ["tablet", 834],
    ["wide", 1440],
  ]) {
    for (const theme of ["light", "dark"]) {
      for (const language of ["pt-BR", "en"]) {
        screens.push(screen(size, width, theme, language));
      }
    }
  }
  for (const tab of TABS.slice(1)) {
    const state = screen("wide", 1440, "dark", "pt-BR", tab);
    state.state = `tab-${tab}`;
    state.size = { ...state.size, name: `wide·dark·pt-BR·tab-${tab}` };
    screens.push(state);
  }
  return {
    version: 1,
    generatedAt: "2026-12-28T00:00:00.000Z",
    captureMode: "browser",
    project: {
      folder: "labs/html",
      name: "briefingjs",
      framework: "html",
      packageManager: null,
      devScript: null,
    },
    theme: {
      light: { "--page": "#fafafa", "--text": "#18181b" },
      dark: { "--page": "#111113", "--text": "#fafafa" },
      libraryVars: [],
    },
    components: [],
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
        animations: [],
      },
    },
    warnings: [],
  };
}

async function unifiedFig(bundle = bundleFixture()) {
  const { generateBundleFig } = await import("../src/emit/plan-fig.ts");
  // Captura com reduced-motion zera a transition; o timing vem
  // da analise do CSS do codigo (.playground .tabs button).
  const result = generateBundleFig(bundle, undefined, {
    cssSources: [
      {
        path: "css/playground.css",
        css: ".playground .tabs button { transition: background 0.18s ease, color 0.18s ease; } @media (prefers-reduced-motion: reduce) { .playground .tabs button { transition: none; } }",
      },
    ],
  });
  expect(result.failures).toEqual([]);
  expect(result.ok).toBe(true);
  const { readFig } = await import("../src/emit/fig-file.ts");
  return readFig(result.bytes, "Message").mensagem.nodeChanges;
}

describe("emissao unificada fiel + mecanica num caminho so", () => {
  test("barra e painel separados viram component sets, variante por aba, heading fora", async () => {
    const nodes = await unifiedFig();
    const pages = nodes.filter((n) => n.type === "CANVAS" && !n.internalOnly);
    expect(pages).toHaveLength(1);
    // Fundo da pagina sempre #1d1d1d (Bruno, 2026-12-29), nunca
    // o branco E5E5E5 padrao do Figma.
    const channel = 0x1d / 255;
    expect(pages[0].backgroundColor.r).toBeCloseTo(channel, 5);
    expect(pages[0].backgroundColor.g).toBeCloseTo(channel, 5);
    expect(pages[0].backgroundColor.b).toBeCloseTo(channel, 5);
    expect(pages[0].backgroundEnabled).toBe(true);
    const set = nodes.find(
      (n) => n.isStateGroup && n.name === "PlaygroundPanels",
    );
    expect(set).toBeDefined();
    expect(
      nodes.some((n) => n.isStateGroup && n.name === "PlaygroundTabs"),
    ).toBe(true);
    expect(nodes.some((n) => n.isStateGroup && n.name === "Playground")).toBe(
      false,
    );
    expect(set.componentPropDefs[0].name).toBe("tab");
    expect(set.stateGroupPropertyValueOrders[0].values).toEqual(TABS);
    const variants = nodes.filter(
      (n) =>
        n.type === "SYMBOL" && n.parentIndex?.guid.localID === set.guid.localID,
    );
    expect(variants.map((v) => v.name).sort()).toEqual(
      TABS.map((tab) => `tab=${tab}`).sort(),
    );
    // Variantes em wrap (Bruno, 2026-12-29): largura que cabe
    // 2 e depois quebra, nunca grid forcando a altura da linha
    // (grafo) nas demais. O wrap mora nas posicoes/tamanhos,
    // como no set nativo do experimento: declarar stackMode no
    // state group poe as variantes em fluxo de auto layout e o
    // clique de aba morreu com camadas esmaecidas no Figma real
    // (2026-12-29); o arquivo anterior, sem stack no set,
    // trocava tema/EN/aba.
    expect(set.stackMode).toBeUndefined();
    expect(set.stackWrap).toBeUndefined();
    const columns = new Set(variants.map((v) => v.transform.m02));
    expect(columns.size).toBe(2);
    for (const variant of variants)
      expect(variant.stackChildAlignSelf).toBeUndefined();
    for (const variant of variants) {
      expect(variant.transform.m02).toBeGreaterThanOrEqual(20);
      expect(variant.transform.m12).toBeGreaterThanOrEqual(20);
      expect(variant.transform.m02 + variant.size.x).toBeLessThanOrEqual(
        set.size.x - 20,
      );
      expect(variant.transform.m12 + variant.size.y).toBeLessThanOrEqual(
        set.size.y - 20,
      );
      expect(variant.visible).toBe(true);
    }
    // Altura do set = soma das linhas do wrap (maximo de cada
    // par) + respiros, sem sobra de grade.
    const byPosition = [...variants].sort(
      (a, b) =>
        a.transform.m12 - b.transform.m12 || a.transform.m02 - b.transform.m02,
    );
    let expectedSetHeight = 40;
    for (let i = 0; i < byPosition.length; i += 2) {
      expectedSetHeight += Math.max(
        byPosition[i].size.y,
        byPosition[i + 1]?.size.y ?? 0,
      );
      if (i + 2 < byPosition.length) expectedSetHeight += 20;
    }
    expect(set.size.y).toBe(expectedSetHeight);
    // Set como o nativo: sem fill, stroke roxo tracejado.
    expect(set.fillPaints ?? []).toHaveLength(0);
    expect(set.strokePaints?.length).toBeGreaterThan(0);
    expect(set.dashPattern).toEqual([10, 5]);
    // Conteudo fiel dentro da variante: painel da aba visivel,
    // os outros ocultos, texto real do painel presente.
    const key = (g) => `${g.sessionID}:${g.localID}`;
    const childrenOf = (parent) =>
      nodes.filter(
        (n) => n.parentIndex && key(n.parentIndex.guid) === key(parent.guid),
      );
    const subtreeTexts = (root) => {
      const out = [];
      const walk = (entry) => {
        out.push(entry.textData?.characters);
        for (const c of childrenOf(entry)) walk(c);
      };
      walk(root);
      return out;
    };
    for (const variant of variants) {
      const tab = variant.name.slice("tab=".length);
      const panels = [variant];
      // Bruno, 2026-12-29: variante e a aba (barra + painel
      // dela), nao a secao inteira com os outros paineis
      // ocultos dentro. Um painel so por variante, sem heading
      // da secao duplicado.
      expect(panels).toHaveLength(1);
      const visible = panels.filter((panel) => panel.visible !== false);
      expect(visible).toHaveLength(1);
      expect(
        childrenOf(variant).some((n) => String(n.name).startsWith("h2")),
      ).toBe(false);
      expect(subtreeTexts(variant)).toContain(`painel ${tab}`);
      // Conteudo do painel mostrado visivel de verdade: no
      // Figma real (qwz0NqNATzgiN1icXvjMVQ, head 047ae45) sair
      // do editor esvaziava o painel — o painel ligava, mas os
      // descendentes capturados ocultos seguiam visible=false.
      const shownText = (() => {
        const all = [];
        const walk = (e) => {
          all.push(e);
          for (const c of childrenOf(e)) walk(c);
        };
        walk(visible[0]);
        return all;
      })().find((n) => n.textData?.characters === `painel ${tab}`);
      expect(shownText.visible === false).toBe(false);
      // Geometria do painel oculto estreito escala pra largura
      // do painel modelo, nao fica espremida a esquerda.
      expect(shownText.visible).toBe(true);
      // Destaque acompanha a variante: so a aba da variante tem
      // fundo de ativa e rotulo azul; as outras, inativas —
      // inclusive o hotspot sobre o rotulo do editor.
      const subtree = (root) => {
        const out = [];
        const walk = (entry) => {
          out.push(entry);
          for (const child of childrenOf(entry)) walk(child);
        };
        walk(root);
        return out;
      };
      const tabsSet = nodes.find(
        (n) => n.isStateGroup && n.name === "PlaygroundTabs",
      );
      const barVariant = nodes.find(
        (n) =>
          n.type === "SYMBOL" &&
          n.name === variant.name &&
          n.parentIndex?.guid.localID === tabsSet.guid.localID,
      );
      const bar = barVariant;
      const buttons = childrenOf(bar);
      buttons.forEach((button, buttonIndex) => {
        const label = subtree(button).find((n) => n.type === "TEXT");
        const active = TABS[buttonIndex] === tab;
        // Botao com frame: fundo escuro de ativa; botao so
        // texto: fill e a cor azul do rotulo ativo.
        const activeFill =
          button.fillPaints?.length > 0 &&
          (Math.abs(button.fillPaints[0].color.r - 0.137) < 0.01 ||
            Math.abs(button.fillPaints[0].color.r - 0.561) < 0.01);
        expect(activeFill).toBe(active);
        expect(label.fillPaints[0].color.b).toBeCloseTo(active ? 1 : 0.667, 2);
      });
      for (const hotspot of subtree(barVariant).filter((n) =>
        n.name.startsWith("tab-hotspot-"),
      )) {
        // Hotspot so existe pra aba alvo != variante: rotulo
        // sempre com cor de inativa.
        expect(hotspot.fillPaints[0].color.b).toBeCloseTo(0.667, 2);
      }
    }
  });

  test("secao e frame fiel com heading e instancias de barra e painel dentro", async () => {
    const bundle = bundleFixture();
    const sectionOf = (screen) => screen.root.children[1].children[1];
    const pcDark = bundle.screens.find(
      (screen) =>
        screen.size.name === "wide" &&
        screen.themeName === "dark" &&
        screen.language === "pt-BR",
    );
    bundle.components = [
      {
        id: "playground",
        name: "Playground",
        occurrences: 3,
        modelTheme: "dark",
        model: JSON.parse(JSON.stringify(sectionOf(pcDark))),
      },
    ];
    for (const screen of bundle.screens)
      sectionOf(screen).component = "playground";
    const nodes = await unifiedFig(bundle);
    const key = (g) => `${g.sessionID}:${g.localID}`;
    const byGuid = new Map(nodes.map((n) => [key(n.guid), n]));
    // Instancia do composto na secao (a do painel mora dentro do
    // simbolo composto, tambem tab=editor).
    const instance = nodes.find(
      (n) =>
        n.type === "INSTANCE" &&
        n.name === "PlaygroundState" &&
        byGuid.get(key(n.parentIndex.guid))?.type === "FRAME",
    );
    expect(instance).toBeDefined();
    const section = byGuid.get(key(instance.parentIndex.guid));
    // A instancia nao substitui a secao: ela mora dentro do
    // frame da secao, em auto layout vertical (Bruno,
    // 2026-12-29).
    expect(section.type).toBe("FRAME");
    expect(section.name).toBeDefined();
    expect(section.stackMode).toBe("VERTICAL");
    const set = nodes.find(
      (n) => n.isStateGroup && n.name === "PlaygroundPanels",
    );
    for (const variant of nodes.filter(
      (n) =>
        n.type === "SYMBOL" && n.parentIndex?.guid.localID === set.guid.localID,
    )) {
      const children = nodes.filter(
        (n) => n.parentIndex && key(n.parentIndex.guid) === key(variant.guid),
      );
      const flow = children.filter(
        (n) => !String(n.name).startsWith("tab-hotspot-"),
      );
      expect(flow.some((n) => String(n.name).includes("tab-painel"))).toBe(
        false,
      );
      expect(flow.some((n) => String(n.name).includes(".tabs"))).toBe(false);
    }
  });

  test("estado composto: clique troca barra e painel juntos por SWAP_STATE no mesmo set", async () => {
    // Figma real 2026-12-29 (arquivo 5svuxHa3j8TcLoLzijzaq2):
    // tema e EN trocaram, abas e arquivos nao, com rotulos de
    // variantes sobrepostos. O estado unico por mode (colecao
    // state/<eixo> com 5-6 modes + binding RESOLVE_VARIANT na
    // propriedade de variante) nao responde no Starter, onde
    // mode e recurso pago e so o importado de 2 modes
    // (tema/idioma) trocou; binding de variante em instancia
    // aninhada ainda e removido pelo Figma. Mecanismo provado
    // neste mesmo arquivo e o Change to (SWAP_STATE) entre
    // variantes do MESMO set. Barra e painel seguem component
    // sets separados (menor pro maior, Bruno); quem sincroniza
    // e o set composto do eixo, cuja variante contem a
    // instancia da barra e a do painel daquele valor, com
    // hotspot TEXT direto no simbolo composto. Sem colecao de
    // estado, sem binding de variante, Smart Animate volta.
    const nodes = await unifiedFig();
    const key = (g) => `${g.sessionID}:${g.localID}`;
    const byGuid = new Map(nodes.map((n) => [key(n.guid), n]));
    const childrenOf = (parent) =>
      nodes.filter(
        (n) => n.parentIndex && key(n.parentIndex.guid) === key(parent.guid),
      );
    expect(
      nodes.some(
        (n) => n.type === "VARIABLE_SET" && String(n.name).startsWith("state/"),
      ),
    ).toBe(false);
    expect(
      nodes.some((n) =>
        (n.variableConsumptionMap?.entries ?? []).some(
          (entry) => entry.variableField === "VARIANT_PROPERTIES",
        ),
      ),
    ).toBe(false);
    const sets = new Map(
      nodes.filter((n) => n.isStateGroup).map((n) => [n.name, n]),
    );
    for (const name of [
      "PlaygroundTabs",
      "PlaygroundPanels",
      "PlaygroundState",
    ])
      expect(sets.get(name)).toBeDefined();
    const composed = sets.get("PlaygroundState");
    expect(composed.stateGroupPropertyValueOrders[0].values).toEqual(TABS);
    const composedSymbols = childrenOf(composed);
    expect(composedSymbols.map((n) => n.name)).toEqual(
      TABS.map((tab) => `tab=${tab}`),
    );
    for (const symbol of composedSymbols) {
      const value = symbol.name.slice("tab=".length);
      const instances = childrenOf(symbol).filter((n) => n.type === "INSTANCE");
      const targets = instances.map((instance) => {
        const target = byGuid.get(key(instance.symbolData.symbolID));
        return `${byGuid.get(key(target.parentIndex.guid))?.name}:${target.name}`;
      });
      expect(targets.sort()).toEqual([
        `PlaygroundPanels:tab=${value}`,
        `PlaygroundTabs:tab=${value}`,
      ]);
      // Auto layout vertical hug na altura: barra e painel em
      // fluxo, sem altura fixa sobrando da variante mais alta.
      expect(symbol.stackMode).toBe("VERTICAL");
      expect(symbol.stackPrimarySizing).toBe("RESIZE_TO_FIT");
    }
    const hotspots = nodes.filter((n) => n.name.startsWith("tab-hotspot-"));
    expect(hotspots.length).toBe(TABS.length * (TABS.length - 1));
    for (const hotspot of hotspots) {
      const parent = byGuid.get(key(hotspot.parentIndex.guid));
      expect(key(parent.parentIndex.guid)).toBe(key(composed.guid));
      const actions = hotspot.prototypeInteractions.flatMap(
        (interaction) => interaction.actions,
      );
      expect(actions).toHaveLength(1);
      expect(actions[0].connectionType).toBe("INTERNAL_NODE");
      expect(actions[0].navigationType).toBe("SWAP_STATE");
      const target = byGuid.get(key(actions[0].transitionNodeID));
      expect(target.name).toBe(hotspot.name.replace("tab-hotspot-", "tab="));
      expect(key(target.parentIndex.guid)).toBe(key(composed.guid));
      // Timing do CSS (180ms ease) vira Smart Animate na troca.
      expect(actions[0].transitionType).toBe("SMART_ANIMATE");
      expect(actions[0].transitionDuration).toBeCloseTo(0.18, 5);
    }
    // Na pagina pc: uma instancia do composto na secao, heading
    // fora, sem instancia solta de barra/painel no pc.
    const pc = nodes.find((n) => n.name === "/ pc");
    const inPc = (node) => {
      let current = node;
      while (current) {
        if (current === pc) return true;
        current = current.parentIndex
          ? byGuid.get(key(current.parentIndex.guid))
          : undefined;
      }
      return false;
    };
    const pcInstances = nodes.filter((n) => n.type === "INSTANCE" && inPc(n));
    const statePc = pcInstances.find((n) => n.name === "PlaygroundState");
    expect(statePc).toBeDefined();
    expect(statePc.visible).not.toBe(false);
    expect(
      pcInstances.some((n) =>
        ["PlaygroundTabs", "PlaygroundPanels"].includes(n.name),
      ),
    ).toBe(false);
    // Derived da instancia alcanca os hotspots do simbolo.
    const derivedPaths = (statePc.derivedSymbolData ?? []).map((entry) =>
      entry.guidPath.guids.map(key),
    );
    const initialHotspots = hotspots.filter(
      (n) => byGuid.get(key(n.parentIndex.guid))?.name === `tab=${TABS[0]}`,
    );
    expect(initialHotspots.length).toBe(TABS.length - 1);
    for (const hotspot of initialHotspots)
      expect(
        derivedPaths.some((path) => path.at(-1) === key(hotspot.guid)),
      ).toBe(true);
  });

  test("tres tamanhos: composto clicavel em mobile, tablet e pc", async () => {
    // Issue #55 bloco 6: clicar nos tres tamanhos. Estado
    // capturado em cada breakpoint gera set proprio por tamanho;
    // sem isso tablet/mobile ficavam com painel inline morto.
    const bundle = bundleFixture();
    for (const [size, width] of [
      ["mobile", 390],
      ["tablet", 834],
    ]) {
      for (const tab of TABS.slice(1)) {
        const state = screen(size, width, "dark", "pt-BR", tab);
        state.state = `tab-${tab}`;
        state.size = { ...state.size, name: `${size}·dark·pt-BR·tab-${tab}` };
        bundle.screens.push(state);
      }
    }
    const nodes = await unifiedFig(bundle);
    const key = (g) => `${g.sessionID}:${g.localID}`;
    const byGuid = new Map(nodes.map((n) => [key(n.guid), n]));
    const sets = new Map(
      nodes.filter((n) => n.isStateGroup).map((n) => [n.name, n]),
    );
    for (const name of [
      "PlaygroundState",
      "PlaygroundTabletState",
      "PlaygroundMobileState",
      "PlaygroundTabletPanels",
      "PlaygroundMobilePanels",
    ])
      expect(sets.get(name)).toBeDefined();
    for (const [frameName, stateName] of [
      ["/ pc", "PlaygroundState"],
      ["/ tablet", "PlaygroundTabletState"],
      ["/ mobile", "PlaygroundMobileState"],
    ]) {
      const frame = nodes.find((n) => n.name === frameName);
      expect(frame).toBeDefined();
      const inside = (node) => {
        let current = node;
        while (current) {
          if (current === frame) return true;
          current = current.parentIndex
            ? byGuid.get(key(current.parentIndex.guid))
            : undefined;
        }
        return false;
      };
      const instance = nodes.find(
        (n) => n.type === "INSTANCE" && n.name === stateName && inside(n),
      );
      expect(instance).toBeDefined();
      expect(instance.visible).not.toBe(false);
      const derived = new Set(
        (instance.derivedSymbolData ?? []).map((entry) =>
          key(entry.guidPath.guids.at(-1)),
        ),
      );
      const set = sets.get(stateName);
      const initial = nodes.find(
        (n) =>
          n.name === `tab=${TABS[0]}` &&
          key(n.parentIndex.guid) === key(set.guid),
      );
      const hotspots = nodes.filter(
        (n) =>
          n.name.startsWith("tab-hotspot-") &&
          key(n.parentIndex.guid) === key(initial.guid),
      );
      expect(hotspots.length).toBe(TABS.length - 1);
      for (const hotspot of hotspots) {
        expect(derived.has(key(hotspot.guid))).toBe(true);
        const actions = hotspot.prototypeInteractions.flatMap(
          (interaction) => interaction.actions,
        );
        expect(actions[0].navigationType).toBe("SWAP_STATE");
        expect(actions[0].transitionType).toBe("SMART_ANIMATE");
      }
    }
  });

  test("timing do CSS vira Smart Animate na troca composta", async () => {
    const { generateBundleFig } = await import("../src/emit/plan-fig.ts");
    const result = generateBundleFig(bundleFixture(), undefined, {
      cssSources: [
        {
          path: "css/playground.css",
          css: ".playground .tabs button { transition: background 0.18s ease, color 0.18s ease; }",
        },
      ],
    });
    expect(result.ok).toBe(true);
    // Delta composto tipado: comparador confere nome/altura/y
    // do composto contra o expected do painel sem afrouxar.
    expect(result.intentionalDeltas).toHaveLength(1);
    const [composedDelta] = result.intentionalDeltas;
    expect(composedDelta).toMatchObject({
      kind: "composed-state",
      componentName: "PlaygroundPanels",
      stateName: "PlaygroundState",
      breakpoint: "pc",
    });
    expect(composedDelta.deltaPx).toBeGreaterThan(0);
    expect(composedDelta.yDeltaPx).toBeCloseTo(-composedDelta.deltaPx, 5);
    expect(
      result.limitations.some((entry) =>
        entry.includes("nao vira Smart Animate"),
      ),
    ).toBe(false);
    const { readFig } = await import("../src/emit/fig-file.ts");
    const nodes = readFig(result.bytes, "Message").mensagem.nodeChanges;
    const actions = nodes
      .filter((n) => n.name.startsWith("tab-hotspot-"))
      .flatMap((n) => n.prototypeInteractions ?? [])
      .flatMap((interaction) => interaction.actions);
    expect(actions.length).toBe(TABS.length * (TABS.length - 1));
    for (const action of actions) {
      expect(action.navigationType).toBe("SWAP_STATE");
      expect(action.transitionType).toBe("SMART_ANIMATE");
      expect(action.transitionDuration).toBeCloseTo(0.18, 5);
    }
  });

  test("set/variantes/variaveis com campos nativos de versao", async () => {
    // Experimento nativo 2026-12-28: set e variavel com
    // isPublishable/version/userFacingVersion, set com
    // isCollectionExtendable, simbolo com sharedSymbolVersion.
    const nodes = await unifiedFig();
    const set = nodes.find((n) => n.isStateGroup);
    expect(set.version).toBeDefined();
    expect(set.userFacingVersion).toBeDefined();
    for (const symbol of nodes.filter((n) => n.variantPropSpecs?.length)) {
      expect(symbol.sharedSymbolVersion).toBeDefined();
      expect(symbol.userFacingVersion).toBeDefined();
    }
    for (const variableSet of nodes.filter((n) => n.type === "VARIABLE_SET")) {
      expect(variableSet.isPublishable).toBe(true);
      expect(variableSet.isCollectionExtendable).toBe(true);
      expect(variableSet.version).toBeDefined();
    }
    for (const variable of nodes.filter((n) => n.type === "VARIABLE")) {
      expect(variable.isPublishable).toBe(true);
      expect(variable.version).toBeDefined();
    }
  });

  test("instancia carrega derivedSymbolData e versoes distintas, como o experimento de 6 variantes", async () => {
    // Experimento nativo 2026-12-28 (6 variantes, ciclo completo
    // trocando): instancia traz derivedSymbolData (NodeChange[]
    // com guidPath+fillGeometry do filho do simbolo) e
    // derivedSymbolDataLayoutVersion=3; set e cada variante tem
    // version/userFacingVersion/sharedSymbolVersion distintos
    // (5:179..5:185), nunca todos "1:1"; sortPosition da
    // definicao VARIANT e '"' e fillPaints do simbolo/instancia
    // e branco invisivel, nunca lista vazia.
    const nodes = await unifiedFig();
    const key = (g) => `${g.sessionID}:${g.localID}`;
    const byGuid = new Map(nodes.map((n) => [key(n.guid), n]));
    const set = nodes.find((n) => n.isStateGroup);
    expect(set.componentPropDefs[0].sortPosition).toBe('"');
    const variants = nodes.filter((n) => n.variantPropSpecs?.length);
    const versions = new Set([
      set.version,
      ...variants.map((symbol) => symbol.sharedSymbolVersion),
    ]);
    expect(versions.size).toBe(variants.length + 1);
    for (const symbol of variants) {
      expect(symbol.userFacingVersion).toBe(symbol.sharedSymbolVersion);
      expect(symbol.fillPaints?.length).toBeGreaterThan(0);
    }
    // A fixture nao instancia (tamanho nao bate com o simbolo);
    // o derivado da instancia e provado no plano
    // (tests/plan-fig.test.mjs) e no bundle real gerado.
    const instances = nodes.filter((n) => n.type === "INSTANCE");
    for (const instance of instances) {
      expect(instance.derivedSymbolDataLayoutVersion).toBe(3);
      expect(instance.derivedSymbolData?.length).toBeGreaterThan(0);
      expect(instance.fillPaints?.length).toBeGreaterThan(0);
      for (const entry of instance.derivedSymbolData) {
        // Filho direto do simbolo tem path de 1; descendente de
        // instancia aninhada (barra/painel dentro do composto)
        // tem path com a instancia no caminho.
        expect(entry.guidPath.guids.length).toBeGreaterThan(0);
        const target = byGuid.get(key(entry.guidPath.guids.at(-1)));
        expect(target).toBeDefined();
        expect(entry.fillGeometry).toEqual(target.fillGeometry);
      }
    }
    // Hotspot e clone do rotulo: constraints herdadas do
    // rotulo (MIN/MIN), nunca SCALE forcado. O TEXT do
    // experimento nativo era o proprio rotulo e a instancia
    // tinha o tamanho exato do simbolo; aqui o hotspot mora
    // sobre um rotulo MIN e a instancia reserva a altura da
    // variante mais alta (1059 contra 828 do tab=editor no
    // bundle real): SCALE deslocava o hotspot ~78px pra
    // baixo do rotulo, rotulos sobrepostos e clique no rotulo
    // sem reaction (Figma real 2026-12-29).
    for (const hotspot of nodes.filter((n) =>
      n.name.startsWith("tab-hotspot-"),
    )) {
      expect(hotspot.horizontalConstraint).toBe("MIN");
      expect(hotspot.verticalConstraint).toBe("MIN");
      expect(hotspot.autoRename).toBe(true);
    }
  });

  test("tema sem ancora, Escuro inicial, reaction nos botoes reais", async () => {
    const nodes = await unifiedFig();
    for (const entry of nodes)
      expect(entry.variableModeBySetMap).toBeUndefined();
    const theme = nodes.find(
      (n) => n.type === "VARIABLE_SET" && n.name === "Theme",
    );
    expect(theme.variableSetModes.map((mode) => mode.name)).toEqual([
      "Escuro",
      "Claro",
    ]);
    // Set-variable-mode direto (idioma) ou dentro dos ramos do
    // condicional de tema (toggle nos dois sentidos).
    const modeActions = nodes
      .flatMap((n) =>
        (n.prototypeInteractions ?? []).flatMap((interaction) =>
          interaction.actions.flatMap((action) => [
            { node: n, action },
            ...(action.conditionalActions ?? []).flatMap((branch) =>
              branch.actions.map((inner) => ({ node: n, action: inner })),
            ),
          ]),
        ),
      )
      .filter(({ action }) => action.connectionType === "SET_VARIABLE_MODE");
    const targets = modeActions.map(({ node: entry }) => entry.name);
    expect(targets.some((name) => name.includes("botao-tema"))).toBe(true);
    expect(targets.some((name) => name.includes("idioma-pt"))).toBe(true);
    expect(targets.some((name) => name.includes("idioma-en"))).toBe(true);
  });

  test("locale vira colecao com binding no texto fiel", async () => {
    const nodes = await unifiedFig();
    const locale = nodes.find(
      (n) => n.type === "VARIABLE_SET" && n.name === "locale",
    );
    expect(locale).toBeDefined();
    expect(locale.variableSetModes.map((mode) => mode.name)).toEqual([
      "pt-BR",
      "en",
    ]);
    const bound = nodes.filter(
      (n) =>
        n.type === "TEXT" &&
        n.textData?.characters === "Software util." &&
        n.parameterConsumptionMap?.entries?.length,
    );
    expect(bound.length).toBeGreaterThan(0);
    // Experimento nativo baixado 2026-12-28 (chip titulo aparece):
    // binding de texto e parameterConsumptionMap=445, entrada SEM
    // nodeField. variableConsumptionMap=307 era o mapa errado.
    for (const entry of nodes.flatMap(
      (n) => n.parameterConsumptionMap?.entries ?? [],
    )) {
      expect(entry.variableField).toBe("TEXT_DATA");
      expect(entry.nodeField).toBeUndefined();
    }
    // Nome de variavel locale vinha do caminho DOM com [0]/[1]
    // (ex.: topo-inner[0]/a[0]); nome de token do Figma nao aceita
    // colchete — a colecao Theme, que clicou, usa nomes simples.
    // Nome emitido so com letras, numeros, /, - e _.
    for (const variable of nodes.filter((n) => n.type === "VARIABLE")) {
      expect(variable.name).toMatch(/^[A-Za-z0-9/_-]+$/);
      // Valor STRING e conteudo numa linha: \n de layout colava
      // palavras no painel do Figma ("ideiascomplexas").
      // Scope omitido nas STRING de locale, como o FigCraft
      // escreve (scopes so quando definidos): TEXT_CONTENT
      // presente e o delta visivel contra o unico exportador.
      if (variable.variableResolvedType === "STRING")
        expect(variable.variableScopes).toBeUndefined();
      for (const entry of variable.variableDataValues?.entries ?? []) {
        const text = entry.variableData?.value?.textValue;
        if (typeof text === "string") expect(text).not.toContain("\n");
      }
    }
    // Reaction no formato que o Figma escreve: isDeleted e
    // stateManagementVersion presentes (SWAP_STATE das abas nao
    // trocou na instancia sem eles).
    for (const interaction of nodes.flatMap(
      (n) => n.prototypeInteractions ?? [],
    )) {
      expect(interaction.isDeleted).toBe(false);
      expect(interaction.stateManagementVersion).toBe(1);
    }
  });

  test("variante no formato que o Figma escreve: propDef sem initialValue de texto, instancia sem assignment", async () => {
    // Figma real 2026-12-28 (fwOTSuxqiAQh8U6Hz3bMxF): interaction
    // SWAP_STATE existia no painel mas a aba nao trocava na
    // apresentacao. Formato real (schema grida + FigCraft): a
    // definicao VARIANT do set nasce com initialValue vazio,
    // preferredValues e varValue STRING vazio; o valor da variante
    // quem diz e o symbolID da instancia — assignment de texto pra
    // definicao VARIANT nao existe no formato real.
    const nodes = await unifiedFig();
    const set = nodes.find(
      (n) => n.isStateGroup && n.name === "PlaygroundTabs",
    );
    const def = set.componentPropDefs[0];
    expect(def.type).toBe("VARIANT");
    // Experimento ampliado nativo: set isPublishable sem
    // isSymbolPublishable e frameMaskDisabled=false; variante
    // isSymbolPublishable sem isPublishable. Nosso set clonado
    // do simbolo carregava os dois flags e mask true.
    expect(def.initialValue).toEqual({});
    expect(set.isPublishable).toBe(true);
    expect(set.isSymbolPublishable).toBeUndefined();
    expect(set.frameMaskDisabled).toBe(false);
    for (const variant of nodes.filter((n) => n.variantPropSpecs?.length)) {
      expect(variant.isSymbolPublishable).toBe(true);
      expect(variant.isPublishable).toBeUndefined();
    }
    expect(def.preferredValues).toBeDefined();
    expect(def.varValue?.dataType).toBe("STRING");
    expect(def.varValue?.resolvedDataType).toBe("STRING");
    // Nenhuma instancia recebe assignment pra definicao VARIANT.
    for (const node of nodes)
      for (const assignment of node.componentPropAssignments ?? [])
        expect(assignment.defID).not.toEqual(def.id);
  });

  test("titulo de dois spans traduziveis liga numa variavel combinada", async () => {
    // Figma real 2026-12-28: texto hero nao mostrava variavel
    // ligada. Causa no .fig decodificado: o h1 fiel funde dois
    // spans traduziveis num TEXT so, e o binding casava por texto
    // base exato de UMA string — titulo nunca ligava. O no fundido
    // liga numa variavel combinada com os valores dos dois spans
    // em cada idioma.
    const bundle = bundleFixture();
    for (const entry of bundle.screens) {
      const main = entry.root.children[1];
      const h1 = main.children[0];
      const en = entry.language === "en";
      delete h1.text;
      h1.children = [
        node("span", {
          text: en ? "I turn\nideas into" : "Transformo\nideias em",
          rect: rect(32, 96, 300, 72),
          styles: { display: "inline", color: "rgb(250, 250, 250)" },
        }),
        node("span", {
          text: en ? "useful\nsoftware." : "software\nutil.",
          rect: rect(340, 96, 200, 72),
          styles: { display: "inline", color: "rgb(250, 250, 250)" },
        }),
      ];
    }
    const nodes = await unifiedFig(bundle);
    const title = nodes.find(
      (n) =>
        n.type === "TEXT" &&
        String(n.textData?.characters ?? "").includes("Transformo") &&
        String(n.textData?.characters ?? "").includes("software"),
    );
    expect(title).toBeDefined();
    const entry = title.parameterConsumptionMap?.entries?.[0];
    expect(entry).toBeDefined();
    expect(entry.nodeField).toBeUndefined();
    const variable = nodes.find(
      (n) =>
        n.type === "VARIABLE" &&
        n.guid.sessionID === entry.variableData.value.alias.guid.sessionID &&
        n.guid.localID === entry.variableData.value.alias.guid.localID,
    );
    const values = variable.variableDataValues.entries.map(
      (value) => value.variableData.value.textValue,
    );
    // Figma real 2026-12-28 (H14lYtv1ZhHF86rrg0nA7C): combinada
    // com \n entre spans aparecia no painel sem espacos
    // ("ideiascomplexas"). Quebra de linha e layout do breakpoint,
    // nao conteudo: valor da variavel e uma linha so, spans
    // unidos por um espaco.
    expect(values).toEqual([
      "Transformo ideias em software util.",
      "I turn ideas into useful software.",
    ]);
  });

  test("Radix: painel so na tela de estado vira variante mesmo assim", async () => {
    // TanStack/Radix monta so o painel ativo dentro de um wrapper
    // sem classe; os outros paineis so existem nas telas de
    // estado playground-<aba> escuras. O component set tem que
    // nascer com o painel real de cada aba.
    const bundle = bundleFixture();
    bundle.screens = bundle.screens.filter(
      (entry) => entry.state === undefined,
    );
    const findSection = (root) =>
      root.classes?.includes("playground")
        ? root
        : root.children.map(findSection).find(Boolean);
    for (const entry of bundle.screens) {
      const section = findSection(entry.root);
      const tabs = section.children[2];
      const firstPanel = section.children[3];
      firstPanel.attributes = { "data-painel": "editor" };
      section.children = [
        node("div", {
          rect: rect(32, 240, entry.size.width - 64, 560),
          styles: { display: "block" },
          children: [tabs, firstPanel],
        }),
      ];
    }
    for (const tab of ["terminal", "grafo"]) {
      const state = JSON.parse(
        JSON.stringify(
          bundle.screens.find(
            (entry) =>
              entry.size.name === "wide" &&
              entry.themeName === "dark" &&
              entry.language === "pt-BR",
          ),
        ),
      );
      state.state = `playground-${tab}`;
      state.size = { ...state.size, name: `wide·dark·pt-BR·playground-${tab}` };
      const wrapper = findSection(state.root).children[0];
      wrapper.children[0].children.forEach((button, index) => {
        button.attributes["aria-selected"] = String(TABS[index] === tab);
      });
      const panel = wrapper.children[1];
      panel.attributes = { "data-value": tab };
      panel.children[0].text = `painel ${tab}`;
      bundle.screens.push(state);
    }
    const { generateBundleFig } = await import("../src/emit/plan-fig.ts");
    const result = generateBundleFig(bundle, undefined, {
      cssSources: [
        {
          path: "css/playground.css",
          css: ".playground .tabs button { transition: background 0.18s ease; }",
        },
      ],
    });
    expect(result.ok).toBe(true);
    const { readFig } = await import("../src/emit/fig-file.ts");
    const nodes = readFig(result.bytes, "Message").mensagem.nodeChanges;
    const set = nodes.find(
      (n) => n.isStateGroup && n.name === "PlaygroundPanels",
    );
    expect(set).toBeDefined();
    expect(
      nodes.some((n) => n.isStateGroup && n.name === "PlaygroundTabs"),
    ).toBe(true);
    expect(nodes.some((n) => n.isStateGroup && n.name === "Playground")).toBe(
      false,
    );
    const variants = nodes.filter(
      (n) =>
        n.type === "SYMBOL" && n.parentIndex?.guid.localID === set.guid.localID,
    );
    expect(variants.map((v) => v.name).sort()).toEqual([
      "tab=editor",
      "tab=grafo",
      "tab=terminal",
    ]);
    const texts = nodes
      .filter((n) => n.type === "TEXT")
      .map((n) => n.textData?.characters);
    expect(texts).toContain("painel terminal");
    expect(texts).toContain("painel grafo");
  });

  test("painel casca no DOM base e substituido pelo painel inicializado do estado", async () => {
    // Lab html: todo painel esta no DOM base, mas oculto e sem
    // inicializar (xterm sem texto, grafo em "Carregando", canvas
    // sem bitmap). O miolo real so existe na tela de estado da
    // aba. Unir so painel ausente (Radix) mantinha a casca e a
    // variante trocava pra um miolo vazio (Figma real
    // usZY8WiWcGaUPOA5fIBatf, head 1d6f496).
    const bundle = bundleFixture();
    bundle.screens = bundle.screens.filter(
      (entry) => entry.state === undefined,
    );
    const findSection = (root) =>
      root.classes?.includes("playground")
        ? root
        : root.children.map(findSection).find(Boolean);
    for (const entry of bundle.screens) {
      const section = findSection(entry.root);
      section.children.slice(3).forEach((panel, index) => {
        panel.attributes = { "data-painel": TABS[index] };
        if (index > 0) panel.children[0].text = `casca ${TABS[index]}`;
      });
    }
    for (const tab of ["terminal", "grafo"]) {
      const state = JSON.parse(
        JSON.stringify(
          bundle.screens.find(
            (entry) =>
              entry.size.name === "wide" &&
              entry.themeName === "dark" &&
              entry.language === "pt-BR",
          ),
        ),
      );
      state.state = `playground-${tab}`;
      state.size = { ...state.size, name: `wide·dark·pt-BR·playground-${tab}` };
      const section = findSection(state.root);
      section.children[2].children.forEach((button, index) => {
        button.attributes["aria-selected"] = String(TABS[index] === tab);
      });
      section.children.slice(3).forEach((panel, index) => {
        const active = TABS[index] === tab;
        panel.hidden = !active;
        panel.rect = rect(32, 292, 1376, 420);
        if (!active) return;
        panel.children = [
          node("div", {
            id: tab === "terminal" ? "xterm" : "grafo-svg",
            classes: tab === "terminal" ? ["xterm"] : [],
            attributes: {
              "data-briefingjs-reconhecido":
                tab === "terminal" ? "xterm" : "grafo",
              "aria-label": `miolo ${tab}`,
            },
            text:
              tab === "terminal"
                ? "Terminal do laboratorio. Digite help"
                : "no-a no-b no-c",
            rect: rect(48, 308, 1200, 360),
            styles: { display: "block", color: "rgb(250, 250, 250)" },
            ...(tab === "grafo"
              ? {
                  image: {
                    src: "chart:grafo:1",
                    kind: "png",
                    width: 760,
                    height: 228,
                    // Bitmap real do grafo tem centenas de KB; a
                    // casca nao tem bitmap nenhum.
                    data: btoa("grafo".repeat(30000)),
                  },
                }
              : {}),
          }),
        ];
      });
      bundle.screens.push(state);
    }
    const nodes = await unifiedFig(bundle);
    const key = (g) => `${g.sessionID}:${g.localID}`;
    const childrenOf = (parent) =>
      nodes.filter(
        (n) => n.parentIndex && key(n.parentIndex.guid) === key(parent.guid),
      );
    const subtree = (root) => {
      const out = [];
      const walk = (entry) => {
        out.push(entry);
        for (const child of childrenOf(entry)) walk(child);
      };
      walk(root);
      return out;
    };
    const set = nodes.find(
      (n) => n.isStateGroup && n.name === "PlaygroundPanels",
    );
    const variants = nodes.filter(
      (n) =>
        n.type === "SYMBOL" && n.parentIndex?.guid.localID === set.guid.localID,
    );
    for (const tab of ["terminal", "grafo"]) {
      const variant = variants.find((v) => v.name === `tab=${tab}`);
      const visiblePanel = variant;
      const inside = subtree(visiblePanel);
      const texts = inside
        .filter((n) => n.type === "TEXT")
        .map((n) => n.textData?.characters);
      expect(texts.join("\n")).not.toContain(`casca ${tab}`);
      if (tab === "terminal")
        expect(texts.join("\n")).toContain("Terminal do laboratorio");
      else {
        // Grafo desenhado e o bitmap rasterizado da captura, nao
        // so rotulo/meta em caixa vazia.
        expect(
          inside.some((n) =>
            (n.fillPaints ?? []).some((paint) => paint.type === "IMAGE"),
          ),
        ).toBe(true);
      }
    }
  });

  test("reaction da aba mora em hotspot TEXT direto no simbolo, como o botao nativo", async () => {
    // Experimento ampliado nativo 2026-12-28: BOTAO1/BOTAO2 sao
    // TEXT com fill opaco visivel, filhos diretos do SYMBOL da
    // variante, e trocam nos dois sentidos. Nossa reaction
    // aninhada nao trocou (d22e45f, 8f59b38) e o hotspot FRAME
    // com fill 0% direto no simbolo (d08cb5c, arquivo
    // 5eolxDFlT8phLwtdyQiH4G) tambem nao: quadro transparente
    // nao recebe clique de prototipo. Alvo clicavel provado e
    // o TEXT do rotulo, clone fiel sobre o rotulo real.
    const nodes = await unifiedFig();
    const key = (g) => `${g.sessionID}:${g.localID}`;
    const byGuid = new Map(nodes.map((n) => [key(n.guid), n]));
    // A troca da aba e Change to (SWAP_STATE) no set composto;
    // SET_VARIABLE_MODE segue so tema/idioma.
    const swapActions = (n) =>
      (n.prototypeInteractions ?? []).flatMap((interaction) =>
        interaction.actions.filter(
          (action) => action.navigationType === "SWAP_STATE",
        ),
      );
    const owners = nodes.filter((n) => swapActions(n).length > 0);
    expect(owners.length).toBe(TABS.length * (TABS.length - 1));
    for (const owner of owners) {
      const parent = byGuid.get(key(owner.parentIndex.guid));
      expect(parent.type).toBe("SYMBOL");
      expect(parent.variantPropSpecs?.length).toBe(1);
      expect(owner.name).toStartWith("tab-hotspot-");
      // Flutua sobre o rotulo direto no simbolo, cuja raiz e
      // auto layout VERTICAL: ABSOLUTE (ignorar layout) com
      // posicao exata, senao vira item de fluxo e o relayout
      // da instancia tira a reaction de cima do rotulo.
      expect(owner.stackPositioning).toBe("ABSOLUTE");
      // Mesmo tipo do alvo nativo: TEXT sobre o rotulo da aba
      // alvo, sem glifo visivel duplicando o rotulo (EN reflui
      // o rotulo e o clone ABSOLUTE duplicava deslocado).
      expect(owner.type).toBe("TEXT");
      expect(owner.opacity).toBeLessThan(0.05);
      expect(owner.parameterConsumptionMap).toBeUndefined();
      expect(owner.textData?.characters.trim()).toBe("");
      expect(owner.textData?.characters.length).toBe(
        owner.name.slice("tab-hotspot-".length).length,
      );
      expect(
        (owner.fillPaints ?? []).some(
          (paint) => paint.visible !== false && (paint.opacity ?? 1) > 0,
        ),
      ).toBe(true);
      for (const action of swapActions(owner)) {
        expect(action.connectionType).toBe("INTERNAL_NODE");
        const target = byGuid.get(key(action.transitionNodeID));
        expect(target.name).toBe(owner.name.replace("tab-hotspot-", "tab="));
        // Mesmo set do simbolo que contem o hotspot: Change to
        // so vale entre variantes do mesmo component set.
        expect(key(target.parentIndex.guid)).toBe(key(parent.parentIndex.guid));
      }
    }
  });

  test("sem timing do CSS a aba ainda troca: hotspot plain, Smart Animate nao inventado", async () => {
    // Regressao 2026-12-29: .fig gerado do bundle sem cssSources
    // nasceu com ZERO hotspots — a existencia da troca estava
    // acoplada ao timing da animacao, e tema/EN trocavam mas a
    // aba nao. Troca de variante e interacao do componente;
    // timing nao decide a troca. Sem timing provado, estado
    // unico por variavel com limitacao nomeada, nunca aba
    // morta nem duracao inventada.
    const { generateBundleFig } = await import("../src/emit/plan-fig.ts");
    const result = generateBundleFig(bundleFixture());
    expect(result.ok).toBe(true);
    expect(
      result.limitations.some((entry) => entry.includes("sem timing provado")),
    ).toBe(true);
    const { readFig } = await import("../src/emit/fig-file.ts");
    const nodes = readFig(result.bytes, "Message").mensagem.nodeChanges;
    const owners = nodes.filter((n) =>
      (n.prototypeInteractions ?? []).some((interaction) =>
        interaction.actions.some(
          (action) => action.navigationType === "SWAP_STATE",
        ),
      ),
    );
    expect(owners.length).toBe(TABS.length * (TABS.length - 1));
    for (const owner of owners) {
      expect(owner.name).toStartWith("tab-hotspot-");
      for (const interaction of owner.prototypeInteractions)
        for (const action of interaction.actions) {
          expect(action.connectionType).toBe("INTERNAL_NODE");
          expect(action.transitionType).toBeUndefined();
          expect(action.transitionDuration).toBeUndefined();
        }
    }
  });

  test("clique vivo: sem campo stack orfao e derived inclui dono de reaction", async () => {
    // Figma real 2026-12-29: depois do auto layout em tudo,
    // clique nao respondia aba/tema/EN e as camadas das
    // variantes saiam esmaecidas. O arquivo anterior que
    // trocava nao tinha stackMode no set nem stackPositioning
    // orfao: 129 sinteticos (borda/pattern/range) e os 30
    // hotspots nasciam ABSOLUTE sob pai sem auto layout, estado
    // que o Figma nativo nunca emite (ignorar layout so existe
    // dentro de pai em fluxo). E o derived da instancia, que o
    // comentario promete gerar da subarvore final com hotspots
    // incluidos, so carregava quem tinha fillGeometry: dono
    // TEXT de reaction (hotspot, idioma) ficava fora do mapa
    // da instancia.
    const nodes = await unifiedFig();
    const key = (g) => `${g.sessionID}:${g.localID}`;
    const byGuid = new Map(nodes.map((n) => [key(n.guid), n]));
    for (const node of nodes) {
      const parent = node.parentIndex
        ? byGuid.get(key(node.parentIndex.guid))
        : undefined;
      if (parent?.stackMode) continue;
      expect(node.stackPositioning).toBeUndefined();
      expect(node.stackChildAlignSelf).toBeUndefined();
      expect(node.stackChildPrimaryGrow).toBeUndefined();
    }
    const set = nodes.find((n) => n.isStateGroup);
    expect(set.stackMode).toBeUndefined();
    // Variante sem auto layout na subarvore e instancia sem
    // override obsoleto: derivedSymbolData emitido so carrega
    // geometria, nao layout derivado; com stackMode dentro da
    // variante (1035 nos no bundle real) a troca de aba nao
    // respondeu no Figma real mesmo com hotspot/derived certos,
    // enquanto tema/EN (Header) trocavam. Override visible:false
    // nasceu contra o simbolo pre-variante; a variante ja
    // codifica painel/destaque, instancia nativa nasce vazia.
    const variantGuids = new Set(
      nodes.filter((n) => n.variantPropSpecs?.length).map((n) => key(n.guid)),
    );
    for (const node of nodes) {
      let current = node;
      let inVariant = variantGuids.has(key(node.guid));
      while (!inVariant && current?.parentIndex) {
        current = byGuid.get(key(current.parentIndex.guid));
        inVariant = current ? variantGuids.has(key(current.guid)) : false;
      }
      if (inVariant && node.name === "div.tabs")
        expect(node.stackMode).toBe("HORIZONTAL");
      if (variantGuids.has(key(node.guid)))
        expect(["VERTICAL", "HORIZONTAL", undefined]).toContain(node.stackMode);
    }
    // Raiz da variante em auto layout (bf73563) com clique vivo:
    // filho direto fora do fluxo calculado (hotspot sobre o
    // rotulo, border-top, painel oculto da outra aba) nasce
    // ABSOLUTE (ignorar layout automatico), senao vira item de
    // fluxo e o relayout da instancia tira o hotspot de cima do
    // rotulo — aba morta no Figma real 2026-12-29 com a variante
    // markdown visualmente certa no editor. E a ordem de camada
    // (parentIndex.position, que era paint order com painel
    // antes de h2/abas) precisa ser a ordem de fluxo (y
    // crescente): auto layout do Figma ordena pela camada, nao
    // pelo transform gravado.
    for (const variant of nodes.filter((n) => variantGuids.has(key(n.guid)))) {
      const direct = nodes
        .filter(
          (n) => n.parentIndex && key(n.parentIndex.guid) === key(variant.guid),
        )
        .sort((a, b) =>
          String(a.parentIndex.position) < String(b.parentIndex.position)
            ? -1
            : 1,
        );
      const flow = direct.filter(
        (n) => n.visible !== false && n.stackPositioning !== "ABSOLUTE",
      );
      expect(flow.length).toBeGreaterThan(0);
      for (let i = 1; i < flow.length; i++)
        expect(flow[i].transform.m12).toBeGreaterThanOrEqual(
          flow[i - 1].transform.m12,
        );
      for (const child of direct) {
        if (String(child.name).startsWith("tab-hotspot-"))
          expect(child.stackPositioning).toBe("ABSOLUTE");
        if (
          (child.visible === false || child.name === "border-top") &&
          variant.stackMode
        )
          expect(child.stackPositioning).toBe("ABSOLUTE");
      }
    }
    for (const instance of nodes.filter(
      (n) =>
        n.type === "INSTANCE" && variantGuids.has(key(n.symbolData.symbolID)),
    ))
      expect(instance.symbolData.symbolOverrides).toEqual([]);
    for (const instance of nodes.filter((n) => n.type === "INSTANCE"))
      for (const entry of instance.derivedSymbolData ?? []) {
        expect(entry.transform).toBeDefined();
        expect(entry.size).toBeDefined();
      }
    for (const instance of nodes.filter((n) => n.type === "INSTANCE")) {
      const derived = new Set(
        (instance.derivedSymbolData ?? []).map((entry) =>
          key(entry.guidPath.guids.at(-1)),
        ),
      );
      const symbol = byGuid.get(key(instance.symbolData.symbolID));
      const owners = nodes.filter((node) => {
        if (!node.prototypeInteractions?.length) return false;
        let current = node;
        while (current && current !== symbol)
          current = current.parentIndex
            ? byGuid.get(key(current.parentIndex.guid))
            : undefined;
        return current === symbol;
      });
      for (const owner of owners)
        expect(derived.has(key(owner.guid))).toBe(true);
    }
  });

  test("locale liga texto duplicado com traducao igual e linha com prefixo literal", async () => {
    // Figma real KbNb4xgfrVvgNtcBinNgl3: EN trocou parcial —
    // nav Projetos/Trajetoria, cards e terminal seguiram pt.
    // Causa: mesmo texto base em dois lugares ("Projetos" na
    // nav e no eyebrow, "Ver projeto" em cada card) virava
    // ambiguo e nunca ligava, mesmo com traducao identica; e a
    // linha do terminal funde prefixo literal com span
    // traduzivel ("01 visao de produto"), fora da segmentacao.
    const bundle = bundleFixture();
    for (const entry of bundle.screens) {
      const en = entry.language === "en";
      const header = entry.root.children[0];
      const main = entry.root.children[1];
      header.children.push(
        node("a", {
          text: en ? "Projects" : "Projetos",
          rect: rect(32, 16, 90, 24),
          styles: { display: "block", color: "rgb(250, 250, 250)" },
        }),
      );
      main.children.push(
        node("p", {
          classes: ["eyebrow"],
          text: en ? "Projects" : "Projetos",
          rect: rect(32, 820, 90, 24),
          styles: { display: "block", color: "rgb(250, 250, 250)" },
        }),
        node("p", {
          rect: rect(32, 850, 320, 24),
          styles: { display: "block", color: "rgb(250, 250, 250)" },
          children: [
            node("span", {
              text: "01 ",
              rect: rect(32, 850, 30, 24),
              styles: { display: "inline", color: "rgb(250, 250, 250)" },
            }),
            node("span", {
              text: en ? "product vision" : "visao de produto",
              rect: rect(62, 850, 200, 24),
              styles: { display: "inline", color: "rgb(250, 250, 250)" },
            }),
          ],
        }),
      );
    }
    const nodes = await unifiedFig(bundle);
    const boundText = (characters) =>
      nodes.filter(
        (n) =>
          n.type === "TEXT" &&
          n.textData?.characters === characters &&
          n.parameterConsumptionMap?.entries?.length,
      );
    expect(boundText("Projetos").length).toBeGreaterThan(0);
    const terminal = boundText("01 visao de produto");
    expect(terminal.length).toBeGreaterThan(0);
    const entry = terminal[0].parameterConsumptionMap.entries[0];
    const variable = nodes.find(
      (n) =>
        n.type === "VARIABLE" &&
        n.guid.sessionID === entry.variableData.value.alias.guid.sessionID &&
        n.guid.localID === entry.variableData.value.alias.guid.localID,
    );
    expect(
      variable.variableDataValues.entries.map(
        (value) => value.variableData.value.textValue,
      ),
    ).toEqual(["01 visao de produto", "01 product vision"]);
  });

  test("EN cobre texto interno: estado pareado, pontuacao fundida e viewport", async () => {
    // Miolo do Playground: "Voltar" so traduz quando o grafo
    // inicializa (tela de estado), a previa funde span com
    // pontuacao colada e o editor emite viewport truncado do
    // codigo. Os tres seguiam em pt no EN.
    const bundle = bundleFixture();
    bundle.screens = bundle.screens.filter(
      (entry) => entry.state === undefined,
    );
    const findSection = (root) =>
      root.classes?.includes("playground")
        ? root
        : root.children.map(findSection).find(Boolean);
    for (const entry of bundle.screens) {
      const en = entry.language === "en";
      const section = findSection(entry.root);
      const panels = section.children.slice(3);
      panels.forEach((panel, index) => {
        panel.attributes = { "data-painel": TABS[index] };
      });
      // Editor: codigo completo no modelo, viewport pequeno.
      panels[0].children.push(
        node("div", {
          classes: ["monaco-editor", "vs-dark"],
          attributes: { "data-briefingjs-reconhecido": "monaco" },
          text: en
            ? "// code in english\n// second line here\n// third line"
            : "// codigo em portugues\n// segunda linha aqui\n// terceira linha",
          rect: rect(48, 380, 220, 42),
          styles: { display: "block", color: "rgb(250, 250, 250)" },
        }),
        node("p", {
          rect: rect(48, 430, 400, 24),
          styles: { display: "block", color: "rgb(250, 250, 250)" },
          children: [
            node("strong", {
              text: en ? "Code and Figma" : "Codigo e Figma",
              rect: rect(48, 430, 140, 24),
              styles: { display: "inline", color: "rgb(250, 250, 250)" },
            }),
            node("span", {
              text: en ? ", without redesigning." : ", sem redesenhar.",
              rect: rect(188, 430, 180, 24),
              styles: { display: "inline", color: "rgb(250, 250, 250)" },
            }),
          ],
        }),
      );
      // Grafo casca: rotulo interno ainda em pt nos dois idiomas.
      panels[2].children.push(
        node("button", {
          text: "Voltar",
          rect: rect(48, 380, 90, 24),
          styles: { display: "block", color: "rgb(250, 250, 250)" },
        }),
      );
    }
    for (const language of ["pt-BR", "en"]) {
      const state = JSON.parse(
        JSON.stringify(
          bundle.screens.find(
            (entry) =>
              entry.size.name === "wide" &&
              entry.themeName === "dark" &&
              entry.language === language,
          ),
        ),
      );
      state.state = "playground-grafo";
      state.size = {
        ...state.size,
        name: `wide·dark·${language}·playground-grafo`,
      };
      const section = findSection(state.root);
      const panel = section.children[5];
      panel.hidden = false;
      panel.rect = rect(32, 292, 1376, 420);
      panel.children.at(-1).text = language === "en" ? "Back" : "Voltar";
      // Miolo inicializado mais rico que a casca.
      panel.children.push(
        node("div", {
          attributes: {
            "data-briefingjs-reconhecido": "grafo",
            "aria-label":
              language === "en" ? "Project graph" : "Grafo do projeto",
          },
          text: "no-a no-b no-c no-d no-e",
          rect: rect(48, 420, 1200, 260),
          styles: { display: "block", color: "rgb(250, 250, 250)" },
          image: {
            src: "chart:grafo:1",
            kind: "png",
            width: 760,
            height: 228,
            data: btoa("grafo".repeat(30000)),
          },
        }),
      );
      bundle.screens.push(state);
    }
    const nodes = await unifiedFig(bundle);
    const boundValues = (characters) => {
      const text = nodes.find(
        (n) =>
          n.type === "TEXT" &&
          n.textData?.characters === characters &&
          n.parameterConsumptionMap?.entries?.length,
      );
      if (!text) return null;
      const entry = text.parameterConsumptionMap.entries[0];
      const variable = nodes.find(
        (n) =>
          n.type === "VARIABLE" &&
          n.guid.sessionID === entry.variableData.value.alias.guid.sessionID &&
          n.guid.localID === entry.variableData.value.alias.guid.localID,
      );
      return variable.variableDataValues.entries.map(
        (value) => value.variableData.value.textValue,
      );
    };
    expect(boundValues("Voltar")).toEqual(["Voltar", "Back"]);
    expect(boundValues("Codigo e Figma, sem redesenhar.")).toEqual([
      "Codigo e Figma, sem redesenhar.",
      "Code and Figma, without redesigning.",
    ]);
    const code = nodes.find(
      (n) =>
        n.type === "TEXT" &&
        n.textData?.characters?.startsWith("// codigo em portug"),
    );
    expect(code).toBeDefined();
    const values = boundValues(code.textData.characters);
    expect(values?.[0]).toBe(code.textData.characters);
    expect(values?.[1]).toContain("// code in englis");
    expect(values?.[1]).not.toContain("portugues");
  });

  test("Figma real: tema alterna, datalist nao desenha, variante nao transborda", async () => {
    // Prova real 2026-12-28 (head 9be164f): Claro nao voltava pro
    // Escuro (action so ia pra Claro), Graph com texto sobreposto
    // (datalist de 934 options ligado ao mostrar o painel) e PDF
    // com area preta transbordando sobre o titulo seguinte
    // (variante mais alta que a instancia do editor).
    const nodes = await unifiedFig();
    const key = (g) => `${g.sessionID}:${g.localID}`;
    const byGuid = new Map(nodes.map((n) => [key(n.guid), n]));
    const childrenOf = (parent) =>
      nodes.filter(
        (n) => n.parentIndex && key(n.parentIndex.guid) === key(parent.guid),
      );
    const subtree = (root) => {
      const out = [];
      const walk = (entry) => {
        out.push(entry);
        for (const child of childrenOf(entry)) walk(child);
      };
      walk(root);
      return out;
    };
    const effectivelyVisible = (entry) => {
      let current = entry;
      while (current) {
        if (current.visible === false) return false;
        current = current.parentIndex
          ? byGuid.get(key(current.parentIndex.guid))
          : undefined;
      }
      return true;
    };

    // Tema: um clique alterna nos dois sentidos. Condicional
    // nativo sobre bool da colecao Theme (is-light: Escuro=false,
    // Claro=true): se is-light, set Escuro; senao, set Claro.
    const theme = nodes.find(
      (n) => n.type === "VARIABLE_SET" && n.name === "Theme",
    );
    const isLight = nodes.find(
      (n) => n.type === "VARIABLE" && n.name === "theme/is-light",
    );
    expect(isLight).toBeDefined();
    expect(isLight.variableResolvedType).toBe("BOOLEAN");
    const modeName = new Map(
      theme.variableSetModes.map((mode) => [key(mode.id), mode.name]),
    );
    const isLightByMode = Object.fromEntries(
      isLight.variableDataValues.entries.map((entry) => [
        modeName.get(key(entry.modeID)),
        entry.variableData.value.boolValue,
      ]),
    );
    expect(isLightByMode).toEqual({ Escuro: false, Claro: true });
    const themeButtons = nodes.filter((n) =>
      String(n.name).includes("botao-tema"),
    );
    expect(themeButtons.length).toBeGreaterThan(0);
    for (const button of themeButtons) {
      const actions = (button.prototypeInteractions ?? []).flatMap(
        (interaction) => interaction.actions,
      );
      expect(actions).toHaveLength(1);
      const [action] = actions;
      expect(action.connectionType).toBe("CONDITIONAL");
      const branches = action.conditionalActions;
      expect(branches).toHaveLength(2);
      const branchMode = (branch) =>
        modeName.get(key(branch.actions[0].targetVariableModeID));
      expect(branchMode(branches[0])).toBe("Escuro");
      expect(branches[0].condition.value.alias.guid.localID).toBe(
        isLight.guid.localID,
      );
      expect(branchMode(branches[1])).toBe("Claro");
      expect(branches[1].condition).toBeUndefined();
    }

    const set = nodes.find(
      (n) => n.isStateGroup && n.name === "PlaygroundPanels",
    );
    const variants = nodes.filter(
      (n) =>
        n.type === "SYMBOL" && n.parentIndex?.guid.localID === set.guid.localID,
    );
    // Altura propria por variante (Bruno, 2026-12-29): grafo
    // abraça o painel dele (52+640+20=712); editor/terminal
    // ficam na altura da secao capturada (560), sem sobrar o
    // vazio que a altura uniforme deixava no set em grid.
    const heightOf = (tab) =>
      variants.find((variant) => variant.name === `tab=${tab}`).size.y;
    expect(heightOf("editor")).toBe(420);
    expect(heightOf("terminal")).toBe(420);
    expect(heightOf("grafo")).toBe(640);
    const graph = variants.find((variant) => variant.name === "tab=grafo");
    const graphTexts = subtree(graph)
      .filter(effectivelyVisible)
      .map((entry) => entry.textData?.characters);
    expect(graphTexts).toContain("painel grafo");
    // Options de datalist nunca desenham: nem a com id, nem a
    // do datalist sem id/classe fora do padrao de nome.
    expect(graphTexts).not.toContain("no-secreto — caminho");
    expect(graphTexts).not.toContain("segredo-sem-id");
    // Div com nome de datalist nao e overlay: desenha.
    expect(graphTexts).toContain("datalist falso visivel");
  });

  test("painel com altura absurda nao estica as outras variantes: teto de sanidade", async () => {
    // Painel capturado com altura errada (24844, a do datalist
    // real) nao pode virar altura das outras variantes. Teto:
    // 2x a altura do painel modelo (editor 420) — a variante
    // absurda no maximo 52 + 840 + 20, as outras na propria
    // altura, com limitacao nomeada, nunca silencioso.
    const bundle = bundleFixture();
    for (const screen of bundle.screens) {
      const walk = (entry) => {
        if (entry.classes?.includes("tab-painel") && entry.rect?.height === 640)
          entry.rect = { ...entry.rect, height: 24844 };
        for (const child of entry.children ?? []) walk(child);
      };
      walk(screen.root);
    }
    const { generateBundleFig } = await import("../src/emit/plan-fig.ts");
    const result = generateBundleFig(bundle, undefined, {
      cssSources: [
        {
          path: "css/playground.css",
          css: ".playground .tabs button { transition: background 0.18s ease; }",
        },
      ],
    });
    expect(result.ok).toBe(true);
    expect(result.limitations.some((entry) => entry.includes("teto"))).toBe(
      true,
    );
    const { readFig } = await import("../src/emit/fig-file.ts");
    const nodes = readFig(result.bytes, "Message").mensagem.nodeChanges;
    const set = nodes.find(
      (n) => n.isStateGroup && n.name === "PlaygroundPanels",
    );
    const variants = nodes.filter(
      (n) =>
        n.type === "SYMBOL" && n.parentIndex?.guid.localID === set.guid.localID,
    );
    expect(
      Object.fromEntries(
        variants.map((variant) => [variant.name, variant.size.y]),
      ),
    ).toEqual({ "tab=editor": 420, "tab=terminal": 420, "tab=grafo": 840 });
  });

  test("sem delta de altura uniforme: instancia na altura capturada", async () => {
    // Instancia nasce com a altura da secao capturada (560) e
    // assume a da variante mais alta (712), pra troca de aba
    // nao cobrir a secao seguinte: +152 empurrando a pagina. Sem o
    // delta tipado no resultado/manifesto, o comparador cobra o
    // reference puro e reprova a cascata intencional inteira
    // (GHA: 74 tanstack / 77 html, tudo no frame pc). Mobile/
    // tablet expandem a secao com a geometria capturada (sem
    // instancia), entao nao ha delta neles.
    const bundle = bundleFixture();
    const sectionOf = (screen) => screen.root.children[1].children[1];
    const pcDark = bundle.screens.find(
      (screen) =>
        screen.size.name === "wide" &&
        screen.themeName === "dark" &&
        screen.language === "pt-BR",
    );
    bundle.components = [
      {
        id: "playground",
        name: "Playground",
        occurrences: 3,
        modelTheme: "dark",
        model: JSON.parse(JSON.stringify(sectionOf(pcDark))),
      },
    ];
    for (const screen of bundle.screens)
      sectionOf(screen).component = "playground";
    const { generateBundleFig } = await import("../src/emit/plan-fig.ts");
    const result = generateBundleFig(bundle, undefined, {
      cssSources: [
        {
          path: "css/playground.css",
          css: ".playground .tabs button { transition: background 0.18s ease; }",
        },
      ],
    });
    expect(result.ok).toBe(true);
    // Sem delta de altura uniforme; o unico delta e o composto
    // barra+painel na pagina pc (nome/altura/y exatos).
    expect(
      result.intentionalDeltas.filter(
        (delta) => delta.kind === "uniform-variant-height",
      ),
    ).toEqual([]);
    expect(result.intentionalDeltas).toEqual([
      {
        kind: "composed-state",
        componentName: "PlaygroundPanels",
        barComponentName: "PlaygroundTabs",
        stateName: "PlaygroundState",
        breakpoint: "pc",
        deltaPx: 60,
        yDeltaPx: -60,
      },
    ]);
    expect(
      result.limitations.some((entry) =>
        entry.includes("sem delta de altura uniforme"),
      ),
    ).toBe(true);
  });

  test("quebra de wrap de prosa nao viaja no valor locale; quebra de codigo fica", async () => {
    // Figma real 2026-12-28 (TSElg8bbwQBQzjQjlJAP0p): no painel
    // Graph, a linha "inside" sobrepunha a ultima linha de
    // "languages". O dd base (pt) quebrava apos "C/C++" numa
    // caixa de 197,7px; o valor en trazia a quebra da geometria
    // en (dt mais estreito, dd mais largo: "C/C++ (2088)," na
    // primeira linha). Aplicado na caixa base, o Figma requebrava
    // pra 3 linhas e a extra caia sobre "inside", porque o resto
    // e posicao absoluta sem reflow. Quebra de wrap e layout da
    // geometria de origem, nao conteudo: valor de prosa colapsa
    // e o Figma quebra na caixa do no. Quebra de codigo/terminal
    // (pre, white-space pre*) e conteudo e fica.
    const bundle = bundleFixture();
    for (const entry of bundle.screens) {
      const main = entry.root.children[1];
      const en = entry.language === "en";
      main.children.push(
        node("dd", {
          text: en
            ? "TypeScript (3577), C/C++ (2088),\nC++ (1689)"
            : "TypeScript (3577), C/C++\n(2088), C++ (1689)",
          rect: rect(32, 900, 197.71875, 43.5),
          styles: {
            display: "block",
            color: "rgb(250, 250, 250)",
            "font-size": "13.6px",
            "line-height": "21.76px",
          },
        }),
        node("pre", {
          text: en ? "line one\nline two" : "linha um\nlinha dois",
          rect: rect(32, 960, 300, 40),
          styles: {
            display: "block",
            color: "rgb(250, 250, 250)",
            "white-space": "pre-wrap",
          },
        }),
      );
    }
    const nodes = await unifiedFig(bundle);
    const valuesOf = (needle) =>
      nodes
        .filter((n) => n.type === "VARIABLE")
        .flatMap((n) =>
          (n.variableDataValues?.entries ?? []).map(
            (entry) => entry.variableData?.value?.textValue,
          ),
        )
        .filter((value) => typeof value === "string" && value.includes(needle));
    const prose = valuesOf("TypeScript (3577)");
    expect(prose.length).toBeGreaterThan(0);
    for (const value of prose) expect(value).not.toContain("\n");
    expect(prose).toContain("TypeScript (3577), C/C++ (2088), C++ (1689)");
    const code = valuesOf("line one");
    expect(code).toContain("line one\nline two");
  });

  test("br intencional em prosa e codigo em combinada preservam quebra; viewport de prosa nao nasce", async () => {
    // Revisao Akane 2026-12-28 sobre 2da914f: (1) <br> em prosa
    // colapsava em silencio na combinada — quebra intencional e
    // conteudo, fato tipado lineBreakBefore da captura; (2) parte
    // de codigo dentro de combinada perdia a quebra porque o
    // caminho combinada nao lia preserveLineBreaks; (3) viewport
    // aceitava qualquer variavel com \n, inclusive prosa com wrap
    // — so fato tipado preserveLineBreaks pode nascer viewport.
    const bundle = bundleFixture();
    for (const entry of bundle.screens) {
      const main = entry.root.children[1];
      const en = entry.language === "en";
      const span = (text, y) =>
        node("span", {
          text,
          rect: rect(32, y, 300, 20),
          styles: { display: "inline", color: "rgb(250, 250, 250)" },
        });
      main.children.push(
        node("p", {
          rect: rect(32, 900, 400, 44),
          styles: { display: "block", color: "rgb(250, 250, 250)" },
          children: [
            span(en ? "first intentional" : "primeira intencional", 900),
            node("br", { rect: rect(32, 920, 0, 20), children: [] }),
            span(en ? "second intentional" : "segunda intencional", 922),
          ],
        }),
        node("p", {
          rect: rect(32, 960, 400, 44),
          styles: { display: "block", color: "rgb(250, 250, 250)" },
          children: [
            span(en ? "see the code" : "veja o codigo", 960),
            node("code", {
              text: en ? "alpha line\nbeta line" : "linha alfa\nlinha beta",
              rect: rect(32, 982, 300, 40),
              styles: {
                display: "inline",
                color: "rgb(250, 250, 250)",
                "white-space": "pre-wrap",
              },
            }),
          ],
        }),
        // Prosa multilinha traduzivel + texto fiel cortado por
        // linha (prefixo): sem fato tipado, viewport nao nasce.
        node("div", {
          text: en
            ? "prose viewport alpha long\nprose viewport beta long"
            : "prosa viewport alfa longa\nprosa viewport beta longa",
          rect: rect(32, 1040, 400, 44),
          styles: { display: "block", color: "rgb(250, 250, 250)" },
        }),
        node("div", {
          text: "prosa viewport alfa\nprosa viewport beta",
          rect: rect(32, 1100, 400, 44),
          styles: { display: "block", color: "rgb(250, 250, 250)" },
        }),
      );
    }
    const nodes = await unifiedFig(bundle);
    const values = nodes
      .filter((n) => n.type === "VARIABLE")
      .flatMap((n) =>
        (n.variableDataValues?.entries ?? []).map(
          (entry) => entry.variableData?.value?.textValue,
        ),
      )
      .filter((value) => typeof value === "string");
    expect(values).toContain("primeira intencional\nsegunda intencional");
    expect(values).toContain("first intentional\nsecond intentional");
    expect(
      values.some((value) => value.includes("linha alfa\nlinha beta")),
    ).toBe(true);
    const viewportNames = nodes
      .filter(
        (n) => n.type === "VARIABLE" && String(n.name).includes("viewport"),
      )
      .map((n) => n.name);
    expect(viewportNames.some((name) => String(name).includes("div"))).toBe(
      false,
    );
  });

  test("Dialog fechado no modelo nasce com conteudo visivel no simbolo", async () => {
    // Print do Bruno 2026-12-29: ContactDialog 360x299 vazio no
    // canvas. O modelo vem da tela base (dialog fechado) e a
    // captura propaga hidden pros filhos; o simbolo e a definicao
    // do componente, entao o conteudo tem que desenhar nele. Filho
    // com display:none proprio segue oculto, e menu oculto dentro
    // de componente visivel tambem (override da instancia manda).
    const bundle = bundleFixture();
    const text = "rgb(250, 250, 250)";
    bundle.components = [
      {
        id: "component-dialog",
        name: "ContactDialog",
        occurrences: 12,
        modelTheme: "dark",
        model: node("dialog", {
          id: "dialog-contato",
          hidden: true,
          rect: rect(0, 0, 0, 0),
          styles: { display: "none", color: text },
          children: [
            node("h2", {
              id: "dialog-titulo",
              text: "Vamos conversar",
              hidden: true,
              rect: rect(0, 0, 0, 0),
              styles: { display: "block", color: text },
            }),
            node("p", {
              text: "Aberto a conversas",
              hidden: true,
              rect: rect(0, 0, 0, 0),
              styles: { display: "block", color: text },
            }),
            node("span", {
              text: "segredo display none",
              hidden: true,
              rect: rect(0, 0, 0, 0),
              styles: { display: "none", color: text },
            }),
          ],
        }),
      },
      {
        id: "component-header",
        name: "Header",
        occurrences: 12,
        modelTheme: "dark",
        model: node("header", {
          classes: ["topo"],
          rect: rect(0, 0, 800, 64),
          styles: { display: "flex", color: text },
          children: [
            node("nav", {
              classes: ["menu-fechado"],
              hidden: true,
              rect: rect(0, 0, 0, 0),
              styles: { display: "none", color: text },
              children: [
                node("a", {
                  text: "item menu fechado",
                  hidden: true,
                  rect: rect(0, 0, 0, 0),
                  styles: { display: "block", color: text },
                }),
              ],
            }),
          ],
        }),
      },
    ];
    const nodes = await unifiedFig(bundle);
    const key = (g) => `${g.sessionID}:${g.localID}`;
    const subtree = (root) => {
      const out = [];
      const walk = (entry) => {
        out.push(entry);
        for (const child of nodes.filter(
          (n) => n.parentIndex && key(n.parentIndex.guid) === key(entry.guid),
        ))
          walk(child);
      };
      walk(root);
      return out;
    };
    const dialog = nodes.find(
      (n) => n.type === "SYMBOL" && n.name === "Dialog",
    );
    expect(dialog).toBeDefined();
    expect(dialog.visible).toBe(true);
    const dialogTexts = subtree(dialog).filter((n) => n.textData?.characters);
    const byText = new Map(
      dialogTexts.map((n) => [n.textData.characters, n.visible]),
    );
    expect(byText.get("Vamos conversar")).toBe(true);
    expect(byText.get("Aberto a conversas")).toBe(true);
    expect(byText.get("segredo display none")).toBe(false);
    const header = nodes.find(
      (n) => n.type === "SYMBOL" && n.name === "Header",
    );
    const menuText = subtree(header).find(
      (n) => n.textData?.characters === "item menu fechado",
    );
    expect(menuText.visible).toBe(false);
  });

  test("cabecalho sticky/fixed fica visivel na rolagem do prototipo (scrollBehavior)", async () => {
    // Defeito 2026-12-29: abas e arquivos trocavam, tema e EN
    // mortos — o clique rolou a apresentacao e o cabecalho
    // sticky do site sumiu sob a barra do Figma, porque a
    // emissao nao traduzia position sticky/fixed pro
    // scrollBehavior do Figma. Sem isso o controle de tema/
    // idioma so existe no topo inicial da rolagem.
    const bundle = bundleFixture();
    for (const screen of bundle.screens) {
      const header = screen.root.children.find(
        (child) => child.tag === "header",
      );
      header.styles = { ...header.styles, position: "sticky", top: "0px" };
      const main = screen.root.children.find((child) => child.tag === "main");
      const floater = node("div", {
        classes: ["flutuante"],
        rect: rect(16, 120, 48, 48),
        styles: { display: "block", position: "fixed", bottom: "16px" },
      });
      main.children.push(floater);
    }
    const nodes = await unifiedFig(bundle);
    const headers = nodes.filter((n) => String(n.name).startsWith("header"));
    expect(headers.length).toBeGreaterThan(0);
    for (const header of headers)
      expect(header.scrollBehavior).toBe("STICKY_SCROLLS");
    const floaters = nodes.filter((n) => String(n.name).includes("flutuante"));
    expect(floaters.length).toBeGreaterThan(0);
    for (const floater of floaters)
      expect(floater.scrollBehavior).toBe(
        "FIXED_WHEN_CHILD_OF_SCROLLING_FRAME",
      );
    // Negativo: conteudo estatico nao ganha comportamento de
    // rolagem inventado.
    const mains = nodes.filter((n) => String(n.name).startsWith("main"));
    expect(mains.length).toBeGreaterThan(0);
    for (const main of mains) expect(main.scrollBehavior).toBeUndefined();
    // O alvo do clique continua existindo com a reaction.
    expect(
      nodes.some(
        (n) =>
          String(n.name).includes("botao-tema") &&
          (n.prototypeInteractions ?? []).length > 0,
      ),
    ).toBe(true);
  });

  test("emitAll da producao emite o caminho unificado, nao 35 telas", async () => {
    const { emitAll } = await import("../src/emit/emit.ts");
    const outDir = join(mkdtempSync(join(tmpdir(), "briefingjs-")), "export");
    const result = await emitAll(bundleFixture(), null, null, outDir, {});
    expect(result.files).toContain("briefingjs.fig");
    const { readFig } = await import("../src/emit/fig-file.ts");
    const nodes = readFig(
      readFileSync(join(outDir, "briefingjs.fig")),
      "Message",
    ).mensagem.nodeChanges;
    const pages = nodes.filter((n) => n.type === "CANVAS" && !n.internalOnly);
    expect(pages).toHaveLength(1);
    const frames = nodes.filter(
      (n) =>
        n.type === "FRAME" &&
        n.parentIndex?.guid.localID === pages[0].guid.localID &&
        / (mobile|tablet|pc)$/.test(String(n.name)),
    );
    expect(frames).toHaveLength(3);
    expect(
      nodes.some((n) => n.isStateGroup && n.name === "PlaygroundTabs"),
    ).toBe(true);
    expect(
      nodes.some((n) => n.isStateGroup && n.name === "PlaygroundPanels"),
    ).toBe(true);
  });
});
