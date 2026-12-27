// webpack (planned Remix motor): webpack.config.*, dist/ artifact. No lab installs it yet.

import type { WebpackState } from "../vtypes/builders.js";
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

export const webpackBuilderHandler: BuilderHandler<WebpackState> = {
  kind: "webpack",
  priority: 100,
  labs: ["remix (planned)"],
  detect: (evidence) =>
    hasDependency(evidence, "webpack") !== null ||
    configFilesOf(evidence, ["webpack.config"]).length > 0,
  extract: (evidence) => {
    return {
      kind: "webpack",
      mode: configTextMatches(evidence, /mode:\s*["']production["']/)
        ? "production"
        : null,
      configFiles: configFilesOf(evidence, ["webpack.config"]),
      outputDirs: ["dist"],
      buildCommand: scriptOf(evidence, "build") ?? "webpack --mode production",
      devCommand: scriptOf(evidence, "dev"),
      evidence: evidenceOf(evidence, ["webpack"], ["webpack.config"]),
      proven: false,
      limitations: [UNPROVEN_LIMITATION],
      labs: ["remix (planned)"],
    };
  },
  emit: (state) => builderPlan(state),
};
