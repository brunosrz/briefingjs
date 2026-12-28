// Plano de geracao componentes-primeiro: variaveis/modes da paleta e
// do idioma, componentes com variantes, interacoes do codigo e uma
// pagina unica por rota com componentes e os 3 frames nela (Bruno,
// 2026-12-28). O validador reprova o modelo antigo replantado (cor
// solta, pagina/frame por tema/idioma/estado, camada renomeada).

import { BUILDER_HANDLERS } from "../builders/index.js";
import { detectBuilder, readPackageJson } from "../detect/detect.js";
import { projectEvidence } from "../detect/registries.js";
import {
  FRAMEWORK_HANDLERS,
  frameworkHandlerFor,
} from "../frameworks/index.js";
import { handlerFor, LIB_HANDLERS } from "../libs/index.js";
import type {
  BundleSiteInput,
  CaptureComparison,
  CapturePlan,
  ContractStatus,
  DetectedLib,
  GenerationPlan,
  Interaction,
  NodeFill,
  PageBreakpoint,
  PlanComponent,
  PlanFailure,
  PlanNode,
  PlanVerdict,
  ProjectDetection,
  SiteComponent,
  SiteInput,
  SiteString,
  SiteToken,
  ThemeMode,
  VariableCollection,
} from "../vtypes/components-first.js";
import { isJsonObject, type JsonValue } from "../vtypes/json.js";
import { parseColor } from "./colors.js";
import { semanticComponentName } from "./components.js";
import type { CaptureBundle, CaptureNode, Screen } from "./model.js";

const PAGE_BREAKPOINTS: PageBreakpoint[] = ["mobile", "tablet", "pc"];
// Teto declarado de tolerancia geometrica do comparador (2px, o
// mesmo do gate fig-decodificado historico): acima disso e afrouxar.
const MAX_GEOMETRY_TOLERANCE_PX = 2;
const GENERIC_COMPONENT_NAMES = new Set([
  "Div",
  "Span",
  "Li",
  "Link",
  "Campo",
  "Svg",
  "H2",
  "P",
  "A",
]);
// Aba do Playground que hospeda lib pesada: componente aninhado
// instanciado na variante, nunca duplicado por variante.
const NESTED_BY_VARIANT: { [variant: string]: string } = {
  editor: "monaco",
  terminal: "xterm",
};

function paletteCollection(site: SiteInput): VariableCollection {
  return {
    name: "palette",
    modes: [...site.themes],
    variables: site.tokens
      .filter((token) => token.origin !== "library")
      .map((token) => {
        const values: { [mode: string]: string } = {};
        if (token.light !== undefined) values.light = token.light;
        if (token.dark !== undefined) values.dark = token.dark;
        return { name: token.name, values };
      }),
  };
}

function localeCollection(site: SiteInput): VariableCollection {
  return {
    name: "locale",
    modes: [...site.locales],
    variables: site.strings.map((entry) => ({
      name: entry.key,
      values: { ...entry.values },
    })),
  };
}

function planComponents(site: SiteInput): PlanComponent[] {
  const components: PlanComponent[] = site.components.map((component) => ({
    name: component.name,
    properties:
      component.variants.length > 1
        ? [
            {
              name: component.name === "Playground" ? "tab" : "variant",
              type: "variant" as const,
            },
          ]
        : [],
    variants: component.variants.map((variant) => ({
      name: variant.name,
      layers: [...variant.layers],
      ...(variant.height !== undefined ? { height: variant.height } : {}),
    })),
  }));
  const nestedKinds = new Set<string>();
  for (const component of site.components) {
    for (const variant of component.variants) {
      const kind = NESTED_BY_VARIANT[variant.name];
      if (kind !== undefined) nestedKinds.add(kind);
    }
  }
  for (const kind of nestedKinds) {
    components.push({
      name: kind,
      kind,
      nested: true,
      properties: [],
      variants: [{ name: "default", layers: [`${kind}/root`] }],
    });
  }
  return components;
}

function planInteractions(site: SiteInput): Interaction[] {
  // A animacao do codigo descreve a transicao do componente (ex.:
  // troca de aba do Playground), nao um unico par de variantes:
  // ela vale pra toda troca entre variantes dele. Emitir so o par
  // capturado (editor->terminal) deixava as outras variantes sem
  // reaction — a partir da terminal, graph/game nao trocavam
  // (segunda prova Figma real, 2026-12-28). O plano expande pro
  // grafo completo de pares ordenados com o mesmo timing do codigo.
  const interactions: Interaction[] = [];
  const seen = new Set<string>();
  for (const animation of site.animations) {
    const component = site.components.find(
      (entry) =>
        entry.variants.some((variant) => variant.name === animation.from) &&
        entry.variants.some((variant) => variant.name === animation.to),
    );
    const pairs: [string, string][] = component
      ? component.variants.flatMap((from) =>
          component.variants
            .filter((to) => to.name !== from.name)
            .map((to): [string, string] => [from.name, to.name]),
        )
      : [[animation.from, animation.to]];
    for (const [from, to] of pairs) {
      const key = `${component?.name ?? ""}:${from}->${to}`;
      if (seen.has(key)) continue;
      seen.add(key);
      interactions.push({
        type: "change-variant",
        name:
          from === animation.from && to === animation.to
            ? animation.name
            : `${animation.name}:${from}->${to}`,
        trigger: animation.trigger,
        from,
        to,
        animation: "smart-animate",
        ...(animation.durationMs !== undefined
          ? { durationMs: animation.durationMs }
          : {}),
        ...(animation.easing !== undefined ? { easing: animation.easing } : {}),
        ...(animation.easing === "spring"
          ? {
              limitation:
                "spring do codigo aproximado por curva no Smart Animate; " +
                "fisica da mola nao existe no Figma",
            }
          : {}),
      });
    }
  }
  interactions.push(
    {
      type: "set-variable-mode",
      name: "theme-switch",
      collection: "palette",
      modes: [...site.themes],
    },
    {
      type: "set-variable-mode",
      name: "locale-switch",
      collection: "locale",
      modes: [...site.locales],
    },
  );
  return interactions;
}

export function planGeneration(site: SiteInput): GenerationPlan {
  const components = planComponents(site);
  return {
    order: ["detect", "variables", "components", "interactions", "page"],
    route: site.route,
    variables: [paletteCollection(site), localeCollection(site)],
    components,
    interactions: planInteractions(site),
    page: {
      name: "briefingjs",
      frames: PAGE_BREAKPOINTS.map((breakpoint) => ({
        breakpoint,
        instances: site.components.map((component) => ({
          component: component.name,
        })),
      })),
    },
    nodes: site.nodes.map((node) => ({ ...node })),
    surfaces: (site.surfaces ?? []).map((surface) => ({ ...surface })),
  };
}

function sameLayers(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((layer, i) => layer === b[i]);
}

export function validateGenerationPlan(plan: GenerationPlan): PlanVerdict {
  const failures: PlanFailure[] = [];
  const fail = (
    gate: string,
    message: string,
    detail?: { node: string; expected: string; actual: string; fix: string },
  ): void => {
    failures.push({
      gate,
      message,
      node: detail?.node ?? gate,
      expected: detail?.expected ?? "plano fiel ao modelo componentes-primeiro",
      actual: detail?.actual ?? message,
      fix:
        detail?.fix ??
        "corrigir a geracao na origem (variaveis/componentes/interacoes), nao afrouxar o gate",
    });
  };

  if (
    plan.tolerances !== undefined &&
    plan.tolerances.geometryPx > MAX_GEOMETRY_TOLERANCE_PX
  ) {
    fail(
      "gate.tolerance",
      `tolerancia geometrica ${plan.tolerances.geometryPx}px acima do teto declarado ${MAX_GEOMETRY_TOLERANCE_PX}px`,
      {
        node: "tolerances",
        expected: `<= ${MAX_GEOMETRY_TOLERANCE_PX}px`,
        actual: `${plan.tolerances.geometryPx}px`,
        fix: "corrigir a geometria gerada; tolerancia nao afrouxa pra passar",
      },
    );
  }

  for (const collection of plan.variables ?? []) {
    for (const variable of collection.variables) {
      for (const mode of collection.modes) {
        if (variable.values[mode] === undefined) {
          fail(
            collection.name === "palette" ? "variable.mode" : "variable.locale",
            `${variable.name} sem valor no mode ${mode}`,
          );
        }
      }
    }
  }

  let layerIdentityBroken = false;
  for (const component of plan.components ?? []) {
    if (GENERIC_COMPONENT_NAMES.has(component.name)) {
      fail(
        "component.name",
        `${component.name} e nome generico, nao identidade de componente`,
      );
    }
    if (component.variants.length === 0) {
      fail("component.variant", `${component.name} sem variante default`);
      continue;
    }
    const first = component.variants[0];
    if (first === undefined) continue;
    for (const variant of component.variants.slice(1)) {
      if (!sameLayers(first.layers, variant.layers)) {
        layerIdentityBroken = true;
        fail(
          "variant.layer-identity",
          `${component.name}/${variant.name} renomeia camada da variante ${first.name}`,
        );
      }
      if (
        first.height !== undefined &&
        variant.height !== undefined &&
        variant.height !== first.height
      ) {
        fail(
          "layout.section-height",
          `${component.name}/${variant.name} muda a altura da secao (${first.height} -> ${variant.height}) e empurra a pagina`,
        );
      }
    }
  }

  for (const interaction of plan.interactions ?? []) {
    if (interaction.type !== "change-variant") continue;
    if (interaction.durationMs === undefined || !interaction.easing) {
      fail(
        "animation.timing",
        `${interaction.name} sem duracao/easing capturados do codigo`,
      );
    }
    if (layerIdentityBroken) {
      fail(
        "animation.smart-animate",
        `${interaction.name} promete Smart Animate sem identidade de camada entre variantes`,
      );
    }
  }

  // Pagina unica (Bruno, 2026-12-28): plano com lista de paginas
  // (components/mobile/tablet/pc) e o modelo reprovado replantado.
  const legacyPages = (plan as { pages?: unknown }).pages;
  if (legacyPages !== undefined || !plan.page?.name) {
    fail(
      "page.single",
      "plano com mais de uma pagina; o export e uma pagina so com componentes e frames nela",
    );
  }
  const frames = plan.page?.frames ?? [];
  if (
    frames.length !== PAGE_BREAKPOINTS.length ||
    PAGE_BREAKPOINTS.some(
      (breakpoint) =>
        frames.filter((frame) => frame.breakpoint === breakpoint).length !== 1,
    )
  ) {
    fail(
      "page.single-frames",
      `${frames.length} frames na pagina; o modelo gera so 3 (mobile, tablet, pc)`,
    );
  }
  for (const frame of frames) {
    if (
      frame.axis !== undefined ||
      !PAGE_BREAKPOINTS.includes(frame.breakpoint)
    ) {
      fail(
        "page.single-frames",
        `frame gerado por ${frame.axis ?? frame.breakpoint}; so breakpoint separa frame, tema/idioma/estado sao mode/variante`,
      );
    }
    for (const entry of frame.overflow ?? []) {
      if (entry.clipped) {
        fail(
          "frame.overflow",
          `${entry.node} cortado no frame ${frame.breakpoint}`,
        );
      }
    }
  }

  for (const node of plan.nodes ?? []) {
    for (const fill of node.fills ?? []) {
      if (
        fill.constant !== true &&
        (fill.color !== undefined || !fill.variable)
      ) {
        fail(
          "variable.color",
          `${node.name} tem cor literal fora de variavel da paleta`,
          {
            node: node.id,
            expected: "fill ligado a variavel da paleta (ou constante)",
            actual: `${fill.property ?? "fill"}: ${fill.color ?? "(sem variavel)"}`,
            fix: "declarar o token no tema do projeto ou ligar o fill na variavel existente",
          },
        );
      }
    }
    if (
      node.text?.stringKey !== undefined &&
      node.layout?.mode === "fixed" &&
      node.layout.overflow === "hidden"
    ) {
      fail(
        "locale.overflow",
        `${node.name} em caixa fixa com overflow hidden estoura no outro idioma`,
      );
    }
    if (
      node.text !== undefined &&
      (node.text.overlap === true ||
        ((node.text.lines?.length ?? 0) > 1 && (node.text.lineHeight ?? 1) < 1))
    ) {
      fail("text.overlap", `${node.name} tem linhas de texto sobrepostas`);
    }
    if (node.overlay?.openByDefault === true) {
      fail(
        "node.overlay",
        `${node.name} aberto por padrao sobrepoe ${node.overlay.covers}`,
      );
    }
    if ((node.flattenedFrom?.length ?? 0) > 1) {
      fail(
        "node.flattened",
        `${node.name} achata subarvore estruturada em texto`,
      );
    }
  }

  for (const surface of plan.surfaces ?? []) {
    const other = surface.kind === "graph" ? "chart" : "graph";
    if (
      (surface.kind === "graph" || surface.kind === "chart") &&
      surface.raster.includes(other)
    ) {
      fail(
        "surface.raster",
        `${surface.kind} recebeu raster de ${other} (${surface.raster})`,
      );
    }
  }

  const variantComponents = (plan.components ?? []).filter(
    (component) => component.variants.length > 1,
  );
  if (
    variantComponents.length > 0 &&
    !(plan.interactions ?? []).some(
      (interaction) => interaction.type === "change-variant",
    )
  ) {
    fail(
      "interaction.missing",
      "componente com variantes sem interacao de troca de variante (tab nao anima)",
      {
        node: variantComponents[0]?.name ?? "components",
        expected: "interacao change-variant com Smart Animate",
        actual: "nenhuma interacao change-variant no plano",
        fix: "gerar a interacao a partir da animacao do codigo (duracao/easing capturados)",
      },
    );
  }
  // Grafo completo de troca: componente com variantes e alguma
  // interacao de troca precisa de par ordenado pra toda variante
  // alvo diferente da ativa; grafo parcial e aba morta na variante
  // sem reaction de saida (segunda prova Figma real, 2026-12-28).
  for (const component of variantComponents) {
    const changes = (plan.interactions ?? []).filter(
      (interaction) =>
        interaction.type === "change-variant" &&
        component.variants.some((variant) => variant.name === interaction.from),
    );
    if (changes.length === 0) continue;
    const pairs = new Set(
      changes.map((interaction) =>
        interaction.type === "change-variant"
          ? `${interaction.from}->${interaction.to}`
          : "",
      ),
    );
    const missing: string[] = [];
    for (const from of component.variants)
      for (const to of component.variants)
        if (from.name !== to.name && !pairs.has(`${from.name}->${to.name}`))
          missing.push(`${from.name}->${to.name}`);
    if (missing.length > 0) {
      fail(
        "interaction.graph",
        `${component.name} sem troca de variante pra ${missing.join(", ")}`,
        {
          node: component.name,
          expected: "grafo completo de pares ordenados entre variantes",
          actual: `faltam ${missing.length} pares: ${missing.join(", ")}`,
          fix: "expandir a animacao do codigo pra toda troca entre variantes do componente",
        },
      );
    }
  }
  for (const frame of plan.page?.frames ?? []) {
    for (const component of plan.components ?? []) {
      if (component.nested === true) continue;
      if (
        !frame.instances.some(
          (instance) => instance.component === component.name,
        )
      ) {
        fail(
          "component.instance",
          `frame ${frame.breakpoint} sem instancia de ${component.name}`,
          {
            node: component.name,
            expected: `instancia de ${component.name} no frame ${frame.breakpoint} da pagina unica`,
            actual: "instancia ausente",
            fix: "montar o frame com instancias dos componentes gerados, nao copia solta",
          },
        );
      }
    }
  }

  return { ok: failures.length === 0, failures };
}

// ---------------------------------------------------------------------------
// Captura pro modelo novo: uma captura por breakpoint (nunca por
// combinacao tema x idioma x estado); estado de componente reativo e
// variante capturada do componente, nao tela. Determinismo: contexto
// fresco e reset de estado persistido antes das acoes, espera de
// fonte com teto.
// ---------------------------------------------------------------------------

export function capturePlan(site: SiteInput): CapturePlan {
  // "wide" e o nome historico do breakpoint pc nos labs.
  const declared = new Set(
    site.breakpoints.map((entry) =>
      entry.name === "wide" ? "pc" : entry.name,
    ),
  );
  const componentStates: { [component: string]: string[] } = {};
  for (const component of site.components) {
    componentStates[component.name] = component.variants.map(
      (variant) => variant.name,
    );
  }
  return {
    captures: PAGE_BREAKPOINTS.filter((breakpoint) =>
      declared.has(breakpoint),
    ).map((breakpoint) => ({ breakpoint, route: site.route })),
    componentStates,
    fontWaitTimeoutMs: 5000,
    resetStateBeforeActions: true,
    freshContextPerCapture: true,
  };
}

function firstDivergence(
  expected: JsonValue,
  actual: JsonValue,
  path: string,
): string | null {
  if (expected === actual) return null;
  if (Array.isArray(expected) && Array.isArray(actual)) {
    const length = Math.max(expected.length, actual.length);
    for (let index = 0; index < length; index += 1) {
      const found = firstDivergence(
        expected[index] ?? null,
        actual[index] ?? null,
        `${path}[${index}]`,
      );
      if (found !== null) return found;
    }
    return null;
  }
  if (isJsonObject(expected) && isJsonObject(actual)) {
    const keys = [
      ...new Set([...Object.keys(expected), ...Object.keys(actual)]),
    ].sort();
    for (const key of keys) {
      const found = firstDivergence(
        expected[key] ?? null,
        actual[key] ?? null,
        path === "" ? key : `${path}.${key}`,
      );
      if (found !== null) return found;
    }
    return null;
  }
  return `${path === "" ? "(raiz)" : path}: esperado ${JSON.stringify(expected)}, obtido ${JSON.stringify(actual)}`;
}

export function compareCaptures(
  expected: JsonValue,
  actual: JsonValue,
): CaptureComparison {
  const divergence = firstDivergence(expected, actual, "");
  return divergence === null ? { ok: true } : { ok: false, divergence };
}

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

// ---------------------------------------------------------------------------
// Emissao do modelo novo + seguranca + CLI: nomes do export so em
// ingles, residuo legado em portugues sai na promocao, falha no meio
// nao deixa .fig valido pela metade, segredo/licenca bloqueiam antes
// de escrever, e a emissao recusa a saida do build do motor.
// ---------------------------------------------------------------------------

import { existsSync } from "node:fs";
import { join } from "node:path";
import type {
  BuildResult,
  EmitOptions,
  EmitResult,
  LicenseAsset,
  LicenseVerdict,
} from "../vtypes/components-first.js";
import { redistributionGate, scanArtifact } from "./security.js";

const EXPORT_ARTIFACTS = [
  "briefingjs.fig",
  "palette/",
  "screenshots/",
  "report.md",
  "report.pdf",
  "proof.txt",
  "theme.json",
  "bundle-graph.json",
  "bundle.json",
  "reference.json",
  "fig-node-map.json",
  "compare-report.json",
  "compare-report.md",
  "briefingjs-manifest.json",
];

const LEGACY_ARTIFACTS = new Set([
  "paleta/",
  "paleta",
  "prova.txt",
  "relatorio.md",
  "relatorio.pdf",
  "briefing.fig",
]);

const ENGINE_OUTPUT_DIRS = new Set([".output", ".next", "dist", "build"]);

export function emitPlan(
  plan: GenerationPlan,
  options: EmitOptions = {},
): EmitResult {
  const outputDir = options.outputDir;
  if (outputDir !== undefined) {
    const base = outputDir.replace(/\/+$/, "").split("/").pop() ?? outputDir;
    if (ENGINE_OUTPUT_DIRS.has(base)) {
      throw new Error(
        `emissao recusa escrever na saida do build do motor: ${outputDir}`,
      );
    }
  }
  const artifacts = [
    ...new Set([
      ...EXPORT_ARTIFACTS,
      ...(options.existingArtifacts ?? []).filter(
        (name) => !LEGACY_ARTIFACTS.has(name),
      ),
    ]),
  ];
  const failures: string[] = [];
  const verdict = validateGenerationPlan(plan);
  if (!verdict.ok) {
    failures.push(...verdict.failures.map((failure) => failure.message));
  }
  for (const artifact of options.artifacts ?? []) {
    for (const finding of scanArtifact(artifact)) {
      if (finding.severity === "blocking") failures.push(finding.message);
    }
  }
  if (options.failAt !== undefined) {
    failures.push(`falha simulada na etapa ${options.failAt} da emissao`);
  }
  const ok = failures.length === 0;
  return {
    ok,
    figFileName: "briefingjs.fig",
    // Quarentena: so promove (escreve o .fig) com tudo verde; falha
    // no meio descarta sem deixar .fig valido pela metade.
    figWritten: ok,
    artifacts,
    failures,
  };
}

export function licenseGate(assets: LicenseAsset[]): LicenseVerdict {
  const gate = redistributionGate(
    assets.map((asset) => ({ path: asset.path, origin: asset.origin })),
  );
  return {
    ok: gate.allowed,
    failures: gate.findings
      .filter((finding) => finding.severity === "blocking")
      .map((finding) => finding.message),
  };
}

export function cliHelp(): string {
  return [
    "briefingjs — extensao dos sistemas de build: builda o site e, junto, o Figma",
    "",
    "Uso:",
    "  briefingjs init [folder]     descobre builder/sites e grava briefingjs.json",
    "  briefingjs doctor [folder]   diagnostico legivel",
    "  briefingjs build [folder]    build normal intacto + briefingjs.fig (componentes primeiro, pagina unica)",
    "  briefingjs validate [folder] comparador com reference sobre artifacts existentes",
    "  briefingjs merge name=folder um .fig so com uma pagina por lab/route/stack",
  ].join("\n");
}

export async function runBuild(options: {
  root: string;
}): Promise<BuildResult> {
  const root = options.root;
  if (!existsSync(root)) {
    return {
      exitCode: 1,
      message: `build sem projeto detectavel: pasta nao existe: ${root}`,
    };
  }
  if (
    !existsSync(join(root, "package.json")) &&
    !existsSync(join(root, "index.html"))
  ) {
    return {
      exitCode: 1,
      message: `build sem projeto detectavel em ${root}: sem package.json nem index.html`,
    };
  }
  const detection = detectProject(root);
  return {
    exitCode: 0,
    message: `projeto detectado: framework ${detection.framework}, builder ${detection.builder}, ${detection.libs.length} libs`,
  };
}

// ---------------------------------------------------------------------------
// Ponte bundle real -> plano: a captura antiga entrega tela por
// combinacao (breakpoint x tema x idioma x estado); o plano novo
// consome os eixos separados. O que o bundle nao prova (estado como
// tela, animacao sem duracao/easing) vira limitacao nomeada, nunca
// variante/interacao inventada.
// ---------------------------------------------------------------------------

function breakpointNameOf(screen: Screen): string {
  const base = screen.size.name.split("·")[0] ?? screen.size.name;
  return base === "wide" ? "pc" : base;
}

function layerNameOf(node: CaptureNode): string {
  return node.component ?? node.id ?? node.classes[0] ?? node.tag;
}

function modelLayers(root: CaptureNode): string[] {
  const layers: string[] = [];
  const seen = new Set<string>();
  const stack: CaptureNode[] = [root];
  while (stack.length > 0) {
    const node = stack.pop();
    if (node === undefined) break;
    const name = layerNameOf(node);
    if (!seen.has(name)) {
      seen.add(name);
      layers.push(name);
    }
    for (let index = node.children.length - 1; index >= 0; index -= 1) {
      const child = node.children[index];
      if (child !== undefined) stack.push(child);
    }
  }
  return layers;
}

function bundleTokens(bundle: CaptureBundle): SiteToken[] {
  const libraryVars = new Set(bundle.theme.libraryVars ?? []);
  const names = [
    ...new Set([
      ...Object.keys(bundle.theme.light),
      ...Object.keys(bundle.theme.dark),
    ]),
  ].sort();
  return names.map((name) => ({
    name,
    ...(bundle.theme.light[name] !== undefined
      ? { light: bundle.theme.light[name] }
      : {}),
    ...(bundle.theme.dark[name] !== undefined
      ? { dark: bundle.theme.dark[name] }
      : {}),
    origin: libraryVars.has(name) ? ("library" as const) : ("project" as const),
  }));
}

function findNode(
  root: CaptureNode,
  predicate: (node: CaptureNode) => boolean,
): CaptureNode | null {
  if (predicate(root)) return root;
  for (const child of root.children) {
    const found = findNode(child, predicate);
    if (found) return found;
  }
  return null;
}

function tabVariants(screens: Screen[]): string[] {
  const tabs: string[] = [];
  for (const screen of screens) {
    const list = findNode(
      screen.root,
      (node) => node.attributes?.role === "tablist",
    );
    if (!list) continue;
    for (const child of list.children) {
      const tab = child.attributes?.["data-aba"];
      if (tab && !tabs.includes(tab)) tabs.push(tab);
    }
    if (tabs.length > 0) break;
  }
  return tabs;
}

function bundleComponents(
  bundle: CaptureBundle,
  screens: Screen[],
): SiteComponent[] {
  const byName = new Map<string, { width: number; component: SiteComponent }>();
  for (const component of bundle.components) {
    const name = semanticComponentName(component.model) ?? component.name;
    if (
      semanticComponentName(component.model) === null &&
      name !== component.name
    ) {
      continue;
    }
    // Lixo conhecido da deteccao antiga nao entra nem renomeado.
    if (
      /^(Inicio|Topo|RodapeComBloco|MonacoAriaContainer)/.test(
        component.name,
      ) &&
      semanticComponentName(component.model) === null
    ) {
      continue;
    }
    const layers = modelLayers(component.model);
    // Variante de classe (vs-dark, controles-visiveis) nao e
    // variante de aba: so o Playground tem variantes de estado.
    const variantNames =
      name === "Playground" &&
      component.variants !== undefined &&
      component.variants.length > 0
        ? component.variants
        : ["default"];
    const width = component.model.rect?.width ?? 0;
    const existing = byName.get(name);
    if (!existing || width > existing.width) {
      byName.set(name, {
        width,
        component: {
          name,
          variants: variantNames.map((variant) => ({
            name: variant,
            layers: [...layers],
          })),
        },
      });
    }
  }
  // Playground nasce do tablist capturado mesmo quando a deteccao
  // antiga o engoliu dentro do main: variantes sao as abas reais.
  const tabs = tabVariants(screens);
  if (tabs.length > 1) {
    const section = screens
      .map((screen) =>
        findNode(
          screen.root,
          (node) =>
            node.classes.includes("playground") || node.id === "playground",
        ),
      )
      .find((node) => node !== null);
    const layers = section ? modelLayers(section) : ["playground/root"];
    byName.set("Playground", {
      width: section?.rect?.width ?? 0,
      component: {
        name: "Playground",
        variants: tabs.map((name) => ({ name, layers: [...layers] })),
      },
    });
  }
  return [...byName.values()].map((entry) => entry.component);
}

// Timing da troca de aba vem do codigo capturado (transition do
// botao da aba), nunca inventado. Captura com reduced-motion zera
// a duracao: sem timing provado, limitacao nomeada e nenhuma
// interacao fingida.
export interface BundleCssSource {
  path?: string;
  css: string;
}

// Timing da aba no CSS do codigo: a captura roda com
// reduced-motion e zera a transition computada, mas a regra
// .playground .tabs button do projeto declara duracao/easing.
// Bloco @media reduced-motion nao e a regra base: fora da busca.
function tabTimingFromCss(
  cssSources: BundleCssSource[],
): { durationMs: number; easing?: string } | null {
  for (const source of cssSources) {
    const withoutReduced = source.css.replace(
      /@media[^{]*prefers-reduced-motion[^{]*\{(?:[^{}]|\{[^{}]*\})*\}/g,
      "",
    );
    const rule = withoutReduced.match(
      /\.playground\s+\.tabs\s+button\s*\{([^}]*)\}/,
    );
    if (!rule) continue;
    const transition = (rule[1] ?? "").match(/transition\s*:\s*([^;]+);/);
    if (!transition) continue;
    const first = (transition[1] ?? "").split(",")[0] ?? "";
    const duration = first.match(/(\d+(?:\.\d+)?)(ms|s)\b/);
    if (!duration) continue;
    const value = Number.parseFloat(duration[1] ?? "0");
    const durationMs = Math.round(duration[2] === "s" ? value * 1000 : value);
    if (!(durationMs > 0)) continue;
    const easing = first.match(
      /cubic-bezier\([^)]*\)|ease-in-out|ease-out|ease-in|ease|linear/,
    )?.[0];
    return { durationMs, ...(easing ? { easing } : {}) };
  }
  return null;
}

function bundleAnimations(
  screens: Screen[],
  limitations: string[],
  cssSources: BundleCssSource[] = [],
): SiteInput["animations"] {
  const tabs = tabVariants(screens);
  if (tabs.length < 2) return [];
  let durationMs: number | undefined;
  let easing: string | undefined;
  for (const screen of screens) {
    const button = findNode(
      screen.root,
      (node) => node.attributes?.["data-aba"] !== undefined,
    );
    const raw = button?.styles["transition-duration"]?.split(",")[0]?.trim();
    if (!raw) continue;
    const parsed = raw.endsWith("ms")
      ? Number.parseFloat(raw)
      : raw.endsWith("s")
        ? Number.parseFloat(raw) * 1000
        : Number.NaN;
    if (Number.isFinite(parsed) && parsed > 0) {
      durationMs = Math.round(parsed);
      easing = button?.styles["transition-timing-function"]
        ?.split(",")[0]
        ?.trim();
      break;
    }
  }
  let source = "transition capturada do botao da aba";
  if (durationMs === undefined) {
    const fromCss = tabTimingFromCss(cssSources);
    if (fromCss) {
      durationMs = fromCss.durationMs;
      easing = fromCss.easing;
      source = "transition da regra .playground .tabs button no CSS do codigo";
    }
  }
  if (durationMs === undefined) {
    limitations.push(
      "troca de aba do Playground sem duracao/easing capturados (reduced-motion zera transition na captura): Smart Animate nao inventado, timing precisa vir da analise do CSS do codigo",
    );
    return [];
  }
  return [
    {
      name: "playground-tab",
      trigger: "click",
      from: tabs[0] as string,
      to: tabs[1] as string,
      durationMs,
      ...(easing ? { easing } : {}),
      source,
    },
  ];
}

// Texto que muda entre idiomas na mesma posicao da arvore (mesmo
// breakpoint/tema, sem estado) e string traduzivel: vira variavel da
// colecao locale. Texto igual nos idiomas e literal invariante.
interface BundleStrings {
  strings: SiteString[];
  // Chaves por caminho de camada, na ordem da caminhada: o no do
  // payload liga no stringKey da mesma posicao, sem casar por texto.
  keysByPath: Map<string, string[]>;
}

function bundleStrings(
  screens: Screen[],
  locales: string[],
  limitations: string[],
): BundleStrings {
  const empty: BundleStrings = { strings: [], keysByPath: new Map() };
  if (locales.length < 2) return empty;
  const baseLocale = locales[0];
  if (baseLocale === undefined) return empty;
  const plain = screens.filter((screen) => screen.state === undefined);
  const base = plain.find((screen) => screen.language === baseLocale);
  if (base === undefined) return empty;
  const peers = new Map<string, Screen>();
  for (const locale of locales.slice(1)) {
    const peer = plain.find(
      (screen) =>
        screen.language === locale &&
        breakpointNameOf(screen) === breakpointNameOf(base) &&
        screen.themeName === base.themeName,
    );
    if (peer === undefined) {
      limitations.push(
        `sem tela ${locale} pareada com ${baseLocale} em ${breakpointNameOf(base)}: strings desse idioma nao derivadas`,
      );
    } else {
      peers.set(locale, peer);
    }
  }
  const strings: SiteString[] = [];
  const keysByPath = new Map<string, string[]>();
  const usedKeys = new Map<string, number>();
  // Identidade do no e o caminho indexado por irmao: paineis irmaos
  // com o mesmo nome de camada (tab-painel/pg-titulo) sao nos
  // distintos; sem o indice, a string de um painel oculto ligava no
  // titulo visivel do outro. bundleNodes usa a mesma construcao.
  const walk = (
    node: CaptureNode,
    peerNodes: Map<string, CaptureNode>,
    here: string,
  ): void => {
    const text = node.text?.trim();
    if (text !== undefined && text !== "") {
      const values: { [locale: string]: string } = { [baseLocale]: text };
      let differs = false;
      for (const [locale, peer] of peerNodes) {
        const peerText = peer.text?.trim();
        if (peerText !== undefined && peerText !== "") {
          values[locale] = peerText;
          if (peerText !== text) differs = true;
        }
      }
      if (differs && Object.keys(values).length === locales.length) {
        const count = (usedKeys.get(here) ?? 0) + 1;
        usedKeys.set(here, count);
        const key = count === 1 ? here : `${here}#${count}`;
        strings.push({ key, values });
        const queue = keysByPath.get(here) ?? [];
        queue.push(key);
        keysByPath.set(here, queue);
      }
    }
    node.children.forEach((child, index) => {
      const childPeers = new Map<string, CaptureNode>();
      for (const [locale, peer] of peerNodes) {
        const peerChild = peer.children[index];
        if (peerChild !== undefined) childPeers.set(locale, peerChild);
      }
      walk(child, childPeers, `${here}/${layerNameOf(child)}[${index}]`);
    });
  };
  walk(
    base.root,
    new Map([...peers].map(([locale, peer]) => [locale, peer.root])),
    layerNameOf(base.root),
  );
  return { strings, keysByPath };
}

// Payload dos nos a partir da tela base (pc, idioma base, sem
// estado) caminhada em paralelo com a mesma tela no tema escuro:
// cor que muda entre temas e casa com o par light/dark de um token
// do projeto vira fill ligado a variavel; cor igual nos dois temas
// e constante do elemento; cor de tema sem token (ou token ambiguo)
// fica literal com limitacao nomeada e o gate variable.color morde.
// Cor herdada nao vira paint proprio: so entra se o no tem texto ou
// a cor difere do pai.
const FILL_PROPERTIES = ["color", "background-color"] as const;

type ParsedColor = { r: number; g: number; b: number; a: number };

function sameColor(a: ParsedColor | null, b: ParsedColor | null): boolean {
  return (
    a !== null &&
    b !== null &&
    a.r === b.r &&
    a.g === b.g &&
    a.b === b.b &&
    a.a === b.a
  );
}

function bundleNodes(
  screens: Screen[],
  tokens: SiteToken[],
  keysByPath: Map<string, string[]>,
  limitations: string[],
): PlanNode[] {
  const plain = screens.filter((screen) => screen.state === undefined);
  const base =
    plain.find(
      (screen) =>
        breakpointNameOf(screen) === "pc" && screen.themeName === "light",
    ) ??
    plain.find((screen) => screen.themeName === "light") ??
    plain[0];
  if (base === undefined) return [];
  const peer = plain.find(
    (screen) =>
      screen !== base &&
      screen.themeName === "dark" &&
      breakpointNameOf(screen) === breakpointNameOf(base) &&
      screen.language === base.language,
  );
  if (peer === undefined && base.themeName === "light") {
    limitations.push(
      "sem tela dark pareada com a base: constante de cor nao provada, fill sem token fica literal",
    );
  }
  const projectTokens = tokens
    .filter((token) => token.origin !== "library")
    .map((token) => ({
      name: token.name,
      light: parseColor(token.light),
      dark: parseColor(token.dark),
    }))
    .filter((token) => token.light !== null || token.dark !== null);

  const nodes: PlanNode[] = [];
  const unmatched: string[] = [];
  let hiddenSkipped = 0;
  let libraryColors = 0;
  const walk = (
    node: CaptureNode,
    peerNode: CaptureNode | undefined,
    here: string,
    parentColor: string | undefined,
    inLibrary = false,
  ): void => {
    // Tema de biblioteca (Monaco vs/vs-dark, xterm) nao e token do
    // projeto: cor literal dele e constante da biblioteca, nomeada
    // como limitacao, e nao bloqueia a emissao fiel do site.
    const library =
      inLibrary ||
      node.classes.some((name) => /^(monaco|xterm|vscode)-/.test(name)) ||
      node.classes.includes("vs") ||
      node.classes.includes("vs-dark");
    if (node.hidden === true) {
      hiddenSkipped += 1;
      return;
    }
    const segment = layerNameOf(node);
    const fills: NodeFill[] = [];
    for (const property of FILL_PROPERTIES) {
      const lightValue = node.styles[property];
      if (lightValue === undefined) continue;
      const light = parseColor(lightValue);
      if (light !== null && light.a === 0) continue;
      if (
        property === "color" &&
        parentColor === lightValue &&
        (node.text === undefined || node.text.trim() === "")
      ) {
        continue;
      }
      const darkValue = peerNode?.styles[property];
      const dark = parseColor(darkValue);
      const changes =
        peer !== undefined &&
        !sameColor(light, dark) &&
        lightValue !== darkValue;
      if (!changes && peer !== undefined) {
        fills.push({ property, color: lightValue, constant: true });
        continue;
      }
      // Token com alfa aplicado (color-mix/opacity): RGB casa nos
      // dois temas e a razao de alfa e a mesma; o fill liga na
      // variavel e a razao vira opacity do paint. Razao diferente
      // entre temas nao e o mesmo token aplicado: nao casa.
      const alphaRatio = (
        color: ParsedColor | null,
        tokenColor: ParsedColor | null,
      ): number | null => {
        if (color === null || tokenColor === null || tokenColor.a === 0) {
          return null;
        }
        if (
          color.r !== tokenColor.r ||
          color.g !== tokenColor.g ||
          color.b !== tokenColor.b
        ) {
          return null;
        }
        const ratio = color.a / tokenColor.a;
        return ratio <= 1.001 ? Math.round(ratio * 1000) / 1000 : null;
      };
      const matches = projectTokens.flatMap((token) => {
        const lightRatio = alphaRatio(light, token.light);
        if (lightRatio === null) return [];
        if (peer !== undefined) {
          const darkRatio = alphaRatio(dark, token.dark);
          if (darkRatio === null || Math.abs(darkRatio - lightRatio) > 0.001) {
            return [];
          }
        }
        return [{ name: token.name, opacity: lightRatio }];
      });
      // Token exato (razao 1, alfa ja declarado nele) vence token
      // opaco escalado pelo alfa do no; ambiguidade so entre
      // candidatos da mesma razao vencedora.
      const bestRatio = Math.max(...matches.map((entry) => entry.opacity), 0);
      const winners = matches.filter(
        (entry) => Math.abs(entry.opacity - bestRatio) <= 0.001,
      );
      const match = winners.length === 1 ? winners[0] : undefined;
      if (match !== undefined) {
        fills.push({
          property,
          variable: match.name,
          ...(match.opacity < 1 ? { opacity: match.opacity } : {}),
        });
      } else if (library) {
        fills.push({ property, color: lightValue, constant: true });
        libraryColors += 1;
      } else {
        fills.push({ property, color: lightValue });
        unmatched.push(
          `${here} ${property}: ${lightValue} -> ${darkValue ?? "(sem dark)"}${
            winners.length > 1
              ? ` (token ambiguo: ${winners.map((token) => token.name).join(", ")})`
              : ""
          }`,
        );
      }
    }
    const text = node.text?.trim();
    const stringKey =
      text !== undefined && text !== ""
        ? keysByPath.get(here)?.shift()
        : undefined;
    const display = node.styles.display ?? "";
    nodes.push({
      id: here,
      name: segment,
      ...(fills.length > 0 ? { fills } : {}),
      ...(text !== undefined && text !== ""
        ? {
            text: stringKey !== undefined ? { stringKey } : { value: text },
          }
        : {}),
      layout: {
        mode:
          display === "flex" ||
          display === "inline-flex" ||
          display === "grid" ||
          display === "inline-grid"
            ? "auto"
            : "fixed",
        ...(node.styles["flex-direction"] !== undefined
          ? { direction: node.styles["flex-direction"] }
          : {}),
        ...(node.rect !== undefined
          ? { width: node.rect.width, height: node.rect.height }
          : {}),
        ...(node.styles.overflow !== undefined
          ? { overflow: node.styles.overflow }
          : {}),
      },
    });
    node.children.forEach((child, index) => {
      walk(
        child,
        peerNode?.children[index],
        `${here}/${layerNameOf(child)}[${index}]`,
        node.styles.color,
        library,
      );
    });
  };
  walk(base.root, peer?.root, layerNameOf(base.root), undefined);
  if (libraryColors > 0) {
    limitations.push(
      `${libraryColors} cor(es) de tema de biblioteca (Monaco/xterm) como constante literal: fora da paleta do projeto, sem bloquear a emissao`,
    );
  }
  if (unmatched.length > 0) {
    limitations.push(
      `${unmatched.length} cor(es) de tema sem token do projeto (fill literal, gate variable.color reprova): ${unmatched.slice(0, 5).join("; ")}${unmatched.length > 5 ? "; ..." : ""}`,
    );
  }
  if (hiddenSkipped > 0) {
    limitations.push(
      `${hiddenSkipped} subarvore(s) oculta(s) fora do payload: estado fechado vira variante, nao no da pagina`,
    );
  }
  return nodes;
}

export function siteInputFromBundle(
  bundle: CaptureBundle,
  route?: string,
  cssSources: BundleCssSource[] = [],
): BundleSiteInput {
  const targetRoute = route ?? bundle.screens[0]?.route;
  const screens = bundle.screens.filter(
    (screen) => screen.route === targetRoute,
  );
  if (targetRoute === undefined || screens.length === 0) {
    throw new Error(
      `bundle sem tela da rota ${targetRoute ?? "(nenhuma)"}: plano nao deriva de bundle vazio`,
    );
  }
  const limitations: string[] = [];

  const breakpointWidths = new Map<string, number>();
  for (const screen of screens) {
    const name = breakpointNameOf(screen);
    if (!breakpointWidths.has(name)) {
      breakpointWidths.set(name, screen.size.width);
    }
  }
  const breakpoints = [...PAGE_BREAKPOINTS, ...breakpointWidths.keys()]
    .filter(
      (name, index, all) =>
        breakpointWidths.has(name) && all.indexOf(name) === index,
    )
    .map((name) => ({ name, width: breakpointWidths.get(name) ?? 0 }));

  const themes = (["light", "dark"] as ThemeMode[]).filter((theme) =>
    screens.some((screen) => screen.themeName === theme),
  );
  const locales = [
    ...new Set(
      screens
        .map((screen) => screen.language)
        .filter((language): language is string => language !== undefined),
    ),
  ];

  const states = [
    ...new Set(
      screens
        .map((screen) => screen.state)
        .filter((state): state is string => state !== undefined),
    ),
  ];
  for (const state of states) {
    limitations.push(
      `estado ${state} capturado como tela: variante de componente ainda nao derivada do bundle (captura por componente pendente)`,
    );
  }
  for (const animation of bundle.analysis?.css.animations ?? []) {
    limitations.push(
      `animacao ${animation} sem duracao/easing no bundle: interacao Smart Animate nao inventada (timing vem do codigo)`,
    );
  }

  const tokens = bundleTokens(bundle);
  const { strings, keysByPath } = bundleStrings(screens, locales, limitations);
  return {
    site: {
      route: targetRoute,
      breakpoints,
      themes,
      locales,
      tokens,
      strings,
      components: bundleComponents(bundle, screens),
      animations: bundleAnimations(screens, limitations, cssSources),
      nodes: bundleNodes(screens, tokens, keysByPath, limitations),
    },
    limitations,
  };
}
