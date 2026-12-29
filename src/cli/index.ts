#!/usr/bin/env node
// CLI global do briefingjs — instalada uma vez na máquina, roda em
// qualquer projeto sem entrar no package.json dele (issue #4 §13).
//
//   briefingjs init [pasta]      descobre o motor e grava briefingjs.json
//   briefingjs doctor [pasta]    diagnóstico: node, bun, navegador, builder, config
//   briefingjs build [pasta]     build normal do site (intacto) + Figma junto,
//                                na mesma rodada, sobre o artefato de produção
//   briefingjs validate [pasta]  comparador sobre os artifacts já gerados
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
  realpathSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildProduction as buildNext } from "../builders/next.js";
import {
  buildFigmaArtifacts,
  buildProduction as buildNitro,
  captureDoctor,
} from "../builders/nitro.js";
import { buildProduction as buildVite } from "../builders/vite.js";
import { findBrowser } from "../capture/browser.js";
import { compareAll, type FigNodeMap } from "../compare/compare.js";
import {
  BriefingError,
  type BundleGraph,
  describeError,
  type ProductionServer,
  type Reference,
  type ResolvedSite,
  type ScreenshotPair,
} from "../core/contracts.js";
import { decodePng } from "../core/png.js";
import {
  type ArtifactInput,
  assertScannedPaths,
  scanArtifacts,
} from "../core/security.js";
import {
  CONFIG_FILE,
  captureDoSite,
  detectSite,
  loadConfig,
  loadOrDiscoverInfo,
  resolveCapture,
  resolveSites,
} from "../detect/detect.js";
import { detectRegistries } from "../detect/registries.js";
import { collectAssets } from "../emit/assets.js";
import { decodeFigStrings } from "../emit/emit.js";
import { emitMergedFig } from "../emit/merged.js";
import type {
  IntentionalGeometryDelta,
  PageBreakpoint,
} from "../vtypes/components-first.js";
import { isJsonObject, parseJsonValue } from "../vtypes/index.js";

const AJUDA = `briefingjs — extensão dos sistemas de build: builda o site e, junto, o Figma

Uso:
  briefingjs init [folder]       descobre builder/sites e grava ${CONFIG_FILE}
  briefingjs doctor [folder]     diagnóstico legível (exit != 0 se algo essencial falta)
  briefingjs build [folder]      build normal intacto + artifacts Figma na mesma rodada
  briefingjs validate [folder]   comparador com reference sobre artifacts existentes
  briefingjs merge name=folder…   um .fig só com uma página por lab/route/stack
                                (bundle.json da folder ou export/<name>/);
                                --output file.fig (padrão briefingjs-merged.fig);
                                avisa ao passar de 3 páginas (plano gratuito)

Opções de build:
  --site name        só esse site (monorepo)
  --sem-build        pula o build normal e captureMode do artefato existing
  --routes /,/sobre   routes a capturar (override; sem isso descobre do
                     motor — prerender/manifesto/TanStack — e do crawl
                     de links internos do HTML servido)
  --themes light,dark   themes a capturar (override da detecção/config)
  --languages pt-BR,en     languages a capturar (override da detecção/config)
  --states menu,modal   só esses states declareds no briefingjs.json
  --max-screens N      teto route×breakpoint×themeName×language×state
  --output folder     folder de saída Figma (override da config)
  --palette-jpg       também rasteriza palette.jpg (opt-in fora do
                     núcleo; padrão é não gerar)

Segurança: segredo ou asset sem procedência (sites[].assets[])
bloqueia a emissão em quarantine e o build sai 1; validate varre
o conjunto completo de artifacts e sai 1 com achado bloqueante.

O build normal do site nunca é substituído nem desviado: o artefato
do motor (.output/dist/folder) sai intacto e o Figma é saída adicional.
Figma real: provado no lab html em 2026-12-26; esta emissão não
é reimportada automaticamente (gate figma-real em limitação).`;

interface Opcoes {
  folder: string;
  site?: string;
  semBuild: boolean;
  routes?: string[];
  themes?: string[];
  languages?: string[];
  states?: string[];
  maxTelas?: number;
  output?: string;
  paletteJpg?: boolean;
  pages?: { name: string; folder: string }[];
}

function parseArgs(args: string[]): { comando: string; options: Opcoes } {
  const [comando = "--ajuda", ...resto] = args;
  const options: Opcoes = { folder: ".", semBuild: false };
  for (let i = 0; i < resto.length; i++) {
    const arg = resto[i] ?? "";
    const value = (): string => {
      const v = resto[++i];
      if (v === undefined)
        throw new BriefingError("USAGE", `opção ${arg} sem value`);
      return v;
    };
    if (arg === "--site") options.site = value();
    else if (arg === "--sem-build") options.semBuild = true;
    else if (arg === "--routes")
      options.routes = value()
        .split(",")
        .map((r) => r.trim())
        .filter(Boolean);
    else if (arg === "--themes")
      options.themes = value()
        .split(",")
        .map((r) => r.trim())
        .filter(Boolean);
    else if (arg === "--languages")
      options.languages = value()
        .split(",")
        .map((r) => r.trim())
        .filter(Boolean);
    else if (arg === "--states")
      options.states = value()
        .split(",")
        .map((r) => r.trim())
        .filter(Boolean);
    else if (arg === "--max-screens") {
      const numero = Number(value());
      if (!Number.isInteger(numero) || numero <= 0)
        throw new BriefingError(
          "USAGE",
          "--max-screens precisa ser inteiro positivo",
        );
      options.maxTelas = numero;
    } else if (arg === "--output") options.output = value();
    else if (arg === "--palette-jpg") options.paletteJpg = true;
    else if (!arg.startsWith("-") && arg.includes("=")) {
      const [name, ...folderParts] = arg.split("=");
      options.pages ??= [];
      options.pages.push({
        name: name ?? "",
        folder: folderParts.join("="),
      });
    } else if (!arg.startsWith("-")) options.folder = arg;
    else
      throw new BriefingError("USAGE", `opção desconhecida: ${arg}`, {
        hint: AJUDA,
      });
  }
  return { comando, options };
}

function sitesDaPasta(
  folder: string,
  options: Opcoes,
  descobrir: boolean,
): ResolvedSite[] {
  const root = resolve(folder);
  if (!existsSync(root)) {
    throw new BriefingError("IO_ERROR", `folder não existe: ${root}`);
  }
  const config = descobrir ? loadOrDiscoverInfo(root).config : loadConfig(root);
  if (!config) {
    throw new BriefingError("CONFIG_INVALID", `sem ${CONFIG_FILE} em ${root}`, {
      hint: "rode briefingjs init (ou build, que descobre e grava na primeira rodada)",
    });
  }
  let sites = resolveSites(root, config);
  if (options.site) {
    sites = sites.filter((s) => s.name === options.site);
    if (sites.length === 0)
      throw new BriefingError(
        "USAGE",
        `site "${options.site}" não está no ${CONFIG_FILE}`,
      );
  }
  for (const site of sites) {
    if (options.routes) site.routes = options.routes;
    if (options.output) site.outputDir = resolve(root, options.output);
    if (options.paletteJpg) site.paletteJpg = true;
    if (
      options.themes ||
      options.languages ||
      options.states ||
      options.maxTelas
    ) {
      const atual = captureDoSite(site);
      const capture = resolveCapture(site.root, {
        capture: {
          themes: options.themes ?? atual.themes,
          locales: options.languages ?? atual.locales,
          states: options.states
            ? atual.states.filter((e) => options.states?.includes(e.name))
            : atual.states,
          ...(options.maxTelas ? { maxScreens: options.maxTelas } : {}),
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
      if (options.states) {
        const faltando = options.states.filter(
          (name) => !atual.states.some((e) => e.name === name),
        );
        if (faltando.length > 0)
          throw new BriefingError(
            "USAGE",
            `state(s) não declared(s) no ${CONFIG_FILE} do site ${site.name}: ${faltando.join(", ")}`,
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
  const options = { skipBuild: semBuild };
  switch (site.builder) {
    case "nitro":
    case "nuxt":
      return buildNitro(site, options);
    case "vite":
    case "html":
      return buildVite(site, options);
    case "next":
      return buildNext(site, options);
    case "astro":
    case "sveltekit":
    case "angular": {
      const servidor = await buildNitro(site, options);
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

async function comandoBuild(options: Opcoes): Promise<number> {
  const sites = sitesDaPasta(options.folder, options, true);
  let falhou = false;
  for (const site of sites) {
    console.log(
      `[briefingjs] ${site.name} (${site.builder}): build normal + Figma junto`,
    );
    const servidor = await buildDoSite(site, options.semBuild);
    try {
      console.log(
        `[briefingjs] artefato do motor servido intacto: ${servidor.artifact} em ${servidor.url}` +
          " (servidor temporário de captureMode: sobe, captureMode screen a screen e desce sozinho no fim)",
      );
      const resultado = await buildFigmaArtifacts(site, servidor, {
        onProgress: (message) => console.log(`[briefingjs] ${message}`),
      });
      const captureMode = resultado.captureMode;
      console.log(
        `[briefingjs] captureMode: ${captureMode.screens} screens — routes ${captureMode.routes.join(", ")}` +
          (captureMode.themes.length
            ? `; themes ${captureMode.themes.join("/")}`
            : "") +
          (captureMode.locales.length
            ? `; languages ${captureMode.locales.join("/")}`
            : "") +
          (captureMode.states.length
            ? `; states ${captureMode.states.join(", ")}`
            : ""),
      );
      const contagens = resultado.graph.manifest.counts;
      console.log(
        `[briefingjs] Figma em ${resultado.outDir}: ` +
          `${contagens.screen} screens, ${contagens.no} nós, ${contagens.component} components, ` +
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
          console.error(`  [fail] ${finding.comparator}: ${finding.message}`);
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
      join(
        folder,
        "..",
        "..",
        "export",
        name.replace(/^lab-/, ""),
        "bundle.json",
      ),
      folder,
    ];
    const bundlePath = candidates.find(
      (c) => existsSync(c) && statSync(c).isFile(),
    );
    if (!bundlePath)
      throw new BriefingError(
        "ARTIFACT_MISSING",
        `bundle.json não encontrado pra página "${name}" em ${folder}`,
        { hint: "rode briefingjs build na folder antes do merge" },
      );
    return {
      name,
      bundle: parseJsonValue(readFileSync(bundlePath, "utf8")),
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
  // O .fig unido sai pra mão de designer/cliente igual ao da
  // emissão normal: varre (mensagem + entradas decodificadas)
  // antes de escrever; bloqueante não grava arquivo nenhum.
  const security = scanArtifacts([
    {
      path: outputPath.split("/").pop() ?? "briefingjs-merged.fig",
      content: bytes,
      decodedTexts: await decodeFigStrings(bytes),
    },
  ]);
  if (!security.ok) {
    for (const achado of security.findings.slice(0, 20))
      console.error(`  [${achado.severity}] ${achado.kind}: ${achado.message}`);
    console.error(
      `[briefingjs] merge bloqueado pela varredura de segredo: ${security.blocking} bloqueante(s); ${outputPath} não foi escrito`,
    );
    return 1;
  }
  writeFileSync(outputPath, bytes);
  for (const warning of report.warnings)
    console.error(`[briefingjs] aviso: ${warning}`);
  console.log(
    `[briefingjs] .fig unido em ${outputPath}: ${report.pages.length} páginas ` +
      `(${report.pages.map((p) => `${p.name}: ${p.frames} frames, ${p.components} components`).join("; ")}); ` +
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
    "[briefingjs] Figma real: file unido ainda não importado nesta rodada",
  );
  return 0;
}

async function comandoValidate(options: Opcoes): Promise<number> {
  const sites = sitesDaPasta(options.folder, options, false);
  let falhou = false;
  for (const site of sites) {
    const gabaritoPath = join(site.outputDir, "reference.json");
    const graphPath = existsSync(join(site.outputDir, "bundle-graph.json"))
      ? join(site.outputDir, "bundle-graph.json")
      : join(site.outputDir, "bundle-graph.json");
    for (const path of [gabaritoPath, graphPath]) {
      if (!existsSync(path)) {
        throw new BriefingError(
          "ARTIFACT_MISSING",
          `artefato não encontrado: ${path}`,
          { hint: "rode briefingjs build antes de validate" },
        );
      }
    }
    const reference = JSON.parse(
      readFileSync(gabaritoPath, "utf8"),
    ) as Reference;
    const graph = JSON.parse(readFileSync(graphPath, "utf8")) as BundleGraph;
    const bundlePath = join(site.outputDir, "bundle.json");
    const bundle = existsSync(bundlePath)
      ? parseJsonValue(readFileSync(bundlePath, "utf8"))
      : graph;
    const figNome = readdirSync(site.outputDir).find((name) =>
      name.endsWith(".fig"),
    );
    const figBytes = figNome
      ? readFileSync(join(site.outputDir, figNome))
      : undefined;
    if (!figBytes) {
      console.log(
        `[briefingjs] ${site.name}: sem .fig em ${site.outputDir} — layer .fig não comparada`,
      );
    }
    // Prova e mapa lidos do artefato emitido — nunca regenerados.
    const proofPath = join(site.outputDir, "proof.txt");
    const provaTxt = existsSync(proofPath)
      ? readFileSync(proofPath, "utf8")
      : null;
    // Abas substituidas: campo tipado do manifesto, validado na
    // leitura. Manifesto antigo sem o campo = nenhuma nomeada,
    // nunca regex sobre o texto das limitacoes.
    const manifestPath = join(site.outputDir, "briefingjs-manifest.json");
    const manifestRaw: unknown = existsSync(manifestPath)
      ? JSON.parse(readFileSync(manifestPath, "utf8"))
      : null;
    const substitutedPanels =
      manifestRaw !== null &&
      typeof manifestRaw === "object" &&
      "substitutedPanels" in manifestRaw &&
      Array.isArray(manifestRaw.substitutedPanels)
        ? manifestRaw.substitutedPanels.filter(
            (tab): tab is string => typeof tab === "string",
          )
        : [];
    // Deltas intencionais: campo tipado do manifesto, validado
    // campo a campo na leitura. Entrada invalida cai fora e o
    // comparador cobra o reference puro (reprova), nunca passe
    // livre por manifesto adulterado/velho.
    const intentionalDeltas: IntentionalGeometryDelta[] =
      manifestRaw !== null &&
      typeof manifestRaw === "object" &&
      "intentionalDeltas" in manifestRaw &&
      Array.isArray(manifestRaw.intentionalDeltas)
        ? manifestRaw.intentionalDeltas.flatMap(
            (entry): IntentionalGeometryDelta[] => {
              if (!isJsonObject(entry)) return [];
              const record = entry;
              const breakpoint = record.breakpoint;
              if (
                typeof record.componentName !== "string" ||
                record.componentName === "" ||
                (breakpoint !== "mobile" &&
                  breakpoint !== "tablet" &&
                  breakpoint !== "pc") ||
                typeof record.deltaPx !== "number" ||
                !Number.isFinite(record.deltaPx) ||
                record.deltaPx <= 0
              )
                return [];
              if (record.kind === "uniform-variant-height")
                return [
                  {
                    kind: "uniform-variant-height",
                    componentName: record.componentName,
                    breakpoint: breakpoint as PageBreakpoint,
                    deltaPx: record.deltaPx,
                  },
                ];
              if (
                record.kind === "composed-state" &&
                typeof record.stateName === "string" &&
                record.stateName !== "" &&
                typeof record.yDeltaPx === "number" &&
                Number.isFinite(record.yDeltaPx)
              )
                return [
                  {
                    kind: "composed-state",
                    componentName: record.componentName,
                    ...(typeof record.barComponentName === "string" &&
                    record.barComponentName !== ""
                      ? { barComponentName: record.barComponentName }
                      : {}),
                    stateName: record.stateName,
                    breakpoint: breakpoint as PageBreakpoint,
                    deltaPx: record.deltaPx,
                    yDeltaPx: record.yDeltaPx,
                  },
                ];
              return [];
            },
          )
        : [];
    const mapaPath = join(site.outputDir, "fig-node-map.json");
    const figNodeMap = existsSync(mapaPath)
      ? (JSON.parse(readFileSync(mapaPath, "utf8")) as FigNodeMap)
      : null;
    // Renders externos declareds (screenshotRenders) pro diff.
    const externos: ScreenshotPair[] = [];
    for (const declaracao of site.screenshotRenders ?? []) {
      const lerPng = (path: string) => {
        const absoluto = resolve(site.projectRoot, path);
        if (!existsSync(absoluto))
          throw new BriefingError(
            "ARTIFACT_MISSING",
            `render externo de screenshot não encontrado: ${absoluto}`,
          );
        const png = new Uint8Array(readFileSync(absoluto));
        const decodificado = decodePng(png);
        return { png, width: decodificado.width, height: decodificado.height };
      };
      const expected = lerPng(declaracao.expected);
      const obtido = lerPng(declaracao.obtained);
      const route = declaracao.route ?? "/";
      const breakpoint = declaracao.breakpoint ?? "wide";
      const nodes = graph.entities
        .filter((e) => e.kind === "no" && e.route === route && e.rect)
        .map((e) => ({
          id: e.id,
          name: e.name,
          rect: e.rect as NonNullable<typeof e.rect>,
        }));
      externos.push({
        label: declaracao.label ?? "render externo declared (site × export)",
        expected: {
          route: route,
          breakpoint,
          ...(declaracao.section ? { section: declaracao.section } : {}),
          width: expected.width,
          height: expected.height,
          png: expected.png,
          origin: "external",
          nodes,
        },
        obtained: {
          route: route,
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
    const report = await compareAll(reference, graph, figBytes, {
      provaTxt,
      figNodeMap,
      substitutedPanels,
      intentionalDeltas,
      ...(externos.length ? { screenshots: externos } : {}),
    });
    console.log(
      `[briefingjs] ${site.name}: comparador ${report.ok ? "ok" : "REPROVOU"} — ` +
        `${report.summary.failures} falhas, ${report.summary.limitations} limitações ` +
        `(${report.summary.nodesExpected} nós expecteds, ${report.summary.nodesObtained} obtidos)`,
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
    const artifacts: ArtifactInput[] = [];
    const walk = (folder: string): void => {
      for (const input of readdirSync(folder, { withFileTypes: true })) {
        const path = join(folder, input.name);
        if (input.isDirectory()) walk(path);
        else if (input.isFile() && statSync(path).isFile()) {
          const rel = relative(site.outputDir, path).replace(/\\/g, "/");
          artifacts.push({ path: rel, content: readFileSync(path) });
        }
      }
    };
    walk(site.outputDir);
    if (figBytes && figNome) {
      const entradaFig = artifacts.find((a) => a.path === figNome);
      if (entradaFig)
        entradaFig.decodedTexts = await decodeFigStrings(figBytes).catch(
          () => [] as string[],
        );
    }
    const paletteSvg = artifacts.find((a) => a.path === "palette/palette.svg");
    const paletteJpgFile = artifacts.find(
      (a) => a.path === "palette/palette.jpg",
    );
    if (paletteJpgFile && paletteSvg)
      paletteJpgFile.sourceText = new TextDecoder().decode(
        paletteSvg.content as Uint8Array,
      );
    const assets = collectAssets(bundle, graph, {
      declarations: site.assets ?? [],
      siteRoot: site.root,
    });
    const security = scanArtifacts(artifacts, assets);
    assertScannedPaths(
      security,
      artifacts.map((a) => a.path),
    );
    console.log(
      `[briefingjs] ${site.name}: segurança ${security.ok ? "ok" : "BLOQUEANTE"} — ` +
        `${security.scannedPaths.length} artifacts varridos, ` +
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

function comandoInit(options: Opcoes): number {
  const root = resolve(options.folder);
  const { config, created, path } = loadOrDiscoverInfo(root);
  console.log(
    created
      ? `[briefingjs] descoberto e gravado: ${path}`
      : `[briefingjs] config existing respeitada: ${path}`,
  );
  for (const site of resolveSites(root, config)) {
    const deteccao = detectSite(site.root);
    console.log(
      `  site ${site.name}: builder ${site.builder}` +
        (deteccao.evidence.length ? ` (${deteccao.evidence.join("; ")})` : "") +
        `, root ${site.root}, saída ${site.outputDir}`,
    );
    const registros = detectRegistries(site.root);
    console.log(
      `    framework ${registros.framework ?? "não detectado"}, builder(registro) ${registros.builder ?? "não detectado"}`,
    );
    for (const limitacao of deteccao.limitations)
      console.log(`    limitação: ${limitacao}`);
    for (const fonte of site.capture.axesSource)
      console.log(`    captureMode: ${fonte}`);
    console.log(
      "    captureMode: routes descobertas do motor + crawl de links internos (routes/--routes é override)",
    );
  }
  return 0;
}

async function comandoDoctor(options: Opcoes): Promise<number> {
  const root = resolve(options.folder);
  let essencialFaltando = false;
  const linha = (ok: boolean | null, text: string): void => {
    console.log(`  ${ok === null ? "!" : ok ? "✓" : "✗"} ${text}`);
  };
  console.log(`[briefingjs] doctor em ${root}`);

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
      : "bun não encontrado (build usa o packageManager do project; npm serve)",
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
  const sistema = findBrowser();
  if (sistema) {
    linha(true, `chromium/chrome do sistema via CDP (${sistema})`);
    navegadorOk = true;
  }
  if (!navegadorOk) {
    linha(
      false,
      "nenhum browser pra captureMode renderizada — reference exige browser",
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

  const deteccao = detectSite(root);
  const registros = detectRegistries(root);
  linha(
    registros.framework !== null,
    `framework detectado: ${registros.framework ?? "nenhum"} (registro src/frameworks)`,
  );
  linha(
    registros.builder !== null,
    `builder do registro: ${registros.builder ?? "nenhum"} (registro src/builders)`,
  );
  linha(
    deteccao.builder !== "unknown",
    deteccao.builder !== "unknown"
      ? `builder detectado: ${deteccao.builder} (${deteccao.evidence.join("; ")})`
      : "builder não detectado nesta folder (monorepo? rode init pra scan sites)",
  );

  try {
    const config = loadConfig(root);
    if (config) {
      linha(true, `${CONFIG_FILE} válido: ${config.sites.length} site(s)`);
      for (const site of resolveSites(root, config)) {
        linha(
          site.builder !== "unknown",
          `  site ${site.name}: ${site.builder}, root ${site.root}`,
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
  const { comando, options } = parseArgs(args);
  switch (comando) {
    case "init":
      return comandoInit(options);
    case "doctor":
      return comandoDoctor(options);
    case "build":
      return comandoBuild(options);
    case "validate":
      return comandoValidate(options);
    case "merge":
      return runMerge(options);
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
  const input = process.argv[1];
  if (input === undefined) return false;
  try {
    return (
      realpathSync(resolve(input)) ===
      realpathSync(fileURLToPath(import.meta.url))
    );
  } catch {
    return import.meta.url === pathToFileURL(resolve(input)).href;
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
