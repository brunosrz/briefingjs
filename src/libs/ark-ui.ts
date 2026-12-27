// Ark UI (Solid): anatomy parts + data-state per part.
// Labs: solid. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { ArkUiState } from "../vtypes/libs.js";
import {
  categoryFrame,
  componentLibState,
  detectedAs,
  hasClassPrefix,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

export const arkUiHandler: LibHandler<ArkUiState> = {
  kind: "ark-ui",
  priority: 108,
  detect: (node) =>
    detectedAs(node, "ark-ui") || hasClassPrefix(node, ["ark-"]),
  extract: (node) => ({ kind: "ark-ui", ...componentLibState(node) }),
  emit: (node, state) =>
    categoryFrame(
      node,
      "ark-ui",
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
