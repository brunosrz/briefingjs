// Validação da prova de build de um lab (a régua é
// docs/SITE-DE-REFERENCIA.md): roda o builder, confere o .txt
// (seções, componentes, theme claro+escuro, VAZIO só onde é
// esperado) e o round-trip do .fig. Qualquer falha = exit != 0,
// sem precisar abrir o .fig pra provar o erro.
//
// Uso: node tools/validar-prova.mjs [lab] [--sem-build]
//   lab padrão: html. --sem-build valida os arquivos já
//   gerados em dist/ da raiz (dist/<lab>.txt e dist/<lab>.fig).

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIST = join(RAIZ, "dist");

// Seções que a régua exige na página (docs/SITE-DE-REFERENCIA.md).
const SECOES_BASE = [
  "header.topo",
  "section.hero",
  "section#projetos",
  "section#trajetoria",
  "section#dados",
  "section#playground",
  "section#contato",
  "footer",
];
// O dialog de contato só existe no DOM do lab html; nas stacks
// React ele nasce no clique (Radix) e a captura fetch não vê.
export const SECOES_ESPERADAS = [...SECOES_BASE, "dialog#dialog-contato"];
const SECOES_POR_LAB = { html: SECOES_ESPERADAS };

// VAZIO legítimo na captura via fetch: Monaco/xterm só nascem no
// navegador; span.erro é mensagem de validação vazia até errar;
// span.ponto e span.parada-trilha são decorativos; textarea começa
// vazia; a datalist da busca do grafo nasce vazia e o JS preenche
// com os nós reais do grafo.json (sem grafo de reserva).
// Qualquer outro VAZIO é
// seção/componente que sumiu = erro.
export const VAZIOS_ESPERADOS = new Set([
  "div#monaco",
  "div#xterm",
  "div#saida-xterm",
  "span.erro",
  "span.ponto",
  "span.parada-trilha",
  "textarea",
  "datalist#grafo-busca-lista",
]);
// VAZIO extra legítimo por lab: no tanstack, painéis de aba do
// Radix nascem ocultos e vazios na captura fetch, e há div/span
// decorativos sem classe.
const VAZIOS_POR_LAB = {
  tanstack: new Set(["div", "span"]),
};
const VAZIO_PADRAO_POR_LAB = {
  tanstack: /^div#radix-.+-content-/,
};

export function validarProva(txt, lab = "html") {
  const falhas = [];
  if (!txt.trim()) return ["prova .txt vazia"];

  const resumo = txt.match(
    /telas: (\d+).*?componentes: (\d+) · instâncias: (\d+)/,
  );
  if (!resumo) falhas.push("resumo da prova não encontrado");
  else {
    if (Number(resumo[1]) === 0) falhas.push("prova sem telas");
    if (Number(resumo[2]) === 0) falhas.push("prova sem componentes");
    if (Number(resumo[3]) === 0) falhas.push("prova sem instâncias");
  }
  if (!/@component \w+/.test(txt)) falhas.push("nenhum @component na prova");
  if (!/@instance \w+/.test(txt)) falhas.push("nenhuma @instance na prova");

  const theme = txt.match(/theme: (\d+) variáveis claras, (\d+) escuras/);
  if (!theme) falhas.push("linha de theme não encontrada");
  else {
    if (Number(theme[1]) === 0) falhas.push("theme claro vazio");
    if (Number(theme[2]) === 0) falhas.push("theme escuro vazio");
  }
  for (const esquema of ["claro", "escuro"]) {
    const bloco = txt.match(new RegExp(`theme ${esquema}: (\\d+) variáveis`));
    if (!bloco || Number(bloco[1]) === 0)
      falhas.push(`bloco de variáveis ${esquema} ausente ou vazio`);
  }

  const linhaSecoes = txt.match(/\/\* seções: (.+?) \*\//);
  if (!linhaSecoes) falhas.push("linha de seções não encontrada");
  else {
    const presentes = linhaSecoes[1].split(" · ");
    for (const esperada of SECOES_POR_LAB[lab] ?? SECOES_BASE) {
      if (!presentes.some((s) => s.startsWith(esperada)))
        falhas.push(`seção ausente na prova: ${esperada}`);
    }
  }

  for (const linha of txt.split("\n")) {
    if (!linha.includes("/* VAZIO */")) continue;
    const seletor = linha.trim().split(/\s*\{/)[0];
    const esperado =
      VAZIOS_ESPERADOS.has(seletor) ||
      (VAZIOS_POR_LAB[lab]?.has(seletor) ?? false) ||
      (VAZIO_PADRAO_POR_LAB[lab]?.test(seletor) ?? false);
    if (!esperado) falhas.push(`VAZIO inesperado: ${seletor}`);
  }
  return falhas;
}

export async function validarFig(caminhoFig) {
  const { lerFig } = await import(
    pathToFileURL(join(RAIZ, "packages/builder/dist/fig.js")).href
  );
  const { resolverFamilia } = await import(
    pathToFileURL(join(RAIZ, "packages/builder/dist/fig-bundle.js")).href
  );
  const lido = lerFig(readFileSync(caminhoFig), "Message");
  const mensagem = lido.mensagem;
  const falhas = [];
  // Fonte genérica/de sistema no .fig = "fonte ausente" no Figma
  // de quem abre (-apple-system, ui-monospace...). A família
  // gravada tem que já ser a resolvida.
  const fontes = [
    ...new Set(
      (mensagem.nodeChanges ?? [])
        .map((no) => no.fontName?.family)
        .filter(Boolean)
        .map(String),
    ),
  ].sort();
  for (const familia of fontes) {
    if (resolverFamilia(familia) !== familia)
      falhas.push(`fonte genérica/de sistema no .fig: ${familia}`);
  }
  // nodeChanges é lista plana (parentIndex), como no .fig real.
  const tipos = (mensagem.nodeChanges ?? []).map((no) => String(no.type));
  if (tipos.length === 0) falhas.push(".fig sem nós no round-trip");
  if (mensagem.type !== "NODE_CHANGES") falhas.push(".fig sem NODE_CHANGES");
  if (!tipos.includes("DOCUMENT")) falhas.push(".fig sem DOCUMENT");
  if (!tipos.includes("CANVAS")) falhas.push(".fig sem CANVAS");
  if (!tipos.includes("FRAME")) falhas.push(".fig sem FRAME");
  if (!tipos.includes("SYMBOL")) falhas.push(".fig sem SYMBOL");
  if (!tipos.includes("INSTANCE")) falhas.push(".fig sem INSTANCE");
  if (!tipos.includes("VARIABLE")) falhas.push(".fig sem VARIABLE");
  return { falhas, nos: tipos.length, fontes };
}

async function main() {
  const lab = process.argv.slice(2).find((a) => !a.startsWith("--")) ?? "html";
  if (!process.argv.includes("--sem-build")) {
    execFileSync(
      process.execPath,
      [
        join(RAIZ, "packages/builder/dist/cli.js"),
        "build",
        join(RAIZ, "lab", lab),
        "--sem-navegador",
      ],
      { stdio: "inherit", cwd: RAIZ },
    );
  }
  const txt = readFileSync(join(DIST, `${lab}.txt`), "utf8");
  const falhas = validarProva(txt, lab);
  const fig = await validarFig(join(DIST, `${lab}.fig`));
  falhas.push(...fig.falhas);

  const vazios = txt.split("\n").filter((l) => l.includes("/* VAZIO */"));
  console.log(
    `prova ${lab}: ${txt.split("\n").length} linhas, ` +
      `${(txt.match(/@component /g) ?? []).length} componentes, ` +
      `${vazios.length} VAZIO esperados (Monaco/xterm via fetch etc.), ` +
      `.fig round-trip com ${fig.nos} nós, fontes: ${fig.fontes.join(", ")}`,
  );
  if (falhas.length) {
    for (const falha of falhas) console.error(`FALHA: ${falha}`);
    process.exitCode = 1;
    return;
  }
  console.log(`prova ${lab} válida: seções, componentes, theme e .fig ok`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((erro) => {
    console.error(`validar-prova: ${String(erro)}`);
    process.exitCode = 1;
  });
}
