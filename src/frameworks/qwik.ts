// Qwik City (labs/qwik placeholder): src/routes/**/index.tsx, resumable SSR.

import type { QwikState } from "../vtypes/frameworks.js";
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

export const qwikHandler: FrameworkHandler<QwikState> = {
  kind: "qwik",
  priority: 40,
  labs: ["qwik"],
  detect: (evidence) =>
    hasDependency(evidence, "@builder.io/qwik", "@builder.io/qwik-city") !==
    null,
  extract: (evidence) => {
    return {
      kind: "qwik",
      resumable: true,
      routes: routesFromFiles(filesMatching(evidence, /^src\/routes\//), [
        "src/routes/",
      ]),
      components: componentsFromFiles(evidence, /components\/.*\.tsx$/),
      configFiles: configFilesOf(evidence, ["vite.config"]),
      evidence: evidenceOf(
        evidence,
        ["@builder.io/qwik", "@builder.io/qwik-city"],
        ["vite.config"],
      ),
      labs: ["qwik"],
    };
  },
  emit: (state) => frameworkFrame(state, ["resumable SSR"]),
};
