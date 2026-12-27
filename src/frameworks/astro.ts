// Astro (labs/astro placeholder): src/pages routes, islands of React/Vue/Svelte in one graph.

import type { AstroState } from "../vtypes/frameworks.js";
import {
  componentsFromFiles,
  configFilesOf,
  evidenceOf,
  type FrameworkHandler,
  frameworkFrame,
  hasDependency,
  routesFromFiles,
} from "./common.js";

export const astroHandler: FrameworkHandler<AstroState> = {
  kind: "astro",
  priority: 35,
  labs: ["astro"],
  detect: (evidence) =>
    hasDependency(evidence, "astro") !== null ||
    configFilesOf(evidence, ["astro.config"]).length > 0,
  extract: (evidence) => {
    const islands = ["react", "vue", "svelte"].filter(
      (name) =>
        evidence.dependencies[name] !== undefined ||
        evidence.dependencies[`@astrojs/${name}`] !== undefined,
    );
    return {
      kind: "astro",
      islands,
      routes: routesFromFiles(evidence.files, ["src/pages/"]),
      components: componentsFromFiles(
        evidence,
        /components\/.*\.(astro|tsx|vue|svelte)$/,
      ),
      configFiles: configFilesOf(evidence, ["astro.config"]),
      evidence: evidenceOf(evidence, ["astro"], ["astro.config"]),
      labs: ["astro"],
    };
  },
  emit: (state) =>
    frameworkFrame(state, [
      `islands: ${state.islands.join(", ") || "none declared"}`,
    ]),
};
