// tailwindcss-animate (TanStack): enter/exit animation utilities.
// Labs: tanstack. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { TailwindcssAnimateState } from "../vtypes/libs.js";
import {
  animationLibState,
  categoryFrame,
  detectedAs,
  hasClassPrefix,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

export const tailwindcssAnimateHandler: LibHandler<TailwindcssAnimateState> = {
  kind: "tailwindcss-animate",
  priority: 216,
  detect: (node) =>
    detectedAs(node, "tailwindcss-animate") ||
    hasClassPrefix(node, ["animate-"]),
  extract: (node) => ({
    kind: "tailwindcss-animate",
    ...animationLibState(node),
  }),
  emit: (node, state) =>
    categoryFrame(
      node,
      "tailwindcss-animate",
      [
        state.label,
        state.progress !== null ? `${Math.round(state.progress * 100)}%` : null,
        state.durationSeconds !== null ? `${state.durationSeconds}s` : null,
      ],
      state.text,
    ),
};
