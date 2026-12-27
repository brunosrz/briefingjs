// Lit (labs/html + tanstack, real deps): custom elements, open shadow DOM already crossed by capture.

import type { LitState } from "../vtypes/frameworks.js";
import { filesMatching } from "../vtypes/project.js";
import {
  evidenceOf,
  type FrameworkHandler,
  frameworkFrame,
  hasDependency,
} from "./common.js";

export const litHandler: FrameworkHandler<LitState> = {
  kind: "lit",
  priority: 80,
  labs: ["html", "tanstack"],
  detect: (evidence) =>
    hasDependency(evidence, "lit", "lit-element", "@lit/reactive-element") !==
    null,
  extract: (evidence) => {
    const customElements = filesMatching(
      evidence,
      /(^|\/)[a-z]+-[a-z-]+\.(ts|js)$/,
    ).map((f) => f.split("/").pop() ?? f);
    return {
      kind: "lit",
      customElements,
      routes: [],
      components: customElements,
      configFiles: [],
      evidence: evidenceOf(evidence, ["lit", "lit-element"], []),
      labs: ["html", "tanstack"],
    };
  },
  emit: (state) =>
    frameworkFrame(state, [
      `custom elements: ${state.customElements.join(", ") || "none by file convention"}`,
    ]),
};
