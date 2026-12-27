// Style Dictionary: design tokens (name/value/type).
// Labs: vinext (stack 1). Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { StyleDictionaryState } from "../vtypes/libs.js";
import { categoryFrame, designLibState, detectedAs } from "./common.js";
import type { LibHandler } from "./monaco.js";

export const styleDictionaryHandler: LibHandler<StyleDictionaryState> = {
  kind: "style-dictionary",
  priority: 268,
  detect: (node) => detectedAs(node, "style-dictionary"),
  extract: (node) => ({ kind: "style-dictionary", ...designLibState(node) }),
  emit: (node, state) =>
    categoryFrame(
      node,
      "style-dictionary",
      [state.source, ...state.tokens],
      state.text,
    ),
};
