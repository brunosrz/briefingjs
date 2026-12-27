// Base UI (Astro React island): unstyled primitives, state in data attributes.
// Labs: astro (React island). Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { BaseUiState } from "../vtypes/libs.js";
import {
  categoryFrame,
  componentLibState,
  detectedAs,
  hasClassPrefix,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

export const baseUiHandler: LibHandler<BaseUiState> = {
  kind: "base-ui",
  priority: 102,
  detect: (node) =>
    detectedAs(node, "base-ui") || hasClassPrefix(node, ["base-ui", "BaseUI"]),
  extract: (node) => ({ kind: "base-ui", ...componentLibState(node) }),
  emit: (node, state) =>
    categoryFrame(
      node,
      "base-ui",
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
