// TipTap (vinext): ProseMirror doc, marks/nodes as rich text blocks.
// Labs: vinext. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { TiptapState } from "../vtypes/libs.js";
import {
  categoryFrame,
  detectedAs,
  editorLibState,
  hasClassPrefix,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

export const tiptapHandler: LibHandler<TiptapState> = {
  kind: "tiptap",
  priority: 158,
  detect: (node) =>
    detectedAs(node, "tiptap") ||
    hasClassPrefix(node, ["tiptap", "ProseMirror"]),
  extract: (node) => ({ kind: "tiptap", ...editorLibState(node) }),
  emit: (node, state) =>
    categoryFrame(node, "tiptap", [state.title, state.language], state.text),
};
