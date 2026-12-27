// react-syntax-highlighter: language + token colors.
// Labs: tanstack/remix. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { SyntaxHighlighterState } from "../vtypes/libs.js";
import {
  categoryFrame,
  detectedAs,
  editorLibState,
  hasClassPrefix,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

export const syntaxHighlighterHandler: LibHandler<SyntaxHighlighterState> = {
  kind: "syntax-highlighter",
  priority: 164,
  detect: (node) =>
    detectedAs(node, "syntax-highlighter") ||
    hasClassPrefix(node, ["hljs", "prism", "syntax-highlighter"]),
  extract: (node) => ({ kind: "syntax-highlighter", ...editorLibState(node) }),
  emit: (node, state) =>
    categoryFrame(
      node,
      "syntax-highlighter",
      [state.title, state.language],
      state.text,
    ),
};
