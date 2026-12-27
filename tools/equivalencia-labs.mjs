// Equivalência entre stacks dos labs html × tanstack: o mesmo site
// de referência em duas stacks tem que gerar o mesmo front visível/
// semântico por tela/estado (capture.states idêntico nos dois
// briefingjs.json). Nó oculto fica fora da equivalência visual e é
// contado/declarado à parte no relatório; canvas/recognizer casa
// por papel+caixa+texto. Divergência = falha, exit != 0.
//
// Uso:
//   node tools/equivalencia-labs.mjs [--sem-build]
//     [--saida-html pasta] [--saida-tanstack pasta]
//     [--relatorio pasta]
// Sem --sem-build, builda os dois labs (CLI compilada) pros outputs
// e compara os gabaritos gerados. Com --sem-build, lê os gabaritos
// já existentes nos outputs. Relatório: equivalencia.md/.json na
// pasta do relatório (padrão: ao lado dos outputs).

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..");
const PADRAO = join(RAIZ, "..", ".briefing-labs");

function opcao(nome, padrao) {
  const i = process.argv.indexOf(nome);
  return i >= 0 && process.argv[i + 1] ? resolve(process.argv[i + 1]) : padrao;
}

const saidaHtml = opcao("--saida-html", join(PADRAO, "eq-html"));
const saidaTanstack = opcao(
  "--saida-tanstack",
  join(PADRAO, "eq-tanstack"),
);
const pastaRelatorio = opcao("--relatorio", PADRAO);
const semBuild = process.argv.includes("--sem-build");

function buildar(lab, saida) {
  const cli = join(RAIZ, "dist/src/cli/index.js");
  if (!existsSync(cli))
    throw new Error(
      `CLI compilada ausente em ${cli} — rode o build do briefingjs antes`,
    );
  console.log(`equivalência: buildando lab ${lab} -> ${saida}`);
  try {
    execFileSync(
      process.execPath,
      [cli, "build", join(RAIZ, "labs", lab), "--output", saida],
      { stdio: "inherit", cwd: RAIZ },
    );
    return 0;
  } catch (erro) {
    // Build reprovado (comparador interno) ainda gera gabarito:
    // a equivalência roda e reporta os dois números; o exit final
    // continua != 0 pelo build. Sem gabarito, gabarito() falha alto.
    console.error(
      `equivalência: build do lab ${lab} saiu ${erro.status ?? "?"} — comparando o gabarito gerado mesmo assim`,
    );
    return erro.status ?? 1;
  }
}

function gabarito(saida, lab) {
  const caminho = join(saida, "gabarito.json");
  if (!existsSync(caminho))
    throw new Error(
      `gabarito do lab ${lab} ausente em ${caminho} — rode sem --sem-build`,
    );
  return JSON.parse(readFileSync(caminho, "utf8"));
}

function agrupar(findings, chave) {
  const mapa = {};
  for (const f of findings) {
    const k = chave(f) ?? "-";
    mapa[k] = (mapa[k] ?? 0) + 1;
  }
  return Object.fromEntries(
    Object.entries(mapa).sort((a, b) => b[1] - a[1]),
  );
}

async function main() {
  let buildsReprovados = 0;
  if (!semBuild) {
    buildsReprovados += buildar("html", saidaHtml) ? 1 : 0;
    buildsReprovados += buildar("tanstack", saidaTanstack) ? 1 : 0;
  }
  const { compareStacks, renderStackEquivalenceMarkdown } = await import(
    pathToFileURL(join(RAIZ, "dist/src/compare/compare.js")).href
  );
  const report = compareStacks(
    gabarito(saidaHtml, "html"),
    gabarito(saidaTanstack, "tanstack"),
    { leftLabel: "html", rightLabel: "tanstack" },
  );
  const falhas = report.findings.filter((f) => f.severity === "fail");
  const limitacoes = report.findings.filter(
    (f) => f.severity === "limitation",
  );
  const resumo = {
    telas: report.screens,
    paresVisiveisCasados: report.matchedNodes,
    semEquivalenteEmTanstack: report.unmatchedLeft,
    semEquivalenteEmHtml: report.unmatchedRight,
    falhas: falhas.length,
    limitacoes: limitacoes.length,
    falhasPorCampo: agrupar(falhas, (f) => f.field),
    falhasPorSecao: agrupar(falhas, (f) => f.section),
    falhasPorEstado: agrupar(falhas, (f) => f.state ?? "(base)"),
    visivelSemantico: report.visibleCounts,
    ocultoDeclarado: report.hiddenDeclared,
  };
  mkdirSync(pastaRelatorio, { recursive: true });
  writeFileSync(
    join(pastaRelatorio, "equivalencia.json"),
    JSON.stringify({ resumo, report }, null, 2) + "\n",
  );
  const md = [
    renderStackEquivalenceMarkdown(report),
    "",
    "## Resumo da equivalência html × tanstack",
    "",
    `- telas/estados: ${resumo.telas.left} html × ${resumo.telas.right} tanstack, casadas ${resumo.telas.matched}`,
    `- pares visíveis casados: ${resumo.paresVisiveisCasados}`,
    `- sem equivalente em tanstack: ${resumo.semEquivalenteEmTanstack} · em html: ${resumo.semEquivalenteEmHtml}`,
    `- falhas: ${resumo.falhas} · limitações nomeadas: ${resumo.limitacoes}`,
    `- falhas por campo: ${JSON.stringify(resumo.falhasPorCampo)}`,
    `- falhas por seção: ${JSON.stringify(resumo.falhasPorSecao)}`,
    `- falhas por estado: ${JSON.stringify(resumo.falhasPorEstado)}`,
    "",
  ].join("\n");
  writeFileSync(join(pastaRelatorio, "equivalencia.md"), md);
  console.log(
    `equivalência html×tanstack: telas ${resumo.telas.left}×${resumo.telas.right} ` +
      `(casadas ${resumo.telas.matched}), pares visíveis ${resumo.paresVisiveisCasados}, ` +
      `sem equivalente ${resumo.semEquivalenteEmTanstack}/${resumo.semEquivalenteEmHtml}, ` +
      `falhas ${resumo.falhas}, limitações ${resumo.limitacoes}`,
  );
  console.log(
    `oculto declarado à parte: html ${report.hiddenDeclared.left} · tanstack ${report.hiddenDeclared.right}`,
  );
  console.log(
    `relatório: ${join(pastaRelatorio, "equivalencia.md")} e equivalencia.json`,
  );
  if (falhas.length) {
    console.error(
      `equivalência FALHOU: ${falhas.length} falha(s) — por campo ${JSON.stringify(resumo.falhasPorCampo)}`,
    );
    process.exitCode = 1;
  }
  if (buildsReprovados) {
    console.error(
      `equivalência: ${buildsReprovados} build(s) de lab reprovado(s) no comparador interno`,
    );
    process.exitCode = 1;
  }
}

main().catch((erro) => {
  console.error(`equivalencia-labs: ${String(erro)}`);
  process.exitCode = 1;
});
