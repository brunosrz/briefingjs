// PrimeReact (transversal): p-* classes like PrimeVue, React side.
// Labs: transversal. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { PrimereactState } from "../vtypes/libs.js";
import { categoryFrame, componentLibState, detectedAs } from "./common.js";
import type { LibHandler } from "./monaco.js";

export const primereactHandler: LibHandler<PrimereactState> = {
  kind: "primereact",
  priority: 118,
  detect: (node) =>
    detectedAs(node, "primereact") ||
    node.classes.some((name) => /^p-[a-z][a-z-]+$/.test(name)),
  extract: (node) => ({ kind: "primereact", ...componentLibState(node) }),
  emit: (node, state) =>
    categoryFrame(
      node,
      "primereact",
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
