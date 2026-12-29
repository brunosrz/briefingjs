// Chart handling (Recharts in labs/tanstack, manual SVG chart in
// labs/html): capture collapses the chart to sorted label tokens;
// capture enrichment writes the real series (label/value pairs
// matched by SVG x position) into data-briefingjs-lib-series. Emit
// rebuilds bars with selectable label/value text.

import type { CaptureNode } from "../core/model.js";
import type { ChartDatum, RechartsState } from "../vtypes/libs.js";
import { attr, libFrame, textNode, titleOf } from "./common.js";
import type { LibHandler } from "./monaco.js";

function isDatum(value: unknown): value is ChartDatum {
  if (typeof value !== "object" || value === null) return false;
  const label = Reflect.get(value, "label");
  const amount = Reflect.get(value, "value");
  return typeof label === "string" && typeof amount === "number";
}

function seriesOf(node: CaptureNode): ChartDatum[] {
  const raw = attr(node, "data-briefingjs-lib-series");
  if (raw) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.filter(isDatum);
    } catch {
      // fall through to token pairing
    }
  }
  // Collapsed fallback: sorted tokens lose pairing, but a numeric
  // token followed by its label still reads as data, not screenshot.
  const tokens = (node.text ?? "").split(/\s+/).filter(Boolean);
  const series: ChartDatum[] = [];
  for (let i = 0; i + 1 < tokens.length; i += 2) {
    const value = Number(tokens[i]);
    const label = tokens[i + 1];
    if (Number.isFinite(value) && label) series.push({ label, value });
  }
  return series;
}

export const rechartsHandler: LibHandler<RechartsState> = {
  kind: "recharts",
  priority: 30,
  detect: (node) =>
    attr(node, "data-briefingjs-reconhecido") === "grafico" ||
    node.classes.includes("recharts-wrapper"),
  extract: (node) => {
    const series = seriesOf(node);
    return {
      kind: "recharts",
      title: titleOf(node),
      series,
      maxValue: series.reduce((max, datum) => Math.max(max, datum.value), 0),
    };
  },
  emit: (node, state) => {
    const bars: CaptureNode[] = state.series.map((datum) => {
      const ratio = state.maxValue > 0 ? datum.value / state.maxValue : 0;
      return {
        tag: "div",
        classes: ["lib-chart-column"],
        styles: {
          display: "flex",
          "flex-direction": "column",
          "align-items": "center",
          "justify-content": "flex-end",
          flex: "1",
        },
        children: [
          textNode("span", "lib-chart-value", String(datum.value), {
            "font-size": "12px",
            "font-weight": "700",
          }),
          {
            tag: "div",
            classes: ["lib-chart-bar"],
            styles: {
              width: "34px",
              height: `${Math.max(Math.round(ratio * 140), 2)}px`,
              "background-color": node.styles.color ?? "#3b82f6",
              "border-radius": "6px 6px 0 0",
              opacity: String(0.45 + 0.55 * ratio),
            },
            children: [],
          },
          textNode("span", "lib-chart-label", datum.label, {
            "font-size": "10.5px",
          }),
        ],
      };
    });
    const chart: CaptureNode = {
      tag: "div",
      classes: ["lib-chart-plot"],
      styles: { display: "flex", "align-items": "flex-end", gap: "16px" },
      children: bars,
    };
    return libFrame(
      node,
      "recharts",
      [],
      [
        ...(state.title
          ? [textNode("figcaption", "lib-chart-title", state.title)]
          : []),
        chart,
      ],
    );
  },
};
