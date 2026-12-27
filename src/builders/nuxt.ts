// Nuxt builder (labs/vue-nuxt): nuxt build, .output artifact, Nitro underneath. Generic runner until own hookup is proved.

import type { NuxtBuilderState } from "../vtypes/builders.js";
import {
  type BuilderHandler,
  builderPlan,
  configFilesOf,
  evidenceOf,
  hasDependency,
  scriptOf,
  UNPROVEN_LIMITATION,
} from "./common.js";

export const nuxtBuilderHandler: BuilderHandler<NuxtBuilderState> = {
  kind: "nuxt",
  priority: 25,
  labs: ["vue-nuxt"],
  detect: (evidence) =>
    hasDependency(evidence, "nuxt") !== null ||
    configFilesOf(evidence, ["nuxt.config"]).length > 0,
  extract: (evidence) => {
    return {
      kind: "nuxt",
      nitroUnderneath: true,
      configFiles: configFilesOf(evidence, ["nuxt.config"]),
      outputDirs: [".output"],
      buildCommand: scriptOf(evidence, "build") ?? "nuxt build",
      devCommand: scriptOf(evidence, "dev"),
      evidence: evidenceOf(evidence, ["nuxt"], ["nuxt.config"]),
      proven: false,
      limitations: [UNPROVEN_LIMITATION],
      labs: ["vue-nuxt"],
    };
  },
  emit: (state) => builderPlan(state),
};
