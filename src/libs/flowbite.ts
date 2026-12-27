// Flowbite (transversal): Tailwind components, data attributes state.
// Labs: transversal. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { FlowbiteState } from "../vtypes/libs.js";
import {
  categoryFrame,
  componentLibState,
  detectedAs,
  hasClassPrefix,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

export const flowbiteHandler: LibHandler<FlowbiteState> = {
  kind: "flowbite",
  priority: 124,
  detect: (node) =>
    detectedAs(node, "flowbite") || hasClassPrefix(node, ["flowbite"]),
  extract: (node) => ({ kind: "flowbite", ...componentLibState(node) }),
  emit: (node, state) =>
    categoryFrame(
      node,
      "flowbite",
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
