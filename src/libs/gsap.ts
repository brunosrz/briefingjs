// GSAP handling (labs/vue-nuxt real dep, labs/astro planned):
// animation is state (targets, duration, easing, progress), not
// pixels; capture enrichment writes it into data-briefingjs-lib-*
// attributes, emit keeps it as selectable text beside the frame.

import type { GsapState } from "../vtypes/libs.js";
import { attr, collectText, floatAttr, libFrame, textNode } from "./common.js";
import type { LibHandler } from "./monaco.js";

export const gsapHandler: LibHandler<GsapState> = {
  kind: "gsap",
  priority: 88,
  detect: (node) =>
    attr(node, "data-briefingjs-reconhecido") === "gsap" ||
    node.classes.includes("gsap-target"),
  extract: (node) => ({
    kind: "gsap",
    targets: (attr(node, "data-briefingjs-lib-targets") ?? "")
      .split(",")
      .map((target) => target.trim())
      .filter(Boolean),
    durationSeconds: floatAttr(node, "data-briefingjs-lib-duration"),
    easing: attr(node, "data-briefingjs-lib-easing"),
    progress: floatAttr(node, "data-briefingjs-lib-progress"),
  }),
  emit: (node, state) =>
    libFrame(
      node,
      "gsap",
      [],
      [
        textNode(
          "p",
          "lib-gsap-meta",
          [
            state.targets.length
              ? `targets: ${state.targets.join(", ")}`
              : null,
            state.durationSeconds !== null ? `${state.durationSeconds}s` : null,
            state.easing,
            state.progress !== null
              ? `${Math.round(state.progress * 100)}%`
              : null,
          ]
            .filter((part): part is string => part !== null)
            .join(" · "),
          { "font-size": "12px" },
        ),
        textNode("p", "lib-gsap-text", collectText(node), {
          "font-size": "12px",
        }),
      ],
    ),
};
