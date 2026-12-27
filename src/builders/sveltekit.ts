// SvelteKit builder (labs/svelte placeholder): Vite + adapter output (.svelte-kit / build).

import type { SveltekitBuilderState } from "../vtypes/builders.js";
import {
  type BuilderHandler,
  builderPlan,
  configFilesOf,
  evidenceOf,
  hasDependency,
  scriptOf,
  UNPROVEN_LIMITATION,
} from "./common.js";

export const sveltekitBuilderHandler: BuilderHandler<SveltekitBuilderState> = {
  kind: "sveltekit",
  priority: 50,
  labs: ["svelte"],
  detect: (evidence) => hasDependency(evidence, "@sveltejs/kit") !== null,
  extract: (evidence) => {
    const adapter =
      Object.keys(evidence.dependencies).find((dep) =>
        dep.startsWith("@sveltejs/adapter-"),
      ) ?? null;
    return {
      kind: "sveltekit",
      adapter,
      configFiles: configFilesOf(evidence, ["svelte.config", "vite.config"]),
      outputDirs: ["build", ".svelte-kit/output"],
      buildCommand: scriptOf(evidence, "build") ?? "vite build",
      devCommand: scriptOf(evidence, "dev"),
      evidence: evidenceOf(
        evidence,
        ["@sveltejs/kit", "svelte"],
        ["svelte.config"],
      ),
      proven: false,
      limitations: [UNPROVEN_LIMITATION],
      labs: ["svelte"],
    };
  },
  emit: (state) => builderPlan(state),
};
