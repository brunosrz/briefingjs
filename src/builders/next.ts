// Encaixe Next: build real (`bun run build`) + artefato servido
// (`next start` sobre o .next, ou out/ estático quando o projeto
// exporta estático). Limitação declared: ainda não há plugin
// dentro do build do Next (next.config) — o junto aqui é a mesma
// rodada da CLI, com o build normal intacto e o Figma ao lado.
// Nuxt/Astro/SvelteKit/Angular usam o mesmo runner genérico
// (build + .output/dist) até ganharem encaixe próprio provado.

import type {
  BuildProductionOptions,
  ProductionServer,
  ResolvedSite,
} from "../core/contracts.js";
import { buildProduction as buildProductionCompartilhado } from "./nitro.js";

export async function buildProduction(
  site: ResolvedSite,
  options: BuildProductionOptions = {},
): Promise<ProductionServer> {
  const servidor = await buildProductionCompartilhado(site, options);
  servidor.limitations.push(
    "Next: sem plugin no next.config nesta rodada; build normal + captureMode do artefato na mesma rodada da CLI",
  );
  return servidor;
}

export const nextBuilder = { id: "next" as const, buildProduction };
/** vinext é Next-compatível, mas encaixe próprio não provado. */
export const vinextBuilder = { id: "vinext" as const, buildProduction };
export const remixBuilder = { id: "remix" as const, buildProduction };
export const solidBuilder = { id: "solid" as const, buildProduction };
export const qwikBuilder = { id: "qwik" as const, buildProduction };
