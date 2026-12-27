// Less (html playground.css): variables resolved to tokens.
// Labs: html. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { LessState } from "../vtypes/libs.js";
import { categoryFrame, detectedAs, styleLibState } from "./common.js";
import type { LibHandler } from "./monaco.js";

export const lessHandler: LibHandler<LessState> = {
  kind: "less",
  priority: 210,
  detect: (node) => detectedAs(node, "less"),
  extract: (node) => ({ kind: "less", ...styleLibState(node) }),
  emit: (node, state) =>
    categoryFrame(node, "less", state.utilities, state.text),
};
