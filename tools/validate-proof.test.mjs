// O validador precisa reprovar prova ruim sozinho — é pra isso
// que a prova .txt existe. Estes testes são a prova do validador.

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  EXPECTED_SECTIONS,
  validateDeterminism,
  validateProof,
} from "./validate-proof.mjs";

const provaBoa = `/* project: lab (html) · captureMode: browser (playwright)
   screens: 4 (1 route(s) × sizes) · components: 2 · instâncias: 3 · library: 0
   theme: 2 variáveis claras, 2 escuras (padrão do site: dark) */
/* theme light: 2 variáveis */
:root[data-theme="light"] { --page: #fafafa; }
/* theme dark: 2 variáveis */
:root[data-theme="dark"] { --page: #111113; }
/* @component Card — 3 ocorrências */
article.card { display: flex; }
/* seções: ${EXPECTED_SECTIONS.join(" · ")} */
div#monaco {  } /* VAZIO */
span.erro {  } /* VAZIO */
@instance Card "Vectora"
`;

test("prova completa passa", () => {
  assert.deepEqual(validateProof(provaBoa), []);
});

test("prova vazia reprova", () => {
  assert.ok(validateProof("").length > 0);
  assert.ok(validateProof("   \n").length > 0);
});

test("seção faltando reprova", () => {
  const semPlayground = provaBoa.replace("section#playground · ", "");
  const falhas = validateProof(semPlayground);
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
  assert.ok(validateProof(semClaro).some((f) => f.includes("light")));
});

test("VAZIO inexpected reprova, expected não", () => {
  const comVazio = `${provaBoa}section#projetos {  } /* VAZIO */\n`;
  const falhas = validateProof(comVazio);
  assert.ok(
    falhas.some((f) => f.includes("VAZIO inexpected")),
    falhas,
  );
});

test("captureMode fetch reprova (prova é renderizada)", () => {
  const fetchProva = provaBoa.replace(
    "captureMode: browser (playwright)",
    "captureMode: fetch",
  );
  assert.ok(validateProof(fetchProva).some((f) => f.includes("Playwright")));
});

test("sem components reprova", () => {
  const semComponentes = provaBoa.replace("components: 2", "components: 0");
  assert.ok(
    validateProof(semComponentes).some((f) => f.includes("components")),
  );
});

// Gate de determinismo: repetição declarada sem rodar, cobrindo
// só parte das screens ou com divergência reprova; sem
// declaração, ausência segue opt-in (não é falha).
const manifestoDeterminismo = (repeat, screens = 35) => ({
  counts: { screens },
  run: { capture: { determinismRepeat: repeat } },
});

test("determinismo declarado e repetido sem divergência passa", () => {
  assert.deepEqual(
    validateDeterminism(
      manifestoDeterminismo({ checked: 35, divergences: [] }),
      true,
    ),
    [],
  );
});

test("determinismo declarado sem repetição no manifesto reprova", () => {
  const falhas = validateDeterminism(manifestoDeterminismo(null), true);
  assert.ok(
    falhas.some((f) => f.includes("repetição não rodou")),
    falhas,
  );
});

test("determinismo sem declaração e sem repetição não reprova", () => {
  assert.deepEqual(validateDeterminism(manifestoDeterminismo(null), false), []);
});

test("determinismo cobrindo só parte das screens reprova", () => {
  const falhas = validateDeterminism(
    manifestoDeterminismo({ checked: 34, divergences: [] }),
    true,
  );
  assert.ok(
    falhas.some((f) => f.includes("34 de 35")),
    falhas,
  );
});

test("determinismo com divergência reprova nomeando a screen", () => {
  const falhas = validateDeterminism(
    manifestoDeterminismo({
      checked: 35,
      divergences: ["/ (wide·claro·pt-BR): signature a != b"],
    }),
    true,
  );
  assert.ok(
    falhas.some((f) => f.includes("wide·claro")),
    falhas,
  );
});

test("lab html declara repetição de determinismo (repetição curta do CI)", () => {
  const config = JSON.parse(
    readFileSync(join(RAIZ, "labs/html/briefingjs.json"), "utf8"),
  );
  assert.equal(config.capture?.determinism?.repeat, true);
});

// Regressão do layout antigo: validate-proof chamava a CLI e o
// codec num caminho que não existe mais e o build-check quebrava
// na máquina do Bruno sem nenhum teste pegar. Varre o código e a
// config (fora de labs/ e docs históricos) atrás de
// referência morta e fixa os caminhos atuais do validador.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  CLI_COMPILADA,
  CODEC_FIG,
  CODEC_FIG_BUNDLE,
  saidaDoLab,
} from "./validate-proof.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..");
const MORTOS = [
  ["packages", "builder"].join("/"),
  ["--exigir", "browser"].join("-"),
];

function arquivosDe(base) {
  const path = join(RAIZ, base);
  if (statSync(path).isFile()) return [path];
  return readdirSync(path).flatMap((name) =>
    ["node_modules", "dist", "dist-test"].includes(name)
      ? []
      : arquivosDe(join(base, name)),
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
  for (const file of alvos) {
    const text = readFileSync(file, "utf8");
    for (const morto of MORTOS)
      if (text.includes(morto)) achados.push(`${file}: ${morto}`);
  }
  assert.deepEqual(achados, []);
});

test("validador aponta pro layout atual (CLI, codec, saída do lab)", () => {
  assert.ok(CLI_COMPILADA.endsWith(join("dist/src/cli/index.js")));
  assert.ok(CODEC_FIG.endsWith(join("dist/src/emit/fig-file.js")));
  assert.ok(CODEC_FIG_BUNDLE.endsWith(join("dist/src/emit/fig-bundle.js")));
  assert.ok(saidaDoLab("html").endsWith(join("export/html")));
  assert.ok(saidaDoLab("tanstack").endsWith(join("export/tanstack")));
});
