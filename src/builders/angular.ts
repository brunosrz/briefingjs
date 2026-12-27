// Angular builder (labs/angular placeholder): Nx workspace + Angular builder, dist/ artifact.

import type { AngularBuilderState } from "../vtypes/builders.js";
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

export const angularBuilderHandler: BuilderHandler<AngularBuilderState> = {
  kind: "angular",
  priority: 30,
  labs: ["angular"],
  detect: (evidence) =>
    hasFile(evidence, "angular.json") !== null ||
    hasDependency(evidence, "@angular/core") !== null,
  extract: (evidence) => {
    return {
      kind: "angular",
      nxWorkspace: hasFile(evidence, "nx.json") !== null,
      configFiles: configFilesOf(evidence, ["angular", "nx"]),
      outputDirs: ["dist"],
      buildCommand: scriptOf(evidence, "build") ?? "ng build",
      devCommand: scriptOf(evidence, "dev") ?? scriptOf(evidence, "start"),
      evidence: evidenceOf(evidence, ["@angular/core"], ["angular", "nx"]),
      proven: false,
      limitations: [UNPROVEN_LIMITATION],
      labs: ["angular"],
    };
  },
  emit: (state) => builderPlan(state),
};
