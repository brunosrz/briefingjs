// Encaixe Vite puro (sem Nitro) e HTML/CSS/JS vanilla.
//
// O plugin é o mesmo `briefingjs()` de nitro.ts: sem Nitro no
// projeto, quem dispara é o hook `buildApp` (order post) do Vite,
// depois que os environments buildaram e o dist/ está pronto —
// build normal intacto, Figma como saída adicional na mesma
// rodada. Vanilla não tem build: a pasta é o artefato, servida
// como está, e o Figma sai na pasta de saída.

import type {
  BuildProductionOptions,
  ProductionServer,
  ResolvedSite,
} from "../core/contracts.js";
import { buildProduction as buildProductionCompartilhado } from "./nitro.js";

export { briefingjs, type BriefingPluginOptions } from "./nitro.js";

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
      "Vite puro: gabarito capturado do dist/ servido estaticamente (fallback SPA); SSR não se aplica",
    );
  }
  return servidor;
}

export const viteBuilder = { id: "vite" as const, buildProduction };
export const htmlBuilder = { id: "html" as const, buildProduction };
