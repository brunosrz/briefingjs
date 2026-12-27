// React Aria (transversal): ARIA state (pressed/expanded/selected) is lib state.
// Labs: transversal. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { ReactAriaState } from "../vtypes/libs.js";
import {
  categoryFrame,
  componentLibState,
  detectedAs,
  hasClassPrefix,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

export const reactAriaHandler: LibHandler<ReactAriaState> = {
  kind: "react-aria",
  priority: 104,
  detect: (node) =>
    detectedAs(node, "react-aria") || hasClassPrefix(node, ["react-aria"]),
  extract: (node) => ({ kind: "react-aria", ...componentLibState(node) }),
  emit: (node, state) =>
    categoryFrame(
      node,
      "react-aria",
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
