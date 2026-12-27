// Immer: draft patches that produced the UI state.
// Labs: tanstack/vinext. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { ImmerState } from "../vtypes/libs.js";
import { categoryFrame, detectedAs, storeLibState } from "./common.js";
import type { LibHandler } from "./monaco.js";

export const immerHandler: LibHandler<ImmerState> = {
  kind: "immer",
  priority: 246,
  detect: (node) => detectedAs(node, "immer"),
  extract: (node) => ({ kind: "immer", ...storeLibState(node) }),
  emit: (node, state) =>
    categoryFrame(node, "immer", [state.store, ...state.keys], state.text),
};
