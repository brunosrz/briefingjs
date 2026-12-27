// Lexical (TanStack): editor state tree as rich text blocks.
// Labs: tanstack. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { LexicalState } from "../vtypes/libs.js";
import {
  categoryFrame,
  detectedAs,
  editorLibState,
  hasClassPrefix,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

export const lexicalHandler: LibHandler<LexicalState> = {
  kind: "lexical",
  priority: 160,
  detect: (node) =>
    detectedAs(node, "lexical") || hasClassPrefix(node, ["lexical"]),
  extract: (node) => ({ kind: "lexical", ...editorLibState(node) }),
  emit: (node, state) =>
    categoryFrame(node, "lexical", [state.title, state.language], state.text),
};
