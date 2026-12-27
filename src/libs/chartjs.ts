// Chart.js (Remix): canvas chart, dataset label/value series.
// Labs: remix. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { ChartjsState } from "../vtypes/libs.js";
import {
  categoryFrame,
  chartLibState,
  detectedAs,
  hasClassPrefix,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

export const chartjsHandler: LibHandler<ChartjsState> = {
  kind: "chartjs",
  priority: 166,
  detect: (node) =>
    detectedAs(node, "chartjs") || hasClassPrefix(node, ["chartjs"]),
  extract: (node) => ({ kind: "chartjs", ...chartLibState(node) }),
  emit: (node, state) =>
    categoryFrame(
      node,
      "chartjs",
      [state.title, ...state.series.map((d) => `${d.label}: ${d.value}`)],
      "",
    ),
};
