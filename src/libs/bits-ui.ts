// bits-ui (SvelteKit): Radix-like primitives, data-state.
// Labs: svelte. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { BitsUiState } from "../vtypes/libs.js";
import {
  categoryFrame,
  componentLibState,
  detectedAs,
  hasClassPrefix,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

export const bitsUiHandler: LibHandler<BitsUiState> = {
  kind: "bits-ui",
  priority: 128,
  detect: (node) =>
    detectedAs(node, "bits-ui") || hasClassPrefix(node, ["bits-"]),
  extract: (node) => ({ kind: "bits-ui", ...componentLibState(node) }),
  emit: (node, state) =>
    categoryFrame(
      node,
      "bits-ui",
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
