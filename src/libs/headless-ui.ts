// Headless UI: open/selected state in data-headlessui-state.
// Labs: qwik (equivalent)/transversal. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { HeadlessUiState } from "../vtypes/libs.js";
import {
  categoryFrame,
  componentLibState,
  detectedAs,
  hasClassPrefix,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

export const headlessUiHandler: LibHandler<HeadlessUiState> = {
  kind: "headless-ui",
  priority: 106,
  detect: (node) =>
    detectedAs(node, "headless-ui") || hasClassPrefix(node, ["headlessui"]),
  extract: (node) => ({ kind: "headless-ui", ...componentLibState(node) }),
  emit: (node, state) =>
    categoryFrame(
      node,
      "headless-ui",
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
