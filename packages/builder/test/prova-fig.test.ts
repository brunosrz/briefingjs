import assert from "node:assert/strict";
import { test } from "node:test";
import { extrairTheme, parseCss } from "../src/css.js";
import { lerFig } from "../src/fig.js";
import { gerarFig } from "../src/fig-bundle.js";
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
      nome: "@makefig/lab-html",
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
