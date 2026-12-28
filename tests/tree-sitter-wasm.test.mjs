// Pré-condição do transform treeSitterClientGlue
// (labs/tanstack/vite.config.ts): o eval direto do glue
// Emscripten só é trocado por eval indireto no client porque
// nenhum wasm embarcado exporta __start_em_asm/__em_js__ — sem
// essas exportações, addEmAsm/addEmJs nunca executam. Se um
// upgrade do web-tree-sitter/tree-sitter-wasms trouxer EM_ASM ou
// EM_JS, este teste reprova e o transform tem que ser revisto
// (eval indireto não enxerga o escopo do glue).
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const labRequire = createRequire(
  join(
    dirname(fileURLToPath(import.meta.url)),
    "..",
    "labs",
    "tanstack",
    "package.json",
  ),
);

const WASMS = [
  "web-tree-sitter/tree-sitter.wasm",
  "tree-sitter-wasms/out/tree-sitter-typescript.wasm",
  "tree-sitter-wasms/out/tree-sitter-rust.wasm",
  "tree-sitter-wasms/out/tree-sitter-python.wasm",
  "tree-sitter-wasms/out/tree-sitter-go.wasm",
];

describe("tree-sitter wasms sem EM_ASM/EM_JS", () => {
  for (const specifier of WASMS) {
    test(specifier, async () => {
      const bytes = readFileSync(labRequire.resolve(specifier));
      const module = await WebAssembly.compile(bytes);
      const emExports = WebAssembly.Module.exports(module)
        .map((entry) => entry.name)
        .filter(
          (name) => name === "__start_em_asm" || name.startsWith("__em_js__"),
        );
      expect(emExports).toEqual([]);
    });
  }
});
