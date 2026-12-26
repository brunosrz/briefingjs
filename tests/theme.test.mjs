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
const tela = (raiz) => [{ rota: "/", titulo: "t", tamanho: { nome: "laptop", largura: 1440, altura: 900 }, raiz }];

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
      rota: "/", titulo: "Probe",
      tamanho: { nome: "laptop", largura: 1440, altura: 900 },
      raiz: no("body", {
        estilos: { "background-color": "rgb(17, 17, 19)" },
        retangulo: { x: 0, y: 0, largura: 1440, altura: 900 },
        filhos: [
          no("div", {
            classes: ["card"], texto: "Ola",
            estilos: {
              "background-color": "var(--page)",
              color: "rgb(250, 250, 250)",
              "border-color": "rgb(41, 41, 46)",
              "border-width": "1px",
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
    // fundo do frame (--page), fundo var(--page), texto rgb=--text,
    // borda rgb=--line ligados; #ff0000 literal fica sem vínculo.
    expect(paints.boundToVariable).toBeGreaterThanOrEqual(4);
    expect(paints.literal).toBe(1);

    const { mensagem } = lerFig(bytes, "Message");
    const nodes = mensagem.nodeChanges;
    const variaveis = new Map(
      nodes.filter((n) => n.type === "VARIABLE").map((n) => [n.name, n]),
    );
    expect([...variaveis.keys()].sort()).toEqual(["line", "page", "text"]);
    // Regressão do "Internal error during import" do Figma real
    // (2026-12-26): o vínculo saiu com dataType/resolvedDataType
    // trocados e alias só por guid, sem assetRef.key, e os nós
    // VARIABLE sem key. O formato real endereça a variável pela
    // key de publicação (40 hex) — sem isso o importador recusa
    // o arquivo inteiro, mesmo com round-trip interno verde.
    const colecao = nodes.find((n) => n.type === "VARIABLE_SET");
    expect(colecao.key).toMatch(/^[0-9a-f]{40}$/);
    for (const variavel of variaveis.values()) {
      expect(variavel.key).toMatch(/^[0-9a-f]{40}$/);
      expect(variavel.variableSetID.assetRef.key).toBe(colecao.key);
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
    const porChave = new Map(
      [...variaveis.values()].map((v) => [v.key, v]),
    );
    for (const alias of aliases) {
      expect(alias.dataType).toBe("ALIAS");
      expect(alias.resolvedDataType).toBe("COLOR");
      const alvo = porChave.get(alias.value.alias.assetRef.key);
      expect(alvo).toBeDefined();
      expect(alias.value.alias.guid).toEqual(alvo.guid);
    }
    // Valores por modo na variável: page claro #fafafa / escuro #111113.
    const page = nodes.find((n) => n.type === "VARIABLE" && n.name === "page");
    const valores = page.variableDataValues.entries.map(
      (e) => e.variableData.value.colorValue,
    );
    expect(valores[0].r).toBeCloseTo(250 / 255, 3);
    expect(valores[1].r).toBeCloseTo(17 / 255, 3);
  });
});
