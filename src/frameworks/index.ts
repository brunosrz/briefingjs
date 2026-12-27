// Central registry of framework handlers, declared priority
// (lowest first): meta-frameworks before their base framework
// (vinext before Next, Nuxt before Vue, TanStack/Remix before
// React), vanilla HTML last. Detect/extract run over project
// evidence (package.json + file inventory of each lab).

import type { CaptureNode } from "../core/model.js";
import type {
  FrameworkKind,
  FrameworkState,
  ProjectEvidence,
} from "../vtypes/frameworks.js";
import { angularHandler } from "./angular.js";
import { astroHandler } from "./astro.js";
import type { FrameworkHandler } from "./common.js";
import { htmlHandler } from "./html.js";
import { litHandler } from "./lit.js";
import { nextjsHandler } from "./nextjs.js";
import { nuxtHandler } from "./nuxt.js";
import { qwikHandler } from "./qwik.js";
import { reactHandler } from "./react.js";
import { remixHandler } from "./remix.js";
import { solidHandler } from "./solid.js";
import { svelteHandler } from "./svelte.js";
import { tanstackStartHandler } from "./tanstack-start.js";
import { vinextHandler } from "./vinext.js";
import { vueHandler } from "./vue.js";

export { angularHandler } from "./angular.js";
export { astroHandler } from "./astro.js";
export type { FrameworkHandler } from "./common.js";
export { htmlHandler } from "./html.js";
export { litHandler } from "./lit.js";
export { nextjsHandler } from "./nextjs.js";
export { nuxtHandler } from "./nuxt.js";
export { qwikHandler } from "./qwik.js";
export { reactHandler } from "./react.js";
export { remixHandler } from "./remix.js";
export { solidHandler } from "./solid.js";
export { svelteHandler } from "./svelte.js";
export { tanstackStartHandler } from "./tanstack-start.js";
export { vinextHandler } from "./vinext.js";
export { vueHandler } from "./vue.js";

export interface AnyFrameworkHandler {
  kind: FrameworkKind;
  priority: number;
  labs: readonly string[];
  detect: (evidence: ProjectEvidence) => boolean;
  extract: (evidence: ProjectEvidence) => FrameworkState;
  emit: (state: FrameworkState) => CaptureNode;
}

function adapt<State extends FrameworkState>(
  handler: FrameworkHandler<State>,
): AnyFrameworkHandler {
  return {
    kind: handler.kind,
    priority: handler.priority,
    labs: handler.labs,
    detect: handler.detect,
    extract: handler.extract,
    emit: (state) => {
      if (state.kind !== handler.kind)
        throw new Error(
          `framework handler ${handler.kind} received ${state.kind} state`,
        );
      return handler.emit(state as State);
    },
  };
}

export const FRAMEWORK_HANDLERS: readonly AnyFrameworkHandler[] = Object.freeze(
  [
    adapt(vinextHandler),
    adapt(nextjsHandler),
    adapt(tanstackStartHandler),
    adapt(remixHandler),
    adapt(nuxtHandler),
    adapt(angularHandler),
    adapt(astroHandler),
    adapt(qwikHandler),
    adapt(solidHandler),
    adapt(svelteHandler),
    adapt(vueHandler),
    adapt(reactHandler),
    adapt(litHandler),
    adapt(htmlHandler),
  ].sort((a, b) => a.priority - b.priority),
);

export function frameworkHandlerFor(
  evidence: ProjectEvidence,
): AnyFrameworkHandler | null {
  for (const handler of FRAMEWORK_HANDLERS)
    if (handler.detect(evidence)) return handler;
  return null;
}

export function detectFramework(
  evidence: ProjectEvidence,
): FrameworkState | null {
  const handler = frameworkHandlerFor(evidence);
  return handler ? handler.extract(evidence) : null;
}
