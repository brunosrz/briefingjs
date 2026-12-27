// Ant Design (transversal): ant-* classes, component + state.
// Labs: transversal. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { AntDesignState } from "../vtypes/libs.js";
import {
  categoryFrame,
  componentLibState,
  detectedAs,
  hasClassPrefix,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

export const antDesignHandler: LibHandler<AntDesignState> = {
  kind: "ant-design",
  priority: 116,
  detect: (node) =>
    detectedAs(node, "ant-design") || hasClassPrefix(node, ["ant-"]),
  extract: (node) => ({ kind: "ant-design", ...componentLibState(node) }),
  emit: (node, state) =>
    categoryFrame(
      node,
      "ant-design",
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
