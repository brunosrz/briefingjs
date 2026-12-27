// Lottie (SvelteKit): animation file, frame/progress, loop.
// Labs: svelte. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { LottieState } from "../vtypes/libs.js";
import {
  animationLibState,
  categoryFrame,
  detectedAs,
  hasClassPrefix,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

export const lottieHandler: LibHandler<LottieState> = {
  kind: "lottie",
  priority: 150,
  detect: (node) =>
    detectedAs(node, "lottie") || hasClassPrefix(node, ["lottie"]),
  extract: (node) => ({ kind: "lottie", ...animationLibState(node) }),
  emit: (node, state) =>
    categoryFrame(
      node,
      "lottie",
      [
        state.label,
        state.progress !== null ? `${Math.round(state.progress * 100)}%` : null,
        state.durationSeconds !== null ? `${state.durationSeconds}s` : null,
      ],
      state.text,
    ),
};
