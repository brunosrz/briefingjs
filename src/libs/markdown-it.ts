// markdown-it (Nuxt): rendered markdown blocks.
// Labs: vue-nuxt. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { MarkdownItState } from "../vtypes/libs.js";
import {
  categoryFrame,
  detectedAs,
  editorLibState,
  hasClassPrefix,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

export const markdownItHandler: LibHandler<MarkdownItState> = {
  kind: "markdown-it",
  priority: 188,
  detect: (node) =>
    detectedAs(node, "markdown-it") || hasClassPrefix(node, ["markdown-it"]),
  extract: (node) => ({ kind: "markdown-it", ...editorLibState(node) }),
  emit: (node, state) =>
    categoryFrame(
      node,
      "markdown-it",
      [state.title, state.language],
      state.text,
    ),
};
