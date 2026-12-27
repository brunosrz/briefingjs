// PrimeNG (Angular): p-* classes, component + expanded state.
// Labs: angular. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { PrimengState } from "../vtypes/libs.js";
import { categoryFrame, componentLibState, detectedAs } from "./common.js";
import type { LibHandler } from "./monaco.js";

export const primengHandler: LibHandler<PrimengState> = {
  kind: "primeng",
  priority: 120,
  detect: (node) =>
    detectedAs(node, "primeng") ||
    node.classes.some((name) => /^p-[a-z][a-z-]+$/.test(name)),
  extract: (node) => ({ kind: "primeng", ...componentLibState(node) }),
  emit: (node, state) =>
    categoryFrame(
      node,
      "primeng",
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
