// Rolldown (transversal): bundler in the planned inventory
// (docs/STACKS-DE-TESTE.md transversals + COMPATIBILIDADE.md).
// Detected by convention/deps; capture runs on its artifact.

import type { RolldownState } from "../vtypes/builders.js";
import {
  type BuilderHandler,
  builderPlan,
  configFilesOf,
  evidenceOf,
  hasDependency,
  scriptOf,
  UNPROVEN_LIMITATION,
} from "./common.js";

export const rolldownBuilderHandler: BuilderHandler<RolldownState> = {
  kind: "rolldown",
  priority: 148,
  labs: ["transversal"],
  detect: (evidence) =>
    hasDependency(evidence, "rolldown") !== null ||
    configFilesOf(evidence, ["rolldown.config"]).length > 0,
  extract: (evidence) => ({
    kind: "rolldown",
    role: "bundler",
    configFiles: configFilesOf(evidence, [
      "rolldown.config",
      "wrangler",
      "deno",
      "lerna",
    ]),
    outputDirs: ["dist"],
    buildCommand: scriptOf(evidence, "build") ?? "rolldown -c",
    devCommand: scriptOf(evidence, "dev"),
    evidence: evidenceOf(evidence, ["rolldown"], ["rolldown.config"]),
    proven: false,
    limitations: [UNPROVEN_LIMITATION],
    labs: ["transversal"],
  }),
  emit: (state) => builderPlan(state),
};
