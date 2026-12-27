// Angular CDK drag-drop: drag state.
// Labs: angular. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { CdkDragDropState } from "../vtypes/libs.js";
import {
  categoryFrame,
  detectedAs,
  dragLibState,
  hasClassPrefix,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

export const cdkDragDropHandler: LibHandler<CdkDragDropState> = {
  kind: "cdk-drag-drop",
  priority: 184,
  detect: (node) =>
    detectedAs(node, "cdk-drag-drop") || hasClassPrefix(node, ["cdk-drag"]),
  extract: (node) => ({ kind: "cdk-drag-drop", ...dragLibState(node) }),
  emit: (node, state) =>
    categoryFrame(
      node,
      "cdk-drag-drop",
      [state.activeId, ...state.items],
      state.text,
    ),
};
