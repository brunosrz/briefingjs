// Identidade do projeto capturado: o que ele é (framework,
// gerenciador, script de dev) e quais rotas ele expõe. Tudo é
// deduzido do que já existe na pasta — package.json, lockfile e
// convenção de arquivos de cada framework — sem configuração nova.

import type { Dirent } from "node:fs";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join, relative, sep } from "node:path";
import type { ProjectInfo } from "./model.js";

export interface PackageJson {
  name?: string;
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

// package.json ausente, ilegível ou que não seja um objeto vira
// null: projeto HTML puro não tem manifesto e isso não é erro.
export function readPackageJson(folder: string): PackageJson | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(join(folder, "package.json"), "utf8"));
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return null;
  }
  return parsed as PackageJson;
}

// O lockfile presente diz qual gerenciador o projeto usa; a ordem
// é a prioridade quando mais de um lockfile convive na pasta.
const LOCKFILES: [file: string, manager: ProjectInfo["packageManager"]][] = [
  ["bun.lock", "bun"],
  ["bun.lockb", "bun"],
  ["pnpm-lock.yaml", "pnpm"],
  ["yarn.lock", "yarn"],
  ["package-lock.json", "npm"],
];

function detectManager(folder: string): ProjectInfo["packageManager"] {
  for (const [file, manager] of LOCKFILES) {
    if (existsSync(join(folder, file))) return manager;
  }
  return null;
}

export function detectProject(folder: string): ProjectInfo {
  const pkg = readPackageJson(folder);
  const dependencies = { ...pkg?.dependencies, ...pkg?.devDependencies };

  // A dependência declared manda; vite.config solto só conta
  // quando há package.json (senão é HTML puro com um arquivo a mais).
  let framework: ProjectInfo["framework"] = "html";
  if (dependencies.next) framework = "next";
  else if (dependencies.astro) framework = "astro";
  else if (dependencies.vite) framework = "vite";
  else if (
    pkg &&
    ["vite.config.ts", "vite.config.js"].some((file) =>
      existsSync(join(folder, file)),
    )
  ) {
    framework = "vite";
  }

  const scripts = pkg?.scripts ?? {};
  return {
    folder: folder,
    name: typeof pkg?.name === "string" ? pkg.name : basename(folder),
    framework,
    packageManager: detectManager(folder),
    devScript: scripts.dev ? "dev" : scripts.start ? "start" : null,
  };
}

// Varredura recursiva com teto: projeto gigante não pode travar a
// descoberta. Dependência instalada e pasta oculta nunca são rota.
const FILE_LIMIT = 4000;

function collectFiles(root: string, extensions: string[]): string[] {
  const found: string[] = [];
  const walk = (current: string): void => {
    if (found.length >= FILE_LIMIT) return;
    let entries: Dirent<string>[];
    try {
      entries = readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (found.length >= FILE_LIMIT) return;
      if (entry.name === "node_modules" || entry.name.startsWith(".")) {
        continue;
      }
      const path = join(current, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (extensions.some((ext) => entry.name.endsWith(ext))) {
        found.push(path);
      }
    }
  };
  walk(root);
  return found;
}

// Caminho relativo já no formato de rota: separador de URL e sem
// a extensão do arquivo que a define.
function relativeRoute(root: string, file: string): string {
  return relative(root, file).split(sep).join("/");
}

function stripExtension(path: string): string {
  return path.replace(/\.[^/.]+$/, "");
}

// Rota dinâmica ([id], :id) não tem URL concreta pra capturar.
function isDynamic(route: string): boolean {
  return route.includes("[") || route.includes(":");
}

// "index" é a raiz da pasta; qualquer outro nome vira segmento.
function routeFromPagePath(pagePath: string): string {
  const trimmed = pagePath.replace(/\/index$/, "");
  return trimmed === "" || trimmed === "index" ? "/" : `/${trimmed}`;
}

function nextRoutes(folder: string, routes: Set<string>): void {
  // App Router: cada page.* é uma rota; grupo (marketing) organiza
  // sem entrar na URL.
  for (const base of ["app", "src/app"]) {
    const root = join(folder, base);
    for (const file of collectFiles(root, [".tsx", ".jsx", ".ts", ".js"])) {
      const rel = relativeRoute(root, file);
      if (!/(^|\/)page\.(tsx|jsx|ts|js)$/.test(rel)) continue;
      const segments = rel
        .replace(/\/?page\.(tsx|jsx|ts|js)$/, "")
        .split("/")
        .filter((segment) => segment !== "" && !/^\(.*\)$/.test(segment));
      const route = segments.length === 0 ? "/" : `/${segments.join("/")}`;
      if (!isDynamic(route)) routes.add(route);
    }
  }
  // Pages Router: o caminho do arquivo é a rota, menos API e os
  // arquivos internos do Next (_app, _document...).
  for (const base of ["pages", "src/pages"]) {
    const root = join(folder, base);
    for (const file of collectFiles(root, [".tsx", ".jsx"])) {
      const rel = stripExtension(relativeRoute(root, file));
      if (rel.startsWith("api/") || rel.startsWith("_")) continue;
      const route = routeFromPagePath(rel);
      if (!isDynamic(route)) routes.add(route);
    }
  }
}

function astroRoutes(folder: string, routes: Set<string>): void {
  const root = join(folder, "src/pages");
  for (const file of collectFiles(root, [".astro", ".md", ".mdx"])) {
    const route = routeFromPagePath(stripExtension(relativeRoute(root, file)));
    if (!isDynamic(route)) routes.add(route);
  }
}

function viteRoutes(folder: string, routes: Set<string>): void {
  // SPA não tem convenção de arquivo: a rota mora na declaração do
  // roteador, como path="/..." ou path: "..." no código-fonte.
  const declaration = /\bpath\s*[:=]\s*["'`](\/[^"'`]*)["'`]/g;
  for (const file of collectFiles(join(folder, "src"), [
    ".tsx",
    ".jsx",
    ".ts",
    ".js",
  ])) {
    let source: string;
    try {
      source = readFileSync(file, "utf8");
    } catch {
      continue;
    }
    for (const match of source.matchAll(declaration)) {
      const route = match[1];
      if (route && !isDynamic(route)) routes.add(route);
    }
  }
}

function htmlRoutes(folder: string, routes: Set<string>): void {
  // HTML puro: cada arquivo .html é uma página; o index da raiz já
  // é a rota "/" com que a descoberta sempre começa.
  for (const file of collectFiles(folder, [".html"])) {
    const rel = relativeRoute(folder, file);
    if (rel !== "index.html") routes.add(`/${rel}`);
  }
}

export function discoverRoutes(
  project: ProjectInfo,
  warnings: string[],
): string[] {
  const routes = new Set<string>(["/"]);
  switch (project.framework) {
    case "next":
      nextRoutes(project.folder, routes);
      break;
    case "astro":
      astroRoutes(project.folder, routes);
      break;
    case "vite":
      viteRoutes(project.folder, routes);
      break;
    case "html":
      htmlRoutes(project.folder, routes);
      break;
  }
  const sorted = [...routes].sort();
  if (sorted.length === 1) {
    warnings.push(
      "nenhuma route além de / descoberta; use --routes pra passar mais",
    );
  }
  return sorted;
}
