// ECharts handling (labs/vue-nuxt real dep, labs/angular planned):
// canvas/SVG chart whose series vanish in the generic collapse;
// capture enrichment writes label/value pairs into
// data-briefingjs-lib-series, same contract as recharts.ts.

import type { CaptureNode } from "../core/model.js";
import type { ChartDatum, EchartsState } from "../vtypes/libs.js";
import { attr, findAll, libFrame, textNode, titleOf } from "./common.js";
import type { LibHandler } from "./monaco.js";

function isDatum(value: unknown): value is ChartDatum {
  if (typeof value !== "object" || value === null) return false;
  return (
    typeof Reflect.get(value, "label") === "string" &&
    typeof Reflect.get(value, "value") === "number"
  );
}

function seriesOf(node: CaptureNode): ChartDatum[] {
  const raw = attr(node, "data-briefingjs-lib-series");
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isDatum) : [];
  } catch {
    return [];
  }
}

export const echartsHandler: LibHandler<EchartsState> = {
  kind: "echarts",
  priority: 35,
  detect: (node) =>
    attr(node, "data-briefingjs-reconhecido") === "echarts" ||
    node.classes.some((name) => name.includes("echarts")) ||
    attr(node, "_echarts_instance_") !== null,
  extract: (node) => {
    const series = seriesOf(node);
    const renderer = findAll(node, (c) => c.tag === "canvas").length
      ? "canvas"
      : findAll(node, (c) => c.tag === "svg").length
        ? "svg"
        : null;
    return {
      kind: "echarts",
      title: titleOf(node),
      series,
      maxValue: series.reduce((max, d) => Math.max(max, d.value), 0),
      renderer,
    };
  },
  emit: (node, state) =>
    libFrame(
      node,
      "echarts",
      [],
      [
        ...(state.title
          ? [textNode("figcaption", "lib-chart-title", state.title)]
          : []),
        ...state.series.map((datum) =>
          textNode("p", "lib-chart-datum", `${datum.label}: ${datum.value}`, {
            "font-size": "12px",
          }),
        ),
      ],
    ),
};
