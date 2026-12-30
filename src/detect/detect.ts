// Descoberta do motor e do briefingjs.json.
//
// Primeira rodada sozinha, depois config (issue #4 §13): sem
// briefingjs.json, descobre builder/sites e grava o arquivo; com
// arquivo, lê e respeita o override manual — descoberta nunca
// sobrescreve o que o usuário escreveu. Config inválida falha com
// erro legível listando todos os problemas, não stack trace.

import {
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, join, resolve } from "node:path";
import {
  type Breakpoint,
  type BriefingConfig,
  BriefingError,
  type BuilderId,
  DEFAULT_BREAKPOINTS,
  isBuilderId,
  type ResolvedSite,
  type SiteConfig,
} from "../core/contracts.js";
import { type DetectRawObject, isJsonObject } from "../vtypes/index.js";

export const CONFIG_FILE = "briefingjs.json";
export const DEFAULT_OUTPUT = "export";

// ---------------------------------------------------------------------------
// Captura (issue #4): descoberta de rotas pelo motor, multi-tema,
// multi-idioma, estados declareds, estabilidade e determinismo.
//
// A config declara no bloco `capture` (topo ou por site); os campos
// antigos `themes`/`locales` (lista de strings) continuam valendo
// como atalho. Sem declaração, os eixos são detectados do que o
// site declara (CSS claro/escuro, inlang/hreflang PT/EN) — e a
// combinatória tem teto (`maxScreens`): passar do teto falha alto
// com a conta, nunca corta tela em silêncio.
// ---------------------------------------------------------------------------

/** Como aplicar um tema na página capturada. */
export interface ThemeAxis {
  /** Nome do tema ("claro", "escuro", "light", "dark", ou livre). */
  name: string;
  /** prefers-color-scheme emulado. Inferido do nome quando omitido. */
  colorScheme?: "light" | "dark";
  /**
   * Atributos no <html> (ex.: {"data-tema": "claro"}). Omitido =
   * heurística pelo marcador que o site usa (data-tema/data-theme/
   * data-mode/data-color-scheme + vocabulário claro/escuro ou
   * light/dark detectado no CSS/HTML).
   */
  attributes?: Record<string, string>;
  /** Classes no <html>: adiciona/remove (ex.: classe .dark). */
  classes?: { add?: string[]; remove?: string[] };
  /** localStorage semeado antes do JS da página. */
  storage?: Record<string, string>;
  /** Query params da URL capturada (ex.: {"tema": "claro"}). */
  query?: Record<string, string>;
}

/** Como aplicar um idioma na página capturada. */
export interface LocaleAxis {
  /** Código BCP 47 ("pt-BR", "en"). */
  name: string;
  /**
   * Query params (ex.: {"lang": "en"}). Omitido = `lang=<código
   * curto>` nos idiomas que não são o primeiro da lista (o padrão
   * do site não leva parâmetro) — é o mecanismo dos labs.
   */
  query?: Record<string, string>;
  /** localStorage semeado antes do JS da página. */
  storage?: Record<string, string>;
  /** Atributos no <html> além do lang (raro; lang é automático). */
  attributes?: Record<string, string>;
}

export type StateActionType =
  | "click"
  | "hover"
  | "focus"
  | "fill"
  | "select"
  | "press"
  | "scroll"
  | "waitFor"
  | "wait";

/**
 * Ação declarativa de estado. `selector` precisa ser estável e
 * mirar exatamente um elemento: zero ou vários = falha alta na
 * captura, nomeando estado, ação e seletor. Nada de chute.
 */
export interface StateAction {
  type: StateActionType;
  selector?: string;
  /** fill/select: valor; press: tecla; scroll: "topo"|"fim"|pixels. */
  value?: string;
  /** wait: milissegundos. */
  ms?: number;
}

/** Estado declared (menu aberto, modal, aba ativa...). */
export interface CaptureState {
  name: string;
  /** Rotas onde o estado vale. Omitido = todas as rotas capturadas. */
  routes?: string[];
  /**
   * Filtros de eixo do estado: sem filtro, o estado multiplica por
   * todos os breakpoints/temas/idiomas (combinatória completa).
   * Com filtro, só nas combinações declareds — é como aba/painel
   * oculto entra na captura sem explodir tela por tema×idioma: o
   * conteúdo do painel é capturado visível no estado, nas telas
   * declareds, e a equivalência entre stacks compara por
   * tela/estado o que está visível em cada uma.
   */
  breakpoints?: string[];
  themes?: string[];
  locales?: string[];
  actions: StateAction[];
}

/** Bloco `capture` como escrito no briefingjs.json. */
export interface CaptureConfigInput {
  routes?: {
    /** Descobrir rotas do motor/servido. Padrão: true. */
    discover?: boolean;
    /** Teto de rotas descobertas (corte declared). Padrão: 50. */
    maxRoutes?: number;
    /** Profundidade do crawl de links internos. Padrão: 3. */
    maxDepth?: number;
    /** Padrões glob de rota fora da descoberta (ex.: "/api/*"). */
    exclude?: string[];
    /** Ler sitemap.xml do artefato/public como fonte de rotas. Padrão: true. */
    sitemap?: boolean;
    /** Crawl sobre o DOM renderizado (navegador), opt-in. Padrão: false. */
    renderedCrawl?: boolean;
  };
  themes?: (string | ThemeAxis)[];
  locales?: (string | LocaleAxis)[];
  states?: CaptureState[];
  /** Teto rota×breakpoint×tema×idioma×estado. Padrão: 256. */
  maxScreens?: number;
  stability?: {
    /** Janela sem mudança de layout/texto pra assentar. Padrão: 400ms. */
    windowMs?: number;
    /** Espera máxima por tela. Padrão: 10000ms. */
    timeoutMs?: number;
    /** Tolerância de movimento de retângulo, em px. Padrão: 0.5. */
    tolerancePx?: number;
    /** true = não assentar falha a captura. Padrão: limitação declared. */
    strict?: boolean;
  };
  /**
   * freeze = pausa em 0; sample = pausa em animationSampleMs;
   * end = seek pro fim (opt-in; infinita vira limitação nomeada);
   * live = como está. Metadados por nó vão sempre que há animação.
   */
  animation?: "freeze" | "sample" | "end" | "live";
  animationSampleMs?: number;
  resources?: {
    /**
     * true (padrão) = CSS/JS crítico da mesma origem falho derruba
     * a captura; false = limitação nomeada. Nunca silêncio.
     */
    strict?: boolean;
  };
  /** Inventário de leitura do motor no manifesto. Padrão: true. */
  inventory?: boolean;
  /** Espelhar .fig/manifesto em .output/figma (opt-in). Padrão: false. */
  outputFigma?: boolean;
  /**
   * Captura de dev com reload (opt-in, rotulada não-gabarito).
   * Padrão: false — gabarito é do artefato de produção.
   */
  devReload?: boolean;
  /** Grafo de interação (links/estados) como dado no manifesto. Padrão: true. */
  interactionGraph?: boolean;
  /**
   * Determinismo da captura. `false` desliga tudo; campo `null`
   * desliga só ele. Padrões fixos declareds no manifesto.
   */
  determinism?:
    | false
    | {
        now?: string | null;
        locale?: string | null;
        timezone?: string | null;
        seed?: number | null;
        reducedMotion?: boolean;
        /** Opt-in: captura cada tela 2x e compara a signature. */
        repeat?: boolean;
      };
}

/** Captura resolvida: padrões seguros aplicados, eixos concretos. */
export interface ResolvedCapture {
  discoverRoutes: boolean;
  maxRoutes: number;
  maxDepth: number;
  excludeRoutes: string[];
  sitemapRoutes: boolean;
  renderedCrawl: boolean;
  themes: ThemeAxis[];
  locales: LocaleAxis[];
  states: CaptureState[];
  maxScreens: number;
  stability: {
    windowMs: number;
    timeoutMs: number;
    tolerancePx: number;
    strict: boolean;
  };
  animation: "freeze" | "sample" | "end" | "live";
  animationSampleMs: number;
  resourcesStrict: boolean;
  inventory: boolean;
  outputFigma: boolean;
  devReload: boolean;
  interactionGraph: boolean;
  determinism: {
    now: string | null;
    locale: string | null;
    timezone: string | null;
    seed: number | null;
    reducedMotion: boolean;
    repeat: boolean;
  };
  /** De onde cada eixo veio (config/detecção), pro manifesto. */
  axesSource: string[];
}

/** ResolvedSite + captura resolvida (contrato aditivo, sem quebrar quem só lê ResolvedSite). */
export type ResolvedSiteWithCapture = ResolvedSite & {
  capture: ResolvedCapture;
};

export const CAPTURE_DEFAULTS = {
  maxRoutes: 50,
  maxDepth: 3,
  maxScreens: 256,
  stabilityWindowMs: 400,
  stabilityTimeoutMs: 10_000,
  stabilityTolerancePx: 0.5,
  // Instante fixo declared: captura repetida gera o mesmo texto
  // de data/hora. Quem quer o relógio real declara determinism.now null.
  now: "2026-01-01T12:00:00.000Z",
  locale: "pt-BR",
  timezone: "America/Sao_Paulo",
  seed: 42,
} as const;

const DARK_NAME_RE = /^(escuro|dark|preto|black)$/i;
const LIGHT_NAME_RE = /^(claro|light|branco|white)$/i;

/** Normaliza tema string/objeto; infere colorScheme e vocabulário. */
export function normalizeThemeAxis(
  themeName: string | ThemeAxis,
  marcador?: { atributo: string; light: string; dark: string },
): ThemeAxis {
  const eixo: ThemeAxis =
    typeof themeName === "string" ? { name: themeName } : { ...themeName };
  if (!eixo.colorScheme) {
    if (DARK_NAME_RE.test(eixo.name)) eixo.colorScheme = "dark";
    else if (LIGHT_NAME_RE.test(eixo.name)) eixo.colorScheme = "light";
  }
  if (!eixo.attributes && !eixo.classes && marcador && eixo.colorScheme) {
    eixo.attributes = {
      [marcador.atributo]:
        eixo.colorScheme === "dark" ? marcador.dark : marcador.light,
    };
  }
  return eixo;
}

/** Normaliza idioma string/objeto (nome = BCP 47). */
export function normalizeLocaleAxis(language: string | LocaleAxis): LocaleAxis {
  return typeof language === "string" ? { name: language } : { ...language };
}

export interface PackageJson {
  name?: string;
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  workspaces?: string[] | { packages?: string[] };
}

export function readPackageJson(root: string): PackageJson | null {
  const path = join(root, "package.json");
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, "utf8")) as PackageJson;
  } catch {
    return null;
  }
}

export type PackageManager = "bun" | "pnpm" | "yarn" | "npm";

export function detectPackageManager(root: string): PackageManager | null {
  if (existsSync(join(root, "bun.lock")) || existsSync(join(root, "bun.lockb")))
    return "bun";
  if (existsSync(join(root, "pnpm-lock.yaml"))) return "pnpm";
  if (existsSync(join(root, "yarn.lock"))) return "yarn";
  if (existsSync(join(root, "package-lock.json"))) return "npm";
  return null;
}

const CONFIG_EXTS = ["ts", "mts", "js", "mjs", "cjs"];

function hasConfig(root: string, base: string): string | null {
  for (const ext of CONFIG_EXTS) {
    const name = `${base}.${ext}`;
    if (existsSync(join(root, name))) return name;
  }
  return null;
}

export interface Detection {
  builder: BuilderId;
  /** Evidências encontradas, pra doctor/init explicarem a escolha. */
  evidence: string[];
  /** Limitações nomeadas do encaixe (builder detectado sem prova etc.). */
  limitations: string[];
}

/** Builders detectados sem encaixe provado: limitação, nunca promessa. */
export const BUILDER_LIMITATIONS: Partial<Record<BuilderId, string>> = {
  remix:
    "Remix detectado sem encaixe provado: build normal + artefato estático/startCommand na mesma rodada; plugin no build do Remix não existe nesta rodada",
  solid:
    "Solid/SolidStart detectado sem encaixe provado: build normal + artefato estático/startCommand na mesma rodada; encaixe SolidStart não provado",
  qwik: "Qwik detectado sem encaixe provado: build normal + artefato estático/startCommand na mesma rodada; resumability/SSR do Qwik City não provados",
  vinext:
    "vinext detectado sem encaixe provado: build normal + artefato estático/startCommand na mesma rodada; compatibilidade Next do vinext não provada aqui",
  webpack:
    "webpack detectado sem encaixe provado: build normal + artefato estático/startCommand na mesma rodada; plugin no build do webpack não existe nesta rodada",
};

/**
 * Descobre o motor de um site pela evidência no disco: arquivo de
 * config do framework primeiro, dependência depois, index.html
 * puro por último. Vite + nitro() no vite.config é Nitro (é o
 * encaixe Vite+Nitro do lab tanstack), não Vite puro.
 */
export function detectSite(root: string): Detection {
  const pkg = readPackageJson(root);
  const deps = { ...pkg?.dependencies, ...pkg?.devDependencies };
  const evidence: string[] = [];
  const achou = (builder: BuilderId, porque: string): Detection => {
    evidence.push(porque);
    const limitacao = BUILDER_LIMITATIONS[builder];
    return { builder, evidence, limitations: limitacao ? [limitacao] : [] };
  };
  const viteConfigTexto = (): string => {
    const vite = hasConfig(root, "vite.config");
    return vite ? readFileSync(join(root, vite), "utf8") : "";
  };

  // vinext/remix/qwik/solid antes do Vite genérico e do Next:
  // são stacks Vite/Next-compatíveis e cairiam no genérico.
  if (deps.vinext) return achou("vinext", "dependência vinext no package.json");
  if (/from\s+["']vinext["']/.test(viteConfigTexto()))
    return achou("vinext", "vite.config com vinext()");
  const remixConfig = hasConfig(root, "remix.config");
  if (remixConfig) return achou("remix", remixConfig);
  if (
    deps["@remix-run/dev"] ||
    deps["@remix-run/react"] ||
    deps["@remix-run/node"]
  )
    return achou("remix", "dependência @remix-run/* no package.json");
  if (/from\s+["']@remix-run\/dev["']/.test(viteConfigTexto()))
    return achou("remix", "vite.config com plugin do @remix-run/dev");
  if (deps["@builder.io/qwik-city"] || deps["@builder.io/qwik"])
    return achou("qwik", "dependência @builder.io/qwik* no package.json");
  if (/qwikVite|from\s+["']@builder\.io\/qwik/.test(viteConfigTexto()))
    return achou("qwik", "vite.config com qwikVite()");
  if (deps["@solidjs/start"] || deps["solid-start"])
    return achou("solid", "dependência SolidStart no package.json");
  if (
    deps["solid-js"] &&
    (deps["vite-plugin-solid"] || /vite-plugin-solid/.test(viteConfigTexto()))
  )
    return achou("solid", "solid-js + vite-plugin-solid (Solid+Vite)");

  if (existsSync(join(root, "angular.json")))
    return achou("angular", "angular.json");
  const next = hasConfig(root, "next.config");
  if (next) return achou("next", next);
  if (deps.next) return achou("next", "dependência next no package.json");
  const nuxt = hasConfig(root, "nuxt.config");
  if (nuxt) return achou("nuxt", nuxt);
  if (deps.nuxt) return achou("nuxt", "dependência nuxt no package.json");
  const astro = hasConfig(root, "astro.config");
  if (astro) return achou("astro", astro);
  if (deps.astro) return achou("astro", "dependência astro no package.json");
  const svelte = hasConfig(root, "svelte.config");
  if (svelte && deps["@sveltejs/kit"])
    return achou("sveltekit", `${svelte} + @sveltejs/kit`);
  const nitroConfig = hasConfig(root, "nitro.config");
  if (nitroConfig) return achou("nitro", nitroConfig);
  const vite = hasConfig(root, "vite.config");
  if (vite) {
    const conteudo = readFileSync(join(root, vite), "utf8");
    if (
      /from\s+["']nitro(\/vite)?["']/.test(conteudo) ||
      /\bnitro\s*\(/.test(conteudo)
    )
      return achou("nitro", `${vite} com nitro() (Vite+Nitro)`);
    return achou("vite", vite);
  }
  if (deps.nitro)
    return achou(
      "nitro",
      deps.vite
        ? "dependências nitro + vite"
        : "dependência nitro no package.json",
    );
  if (deps.vite) return achou("vite", "dependência vite no package.json");
  const webpack = hasConfig(root, "webpack.config");
  if (webpack) return achou("webpack", webpack);
  if (deps.webpack)
    return achou("webpack", "dependência webpack no package.json");
  if (svelte) return achou("vite", `${svelte} sem @sveltejs/kit (Svelte+Vite)`);
  if (existsSync(join(root, "index.html")))
    return achou("html", "index.html sem builder (HTML/CSS/JS vanilla)");
  if (pkg && Object.keys(deps).length === 0)
    return achou("html", "package.json sem dependência de builder (buildless)");
  return { builder: "unknown", evidence, limitations: [] };
}

export function detectBuilder(root: string): BuilderId {
  return detectSite(root).builder;
}

const PASTAS_IGNORADAS = new Set([
  "node_modules",
  ".git",
  ".output",
  ".next",
  "dist",
  "build",
  "coverage",
  ".turbo",
  ".vercel",
]);

/**
 * Descobre os sites de um projeto: a raiz, se ela mesma é um site;
 * senão os filhos imediatos (e netos de apps/, packages/, sites/)
 * que são sites — o caso monorepo. Determinístico e ordenado.
 */
export function discoverSites(folder: string): SiteConfig[] {
  const root = resolve(folder);
  const atRoot = detectSite(root);
  if (atRoot.builder !== "unknown") {
    return [{ name: siteName(root), root: ".", builder: atRoot.builder }];
  }
  const candidates: string[] = [];
  const scan = (folder: string, prefix: string): void => {
    let entries: string[];
    try {
      entries = readdirSync(folder).sort();
    } catch {
      return;
    }
    for (const input of entries) {
      if (input.startsWith(".") || PASTAS_IGNORADAS.has(input)) continue;
      candidates.push(prefix ? `${prefix}/${input}` : input);
    }
  };
  scan(root, "");
  for (const group of ["apps", "packages", "sites"]) {
    if (existsSync(join(root, group))) scan(join(root, group), group);
  }
  const sites: SiteConfig[] = [];
  for (const relativo of candidates) {
    const absoluto = join(root, relativo);
    const deteccao = detectSite(absoluto);
    if (deteccao.builder === "unknown") continue;
    // Filho que só contém outros sites (apps/) não é site ele mesmo
    // a menos que tenha config própria — detectSite já decidiu.
    sites.push({
      name: siteName(absoluto),
      root: relativo,
      builder: deteccao.builder,
    });
  }
  // Nome duplicado em monorepo: desambigua com a pasta pai.
  const vistos = new Map<string, number>();
  for (const site of sites) {
    const name = site.name ?? "site";
    const total = (vistos.get(name) ?? 0) + 1;
    vistos.set(name, total);
    if (total > 1) site.name = `${name}-${total}`;
  }
  return sites;
}

function siteName(root: string): string {
  const pkg = readPackageJson(root);
  const bruto = pkg?.name?.split("/").pop() ?? basename(root);
  return (
    bruto
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "site"
  );
}

/** Config descoberta do zero, pronta pra gravar no briefingjs.json. */
export function discoverConfig(root: string): BriefingConfig {
  const sites = discoverSites(root);
  if (sites.length === 0) {
    throw new BriefingError(
      "BUILDER_UNKNOWN",
      `nenhum site reconhecido em ${resolve(root)} ` +
        "(sem vite/next/nuxt/astro/svelte/angular/nitro config nem index.html)",
      {
        hint: "rode na root do project ou crie briefingjs.json na mão apontando sites[].root e sites[].builder",
      },
    );
  }
  return { version: 1, output: DEFAULT_OUTPUT, sites };
}

// ---------------------------------------------------------------------------
// Detecção de eixos do que o site declara (sem config): tema
// claro/escuro no CSS/HTML e idiomas em inlang/messages/hreflang.
// Varredura limitada e determinística; evidência sempre junto.
// ---------------------------------------------------------------------------

export interface DetectedAxes {
  themes: ThemeAxis[];
  locales: LocaleAxis[];
  evidence: string[];
  /** Marcador de tema do site (atributo + vocabulário), se achado. */
  themeMarker?: { atributo: string; light: string; dark: string };
}

function lerTexto(path: string, limite = 2_000_000): string | null {
  try {
    if (!existsSync(path)) return null;
    return readFileSync(path, "utf8").slice(0, limite);
  } catch {
    return null;
  }
}

/** Arquivos fonte limitados (css/html) pra detectar marcador de tema. */
function fontesDoSite(root: string): { css: string; html: string } {
  const ignorar = new Set([
    "node_modules",
    ".git",
    ".output",
    ".next",
    "dist",
    "build",
    "briefing",
    "briefingjs",
    "briefingjs",
    "coverage",
    ".turbo",
    "public",
  ]);
  let css = "";
  let html = "";
  let arquivos = 0;
  const scan = (folder: string, profundidade: number): void => {
    if (profundidade > 4 || arquivos >= 120) return;
    let entries: string[];
    try {
      entries = readdirSync(folder).sort();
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
        arquivos++;
        css += `\n${lerTexto(path) ?? ""}`;
      } else if (
        (input.endsWith(".html") || input === "__root.tsx") &&
        info.size <= 2_000_000
      ) {
        arquivos++;
        html += `\n${lerTexto(path) ?? ""}`;
      }
      if (arquivos >= 120) return;
    }
  };
  scan(root, 0);
  return { css, html };
}

export function detectCaptureAxes(root: string): DetectedAxes {
  const evidence: string[] = [];
  const { css, html } = fontesDoSite(root);
  const fonte = `${css}\n${html}`;

  // Tema: só vira eixo multi-tema se os DOIS lados estão declareds.
  let themeMarker: DetectedAxes["themeMarker"];
  for (const atributo of [
    "data-tema",
    "data-theme",
    "data-mode",
    "data-color-scheme",
  ]) {
    const re = new RegExp(
      `\\[${atributo}\\s*=\\s*["']?(claro|escuro|light|dark)["']?\\]|${atributo}\\s*=\\s*["'](claro|escuro|light|dark)["']`,
      "gi",
    );
    const valores = new Set<string>();
    for (const m of fonte.matchAll(re))
      valores.add((m[1] ?? m[2] ?? "").toLowerCase());
    const light = valores.has("claro")
      ? "claro"
      : valores.has("light")
        ? "light"
        : null;
    const dark = valores.has("escuro")
      ? "escuro"
      : valores.has("dark")
        ? "dark"
        : null;
    if (light && dark) {
      themeMarker = { atributo, light, dark };
      evidence.push(`themeName ${light}/${dark} via [${atributo}] no CSS/HTML`);
      break;
    }
    if ((light || dark) && !themeMarker) {
      // Um lado só no atributo: o outro pode ser o padrão sem
      // marcador. Registra o vocabulário, mas não inventa eixo.
      themeMarker = {
        atributo,
        light: light ?? (dark === "escuro" ? "claro" : "light"),
        dark: dark ?? (light === "claro" ? "escuro" : "dark"),
      };
    }
  }
  const temClasseDark = /\.dark\b/.test(css);
  const temMediaDark = /prefers-color-scheme\s*:\s*dark/.test(css);
  const temMediaLight = /prefers-color-scheme\s*:\s*light/.test(css);
  let themes: ThemeAxis[] = [];
  if (themeMarker && evidence.some((e) => e.startsWith("themeName "))) {
    themes = [
      normalizeThemeAxis({ name: "light", colorScheme: "light" }, themeMarker),
      normalizeThemeAxis({ name: "dark", colorScheme: "dark" }, themeMarker),
    ];
  } else if (temClasseDark) {
    themes = [
      { name: "light", colorScheme: "light", classes: { remove: ["dark"] } },
      { name: "dark", colorScheme: "dark", classes: { add: ["dark"] } },
    ];
    evidence.push("themeName light/dark via classe .dark no CSS");
  } else if (temMediaDark && temMediaLight) {
    themes = [
      { name: "light", colorScheme: "light" },
      { name: "dark", colorScheme: "dark" },
    ];
    evidence.push("themeName light/dark via prefers-color-scheme no CSS");
  }

  // Idiomas: inlang primeiro (declaração do motor), depois
  // messages/<locale>.json, depois hreflang do HTML.
  let locales: LocaleAxis[] = [];
  const inlang = lerTexto(join(root, "project.inlang", "settings.json"));
  if (inlang) {
    try {
      const data = JSON.parse(inlang) as {
        locales?: unknown;
        baseLocale?: unknown;
      };
      if (Array.isArray(data.locales) && data.locales.length > 1) {
        const lista = data.locales.filter(
          (l): l is string => typeof l === "string",
        );
        const base =
          typeof data.baseLocale === "string" ? data.baseLocale : lista[0];
        const ordenados = [...lista].sort((a, b) =>
          a === base ? -1 : b === base ? 1 : a.localeCompare(b),
        );
        locales = ordenados.map(normalizeLocaleAxis);
        evidence.push(
          `languages ${ordenados.join("/")} via project.inlang/settings.json`,
        );
      }
    } catch {
      // settings ilegível: segue pras outras fontes, sem inventar.
    }
  }
  if (locales.length === 0) {
    for (const folder of [
      "messages",
      "src/messages",
      "locales",
      "src/locales",
    ]) {
      let entries: string[] = [];
      try {
        entries = readdirSync(join(root, folder)).sort();
      } catch {
        continue;
      }
      const codigos = entries
        .filter((e) => e.endsWith(".json"))
        .map((e) => e.replace(/\.json$/, ""))
        .filter((e) => /^[a-z]{2}(-[A-Za-z]{2,4})?$/.test(e));
      if (codigos.length > 1) {
        locales = codigos.map(normalizeLocaleAxis);
        evidence.push(`languages ${codigos.join("/")} via ${folder}/*.json`);
        break;
      }
    }
  }
  if (locales.length === 0 && html) {
    const hreflangs = [
      ...new Set(
        [
          ...html.matchAll(
            /hreflang\s*=\s*["']([a-z]{2}(?:-[A-Za-z]{2,4})?)["']/gi,
          ),
        ].map((m) => m[1] ?? ""),
      ),
    ].filter(Boolean);
    if (hreflangs.length > 1) {
      locales = hreflangs.map(normalizeLocaleAxis);
      evidence.push(`languages ${hreflangs.join("/")} via hreflang no HTML`);
    }
  }

  return { themes, locales, evidence, ...(themeMarker ? { themeMarker } : {}) };
}

/**
 * Resolve o bloco capture (config do site > topo > atalhos
 * themes/locales > detecção do site) nos padrões seguros.
 */
export function resolveCapture(
  root: string,
  input: {
    capture?: CaptureConfigInput | undefined;
    themes?: string[] | undefined;
    locales?: string[] | undefined;
  } = {},
): ResolvedCapture {
  const cfg = input.capture ?? {};
  const axesSource: string[] = [];
  let detectados: DetectedAxes | null = null;
  const detectar = (): DetectedAxes => (detectados ??= detectCaptureAxes(root));

  let themes: ThemeAxis[];
  if (cfg.themes !== undefined) {
    themes = cfg.themes.map((t) =>
      normalizeThemeAxis(t, detectar().themeMarker),
    );
    axesSource.push(
      `themes da config: ${themes.map((t) => t.name).join(", ") || "(nenhum)"}`,
    );
  } else if (input.themes && input.themes.length > 0) {
    themes = input.themes.map((t) =>
      normalizeThemeAxis(t, detectar().themeMarker),
    );
    axesSource.push(
      `themes do atalho themes: ${themes.map((t) => t.name).join(", ")}`,
    );
  } else {
    themes = detectar().themes;
    if (themes.length > 0)
      axesSource.push(
        `themes detectados do site: ${themes.map((t) => t.name).join(", ")} (${detectar().evidence.find((e) => e.startsWith("themeName")) ?? "CSS/HTML"})`,
      );
  }

  let locales: LocaleAxis[];
  if (cfg.locales !== undefined) {
    locales = cfg.locales.map(normalizeLocaleAxis);
    axesSource.push(
      `languages da config: ${locales.map((l) => l.name).join(", ") || "(nenhum)"}`,
    );
  } else if (input.locales && input.locales.length > 0) {
    locales = input.locales.map(normalizeLocaleAxis);
    axesSource.push(
      `languages do atalho locales: ${locales.map((l) => l.name).join(", ")}`,
    );
  } else {
    locales = detectar().locales;
    if (locales.length > 0)
      axesSource.push(
        `languages detectados do site: ${locales.map((l) => l.name).join(", ")} (${detectar().evidence.find((e) => e.startsWith("languages")) ?? "declaração do site"})`,
      );
  }

  const det = cfg.determinism;
  return {
    discoverRoutes: cfg.routes?.discover ?? true,
    maxRoutes: cfg.routes?.maxRoutes ?? CAPTURE_DEFAULTS.maxRoutes,
    maxDepth: cfg.routes?.maxDepth ?? CAPTURE_DEFAULTS.maxDepth,
    excludeRoutes: cfg.routes?.exclude ?? [],
    sitemapRoutes: cfg.routes?.sitemap ?? true,
    renderedCrawl: cfg.routes?.renderedCrawl ?? false,
    themes,
    locales,
    states: cfg.states ?? [],
    maxScreens: cfg.maxScreens ?? CAPTURE_DEFAULTS.maxScreens,
    stability: {
      windowMs: cfg.stability?.windowMs ?? CAPTURE_DEFAULTS.stabilityWindowMs,
      timeoutMs:
        cfg.stability?.timeoutMs ?? CAPTURE_DEFAULTS.stabilityTimeoutMs,
      tolerancePx:
        cfg.stability?.tolerancePx ?? CAPTURE_DEFAULTS.stabilityTolerancePx,
      strict: cfg.stability?.strict ?? false,
    },
    animation: cfg.animation ?? "freeze",
    animationSampleMs: cfg.animationSampleMs ?? 0,
    resourcesStrict: cfg.resources?.strict ?? true,
    inventory: cfg.inventory ?? true,
    outputFigma: cfg.outputFigma ?? false,
    devReload: cfg.devReload ?? false,
    interactionGraph: cfg.interactionGraph ?? true,
    determinism:
      det === false
        ? {
            now: null,
            locale: null,
            timezone: null,
            seed: null,
            reducedMotion: false,
            repeat: false,
          }
        : {
            now: det?.now === undefined ? CAPTURE_DEFAULTS.now : det.now,
            locale:
              det?.locale === undefined
                ? (locales[0]?.name ?? CAPTURE_DEFAULTS.locale)
                : det.locale,
            timezone:
              det?.timezone === undefined
                ? CAPTURE_DEFAULTS.timezone
                : det.timezone,
            seed: det?.seed === undefined ? CAPTURE_DEFAULTS.seed : det.seed,
            reducedMotion: det?.reducedMotion ?? true,
            repeat: det?.repeat ?? false,
          },
    axesSource,
  };
}

/** Captura de um site já resolvido (ou padrões, pra site montado à mão). */
export function captureDoSite(site: ResolvedSite): ResolvedCapture {
  const comCaptura = site as Partial<ResolvedSiteWithCapture>;
  if (comCaptura.capture) return comCaptura.capture;
  return resolveCapture(site.root, {
    themes: site.themes,
    locales: site.locales,
  });
}

// ---------------------------------------------------------------------------
// Validação: erro legível com todos os problemas de uma vez.
// ---------------------------------------------------------------------------

const CHAVES_TOPO = new Set([
  "$schema",
  "version",
  "sites",
  "output",
  "builder",
  "routes",
  "breakpoints",
  "themes",
  "locales",
  "capture",
  "assets",
  "paletteJpg",
  "screenshotRenders",
]);
const CHAVES_SITE = new Set([
  "name",
  "root",
  "builder",
  "routes",
  "breakpoints",
  "themes",
  "locales",
  "buildCommand",
  "startCommand",
  "outputDir",
  "capture",
  "assets",
  "paletteJpg",
  "screenshotRenders",
]);

/** Valida sites[].assets[] (declaração de procedência) e afins. */
function validarAssetsEScreenshot(
  value: DetectRawObject,
  onde: string,
  problemas: string[],
): void {
  if (value.paletteJpg !== undefined && typeof value.paletteJpg !== "boolean")
    problemas.push(
      `${onde}: paletteJpg precisa ser boolean (opt-in, padrão false)`,
    );
  if (value.assets !== undefined) {
    if (!Array.isArray(value.assets)) {
      problemas.push(`${onde}: assets precisa ser lista de declarações`);
    } else {
      value.assets.forEach((asset, i) => {
        const ondeAsset = `${onde}: assets[${i}]`;
        if (
          !ehObjeto(asset) ||
          typeof asset.match !== "string" ||
          !asset.match
        ) {
          problemas.push(
            `${ondeAsset}: precisa de match (src/path/name ou glob com *)`,
          );
          return;
        }
        for (const chave of Object.keys(asset)) {
          if (
            ![
              "match",
              "kind",
              "origin",
              "license",
              "source",
              "redistributable",
            ].includes(chave)
          )
            problemas.push(`${ondeAsset}: chave desconhecida "${chave}"`);
        }
        for (const field of ["kind", "origin", "license", "source"] as const) {
          if (asset[field] !== undefined && typeof asset[field] !== "string")
            problemas.push(`${ondeAsset}: ${field} precisa ser string`);
        }
        if (
          asset.redistributable !== undefined &&
          typeof asset.redistributable !== "boolean"
        )
          problemas.push(`${ondeAsset}: redistributable precisa ser boolean`);
        if (
          asset.origin === undefined &&
          asset.license === undefined &&
          asset.source === undefined &&
          asset.redistributable === undefined
        )
          problemas.push(
            `${ondeAsset}: declaração sem origin/license/source não declara nada — o gate continua bloqueando`,
          );
      });
    }
  }
  if (value.screenshotRenders !== undefined) {
    if (!Array.isArray(value.screenshotRenders)) {
      problemas.push(
        `${onde}: screenshotRenders precisa ser lista de pares PNG`,
      );
    } else {
      value.screenshotRenders.forEach((par, i) => {
        const ondePar = `${onde}: screenshotRenders[${i}]`;
        if (
          !ehObjeto(par) ||
          typeof par.expected !== "string" ||
          !par.expected ||
          typeof par.obtained !== "string" ||
          !par.obtained
        ) {
          problemas.push(
            `${ondePar}: precisa de expected e obtained (caminhos PNG)`,
          );
          return;
        }
        for (const chave of Object.keys(par)) {
          if (
            ![
              "expected",
              "obtained",
              "route",
              "breakpoint",
              "section",
              "label",
            ].includes(chave)
          )
            problemas.push(`${ondePar}: chave desconhecida "${chave}"`);
        }
        for (const field of [
          "route",
          "breakpoint",
          "section",
          "label",
        ] as const) {
          if (par[field] !== undefined && typeof par[field] !== "string")
            problemas.push(`${ondePar}: ${field} precisa ser string`);
        }
      });
    }
  }
}

const ACOES_ESTADO = new Set([
  "click",
  "hover",
  "focus",
  "fill",
  "select",
  "press",
  "scroll",
  "waitFor",
  "wait",
]);

const ehObjeto = isJsonObject;

function validarMapaStrings(
  value: unknown,
  onde: string,
  problemas: string[],
): void {
  if (value === undefined) return;
  if (
    !ehObjeto(value) ||
    Object.values(value).some((v) => typeof v !== "string")
  )
    problemas.push(`${onde}: precisa ser objeto de strings`);
}

function validarEixos(
  value: unknown,
  onde: string,
  field: "themes" | "locales",
  problemas: string[],
): void {
  if (value === undefined) return;
  if (!Array.isArray(value)) {
    problemas.push(`${onde}: capture.${field} precisa ser lista`);
    return;
  }
  const nomes = new Set<string>();
  value.forEach((item, i) => {
    const ondeItem = `${onde}: capture.${field}[${i}]`;
    if (typeof item === "string") {
      if (!item) problemas.push(`${ondeItem}: name vazio`);
      else if (nomes.has(item))
        problemas.push(`${ondeItem}: "${item}" duplicado`);
      else nomes.add(item);
      return;
    }
    if (!ehObjeto(item) || typeof item.name !== "string" || !item.name) {
      problemas.push(`${ondeItem}: precisa ser string ou objeto com name`);
      return;
    }
    if (nomes.has(item.name))
      problemas.push(`${ondeItem}: "${item.name}" duplicado`);
    nomes.add(item.name);
    const permitidas =
      field === "themes"
        ? new Set([
            "name",
            "colorScheme",
            "attributes",
            "classes",
            "storage",
            "query",
          ])
        : new Set(["name", "query", "storage", "attributes"]);
    for (const chave of Object.keys(item)) {
      if (!permitidas.has(chave))
        problemas.push(`${ondeItem}: chave desconhecida "${chave}"`);
    }
    if (
      item.colorScheme !== undefined &&
      item.colorScheme !== "light" &&
      item.colorScheme !== "dark"
    )
      problemas.push(`${ondeItem}: colorScheme precisa ser "light" ou "dark"`);
    validarMapaStrings(item.attributes, `${ondeItem}.attributes`, problemas);
    validarMapaStrings(item.storage, `${ondeItem}.storage`, problemas);
    validarMapaStrings(item.query, `${ondeItem}.query`, problemas);
    if (item.classes !== undefined) {
      if (!ehObjeto(item.classes))
        problemas.push(`${ondeItem}.classes: precisa ser objeto {add, remove}`);
      else {
        validarStrings(item.classes.add, ondeItem, "classes.add", problemas);
        validarStrings(
          item.classes.remove,
          ondeItem,
          "classes.remove",
          problemas,
        );
      }
    }
  });
}

function validarNumeroPositivo(
  value: unknown,
  onde: string,
  problemas: string[],
  inteiro = false,
): void {
  if (value === undefined) return;
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value <= 0 ||
    (inteiro && !Number.isInteger(value))
  )
    problemas.push(
      `${onde}: precisa ser número ${inteiro ? "inteiro " : ""}positivo`,
    );
}

/** Valida o bloco capture (topo ou site), acumulando problemas. */
function validarCapture(
  value: unknown,
  onde: string,
  problemas: string[],
): void {
  if (value === undefined) return;
  if (!ehObjeto(value)) {
    problemas.push(`${onde}: capture precisa ser objeto`);
    return;
  }
  const permitidas = new Set([
    "routes",
    "themes",
    "locales",
    "states",
    "maxScreens",
    "stability",
    "animation",
    "animationSampleMs",
    "determinism",
    "resources",
    "inventory",
    "outputFigma",
    "devReload",
    "interactionGraph",
  ]);
  for (const chave of Object.keys(value)) {
    if (!permitidas.has(chave))
      problemas.push(`${onde}: capture chave desconhecida "${chave}"`);
  }
  if (value.routes !== undefined) {
    if (!ehObjeto(value.routes)) {
      problemas.push(`${onde}: capture.routes precisa ser objeto`);
    } else {
      const r = value.routes;
      for (const chave of Object.keys(r)) {
        if (
          ![
            "discover",
            "maxRoutes",
            "maxDepth",
            "exclude",
            "sitemap",
            "renderedCrawl",
          ].includes(chave)
        )
          problemas.push(
            `${onde}: capture.routes chave desconhecida "${chave}"`,
          );
      }
      if (r.discover !== undefined && typeof r.discover !== "boolean")
        problemas.push(`${onde}: capture.routes.discover precisa ser boolean`);
      for (const field of ["sitemap", "renderedCrawl"] as const)
        if (r[field] !== undefined && typeof r[field] !== "boolean")
          problemas.push(
            `${onde}: capture.routes.${field} precisa ser boolean`,
          );
      validarNumeroPositivo(
        r.maxRoutes,
        `${onde}: capture.routes.maxRoutes`,
        problemas,
        true,
      );
      validarNumeroPositivo(
        r.maxDepth,
        `${onde}: capture.routes.maxDepth`,
        problemas,
        true,
      );
      validarStrings(r.exclude, onde, "capture.routes.exclude", problemas);
    }
  }
  validarEixos(value.themes, onde, "themes", problemas);
  validarEixos(value.locales, onde, "locales", problemas);
  validarNumeroPositivo(
    value.maxScreens,
    `${onde}: capture.maxScreens`,
    problemas,
    true,
  );
  if (value.states !== undefined) {
    if (!Array.isArray(value.states)) {
      problemas.push(`${onde}: capture.states precisa ser lista`);
    } else {
      const nomes = new Set<string>();
      value.states.forEach((state, i) => {
        const ondeEstado = `${onde}: capture.states[${i}]`;
        if (!ehObjeto(state) || typeof state.name !== "string" || !state.name) {
          problemas.push(`${ondeEstado}: precisa de name`);
          return;
        }
        if (nomes.has(state.name))
          problemas.push(`${ondeEstado}: state "${state.name}" duplicado`);
        nomes.add(state.name);
        for (const chave of Object.keys(state)) {
          if (
            ![
              "name",
              "routes",
              "breakpoints",
              "themes",
              "locales",
              "actions",
            ].includes(chave)
          )
            problemas.push(`${ondeEstado}: chave desconhecida "${chave}"`);
        }
        validarRotas(state.routes, ondeEstado, problemas);
        for (const eixo of ["breakpoints", "themes", "locales"] as const)
          validarStrings(state[eixo], ondeEstado, eixo, problemas);
        if (!Array.isArray(state.actions) || state.actions.length === 0) {
          problemas.push(`${ondeEstado}: actions precisa ser lista não vazia`);
          return;
        }
        state.actions.forEach((acao, j) => {
          const ondeAcao = `${ondeEstado}.actions[${j}]`;
          if (
            !ehObjeto(acao) ||
            typeof acao.type !== "string" ||
            !ACOES_ESTADO.has(acao.type)
          ) {
            problemas.push(
              `${ondeAcao}: type precisa ser um de ${[...ACOES_ESTADO].join(", ")}`,
            );
            return;
          }
          for (const chave of Object.keys(acao)) {
            if (!["type", "selector", "value", "ms"].includes(chave))
              problemas.push(`${ondeAcao}: chave desconhecida "${chave}"`);
          }
          const precisaSeletor = !["wait", "press", "scroll"].includes(
            acao.type,
          );
          if (
            precisaSeletor &&
            (typeof acao.selector !== "string" || !acao.selector)
          )
            problemas.push(
              `${ondeAcao}: ação ${acao.type} exige selector estável`,
            );
          if (acao.selector !== undefined && typeof acao.selector !== "string")
            problemas.push(`${ondeAcao}: selector precisa ser string`);
          if (
            (acao.type === "fill" ||
              acao.type === "select" ||
              acao.type === "press") &&
            typeof acao.value !== "string"
          )
            problemas.push(`${ondeAcao}: ação ${acao.type} exige value`);
          if (acao.type === "wait")
            validarNumeroPositivo(acao.ms, `${ondeAcao}.ms`, problemas);
        });
      });
    }
  }
  if (value.stability !== undefined) {
    if (!ehObjeto(value.stability)) {
      problemas.push(`${onde}: capture.stability precisa ser objeto`);
    } else {
      const s = value.stability;
      for (const chave of Object.keys(s)) {
        if (!["windowMs", "timeoutMs", "tolerancePx", "strict"].includes(chave))
          problemas.push(
            `${onde}: capture.stability chave desconhecida "${chave}"`,
          );
      }
      validarNumeroPositivo(
        s.windowMs,
        `${onde}: capture.stability.windowMs`,
        problemas,
      );
      validarNumeroPositivo(
        s.timeoutMs,
        `${onde}: capture.stability.timeoutMs`,
        problemas,
      );
      validarNumeroPositivo(
        s.tolerancePx,
        `${onde}: capture.stability.tolerancePx`,
        problemas,
      );
      if (s.strict !== undefined && typeof s.strict !== "boolean")
        problemas.push(`${onde}: capture.stability.strict precisa ser boolean`);
    }
  }
  if (
    value.animation !== undefined &&
    !["freeze", "sample", "end", "live"].includes(value.animation as string)
  )
    problemas.push(
      `${onde}: capture.animation precisa ser "freeze", "sample", "end" ou "live"`,
    );
  if (value.resources !== undefined) {
    if (!ehObjeto(value.resources)) {
      problemas.push(`${onde}: capture.resources precisa ser objeto`);
    } else {
      for (const chave of Object.keys(value.resources)) {
        if (chave !== "strict")
          problemas.push(
            `${onde}: capture.resources chave desconhecida "${chave}"`,
          );
      }
      if (
        value.resources.strict !== undefined &&
        typeof value.resources.strict !== "boolean"
      )
        problemas.push(`${onde}: capture.resources.strict precisa ser boolean`);
    }
  }
  for (const field of [
    "inventory",
    "outputFigma",
    "devReload",
    "interactionGraph",
  ] as const)
    if (value[field] !== undefined && typeof value[field] !== "boolean")
      problemas.push(`${onde}: capture.${field} precisa ser boolean`);
  validarNumeroPositivo(
    value.animationSampleMs,
    `${onde}: capture.animationSampleMs`,
    problemas,
  );
  if (value.determinism !== undefined && value.determinism !== false) {
    if (!ehObjeto(value.determinism)) {
      problemas.push(
        `${onde}: capture.determinism precisa ser objeto ou false`,
      );
    } else {
      const d = value.determinism;
      for (const chave of Object.keys(d)) {
        if (
          ![
            "now",
            "locale",
            "timezone",
            "seed",
            "reducedMotion",
            "repeat",
          ].includes(chave)
        )
          problemas.push(
            `${onde}: capture.determinism chave desconhecida "${chave}"`,
          );
      }
      for (const field of ["now", "locale", "timezone"] as const) {
        if (
          d[field] !== undefined &&
          d[field] !== null &&
          typeof d[field] !== "string"
        )
          problemas.push(
            `${onde}: capture.determinism.${field} precisa ser string ou null`,
          );
      }
      if (typeof d.now === "string" && Number.isNaN(Date.parse(d.now)))
        problemas.push(
          `${onde}: capture.determinism.now não é data válida: "${d.now}"`,
        );
      if (d.seed !== undefined && d.seed !== null && typeof d.seed !== "number")
        problemas.push(
          `${onde}: capture.determinism.seed precisa ser número ou null`,
        );
      if (d.reducedMotion !== undefined && typeof d.reducedMotion !== "boolean")
        problemas.push(
          `${onde}: capture.determinism.reducedMotion precisa ser boolean`,
        );
      if (d.repeat !== undefined && typeof d.repeat !== "boolean")
        problemas.push(
          `${onde}: capture.determinism.repeat precisa ser boolean`,
        );
    }
  }
}

function validarRotas(value: unknown, onde: string, problemas: string[]): void {
  if (value === undefined) return;
  if (!Array.isArray(value) || value.some((r) => typeof r !== "string")) {
    problemas.push(`${onde}: routes precisa ser lista de strings`);
    return;
  }
  for (const route of value as string[]) {
    if (!route.startsWith("/"))
      problemas.push(`${onde}: route "${route}" precisa começar com /`);
  }
}

function validarBreakpoints(
  value: unknown,
  onde: string,
  problemas: string[],
): void {
  if (value === undefined) return;
  if (!Array.isArray(value) || value.length === 0) {
    problemas.push(`${onde}: breakpoints precisa ser lista não vazia`);
    return;
  }
  value.forEach((bp, i) => {
    const b = bp as Partial<Breakpoint> | null;
    if (
      !b ||
      typeof b.name !== "string" ||
      !Number.isFinite(b.width) ||
      !Number.isFinite(b.height) ||
      (b.width ?? 0) <= 0 ||
      (b.height ?? 0) <= 0
    ) {
      problemas.push(
        `${onde}: breakpoints[${i}] precisa de name, width e height positivos`,
      );
    }
  });
}

function validarStrings(
  value: unknown,
  onde: string,
  field: string,
  problemas: string[],
): void {
  if (value === undefined) return;
  if (!Array.isArray(value) || value.some((v) => typeof v !== "string"))
    problemas.push(`${onde}: ${field} precisa ser lista de strings`);
}

/** Valida um objeto qualquer como BriefingConfig. Lança BriefingError. */
export function validateConfig(
  data: unknown,
  origin = "briefingjs.json",
): BriefingConfig {
  const problemas: string[] = [];
  if (!isJsonObject(data)) {
    throw new BriefingError(
      "CONFIG_INVALID",
      `${origin}: precisa ser um objeto JSON`,
    );
  }
  const config = data;
  for (const chave of Object.keys(config)) {
    if (!CHAVES_TOPO.has(chave))
      problemas.push(`${origin}: chave desconhecida "${chave}"`);
  }
  if (config.version !== undefined && config.version !== 1)
    problemas.push(
      `${origin}: version ${String(config.version)} não suportada (expected 1)`,
    );
  if (config.output !== undefined && typeof config.output !== "string")
    problemas.push(`${origin}: output precisa ser string`);
  if (config.builder !== undefined && !isBuilderId(config.builder))
    problemas.push(
      `${origin}: builder "${String(config.builder)}" desconhecido ` +
        "(nitro, vite, next, nuxt, astro, sveltekit, angular, remix, solid, qwik, vinext, html)",
    );
  validarRotas(config.routes, origin, problemas);
  validarBreakpoints(config.breakpoints, origin, problemas);
  validarStrings(config.themes, origin, "themes", problemas);
  validarStrings(config.locales, origin, "locales", problemas);
  validarCapture(config.capture, origin, problemas);
  validarAssetsEScreenshot(config, origin, problemas);

  if (!Array.isArray(config.sites) || config.sites.length === 0) {
    problemas.push(`${origin}: sites precisa ser lista com pelo menos um site`);
  } else {
    config.sites.forEach((siteBruto, i) => {
      const onde = `${origin}: sites[${i}]`;
      if (!isJsonObject(siteBruto)) {
        problemas.push(`${onde} precisa ser objeto`);
        return;
      }
      const site = siteBruto;
      for (const chave of Object.keys(site)) {
        if (!CHAVES_SITE.has(chave))
          problemas.push(`${onde}: chave desconhecida "${chave}"`);
      }
      if (typeof site.root !== "string" || site.root === "")
        problemas.push(
          `${onde}: root é obrigatório (folder do site, "." pra root)`,
        );
      if (site.name !== undefined && typeof site.name !== "string")
        problemas.push(`${onde}: name precisa ser string`);
      if (site.builder !== undefined && !isBuilderId(site.builder))
        problemas.push(
          `${onde}: builder "${String(site.builder)}" desconhecido`,
        );
      for (const field of [
        "buildCommand",
        "startCommand",
        "outputDir",
      ] as const) {
        if (site[field] !== undefined && typeof site[field] !== "string")
          problemas.push(`${onde}: ${field} precisa ser string`);
      }
      validarRotas(site.routes, onde, problemas);
      validarBreakpoints(site.breakpoints, onde, problemas);
      validarStrings(site.themes, onde, "themes", problemas);
      validarStrings(site.locales, onde, "locales", problemas);
      validarCapture(site.capture, onde, problemas);
      validarAssetsEScreenshot(site, onde, problemas);
    });
  }
  if (problemas.length > 0) {
    throw new BriefingError(
      "CONFIG_INVALID",
      `config inválida:\n  - ${problemas.join("\n  - ")}`,
      { hint: "corrija o briefingjs.json ou apague pra redescobrir" },
    );
  }
  return data as DetectRawObject & BriefingConfig;
}

/** Lê e valida o briefingjs.json se existir; null se não existir. */
export function loadConfig(root: string): BriefingConfig | null {
  const path = join(resolve(root), CONFIG_FILE);
  if (!existsSync(path)) return null;
  let data: unknown;
  try {
    data = JSON.parse(readFileSync(path, "utf8"));
  } catch (erro) {
    throw new BriefingError(
      "CONFIG_INVALID",
      `${path}: JSON inválido (${erro instanceof Error ? erro.message : String(erro)})`,
    );
  }
  return validateConfig(data, path);
}

export interface LoadOrDiscoverResult {
  config: BriefingConfig;
  /** true quando a config foi descoberta e gravada nesta rodada. */
  created: boolean;
  path: string;
}

/**
 * O coração do §13: com briefingjs.json, lê e respeita; sem ele,
 * descobre sozinho e grava pra próxima rodada (e pra override
 * manual quando a descoberta errar).
 */
export function loadOrDiscoverInfo(
  folder: string,
  options: { write?: boolean } = {},
): LoadOrDiscoverResult {
  const root = resolve(folder);
  const path = join(root, CONFIG_FILE);
  const existing = loadConfig(root);
  if (existing) return { config: existing, created: false, path: path };
  const config = discoverConfig(root);
  if (options.write !== false) {
    writeFileSync(path, `${JSON.stringify(config, null, 2)}\n`);
    ensureOutputIgnored(root, config.output ?? DEFAULT_OUTPUT);
  }
  return { config, created: true, path: path };
}

/**
 * A pasta de saída do briefingjs é gerada, não versionada: ao
 * gravar o briefingjs.json, garante a entrada dela no .gitignore
 * do projeto (cria o arquivo se não existir, não duplica se já
 * estiver lá em qualquer forma equivalente).
 */
export function ensureOutputIgnored(root: string, output: string): void {
  const entry = `${output.replace(/^\/+|\/+$/g, "")}/`;
  const gitignorePath = join(root, ".gitignore");
  const current = existsSync(gitignorePath)
    ? readFileSync(gitignorePath, "utf8")
    : "";
  const covered = current
    .split(/\r?\n/)
    .map((line) => line.trim())
    .some(
      (line) =>
        line === entry ||
        line === `/${entry}` ||
        line === entry.slice(0, -1) ||
        line === `/${entry.slice(0, -1)}`,
    );
  if (covered) return;
  const separator = current === "" || current.endsWith("\n") ? "" : "\n";
  writeFileSync(
    gitignorePath,
    `${current}${separator}\n# saída gerada pelo briefingjs\n${entry}\n`,
  );
}

export function loadOrDiscover(folder: string): BriefingConfig {
  return loadOrDiscoverInfo(folder).config;
}

/**
 * Resolve a config em sites prontos pra build: herança do topo,
 * builder descoberto quando omitido, caminhos absolutos e pasta
 * de saída por site: export/<nome>/ na raiz, nunca dentro da
 * pasta de origem do site.
 */
export function resolveSites(
  folder: string,
  config: BriefingConfig,
): ResolvedSiteWithCapture[] {
  const root = resolve(folder);
  const output = resolve(root, config.output ?? DEFAULT_OUTPUT);
  // `capture` vive fora do contrato mínimo (contracts.ts): a config
  // o carrega e detect resolve; quem só conhece ResolvedSite ignora.
  const configWithCapture = config as BriefingConfig & {
    capture?: CaptureConfigInput;
  };
  return config.sites.map((site) => {
    const siteRoot = resolve(root, site.root);
    const name = site.name ?? siteName(siteRoot);
    const builder = site.builder ?? config.builder ?? detectBuilder(siteRoot);
    const siteComCaptura = site as typeof site & {
      capture?: CaptureConfigInput;
    };
    const capture = resolveCapture(siteRoot, {
      capture: siteComCaptura.capture ?? configWithCapture.capture,
      themes: site.themes ?? config.themes,
      locales: site.locales ?? config.locales,
    });
    return {
      name,
      projectRoot: root,
      root: siteRoot,
      builder,
      routes: site.routes ?? config.routes ?? [],
      breakpoints: site.breakpoints ??
        config.breakpoints ?? [...DEFAULT_BREAKPOINTS],
      // Espelho dos eixos resolvidos (config, atalho ou detecção):
      // quem lê themes/locales vê o que a captura vai fazer.
      themes: capture.themes.map((t) => t.name),
      locales: capture.locales.map((l) => l.name),
      outputDir: config.output ? output : join(output, name),
      capture,
      // Declaração de assets: site ganha do topo; sem declaração,
      // o gate classifica por evidência da coleta (nunca inventa).
      assets: site.assets ?? config.assets ?? [],
      paletteJpg: site.paletteJpg ?? config.paletteJpg ?? false,
      screenshotRenders:
        site.screenshotRenders ?? config.screenshotRenders ?? [],
      ...(site.buildCommand ? { buildCommand: site.buildCommand } : {}),
      ...(site.startCommand ? { startCommand: site.startCommand } : {}),
      ...(site.outputDir ? { artifactDir: site.outputDir } : {}),
    };
  });
}
