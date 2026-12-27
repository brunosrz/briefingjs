// Remix builder (labs/remix placeholder): webpack/Rspack per README, Vite plugin in newer Remix; build/ artifact.

import type { RemixBuilderState } from "../vtypes/builders.js";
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

export const remixBuilderHandler: BuilderHandler<RemixBuilderState> = {
  kind: "remix",
  priority: 20,
  labs: ["remix"],
  detect: (evidence) =>
    hasDependency(evidence, "@remix-run/dev", "@remix-run/react") !== null ||
    configFilesOf(evidence, ["remix.config"]).length > 0,
  extract: (evidence) => {
    const bundler = hasDependency(evidence, "@rspack/core")
      ? "rspack"
      : hasDependency(evidence, "webpack")
        ? "webpack"
        : configTextMatches(evidence, /@remix-run\/dev/)
          ? "vite"
          : "unknown";
    return {
      kind: "remix",
      bundler,
      configFiles: configFilesOf(evidence, [
        "remix.config",
        "vite.config",
        "webpack.config",
        "rspack.config",
      ]),
      outputDirs: ["build"],
      buildCommand: scriptOf(evidence, "build") ?? "remix vite:build",
      devCommand: scriptOf(evidence, "dev"),
      evidence: evidenceOf(
        evidence,
        ["@remix-run/dev", "@remix-run/react"],
        ["remix.config"],
      ),
      proven: false,
      limitations: [UNPROVEN_LIMITATION],
      labs: ["remix"],
    };
  },
  emit: (state) => builderPlan(state),
  buildProduction,
};
