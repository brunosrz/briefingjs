import { existsSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import type { Projeto } from "./types.js";

interface PackageJson {
  name?: string;
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

export function lerPackageJson(pasta: string): PackageJson | null {
  const caminho = join(pasta, "package.json");
  if (!existsSync(caminho)) return null;
  try {
    return JSON.parse(readFileSync(caminho, "utf8")) as PackageJson;
  } catch {
    return null;
  }
}

function gerenciador(pasta: string): Projeto["gerenciador"] {
  if (
    existsSync(join(pasta, "bun.lock")) ||
    existsSync(join(pasta, "bun.lockb"))
  )
    return "bun";
  if (existsSync(join(pasta, "pnpm-lock.yaml"))) return "pnpm";
  if (existsSync(join(pasta, "yarn.lock"))) return "yarn";
  if (existsSync(join(pasta, "package-lock.json"))) return "npm";
  return null;
}

export function detectarProjeto(pasta: string): Projeto {
  const pkg = lerPackageJson(pasta);
  const deps = { ...pkg?.dependencies, ...pkg?.devDependencies };
  let framework: Projeto["framework"] = "html";
  if (deps.next) framework = "next";
  else if (deps.astro) framework = "astro";
  else if (deps.vite) framework = "vite";
  else if (
    pkg &&
    (existsSync(join(pasta, "vite.config.ts")) ||
      existsSync(join(pasta, "vite.config.js")))
  )
    framework = "vite";

  const scripts = pkg?.scripts ?? {};
  const scriptDev = scripts.dev ? "dev" : scripts.start ? "start" : null;

  return {
    pasta,
    nome: pkg?.name ?? basename(pasta),
    framework,
    gerenciador: gerenciador(pasta),
    scriptDev,
  };
}
