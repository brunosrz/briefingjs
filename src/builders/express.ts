// Express (transversal server): server in the planned inventory
// (docs/STACKS-DE-TESTE.md transversals + COMPATIBILIDADE.md).
// Detected by convention/deps; capture runs on its artifact.

import type { ExpressState } from "../vtypes/builders.js";
import {
  type BuilderHandler,
  builderPlan,
  configFilesOf,
  evidenceOf,
  hasDependency,
  scriptOf,
  UNPROVEN_LIMITATION,
} from "./common.js";

export const expressBuilderHandler: BuilderHandler<ExpressState> = {
  kind: "express",
  priority: 132,
  labs: ["transversal server"],
  detect: (evidence) => hasDependency(evidence, "express") !== null,
  extract: (evidence) => ({
    kind: "express",
    role: "server",
    configFiles: configFilesOf(evidence, [
      "express.config",
      "wrangler",
      "deno",
      "lerna",
    ]),
    outputDirs: ["dist"],
    buildCommand: scriptOf(evidence, "build"),
    devCommand: scriptOf(evidence, "dev"),
    evidence: evidenceOf(evidence, ["express"], ["express.config"]),
    proven: false,
    limitations: [UNPROVEN_LIMITATION],
    labs: ["transversal server"],
  }),
  emit: (state) => builderPlan(state),
};
