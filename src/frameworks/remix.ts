// Remix (labs/remix placeholder): flat routes app/routes/*, MUI/Chart.js/MapLibre in the planned stack.

import type { RemixState } from "../vtypes/frameworks.js";
import { filesMatching } from "../vtypes/project.js";
import {
  componentsFromFiles,
  configFilesOf,
  evidenceOf,
  type FrameworkHandler,
  frameworkFrame,
  hasDependency,
} from "./common.js";

export const remixHandler: FrameworkHandler<RemixState> = {
  kind: "remix",
  priority: 20,
  labs: ["remix"],
  detect: (evidence) =>
    hasDependency(
      evidence,
      "@remix-run/dev",
      "@remix-run/react",
      "@remix-run/node",
      "@remix-run/serve",
    ) !== null || configFilesOf(evidence, ["remix.config"]).length > 0,
  extract: (evidence) => {
    const routeFiles = filesMatching(evidence, /^(app|src)\/routes\//);
    const routes = routeFiles.map((file) => ({
      path:
        "/" +
        (file.split("/").pop() ?? "")
          .replace(/\.[a-z]+$/i, "")
          .replace(/\./g, "/")
          .replace(/\$([^/]+)/g, ":$1")
          .replace(/\/_index$/, ""),
      file,
    }));
    return {
      kind: "remix",
      routeConvention: routeFiles.some((f) =>
        (f.split("/").pop() ?? "").includes("."),
      )
        ? "flat"
        : routeFiles.length
          ? "nested"
          : "none",
      routes,
      components: componentsFromFiles(evidence, /components\/.*\.(tsx|jsx)$/),
      configFiles: configFilesOf(evidence, ["remix.config", "vite.config"]),
      evidence: evidenceOf(
        evidence,
        ["@remix-run/dev", "@remix-run/react"],
        ["remix.config"],
      ),
      labs: ["remix"],
    };
  },
  emit: (state) => frameworkFrame(state, [`routes: ${state.routeConvention}`]),
};
