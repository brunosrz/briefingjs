// Encaixe Nitro/Vite + runner de produção + pipeline Figma.
//
// Requisito central: buildar o código JUNTO do Figma. O motor
// continua funcionando como sempre — o build normal do site
// acontece de fato e o artefato normal (.output/dist/pasta)
// sai intacto; o briefingjs roda junto, na mesma rodada, e o
// Figma é saída adicional. Nada aqui substitui, desvia ou
// escreve dentro do artefato do site (só o manifesto
// briefingjs.json ao lado dele, no mode plugin).
//
// Dois jeitos de rodar junto:
// 1. CLI global (primário): `briefingjs build` roda o build real
//    do projeto, sobe o artefato de produção, captura o gabarito
//    com navegador e emite Figma na pasta de saída.
// 2. Plugin `briefingjs()` no vite.config (opt-in, exige o pacote
//    resolvível no projeto): é plugin Vite e carrega um module
//    Nitro em `.nitro` — o Nitro descobre modules de plugins Vite
//    com `.nitro` e instala no setup (nitro src/build/vite/
//    plugin.ts: flattenPlugins(...).filter(p => p.nitro)). O hook
//    `compiled` roda depois do prerender e do bundle do servidor
//    (src/build/vite/prod.ts), com o .output pronto; é ali que o
//    Figma builda junto, sem tocar no que o Nitro emitiu. Erro do
//    briefingjs é isolado e declared no manifesto — nunca
//    derruba o build de produção, salvo failOnError explícito.

import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import {
  copyFileSync,
  createReadStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createServer, type Server } from "node:http";
import {
  basename,
  dirname,
  extname,
  join,
  normalize,
  resolve,
} from "node:path";
import { findBrowser } from "../capture/browser.js";
import { applyTreeImages, type RouteCapture } from "../capture/capture.js";
import type { compareAll } from "../compare/compare.js";
import {
  annotateConstantColors,
  applyComponents,
  detectComponents,
} from "../core/components.js";
import {
  type Breakpoint,
  BriefingError,
  type BuilderId,
  type BuildProductionOptions,
  type BundleGraph,
  describeError,
  type EmitResult,
  type ProductionServer,
  type Reference,
  type ResolvedSite,
  type ScreenshotPair,
} from "../core/contracts.js";
import { CSS_PROPERTIES } from "../core/css.js";
import { bundleToGraph, referenceFromBundle } from "../core/graph.js";
import { asJsonStreamValue } from "../core/json-stream.js";
import { annotateLibrary, recognizeLibrary } from "../core/library.js";
import type {
  CaptureBundle,
  CaptureNode,
  Screen,
  ThemeTokens,
} from "../core/model.js";
import { decodePng } from "../core/png.js";
import {
  detectProject,
  discoverRoutes as discoverSourceRoutes,
} from "../core/project.js";
import {
  BUILDER_LIMITATIONS,
  type CaptureConfigInput,
  type CaptureState,
  captureDoSite,
  detectBuilder,
  detectPackageManager,
  type LocaleAxis,
  loadConfig,
  normalizeLocaleAxis,
  type ResolvedCapture,
  readPackageJson,
  resolveCapture,
  resolveSites,
  type ThemeAxis,
} from "../detect/detect.js";
import { emitAll } from "../emit/emit.js";
import type { NitroState } from "../vtypes/builders.js";
import {
  type BrowserContextOptions,
  type CdpParams,
  type CdpResult,
  toJsonValue,
} from "../vtypes/index.js";
import {
  buildInteractionGraph,
  type CaptureEvent,
  canonicalizeUrl,
  captureHash,
  classifyCaptureEvents,
  describeCaptureEvent,
  type EngineInventory,
  type InteractionGraph,
  imageDivergence,
  inventoryEngine,
  parseSitemapRoutes,
  type ScreenSignature,
  screenSignature,
  signatureDivergence,
} from "./capture-extras.js";
import {
  type BuilderHandler,
  builderPlan,
  configFilesOf,
  configTextMatches,
  evidenceOf,
  hasDependency,
  scriptOf,
} from "./common.js";
import {
  countTreeNodes,
  polishAgainstGabarito,
  runStageOneParserBuild,
} from "./stages.js";

export {
  buildInteractionGraph,
  type CaptureEvent,
  canonicalizeCaptureValue,
  canonicalizeUrl,
  captureDoctor,
  captureHash,
  classifyCaptureEvents,
  type DriverDoctor,
  type EngineInventory,
  type InteractionGraph,
  imageDivergence,
  inventoryEngine,
  parseSitemapRoutes,
  type ScreenSignature,
  screenSignature,
  signatureDivergence,
} from "./capture-extras.js";

// ---------------------------------------------------------------------------
// Utilidades de processo/servidor (compartilhadas com vite.ts e next.ts)
// ---------------------------------------------------------------------------

export async function freePort(): Promise<number> {
  return new Promise((resolvePromise, reject) => {
    const servidor = createServer();
    servidor.once("error", reject);
    servidor.listen(0, "127.0.0.1", () => {
      const endereco = servidor.address();
      const porta =
        typeof endereco === "object" && endereco ? endereco.port : 0;
      servidor.close(() => resolvePromise(porta));
    });
  });
}

export async function waitForServer(
  url: string,
  timeoutMs: number,
  processo?: ChildProcess,
  output?: () => string,
): Promise<void> {
  const fim = Date.now() + timeoutMs;
  let ultimoErro: unknown = null;
  while (Date.now() < fim) {
    if (processo && processo.exitCode !== null) {
      throw new BriefingError(
        "SERVE_FAILED",
        `servidor do artefato saiu com código ${processo.exitCode} antes de responder em ${url}` +
          (output ? `\n${output().slice(-2000)}` : ""),
      );
    }
    try {
      const resposta = await fetch(url, { signal: AbortSignal.timeout(3000) });
      if (resposta.status < 500) return;
      ultimoErro = new Error(`HTTP ${resposta.status}`);
    } catch (erro) {
      ultimoErro = erro;
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new BriefingError(
    "SERVE_TIMEOUT",
    `artefato de produção não respondeu em ${url} em ${timeoutMs}ms: ${describeError(ultimoErro)}` +
      (output ? `\n${output().slice(-2000)}` : ""),
  );
}

const TIPOS: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml",
  ".pdf": "application/pdf",
};

/** Serve uma pasta estática (artefato ou site vanilla) sem tocar nela. */
export async function serveStaticDir(
  folder: string,
  options: { port?: number; spaFallback?: boolean } = {},
): Promise<{ url: string; close: () => Promise<void> }> {
  const root = resolve(folder);
  const porta = options.port ?? (await freePort());
  const url = `http://127.0.0.1:${porta}`;
  const servidor: Server = createServer((req, res) => {
    let path: string;
    try {
      path = normalize(
        decodeURIComponent(new URL(req.url ?? "/", url).pathname),
      );
    } catch {
      res.writeHead(400).end("url inválida");
      return;
    }
    let file = join(root, path === "/" ? "index.html" : path);
    if (!file.startsWith(root)) {
      res.writeHead(403).end("fora da folder servida");
      return;
    }
    if (existsSync(file) && statSync(file).isDirectory()) {
      file = join(file, "index.html");
    }
    if (!existsSync(file)) {
      // Rota limpa (/sobre -> sobre.html ou sobre/index.html) e,
      // pra SPA, fallback pro index — igual host estático comum.
      const limpa = [`${file}.html`, join(file, "index.html")].find((c) =>
        existsSync(c),
      );
      if (limpa) file = limpa;
      else if (options.spaFallback && existsSync(join(root, "index.html"))) {
        file = join(root, "index.html");
      } else {
        res.writeHead(404).end("não encontrado");
        return;
      }
    }
    res.writeHead(200, {
      "content-type":
        TIPOS[extname(file).toLowerCase()] ?? "application/octet-stream",
    });
    if (req.method === "HEAD") {
      res.end();
      return;
    }
    createReadStream(file).pipe(res);
  });
  await new Promise<void>((resolvePromise, reject) => {
    servidor.once("error", reject);
    servidor.listen(porta, "127.0.0.1", resolvePromise);
  });
  return {
    url,
    close: () =>
      new Promise((resolvePromise) => {
        servidor.closeAllConnections?.();
        servidor.close(() => resolvePromise());
      }),
  };
}

function matar(processo: ChildProcess): void {
  if (!processo.pid) return;
  try {
    process.kill(-processo.pid, "SIGTERM");
  } catch {
    processo.kill("SIGTERM");
  }
}

/** Sobe um comando servidor (entry do Nitro, next start, override). */
export async function spawnServer(
  comando: string,
  args: string[],
  options: {
    cwd: string;
    port: number;
    timeoutMs: number;
    shell?: boolean;
    onOutput?: (linha: string) => void;
  },
): Promise<{ url: string; close: () => Promise<void> }> {
  const url = `http://127.0.0.1:${options.port}`;
  const processo = spawn(comando, args, {
    cwd: options.cwd,
    env: {
      ...process.env,
      PORT: String(options.port),
      HOST: "127.0.0.1",
      NITRO_PORT: String(options.port),
      NITRO_HOST: "127.0.0.1",
      NODE_ENV: "production",
    },
    stdio: ["ignore", "pipe", "pipe"],
    detached: true,
    ...(options.shell ? { shell: true } : {}),
  });
  let output = "";
  const coletar = (data: Buffer): void => {
    const text = data.toString();
    output += text;
    options.onOutput?.(text);
  };
  processo.stdout?.on("data", coletar);
  processo.stderr?.on("data", coletar);
  try {
    await waitForServer(url, options.timeoutMs, processo, () => output);
  } catch (erro) {
    matar(processo);
    throw erro;
  }
  return {
    url,
    close: async () => {
      matar(processo);
      await new Promise((r) => setTimeout(r, 200));
    },
  };
}

let bunDisponivel: boolean | null = null;
function temBun(): boolean {
  if (bunDisponivel === null) {
    bunDisponivel =
      spawnSync("bun", ["--version"], { stdio: "ignore" }).status === 0;
  }
  return bunDisponivel;
}

/** Comando de build do site: override da config ou `<pm> run build`. */
export function buildCommandFor(site: ResolvedSite): string | null {
  if (site.buildCommand) return site.buildCommand;
  const pkg = readPackageJson(site.root);
  if (!pkg?.scripts?.build) return null;
  const pm =
    detectPackageManager(site.root) ??
    detectPackageManager(site.projectRoot) ??
    (temBun() ? "bun" : "npm");
  return `${pm} run build`;
}

/** Roda o build real do projeto, herdando a saída. Falha = BUILD_FAILED. */
export async function runBuild(
  site: ResolvedSite,
  comando: string,
  onOutput?: (linha: string) => void,
): Promise<void> {
  const codigo = await new Promise<number | null>((resolvePromise, reject) => {
    const processo = spawn(comando, {
      cwd: site.root,
      env: { ...process.env, NODE_ENV: "production" },
      shell: true,
      stdio: onOutput ? ["ignore", "pipe", "pipe"] : "inherit",
    });
    if (onOutput) {
      processo.stdout?.on("data", (d: Buffer) => onOutput(d.toString()));
      processo.stderr?.on("data", (d: Buffer) => onOutput(d.toString()));
    }
    processo.once("error", reject);
    processo.once("close", resolvePromise);
  }).catch((erro: unknown) => {
    throw new BriefingError(
      "BUILD_FAILED",
      `não consegui rodar "${comando}": ${describeError(erro)}`,
    );
  });
  if (codigo !== 0) {
    throw new BriefingError(
      "BUILD_FAILED",
      `build do site falhou: "${comando}" saiu com código ${codigo} em ${site.root}`,
      { hint: "o build normal é do motor; corrija o site e rode de novo" },
    );
  }
}

// ---------------------------------------------------------------------------
// Servir o artefato de produção (o que o build normal emitiu, intacto)
// ---------------------------------------------------------------------------

function primeiroExistente(caminhos: string[]): string | null {
  return caminhos.find((c) => existsSync(c)) ?? null;
}

/**
 * Sobe o artefato de produção já buildado, conforme o builder:
 * nitro -> node .output/server/index.mjs (ou .output/public
 * estático); vite -> dist/ estático com fallback SPA; next ->
 * next start (ou out/ estático); html -> a própria pasta;
 * nuxt/astro/sveltekit/angular -> .output/dist quando existirem,
 * senão limitação declared em erro legível. Override manual
 * (startCommand/outputDir na config) sempre ganha.
 */
export async function serveProduction(
  site: ResolvedSite,
  options: BuildProductionOptions = {},
): Promise<ProductionServer> {
  const timeoutMs = options.timeoutMs ?? 60_000;
  const porta = options.port ?? (await freePort());
  const limitations: string[] = [];

  if (site.startCommand) {
    const servidor = await spawnServer(site.startCommand, [], {
      cwd: site.root,
      port: porta,
      timeoutMs,
      shell: true,
      ...(options.onOutput ? { onOutput: options.onOutput } : {}),
    });
    return {
      ...servidor,
      builder: site.builder,
      artifact: `startCommand: ${site.startCommand}`,
      limitations,
    };
  }

  const artifactRoot = site.artifactDir
    ? resolve(site.root, site.artifactDir)
    : site.root;
  const entryServidor = primeiroExistente([
    join(artifactRoot, "server", "index.mjs"),
    join(site.root, ".output", "server", "index.mjs"),
  ]);
  const pastaEstatica = primeiroExistente([
    ...(site.artifactDir ? [artifactRoot] : []),
    join(site.root, ".output", "public"),
    join(site.root, "dist"),
    join(site.root, "out"),
    join(site.root, "build"),
  ]);

  const servirEstatico = async (
    folder: string,
    spaFallback: boolean,
  ): Promise<ProductionServer> => {
    const servidor = await serveStaticDir(folder, { port: porta, spaFallback });
    return {
      ...servidor,
      builder: site.builder,
      artifact: folder,
      limitations,
    };
  };

  switch (site.builder) {
    case "html":
      return servirEstatico(site.root, false);
    case "nitro":
    case "nuxt": {
      if (entryServidor) {
        const servidor = await spawnServer("node", [entryServidor], {
          cwd: site.root,
          port: porta,
          timeoutMs,
          ...(options.onOutput ? { onOutput: options.onOutput } : {}),
        });
        return {
          ...servidor,
          builder: site.builder,
          artifact: entryServidor,
          limitations,
        };
      }
      if (pastaEstatica) {
        limitations.push(
          "sem .output/server/index.mjs: servindo a part estática do output",
        );
        return servirEstatico(pastaEstatica, true);
      }
      break;
    }
    case "next": {
      const out = join(site.root, "out");
      if (existsSync(join(out, "index.html")))
        return servirEstatico(out, false);
      const binNext = join(site.root, "node_modules", ".bin", "next");
      if (existsSync(join(site.root, ".next")) && existsSync(binNext)) {
        const servidor = await spawnServer(
          binNext,
          ["start", "-p", String(porta), "-H", "127.0.0.1"],
          {
            cwd: site.root,
            port: porta,
            timeoutMs,
            ...(options.onOutput ? { onOutput: options.onOutput } : {}),
          },
        );
        return {
          ...servidor,
          builder: site.builder,
          artifact: join(site.root, ".next"),
          limitations,
        };
      }
      break;
    }
    case "vite":
    case "astro":
    case "sveltekit":
    case "angular":
    case "remix":
    case "solid":
    case "qwik":
    case "vinext": {
      const limitacao = BUILDER_LIMITATIONS[site.builder];
      if (limitacao) limitations.push(limitacao);
      if (pastaEstatica)
        return servirEstatico(
          pastaEstatica,
          site.builder === "vite" ||
            site.builder === "solid" ||
            site.builder === "qwik",
        );
      break;
    }
    default:
      break;
  }
  throw new BriefingError(
    "ARTIFACT_MISSING",
    `artefato de produção não encontrado pra builder "${site.builder}" em ${site.root} ` +
      "(procurei .output/server/index.mjs, .output/public, dist/, out/, build/)",
    {
      hint: "rode o build do project antes, ou declare outputDir/startCommand no briefingjs.json",
    },
  );
}

/**
 * A rodada junto: build normal do site (intacto) + servidor do
 * artefato de produção respondendo. Quem chama captura o gabarito
 * e emite o Figma a partir daí, na mesma rodada.
 */
export async function buildProduction(
  site: ResolvedSite,
  options: BuildProductionOptions = {},
): Promise<ProductionServer> {
  const limitations: string[] = [];
  const limitacaoBuilder = BUILDER_LIMITATIONS[site.builder];
  if (limitacaoBuilder) limitations.push(limitacaoBuilder);
  let comando: string | undefined;
  if (site.builder === "html") {
    limitations.push(
      "HTML/CSS/JS vanilla: não há build; a folder é o artefato e é servida como está",
    );
  } else if (options.skipBuild) {
    limitations.push(
      "build pulado a pedido (--sem-build): servindo artefato existing",
    );
  } else {
    comando = buildCommandFor(site) ?? undefined;
    if (!comando) {
      limitations.push(
        'sem script "build" no package.json e sem buildCommand na config: servindo artefato existing, se houver',
      );
    } else {
      await runBuild(site, comando, options.onOutput);
    }
  }
  const servidor = await serveProduction(site, options);
  return {
    ...servidor,
    ...(comando ? { buildCommand: comando } : {}),
    limitations: [...limitations, ...servidor.limitations],
  };
}

// ---------------------------------------------------------------------------
// Captura do gabarito sobre o artefato de produção + emissão Figma
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Descoberta de rotas pelo motor (issue #4): --rotas/config é
// override; sem override, a rota vem do motor e do servido —
// prerender/manifesto do Nitro (.output/public), routeTree do
// TanStack, varredura de fonte da base antiga e crawl de links
// internos do HTML servido (vanilla e SPA inclusos). Cada rota
// carrega a fonte; corte por teto é limitação declared.
// ---------------------------------------------------------------------------

export interface DiscoveredRoutes {
  routes: string[];
  /** rota -> fontes que a declararam ("nitro-prerender", "tanstack", "crawl"...). */
  sources: Record<string, string[]>;
  limitations: string[];
  /** Idiomas declareds no HTML servido (hreflang), quando houver 2+. */
  localesFromHtml: string[];
}

const EXTENSOES_NAO_ROTA =
  /\.(?:png|jpe?g|gif|webp|avif|svg|ico|css|js|mjs|cjs|json|xml|txt|pdf|zip|gz|woff2?|ttf|otf|mp4|webm|mp3|wav|ogg|map)$/i;

/** Normaliza href/rota pra forma canônica comparável, ou null se não é rota interna. */
export function normalizeRoute(bruto: string, base: string): string | null {
  let url: URL;
  try {
    url = new URL(bruto, base);
  } catch {
    return null;
  }
  const origin = new URL(base);
  if (url.origin !== origin.origin) return null;
  if (!/^https?:$/.test(url.protocol)) return null;
  let path: string;
  try {
    path = decodeURIComponent(url.pathname);
  } catch {
    path = url.pathname;
  }
  path = path.replace(/\/{2,}/g, "/");
  if (path.endsWith("/index.html")) path = path.slice(0, -"index.html".length);
  if (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);
  if (path === "") path = "/";
  if (EXTENSOES_NAO_ROTA.test(path)) return null;
  if (path.startsWith("/api/") || path === "/api") return null;
  return path;
}

function globToRegExp(glob: string): RegExp {
  const escaped = glob
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*/g, ".*")
    .replace(/\?/g, ".");
  return new RegExp(`^${escaped}$`);
}

/** Links internos + hreflang de um HTML servido (crawl vanilla/SPA/SSR). */
export function extractLinksFromHtml(
  html: string,
  base: string,
): { routes: string[]; hreflangs: string[] } {
  const routes = new Set<string>();
  for (const m of html.matchAll(/<a\b[^>]*\bhref\s*=\s*["']([^"']+)["']/gi)) {
    const href = m[1] ?? "";
    if (/^(?:mailto:|tel:|javascript:|data:|#)/i.test(href)) continue;
    const route = normalizeRoute(href, base);
    if (route) routes.add(route);
  }
  const hreflangs = new Set<string>();
  for (const m of html.matchAll(
    /<link\b[^>]*\bhreflang\s*=\s*["']([a-z]{2}(?:-[A-Za-z]{2,4})?)["'][^>]*>/gi,
  )) {
    if (m[1]) hreflangs.add(m[1]);
  }
  return { routes: [...routes], hreflangs: [...hreflangs] };
}

/** Rotas do artefato do motor no disco: prerender Nitro e routeTree TanStack. */
export function routesFromEngineOutput(
  site: ResolvedSite,
  options: { sitemap?: boolean } = {},
): {
  routes: Map<string, string>;
  limitations: string[];
} {
  const routes = new Map<string, string>();
  const limitations: string[] = [];
  const adicionar = (route: string | null, fonte: string): void => {
    if (route && !routes.has(route)) routes.set(route, fonte);
  };

  // Nitro: .output/public com HTML prerenderizado = rota do motor.
  const publicDir = site.artifactDir
    ? join(resolve(site.root, site.artifactDir), "public")
    : join(site.root, ".output", "public");
  if (existsSync(publicDir)) {
    const walk = (folder: string, profundidade: number): void => {
      if (profundidade > 6 || routes.size >= 500) return;
      let entries: string[];
      try {
        entries = readdirSync(folder).sort();
      } catch {
        return;
      }
      for (const input of entries) {
        const path = join(folder, input);
        let info: ReturnType<typeof statSync>;
        try {
          info = statSync(path);
        } catch {
          continue;
        }
        if (info.isDirectory()) walk(path, profundidade + 1);
        else if (input.endsWith(".html")) {
          const rel = path.slice(publicDir.length).replace(/\\/g, "/");
          if (/\/(?:404|200|500)\.html$/.test(rel)) continue;
          adicionar(
            normalizeRoute(rel, "http://briefingjs.local"),
            "nitro-prerender (.output/public)",
          );
        }
      }
    };
    walk(publicDir, 0);
  }

  // Sitemap do artefato/public: rota declared pelo motor/site.
  if (options.sitemap !== false) {
    for (const candidate of [
      join(publicDir, "sitemap.xml"),
      join(site.root, "public", "sitemap.xml"),
      join(site.root, "dist", "sitemap.xml"),
      join(site.root, "sitemap.xml"),
    ]) {
      if (!existsSync(candidate)) continue;
      for (const route of parseSitemapRoutes(readFileSync(candidate, "utf8")))
        adicionar(
          normalizeRoute(route, "http://briefingjs.local"),
          "sitemap.xml",
        );
      break;
    }
  }

  // TanStack Router: routeTree.gen.ts declara fullPath de cada rota.
  for (const candidate of [
    join(site.root, "src", "routeTree.gen.ts"),
    join(site.root, "src", "routeTree.gen.js"),
    join(site.root, "routeTree.gen.ts"),
  ]) {
    if (!existsSync(candidate)) continue;
    const fonte = readFileSync(candidate, "utf8");
    let dinamicas = 0;
    for (const m of fonte.matchAll(/fullPath:\s*['"]([^'"]+)['"]/g)) {
      const route = m[1] ?? "";
      if (route.includes("$") || route.includes("*")) {
        dinamicas++;
        continue;
      }
      adicionar(
        normalizeRoute(route, "http://briefingjs.local"),
        "tanstack routeTree.gen",
      );
    }
    if (dinamicas > 0)
      limitations.push(
        `${dinamicas} route(s) dinâmica(s) do TanStack ($param/splat) fora da descoberta: declare instâncias em routes/--routes`,
      );
    break;
  }

  // TanStack file-based sem routeTree gerado: src/routes/*.tsx.
  const pastaRotas = join(site.root, "src", "routes");
  if (routes.size === 0 && existsSync(pastaRotas)) {
    const walk = (folder: string, prefix: string): void => {
      let entries: string[];
      try {
        entries = readdirSync(folder).sort();
      } catch {
        return;
      }
      for (const input of entries) {
        const path = join(folder, input);
        if (statSync(path).isDirectory()) {
          if (!input.startsWith("_") && !input.includes("$"))
            walk(path, `${prefix}/${input}`);
          continue;
        }
        if (!/\.(?:tsx|jsx|ts|js)$/.test(input)) continue;
        const name = input.replace(/\.(?:tsx|jsx|ts|js)$/, "");
        if (name.startsWith("__") || name.startsWith("_") || name.includes("$"))
          continue;
        const route =
          name === "index"
            ? prefix || "/"
            : `${prefix}/${name.replace(/\./g, "/")}`;
        adicionar(
          normalizeRoute(route, "http://briefingjs.local"),
          "tanstack src/routes",
        );
      }
    };
    walk(pastaRotas, "");
  }
  return { routes, limitations };
}

/**
 * Descobre as rotas a capturar. Override (config/--rotas/plugin)
 * ganha e desliga a descoberta. Sem override: motor no disco +
 * fonte + crawl BFS dos links internos do HTML servido, com
 * tetos declareds (maxRoutes/maxDepth/exclude).
 */
export async function discoverRoutes(
  site: ResolvedSite,
  baseUrl: string,
  capture: ResolvedCapture = captureDoSite(site),
  rotasDoMotor: string[] = [],
): Promise<DiscoveredRoutes> {
  const sources = new Map<string, Set<string>>();
  const limitations: string[] = [];
  const register = (route: string, fonte: string): void => {
    const conjunto = sources.get(route) ?? new Set<string>();
    conjunto.add(fonte);
    sources.set(route, conjunto);
  };

  if (site.routes.length > 0) {
    for (const route of site.routes)
      register(route, "override (config/--routes)");
    return {
      routes: [...site.routes],
      sources: Object.fromEntries([...sources].map(([r, f]) => [r, [...f]])),
      limitations,
      localesFromHtml: [],
    };
  }

  const engineDeclared = new Set<string>(["/"]);
  for (const route of rotasDoMotor) {
    const normalized = normalizeRoute(route, baseUrl);
    if (normalized) {
      engineDeclared.add(normalized);
      register(normalized, "nitro prerender:routes (hook do motor)");
    }
  }
  const doDisco = routesFromEngineOutput(site, {
    sitemap: capture.sitemapRoutes,
  });
  for (const [route, fonte] of doDisco.routes) register(route, fonte);
  limitations.push(...doDisco.limitations);

  const avisosFonte: string[] = [];
  try {
    for (const route of discoverSourceRoutes(
      detectProject(site.root),
      avisosFonte,
    )) {
      const normalized = normalizeRoute(route, baseUrl);
      if (normalized) register(normalized, "fonte do project");
    }
  } catch {
    // Varredura de fonte é uma fonte entre várias; crawl decide.
  }
  register("/", "root");

  const excluidas = capture.excludeRoutes.map(globToRegExp);
  const fora = (route: string): boolean =>
    excluidas.some((re) => re.test(route));

  // Crawl do servido: BFS a partir das sementes, só mesmo origem,
  // só HTML 200. É o que cobre vanilla (links entre .html) e o
  // que o motor linka mas não prerenderiza.
  const hreflangs = new Set<string>();
  if (capture.discoverRoutes) {
    const visitadas = new Set<string>();
    let fila = [...sources.keys()].filter((r) => !fora(r));
    let profundidade = 0;
    let cortadas = 0;
    while (fila.length > 0 && profundidade <= capture.maxDepth) {
      const proximas: string[] = [];
      for (const route of fila) {
        if (visitadas.has(route)) continue;
        if (visitadas.size >= capture.maxRoutes) {
          cortadas++;
          continue;
        }
        visitadas.add(route);
        let html: string;
        try {
          const resposta = await fetch(new URL(route, baseUrl), {
            signal: AbortSignal.timeout(10_000),
            headers: { accept: "text/html" },
          });
          if (resposta.status >= 400) {
            if (route !== "/")
              limitations.push(
                `route descoberta ${route} respondeu HTTP ${resposta.status} no servido: fora da captureMode`,
              );
            sources.delete(route);
            continue;
          }
          const kind = resposta.headers.get("content-type") ?? "";
          if (!kind.includes("text/html")) continue;
          html = await resposta.text();
        } catch (erro) {
          // Rota que o crawl não leu não entra na captura às
          // cegas: sob carga o fetch estoura o teto e a rota
          // fantasma (ex.: /labs/html do canonical, 404 no
          // servido) derrubava a captura como recurso crítico.
          // Só rota declarada pelo motor (ou a raiz) fica.
          const kept = engineDeclared.has(route);
          limitations.push(
            `crawl não leu ${route}: ${describeError(erro)} (${kept ? "rota do motor mantida" : "fora da captura"})`,
          );
          if (!kept) sources.delete(route);
          continue;
        }
        const links = extractLinksFromHtml(html, new URL(route, baseUrl).href);
        for (const hreflang of links.hreflangs) hreflangs.add(hreflang);
        for (const destination of links.routes) {
          if (fora(destination)) continue;
          const nova = !sources.has(destination);
          register(destination, `crawl de links internos (de ${route})`);
          if (nova && !visitadas.has(destination)) proximas.push(destination);
        }
      }
      fila = proximas;
      profundidade++;
    }
    if (cortadas > 0)
      limitations.push(
        `crawl cortado no teto capture.routes.maxRoutes=${capture.maxRoutes}: ${cortadas} route(s) não visitada(s)`,
      );
    // Descoberta mas nunca visitada (profundidade/teto) não foi
    // validada no servido: capturar às cegas transforma 404 em
    // falha crítica. Fora, com limitação nomeada — motor/raiz ficam.
    for (const rota of [...sources.keys()]) {
      if (visitadas.has(rota) || engineDeclared.has(rota) || fora(rota))
        continue;
      sources.delete(rota);
      limitations.push(
        `rota descoberta ${rota} não visitada pelo crawl (profundidade/teto): fora da captura`,
      );
    }
  } else {
    limitations.push(
      "descoberta de routes desligada (capture.routes.discover=false): só motor/fonte",
    );
  }

  let routes = [...sources.keys()].filter((r) => !fora(r));
  routes.sort((a, b) => (a === "/" ? -1 : b === "/" ? 1 : a.localeCompare(b)));
  if (routes.length > capture.maxRoutes) {
    limitations.push(
      `routes descobertas cortadas no teto capture.routes.maxRoutes=${capture.maxRoutes}: ` +
        `${routes.length - capture.maxRoutes} fora (${routes.slice(capture.maxRoutes).join(", ")})`,
    );
    routes = routes.slice(0, capture.maxRoutes);
  }
  if (routes.length === 0) routes = ["/"];
  return {
    routes,
    sources: Object.fromEntries(
      routes.map((r) => [r, [...(sources.get(r) ?? [])]]),
    ),
    limitations,
    localesFromHtml: hreflangs.size > 1 ? [...hreflangs] : [],
  };
}

// ---------------------------------------------------------------------------
// Planejamento da combinatória: rota × breakpoint × tema × idioma ×
// estado, com teto. Passar do teto falha alto com a conta — a
// página por combinação existe, explosão sem controle não.
// ---------------------------------------------------------------------------

export interface PlannedScreen {
  route: string;
  breakpoint: Breakpoint;
  theme?: ThemeAxis;
  locale?: LocaleAxis;
  state?: CaptureState;
  /** Nome da variante: breakpoint puro quando há uma variante só. */
  variantName: string;
}

export function planScreens(input: {
  routes: string[];
  breakpoints: Breakpoint[];
  themes: ThemeAxis[];
  locales: LocaleAxis[];
  states: CaptureState[];
  maxScreens: number;
}): PlannedScreen[] {
  const themes: (ThemeAxis | undefined)[] =
    input.themes.length > 0 ? input.themes : [undefined];
  const languages: (LocaleAxis | undefined)[] =
    input.locales.length > 0 ? input.locales : [undefined];
  // Filtro de eixo do estado com nome que não existe na captura é
  // estado que nunca captura em silêncio — falha alto nomeando.
  const eixos: [string, string[], (e: CaptureState) => string[] | undefined][] =
    [
      [
        "breakpoints",
        input.breakpoints.map((b) => b.name),
        (e) => e.breakpoints,
      ],
      ["themes", input.themes.map((t) => t.name), (e) => e.themes],
      ["locales", input.locales.map((l) => l.name), (e) => e.locales],
    ];
  // Nome legado de tema na config (claro/escuro) casa com o eixo
  // normalizado light/dark.
  for (const state of input.states)
    if (state.themes)
      state.themes = state.themes.map((name) =>
        name === "claro" ? "light" : name === "escuro" ? "dark" : name,
      );
  for (const state of input.states)
    for (const [field, known, filterOf] of eixos)
      for (const name of filterOf(state) ?? [])
        if (!known.includes(name))
          throw new BriefingError(
            "CONFIG_INVALID",
            `state "${state.name}": capture.states[].${field} cita "${name}", que não está entre os eixos capturados (${known.join(", ") || "nenhum"}) — o state nunca capturaria`,
            { hint: "corrija o name do eixo ou declare o eixo na captureMode" },
          );
  const estadoVale = (
    state: CaptureState,
    route: string,
    breakpoint: Breakpoint,
    theme: ThemeAxis | undefined,
    locale: LocaleAxis | undefined,
  ): boolean =>
    (!state.routes || state.routes.includes(route)) &&
    (!state.breakpoints || state.breakpoints.includes(breakpoint.name)) &&
    (!state.themes ||
      (theme !== undefined && state.themes.includes(theme.name))) &&
    (!state.locales ||
      (locale !== undefined && state.locales.includes(locale.name)));
  const screens: PlannedScreen[] = [];
  for (const route of input.routes)
    for (const breakpoint of input.breakpoints)
      for (const theme of themes)
        for (const locale of languages) {
          const states: (CaptureState | undefined)[] = [
            undefined,
            ...input.states.filter((e) =>
              estadoVale(e, route, breakpoint, theme, locale),
            ),
          ];
          for (const state of states)
            screens.push({
              route,
              breakpoint,
              ...(theme ? { theme } : {}),
              ...(locale ? { locale } : {}),
              ...(state ? { state } : {}),
              variantName: "",
            });
        }
  if (screens.length > input.maxScreens) {
    const statesPerRoute = input.routes.map(
      (r) =>
        1 +
        input.states.filter((e) => !e.routes || e.routes.includes(r)).length,
    );
    throw new BriefingError(
      "CONFIG_INVALID",
      `combinatória de captureMode estoura o teto: ${screens.length} screens > capture.maxScreens=${input.maxScreens} ` +
        `(${input.routes.length} routes × ${input.breakpoints.length} breakpoints × ` +
        `${themes.length} themeName(s) × ${languages.length} language(s) × states por route [${statesPerRoute.join(", ")}])`,
      {
        hint: "reduza breakpoints/themes/languages/states, declare routes nos states, ou suba capture.maxScreens de propósito",
      },
    );
  }
  // Variante no nome só quando há mais de uma por rota+breakpoint:
  // captura simples mantém "wide" (compatível com grafo/.fig
  // atuais); multi-eixo ganha nome único por combinação, que é o
  // que separa página/frame/nó no gabarito, bundle e grafo.
  const multiplas =
    themes.length *
      languages.length *
      Math.max(
        1,
        ...input.routes.map(
          (r) =>
            1 +
            input.states.filter((e) => !e.routes || e.routes.includes(r))
              .length,
        ),
      ) >
    1;
  for (const screen of screens) {
    screen.variantName = multiplas
      ? [
          screen.breakpoint.name,
          screen.theme?.name,
          screen.locale?.name,
          screen.state?.name,
        ]
          .filter(Boolean)
          .join("·")
      : screen.breakpoint.name;
  }
  return screens;
}

// ---------------------------------------------------------------------------
// Mapa de limitação por nó e tela capturada com variante.
// ---------------------------------------------------------------------------

export type LimitationStatus = "capturado" | "aproximado" | "limitacao";

export interface NodeLimitation {
  /** Caminho DOM (índices desde a raiz), mesmo do id estável do grafo. */
  path: string;
  tag: string;
  feature:
    | "pseudo"
    | "shadow-dom"
    | "iframe"
    | "canvas"
    | "clip-path"
    | "mask"
    | "filter"
    | "blend"
    | "animation"
    | "monaco"
    | "xterm"
    | "pdf"
    | "grafico"
    | "grafo"
    | "resource"
    | "console";
  status: LimitationStatus;
  detail: string;
}

/** Metadados de animação por nó (getAnimations, capados). */
export interface AnimationMeta {
  kind: string;
  name: string;
  duracao: number | string | null;
  delay: number | null;
  iterations: number | "infinita" | null;
  fill: string | null;
  easing: string | null;
  direction?: string | null;
  playState?: string;
  keyframes: {
    offset: number | null;
    easing?: string;
    props: Record<string, string>;
  }[];
  keyframesTruncados?: number;
}

/** Tela do bundle + variante/limitações (campos aditivos no JSON). */
export type CapturedScreen = Screen & {
  themeName?: string;
  language?: string;
  state?: string;
  variant: string;
  limitations: NodeLimitation[];
  /** Total real do mapa (antes do teto) e quantas ficaram fora. */
  limitationsTotal: number;
  limitationsTruncated: number;
  stability: { estavel: boolean; esperouMs: number };
  /** Eventos requestfailed/console/pageerror desta tela. */
  events: CaptureEvent[];
  signature: ScreenSignature;
  fontes: string[];
};

export interface CaptureSummary {
  routes: string[];
  routeSources: Record<string, string[]>;
  screens: number;
  themes: string[];
  locales: string[];
  states: string[];
  axesSource: string[];
  determinism: ResolvedCapture["determinism"];
  animation: ResolvedCapture["animation"];
  stability: ResolvedCapture["stability"];
  limitationCounts: Record<string, number>;
  limitations: string[];
  /** Mapa de limitação: total real, exibido, truncado (declared). */
  limitationMap: {
    total: number;
    shown: number;
    truncated: number;
    counts: Record<string, number>;
    /** Dado pronto pro gate captura-limitations do comparador. */
    gate: {
      comparator: "captureMode-limitations";
      status: "pass" | "limitation";
      findings: number;
      tolerance: string;
    };
  };
  /** Hash canônico da captura (porta/timestamp fora) pro manifesto. */
  captureHash: string;
  signatures: Record<string, ScreenSignature>;
  resources: {
    strict: boolean;
    critical: string[];
    counts: {
      requestfailed: number;
      responseError: number;
      console: number;
      pageerror: number;
    };
  };
  animations: { total: number; infinite: number };
  recognizers: Record<string, number>;
  inventory: EngineInventory | null;
  interactionGraph: InteractionGraph | null;
  determinismRepeat: { checked: number; divergences: string[] } | null;
  /** devReload opt-in é rotulado: nunca reference de produção. */
  reference: boolean;
  devReload: boolean;
}

export interface CaptureResult {
  bundle: CaptureBundle;
  reference: Reference;
  graph: BundleGraph;
  captureMode: CaptureSummary;
  /** Pares de determinismo por tela (mesma tela, duas capturas). */
  screenshots: ScreenshotPair[];
  screenshotArtifacts: { path: string; png: Uint8Array }[];
}

// ---------------------------------------------------------------------------
// Scripts na página: determinismo + eixos antes do JS do site,
// ações de estado com seletor exato, estabilidade de layout e
// extrator com mapa de limitação por nó. Um só código pra
// Playwright e CDP — o driver só muda o transporte.
// ---------------------------------------------------------------------------

interface VariantSetup {
  theme?: ThemeAxis;
  locale?: LocaleAxis;
  localeIsDefault: boolean;
  determinism: ResolvedCapture["determinism"];
  animation: ResolvedCapture["animation"];
  animationSampleMs: number;
}

/** URL da tela com query de tema/idioma declared (ou lang= padrão). */
export function variantUrl(
  baseUrl: string,
  screen: PlannedScreen,
  localeIsDefault: boolean,
): string {
  const url = new URL(screen.route, baseUrl);
  const query: Record<string, string> = {
    ...(screen.theme?.query ?? {}),
    ...(screen.locale?.query ??
      (screen.locale && !localeIsDefault
        ? { lang: screen.locale.name.split("-")[0] ?? screen.locale.name }
        : {})),
  };
  for (const [chave, value] of Object.entries(query))
    url.searchParams.set(chave, value);
  return url.href;
}

/** Atribuição do Math.random semeado (mulberry32), fonte única. */
function seededRandomAssignment(seedExpression: string): string {
  return `let s = ${seedExpression} >>> 0;
      Math.random = () => {
        s = (s + 0x6d2b79f5) >>> 0;
        let t = s;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };`;
}

/**
 * Re-semeia o Math.random imediatamente antes das ações de
 * estado. Sem isto, o conteúdo que o estado gera (tabuleiro do
 * playground-jogo, CI #42 wide: canvas divergiu imagens+árvore
 * sem aviso de fonte) depende de quanto random a inicialização
 * assíncrona do site (Monaco/Lit) consumiu antes do clique —
 * original e repetida chegam ao clique em pontos diferentes da
 * sequência semeada no init. Com a re-semeadura, o conteúdo do
 * estado é função só da semente declared. Sem semente, não
 * toca no Math.random do site e devolve false.
 */
export function determinismReseedScript(seed: number | null): string {
  if (seed === null) return "(() => false)()";
  return `(() => { ${seededRandomAssignment(String(seed))} return true; })()`;
}

function scriptInicial(setup: VariantSetup): string {
  return `(() => {
    const setup = ${JSON.stringify(setup)};
    const det = setup.determinism;
    // Determinismo: relógio fixo, semente fixa. performance.now
    // continua real (é relógio de animação/estabilidade, não de
    // conteúdo); crypto não é semeado (ids de sessão não são design).
    if (det.now) {
      const fixo = Date.parse(det.now);
      const RealDate = Date;
      class DataFixa extends RealDate {
        constructor(...args) { super(...(args.length ? args : [fixo])); }
        static now() { return fixo; }
      }
      window.Date = DataFixa;
    }
    if (det.seed !== null && det.seed !== undefined) {
      ${seededRandomAssignment("det.seed")}
    }
    // Eixos semeados antes do JS do site: storage e marcador no
    // <html> assim que ele existir (o assert pós-load reafirma,
    // porque framework pode sobrescrever no mount).
    const semear = () => {
      try {
        for (const mapa of [setup.theme?.storage, setup.locale?.storage]) {
          if (!mapa) continue;
          for (const [k, v] of Object.entries(mapa)) localStorage.setItem(k, v);
        }
      } catch {}
      const root = document.documentElement;
      if (!root) return;
      if (setup.theme?.attributes)
        for (const [k, v] of Object.entries(setup.theme.attributes)) root.setAttribute(k, v);
      if (setup.theme?.classes) {
        for (const c of setup.theme.classes.add ?? []) root.classList.add(c);
        for (const c of setup.theme.classes.remove ?? []) root.classList.remove(c);
      }
      if (setup.locale?.attributes)
        for (const [k, v] of Object.entries(setup.locale.attributes)) root.setAttribute(k, v);
    };
    semear();
    document.addEventListener("DOMContentLoaded", semear, { once: true });
    // Animação congelada/amostrada: CSS pausa transition/animation;
    // o seek fino (sample) roda no assert, com getAnimations().
    if (setup.animation !== "live") {
      const aplicar = () => {
        const estilo = document.createElement("style");
        estilo.setAttribute("data-briefingjsjs", "animation");
        estilo.textContent =
          "*,*::before,*::after{animation-play-state:paused !important;transition:none !important;scroll-behavior:auto !important}";
        (document.head ?? document.documentElement)?.appendChild(estilo);
      };
      if (document.head) aplicar();
      else document.addEventListener("DOMContentLoaded", aplicar, { once: true });
    }
  })()`;
}

/** Reafirma tema/idioma pós-load e amostra animação; devolve o que a página declara. */
function scriptAssert(setup: VariantSetup): string {
  return `(() => {
    const setup = ${JSON.stringify(setup)};
    const root = document.documentElement;
    if (setup.theme?.attributes)
      for (const [k, v] of Object.entries(setup.theme.attributes)) root.setAttribute(k, v);
    if (setup.theme?.classes) {
      for (const c of setup.theme.classes.add ?? []) root.classList.add(c);
      for (const c of setup.theme.classes.remove ?? []) root.classList.remove(c);
    }
    if (setup.locale?.attributes)
      for (const [k, v] of Object.entries(setup.locale.attributes)) root.setAttribute(k, v);
    if (setup.animation === "sample") {
      for (const animation of document.getAnimations()) {
        try { animation.currentTime = setup.animationSampleMs; animation.pause(); } catch {}
      }
    } else if (setup.animation === "freeze") {
      for (const animation of document.getAnimations()) {
        try { animation.currentTime = 0; animation.pause(); } catch {}
      }
    } else if (setup.animation === "end") {
      for (const animation of document.getAnimations()) {
        try {
          const fim = animation.effect?.getComputedTiming?.().endTime;
          if (typeof fim === "number" && Number.isFinite(fim))
            animation.currentTime = Math.max(0, fim - 1);
          animation.pause();
        } catch {}
      }
    }
    const cs = getComputedStyle(document.body ?? root);
    return {
      lang: root.lang || null,
      tema: root.getAttribute("data-tema") ?? root.getAttribute("data-theme") ??
        root.getAttribute("data-mode") ?? root.getAttribute("data-color-scheme"),
      classeDark: root.classList.contains("dark"),
      background: cs.backgroundColor,
      color: cs.color,
      text: (document.body?.innerText ?? "").slice(0, 4000),
    };
  })()`;
}

export const ASSENTAR_PAGINA = `(async () => {
  // fonts.ready sem teto pendura a captura inteira quando uma
  // fonte trava na rede (CI do PR #34: screen nunca terminou e o
  // build-check estourou 30min). Teto de 5s, segue com fallback.
  try {
    await Promise.race([
      document.fonts.ready,
      new Promise((r) => setTimeout(r, 5000)),
    ]);
  } catch {}
  const height = document.documentElement.scrollHeight;
  const passo = Math.max(300, window.innerHeight * 0.8);
  for (let y = 0; y < height; y += passo) {
    window.scrollTo(0, y);
    await new Promise((r) => setTimeout(r, 100));
  }
  window.scrollTo(0, 0);
  await new Promise((r) => setTimeout(r, 200));
})()`;

/**
 * Pré-carrega TODAS as @font-face antes das ações de estado.
 * document.fonts.ready só espera as fontes já em uso: fonte que
 * só o estado usa (JetBrains Mono no canvas do jogo) nascia no
 * clique e o primeiro desenho saía com fallback numa captura e
 * com a fonte real na repetida (cache quente) — divergência de
 * determinismo sem mudança de layout (playground-jogo mobile,
 * CI do PR #33). Teto de 5s: fonte quebrada não trava a captura,
 * quem chama registra limitação nomeada.
 */
export const ESPERAR_FONTES = `(async () => {
  const faces = [...document.fonts];
  let carregadas = 0;
  const cargas = faces.map((face) =>
    face.load().then(
      () => { carregadas++; },
      () => {},
    ),
  );
  // face.load() sozinho não garante o subset que o canvas usa:
  // fonte com unicode-range (Google Fonts) só baixa o arquivo do
  // subset quando um texto daquela faixa é pedido, e peso sem
  // face própria (600 num family 400/500/700) resolve pra face
  // vizinha — o overlay do jogo desenhava com fallback numa
  // captura e com a fonte real na repetida (flake bimodal do
  // playground-jogo, CI #35/#36). fonts.load por família/peso/
  // estilo com amostra latin+latin-ext força o subset certo.
  const amostra = "AaBbCcDdEeFfGgHh0123456789 çãõéàüÇÃÕÉÀÜ";
  const combos = new Set();
  for (const face of faces) {
    // Pesos intermediários também: canvas pede 600 numa família
    // 400/500/700 e o navegador resolve pra face vizinha — se
    // essa resolução acontece com a fonte ainda fria (primeira
    // tela do estado) e quente na repetida, o raster diverge
    // (playground-jogo mobile, CI do PR #56). Carregar todos os
    // pesos da família antes do clique fecha a corrida.
    for (const peso of [100, 200, 300, 400, 500, 600, 700, 800, 900]) {
      const combo =
        (face.style || "normal") + " " + peso + " 16px " + face.family;
      if (combos.has(combo)) continue;
      combos.add(combo);
      if (typeof document.fonts.load !== "function") continue;
      cargas.push(
        document.fonts.load(combo, amostra).then(
          () => {},
          () => {},
        ),
      );
    }
  }
  const cargasOk = await Promise.race([
    Promise.allSettled(cargas).then(() => true),
    new Promise((r) => setTimeout(() => r(false), 5000)),
  ]);
  // O ready final também tem teto: face.load() travada mantém
  // document.fonts.ready pendente pra sempre, e aguardá-lo sem
  // teto anulava o limite de 5s acima (hang do CI do PR #34).
  let readyOk = true;
  try {
    readyOk = await Promise.race([
      document.fonts.ready.then(() => true),
      new Promise((r) => setTimeout(() => r(false), 1000)),
    ]);
  } catch { readyOk = false; }
  return {
    total: faces.length,
    carregadas,
    completo: cargasOk && readyOk,
  };
})()`;

/**
 * Isolamento da tela base: menu/popover aberto (persistido em
 * storage, driver CDP sem contexto isolado, foco/hover residual)
 * não vaza pra captura sem estado — menu de labs aberto sobre o
 * hero no frame base era esse vazamento. Escape primeiro (handler
 * do próprio site fecha menu/nav), popover transitório fecha pela
 * API, gatilho aria-haspopup ainda expandido recebe o clique de
 * fechar. Dialog/details/accordion abertos são conteúdo da tela
 * base e ficam. Estado declared nunca passa por aqui.
 */
const RESET_BASE_STATE = `(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  for (const target of [document.activeElement, document.body, document.documentElement]) {
    if (!target) continue;
    for (const type of ["keydown", "keyup"])
      target.dispatchEvent(new KeyboardEvent(type, { key: "Escape", code: "Escape", bubbles: true }));
  }
  document.documentElement.dispatchEvent(new MouseEvent("mouseout", { bubbles: true }));
  await wait(60);
  for (const el of document.querySelectorAll("[popover]")) {
    try { if (el.matches(":popover-open")) el.hidePopover(); } catch {}
  }
  for (const trigger of document.querySelectorAll('[aria-haspopup][aria-expanded="true"]')) {
    try { trigger.click(); } catch {}
  }
  await wait(60);
  try { document.activeElement?.blur?.(); } catch {}
  window.scrollTo(0, 0);
  await wait(60);
  return {
    stillExpanded: document.querySelectorAll('[aria-haspopup][aria-expanded="true"]').length,
  };
})()`;

/**
 * Less no navegador (less.js): espera compilar antes de capturar.
 * Sem Less, resolve na hora. Com link stylesheet/less sem o style
 * gerado (ou pageLoadFinished pendente), espera até o teto e
 * devolve o estado — quem chama declara limitação, nunca captura
 * CSS pela metade em silêncio.
 */
const ESPERAR_LESS = `(async () => {
  // Reconsulta o DOM a cada checagem: less.js pode compilar e
  // remover/substituir o link durante a espera, e link que saiu
  // do documento não é pendência — capturar a lista uma vez só
  // prendia a espera num link fantasma até o teto (build-check
  // do lab html caindo na primeira tela tablet sob carga).
  const currentLinks = () => [
    ...document.querySelectorAll(
      'link[rel~="stylesheet/less"], link[type="text/less"]',
    ),
  ];
  const temLess =
    typeof window.less !== "undefined" || currentLinks().length > 0;
  if (!temLess)
    return { presente: false, compilado: true, pendentes: 0, pendingHrefs: [] };
  const fim = performance.now() + 8000;
  const pendingList = () =>
    currentLinks().filter((link) => {
      if (!link.isConnected || link.disabled) return false;
      // less.js nomeia o style gerado pelo id do link ou pelo
      // nome do arquivo do href (com ou sem extensão).
      const fileName = (link.getAttribute("href") ?? "")
        .split(/[?#]/)[0]
        .split("/")
        .pop();
      const candidates = [
        link.id ? "less:" + link.id : null,
        fileName ? "less:" + fileName : null,
        fileName ? "less:" + fileName.replace(/.[^.]+$/, "") : null,
      ].filter(Boolean);
      const gerado = candidates.length
        ? candidates.some((id) => document.getElementById(id))
        : document.querySelector('style[id^="less:"]');
      return !gerado;
    });
  const pendentes = () => pendingList().length;
  try {
    if (window.less?.pageLoadFinished)
      await Promise.race([
        window.less.pageLoadFinished,
        new Promise((r) => setTimeout(r, 8000)),
      ]);
  } catch {}
  while (pendentes() > 0 && performance.now() < fim)
    await new Promise((r) => setTimeout(r, 100));
  return {
    presente: true,
    compilado: pendentes() === 0,
    pendentes: pendentes(),
    pendingHrefs: pendingList().map(
      (link) => link.getAttribute("href") ?? link.href ?? "(sem href)",
    ),
  };
})()`;

/**
 * Sondas de prontidão dos reconhecedores: Monaco com view-lines,
 * xterm com rows, PDF com textLayer/canvas. Espera curta; presente
 * mas não pronto vira limitação nomeada em quem chama.
 */
const SONDAS_PRONTIDAO = `(async () => {
  const sondar = () => ({
    monaco: [...document.querySelectorAll(".monaco-editor")].map((el) =>
      Boolean(el.querySelector(".view-lines")?.textContent?.trim())),
    xterm: [...document.querySelectorAll(".xterm")].map((el) =>
      Boolean(el.querySelector(".xterm-rows")?.textContent?.trim() || el.querySelector("textarea"))),
    pdf: [...document.querySelectorAll(
      'embed[type="application/pdf"], object[type="application/pdf"], .react-pdf__Document, [data-pdf], .pdfViewer',
    )].map((el) =>
      Boolean(el.querySelector?.(".textLayer")?.textContent?.trim() ||
        el.querySelector?.("canvas") || el.tagName === "EMBED" || el.tagName === "OBJECT")),
  });
  let state = sondar();
  const fim = performance.now() + 4000;
  const pendente = () =>
    [...state.monaco, ...state.xterm, ...state.pdf].some((pronto) => !pronto);
  while (pendente() && performance.now() < fim) {
    await new Promise((r) => setTimeout(r, 150));
    state = sondar();
  }
  return state;
})()`;

/** Assinatura de layout+texto pra stability (retângulos arredondados à tolerância). */
function scriptAssinatura(tolerancePx: number): string {
  return `(() => {
    const tol = ${JSON.stringify(tolerancePx)};
    const arredondar = (v) => Math.round(v / Math.max(tol, 0.01));
    let hash = 2166136261;
    const misturar = (n) => { hash ^= n | 0; hash = Math.imul(hash, 16777619); };
    let count = 0;
    const elementos = document.body ? document.body.querySelectorAll("*") : [];
    for (const el of elementos) {
      if (count >= 4000) break;
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      count++;
      misturar(arredondar(r.x + window.scrollX));
      misturar(arredondar(r.y + window.scrollY));
      misturar(arredondar(r.width));
      misturar(arredondar(r.height));
    }
    const text = document.body?.innerText ?? "";
    misturar(text.length);
    for (let i = 0; i < text.length; i += 97) misturar(text.charCodeAt(i));
    misturar(document.documentElement.scrollHeight);
    // Imagens/fontes/animações/canvas: estabilidade e repetição
    // enxergam troca de asset/fonte/animação, não só retângulo.
    for (const img of document.images) {
      misturar(img.naturalWidth); misturar(img.naturalHeight);
      const src = img.currentSrc || img.src || "";
      misturar(src.length);
      for (let i = 0; i < src.length; i += 31) misturar(src.charCodeAt(i));
    }
    try {
      for (const fonte of document.fonts) {
        misturar(fonte.family.length); misturar(fonte.status.length);
      }
    } catch {}
    try {
      const animations = document.getAnimations();
      misturar(animations.length);
      for (const a of animations) {
        const name = a.animationName || a.transitionProperty || a.id || "";
        misturar(name.length);
        const iter = a.effect?.getTiming?.().iterations;
        misturar(iter === Infinity ? -1 : Math.round(iter || 0));
      }
    } catch {}
    for (const canvas of document.querySelectorAll("canvas")) {
      misturar(canvas.width); misturar(canvas.height);
    }
    return count + ":" + (hash >>> 0).toString(36) + ":" + text.length;
  })()`;
}

/**
 * Ações de estado na página. Seletor mira exatamente um elemento
 * ou a ação falha com a count — quem chama transforma em
 * CAPTURE_FAILED nomeando estado/ação/seletor.
 */
function scriptAcoes(state: CaptureState): string {
  return `(async () => {
    const state = ${JSON.stringify(state)};
    const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
    const unico = (acao, index) => {
      let achados;
      try { achados = document.querySelectorAll(acao.selector); }
      catch (erro) {
        throw new Error("seletor inválido em actions[" + index + "] (" + acao.type + " " + acao.selector + "): " + erro.message);
      }
      if (achados.length !== 1)
        throw new Error(
          "state \\"" + state.name + "\\" actions[" + index + "] " + acao.type +
          " seletor " + JSON.stringify(acao.selector) + " mirou " + achados.length +
          " elemento(s); expected exatamente 1 (seletor estável: data-*, id, aria-label)"
        );
      return achados[0];
    };
    for (let i = 0; i < state.actions.length; i++) {
      const acao = state.actions[i];
      if (acao.type === "wait") { await esperar(acao.ms ?? 250); continue; }
      if (acao.type === "press") {
        const target = acao.selector ? unico(acao, i) : document.activeElement ?? document.body;
        target.focus?.();
        for (const kind of ["keydown", "keyup"])
          target.dispatchEvent(new KeyboardEvent(kind, { key: acao.value, bubbles: true }));
        continue;
      }
      if (acao.type === "scroll" && !acao.selector) {
        const y = acao.value === "fim" ? document.documentElement.scrollHeight
          : acao.value === "topo" || !acao.value ? 0 : Number(acao.value) || 0;
        window.scrollTo(0, y);
        await esperar(120);
        continue;
      }
      if (acao.type === "waitFor") {
        // waitFor é existência (>= 1): conteúdo assíncrono que
        // nasce em lista (options do grafo) não mira um elemento
        // só. Zero até o teto falha alto nomeando o seletor.
        const fim = performance.now() + 10000;
        for (;;) {
          let achados;
          try { achados = document.querySelectorAll(acao.selector); }
          catch (erro) {
            throw new Error("seletor inválido em actions[" + i + "] (waitFor " + acao.selector + "): " + erro.message);
          }
          if (achados.length >= 1) break;
          if (performance.now() > fim)
            throw new Error(
              "state \\"" + state.name + "\\" actions[" + i + "] waitFor seletor " +
              JSON.stringify(acao.selector) + " não apareceu em 10s"
            );
          await esperar(100);
        }
        continue;
      }
      const el = unico(acao, i);
      el.scrollIntoView({ block: "center" });
      await esperar(60);
      if (acao.type === "click") {
        // Clique de usuário de verdade: biblioteca que ativa no
        // mousedown (Radix Tabs) ignora el.click() sintético — a
        // aba nunca abria e o estado capturava a tela base.
        el.focus?.();
        for (const kind of ["pointerdown", "mousedown", "pointerup", "mouseup"])
          el.dispatchEvent(new PointerEvent(kind, { bubbles: true, button: 0, pointerId: 1, pointerType: "mouse" }));
        el.click();
      }
      else if (acao.type === "hover") {
        for (const kind of ["pointerover", "mouseover", "pointerenter", "mouseenter"])
          el.dispatchEvent(new MouseEvent(kind, { bubbles: true }));
      } else if (acao.type === "focus") el.focus();
      else if (acao.type === "fill") {
        el.focus();
        const proto = el instanceof HTMLTextAreaElement
          ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
        if (setter) setter.call(el, acao.value ?? "");
        else el.value = acao.value ?? "";
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
      } else if (acao.type === "select") {
        el.value = acao.value ?? "";
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
      } else if (acao.type === "scroll") {
        el.scrollIntoView({ block: "start" });
      }
      await esperar(120);
    }
    // Scroll de mira (scrollIntoView pra clicar) não é estado:
    // sem ação scroll declarada, a captura nasce no topo — senão
    // o sticky grudado entra com y=scrollY e flutua no meio do
    // frame longo (cabeçalho sobre o Playground na prova mobile).
    if (!state.actions.some((acao) => acao.type === "scroll")) {
      window.scrollTo(0, 0);
      await esperar(120);
    }
    return { path: location.pathname, scrollY: window.scrollY };
  })()`;
}

// Extrator: árvore com retângulo/computed style (base antiga) +
// shadow DOM aberto, iframe mesma origem, canvas bitmap e mapa
// de limitação por nó (pseudo/shadow/iframe/canvas/clip-path/
// mask/filter/blend: capturado/aproximado/limitação).
function scriptExtrator(): string {
  // Lista única (CSS_PROPERTIES em core/css.ts): a lista extra que
  // vivia aqui (filter/backdrop/clip-path/blend/animação/layout)
  // fazia os outros caminhos de captura perderem essas props.
  const props = [...CSS_PROPERTIES];
  return `(() => {
    const props = ${JSON.stringify(props)};
    const ignorar = new Set(["script","style","link","meta","noscript","head","title"]);
    const uteis = ["src","alt","href","placeholder","type","value","rows","viewBox","d","cx","cy","r","rx","ry","x","y","x1","y1","x2","y2","points","width","height","fill-rule","aria-label","aria-current","aria-selected","aria-expanded","aria-pressed","aria-controls","role","name","min","max","step","checked"];
    const defaults = new Set(["", "none", "normal", "auto", "static", "visible", "0px", "1"]);
    // Valor com cara de default mas semântico: overflow-x:auto do
    // trilho/tabela era descartado como "auto" e o Figma vazava o
    // carrossel; idem white-space/visibility/min-*/z-index/opacity.
    const keepAlways = new Set([
      "display", "position", "overflow", "overflow-x", "overflow-y",
      "white-space", "visibility", "opacity", "z-index",
      "min-width", "min-height", "max-width", "max-height",
      "flex-basis", "flex-shrink", "width", "height",
      "top", "right", "bottom", "left",
      "grid-template-columns", "grid-template-rows",
      "grid-auto-columns", "grid-auto-rows",
      "align-items", "align-self", "align-content",
      "justify-content", "justify-self", "justify-items", "place-items",
      "text-transform", "letter-spacing", "line-height", "transform",
      "overflow-wrap", "word-break", "text-overflow",
    ]);
    const limitations = [];
    const MAX_LIMITACOES = 1000;
    let limitationsTotal = 0;
    function register(path, tag, feature, status, detail) {
      limitationsTotal++;
      if (limitations.length < MAX_LIMITACOES)
        limitations.push({ path, tag, feature, status, detail });
    }
    const reconhecidos = { monaco: 0, xterm: 0, pdf: 0, grafico: 0 };
    let animacoesTotal = 0;
    let animacoesInfinitas = 0;
    function metadadosAnimacao(el, path, tag) {
      let lista = [];
      try { lista = el.getAnimations(); } catch { return null; }
      if (!lista.length) return null;
      const metas = [];
      for (const a of lista.slice(0, 8)) {
        animacoesTotal++;
        const timing = a.effect?.getTiming?.() ?? {};
        const iter = timing.iterations;
        const infinita = iter === Infinity;
        if (infinita) animacoesInfinitas++;
        let keyframes = [];
        let truncados = 0;
        try {
          const brutos = a.effect?.getKeyframes?.() ?? [];
          truncados = Math.max(0, brutos.length - 8);
          keyframes = brutos.slice(0, 8).map((k) => {
            const propsK = {};
            for (const [chave, value] of Object.entries(k)) {
              if (["offset", "computedOffset", "easing", "composite"].includes(chave)) continue;
              if (Object.keys(propsK).length >= 8) break;
              propsK[chave] = String(value).slice(0, 120);
            }
            return {
              offset: typeof k.offset === "number" ? k.offset : null,
              ...(k.easing ? { easing: String(k.easing).slice(0, 80) } : {}),
              props: propsK,
            };
          });
        } catch {}
        metas.push({
          kind: a.constructor?.name || "Animation",
          name: a.animationName || a.transitionProperty || a.id || "",
          duracao: typeof timing.duration === "number" ? timing.duration : String(timing.duration ?? ""),
          delay: typeof timing.delay === "number" ? timing.delay : null,
          iterations: infinita ? "infinita" : (typeof iter === "number" ? iter : null),
          fill: timing.fill ?? null,
          // easing do efeito é linear por padrão; o declared mora
          // no computed style (animation/transition-timing-function).
          easing: (a.animationName
            ? getComputedStyle(el).animationTimingFunction
            : getComputedStyle(el).transitionTimingFunction) || timing.easing || null,
          direction: timing.direction ?? null,
          playState: a.playState,
          keyframes,
          ...(truncados ? { keyframesTruncados: truncados } : {}),
        });
        register(path, tag, "animation", infinita ? "limitacao" : "aproximado",
          infinita
            ? "animação infinita (" + (a.animationName || a.transitionProperty || "sem name") + "): metadados capturados, fim não existe pra seek; Figma não anima"
            : "animação (" + (a.animationName || a.transitionProperty || "sem name") + ") com metadados/keyframes capados no nó; Figma não anima");
      }
      if (lista.length > 8)
        register(path, tag, "animation", "limitacao",
          lista.length + " animações no nó, metadados capados em 8");
      return metas;
    }
    function reconhecer(el, tag) {
      // Papel declared pelo site (data-briefingjs-reconhecido="grafico"
      // num SVG manual, por exemplo): a árvore interna é desenho de
      // biblioteca/implementação, o conteúdo é papel+texto+caixa.
      const declared = el.getAttribute?.("data-briefingjs-reconhecido");
      if (declared) return declared;
      if (el.classList?.contains("monaco-editor")) return "monaco";
      if (el.classList?.contains("xterm")) return "xterm";
      // Fallback sem CDN do mesmo papel: textarea do editor e pre da
      // saída são o monaco/xterm degradados, com o mesmo texto — o
      // papel casa, a degradação fica nomeada no mapa de limitação.
      if (el.classList?.contains("editor-fallback")) return "monaco";
      if (el.classList?.contains("output-fallback")) return "xterm";
      if (el.classList?.contains("recharts-wrapper")) return "grafico";
      const kind = (el.getAttribute?.("type") || "").toLowerCase();
      const src = el.getAttribute?.("src") || el.getAttribute?.("data") || "";
      if ((tag === "embed" || tag === "object" || tag === "iframe") &&
          (kind === "application/pdf" || /\\.pdf(?:[?#]|$)/i.test(src))) return "pdf";
      if (el.classList?.contains("react-pdf__Document") ||
          el.classList?.contains("pdfViewer") || el.hasAttribute?.("data-pdf")) return "pdf";
      // pdfjs dos labs: canvas nu dentro de .pdf-corpo, sem
      // text layer — papel pdf, estado gravado nos atributos.
      if (el.classList?.contains("pdf-corpo")) return "pdf";
      return null;
    }
    function textoReconhecido(el, kind) {
      // Texto declared pelo site (data-briefingjs-texto) manda: a
      // view-lines do Monaco só tem as linhas renderizadas, com
      // wrap — conteúdo é o modelo, não a janela virtualizada.
      // Atributo do site: data-briefingjs-text, com o nome legado
      // data-briefingjs-texto ainda reconhecido na entrada.
      const declared =
        el.getAttribute?.("data-briefingjs-text") ||
        el.getAttribute?.("data-briefingjs-texto") ||
        el.closest?.("[data-briefingjs-text]")?.getAttribute("data-briefingjs-text") ||
        el.closest?.("[data-briefingjs-texto]")?.getAttribute("data-briefingjs-texto");
      if (declared) return declared.slice(0, 20000);
      if (kind === "monaco") {
        try {
          const editores = window.monaco?.editor?.getEditors?.() || [];
          for (const editor of editores) {
            const dom = editor.getDomNode?.();
            if (dom && (dom === el || el.contains(dom) || dom.contains(el))) {
              const value = editor.getModel?.()?.getValue?.();
              if (value) return value.slice(0, 20000);
            }
          }
        } catch {}
      }
      if (kind === "grafico" || kind === "grafo") {
        // Rótulo/valor do gráfico: ordem é layout (eixo × barra ×
        // legenda muda entre SVG manual e recharts), conteúdo é o
        // multiset de tokens — canônico ordenado, declared.
        // Elemento <text> do SVG é o rótulo: innerText concatena
        // sem separador em algumas stacks. Token por elemento.
        const labels = [...el.querySelectorAll("text")]
          .map((n) => n.textContent || "")
          .filter(Boolean);
        const bruto = labels.length
          ? labels.join(" ")
          : el.innerText || el.textContent || "";
        return bruto.split(/\\s+/).filter(Boolean).sort().join(" ").slice(0, 20000);
      }
      const seletor = kind === "monaco" ? ".view-lines"
        : kind === "xterm" ? ".xterm-rows"
        : ".textLayer";
      const partes = [...el.querySelectorAll(seletor)]
        .map((n) => n.innerText || n.textContent || "")
        .filter(Boolean);
      const text = (partes.join("\\n") || el.value || el.innerText || el.getAttribute?.("aria-label") || "")
        .replace(/\\n{3,}/g, "\\n\\n").trim();
      return text.slice(0, 20000);
    }
    function estilosDe(cs) {
      const styles = {};
      for (const p of props) {
        const v = cs.getPropertyValue(p).trim();
        if (!v) continue;
        if (defaults.has(v) && !keepAlways.has(p)) continue;
        styles[p] = v;
      }
      return styles;
    }
    function marcarLimitacoes(el, cs, path, tag, no) {
      const marcas = [];
      const checar = (value, feature, label) => {
        if (value && value !== "none" && value !== "normal") {
          register(path, tag, feature, "aproximado",
            label + " (" + value.slice(0, 80) + ") vai como estilo do nó; o Figma não tem equivalente fiel");
          marcas.push(feature + ":aproximado");
        }
      };
      checar(cs.clipPath, "clip-path", "clip-path");
      checar(cs.maskImage || cs.webkitMaskImage, "mask", "mask");
      // Blur puro tem equivalente fiel no .fig (BACKGROUND/
      // FOREGROUND_BLUR, gate fig.effects): capturado, não
      // aproximado. Outra função de filter segue limitação.
      const checarBlur = (value, label) => {
        if (!value || value === "none" || value === "normal") return;
        if (/^blur(s*[d.]+(px|rem|em)?s*)$/.test(value.trim())) {
          register(path, tag, "filter", "capturado",
            label + " (" + value.slice(0, 80) + ") vira effect de blur no .fig");
          marcas.push("filter:capturado");
        } else checar(value, "filter", label);
      };
      checarBlur(cs.filter, "filter");
      checarBlur(cs.backdropFilter, "backdrop-filter");
      checar(cs.mixBlendMode, "blend", "mix-blend-mode");
      checar(cs.backgroundBlendMode, "blend", "background-blend-mode");
      if (marcas.length) {
        no.attributes = { ...(no.attributes ?? {}), "data-briefingjs-limitacao": marcas.join(",") };
      }
    }
    function pseudo(el, qual, retPai, path) {
      let cs;
      try { cs = getComputedStyle(el, "::" + qual); } catch { return null; }
      const conteudo = cs.content;
      const temConteudo = conteudo && conteudo !== "none" && conteudo !== "normal";
      const temFundo = cs.backgroundImage !== "none" || (cs.backgroundColor !== "rgba(0, 0, 0, 0)" && cs.backgroundColor !== "transparent");
      const width = parseFloat(cs.width) || 0;
      const height = parseFloat(cs.height) || 0;
      if ((!temConteudo && !temFundo) || (width === 0 && height === 0)) return null;
      if (cs.display === "none") return null;
      register(path, "::" + qual, "pseudo", "capturado",
        "pseudo-elemento ::" + qual + " capturado como nó (retângulo estimado do computed style)");
      const text = temConteudo ? conteudo.replace(/^["']|["']$/g, "") : "";
      const esquerda = parseFloat(cs.left);
      const topo = parseFloat(cs.top);
      const no = {
        tag: "::" + qual,
        classes: [],
        styles: estilosDe(cs),
        rect: {
          x: retPai.x + (Number.isFinite(esquerda) ? esquerda : (retPai.width - width) / 2),
          y: retPai.y + (Number.isFinite(topo) ? topo : (retPai.height - height) / 2),
          width, height,
        },
        children: [],
        attributes: { "data-pseudo": qual },
      };
      if (text && text !== '""') no.text = text;
      return no;
    }
    // Pseudo-elemento não tem getBoundingClientRect: a posição sai
    // do layout do pai. Centralizar no pai (estimativa antiga)
    // punha o ponto do monograma no centro do terminal, o cursor
    // no meio do texto, as bolinhas da janela sobre o título e o
    // ▶ sobre "Rodar" no Figma real. Absoluto usa left/right/
    // top/bottom; em fluxo, ::before é o primeiro item e ::after
    // o último (flex linha/coluna, bloco, inline), com margem,
    // gap, padding e alinhamento do pai.
    function placePseudo(node, which, el, parentStyle, parentRect, siblings) {
      if (!node) return;
      let style;
      try { style = getComputedStyle(el, "::" + which); } catch { return; }
      const width = node.rect.width;
      const height = node.rect.height;
      if (parentRect.width === 0 && parentRect.height === 0) {
        node.rect = { x: 0, y: 0, width: width, height: height };
        return;
      }
      const pxOf = (value) => {
        const parsed = parseFloat(value);
        return Number.isFinite(parsed) ? parsed : 0;
      };
      const margin = {
        left: pxOf(style.marginLeft), right: pxOf(style.marginRight),
        top: pxOf(style.marginTop), bottom: pxOf(style.marginBottom),
      };
      const pad = {
        left: pxOf(parentStyle.paddingLeft), right: pxOf(parentStyle.paddingRight),
        top: pxOf(parentStyle.paddingTop), bottom: pxOf(parentStyle.paddingBottom),
      };
      const border = {
        left: pxOf(parentStyle.borderLeftWidth), right: pxOf(parentStyle.borderRightWidth),
        top: pxOf(parentStyle.borderTopWidth), bottom: pxOf(parentStyle.borderBottomWidth),
      };
      const content = {
        x: parentRect.x + border.left + pad.left,
        y: parentRect.y + border.top + pad.top,
        width: Math.max(0, parentRect.width - border.left - border.right - pad.left - pad.right),
        height: Math.max(0, parentRect.height - border.top - border.bottom - pad.top - pad.bottom),
      };
      const display = parentStyle.display;
      const isFlex = display === "flex" || display === "inline-flex";
      const isGrid = display === "grid" || display === "inline-grid";
      const rowDirection = parentStyle.flexDirection !== "column" &&
        parentStyle.flexDirection !== "column-reverse";
      // Chromium serializa align-items:flex-end como "flow-end"
      // no computed style: aceitar so flex-end/end punha o ponto
      // do monograma no topo do pai. align-self vence o pai.
      const isEndAlign = (value) =>
        ["flex-end", "end", "flow-end", "self-end"].includes(
          String(value || "").trim(),
        );
      const alignSelf = style.alignSelf;
      const align =
        alignSelf && alignSelf !== "auto" ? alignSelf : parentStyle.alignItems;
      const justify = parentStyle.justifyContent;
      const placeItems = parentStyle.placeItems || "";
      const centeredCross =
        align === "center" ||
        align === "self-center" ||
        placeItems.includes("center");
      const endCross = isEndAlign(align);
      // Texto direto do pai (botão "Rodar" sem elemento filho):
      // o Range dá o retângulo real do glifo.
      let textRect = null;
      for (const child of el.childNodes) {
        if (child.nodeType !== 3 || !child.textContent.trim()) continue;
        try {
          const range = document.createRange();
          range.selectNodeContents(child);
          const rect = range.getBoundingClientRect();
          if (rect.width > 0) {
            textRect = {
              x: rect.x + window.scrollX, y: rect.y + window.scrollY,
              width: rect.width, height: rect.height,
            };
          }
        } catch {}
        break;
      }
      const visibleSiblings = siblings.filter((sibling) =>
        !sibling.hidden && sibling.rect &&
        (sibling.rect.width > 0 || sibling.rect.height > 0));
      const siblingRects = visibleSiblings.map((sibling) => sibling.rect);
      if (textRect && siblingRects.length === 0) siblingRects.push(textRect);
      const rightEdge = siblingRects.length
        ? Math.max(...siblingRects.map((rect) => rect.x + rect.width)) : null;
      const bottomEdge = siblingRects.length
        ? Math.max(...siblingRects.map((rect) => rect.y + rect.height)) : null;
      const gapX = pxOf(parentStyle.columnGap);
      const gapY = pxOf(parentStyle.rowGap);
      let x = null;
      let y = null;
      if (style.position === "absolute" || style.position === "fixed") {
        const left = parseFloat(style.left);
        const right = parseFloat(style.right);
        const top = parseFloat(style.top);
        const bottom = parseFloat(style.bottom);
        if (Number.isFinite(left)) x = parentRect.x + border.left + left + margin.left;
        else if (Number.isFinite(right))
          x = parentRect.x + parentRect.width - border.right - right - width - margin.right;
        if (Number.isFinite(top)) y = parentRect.y + border.top + top + margin.top;
        else if (Number.isFinite(bottom))
          y = parentRect.y + parentRect.height - border.bottom - bottom - height - margin.bottom;
        // Sem left/right (anel do hero): o grid/flex do pai centra.
        if (x === null)
          x = justify === "center" || placeItems.includes("center") || isGrid
            ? parentRect.x + (parentRect.width - width) / 2
            : content.x + margin.left;
        if (y === null)
          y = centeredCross || isGrid
            ? parentRect.y + (parentRect.height - height) / 2
            : content.y + margin.top;
      } else if (isFlex && rowDirection) {
        if (which === "before") {
          x = content.x + margin.left;
          if (justify === "center" && rightEdge !== null) {
            const total = rightEdge - content.x + gapX + width + margin.left + margin.right;
            x = content.x + Math.max(0, (content.width - total) / 2) + margin.left;
          } else if (isEndAlign(justify) && rightEdge !== null) {
            x = content.x + content.width - (rightEdge - content.x) - gapX - width - margin.right;
          }
        } else {
          x = rightEdge !== null
            ? rightEdge + gapX + margin.left
            : content.x + margin.left;
          if (justify === "center" && rightEdge === null)
            x = content.x + (content.width - width) / 2;
        }
        y = centeredCross
          ? content.y + (content.height - height) / 2
          : endCross
            ? content.y + content.height - height - margin.bottom
            : content.y + margin.top;
      } else if (isFlex && !rowDirection) {
        y = which === "before"
          ? content.y + margin.top
          : bottomEdge !== null
            ? bottomEdge + gapY + margin.top
            : content.y + margin.top;
        x = centeredCross
          ? content.x + (content.width - width) / 2
          : endCross
            ? content.x + content.width - width - margin.right
            : content.x + margin.left;
      } else if (isGrid) {
        x = placeItems.includes("center") || justify === "center"
          ? content.x + (content.width - width) / 2
          : content.x + margin.left;
        y = centeredCross
          ? content.y + (content.height - height) / 2
          : content.y + margin.top;
      } else if (style.display === "block" || style.display === "list-item") {
        // Bloco em fluxo (cursor do terminal): depois do conteúdo.
        x = content.x + margin.left;
        y = which === "before"
          ? content.y + margin.top
          : bottomEdge !== null
            ? bottomEdge + margin.top
            : content.y + margin.top;
      } else {
        // Inline: ::before antes do texto, ::after depois dele.
        if (which === "before") {
          x = content.x + margin.left;
          y = siblingRects.length
            ? siblingRects[0].y + Math.max(0, (siblingRects[0].height - height) / 2)
            : content.y + margin.top;
        } else {
          x = rightEdge !== null ? rightEdge + margin.left : content.x + margin.left;
          y = siblingRects.length
            ? siblingRects[0].y + Math.max(0, (siblingRects[0].height - height) / 2)
            : content.y + margin.top;
        }
      }
      node.rect = { x, y, width: width, height: height };
    }
    // context.hidden: ancestral display:none/clone — filho não
    // volta a ser visível (visibility, ao contrário, pode ser
    // reaberta pelo filho e vale pelo computed de cada nó).
    // context.clip: caixa de recorte dos ancestrais com overflow
    // hidden/clip/auto/scroll, pra marcar quem o navegador recorta.
    // Quebra de linha real, palavra a palavra via Range: sem ela o
    // Figma requebra com a métrica da fonte dele dentro da caixa
    // medida com a fonte do ambiente e inventa linha sobre o bloco
    // seguinte. Com \\n explícito a altura é linhas capturadas.
    function textoComQuebras(noTexto, whiteSpace, lineHeight) {
      const bruto = noTexto.textContent || "";
      const colapsado = bruto.replace(/\\s+/g, " ").trim();
      if (!colapsado || /^(pre|pre-wrap|pre-line|break-spaces)$/.test(whiteSpace || ""))
        return colapsado;
      const palavras = [...bruto.matchAll(/\\S+/g)];
      if (palavras.length < 2) return colapsado;
      // Só multilinha paga Range por palavra: uma linha não tem
      // quebra pra travar e o custo derrubava a captura inteira.
      const faixaToda = document.createRange();
      faixaToda.selectNodeContents(noTexto);
      const altura = faixaToda.getBoundingClientRect().height;
      const lh = parseFloat(lineHeight || "");
      if (Number.isFinite(lh) && lh > 0 && altura <= lh * 1.6)
        return colapsado;
      const faixa = document.createRange();
      const linhas = [];
      let topoAtual = null;
      for (const palavra of palavras) {
        const inicio = palavra.index || 0;
        faixa.setStart(noTexto, inicio);
        faixa.setEnd(noTexto, inicio + palavra[0].length);
        const r = faixa.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) {
          if (!linhas.length) linhas.push(palavra[0]);
          else linhas[linhas.length - 1] += " " + palavra[0];
          continue;
        }
        const tolerancia = Math.max(2, r.height * 0.4);
        if (topoAtual === null || r.top > topoAtual + tolerancia) {
          linhas.push(palavra[0]);
          topoAtual = r.top;
        } else {
          linhas[linhas.length - 1] += " " + palavra[0];
        }
      }
      return linhas.length > 1 ? linhas.join("\\n") : colapsado;
    }
    function converter(el, path, deslocX, deslocY, context) {
      const ctx = context ?? { hidden: false, clip: null };
      const tag = el.tagName.toLowerCase();
      if (ignorar.has(tag)) return null;
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      const displayNone = cs.display === "none";
      // display:none não tem caixa: retângulo 0,0,0,0 sempre.
      // Somar o scroll inventava y=scrollY pro menu fechado e a
      // geometria do oculto mudava conforme o estado capturado.
      // Fixed vive na viewport e sticky grudado também: somar o
      // scroll inventava y=scrollY e o cabeçalho flutuava no meio
      // da página longa. Fixed nasce na coordenada da viewport;
      // sticky grudado (rect colado no top declarado com scroll)
      // volta pra posição natural do documento (offsetParent).
      const stickyTop = Number.parseFloat(cs.top);
      const stuck =
        cs.position === "sticky" &&
        window.scrollY > 0 &&
        Number.isFinite(stickyTop) &&
        r.y <= stickyTop + 1;
      let naturalY = null;
      if (stuck) {
        let acc = 0;
        let cursor = el;
        while (cursor && cursor !== document.body) {
          acc += cursor.offsetTop || 0;
          cursor = cursor.offsetParent;
        }
        naturalY = acc;
      }
      const rect = displayNone || (ctx.hidden && r.width === 0 && r.height === 0)
        ? { x: 0, y: 0, width: 0, height: 0 }
        : {
            x: r.x + (cs.position === "fixed" ? 0 : window.scrollX) + deslocX,
            y: (cs.position === "fixed"
              ? r.y
              : naturalY !== null
                ? naturalY
                : r.y + window.scrollY) + deslocY,
            width: r.width, height: r.height,
          };
      const isClone = Boolean(el.hasAttribute?.("data-briefingjs-clone"));
      const hardHidden = ctx.hidden || displayNone || isClone ||
        (tag === "dialog" && !el.open);
      const offDocument = !hardHidden &&
        (rect.x + rect.width <= 0 || rect.y + rect.height <= 0);
      // Caixa de recorte pros filhos: overflow que recorta/rola
      // limita o eixo; visible não limita (o pai pode limitar).
      const clipsAxis = (v) => v === "hidden" || v === "clip" || v === "auto" || v === "scroll";
      let clip = ctx.clip;
      if (!hardHidden && (clipsAxis(cs.overflowX) || clipsAxis(cs.overflowY))) {
        clip = {
          x1: clipsAxis(cs.overflowX)
            ? Math.max(ctx.clip?.x1 ?? -Infinity, rect.x)
            : (ctx.clip?.x1 ?? -Infinity),
          x2: clipsAxis(cs.overflowX)
            ? Math.min(ctx.clip?.x2 ?? Infinity, rect.x + rect.width)
            : (ctx.clip?.x2 ?? Infinity),
          y1: clipsAxis(cs.overflowY)
            ? Math.max(ctx.clip?.y1 ?? -Infinity, rect.y)
            : (ctx.clip?.y1 ?? -Infinity),
          y2: clipsAxis(cs.overflowY)
            ? Math.min(ctx.clip?.y2 ?? Infinity, rect.y + rect.height)
            : (ctx.clip?.y2 ?? Infinity),
        };
      }
      const childCtx = { hidden: hardHidden, clip };
      const children = [];
      const caminhoFilho = () =>
        path === "" ? String(children.length) : path + "." + children.length;
      const antes = pseudo(el, "before", rect, caminhoFilho());
      if (antes) {
        if (hardHidden) antes.hidden = true;
        children.push(antes);
      }
      const temElemento = el.children.length > 0;
      // Shadow sem <slot>: o light DOM não é renderizado (texto de
      // reserva do bruno-status sobrepunha o texto do shadow no
      // rodapé). Com slot, light DOM entra como filho achatado.
      const shadow = el.shadowRoot ?? null;
      const shadowHasSlot = shadow ? Boolean(shadow.querySelector("slot")) : false;
      const converterFilhos = (root, dx, dy, textAsSpan) => {
        for (const filho of root.childNodes) {
          if (filho.nodeType === 3) {
            const text = textoComQuebras(filho, cs.whiteSpace, cs.lineHeight);
            if (text && (temElemento || textAsSpan)) {
              // Range sem o espaço das pontas: "<span>01</span> visão"
              // no HTML e o mesmo texto via JSX têm o espaço em nós
              // diferentes; incluir o espaço inicial no retângulo
              // inventava divergência geométrica entre stacks.
              const bruto = filho.textContent;
              const inicio = bruto.length - bruto.trimStart().length;
              const fim = bruto.trimEnd().length;
              const faixa = document.createRange();
              faixa.setStart(filho, inicio);
              faixa.setEnd(filho, fim);
              const fr = faixa.getBoundingClientRect();
              const spanTexto = {
                tag: "span", classes: [],
                styles: {
                  color: cs.color, "font-family": cs.fontFamily,
                  "font-size": cs.fontSize, "font-weight": cs.fontWeight,
                  "line-height": cs.lineHeight, "letter-spacing": cs.letterSpacing,
                  "white-space": cs.whiteSpace, visibility: cs.visibility,
                  "text-transform": cs.textTransform,
                  "overflow-wrap": cs.overflowWrap, "word-break": cs.wordBreak,
                  display: "inline",
                },
                rect: hardHidden || (fr.width === 0 && fr.height === 0)
                  ? { x: 0, y: 0, width: 0, height: 0 }
                  : {
                      x: fr.x + window.scrollX + dx, y: fr.y + window.scrollY + dy,
                      width: fr.width, height: fr.height,
                    },
                text, children: [],
              };
              if (hardHidden || cs.visibility === "hidden" || cs.visibility === "collapse")
                spanTexto.hidden = true;
              children.push(spanTexto);
            }
            continue;
          }
          if (filho.nodeType !== 1) continue;
          const convertido = converter(filho, caminhoFilho(), dx, dy, childCtx);
          if (convertido) children.push(convertido);
        }
      };
      let imagemCanvas = null;
      const reconhecido = reconhecer(el, tag);
      let textoColapsado = null;
      if (reconhecido) {
        // Monaco/xterm/PDF: colapsa a árvore interna (milhares de
        // spans/canvas) num nó só, extrai o texto e declara
        // aproximado — nunca finge nó fiel do editor/terminal/PDF.
        reconhecidos[reconhecido] = (reconhecidos[reconhecido] || 0) + 1;
        textoColapsado = textoReconhecido(el, reconhecido);
        // PDF renderizado em canvas (pdfjs dos labs): colapsar
        // sem o bitmap deixava o miolo vazio — texto extraido e
        // so a barra de ferramentas. O canvas visivel da pagina
        // viaja como bitmap do no, igual ao canvas nu.
        if (reconhecido === "pdf" && !hardHidden) {
          const canvasPdf = el.querySelector?.("canvas");
          const rectPdf = canvasPdf?.getBoundingClientRect?.();
          if (canvasPdf && rectPdf && rectPdf.width > 0 && rectPdf.height > 0) {
            try {
              const data = canvasPdf.toDataURL("image/png");
              imagemCanvas = {
                src: "canvas:" + path, kind: "png",
                width: canvasPdf.width, height: canvasPdf.height,
                data: data.split(",")[1] ?? "",
              };
            } catch {
              register(path, tag, "canvas", "limitacao",
                "canvas do PDF contaminado (cross-origin): so o texto foi capturado");
            }
          }
        }
        register(path, tag, reconhecido, "aproximado",
          reconhecido + " reconhecido e colapsado: text extraído (" +
          textoColapsado.length + " chars, teto 20000), árvore interna não vira nós; " +
          "handler src/libs emite frame fiel do conteúdo extraído, render interno (highlight/ANSI/layout) segue aproximado");
      } else if (tag === "canvas" && !hardHidden && rect.width > 0 && rect.height > 0) {
        // Canvas oculto/0x0 não anexa bitmap: o default 300x150
        // transparente de canvas nunca desenhado (aba jogo fora
        // do estado) pintava o símbolo e o override nunca trocava.
        try {
          const data = el.toDataURL("image/png");
          imagemCanvas = {
            src: "canvas:" + path, kind: "png",
            width: el.width, height: el.height,
            data: data.split(",")[1] ?? "",
          };
          register(path, tag, "canvas", "aproximado",
            "canvas capturado como bitmap PNG do instante congelado; desenho vetorial/interativo não vira nó");
        } catch {
          register(path, tag, "canvas", "limitacao",
            "canvas contaminado (cross-origin): só o retângulo foi capturado");
        }
      } else if (tag === "iframe") {
        let doc = null;
        try { doc = el.contentDocument; } catch { doc = null; }
        if (doc?.body) {
          register(path, tag, "iframe", "capturado",
            "iframe mesma origin atravessado com deslocamento do retângulo");
          converterFilhos(doc.body, rect.x - window.scrollX, rect.y - window.scrollY, false);
        } else {
          register(path, tag, "iframe", "limitacao",
            "iframe cross-origin ou sem documento acessível: só o retângulo foi capturado");
        }
      } else {
        // Filhos do fixed/sticky grudado herdam a mesma correção:
        // sem o deslocamento, o pai volta ao topo e os filhos
        // continuam flutuando em y+scrollY.
        const childShiftY =
          cs.position === "fixed" || naturalY !== null
            ? rect.y - (r.y + window.scrollY + deslocY)
            : 0;
        const childShiftX =
          cs.position === "fixed" ? -window.scrollX : 0;
        if (!shadow || shadowHasSlot)
          converterFilhos(el, deslocX + childShiftX, deslocY + childShiftY, Boolean(shadow));
        if (shadow) {
          register(path, tag, "shadow-dom", "capturado",
            "shadow DOM aberto atravessado; styles herdados do host");
          converterFilhos(shadow, deslocX + childShiftX, deslocY + childShiftY, false);
        } else if (tag.includes("-") && el.children.length === 0 && !el.textContent?.trim()) {
          register(path, tag, "shadow-dom", "limitacao",
            "custom element sem children visíveis: shadow fechado (ou vazio) não é inspecionável");
        }
      }
      const depois = pseudo(el, "after", rect, caminhoFilho());
      if (depois) {
        if (hardHidden) depois.hidden = true;
        children.push(depois);
      }
      // Posição do pseudo pelo layout do pai, agora que os irmãos
      // reais já têm retângulo (antes era o centro do pai).
      const irmaosReais = children.filter((filho) => filho !== antes && filho !== depois);
      placePseudo(antes, "before", el, cs, rect, irmaosReais);
      placePseudo(depois, "after", el, cs, rect, irmaosReais);
      const textoDireto = [...el.childNodes]
        .filter((n) => n.nodeType === 3)
        .map((n) => textoComQuebras(n, cs.whiteSpace, cs.lineHeight))
        .filter(Boolean)
        .join(" ");
      const no = { tag, classes: [...el.classList], styles: estilosDe(cs), rect, children };
      if (el.id) no.id = el.id;
      // [hidden] com display forçado por CSS está visível no
      // navegador: quem manda é o computed, não o atributo.
      if (hardHidden || cs.visibility === "hidden" || cs.visibility === "collapse")
        no.hidden = true;
      // Fora do documento (medição de biblioteca, aria-container do
      // monaco em x=-15985, span de medição do recharts em y=-20000):
      // não é front visível em nenhuma tela. Não propaga: filho
      // absoluto pode voltar pra página.
      if (offDocument) no.hidden = true;
      if (textoColapsado) no.text = textoColapsado;
      // Host com shadow: texto do light DOM é reserva/slot, nunca
      // texto direto do host (senão duplica sobre o shadow).
      else if (textoDireto && !temElemento && !shadow) no.text = textoDireto;
      const metasAnimacao = metadadosAnimacao(el, path, tag);
      if (metasAnimacao) no.animations = metasAnimacao;
      if (tag === "img") no.text = el.alt || el.getAttribute("src") || "";
      if (tag === "input" || tag === "textarea") {
        const value = el.value || el.placeholder;
        if (value) no.text = value;
      }
      const attributes = {};
      for (const a of el.attributes) {
        if (a.name.startsWith("data-") || uteis.includes(a.name)) attributes[a.name] = a.value;
      }
      if (reconhecido) attributes["data-briefingjs-reconhecido"] = reconhecido;
      // Lib state for src/libs handlers: Monaco language/theme/
      // selection from the live editor, xterm cursor from the
      // cursor layer; absence stays absent (handler defaults).
      if (reconhecido === "monaco") {
        try {
          const editores = window.monaco?.editor?.getEditors?.() || [];
          for (const editor of editores) {
            const dom = editor.getDomNode?.();
            if (dom && (dom === el || el.contains(dom) || dom.contains(el))) {
              const idioma = editor.getModel?.()?.getLanguageId?.();
              if (idioma) attributes["data-briefingjs-lib-language"] = idioma;
              const selecao = editor.getSelection?.();
              if (selecao) attributes["data-briefingjs-lib-selection"] =
                [selecao.startLineNumber, selecao.startColumn,
                 selecao.endLineNumber, selecao.endColumn].join(",");
            }
          }
        } catch {}
        for (const tema of ["vs-dark", "vs", "hc-black", "hc-light"])
          if (el.classList?.contains(tema))
            attributes["data-briefingjs-lib-theme"] = tema;
      }
      if (reconhecido === "xterm") {
        const linhas = el.querySelectorAll(".xterm-rows > div").length;
        if (linhas) attributes["data-briefingjs-lib-cursor-row"] = String(linhas - 1);
      }
      // Lib state for chart/graph/pdf handlers: real series,
      // counts, focus, zoom and page, not sorted label tokens.
      if (reconhecido === "grafico") {
        try {
          const textos = [...el.querySelectorAll("text")].map((n) => ({
            text: (n.textContent || "").trim(),
            x: parseFloat(n.getAttribute("x") || "NaN"),
          })).filter((t) => t.text);
          const valores = textos.filter((t) => /^\\d+(\\.\\d+)?$/.test(t.text));
          const rotulos = textos.filter((t) => !/^\\d+(\\.\\d+)?$/.test(t.text));
          const serie = rotulos.map((rotulo) => {
            let melhor = null;
            for (const valor of valores) {
              const distancia = Math.abs(valor.x - rotulo.x);
              if (!melhor || distancia < melhor.distancia)
                melhor = { distancia, value: parseFloat(valor.text) };
            }
            return { label: rotulo.text, value: melhor ? melhor.value : 0 };
          }).filter((d) => d.value > 0);
          if (serie.length)
            attributes["data-briefingjs-lib-series"] = JSON.stringify(serie).slice(0, 4000);
        } catch {}
      }
      if (reconhecido === "grafo") {
        try {
          const nos = el.querySelectorAll("g.no, circle").length;
          const arestas = el.querySelectorAll("#grafo-arestas > *, g.arestas > *, line").length;
          if (nos) attributes["data-briefingjs-lib-node-count"] = String(nos);
          if (arestas) attributes["data-briefingjs-lib-edge-count"] = String(arestas);
          const rotulos = [...el.querySelectorAll("text")]
            .map((n) => (n.textContent || "").trim()).filter(Boolean);
          if (rotulos.length)
            attributes["data-briefingjs-lib-labels"] =
              JSON.stringify(rotulos.slice(0, 200)).slice(0, 8000);
          const foco = el.querySelector(".selecionado text, .atual")?.textContent?.trim();
          if (foco) attributes["data-briefingjs-lib-focused"] = foco.slice(0, 200);
          const mundo = el.querySelector("#grafo-mundo, g");
          const escala = /scale\\(([\\d.]+)\\)/.exec(mundo?.getAttribute("transform") || "");
          if (escala) attributes["data-briefingjs-lib-zoom"] = escala[1];
        } catch {}
      }
      if (reconhecido === "pdf") {
        try {
          const indicador = /^(\\d+)\\s*\\/\\s*(\\d+)$/.exec(
            (el.parentElement?.textContent || "").match(/\\d+\\s*\\/\\s*\\d+/)?.[0] || "");
          if (indicador) {
            attributes["data-briefingjs-lib-page"] = indicador[1];
            attributes["data-briefingjs-lib-total-pages"] = indicador[2];
          }
          const canvasPdf = el.querySelector("canvas");
          const transform = canvasPdf?.style?.transform || "";
          const escala = /scale\\(([\\d.]+)\\)/.exec(transform);
          if (escala) attributes["data-briefingjs-lib-zoom"] = escala[1];
          // Geometria interna relativa ao corpo: o colapso apaga
          // canvas/controles, sem o rect medido a pagina nascia
          // encostada a esquerda e a toolbar em 0,0 coberta
          // (Bruno, 2026-12-29). Handler posiciona pelo medido.
          const corpo = el.getBoundingClientRect();
          const relativo = (alvo) => {
            if (!alvo) return null;
            const r = alvo.getBoundingClientRect();
            if (r.width <= 0 || r.height <= 0) return null;
            return [r.x - corpo.x, r.y - corpo.y, r.width, r.height]
              .map((v) => Math.round(v * 100) / 100).join(",");
          };
          const paginaRect = relativo(canvasPdf);
          if (paginaRect)
            attributes["data-briefingjs-lib-page-rect"] = paginaRect;
          const controles = el.querySelector(".pdf-controles");
          const controlesRect = relativo(controles);
          if (controlesRect) {
            attributes["data-briefingjs-lib-controls-rect"] = controlesRect;
            const opacidade = parseFloat(
              getComputedStyle(controles).opacity || "0");
            attributes["data-briefingjs-lib-controls-visible"] =
              String(opacidade > 0.05);
          }
        } catch {}
      }
      // Markdown/carousel/canvas keep their DOM (no collapse);
      // role + state ride in attributes for src/libs handlers.
      if (!reconhecido && (el.classList?.contains("markdown-saida") ||
          el.classList?.contains("markdown-body")))
        attributes["data-briefingjs-reconhecido"] = "markdown";
      if (!reconhecido && (el.classList?.contains("carrossel-trilho") ||
          el.classList?.contains("embla__container") || el.id === "carrossel-trilho")) {
        attributes["data-briefingjs-reconhecido"] = "carrossel";
        try {
          const itens = [...el.querySelectorAll(".carrossel-item, .embla__slide")];
          const caixa = el.getBoundingClientRect();
          const ativo = itens.findIndex((item) => {
            const r = item.getBoundingClientRect();
            return r.right > caixa.left + 1 && r.left < caixa.right - 1;
          });
          if (ativo >= 0)
            attributes["data-briefingjs-lib-active-index"] = String(ativo);
        } catch {}
      }
      if (tag === "canvas" && !reconhecido) {
        attributes["data-briefingjs-reconhecido"] = "canvas";
        try {
          const painel = el.closest?.("[data-painel]");
          const pontos = painel?.querySelector("#jogo-pontos")?.textContent?.trim();
          if (pontos && /^\\d+$/.test(pontos))
            attributes["data-briefingjs-lib-score"] = pontos;
        } catch {}
      }
      // Recortado pelo overflow do ancestral (item do carrossel
      // fora do trilho, tabela larga no wrap): continua no bundle
      // como conteúdo rolável, marcado — quem emite recorta pelo
      // overflow capturado, não vaza nem some com o nó.
      if (!hardHidden && ctx.clip && rect.width > 0 && rect.height > 0) {
        // Tolerancia de 1px: scroll fracionario do trilho
        // marcava partial o item inteiro visivel por 0,4px.
        const eps = 1;
        const fora = rect.x + rect.width <= ctx.clip.x1 + eps ||
          rect.x >= ctx.clip.x2 - eps ||
          rect.y + rect.height <= ctx.clip.y1 + eps ||
          rect.y >= ctx.clip.y2 - eps;
        const cruza = rect.x < ctx.clip.x1 - eps ||
          rect.x + rect.width > ctx.clip.x2 + eps ||
          rect.y < ctx.clip.y1 - eps ||
          rect.y + rect.height > ctx.clip.y2 + eps;
        if (fora) attributes["data-briefingjs-clipped"] = "true";
        else if (cruza) attributes["data-briefingjs-clipped"] = "partial";
      }
      if (Object.keys(attributes).length) no.attributes = attributes;
      if (imagemCanvas) no.image = imagemCanvas;
      marcarLimitacoes(el, cs, path, tag, no);
      return no;
    }
    // Theme só do projeto (issue #4): variável de biblioteca
    // (@layer theme/properties do Tailwind, --tw-*, Monaco, Radix)
    // é separada e contada, nunca varrida como theme — era a
    // contaminação dos 1670 tokens. Override sem layer do projeto
    // promove a variável (o --font-sans do labs/tanstack).
    const declarations = new Map();
    const lightMarker = /\\[data-(?:tema|theme|mode|color-scheme)\\s*=\\s*["']?(?:claro|light)["']?\\]|\\.(?:light|claro)\\b/i;
    const darkMarker = /\\[data-(?:tema|theme|mode|color-scheme)\\s*=\\s*["']?(?:escuro|dark)["']?\\]|\\.(?:dark|escuro)\\b/i;
    const prefixoBiblioteca = /^--(tw|vscode|monaco|radix)-/;
    const camadaBiblioteca = /^(theme|properties)(\\.|$)/;
    const andarRegras = (rules, esquema, layer) => {
      for (const regra of rules) {
        // Regra de estilo também tem cssRules (nesting, vazio):
        // só desce em regra de grupo, sem selectorText.
        if (regra.cssRules && !regra.selectorText) {
          const media = /prefers-color-scheme\\s*:\\s*(dark|light)/i.exec(regra.conditionText || "");
          const layerName = regra.name
            ? (layer ? layer + "." + regra.name : regra.name)
            : layer;
          andarRegras(regra.cssRules, media ? (media[1] === "dark" ? "dark" : "light") : esquema, layerName);
          continue;
        }
        if (!regra.selectorText || !regra.style) continue;
        const vars = {};
        for (const name of regra.style) if (name.startsWith("--")) vars[name] = regra.style.getPropertyValue(name).trim();
        if (!Object.keys(vars).length) continue;
        for (const seletor of regra.selectorText.split(",")) {
          const s = seletor.trim();
          const target = esquema === "light" || lightMarker.test(s) ? "light"
            : esquema === "dark" || darkMarker.test(s) ? "dark"
            : s === ":root" || s === "html" || s === ":host" ? "base"
            // @layer properties declara --tw-* em *: conta como
            // biblioteca separada, fora do theme.
            : layer && camadaBiblioteca.test(layer) ? "base" : null;
          if (!target) continue;
          for (const [name, value] of Object.entries(vars)) {
            const library = prefixoBiblioteca.test(name) || (layer && camadaBiblioteca.test(layer));
            const lista = declarations.get(name) || [];
            lista.push({
              target, value,
              origin: library ? "library" : "project",
              evidence: prefixoBiblioteca.test(name)
                ? "namespace de library"
                : layer && camadaBiblioteca.test(layer)
                  ? "@layer " + layer + " (gerada por library no CSS buildado)"
                  : layer ? "@layer " + layer + " do CSS capturado" : ":root sem layer no CSS capturado",
              layer: layer || null,
            });
            declarations.set(name, lista);
          }
        }
      }
    };
    for (const folha of document.styleSheets) {
      try { andarRegras(folha.cssRules); } catch { /* folha cross-origin */ }
    }
    const base = {}, light = {}, dark = {}, origins = {}, libraryVars = [];
    let hasLight = false, hasDark = false;
    for (const [name, lista] of declarations) {
      // Cascata: declaração sem layer vence declaração em layer,
      // independente da ordem das folhas.
      const ordered = [...lista].sort((a, b) => (a.layer ? 0 : 1) - (b.layer ? 0 : 1));
      const fromProject = ordered.filter((d) => d.origin === "project");
      if (!fromProject.length) { libraryVars.push(name); continue; }
      for (const d of fromProject) {
        if (d.target === "light") { light[name] = d.value; hasLight = true; }
        else if (d.target === "dark") { dark[name] = d.value; hasDark = true; }
        else base[name] = d.value;
      }
      const ultima = fromProject[fromProject.length - 1];
      origins[name] = lista.some((d) => d.origin === "library")
        ? ultima.evidence + "; sobrescreve default de library"
        : ultima.evidence;
    }
    libraryVars.sort();
    const themeExtras = {};
    if (Object.keys(origins).length) themeExtras.origins = origins;
    if (libraryVars.length) themeExtras.libraryVars = libraryVars;
    const theme = hasLight && !hasDark
      ? { light: { ...base, ...light }, dark: { ...base }, defaultMode: "dark", ...themeExtras }
      : hasDark && !hasLight
        ? { light: { ...base }, dark: { ...base, ...dark }, defaultMode: "light", ...themeExtras }
        : hasLight && hasDark
          ? { light: { ...base, ...light }, dark: { ...base, ...dark }, defaultMode: "light", ...themeExtras }
          : { light: { ...base }, dark: {}, defaultMode: "light", ...themeExtras };
    const meta = {};
    for (const el of document.querySelectorAll("meta")) {
      const chave = el.getAttribute("property") || el.getAttribute("name");
      const conteudo = el.getAttribute("content");
      if (chave && conteudo) meta[chave] = conteudo;
    }
    const resources = performance.getEntriesByType("resource").map((input) => ({
      name: input.name,
      kind: input.initiatorType || "outro",
      bytes: input.transferSize || input.encodedBodySize || 0,
    }));
    let totalRegras = 0, hoverRules = 0, reducedMotion = false;
    const breakpoints = new Set();
    const animations = new Set();
    const contarRegras = (rules) => {
      for (const regra of rules) {
        if (regra.cssRules && !regra.selectorText) {
          const condicao = regra.conditionText || "";
          if (condicao.includes("prefers-reduced-motion")) reducedMotion = true;
          for (const m of condicao.matchAll(/(?:min|max)-width:\\s*([\\d.]+)px/g))
            breakpoints.add(Number(m[1]));
          if (regra.name && regra.type === 7) animations.add(regra.name);
          contarRegras(regra.cssRules);
          continue;
        }
        totalRegras += 1;
        if (regra.selectorText && regra.selectorText.includes(":hover")) hoverRules += 1;
      }
    };
    for (const folha of document.styleSheets) {
      try { contarRegras(folha.cssRules); } catch { /* cross-origin */ }
    }
    const root = converter(document.body, "", 0, 0, { hidden: false, clip: null });
    // Fundo declared só no <html>: o body transparente herdava
    // preto/vazio no frame. A cor efetiva da página é a do html.
    if (root) {
      const fundoBody = root.styles?.["background-color"];
      if (!fundoBody || fundoBody === "transparent" || fundoBody === "rgba(0, 0, 0, 0)") {
        const fundoHtml = getComputedStyle(document.documentElement).backgroundColor;
        if (fundoHtml && fundoHtml !== "transparent" && fundoHtml !== "rgba(0, 0, 0, 0)")
          root.styles["background-color"] = fundoHtml;
      }
    }
    let fontes = [];
    try {
      fontes = [...document.fonts].map((f) => f.family + ":" + f.status).sort();
    } catch {}
    return {
      title: document.title,
      root,
      theme,
      limitations,
      limitationsTotal,
      limitationsTruncated: Math.max(0, limitationsTotal - limitations.length),
      reconhecidos,
      animations: { total: animacoesTotal, infinitas: animacoesInfinitas },
      fontes,
      analysis: {
        meta, resources,
        css: {
          sheets: document.styleSheets.length,
          rules: totalRegras, hoverRules, reducedMotion,
          breakpoints: [...breakpoints].sort((a, b) => a - b),
          animations: [...animations],
        },
      },
    };
  })()`;
}

type CapturaComLimitacoes = RouteCapture & {
  limitations?: NodeLimitation[];
  limitationsTotal?: number;
  limitationsTruncated?: number;
  reconhecidos?: Record<string, number>;
  animations?: { total: number; infinitas: number };
  fontes?: string[];
};

// Tela de prova de constância só precisa de identidade
// estrutural + cores: guardar a árvore inteira de cada estado
// (texto, imagem, geometria, todos os estilos) estourava o heap
// no lab html (47 telas, painéis todos no DOM). Enxuta na
// captura, antes de reter.
const PROOF_COLOR_PROPERTIES = [
  "color",
  "background-color",
  "border-color",
  "fill",
  "stroke",
];

function slimProofTree(node: CaptureNode): CaptureNode {
  const styles: CaptureNode["styles"] = {};
  for (const property of PROOF_COLOR_PROPERTIES) {
    const value = node.styles[property];
    if (value) styles[property] = value;
  }
  return {
    tag: node.tag,
    ...(node.id ? { id: node.id } : {}),
    classes: node.classes,
    styles,
    children: node.children.map(slimProofTree),
  };
}

/**
 * Teto por operação/tela da captura: evaluate/goto/screenshot do
 * Playwright e do CDP não têm timeout próprio — uma fonte/rede/
 * animação pendurada travava a tela por 15min sem erro nomeado.
 * Estourou, rejeita CAPTURE_FAILED nomeando tela, operação e teto;
 * quem chama fecha a página, o que aborta a operação pendurada.
 */
export async function withCaptureTimeout<T>(
  operation: Promise<T>,
  timeoutMs: number,
  screenLabel: string,
  operationName: string,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operation,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () =>
            reject(
              new BriefingError(
                "CAPTURE_FAILED",
                `CAPTURE_FAILED: tela ${screenLabel} travou em ${operationName} ` +
                  `por mais de ${timeoutMs}ms (teto por tela/operação; ` +
                  "fonte, rede ou animação pendurada não trava a captura)",
                {
                  hint: "investigue o recurso pendurado da tela; teto em CAPTURE_SCREEN_TIMEOUT_MS",
                },
              ),
            ),
          timeoutMs,
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Teto total por tela capturada (todas as operações somadas). */
export const CAPTURE_SCREEN_TIMEOUT_MS = 120_000;
/** Teto por operação isolada dentro da tela. */
export const CAPTURE_OPERATION_TIMEOUT_MS = 45_000;

function pageWithDeadline(page: CapturePage, screenLabel: string): CapturePage {
  const deadline = Date.now() + CAPTURE_SCREEN_TIMEOUT_MS;
  const run = <T>(name: string, operation: Promise<T>): Promise<T> => {
    const remaining = deadline - Date.now();
    if (remaining <= 0)
      return withCaptureTimeout(
        new Promise<never>(() => {}),
        0,
        screenLabel,
        name,
      );
    return withCaptureTimeout(
      operation,
      Math.min(CAPTURE_OPERATION_TIMEOUT_MS, remaining),
      screenLabel,
      name,
    ).catch(async (error: unknown) => {
      // Fecha a página pra abortar a operação pendurada no driver.
      await page.close().catch(() => undefined);
      throw error;
    });
  };
  return {
    goto: (url) => run("goto", page.goto(url)),
    evaluate: <T>(script: string) => run("evaluate", page.evaluate<T>(script)),
    setViewport: (width, height) =>
      run("setViewport", page.setViewport(width, height)),
    screenshot: (options) => run("screenshot", page.screenshot(options)),
    events: () => page.events(),
    close: () => page.close(),
  };
}

interface CapturePage {
  goto(url: string): Promise<void>;
  evaluate<T>(script: string): Promise<T>;
  setViewport(width: number, height: number): Promise<void>;
  /** PNG do viewport atual (diff de screenshot/determinismo). */
  screenshot(options?: {
    animations?: "disabled" | "allow";
  }): Promise<Uint8Array>;
  /** Eventos requestfailed/response/console/pageerror desde a abertura. */
  events(): CaptureEvent[];
  close(): Promise<void>;
}

// Rasterize an image the Figma IMAGE paint rejects (SVG/WebP/
// AVIF) in the capture page itself: draw to canvas, PNG out.
// Chromium is already here for the capture, so this does not
// depend on ffmpeg existing on the machine (CI has none, and the
// project icons shipped as raw SVG = empty squares in Figma).
const rasterCache = new Map<string, Uint8Array | null>();

function pageRasterizer(page: CapturePage) {
  return async (input: {
    src: string;
    bytes: Uint8Array;
    contentType: string;
  }): Promise<Uint8Array | null> => {
    const cacheKey = `${input.src}|${input.bytes.length}`;
    const cached = rasterCache.get(cacheKey);
    if (cached !== undefined) return cached;
    let result: Uint8Array | null = null;
    try {
      const base64 = Buffer.from(input.bytes).toString("base64");
      const mime =
        input.contentType.split(";")[0] ||
        (input.src.endsWith(".svg") ? "image/svg+xml" : "image/webp");
      const dataUrl = await page.evaluate<string | null>(
        `(async () => {
          const image = new Image();
          image.src = ${JSON.stringify(`data:${mime};base64,${base64}`)};
          try { await image.decode(); } catch { return null; }
          const naturalWidth = image.naturalWidth || 256;
          const naturalHeight = image.naturalHeight || 256;
          // Small SVG icons upscale so the Figma paint stays crisp;
          // the long side caps at 256 so the same icon repeated in
          // every screen does not inflate the bundle.
          let scale = Math.min(256 / Math.max(naturalWidth, naturalHeight), 4);
          if (Math.max(naturalWidth, naturalHeight) * scale < 192)
            scale = 192 / Math.max(naturalWidth, naturalHeight);
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(naturalWidth * scale));
          canvas.height = Math.max(1, Math.round(naturalHeight * scale));
          const context = canvas.getContext("2d");
          if (!context) return null;
          context.drawImage(image, 0, 0, canvas.width, canvas.height);
          return canvas.toDataURL("image/png");
        })()`,
      );
      if (dataUrl?.startsWith("data:image/png;base64,"))
        result = Uint8Array.from(
          Buffer.from(dataUrl.split(",")[1] ?? "", "base64"),
        );
    } catch {
      result = null;
    }
    rasterCache.set(cacheKey, result);
    return result;
  };
}

// Recognized chart/graph: collapse kept the sorted label text and
// dropped the bars — the .fig showed compressed text in an empty
// box. Rasterize the chart SVG in the page (computed fills
// inlined, var(--blue) does not resolve in an isolated image) and
// ship it as the node bitmap; the extracted text stays as the
// recognizer content for equivalence.
const CHART_RASTER_SCRIPT = `(async () => {
  // Grafo não é gráfico: o wrapper do Recharts mora DENTRO do
  // nó declarado "grafico" — sem dedupe, ele entrava como raiz
  // extra, deslocava o índice e o grafo recebia o bitmap do
  // gráfico. Raiz aninhada em outra raiz sai; papel vem do
  // ancestral declarado mais próximo.
  const matched = [...document.querySelectorAll(
    "[data-briefingjs-reconhecido='grafico'], [data-briefingjs-reconhecido='grafo'], .recharts-wrapper",
  )];
  const roots = matched.filter(
    (root) => !matched.some((other) => other !== root && other.contains(root)),
  );
  const out = [];
  for (const root of roots) {
    const role =
      root.closest("[data-briefingjs-reconhecido]")?.getAttribute(
        "data-briefingjs-reconhecido",
      ) || "grafico";
    const svg = root.tagName.toLowerCase() === "svg" ? root : root.querySelector("svg");
    const rect = (svg || root).getBoundingClientRect();
    if (!svg || rect.width === 0 || rect.height === 0) {
      out.push({ role, dataUrl: null, width: 0, height: 0 });
      continue;
    }
    const clone = svg.cloneNode(true);
    const originals = [svg, ...svg.querySelectorAll("*")];
    const copies = [clone, ...clone.querySelectorAll("*")];
    originals.forEach((original, index) => {
      const copy = copies[index];
      if (!copy) return;
      const computed = getComputedStyle(original);
      for (const prop of ["fill", "stroke", "stroke-width", "opacity", "visibility", "font-family", "font-size", "font-weight"]) {
        const value = computed.getPropertyValue(prop);
        if (value) copy.setAttribute(prop, value);
      }
      copy.removeAttribute("class");
      copy.removeAttribute("style");
    });
    const scale = Math.min(2, 760 / Math.max(1, rect.width));
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    clone.setAttribute("width", String(Math.round(rect.width * scale)));
    clone.setAttribute("height", String(Math.round(rect.height * scale)));
    const markup = new XMLSerializer().serializeToString(clone);
    const image = new Image();
    image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(markup);
    try { await image.decode(); } catch {
      out.push({ role, dataUrl: null, width: 0, height: 0 });
      continue;
    }
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(rect.width * scale));
    canvas.height = Math.max(1, Math.round(rect.height * scale));
    const context = canvas.getContext("2d");
    if (!context) {
      out.push({ role, dataUrl: null, width: 0, height: 0 });
      continue;
    }
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    out.push({
      role,
      dataUrl: canvas.toDataURL("image/png"),
      width: canvas.width,
      height: canvas.height,
    });
  }
  return out;
})()`;

interface ChartRaster {
  role: string;
  dataUrl: string | null;
  width: number;
  height: number;
}

async function applyChartImages(
  page: CapturePage,
  root: RouteCapture["root"],
): Promise<void> {
  let charts: ChartRaster[] = [];
  try {
    charts = await page.evaluate<ChartRaster[]>(CHART_RASTER_SCRIPT);
  } catch {
    return;
  }
  if (!charts.length) return;
  let index = 0;
  const walk = (node: RouteCapture["root"]): void => {
    const role = node.attributes?.["data-briefingjs-reconhecido"];
    if (role === "grafico" || role === "grafo") {
      const chart = charts[index++];
      if (chart?.dataUrl?.startsWith("data:image/png;base64,"))
        node.image = {
          src: `chart:${role}:${index}`,
          kind: "png",
          width: chart.width,
          height: chart.height,
          data: chart.dataUrl.split(",")[1] ?? "",
        };
    }
    for (const child of node.children) walk(child);
  };
  walk(root);
}

interface CaptureDriver {
  kind: "playwright" | "cdp";
  /** Página isolada por variante (storage/contexto próprios). */
  novaPagina(setup: VariantSetup): Promise<CapturePage>;
  fechar(): Promise<void>;
}

// Playwright: contexto NOVO por tela, com colorScheme, locale,
// fuso e reduced-motion do motor — determinismo de verdade, não
// só script. Contexto reusado vazava storage entre telas: o estado
// declared de uma tela (aba ativa persistida em localStorage)
// contaminava a tela base seguinte, que nascia com o painel do
// estado anterior aberto. Tela isolada = estado só onde declared.
async function abrirPlaywright(): Promise<CaptureDriver> {
  const especificador = "playwright";
  const modulo = (await import(especificador)) as {
    chromium: {
      launch(options: { args: string[]; executablePath?: string }): Promise<{
        newContext(options: BrowserContextOptions): Promise<{
          newPage(): Promise<{
            setViewportSize(t: {
              width: number;
              height: number;
            }): Promise<void>;
            goto(
              url: string,
              options: { waitUntil: string; timeout: number },
            ): Promise<unknown>;
            evaluate(script: string): Promise<unknown>;
            screenshot(options: {
              type: "png";
              animations?: "disabled" | "allow";
            }): Promise<Uint8Array>;
            addInitScript(script: string): Promise<void>;
            on(evento: string, fn: (arg: never) => void): void;
            close(): Promise<void>;
          }>;
          addInitScript(script: string): Promise<void>;
          close(): Promise<void>;
        }>;
        close(): Promise<void>;
      }>;
    };
  };
  const executavel = process.env.BRIEFING_CHROME ?? process.env.CHROME_PATH;
  const browser = await modulo.chromium.launch({
    args: ["--no-sandbox", "--disable-gpu"],
    ...(executavel && existsSync(executavel)
      ? { executablePath: executavel }
      : {}),
  });
  const contextsAbertos = new Set<
    Awaited<ReturnType<typeof browser.newContext>>
  >();
  return {
    kind: "playwright",
    async novaPagina(setup) {
      const det = setup.determinism;
      const contexto = await browser.newContext({
        ...(setup.theme?.colorScheme
          ? { colorScheme: setup.theme.colorScheme }
          : {}),
        ...(setup.locale?.name || det.locale
          ? { locale: setup.locale?.name ?? det.locale }
          : {}),
        ...(det.timezone ? { timezoneId: det.timezone } : {}),
        reducedMotion: det.reducedMotion ? "reduce" : "no-preference",
        ...(setup.locale
          ? {
              extraHTTPHeaders: {
                "Accept-Language": `${setup.locale.name},${setup.locale.name.split("-")[0]};q=0.9`,
              },
            }
          : {}),
      });
      contextsAbertos.add(contexto);
      await contexto.addInitScript(scriptInicial(setup));
      const pagina = await contexto.newPage();
      const events: CaptureEvent[] = [];
      pagina.on(
        "requestfailed",
        (req: {
          url: () => string;
          resourceType: () => string;
          failure: () => { errorText: string } | null;
        }) => {
          events.push({
            kind: "requestfailed",
            url: req.url(),
            resourceType: req.resourceType(),
            failure: req.failure()?.errorText ?? "falha de rede",
          });
        },
      );
      pagina.on(
        "response",
        (res: {
          url: () => string;
          status: () => number;
          request: () => { resourceType: () => string };
        }) => {
          if (res.status() >= 400)
            events.push({
              kind: "response",
              url: res.url(),
              status: res.status(),
              resourceType: res.request().resourceType(),
            });
        },
      );
      pagina.on(
        "console",
        (msg: { type: () => string; text: () => string }) => {
          events.push({
            kind: "console",
            level: msg.type(),
            text: msg.text(),
          });
        },
      );
      pagina.on("pageerror", (erro: Error) => {
        events.push({ kind: "pageerror", text: erro.message });
      });
      return {
        events: () => [...events],
        goto: async (url) => {
          await pagina.goto(url, { waitUntil: "load", timeout: 30_000 });
        },
        evaluate: async <T>(script: string) =>
          (await pagina.evaluate(script)) as T,
        setViewport: async (width, height) => {
          await pagina.setViewportSize({ width, height });
        },
        screenshot: async (options) =>
          new Uint8Array(
            await pagina.screenshot({
              type: "png",
              ...(options?.animations
                ? { animations: options.animations }
                : {}),
            }),
          ),
        close: async () => {
          await pagina.close().catch(() => undefined);
          contextsAbertos.delete(contexto);
          await contexto.close().catch(() => undefined);
        },
      };
    },
    fechar: async () => {
      for (const contexto of contextsAbertos)
        await contexto.close().catch(() => undefined);
      contextsAbertos.clear();
      await browser.close().catch(() => undefined);
    },
  };
}

// CDP direto: emulação de mídia/fuso/locale e script inicial por
// tela (removido depois). Storage não é isolado entre variantes —
// limitação declared quando esse driver é o usado.
async function abrirCdp(binario: string): Promise<CaptureDriver> {
  const porta = await freePort();
  const processo = spawn(
    binario,
    [
      "--headless=new",
      "--no-sandbox",
      "--disable-gpu",
      `--remote-debugging-port=${porta}`,
      "about:blank",
    ],
    { stdio: "ignore" },
  );
  const fim = Date.now() + 15_000;
  let wsUrl: string | null = null;
  while (Date.now() < fim && !wsUrl) {
    try {
      const lista = (await (
        await fetch(`http://127.0.0.1:${porta}/json/list`)
      ).json()) as { webSocketDebuggerUrl?: string }[];
      wsUrl = lista[0]?.webSocketDebuggerUrl ?? null;
    } catch {
      await new Promise((r) => setTimeout(r, 300));
    }
  }
  if (!wsUrl) {
    processo.kill();
    throw new Error("browser não abriu a porta de depuração");
  }
  const ws = new WebSocket(wsUrl);
  await new Promise<void>((resolvePromise, reject) => {
    ws.addEventListener("open", () => resolvePromise(), { once: true });
    ws.addEventListener("error", () => reject(new Error("CDP não conectou")), {
      once: true,
    });
  });
  const eventosCdp: CaptureEvent[] = [];
  const pedidosCdp = new Map<string, { url: string; resourceType?: string }>();
  let proximoId = 1;
  const pendentes = new Map<
    number,
    (m: { result?: CdpResult; error?: { message: string } }) => void
  >();
  ws.addEventListener("message", (evento) => {
    const mensagem = JSON.parse(String(evento.data)) as {
      id?: number;
      method?: string;
      params?: CdpParams;
      result?: CdpResult;
      error?: { message: string };
    };
    // Eventos de captura (CDP): rede/console/pageerror registrados,
    // igual ao Playwright — recurso crítico falho não some.
    if (mensagem.method === "Network.requestWillBeSent") {
      const params = mensagem.params as {
        requestId?: string;
        type?: string;
        request?: { url?: string };
      };
      if (params.requestId)
        pedidosCdp.set(params.requestId, {
          url: params.request?.url ?? "",
          ...(params.type ? { resourceType: params.type.toLowerCase() } : {}),
        });
    } else if (mensagem.method === "Network.loadingFailed") {
      const params = mensagem.params as {
        requestId?: string;
        errorText?: string;
        type?: string;
      };
      const pedido = params.requestId
        ? pedidosCdp.get(params.requestId)
        : undefined;
      const tipoFalha = pedido?.resourceType ?? params.type?.toLowerCase();
      eventosCdp.push({
        kind: "requestfailed",
        url: pedido?.url ?? "",
        ...(tipoFalha ? { resourceType: tipoFalha } : {}),
        failure: params.errorText ?? "falha de rede",
      });
    } else if (mensagem.method === "Network.responseReceived") {
      const params = mensagem.params as {
        type?: string;
        response?: { url?: string; status?: number };
      };
      if ((params.response?.status ?? 0) >= 400)
        eventosCdp.push({
          kind: "response",
          url: params.response?.url ?? "",
          ...(params.response?.status !== undefined
            ? { status: params.response.status }
            : {}),
          ...(params.type ? { resourceType: params.type.toLowerCase() } : {}),
        });
    } else if (mensagem.method === "Runtime.consoleAPICalled") {
      const params = mensagem.params as {
        type?: string;
        args?: { value?: unknown; description?: string }[];
      };
      eventosCdp.push({
        kind: "console",
        level: params.type ?? "log",
        text: (params.args ?? [])
          .map((a) => String(a.value ?? a.description ?? ""))
          .join(" "),
      });
    } else if (mensagem.method === "Runtime.exceptionThrown") {
      const params = mensagem.params as {
        exceptionDetails?: {
          exception?: { description?: string };
          text?: string;
        };
      };
      eventosCdp.push({
        kind: "pageerror",
        text:
          params.exceptionDetails?.exception?.description ??
          params.exceptionDetails?.text ??
          "exceção na página",
      });
    }
    if (mensagem.id && pendentes.has(mensagem.id)) {
      pendentes.get(mensagem.id)?.(mensagem);
      pendentes.delete(mensagem.id);
    }
  });
  const enviar = (
    metodo: string,
    params: CdpParams = {},
  ): Promise<{ result?: CdpResult; error?: { message: string } }> =>
    new Promise((resolvePromise) => {
      const id = proximoId++;
      pendentes.set(id, resolvePromise);
      ws.send(JSON.stringify({ id, method: metodo, params }));
    });
  await enviar("Page.enable");
  await enviar("Network.enable");
  await enviar("Runtime.enable");
  return {
    kind: "cdp",
    async novaPagina(setup) {
      const det = setup.determinism;
      const midias: { name: string; value: string }[] = [];
      if (setup.theme?.colorScheme)
        midias.push({
          name: "prefers-color-scheme",
          value: setup.theme.colorScheme,
        });
      if (det.reducedMotion)
        midias.push({ name: "prefers-reduced-motion", value: "reduce" });
      await enviar("Emulation.setEmulatedMedia", { features: midias });
      if (det.timezone)
        await enviar("Emulation.setTimezoneOverride", {
          timezoneId: det.timezone,
        });
      const locale = setup.locale?.name ?? det.locale;
      if (locale)
        await enviar("Emulation.setLocaleOverride", { locale }).catch(
          () => undefined,
        );
      if (setup.locale)
        await enviar("Network.setExtraHTTPHeaders", {
          headers: { "Accept-Language": setup.locale.name },
        });
      const registrado = await enviar("Page.addScriptToEvaluateOnNewDocument", {
        source: scriptInicial(setup),
      });
      const scriptId = registrado.result?.identifier as string | undefined;
      const eventosDesde = eventosCdp.length;
      return {
        events: () => eventosCdp.slice(eventosDesde),
        goto: async (url) => {
          await enviar("Page.navigate", { url });
          await new Promise((r) => setTimeout(r, 1200));
        },
        evaluate: async <T>(script: string): Promise<T> => {
          const resposta = await enviar("Runtime.evaluate", {
            expression: script,
            returnByValue: true,
            awaitPromise: true,
          });
          const resultado = resposta.result?.result as
            | { value?: T }
            | undefined;
          const excecao = resposta.result?.exceptionDetails as
            | { exception?: { description?: string }; text?: string }
            | undefined;
          if (excecao)
            throw new Error(
              excecao.exception?.description ??
                excecao.text ??
                "erro na página",
            );
          return resultado?.value as T;
        },
        setViewport: async (width, height) => {
          await enviar("Emulation.setDeviceMetricsOverride", {
            width,
            height,
            deviceScaleFactor: 1,
            mobile: width < 600,
          });
        },
        screenshot: async () => {
          const resposta = await enviar("Page.captureScreenshot", {
            format: "png",
            captureBeyondViewport: false,
          });
          const data = resposta.result?.data;
          if (typeof data !== "string" || !data)
            throw new Error(
              `CDP Page.captureScreenshot sem data: ${resposta.error?.message ?? "resposta vazia"}`,
            );
          return new Uint8Array(Buffer.from(data, "base64"));
        },
        close: async () => {
          if (scriptId)
            await enviar("Page.removeScriptToEvaluateOnNewDocument", {
              identifier: scriptId,
            }).catch(() => undefined);
        },
      };
    },
    fechar: async () => {
      ws.close();
      processo.kill();
    },
  };
}

async function abrirDriver(warnings: string[]): Promise<CaptureDriver> {
  const erros: string[] = [];
  try {
    return await abrirPlaywright();
  } catch (erroPlaywright) {
    erros.push(describeError(erroPlaywright));
  }
  const binario = findBrowser();
  if (binario) {
    try {
      const driver = await abrirCdp(binario);
      warnings.push(
        "captureMode via CDP (Playwright indisponível): storage não isolado entre variants themeName/language",
      );
      return driver;
    } catch (erroCdp) {
      erros.push(describeError(erroCdp));
    }
  }
  throw new BriefingError(
    "BROWSER_MISSING",
    `captureMode renderizada exigida e nenhum browser abriu: ${erros.join("; ")}`,
    {
      hint: "instale o Chromium do Playwright (playwright install chromium) ou aponte BRIEFING_CHROME",
    },
  );
}

/** Espera retângulos/texto parados pela janela declared. */
async function esperarEstabilidade(
  pagina: CapturePage,
  capture: ResolvedCapture,
): Promise<{ estavel: boolean; esperouMs: number }> {
  const { windowMs, timeoutMs, tolerancePx } = capture.stability;
  const inicio = Date.now();
  let anterior = await pagina.evaluate<string>(scriptAssinatura(tolerancePx));
  let paradoDesde = Date.now();
  while (Date.now() - inicio < timeoutMs) {
    await new Promise((r) => setTimeout(r, 100));
    const atual = await pagina.evaluate<string>(scriptAssinatura(tolerancePx));
    if (atual !== anterior) {
      anterior = atual;
      paradoDesde = Date.now();
    } else if (Date.now() - paradoDesde >= windowMs) {
      return { estavel: true, esperouMs: Date.now() - inicio };
    }
  }
  return { estavel: false, esperouMs: Date.now() - inicio };
}

/**
 * Captura renderizada (navegador exigido) do artefato servido:
 * rotas descobertas pelo motor/crawl (override ganha), página por
 * rota×breakpoint×tema×idioma×estado dentro do teto, estabilidade
 * de layout, animação congelada/amostrada, determinismo e mapa
 * de limitação por nó. Sem navegador, falha alto: nada de fetch
 * fingindo fidelidade.
 */
export async function captureProduction(
  site: ResolvedSite,
  baseUrl: string,
  options: {
    rotasDoMotor?: string[];
    reference?: boolean;
    onProgress?: (message: string) => void;
  } = {},
): Promise<CaptureResult> {
  const capture = captureDoSite(site);
  const warnings: string[] = [...capture.axesSource];
  const project = detectProject(site.root);

  const descobertas = await discoverRoutes(
    site,
    baseUrl,
    capture,
    options.rotasDoMotor ?? [],
  );
  warnings.push(...descobertas.limitations);
  const routes = descobertas.routes;
  warnings.push(
    `routes (${routes.length}): ${routes
      .map(
        (r) =>
          `${r} [${(descobertas.sources[r] ?? []).join("; ") || "descoberta"}]`,
      )
      .join(", ")}`,
  );

  // Idioma declared só no HTML servido (hreflang) e não no disco:
  // entra como eixo, declared. Config/atalho já resolvido ganha.
  let locales = capture.locales;
  if (locales.length === 0 && descobertas.localesFromHtml.length > 1) {
    locales = descobertas.localesFromHtml.map(normalizeLocaleAxis);
    warnings.push(
      `languages detectados do HTML servido (hreflang): ${locales.map((l) => l.name).join(", ")}`,
    );
  }
  const captureEfetiva: ResolvedCapture = { ...capture, locales };

  const driver = await abrirDriver(warnings);
  // Crawl renderizado (opt-in): links que só existem depois do JS
  // (SPA) entram como rota antes do plano, com teto declared.
  if (captureEfetiva.renderedCrawl && site.routes.length === 0) {
    const excluidas = captureEfetiva.excludeRoutes.map(globToRegExp);
    const setupBase: VariantSetup = {
      localeIsDefault: true,
      determinism: captureEfetiva.determinism,
      animation: captureEfetiva.animation,
      animationSampleMs: captureEfetiva.animationSampleMs,
    };
    const visitadas = new Set<string>();
    let fila = [...routes];
    let profundidade = 0;
    while (fila.length > 0 && profundidade <= captureEfetiva.maxDepth) {
      const proximas: string[] = [];
      for (const route of fila) {
        if (visitadas.has(route)) continue;
        visitadas.add(route);
        const pagina = await driver.novaPagina(setupBase);
        try {
          await pagina.goto(new URL(route, baseUrl).href);
          const links = await pagina.evaluate<string[]>(
            `[...document.querySelectorAll("a[href]")].map((a) => a.href)`,
          );
          for (const href of links) {
            const destination = normalizeRoute(href, baseUrl);
            if (!destination || excluidas.some((re) => re.test(destination)))
              continue;
            if (!routes.includes(destination)) {
              if (routes.length >= captureEfetiva.maxRoutes) {
                warnings.push(
                  `crawl renderizado cortado no teto capture.routes.maxRoutes=${captureEfetiva.maxRoutes}: ${destination} fora`,
                );
                continue;
              }
              routes.push(destination);
              descobertas.sources[destination] = [
                `crawl renderizado (de ${route})`,
              ];
              proximas.push(destination);
            }
          }
        } catch (erro) {
          warnings.push(
            `crawl renderizado não leu ${route}: ${describeError(erro)}`,
          );
        } finally {
          await pagina.close();
        }
      }
      fila = proximas;
      profundidade++;
    }
    routes.sort((a, b) =>
      a === "/" ? -1 : b === "/" ? 1 : a.localeCompare(b),
    );
  }

  let plano: PlannedScreen[];
  try {
    plano = planScreens({
      routes: routes,
      breakpoints: site.breakpoints,
      themes: captureEfetiva.themes,
      locales,
      states: captureEfetiva.states,
      maxScreens: captureEfetiva.maxScreens,
    });
  } catch (erro) {
    await driver.fechar();
    throw erro;
  }

  const screens: CapturedScreen[] = [];
  // Telas de prova de constância: mesmo estado com o tema virado
  // na mesma página, só pra anotar cor constante — fora do
  // bundle, sem frame nem página nova.
  const proofScreens: Screen[] = [];
  const screenshotsCapturados: {
    route: string;
    variant: string;
    width: number;
    height: number;
    themeName?: string;
    language?: string;
    state?: string;
    png: Uint8Array;
    pngRepetido: Uint8Array;
  }[] = [];
  const eventosTotais = {
    requestfailed: 0,
    responseError: 0,
    console: 0,
    pageerror: 0,
  };
  const criticos: string[] = [];
  const reconhecidosTotais: Record<string, number> = {};
  const animacoesTotais = { total: 0, infinite: 0 };
  const repeatDivergencias: string[] = [];
  let repeatChecadas = 0;
  let theme: ThemeTokens = { light: {}, dark: {} };
  let analysis: CaptureBundle["analysis"];
  // Referências pra verificar eixo com efeito: tema muda fundo/cor
  // da raiz; idioma muda o texto. Sem efeito = limitação declared,
  // nunca página duplicada fingindo variante.
  const referenciaTema = new Map<
    string,
    { background: string; color: string; themeName: string | null }
  >();
  const referenciaIdioma = new Map<string, string>();
  const eixosSemEfeito = new Set<string>();
  try {
    let screenIndex = 0;
    for (const screen of plano) {
      screenIndex += 1;
      const screenStartedAt = Date.now();
      options.onProgress?.(
        `capturing screen ${screenIndex}/${plano.length}: ${screen.route} (${screen.variantName})`,
      );
      const localeIsDefault =
        !screen.locale || screen.locale.name === locales[0]?.name;
      const setup: VariantSetup = {
        ...(screen.theme ? { theme: screen.theme } : {}),
        ...(screen.locale ? { locale: screen.locale } : {}),
        localeIsDefault,
        determinism: captureEfetiva.determinism,
        animation: captureEfetiva.animation,
        animationSampleMs: captureEfetiva.animationSampleMs,
      };
      const url = variantUrl(baseUrl, screen, localeIsDefault);
      const pagina = pageWithDeadline(
        await driver.novaPagina(setup),
        `${screen.route} (${screen.variantName})`,
      );
      try {
        await pagina.setViewport(
          screen.breakpoint.width,
          screen.breakpoint.height,
        );
        await pagina.goto(url);
        await pagina.evaluate(ASSENTAR_PAGINA);
        const fontes = await pagina.evaluate<{
          total: number;
          carregadas: number;
          completo: boolean;
        }>(ESPERAR_FONTES);
        if (!fontes.completo)
          warnings.push(
            `fontes não pré-carregaram em ${screen.route} (${screen.variantName}): ` +
              `${fontes.carregadas}/${fontes.total} em 5s — canvas/texto do estado pode ` +
              "sair com fallback, limitação nomeada",
          );
        const declaracao = await pagina.evaluate<{
          lang: string | null;
          themeName: string | null;
          classeDark: boolean;
          background: string;
          color: string;
          text: string;
        }>(scriptAssert(setup));

        // Base e estado nascem fechados: ação de estado é toggle
        // (menu-labs), menu persistido aberto fazia o clique fechar
        // em vez de abrir e vazava pra base sem aviso.
        await pagina.evaluate(RESET_BASE_STATE);
        if (screen.state) {
          await pagina.evaluate(
            determinismReseedScript(captureEfetiva.determinism.seed),
          );
          let resultado: { path: string };
          try {
            resultado = await pagina.evaluate<{ path: string }>(
              scriptAcoes(screen.state),
            );
          } catch (erro) {
            throw new BriefingError(
              "CAPTURE_FAILED",
              `state "${screen.state.name}" falhou em ${url} (${screen.variantName}): ${describeError(erro)}`,
              {
                hint: "seletor de state precisa ser estável e mirar exatamente um elemento",
                cause: erro,
              },
            );
          }
          if (resultado.path !== screen.route) {
            throw new BriefingError(
              "CAPTURE_FAILED",
              `state "${screen.state.name}" navegou de ${screen.route} pra ${resultado.path} em ${url}: ` +
                "ação de state não pode trocar de route (capture a route destination como route/state próprio)",
            );
          }
          // Estado pode remontar tema: reafirma antes de assentar.
          await pagina.evaluate(scriptAssert(setup));
        }

        const less = await pagina.evaluate<{
          presente: boolean;
          compilado: boolean;
          pendentes: number;
          pendingHrefs?: string[];
        }>(ESPERAR_LESS);
        if (less.presente && !less.compilado) {
          const mensagem =
            `Less não compilou em ${screen.route} (${screen.variantName}): ` +
            `${less.pendentes} stylesheet/less sem style gerado após espera ` +
            `(${(less.pendingHrefs ?? []).join(", ") || "href não nomeado"}) — ` +
            "captura pode estar sem esse CSS, limitação nomeada";
          if (captureEfetiva.resourcesStrict)
            throw new BriefingError("CAPTURE_FAILED", mensagem, {
              hint: "capture.resources.strict=false registra limitação em vez de falhar",
            });
          warnings.push(mensagem);
        }
        const sondas = await pagina.evaluate<{
          monaco: boolean[];
          xterm: boolean[];
          pdf: boolean[];
        }>(SONDAS_PRONTIDAO);
        for (const [name, prontos] of Object.entries(sondas)) {
          const pendentes = prontos.filter((pronto) => !pronto).length;
          if (pendentes > 0)
            warnings.push(
              `${name} presente mas não pronto em ${screen.route} (${screen.variantName}): ` +
                `${pendentes} instância(s) sem conteúdo após sonda — text extraído pode estar incompleto, limitação nomeada`,
            );
        }

        const stability = await esperarEstabilidade(pagina, captureEfetiva);
        if (!stability.estavel) {
          const mensagem =
            `layout não assentou em ${screen.route} (${screen.variantName}) em ` +
            `${captureEfetiva.stability.timeoutMs}ms (janela ${captureEfetiva.stability.windowMs}ms, ` +
            `tolerância ${captureEfetiva.stability.tolerancePx}px): capturado o último state`;
          if (captureEfetiva.stability.strict)
            throw new BriefingError("CAPTURE_FAILED", mensagem, {
              hint: "capture.stability.strict=true; suba timeoutMs ou desligue strict pra limitação declared",
            });
          warnings.push(mensagem);
        }

        const captureMode = await pagina.evaluate<CapturaComLimitacoes>(
          scriptExtrator(),
        );
        if (!captureMode?.root)
          throw new BriefingError(
            "CAPTURE_FAILED",
            `captureMode vazia em ${url} (${screen.variantName})`,
          );
        await applyTreeImages(
          captureMode.root,
          new URL(url),
          pageRasterizer(pagina),
        );
        await applyChartImages(pagina, captureMode.root);
        theme = mergeTheme(theme, captureMode.theme);
        analysis ??= captureMode.analysis;

        // Screenshot da tela (viewport) duas vezes: par de
        // determinismo rotulado pro diff — prova que o render
        // repete, não que o export é fiel. Falha vira limitação.
        try {
          // Reafirma o congelamento antes do par: estado/extrator
          // podem reiniciar animação, e cursor/typing entre os
          // dois shots reprovava o determinismo (arquivo-vectora,
          // 0,309% de pixels) sem divergência real de layout.
          if (setup.animation !== "live")
            await pagina.evaluate(scriptAssert(setup));
          const shotOptions =
            setup.animation === "live"
              ? undefined
              : ({ animations: "disabled" } as const);
          const png = await pagina.screenshot(shotOptions);
          const pngRepetido = await pagina.screenshot(shotOptions);
          screenshotsCapturados.push({
            route: screen.route,
            variant: screen.variantName,
            width: screen.breakpoint.width,
            height: screen.breakpoint.height,
            ...(screen.theme ? { themeName: screen.theme.name } : {}),
            ...(screen.locale ? { language: screen.locale.name } : {}),
            ...(screen.state ? { state: screen.state.name } : {}),
            png,
            pngRepetido,
          });
        } catch (erroScreenshot) {
          warnings.push(
            `screenshot não capturado em ${screen.route} (${screen.variantName}): ` +
              `${describeError(erroScreenshot)} — diff de screenshot sem esta screen, limitação nomeada`,
          );
        }

        // Eventos da página: crítico falho falha (padrão) ou vira
        // limitação nomeada — gabarito degradado silencioso, nunca.
        const events = pagina.events();
        const classificados = classifyCaptureEvents(
          events,
          baseUrl,
          screen.route,
        );
        eventosTotais.requestfailed += classificados.counts.requestfailed;
        eventosTotais.responseError += classificados.counts.responseError;
        eventosTotais.console += classificados.counts.console;
        eventosTotais.pageerror += classificados.counts.pageerror;
        warnings.push(...classificados.limitations);
        if (classificados.critical.length > 0) {
          const descricoes = classificados.critical.map(describeCaptureEvent);
          criticos.push(...descricoes);
          const mensagem =
            `recurso crítico falhou em ${screen.route} (${screen.variantName}): ` +
            `${descricoes.join("; ")} — reference degradado não é emitido em silêncio`;
          if (captureEfetiva.resourcesStrict)
            throw new BriefingError("CAPTURE_FAILED", mensagem, {
              hint: "corrija o asset ou declare capture.resources.strict=false pra limitação nomeada",
            });
          warnings.push(
            `${mensagem} (capture.resources.strict=false: limitação nomeada)`,
          );
        }
        for (const [name, total] of Object.entries(
          captureMode.reconhecidos ?? {},
        ))
          reconhecidosTotais[name] = (reconhecidosTotais[name] ?? 0) + total;
        animacoesTotais.total += captureMode.animations?.total ?? 0;
        animacoesTotais.infinite += captureMode.animations?.infinitas ?? 0;

        // Determinismo opt-in: repete a tela e compara a assinatura
        // (texto/imagens/fontes/animações/canvas + árvore canônica).
        const signature = screenSignature(captureMode.root);
        if (captureEfetiva.determinism.repeat) {
          repeatChecadas++;
          // Página/contexto NOVO, mesmas condições iniciais da
          // original: recarregar a mesma página herdava o estado
          // persistido pelo clique do estado (aba ativa em
          // localStorage no lab html) e a repetida nascia com o
          // painel já aberto/inicializado — divergência sistemática
          // nos estados do playground, não não-determinismo do
          // site (provado 2026-12-27: hashes estáveis entre
          // rodadas, diferentes só original × repetida).
          const paginaRepetida = pageWithDeadline(
            await driver.novaPagina(setup),
            `${screen.route} (${screen.variantName} repetida)`,
          );
          try {
            await paginaRepetida.setViewport(
              screen.breakpoint.width,
              screen.breakpoint.height,
            );
            await paginaRepetida.goto(url);
            await paginaRepetida.evaluate(ASSENTAR_PAGINA);
            await paginaRepetida.evaluate(ESPERAR_FONTES);
            await paginaRepetida.evaluate(scriptAssert(setup));
            // Espelha a original: RESET antes da ação de estado.
            // Sem ele, menu/popover/foco residual só existia na
            // repetida — assimetria que a assinatura cobrava como
            // não-determinismo do site.
            await paginaRepetida.evaluate(RESET_BASE_STATE);
            if (screen.state) {
              await paginaRepetida.evaluate(
                determinismReseedScript(captureEfetiva.determinism.seed),
              );
              await paginaRepetida.evaluate(scriptAcoes(screen.state));
              // Espelha a captura original: estado pode remontar
              // tema, e painel preguiçoso (xterm/grafo/pdf/jogo)
              // só fica pronto depois das sondas.
              await paginaRepetida.evaluate(scriptAssert(setup));
            }
            await paginaRepetida.evaluate(ESPERAR_LESS);
            await paginaRepetida.evaluate(SONDAS_PRONTIDAO);
            await esperarEstabilidade(paginaRepetida, captureEfetiva);
            const repetida =
              await paginaRepetida.evaluate<CapturaComLimitacoes>(
                scriptExtrator(),
              );
            await applyTreeImages(
              repetida.root,
              new URL(url),
              pageRasterizer(paginaRepetida),
            );
            await applyChartImages(paginaRepetida, repetida.root);
            const assinaturaRepetida = screenSignature(repetida.root);
            if (assinaturaRepetida.hash !== signature.hash) {
              const divergencia =
                `determinismo: repetição divergiu em ${screen.route} (${screen.variantName}): ` +
                `signature ${signature.hash.slice(0, 12)} != ${assinaturaRepetida.hash.slice(0, 12)} ` +
                `(diverge: ${signatureDivergence(signature, assinaturaRepetida).join(", ") || "hash"}` +
                `${imageDivergence(signature, assinaturaRepetida).length ? `; imagens: ${imageDivergence(signature, assinaturaRepetida).join(", ")}` : ""}) ` +
                "— limitação nomeada";
              repeatDivergencias.push(divergencia);
              warnings.push(divergencia);
            }
          } finally {
            await paginaRepetida.close().catch(() => undefined);
          }
        }

        // Verificação de efeito dos eixos (uma vez por eixo/rota).
        if (screen.theme && captureEfetiva.themes.length > 1) {
          const chave = `${screen.route}|${screen.breakpoint.name}|${screen.locale?.name ?? ""}|${screen.state?.name ?? ""}`;
          const referencia = referenciaTema.get(chave);
          if (!referencia) {
            referenciaTema.set(chave, {
              background: declaracao.background,
              color: declaracao.color,
              themeName: declaracao.themeName,
            });
          } else if (
            referencia.background === declaracao.background &&
            referencia.color === declaracao.color &&
            !eixosSemEfeito.has(`themeName:${screen.theme.name}`)
          ) {
            eixosSemEfeito.add(`themeName:${screen.theme.name}`);
            warnings.push(
              `themeName "${screen.theme.name}" sem efeito visível na root de ${screen.route} ` +
                `(background/color iguais ao outro themeName; marcador na página: ${declaracao.themeName ?? "nenhum"}): ` +
                "declare capture.themes[].attributes/storage/query com o mecanismo do site",
            );
          }
        }
        if (screen.locale && locales.length > 1) {
          const chave = `${screen.route}|${screen.breakpoint.name}|${screen.theme?.name ?? ""}|${screen.state?.name ?? ""}`;
          const referencia = referenciaIdioma.get(chave);
          if (referencia === undefined) {
            referenciaIdioma.set(chave, declaracao.text);
          } else if (
            referencia === declaracao.text &&
            !eixosSemEfeito.has(`language:${screen.locale.name}`)
          ) {
            eixosSemEfeito.add(`language:${screen.locale.name}`);
            warnings.push(
              `language "${screen.locale.name}" sem efeito visível no text de ${screen.route} ` +
                `(lang da página: ${declaracao.lang ?? "nenhum"}): ` +
                "declare capture.locales[].query/storage com o mecanismo do site",
            );
          }
        }

        // Estado capturado num tema só, sem contraparte no plano:
        // vira o tema na mesma página (atributo/classe no root, o
        // mecanismo do toggle do site) e relê a árvore como tela
        // de prova de constância. Controle com cor própria dentro
        // de pai de outra cor (zoom do grafo, output do jogo) não
        // tem cadeia de herança nem testemunha na base — só a cor
        // relida no outro tema distingue literal de token. Tema
        // só por storage/query/colorScheme não vira pós-load: sem
        // atributo/classe não há prova, e virada sem efeito na
        // raiz descarta a prova em vez de marcar tudo constante.
        // Depois de screenshot e determinismo: a página fecha em
        // seguida, nada da captura real é contaminado.
        const outroTema =
          screen.state && screen.theme
            ? captureEfetiva.themes.find(
                (tema) =>
                  tema.name !== screen.theme?.name &&
                  (tema.attributes || tema.classes),
              )
            : undefined;
        const temContraparte =
          outroTema !== undefined &&
          plano.some(
            (candidata) =>
              candidata.route === screen.route &&
              candidata.breakpoint.name === screen.breakpoint.name &&
              candidata.locale?.name === screen.locale?.name &&
              candidata.state?.name === screen.state?.name &&
              candidata.theme?.name === outroTema.name,
          );
        if (outroTema && !temContraparte) {
          try {
            const antes = await pagina.evaluate<typeof declaracao>(
              scriptAssert(setup),
            );
            const depois = await pagina.evaluate<typeof declaracao>(
              scriptAssert({ ...setup, theme: outroTema }),
            );
            const virou =
              depois.background !== antes.background ||
              depois.color !== antes.color ||
              depois.themeName !== antes.themeName ||
              depois.classeDark !== antes.classeDark;
            if (!virou) {
              warnings.push(
                `prova de constância sem efeito em ${screen.route} (${screen.variantName}): ` +
                  `virar pra "${outroTema.name}" não mudou a raiz — constância do estado segue por testemunha/base, limitação nomeada`,
              );
            } else {
              const prova = await pagina.evaluate<CapturaComLimitacoes>(
                scriptExtrator(),
              );
              if (prova?.root)
                proofScreens.push({
                  route: screen.route,
                  title: prova.title,
                  size: {
                    name: screen.variantName,
                    width: screen.breakpoint.width,
                    height: screen.breakpoint.height,
                  },
                  root: slimProofTree(prova.root),
                  themeName: outroTema.name,
                  ...(screen.locale ? { language: screen.locale.name } : {}),
                  ...(screen.state ? { state: screen.state.name } : {}),
                });
            }
          } catch (erroProva) {
            warnings.push(
              `prova de constância falhou em ${screen.route} (${screen.variantName}): ` +
                `${describeError(erroProva)} — constância do estado segue por testemunha/base, limitação nomeada`,
            );
          }
        }

        screens.push({
          route: screen.route,
          title: captureMode.title,
          size: {
            name: screen.variantName,
            width: screen.breakpoint.width,
            height: screen.breakpoint.height,
          },
          root: captureMode.root,
          ...(screen.theme ? { themeName: screen.theme.name } : {}),
          ...(screen.locale ? { language: screen.locale.name } : {}),
          ...(screen.state ? { state: screen.state.name } : {}),
          variant: screen.variantName,
          limitations: captureMode.limitations ?? [],
          limitationsTotal:
            captureMode.limitationsTotal ??
            (captureMode.limitations ?? []).length,
          limitationsTruncated: captureMode.limitationsTruncated ?? 0,
          stability,
          events: pagina.events(),
          signature,
          fontes: captureMode.fontes ?? [],
        });
      } catch (erro) {
        if (erro instanceof BriefingError) throw erro;
        throw new BriefingError(
          "CAPTURE_FAILED",
          `captureMode falhou em ${url} (${screen.variantName}): ${describeError(erro)}`,
          { cause: erro },
        );
      } finally {
        await pagina.close();
      }
      options.onProgress?.(
        `screen ${screenIndex}/${plano.length} done in ${Math.round((Date.now() - screenStartedAt) / 1000)}s`,
      );
    }
  } finally {
    await driver.fechar();
  }

  // Componentes: maior breakpoint de cada variante (rota×tema×
  // idioma×estado), não só da rota — variante não some no dedupe.
  const chaveVariante = (t: CapturedScreen): string =>
    `${t.route}|${t.themeName ?? ""}|${t.language ?? ""}|${t.state ?? ""}`;
  const _unicas = [...new Set(screens.map(chaveVariante))].flatMap((chave) => {
    const daVariante = screens.filter((t) => chaveVariante(t) === chave);
    const maior = daVariante.reduce((a, b) =>
      b.size.width > a.size.width ? b : a,
    );
    return maior ? [maior] : [];
  });
  // Cor constante entre temas em TODA tela (não só modelo de
  // componente): painel escuro constante com texto claro nos dois
  // modes não pode ligar em token de texto e inverter no claro.
  // Estado capturado num tema só pareia com a base do outro tema;
  // com tela de prova (tema virado na mesma página), a prova
  // direta manda e veta a transferência por testemunha.
  annotateConstantColors(screens, proofScreens);
  const library = recognizeLibrary(site.root);
  annotateLibrary(screens, library);
  const components = detectComponents(screens);
  applyComponents(screens, components);

  const limitationCounts: Record<string, number> = {};
  for (const screen of screens)
    for (const limitacao of screen.limitations) {
      const chave = `${limitacao.feature}:${limitacao.status}`;
      limitationCounts[chave] = (limitationCounts[chave] ?? 0) + 1;
    }
  const resumoLimitacoes = Object.entries(limitationCounts)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([chave, total]) => `${chave} ×${total}`)
    .join(", ");
  const limitationsTotal = screens.reduce(
    (soma, screen) => soma + screen.limitationsTotal,
    0,
  );
  const limitacoesMostradas = screens.reduce(
    (soma, screen) => soma + screen.limitations.length,
    0,
  );
  const limitationsTruncated = screens.reduce(
    (soma, screen) => soma + screen.limitationsTruncated,
    0,
  );
  if (resumoLimitacoes)
    warnings.push(
      `mapa de limitação por nó: ${resumoLimitacoes} (detalhe por screen em limitations[] e data-briefingjs-limitacao no nó)`,
    );
  if (limitationsTruncated > 0)
    warnings.push(
      `mapa de limitação truncado: ${limitacoesMostradas} de ${limitationsTotal} limitações exibidas ` +
        `(${limitationsTruncated} fora pelo teto por screen; total declared, corte nunca silencioso)`,
    );
  warnings.push(
    `determinismo: relógio=${captureEfetiva.determinism.now ?? "real"}, ` +
      `locale=${captureEfetiva.determinism.locale ?? "do site"}, ` +
      `fuso=${captureEfetiva.determinism.timezone ?? "da máquina"}, ` +
      `semente=${captureEfetiva.determinism.seed ?? "livre"}, ` +
      `reduced-motion=${captureEfetiva.determinism.reducedMotion ? "reduce" : "no-preference"}; ` +
      `animação=${captureEfetiva.animation}` +
      (captureEfetiva.animation === "sample"
        ? ` em ${captureEfetiva.animationSampleMs}ms`
        : ""),
  );

  const bundle: CaptureBundle = {
    version: 1,
    // Timestamp canônico: com relógio determinístico declared, o
    // bundle/gabarito/grafo não carregam a hora da rodada.
    generatedAt: captureEfetiva.determinism.now ?? new Date().toISOString(),
    project,
    captureMode: "browser",
    browser: driver.kind,
    theme,
    components,
    library,
    screens,
    ...(analysis ? { analysis } : {}),
    warnings,
  };
  const graph = bundleToGraph(bundle, {
    builder: site.builder,
    site: site.name,
  });
  const reference = referenceFromBundle(bundle, {
    builder: site.builder,
    site: site.name,
    baseUrl,
  });
  // Variante no gabarito/grafo: screens já têm theme/locale no
  // contrato; estado/limitações/estabilidade entram como campos
  // aditivos por tela, e a entidade tela do grafo ganha payload —
  // página por combinação identificável nas três camadas.
  screens.forEach((screen, index) => {
    const referenceScreen = reference.screens[index];
    if (referenceScreen) {
      if (screen.themeName) referenceScreen.theme = screen.themeName;
      if (screen.language) referenceScreen.locale = screen.language;
      if (screen.state) referenceScreen.state = screen.state;
      referenceScreen.limitations = toJsonValue(screen.limitations);
      referenceScreen.limitationsTotal = screen.limitationsTotal;
      referenceScreen.limitationsTruncated = screen.limitationsTruncated;
      referenceScreen.stability = screen.stability;
      referenceScreen.signature = toJsonValue(screen.signature);
      referenceScreen.events = toJsonValue(screen.events);
    }
    const captureScreen = reference.captureScreens[index];
    if (captureScreen) {
      if (screen.themeName) captureScreen.themeName = screen.themeName;
      if (screen.language) captureScreen.language = screen.language;
      if (screen.state) captureScreen.state = screen.state;
      captureScreen.limitations = toJsonValue(screen.limitations);
      captureScreen.limitationsTotal = screen.limitationsTotal;
      captureScreen.limitationsTruncated = screen.limitationsTruncated;
      captureScreen.stability = screen.stability;
      captureScreen.signature = toJsonValue(screen.signature);
      captureScreen.events = toJsonValue(screen.events);
    }
    const entidade = graph.entities.find(
      (e) => e.id === `frame:${screen.route}@${screen.variant}`,
    );
    if (entidade) {
      entidade.payload = {
        ...entidade.payload,
        ...(screen.themeName ? { themeName: screen.themeName } : {}),
        ...(screen.language ? { language: screen.language } : {}),
        ...(screen.state ? { state: screen.state } : {}),
        limitations: toJsonValue(screen.limitations),
        limitationsTotal: screen.limitationsTotal,
        limitationsTruncated: screen.limitationsTruncated,
        stability: toJsonValue(screen.stability),
        signature: toJsonValue(screen.signature),
      };
      const detalhe = [
        screen.themeName ? `themeName ${screen.themeName}` : null,
        screen.language ? `language ${screen.language}` : null,
        screen.state ? `state ${screen.state}` : null,
      ]
        .filter(Boolean)
        .join(", ");
      entidade.provenance = {
        ...entidade.provenance,
        ...(detalhe ? { detail: detalhe } : {}),
      };
    }
  });

  const inventory = captureEfetiva.inventory ? inventoryEngine(site) : null;
  if (inventory) warnings.push(...inventory.limitations);
  const interactionGraph = captureEfetiva.interactionGraph
    ? buildInteractionGraph({
        screens: screens.map((screen) => ({
          route: screen.route,
          root: screen.root,
        })),
        states: captureEfetiva.states,
        routes: routes,
      })
    : null;
  const gabaritoFlag = options.reference ?? !captureEfetiva.devReload;
  if (!gabaritoFlag)
    warnings.push(
      "captureMode rotulada NÃO-GABARITO (dev reload opt-in): não substitui o reference do artefato de produção",
    );
  const hashCaptura = captureHash({
    routes: routes,
    screens: screens.map((screen) => ({
      route: screen.route,
      variant: screen.variant,
      signature: screen.signature.hash,
      limitationsTotal: screen.limitationsTotal,
    })),
    theme,
    determinism: captureEfetiva.determinism,
    animation: captureEfetiva.animation,
  });
  const captureMode: CaptureSummary = {
    routes: routes,
    routeSources: descobertas.sources,
    screens: screens.length,
    themes: captureEfetiva.themes.map((t) => t.name),
    locales: locales.map((l) => l.name),
    states: captureEfetiva.states.map((e) => e.name),
    axesSource: capture.axesSource,
    determinism: captureEfetiva.determinism,
    animation: captureEfetiva.animation,
    stability: captureEfetiva.stability,
    limitationCounts,
    limitations: warnings,
    limitationMap: {
      total: limitationsTotal,
      shown: limitacoesMostradas,
      truncated: limitationsTruncated,
      counts: limitationCounts,
      gate: {
        comparator: "captureMode-limitations",
        status: limitationsTotal > 0 ? "limitation" : "pass",
        findings: limitationsTotal,
        tolerance:
          "toda limitação por nó conta; truncamento declared com total, nunca corte silencioso",
      },
    },
    captureHash: hashCaptura,
    signatures: Object.fromEntries(
      screens.map((screen) => [
        `${screen.route}@${screen.variant}`,
        screen.signature,
      ]),
    ),
    resources: {
      strict: captureEfetiva.resourcesStrict,
      critical: criticos,
      counts: eventosTotais,
    },
    animations: animacoesTotais,
    recognizers: reconhecidosTotais,
    inventory,
    interactionGraph,
    determinismRepeat: captureEfetiva.determinism.repeat
      ? { checked: repeatChecadas, divergences: repeatDivergencias }
      : null,
    reference: gabaritoFlag,
    devReload: captureEfetiva.devReload,
  };
  // Pares de determinismo com nós do grafo ligados à região
  // (viewport: nó fora da dobra não entra no mapa da região).
  const slug = (value: string) =>
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "root";
  const screenshots: ScreenshotPair[] = screenshotsCapturados.map((shot) => {
    const nodes = graph.entities
      .filter(
        (e) =>
          e.kind === "no" &&
          e.route === shot.route &&
          e.breakpoint === shot.variant &&
          e.rect &&
          e.rect.x < shot.width &&
          e.rect.y < shot.height &&
          e.rect.x + e.rect.width > 0 &&
          e.rect.y + e.rect.height > 0,
      )
      .map((e) => ({
        id: e.id,
        name: e.name,
        rect: e.rect as NonNullable<typeof e.rect>,
      }));
    const base = {
      route: shot.route,
      breakpoint: shot.variant,
      ...(shot.themeName ? { theme: shot.themeName } : {}),
      ...(shot.language ? { locale: shot.language } : {}),
      ...(shot.state ? { state: shot.state } : {}),
      width: shot.width,
      height: shot.height,
      origin: "determinism" as const,
      nodes,
    };
    return {
      label:
        "determinismo da captureMode (mesma screen, duas capturas — não é site × export)",
      expected: { ...base, png: shot.png },
      obtained: { ...base, png: shot.pngRepetido },
    };
  });
  const screenshotArtifacts = screenshotsCapturados.map((shot) => ({
    path: `screenshots/${slug(shot.route)}-${slug(shot.variant)}.png`,
    png: shot.png,
  }));
  if (screenshots.length)
    warnings.push(
      `screenshot: ${screenshots.length} par(es) de determinismo (viewport, mesma screen duas vezes) ` +
        "alimentando o diff — fidelidade site × export exige render externo declared (screenshotRenders)",
    );
  return {
    bundle,
    reference,
    graph,
    captureMode,
    screenshots,
    screenshotArtifacts,
  };
}

function mergeTheme(atual: ThemeTokens, novo: ThemeTokens): ThemeTokens {
  const defaultMode = atual.defaultMode ?? novo.defaultMode;
  return {
    light: { ...novo.light, ...atual.light },
    dark: { ...novo.dark, ...atual.dark },
    ...(defaultMode ? { default: defaultMode } : {}),
    ...(atual.origins || novo.origins
      ? { origins: { ...novo.origins, ...atual.origins } }
      : {}),
    ...(atual.libraryVars || novo.libraryVars
      ? {
          libraryVars: [
            ...new Set([
              ...(atual.libraryVars ?? []),
              ...(novo.libraryVars ?? []),
            ]),
          ].sort(),
        }
      : {}),
  };
}

/** CSS fonte do projeto (origem/uso de token), sem node_modules/output. */
export function collectCssSources(
  site: ResolvedSite,
): { path: string; css: string; origin: "project" }[] {
  const fontes: { path: string; css: string; origin: "project" }[] = [];
  const ignorar = new Set([
    "node_modules",
    ".git",
    ".output",
    ".next",
    "dist",
    "build",
    "export",
    "coverage",
    ".turbo",
  ]);
  const scan = (folder: string, profundidade: number): void => {
    if (profundidade > 6 || fontes.length >= 200) return;
    let entries: string[];
    try {
      entries = readdirSync(folder);
    } catch {
      return;
    }
    for (const input of entries) {
      if (ignorar.has(input) || input.startsWith(".")) continue;
      const path = join(folder, input);
      let info: ReturnType<typeof statSync>;
      try {
        info = statSync(path);
      } catch {
        continue;
      }
      if (info.isDirectory()) scan(path, profundidade + 1);
      else if (input.endsWith(".css") && info.size <= 2_000_000) {
        fontes.push({
          path: path,
          css: readFileSync(path, "utf8"),
          origin: "project",
        });
      }
    }
  };
  scan(site.root, 0);
  return fontes;
}

/**
 * Classifica os tokens do grafo com origem e uso reais do CSS
 * fonte: declared no projeto = project; uso = var(--x) no CSS.
 * Sem isso o theme é só count sem origem — o 1269/1269.
 */
export function enrichThemeFromCss(
  graph: BundleGraph,
  fontes: { path: string; css: string }[],
): void {
  if (fontes.length === 0) return;
  const css = fontes.map((f) => f.css).join("\n");
  const tokens = graph.entities
    .filter((e) => e.kind === "token")
    .map((entity) => {
      const name = entity.name;
      const declared = new RegExp(`${name.replace(/[-]/g, "\\-")}\\s*:`).test(
        css,
      );
      const uses =
        css.split(`var(${name}`).length -
        1 +
        (css.split(`var( ${name}`).length - 1);
      const preset = {
        name: name,
        valueLight: graph.theme.light[name] ?? null,
        valueDark: graph.theme.dark[name] ?? null,
        origin: declared ? ("project" as const) : ("library" as const),
        uses,
        originKnown: declared,
        originEvidence: declared
          ? "declared no CSS fonte do project"
          : "ausente do CSS fonte do project (origin não comprovada)",
      };
      entity.payload = {
        ...entity.payload,
        origin: preset.origin,
        uses,
        originKnown: declared,
      };
      return preset;
    });
  graph.theme.tokens = tokens;
}

/** Pasta do artefato do motor (arquivo entry -> pasta do output). */
export function engineOutputDir(artifact: string): string {
  if (existsSync(artifact) && statSync(artifact).isDirectory()) return artifact;
  const folder = dirname(artifact);
  return basename(folder) === "server" ? dirname(folder) : folder;
}

export interface FigmaArtifactsResult {
  outDir: string;
  files: string[];
  graph: BundleGraph;
  reference: Reference;
  report: Awaited<ReturnType<typeof compareAll>>;
  manifestPath: string;
  limitations: string[];
  /** Resumo da captura: rotas/fontes, eixos, determinismo, limitações por nó. */
  captureMode: CaptureSummary;
}

/**
 * A metade Figma da rodada, sobre o artefato já servido: gabarito
 * separado primeiro, grafo, emissão (emitAll) e comparador
 * (compareAll) — tudo na pasta de saída, fora do artefato do site.
 */
export async function buildFigmaArtifacts(
  site: ResolvedSite,
  servidor: ProductionServer,
  options: {
    outDir?: string;
    rotasDoMotor?: string[];
    onProgress?: (message: string) => void;
  } = {},
): Promise<FigmaArtifactsResult> {
  const outDir = options.outDir ?? site.outputDir;
  // Etapa 1 (parser/build, sem Chromium): primeira versão deduzida
  // do código — media queries por dispositivo incluídas. Etapa 2
  // (Chromium): gabarito + polimento corrigindo a geometria.
  const stageOne = await runStageOneParserBuild(
    site,
    servidor.url,
    site.routes?.length ? site.routes : ["/"],
    site.breakpoints,
  );
  console.log(
    `[briefingjs] etapa 1 (parser, sem Chromium): ${stageOne.screens.length} screen(s) deduzidas ` +
      `(${stageOne.screens.map((s) => `${s.breakpoint} ${s.width}×${s.height}/${s.nodeCount} nós`).join(", ")}); ` +
      `theme ${stageOne.themeTokens.light} light/${stageOne.themeTokens.dark} dark`,
  );
  const {
    bundle,
    reference,
    graph,
    captureMode,
    screenshots,
    screenshotArtifacts,
  } = await captureProduction(site, servidor.url, {
    rotasDoMotor: options.rotasDoMotor ?? [],
    ...(options.onProgress ? { onProgress: options.onProgress } : {}),
  });
  const polish = polishAgainstGabarito(
    stageOne,
    bundle.screens.map((screen) => ({
      breakpoint: screen.size.name.split("·")[0] ?? screen.size.name,
      nodeCount: countTreeNodes(screen.root),
    })),
  );
  console.log(
    `[briefingjs] etapa 2 (Chromium reference+polimento): ${polish.gabaritoScreens} screen(s), ` +
      `${polish.corrections.length} correção(ões) nomeadas`,
  );
  // Capturas salvas já, antes da emissão: se os gates do plano
  // recusarem o .fig, os PNGs de cada screen continuam no export
  // pra inspeção — captura não some junto com a emissão que falhou.
  for (const shot of screenshotArtifacts) {
    const destino = join(outDir, shot.path);
    mkdirSync(dirname(destino), { recursive: true });
    writeFileSync(destino, shot.png);
  }
  if (screenshotArtifacts.length)
    console.log(
      `[briefingjs] ${screenshotArtifacts.length} captura(s) salvas em ${join(outDir, "screenshots")}`,
    );
  const cssSources = collectCssSources(site);
  enrichThemeFromCss(graph, cssSources);

  // Renders externos opcionais (screenshotRenders na config):
  // PNG expected × obtido declareds pelo dono do projeto.
  const externos: ScreenshotPair[] = [];
  for (const declaracao of site.screenshotRenders ?? []) {
    const lerPng = (path: string) => {
      const absoluto = resolve(site.projectRoot, path);
      if (!existsSync(absoluto))
        throw new BriefingError(
          "ARTIFACT_MISSING",
          `render externo de screenshot não encontrado: ${absoluto}`,
          {
            hint: "screenshotRenders[] no briefingjs.json aponta PNG relativo à root do project",
          },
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

  const saidaDentroDoArtefato =
    outDir === servidor.artifact || outDir.startsWith(`${servidor.artifact}/`);
  const limitations = [
    ...servidor.limitations,
    ...stageOne.limitations,
    ...polish.corrections.map((c) => `polimento etapa 2: ${c}`),
    ...(saidaDentroDoArtefato
      ? [
          "saída Figma dentro da folder do site vanilla: artefato servido intacto, Figma em subpasta própria",
        ]
      : []),
  ];
  let emitido: EmitResult;
  try {
    // Emissão em quarantine com varredura do conjunto completo
    // (manifesto/bundle/gabarito/compare-report inclusos) e
    // failOnSecret bloqueante por padrão: segredo ou asset sem
    // procedência não deixa artefato no destino. Vanilla: o
    // artefato é a própria pasta e a saída Figma mora dentro
    // dela — declarar outputDir faria o emit recusar.
    emitido = await emitAll(
      asJsonStreamValue(bundle),
      asJsonStreamValue(graph),
      asJsonStreamValue(reference),
      outDir,
      {
        engine: {
          builder: site.builder,
          ...(saidaDentroDoArtefato
            ? {}
            : { outputDir: engineOutputDir(servidor.artifact) }),
          ...(servidor.buildCommand ? { command: servidor.buildCommand } : {}),
        },
        fonte: servidor.url,
        cssSources,
        assetDeclarations: site.assets ?? [],
        siteRoot: site.root,
        baseUrl: servidor.url,
        paletteJpg: site.paletteJpg ?? false,
        failOnSecret: true,
        screenshots: [...screenshots, ...externos],
        screenshotArtifacts,
        // bundle.json em streaming pelo emitAll (json, sem string
        // gigante retida); bundle-graph.json o próprio emitAll
        // escreve — duplicar aqui segurava outra cópia de 100+ MB.
        extraArtifacts: [
          { path: "bundle.json", json: asJsonStreamValue(bundle) },
        ],
        limitations,
        manifestExtra: {
          site: site.name,
          builder: site.builder,
          generatedAt: new Date().toISOString(),
          canonicalUrl: canonicalizeUrl(servidor.url),
          captureHash: captureMode.captureHash,
          reference: captureMode.reference,
          buildCommand: servidor.buildCommand ?? null,
          artifact: servidor.artifact,
          url: servidor.url,
          routes: graph.manifest.routes,
          counts: graph.manifest.counts,
          capture: toJsonValue(captureMode),
        },
      },
    );
  } catch (erro) {
    throw new BriefingError(
      "EMIT_FAILED",
      `emissão Figma falhou: ${describeError(erro)}`,
      {
        cause: erro,
      },
    );
  }
  const report = emitido.report as
    | FigmaArtifactsResult["report"]
    | null
    | undefined;
  if (!report)
    throw new BriefingError(
      "COMPARE_FAILED",
      "comparador não rodou na emissão com reference",
    );
  const files = emitido.files.map((name) => join(outDir, name));
  const manifestPath = join(outDir, "briefingjs-manifest.json");
  const limitationsFinais = emitido.limitations ?? limitations;

  // .output/figma opt-in: espelha .fig + manifesto dentro do
  // artefato só quando capture.outputFigma=true — padrão é não
  // tocar no artefato do motor.
  if (captureDoSite(site).outputFigma) {
    const pastaFigma = join(engineOutputDir(servidor.artifact), "figma");
    mkdirSync(pastaFigma, { recursive: true });
    for (const name of ["briefingjs.fig", "briefingjs-manifest.json"]) {
      const origin = join(outDir, name);
      if (existsSync(origin)) {
        copyFileSync(origin, join(pastaFigma, name));
        files.push(join(pastaFigma, name));
      }
    }
    limitationsFinais.push(
      `capture.outputFigma=true: .fig/manifesto espelhados em ${pastaFigma} (opt-in; artefato do motor tocado só aqui)`,
    );
  }
  return {
    outDir,
    files,
    graph,
    reference,
    report,
    manifestPath,
    limitations: limitationsFinais,
    captureMode,
  };
}

// ---------------------------------------------------------------------------
// Plugin Vite briefingjs() com module Nitro em .nitro
// ---------------------------------------------------------------------------

/** Superfície mínima do Nitro que o module usa (sem depender dos tipos dele). */
export interface NitroLike {
  options: {
    rootDir?: string;
    dev?: boolean;
    output?: { dir?: string; publicDir?: string; serverDir?: string };
  };
  hooks: {
    hook: (name: string, fn: (...args: never[]) => unknown) => void;
  };
  logger?: { info?: (msg: string) => void; warn?: (msg: string) => void };
}

export interface BriefingPluginOptions {
  /** Pasta de saída Figma (relativa à raiz). Padrão: config ou "export/<nome>". */
  output?: string;
  /** Override de rotas. Omitido = descoberta do motor + crawl. */
  routes?: string[];
  breakpoints?: Breakpoint[];
  /** Temas a capturar (atalho; mecanismo fino em capture.themes). */
  themes?: (string | ThemeAxis)[];
  /** Idiomas a capturar (atalho; mecanismo fino em capture.locales). */
  locales?: (string | LocaleAxis)[];
  /** Bloco capture completo (estados, tetos, stability, determinismo). */
  capture?: CaptureConfigInput;
  /** Declarações de procedência de assets (gate de licença). */
  assets?: ResolvedSite["assets"];
  /** palette.jpg opt-in fora do núcleo. Padrão: false/config. */
  paletteJpg?: boolean;
  screenshotRenders?: ResolvedSite["screenshotRenders"];
  /** true = erro do briefingjs derruba o build. Padrão: isola e declara. */
  failOnError?: boolean;
  enabled?: boolean;
}

/** Plugin Vite mínimo (estrutural; não exige vite instalado aqui). */
export interface BriefingVitePlugin {
  name: string;
  apply: "build";
  sharedDuringBuild: true;
  nitro: { name: string; setup: (nitro: NitroLike) => void };
  configResolved: (config: { root: string; command: string }) => void;
  buildApp: {
    order: "post";
    handler: (builder: unknown) => Promise<void>;
  };
}

function siteDoPlugin(
  root: string,
  options: BriefingPluginOptions,
): ResolvedSite {
  const captureEntrada: CaptureConfigInput = {
    ...options.capture,
    ...(options.themes ? { themes: options.themes } : {}),
    ...(options.locales ? { locales: options.locales } : {}),
  };
  const temCapturePlugin = Object.keys(captureEntrada).length > 0;
  const config = loadConfig(root);
  if (config) {
    const sites = resolveSites(root, config);
    const site = sites.find((s) => s.root === resolve(root)) ?? sites[0];
    if (site) {
      const capture = temCapturePlugin
        ? resolveCapture(site.root, { capture: captureEntrada })
        : site.capture;
      return {
        ...site,
        ...(options.routes ? { routes: options.routes } : {}),
        ...(options.breakpoints ? { breakpoints: options.breakpoints } : {}),
        ...(options.output ? { outputDir: resolve(root, options.output) } : {}),
        ...(options.assets ? { assets: options.assets } : {}),
        ...(options.paletteJpg !== undefined
          ? { paletteJpg: options.paletteJpg }
          : {}),
        ...(options.screenshotRenders
          ? { screenshotRenders: options.screenshotRenders }
          : {}),
        themes: capture.themes.map((t) => t.name),
        locales: capture.locales.map((l) => l.name),
        capture,
      } as ResolvedSite;
    }
  }
  const capture = resolveCapture(resolve(root), { capture: captureEntrada });
  return {
    name: "site",
    projectRoot: resolve(root),
    root: resolve(root),
    builder: detectBuilder(root),
    routes: options.routes ?? [],
    breakpoints: options.breakpoints ?? [
      { name: "mobile", width: 390, height: 844 },
      { name: "tablet", width: 834, height: 1112 },
      { name: "wide", width: 1440, height: 900 },
    ],
    themes: capture.themes.map((t) => t.name),
    locales: capture.locales.map((l) => l.name),
    outputDir: resolve(root, options.output ?? "export"),
    assets: options.assets ?? [],
    paletteJpg: options.paletteJpg ?? false,
    screenshotRenders: options.screenshotRenders ?? [],
    capture,
  } as ResolvedSite;
}

/**
 * O escapamento: `plugins: [nitro(), tanstackStart(), briefingjs()]`.
 * Com Nitro, quem dispara é o hook `compiled` (artefato pronto);
 * sem Nitro (Vite puro), o `buildApp` post do Vite. Nos dois casos
 * o build normal já aconteceu intacto e o Figma sai ao lado.
 */
export function briefingjs(
  options: BriefingPluginOptions = {},
): BriefingVitePlugin {
  let root = process.cwd();
  let nitroVisto = false;
  let rotasPrerender = new Set<string>();
  let rodada: Promise<void> | null = null;

  const rodar = async (artifactDir?: string): Promise<void> => {
    if (options.enabled === false) return;
    rodada ??= (async () => {
      const site = siteDoPlugin(root, options);
      if (artifactDir) site.artifactDir = artifactDir;
      // Build normal já foi (compiled/buildApp post): só servir o
      // artefato intacto e buildar o Figma junto, na mesma rodada.
      // Rotas do prerender entram como fonte da descoberta (não
      // override): crawl/manifesto completam, config/--rotas ganha.
      const servidor = await serveProduction(site);
      try {
        const resultado = await buildFigmaArtifacts(site, servidor, {
          rotasDoMotor: [...rotasPrerender].filter((r) => r.startsWith("/")),
        });
        // Manifesto ao lado do artefato do site, análogo ao nitro.json:
        // arquivo adicional, sem tocar em nada que o motor emitiu.
        const pastaArtefato = artifactDir ?? join(site.root, ".output");
        if (existsSync(pastaArtefato)) {
          writeFileSync(
            join(pastaArtefato, "briefingjs.json"),
            `${JSON.stringify(
              {
                version: 1,
                kind: "briefingjs/manifest",
                site: site.name,
                builder: site.builder,
                figmaReal: "not-proved",
                output: resultado.outDir,
                manifest: resultado.manifestPath,
                compareOk: resultado.report?.ok ?? null,
              },
              null,
              2,
            )}\n`,
          );
        }
        console.log(
          `[briefingjs] Figma buildado junto: ${resultado.files.length} arquivos em ${resultado.outDir} ` +
            `(Figma real provado no lab html em 2026-12-26; esta emissão não reimportada)`,
        );
      } finally {
        await servidor.close();
      }
    })().catch((erro: unknown) => {
      // Padrão seguro (issue §11): falha isolada e declared, build
      // de produção intacto. Só derruba se foi pedido explicitamente.
      const site = siteDoPlugin(root, options);
      try {
        mkdirSync(site.outputDir, { recursive: true });
        writeFileSync(
          join(site.outputDir, "briefingjs-manifest.json"),
          `${JSON.stringify(
            {
              version: 1,
              kind: "briefingjs/manifest",
              site: site.name,
              builder: site.builder,
              figmaReal: "not-proved",
              status: "failed",
              error: describeError(erro),
            },
            null,
            2,
          )}\n`,
        );
      } catch {
        // Nem o manifesto deu pra gravar: o erro original é o que importa.
      }
      console.error(
        `[briefingjs] Figma não buildou (build do site intacto): ${describeError(erro)}`,
      );
      if (options.failOnError) throw erro;
    });
    return rodada;
  };

  return {
    name: "briefingjs",
    apply: "build",
    sharedDuringBuild: true,
    nitro: {
      name: "briefingjs",
      setup(nitro: NitroLike) {
        nitroVisto = true;
        if (nitro.options.rootDir) root = nitro.options.rootDir;
        nitro.hooks.hook("build:before", () => {
          nitro.logger?.info?.(
            "[briefingjs] junto do build: Figma sai no compiled",
          );
        });
        nitro.hooks.hook("prerender:routes", (routes: Set<string>) => {
          // Só lê: rota do motor não se mexe. Serve de gabarito de
          // rotas quando a config não declara as suas.
          rotasPrerender = new Set(routes);
        });
        nitro.hooks.hook("compiled", async () => {
          if (nitro.options.dev) return;
          await rodar(nitro.options.output?.dir);
        });
      },
    },
    configResolved(config) {
      root = config.root;
    },
    buildApp: {
      order: "post",
      async handler() {
        // Com Nitro, o compiled já disparou (ou vai disparar dentro
        // do buildEnvironments dele): não duplicar. Sem Nitro é
        // Vite puro: environments buildados, dist pronto, roda aqui.
        if (nitroVisto) return;
        await rodar();
      },
    },
  };
}

/**
 * Dev reload opt-in (capture.devReload): captura do dev server a
 * cada hot update, gravada ROTULADA não-gabarito. Gabarito de
 * verdade continua sendo o do artefato de produção (build).
 */
export interface BriefingDevReloadPlugin {
  name: string;
  apply: "serve";
  handleHotUpdate: (ctx?: { file?: string }) => Promise<void>;
}

export function briefingjsDevReload(options: {
  /** URL do dev server já rodando. */
  url: string;
  root?: string;
  output?: string;
  capture?: CaptureConfigInput;
  enabled?: boolean;
}): BriefingDevReloadPlugin {
  return {
    name: "briefingjs-dev-reload",
    apply: "serve",
    async handleHotUpdate() {
      if (options.enabled === false) return;
      const root = resolve(options.root ?? process.cwd());
      const capture = resolveCapture(root, {
        capture: { ...options.capture, devReload: true },
      });
      const site = {
        name: "site",
        projectRoot: root,
        root,
        builder: detectBuilder(root),
        routes: [],
        breakpoints: [{ name: "wide", width: 1440, height: 900 }],
        themes: capture.themes.map((themeName) => themeName.name),
        locales: capture.locales.map((language) => language.name),
        outputDir: resolve(root, options.output ?? join("export", "site")),
        capture,
      } as ResolvedSite;
      const { captureMode } = await captureProduction(site, options.url, {
        reference: false,
      });
      mkdirSync(site.outputDir, { recursive: true });
      writeFileSync(
        join(site.outputDir, "dev-capture.json"),
        `${JSON.stringify(
          {
            version: 1,
            kind: "briefingjs/dev-capture",
            reference: false,
            label: "dev reload opt-in — NÃO é reference de produção",
            captureHash: captureMode.captureHash,
            captureMode,
          },
          null,
          2,
        )}\n`,
      );
    },
  };
}

export const nitroBuilder = {
  id: "nitro" as const satisfies BuilderId,
  buildProduction,
  serveProduction,
  briefingjs,
};

/** Registry handler (detect/extract/emit) for the Nitro engine. */
export const nitroBuilderHandler: BuilderHandler<NitroState> = {
  kind: "nitro",
  priority: 12,
  labs: ["tanstack", "vue-nuxt (under Nuxt)", "solid (planned)"],
  detect: (evidence) =>
    hasDependency(evidence, "nitro") !== null ||
    configFilesOf(evidence, ["nitro.config"]).length > 0 ||
    configTextMatches(evidence, /from\s+["']nitro(\/vite)?["']/),
  extract: (evidence) => ({
    kind: "nitro",
    preset: configTextMatches(evidence, /preset:\s*["']([^"']+)["']/)
      ? "declared"
      : null,
    configFiles: configFilesOf(evidence, ["nitro.config", "vite.config"]),
    outputDirs: [".output"],
    buildCommand: scriptOf(evidence, "build") ?? "vite build",
    devCommand: scriptOf(evidence, "dev"),
    evidence: evidenceOf(evidence, ["nitro"], ["nitro.config", "vite.config"]),
    proven: true,
    limitations: [],
    labs: ["tanstack", "vue-nuxt (under Nuxt)", "solid (planned)"],
  }),
  emit: (state) => builderPlan(state),
  buildProduction,
};
