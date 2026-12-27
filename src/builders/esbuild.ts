// Esbuild (transversal (internal build)): bundler in the planned inventory
// (docs/STACKS-DE-TESTE.md transversals + COMPATIBILIDADE.md).
// Detected by convention/deps; capture runs on its artifact.

import type { EsbuildState } from "../vtypes/builders.js";
import {
  type BuilderHandler,
  builderPlan,
  configFilesOf,
  evidenceOf,
  hasDependency,
  scriptOf,
  UNPROVEN_LIMITATION,
} from "./common.js";

export const esbuildBuilderHandler: BuilderHandler<EsbuildState> = {
  kind: "esbuild",
  priority: 140,
  labs: ["transversal (internal build)"],
  detect: (evidence) => hasDependency(evidence, "esbuild") !== null,
  extract: (evidence) => ({
    kind: "esbuild",
    role: "bundler",
    configFiles: configFilesOf(evidence, [
      "esbuild.config",
      "wrangler",
      "deno",
      "lerna",
    ]),
    outputDirs: ["dist"],
    buildCommand: scriptOf(evidence, "build") ?? "esbuild --bundle",
    devCommand: scriptOf(evidence, "dev"),
    evidence: evidenceOf(evidence, ["esbuild"], ["esbuild.config"]),
    proven: false,
    limitations: [UNPROVEN_LIMITATION],
    labs: ["transversal (internal build)"],
  }),
  emit: (state) => builderPlan(state),
};
