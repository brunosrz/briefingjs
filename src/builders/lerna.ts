// Lerna (transversal monorepo): orchestrator in the planned inventory
// (docs/STACKS-DE-TESTE.md transversals + COMPATIBILIDADE.md).
// Detected by convention/deps; capture runs on its artifact.

import type { LernaState } from "../vtypes/builders.js";
import {
  type BuilderHandler,
  builderPlan,
  configFilesOf,
  evidenceOf,
  hasDependency,
  hasFile,
  scriptOf,
  UNPROVEN_LIMITATION,
} from "./common.js";

export const lernaBuilderHandler: BuilderHandler<LernaState> = {
  kind: "lerna",
  priority: 138,
  labs: ["transversal monorepo"],
  detect: (evidence) =>
    hasFile(evidence, "lerna.json") !== null ||
    hasDependency(evidence, "lerna") !== null,
  extract: (evidence) => ({
    kind: "lerna",
    role: "orchestrator",
    configFiles: configFilesOf(evidence, [
      "lerna.config",
      "wrangler",
      "deno",
      "lerna",
    ]),
    outputDirs: ["dist"],
    buildCommand: scriptOf(evidence, "build") ?? "lerna run build",
    devCommand: scriptOf(evidence, "dev"),
    evidence: evidenceOf(evidence, ["lerna"], ["lerna.config"]),
    proven: false,
    limitations: [UNPROVEN_LIMITATION],
    labs: ["transversal monorepo"],
  }),
  emit: (state) => builderPlan(state),
};
