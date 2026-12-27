// Deno (transversal): runtime in the planned inventory
// (docs/STACKS-DE-TESTE.md transversals + COMPATIBILIDADE.md).
// Detected by convention/deps; capture runs on its artifact.

import type { DenoState } from "../vtypes/builders.js";
import {
  type BuilderHandler,
  builderPlan,
  configFilesOf,
  evidenceOf,
  hasFile,
  scriptOf,
  UNPROVEN_LIMITATION,
} from "./common.js";

export const denoBuilderHandler: BuilderHandler<DenoState> = {
  kind: "deno",
  priority: 136,
  labs: ["transversal"],
  detect: (evidence) => hasFile(evidence, "deno.json", "deno.jsonc") !== null,
  extract: (evidence) => ({
    kind: "deno",
    role: "runtime",
    configFiles: configFilesOf(evidence, [
      "deno.config",
      "wrangler",
      "deno",
      "lerna",
    ]),
    outputDirs: ["dist"],
    buildCommand: scriptOf(evidence, "build"),
    devCommand: scriptOf(evidence, "dev"),
    evidence: evidenceOf(evidence, ["deno"], ["deno.config"]),
    proven: false,
    limitations: [UNPROVEN_LIMITATION],
    labs: ["transversal"],
  }),
  emit: (state) => builderPlan(state),
};
