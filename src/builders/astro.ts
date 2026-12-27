// Astro builder (labs/astro placeholder): Vite underneath, dist/ artifact, islands captured as rendered DOM.

import type { AstroBuilderState } from "../vtypes/builders.js";
import {
  type BuilderHandler,
  builderPlan,
  configFilesOf,
  evidenceOf,
  hasDependency,
  scriptOf,
  UNPROVEN_LIMITATION,
} from "./common.js";

export const astroBuilderHandler: BuilderHandler<AstroBuilderState> = {
  kind: "astro",
  priority: 35,
  labs: ["astro"],
  detect: (evidence) =>
    hasDependency(evidence, "astro") !== null ||
    configFilesOf(evidence, ["astro.config"]).length > 0,
  extract: (evidence) => {
    return {
      kind: "astro",
      viteUnderneath: true,
      configFiles: configFilesOf(evidence, ["astro.config"]),
      outputDirs: ["dist"],
      buildCommand: scriptOf(evidence, "build") ?? "astro build",
      devCommand: scriptOf(evidence, "dev"),
      evidence: evidenceOf(evidence, ["astro"], ["astro.config"]),
      proven: false,
      limitations: [UNPROVEN_LIMITATION],
      labs: ["astro"],
    };
  },
  emit: (state) => builderPlan(state),
};
