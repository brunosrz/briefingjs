// TanStack Table: columns/rows/sorting state.
// Labs: tanstack. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { TanstackTableState } from "../vtypes/libs.js";
import {
  categoryFrame,
  dataLibState,
  detectedAs,
  hasClassPrefix,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

export const tanstackTableHandler: LibHandler<TanstackTableState> = {
  kind: "tanstack-table",
  priority: 232,
  detect: (node) =>
    detectedAs(node, "tanstack-table") ||
    hasClassPrefix(node, ["tanstack-table"]),
  extract: (node) => ({ kind: "tanstack-table", ...dataLibState(node) }),
  emit: (node, state) =>
    categoryFrame(
      node,
      "tanstack-table",
      [
        state.status,
        ...state.columns,
        state.rowCount !== null ? `${state.rowCount} rows` : null,
      ],
      state.text,
    ),
};
