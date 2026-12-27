#!/usr/bin/env node
import { mkdirSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { exportarPaleta } from "./cores.js";
import { gerarFig } from "./fig-bundle.js";
import { build } from "./index.js";
import { gerarProva } from "./prova.js";
import { gerarRelatorio, gerarRelatorioPdf } from "./relatorio.js";
import { TAMANHOS_PADRAO } from "./types.js";

function ajuda(): void {
  console.log(`briefing — código → Figma

Uso:
  briefing build [pasta] [opções]

Opções:
  --rotas /,/sobre        rotas pra capturar (padrão: descobrir do projeto)
  --tamanhos 390x844,...  tamanhos das telas (padrão: mobile,tablet,laptop,widescreen)
  --saida pasta|arquivo.json
                          onde gravar as saídas (padrão: dist/ na raiz de
                          onde o comando roda, nomeado pelo projeto —
                          ex.: dist/html.fig; pasta troca o dist/,
                          arquivo .json grava nele)
  --prova arquivo.txt     prova de build em pseudocódigo (padrão: ao lado do bundle)
  --fig arquivo.fig       .fig direto do bundle (padrão: ao lado do bundle)
  --sem-navegador         força captura via fetch+parse
  --exigir-navegador      falha se Playwright/Chromium não renderizar
                          (sem cair pra fetch em silêncio)
  --sem-cores             não exporta a paleta (figma-colors.json,
                          .aco, .sketchpalette, palette.svg/pdf)
  --paleta-jpg            também rasteriza palette.jpg (opt-in fora
                          do núcleo; exige Playwright/Chromium)
  --sem-relatorio         não gera o relatório de análise (.md/.pdf)
  --ajuda                 esta ajuda`);
}

async function main(): Promise<void> {
  const [comando, ...resto] = process.argv.slice(2);
  if (!comando || comando === "--ajuda" || comando === "-h") {
    ajuda();
    return;
  }
  if (comando !== "build") {
    console.error(`comando desconhecido: ${comando}`);
    ajuda();
    process.exitCode = 1;
    return;
  }

  let pasta = ".";
  let rotas: string[] | undefined;
  let tamanhos = TAMANHOS_PADRAO;
  let saida: string | undefined;
  let prova: string | undefined;
  let fig: string | undefined;
  let semNavegador = false;
  let exigirNavegador = false;
  let semCores = false;
  let paletaJpg = false;
  let semRelatorio = false;

  const valor = (opcao: string, indice: number): string => {
    const v = resto[indice];
    if (v === undefined) throw new Error(`opção ${opcao} sem valor`);
    return v;
  };
  for (let i = 0; i < resto.length; i++) {
    const arg = resto[i] ?? "";
    if (arg === "--rotas")
      rotas = valor(arg, ++i)
        .split(",")
        .map((r) => r.trim())
        .filter(Boolean);
    else if (arg === "--tamanhos") {
      tamanhos = valor(arg, ++i)
        .split(",")
        .map((t) => {
          const [largura, altura] = t.split("x").map(Number);
          if (!largura || !altura)
            throw new Error(`tamanho inválido: ${t} (esperado LARGURAxALTURA)`);
          return { nome: t, largura, altura };
        });
    } else if (arg === "--saida") saida = valor(arg, ++i);
    else if (arg === "--prova") prova = valor(arg, ++i);
    else if (arg === "--fig") fig = valor(arg, ++i);
    else if (arg === "--sem-navegador") semNavegador = true;
    else if (arg === "--exigir-navegador") exigirNavegador = true;
    else if (arg === "--sem-cores") semCores = true;
    else if (arg === "--paleta-jpg") paletaJpg = true;
    else if (arg === "--sem-relatorio") semRelatorio = true;
    else if (!arg.startsWith("-")) pasta = arg;
    else {
      console.error(`opção desconhecida: ${arg}`);
      process.exitCode = 1;
      return;
    }
  }

  const bundle = await build({
    pasta,
    ...(rotas ? { rotas } : {}),
    tamanhos,
    semNavegador,
    exigirNavegador,
  });
  // Saídas no dist/ da raiz de onde o comando roda, nomeadas pelo
  // projeto (pasta alvo): buildando labs/html sai dist/html.json,
  // dist/html.txt e dist/html.fig. --saida pasta troca o dist/,
  // --saida arquivo.json grava nele.
  const nomeProjeto = basename(resolve(pasta)) || "briefing";
  const caminhoBundle =
    saida === undefined
      ? join(process.cwd(), "dist", `${nomeProjeto}.json`)
      : /\.json$/i.test(saida)
        ? saida
        : join(saida, `${nomeProjeto}.json`);
  const base = caminhoBundle.replace(/\.json$/i, "");
  const caminhoProva = prova ?? `${base}.txt`;
  const caminhoFig = fig ?? `${base}.fig`;
  for (const caminho of [caminhoBundle, caminhoProva, caminhoFig])
    mkdirSync(dirname(caminho), { recursive: true });
  writeFileSync(caminhoBundle, `${JSON.stringify(bundle, null, 2)}\n`);
  writeFileSync(caminhoProva, gerarProva(bundle));
  writeFileSync(caminhoFig, gerarFig(bundle));
  const fonte = bundle.analise?.meta["og:url"] ?? nomeProjeto;
  const extras: string[] = [];
  if (!semRelatorio) {
    const caminhoMd = `${base}-relatorio.md`;
    const caminhoPdf = `${base}-relatorio.pdf`;
    writeFileSync(caminhoMd, gerarRelatorio(bundle, fonte));
    writeFileSync(caminhoPdf, gerarRelatorioPdf(bundle, fonte));
    extras.push(caminhoMd, caminhoPdf);
  }
  if (!semCores) {
    const pastaCores = `${base}-cores`;
    const resultado = await exportarPaleta(bundle, pastaCores, fonte, {
      jpg: paletaJpg,
    });
    extras.push(`${pastaCores}/ (${resultado.arquivos.join(", ")})`);
    for (const aviso of resultado.avisos) console.warn(`aviso: ${aviso}`);
  }
  console.log(
    `briefing: ${bundle.projeto.nome} (${bundle.projeto.framework}) via ${bundle.captura} — ` +
      `${bundle.telas.length} telas, ${bundle.componentes.length} componentes, ` +
      `theme ${Object.keys(bundle.theme.claro).length} claras/${Object.keys(bundle.theme.escuro).length} escuras ` +
      `-> ${[caminhoBundle, caminhoProva, caminhoFig, ...extras].join(", ")}`,
  );
  for (const aviso of bundle.avisos) console.warn(`aviso: ${aviso}`);
}

main().catch((erro) => {
  console.error(`briefing: ${String(erro)}`);
  process.exitCode = 1;
});
