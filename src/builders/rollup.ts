// Rollup (transversal (Vite internal)): bundler in the planned inventory
// (docs/STACKS-DE-TESTE.md transversals + COMPATIBILIDADE.md).
// Detected by convention/deps; capture runs on its artifact.

import type { RollupState } from "../vtypes/builders.js";
import {
  type BuilderHandler,
  builderPlan,
  configFilesOf,
  evidenceOf,
  hasDependency,
  scriptOf,
  UNPROVEN_LIMITATION,
} from "./common.js";

export const rollupBuilderHandler: BuilderHandler<RollupState> = {
  kind: "rollup",
  priority: 144,
  labs: ["transversal (Vite internal)"],
  detect: (evidence) =>
    hasDependency(evidence, "rollup") !== null ||
    configFilesOf(evidence, ["rollup.config"]).length > 0,
  extract: (evidence) => ({
    kind: "rollup",
    role: "bundler",
    configFiles: configFilesOf(evidence, [
      "rollup.config",
      "wrangler",
      "deno",
      "lerna",
    ]),
    outputDirs: ["dist"],
    buildCommand: scriptOf(evidence, "build") ?? "rollup -c",
    devCommand: scriptOf(evidence, "dev"),
    evidence: evidenceOf(evidence, ["rollup"], ["rollup.config"]),
    proven: false,
    limitations: [UNPROVEN_LIMITATION],
    labs: ["transversal (Vite internal)"],
  }),
  emit: (state) => builderPlan(state),
};
