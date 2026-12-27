// Central registry of builder handlers, declared priority
// (lowest first): specific engines before the generic Vite they
// ride on, orchestrators (Nx/Turborepo/SCons) last. Existing
// runners are reused, not replaced: nitro.ts/vite.ts/next.ts
// keep their buildProduction and gain a registry handler.

import type {
  BuilderKind,
  BuilderPlan,
  BuilderState,
} from "../vtypes/builders.js";
import type { ProjectEvidence } from "../vtypes/frameworks.js";
import { angularBuilderHandler } from "./angular.js";
import { astroBuilderHandler } from "./astro.js";
import { cloudflareWorkersBuilderHandler } from "./cloudflare-workers.js";
import type { BuilderHandler } from "./common.js";
import { denoBuilderHandler } from "./deno.js";
import { esbuildBuilderHandler } from "./esbuild.js";
import { expressBuilderHandler } from "./express.js";
import { fastifyBuilderHandler } from "./fastify.js";
import { honoBuilderHandler } from "./hono.js";
import { htmlBuilderHandler } from "./html.js";
import { lernaBuilderHandler } from "./lerna.js";
import { nextBuilderHandler } from "./next.js";
import { nitroBuilderHandler } from "./nitro.js";
import { nuxtBuilderHandler } from "./nuxt.js";
import { nxBuilderHandler } from "./nx.js";
import { parcelBuilderHandler } from "./parcel.js";
import { qwikBuilderHandler } from "./qwik.js";
import { remixBuilderHandler } from "./remix.js";
import { rolldownBuilderHandler } from "./rolldown.js";
import { rollupBuilderHandler } from "./rollup.js";
import { rspackBuilderHandler } from "./rspack.js";
import { sconsBuilderHandler } from "./scons.js";
import { solidBuilderHandler } from "./solid.js";
import { sveltekitBuilderHandler } from "./sveltekit.js";
import { turbopackBuilderHandler } from "./turbopack.js";
import { turborepoBuilderHandler } from "./turborepo.js";
import { vinextBuilderHandler } from "./vinext.js";
import { viteBuilderHandler } from "./vite.js";
import { webpackBuilderHandler } from "./webpack.js";

export { angularBuilderHandler } from "./angular.js";
export { astroBuilderHandler } from "./astro.js";
export { cloudflareWorkersBuilderHandler } from "./cloudflare-workers.js";
export type { BuilderHandler, BuildProductionFn } from "./common.js";
export { denoBuilderHandler } from "./deno.js";
export { esbuildBuilderHandler } from "./esbuild.js";
export { expressBuilderHandler } from "./express.js";
export { fastifyBuilderHandler } from "./fastify.js";
export { honoBuilderHandler } from "./hono.js";
export { htmlBuilderHandler } from "./html.js";
export { lernaBuilderHandler } from "./lerna.js";
export { nextBuilderHandler } from "./next.js";
export { nitroBuilderHandler } from "./nitro.js";
export { nuxtBuilderHandler } from "./nuxt.js";
export { nxBuilderHandler } from "./nx.js";
export { parcelBuilderHandler } from "./parcel.js";
export { qwikBuilderHandler } from "./qwik.js";
export { remixBuilderHandler } from "./remix.js";
export { rolldownBuilderHandler } from "./rolldown.js";
export { rollupBuilderHandler } from "./rollup.js";
export { rspackBuilderHandler } from "./rspack.js";
export { sconsBuilderHandler } from "./scons.js";
export { solidBuilderHandler } from "./solid.js";
export { sveltekitBuilderHandler } from "./sveltekit.js";
export { turbopackBuilderHandler } from "./turbopack.js";
export { turborepoBuilderHandler } from "./turborepo.js";
export { vinextBuilderHandler } from "./vinext.js";
export { viteBuilderHandler } from "./vite.js";
export { webpackBuilderHandler } from "./webpack.js";

export interface AnyBuilderHandler {
  kind: BuilderKind;
  priority: number;
  labs: readonly string[];
  detect: (evidence: ProjectEvidence) => boolean;
  extract: (evidence: ProjectEvidence) => BuilderState;
  emit: (state: BuilderState) => BuilderPlan;
}

function adapt<State extends BuilderState>(
  handler: BuilderHandler<State>,
): AnyBuilderHandler {
  return {
    kind: handler.kind,
    priority: handler.priority,
    labs: handler.labs,
    detect: handler.detect,
    extract: handler.extract,
    emit: (state) => {
      if (state.kind !== handler.kind)
        throw new Error(
          `builder handler ${handler.kind} received ${state.kind} state`,
        );
      return handler.emit(state as State);
    },
  };
}

export const BUILDER_HANDLERS: readonly AnyBuilderHandler[] = Object.freeze(
  [
    adapt(vinextBuilderHandler),
    adapt(nextBuilderHandler),
    adapt(nitroBuilderHandler),
    adapt(remixBuilderHandler),
    adapt(nuxtBuilderHandler),
    adapt(angularBuilderHandler),
    adapt(astroBuilderHandler),
    adapt(qwikBuilderHandler),
    adapt(solidBuilderHandler),
    adapt(sveltekitBuilderHandler),
    adapt(viteBuilderHandler),
    adapt(htmlBuilderHandler),
    adapt(rspackBuilderHandler),
    adapt(webpackBuilderHandler),
    adapt(nxBuilderHandler),
    adapt(turborepoBuilderHandler),
    adapt(sconsBuilderHandler),
    adapt(honoBuilderHandler),
    adapt(expressBuilderHandler),
    adapt(fastifyBuilderHandler),
    adapt(denoBuilderHandler),
    adapt(lernaBuilderHandler),
    adapt(esbuildBuilderHandler),
    adapt(parcelBuilderHandler),
    adapt(rollupBuilderHandler),
    adapt(turbopackBuilderHandler),
    adapt(rolldownBuilderHandler),
    adapt(cloudflareWorkersBuilderHandler),
  ].sort((a, b) => a.priority - b.priority),
);

export function builderHandlerFor(
  evidence: ProjectEvidence,
): AnyBuilderHandler | null {
  for (const handler of BUILDER_HANDLERS)
    if (handler.detect(evidence)) return handler;
  return null;
}

export function detectBuilderState(
  evidence: ProjectEvidence,
): BuilderState | null {
  const handler = builderHandlerFor(evidence);
  return handler ? handler.extract(evidence) : null;
}
