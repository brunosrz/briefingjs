// React Spring (Remix): spring config + progress is animation state.
// Labs: remix. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { ReactSpringState } from "../vtypes/libs.js";
import {
  animationLibState,
  categoryFrame,
  detectedAs,
  hasClassPrefix,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

export const reactSpringHandler: LibHandler<ReactSpringState> = {
  kind: "react-spring",
  priority: 146,
  detect: (node) =>
    detectedAs(node, "react-spring") || hasClassPrefix(node, ["react-spring"]),
  extract: (node) => ({ kind: "react-spring", ...animationLibState(node) }),
  emit: (node, state) =>
    categoryFrame(
      node,
      "react-spring",
      [
        state.label,
        state.progress !== null ? `${Math.round(state.progress * 100)}%` : null,
        state.durationSeconds !== null ? `${state.durationSeconds}s` : null,
      ],
      state.text,
    ),
};
