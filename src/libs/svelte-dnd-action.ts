// svelte-dnd-action (SvelteKit): drag state.
// Labs: svelte. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { SvelteDndActionState } from "../vtypes/libs.js";
import {
  categoryFrame,
  detectedAs,
  dragLibState,
  hasClassPrefix,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

export const svelteDndActionHandler: LibHandler<SvelteDndActionState> = {
  kind: "svelte-dnd-action",
  priority: 182,
  detect: (node) =>
    detectedAs(node, "svelte-dnd-action") ||
    hasClassPrefix(node, ["svelte-dnd"]),
  extract: (node) => ({ kind: "svelte-dnd-action", ...dragLibState(node) }),
  emit: (node, state) =>
    categoryFrame(
      node,
      "svelte-dnd-action",
      [state.activeId, ...state.items],
      state.text,
    ),
};
