// vinext: Next-compatible on Vite (labs/vinext placeholder, README stack). Detected before Next/Vite so it never falls into the generic.

import type { VinextState } from "../vtypes/frameworks.js";
import { configTextMatches } from "../vtypes/project.js";
import {
  componentsFromFiles,
  configFilesOf,
  evidenceOf,
  type FrameworkHandler,
  frameworkFrame,
  hasDependency,
  routesFromFiles,
} from "./common.js";

export const vinextHandler: FrameworkHandler<VinextState> = {
  kind: "vinext",
  priority: 5,
  labs: ["vinext"],
  detect: (evidence) =>
    hasDependency(evidence, "vinext") !== null ||
    configTextMatches(evidence, /from\s+["']vinext["']/),
  extract: (evidence) => {
    const appRoutes = routesFromFiles(evidence.files, ["app/", "src/app/"]);
    const pageRoutes = routesFromFiles(evidence.files, [
      "pages/",
      "src/pages/",
    ]);
    const router =
      appRoutes.length && pageRoutes.length
        ? "both"
        : appRoutes.length
          ? "app"
          : pageRoutes.length
            ? "pages"
            : "none";
    return {
      kind: "vinext",
      router,
      nextCompatible: true,
      routes: [...appRoutes, ...pageRoutes],
      components: componentsFromFiles(evidence, /components\/.*\.(tsx|jsx)$/),
      configFiles: configFilesOf(evidence, ["vite.config", "next.config"]),
      evidence: evidenceOf(evidence, ["vinext"], ["vite.config"]),
      labs: ["vinext"],
    };
  },
  emit: (state) =>
    frameworkFrame(state, [
      `router: ${state.router}`,
      "Next-compatible on Vite",
    ]),
};
