// MUI (Remix): Mui* classes, theme variants (color/size) map to Figma variants.
// Labs: remix. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { MuiState } from "../vtypes/libs.js";
import {
  categoryFrame,
  componentLibState,
  detectedAs,
  hasClassPrefix,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

export const muiHandler: LibHandler<MuiState> = {
  kind: "mui",
  priority: 110,
  detect: (node) => detectedAs(node, "mui") || hasClassPrefix(node, ["Mui"]),
  extract: (node) => ({ kind: "mui", ...componentLibState(node) }),
  emit: (node, state) =>
    categoryFrame(
      node,
      "mui",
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
