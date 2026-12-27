// Central registry of lib-specific handlers. Capture/emission
// consults this registry (declared priority, lowest first) before
// falling back to the generic approximated path.

import type { CaptureNode } from "../core/model.js";
import type { LibKind, LibState } from "../vtypes/libs.js";
import { canvasHandler } from "./canvas.js";
import { carouselHandler } from "./carousel.js";
import { graphHandler } from "./graph.js";
import { markdownHandler } from "./markdown.js";
import { type LibHandler, monacoHandler } from "./monaco.js";
import { pdfHandler } from "./pdf.js";
import { rechartsHandler } from "./recharts.js";
import { xtermHandler } from "./xterm.js";

export { canvasHandler } from "./canvas.js";
export { carouselHandler } from "./carousel.js";
export { graphHandler } from "./graph.js";
export { markdownHandler } from "./markdown.js";
export type { LibHandler } from "./monaco.js";
export { monacoHandler } from "./monaco.js";
export { pdfHandler } from "./pdf.js";
export { rechartsHandler } from "./recharts.js";
export { xtermHandler } from "./xterm.js";

export interface AnyLibHandler {
  kind: LibKind;
  priority: number;
  detect: (node: CaptureNode) => boolean;
  extract: (node: CaptureNode) => LibState;
  emit: (node: CaptureNode, state: LibState) => CaptureNode;
}

function adapt<State extends LibState>(
  handler: LibHandler<State>,
): AnyLibHandler {
  return {
    kind: handler.kind,
    priority: handler.priority,
    detect: handler.detect,
    extract: handler.extract,
    emit: (node, state) => {
      if (state.kind !== handler.kind)
        throw new Error(
          `lib handler ${handler.kind} received ${state.kind} state`,
        );
      return handler.emit(node, state as State);
    },
  };
}

export const LIB_HANDLERS: readonly AnyLibHandler[] = Object.freeze(
  [
    adapt(monacoHandler),
    adapt(xtermHandler),
    adapt(rechartsHandler),
    adapt(graphHandler),
    adapt(pdfHandler),
    adapt(markdownHandler),
    adapt(carouselHandler),
    adapt(canvasHandler),
  ].sort((a, b) => a.priority - b.priority),
);

export function handlerFor(node: CaptureNode): AnyLibHandler | null {
  for (const handler of LIB_HANDLERS) if (handler.detect(node)) return handler;
  return null;
}

export function libKindOf(node: CaptureNode): LibKind | null {
  return handlerFor(node)?.kind ?? null;
}

/**
 * Rewrites every lib node in the tree through its handler
 * (detect -> extract -> emit); other nodes recurse into children.
 * Already-emitted lib frames are left untouched (idempotent).
 */
export function applyLibHandlers(node: CaptureNode): CaptureNode {
  if (node.attributes?.["data-briefing-lib"]) return node;
  const handler = handlerFor(node);
  if (handler) return handler.emit(node, handler.extract(node));
  if (!node.children.length) return node;
  return { ...node, children: node.children.map(applyLibHandlers) };
}
