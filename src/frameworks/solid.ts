// Solid/SolidStart (labs/solid placeholder): src/routes, Nitro on the server when SolidStart.

import type { SolidState } from "../vtypes/frameworks.js";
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

export const solidHandler: FrameworkHandler<SolidState> = {
  kind: "solid",
  priority: 45,
  labs: ["solid"],
  detect: (evidence) =>
    hasDependency(evidence, "solid-js", "@solidjs/start", "solid-start") !==
    null,
  extract: (evidence) => {
    const meta = hasDependency(evidence, "@solidjs/start", "solid-start")
      ? "solidstart"
      : "vite";
    return {
      kind: "solid",
      metaFramework: meta,
      routes: routesFromFiles(filesMatching(evidence, /^src\/routes\//), [
        "src/routes/",
      ]),
      components: componentsFromFiles(evidence, /components\/.*\.tsx$/),
      configFiles: configFilesOf(evidence, ["vite.config", "app.config"]),
      evidence: evidenceOf(
        evidence,
        ["solid-js", "@solidjs/start"],
        ["vite.config", "app.config"],
      ),
      labs: ["solid"],
    };
  },
  emit: (state) =>
    frameworkFrame(state, [`meta-framework: ${state.metaFramework}`]),
};
