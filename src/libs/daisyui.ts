// daisyUI (transversal): semantic component classes over Tailwind.
// Labs: transversal. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { DaisyuiState } from "../vtypes/libs.js";
import { categoryFrame, componentLibState, detectedAs } from "./common.js";
import type { LibHandler } from "./monaco.js";

export const daisyuiHandler: LibHandler<DaisyuiState> = {
  kind: "daisyui",
  priority: 122,
  detect: (node) => detectedAs(node, "daisyui"),
  extract: (node) => ({ kind: "daisyui", ...componentLibState(node) }),
  emit: (node, state) =>
    categoryFrame(
      node,
      "daisyui",
      [
        state.component,
        state.label,
        state.expanded === null
          ? null
          : state.expanded
            ? "expanded"
            : "collapsed",
      ],
      state.text,
    ),
};
