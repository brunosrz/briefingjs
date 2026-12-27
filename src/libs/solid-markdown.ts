// solid-markdown (SolidStart): rendered markdown blocks.
// Labs: solid. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { SolidMarkdownState } from "../vtypes/libs.js";
import {
  categoryFrame,
  detectedAs,
  editorLibState,
  hasClassPrefix,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

export const solidMarkdownHandler: LibHandler<SolidMarkdownState> = {
  kind: "solid-markdown",
  priority: 192,
  detect: (node) =>
    detectedAs(node, "solid-markdown") ||
    hasClassPrefix(node, ["solid-markdown"]),
  extract: (node) => ({ kind: "solid-markdown", ...editorLibState(node) }),
  emit: (node, state) =>
    categoryFrame(
      node,
      "solid-markdown",
      [state.title, state.language],
      state.text,
    ),
};
