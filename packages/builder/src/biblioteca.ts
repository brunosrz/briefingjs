// Reconhecimento de biblioteca no código-fonte: shadcn/ui
// (components/ui/*), primitivos Radix (@radix-ui/react-*) e ícones
// Lucide (lucide-react). Nomeia componente e variante no bundle em
// vez de deixar só a estrutura repetida falar.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import type { ComponenteBiblioteca, No, Tela } from "./types.js";

const IGNORAR = new Set(["node_modules", "dist", ".next", ".git"]);

function arquivosFonte(pasta: string): string[] {
  const out: string[] = [];
  const andar = (atual: string, profundidade: number) => {
    if (profundidade > 6 || !existsSync(atual)) return;
    for (const nome of readdirSync(atual)) {
      if (IGNORAR.has(nome) || nome.startsWith(".")) continue;
      const caminho = join(atual, nome);
      if (statSync(caminho).isDirectory()) andar(caminho, profundidade + 1);
      else if (/\.(tsx|jsx)$/.test(nome)) out.push(caminho);
    }
  };
  andar(pasta, 0);
  return out;
}

function pascal(slug: string): string {
  return slug
    .split(/[-_]/)
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join("");
}

// Variantes de um cva: variants: { variant: { default: ..., ... }, size: {...} }
function variantesCva(fonte: string): {
  variantes: string[];
  tamanhos: string[];
} {
  const bloco = (nome: string): string[] => {
    const m = fonte.match(new RegExp(`${nome}:\\s*\\{([\\s\\S]*?)\\n\\s*\\}`));
    const corpo = m?.[1];
    if (!corpo) return [];
    return [...corpo.matchAll(/^\s*"?([\w-]+)"?\s*:/gm)].flatMap((x) =>
      x[1] ? [x[1]] : [],
    );
  };
  return { variantes: bloco("variant"), tamanhos: bloco("size") };
}

export function reconhecerBiblioteca(pasta: string): ComponenteBiblioteca[] {
  const catalogo = new Map<string, ComponenteBiblioteca>();
  const garantir = (
    nome: string,
    origem: ComponenteBiblioteca["origem"],
    arquivo?: string,
  ): ComponenteBiblioteca => {
    const chave = `${origem}:${nome}`;
    let item = catalogo.get(chave);
    if (!item) {
      item = { nome, origem, usos: [] };
      if (arquivo) item.arquivo = arquivo;
      catalogo.set(chave, item);
    }
    return item;
  };

  const arquivos = arquivosFonte(pasta);
  for (const caminho of arquivos) {
    const fonte = readFileSync(caminho, "utf8");
    const rel = relative(pasta, caminho);
    const ehUi = /(^|\/)components\/ui\//.test(rel);

    if (ehUi) {
      const slug =
        rel
          .split("/")
          .pop()
          ?.replace(/\.(tsx|jsx)$/, "") ?? "";
      const item = garantir(pascal(slug), "shadcn", rel);
      const { variantes, tamanhos } = variantesCva(fonte);
      if (variantes.length) item.variantes = variantes;
      if (tamanhos.length) item.tamanhos = tamanhos;
    }

    // Imports Radix e Lucide
    for (const m of fonte.matchAll(
      /import\s+(?:\{([^}]+)\}|\*\s+as\s+(\w+))\s+from\s+["'](@radix-ui\/react-[\w-]+|lucide-react)["']/g,
    )) {
      const pacote = m[3] ?? "";
      if (pacote === "lucide-react") {
        for (const nome of (m[1] ?? "").split(",")) {
          const limpo =
            nome
              .trim()
              .split(/\s+as\s+/)[0]
              ?.trim() ?? "";
          if (limpo) garantir(limpo, "lucide");
        }
      } else {
        const primitivo = pascal(pacote.replace("@radix-ui/react-", ""));
        garantir(primitivo, "radix");
      }
    }
  }
  // Segunda passada: usos, com o catálogo já completo.
  for (const caminho of arquivos) {
    const fonte = readFileSync(caminho, "utf8");
    const rel = relative(pasta, caminho);
    const ehUi = /(^|\/)components\/ui\//.test(rel);
    for (const m of fonte.matchAll(/<([A-Z][\w.]*)\b([^>]*?)\/?>/g)) {
      const tag = m[1] ?? "";
      const attrs = m[2] ?? "";
      const variante = attrs.match(/\bvariant=["']([\w-]+)["']/)?.[1];
      const tamanho = attrs.match(/\bsize=["']([\w-]+)["']/)?.[1];
      const base = tag.split(".")[0];
      const item =
        catalogo.get(`shadcn:${base}`) ??
        catalogo.get(`radix:${base}`) ??
        catalogo.get(`lucide:${base}`);
      if (item && !ehUi) {
        const uso: ComponenteBiblioteca["usos"][number] = { arquivo: rel };
        if (variante) uso.variante = variante;
        if (tamanho) uso.tamanho = tamanho;
        if (tag.includes(".")) uso.parte = tag.split(".").slice(1).join(".");
        item.usos.push(uso);
      }
    }
  }
  return [...catalogo.values()].sort((a, b) => a.nome.localeCompare(b.nome));
}

// Anota nós capturados: data-slot do shadcn e classes lucide-* do SVG.
export function anotarBiblioteca(
  telas: Tela[],
  catalogo: ComponenteBiblioteca[],
): void {
  const porSlug = new Map(
    catalogo
      .filter((c) => c.origem === "shadcn")
      .map((c) => [
        c.nome.replace(/([a-z])([A-Z])/g, "$1-$2").toLowerCase(),
        c,
      ]),
  );
  const visitar = (no: No) => {
    const slot = no.atributos?.["data-slot"];
    if (slot) {
      const item = porSlug.get(slot);
      no.biblioteca = {
        nome: item?.nome ?? pascal(slot),
        origem: "shadcn",
      };
    } else if (no.classes.includes("lucide")) {
      const icone = no.classes.find((c) => c.startsWith("lucide-"));
      if (icone)
        no.biblioteca = {
          nome: pascal(icone.replace("lucide-", "")),
          origem: "lucide",
        };
    }
    for (const filho of no.filhos) visitar(filho);
  };
  for (const tela of telas) visitar(tela.raiz);
}
