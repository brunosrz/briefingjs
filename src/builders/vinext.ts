// vinext builder (labs/vinext placeholder): Next-compatible on Vite, Turborepo orchestration in the planned stack.

import type { VinextBuilderState } from "../vtypes/builders.js";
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
import { buildProduction } from "./next.js";

export const vinextBuilderHandler: BuilderHandler<VinextBuilderState> = {
  kind: "vinext",
  priority: 5,
  labs: ["vinext"],
  detect: (evidence) =>
    hasDependency(evidence, "vinext") !== null ||
    configTextMatches(evidence, /from\s+["']vinext["']/),
  extract: (evidence) => {
    return {
      kind: "vinext",
      viteUnderneath: true,
      configFiles: configFilesOf(evidence, ["vite.config", "next.config"]),
      outputDirs: ["dist", ".next"],
      buildCommand: scriptOf(evidence, "build") ?? "vinext build",
      devCommand: scriptOf(evidence, "dev"),
      evidence: evidenceOf(evidence, ["vinext"], ["vite.config"]),
      proven: false,
      limitations: [UNPROVEN_LIMITATION],
      labs: ["vinext"],
    };
  },
  emit: (state) => builderPlan(state),
  buildProduction,
};
