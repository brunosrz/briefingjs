// Canvas handling (Cobrinha game and other bare canvas): capture
// already freezes a PNG bitmap; the handler keeps that bitmap and
// adds label/score/phase as selectable text when capture
// enrichment found them, instead of a mute approximated image.
// Runs last: pdf/graph canvases are claimed by their handlers.

import type { CaptureNode } from "../core/model.js";
import type { CanvasState } from "../vtypes/libs.js";
import { attr, intAttr, libFrame, textNode, titleOf } from "./common.js";
import type { LibHandler } from "./monaco.js";

export const canvasHandler: LibHandler<CanvasState> = {
  kind: "canvas",
  priority: 80,
  detect: (node) =>
    node.tag === "canvas" ||
    attr(node, "data-briefing-reconhecido") === "canvas",
  extract: (node) => ({
    kind: "canvas",
    label: titleOf(node),
    width: node.image?.width ?? Math.round(node.rect?.width ?? 0),
    height: node.image?.height ?? Math.round(node.rect?.height ?? 0),
    score: intAttr(node, "data-briefing-lib-score"),
    phase: attr(node, "data-briefing-lib-phase"),
    hasBitmap: Boolean(node.image?.data),
  }),
  emit: (node, state) => {
    const meta = [
      ...(state.label ? [state.label] : []),
      ...(state.score !== null ? [`pontos: ${state.score}`] : []),
      ...(state.phase ? [state.phase] : []),
      `${state.width}×${state.height}`,
    ].join(" · ");
    const children: CaptureNode[] = [];
    if (node.image) {
      children.push({
        tag: "img",
        classes: ["lib-canvas-bitmap"],
        styles: {},
        image: node.image,
        children: [],
      });
    }
    children.push(textNode("p", "lib-canvas-meta", meta));
    return libFrame(node, "canvas", [], children);
  },
};
