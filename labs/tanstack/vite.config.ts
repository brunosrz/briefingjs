import { paraglideVitePlugin } from "@inlang/paraglide-js";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import { defineConfig } from "vite";

// Split real por vendor pesado via codeSplitting do Rolldown
// (manualChunks é ignorado quando codeSplitting está presente):
// a rota única puxava recharts, markdown, pdf e motion num chunk
// só (>500kB). Nada de subir chunkSizeWarningLimit pra esconder
// o aviso. Monaco/xterm/tree-sitter já entram por dynamic import
// no editor (eval é da dependência web-tree-sitter, isolada
// nesse chunk dinâmico).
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

export default defineConfig({
  resolve: { tsconfigPaths: true },
  build: {
    rolldownOptions: {
      output: { codeSplitting: { groups: [...VENDOR_GROUPS] } },
    },
  },
  plugins: [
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
