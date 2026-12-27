// Motion One (Solid): WAAPI animation state.
// Labs: solid. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { MotionOneState } from "../vtypes/libs.js";
import {
  animationLibState,
  categoryFrame,
  detectedAs,
  hasClassPrefix,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

export const motionOneHandler: LibHandler<MotionOneState> = {
  kind: "motion-one",
  priority: 154,
  detect: (node) =>
    detectedAs(node, "motion-one") || hasClassPrefix(node, ["motion-one"]),
  extract: (node) => ({ kind: "motion-one", ...animationLibState(node) }),
  emit: (node, state) =>
    categoryFrame(
      node,
      "motion-one",
      [
        state.label,
        state.progress !== null ? `${Math.round(state.progress * 100)}%` : null,
        state.durationSeconds !== null ? `${state.durationSeconds}s` : null,
      ],
      state.text,
    ),
};
