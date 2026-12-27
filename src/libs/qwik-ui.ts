// qwik-ui (Qwik City): headless primitives, resumable state.
// Labs: qwik. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { QwikUiState } from "../vtypes/libs.js";
import {
  categoryFrame,
  componentLibState,
  detectedAs,
  hasClassPrefix,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

export const qwikUiHandler: LibHandler<QwikUiState> = {
  kind: "qwik-ui",
  priority: 130,
  detect: (node) =>
    detectedAs(node, "qwik-ui") || hasClassPrefix(node, ["qwik-ui"]),
  extract: (node) => ({ kind: "qwik-ui", ...componentLibState(node) }),
  emit: (node, state) =>
    categoryFrame(
      node,
      "qwik-ui",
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
