#!/usr/bin/env node
// CLI global do briefingjs — instalada uma vez na máquina, roda em
// qualquer projeto sem entrar no package.json dele (issue #4 §13).
//
//   briefingjs init [pasta]      descobre o motor e grava briefingjs.json
//   briefingjs doctor [pasta]    diagnóstico: node, bun, navegador, builder, config
//   briefingjs build [pasta]     build normal do site (intacto) + Figma junto,
//                                na mesma rodada, sobre o artefato de produção
//   briefingjs validate [pasta]  comparador sobre os artefatos já gerados
//   briefingjs merge name=folder…  um .fig só, uma página por pasta/bundle
//
// A CLI é inicialização, diagnóstico e auditoria; o encaixe no
// motor é o plugin briefingjs() (builders/nitro.ts) quando o
// projeto opta por instalar o pacote.

import { spawnSync } from "node:child_process";
import {
  existsSync,
  readdirSync,
  readFileSync,
  writeFileSync,
  realpathSync,
  statSync,
} from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { acharNavegador } from "../../old/builder/src/browser.js";
import { buildProduction as buildNext } from "../builders/next.js";
import {
  buildFigmaArtifacts,
  buildProduction as buildNitro,
  captureDoctor,
} from "../builders/nitro.js";
import { buildProduction as buildVite } from "../builders/vite.js";
import { compareAll, type FigNodeMap } from "../compare/compare.js";
import { decodePng } from "../core/png.js";
import {
  assertScannedPaths,
  scanArtifacts,
  type ArtifactInput,
} from "../core/security.js";
import { collectAssets } from "../emit/assets.js";
import { decodeFigStrings } from "../emit/emit.js";
import { emitMergedFig } from "../emit/merged.js";
import {
  BriefingError,
  type BundleGraph,
  describeError,
  type Gabarito,
  type ProductionServer,
  type ResolvedSite,
  type ScreenshotPair,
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
  briefingjs merge name=folder…   um .fig só com uma página por lab/rota/stack
                                (bundle.json da pasta ou export/<nome>/);
                                --output file.fig (padrão briefingjs-merged.fig);
                                avisa ao passar de 3 páginas (plano gratuito)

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
  --paleta-jpg       também rasteriza palette.jpg (opt-in fora do
                     núcleo; padrão é não gerar)

Segurança: segredo ou asset sem procedência (sites[].assets[])
bloqueia a emissão em quarentena e o build sai 1; validate varre
o conjunto completo de artefatos e sai 1 com achado bloqueante.

O build normal do site nunca é substituído nem desviado: o artefato
do motor (.output/dist/pasta) sai intacto e o Figma é saída adicional.
Figma real: provado no lab html em 2026-12-26; esta emissão não
é reimportada automaticamente (gate figma-real em limitação).`;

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
  paletaJpg?: boolean;
  pages?: { name: string; folder: string }[];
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
      opcoes.rotas = valor()
        .split(",")
        .map((r) => r.trim())
        .filter(Boolean);
    else if (arg === "--temas")
      opcoes.temas = valor()
        .split(",")
        .map((r) => r.trim())
        .filter(Boolean);
    else if (arg === "--idiomas")
      opcoes.idiomas = valor()
        .split(",")
        .map((r) => r.trim())
        .filter(Boolean);
    else if (arg === "--estados")
      opcoes.estados = valor()
        .split(",")
        .map((r) => r.trim())
        .filter(Boolean);
    else if (arg === "--max-telas") {
      const numero = Number(valor());
      if (!Number.isInteger(numero) || numero <= 0)
        throw new BriefingError(
          "USAGE",
          "--max-telas precisa ser inteiro positivo",
        );
      opcoes.maxTelas = numero;
    } else if (arg === "--output") opcoes.output = valor();
    else if (arg === "--paleta-jpg") opcoes.paletaJpg = true;
    else if (!arg.startsWith("-") && arg.includes("=")) {
      const [name, ...folderParts] = arg.split("=");
      (opcoes.pages ??= []).push({
        name: name ?? "",
        folder: folderParts.join("="),
      });
    } else if (!arg.startsWith("-")) opcoes.pasta = arg;
    else
      throw new BriefingError("USAGE", `opção desconhecida: ${arg}`, {
        hint: AJUDA,
      });
  }
  return { comando, opcoes };
}

function sitesDaPasta(
  pasta: string,
  opcoes: Opcoes,
  descobrir: boolean,
): ResolvedSite[] {
  const raiz = resolve(pasta);
  if (!existsSync(raiz)) {
    throw new BriefingError("IO_ERROR", `pasta não existe: ${raiz}`);
  }
  const config = descobrir ? loadOrDiscoverInfo(raiz).config : loadConfig(raiz);
  if (!config) {
    throw new BriefingError("CONFIG_INVALID", `sem ${CONFIG_FILE} em ${raiz}`, {
      hint: "rode briefingjs init (ou build, que descobre e grava na primeira rodada)",
    });
  }
  let sites = resolveSites(raiz, config);
  if (opcoes.site) {
    sites = sites.filter((s) => s.name === opcoes.site);
    if (sites.length === 0)
      throw new BriefingError(
        "USAGE",
        `site "${opcoes.site}" não está no ${CONFIG_FILE}`,
      );
  }
  for (const site of sites) {
    if (opcoes.rotas) site.routes = opcoes.rotas;
    if (opcoes.output) site.outputDir = resolve(raiz, opcoes.output);
    if (opcoes.paletaJpg) site.paletteJpg = true;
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
            sitemap: atual.sitemapRoutes,
            renderedCrawl: atual.renderedCrawl,
          },
          stability: atual.stability,
          animation: atual.animation,
          animationSampleMs: atual.animationSampleMs,
          resources: { strict: atual.resourcesStrict },
          inventory: atual.inventory,
          outputFigma: atual.outputFigma,
          devReload: atual.devReload,
          interactionGraph: atual.interactionGraph,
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
        {
          hint: `declare sites[].builder no ${CONFIG_FILE} (nitro, vite, next, nuxt, astro, sveltekit, angular, html)`,
        },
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
        `[briefingjs] artefato do motor servido intacto: ${servidor.artifact} em ${servidor.url}` +
          " (servidor temporário de captura: sobe, captura tela a tela e desce sozinho no fim)",
      );
      const resultado = await buildFigmaArtifacts(site, servidor, {
        onProgress: (message) => console.log(`[briefingjs] ${message}`),
      });
      const captura = resultado.captura;
      console.log(
        `[briefingjs] captura: ${captura.screens} telas — rotas ${captura.routes.join(", ")}` +
          (captura.themes.length ? `; temas ${captura.themes.join("/")}` : "") +
          (captura.locales.length
            ? `; idiomas ${captura.locales.join("/")}`
            : "") +
          (captura.states.length
            ? `; estados ${captura.states.join(", ")}`
            : ""),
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
        for (const finding of report.findings
          .filter((f) => f.severity === "fail")
          .slice(0, 20)) {
          console.error(
            `  [fail] ${finding.comparator}: ${finding.message}`,
          );
        }
      } else {
        console.log("[briefingjs] comparador: sem divergência de erro");
      }
      console.log(
        "[briefingjs] Figma real: provado no lab html em 2026-12-26 " +
          "(https://www.figma.com/design/STRtMQtaskvWPmCr0Ul3Km/briefingjs-lab-html); " +
          "esta emissão não foi reimportada nesta rodada",
      );
    } finally {
      await servidor.close();
    }
  }
  return falhou ? 1 : 0;
}

async function runMerge(options: Opcoes): Promise<number> {
  const pages = options.pages ?? [];
  if (pages.length < 2)
    throw new BriefingError(
      "USAGE",
      "merge precisa de pelo menos duas páginas name=folder",
      {
        hint: "ex.: briefingjs merge lab-html=labs/html lab-tanstack=labs/tanstack --output briefingjs-merged.fig",
      },
    );
  const bundles = pages.map(({ name, folder }) => {
    const candidates = [
      join(folder, "bundle.json"),
      join(folder, "export", name, "bundle.json"),
      join(folder, "..", "..", "export", name.replace(/^lab-/, ""), "bundle.json"),
      folder,
    ];
    const bundlePath = candidates.find(
      (c) => existsSync(c) && statSync(c).isFile(),
    );
    if (!bundlePath)
      throw new BriefingError(
        "ARTIFACT_MISSING",
        `bundle.json não encontrado pra página "${name}" em ${folder}`,
        { hint: "rode briefingjs build na pasta antes do merge" },
      );
    return {
      name,
      bundle: JSON.parse(readFileSync(bundlePath, "utf8")) as unknown,
    };
  });
  const outputPath = resolve(options.output ?? "briefingjs-merged.fig");
  const { bytes, report } = await emitMergedFig(bundles, {
    fileName:
      outputPath
        .split("/")
        .pop()
        ?.replace(/\.fig$/, "") ?? "briefingjs-merged",
  });
  writeFileSync(outputPath, bytes);
  for (const warning of report.warnings)
    console.error(`[briefingjs] aviso: ${warning}`);
  console.log(
    `[briefingjs] .fig unido em ${outputPath}: ${report.pages.length} páginas ` +
      `(${report.pages.map((p) => `${p.name}: ${p.frames} frames, ${p.components} componentes`).join("; ")}); ` +
      `coleções ${report.collections.map((c) => `${c.name} (${c.variables} variáveis, ${c.modes.join("/")})`).join(", ") || "nenhuma"}`,
  );
  if (report.failures.length) {
    for (const failure of report.failures)
      console.error(
        `[briefingjs] conferência página a página reprovou: ${failure}`,
      );
    return 1;
  }
  console.log(
    "[briefingjs] conferência página a página: sem divergência de erro",
  );
  console.log(
    "[briefingjs] Figma real: arquivo unido ainda não importado nesta rodada",
  );
  return 0;
}

async function comandoValidate(opcoes: Opcoes): Promise<number> {
  const sites = sitesDaPasta(opcoes.pasta, opcoes, false);
  let falhou = false;
  for (const site of sites) {
    const gabaritoPath = join(site.outputDir, "gabarito.json");
    const graphPath = existsSync(join(site.outputDir, "bundle-graph.json"))
      ? join(site.outputDir, "bundle-graph.json")
      : join(site.outputDir, "bundle-grafo.json");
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
    const bundlePath = join(site.outputDir, "bundle.json");
    const bundle = existsSync(bundlePath)
      ? (JSON.parse(readFileSync(bundlePath, "utf8")) as unknown)
      : graph;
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
    // Prova e mapa lidos do artefato emitido — nunca regenerados.
    const provaPath = join(site.outputDir, "prova.txt");
    const provaTxt = existsSync(provaPath)
      ? readFileSync(provaPath, "utf8")
      : null;
    const mapaPath = join(site.outputDir, "fig-node-map.json");
    const figNodeMap = existsSync(mapaPath)
      ? (JSON.parse(readFileSync(mapaPath, "utf8")) as FigNodeMap)
      : null;
    // Renders externos declarados (screenshotRenders) pro diff.
    const externos: ScreenshotPair[] = [];
    for (const declaracao of site.screenshotRenders ?? []) {
      const lerPng = (caminho: string) => {
        const absoluto = resolve(site.projectRoot, caminho);
        if (!existsSync(absoluto))
          throw new BriefingError(
            "ARTIFACT_MISSING",
            `render externo de screenshot não encontrado: ${absoluto}`,
          );
        const png = new Uint8Array(readFileSync(absoluto));
        const decodificado = decodePng(png);
        return { png, width: decodificado.width, height: decodificado.height };
      };
      const esperado = lerPng(declaracao.expected);
      const obtido = lerPng(declaracao.obtained);
      const rota = declaracao.route ?? "/";
      const breakpoint = declaracao.breakpoint ?? "wide";
      const nodes = graph.entities
        .filter((e) => e.kind === "no" && e.route === rota && e.rect)
        .map((e) => ({
          id: e.id,
          name: e.name,
          rect: e.rect as NonNullable<typeof e.rect>,
        }));
      externos.push({
        label: declaracao.label ?? "render externo declarado (site × export)",
        expected: {
          route: rota,
          breakpoint,
          ...(declaracao.section ? { section: declaracao.section } : {}),
          width: esperado.width,
          height: esperado.height,
          png: esperado.png,
          origin: "external",
          nodes,
        },
        obtained: {
          route: rota,
          breakpoint,
          ...(declaracao.section ? { section: declaracao.section } : {}),
          width: obtido.width,
          height: obtido.height,
          png: obtido.png,
          origin: "external",
          nodes,
        },
      });
    }
    const report = await compareAll(gabarito, graph, figBytes, {
      provaTxt,
      figNodeMap,
      ...(externos.length ? { screenshots: externos } : {}),
    });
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
    // Varredura do conjunto completo já emitido (manifesto, bundle,
    // gabarito, compare-report, paleta, screenshots, .fig
    // decodificado): achado bloqueante sai 1 mesmo com comparador ok.
    const artefatos: ArtifactInput[] = [];
    const andar = (pasta: string): void => {
      for (const entrada of readdirSync(pasta, { withFileTypes: true })) {
        const caminho = join(pasta, entrada.name);
        if (entrada.isDirectory()) andar(caminho);
        else if (entrada.isFile() && statSync(caminho).isFile()) {
          const rel = relative(site.outputDir, caminho).replace(/\\/g, "/");
          artefatos.push({ path: rel, content: readFileSync(caminho) });
        }
      }
    };
    andar(site.outputDir);
    if (figBytes && figNome) {
      const entradaFig = artefatos.find((a) => a.path === figNome);
      if (entradaFig)
        entradaFig.decodedTexts = await decodeFigStrings(figBytes).catch(
          () => [] as string[],
        );
    }
    const svgPaleta = artefatos.find((a) => a.path === "paleta/palette.svg");
    const jpgPaleta = artefatos.find((a) => a.path === "paleta/palette.jpg");
    if (jpgPaleta && svgPaleta)
      jpgPaleta.sourceText = new TextDecoder().decode(
        svgPaleta.content as Uint8Array,
      );
    const assets = collectAssets(bundle, graph, {
      declarations: site.assets ?? [],
      siteRoot: site.root,
    });
    const security = scanArtifacts(artefatos, assets);
    assertScannedPaths(
      security,
      artefatos.map((a) => a.path),
    );
    console.log(
      `[briefingjs] ${site.name}: segurança ${security.ok ? "ok" : "BLOQUEANTE"} — ` +
        `${security.scannedPaths.length} artefatos varridos, ` +
        `${security.blocking} bloqueante(s), ${security.warnings} aviso(s)`,
    );
    for (const achado of security.findings.slice(0, 20))
      console.log(`  [${achado.severity}] ${achado.kind}: ${achado.message}`);
    console.log(
      "[briefingjs] Figma real: provado no lab html em 2026-12-26; " +
        "esta emissão não foi reimportada nesta rodada",
    );
    if (!report.ok || !security.ok) falhou = true;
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
    for (const limitacao of deteccao.limitations)
      console.log(`    limitação: ${limitacao}`);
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
  linha(
    nodeMaior >= 18,
    `node ${process.versions.node}${nodeMaior >= 18 ? "" : " (precisa >= 18)"}`,
  );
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
      linha(
        false,
        `playwright instalado, chromium ausente (${executavel}) — rode: playwright install chromium`,
      );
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
    linha(
      false,
      "nenhum navegador pra captura renderizada — gabarito exige navegador",
    );
    essencialFaltando = true;
  }

  // Doctor lança os drivers: versão do navegador, revisão do
  // Playwright e cache — caminho existir não prova que abre.
  const drivers = await captureDoctor();
  if (drivers.playwright.ok) {
    linha(
      true,
      `playwright lançado: chromium ${drivers.playwright.browserVersion} ` +
        `(revisão ${drivers.playwright.revision ?? "?"}, cache ${drivers.playwright.cacheDir}: ` +
        `${drivers.playwright.cacheEntries.join(", ") || "vazio"})`,
    );
    navegadorOk = true;
  } else if (drivers.playwright.limitation) {
    linha(null, `playwright: ${drivers.playwright.limitation}`);
  }
  if (drivers.cdp.ok) {
    linha(true, `CDP lançado: ${drivers.cdp.version} (${drivers.cdp.binary})`);
    navegadorOk = true;
  } else if (drivers.cdp.limitation) {
    linha(null, `CDP: ${drivers.cdp.limitation}`);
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
    case "merge":
      return runMerge(opcoes);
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
    return (
      realpathSync(resolve(entrada)) ===
      realpathSync(fileURLToPath(import.meta.url))
    );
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
