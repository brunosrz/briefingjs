// Gates da issue #4 na área theme/componente/.fig:
// nome semântico (nunca Li/Link/Div/Campo/Svg/H2), theme sem
// contaminação de biblioteca e paints ligados a variável relidos
// do .fig emitido. Roda com bun test (imports TS diretos).
import { describe, expect, test } from "bun:test";
import { buildTheme } from "../src/core/theme.ts";
import { bundleToGraph } from "../src/core/graph.ts";
import { inspectFigPaints } from "../src/emit/emit.ts";
import { detectarComponentes, ehNomeGenerico } from "../old/builder/src/components.ts";
import { extrairTheme, parseCss } from "../old/builder/src/css.ts";
import { gerarFig } from "../old/builder/src/fig-bundle.ts";
import { lerFig } from "../old/builder/src/fig.ts";

const no = (tag, extra = {}) => ({ tag, classes: [], estilos: {}, filhos: [], ...extra });
const tela = (raiz) => [{ rota: "/", titulo: "t", tamanho: { nome: "wide", largura: 1366, altura: 768 }, raiz }];

describe("componente semântico", () => {
  test("li repetido sem classe ganha nome da seção ancestral, não Li", () => {
    const item = (texto) =>
      no("li", { filhos: [no("a", { texto, filhos: [no("span", { texto: "→" })] })] });
    const raiz = no("body", {
      filhos: [
        no("section", {
          id: "projetos",
          filhos: [no("h2", { texto: "Projetos" }), no("ul", { filhos: [item("Alpha"), item("Beta")] })],
        }),
      ],
    });
    const componentes = detectarComponentes(tela(raiz));
    expect(componentes.length).toBeGreaterThan(0);
    for (const c of componentes) {
      expect(ehNomeGenerico(c.nome)).toBe(false);
      expect(c.nomeProveniencia).toBeTruthy();
    }
    expect(componentes.some((c) => c.nome.startsWith("Projetos"))).toBe(true);
  });

  test("data-component, aria-label e classe semântica mandam no nome", () => {
    const card = (titulo) =>
      no("div", {
        atributos: { "data-component": "CardProduto" },
        filhos: [no("h3", { texto: titulo }), no("p", { texto: "desc" })],
      });
    const link = (texto) =>
      no("a", {
        classes: ["nav-link", "flex", "px-4"],
        filhos: [no("span", { texto }), no("svg", { filhos: [no("path")] })],
      });
    const raiz = no("body", {
      filhos: [card("Um"), card("Dois"), no("nav", { filhos: [link("Início"), link("Sobre")] })],
    });
    const nomes = detectarComponentes(tela(raiz)).map((c) => c.nome);
    expect(nomes).toContain("CardProduto");
    expect(nomes.some((n) => n.startsWith("NavLink"))).toBe(true);
    for (const n of nomes) expect(ehNomeGenerico(n)).toBe(false);
  });

  test("svg/h2/campo repetidos sem marcador caem no fallback descritivo único", () => {
    const campo = () =>
      no("label", { filhos: [no("span", { texto: "Nome" }), no("input")] });
    const raiz = no("body", { filhos: [no("form", { filhos: [campo(), campo()] })] });
    const componentes = detectarComponentes(tela(raiz));
    for (const c of componentes) {
      expect(ehNomeGenerico(c.nome)).toBe(false);
      expect(c.nome).not.toBe("Campo");
    }
  });

  test("grafo renomeia componente genérico de bundle antigo", () => {
    const modelo = no("li", {
      filhos: [no("a", { texto: "Alpha", filhos: [no("span", { texto: "x" })] })],
    });
    const bundle = {
      versao: 1, geradoEm: new Date().toISOString(),
      projeto: { pasta: ".", nome: "p", framework: "html", gerenciador: null, scriptDev: null },
      captura: "navegador",
      theme: { claro: { "--bg": "#fff" }, escuro: { "--bg": "#000" } },
      componentes: [{ id: "componente-1", nome: "Li", ocorrencias: 2, modelo }],
      biblioteca: [],
      telas: tela(no("body", { filhos: [modelo] })),
      avisos: [],
    };
    const graph = bundleToGraph(bundle);
    const comp = graph.entities.find((e) => e.kind === "componente");
    expect(comp.name).not.toBe("Li");
    expect(ehNomeGenerico(comp.name)).toBe(false);
    expect(comp.payload.nomeProveniencia).toBeTruthy();
    expect(comp.payload.nomeOriginalGenerico).toBe("Li");
  });
});

describe("theme sem contaminação", () => {
  test("extrairTheme separa @layer theme/properties e --tw-* do projeto", () => {
    const css = `
      @layer theme { :root, :host { --color-red-500: oklch(0.6 0.2 25); --font-sans: -apple-system, sans-serif; } }
      @layer properties { *, :before { --tw-rotate-x: initial; } }
      :root { --page: #111113; --text: #fafafa; --font-sans: "Inter", sans-serif; }
      html[data-tema="claro"] { --page: #fafafa; --text: #18181b; }
    `;
    const theme = extrairTheme(parseCss(css));
    expect(Object.keys(theme.escuro).sort()).toEqual(["--font-sans", "--page", "--text"]);
    expect(theme.escuro["--font-sans"]).toContain("Inter");
    expect(theme.claro["--page"]).toBe("#fafafa");
    expect(theme.bibliotecaVars).toEqual(["--color-red-500", "--tw-rotate-x"]);
    expect(theme.origens["--font-sans"]).toContain("sobrescreve default de biblioteca");
  });

  test("buildTheme com biblioteca separada passa; dentro do theme reprova", () => {
    const bundle = (theme) => ({
      theme,
      telas: [{ raiz: no("body", { estilos: { "background-color": "var(--page)", color: "var(--text)" } }) }],
    });
    const separado = buildTheme(bundle({
      claro: { "--page": "#fafafa", "--text": "#18181b" },
      escuro: { "--page": "#111113", "--text": "#fafafa" },
      origens: { "--page": ":root sem layer", "--text": ":root sem layer" },
      bibliotecaVars: ["--color-red-500", "--tw-rotate-x"],
    }));
    expect(separado.counts.project).toBe(2);
    expect(separado.counts.library).toBe(0);
    expect(separado.counts.librarySeparated).toBe(2);
    expect(separado.sanity.ok).toBe(true);

    const contaminado = buildTheme(bundle({
      claro: { "--page": "#fafafa", "--tw-rotate-x": "0" },
      escuro: { "--page": "#111113", "--tw-rotate-x": "0" },
    }));
    expect(contaminado.counts.library).toBe(1);
    expect(contaminado.sanity.ok).toBe(false);
  });

  test("contagem bate com o CSS fonte do lab (13 vars, sem Tailwind)", () => {
    const fonte = `:root{--page:#111113;--surface:#18181b;--text:#fafafa;--blue:#3399ff}
      html[data-tema="claro"]{--page:#fafafa;--surface:#fff;--text:#18181b;--blue:#0070f3}
      @layer theme{:root{--color-zinc-900:#18181b;--font-sans:-apple-system}}`;
    const theme = buildTheme(
      { theme: { claro: { "--page": "#fafafa" }, escuro: { "--page": "#111113" } }, telas: [] },
      [{ path: "src/geral.css", css: fonte }],
    );
    expect(theme.counts.declaredProject).toBe(4);
    expect(theme.counts.project).toBe(4);
  });
});

describe("paints ligados a variável no .fig", () => {
  const bundle = {
    versao: 1, geradoEm: new Date().toISOString(),
    projeto: { pasta: ".", nome: "probe", framework: "html", gerenciador: null, scriptDev: null },
    captura: "navegador",
    theme: {
      claro: { "--page": "#fafafa", "--text": "#18181b", "--line": "#e4e4e7" },
      escuro: { "--page": "#111113", "--text": "#fafafa", "--line": "#29292e" },
      padrao: "escuro",
      origens: { "--page": ":root", "--text": ":root", "--line": ":root" },
      bibliotecaVars: ["--color-red-500"],
    },
    componentes: [], biblioteca: [],
    telas: [{
      rota: "/", titulo: "Probe", tema: "claro",
      tamanho: { nome: "wide", largura: 1366, altura: 768 },
      raiz: no("body", {
        estilos: { "background-color": "rgb(250, 250, 250)" },
        retangulo: { x: 0, y: 0, largura: 1366, altura: 768 },
        filhos: [
          no("div", {
            classes: ["card"], texto: "Ola",
            estilos: {
              "background-color": "var(--page)",
              color: "rgb(24, 24, 27)",
              "border-color": "rgb(228, 228, 231)",
              "border-width": "1px",
              "border-style": "solid",
            },
            retangulo: { x: 40, y: 40, largura: 320, altura: 200 },
          }),
          no("p", {
            texto: "literal sem token",
            estilos: { color: "#ff0000" },
            retangulo: { x: 40, y: 260, largura: 320, altura: 24 },
          }),
        ],
      }),
    }],
    avisos: [],
  };

  test("relendo o .fig: colorVar aponta pro VARIABLE certo, modos Claro/Escuro", async () => {
    const bytes = gerarFig(bundle);
    const paints = await inspectFigPaints(bytes);
    expect(paints.error).toBeNull();
    expect(paints.variables).toBe(3);
    expect(paints.modes).toEqual(["Claro", "Escuro"]);
    // Fundo do frame e do root são literais do tema da tela
    // (tablet claro renderizou preto no Figma real com o fundo
    // ligado em --page, modo Claro e literal claro); texto
    // rgb=--text e borda rgb=--line seguem ligados, e o
    // #ff0000 literal fica sem vínculo.
    expect(paints.boundToVariable).toBeGreaterThanOrEqual(2);
    expect(paints.literal).toBeGreaterThanOrEqual(3);

    const { mensagem } = lerFig(bytes, "Message");
    const nodes = mensagem.nodeChanges;
    const variaveis = new Map(
      nodes.filter((n) => n.type === "VARIABLE").map((n) => [n.name, n]),
    );
    expect([...variaveis.keys()].sort()).toEqual(["line", "page", "text"]);
    // Regressões do Figma real (2026-12-26), em duas rodadas:
    // 1) vínculo com dataType/resolvedDataType trocados recusou a
    //    importação ("Internal error during import");
    // 2) key/assetRef de publicação nos nós e no alias fizeram o
    //    arquivo importar SEM variáveis locais — painel "Nenhuma
    //    variável foi criada neste arquivo", frames claro escuros.
    // Variável local é só guid: sem key, sem assetRef, morando na
    // página interna, com coleção e modos que os valores cobrem.
    const colecao = nodes.find((n) => n.type === "VARIABLE_SET");
    const interna = nodes.find((n) => n.name === "Internal Only Canvas");
    expect(interna.type).toBe("CANVAS");
    expect(interna.internalOnly).toBe(true);
    expect(interna.visible).toBe(false);
    expect(colecao.key).toBeUndefined();
    expect(colecao.parentIndex.guid).toEqual(interna.guid);
    const modos = colecao.variableSetModes;
    expect(modos.map((m) => m.name)).toEqual(["Claro", "Escuro"]);
    for (const variavel of variaveis.values()) {
      expect(variavel.key).toBeUndefined();
      expect(variavel.parentIndex.guid).toEqual(interna.guid);
      expect(variavel.variableSetID).toEqual({ guid: colecao.guid });
      expect(
        variavel.variableDataValues.entries.map((e) => e.modeID),
      ).toEqual(modos.map((m) => m.id));
    }
    const aliases = [];
    for (const n of nodes)
      for (const campo of ["fillPaints", "strokePaints"])
        for (const paint of n[campo] ?? []) {
          if (paint.colorVar) aliases.push(paint.colorVar);
          for (const stop of paint.stopsVar ?? [])
            if (stop.colorVar) aliases.push(stop.colorVar);
        }
    expect(aliases.length).toBeGreaterThanOrEqual(paints.boundToVariable);
    const porGuid = new Map(
      [...variaveis.values()].map((v) => [JSON.stringify(v.guid), v]),
    );
    for (const alias of aliases) {
      expect(alias.dataType).toBe("ALIAS");
      expect(alias.resolvedDataType).toBe("COLOR");
      expect(alias.value.alias.assetRef).toBeUndefined();
      expect(porGuid.get(JSON.stringify(alias.value.alias.guid))).toBeDefined();
    }
    // Frame claro: modo explícito Claro na coleção e fundo
    // literal claro (#fafafa) SEM colorVar — fundo ligado em
    // --page renderizou preto no tablet claro do Figma real
    // mesmo com modo e literal certos.
    const frame = nodes.find((n) => n.type === "FRAME");
    expect(frame.variableModeBySetMap.entries).toEqual([
      { variableSetID: { guid: colecao.guid }, variableModeID: modos[0].id },
    ]);
    expect(frame.fillPaints[0].color.r).toBeCloseTo(250 / 255, 3);
    expect(frame.fillPaints[0].colorVar).toBeUndefined();
    // Valores por modo na variável: page claro #fafafa / escuro #111113.
    const page = nodes.find((n) => n.type === "VARIABLE" && n.name === "page");
    const valores = page.variableDataValues.entries.map(
      (e) => e.variableData.value.colorValue,
    );
    expect(valores[0].r).toBeCloseTo(250 / 255, 3);
    expect(valores[1].r).toBeCloseTo(17 / 255, 3);
  });
});

describe("fundo do frame no Figma real (flagra do Bruno)", () => {
  // Computed style de verdade: fill/stroke existem em todo HTML
  // (fill preto e stroke-width 1px são padrão), border-color sem
  // borda repete currentColor. Nada disso pode virar paint.
  const bundleTema = (tema, fundo, texto) => ({
    versao: 1, geradoEm: new Date().toISOString(),
    projeto: { pasta: ".", nome: "probe", framework: "html", gerenciador: null, scriptDev: null },
    captura: "navegador",
    theme: {
      claro: { "--page": "#fafafa", "--surface": "#ffffff", "--text": "#18181b" },
      escuro: { "--page": "#111113", "--surface": "#18181b", "--text": "#fafafa" },
      padrao: "escuro",
    },
    componentes: [], biblioteca: [],
    telas: [{
      rota: "/", titulo: "Probe", tema,
      tamanho: { nome: `wide·${tema}`, largura: 1366, altura: 768 },
      raiz: no("body", {
        estilos: {
          "background-color": fundo, color: texto,
          fill: "rgb(0, 0, 0)", stroke: "none", "stroke-width": "1px",
          "border-width": "0px", "border-style": "none",
          "border-color": texto,
        },
        retangulo: { x: 0, y: 0, largura: 1366, altura: 768 },
        filhos: [
          no("section", {
            classes: ["hero"],
            estilos: {
              "background-color": "rgba(0, 0, 0, 0)", color: texto,
              fill: "rgb(0, 0, 0)", "stroke-width": "1px",
              "border-width": "0px", "border-style": "none",
            },
            retangulo: { x: 0, y: 0, largura: 1366, altura: 800 },
            filhos: [no("p", { texto: "Ola", estilos: { color: texto } })],
          }),
          no("svg", {
            estilos: { fill: "rgb(0, 0, 0)", stroke: texto, "stroke-width": "2px" },
            retangulo: { x: 0, y: 820, largura: 24, altura: 24 },
            filhos: [no("path", {
              atributos: { d: "M0 0 L24 24" },
              estilos: { fill: "rgb(0, 0, 0)", stroke: texto, "stroke-width": "2px" },
              retangulo: { x: 0, y: 820, largura: 24, altura: 24 },
            })],
          }),
        ],
      }),
    }],
    avisos: [],
  });

  for (const [tema, fundo, texto, esperado] of [
    ["claro", "rgb(250, 250, 250)", "rgb(24, 24, 27)", 250 / 255],
    ["escuro", "rgb(17, 17, 19)", "rgb(250, 250, 250)", 17 / 255],
  ]) {
    test(`body ${tema}: fundo literal do tema, sem preto fixo nem borda inventada`, () => {
      const { mensagem } = lerFig(gerarFig(bundleTema(tema, fundo, texto)), "Message");
      const nodes = mensagem.nodeChanges;
      const body = nodes.find((n) => n.name === "body");
      const frame = nodes.find(
        (n) => n.type === "FRAME" && n.name.includes(tema),
      );
      // Fundo visível do tema capturado como literal, sem
      // colorVar: frame+root são a pilha de fundo da tela e o
      // tablet claro renderizou preto no Figma real com esse
      // fundo ligado em --page (modo Claro, literal claro).
      expect(body.fillPaints).toHaveLength(1);
      expect(body.fillPaints[0].color.r).toBeCloseTo(esperado, 3);
      expect(body.fillPaints[0].opacity).toBe(1);
      expect(body.fillPaints[0].colorVar).toBeUndefined();
      expect(frame.fillPaints[0].color.r).toBeCloseTo(esperado, 3);
      expect(frame.fillPaints[0].colorVar).toBeUndefined();
      expect(body.strokePaints).toEqual([]);
      // Section transparente full-frame: nenhum paint, nunca preto.
      const hero = nodes.find((n) => n.name === "section.hero");
      expect(hero.fillPaints).toEqual([]);
      expect(hero.strokePaints).toEqual([]);
      // Nenhum nó full-frame com fill literal preto opaco.
      for (const n of nodes) {
        if ((n.size?.x ?? 0) < 1366) continue;
        for (const paint of n.fillPaints ?? []) {
          const pretoLiteral =
            paint.type === "SOLID" && !paint.colorVar &&
            paint.color.r === 0 && paint.color.g === 0 &&
            paint.color.b === 0 && paint.opacity === 1;
          expect(pretoLiteral).toBe(false);
        }
      }
      // SVG continua com fill/stroke próprios.
      const svg = nodes.find((n) => n.name === "svg");
      expect(svg.fillPaints).toEqual([]);
      const path = nodes.find((n) => n.name === "path");
      expect(path.strokePaints).toHaveLength(1);
      expect(path.strokeWeight).toBe(2);
    });
  }
});

describe("tema invertido no Figma real (flagra do Bruno)", () => {
  // Valores reais do lab html: #fafafa é --page no claro e --text
  // no escuro; #18181b é --text no claro e --surface no escuro;
  // card claro #ffffff só existe como --surface claro. Modelo de
  // componente capturado na tela CLARA, tema padrão escuro: emitir
  // o símbolo assumindo o padrão ligava o título em surface
  // (branco no claro, preto no escuro) e deixava o card literal.
  const theme = {
    claro: {
      "--page": "#fafafa", "--surface": "#ffffff", "--text": "#18181b",
      "--muted": "#52525b", "--line": "#e4e4e7", "--blue": "#0070f3",
    },
    escuro: {
      "--page": "#111113", "--surface": "#18181b", "--text": "#fafafa",
      "--muted": "#a1a1aa", "--line": "#29292e", "--blue": "#3399ff",
    },
    padrao: "escuro",
  };
  const modeloClaro = no("section", {
    classes: ["hero"],
    estilos: { "background-color": "rgba(0, 0, 0, 0)", color: "rgb(24, 24, 27)" },
    retangulo: { x: 0, y: 0, largura: 1366, altura: 600 },
    filhos: [
      no("h1", {
        texto: "Transformo ideias complexas",
        estilos: { color: "rgb(24, 24, 27)" },
        retangulo: { x: 40, y: 40, largura: 800, altura: 60 },
      }),
      no("article", {
        classes: ["card"],
        estilos: {
          "background-color": "rgb(255, 255, 255)",
          color: "rgb(24, 24, 27)",
          "border-color": "rgb(228, 228, 231)",
          "border-width": "1px", "border-style": "solid",
        },
        retangulo: { x: 40, y: 140, largura: 320, altura: 200 },
        filhos: [
          no("p", {
            texto: "Descricao do card",
            estilos: { color: "rgb(82, 82, 91)" },
            retangulo: { x: 60, y: 160, largura: 280, altura: 24 },
          }),
          no("input", {
            estilos: { "background-color": "rgb(250, 250, 250)", color: "rgb(24, 24, 27)" },
            retangulo: { x: 60, y: 200, largura: 280, altura: 40 },
          }),
        ],
      }),
    ],
  });
  const bundle = (componente) => ({
    versao: 1, geradoEm: new Date().toISOString(),
    projeto: { pasta: ".", nome: "probe", framework: "html", gerenciador: null, scriptDev: null },
    captura: "navegador", theme, biblioteca: [], avisos: [],
    componentes: [componente],
    telas: [{
      rota: "/", titulo: "Probe", tema: "claro",
      tamanho: { nome: "wide·claro", largura: 1366, altura: 768 },
      raiz: no("body", {
        estilos: { "background-color": "rgb(250, 250, 250)", color: "rgb(24, 24, 27)" },
        retangulo: { x: 0, y: 0, largura: 1366, altura: 768 },
        filhos: [{ ...modeloClaro, componente: "componente-1" }],
      }),
    }],
  });
  const variavelDe = (nodes, paint) => {
    const guid = paint?.colorVar?.value?.alias?.guid;
    return nodes.find(
      (n) => n.type === "VARIABLE" && JSON.stringify(n.guid) === JSON.stringify(guid),
    )?.name;
  };

  for (const [rotulo, componente] of [
    ["com temaModelo da captura", { id: "componente-1", nome: "Inicio", ocorrencias: 2, temaModelo: "claro", modelo: modeloClaro }],
    ["bundle antigo sem temaModelo (infere pelas cores)", { id: "componente-1", nome: "Inicio", ocorrencias: 2, modelo: modeloClaro }],
  ]) {
    test(`modelo claro ${rotulo}: titulo em text, card em surface, input em page`, async () => {
      const bytes = gerarFig(bundle(componente));
      const { mensagem } = lerFig(bytes, "Message");
      const nodes = mensagem.nodeChanges;
      const titulo = nodes.find(
        (n) => n.type === "TEXT" && n.textData?.characters?.includes("Transformo ideias"),
      );
      expect(variavelDe(nodes, titulo.fillPaints[0])).toBe("text");
      const card = nodes.find((n) => n.name === "article.card");
      expect(variavelDe(nodes, card.fillPaints[0])).toBe("surface");
      expect(variavelDe(nodes, card.strokePaints[0])).toBe("line");
      const descricao = nodes.find(
        (n) => n.type === "TEXT" && n.textData?.characters?.includes("Descricao do card"),
      );
      expect(variavelDe(nodes, descricao.fillPaints[0])).toBe("muted");
      const input = nodes.find((n) => n.name === "input");
      expect(variavelDe(nodes, input.fillPaints[0])).toBe("page");
      const paints = await inspectFigPaints(bytes);
      expect(paints.contrastFailures).toEqual([]);
    });
  }

  test("comparador pega texto invisivel por modo no .fig decodificado", async () => {
    // Theme quebrado de propósito: --page claro igual ao --text.
    const quebrado = bundle({
      id: "componente-1", nome: "Inicio", ocorrencias: 2, temaModelo: "claro", modelo: modeloClaro,
    });
    quebrado.theme = {
      ...theme,
      claro: { ...theme.claro, "--page": "#18181b" },
    };
    const paints = await inspectFigPaints(gerarFig(quebrado));
    expect(paints.contrastFailures.length).toBeGreaterThan(0);
    expect(paints.contrastFailures.some((f) => f.mode === "Claro")).toBe(true);
  });
});

describe("texto com fundo proprio (botao primario)", () => {
  test("branco sobre azul nao vira branco sobre branco: frame de fundo + texto filho", async () => {
    const bundle = {
      versao: 1, geradoEm: new Date().toISOString(),
      projeto: { pasta: ".", nome: "probe", framework: "html", gerenciador: null, scriptDev: null },
      captura: "navegador",
      theme: {
        claro: { "--page": "#fafafa", "--text": "#18181b", "--blue": "#0070f3" },
        escuro: { "--page": "#111113", "--text": "#fafafa", "--blue": "#3399ff" },
        padrao: "escuro",
      },
      componentes: [], biblioteca: [], avisos: [],
      telas: [{
        rota: "/", titulo: "Probe", tema: "claro",
        tamanho: { nome: "wide·claro", largura: 1366, altura: 768 },
        raiz: no("body", {
          estilos: { "background-color": "rgb(250, 250, 250)", color: "rgb(24, 24, 27)" },
          retangulo: { x: 0, y: 0, largura: 1366, altura: 768 },
          filhos: [
            no("a", {
              classes: ["btn", "btn-primario"], texto: "Meu GitHub",
              estilos: {
                color: "rgb(255, 255, 255)",
                "background-color": "rgb(0, 112, 243)",
                "border-color": "rgb(0, 112, 243)",
                "border-width": "1px", "border-style": "solid",
                "border-radius": "10px", padding: "10px 18px",
              },
              retangulo: { x: 40, y: 40, largura: 160, altura: 44 },
            }),
          ],
        }),
      }],
    };
    const bytes = gerarFig(bundle);
    const { mensagem } = lerFig(bytes, "Message");
    const nodes = mensagem.nodeChanges;
    const texto = nodes.find(
      (n) => n.type === "TEXT" && n.textData?.characters === "Meu GitHub",
    );
    const pai = nodes.find(
      (n) => JSON.stringify(n.guid) === JSON.stringify(texto.parentIndex.guid),
    );
    expect(pai.type).toBe("FRAME");
    expect(pai.name).toBe("a.btn.btn-primario");
    const blue = nodes.find((n) => n.type === "VARIABLE" && n.name === "blue");
    expect(pai.fillPaints[0].colorVar.value.alias.guid).toEqual(blue.guid);
    const paints = await inspectFigPaints(bytes);
    expect(paints.contrastFailures).toEqual([]);
  });
});
