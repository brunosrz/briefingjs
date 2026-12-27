// solid-dnd (SolidStart): drag state.
// Labs: solid. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { SolidDndState } from "../vtypes/libs.js";
import {
  categoryFrame,
  detectedAs,
  dragLibState,
  hasClassPrefix,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

export const solidDndHandler: LibHandler<SolidDndState> = {
  kind: "solid-dnd",
  priority: 180,
  detect: (node) =>
    detectedAs(node, "solid-dnd") || hasClassPrefix(node, ["solid-dnd"]),
  extract: (node) => ({ kind: "solid-dnd", ...dragLibState(node) }),
  emit: (node, state) =>
    categoryFrame(
      node,
      "solid-dnd",
      [state.activeId, ...state.items],
      state.text,
    ),
};
