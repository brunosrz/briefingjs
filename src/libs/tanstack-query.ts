// TanStack Query: query key, status, cached data shape.
// Labs: tanstack/vinext. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { TanstackQueryState } from "../vtypes/libs.js";
import {
  categoryFrame,
  dataLibState,
  detectedAs,
  hasClassPrefix,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

export const tanstackQueryHandler: LibHandler<TanstackQueryState> = {
  kind: "tanstack-query",
  priority: 230,
  detect: (node) =>
    detectedAs(node, "tanstack-query") ||
    hasClassPrefix(node, ["tanstack-query"]),
  extract: (node) => ({ kind: "tanstack-query", ...dataLibState(node) }),
  emit: (node, state) =>
    categoryFrame(
      node,
      "tanstack-query",
      [
        state.status,
        ...state.columns,
        state.rowCount !== null ? `${state.rowCount} rows` : null,
      ],
      state.text,
    ),
};
