// Captura fiel sem navegador: Less/SCSS achatado, @media por
// tamanho, seletor completo (ancestral/atributo/estrutural),
// pseudo-elemento, variável local e entidade HTML. Cada teste é
// uma divergência real que o labs/html expôs comparando o build
// com o site servido.

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  casa,
  computarEstilos,
  type ElementoSimples,
  mediaCasa,
  parseCss,
  variaveisDoElemento,
} from "../src/css.js";
import { decodificarEntidades, parseHtml } from "../src/html.js";
import { achatarEstilos } from "../src/preprocessar.js";

test("less: variáveis, nesting, mixin e & viram CSS plano", () => {
  const plano = achatarEstilos(
    `
    @raio: 16px;
    @fundo: #151518;
    .janela() { background: @fundo; border-radius: @raio; }
    .playground {
      .tabs {
        display: flex;
        button {
          color: #a1a1aa;
          &[aria-selected="true"] { color: #8fc7ff; }
          &:hover { color: #fff; }
        }
      }
      .painel { .janela(); padding: 0; }
    }
    `,
    "less",
  );
  const regras = parseCss(plano);
  const seletores = regras.map((r) => r.seletor);
  assert.ok(seletores.includes(".playground .tabs"));
  assert.ok(
    seletores.includes('.playground .tabs button[aria-selected="true"]'),
  );
  const painel = regras.find((r) => r.seletor === ".playground .painel");
  assert.equal(painel?.declaracoes.background, "#151518");
  assert.equal(painel?.declaracoes["border-radius"], "16px");
});

test("scss: $variável, @mixin/@include e nesting", () => {
  const plano = achatarEstilos(
    `
    $azul: #3399ff;
    @mixin cartao { border-radius: 12px; }
    .card {
      @include cartao;
      color: $azul;
      .titulo { font-weight: 700; }
    }
    `,
    "scss",
  );
  const regras = parseCss(plano);
  const card = regras.find((r) => r.seletor === ".card");
  assert.equal(card?.declaracoes.color, "#3399ff");
  assert.equal(card?.declaracoes["border-radius"], "12px");
  assert.ok(regras.some((r) => r.seletor === ".card .titulo"));
});

test("media: largura avaliada no tamanho da tela", () => {
  const regras = parseCss(`
    .grade { grid-template-columns: 1fr 1.5fr; }
    @media (max-width: 860px) { .grade { grid-template-columns: 1fr; } }
    @media (min-width: 1024px) { .grade { gap: 80px; } }
  `);
  const el: ElementoSimples = { tag: "div", classes: ["grade"] };
  const mobile = computarEstilos(
    el,
    regras,
    {},
    {},
    {},
    {
      viewport: { largura: 390, altura: 844 },
    },
  );
  const desktop = computarEstilos(
    el,
    regras,
    {},
    {},
    {},
    {
      viewport: { largura: 1920, altura: 1080 },
    },
  );
  assert.equal(mobile["grid-template-columns"], "1fr");
  assert.equal(mobile.gap, undefined);
  assert.equal(desktop["grid-template-columns"], "1fr 1.5fr");
  assert.equal(desktop.gap, "80px");
  assert.equal(
    mediaCasa("(min-width: 640px) and (max-width: 900px)", {
      largura: 768,
      altura: 1024,
    }),
    true,
  );
  assert.equal(mediaCasa("print", { largura: 768, altura: 1024 }), false);
});

test("seletor: ancestral fundo, atributo e estrutural", () => {
  const avo: ElementoSimples = { tag: "section", classes: ["playground"] };
  const pai: ElementoSimples = { tag: "div", classes: ["tabs"], pai: avo };
  const primeiro: ElementoSimples = {
    tag: "button",
    classes: [],
    atributos: { "aria-selected": "true" },
    pai,
    indice: 0,
    totalIrmaos: 3,
  };
  const segundo: ElementoSimples = {
    tag: "button",
    classes: [],
    atributos: { "aria-selected": "false" },
    pai,
    anterior: primeiro,
    indice: 1,
    totalIrmaos: 3,
  };
  assert.ok(casa(".playground .tabs button", segundo));
  assert.ok(casa('.tabs button[aria-selected="true"]', primeiro));
  assert.ok(!casa('.tabs button[aria-selected="true"]', segundo));
  assert.ok(casa("button:first-child", primeiro));
  assert.ok(casa("button:nth-child(2)", segundo));
  assert.ok(casa("button + button", segundo));
  assert.ok(casa(".tabs > button:not([aria-selected='true'])", segundo));
});

test("cascata: !important, variável local e background em camadas", () => {
  const regras = parseCss(`
    .trilha { --inicio: 25%; left: var(--inicio); }
    .trilha::after { content: ""; left: var(--inicio, 0%); }
    .caixa { color: red !important; background: radial-gradient(#fff, transparent), rgba(0, 0, 0, 0.8); }
  `);
  const trilha: ElementoSimples = { tag: "span", classes: ["trilha"] };
  const vars = variaveisDoElemento(
    trilha,
    regras,
    { "--inicio": "0%" },
    { "--inicio": "40%" },
  );
  const estilos = computarEstilos(
    trilha,
    regras,
    vars,
    { "--inicio": "40%" },
    {},
    { viewport: { largura: 1440, altura: 900 } },
  );
  assert.equal(estilos.left, "40%");
  const caixa: ElementoSimples = { tag: "div", classes: ["caixa"] };
  const estilosCaixa = computarEstilos(
    caixa,
    regras,
    {},
    { color: "blue" },
    {},
    { viewport: { largura: 1440, altura: 900 } },
  );
  assert.equal(estilosCaixa.color, "red");
  assert.match(estilosCaixa["background-image"] ?? "", /radial-gradient/);
  assert.equal(estilosCaixa["background-color"], "rgba(0, 0, 0, 0.8)");
});

test("html: entidades e fechamento implícito", () => {
  assert.equal(decodificarEntidades("a &gt; b &amp; c &#231;"), "a > b & c ç");
  const doc = parseHtml(`<ul><li>um<li>dois</ul><p>texto<div>bloco</div>`);
  const ul = doc.filhos.find((f) => typeof f !== "string" && f.tag === "ul") as
    | { filhos: unknown[] }
    | undefined;
  assert.equal(ul?.filhos.length, 2);
});

test("@layer: sem layer vence layer, mesmo vindo antes (bug do tanstack)", () => {
  // O @layer theme do Tailwind declarava --font-sans de sistema
  // DEPOIS do :root do site; sem layer, o site vence no navegador
  // — e tem que vencer na captura, senão o .fig sai -apple-system.
  const regras = parseCss(`
    :root { --font-sans: "Inter", ui-sans-serif, sans-serif; }
    @layer theme, base, utilities;
    @layer theme {
      :root { --font-sans: -apple-system, "Segoe UI", Roboto, sans-serif; }
    }
    body { font-family: var(--font-sans); }
  `);
  const body: ElementoSimples = { tag: "body", classes: [] };
  const vars = variaveisDoElemento(
    { tag: "html", classes: [] },
    regras,
    {},
    {},
  );
  assert.equal(vars["--font-sans"], '"Inter", ui-sans-serif, sans-serif');
  const estilos = computarEstilos(body, regras, vars, {}, {});
  assert.equal(estilos["font-family"], '"Inter", ui-sans-serif, sans-serif');
});

test("@layer: ordem de declaração manda entre layers, acima da especificidade", () => {
  const regras = parseCss(`
    @layer base, utilities;
    @layer utilities { .caixa { color: blue; } }
    @layer base { div.caixa { color: red; } }
    .caixa { background-color: black; }
    @layer utilities { .caixa { background-color: white; } }
  `);
  const el: ElementoSimples = { tag: "div", classes: ["caixa"] };
  const estilos = computarEstilos(el, regras, {}, {}, {});
  // utilities declarada depois de base: vence mesmo com seletor
  // menos específico; sem layer vence utilities.
  assert.equal(estilos.color, "blue");
  assert.equal(estilos["background-color"], "black");
});

test("@layer: !important inverte — layer vence sem layer", () => {
  const regras = parseCss(`
    @layer base { .caixa { color: red !important; } }
    .caixa { color: blue !important; }
  `);
  const el: ElementoSimples = { tag: "div", classes: ["caixa"] };
  assert.equal(computarEstilos(el, regras, {}, {}, {}).color, "red");
});
