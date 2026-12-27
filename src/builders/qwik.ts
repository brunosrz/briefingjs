// Qwik City builder (labs/qwik placeholder): Vite underneath, dist/ + server artifact.

import type { QwikBuilderState } from "../vtypes/builders.js";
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

export const qwikBuilderHandler: BuilderHandler<QwikBuilderState> = {
  kind: "qwik",
  priority: 40,
  labs: ["qwik"],
  detect: (evidence) =>
    hasDependency(evidence, "@builder.io/qwik-city", "@builder.io/qwik") !==
    null,
  extract: (evidence) => {
    return {
      kind: "qwik",
      viteUnderneath: true,
      configFiles: configFilesOf(evidence, ["vite.config"]),
      outputDirs: ["dist", "server"],
      buildCommand: scriptOf(evidence, "build") ?? "qwik build",
      devCommand: scriptOf(evidence, "dev"),
      evidence: evidenceOf(
        evidence,
        ["@builder.io/qwik-city", "@builder.io/qwik"],
        ["vite.config"],
      ),
      proven: false,
      limitations: [UNPROVEN_LIMITATION],
      labs: ["qwik"],
    };
  },
  emit: (state) => builderPlan(state),
  buildProduction,
};
