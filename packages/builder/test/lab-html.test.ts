// Ponta a ponta na régua de verdade: builder rodando no
// lab/html tem que gerar prova com todas as seções de
// docs/SITE-DE-REFERENCIA.md, theme dos dois lados, componentes
// com instâncias e .fig que relê. É o portão antes dos próximos
// labs: se isto quebrar, nenhum lab novo entra.

import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { lerFig } from "../src/fig.js";
import { gerarFig } from "../src/fig-bundle.js";
import { build } from "../src/index.js";
import { gerarProva } from "../src/prova.js";

const aqui = dirname(fileURLToPath(import.meta.url));
// dist-test/test -> raiz do repo -> lab/html
const lab = join(aqui, "..", "..", "..", "..", "lab", "html");

const SECOES = [
  "header.topo",
  "section.hero",
  "section#projetos",
  "section#trajetoria",
  "section#dados",
  "section#playground",
  "section#contato",
  "footer",
  "dialog#dialog-contato",
];

test("lab html: build, prova e .fig passam na régua", async () => {
  const bundle = await build({ pasta: lab, semNavegador: true });

  assert.ok(bundle.telas.length >= 4, "telas por tamanho");
  assert.ok(bundle.componentes.length > 0, "componentes detectados");
  assert.ok(Object.keys(bundle.theme.claro).length > 0, "theme claro presente");
  assert.ok(
    Object.keys(bundle.theme.escuro).length > 0,
    "theme escuro presente",
  );
  assert.equal(bundle.theme.padrao, "escuro");

  const prova = gerarProva(bundle);
  const linhaSecoes = prova.match(/\/\* seções: (.+?) \*\//)?.[1] ?? "";
  const presentes = linhaSecoes.split(" · ");
  for (const secao of SECOES) {
    assert.ok(
      presentes.some((s) => s.startsWith(secao)),
      `seção ${secao} na prova (presentes: ${linhaSecoes})`,
    );
  }
  assert.match(prova, /@component \w+/);
  assert.match(prova, /@instance \w+/);

  const lido = lerFig(gerarFig(bundle), "Message");
  const mensagem = lido.mensagem as {
    nodeChanges: Record<string, unknown>[];
    variables: unknown[];
  };
  const tipos: string[] = [];
  const andar = (no: Record<string, unknown>) => {
    tipos.push(String(no.type));
    for (const filho of (no.children as Record<string, unknown>[]) ?? [])
      andar(filho);
  };
  for (const no of mensagem.nodeChanges) andar(no);
  assert.ok(tipos.filter((t) => t === "FRAME").length >= 4, "frames");
  assert.ok(tipos.includes("COMPONENT"), "componente no .fig");
  assert.ok(tipos.includes("INSTANCE"), "instância no .fig");
  assert.ok(mensagem.variables.length > 0, "variáveis no .fig");
});
