// Turborepo (planned vinext orchestration): turbo.json tasks; capture runs on each package artifact.

import type { TurborepoState } from "../vtypes/builders.js";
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

export const turborepoBuilderHandler: BuilderHandler<TurborepoState> = {
  kind: "turborepo",
  priority: 115,
  labs: ["vinext (planned)"],
  detect: (evidence) =>
    hasFile(evidence, "turbo.json") !== null ||
    hasDependency(evidence, "turbo") !== null,
  extract: (evidence) => {
    return {
      kind: "turborepo",
      tasks: ["build", "dev"].filter((t) => evidence.scripts[t] !== undefined),
      configFiles: configFilesOf(evidence, ["turbo"]),
      outputDirs: ["dist", ".next"],
      buildCommand: scriptOf(evidence, "build") ?? "turbo run build",
      devCommand: scriptOf(evidence, "dev"),
      evidence: evidenceOf(evidence, ["turbo"], ["turbo"]),
      proven: false,
      limitations: [
        UNPROVEN_LIMITATION,
        "orchestrator: capture runs on the underlying builder artifact",
      ],
      labs: ["vinext (planned)"],
    };
  },
  emit: (state) => builderPlan(state),
};
