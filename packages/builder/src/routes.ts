import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import type { Projeto } from "./types.js";

function arquivos(pasta: string, extensoes: string[], limite = 4000): string[] {
  const achados: string[] = [];
  const andar = (atual: string) => {
    if (achados.length >= limite) return;
    for (const nome of readdirSync(atual)) {
      if (nome === "node_modules" || nome.startsWith(".")) continue;
      const caminho = join(atual, nome);
      if (statSync(caminho).isDirectory()) andar(caminho);
      else if (extensoes.some((e) => nome.endsWith(e))) achados.push(caminho);
    }
  };
  if (existsSync(pasta)) andar(pasta);
  return achados;
}

const dinamica = (rota: string) => rota.includes("[") || rota.includes(":");

export function descobrirRotas(projeto: Projeto, avisos: string[]): string[] {
  const { pasta, framework } = projeto;
  const rotas = new Set<string>(["/"]);

  if (framework === "next") {
    for (const base of ["app", "src/app"]) {
      for (const arquivo of arquivos(join(pasta, base), [
        ".tsx",
        ".jsx",
        ".ts",
        ".js",
      ])) {
        if (!/\/page\.(tsx|jsx|ts|js)$/.test(arquivo)) continue;
        const rota = `/${relative(join(pasta, base), arquivo)
          .replace(/\/?page\.(tsx|jsx|ts|js)$/, "")
          .replace(/\([^)]+\)\/?/g, "")}`;
        if (!dinamica(rota))
          rotas.add(rota === "/" ? "/" : rota.replace(/\/$/, ""));
      }
    }
    for (const base of ["pages", "src/pages"]) {
      for (const arquivo of arquivos(join(pasta, base), [".tsx", ".jsx"])) {
        const rel = relative(join(pasta, base), arquivo).replace(
          /\.(tsx|jsx)$/,
          "",
        );
        if (rel.startsWith("api/") || rel.startsWith("_")) continue;
        const rota = rel === "index" ? "/" : `/${rel.replace(/\/index$/, "")}`;
        if (!dinamica(rota)) rotas.add(rota);
      }
    }
  } else if (framework === "astro") {
    for (const arquivo of arquivos(join(pasta, "src/pages"), [
      ".astro",
      ".md",
      ".mdx",
    ])) {
      const rel = relative(join(pasta, "src/pages"), arquivo).replace(
        /\.(astro|md|mdx)$/,
        "",
      );
      const rota = rel === "index" ? "/" : `/${rel.replace(/\/index$/, "")}`;
      if (!dinamica(rota)) rotas.add(rota);
    }
  } else if (framework === "vite") {
    // React Router e afins: path="/..." ou path: "..." no código-fonte.
    for (const arquivo of arquivos(join(pasta, "src"), [
      ".tsx",
      ".jsx",
      ".ts",
      ".js",
    ])) {
      const fonte = readFileSync(arquivo, "utf8");
      for (const m of fonte.matchAll(
        /\bpath\s*[:=]\s*["'`](\/[^"'`]*)["'`]/g,
      )) {
        const rota = m[1];
        if (rota && !dinamica(rota)) rotas.add(rota);
      }
    }
  } else {
    for (const arquivo of arquivos(pasta, [".html"])) {
      const rel = relative(pasta, arquivo);
      if (rel === "index.html") continue;
      rotas.add(`/${rel}`);
    }
  }

  const lista = [...rotas].sort();
  if (lista.length === 1) {
    avisos.push(
      "nenhuma rota além de / descoberta; use --rotas pra passar mais",
    );
  }
  return lista;
}
