// Hono (tanstack (API route)): server in the planned inventory
// (docs/STACKS-DE-TESTE.md transversals + COMPATIBILIDADE.md).
// Detected by convention/deps; capture runs on its artifact.

import type { HonoState } from "../vtypes/builders.js";
import {
  type BuilderHandler,
  builderPlan,
  configFilesOf,
  evidenceOf,
  hasDependency,
  scriptOf,
  UNPROVEN_LIMITATION,
} from "./common.js";

export const honoBuilderHandler: BuilderHandler<HonoState> = {
  kind: "hono",
  priority: 130,
  labs: ["tanstack (API route)"],
  detect: (evidence) => hasDependency(evidence, "hono") !== null,
  extract: (evidence) => ({
    kind: "hono",
    role: "server",
    configFiles: configFilesOf(evidence, [
      "hono.config",
      "wrangler",
      "deno",
      "lerna",
    ]),
    outputDirs: ["dist"],
    buildCommand: scriptOf(evidence, "build"),
    devCommand: scriptOf(evidence, "dev"),
    evidence: evidenceOf(evidence, ["hono"], ["hono.config"]),
    proven: false,
    limitations: [UNPROVEN_LIMITATION],
    labs: ["tanstack (API route)"],
  }),
  emit: (state) => builderPlan(state),
};
