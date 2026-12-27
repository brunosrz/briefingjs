// Svelte/SvelteKit (labs/svelte placeholder): src/routes/**/+page.svelte, D3/bits-ui in the planned stack.

import type { SvelteState } from "../vtypes/frameworks.js";
import { filesMatching } from "../vtypes/project.js";
import {
  componentsFromFiles,
  configFilesOf,
  evidenceOf,
  type FrameworkHandler,
  frameworkFrame,
  hasDependency,
  routesFromFiles,
} from "./common.js";

export const svelteHandler: FrameworkHandler<SvelteState> = {
  kind: "svelte",
  priority: 50,
  labs: ["svelte", "astro (island)"],
  detect: (evidence) =>
    hasDependency(evidence, "svelte", "@sveltejs/kit") !== null ||
    configFilesOf(evidence, ["svelte.config"]).length > 0,
  extract: (evidence) => {
    const meta = hasDependency(evidence, "@sveltejs/kit")
      ? "sveltekit"
      : "vite";
    return {
      kind: "svelte",
      metaFramework: meta,
      routes: routesFromFiles(filesMatching(evidence, /^src\/routes\//), [
        "src/routes/",
      ]),
      components: componentsFromFiles(evidence, /\.svelte$/),
      configFiles: configFilesOf(evidence, ["svelte.config", "vite.config"]),
      evidence: evidenceOf(
        evidence,
        ["svelte", "@sveltejs/kit"],
        ["svelte.config"],
      ),
      labs: ["svelte", "astro (island)"],
    };
  },
  emit: (state) =>
    frameworkFrame(state, [`meta-framework: ${state.metaFramework}`]),
};
