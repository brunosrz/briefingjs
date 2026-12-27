// SCons (this repo's own build: check/lint/test/build-check targets in SConstruct).

import type { SconsState } from "../vtypes/builders.js";
import {
  type BuilderHandler,
  builderPlan,
  hasFile,
  scriptOf,
} from "./common.js";

export const sconsBuilderHandler: BuilderHandler<SconsState> = {
  kind: "scons",
  priority: 120,
  labs: ["briefingjs itself"],
  detect: (evidence) => hasFile(evidence, "SConstruct") !== null,
  extract: (evidence) => {
    return {
      kind: "scons",
      targets: ["check", "lint", "test", "build-check"].filter(
        (t) => evidence.scripts[t] !== undefined,
      ),
      configFiles: ["SConstruct"],
      outputDirs: ["dist"],
      buildCommand: scriptOf(evidence, "build") ?? "scons check",
      devCommand: null,
      evidence: ["SConstruct"],
      proven: true,
      limitations: [],
      labs: ["briefingjs itself"],
    };
  },
  emit: (state) => builderPlan(state),
};
