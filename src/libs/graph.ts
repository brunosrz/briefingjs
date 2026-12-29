// Graph handling (custom SVG force layout in both labs, data from
// grafo.json; not reagraph): capture collapses the SVG to sorted
// label tokens; enrichment writes node/edge counts, focused label
// and camera zoom. Emit keeps counts, focus and every label as
// selectable text instead of an approximated bitmap.

import type { CaptureNode } from "../core/model.js";
import type { GraphState } from "../vtypes/libs.js";
import {
  attr,
  floatAttr,
  intAttr,
  libFrame,
  textNode,
  titleOf,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

function labelsOf(node: CaptureNode): string[] {
  const raw = attr(node, "data-briefingjs-lib-labels");
  if (raw) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed))
        return parsed.filter(
          (label): label is string => typeof label === "string",
        );
    } catch {
      // fall through to collapsed tokens
    }
  }
  return (node.text ?? "").split(/\s+/).filter(Boolean);
}

export const graphHandler: LibHandler<GraphState> = {
  kind: "graph",
  priority: 40,
  detect: (node) =>
    attr(node, "data-briefingjs-reconhecido") === "grafo" ||
    node.id === "grafo-svg",
  extract: (node) => {
    const labels = labelsOf(node);
    return {
      kind: "graph",
      title: titleOf(node),
      nodeCount:
        intAttr(node, "data-briefingjs-lib-node-count") ?? labels.length,
      edgeCount: intAttr(node, "data-briefingjs-lib-edge-count") ?? 0,
      labels,
      focusedLabel: attr(node, "data-briefingjs-lib-focused"),
      zoom: floatAttr(node, "data-briefingjs-lib-zoom"),
    };
  },
  emit: (node, state) => {
    const meta = [
      `${state.nodeCount} nós`,
      `${state.edgeCount} ligações`,
      ...(state.focusedLabel ? [`foco: ${state.focusedLabel}`] : []),
      ...(state.zoom !== null ? [`zoom ${Math.round(state.zoom * 100)}%`] : []),
    ].join(" · ");
    return libFrame(
      node,
      "graph",
      [],
      [
        ...(state.title
          ? [textNode("figcaption", "lib-graph-title", state.title)]
          : []),
        textNode("p", "lib-graph-meta", meta, { "font-size": "12px" }),
        textNode("p", "lib-graph-labels", state.labels.join(" · "), {
          "font-size": "11px",
          "line-height": "16px",
        }),
      ],
    );
  },
};
