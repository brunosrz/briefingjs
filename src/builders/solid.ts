// SolidStart builder (labs/solid placeholder): Vite + Nitro server, .output artifact.

import type { SolidBuilderState } from "../vtypes/builders.js";
import {
  type BuilderHandler,
  builderPlan,
  configFilesOf,
  evidenceOf,
  hasDependency,
  scriptOf,
  UNPROVEN_LIMITATION,
} from "./common.js";
import { buildProduction } from "./next.js";

export const solidBuilderHandler: BuilderHandler<SolidBuilderState> = {
  kind: "solid",
  priority: 45,
  labs: ["solid"],
  detect: (evidence) =>
    hasDependency(evidence, "@solidjs/start", "solid-start") !== null,
  extract: (evidence) => {
    return {
      kind: "solid",
      nitroUnderneath: true,
      configFiles: configFilesOf(evidence, ["vite.config", "app.config"]),
      outputDirs: [".output", "dist"],
      buildCommand: scriptOf(evidence, "build") ?? "vinxi build",
      devCommand: scriptOf(evidence, "dev"),
      evidence: evidenceOf(
        evidence,
        ["@solidjs/start", "solid-js"],
        ["vite.config", "app.config"],
      ),
      proven: false,
      limitations: [UNPROVEN_LIMITATION],
      labs: ["solid"],
    };
  },
  emit: (state) => builderPlan(state),
  buildProduction,
};
