// Mantine (transversal): mantine-* classes, variant/size props.
// Labs: transversal. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { MantineState } from "../vtypes/libs.js";
import {
  categoryFrame,
  componentLibState,
  detectedAs,
  hasClassPrefix,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

export const mantineHandler: LibHandler<MantineState> = {
  kind: "mantine",
  priority: 114,
  detect: (node) =>
    detectedAs(node, "mantine") || hasClassPrefix(node, ["mantine-"]),
  extract: (node) => ({ kind: "mantine", ...componentLibState(node) }),
  emit: (node, state) =>
    categoryFrame(
      node,
      "mantine",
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
