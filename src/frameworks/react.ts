// React plain: entry + components. Meta-frameworks (Next/Remix/TanStack/vinext) are detected before this fallback.

import type { ReactState } from "../vtypes/frameworks.js";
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

export const reactHandler: FrameworkHandler<ReactState> = {
  kind: "react",
  priority: 70,
  labs: ["tanstack", "remix", "vinext", "astro (island)"],
  detect: (evidence) => hasDependency(evidence, "react") !== null,
  extract: (evidence) => {
    const entry = hasFile(
      evidence,
      "src/main.tsx",
      "src/main.jsx",
      "src/index.tsx",
      "src/App.tsx",
    );
    return {
      kind: "react",
      entry,
      routes: routesFromFiles(evidence.files, ["src/routes/", "src/pages/"]),
      components: componentsFromFiles(evidence, /components\/.*\.(tsx|jsx)$/),
      configFiles: configFilesOf(evidence, ["vite.config"]),
      evidence: evidenceOf(evidence, ["react", "react-dom"], ["vite.config"]),
      labs: ["tanstack", "remix", "vinext", "astro (island)"],
    };
  },
  emit: (state) =>
    frameworkFrame(state, [`entry: ${state.entry ?? "not found"}`]),
};
