// dnd-kit: draggable/droppable ids + active drag state.
// Labs: tanstack/vinext. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { DndKitState } from "../vtypes/libs.js";
import {
  categoryFrame,
  detectedAs,
  dragLibState,
  hasClassPrefix,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

export const dndKitHandler: LibHandler<DndKitState> = {
  kind: "dnd-kit",
  priority: 178,
  detect: (node) =>
    detectedAs(node, "dnd-kit") || hasClassPrefix(node, ["dnd-kit"]),
  extract: (node) => ({ kind: "dnd-kit", ...dragLibState(node) }),
  emit: (node, state) =>
    categoryFrame(
      node,
      "dnd-kit",
      [state.activeId, ...state.items],
      state.text,
    ),
};
