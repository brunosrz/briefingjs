// Storybook: story id + args as component source.
// Labs: vinext (stack 1). Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { StorybookState } from "../vtypes/libs.js";
import { categoryFrame, designLibState, detectedAs } from "./common.js";
import type { LibHandler } from "./monaco.js";

export const storybookHandler: LibHandler<StorybookState> = {
  kind: "storybook",
  priority: 266,
  detect: (node) => detectedAs(node, "storybook"),
  extract: (node) => ({ kind: "storybook", ...designLibState(node) }),
  emit: (node, state) =>
    categoryFrame(
      node,
      "storybook",
      [state.source, ...state.tokens],
      state.text,
    ),
};
