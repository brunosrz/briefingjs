// mathjs (terminal calc): expression + result.
// Labs: html/tanstack. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { MathjsState } from "../vtypes/libs.js";
import { categoryFrame, detectedAs, utilLibState } from "./common.js";
import type { LibHandler } from "./monaco.js";

export const mathjsHandler: LibHandler<MathjsState> = {
  kind: "mathjs",
  priority: 260,
  detect: (node) => detectedAs(node, "mathjs"),
  extract: (node) => ({ kind: "mathjs", ...utilLibState(node) }),
  emit: (node, state) =>
    categoryFrame(node, "mathjs", [state.detail], state.text),
};
