// Extras da captura (limitações conhecidas P0-P2): eventos de
// recurso/console, determinismo (canonicalização + hash +
// assinatura), inventário de leitura do motor, doctor de drivers
// e grafo de interação como dado. Tudo leitura: nada aqui executa
// config do projeto, força sourcemap ou escreve no artefato.

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { acharNavegador } from "../../old/builder/src/browser.js";
import type { BuilderId, ResolvedSite } from "../core/contracts.js";
import { readPackageJson } from "../detect/detect.js";

// ---------------------------------------------------------------------------
// Eventos da página: requestfailed / resposta HTTP / console /
// pageerror. Recurso crítico (CSS/JS da mesma origem) falho nunca
// vira gabarito degradado silencioso: quem chama falha (padrão) ou
// registra limitação nomeada (capture.resources.strict=false).
// ---------------------------------------------------------------------------

export interface CaptureEvent {
  kind: "requestfailed" | "response" | "console" | "pageerror";
  url?: string;
  resourceType?: string;
  status?: number;
  failure?: string;
  level?: string;
  text?: string;
}

export interface ClassifiedCaptureEvents {
  /** CSS/JS (ou documento) da mesma origem com falha/HTTP >= 400. */
  critical: CaptureEvent[];
  /** Falhas não críticas + console error/warning + pageerror. */
  limitations: string[];
  counts: { requestfailed: number; responseError: number; console: number; pageerror: number };
}

const EXT_CRITICA = /\.(?:css|js|mjs|cjs)(?:[?#]|$)/i;

export function isCriticalResource(evento: CaptureEvent, baseUrl: string): boolean {
  if (!evento.url) return false;
  const falhou =
    evento.kind === "requestfailed" ||
    (evento.kind === "response" && (evento.status ?? 0) >= 400);
  if (!falhou) return false;
  let mesmaOrigem = false;
  try {
    mesmaOrigem = new URL(evento.url).origin === new URL(baseUrl).origin;
  } catch {
    mesmaOrigem = evento.url.startsWith("/");
  }
  if (!mesmaOrigem) return false;
  const tipo = (evento.resourceType ?? "").toLowerCase();
  return (
    tipo === "stylesheet" ||
    tipo === "script" ||
    tipo === "document" ||
    EXT_CRITICA.test(evento.url)
  );
}

export function describeCaptureEvent(evento: CaptureEvent): string {
  if (evento.kind === "console")
    return `console.${evento.level ?? "log"}: ${(evento.text ?? "").slice(0, 200)}`;
  if (evento.kind === "pageerror")
    return `pageerror: ${(evento.text ?? "").slice(0, 200)}`;
  const detalhe =
    evento.kind === "response"
      ? `HTTP ${evento.status}`
      : `requestfailed (${evento.failure ?? "sem detalhe"})`;
  return `${evento.resourceType ?? "recurso"} ${canonicalizeUrl(evento.url ?? "")} ${detalhe}`;
}

export function classifyCaptureEvents(
  eventos: CaptureEvent[],
  baseUrl: string,
  rota: string,
): ClassifiedCaptureEvents {
  const critical: CaptureEvent[] = [];
  const limitations: string[] = [];
  const counts = { requestfailed: 0, responseError: 0, console: 0, pageerror: 0 };
  const vistos = new Set<string>();
  for (const evento of eventos) {
    if (evento.kind === "requestfailed") counts.requestfailed++;
    else if (evento.kind === "response" && (evento.status ?? 0) >= 400) counts.responseError++;
    else if (evento.kind === "console") counts.console++;
    else if (evento.kind === "pageerror") counts.pageerror++;
    else continue;
    const descricao = describeCaptureEvent(evento);
    if (vistos.has(descricao)) continue;
    vistos.add(descricao);
    if (isCriticalResource(evento, baseUrl)) {
      // 404 + requestfailed do mesmo recurso contam uma vez.
      const chave = `critico:${evento.url}`;
      if (!vistos.has(chave)) {
        vistos.add(chave);
        critical.push(evento);
      }
    } else if (evento.kind === "console") {
      if (evento.level === "error" || evento.level === "warning")
        limitations.push(`captura ${rota}: ${descricao} (registrado, não silencioso)`);
    } else if (evento.kind === "pageerror") {
      limitations.push(`captura ${rota}: ${descricao} (registrado, não silencioso)`);
    } else {
      limitations.push(
        `captura ${rota}: recurso não crítico falhou — ${descricao}; gabarito sem esse recurso, limitação nomeada`,
      );
    }
  }
  return { critical, limitations, counts };
}

// ---------------------------------------------------------------------------
// Determinismo: canonicalizar porta/timestamp/caminho, hash da
// captura e assinatura por tela (texto/imagens/fontes/animações/
// canvas). O hash ignora campos voláteis declarados, nunca conteúdo.
// ---------------------------------------------------------------------------

/** http://127.0.0.1:54321/x -> http://127.0.0.1:<porta>/x (porta efêmera fora). */
export function canonicalizeUrl(url: string): string {
  return url.replace(
    /^(https?:\/\/)(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?/i,
    "$1<origem-local>",
  );
}

const CAMPOS_VOLATEIS = new Set([
  "geradoEm", "generatedAt", "capturedAt", "baseUrl", "url", "artifact",
  "esperouMs", "bytes", "transferSize", "encodedBodySize", "duration",
]);
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})$/;

/** Valor canônico comparável entre rodadas (chaves ordenadas, volátil fora). */
export function canonicalizeCaptureValue(valor: unknown): unknown {
  if (typeof valor === "string") {
    if (ISO_RE.test(valor)) return "<timestamp>";
    return canonicalizeUrl(valor);
  }
  if (Array.isArray(valor)) return valor.map(canonicalizeCaptureValue);
  if (valor && typeof valor === "object") {
    const saida: Record<string, unknown> = {};
    for (const chave of Object.keys(valor as Record<string, unknown>).sort()) {
      if (CAMPOS_VOLATEIS.has(chave)) continue;
      const bruto = (valor as Record<string, unknown>)[chave];
      // Bytes de imagem entram pelo hash, não pelo base64 inteiro.
      if (chave === "dados" && typeof bruto === "string") {
        saida[chave] = `sha256:${createHash("sha256").update(bruto).digest("hex")}`;
        continue;
      }
      saida[chave] = canonicalizeCaptureValue(bruto);
    }
    return saida;
  }
  return valor;
}

export function captureHash(valor: unknown): string {
  return createHash("sha256")
    .update(JSON.stringify(canonicalizeCaptureValue(valor)))
    .digest("hex");
}

export interface ScreenSignature {
  hash: string;
  textos: number;
  imagens: string[];
  fontes: string[];
  animacoes: string[];
  canvas: string[];
}

interface NoAssinatura {
  tag?: string;
  texto?: string;
  estilos?: Record<string, string>;
  atributos?: Record<string, string>;
  imagem?: { src?: string; dados?: string; largura?: number; altura?: number };
  animacoes?: { nome?: string; tipo?: string; iteracoes?: number | string }[];
  filhos?: NoAssinatura[];
}

/** Assinatura de uma tela capturada: o que repetição/determinismo compara. */
export function screenSignature(raiz: unknown): ScreenSignature {
  const textos: string[] = [];
  const imagens = new Set<string>();
  const fontes = new Set<string>();
  const animacoes = new Set<string>();
  const canvas = new Set<string>();
  const andar = (no: NoAssinatura | null | undefined): void => {
    if (!no || typeof no !== "object") return;
    if (no.texto) textos.push(no.texto);
    const fonte = no.estilos?.["font-family"];
    if (fonte) fontes.add(fonte);
    if (no.tag === "img" || no.imagem) {
      const src = canonicalizeUrl(no.imagem?.src ?? no.atributos?.src ?? "");
      const dadosHash = no.imagem?.dados
        ? createHash("sha256").update(no.imagem.dados).digest("hex").slice(0, 16)
        : "sem-bytes";
      imagens.add(`${src}#${dadosHash}`);
      if (no.tag === "canvas" || src.startsWith("canvas:"))
        canvas.add(`${src}:${no.imagem?.largura ?? "?"}x${no.imagem?.altura ?? "?"}`);
    }
    for (const animacao of no.animacoes ?? [])
      animacoes.add(
        `${animacao.tipo ?? "animacao"}:${animacao.nome ?? ""}:iter=${animacao.iteracoes ?? ""}`,
      );
    for (const filho of no.filhos ?? []) andar(filho);
  };
  andar(raiz as NoAssinatura);
  const partes = {
    textos,
    imagens: [...imagens].sort(),
    fontes: [...fontes].sort(),
    animacoes: [...animacoes].sort(),
    canvas: [...canvas].sort(),
    arvore: captureHash(raiz),
  };
  return {
    hash: captureHash(partes),
    textos: textos.length,
    imagens: partes.imagens,
    fontes: partes.fontes,
    animacoes: partes.animacoes,
    canvas: partes.canvas,
  };
}

// ---------------------------------------------------------------------------
// Grafo de interação como dado: rota -> rota (links capturados) e
// rota -> estado (ações declaradas). Não executa nada; é o mapa do
// que a captura declarou/percorreu, pro manifesto e pro comparador.
// ---------------------------------------------------------------------------

export interface InteractionGraph {
  nodes: { id: string; kind: "rota" | "estado"; label: string }[];
  edges: { from: string; to: string; kind: "link" | "estado"; detail?: string }[];
}

export function buildInteractionGraph(entrada: {
  telas: { rota: string; raiz: unknown }[];
  states: { name: string; routes?: string[]; actions: { type: string; selector?: string }[] }[];
  routes: string[];
}): InteractionGraph {
  const nodes = new Map<string, InteractionGraph["nodes"][number]>();
  const edges: InteractionGraph["edges"] = [];
  const rotaId = (rota: string): string => {
    const id = `rota:${rota}`;
    if (!nodes.has(id)) nodes.set(id, { id, kind: "rota", label: rota });
    return id;
  };
  for (const rota of entrada.routes) rotaId(rota);
  const vistos = new Set<string>();
  const andar = (rota: string, no: NoAssinatura | null | undefined): void => {
    if (!no || typeof no !== "object") return;
    const href = no.atributos?.href;
    if (no.tag === "a" && href && href.startsWith("/") && !href.startsWith("//")) {
      const destino = href.split(/[?#]/)[0] || "/";
      const chave = `${rota}->${destino}`;
      if (destino !== rota && !vistos.has(chave)) {
        vistos.add(chave);
        edges.push({ from: rotaId(rota), to: rotaId(destino), kind: "link" });
      }
    }
    for (const filho of no.filhos ?? []) andar(rota, filho);
  };
  for (const tela of entrada.telas) andar(tela.rota, tela.raiz as NoAssinatura);
  for (const estado of entrada.states) {
    const id = `estado:${estado.name}`;
    nodes.set(id, { id, kind: "estado", label: estado.name });
    for (const rota of estado.routes ?? entrada.routes) {
      edges.push({
        from: rotaId(rota),
        to: id,
        kind: "estado",
        detail: estado.actions
          .map((a) => (a.selector ? `${a.type} ${a.selector}` : a.type))
          .join("; "),
      });
    }
  }
  return { nodes: [...nodes.values()], edges };
}

// ---------------------------------------------------------------------------
// Inventário de leitura do motor: o que o build declarou/emitiu,
// sem executar config, sem forçar sourcemap, sem tocar no artefato.
// ---------------------------------------------------------------------------

export interface EngineInventory {
  builder: BuilderId;
  /** Nitro: handlers varridos declarados (config/.nitro/nitro.json). */
  scannedHandlers: string[];
  /** Nitro: chaves de options lidas de nitro.json/config (só leitura). */
  nitroOptions: string[];
  routeRules: string[];
  prerenderRoutes: string[];
  sitemapRoutes: string[];
  /** build:config — sourcemap como declarado + .map presentes (sem forçar). */
  sourcemap: { declared: string | null; mapFiles: number; source: string | null };
  /** Externals declarados + trace (.nft.json) inventariado. */
  externals: { declared: string[]; traceFiles: number; tracedFiles: number };
  limitations: string[];
}

function lerTexto(caminho: string, limite = 2_000_000): string | null {
  try {
    if (!existsSync(caminho) || statSync(caminho).size > limite) return null;
    return readFileSync(caminho, "utf8");
  } catch {
    return null;
  }
}

function primeiroTexto(caminhos: string[]): { path: string; text: string } | null {
  for (const caminho of caminhos) {
    const text = lerTexto(caminho);
    if (text !== null) return { path: caminho, text };
  }
  return null;
}

const CONFIG_EXTS = ["ts", "mts", "js", "mjs", "cjs", "json"];
function configsDe(root: string, bases: string[]): { path: string; text: string }[] {
  const achados: { path: string; text: string }[] = [];
  for (const base of bases)
    for (const ext of CONFIG_EXTS) {
      const caminho = join(root, `${base}.${ext}`);
      const text = lerTexto(caminho);
      if (text !== null) achados.push({ path: caminho, text });
    }
  return achados;
}

/** Chaves de um bloco `nome: { "/rota": ..., }` lidas do texto (sem executar). */
export function extractConfigKeys(texto: string, bloco: string): string[] {
  const inicio = texto.search(new RegExp(`\\b${bloco}\\s*[:=]`));
  if (inicio === -1) return [];
  const abre = texto.indexOf("{", inicio);
  if (abre === -1) return [];
  let profundidade = 0;
  const chaves: string[] = [];
  for (let i = abre; i < texto.length; i++) {
    const c = texto[i] ?? "";
    if (c === "{") profundidade++;
    else if (c === "}") {
      profundidade--;
      if (profundidade === 0) break;
    } else if (profundidade === 1 && (c === '"' || c === "'" || c === "`")) {
      const fim = texto.indexOf(c, i + 1);
      if (fim === -1) break;
      const depois = texto.slice(fim + 1).match(/^\s*:/);
      if (depois) chaves.push(texto.slice(i + 1, fim));
      i = fim;
    }
  }
  return [...new Set(chaves)];
}

/** Strings de um bloco lista `nome: ["/a", "/b"]` lidas do texto. */
export function extractConfigList(texto: string, bloco: string): string[] {
  const inicio = texto.search(new RegExp(`\\b${bloco}\\s*[:=]`));
  if (inicio === -1) return [];
  const abre = texto.indexOf("[", inicio);
  if (abre === -1) return [];
  const fecha = texto.indexOf("]", abre);
  if (fecha === -1) return [];
  return [...texto.slice(abre, fecha).matchAll(/["'`]([^"'`]+)["'`]/g)].map(
    (m) => m[1] ?? "",
  );
}

export function parseSitemapRoutes(xml: string): string[] {
  const rotas = new Set<string>();
  for (const m of xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)) {
    try {
      const caminho = new URL(m[1] ?? "").pathname.replace(/\/$/, "") || "/";
      if (!/\.(?:xml|txt)$/i.test(caminho)) rotas.add(caminho);
    } catch {
      const bruto = (m[1] ?? "").trim();
      if (bruto.startsWith("/")) rotas.add(bruto.replace(/\/$/, "") || "/");
    }
  }
  return [...rotas].sort();
}

function contarArquivos(pasta: string, sufixo: string, teto = 5000): number {
  let total = 0;
  const andar = (atual: string, profundidade: number): void => {
    if (profundidade > 8 || total >= teto) return;
    let entradas: string[];
    try {
      entradas = readdirSync(atual);
    } catch {
      return;
    }
    for (const entrada of entradas) {
      if (entrada === "node_modules" && sufixo !== ".nft.json") continue;
      const caminho = join(atual, entrada);
      let info;
      try {
        info = statSync(caminho);
      } catch {
        continue;
      }
      if (info.isDirectory()) andar(caminho, profundidade + 1);
      else if (entrada.endsWith(sufixo)) total++;
      if (total >= teto) return;
    }
  };
  if (existsSync(pasta)) andar(pasta, 0);
  return total;
}

function listarArquivos(pasta: string, sufixo: string, teto = 200): string[] {
  const achados: string[] = [];
  const andar = (atual: string, profundidade: number): void => {
    if (profundidade > 8 || achados.length >= teto) return;
    let entradas: string[];
    try {
      entradas = readdirSync(atual);
    } catch {
      return;
    }
    for (const entrada of entradas) {
      const caminho = join(atual, entrada);
      let info;
      try {
        info = statSync(caminho);
      } catch {
        continue;
      }
      if (info.isDirectory()) andar(caminho, profundidade + 1);
      else if (entrada.endsWith(sufixo)) achados.push(caminho);
      if (achados.length >= teto) return;
    }
  };
  if (existsSync(pasta)) andar(pasta, 0);
  return achados;
}

export function inventoryEngine(site: ResolvedSite): EngineInventory {
  const root = site.root;
  const limitations: string[] = [];
  const artifactRoot = site.artifactDir ? resolve(root, site.artifactDir) : root;
  const outputDir = existsSync(join(artifactRoot, "server")) || existsSync(join(artifactRoot, "public"))
    ? artifactRoot
    : join(root, ".output");

  const nitroConfigs = configsDe(root, ["nitro.config", "nuxt.config", "vite.config"]);
  const nitroJson = primeiroTexto([
    join(outputDir, "nitro.json"),
    join(root, ".nitro", "nitro.json"),
    join(root, "node_modules", ".nitro", "nitro.json"),
  ]);
  const scannedHandlers = new Set<string>();
  const nitroOptions = new Set<string>();
  const routeRules = new Set<string>();
  const prerenderRoutes = new Set<string>();
  for (const { text } of nitroConfigs) {
    for (const h of extractConfigList(text, "scannedHandlers")) scannedHandlers.add(h);
    for (const r of extractConfigKeys(text, "routeRules")) routeRules.add(r);
    for (const r of extractConfigList(text, "routes")) {
      // Só dentro de prerender: aproxima pelo bloco, declarado na fonte.
      if (/prerender/.test(text)) prerenderRoutes.add(r);
    }
    const blocoOptions = text.match(/\boptions\s*:\s*\{([\s\S]{0,2000}?)\n\s*\}/);
    if (blocoOptions)
      for (const m of (blocoOptions[1] ?? "").matchAll(/^\s*([A-Za-z_$][\w$]*)\s*:/gm))
        nitroOptions.add(m[1] ?? "");
  }
  if (nitroJson) {
    try {
      const dados = JSON.parse(nitroJson.text) as Record<string, unknown>;
      for (const chave of Object.keys(dados)) nitroOptions.add(chave);
      const handlers = dados.scannedHandlers ?? dados.handlers;
      if (Array.isArray(handlers))
        for (const h of handlers) {
          if (typeof h === "string") scannedHandlers.add(h);
          else if (h && typeof h === "object") {
            const rota = (h as Record<string, unknown>).route;
            if (typeof rota === "string") scannedHandlers.add(rota);
          }
        }
      const regras = dados.routeRules;
      if (regras && typeof regras === "object")
        for (const chave of Object.keys(regras)) routeRules.add(chave);
      const prerender = dados.prerender as { routes?: unknown } | undefined;
      if (Array.isArray(prerender?.routes))
        for (const r of prerender.routes)
          if (typeof r === "string") prerenderRoutes.add(r);
    } catch {
      limitations.push(`inventário: ${basename(nitroJson.path)} ilegível como JSON (leitura apenas)`);
    }
  }
  if ((site.builder === "nitro" || site.builder === "nuxt") && scannedHandlers.size === 0)
    limitations.push(
      "inventário Nitro: scannedHandlers não declarado em config/nitro.json legível — handlers do servidor não inventariados (leitura apenas, config não executada)",
    );

  const sitemap = primeiroTexto([
    join(outputDir, "public", "sitemap.xml"),
    join(root, "public", "sitemap.xml"),
    join(root, "dist", "sitemap.xml"),
    join(root, "sitemap.xml"),
  ]);
  const sitemapRoutes = sitemap ? parseSitemapRoutes(sitemap.text) : [];

  // build:config — sourcemap declarado, sem forçar: lê a config e
  // conta .map que o build já emitiu. Ausência é dado, não erro.
  const buildConfigs = configsDe(root, [
    "vite.config", "next.config", "nuxt.config", "nitro.config",
    "astro.config", "svelte.config", "angular", "remix.config",
  ]);
  let sourcemapDeclared: string | null = null;
  let sourcemapSource: string | null = null;
  for (const { path, text } of buildConfigs) {
    const m = text.match(/\bsourceMap\s*[:=]\s*([^,}\n]+)|\bsourcemap\s*[:=]\s*([^,}\n]+)/);
    if (m) {
      sourcemapDeclared = (m[1] ?? m[2] ?? "").trim();
      sourcemapSource = basename(path);
      break;
    }
  }
  const pastasSaida = [outputDir, join(root, "dist"), join(root, "build"), join(root, ".next")];
  const mapFiles = pastasSaida.reduce((soma, pasta) => soma + contarArquivos(pasta, ".map"), 0);
  if (sourcemapDeclared === null)
    limitations.push(
      "inventário build:config: sourcemap não declarado na config lida — não forçado; inventário só conta .map já emitidos",
    );

  const externalsDeclared = new Set<string>();
  for (const { text } of buildConfigs)
    for (const e of extractConfigList(text, "external")) externalsDeclared.add(e);
  const traceArquivos = pastasSaida.flatMap((pasta) => listarArquivos(pasta, ".nft.json"));
  let tracedFiles = 0;
  for (const arquivo of traceArquivos.slice(0, 50)) {
    const texto = lerTexto(arquivo, 10_000_000);
    if (!texto) continue;
    try {
      const dados = JSON.parse(texto) as { files?: unknown };
      if (Array.isArray(dados.files)) tracedFiles += dados.files.length;
    } catch {
      limitations.push(`inventário externals: trace ${basename(arquivo)} ilegível`);
    }
  }

  return {
    builder: site.builder,
    scannedHandlers: [...scannedHandlers].sort(),
    nitroOptions: [...nitroOptions].filter(Boolean).sort(),
    routeRules: [...routeRules].sort(),
    prerenderRoutes: [...prerenderRoutes].filter((r) => r.startsWith("/")).sort(),
    sitemapRoutes,
    sourcemap: { declared: sourcemapDeclared, mapFiles, source: sourcemapSource },
    externals: {
      declared: [...externalsDeclared].sort(),
      traceFiles: traceArquivos.length,
      tracedFiles,
    },
    limitations,
  };
}

// ---------------------------------------------------------------------------
// Doctor de drivers: lança de verdade (versão/revisão/cache), não
// só confere caminho. Falha vira limitação nomeada, nunca chute.
// ---------------------------------------------------------------------------

export interface DriverDoctor {
  playwright: {
    ok: boolean;
    version: string | null;
    browserVersion: string | null;
    executablePath: string | null;
    revision: string | null;
    cacheDir: string | null;
    cacheEntries: string[];
    limitation: string | null;
  };
  cdp: {
    ok: boolean;
    binary: string | null;
    version: string | null;
    limitation: string | null;
  };
}

/** chromium-1260/chrome-linux/chrome -> revisão "1260". */
export function playwrightRevision(executablePath: string): string | null {
  const m = executablePath.match(/chromium(?:_headless_shell)?-(\d+)/);
  return m?.[1] ?? null;
}

export function playwrightCacheDir(executablePath: string | null): string | null {
  if (process.env.PLAYWRIGHT_BROWSERS_PATH)
    return process.env.PLAYWRIGHT_BROWSERS_PATH;
  if (executablePath) {
    const partes = executablePath.split("/");
    const indice = partes.findIndex((p) => /^chromium/.test(p));
    if (indice > 0) return partes.slice(0, indice).join("/") || "/";
  }
  return join(homedir(), ".cache", "ms-playwright");
}

export async function captureDoctor(
  options: { launch?: boolean } = {},
): Promise<DriverDoctor> {
  const launch = options.launch ?? true;
  const playwright: DriverDoctor["playwright"] = {
    ok: false, version: null, browserVersion: null, executablePath: null,
    revision: null, cacheDir: null, cacheEntries: [], limitation: null,
  };
  try {
    const especificador = "playwright";
    const modulo = (await import(especificador)) as {
      chromium: {
        executablePath: () => string;
        launch: (o: { args: string[] }) => Promise<{
          version: () => string;
          close: () => Promise<void>;
        }>;
      };
    };
    const pkg = readPackageJson(
      dirname(dirname(new URL(import.meta.url).pathname)),
    );
    playwright.version =
      pkg?.dependencies?.playwright ?? pkg?.devDependencies?.playwright ?? null;
    playwright.executablePath = modulo.chromium.executablePath();
    playwright.revision = playwrightRevision(playwright.executablePath);
    playwright.cacheDir = playwrightCacheDir(playwright.executablePath);
    if (playwright.cacheDir && existsSync(playwright.cacheDir))
      playwright.cacheEntries = readdirSync(playwright.cacheDir).sort();
    if (!existsSync(playwright.executablePath)) {
      playwright.limitation =
        `chromium do Playwright ausente em ${playwright.executablePath} — rode: playwright install chromium`;
    } else if (launch) {
      const navegador = await modulo.chromium.launch({
        args: ["--no-sandbox", "--disable-gpu"],
      });
      try {
        playwright.browserVersion = navegador.version();
        playwright.ok = true;
      } finally {
        await navegador.close().catch(() => undefined);
      }
    } else {
      playwright.ok = true;
      playwright.limitation = "doctor sem launch (launch=false): versão do navegador não provada";
    }
  } catch (erro) {
    playwright.limitation = `playwright não lançou: ${erro instanceof Error ? erro.message : String(erro)}`;
  }

  const binario = acharNavegador();
  const cdp: DriverDoctor["cdp"] = {
    ok: false, binary: binario, version: null, limitation: null,
  };
  if (!binario) {
    cdp.limitation = "nenhum chromium/chrome do sistema pro driver CDP";
  } else if (launch) {
    const versao = await new Promise<string | null>((resolvePromise) => {
      const processo = spawn(binario, ["--version"], { stdio: ["ignore", "pipe", "pipe"] });
      let saida = "";
      processo.stdout?.on("data", (d: Buffer) => (saida += d.toString()));
      processo.stderr?.on("data", (d: Buffer) => (saida += d.toString()));
      processo.once("error", () => resolvePromise(null));
      processo.once("close", () => resolvePromise(saida.trim() || null));
      setTimeout(() => {
        processo.kill();
        resolvePromise(saida.trim() || null);
      }, 5000).unref?.();
    });
    cdp.version = versao;
    cdp.ok = versao !== null;
    if (!cdp.ok) cdp.limitation = `binário CDP ${binario} não respondeu --version`;
  } else {
    cdp.ok = true;
    cdp.limitation = "doctor sem launch (launch=false): versão CDP não provada";
  }
  return { playwright, cdp };
}
