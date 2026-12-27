// TanStack Virtual: window range over the full list.
// Labs: tanstack. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { TanstackVirtualState } from "../vtypes/libs.js";
import {
  categoryFrame,
  dataLibState,
  detectedAs,
  hasClassPrefix,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

export const tanstackVirtualHandler: LibHandler<TanstackVirtualState> = {
  kind: "tanstack-virtual",
  priority: 236,
  detect: (node) =>
    detectedAs(node, "tanstack-virtual") ||
    hasClassPrefix(node, ["tanstack-virtual"]),
  extract: (node) => ({ kind: "tanstack-virtual", ...dataLibState(node) }),
  emit: (node, state) =>
    categoryFrame(
      node,
      "tanstack-virtual",
      [
        state.status,
        ...state.columns,
        state.rowCount !== null ? `${state.rowCount} rows` : null,
      ],
      state.text,
    ),
};
