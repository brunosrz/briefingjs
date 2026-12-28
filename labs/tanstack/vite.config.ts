import { paraglideVitePlugin } from "@inlang/paraglide-js";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import { defineConfig, type Plugin } from "vite";

// Split real por vendor pesado via codeSplitting do Rolldown
// (manualChunks é ignorado quando codeSplitting está presente):
// a rota única puxava recharts, markdown, pdf e motion num chunk
// só (>500kB). Nada de subir chunkSizeWarningLimit pra esconder
// o aviso. Monaco/xterm/tree-sitter já entram por dynamic import
// no editor. Restam >500kB só os chunks lazy do Monaco
// (editor/workers, dynamic import) — limitação nomeada.
const VENDOR_GROUPS = [
  {
    name: "vendor-recharts",
    test: /node_modules[/](recharts|d3-|victory-vendor)/,
    priority: 30,
  },
  {
    name: "vendor-markdown",
    test: /node_modules[/](react-markdown|remark-|rehype-|micromark|mdast-|hast-|unist-|vfile|decode-named-character-reference|character-entities|property-information|space-separated-tokens|comma-separated-tokens|devlop|ccount|escape-string-regexp|markdown-table|longest-streak|zwitch|bail|is-plain-obj|trough)/,
    priority: 30,
  },
  { name: "vendor-pdf", test: /node_modules[/]pdfjs-dist/, priority: 30 },
  {
    name: "vendor-motion",
    test: /node_modules[/](motion|framer-motion)/,
    priority: 30,
  },
  { name: "vendor-radix", test: /node_modules[/]@radix-ui/, priority: 20 },
  { name: "vendor-tanstack", test: /node_modules[/]@tanstack/, priority: 20 },
  {
    name: "vendor-react",
    test: /node_modules[/](react|react-dom|scheduler)[/]/,
    priority: 10,
  },
] as const;

// O glue Emscripten do web-tree-sitter gera dois warnings no
// build client: eval direto (addEmAsm/addEmJs) e os imports
// "module"/"fs/promises" do ramo Node externalizados pra browser.
// No client nenhum deles executa: só rodam sob
// ENVIRONMENT_IS_NODE/process.versions.node (browser usa fetch),
// e os wasms embarcados (principal + gramáticas) não exportam
// __start_em_asm/__em_js__ — pré-condição provada em
// tests/tree-sitter-wasm.test.mjs, que reprova se um upgrade
// trouxer EM_ASM/EM_JS (aí o eval indireto perderia o escopo do
// glue e este transform tem que ser revisto, não mantido).
// Transform só no environment client: o SSR mantém o código
// original da dependência, intocado.
const TREE_SITTER_GLUE_REPLACEMENTS: readonly (readonly [string, string])[] = [
  [
    'const { createRequire } = await import("module");',
    "const createRequire = () => { throw new Error('createRequire: ramo Node do web-tree-sitter não roda no browser'); };",
  ],
  [
    'const fs2 = await import("fs/promises");',
    "const fs2 = { readFile: () => { throw new Error('fs/promises: ramo Node do web-tree-sitter não roda no browser'); } };",
  ],
  ["ASM_CONSTS[start] = eval(func);", "ASM_CONSTS[start] = (0, eval)(func);"],
  [
    "moduleExports[name] = eval(func);",
    "moduleExports[name] = (0, eval)(func);",
  ],
];

function treeSitterClientGlue(): Plugin {
  return {
    name: "briefingjs:tree-sitter-client-glue",
    enforce: "pre",
    applyToEnvironment: (environment) => environment.name === "client",
    transform(code, id) {
      if (!id.includes("web-tree-sitter/tree-sitter.js")) return null;
      let transformed = code;
      for (const [from, to] of TREE_SITTER_GLUE_REPLACEMENTS) {
        if (!transformed.includes(from))
          throw new Error(
            `web-tree-sitter mudou o glue: padrão não encontrado (${from}) — revisar treeSitterClientGlue em vite.config.ts`,
          );
        transformed = transformed.replace(from, to);
      }
      return transformed;
    },
  };
}

export default defineConfig({
  resolve: { tsconfigPaths: true },
  build: {
    rolldownOptions: {
      output: { codeSplitting: { groups: [...VENDOR_GROUPS] } },
    },
  },
  plugins: [
    treeSitterClientGlue(),
    paraglideVitePlugin({
      project: "./project.inlang",
      outdir: "./src/paraglide",
    }),
    tanstackStart(),
    nitro(),
    viteReact(),
    tailwindcss(),
  ],
});
