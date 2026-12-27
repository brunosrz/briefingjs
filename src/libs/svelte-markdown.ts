// svelte-markdown (SvelteKit): rendered markdown blocks.
// Labs: svelte. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { SvelteMarkdownState } from "../vtypes/libs.js";
import {
  categoryFrame,
  detectedAs,
  editorLibState,
  hasClassPrefix,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

export const svelteMarkdownHandler: LibHandler<SvelteMarkdownState> = {
  kind: "svelte-markdown",
  priority: 194,
  detect: (node) =>
    detectedAs(node, "svelte-markdown") ||
    hasClassPrefix(node, ["svelte-markdown"]),
  extract: (node) => ({ kind: "svelte-markdown", ...editorLibState(node) }),
  emit: (node, state) =>
    categoryFrame(
      node,
      "svelte-markdown",
      [state.title, state.language],
      state.text,
    ),
};
