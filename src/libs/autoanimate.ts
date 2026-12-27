// AutoAnimate (TanStack/Nuxt): list transition state.
// Labs: tanstack/vue-nuxt. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { AutoanimateState } from "../vtypes/libs.js";
import {
  animationLibState,
  categoryFrame,
  detectedAs,
  hasClassPrefix,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

export const autoanimateHandler: LibHandler<AutoanimateState> = {
  kind: "autoanimate",
  priority: 148,
  detect: (node) =>
    detectedAs(node, "autoanimate") || hasClassPrefix(node, ["auto-animate"]),
  extract: (node) => ({ kind: "autoanimate", ...animationLibState(node) }),
  emit: (node, state) =>
    categoryFrame(
      node,
      "autoanimate",
      [
        state.label,
        state.progress !== null ? `${Math.round(state.progress * 100)}%` : null,
        state.durationSeconds !== null ? `${state.durationSeconds}s` : null,
      ],
      state.text,
    ),
};
