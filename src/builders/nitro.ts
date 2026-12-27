// Encaixe Nitro/Vite + runner de produção + pipeline Figma.
//
// Requisito central: buildar o código JUNTO do Figma. O motor
// continua funcionando como sempre — o build normal do site
// acontece de fato e o artefato normal (.output/dist/pasta)
// sai intacto; o briefingjs roda junto, na mesma rodada, e o
// Figma é saída adicional. Nada aqui substitui, desvia ou
// escreve dentro do artefato do site (só o manifesto
// briefingjs.json ao lado dele, no modo plugin).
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
//    briefingjs é isolado e declarado no manifesto — nunca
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
import {
  anotarBiblioteca,
  reconhecerBiblioteca,
} from "../../old/builder/src/biblioteca.js";
import { acharNavegador } from "../../old/builder/src/browser.js";
import {
  aplicarImagensDaArvore,
  type CapturaRota,
} from "../../old/builder/src/capture.js";
import {
  aplicarComponentes,
  detectarComponentes,
} from "../../old/builder/src/components.js";
import { PROPRIEDADES } from "../../old/builder/src/css.js";
import { detectarProjeto } from "../../old/builder/src/detect.js";
import { portaLivre } from "../../old/builder/src/server.js";
import type {
  Bundle as BundleAntigo,
  Tela,
  Theme,
} from "../../old/builder/src/types.js";
import { compareAll } from "../compare/compare.js";
import {
  type Breakpoint,
  BriefingError,
  type BuilderId,
  type BuildProductionOptions,
  type BundleGraph,
  describeError,
  type EmitResult,
  type Gabarito,
  type ProductionServer,
  type ResolvedSite,
  type ScreenshotPair,
} from "../core/contracts.js";
import { bundleToGraph, gabaritoFromBundle } from "../core/graph.js";
import { decodePng } from "../core/png.js";
import { descobrirRotas } from "../../old/builder/src/routes.js";
import {
  BUILDER_LIMITATIONS,
  captureDoSite,
  type CaptureConfigInput,
  type CaptureState,
  detectBuilder,
  detectPackageManager,
  type LocaleAxis,
  loadConfig,
  normalizeLocaleAxis,
  readPackageJson,
  type ResolvedCapture,
  resolveCapture,
  resolveSites,
  type ThemeAxis,
} from "../detect/detect.js";
import { emitAll } from "../emit/emit.js";
import {
  countTreeNodes,
  polishAgainstGabarito,
  runStageOneParserBuild,
} from "./stages.js";
import {
  buildInteractionGraph,
  canonicalizeUrl,
  captureDoctor,
  captureHash,
  type CaptureEvent,
  classifyCaptureEvents,
  describeCaptureEvent,
  type EngineInventory,
  inventoryEngine,
  type InteractionGraph,
  parseSitemapRoutes,
  type ScreenSignature,
  screenSignature,
} from "./capture-extras.js";

export {
  buildInteractionGraph,
  canonicalizeCaptureValue,
  canonicalizeUrl,
  captureDoctor,
  captureHash,
  type CaptureEvent,
  classifyCaptureEvents,
  type DriverDoctor,
  type EngineInventory,
  inventoryEngine,
  type InteractionGraph,
  parseSitemapRoutes,
  type ScreenSignature,
  screenSignature,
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
  saida?: () => string,
): Promise<void> {
  const fim = Date.now() + timeoutMs;
  let ultimoErro: unknown = null;
  while (Date.now() < fim) {
    if (processo && processo.exitCode !== null) {
      throw new BriefingError(
        "SERVE_FAILED",
        `servidor do artefato saiu com código ${processo.exitCode} antes de responder em ${url}` +
          (saida ? `\n${saida().slice(-2000)}` : ""),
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
      (saida ? `\n${saida().slice(-2000)}` : ""),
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
  pasta: string,
  options: { port?: number; spaFallback?: boolean } = {},
): Promise<{ url: string; close: () => Promise<void> }> {
  const raiz = resolve(pasta);
  const porta = options.port ?? (await freePort());
  const url = `http://127.0.0.1:${porta}`;
  const servidor: Server = createServer((req, res) => {
    let caminho: string;
    try {
      caminho = normalize(
        decodeURIComponent(new URL(req.url ?? "/", url).pathname),
      );
    } catch {
      res.writeHead(400).end("url inválida");
      return;
    }
    let arquivo = join(raiz, caminho === "/" ? "index.html" : caminho);
    if (!arquivo.startsWith(raiz)) {
      res.writeHead(403).end("fora da pasta servida");
      return;
    }
    if (existsSync(arquivo) && statSync(arquivo).isDirectory()) {
      arquivo = join(arquivo, "index.html");
    }
    if (!existsSync(arquivo)) {
      // Rota limpa (/sobre -> sobre.html ou sobre/index.html) e,
      // pra SPA, fallback pro index — igual host estático comum.
      const limpa = [`${arquivo}.html`, join(arquivo, "index.html")].find((c) =>
        existsSync(c),
      );
      if (limpa) arquivo = limpa;
      else if (options.spaFallback && existsSync(join(raiz, "index.html"))) {
        arquivo = join(raiz, "index.html");
      } else {
        res.writeHead(404).end("não encontrado");
        return;
      }
    }
    res.writeHead(200, {
      "content-type":
        TIPOS[extname(arquivo).toLowerCase()] ?? "application/octet-stream",
    });
    if (req.method === "HEAD") {
      res.end();
      return;
    }
    createReadStream(arquivo).pipe(res);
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
  let saida = "";
  const coletar = (dados: Buffer): void => {
    const texto = dados.toString();
    saida += texto;
    options.onOutput?.(texto);
  };
  processo.stdout?.on("data", coletar);
  processo.stderr?.on("data", coletar);
  try {
    await waitForServer(url, options.timeoutMs, processo, () => saida);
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
 * senão limitação declarada em erro legível. Override manual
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
    pasta: string,
    spaFallback: boolean,
  ): Promise<ProductionServer> => {
    const servidor = await serveStaticDir(pasta, { port: porta, spaFallback });
    return { ...servidor, builder: site.builder, artifact: pasta, limitations };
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
          "sem .output/server/index.mjs: servindo a parte estática do output",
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
      hint: "rode o build do projeto antes, ou declare outputDir/startCommand no briefingjs.json",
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
      "HTML/CSS/JS vanilla: não há build; a pasta é o artefato e é servida como está",
    );
  } else if (options.skipBuild) {
    limitations.push(
      "build pulado a pedido (--sem-build): servindo artefato existente",
    );
  } else {
    comando = buildCommandFor(site) ?? undefined;
    if (!comando) {
      limitations.push(
        'sem script "build" no package.json e sem buildCommand na config: servindo artefato existente, se houver',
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
// carrega a fonte; corte por teto é limitação declarada.
// ---------------------------------------------------------------------------

export interface DiscoveredRoutes {
  routes: string[];
  /** rota -> fontes que a declararam ("nitro-prerender", "tanstack", "crawl"...). */
  sources: Record<string, string[]>;
  limitations: string[];
  /** Idiomas declarados no HTML servido (hreflang), quando houver 2+. */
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
  const origem = new URL(base);
  if (url.origin !== origem.origin) return null;
  if (!/^https?:$/.test(url.protocol)) return null;
  let caminho: string;
  try {
    caminho = decodeURIComponent(url.pathname);
  } catch {
    caminho = url.pathname;
  }
  caminho = caminho.replace(/\/{2,}/g, "/");
  if (caminho.endsWith("/index.html"))
    caminho = caminho.slice(0, -"index.html".length);
  if (caminho.length > 1 && caminho.endsWith("/"))
    caminho = caminho.slice(0, -1);
  if (caminho === "") caminho = "/";
  if (EXTENSOES_NAO_ROTA.test(caminho)) return null;
  if (caminho.startsWith("/api/") || caminho === "/api") return null;
  return caminho;
}

function globParaRegExp(glob: string): RegExp {
  const escapado = glob
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*/g, ".*")
    .replace(/\?/g, ".");
  return new RegExp(`^${escapado}$`);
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
    const rota = normalizeRoute(href, base);
    if (rota) routes.add(rota);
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
  const adicionar = (rota: string | null, fonte: string): void => {
    if (rota && !routes.has(rota)) routes.set(rota, fonte);
  };

  // Nitro: .output/public com HTML prerenderizado = rota do motor.
  const publicDir = site.artifactDir
    ? join(resolve(site.root, site.artifactDir), "public")
    : join(site.root, ".output", "public");
  if (existsSync(publicDir)) {
    const andar = (pasta: string, profundidade: number): void => {
      if (profundidade > 6 || routes.size >= 500) return;
      let entradas: string[];
      try {
        entradas = readdirSync(pasta).sort();
      } catch {
        return;
      }
      for (const entrada of entradas) {
        const caminho = join(pasta, entrada);
        let info;
        try {
          info = statSync(caminho);
        } catch {
          continue;
        }
        if (info.isDirectory()) andar(caminho, profundidade + 1);
        else if (entrada.endsWith(".html")) {
          const rel = caminho.slice(publicDir.length).replace(/\\/g, "/");
          if (/\/(?:404|200|500)\.html$/.test(rel)) continue;
          adicionar(
            normalizeRoute(rel, "http://briefingjs.local"),
            "nitro-prerender (.output/public)",
          );
        }
      }
    };
    andar(publicDir, 0);
  }

  // Sitemap do artefato/public: rota declarada pelo motor/site.
  if (options.sitemap !== false) {
    for (const candidato of [
      join(publicDir, "sitemap.xml"),
      join(site.root, "public", "sitemap.xml"),
      join(site.root, "dist", "sitemap.xml"),
      join(site.root, "sitemap.xml"),
    ]) {
      if (!existsSync(candidato)) continue;
      for (const rota of parseSitemapRoutes(readFileSync(candidato, "utf8")))
        adicionar(
          normalizeRoute(rota, "http://briefingjs.local"),
          "sitemap.xml",
        );
      break;
    }
  }

  // TanStack Router: routeTree.gen.ts declara fullPath de cada rota.
  for (const candidato of [
    join(site.root, "src", "routeTree.gen.ts"),
    join(site.root, "src", "routeTree.gen.js"),
    join(site.root, "routeTree.gen.ts"),
  ]) {
    if (!existsSync(candidato)) continue;
    const fonte = readFileSync(candidato, "utf8");
    let dinamicas = 0;
    for (const m of fonte.matchAll(/fullPath:\s*['"]([^'"]+)['"]/g)) {
      const rota = m[1] ?? "";
      if (rota.includes("$") || rota.includes("*")) {
        dinamicas++;
        continue;
      }
      adicionar(
        normalizeRoute(rota, "http://briefingjs.local"),
        "tanstack routeTree.gen",
      );
    }
    if (dinamicas > 0)
      limitations.push(
        `${dinamicas} rota(s) dinâmica(s) do TanStack ($param/splat) fora da descoberta: declare instâncias em routes/--rotas`,
      );
    break;
  }

  // TanStack file-based sem routeTree gerado: src/routes/*.tsx.
  const pastaRotas = join(site.root, "src", "routes");
  if (routes.size === 0 && existsSync(pastaRotas)) {
    const andar = (pasta: string, prefixo: string): void => {
      let entradas: string[];
      try {
        entradas = readdirSync(pasta).sort();
      } catch {
        return;
      }
      for (const entrada of entradas) {
        const caminho = join(pasta, entrada);
        if (statSync(caminho).isDirectory()) {
          if (!entrada.startsWith("_") && !entrada.includes("$"))
            andar(caminho, `${prefixo}/${entrada}`);
          continue;
        }
        if (!/\.(?:tsx|jsx|ts|js)$/.test(entrada)) continue;
        const nome = entrada.replace(/\.(?:tsx|jsx|ts|js)$/, "");
        if (nome.startsWith("__") || nome.startsWith("_") || nome.includes("$"))
          continue;
        const rota =
          nome === "index"
            ? prefixo || "/"
            : `${prefixo}/${nome.replace(/\./g, "/")}`;
        adicionar(
          normalizeRoute(rota, "http://briefingjs.local"),
          "tanstack src/routes",
        );
      }
    };
    andar(pastaRotas, "");
  }
  return { routes, limitations };
}

/**
 * Descobre as rotas a capturar. Override (config/--rotas/plugin)
 * ganha e desliga a descoberta. Sem override: motor no disco +
 * fonte + crawl BFS dos links internos do HTML servido, com
 * tetos declarados (maxRoutes/maxDepth/exclude).
 */
export async function discoverRoutes(
  site: ResolvedSite,
  baseUrl: string,
  capture: ResolvedCapture = captureDoSite(site),
  rotasDoMotor: string[] = [],
): Promise<DiscoveredRoutes> {
  const sources = new Map<string, Set<string>>();
  const limitations: string[] = [];
  const registrar = (rota: string, fonte: string): void => {
    const conjunto = sources.get(rota) ?? new Set<string>();
    conjunto.add(fonte);
    sources.set(rota, conjunto);
  };

  if (site.routes.length > 0) {
    for (const rota of site.routes)
      registrar(rota, "override (config/--rotas)");
    return {
      routes: [...site.routes],
      sources: Object.fromEntries([...sources].map(([r, f]) => [r, [...f]])),
      limitations,
      localesFromHtml: [],
    };
  }

  const engineDeclared = new Set<string>(["/"]);
  for (const rota of rotasDoMotor) {
    const normalizada = normalizeRoute(rota, baseUrl);
    if (normalizada) {
      engineDeclared.add(normalizada);
      registrar(normalizada, "nitro prerender:routes (hook do motor)");
    }
  }
  const doDisco = routesFromEngineOutput(site, {
    sitemap: capture.sitemapRoutes,
  });
  for (const [rota, fonte] of doDisco.routes) registrar(rota, fonte);
  limitations.push(...doDisco.limitations);

  const avisosFonte: string[] = [];
  try {
    for (const rota of descobrirRotas(
      detectarProjeto(site.root),
      avisosFonte,
    )) {
      const normalizada = normalizeRoute(rota, baseUrl);
      if (normalizada) registrar(normalizada, "fonte do projeto");
    }
  } catch {
    // Varredura de fonte é uma fonte entre várias; crawl decide.
  }
  registrar("/", "raiz");

  const excluidas = capture.excludeRoutes.map(globParaRegExp);
  const fora = (rota: string): boolean => excluidas.some((re) => re.test(rota));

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
      for (const rota of fila) {
        if (visitadas.has(rota)) continue;
        if (visitadas.size >= capture.maxRoutes) {
          cortadas++;
          continue;
        }
        visitadas.add(rota);
        let html: string;
        try {
          const resposta = await fetch(new URL(rota, baseUrl), {
            signal: AbortSignal.timeout(10_000),
            headers: { accept: "text/html" },
          });
          if (resposta.status >= 400) {
            if (rota !== "/")
              limitations.push(
                `rota descoberta ${rota} respondeu HTTP ${resposta.status} no servido: fora da captura`,
              );
            sources.delete(rota);
            continue;
          }
          const tipo = resposta.headers.get("content-type") ?? "";
          if (!tipo.includes("text/html")) continue;
          html = await resposta.text();
        } catch (erro) {
          // Rota que o crawl não leu não entra na captura às
          // cegas: sob carga o fetch estoura o teto e a rota
          // fantasma (ex.: /labs/html do canonical, 404 no
          // servido) derrubava a captura como recurso crítico.
          // Só rota declarada pelo motor (ou a raiz) fica.
          const kept = engineDeclared.has(rota);
          limitations.push(
            `crawl não leu ${rota}: ${describeError(erro)} (${kept ? "rota do motor mantida" : "fora da captura"})`,
          );
          if (!kept) sources.delete(rota);
          continue;
        }
        const links = extractLinksFromHtml(html, new URL(rota, baseUrl).href);
        for (const hreflang of links.hreflangs) hreflangs.add(hreflang);
        for (const destino of links.routes) {
          if (fora(destino)) continue;
          const nova = !sources.has(destino);
          registrar(destino, `crawl de links internos (de ${rota})`);
          if (nova && !visitadas.has(destino)) proximas.push(destino);
        }
      }
      fila = proximas;
      profundidade++;
    }
    if (cortadas > 0)
      limitations.push(
        `crawl cortado no teto capture.routes.maxRoutes=${capture.maxRoutes}: ${cortadas} rota(s) não visitada(s)`,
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
      "descoberta de rotas desligada (capture.routes.discover=false): só motor/fonte",
    );
  }

  let routes = [...sources.keys()].filter((r) => !fora(r));
  routes.sort((a, b) => (a === "/" ? -1 : b === "/" ? 1 : a.localeCompare(b)));
  if (routes.length > capture.maxRoutes) {
    limitations.push(
      `rotas descobertas cortadas no teto capture.routes.maxRoutes=${capture.maxRoutes}: ` +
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

export function planScreens(entrada: {
  routes: string[];
  breakpoints: Breakpoint[];
  themes: ThemeAxis[];
  locales: LocaleAxis[];
  states: CaptureState[];
  maxScreens: number;
}): PlannedScreen[] {
  const temas: (ThemeAxis | undefined)[] =
    entrada.themes.length > 0 ? entrada.themes : [undefined];
  const idiomas: (LocaleAxis | undefined)[] =
    entrada.locales.length > 0 ? entrada.locales : [undefined];
  // Filtro de eixo do estado com nome que não existe na captura é
  // estado que nunca captura em silêncio — falha alto nomeando.
  const eixos: [string, string[], (e: CaptureState) => string[] | undefined][] =
    [
      [
        "breakpoints",
        entrada.breakpoints.map((b) => b.name),
        (e) => e.breakpoints,
      ],
      ["themes", entrada.themes.map((t) => t.name), (e) => e.themes],
      ["locales", entrada.locales.map((l) => l.name), (e) => e.locales],
    ];
  for (const estado of entrada.states)
    for (const [campo, conhecidos, filtro] of eixos)
      for (const nome of filtro(estado) ?? [])
        if (!conhecidos.includes(nome))
          throw new BriefingError(
            "CONFIG_INVALID",
            `estado "${estado.name}": capture.states[].${campo} cita "${nome}", que não está entre os eixos capturados (${conhecidos.join(", ") || "nenhum"}) — o estado nunca capturaria`,
            { hint: "corrija o nome do eixo ou declare o eixo na captura" },
          );
  const estadoVale = (
    estado: CaptureState,
    route: string,
    breakpoint: Breakpoint,
    theme: ThemeAxis | undefined,
    locale: LocaleAxis | undefined,
  ): boolean =>
    (!estado.routes || estado.routes.includes(route)) &&
    (!estado.breakpoints || estado.breakpoints.includes(breakpoint.name)) &&
    (!estado.themes || (theme !== undefined && estado.themes.includes(theme.name))) &&
    (!estado.locales ||
      (locale !== undefined && estado.locales.includes(locale.name)));
  const telas: PlannedScreen[] = [];
  for (const route of entrada.routes)
    for (const breakpoint of entrada.breakpoints)
      for (const theme of temas)
        for (const locale of idiomas) {
          const estados: (CaptureState | undefined)[] = [
            undefined,
            ...entrada.states.filter((e) =>
              estadoVale(e, route, breakpoint, theme, locale),
            ),
          ];
          for (const state of estados)
            telas.push({
              route,
              breakpoint,
              ...(theme ? { theme } : {}),
              ...(locale ? { locale } : {}),
              ...(state ? { state } : {}),
              variantName: "",
            });
        }
  if (telas.length > entrada.maxScreens) {
    const estadosPorRota = entrada.routes.map(
      (r) =>
        1 +
        entrada.states.filter((e) => !e.routes || e.routes.includes(r)).length,
    );
    throw new BriefingError(
      "CONFIG_INVALID",
      `combinatória de captura estoura o teto: ${telas.length} telas > capture.maxScreens=${entrada.maxScreens} ` +
        `(${entrada.routes.length} rotas × ${entrada.breakpoints.length} breakpoints × ` +
        `${temas.length} tema(s) × ${idiomas.length} idioma(s) × estados por rota [${estadosPorRota.join(", ")}])`,
      {
        hint: "reduza breakpoints/temas/idiomas/estados, declare routes nos estados, ou suba capture.maxScreens de propósito",
      },
    );
  }
  // Variante no nome só quando há mais de uma por rota+breakpoint:
  // captura simples mantém "wide" (compatível com grafo/.fig
  // atuais); multi-eixo ganha nome único por combinação, que é o
  // que separa página/frame/nó no gabarito, bundle e grafo.
  const multiplas =
    temas.length *
      idiomas.length *
      Math.max(
        1,
        ...entrada.routes.map(
          (r) =>
            1 +
            entrada.states.filter((e) => !e.routes || e.routes.includes(r))
              .length,
        ),
      ) >
    1;
  for (const tela of telas) {
    tela.variantName = multiplas
      ? [
          tela.breakpoint.name,
          tela.theme?.name,
          tela.locale?.name,
          tela.state?.name,
        ]
          .filter(Boolean)
          .join("·")
      : tela.breakpoint.name;
  }
  return telas;
}

// ---------------------------------------------------------------------------
// Mapa de limitação por nó e tela capturada com variante.
// ---------------------------------------------------------------------------

export type LimitationStatus = "capturado" | "aproximado" | "limitacao";

export interface NodeLimitation {
  /** Caminho DOM (índices desde a raiz), mesmo do id estável do grafo. */
  caminho: string;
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
    | "resource"
    | "console";
  status: LimitationStatus;
  detail: string;
}

/** Metadados de animação por nó (getAnimations, capados). */
export interface AnimationMeta {
  tipo: string;
  nome: string;
  duracao: number | string | null;
  delay: number | null;
  iteracoes: number | "infinita" | null;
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
export type TelaCapturada = Tela & {
  tema?: string;
  idioma?: string;
  estado?: string;
  variante: string;
  limitacoes: NodeLimitation[];
  /** Total real do mapa (antes do teto) e quantas ficaram fora. */
  limitacoesTotal: number;
  limitacoesTruncadas: number;
  estabilidade: { estavel: boolean; esperouMs: number };
  /** Eventos requestfailed/console/pageerror desta tela. */
  eventos: CaptureEvent[];
  assinatura: ScreenSignature;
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
  /** Mapa de limitação: total real, exibido, truncado (declarado). */
  limitationMap: {
    total: number;
    shown: number;
    truncated: number;
    counts: Record<string, number>;
    /** Dado pronto pro gate captura-limitacoes do comparador. */
    gate: {
      comparator: "captura-limitacoes";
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
  /** devReload opt-in é rotulado: nunca gabarito de produção. */
  gabarito: boolean;
  devReload: boolean;
}

export interface CaptureResult {
  bundle: BundleAntigo;
  gabarito: Gabarito;
  graph: BundleGraph;
  captura: CaptureSummary;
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

/** URL da tela com query de tema/idioma declarada (ou lang= padrão). */
export function variantUrl(
  baseUrl: string,
  tela: PlannedScreen,
  localeIsDefault: boolean,
): string {
  const url = new URL(tela.route, baseUrl);
  const query: Record<string, string> = {
    ...(tela.theme?.query ?? {}),
    ...(tela.locale?.query ??
      (tela.locale && !localeIsDefault
        ? { lang: tela.locale.name.split("-")[0] ?? tela.locale.name }
        : {})),
  };
  for (const [chave, valor] of Object.entries(query))
    url.searchParams.set(chave, valor);
  return url.href;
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
      let s = det.seed >>> 0;
      Math.random = () => {
        s = (s + 0x6d2b79f5) >>> 0;
        let t = s;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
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
      const raiz = document.documentElement;
      if (!raiz) return;
      if (setup.theme?.attributes)
        for (const [k, v] of Object.entries(setup.theme.attributes)) raiz.setAttribute(k, v);
      if (setup.theme?.classes) {
        for (const c of setup.theme.classes.add ?? []) raiz.classList.add(c);
        for (const c of setup.theme.classes.remove ?? []) raiz.classList.remove(c);
      }
      if (setup.locale?.attributes)
        for (const [k, v] of Object.entries(setup.locale.attributes)) raiz.setAttribute(k, v);
    };
    semear();
    document.addEventListener("DOMContentLoaded", semear, { once: true });
    // Animação congelada/amostrada: CSS pausa transition/animation;
    // o seek fino (sample) roda no assert, com getAnimations().
    if (setup.animation !== "live") {
      const aplicar = () => {
        const estilo = document.createElement("style");
        estilo.setAttribute("data-briefingjs", "animacao");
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
    const raiz = document.documentElement;
    if (setup.theme?.attributes)
      for (const [k, v] of Object.entries(setup.theme.attributes)) raiz.setAttribute(k, v);
    if (setup.theme?.classes) {
      for (const c of setup.theme.classes.add ?? []) raiz.classList.add(c);
      for (const c of setup.theme.classes.remove ?? []) raiz.classList.remove(c);
    }
    if (setup.locale?.attributes)
      for (const [k, v] of Object.entries(setup.locale.attributes)) raiz.setAttribute(k, v);
    if (setup.animation === "sample") {
      for (const animacao of document.getAnimations()) {
        try { animacao.currentTime = setup.animationSampleMs; animacao.pause(); } catch {}
      }
    } else if (setup.animation === "freeze") {
      for (const animacao of document.getAnimations()) {
        try { animacao.currentTime = 0; animacao.pause(); } catch {}
      }
    } else if (setup.animation === "end") {
      for (const animacao of document.getAnimations()) {
        try {
          const fim = animacao.effect?.getComputedTiming?.().endTime;
          if (typeof fim === "number" && Number.isFinite(fim))
            animacao.currentTime = Math.max(0, fim - 1);
          animacao.pause();
        } catch {}
      }
    }
    const cs = getComputedStyle(document.body ?? raiz);
    return {
      lang: raiz.lang || null,
      tema: raiz.getAttribute("data-tema") ?? raiz.getAttribute("data-theme") ??
        raiz.getAttribute("data-mode") ?? raiz.getAttribute("data-color-scheme"),
      classeDark: raiz.classList.contains("dark"),
      fundo: cs.backgroundColor,
      cor: cs.color,
      texto: (document.body?.innerText ?? "").slice(0, 4000),
    };
  })()`;
}

const ASSENTAR_PAGINA = `(async () => {
  try { await document.fonts.ready; } catch {}
  const altura = document.documentElement.scrollHeight;
  const passo = Math.max(300, window.innerHeight * 0.8);
  for (let y = 0; y < altura; y += passo) {
    window.scrollTo(0, y);
    await new Promise((r) => setTimeout(r, 100));
  }
  window.scrollTo(0, 0);
  await new Promise((r) => setTimeout(r, 200));
})()`;

/**
 * Isolamento da tela base: menu/popover aberto (persistido em
 * storage, driver CDP sem contexto isolado, foco/hover residual)
 * não vaza pra captura sem estado — menu de labs aberto sobre o
 * hero no frame base era esse vazamento. Escape primeiro (handler
 * do próprio site fecha menu/nav), popover transitório fecha pela
 * API, gatilho aria-haspopup ainda expandido recebe o clique de
 * fechar. Dialog/details/accordion abertos são conteúdo da tela
 * base e ficam. Estado declarado nunca passa por aqui.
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
        fileName ? "less:" + fileName.replace(/\.[^.]+$/, "") : null,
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
  let estado = sondar();
  const fim = performance.now() + 4000;
  const pendente = () =>
    [...estado.monaco, ...estado.xterm, ...estado.pdf].some((pronto) => !pronto);
  while (pendente() && performance.now() < fim) {
    await new Promise((r) => setTimeout(r, 150));
    estado = sondar();
  }
  return estado;
})()`;

/** Assinatura de layout+texto pra estabilidade (retângulos arredondados à tolerância). */
function scriptAssinatura(tolerancePx: number): string {
  return `(() => {
    const tol = ${JSON.stringify(tolerancePx)};
    const arredondar = (v) => Math.round(v / Math.max(tol, 0.01));
    let hash = 2166136261;
    const misturar = (n) => { hash ^= n | 0; hash = Math.imul(hash, 16777619); };
    let contagem = 0;
    const elementos = document.body ? document.body.querySelectorAll("*") : [];
    for (const el of elementos) {
      if (contagem >= 4000) break;
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      contagem++;
      misturar(arredondar(r.x + window.scrollX));
      misturar(arredondar(r.y + window.scrollY));
      misturar(arredondar(r.width));
      misturar(arredondar(r.height));
    }
    const texto = document.body?.innerText ?? "";
    misturar(texto.length);
    for (let i = 0; i < texto.length; i += 97) misturar(texto.charCodeAt(i));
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
      const animacoes = document.getAnimations();
      misturar(animacoes.length);
      for (const a of animacoes) {
        const nome = a.animationName || a.transitionProperty || a.id || "";
        misturar(nome.length);
        const iter = a.effect?.getTiming?.().iterations;
        misturar(iter === Infinity ? -1 : Math.round(iter || 0));
      }
    } catch {}
    for (const canvas of document.querySelectorAll("canvas")) {
      misturar(canvas.width); misturar(canvas.height);
    }
    return contagem + ":" + (hash >>> 0).toString(36) + ":" + texto.length;
  })()`;
}

/**
 * Ações de estado na página. Seletor mira exatamente um elemento
 * ou a ação falha com a contagem — quem chama transforma em
 * CAPTURE_FAILED nomeando estado/ação/seletor.
 */
function scriptAcoes(estado: CaptureState): string {
  return `(async () => {
    const estado = ${JSON.stringify(estado)};
    const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
    const unico = (acao, indice) => {
      let achados;
      try { achados = document.querySelectorAll(acao.selector); }
      catch (erro) {
        throw new Error("seletor inválido em actions[" + indice + "] (" + acao.type + " " + acao.selector + "): " + erro.message);
      }
      if (achados.length !== 1)
        throw new Error(
          "estado \\"" + estado.name + "\\" actions[" + indice + "] " + acao.type +
          " seletor " + JSON.stringify(acao.selector) + " mirou " + achados.length +
          " elemento(s); esperado exatamente 1 (seletor estável: data-*, id, aria-label)"
        );
      return achados[0];
    };
    for (let i = 0; i < estado.actions.length; i++) {
      const acao = estado.actions[i];
      if (acao.type === "wait") { await esperar(acao.ms ?? 250); continue; }
      if (acao.type === "press") {
        const alvo = acao.selector ? unico(acao, i) : document.activeElement ?? document.body;
        alvo.focus?.();
        for (const tipo of ["keydown", "keyup"])
          alvo.dispatchEvent(new KeyboardEvent(tipo, { key: acao.value, bubbles: true }));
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
              "estado \\"" + estado.name + "\\" actions[" + i + "] waitFor seletor " +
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
        for (const tipo of ["pointerdown", "mousedown", "pointerup", "mouseup"])
          el.dispatchEvent(new PointerEvent(tipo, { bubbles: true, button: 0, pointerId: 1, pointerType: "mouse" }));
        el.click();
      }
      else if (acao.type === "hover") {
        for (const tipo of ["pointerover", "mouseover", "pointerenter", "mouseenter"])
          el.dispatchEvent(new MouseEvent(tipo, { bubbles: true }));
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
    return { caminho: location.pathname };
  })()`;
}

// Extrator: árvore com retângulo/computed style (base antiga) +
// shadow DOM aberto, iframe mesma origem, canvas bitmap e mapa
// de limitação por nó (pseudo/shadow/iframe/canvas/clip-path/
// mask/filter/blend: capturado/aproximado/limitação).
function scriptExtrator(): string {
  const props = [
    ...PROPRIEDADES,
    "clip-path",
    "mask-image",
    "-webkit-mask-image",
    "filter",
    "backdrop-filter",
    "mix-blend-mode",
    "background-blend-mode",
    // Animação/transição completas (não só nome/duração/timing).
    "animation-delay",
    "animation-direction",
    "animation-fill-mode",
    "animation-iteration-count",
    "animation-play-state",
    "transition-delay",
    // Layout/texto que a lista base não cobre: grade implícita e
    // alinhamento (stats/footer colapsavam sem), quebra de texto e
    // recorte de conteúdo (carrossel/tabela).
    "justify-items",
    "align-content",
    "grid-auto-flow",
    "grid-auto-columns",
    "grid-auto-rows",
    "overflow-wrap",
    "word-break",
    "text-overflow",
    "object-position",
  ];
  return `(() => {
    const props = ${JSON.stringify(props)};
    const ignorar = new Set(["script","style","link","meta","noscript","head","title"]);
    const uteis = ["src","alt","href","placeholder","type","value","rows","viewBox","d","cx","cy","r","rx","ry","x","y","x1","y1","x2","y2","points","width","height","fill-rule","aria-label","aria-current","role","name"];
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
    const limitacoes = [];
    const MAX_LIMITACOES = 1000;
    let limitacoesTotal = 0;
    function registrar(caminho, tag, feature, status, detail) {
      limitacoesTotal++;
      if (limitacoes.length < MAX_LIMITACOES)
        limitacoes.push({ caminho, tag, feature, status, detail });
    }
    const reconhecidos = { monaco: 0, xterm: 0, pdf: 0, grafico: 0 };
    let animacoesTotal = 0;
    let animacoesInfinitas = 0;
    function metadadosAnimacao(el, caminho, tag) {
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
            for (const [chave, valor] of Object.entries(k)) {
              if (["offset", "computedOffset", "easing", "composite"].includes(chave)) continue;
              if (Object.keys(propsK).length >= 8) break;
              propsK[chave] = String(valor).slice(0, 120);
            }
            return {
              offset: typeof k.offset === "number" ? k.offset : null,
              ...(k.easing ? { easing: String(k.easing).slice(0, 80) } : {}),
              props: propsK,
            };
          });
        } catch {}
        metas.push({
          tipo: a.constructor?.name || "Animation",
          nome: a.animationName || a.transitionProperty || a.id || "",
          duracao: typeof timing.duration === "number" ? timing.duration : String(timing.duration ?? ""),
          delay: typeof timing.delay === "number" ? timing.delay : null,
          iteracoes: infinita ? "infinita" : (typeof iter === "number" ? iter : null),
          fill: timing.fill ?? null,
          // easing do efeito é linear por padrão; o declarado mora
          // no computed style (animation/transition-timing-function).
          easing: (a.animationName
            ? getComputedStyle(el).animationTimingFunction
            : getComputedStyle(el).transitionTimingFunction) || timing.easing || null,
          direction: timing.direction ?? null,
          playState: a.playState,
          keyframes,
          ...(truncados ? { keyframesTruncados: truncados } : {}),
        });
        registrar(caminho, tag, "animation", infinita ? "limitacao" : "aproximado",
          infinita
            ? "animação infinita (" + (a.animationName || a.transitionProperty || "sem nome") + "): metadados capturados, fim não existe pra seek; Figma não anima"
            : "animação (" + (a.animationName || a.transitionProperty || "sem nome") + ") com metadados/keyframes capados no nó; Figma não anima");
      }
      if (lista.length > 8)
        registrar(caminho, tag, "animation", "limitacao",
          lista.length + " animações no nó, metadados capados em 8");
      return metas;
    }
    function reconhecer(el, tag) {
      // Papel declarado pelo site (data-briefing-reconhecido="grafico"
      // num SVG manual, por exemplo): a árvore interna é desenho de
      // biblioteca/implementação, o conteúdo é papel+texto+caixa.
      const declarado = el.getAttribute?.("data-briefing-reconhecido");
      if (declarado) return declarado;
      if (el.classList?.contains("monaco-editor")) return "monaco";
      if (el.classList?.contains("xterm")) return "xterm";
      // Fallback sem CDN do mesmo papel: textarea do editor e pre da
      // saída são o monaco/xterm degradados, com o mesmo texto — o
      // papel casa, a degradação fica nomeada no mapa de limitação.
      if (el.classList?.contains("editor-fallback")) return "monaco";
      if (el.classList?.contains("saida-fallback")) return "xterm";
      if (el.classList?.contains("recharts-wrapper")) return "grafico";
      const tipo = (el.getAttribute?.("type") || "").toLowerCase();
      const src = el.getAttribute?.("src") || el.getAttribute?.("data") || "";
      if ((tag === "embed" || tag === "object" || tag === "iframe") &&
          (tipo === "application/pdf" || /\\.pdf(?:[?#]|$)/i.test(src))) return "pdf";
      if (el.classList?.contains("react-pdf__Document") ||
          el.classList?.contains("pdfViewer") || el.hasAttribute?.("data-pdf")) return "pdf";
      return null;
    }
    function textoReconhecido(el, tipo) {
      // Texto declarado pelo site (data-briefing-texto) manda: a
      // view-lines do Monaco só tem as linhas renderizadas, com
      // wrap — conteúdo é o modelo, não a janela virtualizada.
      const declarado = el.getAttribute?.("data-briefing-texto") || el.closest?.("[data-briefing-texto]")?.getAttribute("data-briefing-texto");
      if (declarado) return declarado.slice(0, 20000);
      if (tipo === "monaco") {
        try {
          const editores = window.monaco?.editor?.getEditors?.() || [];
          for (const editor of editores) {
            const dom = editor.getDomNode?.();
            if (dom && (dom === el || el.contains(dom) || dom.contains(el))) {
              const valor = editor.getModel?.()?.getValue?.();
              if (valor) return valor.slice(0, 20000);
            }
          }
        } catch {}
      }
      if (tipo === "grafico" || tipo === "grafo") {
        // Rótulo/valor do gráfico: ordem é layout (eixo × barra ×
        // legenda muda entre SVG manual e recharts), conteúdo é o
        // multiset de tokens — canônico ordenado, declarado.
        // Elemento <text> do SVG é o rótulo: innerText concatena
        // sem separador em algumas stacks. Token por elemento.
        const rotulos = [...el.querySelectorAll("text")]
          .map((n) => n.textContent || "")
          .filter(Boolean);
        const bruto = rotulos.length
          ? rotulos.join(" ")
          : el.innerText || el.textContent || "";
        return bruto.split(/\\s+/).filter(Boolean).sort().join(" ").slice(0, 20000);
      }
      const seletor = tipo === "monaco" ? ".view-lines"
        : tipo === "xterm" ? ".xterm-rows"
        : ".textLayer";
      const partes = [...el.querySelectorAll(seletor)]
        .map((n) => n.innerText || n.textContent || "")
        .filter(Boolean);
      const texto = (partes.join("\\n") || el.value || el.innerText || el.getAttribute?.("aria-label") || "")
        .replace(/\\n{3,}/g, "\\n\\n").trim();
      return texto.slice(0, 20000);
    }
    function estilosDe(cs) {
      const estilos = {};
      for (const p of props) {
        const v = cs.getPropertyValue(p).trim();
        if (!v) continue;
        if (defaults.has(v) && !keepAlways.has(p)) continue;
        estilos[p] = v;
      }
      return estilos;
    }
    function marcarLimitacoes(el, cs, caminho, tag, no) {
      const marcas = [];
      const checar = (valor, feature, rotulo) => {
        if (valor && valor !== "none" && valor !== "normal") {
          registrar(caminho, tag, feature, "aproximado",
            rotulo + " (" + valor.slice(0, 80) + ") vai como estilo do nó; o Figma não tem equivalente fiel");
          marcas.push(feature + ":aproximado");
        }
      };
      checar(cs.clipPath, "clip-path", "clip-path");
      checar(cs.maskImage || cs.webkitMaskImage, "mask", "mask");
      checar(cs.filter, "filter", "filter");
      checar(cs.backdropFilter, "filter", "backdrop-filter");
      checar(cs.mixBlendMode, "blend", "mix-blend-mode");
      checar(cs.backgroundBlendMode, "blend", "background-blend-mode");
      if (marcas.length) {
        no.atributos = { ...(no.atributos ?? {}), "data-briefing-limitacao": marcas.join(",") };
      }
    }
    function pseudo(el, qual, retPai, caminho) {
      let cs;
      try { cs = getComputedStyle(el, "::" + qual); } catch { return null; }
      const conteudo = cs.content;
      const temConteudo = conteudo && conteudo !== "none" && conteudo !== "normal";
      const temFundo = cs.backgroundImage !== "none" || (cs.backgroundColor !== "rgba(0, 0, 0, 0)" && cs.backgroundColor !== "transparent");
      const largura = parseFloat(cs.width) || 0;
      const altura = parseFloat(cs.height) || 0;
      if ((!temConteudo && !temFundo) || (largura === 0 && altura === 0)) return null;
      if (cs.display === "none") return null;
      registrar(caminho, "::" + qual, "pseudo", "capturado",
        "pseudo-elemento ::" + qual + " capturado como nó (retângulo estimado do computed style)");
      const texto = temConteudo ? conteudo.replace(/^["']|["']$/g, "") : "";
      const esquerda = parseFloat(cs.left);
      const topo = parseFloat(cs.top);
      const no = {
        tag: "::" + qual,
        classes: [],
        estilos: estilosDe(cs),
        retangulo: {
          x: retPai.x + (Number.isFinite(esquerda) ? esquerda : (retPai.largura - largura) / 2),
          y: retPai.y + (Number.isFinite(topo) ? topo : (retPai.altura - altura) / 2),
          largura, altura,
        },
        filhos: [],
        atributos: { "data-pseudo": qual },
      };
      if (texto && texto !== '""') no.texto = texto;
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
      const width = node.retangulo.largura;
      const height = node.retangulo.altura;
      if (parentRect.largura === 0 && parentRect.altura === 0) {
        node.retangulo = { x: 0, y: 0, largura: width, altura: height };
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
        width: Math.max(0, parentRect.largura - border.left - border.right - pad.left - pad.right),
        height: Math.max(0, parentRect.altura - border.top - border.bottom - pad.top - pad.bottom),
      };
      const display = parentStyle.display;
      const isFlex = display === "flex" || display === "inline-flex";
      const isGrid = display === "grid" || display === "inline-grid";
      const rowDirection = parentStyle.flexDirection !== "column" &&
        parentStyle.flexDirection !== "column-reverse";
      const align = parentStyle.alignItems;
      const justify = parentStyle.justifyContent;
      const placeItems = parentStyle.placeItems || "";
      const centeredCross = align === "center" || placeItems.includes("center");
      const endCross = align === "flex-end" || align === "end";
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
              largura: rect.width, altura: rect.height,
            };
          }
        } catch {}
        break;
      }
      const visibleSiblings = siblings.filter((sibling) =>
        !sibling.oculto && sibling.retangulo &&
        (sibling.retangulo.largura > 0 || sibling.retangulo.altura > 0));
      const siblingRects = visibleSiblings.map((sibling) => sibling.retangulo);
      if (textRect && siblingRects.length === 0) siblingRects.push(textRect);
      const rightEdge = siblingRects.length
        ? Math.max(...siblingRects.map((rect) => rect.x + rect.largura)) : null;
      const bottomEdge = siblingRects.length
        ? Math.max(...siblingRects.map((rect) => rect.y + rect.altura)) : null;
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
          x = parentRect.x + parentRect.largura - border.right - right - width - margin.right;
        if (Number.isFinite(top)) y = parentRect.y + border.top + top + margin.top;
        else if (Number.isFinite(bottom))
          y = parentRect.y + parentRect.altura - border.bottom - bottom - height - margin.bottom;
        // Sem left/right (anel do hero): o grid/flex do pai centra.
        if (x === null)
          x = justify === "center" || placeItems.includes("center") || isGrid
            ? parentRect.x + (parentRect.largura - width) / 2
            : content.x + margin.left;
        if (y === null)
          y = centeredCross || isGrid
            ? parentRect.y + (parentRect.altura - height) / 2
            : content.y + margin.top;
      } else if (isFlex && rowDirection) {
        if (which === "before") {
          x = content.x + margin.left;
          if (justify === "center" && rightEdge !== null) {
            const total = rightEdge - content.x + gapX + width + margin.left + margin.right;
            x = content.x + Math.max(0, (content.width - total) / 2) + margin.left;
          } else if ((justify === "flex-end" || justify === "end") && rightEdge !== null) {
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
            ? siblingRects[0].y + Math.max(0, (siblingRects[0].altura - height) / 2)
            : content.y + margin.top;
        } else {
          x = rightEdge !== null ? rightEdge + margin.left : content.x + margin.left;
          y = siblingRects.length
            ? siblingRects[0].y + Math.max(0, (siblingRects[0].altura - height) / 2)
            : content.y + margin.top;
        }
      }
      node.retangulo = { x, y, largura: width, altura: height };
    }
    // context.hidden: ancestral display:none/clone — filho não
    // volta a ser visível (visibility, ao contrário, pode ser
    // reaberta pelo filho e vale pelo computed de cada nó).
    // context.clip: caixa de recorte dos ancestrais com overflow
    // hidden/clip/auto/scroll, pra marcar quem o navegador recorta.
    function converter(el, caminho, deslocX, deslocY, context) {
      const ctx = context ?? { hidden: false, clip: null };
      const tag = el.tagName.toLowerCase();
      if (ignorar.has(tag)) return null;
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      const displayNone = cs.display === "none";
      // display:none não tem caixa: retângulo 0,0,0,0 sempre.
      // Somar o scroll inventava y=scrollY pro menu fechado e a
      // geometria do oculto mudava conforme o estado capturado.
      const retangulo = displayNone || (ctx.hidden && r.width === 0 && r.height === 0)
        ? { x: 0, y: 0, largura: 0, altura: 0 }
        : {
            x: r.x + window.scrollX + deslocX,
            y: r.y + window.scrollY + deslocY,
            largura: r.width, altura: r.height,
          };
      const isClone = Boolean(el.hasAttribute?.("data-briefing-clone"));
      const hardHidden = ctx.hidden || displayNone || isClone ||
        (tag === "dialog" && !el.open);
      const offDocument = !hardHidden &&
        (retangulo.x + retangulo.largura <= 0 || retangulo.y + retangulo.altura <= 0);
      // Caixa de recorte pros filhos: overflow que recorta/rola
      // limita o eixo; visible não limita (o pai pode limitar).
      const clipsAxis = (v) => v === "hidden" || v === "clip" || v === "auto" || v === "scroll";
      let clip = ctx.clip;
      if (!hardHidden && (clipsAxis(cs.overflowX) || clipsAxis(cs.overflowY))) {
        clip = {
          x1: clipsAxis(cs.overflowX)
            ? Math.max(ctx.clip?.x1 ?? -Infinity, retangulo.x)
            : (ctx.clip?.x1 ?? -Infinity),
          x2: clipsAxis(cs.overflowX)
            ? Math.min(ctx.clip?.x2 ?? Infinity, retangulo.x + retangulo.largura)
            : (ctx.clip?.x2 ?? Infinity),
          y1: clipsAxis(cs.overflowY)
            ? Math.max(ctx.clip?.y1 ?? -Infinity, retangulo.y)
            : (ctx.clip?.y1 ?? -Infinity),
          y2: clipsAxis(cs.overflowY)
            ? Math.min(ctx.clip?.y2 ?? Infinity, retangulo.y + retangulo.altura)
            : (ctx.clip?.y2 ?? Infinity),
        };
      }
      const childCtx = { hidden: hardHidden, clip };
      const filhos = [];
      const caminhoFilho = () =>
        caminho === "" ? String(filhos.length) : caminho + "." + filhos.length;
      const antes = pseudo(el, "before", retangulo, caminhoFilho());
      if (antes) {
        if (hardHidden) antes.oculto = true;
        filhos.push(antes);
      }
      const temElemento = el.children.length > 0;
      // Shadow sem <slot>: o light DOM não é renderizado (texto de
      // reserva do bruno-status sobrepunha o texto do shadow no
      // rodapé). Com slot, light DOM entra como filho achatado.
      const shadow = el.shadowRoot ?? null;
      const shadowHasSlot = shadow ? Boolean(shadow.querySelector("slot")) : false;
      const converterFilhos = (raiz, dx, dy, textAsSpan) => {
        for (const filho of raiz.childNodes) {
          if (filho.nodeType === 3) {
            const texto = filho.textContent.replace(/\\s+/g, " ").trim();
            if (texto && (temElemento || textAsSpan)) {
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
                estilos: {
                  color: cs.color, "font-family": cs.fontFamily,
                  "font-size": cs.fontSize, "font-weight": cs.fontWeight,
                  "line-height": cs.lineHeight, "letter-spacing": cs.letterSpacing,
                  "white-space": cs.whiteSpace, visibility: cs.visibility,
                  "text-transform": cs.textTransform,
                  "overflow-wrap": cs.overflowWrap, "word-break": cs.wordBreak,
                  display: "inline",
                },
                retangulo: hardHidden || (fr.width === 0 && fr.height === 0)
                  ? { x: 0, y: 0, largura: 0, altura: 0 }
                  : {
                      x: fr.x + window.scrollX + dx, y: fr.y + window.scrollY + dy,
                      largura: fr.width, altura: fr.height,
                    },
                texto, filhos: [],
              };
              if (hardHidden || cs.visibility === "hidden" || cs.visibility === "collapse")
                spanTexto.oculto = true;
              filhos.push(spanTexto);
            }
            continue;
          }
          if (filho.nodeType !== 1) continue;
          const convertido = converter(filho, caminhoFilho(), dx, dy, childCtx);
          if (convertido) filhos.push(convertido);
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
        registrar(caminho, tag, reconhecido, "aproximado",
          reconhecido + " reconhecido e colapsado: texto extraído (" +
          textoColapsado.length + " chars, teto 20000), árvore interna não vira nós; render fiel é limitação");
      } else if (tag === "canvas") {
        try {
          const dados = el.toDataURL("image/png");
          imagemCanvas = {
            src: "canvas:" + caminho, tipo: "png",
            largura: el.width, altura: el.height,
            dados: dados.split(",")[1] ?? "",
          };
          registrar(caminho, tag, "canvas", "aproximado",
            "canvas capturado como bitmap PNG do instante congelado; desenho vetorial/interativo não vira nó");
        } catch {
          registrar(caminho, tag, "canvas", "limitacao",
            "canvas contaminado (cross-origin): só o retângulo foi capturado");
        }
      } else if (tag === "iframe") {
        let doc = null;
        try { doc = el.contentDocument; } catch { doc = null; }
        if (doc?.body) {
          registrar(caminho, tag, "iframe", "capturado",
            "iframe mesma origem atravessado com deslocamento do retângulo");
          converterFilhos(doc.body, retangulo.x - window.scrollX, retangulo.y - window.scrollY, false);
        } else {
          registrar(caminho, tag, "iframe", "limitacao",
            "iframe cross-origin ou sem documento acessível: só o retângulo foi capturado");
        }
      } else {
        if (!shadow || shadowHasSlot)
          converterFilhos(el, deslocX, deslocY, Boolean(shadow));
        if (shadow) {
          registrar(caminho, tag, "shadow-dom", "capturado",
            "shadow DOM aberto atravessado; estilos herdados do host");
          converterFilhos(shadow, deslocX, deslocY, false);
        } else if (tag.includes("-") && el.children.length === 0 && !el.textContent?.trim()) {
          registrar(caminho, tag, "shadow-dom", "limitacao",
            "custom element sem filhos visíveis: shadow fechado (ou vazio) não é inspecionável");
        }
      }
      const depois = pseudo(el, "after", retangulo, caminhoFilho());
      if (depois) {
        if (hardHidden) depois.oculto = true;
        filhos.push(depois);
      }
      // Posição do pseudo pelo layout do pai, agora que os irmãos
      // reais já têm retângulo (antes era o centro do pai).
      const irmaosReais = filhos.filter((filho) => filho !== antes && filho !== depois);
      placePseudo(antes, "before", el, cs, retangulo, irmaosReais);
      placePseudo(depois, "after", el, cs, retangulo, irmaosReais);
      const textoDireto = [...el.childNodes]
        .filter((n) => n.nodeType === 3)
        .map((n) => n.textContent)
        .join(" ").replace(/\\s+/g, " ").trim();
      const no = { tag, classes: [...el.classList], estilos: estilosDe(cs), retangulo, filhos };
      if (el.id) no.id = el.id;
      // [hidden] com display forçado por CSS está visível no
      // navegador: quem manda é o computed, não o atributo.
      if (hardHidden || cs.visibility === "hidden" || cs.visibility === "collapse")
        no.oculto = true;
      // Fora do documento (medição de biblioteca, aria-container do
      // monaco em x=-15985, span de medição do recharts em y=-20000):
      // não é front visível em nenhuma tela. Não propaga: filho
      // absoluto pode voltar pra página.
      if (offDocument) no.oculto = true;
      if (textoColapsado) no.texto = textoColapsado;
      // Host com shadow: texto do light DOM é reserva/slot, nunca
      // texto direto do host (senão duplica sobre o shadow).
      else if (textoDireto && !temElemento && !shadow) no.texto = textoDireto;
      const metasAnimacao = metadadosAnimacao(el, caminho, tag);
      if (metasAnimacao) no.animacoes = metasAnimacao;
      if (tag === "img") no.texto = el.alt || el.getAttribute("src") || "";
      if (tag === "input" || tag === "textarea") {
        const valor = el.value || el.placeholder;
        if (valor) no.texto = valor;
      }
      const atributos = {};
      for (const a of el.attributes) {
        if (a.name.startsWith("data-") || uteis.includes(a.name)) atributos[a.name] = a.value;
      }
      if (reconhecido) atributos["data-briefing-reconhecido"] = reconhecido;
      // Recortado pelo overflow do ancestral (item do carrossel
      // fora do trilho, tabela larga no wrap): continua no bundle
      // como conteúdo rolável, marcado — quem emite recorta pelo
      // overflow capturado, não vaza nem some com o nó.
      if (!hardHidden && ctx.clip && retangulo.largura > 0 && retangulo.altura > 0) {
        // Tolerancia de 1px: scroll fracionario do trilho
        // marcava partial o item inteiro visivel por 0,4px.
        const eps = 1;
        const fora = retangulo.x + retangulo.largura <= ctx.clip.x1 + eps ||
          retangulo.x >= ctx.clip.x2 - eps ||
          retangulo.y + retangulo.altura <= ctx.clip.y1 + eps ||
          retangulo.y >= ctx.clip.y2 - eps;
        const cruza = retangulo.x < ctx.clip.x1 - eps ||
          retangulo.x + retangulo.largura > ctx.clip.x2 + eps ||
          retangulo.y < ctx.clip.y1 - eps ||
          retangulo.y + retangulo.altura > ctx.clip.y2 + eps;
        if (fora) atributos["data-briefing-clipped"] = "true";
        else if (cruza) atributos["data-briefing-clipped"] = "partial";
      }
      if (Object.keys(atributos).length) no.atributos = atributos;
      if (imagemCanvas) no.imagem = imagemCanvas;
      marcarLimitacoes(el, cs, caminho, tag, no);
      return no;
    }
    // Theme só do projeto (issue #4): variável de biblioteca
    // (@layer theme/properties do Tailwind, --tw-*, Monaco, Radix)
    // é separada e contada, nunca varrida como theme — era a
    // contaminação dos 1670 tokens. Override sem layer do projeto
    // promove a variável (o --font-sans do labs/tanstack).
    const declaracoes = new Map();
    const marcadorClaro = /\\[data-(?:tema|theme|mode|color-scheme)\\s*=\\s*["']?(?:claro|light)["']?\\]|\\.(?:light|claro)\\b/i;
    const marcadorEscuro = /\\[data-(?:tema|theme|mode|color-scheme)\\s*=\\s*["']?(?:escuro|dark)["']?\\]|\\.(?:dark|escuro)\\b/i;
    const prefixoBiblioteca = /^--(tw|vscode|monaco|radix)-/;
    const camadaBiblioteca = /^(theme|properties)(\\.|$)/;
    const andarRegras = (regras, esquema, camada) => {
      for (const regra of regras) {
        // Regra de estilo também tem cssRules (nesting, vazio):
        // só desce em regra de grupo, sem selectorText.
        if (regra.cssRules && !regra.selectorText) {
          const media = /prefers-color-scheme\\s*:\\s*(dark|light)/i.exec(regra.conditionText || "");
          const nomeCamada = regra.name
            ? (camada ? camada + "." + regra.name : regra.name)
            : camada;
          andarRegras(regra.cssRules, media ? (media[1] === "dark" ? "escuro" : "claro") : esquema, nomeCamada);
          continue;
        }
        if (!regra.selectorText || !regra.style) continue;
        const vars = {};
        for (const nome of regra.style) if (nome.startsWith("--")) vars[nome] = regra.style.getPropertyValue(nome).trim();
        if (!Object.keys(vars).length) continue;
        for (const seletor of regra.selectorText.split(",")) {
          const s = seletor.trim();
          const alvo = esquema === "claro" || marcadorClaro.test(s) ? "claro"
            : esquema === "escuro" || marcadorEscuro.test(s) ? "escuro"
            : s === ":root" || s === "html" || s === ":host" ? "base"
            // @layer properties declara --tw-* em *: conta como
            // biblioteca separada, fora do theme.
            : camada && camadaBiblioteca.test(camada) ? "base" : null;
          if (!alvo) continue;
          for (const [nome, valor] of Object.entries(vars)) {
            const biblioteca = prefixoBiblioteca.test(nome) || (camada && camadaBiblioteca.test(camada));
            const lista = declaracoes.get(nome) || [];
            lista.push({
              alvo, valor,
              origem: biblioteca ? "biblioteca" : "projeto",
              evidencia: prefixoBiblioteca.test(nome)
                ? "namespace de biblioteca"
                : camada && camadaBiblioteca.test(camada)
                  ? "@layer " + camada + " (gerada por biblioteca no CSS buildado)"
                  : camada ? "@layer " + camada + " do CSS capturado" : ":root sem layer no CSS capturado",
              camada: camada || null,
            });
            declaracoes.set(nome, lista);
          }
        }
      }
    };
    for (const folha of document.styleSheets) {
      try { andarRegras(folha.cssRules); } catch { /* folha cross-origin */ }
    }
    const base = {}, claro = {}, escuro = {}, origens = {}, bibliotecaVars = [];
    let temClaro = false, temEscuro = false;
    for (const [nome, lista] of declaracoes) {
      // Cascata: declaração sem layer vence declaração em layer,
      // independente da ordem das folhas.
      const ordenadas = [...lista].sort((a, b) => (a.camada ? 0 : 1) - (b.camada ? 0 : 1));
      const doProjeto = ordenadas.filter((d) => d.origem === "projeto");
      if (!doProjeto.length) { bibliotecaVars.push(nome); continue; }
      for (const d of doProjeto) {
        if (d.alvo === "claro") { claro[nome] = d.valor; temClaro = true; }
        else if (d.alvo === "escuro") { escuro[nome] = d.valor; temEscuro = true; }
        else base[nome] = d.valor;
      }
      const ultima = doProjeto[doProjeto.length - 1];
      origens[nome] = lista.some((d) => d.origem === "biblioteca")
        ? ultima.evidencia + "; sobrescreve default de biblioteca"
        : ultima.evidencia;
    }
    bibliotecaVars.sort();
    const extrasTheme = {};
    if (Object.keys(origens).length) extrasTheme.origens = origens;
    if (bibliotecaVars.length) extrasTheme.bibliotecaVars = bibliotecaVars;
    const theme = temClaro && !temEscuro
      ? { claro: { ...base, ...claro }, escuro: { ...base }, padrao: "escuro", ...extrasTheme }
      : temEscuro && !temClaro
        ? { claro: { ...base }, escuro: { ...base, ...escuro }, padrao: "claro", ...extrasTheme }
        : temClaro && temEscuro
          ? { claro: { ...base, ...claro }, escuro: { ...base, ...escuro }, padrao: "claro", ...extrasTheme }
          : { claro: { ...base }, escuro: {}, padrao: "claro", ...extrasTheme };
    const meta = {};
    for (const el of document.querySelectorAll("meta")) {
      const chave = el.getAttribute("property") || el.getAttribute("name");
      const conteudo = el.getAttribute("content");
      if (chave && conteudo) meta[chave] = conteudo;
    }
    const recursos = performance.getEntriesByType("resource").map((entrada) => ({
      nome: entrada.name,
      tipo: entrada.initiatorType || "outro",
      bytes: entrada.transferSize || entrada.encodedBodySize || 0,
    }));
    let totalRegras = 0, regrasHover = 0, reduzMovimento = false;
    const breakpoints = new Set();
    const animacoes = new Set();
    const contarRegras = (regras) => {
      for (const regra of regras) {
        if (regra.cssRules && !regra.selectorText) {
          const condicao = regra.conditionText || "";
          if (condicao.includes("prefers-reduced-motion")) reduzMovimento = true;
          for (const m of condicao.matchAll(/(?:min|max)-width:\\s*([\\d.]+)px/g))
            breakpoints.add(Number(m[1]));
          if (regra.name && regra.type === 7) animacoes.add(regra.name);
          contarRegras(regra.cssRules);
          continue;
        }
        totalRegras += 1;
        if (regra.selectorText && regra.selectorText.includes(":hover")) regrasHover += 1;
      }
    };
    for (const folha of document.styleSheets) {
      try { contarRegras(folha.cssRules); } catch { /* cross-origin */ }
    }
    const raiz = converter(document.body, "", 0, 0, { hidden: false, clip: null });
    // Fundo declarado só no <html>: o body transparente herdava
    // preto/vazio no frame. A cor efetiva da página é a do html.
    if (raiz) {
      const fundoBody = raiz.estilos?.["background-color"];
      if (!fundoBody || fundoBody === "transparent" || fundoBody === "rgba(0, 0, 0, 0)") {
        const fundoHtml = getComputedStyle(document.documentElement).backgroundColor;
        if (fundoHtml && fundoHtml !== "transparent" && fundoHtml !== "rgba(0, 0, 0, 0)")
          raiz.estilos["background-color"] = fundoHtml;
      }
    }
    let fontes = [];
    try {
      fontes = [...document.fonts].map((f) => f.family + ":" + f.status).sort();
    } catch {}
    return {
      titulo: document.title,
      raiz,
      theme,
      limitacoes,
      limitacoesTotal,
      limitacoesTruncadas: Math.max(0, limitacoesTotal - limitacoes.length),
      reconhecidos,
      animacoes: { total: animacoesTotal, infinitas: animacoesInfinitas },
      fontes,
      analise: {
        meta, recursos,
        css: {
          folhas: document.styleSheets.length,
          regras: totalRegras, regrasHover, reduzMovimento,
          breakpoints: [...breakpoints].sort((a, b) => a - b),
          animacoes: [...animacoes],
        },
      },
    };
  })()`;
}

type CapturaComLimitacoes = CapturaRota & {
  limitacoes?: NodeLimitation[];
  limitacoesTotal?: number;
  limitacoesTruncadas?: number;
  reconhecidos?: Record<string, number>;
  animacoes?: { total: number; infinitas: number };
  fontes?: string[];
};

interface PaginaCaptura {
  goto(url: string): Promise<void>;
  evaluate<T>(script: string): Promise<T>;
  setViewport(width: number, height: number): Promise<void>;
  /** PNG do viewport atual (diff de screenshot/determinismo). */
  screenshot(options?: {
    animations?: "disabled" | "allow";
  }): Promise<Uint8Array>;
  /** Eventos requestfailed/response/console/pageerror desde a abertura. */
  eventos(): CaptureEvent[];
  close(): Promise<void>;
}

// Rasterize an image the Figma IMAGE paint rejects (SVG/WebP/
// AVIF) in the capture page itself: draw to canvas, PNG out.
// Chromium is already here for the capture, so this does not
// depend on ffmpeg existing on the machine (CI has none, and the
// project icons shipped as raw SVG = empty squares in Figma).
const rasterCache = new Map<string, Uint8Array | null>();

function pageRasterizer(page: PaginaCaptura) {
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
      const mime = input.contentType.split(";")[0] ||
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
  const roots = [...document.querySelectorAll(
    "[data-briefing-reconhecido='grafico'], [data-briefing-reconhecido='grafo'], .recharts-wrapper",
  )];
  const out = [];
  for (const root of roots) {
    const role = root.getAttribute("data-briefing-reconhecido") || "grafico";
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
  page: PaginaCaptura,
  root: CapturaRota["raiz"],
): Promise<void> {
  let charts: ChartRaster[] = [];
  try {
    charts = await page.evaluate<ChartRaster[]>(CHART_RASTER_SCRIPT);
  } catch {
    return;
  }
  if (!charts.length) return;
  let index = 0;
  const walk = (node: CapturaRota["raiz"]): void => {
    const role = node.atributos?.["data-briefing-reconhecido"];
    if (role === "grafico" || role === "grafo") {
      const chart = charts[index++];
      if (chart?.dataUrl?.startsWith("data:image/png;base64,"))
        node.imagem = {
          src: `chart:${role}:${index}`,
          tipo: "png",
          largura: chart.width,
          altura: chart.height,
          dados: chart.dataUrl.split(",")[1] ?? "",
        };
    }
    for (const child of node.filhos) walk(child);
  };
  walk(root);
}

interface DriverCaptura {
  tipo: "playwright" | "cdp";
  /** Página isolada por variante (storage/contexto próprios). */
  novaPagina(setup: VariantSetup): Promise<PaginaCaptura>;
  fechar(): Promise<void>;
}

// Playwright: contexto NOVO por tela, com colorScheme, locale,
// fuso e reduced-motion do motor — determinismo de verdade, não
// só script. Contexto reusado vazava storage entre telas: o estado
// declarado de uma tela (aba ativa persistida em localStorage)
// contaminava a tela base seguinte, que nascia com o painel do
// estado anterior aberto. Tela isolada = estado só onde declarado.
async function abrirPlaywright(): Promise<DriverCaptura> {
  const especificador = "playwright";
  const modulo = (await import(especificador)) as {
    chromium: {
      launch(opcoes: { args: string[]; executablePath?: string }): Promise<{
        newContext(opcoes: Record<string, unknown>): Promise<{
          newPage(): Promise<{
            setViewportSize(t: {
              width: number;
              height: number;
            }): Promise<void>;
            goto(
              url: string,
              opcoes: { waitUntil: string; timeout: number },
            ): Promise<unknown>;
            evaluate(script: string): Promise<unknown>;
            screenshot(opcoes: {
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
  const navegador = await modulo.chromium.launch({
    args: ["--no-sandbox", "--disable-gpu"],
    ...(executavel && existsSync(executavel)
      ? { executablePath: executavel }
      : {}),
  });
  const contextosAbertos = new Set<
    Awaited<ReturnType<typeof navegador.newContext>>
  >();
  return {
    tipo: "playwright",
    async novaPagina(setup) {
      const det = setup.determinism;
      const contexto = await navegador.newContext({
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
      contextosAbertos.add(contexto);
      await contexto.addInitScript(scriptInicial(setup));
      const pagina = await contexto.newPage();
      const eventos: CaptureEvent[] = [];
      pagina.on(
        "requestfailed",
        (req: {
          url: () => string;
          resourceType: () => string;
          failure: () => { errorText: string } | null;
        }) => {
          eventos.push({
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
            eventos.push({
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
          eventos.push({
            kind: "console",
            level: msg.type(),
            text: msg.text(),
          });
        },
      );
      pagina.on("pageerror", (erro: Error) => {
        eventos.push({ kind: "pageerror", text: erro.message });
      });
      return {
        eventos: () => [...eventos],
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
          contextosAbertos.delete(contexto);
          await contexto.close().catch(() => undefined);
        },
      };
    },
    fechar: async () => {
      for (const contexto of contextosAbertos)
        await contexto.close().catch(() => undefined);
      contextosAbertos.clear();
      await navegador.close().catch(() => undefined);
    },
  };
}

// CDP direto: emulação de mídia/fuso/locale e script inicial por
// tela (removido depois). Storage não é isolado entre variantes —
// limitação declarada quando esse driver é o usado.
async function abrirCdp(binario: string): Promise<DriverCaptura> {
  const porta = await portaLivre();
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
    throw new Error("navegador não abriu a porta de depuração");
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
    (m: {
      result?: Record<string, unknown>;
      error?: { message: string };
    }) => void
  >();
  ws.addEventListener("message", (evento) => {
    const mensagem = JSON.parse(String(evento.data)) as {
      id?: number;
      method?: string;
      params?: Record<string, unknown>;
      result?: Record<string, unknown>;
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
    params: Record<string, unknown> = {},
  ): Promise<{
    result?: Record<string, unknown>;
    error?: { message: string };
  }> =>
    new Promise((resolvePromise) => {
      const id = proximoId++;
      pendentes.set(id, resolvePromise);
      ws.send(JSON.stringify({ id, method: metodo, params }));
    });
  await enviar("Page.enable");
  await enviar("Network.enable");
  await enviar("Runtime.enable");
  return {
    tipo: "cdp",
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
        eventos: () => eventosCdp.slice(eventosDesde),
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
            { value?: T } | undefined;
          const excecao = resposta.result?.exceptionDetails as
            { exception?: { description?: string }; text?: string } | undefined;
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
          const dados = resposta.result?.data;
          if (typeof dados !== "string" || !dados)
            throw new Error(
              `CDP Page.captureScreenshot sem dados: ${resposta.error?.message ?? "resposta vazia"}`,
            );
          return new Uint8Array(Buffer.from(dados, "base64"));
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

async function abrirDriver(avisos: string[]): Promise<DriverCaptura> {
  const erros: string[] = [];
  try {
    return await abrirPlaywright();
  } catch (erroPlaywright) {
    erros.push(describeError(erroPlaywright));
  }
  const binario = acharNavegador();
  if (binario) {
    try {
      const driver = await abrirCdp(binario);
      avisos.push(
        "captura via CDP (Playwright indisponível): storage não isolado entre variantes tema/idioma",
      );
      return driver;
    } catch (erroCdp) {
      erros.push(describeError(erroCdp));
    }
  }
  throw new BriefingError(
    "BROWSER_MISSING",
    `captura renderizada exigida e nenhum navegador abriu: ${erros.join("; ")}`,
    {
      hint: "instale o Chromium do Playwright (playwright install chromium) ou aponte BRIEFING_CHROME",
    },
  );
}

/** Espera retângulos/texto parados pela janela declarada. */
async function esperarEstabilidade(
  pagina: PaginaCaptura,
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
    gabarito?: boolean;
    onProgress?: (message: string) => void;
  } = {},
): Promise<CaptureResult> {
  const capture = captureDoSite(site);
  const avisos: string[] = [...capture.axesSource];
  const projeto = detectarProjeto(site.root);

  const descobertas = await discoverRoutes(
    site,
    baseUrl,
    capture,
    options.rotasDoMotor ?? [],
  );
  avisos.push(...descobertas.limitations);
  const rotas = descobertas.routes;
  avisos.push(
    `rotas (${rotas.length}): ${rotas
      .map(
        (r) =>
          `${r} [${(descobertas.sources[r] ?? []).join("; ") || "descoberta"}]`,
      )
      .join(", ")}`,
  );

  // Idioma declarado só no HTML servido (hreflang) e não no disco:
  // entra como eixo, declarado. Config/atalho já resolvido ganha.
  let locales = capture.locales;
  if (locales.length === 0 && descobertas.localesFromHtml.length > 1) {
    locales = descobertas.localesFromHtml.map(normalizeLocaleAxis);
    avisos.push(
      `idiomas detectados do HTML servido (hreflang): ${locales.map((l) => l.name).join(", ")}`,
    );
  }
  const captureEfetiva: ResolvedCapture = { ...capture, locales };

  const driver = await abrirDriver(avisos);
  // Crawl renderizado (opt-in): links que só existem depois do JS
  // (SPA) entram como rota antes do plano, com teto declarado.
  if (captureEfetiva.renderedCrawl && site.routes.length === 0) {
    const excluidas = captureEfetiva.excludeRoutes.map(globParaRegExp);
    const setupBase: VariantSetup = {
      localeIsDefault: true,
      determinism: captureEfetiva.determinism,
      animation: captureEfetiva.animation,
      animationSampleMs: captureEfetiva.animationSampleMs,
    };
    const visitadas = new Set<string>();
    let fila = [...rotas];
    let profundidade = 0;
    while (fila.length > 0 && profundidade <= captureEfetiva.maxDepth) {
      const proximas: string[] = [];
      for (const rota of fila) {
        if (visitadas.has(rota)) continue;
        visitadas.add(rota);
        const pagina = await driver.novaPagina(setupBase);
        try {
          await pagina.goto(new URL(rota, baseUrl).href);
          const links = await pagina.evaluate<string[]>(
            `[...document.querySelectorAll("a[href]")].map((a) => a.href)`,
          );
          for (const href of links) {
            const destino = normalizeRoute(href, baseUrl);
            if (!destino || excluidas.some((re) => re.test(destino))) continue;
            if (!rotas.includes(destino)) {
              if (rotas.length >= captureEfetiva.maxRoutes) {
                avisos.push(
                  `crawl renderizado cortado no teto capture.routes.maxRoutes=${captureEfetiva.maxRoutes}: ${destino} fora`,
                );
                continue;
              }
              rotas.push(destino);
              descobertas.sources[destino] = [`crawl renderizado (de ${rota})`];
              proximas.push(destino);
            }
          }
        } catch (erro) {
          avisos.push(
            `crawl renderizado não leu ${rota}: ${describeError(erro)}`,
          );
        } finally {
          await pagina.close();
        }
      }
      fila = proximas;
      profundidade++;
    }
    rotas.sort((a, b) => (a === "/" ? -1 : b === "/" ? 1 : a.localeCompare(b)));
  }

  let plano: PlannedScreen[];
  try {
    plano = planScreens({
      routes: rotas,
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

  const telas: TelaCapturada[] = [];
  const screenshotsCapturados: {
    rota: string;
    variante: string;
    largura: number;
    altura: number;
    tema?: string;
    idioma?: string;
    estado?: string;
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
  let theme: Theme = { claro: {}, escuro: {} };
  let analise: BundleAntigo["analise"];
  // Referências pra verificar eixo com efeito: tema muda fundo/cor
  // da raiz; idioma muda o texto. Sem efeito = limitação declarada,
  // nunca página duplicada fingindo variante.
  const referenciaTema = new Map<
    string,
    { fundo: string; cor: string; tema: string | null }
  >();
  const referenciaIdioma = new Map<string, string>();
  const eixosSemEfeito = new Set<string>();
  try {
    let screenIndex = 0;
    for (const tela of plano) {
      screenIndex += 1;
      const screenStartedAt = Date.now();
      options.onProgress?.(
        `capturing screen ${screenIndex}/${plano.length}: ${tela.route} (${tela.variantName})`,
      );
      const localeIsDefault =
        !tela.locale || tela.locale.name === locales[0]?.name;
      const setup: VariantSetup = {
        ...(tela.theme ? { theme: tela.theme } : {}),
        ...(tela.locale ? { locale: tela.locale } : {}),
        localeIsDefault,
        determinism: captureEfetiva.determinism,
        animation: captureEfetiva.animation,
        animationSampleMs: captureEfetiva.animationSampleMs,
      };
      const url = variantUrl(baseUrl, tela, localeIsDefault);
      const pagina = await driver.novaPagina(setup);
      try {
        await pagina.setViewport(tela.breakpoint.width, tela.breakpoint.height);
        await pagina.goto(url);
        await pagina.evaluate(ASSENTAR_PAGINA);
        const declaracao = await pagina.evaluate<{
          lang: string | null;
          tema: string | null;
          classeDark: boolean;
          fundo: string;
          cor: string;
          texto: string;
        }>(scriptAssert(setup));

        if (!tela.state) {
          // Tela base nasce fechada: menu/popover aberto é estado,
          // e estado só entra onde declarado.
          await pagina.evaluate(RESET_BASE_STATE);
        }
        if (tela.state) {
          let resultado: { caminho: string };
          try {
            resultado = await pagina.evaluate<{ caminho: string }>(
              scriptAcoes(tela.state),
            );
          } catch (erro) {
            throw new BriefingError(
              "CAPTURE_FAILED",
              `estado "${tela.state.name}" falhou em ${url} (${tela.variantName}): ${describeError(erro)}`,
              {
                hint: "seletor de estado precisa ser estável e mirar exatamente um elemento",
                cause: erro,
              },
            );
          }
          if (resultado.caminho !== tela.route) {
            throw new BriefingError(
              "CAPTURE_FAILED",
              `estado "${tela.state.name}" navegou de ${tela.route} pra ${resultado.caminho} em ${url}: ` +
                "ação de estado não pode trocar de rota (capture a rota destino como rota/estado próprio)",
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
            `Less não compilou em ${tela.route} (${tela.variantName}): ` +
            `${less.pendentes} stylesheet/less sem style gerado após espera ` +
            `(${(less.pendingHrefs ?? []).join(", ") || "href não nomeado"}) — ` +
            "captura pode estar sem esse CSS, limitação nomeada";
          if (captureEfetiva.resourcesStrict)
            throw new BriefingError("CAPTURE_FAILED", mensagem, {
              hint: "capture.resources.strict=false registra limitação em vez de falhar",
            });
          avisos.push(mensagem);
        }
        const sondas = await pagina.evaluate<{
          monaco: boolean[];
          xterm: boolean[];
          pdf: boolean[];
        }>(SONDAS_PRONTIDAO);
        for (const [nome, prontos] of Object.entries(sondas)) {
          const pendentes = prontos.filter((pronto) => !pronto).length;
          if (pendentes > 0)
            avisos.push(
              `${nome} presente mas não pronto em ${tela.route} (${tela.variantName}): ` +
                `${pendentes} instância(s) sem conteúdo após sonda — texto extraído pode estar incompleto, limitação nomeada`,
            );
        }

        const estabilidade = await esperarEstabilidade(pagina, captureEfetiva);
        if (!estabilidade.estavel) {
          const mensagem =
            `layout não assentou em ${tela.route} (${tela.variantName}) em ` +
            `${captureEfetiva.stability.timeoutMs}ms (janela ${captureEfetiva.stability.windowMs}ms, ` +
            `tolerância ${captureEfetiva.stability.tolerancePx}px): capturado o último estado`;
          if (captureEfetiva.stability.strict)
            throw new BriefingError("CAPTURE_FAILED", mensagem, {
              hint: "capture.stability.strict=true; suba timeoutMs ou desligue strict pra limitação declarada",
            });
          avisos.push(mensagem);
        }

        const captura =
          await pagina.evaluate<CapturaComLimitacoes>(scriptExtrator());
        if (!captura?.raiz)
          throw new BriefingError(
            "CAPTURE_FAILED",
            `captura vazia em ${url} (${tela.variantName})`,
          );
        await aplicarImagensDaArvore(captura.raiz, new URL(url), pageRasterizer(pagina));
        await applyChartImages(pagina, captura.raiz);
        theme = mesclarTheme(theme, captura.theme);
        analise ??= captura.analise;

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
            rota: tela.route,
            variante: tela.variantName,
            largura: tela.breakpoint.width,
            altura: tela.breakpoint.height,
            ...(tela.theme ? { tema: tela.theme.name } : {}),
            ...(tela.locale ? { idioma: tela.locale.name } : {}),
            ...(tela.state ? { estado: tela.state.name } : {}),
            png,
            pngRepetido,
          });
        } catch (erroScreenshot) {
          avisos.push(
            `screenshot não capturado em ${tela.route} (${tela.variantName}): ` +
              `${describeError(erroScreenshot)} — diff de screenshot sem esta tela, limitação nomeada`,
          );
        }

        // Eventos da página: crítico falho falha (padrão) ou vira
        // limitação nomeada — gabarito degradado silencioso, nunca.
        const eventos = pagina.eventos();
        const classificados = classifyCaptureEvents(
          eventos,
          baseUrl,
          tela.route,
        );
        eventosTotais.requestfailed += classificados.counts.requestfailed;
        eventosTotais.responseError += classificados.counts.responseError;
        eventosTotais.console += classificados.counts.console;
        eventosTotais.pageerror += classificados.counts.pageerror;
        avisos.push(...classificados.limitations);
        if (classificados.critical.length > 0) {
          const descricoes = classificados.critical.map(describeCaptureEvent);
          criticos.push(...descricoes);
          const mensagem =
            `recurso crítico falhou em ${tela.route} (${tela.variantName}): ` +
            `${descricoes.join("; ")} — gabarito degradado não é emitido em silêncio`;
          if (captureEfetiva.resourcesStrict)
            throw new BriefingError("CAPTURE_FAILED", mensagem, {
              hint: "corrija o asset ou declare capture.resources.strict=false pra limitação nomeada",
            });
          avisos.push(
            `${mensagem} (capture.resources.strict=false: limitação nomeada)`,
          );
        }
        for (const [nome, total] of Object.entries(captura.reconhecidos ?? {}))
          reconhecidosTotais[nome] = (reconhecidosTotais[nome] ?? 0) + total;
        animacoesTotais.total += captura.animacoes?.total ?? 0;
        animacoesTotais.infinite += captura.animacoes?.infinitas ?? 0;

        // Determinismo opt-in: repete a tela e compara a assinatura
        // (texto/imagens/fontes/animações/canvas + árvore canônica).
        const assinatura = screenSignature(captura.raiz);
        if (captureEfetiva.determinism.repeat) {
          repeatChecadas++;
          await pagina.goto(url);
          await pagina.evaluate(ASSENTAR_PAGINA);
          await pagina.evaluate(scriptAssert(setup));
          if (tela.state) await pagina.evaluate(scriptAcoes(tela.state));
          else await pagina.evaluate(RESET_BASE_STATE);
          await esperarEstabilidade(pagina, captureEfetiva);
          const repetida =
            await pagina.evaluate<CapturaComLimitacoes>(scriptExtrator());
          await aplicarImagensDaArvore(repetida.raiz, new URL(url), pageRasterizer(pagina));
          await applyChartImages(pagina, repetida.raiz);
          const assinaturaRepetida = screenSignature(repetida.raiz);
          if (assinaturaRepetida.hash !== assinatura.hash) {
            const divergencia =
              `determinismo: repetição divergiu em ${tela.route} (${tela.variantName}): ` +
              `assinatura ${assinatura.hash.slice(0, 12)} != ${assinaturaRepetida.hash.slice(0, 12)} ` +
              "(texto/imagens/fontes/animações/canvas/árvore) — limitação nomeada";
            repeatDivergencias.push(divergencia);
            avisos.push(divergencia);
          }
        }

        // Verificação de efeito dos eixos (uma vez por eixo/rota).
        if (tela.theme && captureEfetiva.themes.length > 1) {
          const chave = `${tela.route}|${tela.breakpoint.name}|${tela.locale?.name ?? ""}|${tela.state?.name ?? ""}`;
          const referencia = referenciaTema.get(chave);
          if (!referencia) {
            referenciaTema.set(chave, {
              fundo: declaracao.fundo,
              cor: declaracao.cor,
              tema: declaracao.tema,
            });
          } else if (
            referencia.fundo === declaracao.fundo &&
            referencia.cor === declaracao.cor &&
            !eixosSemEfeito.has(`tema:${tela.theme.name}`)
          ) {
            eixosSemEfeito.add(`tema:${tela.theme.name}`);
            avisos.push(
              `tema "${tela.theme.name}" sem efeito visível na raiz de ${tela.route} ` +
                `(fundo/cor iguais ao outro tema; marcador na página: ${declaracao.tema ?? "nenhum"}): ` +
                "declare capture.themes[].attributes/storage/query com o mecanismo do site",
            );
          }
        }
        if (tela.locale && locales.length > 1) {
          const chave = `${tela.route}|${tela.breakpoint.name}|${tela.theme?.name ?? ""}|${tela.state?.name ?? ""}`;
          const referencia = referenciaIdioma.get(chave);
          if (referencia === undefined) {
            referenciaIdioma.set(chave, declaracao.texto);
          } else if (
            referencia === declaracao.texto &&
            !eixosSemEfeito.has(`idioma:${tela.locale.name}`)
          ) {
            eixosSemEfeito.add(`idioma:${tela.locale.name}`);
            avisos.push(
              `idioma "${tela.locale.name}" sem efeito visível no texto de ${tela.route} ` +
                `(lang da página: ${declaracao.lang ?? "nenhum"}): ` +
                "declare capture.locales[].query/storage com o mecanismo do site",
            );
          }
        }

        telas.push({
          rota: tela.route,
          titulo: captura.titulo,
          tamanho: {
            nome: tela.variantName,
            largura: tela.breakpoint.width,
            altura: tela.breakpoint.height,
          },
          raiz: captura.raiz,
          ...(tela.theme ? { tema: tela.theme.name } : {}),
          ...(tela.locale ? { idioma: tela.locale.name } : {}),
          ...(tela.state ? { estado: tela.state.name } : {}),
          variante: tela.variantName,
          limitacoes: captura.limitacoes ?? [],
          limitacoesTotal:
            captura.limitacoesTotal ?? (captura.limitacoes ?? []).length,
          limitacoesTruncadas: captura.limitacoesTruncadas ?? 0,
          estabilidade,
          eventos: pagina.eventos(),
          assinatura,
          fontes: captura.fontes ?? [],
        });
      } catch (erro) {
        if (erro instanceof BriefingError) throw erro;
        throw new BriefingError(
          "CAPTURE_FAILED",
          `captura falhou em ${url} (${tela.variantName}): ${describeError(erro)}`,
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
  const chaveVariante = (t: TelaCapturada): string =>
    `${t.rota}|${t.tema ?? ""}|${t.idioma ?? ""}|${t.estado ?? ""}`;
  const unicas = [...new Set(telas.map(chaveVariante))].flatMap((chave) => {
    const daVariante = telas.filter((t) => chaveVariante(t) === chave);
    const maior = daVariante.reduce((a, b) =>
      b.tamanho.largura > a.tamanho.largura ? b : a,
    );
    return maior ? [maior] : [];
  });
  // Cor constante entre temas em TODA tela (não só modelo de
  // componente): painel escuro constante com texto claro nos dois
  // modos não pode ligar em token de texto e inverter no claro —
  // instância expandida por fidelidade expôs isso no comparador.
  {
    const pairKey = (t: TelaCapturada): string =>
      `${t.rota}|${t.tamanho.nome.split("·")[0]}|${t.idioma ?? ""}|${t.estado ?? ""}`;
    const byKey = new Map<string, TelaCapturada[]>();
    for (const tela of telas) {
      const lista = byKey.get(pairKey(tela)) ?? [];
      lista.push(tela);
      byKey.set(pairKey(tela), lista);
    }
    const annotate = (a: Tela["raiz"], b: Tela["raiz"]): void => {
      for (const prop of [
        "color", "background-color", "border-color", "fill", "stroke",
      ]) {
        const va = a.estilos[prop];
        const vb = b.estilos[prop];
        if (va && va === vb && !va.includes("var(")) {
          a.coresConstantes = [
            ...new Set([...(a.coresConstantes ?? []), prop]),
          ];
          b.coresConstantes = [
            ...new Set([...(b.coresConstantes ?? []), prop]),
          ];
        }
      }
      a.filhos.forEach((filho, i) => {
        const par = b.filhos[i];
        if (par) annotate(filho, par);
      });
    };
    for (const grupo of byKey.values()) {
      const claro = grupo.find((t) => t.tema === "claro");
      const escuro = grupo.find((t) => t.tema === "escuro");
      if (claro && escuro) annotate(claro.raiz, escuro.raiz);
    }
  }
  const biblioteca = reconhecerBiblioteca(site.root);
  anotarBiblioteca(telas, biblioteca);
  const componentes = detectarComponentes(telas);
  aplicarComponentes(telas, componentes);

  const limitationCounts: Record<string, number> = {};
  for (const tela of telas)
    for (const limitacao of tela.limitacoes) {
      const chave = `${limitacao.feature}:${limitacao.status}`;
      limitationCounts[chave] = (limitationCounts[chave] ?? 0) + 1;
    }
  const resumoLimitacoes = Object.entries(limitationCounts)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([chave, total]) => `${chave} ×${total}`)
    .join(", ");
  const limitacoesTotal = telas.reduce(
    (soma, tela) => soma + tela.limitacoesTotal,
    0,
  );
  const limitacoesMostradas = telas.reduce(
    (soma, tela) => soma + tela.limitacoes.length,
    0,
  );
  const limitacoesTruncadas = telas.reduce(
    (soma, tela) => soma + tela.limitacoesTruncadas,
    0,
  );
  if (resumoLimitacoes)
    avisos.push(
      `mapa de limitação por nó: ${resumoLimitacoes} (detalhe por tela em limitacoes[] e data-briefing-limitacao no nó)`,
    );
  if (limitacoesTruncadas > 0)
    avisos.push(
      `mapa de limitação truncado: ${limitacoesMostradas} de ${limitacoesTotal} limitações exibidas ` +
        `(${limitacoesTruncadas} fora pelo teto por tela; total declarado, corte nunca silencioso)`,
    );
  avisos.push(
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

  const bundle: BundleAntigo = {
    versao: 1,
    // Timestamp canônico: com relógio determinístico declarado, o
    // bundle/gabarito/grafo não carregam a hora da rodada.
    geradoEm: captureEfetiva.determinism.now ?? new Date().toISOString(),
    projeto,
    captura: "navegador",
    navegador: driver.tipo,
    theme,
    componentes,
    biblioteca,
    telas,
    ...(analise ? { analise } : {}),
    avisos,
  };
  const graph = bundleToGraph(bundle, {
    builder: site.builder,
    site: site.name,
  });
  const gabarito = gabaritoFromBundle(bundle, {
    builder: site.builder,
    site: site.name,
    baseUrl,
  });
  // Variante no gabarito/grafo: screens já têm theme/locale no
  // contrato; estado/limitações/estabilidade entram como campos
  // aditivos por tela, e a entidade tela do grafo ganha payload —
  // página por combinação identificável nas três camadas.
  telas.forEach((tela, indice) => {
    const screen = gabarito.screens[indice] as
      ((typeof gabarito.screens)[number] & Record<string, unknown>) | undefined;
    if (screen) {
      if (tela.tema) screen.theme = tela.tema;
      if (tela.idioma) screen.locale = tela.idioma;
      if (tela.estado) screen.state = tela.estado;
      screen.limitations = tela.limitacoes;
      screen.limitationsTotal = tela.limitacoesTotal;
      screen.limitationsTruncated = tela.limitacoesTruncadas;
      screen.stability = tela.estabilidade;
      screen.signature = tela.assinatura;
      screen.events = tela.eventos;
    }
    const telaGabarito = gabarito.telas[indice] as
      ((typeof gabarito.telas)[number] & Record<string, unknown>) | undefined;
    if (telaGabarito) {
      if (tela.tema) telaGabarito.tema = tela.tema;
      if (tela.idioma) telaGabarito.idioma = tela.idioma;
      if (tela.estado) telaGabarito.estado = tela.estado;
      telaGabarito.limitacoes = tela.limitacoes;
      telaGabarito.limitacoesTotal = tela.limitacoesTotal;
      telaGabarito.limitacoesTruncadas = tela.limitacoesTruncadas;
      telaGabarito.estabilidade = tela.estabilidade;
      telaGabarito.assinatura = tela.assinatura;
      telaGabarito.eventos = tela.eventos;
    }
    const entidade = graph.entities.find(
      (e) => e.id === `frame:${tela.rota}@${tela.variante}`,
    );
    if (entidade) {
      entidade.payload = {
        ...entidade.payload,
        ...(tela.tema ? { tema: tela.tema } : {}),
        ...(tela.idioma ? { idioma: tela.idioma } : {}),
        ...(tela.estado ? { estado: tela.estado } : {}),
        limitacoes: tela.limitacoes,
        limitacoesTotal: tela.limitacoesTotal,
        limitacoesTruncadas: tela.limitacoesTruncadas,
        estabilidade: tela.estabilidade,
        assinatura: tela.assinatura,
      };
      const detalhe = [
        tela.tema ? `tema ${tela.tema}` : null,
        tela.idioma ? `idioma ${tela.idioma}` : null,
        tela.estado ? `estado ${tela.estado}` : null,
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
  if (inventory) avisos.push(...inventory.limitations);
  const interactionGraph = captureEfetiva.interactionGraph
    ? buildInteractionGraph({
        telas: telas.map((tela) => ({ rota: tela.rota, raiz: tela.raiz })),
        states: captureEfetiva.states,
        routes: rotas,
      })
    : null;
  const gabaritoFlag = options.gabarito ?? !captureEfetiva.devReload;
  if (!gabaritoFlag)
    avisos.push(
      "captura rotulada NÃO-GABARITO (dev reload opt-in): não substitui o gabarito do artefato de produção",
    );
  const hashCaptura = captureHash({
    routes: rotas,
    screens: telas.map((tela) => ({
      rota: tela.rota,
      variante: tela.variante,
      assinatura: tela.assinatura.hash,
      limitacoesTotal: tela.limitacoesTotal,
    })),
    theme,
    determinism: captureEfetiva.determinism,
    animation: captureEfetiva.animation,
  });
  const captura: CaptureSummary = {
    routes: rotas,
    routeSources: descobertas.sources,
    screens: telas.length,
    themes: captureEfetiva.themes.map((t) => t.name),
    locales: locales.map((l) => l.name),
    states: captureEfetiva.states.map((e) => e.name),
    axesSource: capture.axesSource,
    determinism: captureEfetiva.determinism,
    animation: captureEfetiva.animation,
    stability: captureEfetiva.stability,
    limitationCounts,
    limitations: avisos,
    limitationMap: {
      total: limitacoesTotal,
      shown: limitacoesMostradas,
      truncated: limitacoesTruncadas,
      counts: limitationCounts,
      gate: {
        comparator: "captura-limitacoes",
        status: limitacoesTotal > 0 ? "limitation" : "pass",
        findings: limitacoesTotal,
        tolerance:
          "toda limitação por nó conta; truncamento declarado com total, nunca corte silencioso",
      },
    },
    captureHash: hashCaptura,
    signatures: Object.fromEntries(
      telas.map((tela) => [`${tela.rota}@${tela.variante}`, tela.assinatura]),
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
    gabarito: gabaritoFlag,
    devReload: captureEfetiva.devReload,
  };
  // Pares de determinismo com nós do grafo ligados à região
  // (viewport: nó fora da dobra não entra no mapa da região).
  const slug = (valor: string) =>
    valor
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "raiz";
  const screenshots: ScreenshotPair[] = screenshotsCapturados.map((shot) => {
    const nodes = graph.entities
      .filter(
        (e) =>
          e.kind === "no" &&
          e.route === shot.rota &&
          e.breakpoint === shot.variante &&
          e.rect &&
          e.rect.x < shot.largura &&
          e.rect.y < shot.altura &&
          e.rect.x + e.rect.width > 0 &&
          e.rect.y + e.rect.height > 0,
      )
      .map((e) => ({
        id: e.id,
        name: e.name,
        rect: e.rect as NonNullable<typeof e.rect>,
      }));
    const base = {
      route: shot.rota,
      breakpoint: shot.variante,
      ...(shot.tema ? { theme: shot.tema } : {}),
      ...(shot.idioma ? { locale: shot.idioma } : {}),
      ...(shot.estado ? { state: shot.estado } : {}),
      width: shot.largura,
      height: shot.altura,
      origin: "determinism" as const,
      nodes,
    };
    return {
      label:
        "determinismo da captura (mesma tela, duas capturas — não é site × export)",
      expected: { ...base, png: shot.png },
      obtained: { ...base, png: shot.pngRepetido },
    };
  });
  const screenshotArtifacts = screenshotsCapturados.map((shot) => ({
    path: `screenshots/${slug(shot.rota)}-${slug(shot.variante)}.png`,
    png: shot.png,
  }));
  if (screenshots.length)
    avisos.push(
      `screenshot: ${screenshots.length} par(es) de determinismo (viewport, mesma tela duas vezes) ` +
        "alimentando o diff — fidelidade site × export exige render externo declarado (screenshotRenders)",
    );
  return { bundle, gabarito, graph, captura, screenshots, screenshotArtifacts };
}

function mesclarTheme(atual: Theme, novo: Theme): Theme {
  const padrao = atual.padrao ?? novo.padrao;
  return {
    claro: { ...novo.claro, ...atual.claro },
    escuro: { ...novo.escuro, ...atual.escuro },
    ...(padrao ? { padrao } : {}),
    ...(atual.origens || novo.origens
      ? { origens: { ...novo.origens, ...atual.origens } }
      : {}),
    ...(atual.bibliotecaVars || novo.bibliotecaVars
      ? {
          bibliotecaVars: [
            ...new Set([
              ...(atual.bibliotecaVars ?? []),
              ...(novo.bibliotecaVars ?? []),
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
  const varrer = (pasta: string, profundidade: number): void => {
    if (profundidade > 6 || fontes.length >= 200) return;
    let entradas: string[];
    try {
      entradas = readdirSync(pasta);
    } catch {
      return;
    }
    for (const entrada of entradas) {
      if (ignorar.has(entrada) || entrada.startsWith(".")) continue;
      const caminho = join(pasta, entrada);
      let info;
      try {
        info = statSync(caminho);
      } catch {
        continue;
      }
      if (info.isDirectory()) varrer(caminho, profundidade + 1);
      else if (entrada.endsWith(".css") && info.size <= 2_000_000) {
        fontes.push({
          path: caminho,
          css: readFileSync(caminho, "utf8"),
          origin: "project",
        });
      }
    }
  };
  varrer(site.root, 0);
  return fontes;
}

/**
 * Classifica os tokens do grafo com origem e uso reais do CSS
 * fonte: declarado no projeto = project; uso = var(--x) no CSS.
 * Sem isso o theme é só contagem sem origem — o 1269/1269.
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
      const nome = entity.name;
      const declarado = new RegExp(`${nome.replace(/[-]/g, "\\-")}\\s*:`).test(
        css,
      );
      const uses =
        css.split(`var(${nome}`).length -
        1 +
        (css.split(`var( ${nome}`).length - 1);
      const preset = {
        name: nome,
        valueLight: graph.theme.claro[nome] ?? null,
        valueDark: graph.theme.escuro[nome] ?? null,
        origin: declarado ? ("project" as const) : ("library" as const),
        uses,
        originKnown: declarado,
        originEvidence: declarado
          ? "declarado no CSS fonte do projeto"
          : "ausente do CSS fonte do projeto (origem não comprovada)",
      };
      entity.payload = {
        ...entity.payload,
        origin: preset.origin,
        uses,
        originKnown: declarado,
      };
      return preset;
    });
  graph.theme.tokens = tokens;
}

/** Pasta do artefato do motor (arquivo entry -> pasta do output). */
export function engineOutputDir(artifact: string): string {
  if (existsSync(artifact) && statSync(artifact).isDirectory()) return artifact;
  const pasta = dirname(artifact);
  return basename(pasta) === "server" ? dirname(pasta) : pasta;
}

export interface FigmaArtifactsResult {
  outDir: string;
  files: string[];
  graph: BundleGraph;
  gabarito: Gabarito;
  report: Awaited<ReturnType<typeof compareAll>>;
  manifestPath: string;
  limitations: string[];
  /** Resumo da captura: rotas/fontes, eixos, determinismo, limitações por nó. */
  captura: CaptureSummary;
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
    `[briefingjs] etapa 1 (parser, sem Chromium): ${stageOne.screens.length} tela(s) deduzidas ` +
      `(${stageOne.screens.map((s) => `${s.breakpoint} ${s.width}×${s.height}/${s.nodeCount} nós`).join(", ")}); ` +
      `theme ${stageOne.themeTokens.light} claro/${stageOne.themeTokens.dark} escuro`,
  );
  const { bundle, gabarito, graph, captura, screenshots, screenshotArtifacts } =
    await captureProduction(site, servidor.url, {
      rotasDoMotor: options.rotasDoMotor ?? [],
      ...(options.onProgress ? { onProgress: options.onProgress } : {}),
    });
  const polish = polishAgainstGabarito(
    stageOne,
    bundle.telas.map((tela) => ({
      breakpoint: tela.tamanho.nome.split("·")[0] ?? tela.tamanho.nome,
      nodeCount: countTreeNodes(tela.raiz),
    })),
  );
  console.log(
    `[briefingjs] etapa 2 (Chromium gabarito+polimento): ${polish.gabaritoScreens} tela(s), ` +
      `${polish.corrections.length} correção(ões) nomeadas`,
  );
  const cssSources = collectCssSources(site);
  enrichThemeFromCss(graph, cssSources);

  // Renders externos opcionais (screenshotRenders na config):
  // PNG esperado × obtido declarados pelo dono do projeto.
  const externos: ScreenshotPair[] = [];
  for (const declaracao of site.screenshotRenders ?? []) {
    const lerPng = (caminho: string) => {
      const absoluto = resolve(site.projectRoot, caminho);
      if (!existsSync(absoluto))
        throw new BriefingError(
          "ARTIFACT_MISSING",
          `render externo de screenshot não encontrado: ${absoluto}`,
          {
            hint: "screenshotRenders[] no briefingjs.json aponta PNG relativo à raiz do projeto",
          },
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

  const saidaDentroDoArtefato =
    outDir === servidor.artifact || outDir.startsWith(`${servidor.artifact}/`);
  const limitations = [
    ...servidor.limitations,
    ...stageOne.limitations,
    ...polish.corrections.map((c) => `polimento etapa 2: ${c}`),
    ...(saidaDentroDoArtefato
      ? [
          "saída Figma dentro da pasta do site vanilla: artefato servido intacto, Figma em subpasta própria",
        ]
      : []),
  ];
  let emitido: EmitResult;
  try {
    // Emissão em quarentena com varredura do conjunto completo
    // (manifesto/bundle/gabarito/compare-report inclusos) e
    // failOnSecret bloqueante por padrão: segredo ou asset sem
    // procedência não deixa artefato no destino. Vanilla: o
    // artefato é a própria pasta e a saída Figma mora dentro
    // dela — declarar outputDir faria o emit recusar.
    emitido = await emitAll(bundle, graph, gabarito, outDir, {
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
      extraArtifacts: [
        {
          path: "bundle-graph.json",
          content: `${JSON.stringify(graph, null, 2)}\n`,
        },
        {
          path: "bundle.json",
          content: `${JSON.stringify(bundle, null, 2)}\n`,
        },
      ],
      limitations,
      manifestExtra: {
        site: site.name,
        builder: site.builder,
        generatedAt: new Date().toISOString(),
        canonicalUrl: canonicalizeUrl(servidor.url),
        captureHash: captura.captureHash,
        gabarito: captura.gabarito,
        buildCommand: servidor.buildCommand ?? null,
        artifact: servidor.artifact,
        url: servidor.url,
        routes: graph.manifest.routes,
        counts: graph.manifest.counts,
        capture: captura,
      },
    });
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
    FigmaArtifactsResult["report"] | null | undefined;
  if (!report)
    throw new BriefingError(
      "COMPARE_FAILED",
      "comparador não rodou na emissão com gabarito",
    );
  const files = emitido.files.map((nome) => join(outDir, nome));
  const manifestPath = join(outDir, "briefingjs-manifest.json");
  const limitationsFinais = emitido.limitations ?? limitations;

  // .output/figma opt-in: espelha .fig + manifesto dentro do
  // artefato só quando capture.outputFigma=true — padrão é não
  // tocar no artefato do motor.
  if (captureDoSite(site).outputFigma) {
    const pastaFigma = join(engineOutputDir(servidor.artifact), "figma");
    mkdirSync(pastaFigma, { recursive: true });
    for (const nome of ["briefing.fig", "briefingjs-manifest.json"]) {
      const origem = join(outDir, nome);
      if (existsSync(origem)) {
        copyFileSync(origem, join(pastaFigma, nome));
        files.push(join(pastaFigma, nome));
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
    gabarito,
    report,
    manifestPath,
    limitations: limitationsFinais,
    captura,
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
    hook: (nome: string, fn: (...args: never[]) => unknown) => void;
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
  /** Bloco capture completo (estados, tetos, estabilidade, determinismo). */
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
      { name: "mobile", width: 420, height: 840 },
      { name: "tablet", width: 768, height: 1024 },
      { name: "wide", width: 1366, height: 768 },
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
      // Padrão seguro (issue §11): falha isolada e declarada, build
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
        nitro.hooks.hook("prerender:routes", (rotas: Set<string>) => {
          // Só lê: rota do motor não se mexe. Serve de gabarito de
          // rotas quando a config não declara as suas.
          rotasPrerender = new Set(rotas);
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
        breakpoints: [{ name: "wide", width: 1366, height: 768 }],
        themes: capture.themes.map((tema) => tema.name),
        locales: capture.locales.map((idioma) => idioma.name),
        outputDir: resolve(root, options.output ?? join("export", "site")),
        capture,
      } as ResolvedSite;
      const { captura } = await captureProduction(site, options.url, {
        gabarito: false,
      });
      mkdirSync(site.outputDir, { recursive: true });
      writeFileSync(
        join(site.outputDir, "dev-capture.json"),
        `${JSON.stringify(
          {
            version: 1,
            kind: "briefingjs/dev-capture",
            gabarito: false,
            rotulo: "dev reload opt-in — NÃO é gabarito de produção",
            captureHash: captura.captureHash,
            captura,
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
