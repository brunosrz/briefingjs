// Ponta a ponta na régua de verdade: builder rodando no
// labs/html tem que gerar prova com todas as seções de
// docs/SITE-DE-REFERENCIA.md, theme dos dois lados, componentes
// com instâncias e .fig que relê. É o portão antes dos próximos
// labs: se isto quebrar, nenhum lab novo entra.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { converterParaPng } from "../src/capture.js";
import { lerFig } from "../src/fig.js";
import { gerarFig } from "../src/fig-bundle.js";
import { build } from "../src/index.js";
import { gerarProva } from "../src/prova.js";

const aqui = dirname(fileURLToPath(import.meta.url));
// dist-test/test -> raiz do repo -> labs/html
const lab = join(aqui, "..", "..", "..", "..", "labs", "html");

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

  // Fidelidade ao site servido: o playground é Less
  // (rel="stylesheet/less") e o layout muda por @media — mobile
  // e widescreen não podem ser a mesma tela clonada.
  const achar = (
    no: (typeof bundle.telas)[number]["raiz"],
    classe: string,
  ): typeof no | null => {
    if (no.classes.includes(classe)) return no;
    for (const filho of no.filhos) {
      const achado = achar(filho, classe);
      if (achado) return achado;
    }
    return null;
  };
  const mobile = bundle.telas.find((t) => t.tamanho.nome === "mobile");
  const larga = bundle.telas.find((t) => t.tamanho.nome === "widescreen");
  assert.ok(mobile && larga);
  assert.equal(
    achar(larga.raiz, "editor-grade")?.estilos.display,
    "grid",
    "Less do playground capturado",
  );
  assert.equal(
    achar(larga.raiz, "trajetoria")?.estilos["grid-template-columns"],
    "minmax(260px, 1fr) minmax(0, 1.5fr)",
  );
  assert.equal(
    achar(mobile.raiz, "trajetoria")?.estilos["grid-template-columns"],
    "1fr",
    "@media mobile aplicado só no mobile",
  );
  assert.notDeepEqual(mobile.raiz, larga.raiz);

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
    blobs: unknown[];
  };
  const tipos = mensagem.nodeChanges.map((no) => String(no.type));
  assert.ok(tipos.filter((t) => t === "FRAME").length >= 4, "frames");
  assert.ok(tipos.includes("SYMBOL"), "componente no .fig");
  assert.ok(tipos.includes("INSTANCE"), "instância no .fig");
  assert.ok(tipos.includes("VARIABLE"), "variáveis no .fig");

  // Os cards do lab usam .webp, que o Figma não aceita como
  // IMAGE: com ffmpeg na máquina eles entram convertidos pra
  // PNG; sem conversor, ficam só no src (integração opcional).
  const webp = readFileSync(join(lab, "imagens", "hotel.webp"));
  const convertido = converterParaPng(webp);
  if (convertido) {
    assert.deepEqual(
      [...convertido.slice(0, 4)],
      [0x89, 0x50, 0x4e, 0x47],
      "webp vira PNG de verdade",
    );
    const imagensWebp: { tipo: string; dados: string }[] = [];
    const coletar = (no: (typeof bundle.telas)[number]["raiz"]) => {
      if (no.imagem?.src.endsWith(".webp")) imagensWebp.push(no.imagem);
      no.filhos.forEach(coletar);
    };
    for (const tela of bundle.telas) coletar(tela.raiz);
    assert.ok(imagensWebp.length > 0, "cards webp capturados");
    assert.ok(
      imagensWebp.every((imagem) => imagem.tipo === "png" && imagem.dados),
      "webp entra no bundle como PNG embutido",
    );
  }
});
