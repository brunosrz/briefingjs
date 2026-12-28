// Encaixe Vite puro (sem Nitro) e HTML/CSS/JS vanilla.
//
// O plugin é o mesmo `briefingjs()` de nitro.ts: sem Nitro no
// projeto, quem dispara é o hook `buildApp` (order post) do Vite,
// depois que os environments buildaram e o dist/ está pronto —
// build normal intacto, Figma como saída adicional na mesma
// rodada. Vanilla não tem build: a pasta é o artefato, servida
// como está, e o Figma sai na pasta de saída.
//
// Captura (rotas/temas/idiomas/estados/estabilidade/determinismo)
// é a mesma do encaixe Nitro: vanilla descobre rota pelo crawl de
// links internos do HTML servido; Vite puro soma o crawl sobre o
// dist/ servido (SPA linka no HTML/JS renderizado). --rotas e
// routes na config continuam override nos dois casos.

import type {
  BuildProductionOptions,
  ProductionServer,
  ResolvedSite,
} from "../core/contracts.js";
import type { ViteState } from "../vtypes/builders.js";
import {
  type BuilderHandler,
  builderPlan,
  configFilesOf,
  evidenceOf,
  hasDependency,
  scriptOf,
} from "./common.js";
import { buildProduction as buildProductionCompartilhado } from "./nitro.js";

export {
  type BriefingDevReloadPlugin,
  type BriefingPluginOptions,
  briefingjs,
  briefingjsDevReload,
  type CaptureResult,
  type CaptureSummary,
  captureDoctor,
  captureHash,
  captureProduction,
  type DiscoveredRoutes,
  discoverRoutes,
  extractLinksFromHtml,
  inventoryEngine,
  normalizeRoute,
  type PlannedScreen,
  planScreens,
  routesFromEngineOutput,
  screenSignature,
  signatureDivergence,
  variantUrl,
} from "./nitro.js";

/**
 * Build real do Vite (`bun run build` ou override) + dist/ servido.
 * Pra site vanilla, sem build: serve a pasta intacta.
 */
export async function buildProduction(
  site: ResolvedSite,
  options: BuildProductionOptions = {},
): Promise<ProductionServer> {
  const servidor = await buildProductionCompartilhado(site, options);
  if (site.builder === "vite") {
    servidor.limitations.push(
      "Vite puro: reference capturado do dist/ servido estaticamente (fallback SPA); SSR não se aplica",
    );
  }
  if (
    site.builder === "remix" ||
    site.builder === "solid" ||
    site.builder === "qwik" ||
    site.builder === "vinext"
  ) {
    servidor.limitations.push(
      `${site.builder}: detectado sem encaixe provado (ver limitação nomeada do runner)`,
    );
  }
  if (site.builder === "html") {
    servidor.limitations.push(
      "vanilla: routes pelo crawl de links internos do HTML servido (teto em capture.routes); página sem link de input só entra via routes/--routes",
    );
  }
  return servidor;
}

export const viteBuilder = { id: "vite" as const, buildProduction };
export const htmlBuilder = { id: "html" as const, buildProduction };

/** Registry handler (detect/extract/emit) for plain Vite. */
export const viteBuilderHandler: BuilderHandler<ViteState> = {
  kind: "vite",
  priority: 80,
  labs: [
    "tanstack (with Nitro)",
    "astro/qwik/solid/svelte/vinext (underneath)",
  ],
  detect: (evidence) =>
    hasDependency(evidence, "vite") !== null ||
    configFilesOf(evidence, ["vite.config"]).length > 0,
  extract: (evidence) => ({
    kind: "vite",
    plugins: Object.keys(evidence.dependencies).filter(
      (dep) => dep.includes("vite") && dep !== "vite",
    ),
    configFiles: configFilesOf(evidence, ["vite.config"]),
    outputDirs: ["dist"],
    buildCommand: scriptOf(evidence, "build") ?? "vite build",
    devCommand: scriptOf(evidence, "dev"),
    evidence: evidenceOf(evidence, ["vite"], ["vite.config"]),
    proven: true,
    limitations: [],
    labs: [
      "tanstack (with Nitro)",
      "astro/qwik/solid/svelte/vinext (underneath)",
    ],
  }),
  emit: (state) => builderPlan(state),
  buildProduction,
};
