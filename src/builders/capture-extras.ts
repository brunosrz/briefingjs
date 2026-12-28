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
import { findBrowser } from "../capture/browser.js";
import type { BuilderId, ResolvedSite } from "../core/contracts.js";
import { readPackageJson } from "../detect/detect.js";
import {
  isJsonObject,
  isJsonValue,
  type JsonObject,
  type JsonValue,
  parseJsonValue,
} from "../vtypes/index.js";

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
  counts: {
    requestfailed: number;
    responseError: number;
    console: number;
    pageerror: number;
  };
}

const EXT_CRITICA = /\.(?:css|js|mjs|cjs)(?:[?#]|$)/i;

export function isCriticalResource(
  evento: CaptureEvent,
  baseUrl: string,
): boolean {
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
  const kind = (evento.resourceType ?? "").toLowerCase();
  return (
    kind === "stylesheet" ||
    kind === "script" ||
    kind === "document" ||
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
  events: CaptureEvent[],
  baseUrl: string,
  route: string,
): ClassifiedCaptureEvents {
  const critical: CaptureEvent[] = [];
  const limitations: string[] = [];
  const counts = {
    requestfailed: 0,
    responseError: 0,
    console: 0,
    pageerror: 0,
  };
  const vistos = new Set<string>();
  for (const evento of events) {
    if (evento.kind === "requestfailed") counts.requestfailed++;
    else if (evento.kind === "response" && (evento.status ?? 0) >= 400)
      counts.responseError++;
    else if (evento.kind === "console") counts.console++;
    else if (evento.kind === "pageerror") counts.pageerror++;
    else continue;
    const description = describeCaptureEvent(evento);
    if (vistos.has(description)) continue;
    vistos.add(description);
    if (isCriticalResource(evento, baseUrl)) {
      // 404 + requestfailed do mesmo recurso contam uma vez.
      const chave = `critico:${evento.url}`;
      if (!vistos.has(chave)) {
        vistos.add(chave);
        critical.push(evento);
      }
    } else if (evento.kind === "console") {
      if (evento.level === "error" || evento.level === "warning")
        limitations.push(
          `captureMode ${route}: ${description} (registrado, não silencioso)`,
        );
    } else if (evento.kind === "pageerror") {
      limitations.push(
        `captureMode ${route}: ${description} (registrado, não silencioso)`,
      );
    } else {
      limitations.push(
        `captureMode ${route}: recurso não crítico falhou — ${description}; reference sem esse recurso, limitação nomeada`,
      );
    }
  }
  return { critical, limitations, counts };
}

// ---------------------------------------------------------------------------
// Determinismo: canonicalizar porta/timestamp/caminho, hash da
// captura e assinatura por tela (texto/imagens/fontes/animações/
// canvas). O hash ignora campos voláteis declareds, nunca conteúdo.
// ---------------------------------------------------------------------------

/** http://127.0.0.1:54321/x -> http://127.0.0.1:<porta>/x (porta efêmera fora). */
export function canonicalizeUrl(url: string): string {
  return url.replace(
    /^(https?:\/\/)(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?/i,
    "$1<origin-local>",
  );
}

const CAMPOS_VOLATEIS = new Set([
  "generatedAt",
  "generatedAt",
  "capturedAt",
  "baseUrl",
  "url",
  "artifact",
  "esperouMs",
  "bytes",
  "transferSize",
  "encodedBodySize",
  "duration",
]);
const ISO_RE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})$/;

/** Valor canônico comparável entre rodadas (chaves ordenadas, volátil fora). */
export function canonicalizeCaptureValue(value: unknown): JsonValue {
  if (typeof value === "string") {
    if (ISO_RE.test(value)) return "<timestamp>";
    return canonicalizeUrl(value);
  }
  if (Array.isArray(value)) return value.map(canonicalizeCaptureValue);
  if (value && typeof value === "object") {
    const output: JsonObject = {};
    for (const chave of Object.keys(value).sort()) {
      if (CAMPOS_VOLATEIS.has(chave)) continue;
      const bruto: unknown = Reflect.get(value, chave);
      // Bytes de imagem entram pelo hash, não pelo base64 inteiro.
      if (chave === "data" && typeof bruto === "string") {
        output[chave] =
          `sha256:${createHash("sha256").update(bruto).digest("hex")}`;
        continue;
      }
      output[chave] = canonicalizeCaptureValue(bruto);
    }
    return output;
  }
  return isJsonValue(value) ? value : null;
}

export function captureHash(value: unknown): string {
  return createHash("sha256")
    .update(JSON.stringify(canonicalizeCaptureValue(value)))
    .digest("hex");
}

export interface ScreenSignature {
  hash: string;
  texts: number;
  imagens: string[];
  fontes: string[];
  animations: string[];
  canvas: string[];
  /** Hash por parte: divergência nomeia o que mudou, não só o total. */
  partes: {
    texts: string;
    imagens: string;
    fontes: string;
    animations: string;
    canvas: string;
    arvore: string;
  };
}

interface SignatureNode {
  tag?: string;
  text?: string;
  styles?: Record<string, string>;
  attributes?: Record<string, string>;
  image?: { src?: string; data?: string; width?: number; height?: number };
  animations?: { name?: string; kind?: string; iterations?: number | string }[];
  children?: SignatureNode[];
}

/** Assinatura de uma tela capturada: o que repetição/determinismo compara. */
export function screenSignature(root: unknown): ScreenSignature {
  const texts: string[] = [];
  const imagens = new Set<string>();
  const fontes = new Set<string>();
  const animations = new Set<string>();
  const canvas = new Set<string>();
  const walk = (no: SignatureNode | null | undefined): void => {
    if (!no || typeof no !== "object") return;
    if (no.text) texts.push(no.text);
    const fonte = no.styles?.["font-family"];
    if (fonte) fontes.add(fonte);
    if (no.tag === "img" || no.image) {
      const src = canonicalizeUrl(no.image?.src ?? no.attributes?.src ?? "");
      const dadosHash = no.image?.data
        ? createHash("sha256").update(no.image.data).digest("hex").slice(0, 16)
        : "sem-bytes";
      imagens.add(`${src}#${dadosHash}`);
      if (no.tag === "canvas" || src.startsWith("canvas:"))
        canvas.add(
          `${src}:${no.image?.width ?? "?"}x${no.image?.height ?? "?"}`,
        );
    }
    for (const animation of no.animations ?? [])
      animations.add(
        `${animation.kind ?? "animation"}:${animation.name ?? ""}:iter=${animation.iterations ?? ""}`,
      );
    for (const filho of no.children ?? []) walk(filho);
  };
  walk(root as SignatureNode);
  const partes = {
    texts,
    imagens: [...imagens].sort(),
    fontes: [...fontes].sort(),
    animations: [...animations].sort(),
    canvas: [...canvas].sort(),
    arvore: captureHash(root),
  };
  return {
    hash: captureHash(partes),
    texts: texts.length,
    imagens: partes.imagens,
    fontes: partes.fontes,
    animations: partes.animations,
    canvas: partes.canvas,
    partes: {
      texts: captureHash(partes.texts),
      imagens: captureHash(partes.imagens),
      fontes: captureHash(partes.fontes),
      animations: captureHash(partes.animations),
      canvas: captureHash(partes.canvas),
      arvore: partes.arvore,
    },
  };
}

/**
 * Partes da assinatura que divergem entre original e repetida.
 * Sem isto a falha de determinismo era dois hashes sem causa
 * (playground-jogo mobile, CI do PR #33): ninguém sabia se mudou
 * texto, canvas ou só a árvore.
 */
export function signatureDivergence(
  original: ScreenSignature,
  repetida: ScreenSignature,
): string[] {
  const divergentes: string[] = [];
  for (const parte of [
    "texts",
    "imagens",
    "fontes",
    "animations",
    "canvas",
    "arvore",
  ] as const)
    if (original.partes[parte] !== repetida.partes[parte])
      divergentes.push(parte);
  return divergentes;
}

/**
 * Imagens cuja identidade mudou entre original e repetida, pelo
 * src (canvas:<caminho>, chart:<id>, arquivo): "imagens, arvore"
 * sozinho não dizia se quem redesenhou foi o canvas do estado ou
 * o raster do gráfico — o flake do playground-jogo (CI #35/#36,
 * mesmo par de assinaturas do #22) ficou sem dono por isso.
 */
export function imageDivergence(
  original: ScreenSignature,
  repetida: ScreenSignature,
): string[] {
  const porSrc = (imagens: string[]): Map<string, string> => {
    const mapa = new Map<string, string>();
    for (const entrada of imagens) {
      const corte = entrada.lastIndexOf("#");
      mapa.set(
        corte >= 0 ? entrada.slice(0, corte) : entrada,
        corte >= 0 ? entrada.slice(corte + 1) : "",
      );
    }
    return mapa;
  };
  const antes = porSrc(original.imagens);
  const depois = porSrc(repetida.imagens);
  const mudaram: string[] = [];
  for (const src of [...new Set([...antes.keys(), ...depois.keys()])].sort())
    if (antes.get(src) !== depois.get(src)) mudaram.push(src);
  return mudaram;
}

// ---------------------------------------------------------------------------
// Grafo de interação como dado: rota -> rota (links capturados) e
// rota -> estado (ações declareds). Não executa nada; é o mapa do
// que a captura declarou/percorreu, pro manifesto e pro comparador.
// ---------------------------------------------------------------------------

export interface InteractionGraph {
  nodes: { id: string; kind: "route" | "state"; label: string }[];
  edges: {
    from: string;
    to: string;
    kind: "link" | "state";
    detail?: string;
  }[];
}

export function buildInteractionGraph(input: {
  screens: { route: string; root: unknown }[];
  states: {
    name: string;
    routes?: string[];
    actions: { type: string; selector?: string }[];
  }[];
  routes: string[];
}): InteractionGraph {
  const nodes = new Map<string, InteractionGraph["nodes"][number]>();
  const edges: InteractionGraph["edges"] = [];
  const rotaId = (route: string): string => {
    const id = `route:${route}`;
    if (!nodes.has(id)) nodes.set(id, { id, kind: "route", label: route });
    return id;
  };
  for (const route of input.routes) rotaId(route);
  const vistos = new Set<string>();
  const walk = (route: string, no: SignatureNode | null | undefined): void => {
    if (!no || typeof no !== "object") return;
    const href = no.attributes?.href;
    if (
      no.tag === "a" &&
      href &&
      href.startsWith("/") &&
      !href.startsWith("//")
    ) {
      const destination = href.split(/[?#]/)[0] || "/";
      const chave = `${route}->${destination}`;
      if (destination !== route && !vistos.has(chave)) {
        vistos.add(chave);
        edges.push({
          from: rotaId(route),
          to: rotaId(destination),
          kind: "link",
        });
      }
    }
    for (const filho of no.children ?? []) walk(route, filho);
  };
  for (const screen of input.screens)
    walk(screen.route, screen.root as SignatureNode);
  for (const state of input.states) {
    const id = `state:${state.name}`;
    nodes.set(id, { id, kind: "state", label: state.name });
    for (const route of state.routes ?? input.routes) {
      edges.push({
        from: rotaId(route),
        to: id,
        kind: "state",
        detail: state.actions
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
  /** Nitro: handlers varridos declareds (config/.nitro/nitro.json). */
  scannedHandlers: string[];
  /** Nitro: chaves de options lidas de nitro.json/config (só leitura). */
  nitroOptions: string[];
  routeRules: string[];
  prerenderRoutes: string[];
  sitemapRoutes: string[];
  /** build:config — sourcemap como declared + .map presentes (sem forçar). */
  sourcemap: {
    declared: string | null;
    mapFiles: number;
    source: string | null;
  };
  /** Externals declareds + trace (.nft.json) inventariado. */
  externals: { declared: string[]; traceFiles: number; tracedFiles: number };
  limitations: string[];
}

function lerTexto(path: string, limite = 2_000_000): string | null {
  try {
    if (!existsSync(path) || statSync(path).size > limite) return null;
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

function firstText(caminhos: string[]): { path: string; text: string } | null {
  for (const path of caminhos) {
    const text = lerTexto(path);
    if (text !== null) return { path: path, text };
  }
  return null;
}

const CONFIG_EXTS = ["ts", "mts", "js", "mjs", "cjs", "json"];
function configsDe(
  root: string,
  bases: string[],
): { path: string; text: string }[] {
  const achados: { path: string; text: string }[] = [];
  for (const base of bases)
    for (const ext of CONFIG_EXTS) {
      const path = join(root, `${base}.${ext}`);
      const text = lerTexto(path);
      if (text !== null) achados.push({ path: path, text });
    }
  return achados;
}

/** Chaves de um bloco `nome: { "/rota": ..., }` lidas do texto (sem executar). */
export function extractConfigKeys(text: string, block: string): string[] {
  const inicio = text.search(new RegExp(`\\b${block}\\s*[:=]`));
  if (inicio === -1) return [];
  const abre = text.indexOf("{", inicio);
  if (abre === -1) return [];
  let profundidade = 0;
  const chaves: string[] = [];
  for (let i = abre; i < text.length; i++) {
    const c = text[i] ?? "";
    if (c === "{") profundidade++;
    else if (c === "}") {
      profundidade--;
      if (profundidade === 0) break;
    } else if (profundidade === 1 && (c === '"' || c === "'" || c === "`")) {
      const fim = text.indexOf(c, i + 1);
      if (fim === -1) break;
      const depois = text.slice(fim + 1).match(/^\s*:/);
      if (depois) chaves.push(text.slice(i + 1, fim));
      i = fim;
    }
  }
  return [...new Set(chaves)];
}

/** Strings de um bloco lista `nome: ["/a", "/b"]` lidas do texto. */
export function extractConfigList(text: string, block: string): string[] {
  const inicio = text.search(new RegExp(`\\b${block}\\s*[:=]`));
  if (inicio === -1) return [];
  const abre = text.indexOf("[", inicio);
  if (abre === -1) return [];
  const fecha = text.indexOf("]", abre);
  if (fecha === -1) return [];
  return [...text.slice(abre, fecha).matchAll(/["'`]([^"'`]+)["'`]/g)].map(
    (m) => m[1] ?? "",
  );
}

export function parseSitemapRoutes(xml: string): string[] {
  const routes = new Set<string>();
  for (const m of xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)) {
    try {
      const path = new URL(m[1] ?? "").pathname.replace(/\/$/, "") || "/";
      if (!/\.(?:xml|txt)$/i.test(path)) routes.add(path);
    } catch {
      const bruto = (m[1] ?? "").trim();
      if (bruto.startsWith("/")) routes.add(bruto.replace(/\/$/, "") || "/");
    }
  }
  return [...routes].sort();
}

function contarArquivos(folder: string, sufixo: string, teto = 5000): number {
  let total = 0;
  const walk = (atual: string, profundidade: number): void => {
    if (profundidade > 8 || total >= teto) return;
    let entries: string[];
    try {
      entries = readdirSync(atual);
    } catch {
      return;
    }
    for (const input of entries) {
      if (input === "node_modules" && sufixo !== ".nft.json") continue;
      const path = join(atual, input);
      let info: ReturnType<typeof statSync>;
      try {
        info = statSync(path);
      } catch {
        continue;
      }
      if (info.isDirectory()) walk(path, profundidade + 1);
      else if (input.endsWith(sufixo)) total++;
      if (total >= teto) return;
    }
  };
  if (existsSync(folder)) walk(folder, 0);
  return total;
}

function listarArquivos(folder: string, sufixo: string, teto = 200): string[] {
  const achados: string[] = [];
  const walk = (atual: string, profundidade: number): void => {
    if (profundidade > 8 || achados.length >= teto) return;
    let entries: string[];
    try {
      entries = readdirSync(atual);
    } catch {
      return;
    }
    for (const input of entries) {
      const path = join(atual, input);
      let info: ReturnType<typeof statSync>;
      try {
        info = statSync(path);
      } catch {
        continue;
      }
      if (info.isDirectory()) walk(path, profundidade + 1);
      else if (input.endsWith(sufixo)) achados.push(path);
      if (achados.length >= teto) return;
    }
  };
  if (existsSync(folder)) walk(folder, 0);
  return achados;
}

export function inventoryEngine(site: ResolvedSite): EngineInventory {
  const root = site.root;
  const limitations: string[] = [];
  const artifactRoot = site.artifactDir
    ? resolve(root, site.artifactDir)
    : root;
  const outputDir =
    existsSync(join(artifactRoot, "server")) ||
    existsSync(join(artifactRoot, "public"))
      ? artifactRoot
      : join(root, ".output");

  const nitroConfigs = configsDe(root, [
    "nitro.config",
    "nuxt.config",
    "vite.config",
  ]);
  const nitroJson = firstText([
    join(outputDir, "nitro.json"),
    join(root, ".nitro", "nitro.json"),
    join(root, "node_modules", ".nitro", "nitro.json"),
  ]);
  const scannedHandlers = new Set<string>();
  const nitroOptions = new Set<string>();
  const routeRules = new Set<string>();
  const prerenderRoutes = new Set<string>();
  for (const { text } of nitroConfigs) {
    for (const h of extractConfigList(text, "scannedHandlers"))
      scannedHandlers.add(h);
    for (const r of extractConfigKeys(text, "routeRules")) routeRules.add(r);
    for (const r of extractConfigList(text, "routes")) {
      // Só dentro de prerender: aproxima pelo bloco, declared na fonte.
      if (/prerender/.test(text)) prerenderRoutes.add(r);
    }
    const blocoOptions = text.match(
      /\boptions\s*:\s*\{([\s\S]{0,2000}?)\n\s*\}/,
    );
    if (blocoOptions)
      for (const m of (blocoOptions[1] ?? "").matchAll(
        /^\s*([A-Za-z_$][\w$]*)\s*:/gm,
      ))
        nitroOptions.add(m[1] ?? "");
  }
  if (nitroJson) {
    try {
      const parsed = parseJsonValue(nitroJson.text);
      const data: JsonObject = isJsonObject(parsed) ? parsed : {};
      for (const chave of Object.keys(data)) nitroOptions.add(chave);
      const handlers = data.scannedHandlers ?? data.handlers;
      if (Array.isArray(handlers))
        for (const h of handlers) {
          if (typeof h === "string") scannedHandlers.add(h);
          else if (isJsonObject(h)) {
            const route = h.route;
            if (typeof route === "string") scannedHandlers.add(route);
          }
        }
      const rules = data.routeRules;
      if (isJsonObject(rules))
        for (const chave of Object.keys(rules)) routeRules.add(chave);
      const prerender = isJsonObject(data.prerender) ? data.prerender : null;
      if (Array.isArray(prerender?.routes))
        for (const r of prerender.routes)
          if (typeof r === "string") prerenderRoutes.add(r);
    } catch {
      limitations.push(
        `inventário: ${basename(nitroJson.path)} ilegível como JSON (leitura apenas)`,
      );
    }
  }
  if (
    (site.builder === "nitro" || site.builder === "nuxt") &&
    scannedHandlers.size === 0
  )
    limitations.push(
      "inventário Nitro: scannedHandlers não declared em config/nitro.json legível — handlers do servidor não inventariados (leitura apenas, config não executada)",
    );

  const sitemap = firstText([
    join(outputDir, "public", "sitemap.xml"),
    join(root, "public", "sitemap.xml"),
    join(root, "dist", "sitemap.xml"),
    join(root, "sitemap.xml"),
  ]);
  const sitemapRoutes = sitemap ? parseSitemapRoutes(sitemap.text) : [];

  // build:config — sourcemap declared, sem forçar: lê a config e
  // conta .map que o build já emitiu. Ausência é dado, não erro.
  const buildConfigs = configsDe(root, [
    "vite.config",
    "next.config",
    "nuxt.config",
    "nitro.config",
    "astro.config",
    "svelte.config",
    "angular",
    "remix.config",
  ]);
  let sourcemapDeclared: string | null = null;
  let sourcemapSource: string | null = null;
  for (const { path, text } of buildConfigs) {
    const m = text.match(
      /\bsourceMap\s*[:=]\s*([^,}\n]+)|\bsourcemap\s*[:=]\s*([^,}\n]+)/,
    );
    if (m) {
      sourcemapDeclared = (m[1] ?? m[2] ?? "").trim();
      sourcemapSource = basename(path);
      break;
    }
  }
  const pastasSaida = [
    outputDir,
    join(root, "dist"),
    join(root, "build"),
    join(root, ".next"),
  ];
  const mapFiles = pastasSaida.reduce(
    (soma, folder) => soma + contarArquivos(folder, ".map"),
    0,
  );
  if (sourcemapDeclared === null)
    limitations.push(
      "inventário build:config: sourcemap não declared na config lida — não forçado; inventário só conta .map já emitidos",
    );

  const externalsDeclared = new Set<string>();
  for (const { text } of buildConfigs)
    for (const e of extractConfigList(text, "external"))
      externalsDeclared.add(e);
  const traceArquivos = pastasSaida.flatMap((folder) =>
    listarArquivos(folder, ".nft.json"),
  );
  let tracedFiles = 0;
  for (const file of traceArquivos.slice(0, 50)) {
    const text = lerTexto(file, 10_000_000);
    if (!text) continue;
    try {
      const data = JSON.parse(text) as { files?: unknown };
      if (Array.isArray(data.files)) tracedFiles += data.files.length;
    } catch {
      limitations.push(
        `inventário externals: trace ${basename(file)} ilegível`,
      );
    }
  }

  return {
    builder: site.builder,
    scannedHandlers: [...scannedHandlers].sort(),
    nitroOptions: [...nitroOptions].filter(Boolean).sort(),
    routeRules: [...routeRules].sort(),
    prerenderRoutes: [...prerenderRoutes]
      .filter((r) => r.startsWith("/"))
      .sort(),
    sitemapRoutes,
    sourcemap: {
      declared: sourcemapDeclared,
      mapFiles,
      source: sourcemapSource,
    },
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

export function playwrightCacheDir(
  executablePath: string | null,
): string | null {
  if (process.env.PLAYWRIGHT_BROWSERS_PATH)
    return process.env.PLAYWRIGHT_BROWSERS_PATH;
  if (executablePath) {
    const partes = executablePath.split("/");
    const index = partes.findIndex((p) => /^chromium/.test(p));
    if (index > 0) return partes.slice(0, index).join("/") || "/";
  }
  return join(homedir(), ".cache", "ms-playwright");
}

export async function captureDoctor(
  options: { launch?: boolean } = {},
): Promise<DriverDoctor> {
  const launch = options.launch ?? true;
  const playwright: DriverDoctor["playwright"] = {
    ok: false,
    version: null,
    browserVersion: null,
    executablePath: null,
    revision: null,
    cacheDir: null,
    cacheEntries: [],
    limitation: null,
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
      playwright.limitation = `chromium do Playwright ausente em ${playwright.executablePath} — rode: playwright install chromium`;
    } else if (launch) {
      const browser = await modulo.chromium.launch({
        args: ["--no-sandbox", "--disable-gpu"],
      });
      try {
        playwright.browserVersion = browser.version();
        playwright.ok = true;
      } finally {
        await browser.close().catch(() => undefined);
      }
    } else {
      playwright.ok = true;
      playwright.limitation =
        "doctor sem launch (launch=false): versão do browser não provada";
    }
  } catch (erro) {
    playwright.limitation = `playwright não lançou: ${erro instanceof Error ? erro.message : String(erro)}`;
  }

  const binario = findBrowser();
  const cdp: DriverDoctor["cdp"] = {
    ok: false,
    binary: binario,
    version: null,
    limitation: null,
  };
  if (!binario) {
    cdp.limitation = "nenhum chromium/chrome do sistema pro driver CDP";
  } else if (launch) {
    const version = await new Promise<string | null>((resolvePromise) => {
      const processo = spawn(binario, ["--version"], {
        stdio: ["ignore", "pipe", "pipe"],
      });
      let output = "";
      processo.stdout?.on("data", (d: Buffer) => (output += d.toString()));
      processo.stderr?.on("data", (d: Buffer) => (output += d.toString()));
      processo.once("error", () => resolvePromise(null));
      processo.once("close", () => resolvePromise(output.trim() || null));
      setTimeout(() => {
        processo.kill();
        resolvePromise(output.trim() || null);
      }, 5000).unref?.();
    });
    cdp.version = version;
    cdp.ok = version !== null;
    if (!cdp.ok)
      cdp.limitation = `binário CDP ${binario} não respondeu --version`;
  } else {
    cdp.ok = true;
    cdp.limitation = "doctor sem launch (launch=false): versão CDP não provada";
  }
  return { playwright, cdp };
}
