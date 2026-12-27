// Vanilla HTML/CSS/JS (labs/html, real): no build engine, index.html is the artifact; routes by internal-link crawl at capture time.

import type { HtmlState } from "../vtypes/frameworks.js";
import { type FrameworkHandler, frameworkFrame, hasFile } from "./common.js";

export const htmlHandler: FrameworkHandler<HtmlState> = {
  kind: "html",
  priority: 90,
  labs: ["html"],
  detect: (evidence) => hasFile(evidence, "index.html") !== null,
  extract: (evidence) => {
    const entry = hasFile(evidence, "index.html");
    return {
      kind: "html",
      entry,
      routes: entry ? [{ path: "/", file: entry }] : [],
      components: [],
      configFiles: [],
      evidence: entry ? ["index.html without build engine"] : [],
      labs: ["html"],
    };
  },
  emit: (state) =>
    frameworkFrame(state, [`entry: ${state.entry ?? "not found"}`]),
};
