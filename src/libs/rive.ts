// Rive (Astro): state machine + inputs, canvas surface.
// Labs: astro. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { RiveState } from "../vtypes/libs.js";
import {
  animationLibState,
  categoryFrame,
  detectedAs,
  hasClassPrefix,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

export const riveHandler: LibHandler<RiveState> = {
  kind: "rive",
  priority: 152,
  detect: (node) => detectedAs(node, "rive") || hasClassPrefix(node, ["rive-"]),
  extract: (node) => ({ kind: "rive", ...animationLibState(node) }),
  emit: (node, state) =>
    categoryFrame(
      node,
      "rive",
      [
        state.label,
        state.progress !== null ? `${Math.round(state.progress * 100)}%` : null,
        state.durationSeconds !== null ? `${state.durationSeconds}s` : null,
      ],
      state.text,
    ),
};
