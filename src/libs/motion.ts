// Motion handling (labs/tanstack real dep, svelte/vinext planned):
// transform/opacity mid-animation is state; emit keeps it typed
// beside the text instead of freezing an approximated frame.

import type { MotionState } from "../vtypes/libs.js";
import { attr, collectText, libFrame, textNode, titleOf } from "./common.js";
import type { LibHandler } from "./monaco.js";

export const motionHandler: LibHandler<MotionState> = {
  kind: "motion",
  priority: 90,
  detect: (node) =>
    attr(node, "data-briefingjs-reconhecido") === "motion" ||
    node.classes.includes("motion-target"),
  extract: (node) => ({
    kind: "motion",
    label: titleOf(node),
    transform: node.styles.transform ?? null,
    opacity:
      node.styles.opacity === undefined
        ? null
        : Number.parseFloat(node.styles.opacity),
    text: collectText(node),
  }),
  emit: (node, state) =>
    libFrame(
      node,
      "motion",
      [],
      [
        textNode(
          "p",
          "lib-motion-meta",
          [
            state.label,
            state.transform,
            state.opacity !== null && Number.isFinite(state.opacity)
              ? `opacity ${state.opacity}`
              : null,
          ]
            .filter((part): part is string => part !== null)
            .join(" · "),
          { "font-size": "12px" },
        ),
        textNode("p", "lib-motion-text", state.text, { "font-size": "12px" }),
      ],
    ),
};
