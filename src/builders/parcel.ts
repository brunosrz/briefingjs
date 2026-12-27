// Parcel (transversal): bundler in the planned inventory
// (docs/STACKS-DE-TESTE.md transversals + COMPATIBILIDADE.md).
// Detected by convention/deps; capture runs on its artifact.

import type { ParcelState } from "../vtypes/builders.js";
import {
  type BuilderHandler,
  builderPlan,
  configFilesOf,
  evidenceOf,
  hasDependency,
  scriptOf,
  UNPROVEN_LIMITATION,
} from "./common.js";

export const parcelBuilderHandler: BuilderHandler<ParcelState> = {
  kind: "parcel",
  priority: 142,
  labs: ["transversal"],
  detect: (evidence) => hasDependency(evidence, "parcel") !== null,
  extract: (evidence) => ({
    kind: "parcel",
    role: "bundler",
    configFiles: configFilesOf(evidence, [
      "parcel.config",
      "wrangler",
      "deno",
      "lerna",
    ]),
    outputDirs: ["dist"],
    buildCommand: scriptOf(evidence, "build") ?? "parcel build",
    devCommand: scriptOf(evidence, "dev"),
    evidence: evidenceOf(evidence, ["parcel"], ["parcel.config"]),
    proven: false,
    limitations: [UNPROVEN_LIMITATION],
    labs: ["transversal"],
  }),
  emit: (state) => builderPlan(state),
};
