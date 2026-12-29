// Deteccao de projeto (framework/builder/libs) separada do plano
// componentes-primeiro: os registros de handlers importam builders,
// e a emissao importa o plano — deteccao no mesmo modulo do plano
// fechava ciclo de import (builders -> emit -> plano -> builders)
// que quebrava o CLI compilado. Um dono por modulo, sem ciclo.

import { BUILDER_HANDLERS } from "../builders/index.js";
import {
  FRAMEWORK_HANDLERS,
  frameworkHandlerFor,
} from "../frameworks/index.js";
import { handlerFor, LIB_HANDLERS } from "../libs/index.js";
import type {
  ContractStatus,
  DetectedLib,
  ProjectDetection,
} from "../vtypes/components-first.js";
import { detectBuilder, readPackageJson } from "./detect.js";
import { projectEvidence } from "./registries.js";

// ---------------------------------------------------------------------------
// Detect + contratos: framework/builder/libs pelo package.json e pela
// evidencia do projeto, reusando os registros tipados existentes.
// Dependencia desconhecida vira limitacao nomeada, nunca handler
// inventado; placeholder e nomeado placeholder, nunca suporte provado.
// ---------------------------------------------------------------------------

const LIB_PACKAGE_ALIASES: { [packageName: string]: string } = {
  "monaco-editor": "monaco",
  "@xterm/xterm": "xterm",
  "framer-motion": "motion",
  "pdfjs-dist": "pdf",
  "react-markdown": "markdown",
  "embla-carousel": "carousel",
  "embla-carousel-react": "carousel",
  "lucide-react": "lucide",
  tailwindcss: "tailwind",
  "@reduxjs/toolkit": "redux",
  "@tanstack/react-query": "tanstack-query",
  "@tanstack/react-table": "tanstack-table",
  "@tanstack/react-virtual": "tanstack-virtual",
  "@tanstack/react-router": "tanstack-router",
  "@tanstack/react-form": "tanstack-form",
  "class-variance-authority": "cva",
  "@inlang/paraglide-js": "paraglide",
  "web-tree-sitter": "tree-sitter",
  "chart.js": "chartjs",
  "maplibre-gl": "maplibre",
  "@react-three/fiber": "react-three-fiber",
  "lottie-react": "lottie",
  "react-syntax-highlighter": "syntax-highlighter",
  antd: "ant-design",
  sass: "scss",
  "@tailwindcss/typography": "tailwind-typography",
};

const LIB_PACKAGE_PREFIXES: { [prefix: string]: string } = {
  "@radix-ui/": "radix",
  "@iconify/": "iconify",
  "@mui/": "mui",
  "@chakra-ui/": "chakra",
  "@mantine/": "mantine",
  "@heroicons/": "heroicons",
  "@phosphor-icons/": "phosphor",
  "@tabler/icons": "tabler",
  "@react-symbols/": "react-symbols",
  "@react-spring/": "react-spring",
  "@tiptap/": "tiptap",
  "@dnd-kit/": "dnd-kit",
  "@emotion/": "emotion",
  "@vanilla-extract/": "vanilla-extract",
  "@ngrx/": "ngrx",
  "@storybook/": "storybook",
  "@lottiefiles/": "lottie",
  "@rive-app/": "rive",
  "@qwik-ui/": "qwik-ui",
  "@formkit/auto-animate": "autoanimate",
};

// Infraestrutura/framework/builder: reconhecida, nao e lib nem
// limitacao.
const KNOWN_INFRASTRUCTURE = new Set([
  "react",
  "react-dom",
  "vue",
  "next",
  "nuxt",
  "svelte",
  "astro",
  "vite",
  "nitro",
  "webpack",
  "typescript",
  "vinext",
  "@tanstack/react-start",
  "@angular/core",
  "@angular/common",
  "@angular/platform-browser",
  "@sveltejs/kit",
  "@remix-run/dev",
  "@remix-run/react",
  "@remix-run/node",
  "@builder.io/qwik",
  "@builder.io/qwik-city",
  "@solidjs/start",
  "solid-js",
  "lit",
]);

const NON_VISUAL_KINDS = new Set([
  "zustand",
  "pinia",
  "redux",
  "jotai",
  "ngrx",
  "rxjs",
  "tanstack-query",
  "tanstack-table",
  "tanstack-router",
  "react-hook-form",
  "formik",
  "zod",
  "immer",
  "clsx",
  "cva",
  "tailwind-merge",
  "next-themes",
  "paraglide",
  "date-fns",
  "mathjs",
  "tree-sitter",
  "style-dictionary",
  "gdscript",
]);

function libKindForPackage(packageName: string): string | null {
  const alias = LIB_PACKAGE_ALIASES[packageName];
  if (alias !== undefined) return alias;
  for (const [prefix, kind] of Object.entries(LIB_PACKAGE_PREFIXES)) {
    if (packageName.startsWith(prefix)) return kind;
  }
  const bare = packageName.startsWith("@")
    ? (packageName.split("/")[1] ?? packageName)
    : packageName;
  return LIB_HANDLERS.some((handler) => handler.kind === bare) ? bare : null;
}

export function detectProject(root: string): ProjectDetection {
  const limitations: string[] = [];
  const pkg = readPackageJson(root);
  if (pkg === null) {
    limitations.push(
      "sem package.json: framework assumido html (buildless), nenhuma lib detectada",
    );
  }
  const evidence = projectEvidence(root);
  const framework = frameworkHandlerFor(evidence)?.kind ?? "html";
  if (pkg !== null && frameworkHandlerFor(evidence) === null) {
    limitations.push(
      "nenhum framework reconhecido pela evidencia: html (buildless)",
    );
  }
  const libs: DetectedLib[] = [];
  const seen = new Set<string>();
  for (const packageName of Object.keys(evidence.dependencies).sort()) {
    if (KNOWN_INFRASTRUCTURE.has(packageName)) continue;
    const kind = libKindForPackage(packageName);
    if (kind === null) {
      limitations.push(
        `dependencia sem contrato conhecido: ${packageName} (limitacao nomeada, sem handler inventado)`,
      );
      continue;
    }
    if (seen.has(kind)) continue;
    seen.add(kind);
    libs.push({ kind, packageName, visual: !NON_VISUAL_KINDS.has(kind) });
  }
  return { framework, builder: detectBuilder(root), libs, limitations };
}

const PROVEN_FRAMEWORKS = new Set(["html", "tanstack-start"]);
const PROVEN_LIBS = new Set([
  "monaco",
  "xterm",
  "recharts",
  "graph",
  "pdf",
  "markdown",
  "carousel",
  "canvas",
  "echarts",
  "tailwind",
]);

export function contractStatus(kind: string): ContractStatus {
  const builder = BUILDER_HANDLERS.find((handler) => handler.kind === kind);
  if (builder !== undefined) {
    const state = builder.extract({
      files: [],
      dependencies: {},
      scripts: {},
      configTexts: {},
    });
    return state.proven
      ? { status: "proven" }
      : {
          status: "placeholder",
          limitation: `builder ${kind} detectado sem encaixe provado em lab real`,
        };
  }
  if (FRAMEWORK_HANDLERS.some((handler) => handler.kind === kind)) {
    return PROVEN_FRAMEWORKS.has(kind)
      ? { status: "proven" }
      : {
          status: "placeholder",
          limitation: `framework ${kind} sem captura real provada em lab com dependencias reais`,
        };
  }
  if (LIB_HANDLERS.some((handler) => handler.kind === kind)) {
    return PROVEN_LIBS.has(kind)
      ? { status: "proven" }
      : {
          status: "placeholder",
          limitation: `lib ${kind} com handler por convencao, sem prova de captura real`,
        };
  }
  return {
    status: "unknown",
    limitation: `kind desconhecido: ${kind} nao resolve handler`,
  };
}

export function handlerForClass(className: string): string | null {
  const handler = handlerFor({
    tag: "div",
    classes: [className],
    styles: {},
    children: [],
  });
  return handler?.kind ?? null;
}
