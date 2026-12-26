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
  assert.equal(
    resolverFamilia('"JetBrains Mono", ui-monospace, Menlo, monospace'),
    "JetBrains Mono",
  );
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
