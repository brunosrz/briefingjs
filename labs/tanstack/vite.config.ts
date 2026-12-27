import { paraglideVitePlugin } from "@inlang/paraglide-js";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import { defineConfig } from "vite";

// Split real por vendor pesado: a rota única puxava recharts,
// markdown, pdf e motion num chunk só (>500kB). Cada lib grande
// vira chunk próprio; nada de subir chunkSizeWarningLimit pra
// esconder o aviso. Monaco/xterm/tree-sitter já entram por
// dynamic import no editor (eval é da dependência
// web-tree-sitter, isolada nesse chunk dinâmico).
const VENDOR_CHUNKS: Record<string, readonly string[]> = {
  "vendor-recharts": ["recharts", "d3-", "victory-vendor"],
  "vendor-markdown": [
    "react-markdown",
    "remark-",
    "rehype-",
    "micromark",
    "mdast-",
    "hast-",
    "unist-",
    "vfile",
    "decode-named-character-reference",
    "character-entities",
    "property-information",
    "space-separated-tokens",
    "comma-separated-tokens",
    "devlop",
    "ccount",
    "escape-string-regexp",
    "markdown-table",
    "longest-streak",
    "zwitch",
    "bail",
    "is-plain-obj",
    "trough",
  ],
  "vendor-pdf": ["pdfjs-dist"],
  "vendor-motion": ["motion", "framer-motion"],
  "vendor-radix": ["@radix-ui"],
  "vendor-tanstack": ["@tanstack"],
  "vendor-react": ["react-dom", "scheduler", "/react/"],
};

function vendorChunk(id: string): string | undefined {
  if (!id.includes("node_modules")) return undefined;
  for (const [chunk, markers] of Object.entries(VENDOR_CHUNKS))
    if (markers.some((marker) => id.includes(`/${marker}`))) return chunk;
  return undefined;
}

export default defineConfig({
  resolve: { tsconfigPaths: true },
  build: {
    rollupOptions: {
      output: { manualChunks: vendorChunk },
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
