#!/usr/bin/env node
// CLI global do briefingjs — instalada uma vez na máquina, roda em
// qualquer projeto sem entrar no package.json dele (issue #4 §13).
//
//   briefingjs init [pasta]      descobre o motor e grava briefingjs.json
//   briefingjs doctor [pasta]    diagnóstico: node, bun, navegador, builder, config
//   briefingjs build [pasta]     build normal do site (intacto) + Figma junto,
//                                na mesma rodada, sobre o artefato de produção
//   briefingjs validate [pasta]  comparador sobre os artefatos já gerados
//
// A CLI é inicialização, diagnóstico e auditoria; o encaixe no
// motor é o plugin briefingjs() (builders/nitro.ts) quando o
// projeto opta por instalar o pacote.

import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { acharNavegador } from "../../old/builder/src/browser.js";
import { buildProduction as buildNext } from "../builders/next.js";
import { buildFigmaArtifacts, buildProduction as buildNitro } from "../builders/nitro.js";
import { buildProduction as buildVite } from "../builders/vite.js";
import { compareAll } from "../compare/compare.js";
import {
  BriefingError,
  type BundleGraph,
  describeError,
  type Gabarito,
  type ProductionServer,
  type ResolvedSite,
} from "../core/contracts.js";
import {
  captureDoSite,
  CONFIG_FILE,
  detectSite,
  loadConfig,
  loadOrDiscoverInfo,
  resolveCapture,
  resolveSites,
} from "../detect/detect.js";

const AJUDA = `briefingjs — extensão dos sistemas de build: builda o site e, junto, o Figma

Uso:
  briefingjs init [pasta]       descobre builder/sites e grava ${CONFIG_FILE}
  briefingjs doctor [pasta]     diagnóstico legível (exit != 0 se algo essencial falta)
  briefingjs build [pasta]      build normal intacto + artefatos Figma na mesma rodada
  briefingjs validate [pasta]   comparador com gabarito sobre artefatos existentes

Opções de build:
  --site nome        só esse site (monorepo)
  --sem-build        pula o build normal e captura do artefato existente
  --rotas /,/sobre   rotas a capturar (override; sem isso descobre do
                     motor — prerender/manifesto/TanStack — e do crawl
                     de links internos do HTML servido)
  --temas claro,escuro   temas a capturar (override da detecção/config)
  --idiomas pt-BR,en     idiomas a capturar (override da detecção/config)
  --estados menu,modal   só esses estados declarados no briefingjs.json
  --max-telas N      teto rota×breakpoint×tema×idioma×estado
  --output pasta     pasta de saída Figma (override da config)

O build normal do site nunca é substituído nem desviado: o artefato
do motor (.output/dist/pasta) sai intacto e o Figma é saída adicional.
Figma real: não provado nesta rodada (sem importação real registrada).`;

interface Opcoes {
  pasta: string;
  site?: string;
  semBuild: boolean;
  rotas?: string[];
  temas?: string[];
  idiomas?: string[];
  estados?: string[];
  maxTelas?: number;
  output?: string;
}

function parseArgs(args: string[]): { comando: string; opcoes: Opcoes } {
  const [comando = "--ajuda", ...resto] = args;
  const opcoes: Opcoes = { pasta: ".", semBuild: false };
  for (let i = 0; i < resto.length; i++) {
    const arg = resto[i] ?? "";
    const valor = (): string => {
      const v = resto[++i];
      if (v === undefined)
        throw new BriefingError("USAGE", `opção ${arg} sem valor`);
      return v;
    };
    if (arg === "--site") opcoes.site = valor();
    else if (arg === "--sem-build") opcoes.semBuild = true;
    else if (arg === "--rotas")
      opcoes.rotas = valor().split(",").map((r) => r.trim()).filter(Boolean);
    else if (arg === "--temas")
      opcoes.temas = valor().split(",").map((r) => r.trim()).filter(Boolean);
    else if (arg === "--idiomas")
      opcoes.idiomas = valor().split(",").map((r) => r.trim()).filter(Boolean);
    else if (arg === "--estados")
      opcoes.estados = valor().split(",").map((r) => r.trim()).filter(Boolean);
    else if (arg === "--max-telas") {
      const numero = Number(valor());
      if (!Number.isInteger(numero) || numero <= 0)
        throw new BriefingError("USAGE", "--max-telas precisa ser inteiro positivo");
      opcoes.maxTelas = numero;
    } else if (arg === "--output") opcoes.output = valor();
    else if (!arg.startsWith("-")) opcoes.pasta = arg;
    else throw new BriefingError("USAGE", `opção desconhecida: ${arg}`, { hint: AJUDA });
  }
  return { comando, opcoes };
}

function sitesDaPasta(pasta: string, opcoes: Opcoes, descobrir: boolean): ResolvedSite[] {
  const raiz = resolve(pasta);
  if (!existsSync(raiz)) {
    throw new BriefingError("IO_ERROR", `pasta não existe: ${raiz}`);
  }
  const config = descobrir
    ? loadOrDiscoverInfo(raiz).config
    : loadConfig(raiz);
  if (!config) {
    throw new BriefingError(
      "CONFIG_INVALID",
      `sem ${CONFIG_FILE} em ${raiz}`,
      { hint: "rode briefingjs init (ou build, que descobre e grava na primeira rodada)" },
    );
  }
  let sites = resolveSites(raiz, config);
  if (opcoes.site) {
    sites = sites.filter((s) => s.name === opcoes.site);
    if (sites.length === 0)
      throw new BriefingError("USAGE", `site "${opcoes.site}" não está no ${CONFIG_FILE}`);
  }
  for (const site of sites) {
    if (opcoes.rotas) site.routes = opcoes.rotas;
    if (opcoes.output) site.outputDir = resolve(raiz, opcoes.output);
    if (opcoes.temas || opcoes.idiomas || opcoes.estados || opcoes.maxTelas) {
      const atual = captureDoSite(site);
      const capture = resolveCapture(site.root, {
        capture: {
          themes: opcoes.temas ?? atual.themes,
          locales: opcoes.idiomas ?? atual.locales,
          states: opcoes.estados
            ? atual.states.filter((e) => opcoes.estados?.includes(e.name))
            : atual.states,
          ...(opcoes.maxTelas ? { maxScreens: opcoes.maxTelas } : {}),
          routes: {
            discover: atual.discoverRoutes,
            maxRoutes: atual.maxRoutes,
            maxDepth: atual.maxDepth,
            exclude: atual.excludeRoutes,
          },
          stability: atual.stability,
          animation: atual.animation,
          animationSampleMs: atual.animationSampleMs,
          determinism: atual.determinism,
        },
      });
      if (opcoes.estados) {
        const faltando = opcoes.estados.filter(
          (nome) => !atual.states.some((e) => e.name === nome),
        );
        if (faltando.length > 0)
          throw new BriefingError(
            "USAGE",
            `estado(s) não declarado(s) no ${CONFIG_FILE} do site ${site.name}: ${faltando.join(", ")}`,
            { hint: "declare capture.states[] com ações e seletor estável" },
          );
      }
      (site as { capture?: typeof capture }).capture = capture;
      site.themes = capture.themes.map((t) => t.name);
      site.locales = capture.locales.map((l) => l.name);
    }
  }
  return sites;
}

async function buildDoSite(
  site: ResolvedSite,
  semBuild: boolean,
): Promise<ProductionServer> {
  const opcoes = { skipBuild: semBuild };
  switch (site.builder) {
    case "nitro":
    case "nuxt":
      return buildNitro(site, opcoes);
    case "vite":
    case "html":
      return buildVite(site, opcoes);
    case "next":
      return buildNext(site, opcoes);
    case "astro":
    case "sveltekit":
    case "angular": {
      const servidor = await buildNitro(site, opcoes);
      servidor.limitations.push(
        `${site.builder}: runner genérico (build + artefato servido); encaixe próprio ainda não provado`,
      );
      return servidor;
    }
    default:
      throw new BriefingError(
        "BUILDER_UNKNOWN",
        `builder desconhecido pro site "${site.name}" em ${site.root}`,
        { hint: `declare sites[].builder no ${CONFIG_FILE} (nitro, vite, next, nuxt, astro, sveltekit, angular, html)` },
      );
  }
}

async function comandoBuild(opcoes: Opcoes): Promise<number> {
  const sites = sitesDaPasta(opcoes.pasta, opcoes, true);
  let falhou = false;
  for (const site of sites) {
    console.log(
      `[briefingjs] ${site.name} (${site.builder}): build normal + Figma junto`,
    );
    const servidor = await buildDoSite(site, opcoes.semBuild);
    try {
      console.log(
        `[briefingjs] artefato do motor servido intacto: ${servidor.artifact} em ${servidor.url}`,
      );
      const resultado = await buildFigmaArtifacts(site, servidor);
      const captura = resultado.captura;
      console.log(
        `[briefingjs] captura: ${captura.screens} telas — rotas ${captura.routes.join(", ")}` +
          (captura.themes.length ? `; temas ${captura.themes.join("/")}` : "") +
          (captura.locales.length ? `; idiomas ${captura.locales.join("/")}` : "") +
          (captura.states.length ? `; estados ${captura.states.join(", ")}` : ""),
      );
      const contagens = resultado.graph.manifest.counts;
      console.log(
        `[briefingjs] Figma em ${resultado.outDir}: ` +
          `${contagens.tela} telas, ${contagens.no} nós, ${contagens.componente} componentes, ` +
          `${contagens.token} tokens, ${contagens.asset} assets; ` +
          `${resultado.files.length} arquivos`,
      );
      for (const limitacao of resultado.limitations) {
        console.log(`[briefingjs] limitação: ${limitacao}`);
      }
      const report = resultado.report;
      if (report && report.ok === false) {
        falhou = true;
        console.error(
          `[briefingjs] comparador reprovou: ${report.summary.failures} falhas, ` +
            `${report.summary.limitations} limitações — ver compare-report.json`,
        );
      } else {
        console.log("[briefingjs] comparador: sem divergência de erro");
      }
      console.log("[briefingjs] Figma real: não provado nesta rodada");
    } finally {
      await servidor.close();
    }
  }
  return falhou ? 1 : 0;
}

async function comandoValidate(opcoes: Opcoes): Promise<number> {
  const sites = sitesDaPasta(opcoes.pasta, opcoes, false);
  let falhou = false;
  for (const site of sites) {
    const gabaritoPath = join(site.outputDir, "gabarito.json");
    const graphPath = join(site.outputDir, "bundle-graph.json");
    for (const caminho of [gabaritoPath, graphPath]) {
      if (!existsSync(caminho)) {
        throw new BriefingError(
          "ARTIFACT_MISSING",
          `artefato não encontrado: ${caminho}`,
          { hint: "rode briefingjs build antes de validate" },
        );
      }
    }
    const gabarito = JSON.parse(readFileSync(gabaritoPath, "utf8")) as Gabarito;
    const graph = JSON.parse(readFileSync(graphPath, "utf8")) as BundleGraph;
    const figNome = readdirSync(site.outputDir).find((nome) =>
      nome.endsWith(".fig"),
    );
    const figBytes = figNome
      ? readFileSync(join(site.outputDir, figNome))
      : undefined;
    if (!figBytes) {
      console.log(
        `[briefingjs] ${site.name}: sem .fig em ${site.outputDir} — camada .fig não comparada`,
      );
    }
    const report = await compareAll(gabarito, graph, figBytes);
    console.log(
      `[briefingjs] ${site.name}: comparador ${report.ok ? "ok" : "REPROVOU"} — ` +
        `${report.summary.failures} falhas, ${report.summary.limitations} limitações ` +
        `(${report.summary.nodesExpected} nós esperados, ${report.summary.nodesObtained} obtidos)`,
    );
    for (const achado of report.findings.slice(0, 20)) {
      console.log(
        `  [${achado.severity}] ${achado.comparator}: ${achado.message}` +
          (achado.nodeId ? ` (${achado.nodeId})` : ""),
      );
    }
    console.log("[briefingjs] Figma real: não provado nesta rodada");
    if (!report.ok) falhou = true;
  }
  return falhou ? 1 : 0;
}

function comandoInit(opcoes: Opcoes): number {
  const raiz = resolve(opcoes.pasta);
  const { config, created, path } = loadOrDiscoverInfo(raiz);
  console.log(
    created
      ? `[briefingjs] descoberto e gravado: ${path}`
      : `[briefingjs] config existente respeitada: ${path}`,
  );
  for (const site of resolveSites(raiz, config)) {
    const deteccao = detectSite(site.root);
    console.log(
      `  site ${site.name}: builder ${site.builder}` +
        (deteccao.evidence.length ? ` (${deteccao.evidence.join("; ")})` : "") +
        `, raiz ${site.root}, saída ${site.outputDir}`,
    );
    for (const fonte of site.capture.axesSource)
      console.log(`    captura: ${fonte}`);
    console.log(
      "    captura: rotas descobertas do motor + crawl de links internos (routes/--rotas é override)",
    );
  }
  return 0;
}

async function comandoDoctor(opcoes: Opcoes): Promise<number> {
  const raiz = resolve(opcoes.pasta);
  let essencialFaltando = false;
  const linha = (ok: boolean | null, texto: string): void => {
    console.log(`  ${ok === null ? "!" : ok ? "✓" : "✗"} ${texto}`);
  };
  console.log(`[briefingjs] doctor em ${raiz}`);

  const nodeMaior = Number(process.versions.node.split(".")[0]);
  linha(nodeMaior >= 18, `node ${process.versions.node}${nodeMaior >= 18 ? "" : " (precisa >= 18)"}`);
  if (nodeMaior < 18) essencialFaltando = true;

  const bun = spawnSync("bun", ["--version"], { encoding: "utf8" });
  linha(
    bun.status === 0 ? true : null,
    bun.status === 0
      ? `bun ${bun.stdout.trim()}`
      : "bun não encontrado (build usa o gerenciador do projeto; npm serve)",
  );

  // Navegador: Playwright resolvível a partir do briefingjs ou
  // Chromium/Chrome da máquina via CDP. Instalação explícita,
  // sem postinstall mágico (issue §6).
  let navegadorOk = false;
  try {
    const especificador = "playwright";
    const modulo = (await import(especificador)) as {
      chromium: { executablePath: () => string };
    };
    const executavel = modulo.chromium.executablePath();
    if (existsSync(executavel)) {
      linha(true, `playwright + chromium (${executavel})`);
      navegadorOk = true;
    } else {
      linha(false, `playwright instalado, chromium ausente (${executavel}) — rode: playwright install chromium`);
    }
  } catch {
    linha(null, "playwright não resolvível a partir do briefingjs");
  }
  const sistema = acharNavegador();
  if (sistema) {
    linha(true, `chromium/chrome do sistema via CDP (${sistema})`);
    navegadorOk = true;
  }
  if (!navegadorOk) {
    linha(false, "nenhum navegador pra captura renderizada — gabarito exige navegador");
    essencialFaltando = true;
  }

  const deteccao = detectSite(raiz);
  linha(
    deteccao.builder !== "unknown",
    deteccao.builder !== "unknown"
      ? `builder detectado: ${deteccao.builder} (${deteccao.evidence.join("; ")})`
      : "builder não detectado nesta pasta (monorepo? rode init pra varrer sites)",
  );

  try {
    const config = loadConfig(raiz);
    if (config) {
      linha(true, `${CONFIG_FILE} válido: ${config.sites.length} site(s)`);
      for (const site of resolveSites(raiz, config)) {
        linha(
          site.builder !== "unknown",
          `  site ${site.name}: ${site.builder}, raiz ${site.root}`,
        );
        if (site.builder === "unknown") essencialFaltando = true;
      }
    } else {
      linha(null, `sem ${CONFIG_FILE} — primeira rodada descobre e grava`);
    }
  } catch (erro) {
    linha(false, describeError(erro));
    essencialFaltando = true;
  }

  console.log(
    essencialFaltando
      ? "[briefingjs] doctor: falta algo essencial (acima)"
      : "[briefingjs] doctor: pronto pra buildar junto",
  );
  return essencialFaltando ? 1 : 0;
}

export async function main(args: string[]): Promise<number> {
  const { comando, opcoes } = parseArgs(args);
  switch (comando) {
    case "init":
      return comandoInit(opcoes);
    case "doctor":
      return comandoDoctor(opcoes);
    case "build":
      return comandoBuild(opcoes);
    case "validate":
      return comandoValidate(opcoes);
    case "--ajuda":
    case "--help":
    case "-h":
    case "help":
      console.log(AJUDA);
      return 0;
    default:
      throw new BriefingError("USAGE", `comando desconhecido: ${comando}`, {
        hint: AJUDA,
      });
  }
}

// O bin global instalado é um symlink (npm/bun/pnpm linkam
// node_modules/.bin -> dist/src/cli/index.js): comparar argv[1]
// sem resolver o symlink fazia o bin sair 0 sem executar nada.
// realpathSync dos dois lados é a comparação certa.
const executadoDireto = (() => {
  const entrada = process.argv[1];
  if (entrada === undefined) return false;
  try {
    return realpathSync(resolve(entrada)) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return import.meta.url === pathToFileURL(resolve(entrada)).href;
  }
})();
if (executadoDireto) {
  main(process.argv.slice(2)).then(
    (codigo) => {
      process.exitCode = codigo;
    },
    (erro: unknown) => {
      console.error(`[briefingjs] ${describeError(erro)}`);
      process.exitCode = 1;
    },
  );
}
