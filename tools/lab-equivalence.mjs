// Equivalência entre stacks dos labs html × tanstack: o mesmo site
// de referência em duas stacks tem que gerar o mesmo front visível/
// semântico por tela/estado (capture.states idêntico nos dois
// briefingjs.json). Nó oculto fica fora da equivalência visual e é
// contado/declared à parte no relatório; canvas/recognizer casa
// por papel+caixa+texto. Divergência = falha, exit != 0.
//
// Uso:
//   node tools/lab-equivalence.mjs [--skip-build]
//     [--output-html pasta] [--output-tanstack pasta]
//     [--report pasta]
// Sem --skip-build, builda os dois labs (CLI compilada) pros outputs
// e compara os gabaritos gerados. Com --skip-build, lê os gabaritos
// já existentes nos outputs. Relatório: equivalence.md/.json na
// pasta do relatório (padrão: ao lado dos outputs).

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const BUILD_DIR = process.env.BRIEFINGJS_BUILD_DIR ?? join(ROOT, "dist");
const DEFAULT_DIR = join(ROOT, "..", ".briefing-labs");

function option(name, fallback) {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1]
    ? resolve(process.argv[i + 1])
    : fallback;
}

const htmlOutput = option("--output-html", join(DEFAULT_DIR, "eq-html"));
const tanstackOutput = option(
  "--output-tanstack",
  join(DEFAULT_DIR, "eq-tanstack"),
);
const reportDir = option("--report", DEFAULT_DIR);
const skipBuild =
  process.argv.includes("--skip-build") || process.argv.includes("--sem-build");

function buildLab(lab, output) {
  const cli = join(BUILD_DIR, "src/cli/index.js");
  if (!existsSync(cli))
    throw new Error(
      `CLI compilada ausente em ${cli} — rode o build do briefingjs antes`,
    );
  console.log(`equivalência: buildando lab ${lab} -> ${output}`);
  try {
    execFileSync(
      process.execPath,
      [cli, "build", join(ROOT, "labs", lab), "--output", output],
      { stdio: "inherit", cwd: ROOT },
    );
    return 0;
  } catch (error) {
    // Build reprovado (comparador interno) ainda gera gabarito:
    // a equivalência roda e reporta os dois números; o exit final
    // continua != 0 pelo build. Sem gabarito, gabarito() falha alto.
    console.error(
      `equivalência: build do lab ${lab} saiu ${error.status ?? "?"} — comparando o reference gerado mesmo assim`,
    );
    return error.status ?? 1;
  }
}

let readJsonFileSync;
function reference(output, lab) {
  const path = join(output, "reference.json");
  if (!existsSync(path))
    throw new Error(
      `reference do lab ${lab} ausente em ${path} — rode sem --skip-build`,
    );
  return readJsonFileSync(path);
}

function agrupar(findings, chave) {
  const mapa = {};
  for (const f of findings) {
    const k = chave(f) ?? "-";
    mapa[k] = (mapa[k] ?? 0) + 1;
  }
  return Object.fromEntries(Object.entries(mapa).sort((a, b) => b[1] - a[1]));
}

async function main() {
  let buildsReprovados = 0;
  if (!skipBuild) {
    buildsReprovados += buildLab("html", htmlOutput) ? 1 : 0;
    buildsReprovados += buildLab("tanstack", tanstackOutput) ? 1 : 0;
  }
  const { compareStacks, renderStackEquivalenceMarkdown } = await import(
    pathToFileURL(join(BUILD_DIR, "src/compare/compare.js")).href
  );
  ({ readJsonFileSync } = await import(
    pathToFileURL(join(BUILD_DIR, "src/core/json-stream.js")).href
  ));
  const report = compareStacks(
    reference(htmlOutput, "html"),
    reference(tanstackOutput, "tanstack"),
    { leftLabel: "html", rightLabel: "tanstack" },
  );
  const falhas = report.findings.filter((f) => f.severity === "fail");
  const limitations = report.findings.filter(
    (f) => f.severity === "limitation",
  );
  const resumo = {
    screens: report.screens,
    paresVisiveisCasados: report.matchedNodes,
    semEquivalenteEmTanstack: report.unmatchedLeft,
    semEquivalenteEmHtml: report.unmatchedRight,
    falhas: falhas.length,
    limitations: limitations.length,
    falhasPorCampo: agrupar(falhas, (f) => f.field),
    falhasPorSecao: agrupar(falhas, (f) => f.section),
    falhasPorEstado: agrupar(falhas, (f) => f.state ?? "(base)"),
    visivelSemantico: report.visibleCounts,
    ocultoDeclarado: report.hiddenDeclared,
  };
  mkdirSync(reportDir, { recursive: true });
  writeFileSync(
    join(reportDir, "equivalence.json"),
    `${JSON.stringify({ resumo, report }, null, 2)}\n`,
  );
  const md = [
    renderStackEquivalenceMarkdown(report),
    "",
    "## Resumo da equivalência html × tanstack",
    "",
    `- screens/states: ${resumo.screens.left} html × ${resumo.screens.right} tanstack, casadas ${resumo.screens.matched}`,
    `- pares visíveis casados: ${resumo.paresVisiveisCasados}`,
    `- sem equivalente em tanstack: ${resumo.semEquivalenteEmTanstack} · em html: ${resumo.semEquivalenteEmHtml}`,
    `- falhas: ${resumo.falhas} · limitações nomeadas: ${resumo.limitations}`,
    `- falhas por field: ${JSON.stringify(resumo.falhasPorCampo)}`,
    `- falhas por seção: ${JSON.stringify(resumo.falhasPorSecao)}`,
    `- falhas por state: ${JSON.stringify(resumo.falhasPorEstado)}`,
    "",
  ].join("\n");
  writeFileSync(join(reportDir, "equivalence.md"), md);
  console.log(
    `equivalência html×tanstack: screens ${resumo.screens.left}×${resumo.screens.right} ` +
      `(casadas ${resumo.screens.matched}), pares visíveis ${resumo.paresVisiveisCasados}, ` +
      `sem equivalente ${resumo.semEquivalenteEmTanstack}/${resumo.semEquivalenteEmHtml}, ` +
      `falhas ${resumo.falhas}, limitações ${resumo.limitations}`,
  );
  console.log(
    `hidden declared à part: html ${report.hiddenDeclared.left} · tanstack ${report.hiddenDeclared.right}`,
  );
  console.log(
    `relatório: ${join(reportDir, "equivalence.md")} e equivalence.json`,
  );
  if (falhas.length) {
    console.error(
      `equivalência FALHOU: ${falhas.length} falha(s) — por field ${JSON.stringify(resumo.falhasPorCampo)}`,
    );
    console.error(
      `falhas por state: ${JSON.stringify(resumo.falhasPorEstado)}`,
    );
    for (const f of falhas.slice(0, 25))
      console.error(
        `  [fail] ${f.breakpoint ?? "-"} ${f.state ?? "(base)"} ${f.section ?? "-"} ${f.nodeName ?? "-"} ${f.field}: html=${f.expected} tanstack=${f.obtained}`,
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

main().catch((error) => {
  console.error(`lab-equivalence: ${String(error)}`);
  process.exitCode = 1;
});
