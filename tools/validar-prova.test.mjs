// O validador precisa reprovar prova ruim sozinho — é pra isso
// que a prova .txt existe. Estes testes são a prova do validador.

import assert from "node:assert/strict";
import { test } from "node:test";
import { SECOES_ESPERADAS, validarProva } from "./validar-prova.mjs";

const provaBoa = `/* projeto: lab (html) · captura: navegador (playwright)
   telas: 4 (1 rota(s) × tamanhos) · componentes: 2 · instâncias: 3 · biblioteca: 0
   theme: 2 variáveis claras, 2 escuras (padrão do site: escuro) */
/* theme claro: 2 variáveis */
:root[data-tema="claro"] { --page: #fafafa; }
/* theme escuro: 2 variáveis */
:root[data-tema="escuro"] { --page: #111113; }
/* @component Card — 3 ocorrências */
article.card { display: flex; }
/* seções: ${SECOES_ESPERADAS.join(" · ")} */
div#monaco {  } /* VAZIO */
span.erro {  } /* VAZIO */
@instance Card "Vectora"
`;

test("prova completa passa", () => {
  assert.deepEqual(validarProva(provaBoa), []);
});

test("prova vazia reprova", () => {
  assert.ok(validarProva("").length > 0);
  assert.ok(validarProva("   \n").length > 0);
});

test("seção faltando reprova", () => {
  const semPlayground = provaBoa.replace("section#playground · ", "");
  const falhas = validarProva(semPlayground);
  assert.ok(
    falhas.some((f) => f.includes("section#playground")),
    falhas,
  );
});

test("theme de um lado só reprova", () => {
  const semClaro = provaBoa.replace(
    "theme: 2 variáveis claras",
    "theme: 0 variáveis claras",
  );
  assert.ok(validarProva(semClaro).some((f) => f.includes("claro")));
});

test("VAZIO inesperado reprova, esperado não", () => {
  const comVazio = `${provaBoa}section#projetos {  } /* VAZIO */\n`;
  const falhas = validarProva(comVazio);
  assert.ok(
    falhas.some((f) => f.includes("VAZIO inesperado")),
    falhas,
  );
});

test("captura fetch reprova (prova é renderizada)", () => {
  const fetchProva = provaBoa.replace(
    "captura: navegador (playwright)",
    "captura: fetch",
  );
  assert.ok(validarProva(fetchProva).some((f) => f.includes("Playwright")));
});

test("sem componentes reprova", () => {
  const semComponentes = provaBoa.replace("componentes: 2", "componentes: 0");
  assert.ok(
    validarProva(semComponentes).some((f) => f.includes("componentes")),
  );
});

// Regressão do layout antigo: validar-prova chamava a CLI e o
// codec num caminho que não existe mais e o build-check quebrava
// na máquina do Bruno sem nenhum teste pegar. Varre o código e a
// config (fora de old/, labs/ e docs históricos) atrás de
// referência morta e fixa os caminhos atuais do validador.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  CLI_COMPILADA,
  CODEC_FIG,
  CODEC_FIG_BUNDLE,
  saidaDoLab,
} from "./validar-prova.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..");
const MORTOS = [
  ["packages", "builder"].join("/"),
  ["--exigir", "navegador"].join("-"),
];

function arquivosDe(base) {
  const caminho = join(RAIZ, base);
  if (statSync(caminho).isFile()) return [caminho];
  return readdirSync(caminho).flatMap((nome) =>
    ["node_modules", "dist", "dist-test"].includes(nome)
      ? []
      : arquivosDe(join(base, nome)),
  );
}

test("sem referência ao layout antigo no código e na config", () => {
  const alvos = [
    "src",
    "tools",
    "tests",
    ".github",
    "SConstruct",
    "package.json",
    "biome.json",
    "tsconfig.json",
  ].flatMap(arquivosDe);
  const achados = [];
  for (const arquivo of alvos) {
    const texto = readFileSync(arquivo, "utf8");
    for (const morto of MORTOS)
      if (texto.includes(morto)) achados.push(`${arquivo}: ${morto}`);
  }
  assert.deepEqual(achados, []);
});

test("validador aponta pro layout atual (CLI, codec, saída do lab)", () => {
  assert.ok(CLI_COMPILADA.endsWith(join("dist/src/cli/index.js")));
  assert.ok(CODEC_FIG.endsWith(join("dist/old/builder/src/fig.js")));
  assert.ok(
    CODEC_FIG_BUNDLE.endsWith(join("dist/old/builder/src/fig-bundle.js")),
  );
  assert.ok(saidaDoLab("html").endsWith(join("labs/html/briefing")));
  assert.ok(saidaDoLab("tanstack").endsWith(join("labs/tanstack/briefing")));
});
