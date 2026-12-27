// TanStack Router: matched route + params/search state.
// Labs: tanstack. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { TanstackRouterState } from "../vtypes/libs.js";
import {
  categoryFrame,
  dataLibState,
  detectedAs,
  hasClassPrefix,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

export const tanstackRouterHandler: LibHandler<TanstackRouterState> = {
  kind: "tanstack-router",
  priority: 238,
  detect: (node) =>
    detectedAs(node, "tanstack-router") ||
    hasClassPrefix(node, ["tanstack-router"]),
  extract: (node) => ({ kind: "tanstack-router", ...dataLibState(node) }),
  emit: (node, state) =>
    categoryFrame(
      node,
      "tanstack-router",
      [
        state.status,
        ...state.columns,
        state.rowCount !== null ? `${state.rowCount} rows` : null,
      ],
      state.text,
    ),
};
