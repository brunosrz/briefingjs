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
import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { basename, dirname, extname, join, normalize, resolve } from "node:path";
import { anotarBiblioteca, reconhecerBiblioteca } from "../../old/builder/src/biblioteca.js";
import { acharNavegador, type Capturador, Navegador, Playwright } from "../../old/builder/src/browser.js";
import { aplicarImagensDaArvore } from "../../old/builder/src/capture.js";
import { aplicarComponentes, detectarComponentes } from "../../old/builder/src/components.js";
import { detectarProjeto } from "../../old/builder/src/detect.js";
import { descobrirRotas } from "../../old/builder/src/routes.js";
import type { Bundle as BundleAntigo, Tela, Theme } from "../../old/builder/src/types.js";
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
} from "../core/contracts.js";
import { bundleToGraph, gabaritoFromBundle } from "../core/graph.js";
import {
  detectBuilder,
  detectPackageManager,
  loadConfig,
  readPackageJson,
  resolveSites,
} from "../detect/detect.js";
import { emitAll } from "../emit/emit.js";

// ---------------------------------------------------------------------------
// Utilidades de processo/servidor (compartilhadas com vite.ts e next.ts)
// ---------------------------------------------------------------------------

export async function freePort(): Promise<number> {
  return new Promise((resolvePromise, reject) => {
    const servidor = createServer();
    servidor.once("error", reject);
    servidor.listen(0, "127.0.0.1", () => {
      const endereco = servidor.address();
      const porta = typeof endereco === "object" && endereco ? endereco.port : 0;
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
      caminho = normalize(decodeURIComponent(new URL(req.url ?? "/", url).pathname));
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
      "content-type": TIPOS[extname(arquivo).toLowerCase()] ?? "application/octet-stream",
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
    bunDisponivel = spawnSync("bun", ["--version"], { stdio: "ignore" }).status === 0;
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
    throw new BriefingError("BUILD_FAILED", `não consegui rodar "${comando}": ${describeError(erro)}`);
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
      if (existsSync(join(out, "index.html"))) return servirEstatico(out, false);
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
    case "angular": {
      if (pastaEstatica) return servirEstatico(pastaEstatica, site.builder === "vite");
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
  let comando: string | undefined;
  if (site.builder === "html") {
    limitations.push(
      "HTML/CSS/JS vanilla: não há build; a pasta é o artefato e é servida como está",
    );
  } else if (options.skipBuild) {
    limitations.push("build pulado a pedido (--sem-build): servindo artefato existente");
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

export interface CaptureResult {
  bundle: BundleAntigo;
  gabarito: Gabarito;
  graph: BundleGraph;
}

/**
 * Captura renderizada (navegador exigido) do artefato servido,
 * reusando a captura da base antiga — mas sobre a produção, não
 * sobre dev server. Sem navegador, falha alto: nada de fetch
 * fingindo fidelidade.
 */
export async function captureProduction(
  site: ResolvedSite,
  baseUrl: string,
): Promise<CaptureResult> {
  const avisos: string[] = [];
  const projeto = detectarProjeto(site.root);
  let rotas = site.routes;
  if (rotas.length === 0) {
    rotas = descobrirRotas(projeto, avisos);
    if (rotas.length === 0) rotas = ["/"];
  }
  if (site.themes.length > 0 || site.locales.length > 0) {
    avisos.push(
      "themes/locales configurados, mas a captura multi-tema/idioma ainda não roda: capturado o padrão do site",
    );
  }

  let navegador: Capturador | null = null;
  const erros: string[] = [];
  try {
    navegador = await Playwright.abrir();
  } catch (erroPlaywright) {
    erros.push(describeError(erroPlaywright));
    const binario = acharNavegador();
    if (binario) {
      try {
        navegador = await Navegador.abrir(binario);
      } catch (erroCdp) {
        erros.push(describeError(erroCdp));
      }
    }
  }
  if (!navegador) {
    throw new BriefingError(
      "BROWSER_MISSING",
      `captura renderizada exigida e nenhum navegador abriu: ${erros.join("; ")}`,
      { hint: "instale o Chromium do Playwright (playwright install chromium) ou aponte BRIEFING_CHROME" },
    );
  }

  const telas: Tela[] = [];
  let theme: Theme = { claro: {}, escuro: {} };
  let analise: BundleAntigo["analise"];
  try {
    for (const rota of rotas) {
      for (const breakpoint of site.breakpoints) {
        const urlRota = new URL(rota, baseUrl);
        let captura;
        try {
          captura = await navegador.capturar(urlRota.href, {
            largura: breakpoint.width,
            altura: breakpoint.height,
          });
        } catch (erro) {
          throw new BriefingError(
            "CAPTURE_FAILED",
            `captura falhou em ${urlRota.href} (${breakpoint.name}): ${describeError(erro)}`,
            { cause: erro },
          );
        }
        await aplicarImagensDaArvore(captura.raiz, urlRota);
        theme = mesclarTheme(theme, captura.theme);
        analise ??= captura.analise;
        telas.push({
          rota,
          titulo: captura.titulo,
          tamanho: {
            nome: breakpoint.name,
            largura: breakpoint.width,
            altura: breakpoint.height,
          },
          raiz: captura.raiz,
        });
      }
    }
  } finally {
    await navegador.fechar();
  }

  const unicas = [...new Set(telas.map((t) => t.rota))].flatMap((rota) => {
    const daRota = telas.filter((t) => t.rota === rota);
    const maior = daRota.reduce((a, b) =>
      b.tamanho.largura > a.tamanho.largura ? b : a,
    );
    return maior ? [maior] : [];
  });
  const biblioteca = reconhecerBiblioteca(site.root);
  anotarBiblioteca(telas, biblioteca);
  const componentes = detectarComponentes(unicas);
  aplicarComponentes(telas, componentes);

  const bundle: BundleAntigo = {
    versao: 1,
    geradoEm: new Date().toISOString(),
    projeto,
    captura: "navegador",
    navegador: navegador.tipo,
    theme,
    componentes,
    biblioteca,
    telas,
    ...(analise ? { analise } : {}),
    avisos,
  };
  const graph = bundleToGraph(bundle, { builder: site.builder, site: site.name });
  const gabarito = gabaritoFromBundle(bundle, {
    builder: site.builder,
    site: site.name,
    baseUrl,
  });
  return { bundle, gabarito, graph };
}

function mesclarTheme(atual: Theme, novo: Theme): Theme {
  const padrao = atual.padrao ?? novo.padrao;
  return {
    claro: { ...novo.claro, ...atual.claro },
    escuro: { ...novo.escuro, ...atual.escuro },
    ...(padrao ? { padrao } : {}),
  };
}


/** CSS fonte do projeto (origem/uso de token), sem node_modules/output. */
export function collectCssSources(
  site: ResolvedSite,
): { path: string; css: string; origin: "project" }[] {
  const fontes: { path: string; css: string; origin: "project" }[] = [];
  const ignorar = new Set([
    "node_modules", ".git", ".output", ".next", "dist", "build",
    "briefing", "coverage", ".turbo",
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
      const declarado = new RegExp(
        `${nome.replace(/[-]/g, "\\-")}\\s*:`,
      ).test(css);
      const uses = css.split(`var(${nome}`).length - 1 +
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
}

/**
 * A metade Figma da rodada, sobre o artefato já servido: gabarito
 * separado primeiro, grafo, emissão (emitAll) e comparador
 * (compareAll) — tudo na pasta de saída, fora do artefato do site.
 */
export async function buildFigmaArtifacts(
  site: ResolvedSite,
  servidor: ProductionServer,
  options: { outDir?: string } = {},
): Promise<FigmaArtifactsResult> {
  const outDir = options.outDir ?? site.outputDir;
  mkdirSync(outDir, { recursive: true });
  const { bundle, gabarito, graph } = await captureProduction(site, servidor.url);
  const cssSources = collectCssSources(site);
  enrichThemeFromCss(graph, cssSources);

  const files: string[] = [];
  const gravar = (nome: string, conteudo: string): string => {
    const caminho = join(outDir, nome);
    writeFileSync(caminho, conteudo);
    files.push(caminho);
    return caminho;
  };
  gravar("gabarito.json", `${JSON.stringify(gabarito, null, 2)}\n`);
  gravar("bundle-graph.json", `${JSON.stringify(graph, null, 2)}\n`);
  gravar("bundle.json", `${JSON.stringify(bundle, null, 2)}\n`);

  const saidaDentroDoArtefato =
    outDir === servidor.artifact || outDir.startsWith(`${servidor.artifact}/`);
  let emitido: EmitResult;
  try {
    // Vanilla: o artefato é a própria pasta e a saída Figma
    // (briefing/) mora dentro dela — declarar outputDir faria o
    // emit recusar. Nesse caso o manifesto registra o builder sem
    // outputDir, e a limitação fica declarada na rodada.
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
    });
  } catch (erro) {
    throw new BriefingError("EMIT_FAILED", `emissão Figma falhou: ${describeError(erro)}`, {
      cause: erro,
    });
  }
  files.push(...emitido.files.map((nome) => join(outDir, nome)));

  const figPath = join(outDir, "briefing.fig");
  const figBytes = existsSync(figPath) ? readFileSync(figPath) : undefined;
  let report: FigmaArtifactsResult["report"];
  try {
    report = await compareAll(gabarito, graph, figBytes);
  } catch (erro) {
    throw new BriefingError(
      "COMPARE_FAILED",
      `comparador falhou: ${describeError(erro)}`,
      { cause: erro },
    );
  }
  gravar("compare-report.json", `${JSON.stringify(report, null, 2)}\n`);

  const limitations = [
    ...servidor.limitations,
    ...graph.manifest.limitations,
    ...(saidaDentroDoArtefato
      ? [
          "saída Figma dentro da pasta do site vanilla (briefing/): artefato servido intacto, Figma em subpasta própria",
        ]
      : []),
  ];
  // O manifesto da emissão já registra engine preservado, segurança
  // e theme; a rodada soma o seu registro sem apagar o dela.
  const manifestPath = join(outDir, "briefingjs-manifest.json");
  const manifestoEmit = existsSync(manifestPath)
    ? (JSON.parse(readFileSync(manifestPath, "utf8")) as Record<string, unknown>)
    : {};
  writeFileSync(
    manifestPath,
    `${JSON.stringify(
      {
        ...manifestoEmit,
        run: {
          site: site.name,
          builder: site.builder,
          generatedAt: new Date().toISOString(),
          buildCommand: servidor.buildCommand ?? null,
          artifact: servidor.artifact,
          url: servidor.url,
          routes: graph.manifest.routes,
          counts: graph.manifest.counts,
          compareOk: report.ok,
          limitations,
        },
      },
      null,
      2,
    )}\n`,
  );
  if (!files.includes(manifestPath)) files.push(manifestPath);
  return { outDir, files, graph, gabarito, report, manifestPath, limitations };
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
  /** Pasta de saída Figma (relativa à raiz). Padrão: config ou "briefing". */
  output?: string;
  routes?: string[];
  breakpoints?: Breakpoint[];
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

function siteDoPlugin(root: string, options: BriefingPluginOptions): ResolvedSite {
  const config = loadConfig(root);
  if (config) {
    const sites = resolveSites(root, config);
    const site = sites.find((s) => s.root === resolve(root)) ?? sites[0];
    if (site) {
      return {
        ...site,
        ...(options.routes ? { routes: options.routes } : {}),
        ...(options.breakpoints ? { breakpoints: options.breakpoints } : {}),
        ...(options.output ? { outputDir: resolve(root, options.output) } : {}),
      };
    }
  }
  return {
    name: "site",
    projectRoot: resolve(root),
    root: resolve(root),
    builder: detectBuilder(root),
    routes: options.routes ?? [],
    breakpoints: options.breakpoints ?? [
      { name: "mobile", width: 390, height: 844 },
      { name: "tablet", width: 768, height: 1024 },
      { name: "laptop", width: 1440, height: 900 },
      { name: "widescreen", width: 1920, height: 1080 },
    ],
    themes: [],
    locales: [],
    outputDir: resolve(root, options.output ?? "briefing"),
  };
}

/**
 * O escapamento: `plugins: [nitro(), tanstackStart(), briefingjs()]`.
 * Com Nitro, quem dispara é o hook `compiled` (artefato pronto);
 * sem Nitro (Vite puro), o `buildApp` post do Vite. Nos dois casos
 * o build normal já aconteceu intacto e o Figma sai ao lado.
 */
export function briefingjs(options: BriefingPluginOptions = {}): BriefingVitePlugin {
  let root = process.cwd();
  let nitroVisto = false;
  let rotasPrerender = new Set<string>();
  let rodada: Promise<void> | null = null;

  const rodar = async (artifactDir?: string): Promise<void> => {
    if (options.enabled === false) return;
    rodada ??= (async () => {
      const site = siteDoPlugin(root, options);
      if (rotasPrerender.size > 0 && site.routes.length === 0) {
        site.routes = [...rotasPrerender].filter((r) => r.startsWith("/"));
      }
      if (artifactDir) site.artifactDir = artifactDir;
      // Build normal já foi (compiled/buildApp post): só servir o
      // artefato intacto e buildar o Figma junto, na mesma rodada.
      const servidor = await serveProduction(site);
      try {
        const resultado = await buildFigmaArtifacts(site, servidor);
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
            `(Figma real: não provado nesta rodada)`,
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
      console.error(`[briefingjs] Figma não buildou (build do site intacto): ${describeError(erro)}`);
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
          nitro.logger?.info?.("[briefingjs] junto do build: Figma sai no compiled");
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

export const nitroBuilder = {
  id: "nitro" as const satisfies BuilderId,
  buildProduction,
  serveProduction,
  briefingjs,
};
