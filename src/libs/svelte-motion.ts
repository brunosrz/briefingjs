// svelte-motion / native transitions (SvelteKit): transition state.
// Labs: svelte. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { SvelteMotionState } from "../vtypes/libs.js";
import {
  animationLibState,
  categoryFrame,
  detectedAs,
  hasClassPrefix,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

export const svelteMotionHandler: LibHandler<SvelteMotionState> = {
  kind: "svelte-motion",
  priority: 156,
  detect: (node) =>
    detectedAs(node, "svelte-motion") ||
    hasClassPrefix(node, ["svelte-motion"]),
  extract: (node) => ({ kind: "svelte-motion", ...animationLibState(node) }),
  emit: (node, state) =>
    categoryFrame(
      node,
      "svelte-motion",
      [
        state.label,
        state.progress !== null ? `${Math.round(state.progress * 100)}%` : null,
        state.durationSeconds !== null ? `${state.durationSeconds}s` : null,
      ],
      state.text,
    ),
};
