// Turbopack (vinext/next transversal): bundler in the planned inventory
// (docs/STACKS-DE-TESTE.md transversals + COMPATIBILIDADE.md).
// Detected by convention/deps; capture runs on its artifact.

import type { TurbopackState } from "../vtypes/builders.js";
import {
  type BuilderHandler,
  builderPlan,
  configFilesOf,
  configTextMatches,
  evidenceOf,
  hasDependency,
  scriptOf,
  UNPROVEN_LIMITATION,
} from "./common.js";

export const turbopackBuilderHandler: BuilderHandler<TurbopackState> = {
  kind: "turbopack",
  priority: 146,
  labs: ["vinext/next transversal"],
  detect: (evidence) =>
    hasDependency(evidence, "turbopack", "@turbo/gen") !== null ||
    configTextMatches(evidence, /turbopack/),
  extract: (evidence) => ({
    kind: "turbopack",
    role: "bundler",
    configFiles: configFilesOf(evidence, [
      "turbopack.config",
      "wrangler",
      "deno",
      "lerna",
    ]),
    outputDirs: [".next"],
    buildCommand: scriptOf(evidence, "build") ?? "next build --turbopack",
    devCommand: scriptOf(evidence, "dev"),
    evidence: evidenceOf(evidence, ["turbopack"], ["turbopack.config"]),
    proven: false,
    limitations: [UNPROVEN_LIMITATION],
    labs: ["vinext/next transversal"],
  }),
  emit: (state) => builderPlan(state),
};
