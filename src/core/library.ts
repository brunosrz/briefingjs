// Biblioteca reconhecida no código-fonte: shadcn/ui morando em
// components/ui/*, primitivos Radix (@radix-ui/react-*) e ícones
// Lucide (lucide-react). Reconhecer nomeia componente e variante
// no bundle em vez de deixar só a estrutura repetida falar — e a
// anotação liga o nó capturado (data-slot, classe lucide-*) ao
// componente da biblioteca que ele é.

import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import type { CaptureNode, LibraryComponent, Screen } from "./model.js";

const IGNORED_FOLDERS = new Set(["node_modules", "dist", ".next", ".git"]);
const MAX_DEPTH = 6;

// Fonte JSX do projeto, sem descer em dependência, build nem pasta
// oculta. Pasta que não existe ou não lê devolve lista vazia:
// reconhecer biblioteca é enriquecimento, não pré-requisito.
function collectSourceFiles(folder: string): string[] {
  const files: string[] = [];
  const walk = (current: string, depth: number): void => {
    if (depth > MAX_DEPTH) return;
    let entries;
    try {
      entries = readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (IGNORED_FOLDERS.has(entry.name) || entry.name.startsWith(".")) {
        continue;
      }
      const path = join(current, entry.name);
      if (entry.isDirectory()) walk(path, depth + 1);
      else if (/\.(tsx|jsx)$/.test(entry.name)) files.push(path);
    }
  };
  walk(folder, 0);
  return files;
}

function readSource(file: string): string | null {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return null;
  }
}

// slug-do-arquivo -> SlugDoArquivo, mantendo o resto de cada parte
// como está (dropdown-menu -> DropdownMenu).
function pascalFromSlug(slug: string): string {
  return slug
    .split(/[-_]/)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("");
}

// Variantes declaradas num cva: dentro de variants:, o bloco
// variant: { default: ..., destructive: ... } e o bloco size:.
// Só a chave importa; o valor é classe, não nome.
function cvaOptions(source: string): {
  variants: string[];
  sizes: string[];
} {
  const blockKeys = (block: string): string[] => {
    const body = source.match(
      new RegExp(`${block}:\\s*\\{([\\s\\S]*?)\\n\\s*\\}`),
    )?.[1];
    if (!body) return [];
    const keys: string[] = [];
    for (const match of body.matchAll(/^\s*"?([\w-]+)"?\s*:/gm)) {
      if (match[1]) keys.push(match[1]);
    }
    return keys;
  };
  return { variants: blockKeys("variant"), sizes: blockKeys("size") };
}

function isUiFile(relativePath: string): boolean {
  return /(^|\/)components\/ui\//.test(relativePath);
}

export function recognizeLibrary(folder: string): LibraryComponent[] {
  const catalog = new Map<string, LibraryComponent>();
  const ensure = (
    name: string,
    origin: LibraryComponent["origem"],
    file?: string,
  ): LibraryComponent => {
    const key = `${origin}:${name}`;
    let entry = catalog.get(key);
    if (!entry) {
      entry = { nome: name, origem: origin, usos: [] };
      if (file) entry.arquivo = file;
      catalog.set(key, entry);
    }
    return entry;
  };

  const files = collectSourceFiles(folder);
  const sources = new Map<string, string>();
  for (const file of files) {
    const source = readSource(file);
    if (source !== null) sources.set(file, source);
  }

  // Primeira passada monta o catálogo: arquivo em components/ui é
  // componente shadcn; import de Radix/Lucide registra o primitivo
  // ou o ícone pelo nome que o pacote dá a ele.
  const importPattern =
    /import\s+(?:\{([^}]+)\}|\*\s+as\s+\w+)\s+from\s+["'](@radix-ui\/react-[\w-]+|lucide-react)["']/g;
  for (const file of files) {
    const source = sources.get(file);
    if (source === undefined) continue;
    const rel = relative(folder, file).split(sep).join("/");

    if (isUiFile(rel)) {
      const slug = (rel.split("/").pop() ?? "").replace(/\.(tsx|jsx)$/, "");
      const entry = ensure(pascalFromSlug(slug), "shadcn", rel);
      const { variants, sizes } = cvaOptions(source);
      if (variants.length > 0) entry.variantes = variants;
      if (sizes.length > 0) entry.tamanhos = sizes;
    }

    for (const match of source.matchAll(importPattern)) {
      const packageName = match[2] ?? "";
      if (packageName === "lucide-react") {
        for (const imported of (match[1] ?? "").split(",")) {
          // O nome que vale é o do ícone, não o apelido local;
          // import de tipo não é ícone em uso.
          const icon = imported
            .trim()
            .replace(/^type\s+/, "")
            .split(/\s+as\s+/)[0]
            ?.trim();
          if (icon) ensure(icon, "lucide");
        }
      } else if (packageName.startsWith("@radix-ui/react-")) {
        ensure(
          pascalFromSlug(packageName.slice("@radix-ui/react-".length)),
          "radix",
        );
      }
    }
  }

  // Segunda passada, catálogo completo: cada uso JSX de um nome do
  // catálogo fora da própria components/ui vira uso registrado,
  // com variante, tamanho e parte (Dialog.Root) quando declarados.
  const usagePattern = /<([A-Z][\w.]*)\b([^>]*?)\/?>/g;
  for (const file of files) {
    const source = sources.get(file);
    if (source === undefined) continue;
    const rel = relative(folder, file).split(sep).join("/");
    if (isUiFile(rel)) continue;
    for (const match of source.matchAll(usagePattern)) {
      const tag = match[1] ?? "";
      const attributes = match[2] ?? "";
      const base = tag.split(".")[0] ?? "";
      const entry =
        catalog.get(`shadcn:${base}`) ??
        catalog.get(`radix:${base}`) ??
        catalog.get(`lucide:${base}`);
      if (!entry) continue;
      const usage: LibraryComponent["usos"][number] = { arquivo: rel };
      const variant = attributes.match(/\bvariant=["']([\w-]+)["']/)?.[1];
      if (variant) usage.variante = variant;
      const size = attributes.match(/\bsize=["']([\w-]+)["']/)?.[1];
      if (size) usage.tamanho = size;
      if (tag.includes(".")) {
        usage.parte = tag.split(".").slice(1).join(".");
      }
      entry.usos.push(usage);
    }
  }

  return [...catalog.values()].sort((a, b) => a.nome.localeCompare(b.nome));
}

// Anota o nó capturado com a biblioteca dele: data-slot é a marca
// que o shadcn deixa no DOM; classe lucide-* é a do ícone Lucide.
// Slot sem entrada no catálogo ainda nomeia pelo próprio slot.
export function annotateLibrary(
  screens: Screen[],
  catalog: LibraryComponent[],
): void {
  const shadcnBySlug = new Map<string, LibraryComponent>();
  for (const entry of catalog) {
    if (entry.origem !== "shadcn") continue;
    const slug = entry.nome.replace(/([a-z])([A-Z])/g, "$1-$2").toLowerCase();
    shadcnBySlug.set(slug, entry);
  }

  const visit = (node: CaptureNode): void => {
    const slot = node.atributos?.["data-slot"];
    if (slot) {
      node.biblioteca = {
        nome: shadcnBySlug.get(slot)?.nome ?? pascalFromSlug(slot),
        origem: "shadcn",
      };
    } else if (node.classes.includes("lucide")) {
      const iconClass = node.classes.find((name) => name.startsWith("lucide-"));
      if (iconClass) {
        node.biblioteca = {
          nome: pascalFromSlug(iconClass.slice("lucide-".length)),
          origem: "lucide",
        };
      }
    }
    for (const child of node.filhos) visit(child);
  };
  for (const screen of screens) visit(screen.raiz);
}
