// TanStack Start (labs/tanstack, real deps): file-based router src/routes, routeTree.gen.ts, Nitro underneath.

import type { TanstackStartState } from "../vtypes/frameworks.js";
import { filesMatching } from "../vtypes/project.js";
import {
  componentsFromFiles,
  configFilesOf,
  evidenceOf,
  type FrameworkHandler,
  frameworkFrame,
  hasDependency,
  hasFile,
  routesFromFiles,
} from "./common.js";

export const tanstackStartHandler: FrameworkHandler<TanstackStartState> = {
  kind: "tanstack-start",
  priority: 15,
  labs: ["tanstack"],
  detect: (evidence) =>
    hasDependency(evidence, "@tanstack/react-start") !== null,
  extract: (evidence) => {
    return {
      kind: "tanstack-start",
      router: "file-based",
      hasRouteTree: hasFile(evidence, "src/routeTree.gen.ts") !== null,
      routes: routesFromFiles(filesMatching(evidence, /^src\/routes\//), [
        "src/routes/",
      ]),
      components: componentsFromFiles(evidence, /^src\/components\/.*\.tsx$/),
      configFiles: configFilesOf(evidence, ["vite.config"]),
      evidence: evidenceOf(
        evidence,
        ["@tanstack/react-start", "@tanstack/react-router", "nitro"],
        ["vite.config"],
      ),
      labs: ["tanstack"],
    };
  },
  emit: (state) =>
    frameworkFrame(state, [
      "router: file-based",
      `route tree: ${state.hasRouteTree ? "generated" : "absent"}`,
    ]),
};
