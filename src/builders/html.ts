// Vanilla builder (labs/html, real): buildless, the folder is the artifact, served as-is.

import type { HtmlBuilderState } from "../vtypes/builders.js";
import {
  type BuilderHandler,
  builderPlan,
  hasFile,
  scriptOf,
} from "./common.js";
import { buildProduction } from "./vite.js";

export const htmlBuilderHandler: BuilderHandler<HtmlBuilderState> = {
  kind: "html",
  priority: 90,
  labs: ["html"],
  detect: (evidence) => hasFile(evidence, "index.html") !== null,
  extract: (evidence) => {
    return {
      kind: "html",
      buildless: true,
      configFiles: [],
      outputDirs: ["."],
      buildCommand: null,
      devCommand: scriptOf(evidence, "serve"),
      evidence: ["index.html without build engine"],
      proven: true,
      limitations: [],
      labs: ["html"],
    };
  },
  emit: (state) => builderPlan(state),
  buildProduction,
};
