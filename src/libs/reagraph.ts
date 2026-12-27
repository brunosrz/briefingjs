// reagraph (planned TanStack graph; actual lab graph is custom SVG, see graph.ts).
// Labs: tanstack (planned; actual graph is custom SVG). Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { ReagraphState } from "../vtypes/libs.js";
import {
  categoryFrame,
  chartLibState,
  detectedAs,
  hasClassPrefix,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

export const reagraphHandler: LibHandler<ReagraphState> = {
  kind: "reagraph",
  priority: 186,
  detect: (node) =>
    detectedAs(node, "reagraph") || hasClassPrefix(node, ["reagraph"]),
  extract: (node) => ({ kind: "reagraph", ...chartLibState(node) }),
  emit: (node, state) =>
    categoryFrame(
      node,
      "reagraph",
      [state.title, ...state.series.map((d) => `${d.label}: ${d.value}`)],
      "",
    ),
};
