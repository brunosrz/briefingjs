import assert from "node:assert/strict";
import { test } from "node:test";
import { extrairTheme, parseCss } from "../src/css.js";
import { lerFig } from "../src/fig.js";
import { gerarFig, resolverFamilia } from "../src/fig-bundle.js";
import { gerarProva } from "../src/prova.js";
import type { Bundle } from "../src/types.js";

test("theme: dark-first (:root escuro + data-tema claro) não inverte", () => {
  const theme = extrairTheme(
    parseCss(`
      :root { --page: #111113; --text: #fafafa; --amber: #fbbf24; }
      html[data-tema="claro"] { --page: #fafafa; --text: #18181b; }
    `),
  );
  assert.equal(theme.padrao, "escuro");
  assert.equal(theme.escuro["--page"], "#111113");
  assert.equal(theme.claro["--page"], "#fafafa");
  // Override herda da base o que não redefine.
  assert.equal(theme.claro["--amber"], "#fbbf24");
});

test("theme: data-theme dark, .dark e prefers-color-scheme", () => {
  const porAtributo = extrairTheme(
    parseCss(`
      :root { --bg: #ffffff; }
      [data-theme="dark"] { --bg: #000000; }
    `),
  );
  assert.equal(porAtributo.padrao, "claro");
  assert.equal(porAtributo.claro["--bg"], "#ffffff");
  assert.equal(porAtributo.escuro["--bg"], "#000000");

  const porClasse = extrairTheme(
    parseCss(`:root { --bg: #fff; } .dark { --bg: #000; }`),
  );
  assert.equal(porClasse.escuro["--bg"], "#000");

  const porMedia = extrairTheme(
    parseCss(`
      :root { --bg: #ffffff; }
      @media (prefers-color-scheme: dark) {
        :root { --bg: #000000; }
      }
    `),
  );
  assert.equal(porMedia.claro["--bg"], "#ffffff");
  assert.equal(porMedia.escuro["--bg"], "#000000");
});

function bundleDeTeste(): Bundle {
  const card = {
    tag: "article",
    classes: ["card"],
    estilos: {
      display: "flex",
      "flex-direction": "column",
      gap: "10px",
      padding: "22px",
      "background-color": "#18181b",
      "border-radius": "16px",
    },
    componente: "componente-1",
    filhos: [
      {
        tag: "h3",
        classes: [],
        texto: "Vectora",
        estilos: { "font-size": "20px" },
        filhos: [],
      },
    ],
  };
  return {
    versao: 1,
    geradoEm: "2026-12-25T00:00:00.000Z",
    projeto: {
      pasta: "/tmp/lab",
      nome: "@briefingjs/lab-html",
      framework: "html",
      gerenciador: null,
      scriptDev: null,
    },
    captura: "fetch",
    theme: {
      claro: { "--page": "#fafafa" },
      escuro: { "--page": "#111113" },
      padrao: "escuro",
    },
    componentes: [
      {
        id: "componente-1",
        nome: "Card",
        ocorrencias: 2,
        variantes: ["amber"],
        modelo: card,
      },
    ],
    biblioteca: [],
    telas: [
      {
        rota: "/",
        titulo: "Lab",
        tamanho: { nome: "laptop", largura: 1440, altura: 900 },
        raiz: {
          tag: "body",
          classes: [],
          estilos: {},
          filhos: [
            {
              tag: "section",
              id: "projetos",
              classes: ["secao"],
              estilos: { display: "flex", "flex-direction": "column" },
              filhos: [card, { ...card, filhos: card.filhos }],
            },
            {
              tag: "div",
              id: "monaco",
              classes: [],
              estilos: {},
              filhos: [],
            },
          ],
        },
      },
    ],
    avisos: [],
  };
}

test("prova .txt: variáveis, componente, instâncias, seções e vazio marcado", () => {
  const prova = gerarProva(bundleDeTeste());
  assert.match(prova, /theme: 1 variáveis claras, 1 escuras/);
  assert.match(prova, /:root\[data-tema="claro"\] \{\n {2}--page: #fafafa;/);
  assert.match(prova, /:root\[data-tema="escuro"\] \{\n {2}--page: #111113;/);
  assert.match(prova, /@component Card — 2 ocorrências · variantes: amber/);
  assert.match(prova, /background-color: #18181b;/);
  assert.match(prova, /seções: section#projetos\.secao/);
  assert.equal(prova.match(/@instance Card/g)?.length, 2);
  // Contêiner vazio aparece marcado, não escondido.
  assert.match(prova, /div#monaco \{ {2}\} \/\* VAZIO \*\//);
});

test(".fig do bundle: schema real, nós planos, símbolo/instância/variável", () => {
  const arquivo = gerarFig(bundleDeTeste());
  const lido = lerFig(arquivo, "Message");
  assert.equal(lido.versao, 101);
  const mensagem = lido.mensagem as {
    type: string;
    nodeChanges: Record<string, unknown>[];
    blobs: { bytes: Uint8Array }[];
  };
  assert.equal(mensagem.type, "NODE_CHANGES");
  const tipos = mensagem.nodeChanges.map((no) => String(no.type));
  assert.ok(tipos.includes("DOCUMENT"));
  assert.ok(tipos.includes("CANVAS"));
  assert.equal(tipos.filter((t) => t === "SYMBOL").length, 1);
  assert.equal(tipos.filter((t) => t === "INSTANCE").length, 2);
  assert.ok(tipos.includes("TEXT"));
  assert.ok(tipos.includes("VARIABLE_SET"));
  assert.ok(tipos.includes("VARIABLE"));
  assert.ok(mensagem.blobs.length > 0);
  // Todo nó (menos o documento) aponta pro pai via parentIndex.
  for (const no of mensagem.nodeChanges.slice(1)) {
    assert.ok(no.parentIndex, `nó ${String(no.name)} sem parentIndex`);
    assert.equal(no.phase, "CREATED");
  }
  const variavel = mensagem.nodeChanges.find((n) => n.type === "VARIABLE");
  assert.equal(variavel?.name, "page");
});

test(".fig fiel: gradiente, imagem embutida, texto misto e medida rem/clamp", () => {
  const bundle = bundleDeTeste();
  const png1x1 =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=";
  const tela = bundle.telas[0];
  assert.ok(tela);
  tela.raiz.filhos.push(
    {
      tag: "div",
      classes: ["hero"],
      estilos: {
        width: "clamp(200px, 50vw, 600px)",
        padding: "1.5rem",
        "background-image":
          "linear-gradient(to top, rgba(0, 0, 0, 0.72), transparent), radial-gradient(circle, #fff, transparent)",
        "background-color": "color-mix(in srgb, #3399ff 50%, #000000)",
      },
      filhos: [],
    },
    {
      tag: "label",
      classes: [],
      texto: "Nome",
      estilos: { "font-size": "0.75rem" },
      filhos: [
        {
          tag: "input",
          classes: [],
          texto: "Seu nome",
          estilos: {},
          atributos: { placeholder: "Seu nome", type: "text" },
          filhos: [],
        },
      ],
    },
    {
      tag: "img",
      classes: [],
      texto: "Logo",
      estilos: { width: "30px", height: "30px" },
      atributos: { src: "imagens/logo.png", alt: "Logo" },
      imagem: {
        src: "imagens/logo.png",
        tipo: "png",
        largura: 1,
        altura: 1,
        dados: png1x1,
      },
      filhos: [],
    },
    {
      tag: "svg",
      classes: [],
      estilos: { width: "24px", height: "24px" },
      atributos: { viewbox: "0 0 24 24" },
      filhos: [
        {
          tag: "path",
          classes: [],
          estilos: { fill: "none", stroke: "#3399ff", "stroke-width": "2" },
          atributos: { d: "M4 20V4h7a5 5 0 0 1 0 10H4" },
          filhos: [],
        },
      ],
    },
  );
  const arquivo = gerarFig(bundle);
  const lido = lerFig(arquivo, "Message");
  const mensagem = lido.mensagem as {
    nodeChanges: Record<string, unknown>[];
  };
  const paints = mensagem.nodeChanges.flatMap(
    (no) => (no.fillPaints as { type: string }[] | undefined) ?? [],
  );
  assert.ok(
    paints.some((p) => p.type === "GRADIENT_LINEAR"),
    "gradiente linear vira paint",
  );
  assert.ok(
    paints.some((p) => p.type === "IMAGE"),
    "imagem vira paint IMAGE",
  );
  assert.ok(
    [...lido.entradas.keys()].some((k) => k.startsWith("images/")),
    "bytes da imagem no contêiner",
  );
  const textos = mensagem.nodeChanges
    .filter((no) => no.type === "TEXT")
    .map(
      (no) => (no.textData as { characters: string } | undefined)?.characters,
    );
  assert.ok(textos.includes("Nome"), "texto misto do label não some");
  assert.ok(textos.includes("Seu nome"), "placeholder do input aparece");
  const hero = mensagem.nodeChanges.find((no) => no.name === "div.hero");
  const tamanho = hero?.size as { x: number } | undefined;
  assert.equal(tamanho?.x, 600, "clamp(200px, 50vw, 600px) em 1440 = 600");
});

test(".fig: instância com override de texto alinhado por caminho", () => {
  const bundle = bundleDeTeste();
  const tela = bundle.telas[0];
  assert.ok(tela);
  const secao = tela.raiz.filhos[0];
  assert.ok(secao);
  const segundo = secao.filhos[1];
  assert.ok(segundo);
  segundo.filhos = [
    {
      tag: "h3",
      classes: [],
      texto: "briefing",
      estilos: { "font-size": "20px" },
      filhos: [],
    },
  ];
  const lido = lerFig(gerarFig(bundle), "Message");
  const mensagem = lido.mensagem as {
    nodeChanges: Record<string, unknown>[];
  };
  const overrides = mensagem.nodeChanges.flatMap(
    (no) =>
      (
        no.symbolData as
          | { symbolOverrides: Record<string, unknown>[] }
          | undefined
      )?.symbolOverrides ?? [],
  );
  const textos = overrides.map(
    (ov) => (ov.textData as { characters: string } | undefined)?.characters,
  );
  assert.ok(textos.includes("briefing"), "override com o texto da instância");
});

test("theme: @layer theme do Tailwind não sobrescreve --font-* do site", () => {
  const theme = extrairTheme(
    parseCss(`
      :root {
        --font-sans: "Inter", ui-sans-serif, sans-serif;
        --font-mono: "JetBrains Mono", ui-monospace, monospace;
      }
      @layer theme {
        :root {
          --font-sans: -apple-system, "Segoe UI", Roboto, sans-serif;
          --font-mono: ui-monospace, Menlo, monospace;
        }
      }
    `),
  );
  assert.equal(
    theme.claro["--font-sans"],
    '"Inter", ui-sans-serif, sans-serif',
  );
  assert.equal(
    theme.claro["--font-mono"],
    '"JetBrains Mono", ui-monospace, monospace',
  );
});

test("fonte: pilha genérica/de sistema não vai pro .fig", () => {
  // Fonte real da pilha vence, mesmo depois de genérica.
  assert.equal(
    resolverFamilia('"Inter", ui-sans-serif, system-ui, sans-serif'),
    "Inter",
  );
  // JetBrains Mono não existe na biblioteca do Figma: mapeia
  // pra Roboto Mono, senão o Figma real avisa fonte ausente.
  assert.equal(
    resolverFamilia('"JetBrains Mono", ui-monospace, Menlo, monospace'),
    "Roboto Mono",
  );
  assert.equal(resolverFamilia('"Segoe WPC", "Segoe UI", sans-serif'), "Inter");
  assert.equal(
    resolverFamilia(
      '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif, "Apple Color Emoji"',
    ),
    "Roboto",
  );
  // Só genérica/de sistema: equivalente do Google Fonts.
  assert.equal(
    resolverFamilia(
      'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
    ),
    "Roboto Mono",
  );
  assert.equal(resolverFamilia("system-ui, sans-serif"), "Inter");
  assert.equal(resolverFamilia("ui-serif, Georgia, serif"), "Lora");
  assert.equal(resolverFamilia('"Segoe UI", sans-serif'), "Inter");
  assert.equal(resolverFamilia("Arial, Helvetica, sans-serif"), "Arimo");
  // Fonte própria desconhecida é real: fica como está.
  assert.equal(resolverFamilia('"Minha Fonte", sans-serif'), "Minha Fonte");
  assert.equal(resolverFamilia(undefined), "Inter");
  assert.equal(resolverFamilia(""), "Inter");
});

test(".fig layout: grid em colunas, oculto fora do fluxo, frame altura da página", () => {
  const bundle = bundleDeTeste();
  const tela = bundle.telas[0];
  assert.ok(tela);
  const card = (texto: string) => ({
    tag: "article",
    classes: ["card"],
    estilos: { padding: "22px", "background-color": "#18181b" },
    filhos: [
      {
        tag: "h3",
        classes: [],
        texto,
        estilos: { "font-size": "20px" },
        filhos: [],
      },
    ],
  });
  tela.raiz = {
    tag: "body",
    classes: [],
    estilos: {},
    filhos: [
      {
        tag: "main",
        classes: [],
        estilos: {
          "max-width": "1200px",
          margin: "0 auto",
          padding: "0 54px",
        },
        filhos: [
          {
            tag: "div",
            classes: ["grade"],
            estilos: {
              display: "grid",
              "grid-template-columns":
                "repeat(auto-fit, minmax(min(300px, 100%), 1fr))",
              gap: "20px",
            },
            filhos: [card("A"), card("B"), card("C"), card("D")],
          },
          {
            tag: "div",
            classes: ["painel-oculto"],
            oculto: true,
            estilos: { display: "none", height: "900px" },
            filhos: [],
          },
          {
            tag: "p",
            classes: ["depois"],
            texto: "depois do oculto",
            estilos: { "font-size": "16px" },
            filhos: [],
          },
        ],
      },
    ],
  };
  const lido = lerFig(gerarFig(bundle), "Message");
  const mensagem = lido.mensagem as {
    nodeChanges: Record<string, unknown>[];
  };
  const nos = mensagem.nodeChanges;
  const tamanho = (no: Record<string, unknown>) =>
    no.size as { x: number; y: number };
  const posicao = (no: Record<string, unknown>) =>
    no.transform as { m02: number; m12: number };
  const frame = nos.find((no) => no.name === "/ · laptop");
  assert.ok(frame);
  assert.equal(tamanho(frame).x, 1440);
  // Altura da página (viewport 900 é o piso; conteúdo menor não
  // transborda, e o oculto de 900px não empurra a página).
  assert.ok(tamanho(frame).y <= 1000, `frame ${tamanho(frame).y}`);
  const main = nos.find((no) => no.name === "main");
  assert.ok(main);
  assert.equal(tamanho(main).x, 1200, "max-width respeitado");
  assert.equal(posicao(main).m02, 120, "margin auto centra");
  const cards = nos.filter((no) => no.name === "article.card");
  assert.equal(cards.length, 4);
  // (1200 - 108 padding - 40 gap) / 3 = 350,67 por coluna.
  for (const c of cards)
    assert.ok(
      Math.abs(tamanho(c).x - 350.67) < 1,
      `card ${tamanho(c).x} não é a coluna do grid`,
    );
  const xs = cards.map((c) => Math.round(posicao(c).m02));
  assert.deepEqual(xs.slice(0, 3), [0, 371, 741], "3 colunas lado a lado");
  assert.equal(xs[3], 0, "quarto card quebra pra linha de baixo");
  const depois = nos.find((no) => no.name === "p.depois");
  assert.ok(depois);
  assert.ok(posicao(depois).m12 < 400, "oculto não ocupa espaço no fluxo");
});

test(".fig layout: flex linha distribui, não estica filho pra largura do pai", () => {
  const bundle = bundleDeTeste();
  const tela = bundle.telas[0];
  assert.ok(tela);
  tela.raiz = {
    tag: "body",
    classes: [],
    estilos: {},
    filhos: [
      {
        tag: "header",
        classes: [],
        estilos: {
          display: "flex",
          "justify-content": "space-between",
          "align-items": "center",
          height: "72px",
          padding: "0 24px",
        },
        filhos: [
          {
            tag: "span",
            classes: ["logo"],
            texto: "brunosrz",
            estilos: { "font-size": "16px" },
            filhos: [],
          },
          {
            tag: "a",
            classes: ["contato"],
            texto: "Contato",
            estilos: { "font-size": "16px", padding: "8px 16px" },
            filhos: [],
          },
        ],
      },
    ],
  };
  const lido = lerFig(gerarFig(bundle), "Message");
  const nos = (lido.mensagem as { nodeChanges: Record<string, unknown>[] })
    .nodeChanges;
  const logo = nos.find((no) => no.name === "span.logo");
  const contato = nos.find((no) => no.name === "a.contato");
  assert.ok(logo && contato);
  const tamanho = (no: Record<string, unknown>) =>
    no.size as { x: number; y: number };
  const posicao = (no: Record<string, unknown>) =>
    no.transform as { m02: number; m12: number };
  assert.ok(tamanho(logo).x < 200, `logo ${tamanho(logo).x} esticada`);
  assert.ok(
    posicao(contato).m02 + tamanho(contato).x <= 1440 - 24 + 1,
    "space-between encosta na direita",
  );
  assert.ok(posicao(logo).m12 > 10, "align-items center centra na altura");
});

test("paleta: formatos do zip (json, sketch, aco, svg, pdf)", async () => {
  const {
    coletarPaleta,
    figmaColorsJson,
    sketchPalette,
    adobeSwatch,
    paletteSvg,
    palettePdf,
    rgbParaOklch,
    tailwindMaisProximo,
  } = await import("../src/cores.js");
  const bundle = bundleDeTeste();
  const paleta = coletarPaleta(bundle);
  assert.ok(paleta.cores.length > 0);
  const json = JSON.parse(figmaColorsJson(paleta, "labs"));
  assert.equal(json.colors.length, paleta.cores.length);
  assert.match(json.colors[0].name, /^color-001-[0-9A-F]{6}$/);
  assert.match(json.colors[0].oklch, /^oklch\(/);
  const sketch = JSON.parse(sketchPalette(paleta));
  assert.equal(sketch.compatibleVersion, "2.0");
  assert.equal(sketch.colors.length, paleta.cores.length);
  const aco = adobeSwatch(paleta);
  assert.equal(aco.readUInt16BE(0), 1);
  assert.equal(aco.readUInt16BE(2), paleta.cores.length);
  const svg = paletteSvg(paleta, "labs");
  assert.match(svg, /Color Palette/);
  assert.equal(palettePdf(paleta, "labs").subarray(0, 5).toString(), "%PDF-");
  // OKLCH do zip: #d4d4d8 -> oklch(87.1% 0.005 286.3)
  assert.equal(
    rgbParaOklch({ r: 212, g: 212, b: 216 }),
    "oklch(87.1% 0.005 286.3)",
  );
  assert.equal(tailwindMaisProximo({ r: 51, g: 153, b: 255 }), "blue-400");
});

test("relatório: visão geral com contraste e paleta", async () => {
  const { gerarRelatorio, contraste } = await import("../src/relatorio.js");
  assert.ok(
    Math.abs(contraste({ r: 0, g: 0, b: 0 }, { r: 255, g: 255, b: 255 }) - 21) <
      0.1,
  );
  const relatorio = gerarRelatorio(bundleDeTeste(), "labs");
  for (const secao of [
    "## Banner social",
    "## Layout",
    "## Tipografia",
    "## Paleta (teoria das cores)",
    "## Ícones",
    "## Espaçamento",
    "## Movimento",
    "## Contraste (WCAG)",
    "## Peso da página",
    "## CSS",
  ])
    assert.ok(relatorio.includes(secao), `faltou ${secao}`);
});
