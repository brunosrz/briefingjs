// ngx-markdown (Angular): rendered markdown blocks.
// Labs: angular. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { NgxMarkdownState } from "../vtypes/libs.js";
import {
  categoryFrame,
  detectedAs,
  editorLibState,
  hasClassPrefix,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

export const ngxMarkdownHandler: LibHandler<NgxMarkdownState> = {
  kind: "ngx-markdown",
  priority: 190,
  detect: (node) =>
    detectedAs(node, "ngx-markdown") || hasClassPrefix(node, ["ngx-markdown"]),
  extract: (node) => ({ kind: "ngx-markdown", ...editorLibState(node) }),
  emit: (node, state) =>
    categoryFrame(
      node,
      "ngx-markdown",
      [state.title, state.language],
      state.text,
    ),
};
