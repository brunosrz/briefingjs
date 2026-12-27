// D3 (SvelteKit): scales/axes series from SVG text pairing.
// Labs: svelte. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { D3State } from "../vtypes/libs.js";
import {
  categoryFrame,
  chartLibState,
  detectedAs,
  hasClassPrefix,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

export const d3Handler: LibHandler<D3State> = {
  kind: "d3",
  priority: 168,
  detect: (node) => detectedAs(node, "d3") || hasClassPrefix(node, ["d3"]),
  extract: (node) => ({ kind: "d3", ...chartLibState(node) }),
  emit: (node, state) =>
    categoryFrame(
      node,
      "d3",
      [state.title, ...state.series.map((d) => `${d.label}: ${d.value}`)],
      "",
    ),
};
