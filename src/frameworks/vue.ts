// Vue plain (under Nuxt, or Astro island): .vue single-file components; Nuxt handler wins when nuxt is present.

import type { VueState } from "../vtypes/frameworks.js";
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

export const vueHandler: FrameworkHandler<VueState> = {
  kind: "vue",
  priority: 60,
  labs: ["vue-nuxt", "astro (island)"],
  detect: (evidence) => hasDependency(evidence, "vue") !== null,
  extract: (evidence) => {
    const sfc = filesMatching(evidence, /\.vue$/);
    return {
      kind: "vue",
      singleFileComponents: sfc.length,
      routes: routesFromFiles(evidence.files, ["src/views/", "src/pages/"]),
      components: componentsFromFiles(evidence, /\.vue$/),
      configFiles: configFilesOf(evidence, ["vite.config", "vue.config"]),
      evidence: evidenceOf(
        evidence,
        ["vue", "vue-router", "pinia"],
        ["vite.config"],
      ),
      labs: ["vue-nuxt", "astro (island)"],
    };
  },
  emit: (state) =>
    frameworkFrame(state, [
      `single-file components: ${state.singleFileComponents}`,
    ]),
};
