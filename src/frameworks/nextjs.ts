// Next.js: app router (app/**/page.*) or pages router (pages/*). No lab is pure Next yet; vinext is Next-compatible and detected first.

import type { NextjsState } from "../vtypes/frameworks.js";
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

export const nextjsHandler: FrameworkHandler<NextjsState> = {
  kind: "nextjs",
  priority: 10,
  labs: ["vinext (Next-compatible)"],
  detect: (evidence) =>
    hasDependency(evidence, "next") !== null ||
    configFilesOf(evidence, ["next.config"]).length > 0,
  extract: (evidence) => {
    const appRoutes = routesFromFiles(evidence.files, ["app/", "src/app/"]);
    const pageRoutes = routesFromFiles(
      filesMatching(evidence, /^(src\/)?pages\//).filter(
        (file) =>
          !file.includes("/api/") &&
          !file.includes("_app") &&
          !file.includes("_document"),
      ),
      ["pages/", "src/pages/"],
    );
    const router =
      appRoutes.length && pageRoutes.length
        ? "both"
        : appRoutes.length
          ? "app"
          : pageRoutes.length
            ? "pages"
            : "none";
    return {
      kind: "nextjs",
      router,
      routes: [...appRoutes, ...pageRoutes],
      components: componentsFromFiles(evidence, /components\/.*\.(tsx|jsx)$/),
      configFiles: configFilesOf(evidence, ["next.config"]),
      evidence: evidenceOf(evidence, ["next"], ["next.config"]),
      labs: ["vinext (Next-compatible)"],
    };
  },
  emit: (state) => frameworkFrame(state, [`router: ${state.router}`]),
};
