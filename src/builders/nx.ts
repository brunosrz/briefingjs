// Nx (planned Angular workspace motor): nx.json targets orchestrate the real builder underneath.

import type { NxState } from "../vtypes/builders.js";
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

export const nxBuilderHandler: BuilderHandler<NxState> = {
  kind: "nx",
  priority: 110,
  labs: ["angular (planned)"],
  detect: (evidence) =>
    hasFile(evidence, "nx.json") !== null ||
    hasDependency(evidence, "nx", "@nx/workspace") !== null,
  extract: (evidence) => {
    return {
      kind: "nx",
      targets: ["build", "serve"].filter(
        (t) => evidence.scripts[t] !== undefined,
      ),
      configFiles: configFilesOf(evidence, ["nx"]),
      outputDirs: ["dist"],
      buildCommand: scriptOf(evidence, "build") ?? "nx run-many -t build",
      devCommand: scriptOf(evidence, "dev") ?? scriptOf(evidence, "serve"),
      evidence: evidenceOf(evidence, ["nx"], ["nx"]),
      proven: false,
      limitations: [
        UNPROVEN_LIMITATION,
        "orchestrator: capture runs on the underlying builder artifact",
      ],
      labs: ["angular (planned)"],
    };
  },
  emit: (state) => builderPlan(state),
};
