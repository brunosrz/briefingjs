// shadcn/ui (vinext): Radix under the hood, variant classes are the Figma variant set.
// Labs: vinext. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { ShadcnUiState } from "../vtypes/libs.js";
import {
  categoryFrame,
  componentLibState,
  detectedAs,
  hasClassPrefix,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

export const shadcnUiHandler: LibHandler<ShadcnUiState> = {
  kind: "shadcn-ui",
  priority: 100,
  detect: (node) =>
    detectedAs(node, "shadcn-ui") || hasClassPrefix(node, ["shadcn"]),
  extract: (node) => ({ kind: "shadcn-ui", ...componentLibState(node) }),
  emit: (node, state) =>
    categoryFrame(
      node,
      "shadcn-ui",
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
