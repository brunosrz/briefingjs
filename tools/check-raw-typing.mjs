// Gate de tipagem extrema: tipagem crua não passa.
// Detecta any/object/Record<string, unknown>/as unknown e diretivas
// ts-ignore em código TS/JS, falhando com arquivo:linha.
// Arquivos gerados (paraglide/, routeTree.gen.ts, dist, .output e
// demais saídas de framework) ficam fora: não são código autoral.
// Uso: node tools/check-raw-typing.mjs [arquivos...]  (pre-commit)
//      node tools/check-raw-typing.mjs --all          (CI: src tests labs tools)
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const PATTERNS = [
  {
    name: "any",
    regex:
      /(?::\s*any(?=\s*[,;)\]}>|&=])|<any>|\bas any\b|\bany\[\]|Array<any>)/,
  },
  { name: "object cru", regex: /(?::\s*object\b|<object>|\bas object\b)/ },
  {
    name: "Record<string, unknown>",
    regex: /Record<\s*string\s*,\s*(?:unknown|any)\s*>/,
  },
  { name: "as unknown", regex: /\bas unknown\b/ },
  { name: "ts-ignore", regex: /@ts-(?:ignore|expect-error|nocheck)\b/ },
  // Alias que esconde a mesma coisa: type X = JsonObject,
  // type X = Record<string, JsonValue|KiwiValue|FigValue|...>,
  // interface X extends JsonObject, e o nome Obj pra qualquer bag.
  {
    name: "alias de JsonObject",
    regex:
      /\btype\s+\w+\s*=\s*(?:JsonObject|JsonValue)\s*;|\binterface\s+\w+\s+extends\s+JsonObject\b/,
  },
  {
    name: "alias de Record cru",
    regex:
      /\btype\s+\w+\s*=\s*Record<\s*string\s*,\s*(?:unknown|any|JsonValue|JsonObject|KiwiValue|FigValue)\s*>/,
  },
  { name: "alias Obj", regex: /\btype\s+Obj\s*=/ },
];

// Diretórios gerados ou de saída de build/framework: nunca autorais.
const SKIP_DIRS = new Set([
  "node_modules",
  "dist",
  "dist-test",
  "briefing",
  "briefingjs",
  "paraglide",
  "coverage",
  ".git",
  ".nuxt",
  ".output",
  ".svelte-kit",
  ".astro",
  ".next",
  ".angular",
  ".turbo",
  ".vinxi",
  ".nitro",
  ".cache",
]);
const SKIP_FILES = new Set(["routeTree.gen.ts", "check-raw-typing.mjs"]);
// Gerados por convenção de nome (ex.: routeTree.gen.ts e afins).
const GENERATED_FILE = /\.gen\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const EXTENSIONS = /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;

function isSkippedPath(file) {
  const segments = file.split(/[\\/]/);
  const base = segments[segments.length - 1];
  if (SKIP_FILES.has(base) || GENERATED_FILE.test(base)) return true;
  // Qualquer segmento gerado no caminho tira o arquivo do gate, mesmo
  // quando o pre-commit passa o arquivo explicitamente.
  return segments
    .slice(0, -1)
    .some(
      (segment) =>
        SKIP_DIRS.has(segment) || (segment !== "." && segment.startsWith(".")),
    );
}

function collect(dir, out) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!isSkippedPath(join(path, "placeholder"))) collect(path, out);
    } else if (EXTENSIONS.test(entry.name) && !isSkippedPath(path)) {
      out.push(path);
    }
  }
  return out;
}

const args = process.argv.slice(2);
let files;
if (args.includes("--all")) {
  files = ["src", "tests", "labs", "tools"].flatMap((dir) => {
    try {
      return statSync(dir).isDirectory() ? collect(dir, []) : [];
    } catch {
      return [];
    }
  });
} else {
  files = args.filter((file) => EXTENSIONS.test(file) && !isSkippedPath(file));
}

let failures = 0;
for (const file of files) {
  let text;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    continue;
  }
  const lines = text.split("\n");
  lines.forEach((line, index) => {
    for (const { name, regex } of PATTERNS) {
      if (regex.test(line)) {
        failures++;
        console.error(
          `${relative(process.cwd(), file)}:${index + 1}: tipagem crua (${name}): ${line.trim()}`,
        );
      }
    }
  });
}

if (failures > 0) {
  console.error(
    `\n${failures} ocorrência(s) de tipagem crua. Use tipos de domínio (src/vtypes) e guards na borda.`,
  );
  process.exit(1);
}
console.log(`tipagem extrema ok: ${files.length} arquivo(s) sem tipagem crua`);
