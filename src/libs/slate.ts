// Slate (transversal editor): node tree as rich text blocks.
// Labs: transversal. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { SlateState } from "../vtypes/libs.js";
import {
  categoryFrame,
  detectedAs,
  editorLibState,
  hasClassPrefix,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

export const slateHandler: LibHandler<SlateState> = {
  kind: "slate",
  priority: 162,
  detect: (node) =>
    detectedAs(node, "slate") || hasClassPrefix(node, ["slate-editor"]),
  extract: (node) => ({ kind: "slate", ...editorLibState(node) }),
  emit: (node, state) =>
    categoryFrame(node, "slate", [state.title, state.language], state.text),
};
