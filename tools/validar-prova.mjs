// Validação da prova de build de um lab (a régua é
// docs/SITE-DE-REFERENCIA.md): roda o builder, confere o .txt
// (seções, componentes, theme claro+escuro, VAZIO só onde é
// esperado) e o round-trip do .fig. Qualquer falha = exit != 0,
// sem precisar abrir o .fig pra provar o erro.
//
// Uso: node tools/validar-prova.mjs [lab] [--sem-build]
//   lab padrão: html. Roda a CLI compilada do pacote único
//   (dist/src/cli/index.js build labs/<lab>) e valida os
//   artefatos onde o briefingjs emite: a pasta `output` do
//   briefingjs.json do lab (briefing/ nos labs), com prova.txt,
//   briefing.fig, relatorio.md/.pdf e paleta/. --sem-build
//   valida os artefatos já gerados nessa pasta.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..");
// Layout atual: pacote único na raiz, CLI compilada em
// dist/src/cli/ e o codec .fig da base old compilado junto
// (tsconfig da raiz inclui src + old/builder/src, rootDir ".").
export const CLI_COMPILADA = join(RAIZ, "dist/src/cli/index.js");
export const CODEC_FIG = join(RAIZ, "dist/old/builder/src/fig.js");
export const CODEC_FIG_BUNDLE = join(
  RAIZ,
  "dist/old/builder/src/fig-bundle.js",
);

// Pasta de saída do lab, do mesmo jeito que resolveSites
// (src/detect/detect.ts) monta: `output` do briefingjs.json
// (padrão "briefing") direto com um site só, output/<nome>/
// em monorepo.
export function saidaDoLab(lab) {
  const pastaLab = join(RAIZ, "labs", lab);
  const configPath = join(pastaLab, "briefingjs.json");
  const config = existsSync(configPath)
    ? JSON.parse(readFileSync(configPath, "utf8"))
    : {};
  const saida = join(pastaLab, config.output ?? "briefing");
  const sites = config.sites ?? [];
  return sites.length > 1 ? join(saida, sites[0].name) : saida;
}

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
// O dialog de contato existe no DOM dos dois labs (html e
// tanstack renderizam o mesmo <dialog>, aberto pelo gatilho
// [data-abre-dialog] — estado dialog-contato do capture.states).
export const SECOES_ESPERADAS = [...SECOES_BASE, "dialog#dialog-contato"];
const SECOES_POR_LAB = { html: SECOES_ESPERADAS, tanstack: SECOES_ESPERADAS };

// VAZIO legítimo na captura renderizada: span.erro é mensagem de
// validação vazia até errar;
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
  // Tooltip do gráfico nasce oculto e vazio até o hover.
  "div.grafico-tooltip",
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
// Monaco/xterm carregados de verdade (CDN alcançável no CI) trazem
// widgets internos vazios por natureza: overlays, áreas de rolagem,
// medidor de caractere, alertas/status. Não é seção que sumiu.
const VAZIO_PADRAO_INTERNO =
  /^((div|span|textarea)\.(monaco|xterm|overflowing|context-view|composition-view|mtk\d|blockDecorations|cdr\.|contentWidgets|core-guide|current-line|cursor\.|glyph-margin|margin-view|minimap|slider|sticky-widget|view-rulers|view-zones|inputarea|inline-edits|native-edit|ime-text)|desc$|(g|p)\.recharts)/;

export function validarProva(txt, lab = "html") {
  const falhas = [];
  if (!txt.trim()) return ["prova .txt vazia"];
  // A prova é renderizada: captura fetch (geometria estimada) não
  // prova nada sobre o .fig que o Bruno abre no Figma.
  if (!/captura: navegador \(playwright\)/.test(txt))
    falhas.push(
      "prova sem captura renderizada do Playwright (caiu pra fetch?)",
    );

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
      VAZIO_PADRAO_INTERNO.test(seletor) ||
      seletor === "div" ||
      seletor === "span" ||
      (VAZIOS_POR_LAB[lab]?.has(seletor) ?? false) ||
      (VAZIO_PADRAO_POR_LAB[lab]?.test(seletor) ?? false);
    if (!esperado) falhas.push(`VAZIO inesperado: ${seletor}`);
  }
  return falhas;
}

export async function validarFig(caminhoFig) {
  const { lerFig } = await import(pathToFileURL(CODEC_FIG).href);
  const { resolverFamilia } = await import(
    pathToFileURL(CODEC_FIG_BUNDLE).href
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
  // Geometria: frame de tela com largura do viewport e altura da
  // página inteira (não do viewport, com conteúdo transbordando),
  // e card de grid com largura de coluna, não esticado.
  // Nome atual do frame de tela: "<rota> · <tamanho>·<tema>·
  // <idioma>[·<estado>]" (ex.: "/ · laptop·claro·pt-BR").
  const telas = (mensagem.nodeChanges ?? []).filter((no) =>
    / · (mobile|tablet|laptop|widescreen)(·|$)/.test(String(no.name)),
  );
  if (telas.length === 0) falhas.push(".fig sem frames de tela");
  const alturasViewport = {
    mobile: 844,
    tablet: 1024,
    laptop: 900,
    widescreen: 1080,
  };
  for (const tela of telas) {
    const tamanho = String(tela.name).split(" · ")[1]?.split("·")[0];
    const alturaViewport = alturasViewport[tamanho] ?? 0;
    if ((tela.size?.y ?? 0) <= alturaViewport)
      falhas.push(
        `frame ${tela.name} com altura de viewport (${Math.round(tela.size?.y ?? 0)}): conteúdo transborda`,
      );
  }
  for (const no of mensagem.nodeChanges ?? []) {
    if (
      (no.type === "INSTANCE" &&
        (no.name === "Card" || no.name === "CarrosselItem")) ||
      (no.type === "FRAME" && no.name === "article.card")
    )
      if ((no.size?.x ?? 0) > 480)
        falhas.push(
          `instância ${no.name} esticada: ${Math.round(no.size.x)}px de largura`,
        );
  }
  return { falhas, nos: tipos.length, fontes };
}

async function main() {
  const lab = process.argv.slice(2).find((a) => !a.startsWith("--")) ?? "html";
  if (!process.argv.includes("--sem-build")) {
    if (!existsSync(CLI_COMPILADA))
      throw new Error(
        `CLI compilada ausente em ${CLI_COMPILADA} — rode o build do briefingjs antes (scons build)`,
      );
    // --paleta-jpg: a paleta completa (com palette.jpg) faz
    // parte da prova; no uso normal o JPG é opt-in.
    execFileSync(
      process.execPath,
      [CLI_COMPILADA, "build", join(RAIZ, "labs", lab), "--paleta-jpg"],
      { stdio: "inherit", cwd: RAIZ },
    );
  }
  const saida = saidaDoLab(lab);
  const artefato = (nome) => {
    const caminho = join(saida, nome);
    if (!existsSync(caminho))
      throw new Error(
        `artefato ausente: ${caminho} — rode sem --sem-build (build-check builda antes)`,
      );
    return caminho;
  };
  const txt = readFileSync(artefato("prova.txt"), "utf8");
  const falhas = validarProva(txt, lab);
  const fig = await validarFig(artefato("briefing.fig"));
  falhas.push(...fig.falhas);
  // Relatório de análise + paleta nos formatos do mercado.
  const relatorio = readFileSync(artefato("relatorio.md"), "utf8");
  for (const secao of [
    "## Banner social",
    "## Tipografia",
    "## Paleta (teoria das cores)",
    "## Contraste (WCAG)",
    "## Peso da página",
  ])
    if (!relatorio.includes(secao))
      falhas.push(`relatório sem a seção ${secao}`);
  if (!existsSync(join(saida, "relatorio.pdf")))
    falhas.push("relatório PDF não gerado");
  const cores = JSON.parse(
    readFileSync(artefato(join("paleta", "figma-colors.json")), "utf8"),
  );
  if (!cores.colors?.length) falhas.push("figma-colors.json sem cores");
  for (const arquivo of [
    "adobe-swatch.aco",
    "sketch.sketchpalette",
    "palette.svg",
    "palette.pdf",
    "palette.jpg",
  ])
    if (!existsSync(join(saida, "paleta", arquivo)))
      falhas.push(`paleta sem ${arquivo}`);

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
  console.log(
    `prova ${lab} válida: seções, componentes, theme, .fig, relatório e paleta ok`,
  );
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((erro) => {
    console.error(`validar-prova: ${String(erro)}`);
    process.exitCode = 1;
  });
}
