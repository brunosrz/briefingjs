// Nuxt (labs/vue-nuxt, real deps, no app files yet): pages/ routes, modules from @pinia/nuxt etc., Nitro underneath.

import type { NuxtState } from "../vtypes/frameworks.js";
import {
  componentsFromFiles,
  configFilesOf,
  evidenceOf,
  type FrameworkHandler,
  frameworkFrame,
  hasDependency,
  routesFromFiles,
} from "./common.js";

export const nuxtHandler: FrameworkHandler<NuxtState> = {
  kind: "nuxt",
  priority: 25,
  labs: ["vue-nuxt"],
  detect: (evidence) =>
    hasDependency(evidence, "nuxt") !== null ||
    configFilesOf(evidence, ["nuxt.config"]).length > 0,
  extract: (evidence) => {
    const modules = Object.keys(evidence.dependencies).filter(
      (dep) => dep.endsWith("/nuxt") || dep.startsWith("@nuxt/"),
    );
    return {
      kind: "nuxt",
      modules,
      routes: routesFromFiles(evidence.files, [
        "pages/",
        "app/pages/",
        "src/pages/",
      ]),
      components: componentsFromFiles(evidence, /components\/.*\.vue$/),
      configFiles: configFilesOf(evidence, ["nuxt.config"]),
      evidence: evidenceOf(evidence, ["nuxt", "vue"], ["nuxt.config"]),
      labs: ["vue-nuxt"],
    };
  },
  emit: (state) =>
    frameworkFrame(state, [
      `modules: ${state.modules.join(", ") || "none declared"}`,
    ]),
};
