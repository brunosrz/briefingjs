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
    attr(node, "data-briefingjs-reconhecido") === "canvas",
  extract: (node) => ({
    kind: "canvas",
    label: titleOf(node),
    width: Math.round(node.rect?.width ?? node.image?.width ?? 0),
    height: Math.round(node.rect?.height ?? node.image?.height ?? 0),
    score: intAttr(node, "data-briefingjs-lib-score"),
    phase: attr(node, "data-briefingjs-lib-phase"),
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
        styles: {
          width: `${state.width}px`,
          height: `${state.height}px`,
          display: "block",
        },
        ...(node.rect
          ? {
              rect: {
                x: node.rect.x,
                y: node.rect.y,
                width: state.width,
                height: state.height,
              },
            }
          : {}),
        image: node.image,
        children: [],
      });
    }
    // Meta é overlay no rodapé, não fluxo abaixo do bitmap
    // (empurrava a grade do painel / era cortada pelo overflow).
    const metaNode = textNode("p", "lib-canvas-meta", meta, {
      position: "absolute",
      left: "8px",
      top: `${Math.max(0, state.height - 24)}px`,
      "font-size": "12px",
      color: "#ffffff",
      "background-color": "rgba(0, 0, 0, 0.55)",
      padding: "2px 6px",
    });
    children.push(metaNode);
    return libFrame(node, "canvas", [], children);
  },
};
