// Chakra (transversal): chakra-* classes + style props become tokens.
// Labs: transversal. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { ChakraState } from "../vtypes/libs.js";
import {
  categoryFrame,
  componentLibState,
  detectedAs,
  hasClassPrefix,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

export const chakraHandler: LibHandler<ChakraState> = {
  kind: "chakra",
  priority: 112,
  detect: (node) =>
    detectedAs(node, "chakra") || hasClassPrefix(node, ["chakra-"]),
  extract: (node) => ({ kind: "chakra", ...componentLibState(node) }),
  emit: (node, state) =>
    categoryFrame(
      node,
      "chakra",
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
