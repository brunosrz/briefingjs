// Rspack (planned Remix motor alternative): webpack-compatible config, dist/ artifact.

import type { RspackState } from "../vtypes/builders.js";
import {
  type BuilderHandler,
  builderPlan,
  configFilesOf,
  evidenceOf,
  hasDependency,
  scriptOf,
  UNPROVEN_LIMITATION,
} from "./common.js";

export const rspackBuilderHandler: BuilderHandler<RspackState> = {
  kind: "rspack",
  priority: 95,
  labs: ["remix (planned)"],
  detect: (evidence) =>
    hasDependency(evidence, "@rspack/core", "@rspack/cli") !== null ||
    configFilesOf(evidence, ["rspack.config"]).length > 0,
  extract: (evidence) => {
    return {
      kind: "rspack",
      webpackCompatible: true,
      configFiles: configFilesOf(evidence, ["rspack.config"]),
      outputDirs: ["dist"],
      buildCommand: scriptOf(evidence, "build") ?? "rspack build",
      devCommand: scriptOf(evidence, "dev"),
      evidence: evidenceOf(
        evidence,
        ["@rspack/core", "@rspack/cli"],
        ["rspack.config"],
      ),
      proven: false,
      limitations: [UNPROVEN_LIMITATION],
      labs: ["remix (planned)"],
    };
  },
  emit: (state) => builderPlan(state),
};
