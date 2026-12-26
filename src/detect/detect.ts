// Descoberta do motor e do briefingjs.json.
//
// Primeira rodada sozinha, depois config (issue #4 §13): sem
// briefingjs.json, descobre builder/sites e grava o arquivo; com
// arquivo, lê e respeita o override manual — descoberta nunca
// sobrescreve o que o usuário escreveu. Config inválida falha com
// erro legível listando todos os problemas, não stack trace.

import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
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

export const CONFIG_FILE = "briefingjs.json";
export const DEFAULT_OUTPUT = "briefing";

export interface PackageJson {
  name?: string;
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  workspaces?: string[] | { packages?: string[] };
}

export function readPackageJson(root: string): PackageJson | null {
  const caminho = join(root, "package.json");
  if (!existsSync(caminho)) return null;
  try {
    return JSON.parse(readFileSync(caminho, "utf8")) as PackageJson;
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
    const nome = `${base}.${ext}`;
    if (existsSync(join(root, nome))) return nome;
  }
  return null;
}

export interface Detection {
  builder: BuilderId;
  /** Evidências encontradas, pra doctor/init explicarem a escolha. */
  evidence: string[];
}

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
    return { builder, evidence };
  };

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
    if (/from\s+["']nitro(\/vite)?["']/.test(conteudo) || /\bnitro\s*\(/.test(conteudo))
      return achou("nitro", `${vite} com nitro() (Vite+Nitro)`);
    return achou("vite", vite);
  }
  if (deps.nitro && deps.vite)
    return achou("nitro", "dependências nitro + vite");
  if (deps.vite) return achou("vite", "dependência vite no package.json");
  if (svelte) return achou("vite", `${svelte} sem @sveltejs/kit (Svelte+Vite)`);
  if (existsSync(join(root, "index.html")))
    return achou("html", "index.html sem builder (HTML/CSS/JS vanilla)");
  return { builder: "unknown", evidence };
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
export function discoverSites(root: string): SiteConfig[] {
  const raiz = resolve(root);
  const daRaiz = detectSite(raiz);
  if (daRaiz.builder !== "unknown") {
    return [{ name: nomeDoSite(raiz), root: ".", builder: daRaiz.builder }];
  }
  const candidatos: string[] = [];
  const varrer = (pasta: string, prefixo: string): void => {
    let entradas: string[];
    try {
      entradas = readdirSync(pasta).sort();
    } catch {
      return;
    }
    for (const entrada of entradas) {
      if (entrada.startsWith(".") || PASTAS_IGNORADAS.has(entrada)) continue;
      candidatos.push(prefixo ? `${prefixo}/${entrada}` : entrada);
    }
  };
  varrer(raiz, "");
  for (const grupo of ["apps", "packages", "sites"]) {
    if (existsSync(join(raiz, grupo))) varrer(join(raiz, grupo), grupo);
  }
  const sites: SiteConfig[] = [];
  for (const relativo of candidatos) {
    const absoluto = join(raiz, relativo);
    const deteccao = detectSite(absoluto);
    if (deteccao.builder === "unknown") continue;
    // Filho que só contém outros sites (apps/) não é site ele mesmo
    // a menos que tenha config própria — detectSite já decidiu.
    sites.push({
      name: nomeDoSite(absoluto),
      root: relativo,
      builder: deteccao.builder,
    });
  }
  // Nome duplicado em monorepo: desambigua com a pasta pai.
  const vistos = new Map<string, number>();
  for (const site of sites) {
    const nome = site.name ?? "site";
    const total = (vistos.get(nome) ?? 0) + 1;
    vistos.set(nome, total);
    if (total > 1) site.name = `${nome}-${total}`;
  }
  return sites;
}

function nomeDoSite(root: string): string {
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
        hint: "rode na raiz do projeto ou crie briefingjs.json na mão apontando sites[].root e sites[].builder",
      },
    );
  }
  return { version: 1, output: DEFAULT_OUTPUT, sites };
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
]);

function validarRotas(valor: unknown, onde: string, problemas: string[]): void {
  if (valor === undefined) return;
  if (!Array.isArray(valor) || valor.some((r) => typeof r !== "string")) {
    problemas.push(`${onde}: routes precisa ser lista de strings`);
    return;
  }
  for (const rota of valor as string[]) {
    if (!rota.startsWith("/"))
      problemas.push(`${onde}: rota "${rota}" precisa começar com /`);
  }
}

function validarBreakpoints(
  valor: unknown,
  onde: string,
  problemas: string[],
): void {
  if (valor === undefined) return;
  if (!Array.isArray(valor) || valor.length === 0) {
    problemas.push(`${onde}: breakpoints precisa ser lista não vazia`);
    return;
  }
  valor.forEach((bp, i) => {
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
  valor: unknown,
  onde: string,
  campo: string,
  problemas: string[],
): void {
  if (valor === undefined) return;
  if (!Array.isArray(valor) || valor.some((v) => typeof v !== "string"))
    problemas.push(`${onde}: ${campo} precisa ser lista de strings`);
}

/** Valida um objeto qualquer como BriefingConfig. Lança BriefingError. */
export function validateConfig(dados: unknown, origem = "briefingjs.json"): BriefingConfig {
  const problemas: string[] = [];
  if (!dados || typeof dados !== "object" || Array.isArray(dados)) {
    throw new BriefingError("CONFIG_INVALID", `${origem}: precisa ser um objeto JSON`);
  }
  const config = dados as Record<string, unknown>;
  for (const chave of Object.keys(config)) {
    if (!CHAVES_TOPO.has(chave))
      problemas.push(`${origem}: chave desconhecida "${chave}"`);
  }
  if (config.version !== undefined && config.version !== 1)
    problemas.push(`${origem}: version ${String(config.version)} não suportada (esperado 1)`);
  if (config.output !== undefined && typeof config.output !== "string")
    problemas.push(`${origem}: output precisa ser string`);
  if (config.builder !== undefined && !isBuilderId(config.builder))
    problemas.push(
      `${origem}: builder "${String(config.builder)}" desconhecido ` +
        "(nitro, vite, next, nuxt, astro, sveltekit, angular, html)",
    );
  validarRotas(config.routes, origem, problemas);
  validarBreakpoints(config.breakpoints, origem, problemas);
  validarStrings(config.themes, origem, "themes", problemas);
  validarStrings(config.locales, origem, "locales", problemas);

  if (!Array.isArray(config.sites) || config.sites.length === 0) {
    problemas.push(`${origem}: sites precisa ser lista com pelo menos um site`);
  } else {
    config.sites.forEach((siteBruto, i) => {
      const onde = `${origem}: sites[${i}]`;
      if (!siteBruto || typeof siteBruto !== "object") {
        problemas.push(`${onde} precisa ser objeto`);
        return;
      }
      const site = siteBruto as Record<string, unknown>;
      for (const chave of Object.keys(site)) {
        if (!CHAVES_SITE.has(chave))
          problemas.push(`${onde}: chave desconhecida "${chave}"`);
      }
      if (typeof site.root !== "string" || site.root === "")
        problemas.push(`${onde}: root é obrigatório (pasta do site, "." pra raiz)`);
      if (site.name !== undefined && typeof site.name !== "string")
        problemas.push(`${onde}: name precisa ser string`);
      if (site.builder !== undefined && !isBuilderId(site.builder))
        problemas.push(`${onde}: builder "${String(site.builder)}" desconhecido`);
      for (const campo of ["buildCommand", "startCommand", "outputDir"] as const) {
        if (site[campo] !== undefined && typeof site[campo] !== "string")
          problemas.push(`${onde}: ${campo} precisa ser string`);
      }
      validarRotas(site.routes, onde, problemas);
      validarBreakpoints(site.breakpoints, onde, problemas);
      validarStrings(site.themes, onde, "themes", problemas);
      validarStrings(site.locales, onde, "locales", problemas);
    });
  }
  if (problemas.length > 0) {
    throw new BriefingError(
      "CONFIG_INVALID",
      `config inválida:\n  - ${problemas.join("\n  - ")}`,
      { hint: "corrija o briefingjs.json ou apague pra redescobrir" },
    );
  }
  return dados as BriefingConfig;
}

/** Lê e valida o briefingjs.json se existir; null se não existir. */
export function loadConfig(root: string): BriefingConfig | null {
  const caminho = join(resolve(root), CONFIG_FILE);
  if (!existsSync(caminho)) return null;
  let dados: unknown;
  try {
    dados = JSON.parse(readFileSync(caminho, "utf8"));
  } catch (erro) {
    throw new BriefingError(
      "CONFIG_INVALID",
      `${caminho}: JSON inválido (${erro instanceof Error ? erro.message : String(erro)})`,
    );
  }
  return validateConfig(dados, caminho);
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
  root: string,
  options: { write?: boolean } = {},
): LoadOrDiscoverResult {
  const raiz = resolve(root);
  const caminho = join(raiz, CONFIG_FILE);
  const existente = loadConfig(raiz);
  if (existente) return { config: existente, created: false, path: caminho };
  const config = discoverConfig(raiz);
  if (options.write !== false) {
    writeFileSync(caminho, `${JSON.stringify(config, null, 2)}\n`);
  }
  return { config, created: true, path: caminho };
}

export function loadOrDiscover(root: string): BriefingConfig {
  return loadOrDiscoverInfo(root).config;
}

/**
 * Resolve a config em sites prontos pra build: herança do topo,
 * builder descoberto quando omitido, caminhos absolutos e pasta
 * de saída por site (output/ direto se um site só, output/<nome>/
 * em monorepo).
 */
export function resolveSites(root: string, config: BriefingConfig): ResolvedSite[] {
  const raiz = resolve(root);
  const output = resolve(raiz, config.output ?? DEFAULT_OUTPUT);
  return config.sites.map((site) => {
    const siteRoot = resolve(raiz, site.root);
    const name = site.name ?? nomeDoSite(siteRoot);
    const builder = site.builder ?? config.builder ?? detectBuilder(siteRoot);
    return {
      name,
      projectRoot: raiz,
      root: siteRoot,
      builder,
      routes: site.routes ?? config.routes ?? [],
      breakpoints: site.breakpoints ?? config.breakpoints ?? [...DEFAULT_BREAKPOINTS],
      themes: site.themes ?? config.themes ?? [],
      locales: site.locales ?? config.locales ?? [],
      outputDir: config.sites.length > 1 ? join(output, name) : output,
      ...(site.buildCommand ? { buildCommand: site.buildCommand } : {}),
      ...(site.startCommand ? { startCommand: site.startCommand } : {}),
      ...(site.outputDir ? { artifactDir: site.outputDir } : {}),
    };
  });
}
