// Validação da prova de build de um lab (a régua é
// docs/SITE-DE-REFERENCIA.md): roda o builder, confere o .txt
// (seções, componentes, theme claro+escuro, VAZIO só onde é
// expected) e o round-trip do .fig. Qualquer falha = exit != 0,
// sem precisar abrir o .fig pra provar o erro.
//
// Uso: node tools/validate-proof.mjs [lab] [--sem-build]
//   lab padrão: html. Roda a CLI compilada do pacote único
//   (dist/src/cli/index.js build labs/<lab>) e valida os
//   artifacts onde o briefingjs emite: a pasta `output` do
//   briefingjs.json do lab (export/<lab>/ na raiz), com proof.txt,
//   briefingjs.fig, report.md/.pdf e palette/. --sem-build
//   valida os artifacts já gerados nessa pasta.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..");
// Layout atual: pacote único na raiz, CLI e codec .fig compilados
// de src/ em dist/src/ (tsconfig da raiz, rootDir ".").
const BUILD_DIR = process.env.BRIEFINGJS_BUILD_DIR ?? join(RAIZ, "dist");
export const CLI_COMPILADA = join(BUILD_DIR, "src/cli/index.js");
export const CODEC_FIG = join(BUILD_DIR, "src/emit/fig-file.js");
export const CODEC_FIG_BUNDLE = join(BUILD_DIR, "src/emit/fig-bundle.js");

// Pasta de saída do lab, do mesmo jeito que resolveSites
// (src/detect/detect.ts) monta: `output` do briefingjs.json
// (padrão "export") sempre com subpasta por site: export/<nome>/.
export function saidaDoLab(lab) {
  const pastaLab = join(RAIZ, "labs", lab);
  const configPath = join(pastaLab, "briefingjs.json");
  const config = existsSync(configPath)
    ? JSON.parse(readFileSync(configPath, "utf8"))
    : {};
  const sites = config.sites ?? [];
  if (config.output) return join(pastaLab, config.output);
  return join(pastaLab, "export", sites[0]?.name ?? lab);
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
export const EXPECTED_SECTIONS = [...SECOES_BASE, "dialog#dialog-contato"];
const SECOES_POR_LAB = { html: EXPECTED_SECTIONS, tanstack: EXPECTED_SECTIONS };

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
  "div#output-xterm",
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

export function validateProof(txt, lab = "html") {
  const falhas = [];
  if (!txt.trim()) return ["prova .txt vazia"];
  // A prova é renderizada: captura fetch (geometria estimada) não
  // prova nada sobre o .fig que o Bruno abre no Figma.
  if (!/captureMode: browser \(playwright\)/.test(txt))
    falhas.push(
      "prova sem captureMode renderizada do Playwright (caiu pra fetch?)",
    );

  const resumo = txt.match(
    /screens: (\d+).*?components: (\d+) · instâncias: (\d+)/,
  );
  if (!resumo) falhas.push("resumo da prova não encontrado");
  else {
    if (Number(resumo[1]) === 0) falhas.push("prova sem screens");
    if (Number(resumo[2]) === 0) falhas.push("prova sem components");
    if (Number(resumo[3]) === 0) falhas.push("prova sem instâncias");
  }
  if (!/@component \w+/.test(txt)) falhas.push("nenhum @component na prova");
  if (!/@instance \w+/.test(txt)) falhas.push("nenhuma @instance na prova");

  const theme = txt.match(/theme: (\d+) variáveis claras, (\d+) escuras/);
  if (!theme) falhas.push("linha de theme não encontrada");
  else {
    if (Number(theme[1]) === 0) falhas.push("theme light vazio");
    if (Number(theme[2]) === 0) falhas.push("theme dark vazio");
  }
  for (const esquema of ["light", "dark"]) {
    const legacy = esquema === "light" ? "claro" : "escuro";
    const block = txt.match(
      new RegExp(`theme (?:${esquema}|${legacy}): (\\d+) variáveis`),
    );
    if (!block || Number(block[1]) === 0)
      falhas.push(`block de variáveis ${esquema} ausente ou vazio`);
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
    const expected =
      VAZIOS_ESPERADOS.has(seletor) ||
      VAZIO_PADRAO_INTERNO.test(seletor) ||
      seletor === "div" ||
      seletor === "span" ||
      (VAZIOS_POR_LAB[lab]?.has(seletor) ?? false) ||
      (VAZIO_PADRAO_POR_LAB[lab]?.test(seletor) ?? false);
    if (!expected) falhas.push(`VAZIO inexpected: ${seletor}`);
  }
  return falhas;
}

// Gate de determinismo: repetição declarada na config do lab
// (capture.determinism.repeat) tem que ter rodado de verdade —
// manifesto com determinismRepeat cobrindo todas as screens e
// zero divergência. Divergência era só warning no builder; aqui
// reprova o build-check. Sem declaração, repetição segue opt-in
// e a ausência não é falha (limitação nomeada, não passe).
export function validateDeterminism(manifest, repeatDeclared) {
  const falhas = [];
  const repeat = manifest?.run?.capture?.determinismRepeat ?? null;
  if (!repeat) {
    if (repeatDeclared)
      falhas.push(
        "determinismo declarado (capture.determinism.repeat) mas manifesto sem determinismRepeat: repetição não rodou",
      );
    return falhas;
  }
  const screens = manifest?.counts?.screens;
  if (!Number.isInteger(repeat.checked) || repeat.checked === 0)
    falhas.push(
      `determinismo: determinismRepeat.checked=${repeat.checked} (nenhuma screen repetida)`,
    );
  else if (Number.isInteger(screens) && repeat.checked !== screens)
    falhas.push(
      `determinismo: repetição cobriu ${repeat.checked} de ${screens} screens`,
    );
  if (!Array.isArray(repeat.divergences))
    falhas.push("determinismo: determinismRepeat.divergences ausente");
  else
    for (const divergence of repeat.divergences)
      falhas.push(`determinismo: repetição divergiu — ${divergence}`);
  return falhas;
}

export async function validarFig(caminhoFig) {
  const { readFig } = await import(pathToFileURL(CODEC_FIG).href);
  const { resolveFamily } = await import(pathToFileURL(CODEC_FIG_BUNDLE).href);
  const lido = readFig(readFileSync(caminhoFig), "Message");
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
    if (resolveFamily(familia) !== familia)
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
  // Pagina unica (Bruno, 2026-12-28): uma pagina visivel com
  // componentes e os 3 frames mobile/tablet/pc nela. Tema/idioma
  // sao mode (colecoes Theme/locale), estado e variante do
  // component set — nada de frame por combinacao.
  const paginas = (mensagem.nodeChanges ?? []).filter(
    (no) => no.type === "CANVAS" && !no.internalOnly,
  );
  if (paginas.length !== 1)
    falhas.push(`.fig com ${paginas.length} paginas visiveis, esperado 1`);
  const screens = (mensagem.nodeChanges ?? []).filter((no) =>
    / (mobile|tablet|pc)$/.test(String(no.name)),
  );
  const breakpoints = screens.map((no) => String(no.name).split(" ").pop());
  for (const esperado of ["mobile", "tablet", "pc"])
    if (!breakpoints.includes(esperado))
      falhas.push(`.fig sem frame ${esperado} na pagina unica`);
  const alturasViewport = { mobile: 840, tablet: 1024, pc: 768 };
  const larguras = { mobile: 390, tablet: 834, pc: 1440 };
  for (const screen of screens) {
    const size = String(screen.name).split(" ").pop();
    if ((screen.size?.y ?? 0) <= (alturasViewport[size] ?? 0))
      falhas.push(
        `frame ${screen.name} com height de viewport (${Math.round(screen.size?.y ?? 0)}): conteúdo transborda`,
      );
    if (Math.abs((screen.size?.x ?? 0) - (larguras[size] ?? 0)) > 2)
      falhas.push(
        `frame ${screen.name} com width ${Math.round(screen.size?.x ?? 0)}, esperado ${larguras[size]}`,
      );
  }
  const colecoes = (mensagem.nodeChanges ?? []).filter(
    (no) => no.type === "VARIABLE_SET",
  );
  for (const nome of ["Theme", "locale"])
    if (!colecoes.some((no) => no.name === nome))
      falhas.push(`.fig sem colecao de variaveis ${nome}`);
  const sets = (mensagem.nodeChanges ?? []).filter((no) => no.isStateGroup);
  if (sets.length === 0)
    falhas.push(".fig sem component set (variantes do Playground)");
  const reactions = (mensagem.nodeChanges ?? []).flatMap(
    (no) => no.prototypeInteractions ?? [],
  );
  if (reactions.length === 0)
    falhas.push(".fig sem reactions (aba/tema/idioma clicaveis)");
  for (const no of mensagem.nodeChanges ?? []) {
    if (
      (no.type === "INSTANCE" &&
        (no.name === "Card" || no.name === "CarrosselItem")) ||
      (no.type === "FRAME" && no.name === "article.card")
    )
      if ((no.size?.x ?? 0) > 480)
        falhas.push(
          `instância ${no.name} esticada: ${Math.round(no.size.x)}px de width`,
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
    // --palette-jpg: a paleta completa (com palette.jpg) faz
    // parte da prova; no uso normal o JPG é opt-in.
    execFileSync(
      process.execPath,
      [CLI_COMPILADA, "build", join(RAIZ, "labs", lab), "--palette-jpg"],
      { stdio: "inherit", cwd: RAIZ },
    );
  }
  const output = saidaDoLab(lab);
  const artifact = (name) => {
    const path = join(output, name);
    if (!existsSync(path))
      throw new Error(
        `artifact ausente: ${path} — rode sem --sem-build (build-check builda antes)`,
      );
    return path;
  };
  const txt = readFileSync(artifact("proof.txt"), "utf8");
  const falhas = validateProof(txt, lab);
  const fig = await validarFig(artifact("briefingjs.fig"));
  falhas.push(...fig.falhas);
  // Determinismo repetido: a declaração vem da config do lab, a
  // prova vem do manifesto da rodada (não do config de novo).
  const labConfigPath = join(RAIZ, "labs", lab, "briefingjs.json");
  const labConfig = existsSync(labConfigPath)
    ? JSON.parse(readFileSync(labConfigPath, "utf8"))
    : {};
  const repeatDeclared = labConfig.capture?.determinism?.repeat === true;
  const manifest = JSON.parse(
    readFileSync(artifact("briefingjs-manifest.json"), "utf8"),
  );
  falhas.push(...validateDeterminism(manifest, repeatDeclared));
  const repeatChecked = manifest?.run?.capture?.determinismRepeat?.checked ?? 0;
  // Relatório de análise + paleta nos formatos do mercado.
  const report = readFileSync(artifact("report.md"), "utf8");
  for (const section of [
    "## Banner social",
    "## Tipografia",
    "## Paleta (teoria das cores)",
    "## Contraste (WCAG)",
    "## Peso da página",
  ])
    if (!report.includes(section))
      falhas.push(`relatório sem a seção ${section}`);
  if (!existsSync(join(output, "report.pdf")))
    falhas.push("relatório PDF não gerado");
  const cores = JSON.parse(
    readFileSync(artifact(join("palette", "figma-colors.json")), "utf8"),
  );
  if (!cores.colors?.length) falhas.push("figma-colors.json sem cores");
  for (const file of [
    "adobe-swatch.aco",
    "sketch.sketchpalette",
    "palette.svg",
    "palette.pdf",
    "palette.jpg",
  ])
    if (!existsSync(join(output, "palette", file)))
      falhas.push(`paleta sem ${file}`);

  const vazios = txt.split("\n").filter((l) => l.includes("/* VAZIO */"));
  console.log(
    `prova ${lab}: ${txt.split("\n").length} linhas, ` +
      `${(txt.match(/@component /g) ?? []).length} components, ` +
      `${vazios.length} VAZIO expecteds (Monaco/xterm via fetch etc.), ` +
      `.fig round-trip com ${fig.nos} nós, fontes: ${fig.fontes.join(", ")}, ` +
      `determinismo repetido em ${repeatChecked} screen(s)`,
  );
  if (falhas.length) {
    for (const falha of falhas) console.error(`FALHA: ${falha}`);
    process.exitCode = 1;
    return;
  }
  console.log(
    `prova ${lab} válida: seções, components, theme, .fig, relatório e paleta ok`,
  );
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((erro) => {
    console.error(`validate-proof: ${String(erro)}`);
    process.exitCode = 1;
  });
}
